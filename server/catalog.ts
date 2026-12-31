// "Use what is stored, fetch what is not" (design doc 5.2). The only place that mixes the store and the services.
import { plainTitle, regionOf } from '../scripts/select.mjs';
import { ARTIST_PAGE, ARTIST_PART, METADATA_BATCH, POPULARITY_BATCH, PREPARED_LISTS, TTL } from './config.ts';
import { createStats } from './cache.ts';
import type { CacheArea, CacheStats } from './cache.ts';
import { genresFromTags } from './db.ts';
import type { Db, RawTag, SongInfo, SongRow } from './db.ts';
import { createSources } from './sources.ts';
import type { ArtistNames } from './same-artist.ts';
import type { Ranking } from './ranking.ts';
import type { TasteModel } from './taste-model.ts';
import type { RecordingMetadata, SimilarRow, Sources } from './sources.ts';
import { isAbort, isEarly, RANK, UpstreamError } from './upstream.ts';
import type { Early, Priority, Upstream } from './upstream.ts';

export interface SimilarEntry { id: string; score: number }

export interface Catalog {
  /**
   * ② Songs listened to together with this one, best first. Stored when fresh, else fetched; an old list when fetching fails.
   * What work ahead brings is only laid ready: it counts as stored from the moment somebody else asks for it. So a pool is the same with
   * and without work ahead, only sooner.
   */
  similar(id: string, priority: Priority, signal?: AbortSignal): Promise<SimilarEntry[]>;
  /** No network. A list of any age, or null when we never had one. */
  cachedSimilar(id: string): SimilarEntry[] | null;
  /** ④ for the songs that are not stored (or too old), 100 at a time. */
  loadSongs(ids: readonly string[], priority: Priority, signal?: AbortSignal): Promise<void>;
  /** Those of the songs that loadSongs would let a user wait for. No network. */
  lacking(ids: readonly string[]): string[];
  /** ⑤ for the songs without a listen count (or too old), 1000 at a time. */
  /** listeners: also for songs whose listens are known, but not by how many people. */
  loadListens(ids: readonly string[], priority: Priority, signal?: AbortSignal, listeners?: boolean): Promise<void>;
  /** ⑦ + ⑤: the most listened songs of an artist, one per title. byListeners: those that most people know first (fameOf). */
  topSongs(artistId: string, count: number, priority: Priority, signal?: AbortSignal, byListeners?: boolean): Promise<string[]>;
  /**
   * For an artist that somebody looks for. topSongs knows 100 recordings that are on no compilation, so it misses the hits, which are on
   * "best of" albums. This brings those (one request; the promise waits for it and never fails), then all recordings of the artist and
   * their listens in the background. Does nothing when they are there.
   */
  completeArtist(artistId: string): Promise<void>;
  /** ③ Similar artists, most similar first. */
  similarArtists(artistId: string, priority: Priority, signal?: AbortSignal): Promise<string[]>;

  /** How many requests of the priorities 'ahead' and 'likely' may still go out. pool.ts sets it for every round; none without it. */
  ahead: { left: number };
  likely: { left: number };

  /** The rest of the server reads and writes the same store and calls the same services. */
  db: Db;
  sources: Sources;
  now(): number;
  /** Songs that stand for a genre (bootstrap.json), best first. */
  genreSeeds: Record<string, string[]>;
  /** The shipped songs of each small genre (small-seeds.ts), best first. */
  smallSeeds: Record<string, string[]>;
  /** The names of the shipped artists (same-artist.ts). */
  artistNames: ArtistNames;
  /** The learned songs (taste-model.ts), when there are any, and what was learned about choosing among them (ranking.ts). */
  model?: TasteModel;
  ranking?: Ranking;
  /** Hit, stale and miss counters (server/cache.ts), shared with search, previews and covers. */
  stats: CacheStats;
}

