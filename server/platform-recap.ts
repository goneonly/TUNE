// The recap of a connected ListenBrainz account (docs/impl/v2/2-platform-recap.md): the platform's own statistics when they are
// there, otherwise the public listens counted here. Nothing about the user is stored or logged; a count that is under way is
// kept in memory until it is fetched or nobody asks for it any more.
import { chooseTags, mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import type { PlatformRecap, RecapAnswer, RecapPeriod } from '../src/api/types.ts';
import { ID_PATTERN } from '../src/api/types.ts';
import { playedRecap, vectorizeTags } from '../src/core/index.ts';
import type { PlayedSong, Song } from '../src/core/index.ts';
import type { Catalog } from './catalog.ts';
import {
  LB, RECAP_DEADLINE_MS, RECAP_IDLE_MS, RECAP_JOBS, RECAP_LOOKUPS, RECAP_MATCHES, RECAP_PAGE, RECAP_PAGES, RECAP_STATS_AGE_MS, RECAP_TOP_SONGS, RECAP_WAIT_MS,
} from './config.ts';
import { CONNECT_MESSAGES, ConnectError, trackKey } from './connect.ts';
import type { SongRow, StoredTags } from './db.ts';
import { withAlbumTags } from './evidence.ts';
import { UpstreamError } from './upstream.ts';
import type { Upstream } from './upstream.ts';

/** One song as the platform reports it, with the number of its listens. */
export interface Played {
  id: string | null; title: string; artist: string; artists: { id: string | null; name: string }[]; album: string | null; count: number; last: number;
}

export interface RecapService {
  /** The recap, or how far the counting is. The same question again goes on waiting for the same count. */
  recap(user: string, period: RecapPeriod, signal: AbortSignal): Promise<RecapAnswer>;
}

export interface RecapOptions {
  catalog: Catalog;
  upstream: Upstream;
  /** Resolves after `ms`, or at once when the signal aborts; tests give their own. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const badAnswer = (what: string) => new UpstreamError('bad-response', `bad-response: ${what}`);

const RANGES: Record<RecapPeriod, string> = { month: 'this_month', year: 'this_year', all: 'all_time' };
/** When the period began, in seconds: months and years begin at 0:00 UTC, as in the statistics of ListenBrainz. */
export function periodStart(period: RecapPeriod, now: number): number {
  const at = new Date(now);
  if (period === 'all') return 0;
  return Date.UTC(at.getUTCFullYear(), period === 'month' ? at.getUTCMonth() : 0, 1) / 1000;
}

/** Credited artists of a row: names with ids, else the one name of the credit without its guests. */
function creditsOf(artists: unknown, ids: unknown, credit: string): Played['artists'] {
  const listed = (Array.isArray(artists) ? artists as unknown[] : []).flatMap((a) => {
    const name = isRecord(a) ? text(a.artist_credit_name) : null;
    return name ? [{ id: isRecord(a) && isId(a.artist_mbid) ? a.artist_mbid : null, name }] : [];
  });
  if (listed.length > 0) return listed;
  const known = Array.isArray(ids) ? (ids as unknown[]).filter(isId) : [];
  return [{ id: known.length === 1 ? known[0]! : null, name: mainArtist(credit) }];
}

export interface Stats { songs: Played[]; total: number; from: number; updatedAt: number }
/** GET LB/stats/user/<name>/recordings. Null for a user without statistics (204) or an answer without the times that say what it is about. */
export function parseStats(answer: unknown): Stats | null {
  if (answer === null) return null;
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.recordings)) throw badAnswer('statistics');
  const { payload } = answer;
  if (!Number.isFinite(payload.last_updated) || !Number.isFinite(payload.from_ts)) return null;
  const rows = payload.recordings as unknown[];
  const songs = rows.flatMap((row, i): Played[] => {
    if (!isRecord(row) || !Number.isSafeInteger(row.listen_count) || (row.listen_count as number) <= 0) return [];
    const [title, artist] = [text(row.track_name), text(row.artist_name)];
    if (!title || !artist) return [];
    // The statistics do not say when a song was heard: ties keep the order of the platform.
    return [{
      id: isId(row.recording_mbid) ? row.recording_mbid : null, title, artist, artists: creditsOf(row.artists, row.artist_mbids, artist),
      album: text(row.release_name), count: row.listen_count as number, last: rows.length - i,
    }];
  });
  const total = Number.isSafeInteger(payload.total_recording_count) ? payload.total_recording_count as number : rows.length;
  return { songs, total, from: payload.from_ts as number, updatedAt: (payload.last_updated as number) * 1000 };
}

