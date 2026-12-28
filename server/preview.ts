// A 10-second preview of a song (design doc 13): its title and first artist go to the iTunes Search API, the best
// matching track's previewUrl comes back. Only the song's names leave this computer, never anything about the user.
// The answer, also "no preview", is kept in its own table.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { KOREAN_NAMES } from '../src/core/aliases.ts';
import type { PreviewResponse } from '../src/api/types.ts';
import type { CacheStats } from './cache.ts';
import type { Db } from './db.ts';
import type { Priority, Upstream } from './upstream.ts';

export const ITUNES_SEARCH = 'https://itunes.apple.com/search';
/**
 * Stores asked in this order; the next one only when the one before has no good match. The KR store was meant to come
 * first, but it has no music in the Search API (measured 2026-12-26: 0 results even for "Queen Bohemian Rhapsody" and
 * "아이유"), so asking it would only cost 3.1 s per press. The US store has the Korean songs too, under their English titles.
 */
export const PREVIEW_COUNTRIES: readonly string[] = ['US'];
const DAY = 86_400_000;
export const PREVIEW_TTL = { found: 30 * DAY, none: 7 * DAY } as const;

/** One track of an iTunes Search answer, only the fields we read. */
export interface ItunesTrack { artistName: string; trackName: string; previewUrl?: string; trackViewUrl?: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The tracks of an answer; anything that is not a track with names is skipped. */
export function tracksOf(answer: unknown): ItunesTrack[] {
  if (!isRecord(answer) || !Array.isArray(answer.results)) return [];
  const tracks: ItunesTrack[] = [];
  for (const row of answer.results) {
    if (!isRecord(row) || typeof row.artistName !== 'string' || typeof row.trackName !== 'string') continue;
    tracks.push({
      artistName: row.artistName, trackName: row.trackName,
      previewUrl: typeof row.previewUrl === 'string' ? row.previewUrl : undefined,
      trackViewUrl: typeof row.trackViewUrl === 'string' ? row.trackViewUrl : undefined,
    });
  }
  return tracks;
}

/** Only https addresses on Apple's own servers: the browser loads the audio straight from there. */
export function appleUrl(value: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const apple = ['apple.com', 'mzstatic.com'].some((domain) => host === domain || host.endsWith(`.${domain}`));
  return apple ? url.href : null;
}

/**
 * The page of the track in the iTunes Store. Apple wants a store badge that leads there next to every preview
 * (docs/deploy.md), so a track without such a page has no preview for us.
 */
export function storeUrl(value: string | null | undefined): string | null {
  const url = appleUrl(value ?? undefined);
  if (!url) return null;
  const page = new URL(url);
  page.searchParams.set('app', 'itunes');
  return page.href;
}
const answerOf = (previewUrl: string | null, trackUrl: string | null): PreviewResponse =>
  (previewUrl && trackUrl ? { previewUrl, trackUrl } : { previewUrl: null, trackUrl: null });

// ---- Matching -------------------------------------------------------------------

/** Words that mark another recording of a song. Allowed only when the title we look for has them too. */
const VARIANTS = [
  'live', 'remix', 'mix', 'karaoke', 'instrumental', 'inst', 'cover', 'acoustic', 'a cappella', 'acapella',
  'sped up', 'slowed', 'demo', 'mr', 'tribute', 're:works', 'reworks', 'medley',
];
const variantsIn = (text: string) => {
  const lower = text.normalize('NFKC').toLowerCase();
  return VARIANTS.filter((word) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(lower));
};

let reverseNames: Map<string, string[]> | undefined;
/** Every plain spelling of an artist: the name, its Korean names, and the name whose Korean name it is. */
export function artistSpellings(name: string): Set<string> {
  if (!reverseNames) {
    reverseNames = new Map();
    for (const [key, alias] of Object.entries(KOREAN_NAMES)) {
      for (const word of [alias, ...alias.split(/\s+/)]) {
        const p = plain(word);
        if (p) reverseNames.set(p, [...(reverseNames.get(p) ?? []), key]);
      }
    }
  }
  const spellings = new Set<string>();
  const add = (text: string) => { const p = plain(text); if (p) spellings.add(p); };
  add(name);
  const alias = KOREAN_NAMES[name];
  if (alias) { add(alias); alias.split(/\s+/).forEach(add); }
  for (const key of reverseNames.get(plain(name)) ?? []) {
    add(key);
    const other = KOREAN_NAMES[key];
    if (other) { add(other); other.split(/\s+/).forEach(add); }
  }
  return spellings;
}

/** The names in a credit like "IU & SUGA", "Ed Sheeran, Khalid" or "Zion.T x Crush". */
const creditNames = (credit: string) =>
  [credit, mainArtist(credit), ...mainArtist(credit).split(/\s*(?:&|,|\sand\s|\sx\s|×|\/)\s*/i)].map(plain).filter(Boolean);

export function artistMatches(track: string, firstArtist: string): boolean {
  const wanted = artistSpellings(firstArtist);
  return creditNames(track).some((name) => wanted.has(name));
}

/** 2: the same title. 1: the same title with an allowed suffix like "(feat. …)" or "- Remastered". 0: no. */
export function titleScore(track: string, title: string): 0 | 1 | 2 {
  const extra = variantsIn(track).filter((word) => !variantsIn(title).includes(word));
  if (extra.length > 0) return 0;
  if (plain(track) !== '' && plain(track) === plain(title)) return 2;
  return plainTitle(track) === plainTitle(title) ? 1 : 0;
}

/** The best track for the song, or null. Same title first; among equals, the first that has a usable preview. */
export function bestMatch(tracks: readonly ItunesTrack[], title: string, firstArtist: string): ItunesTrack | null {
  let best: ItunesTrack | null = null;
  let bestScore = 0;
  for (const track of tracks) {
    if (!appleUrl(track.previewUrl) || !appleUrl(track.trackViewUrl) || !artistMatches(track.artistName, firstArtist)) continue;
    const score = titleScore(track.trackName, title);
    if (score > bestScore) { best = track; bestScore = score; }
  }
  return best;
}

// ---- The service ---------------------------------------------------------------

export interface PreviewService {
  /** null when the song is not in the store. Rejects with an UpstreamError when iTunes could not be asked. */
  lookup(songId: string, signal?: AbortSignal): Promise<PreviewResponse | null>;
}

export function createPreviewService({ db, upstream, now = Date.now, countries = PREVIEW_COUNTRIES, stats }: {
  db: Db; upstream: Upstream; now?: () => number; countries?: readonly string[]; stats?: CacheStats;
}): PreviewService {
  const sql = db.sqlite;
  sql.exec(`CREATE TABLE IF NOT EXISTS previews (
    song_id TEXT PRIMARY KEY, preview_url TEXT, track_url TEXT, fetched_at INTEGER NOT NULL
  ) STRICT`);
  const read = sql.prepare('SELECT preview_url, track_url, fetched_at FROM previews WHERE song_id = ?');
  const write = sql.prepare('INSERT OR REPLACE INTO previews (song_id, preview_url, track_url, fetched_at) VALUES (?, ?, ?, ?)');
  const pending = new Map<string, Promise<PreviewResponse>>();

  async function ask(title: string, artist: string, priority: Priority): Promise<PreviewResponse> {
    for (const country of countries) {
      const params = new URLSearchParams({ term: `${artist} ${title}`, media: 'music', entity: 'song', limit: '10', country });
      const answer = await upstream.request(`${ITUNES_SEARCH}?${params}`, { priority });
      const track = bestMatch(tracksOf(answer), title, artist);
      if (track) return answerOf(appleUrl(track.previewUrl), storeUrl(track.trackViewUrl));
    }
    return { previewUrl: null, trackUrl: null };
  }

  async function lookup(songId: string, signal?: AbortSignal): Promise<PreviewResponse | null> {
    const song = db.getSong(songId);
    if (!song || song.title.trim() === '' || song.artist.trim() === '') return null;
    const stored = read.get(songId) as { preview_url: string | null; track_url: string | null; fetched_at: number } | undefined;
    const start = (priority: Priority) => {
      let job = pending.get(songId);
      if (!job) {
        const first = db.songArtists([songId]).get(songId)?.[0]?.name ?? mainArtist(song.artist);
        // Not tied to one caller's signal: a second caller may be waiting for the same answer.
        job = ask(song.title, first, priority).then((answer) => {
          write.run(songId, answer.previewUrl, answer.trackUrl, now());
          return answer;
        }).finally(() => pending.delete(songId));
        pending.set(songId, job);
      }
      return job;
    };
    if (stored && now() - stored.fetched_at < (stored.preview_url ? PREVIEW_TTL.found : PREVIEW_TTL.none)) {
      stats?.hit('previews');
      return answerOf(stored.preview_url, storeUrl(stored.track_url));
    }
    // An old preview address most likely still plays: it answers at once while a new one is asked for in the background.
    // An old "no preview" is asked again before answering, since the song may have one now.
    if (stored?.preview_url) {
      stats?.stale('previews');
      if (!pending.has(songId)) { stats?.refresh('previews'); start('background').catch(() => {}); }
      return answerOf(stored.preview_url, storeUrl(stored.track_url));
    }
    stats?.miss('previews');
    const job = start('user');
    if (!signal) return job;
    return Promise.race([job, new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })]);
  }

  return { lookup };
}