export interface CatalogOptions {
  db: Db;
  upstream: Upstream;
  now?: () => number;
  genreSeeds?: Record<string, string[]>;
  smallSeeds?: Record<string, string[]>;
  artistNames?: ArtistNames;
  model?: TasteModel;
  ranking?: Ranking;
  stats?: CacheStats;
}

const MAX_STORED_TAGS = 30;

/** What we keep of ④ (design doc 4.1): the songs's tags and the genres of each artist. */
export function toSongInfo(id: string, meta: RecordingMetadata): SongInfo {
  const best = (list: RawTag[]) => [...list].sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1)).slice(0, MAX_STORED_TAGS);
  const artistTags = meta.tag.artist;
  const albumTags = best(meta.tag.release_group ?? []);
  const owned = artistTags.some((t) => t.artist_mbid !== undefined);
  return {
    id,
    title: meta.recording.name,
    artist: meta.artist.name,
    releaseDate: meta.recording.first_release_date ?? (meta.release?.year ? String(meta.release.year) : null),
    album: meta.release?.name ?? null,
    coverRelease: meta.release?.caa_release_mbid ?? null,
    coverId: meta.release?.caa_id ?? null,
    releaseGroup: meta.release?.release_group_mbid ?? null,
    lengthMs: meta.recording.length ?? null,
    region: regionOf(meta as never),
    tags: { recording: best(meta.tag.recording), artist: best(artistTags), ...(albumTags.length > 0 ? { release_group: albumTags } : {}) },
    performers: meta.performers ?? [],
    artists: meta.artist.artists.map((artist) => {
      const mine = owned ? artistTags.filter((t) => t.artist_mbid === artist.artist_mbid)
        : meta.artist.artists.length === 1 ? artistTags : null;
      return { id: artist.artist_mbid, name: artist.name, genres: mine === null ? null : genresFromTags(mine) };
    }),
  };
}

const byIdOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const aborted = () => new DOMException('aborted', 'AbortError');

/**
 * Batched requests for many ids (④ and ⑤) where one id is never asked for twice at the same time: an id that is
 * already on its way is waited for instead. What is urgent does not wait for a request of a lower kind that still
 * stands in the line (that one may sit behind other requests); it asks itself.
 */
function createBatchLoader(size: number, fetchBatch: (batch: string[], priority: Priority, signal: AbortSignal | undefined, onLeave: () => void) => Promise<void>) {
  interface Job { done: Promise<void>; priority: Priority; left: boolean }
  const jobs = new Map<string, Job>();
  const urgent = (priority: Priority) => priority === 'user' || priority === 'likely';
  /** Resolves with the first failure of this caller's own batches, or undefined. */
  async function run(ids: readonly string[], priority: Priority, signal?: AbortSignal, join = true): Promise<unknown> {
    const joined: Promise<void>[] = [];
    const own: string[] = [];
    for (const id of ids) {
      const job = join ? jobs.get(id) : undefined;
      if (job && (!urgent(priority) || job.left || RANK[job.priority] <= RANK[priority])) joined.push(job.done);
      else own.push(id);
    }
    let failure: unknown;
    const work: Promise<void>[] = [];
    for (let i = 0; i < own.length; i += size) {
      const batch = own.slice(i, i + size);
      let left = false;
      const request = signal?.aborted ? Promise.reject(aborted()) : fetchBatch(batch, priority, signal, () => { left = true; });
      const job: Job = { done: request.then(() => {}, () => {}), priority, get left() { return left; } };
      for (const id of batch) jobs.set(id, job);
      void job.done.then(() => { for (const id of batch) if (jobs.get(id) === job) jobs.delete(id); });
      work.push(request.catch((error: unknown) => { failure ??= error; }));
    }
    await Promise.all([...work, ...joined]);
    return failure;
  }
  return { run, busy: (id: string) => jobs.has(id) };
}

