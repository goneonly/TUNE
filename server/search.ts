// Search and the artist lists of the sign-up screen (design doc 5.5).
import { createHash } from 'node:crypto';
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import type { ArtistBrief, ArtistsResponse, SearchMode, SearchResponse, SongBrief } from '../src/api/types.ts';
import { GENRES, KOREAN_NAMES } from '../src/core/index.ts';
import type { GenreId, Taste } from '../src/core/index.ts';
import type { Catalog } from './catalog.ts';
import { TTL } from './config.ts';
import type { ArtistHit, RecordingHit } from './sources.ts';
import { genresFromTags, searchWords } from './db.ts';
import { coverKnown } from './covers.ts';
import type { SongRow } from './db.ts';
import { isPlaceholderArtist, isVariantSong } from './variants.ts';

const MAX_SONGS = 8;
const MAX_ARTISTS_SHOWN = 3;
const MIN_ARTIST_SCORE = 70;
const LOCAL_CANDIDATES = 300;
const ARTIST_SONGS = 10;

const isAbortLike = (error: unknown) =>
  (error instanceof Error && error.name === 'AbortError') || (typeof error === 'object' && error !== null && (error as { kind?: string }).kind === 'aborted');

const GENRE_IDS = new Set<string>(GENRES.map(({ id }) => id));
const parseGenres = (json: string | null): GenreId[] => {
  if (!json) return [];
  try {
    return (JSON.parse(json) as string[]).filter((id): id is GenreId => GENRE_IDS.has(id));
  } catch { return []; }
};

const compareKeys = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};

// ---- What is worth asking for

const JAMO = /^[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff]$/u;
const ONE_IS_ENOUGH = /^(?:[\uac00-\ud7a3]|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana})$/u;

/** Text made only of symbols, emoji or one jamo means nothing; the outside services also need 2 letters (1 for Hangul, Han or kana). */
export function worthSearching(q: string, mode: SearchMode): boolean {
  const letters = [...plain(q)];
  if (letters.length === 0) return false;
  if (letters.length === 1 && JAMO.test(letters[0]!)) return false;
  if (mode === 'local' || letters.length >= 2) return true;
  return ONE_IS_ENOUGH.test(letters[0]!);
}

// ---- Korean names of artists: the outside song search only knows the names in Latin letters

const KOREAN_TO_ENGLISH = new Map<string, string>();
const ENGLISH_TO_KOREAN = new Map<string, string>();
for (const [english, korean] of Object.entries(KOREAN_NAMES)) {
  const parts = korean.split(' ');
  const names = [korean, ...(parts.length <= 2 ? parts : [])].map(plain).filter((name) => [...name].length >= 2);
  for (const name of names) if (!KOREAN_TO_ENGLISH.has(name)) KOREAN_TO_ENGLISH.set(name, english);
  ENGLISH_TO_KOREAN.set(plain(english), plain(korean));
}

/** The query with each known Korean artist name (one word or two) replaced by the artist's name in Latin letters; null when none is. */
export function withEnglishArtists(q: string): string | null {
  const tokens = q.trim().split(/\s+/).filter((token) => token !== '');
  const out: string[] = [];
  let changed = false;
  for (let i = 0; i < tokens.length; i++) {
    const two = i + 1 < tokens.length ? KOREAN_TO_ENGLISH.get(plain(tokens[i]! + tokens[i + 1]!)) : undefined;
    const one = KOREAN_TO_ENGLISH.get(plain(tokens[i]!));
    if (two !== undefined) { out.push(two); i++; changed = true; }
    else if (one !== undefined) { out.push(one); changed = true; }
    else out.push(tokens[i]!);
  }
  return changed ? out.join(' ') : null;
}

/** Text of an artist credit that a query word may be found in: the credit, and the Korean names of the artists in it. */
function artistText(credit: string): string {
  const korean = credit.split(/\s(?:feat\.?|ft\.?|featuring|with|x|&|and)\s|[,;/&]/i)
    .map((part) => ENGLISH_TO_KOREAN.get(plain(part))).filter((name): name is string => name !== undefined);
  return [plain(credit), ...korean].join(' ');
}