export interface ListensPage { listens: Played[]; oldest: number | null; first: number }
/** GET LB/user/<name>/listens. oldest: the time of the oldest listen of the page; first: that of the user's very first listen. */
export function parseListensPage(answer: unknown): ListensPage {
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.listens)) throw badAnswer('listens');
  const { payload } = answer;
  let oldest: number | null = null;
  const listens: Played[] = [];
  for (const row of payload.listens as unknown[]) {
    if (!isRecord(row) || !Number.isSafeInteger(row.listened_at) || (row.listened_at as number) <= 0) continue;
    const at = row.listened_at as number;
    oldest = Math.min(oldest ?? at, at);
    const meta = isRecord(row.track_metadata) ? row.track_metadata : {};
    const [title, artist] = [text(meta.track_name), text(meta.artist_name)];
    if (!title || !artist) continue;
    const mapping = isRecord(meta.mbid_mapping) ? meta.mbid_mapping : {};
    const info = isRecord(meta.additional_info) ? meta.additional_info : {};
    listens.push({
      id: isId(mapping.recording_mbid) ? mapping.recording_mbid : isId(info.recording_mbid) ? info.recording_mbid : null,
      title, artist, artists: creditsOf(mapping.artists, mapping.artist_mbids, artist), album: text(meta.release_name), count: 1, last: at,
    });
  }
  return { listens, oldest, first: Number.isFinite(payload.oldest_listen_ts) ? payload.oldest_listen_ts as number : 0 };
}

/** One entry per song (plain title and main artist): counts add up, the newest names stay, an id or an album that is known somewhere is kept. */
export function mergePlayed(list: readonly Played[]): Played[] {
  const songs = new Map<string, Played>();
  for (const one of list) {
    const key = trackKey(one.title, one.artist);
    const known = songs.get(key);
    if (!known) { songs.set(key, { ...one }); continue; }
    const newer = one.last > known.last ? one : known;
    songs.set(key, { ...newer, id: newer.id ?? known.id ?? one.id, album: newer.album ?? known.album ?? one.album, count: known.count + one.count });
  }
  return [...songs.values()];
}

interface Job {
  controller: AbortController;
  step: 'stats' | 'listens' | 'songs';
  counted: number;
  result: PlatformRecap | null;
  error: unknown;
  done: Promise<void>;
  /** Ends the job when nobody has asked for RECAP_IDLE_MS. */
  idle: ReturnType<typeof setTimeout> | undefined;
}

const realSleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
  const timer = setTimeout(finish, ms);
  signal?.addEventListener('abort', finish, { once: true });
});