/**
 * How well known a song is: by how many people listened to it, and a little by how often. Listens alone put a side track of a few very busy fans
 * first (BTS: "2.0" before Dynamite); listeners alone put the first tracks of an album before its hits (Lady Gaga: Boys Boys Boys before Bad Romance).
 */
export const fame = (listens: number, listeners: number) => listens * listeners ** 2;

/**
 * The value to put these songs in order by: fame, or only the listens while the listeners of some are not known.
 * best: those that are known are the best known ones (famous.ts), so the others stand behind them.
 */
export function fameOf(rows: readonly Pick<SongRow, 'listens' | 'listeners'>[], best = false) {
  // A song that was only just found has neither number yet: it says nothing against the others.
  const known = best || rows.every((row) => row.listeners !== null || row.listens === null);
  return (row: Pick<SongRow, 'listens' | 'listeners'>) => (known ? fame(row.listens ?? 0, row.listeners ?? 0) : row.listens ?? 0);
}

export function createCatalog({ db, upstream, now = Date.now, genreSeeds = {}, smallSeeds = {}, artistNames = new Map(), model, ranking, stats = createStats() }: CatalogOptions): Catalog {
  const ahead = { left: 0 };
  const likely = { left: 0 };
  const sources = createSources({
    ...upstream,
    request(url, options) {
      if (isEarly(options.priority) && (options.priority === 'ahead' ? ahead : likely).left-- <= 0) return Promise.reject(new UpstreamError('busy', 'busy: enough work ahead'));
      return upstream.request(url, options);
    },
  });
  const refreshing = new Set<string>();

  /** Stale-while-revalidate: one background refresh per key at a time; its failure keeps the old data. */
  function refreshInBackground(area: CacheArea, key: string, work: () => Promise<unknown>) {
    if (refreshing.has(key)) return;
    refreshing.add(key);
    stats.refresh(area);
    void Promise.resolve().then(work).catch(() => {}).finally(() => refreshing.delete(key));
  }

  async function fetchList(id: string, priority: Priority, signal?: AbortSignal) {
    db.saveList(id, await sources.similarRecordings(id, { priority, signal }), now());
  }

  /** Lists that work ahead brought and nobody has asked for yet, the oldest first. In memory: losing them costs only time. */
  const ready = new Map<string, { rows: SimilarRow[]; at: number }>();
  const entriesOf = (rows: readonly SimilarRow[]) => rows.map(({ id, score }) => ({ id, score }));

  async function similarAhead(id: string, priority: Early, signal?: AbortSignal) {
    const stored = cachedSimilar(id);
    if (stored) return stored;
    const known = ready.get(id);
    if (known) return entriesOf(known.rows);
    const rows = await sources.similarRecordings(id, { priority, signal });
    if (!db.getListState(id)) {
      db.addNamedSongs(rows.flatMap((row) => (row.title && row.artist ? [{ id: row.id, title: row.title, artist: row.artist }] : [])));
      ready.set(id, { rows, at: now() });
      if (ready.size > PREPARED_LISTS) ready.delete([...ready.keys()][0]!);
    }
    return entriesOf(rows);
  }

  async function similar(id: string, priority: Priority, signal?: AbortSignal) {
    if (isEarly(priority)) return similarAhead(id, priority, signal);
    const laid = ready.get(id);
    if (laid) {
      ready.delete(id);
      if (!db.getListState(id) && now() - laid.at < TTL.similarEmpty) db.saveList(id, laid.rows, laid.at);
    }
    const state = db.getListState(id);
    if (state && now() - state.fetchedAt < (state.size > 0 ? TTL.similar : TTL.similarEmpty)) {
      if (priority === 'user') stats.hit('lists');
      return db.getList(id);
    }
    // An old list answers a user at once; a background call is the refresh itself.
    if (state && priority === 'user') {
      stats.stale('lists');
      refreshInBackground('lists', `list:${id}`, () => fetchList(id, 'background'));
      return db.getList(id);
    }
    if (priority === 'user') stats.miss('lists');
    try {
      await fetchList(id, priority, signal);
      return db.getList(id);
    } catch (error) {
      if (state && !signal?.aborted && !isAbort(error)) return db.getList(id); // an old list is better than none
      throw error;
    }
  }

  const cachedSimilar = (id: string) => (db.getListState(id) ? db.getList(id) : null);

  const songNeedsInfo = (row: SongRow | undefined) => {
    if (!row || row.meta_at === null) return true;
    return now() - row.meta_at > (row.meta_missing ? TTL.songMissing : TTL.song);
  };
  /**
   * Old information that a caller has to wait for anyway: none at all, "unknown" (a song that may exist now), and a
   * song stored without any release, like part of the shipped songs (db.ts importBootstrap), so that the first pool
   * that needs it gets its album, cover and year. Other old information is used while it is refreshed.
   */
  const mustWait = (row: SongRow | undefined) =>
    !row || row.meta_at === null || row.meta_missing === 1 || (row.album === null && row.cover_release === null && row.release_group === null);

  const songLoader = createBatchLoader(METADATA_BATCH, async (batch, priority, signal, onLeave) => {
    const found = await sources.recordingMetadata(batch, { priority, signal, onLeave });
    const at = now();
    const absent: string[] = [];
    for (const [id, meta] of found) {
      if (meta === null) absent.push(id);
      else db.saveSongInfo(toSongInfo(id, meta), at);
    }
    db.markSongsMissing(absent, at);
  });

  /** Splits what is old into what must be waited for and what is refreshed in the background (stale-while-revalidate). */
  function plan<T>(area: CacheArea, ids: readonly string[], priority: Priority, rows: Map<string, T>,
    old: (row: T | undefined) => boolean, wait: (row: T | undefined) => boolean, batch: number) {
    const first: string[] = [];
    const later: string[] = [];
    for (const id of ids) {
      const row = rows.get(id);
      if (!old(row)) { if (priority === 'user') stats.hit(area); continue; }
      if (priority === 'background' || wait(row)) { first.push(id); if (priority === 'user') stats.miss(area); }
      else { later.push(id); if (priority === 'user') stats.stale(area); }
    }
    // Old songs that fit in the batches that are sent anyway go along for free.
    const room = first.length === 0 ? 0 : Math.ceil(first.length / batch) * batch - first.length;
    // Work ahead renews nothing: that is for when somebody really asks.
    return { now: [...first, ...later.slice(0, room)], later: isEarly(priority) ? [] : later.slice(room) };
  }

  function lacking(ids: readonly string[]) {
    const rows = db.getSongs(ids);
    return [...new Set(ids)].filter((id) => songNeedsInfo(rows.get(id)) && mustWait(rows.get(id)));
  }

  async function loadSongs(ids: readonly string[], priority: Priority, signal?: AbortSignal) {
    const unique = [...new Set(ids)];
    const { now: wanted, later } = plan('songs', unique, priority, db.getSongs(unique), songNeedsInfo, mustWait, METADATA_BATCH);
    if (later.length > 0) refreshInBackground('songs', `songs:${later.join()}`, () => songLoader.run(later, 'background'));
    if (wanted.length === 0) return;
    let failure = await songLoader.run(wanted, priority, signal);
    // A song that someone else's request was bringing and did not bring (it was cancelled or failed): ask ourselves.
    const left = () => { const after = db.getSongs(wanted); return wanted.filter((id) => after.get(id)?.meta_at == null); };
    if (failure === undefined && !signal?.aborted && left().length > 0) failure = await songLoader.run(left(), priority, signal, false);
    if (failure === undefined && signal?.aborted) failure = aborted();
    if (failure === undefined) return;
    // Old information (or "unknown") is good enough; only a song we have nothing for makes this a failure.
    if (left().length > 0) throw failure;
  }

  const listenLoader = createBatchLoader(POPULARITY_BATCH, async (batch, priority, signal, onLeave) => {
    const found = await sources.popularity(batch, { priority, signal, onLeave });
    db.setListens(batch.map((id) => [id, found.get(id)?.listens ?? null, found.get(id)?.listeners ?? 0] as const), now());
  });

  async function loadListens(ids: readonly string[], priority: Priority, signal?: AbortSignal, listeners = false) {
    const rows = db.getSongs([...new Set(ids)]);
    const known = new Map([...rows].filter(([, row]) => !row.meta_missing));
    const sorted = [...known.keys()].sort(byIdOrder);
    const unknown = (row: SongRow) => row.listens_at === null || (listeners && row.listeners === null);
    const { now: wanted, later } = plan('listens', sorted, priority, known,
      (row) => unknown(row!) || now() - row!.listens_at! > TTL.listens, (row) => unknown(row!), POPULARITY_BATCH);
    if (later.length > 0) refreshInBackground('listens', `listens:${later.join()}`, () => listenLoader.run(later, 'background'));
    if (wanted.length === 0) return;
    let failure = await listenLoader.run(wanted, priority, signal);
    const left = () => { const after = db.getSongs(wanted); return wanted.filter((id) => after.get(id)?.listens_at == null); };
    if (failure === undefined && !signal?.aborted && left().length > 0) failure = await listenLoader.run(left(), priority, signal, false);
    if (failure === undefined && signal?.aborted) failure = aborted();
    if (failure === undefined) return;
    if (left().length > 0) throw failure;
  }

  /** One song per title, the most listened one; best first. */
  const bestPerTitle = (rows: SongRow[]) => {
    const byTitle = new Map<string, SongRow>();
    for (const row of rows) {
      const key = plainTitle(row.title);
      const known = byTitle.get(key);
      const better = !known || (row.listens ?? 0) > (known.listens ?? 0) || ((row.listens ?? 0) === (known.listens ?? 0) && row.id < known.id);
      if (better) byTitle.set(key, row);
    }
    return [...byTitle.values()].sort((a, b) => (b.listens ?? 0) - (a.listens ?? 0) || byIdOrder(a.id, b.id));
  };

  async function fetchArtistSongs(artistId: string, priority: Priority, signal?: AbortSignal) {
    const recordings = await sources.artistRecordings(artistId, { priority, signal });
    db.addNamedSongs(recordings);
    db.setTopAt(artistId, now());
  }

  /** ⑦ with a question of our own: one request, the songs are stored. Returns how many recordings fit the question (at most ARTIST_PAGE come). */
  async function fetchRecordings(query: string, priority: Priority): Promise<number> {
    const { recordings, total } = await sources.recordingsFor(query, { priority });
    db.addNamedSongs(recordings);
    return total;
  }

  /**
   * A list that is too long for one request, in parts by the first digit of the recording ids, which are random. Not by offset: the
   * recordings of an artist all fit equally well, so their order differs from request to request and a page misses some.
   */
  function partsOf(total: number): string[] {
    if (total <= ARTIST_PAGE) return [];
    let parts = 2;
    while (parts < 16 && total / parts > ARTIST_PART) parts *= 2;
    const size = 16 / parts;
    return Array.from({ length: parts }, (_, i) => Array.from({ length: size }, (_, k) => `${(i * size + k).toString(16)}*`).join(' OR '));
  }

  /** The artists whose best known songs are on their way. */
  const hitsComing = new Map<string, Promise<void>>();

  function completeArtist(artistId: string): Promise<void> {
    const known = db.getArtistParts(artistId);
    const fresh = known !== undefined && now() - known.at < TTL.top;
    if (fresh && known.total !== null && known.next >= partsOf(known.total).length) return Promise.resolve();
    const coming = hitsComing.get(artistId);
    if (coming) return coming;
    const hits = fresh ? Promise.resolve() : fetchRecordings(`arid:${artistId} AND status:official AND secondarytype:compilation`, 'user')
      .then(() => { db.setArtistParts(artistId, now(), 0, null); });
    const settled = hits.catch(() => {}).finally(() => hitsComing.delete(artistId));
    hitsComing.set(artistId, settled);
    refreshInBackground('artistSongs', `all:${artistId}`, async () => {
      await hits;
      const at = db.getArtistParts(artistId)?.at ?? now();
      try {
        // Without the filters: a well-known song may only be on a release that is not official.
        let total = fresh ? known.total : null;
        if (total === null) {
          total = await fetchRecordings(`arid:${artistId}`, 'background');
          db.setArtistParts(artistId, at, 0, total);
        }
        const parts = partsOf(total);
        for (let i = fresh ? known.next : 0; i < parts.length; i++) {
          await fetchRecordings(`arid:${artistId} AND rid:(${parts[i]})`, 'background');
          db.setArtistParts(artistId, at, i + 1, total);
        }
      } finally {
        await loadListens(db.songsOfArtist(artistId).map((row) => row.id), 'background', undefined, true);
      }
    });
    return settled;
  }

  async function topSongs(artistId: string, count: number, priority: Priority, signal?: AbortSignal, byListeners = false) {
    const artist = db.getArtists([artistId]).get(artistId);
    const fresh = artist?.top_at != null && now() - artist.top_at < TTL.top;
    let rows = bestPerTitle(db.songsOfArtist(artistId));
    if (rows.length >= count) {
      if (priority === 'user') (fresh ? stats.hit : stats.stale)('artistSongs');
      if (!fresh && !isEarly(priority)) refreshInBackground('artistSongs', `top:${artistId}`, () => fetchArtistSongs(artistId, 'background'));
    } else if (!fresh) {
      if (priority === 'user') stats.miss('artistSongs');
      try {
        await fetchArtistSongs(artistId, priority, signal);
        rows = bestPerTitle(db.songsOfArtist(artistId));
      } catch (error) {
        if (rows.length === 0) throw error;
      }
    }
    if (rows.length > 0) {
      try {
        // All songs, not only one per title: the title that wins is the one that was listened to most.
        await loadListens(db.songsOfArtist(artistId).map((row) => row.id), priority, signal, byListeners);
      } catch (error) {
        if (signal?.aborted) throw error;
      }
      rows = bestPerTitle(db.songsOfArtist(artistId));
    }
    if (byListeners) {
      const value = fameOf(rows);
      rows.sort((a, b) => value(b) - value(a) || (b.listens ?? 0) - (a.listens ?? 0) || byIdOrder(a.id, b.id));
    }
    return rows.slice(0, count).map((row) => row.id);
  }

  async function similarArtists(artistId: string, priority: Priority, signal?: AbortSignal) {
    const stored = db.getSimilarArtists(artistId);
    if (stored.at !== null && now() - stored.at < TTL.similarArtists) {
      if (priority === 'user') stats.hit('similarArtists');
      return stored.ids;
    }
    if (stored.at !== null && isEarly(priority)) return stored.ids;
    if (stored.at !== null && priority === 'user') {
      stats.stale('similarArtists');
      refreshInBackground('similarArtists', `artists:${artistId}`, async () => {
        db.saveSimilarArtists(artistId, await sources.similarArtists(artistId, { priority: 'background' }), now());
      });
      return stored.ids;
    }
    if (priority === 'user') stats.miss('similarArtists');
    try {
      const rows = await sources.similarArtists(artistId, { priority, signal });
      db.saveSimilarArtists(artistId, rows, now());
      return rows.map((row) => row.id);
    } catch (error) {
      if (stored.at !== null && !signal?.aborted && !isAbort(error)) return stored.ids;
      throw error;
    }
  }

  return { similar, cachedSimilar, lacking, loadSongs, loadListens, topSongs, completeArtist, similarArtists, ahead, likely, db, sources, now, genreSeeds, smallSeeds, artistNames, model, ranking, stats };
}