/**
 * The key of an outside answer in the store (design doc 4.3): the mode and the query as the service gets it, in
 * NFKC lower case with single spaces. Hashed, so that the file holds no list of what was searched.
 */
export function searchKey(mode: 'songs' | 'artists', query: string): string {
  const normal = query.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
  return createHash('sha256').update(`${mode}\u0000${normal}`).digest('hex');
}

export interface SearchService {
  search(q: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse>;
  artistSongs(artistId: string, signal?: AbortSignal): Promise<SongBrief[]>;
  artists(genres: Taste['genres'], limit: number): ArtistsResponse;
}

export function createSearch(catalog: Catalog): SearchService {
  const { db } = catalog;

  /**
   * The outside answer for a query: stored for TTL.search, else asked for (user first) and stored. When asking fails,
   * an older stored answer is used; with none, the failure goes to the caller. Failures are never stored.
   */
  async function outside<T>(mode: 'songs' | 'artists', query: string, ask: () => Promise<T>): Promise<T> {
    const key = searchKey(mode, query);
    const stored = db.getSearch(key);
    if (stored && catalog.now() - stored.fetchedAt < TTL.search) {
      catalog.stats.hit('search');
      return stored.hits as T;
    }
    catalog.stats.miss('search');
    try {
      const hits = await ask();
      db.saveSearch(key, mode, hits, catalog.now());
      return hits;
    } catch (error) {
      if (stored && !isAbortLike(error)) return stored.hits as T;
      throw error;
    }
  }

  const brief = (row: SongRow): SongBrief => ({
    id: row.id, title: row.title, artist: row.artist, ...(coverKnown(row, catalog.now()) ? { cover: true } : {}),
  });

  function localSongs(q: string, english: string | null = null): SongRow[] {
    const rows = db.searchSongs(searchWords(q), LOCAL_CANDIDATES);
    if (!english) return rows;
    const ids = new Set(rows.map((row) => row.id));
    return [...rows, ...db.searchSongs(searchWords(english), LOCAL_CANDIDATES).filter((row) => !ids.has(row.id))];
  }

  /**
   * Songs that hold every word of the query come first; then the song itself before covers, remixes and the like
   * (unless the query asks for them); then the exact title (once the artist's words are set aside); then songs whose
   * artist holds the words of the query that the title does not; then the title that starts with it, then more listens.
   */
  function rankSongs(q: string, rows: SongRow[], alternative?: string | null): SongBrief[] {
    const forms = [q, ...(alternative ? [alternative] : [])].map((form) => ({ whole: plain(form), words: searchWords(form) }));
    const keyOf = (row: SongRow) => {
      const title = plain(row.title);
      const core = plainTitle(row.title); // without "(강남스타일)", "- Remastered", "feat. ..."
      const artist = artistText(row.artist);
      let best: number[] | undefined;
      for (const { whole, words } of forms) {
        const inTitle = (word: string) => title.includes(word);
        const missing = words.filter((word) => !inTitle(word) && !artist.includes(word)).length;
        const byArtist = words.filter((word) => !inTitle(word) && artist.includes(word));
        const rest = words.filter((word) => !byArtist.includes(word)).join('');
        const exact = (text: string) => whole !== '' && (text === whole || (rest !== '' && text === rest));
        const grade = exact(title) || exact(core) ? 0
          : whole !== '' && (title.startsWith(whole) || artist.startsWith(whole) || (rest !== '' && title.startsWith(rest))) ? 1 : 2;
        // A song named exactly what was typed ("karma police" → Radiohead's song) beats songs by an artist of that name.
        const key = [missing > 0 ? 1 : 0, isVariantSong(row, q) ? 1 : 0, grade === 0 ? 0 : 1, byArtist.length > 0 ? 0 : 1, grade];
        if (!best || compareKeys(key, best) < 0) best = key;
      }
      return best!;
    };
    const ordered = rows.map((row) => ({ row, key: keyOf(row) })).sort((a, b) => {
      return compareKeys(a.key, b.key) || (b.row.listens ?? 0) - (a.row.listens ?? 0) || (a.row.id < b.row.id ? -1 : 1);
    });
    const seen = new Set<string>();
    const result: SongBrief[] = [];
    for (const { row } of ordered) {
      const key = `${plainTitle(row.title)}\u0000${plain(mainArtist(row.artist))}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(brief(row));
      if (result.length >= MAX_SONGS) break;
    }
    return result;
  }

  const artistBrief = (row: { id: string; name: string; genres: string | null }): ArtistBrief =>
    ({ id: row.id, name: row.name, genres: parseGenres(row.genres) });

  /** The query is the name of the artist, in Latin letters or (for the artists in KOREAN_NAMES) in Korean. */
  const isNamed = (name: string, whole: string) => plain(name) === whole || (KOREAN_TO_ENGLISH.has(whole) && plain(KOREAN_TO_ENGLISH.get(whole)!) === plain(name));

  function rankArtists(q: string, rows: { id: string; name: string; genres: string | null; listens: number; remote?: number }[]) {
    const whole = plain(q);
    const seen = new Set<string>();
    return rows.filter((row) => row.name !== '' && !isPlaceholderArtist(row.name) && !seen.has(row.id) && seen.add(row.id))
      .sort((a, b) =>
        Number(isNamed(b.name, whole)) - Number(isNamed(a.name, whole))
        || (b.listens - a.listens) || (Number(b.genres !== null) - Number(a.genres !== null))
        || ((b.remote ?? 0) - (a.remote ?? 0)) || (a.name < b.name ? -1 : 1))
      // Two MusicBrainz entries with the same name look identical on screen: only the one with more known about it stays.
      .filter((row, i, all) => all.findIndex((other) => plain(other.name) === plain(row.name)) === i)
      .slice(0, MAX_ARTISTS_SHOWN).map(artistBrief);
  }

  async function search(q: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse> {
    if (!worthSearching(q, mode)) return { songs: [], artists: [] };
    // A known Korean artist name is asked for by its name in Latin letters; what is stored is searched with both.
    const english = withEnglishArtists(q);
    const outsideQuery = english ?? q;
    const words = searchWords(q);
    // The service also matches on loose spellings and on single alias words ("hype boy" → Bob Dylan via "Boy Dylan",
    // "IU" → Kali Uchis), and its scores are relative (the first is always 100). An artist stays only if a word of the
    // query is in its name, or one of its names or aliases is the whole query ("jannabi" → 잔나비).
    const queryWords = [...new Set([...words, ...searchWords(outsideQuery)])].filter((word) => word.length >= 2);
    const wholeQueries = [plain(q), plain(outsideQuery)].filter((form) => form !== '');
    const namesQuery = (hit: { name: string; aliases?: string[] }) => {
      const own = plain(hit.name);
      // Word by word: "IU" must not match the middle of "Kali Uchis" or "Pastorius".
      const nameWords = searchWords(hit.name).filter((word) => word.length >= 2);
      const shares = nameWords.some((name) => queryWords.some((word) => name.startsWith(word) || word.startsWith(name)));
      if (own !== '' && (shares || wholeQueries.includes(own))) return true;
      return (hit.aliases ?? []).some((alias) => { const a = plain(alias); return a !== '' && wholeQueries.includes(a); });
    };
    // What is stored is found by any part of the name; a name that holds a word of the query only in its middle
    // ("iu" in "Kali Uchis") is dropped. A stored artist found by its Korean name stays.
    const midWord = (name: string) => !namesQuery({ name }) && queryWords.some((word) => plain(name).includes(word));
    const localArtists = [...db.searchArtists(words, 20), ...(english ? db.searchArtists(searchWords(english), 20) : [])]
      .filter((row) => !midWord(row.name))
      .map((row) => ({ ...row, remote: 0 }));
    if (mode === 'local') {
      return { songs: rankSongs(q, localSongs(q, english), english), artists: rankArtists(q, localArtists) };
    }
    if (mode === 'songs') {
      let rows = localSongs(q, english);
      try {
        const hits = await outside<RecordingHit[]>('songs', outsideQuery,
          () => catalog.sources.searchRecordings(outsideQuery, { priority: 'user', signal }));
        db.addNamedSongs(hits);
        const ids = new Set(rows.map((row) => row.id));
        const extra = [...db.getSongs(hits.map((hit) => hit.id)).values()].filter((row) => !ids.has(row.id) && !row.meta_missing);
        rows = [...rows, ...extra];
        await catalog.loadListens(rows.map((row) => row.id), 'user', signal);
        rows = [...db.getSongs(rows.map((row) => row.id)).values()];
      } catch {
        // The services are out of reach: what we have stored is the answer.
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
      return { songs: rankSongs(q, rows, english), artists: [] };
    }
    let found = localArtists;
    try {
      // The whole answer is stored; what fits this query is chosen each time.
      const hits = (await outside<ArtistHit[]>('artists', outsideQuery,
        () => catalog.sources.searchArtists(outsideQuery, { priority: 'user', signal })))
        .filter((hit) => hit.score >= MIN_ARTIST_SCORE && !isPlaceholderArtist(hit.name) && namesQuery(hit));
      for (const hit of hits) {
        const tags = genresFromTags(hit.tags);
        db.upsertArtist(hit.id, hit.name, tags.length > 0 ? tags : null);
      }
      const stored = db.getArtists(hits.map((hit) => hit.id));
      found = [...found, ...hits.flatMap((hit) => {
        const row = stored.get(hit.id);
        return row ? [{ ...row, listens: 0, remote: hit.score }] : [];
      })];
    } catch {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    }
    return { songs: [], artists: rankArtists(q, found) };
  }

  async function artistSongs(artistId: string, signal?: AbortSignal): Promise<SongBrief[]> {
    const ids = await catalog.topSongs(artistId, ARTIST_SONGS, 'user', signal);
    const rows = db.getSongs(ids);
    return ids.flatMap((id) => (rows.has(id) ? [brief(rows.get(id)!)] : []));
  }

  function artists(genres: Taste['genres'], limit: number): ArtistsResponse {
    // Chosen genres, stronger first, then in the order of GENRES.
    const wanted = GENRES.map(({ id }) => id).filter((id) => genres[id]).sort((a, b) => genres[b]! - genres[a]!);
    const all = db.artistsWithSongs().filter((row) => row.name !== '' && !isPlaceholderArtist(row.name)).map((row) => {
      const own = parseGenres(row.genres);
      const fit = wanted.reduce((sum, genre) => sum + (own.includes(genre) ? genres[genre]! : 0), 0);
      return { row, fit, own };
    });
    all.sort((a, b) => b.fit - a.fit || b.row.listens - a.row.listens || (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0)
      || (a.row.id < b.row.id ? -1 : 1));
    // Artists that fit come first; the rest follow by listens, so a short list is filled up.
    if (wanted.length < 2) return { artists: all.slice(0, limit).map(({ row }) => artistBrief(row)) };
    // One line per chosen genre in the order above; a genre of strength 2 gives two artists a round, strength 1 one.
    // An artist that fits several genres stands in several lines (and comes early in each, by its fit) but is taken once.
    const lines = wanted.map((genre) => ({ genre, items: all.filter((x) => x.own.includes(genre)), next: 0 }));
    const taken = new Set<string>();
    const out: typeof all = [];
    let moved = true;
    while (out.length < limit && moved) {
      moved = false;
      for (const line of lines) {
        for (let k = 0; k < genres[line.genre]! && out.length < limit; k++) {
          while (line.next < line.items.length && taken.has(line.items[line.next]!.row.id)) line.next++;
          const item = line.items[line.next];
          if (!item) break;
          taken.add(item.row.id); out.push(item); line.next++; moved = true;
        }
      }
    }
    // Then the artists of no chosen genre, in the old order.
    for (const item of all) { if (out.length >= limit) break; if (!taken.has(item.row.id)) { taken.add(item.row.id); out.push(item); } }
    return { artists: out.map(({ row }) => artistBrief(row)) };
  }

  return { search, artistSongs, artists };
}