export function createRecapService({ catalog, upstream, sleep = realSleep }: RecapOptions): RecapService {
  const { db } = catalog;
  /** By user and period; only while a count is under way or waits to be fetched. */
  const jobs = new Map<string, Job>();

  /** What the user is told when nothing at all could be counted. */
  function refusal(error: unknown): ConnectError {
    if (error instanceof ConnectError) return error;
    if (error instanceof UpstreamError) {
      if (error.status === 404) return new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
      if (error.status === 401 || error.status === 403) return new ConnectError(403, 'private', CONNECT_MESSAGES.private);
      if (error.kind === 'busy' || error.kind === 'blocked') return new ConnectError(503, 'rate_limited', CONNECT_MESSAGES.rateLimited);
      if (error.kind === 'aborted') return new ConnectError(503, 'timeout', CONNECT_MESSAGES.timeout);
    }
    return new ConnectError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
  }

  /** The platform's own statistics, when they are about the present period and up to date. Any trouble means: count the listens. */
  async function fromStats(user: string, period: RecapPeriod, stop: AbortSignal): Promise<Stats | null> {
    try {
      const name = encodeURIComponent(user);
      const url = `${LB}/stats/user/${name}/recordings?range=${RANGES[period]}&count=${RECAP_TOP_SONGS}`;
      const stats = parseStats(await upstream.request(url, { priority: 'user', signal: stop, area: 'stats' }));
      if (!stats || (period !== 'all' && Math.abs(stats.from - periodStart(period, catalog.now())) >= 86_400)) return null;
      if (catalog.now() - stats.updatedAt <= RECAP_STATS_AGE_MS) return stats;
      // ListenBrainz does not calculate again for somebody who listens to nothing: old statistics are right when no listen is newer.
      const { listens } = parseListensPage(await upstream.request(`${LB}/user/${name}/listens?count=1`, { priority: 'user', signal: stop }));
      return listens[0] && listens[0].last * 1000 < stats.updatedAt - 86_400_000 ? stats : null;
    } catch {
      return null;
    }
  }

  /** The listens since the period began, newest first, RECAP_PAGES requests at most. */
  async function fromListens(user: string, period: RecapPeriod, job: Job, stop: AbortSignal) {
    const start = periodStart(period, catalog.now());
    const all: Played[] = [];
    let before: number | null = null;
    for (let page = 0; page < RECAP_PAGES; page++) {
      const url = `${LB}/user/${encodeURIComponent(user)}/listens?count=${RECAP_PAGE}${before === null ? '' : `&max_ts=${before}`}`;
      let answer: ListensPage;
      try {
        answer = parseListensPage(await upstream.request(url, { priority: 'user', signal: stop }));
      } catch (error) {
        // What came before counts; without anything there is no recap.
        if (all.length === 0) throw error;
        return { listens: all, capped: true };
      }
      all.push(...answer.listens.filter((listen) => listen.last >= start));
      job.counted = all.length;
      if (answer.oldest === null || answer.oldest < start || answer.oldest <= answer.first || answer.oldest === before) return { listens: all, capped: false };
      before = answer.oldest;
    }
    return { listens: all, capped: true };
  }

  /** Tags and release years of the most played songs, from the store or ④. */
  async function describe(songs: Played[], stop: AbortSignal): Promise<{ played: PlayedSong[]; degraded: boolean }> {
    const top = [...songs].sort((a, b) => b.count - a.count || b.last - a.last || (a.title < b.title ? -1 : 1)).slice(0, RECAP_LOOKUPS);
    const ids = new Map<Played, string>();
    let matches = 0;
    for (const song of top) {
      if (song.id) { ids.set(song, song.id); continue; }
      if (matches++ >= RECAP_MATCHES) continue;
      const words = [plainTitle(song.title), plain(mainArtist(song.artist))].filter((word) => word !== '');
      const row = db.searchSongs(words, 20).find((r) => trackKey(r.title, r.artist) === trackKey(song.title, song.artist));
      if (row) ids.set(song, row.id);
    }
    let degraded = false;
    const wanted = [...new Set(ids.values())];
    try { await catalog.loadSongs(wanted, 'user', stop); } catch { degraded = true; }
    const rows = db.getSongs(wanted);
    const credits = db.songArtists(wanted);
    const known = wanted.filter((id) => rows.get(id)?.tags && credits.get(id)?.length);
    // The same way as in a pool, so that a song has the same genres here and in the graph.
    const tags = chooseTags(new Map(known.map((id) => {
      const stored = JSON.parse(rows.get(id)!.tags!) as StoredTags;
      return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: credits.get(id)![0]!.id }] } }] as const;
    })) as never) as Map<string, Song['tags']>;
    const vectors = vectorizeTags(known.map((id) => ({ id, tags: tags.get(id) ?? [] })));
    const played = songs.map((song): PlayedSong => {
      const id = ids.get(song);
      const row: SongRow | undefined = id === undefined ? undefined : rows.get(id);
      return {
        title: song.title, artist: song.artist, artists: song.artists, album: song.album, count: song.count, last: song.last,
        releaseDate: row?.release_date ?? null, vector: (id !== undefined && vectors.get(id)) || new Map(),
      };
    });
    return { played, degraded };
  }

  async function count(user: string, period: RecapPeriod, job: Job): Promise<PlatformRecap> {
    const stop = AbortSignal.any([job.controller.signal, AbortSignal.timeout(RECAP_DEADLINE_MS)]);
    const stats = await fromStats(user, period, stop);
    let songs: Played[];
    let capped: boolean;
    if (stats) {
      songs = mergePlayed(stats.songs);
      capped = stats.total > stats.songs.length;
    } else {
      job.step = 'listens';
      const found = await fromListens(user, period, job, stop);
      songs = mergePlayed(found.listens);
      capped = found.capped;
    }
    job.step = 'songs';
    job.counted = songs.reduce((sum, song) => sum + song.count, 0);
    const { played, degraded } = await describe(songs, stop);
    return { period, source: stats ? 'stats' : 'listens', songs: songs.length, capped, updatedAt: stats?.updatedAt ?? null, degraded, ...playedRecap(played) };
  }

  function start(key: string, user: string, period: RecapPeriod): Job {
    const job: Job = { controller: new AbortController(), step: 'stats', counted: 0, result: null, error: null, done: Promise.resolve(), idle: undefined };
    job.done = count(user, period, job).then((result) => { job.result = result; }, (error: unknown) => { job.error = refusal(error); });
    jobs.set(key, job);
    return job;
  }

  async function recap(user: string, period: RecapPeriod, signal: AbortSignal): Promise<RecapAnswer> {
    const key = `${user}\u0000${period}`;
    let job = jobs.get(key);
    if (!job) {
      if (jobs.size >= RECAP_JOBS) throw new ConnectError(429, 'busy', CONNECT_MESSAGES.busy);
      job = start(key, user, period);
    }
    const mine = job;
    clearTimeout(mine.idle);
    const waited = new AbortController();
    await Promise.race([mine.done, sleep(RECAP_WAIT_MS, AbortSignal.any([signal, waited.signal]))]);
    waited.abort();
    const forget = () => { clearTimeout(mine.idle); if (jobs.get(key) === mine) jobs.delete(key); };
    if (!signal.aborted && mine.result) { forget(); return { done: true, recap: mine.result }; }
    if (!signal.aborted && mine.error) { forget(); throw mine.error; }
    clearTimeout(mine.idle);
    mine.idle = setTimeout(() => { mine.controller.abort(); forget(); }, RECAP_IDLE_MS);
    mine.idle.unref?.();
    return { done: false, step: mine.step, counted: mine.counted };
  }

  return { recap };
}
