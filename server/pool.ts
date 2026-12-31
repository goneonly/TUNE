// Builds the pool of up to 150 songs around a taste and the latest listens (design doc 5.4).
// Everything here is deterministic: the same stored information and the same request give the same pool.
import { chooseTags, mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import type { CoListen, GenreId, GenreSongs, Song } from '../src/core/index.ts';
import {
  CATEGORY_WANTED, createRecommender, DEFAULT_SETTINGS, GENRES, eraOf, inGenre, MAX_HISTORY, NO_FEEDBACK, smallGenresOf, vectorizeTags, withGenreSongs,
} from '../src/core/index.ts';
import { cosine, norm } from '../src/core/tags.ts';
import type { PoolRequest, PoolResponse, SongBrief } from '../src/api/types.ts';
import type { Catalog, SimilarEntry } from './catalog.ts';
import { coverKnown } from './covers.ts';
import { buildRelations, orderSimilarArtists, parseGenreList, parsePerformers, startGenres, withAlbumTags } from './evidence.ts';
import type { SongRow, StoredTags } from './db.ts';
import { isEarly } from './upstream.ts';
import type { Early } from './upstream.ts';
import { priorOf } from './ranking.ts';
import { artistKeys } from './same-artist.ts';
import { spreadArtists } from './small-seeds.ts';
import { isPlaceholderArtist, isVariantSong } from './variants.ts';
import {
  AHEAD_FIRST, AHEAD_REQUESTS, AHEAD_SONGS, BACKGROUND_LISTS, BRIDGE_ARTISTS, BRIDGE_PERFORMERS, BRIDGE_WEIGHT, DECAY, EXPAND, EXPAND_PHASE_MS, EXPAND_SYNC, EXPAND_WEIGHT, HISTORY_IN_POOL, HISTORY_SEEDS, LATE_SONGS, LEARNED_LISTS, LEARNED_LOOK, LEARNED_PLACES, LEARNED_POPULAR, LIKELY_REQUESTS, METADATA_BATCH,
  NEIGHBOURS_KEPT, PER_ARTIST, POOL_SIZE, SEARCH_PHASE_MS, SEEDS_BESIDE_SMALL, SEEDS_PER_GENRE, SMALL_FILL, SMALL_SEEDS, SMALL_SEEDS_KEPT, SONGS_PER_LIKED_ARTIST, SYNC_LISTS, TTL, UNKNOWN_LISTENS,
} from './config.ts';

export class NoSongsError extends Error {
  constructor() { super('no songs'); this.name = 'NoSongsError'; }
}

export interface PoolService {
  build(request: PoolRequest, deadline: AbortSignal): Promise<PoolResponse>;
  /**
   * Somebody will probably press this song next (a search result): what a pool with it needs is asked for now. It is told only the song;
   * while the work after the last answer still goes on, the song is taken to come after what that answer was for. A newer song takes its place, and any pool that is asked for ends it. Resolves when it is over.
   */
  expect(id: string): Promise<void>;
  /** Ends that. */
  expectNothing(): void;
}

const byWeightThenId = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const byValueThenId = (a: { id: string; value: number }, b: { id: string; value: number }) =>
  b.value - a.value || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const BRIDGE_SONGS_OF_SAME_ARTIST = 3;
const BRIDGE_SONGS_PER_ARTIST = 2;
const BRIDGE_MIN_SONGS = 3;
const BRIDGE_GENRE_SONGS = 5;
const BRIDGE_ENOUGH_SONGS = 8;
const MIN_TASTE_WEIGHT = 0.2;
/** For a chosen genre: stored songs of it that are looked at, and how many of one artist may be added. */
const GENRE_LOOK = 400;
const GENRE_PER_ARTIST = 2;
const GENRE_ROUNDS = 5;

/** Lets a test look at the shares and scores behind a pool. */
export interface PoolObserver { (seen: { weights: Map<string, number>; r: Map<string, number>; selected: string[] }): void }

export function createPoolService(catalog: Catalog, observe?: PoolObserver): PoolService {
  const { db } = catalog;
  /** What goes on after the last answer. */
  let after: AbortController | undefined;
  /** People who wait for a pool right now. */
  let waiting = 0;
  /** What the last answer was for, only as long as the work after it goes on; then it is forgotten. */
  let around: PoolRequest | undefined;
  /** The song that is probably pressed next. */
  let guess: { id: string; stop: AbortController; over: Promise<void> } | undefined;

  /** The stored tags of a row, or null. */
  const tagsOf = (row: SongRow | undefined): StoredTags | null => {
    if (!row?.tags) return null;
    try { return JSON.parse(row.tags) as StoredTags; } catch { return null; }
  };

  /** Songs that may start a pool for a small genre, best first: the shipped ones, always in the same order, and only when they are few others of the store. */
  function songsOfSmall(small: string): string[] {
    const shipped = catalog.smallSeeds[small] ?? [];
    if (shipped.length >= SMALL_SEEDS) return shipped.slice(0, SMALL_SEEDS_KEPT);
    const more = db.songsTagged(small, 10 * SMALL_SEEDS_KEPT)
      .filter((row) => !shipped.includes(row.id) && !isVariantSong(row) && !isPlaceholderArtist(mainArtist(row.artist)));
    return [...shipped, ...spreadArtists(more, (row) => plain(mainArtist(row.artist))).map((row) => row.id)].slice(0, SMALL_SEEDS_KEPT);
  }

  async function build(request: PoolRequest, deadline: AbortSignal): Promise<PoolResponse> {
    // A new pool replaces whatever the last one had not yet sent.
    after?.abort();
    guess?.stop.abort();
    around = undefined;
    const mine = new AbortController();
    after = mine;
    waiting++;
    try {
      const { response, later, late } = await gather(request, deadline, 'user');
      // Once the answer is on its way: first what the next press will need, then, in the background, the lists we could not wait for.
      setImmediate(async () => {
        if (!mine.signal.aborted) around = request;
        if (late.length > 0) void catalog.loadSongs(late, 'background').catch(() => {});
        const rest = () => Promise.all(later.map((id) => (mine.signal.aborted || isFresh(id) ? null : catalog.similar(id, 'background', mine.signal).catch(() => null))));
        if (waiting === 0 && !mine.signal.aborted) await prepare(request, response, later, rest, mine.signal).catch(() => {});
        else await rest();
        if (around === request) around = undefined;
      });
      return response;
    } finally {
      waiting--;
    }
  }

  function expect(id: string): Promise<void> {
    if (guess?.id === id && !guess.stop.signal.aborted) return guess.over;
    // Who waits for a pool goes first; and only songs of the store count: those that were shown are in it.
    if (waiting > 0 || !db.getSongs([id]).has(id)) return Promise.resolve();
    guess?.stop.abort();
    const stop = new AbortController();
    catalog.likely.left = LIKELY_REQUESTS;
    const mine = { id, stop, over: Promise.resolve() };
    mine.over = gather(around ? { ...around, history: [...around.history, id].slice(-MAX_HISTORY) } : { taste: { genres: {}, artists: {}, eras: [] }, history: [id] }, stop.signal, 'likely')
      .then(() => {}, () => {}).finally(() => { if (guess === mine) guess = undefined; });
    guess = mine;
    return mine.over;
  }

  const isFresh = (id: string) => {
    const state = db.getListState(id);
    return state !== undefined && catalog.now() - state.fetchedAt < (state.size > 0 ? TTL.similar : TTL.similarEmpty);
  };

  /**
   * Work ahead: what the pools after a press on one of the recommendations would have to ask for. It is asked for in that order, one song
   * after the other, with the lowest priority; the next pool that anybody asks for ends it. Nothing is sent to the screen, only stored.
   */
  async function prepare(request: PoolRequest, answer: PoolResponse, coming: readonly string[], rest: () => Promise<unknown>, signal: AbortSignal) {
    const pool = { nodes: answer.songs, edges: answer.edges, relations: answer.relations ?? [], listenCounts: answer.listenCounts, prior: answer.prior };
    const dataset = answer.genre?.songs.length ? withGenreSongs(pool, answer.genre) : pool;
    const feedback = { ...NO_FEEDBACK, removed: request.removed ?? [] };
    const { recommendations } = createRecommender(dataset).recommend(request.taste, request.history, DEFAULT_SETTINGS, feedback, request.genre ?? null);
    catalog.ahead.left = AHEAD_REQUESTS;
    for (const { id, rank } of recommendations.slice(0, AHEAD_SONGS)) {
      if (rank === AHEAD_FIRST + 1) await rest();
      if (signal.aborted) return;
      await gather({ ...request, history: [...request.history, id].slice(-MAX_HISTORY) }, signal, 'ahead', coming).catch(() => {});
    }
    if (recommendations.length <= AHEAD_FIRST) await rest();
  }

  /** Everything a pool needs, asked for with this priority. later: lists worth having that nobody waits for; late: the same for information about songs. */
  async function gather(request: PoolRequest, deadline: AbortSignal, priority: 'user' | Early, coming: readonly string[] = []): Promise<{ response: PoolResponse; later: string[]; late: string[] }> {
    /** What a user asks for about artists is fetched to the end, also after the deadline. */
    const aheadSignal = isEarly(priority) ? deadline : undefined;
    const phase = (ms: number) => (isEarly(priority) ? deadline : AbortSignal.any([deadline, AbortSignal.timeout(ms)]));
    /** The lists that work ahead asked for: they are not stored yet (catalog.ts). */
    const own = new Map<string, SimilarEntry[]>();
    const cached = (id: string) => catalog.cachedSimilar(id) ?? own.get(id) ?? null;
    const listFor = async (id: string) => {
      const list = await catalog.similar(id, priority, deadline);
      if (isEarly(priority)) own.set(id, list);
      return list;
    };
    let degraded = false;
    const guard = async <T>(work: Promise<T>, fallback: T): Promise<T> => {
      try { return await work; } catch { degraded = true; return fallback; }
    };
    // The time for finding artist songs and bridges ends before the deadline; their requests are not cancelled then.
    const searchPhase = phase(SEARCH_PHASE_MS);
    const phaseHit = new Promise<'deadline'>((resolve) => {
      if (searchPhase.aborted) resolve('deadline');
      else searchPhase.addEventListener('abort', () => resolve('deadline'), { once: true });
    });

    const expandPhase = phase(EXPAND_PHASE_MS);
    const expandHit = new Promise<'deadline'>((resolve) => {
      if (expandPhase.aborted) resolve('deadline');
      else expandPhase.addEventListener('abort', () => resolve('deadline'), { once: true });
    });

    // ---- Step 1. Starting songs and their shares
    const excluded = new Set(request.removed ?? []);
    const clean = request.history.filter((id, i, all) => id !== all[i - 1]);
    const influence = new Map<string, number>();
    clean.forEach((id, i) => influence.set(id, (influence.get(id) ?? 0) + (clean.length - i) ** -DECAY));
    const heard: string[] = [];
    for (let i = clean.length - 1; i >= 0 && heard.length < HISTORY_IN_POOL; i--) {
      if (!heard.includes(clean[i]!)) heard.push(clean[i]!);
    }
    const heardSeeds = heard.slice(0, HISTORY_SEEDS);

    // The lists of the listened songs are asked for first of all, latest first, before anything waits for the chosen
    // artists: they are what the recommendations are about, and the outside service answers one request per 1.1 s.
    const listJobs = new Map<string, Promise<SimilarEntry[] | null>>();
    const askList = (id: string) => {
      if (!listJobs.has(id)) listJobs.set(id, guard(listFor(id), null));
    };
    for (const id of heardSeeds) {
      if (listJobs.size >= SYNC_LISTS) break;
      if (!cached(id)) askList(id);
    }

    const chosenGenres = GENRES.map(({ id }) => id).filter((id) => (request.taste.genres[id] ?? 0) > 0);
    const likedArtists = Object.keys(request.taste.artists).sort();

    // Songs of the chosen artists. One that is not ready in time is reported and keeps being fetched afterwards.
    const pendingArtists: string[] = [];
    const liked = new Map<string, string[]>();
    await Promise.all(likedArtists.map(async (artistId) => {
      const work = catalog.topSongs(artistId, SONGS_PER_LIKED_ARTIST, priority, aheadSignal).then(
        (songs) => ({ songs }), () => ({ songs: null }));
      const outcome = await Promise.race([work, phaseHit]);
      if (outcome === 'deadline' || outcome.songs === null) { pendingArtists.push(artistId); degraded = true; }
      else liked.set(artistId, outcome.songs);
    }));
    pendingArtists.sort();

    const smallOf = new Map<string, string[]>(chosenGenres.map((genre) => [genre, smallGenresOf(genre).filter((id) => request.taste.small?.includes(id))]));
    const smallSongs = new Map([...new Set([...smallOf.values()].flat())].map((small) => [small, songsOfSmall(small)]));
    const seedRows = db.getSongs([...chosenGenres.flatMap((genre) => catalog.genreSeeds[genre] ?? []), ...[...smallSongs.values()].flat()]);
    const genreSongs = new Map<string, string[]>();
    const usedSmall = new Set<string>();
    for (const genre of chosenGenres) {
      const seeds = catalog.genreSeeds[genre] ?? [];
      const inEra = (id: string) => {
        const era = eraOf(seedRows.get(id)?.release_date ?? null);
        return era !== null && request.taste.eras.includes(era);
      };
      const ordered = [...seeds.filter(inEra), ...seeds.filter((id) => !inEra(id))];
      const small = smallOf.get(genre)!;
      if (small.length === 0) { genreSongs.set(genre, ordered.slice(0, SEEDS_PER_GENRE)); continue; }
      // The chosen small genres take turns, each with its next best song; then come songs of the big genre as a whole.
      const lines = small.map((id) => { const songs = smallSongs.get(id)!; return [...songs.filter(inEra), ...songs.filter((song) => !inEra(song))]; });
      const own: string[] = [];
      const places = Math.max(SMALL_SEEDS, small.length);
      for (let turn = 0; own.length < places && lines.some((line) => line.length > 0); turn++) {
        const line = lines[turn % lines.length]!;
        while (line.length > 0 && usedSmall.has(line[0]!)) line.shift();
        const next = line.shift();
        if (next !== undefined) { own.push(next); usedSmall.add(next); }
      }
      // Too few songs of the small genres: the big one fills up to what it would have had.
      const rest = ordered.filter((id) => !usedSmall.has(id));
      genreSongs.set(genre, [...own, ...rest.slice(0, Math.max(SEEDS_BESIDE_SMALL, SEEDS_PER_GENRE - own.length))]);
    }

    // The taste is shared among the chosen artists and genres by strength, and then among the songs of each.
    const tasteItems: { strength: number; songs: string[] }[] = [
      ...[...liked].filter(([, songs]) => songs.length > 0).map(([artist, songs]) => ({ strength: request.taste.artists[artist]!, songs })),
      ...[...genreSongs].filter(([, songs]) => songs.length > 0).map(([genre, songs]) => ({
        strength: request.taste.genres[genre as keyof typeof request.taste.genres]!, songs,
      })),
    ];
    const strengthTotal = tasteItems.reduce((sum, item) => sum + item.strength, 0);
    let tasteShare = 0;
    if (tasteItems.length > 0) {
      if (heard.length === 0) tasteShare = 1;
      else {
        const own = (clean.length + 1) ** -DECAY;
        const listenTotal = [...influence.values()].reduce((sum, w) => sum + w, 0);
        tasteShare = Math.max(MIN_TASTE_WEIGHT, own / (own + listenTotal));
      }
    }

    const weights = new Map<string, number>();
    const add = (id: string, w: number) => weights.set(id, (weights.get(id) ?? 0) + w);
    for (const item of tasteItems) {
      for (const id of item.songs) add(id, (tasteShare * item.strength) / strengthTotal / item.songs.length);
    }
    const seedTotal = heardSeeds.reduce((sum, id) => sum + influence.get(id)!, 0);
    for (const id of heardSeeds) add(id, ((1 - tasteShare) * influence.get(id)!) / seedTotal);
    const starts = [...weights].sort(byWeightThenId);

    // Songs that must be in the pool, in the order they are put in.
    const likedIds = likedArtists.flatMap((artist) => liked.get(artist) ?? []);
    const genreIds = chosenGenres.flatMap((genre) => genreSongs.get(genre) ?? []);
    const forced = [...new Set([...heard, ...likedIds, ...genreIds])];

    // Songs near the listens by the learned model (docs/impl/dl/in-app.md). Known at once, but nothing waits for them: see step 4.
    const learned = catalog.model?.find(influence, excluded, LEARNED_LOOK, LEARNED_POPULAR) ?? [];

    // ---- Step 2. The lists of the starting songs: stored ones always, the biggest missing ones now, the rest later
    const lists = new Map<string, SimilarEntry[]>();
    for (const [id] of starts) {
      const stored = cached(id);
      if (stored) lists.set(id, stored);
    }
    const missing = starts.filter(([id]) => !lists.has(id)).map(([id]) => id);
    const stale = starts.filter(([id]) => db.getListState(id) && !isFresh(id)).map(([id]) => id);
    for (const id of missing) if (listJobs.size < SYNC_LISTS) askList(id);
    // The songs that must be in the pool are asked for at the same time, so that they are there even if no list comes. A guess has nobody
    // to answer: for it they come along with the neighbours, because a request of their own would hold up the listens (the same service).
    const loadForced = () => guard(catalog.loadSongs(forced, priority, deadline), undefined);
    await Promise.all([
      priority === 'likely' ? undefined : loadForced(),
      ...[...listJobs].map(async ([id, job]) => {
        const list = await job;
        if (list) lists.set(id, list);
      }),
    ]);
    // A song without a list needs its information now: its artists are the way on.
    if (priority === 'likely' && starts.some(([id]) => lists.get(id)?.length === 0)) await loadForced();
    // The latest listened song without its own list is the one thing the recommendations cannot do without.
    if (heard[0] !== undefined && !lists.has(heard[0])) degraded = true;
    const handOverIds = missing.filter((id) => !listJobs.has(id)).concat(stale);

    // ---- Step 3. Bridges for starting songs that are known to have no list
    // Each bridge fills its set as the answers come in. When the time for this step is over, what has come is used,
    // and the requests go on, so that the next pool has the rest.
    interface Bridge { start: string; weight: number; found: Set<string>; sameArtist: Set<string> }
    const bridges: Bridge[] = starts.filter(([id]) => lists.get(id)?.length === 0)
      .map(([start, weight]) => ({ start, weight, found: new Set<string>(), sameArtist: new Set<string>() }));
    const filling = bridges.map(async (bridge) => {
      const credits = db.songArtists([bridge.start]).get(bridge.start) ?? [];
      const artistId = credits[0]?.id;
      if (!artistId) return;
      const credited = new Set(credits.map((artist) => artist.id));
      const startRow = db.getSongs([bridge.start]).get(bridge.start);
      const keep = (songs: string[]) => { for (const id of songs) if (id !== bridge.start) bridge.found.add(id); };
      // Artists who sang or played on the start (④ recording.rels): their songs are asked for at once, stored ones first.
      const performers = parsePerformers(startRow?.performers ?? null).filter((id) => !credited.has(id));
      const performerCounts = db.songCountsOf(performers);
      const chosenPerformers = [...performers.filter((id) => performerCounts.has(id)), ...performers.filter((id) => !performerCounts.has(id))]
        .slice(0, BRIDGE_PERFORMERS);
      const performerWork = Promise.all(chosenPerformers.map(async (id) =>
        keep(await catalog.topSongs(id, BRIDGE_SONGS_PER_ARTIST, priority, aheadSignal).catch(() => { degraded = true; return [] as string[]; }))));
      const [same, similar] = await Promise.all([
        catalog.topSongs(artistId, BRIDGE_SONGS_OF_SAME_ARTIST, priority, aheadSignal).catch(() => { degraded = true; return [] as string[]; }),
        catalog.similarArtists(artistId, priority, aheadSignal).catch(() => { degraded = true; return [] as string[]; }),
      ]);
      keep(same);
      for (const id of same) if (id !== bridge.start) bridge.sameArtist.add(id);
      const named = db.getArtists([...similar, artistId]);
      const real = new Set(similar.filter((id) => !credited.has(id) && !isPlaceholderArtist(named.get(id)?.name ?? '')));
      const rows = (db.similarArtistRows([artistId]).get(artistId) ?? []).filter((row) => real.has(row.id));
      const wanted = startGenres(parseGenreList(named.get(artistId)?.genres ?? null), tagsOf(startRow));
      const counts = db.songCountsOf([...real]);
      const ordered = orderSimilarArtists(rows, (id) => parseGenreList(named.get(id)?.genres ?? null), wanted, (id) => counts.has(id), BRIDGE_ARTISTS);
      await Promise.all([performerWork, ...ordered.map(async (id) =>
        keep(await catalog.topSongs(id, BRIDGE_SONGS_PER_ARTIST, priority, aheadSignal).catch(() => { degraded = true; return []; })))]);
    });
    if (bridges.length > 0 && (await Promise.race([Promise.all(filling).then(() => 'done' as const), phaseHit])) === 'deadline') degraded = true;

    const bridgeShare = new Map<string, number>();
    const heardBridgeShare = new Map<string, number>();
    const heardSet = new Set(heardSeeds);
    // When the services were slow, all the bridges together may have found very little: then every bridge gets the genre songs.
    const foundAll = new Set(bridges.flatMap((bridge) => [...bridge.found]));
    for (const { start, weight, found, sameArtist } of bridges) {
      // The limit per artist lets only PER_ARTIST - 1 more songs of the start's own artist into the pool, so no more count.
      const effective = found.size - Math.max(0, sameArtist.size - (PER_ARTIST - 1));
      if (effective < BRIDGE_MIN_SONGS || foundAll.size < BRIDGE_ENOUGH_SONGS) {
        const startArtist = db.songArtists([start]).get(start)?.[0]?.id;
        const genres: string[] = startGenres(
          parseGenreList(startArtist ? db.getArtists([startArtist]).get(startArtist)?.genres ?? null : null),
          tagsOf(db.getSongs([start]).get(start)));
        let taken = 0;
        for (const genre of genres) {
          for (const id of catalog.genreSeeds[genre] ?? []) {
            if (taken >= BRIDGE_GENRE_SONGS) break;
            if (id !== start && !found.has(id)) { found.add(id); taken++; }
          }
        }
      }
      for (const id of [...found].sort()) {
        const share = (BRIDGE_WEIGHT * weight) / found.size;
        bridgeShare.set(id, (bridgeShare.get(id) ?? 0) + share);
        if (heardSet.has(start)) heardBridgeShare.set(id, (heardBridgeShare.get(id) ?? 0) + share);
      }
    }

    // ---- Step 4. Scores of the candidates
    const listensOf = new Map<string, number>();
    const learnListens = (ids: Iterable<string>) => {
      for (const [id, row] of db.getSongs([...ids])) listensOf.set(id, row.listens !== null && row.listens > 0 ? row.listens : UNKNOWN_LISTENS);
    };
    const members = (listOf: Map<string, SimilarEntry[]>) => [...listOf].flatMap(([id, list]) => [id, ...list.map((row) => row.id)]);
    await guard(catalog.loadListens(members(lists), priority, deadline), undefined);
    learnListens(members(lists));
    const L = (id: string) => listensOf.get(id) ?? UNKNOWN_LISTENS;

    /** strength(a, b) / the biggest strength in a's list */
    const relative = (a: string, list: SimilarEntry[]) => {
      const rows = list.filter((row) => row.id !== a && row.score > 0)
        .map((row) => ({ id: row.id, strength: row.score / Math.sqrt(L(a) * L(row.id)) }));
      const biggest = Math.max(0, ...rows.map((row) => row.strength));
      return rows.map((row) => ({ id: row.id, value: row.strength / biggest }));
    };

    const r = new Map<string, number>();
    const addR = (id: string, value: number) => r.set(id, (r.get(id) ?? 0) + value);
    // What the listened songs alone bring in: their neighbours (and bridge songs), kept in the pool before anything else.
    const rHeard = new Map<string, number>();
    for (const [a, w] of starts) {
      const list = lists.get(a);
      if (!list) continue;
      for (const row of relative(a, list)) {
        addR(row.id, w * row.value);
        if (heardSet.has(a)) rHeard.set(row.id, (rHeard.get(row.id) ?? 0) + w * row.value);
      }
    }
    for (const [id, share] of [...bridgeShare].sort((x, y) => (x[0] < y[0] ? -1 : 1))) addR(id, share);
    for (const [id, share] of heardBridgeShare) rHeard.set(id, (rHeard.get(id) ?? 0) + share);

    /** A song that may be recommended: known by name, no variant (cover, remix ...) and no [unknown] artist. */
    const recommendable = (row: SongRow | undefined) =>
      row !== undefined && row.title !== '' && !row.meta_missing && !isVariantSong(row) && !isPlaceholderArtist(mainArtist(row.artist))
      && !excluded.has(row.id);
    const neighbours = (() => {
      const ranked = [...rHeard].filter(([id]) => !weights.has(id)).map(([id, value]) => ({ id, value })).sort(byValueThenId);
      const rowsNow = db.getSongs(ranked.map((row) => row.id));
      return ranked.filter((row) => recommendable(rowsNow.get(row.id))).map((row) => row.id);
    })();
    const startIds = new Set(weights.keys());
    const rowsNow = db.getSongs([...r.keys()]);
    const expand = [...r].filter(([id]) => !startIds.has(id) && recommendable(rowsNow.get(id)))
      .map(([id, value]) => ({ id, value })).sort(byValueThenId).slice(0, EXPAND);
    // The best of them get their own list now (a pool whose neighbours know nothing of each other looks different
    // from the next one, when those lists have arrived); the rest come in the background.
    const lacking = expand.filter(({ id }) => !cached(id));
    // Work ahead cannot know whether the lists that are coming in the background will be there by then: it covers both cases.
    const wanted = [...lacking.filter(({ id }) => coming.includes(id)), ...lacking.filter(({ id }) => !coming.includes(id)).slice(0, EXPAND_SYNC)];
    /**
     * While the last of these lists is still coming: information about the songs that the pool will have by what is known so far. It comes
     * from another service, so that only few songs are left to ask for in the end.
     */
    let prefetch: Promise<void> | undefined;
    const forecast = () => {
      if (priority === 'ahead') return;
      const guessed = new Map(r);
      for (const { id: a, value: r0 } of expand) {
        const list = cached(a);
        if (list) for (const row of relative(a, list)) guessed.set(row.id, (guessed.get(row.id) ?? 0) + EXPAND_WEIGHT * r0 * row.value);
      }
      const ranked = [...guessed].map(([id, value]) => ({ id, value })).sort(byValueThenId).slice(0, 2 * POOL_SIZE).map(({ id }) => id);
      const known = db.getSongs(ranked);
      const likely = ranked.filter((id) => recommendable(known.get(id)) || known.get(id)?.meta_at == null).slice(0, POOL_SIZE);
      void catalog.loadSongs(likely.filter((id) => known.get(id)?.meta_at == null).slice(0, METADATA_BATCH), priority, deadline).catch(() => {});
    };
    // The information about the learned songs comes while those lists are on their way: before, it would hold up the listens (the same service).
    const early = wanted.length > 0 && (priority === 'ahead' || wanted.length > 2) ? [...forced, ...neighbours.slice(0, NEIGHBOURS_KEPT + 20)] : [];
    if (early.length + learned.length > 0) prefetch = catalog.loadSongs([...early, ...learned], priority, deadline).catch(() => {});
    if (wanted.length > 0) {
      let still = wanted.length;
      if (early.length === 0 && still === 2) forecast();
      const fetching = Promise.all(wanted.map(({ id }) => listFor(id).catch(() => null).then(() => { if (--still === 2) forecast(); })));
      await Promise.race([fetching, expandHit]);
    }
    const expandLists = new Map<string, SimilarEntry[]>();
    for (const { id } of expand) {
      const stored = cached(id);
      if (stored && stored.length > 0) expandLists.set(id, stored);
      else if (!stored) handOverIds.push(id);
    }
    if (learned.length > 0) await prefetch;
    await guard(catalog.loadListens([...members(expandLists), ...learned], priority, deadline), undefined);
    learnListens(members(expandLists));
    for (const { id: a, value: r0 } of expand) {
      const list = expandLists.get(a);
      if (list) for (const row of relative(a, list)) addR(row.id, EXPAND_WEIGHT * r0 * row.value);
    }
    await prefetch;

    // ---- Step 5. Choosing
    const candidates = [...r].filter(([, value]) => value > 0).map(([id, value]) => ({ id, value })).sort(byValueThenId);
    /** The shipped songs of each chosen small genre: the same ones whatever the services bring, and there when they bring nothing. */
    const smallLines = [...smallSongs.keys()].map((small) => [...(catalog.smallSeeds[small] ?? [])]);
    const rows = db.getSongs([...forced, ...neighbours, ...candidates.map((c) => c.id), ...smallLines.flat(), ...learned]);
    const credits = db.songArtists([...rows.keys()]);
    const firstArtistName = (id: string) => credits.get(id)?.[0]?.name ?? mainArtist(rows.get(id)?.artist ?? '');
    // By name, because most candidates are only known by name yet; a credit "X feat. Y" and the artist X count as X.
    const artistKey = (id: string) => plain(firstArtistName(id));
    /**
     * Two songs are one when they share a key: the same artist and the same title without what stands in brackets, or the same artist
     * under another of its names and the very same title (an outtake of the band does not replace the song of its leader).
     */
    const sameSongKeys = (id: string) => {
      const title = rows.get(id)?.title ?? '';
      return [`${plainTitle(title)}\u0000${artistKey(id)}`,
        ...artistKeys(credits.get(id)?.[0], mainArtist(rows.get(id)?.artist ?? ''), catalog.artistNames).map((name) => `${plain(title) || title}\u0000\u0000${name}`)];
    };
    const isDouble = (id: string) => sameSongKeys(id).some((key) => songKeys.has(key));

    const selected: string[] = [];
    const inPool = new Set<string>();
    const perArtist = new Map<string, number>();
    const songKeys = new Set<string>();
    const put = (id: string, { listened, limit }: { listened: boolean; limit: boolean }) => {
      if (inPool.has(id) || selected.length >= POOL_SIZE) return;
      const row = rows.get(id);
      const known = row !== undefined && row.title !== '';
      const artist = known ? artistKey(id) : id;
      if (!listened && known && isDouble(id)) return;
      if (limit && (perArtist.get(artist) ?? 0) >= PER_ARTIST) return;
      selected.push(id);
      inPool.add(id);
      if (known) for (const key of sameSongKeys(id)) songKeys.add(key);
      perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    };
    // A candidate is no cover, remix or the like, and no song of an [unknown] artist. Songs that were heard or chosen by
    // artist are in the pool whatever they are.
    const fit = (id: string) => {
      const row = rows.get(id);
      return row !== undefined && row.title !== '' && !row.meta_missing && !isVariantSong(row) && !isPlaceholderArtist(firstArtistName(id))
        && !excluded.has(id);
    };
    for (const id of heard) put(id, { listened: true, limit: false });
    // The best neighbours of the latest listened songs come before any taste-based song, so that the taste cannot crowd them out.
    let kept = 0;
    for (const id of neighbours) {
      if (kept >= NEIGHBOURS_KEPT) break;
      if (!inPool.has(id) && fit(id)) { const before = selected.length; put(id, { listened: false, limit: true }); if (selected.length > before) kept++; }
    }
    for (const id of likedIds) put(id, { listened: false, limit: false });
    for (const id of genreIds) put(id, { listened: false, limit: false });
    // The small genres take turns.
    for (let taken = 0; taken < SMALL_FILL && smallLines.some((line) => line.length > 0);) {
      for (const line of smallLines) {
        const id = line.shift();
        const before = selected.length;
        if (id !== undefined && taken < SMALL_FILL && fit(id)) put(id, { listened: false, limit: true });
        taken += selected.length - before;
      }
    }
    /** Songs that are here only because the pool had room: the first to go when a chosen genre needs places. */
    const ordinary = new Set<string>();
    for (const { id } of candidates) {
      if (!fit(id)) continue;
      const before = selected.length;
      put(id, { listened: false, limit: true });
      if (selected.length > before) ordinary.add(id);
    }

    // The songs of the learned model take the places of the last of those. Only songs whose information is there: when the service is slow, the others stay.
    const learnedIn: string[] = [];
    const places = Math.min(LEARNED_PLACES, POOL_SIZE - selected.length + ordinary.size);
    for (const id of learned) {
      if (learnedIn.length >= places) break;
      if (inPool.has(id) || !fit(id) || rows.get(id)!.tags === null || !credits.get(id)?.length || isDouble(id) || (perArtist.get(artistKey(id)) ?? 0) >= PER_ARTIST) continue;
      learnedIn.push(id);
      inPool.add(id);
      for (const key of sameSongKeys(id)) songKeys.add(key);
      perArtist.set(artistKey(id), (perArtist.get(artistKey(id)) ?? 0) + 1);
    }
    for (let i = selected.length - 1, over = selected.length + learnedIn.length - POOL_SIZE; over > 0; i--) {
      const id = selected[i]!;
      if (!ordinary.has(id)) continue;
      selected.splice(i, 1);
      ordinary.delete(id);
      inPool.delete(id);
      for (const key of sameSongKeys(id)) songKeys.delete(key);
      perArtist.set(artistKey(id), perArtist.get(artistKey(id))! - 1);
      over--;
    }
    for (const id of learnedIn) { selected.push(id); ordinary.add(id); }

    if (priority === 'user') observe?.({ weights, r, selected: [...selected] });

    // ---- Step 6. Information about the chosen songs
    // One request more for the last few takes a user 1.5 s, because the listens came from the same service just before. So up to
    // LATE_SONGS songs of a full pool that nothing is known about come with the next pool, unless they are listened, chosen or among the
    // best neighbours, and songs that only lack their release are used as they are. Only as long as lists are missing, which change the
    // next pool anyway: with all of them the answer stays the same. Work ahead asks for everything.
    const lackingInfo = priority === 'user' && selected.length >= POOL_SIZE && handOverIds.some((id) => !cached(id)) ? catalog.lacking(selected) : [];
    const unknown = lackingInfo.filter((id) => tagsOf(rows.get(id)) === null);
    const needed = new Set([...forced, ...neighbours.slice(0, NEIGHBOURS_KEPT)]);
    const late = unknown.length <= LATE_SONGS && !unknown.some((id) => needed.has(id)) ? lackingInfo : [];
    await guard(catalog.loadSongs(selected.filter((id) => !late.includes(id)), priority, deadline), undefined);
    const info = db.getSongs(selected);
    const usable = (row: SongRow | undefined): row is SongRow => row !== undefined && !row.meta_missing && row.tags !== null && row.meta_at !== null;
    const pooled = selected.filter((id) => usable(info.get(id)));
    const pooledCredits = db.songArtists(pooled);
    const finalIds = pooled.filter((id) => (pooledCredits.get(id)?.length ?? 0) > 0);
    const missingHeard = heard.filter((id) => info.get(id)?.meta_missing === 1).sort();

    const tagInputOf = (id: string) => {
      const stored = JSON.parse(info.get(id)!.tags!) as StoredTags;
      return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: pooledCredits.get(id)![0]!.id }] } }] as const;
    };
    const chosenTags = chooseTags(new Map(finalIds.map(tagInputOf)) as never);

    // ---- Step 7. Lines
    /** The co-listen lines among these songs, and the artist relations for the songs that have none. */
    const linesOf = (ids: readonly string[]) => {
      const inside = new Set(ids);
      const lines = new Map<string, CoListen>();
      for (const [a, list] of [...db.listsOf(ids)].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
        for (const { id: b, score } of list) {
          if (a === b || !inside.has(b)) continue;
          const [source, target] = a < b ? [a, b] : [b, a];
          const key = `${source} ${target}`;
          const known = lines.get(key);
          if (!known || score > known.score) lines.set(key, { source, target, score });
        }
      }
      const edges = [...lines.values()].sort((x, y) => (x.source + x.target < y.source + y.target ? -1 : 1));
      const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
      // Artist relations for the songs that co-listening says nothing about (design: Korean non-idol songs).
      const relations = buildRelations({
        ids,
        credits: pooledCredits,
        performers: new Map(ids.map((id) => [id, parsePerformers(info.get(id)!.performers)])),
        similar: db.similarArtistRows([...new Set(ids.map((id) => pooledCredits.get(id)![0]!.id))]),
        connected,
      });
      return { edges, connected, relations };
    };
    const { edges, connected, relations } = linesOf(finalIds);

    const songOf = (id: string, tags: ReadonlyMap<string, Song['tags']>, joined: ReadonlySet<string>): Song => {
      const row = info.get(id)!;
      return {
        id, title: row.title, artist: row.artist, region: row.region === 'KR' ? 'KR' : 'OTHER',
        releaseDate: row.release_date, album: row.album ?? null, tagOnly: !joined.has(id), tags: tags.get(id) ?? [],
        artists: pooledCredits.get(id)!,
        ...(coverKnown(row, catalog.now()) ? { cover: true } : {}),
        ...(row.length_ms ? { lengthMs: row.length_ms } : {}),
      };
    };
    const countsOf = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => {
      const listens = info.get(id)!.listens;
      return [id, Math.max(1, listens ?? UNKNOWN_LISTENS)];
    }));
    const songs: Song[] = finalIds.map((id) => songOf(id, chosenTags, connected));
    const listenCounts = countsOf(finalIds);

    if (songs.length === 0) throw new NoSongsError();

    // ---- Step 8. More songs of the chosen category, next to the pool: the pool itself is the same without a category
    /**
     * Only stored songs are added (the shipped ones alone are more than 70 per genre), so this asks the services for nothing
     * but missing information of the added songs. Closest first: songs of the lists above, then the stored songs whose tags
     * are most like the listened songs of the genre, weighed by how much they are listened to.
     */
    async function moreOf(genre: GenreId): Promise<GenreSongs> {
      const none: GenreSongs = { id: genre, songs: [], edges: [], relations: [], listenCounts: {}, without: [] };
      const heardAll = new Set(clean);
      const free = (id: string) => !heardAll.has(id) && !excluded.has(id);
      const vectors = vectorizeTags(songs);
      const mine = songs.filter((song) => inGenre(genre, vectors.get(song.id)!));
      const lacking = CATEGORY_WANTED - mine.filter((song) => free(song.id)).length;
      if (lacking <= 0) return none;

      const taste = new Map<string, number>();
      for (const song of mine) {
        const vector = vectors.get(song.id)!;
        if (heardAll.has(song.id)) for (const [tag, x] of vector) taste.set(tag, (taste.get(tag) ?? 0) + x / norm(vector));
      }
      const stored = db.songsOfGenre(genre, GENRE_LOOK).filter((row) => !inPool.has(row.id) && free(row.id) && recommendable(row));
      const like = (row: SongRow) => {
        if (taste.size === 0) return 1;
        const { recording, artist } = JSON.parse(row.tags!) as StoredTags;
        return cosine(taste, new Map([...artist, ...recording].filter((t) => t.count >= 1).map((t) => [t.tag, 1 + Math.log(t.count)])));
      };
      const ranked = stored.map((row) => ({ id: row.id, near: r.get(row.id) ?? 0, value: like(row) * Math.log(1 + (row.listens ?? 0)) }))
        .sort((a, b) => b.near - a.near || byValueThenId(a, b));
      for (const row of stored) rows.set(row.id, row);
      for (const [id, list] of db.songArtists(stored.map((row) => row.id))) credits.set(id, list);

      const added = new Map<string, number>();
      let next = 0;
      /** The next songs of the ranking, twice as many as needed: the tags of the whole pool decide in the end which of them count as the genre. */
      const take = async (): Promise<string[]> => {
        const tried: string[] = [];
        for (; next < ranked.length && tried.length < 2 * lacking; next++) {
          const { id } = ranked[next]!;
          const artist = artistKey(id);
          if (isDouble(id) || (added.get(artist) ?? 0) >= GENRE_PER_ARTIST || (perArtist.get(artist) ?? 0) + (added.get(artist) ?? 0) >= PER_ARTIST) continue;
          for (const key of sameSongKeys(id)) songKeys.add(key);
          added.set(artist, (added.get(artist) ?? 0) + 1);
          tried.push(id);
        }
        await guard(catalog.loadSongs(tried, priority, deadline), undefined);
        for (const [id, row] of db.getSongs(tried)) info.set(id, row);
        for (const [id, list] of db.songArtists(tried)) pooledCredits.set(id, list);
        return tried.filter((id) => usable(info.get(id)) && (pooledCredits.get(id)?.length ?? 0) > 0);
      };

      const ofGenre = new Set(mine.map((song) => song.id));
      const leave = [...finalIds].reverse().filter((id) => ordinary.has(id) && !ofGenre.has(id) && free(id));
      const room = POOL_SIZE - finalIds.length + leave.length;
      const compose = (ids: string[]): GenreSongs => {
        const without = leave.slice(0, Math.max(0, finalIds.length + ids.length - POOL_SIZE));
        const all = [...finalIds.filter((id) => !without.includes(id)), ...ids];
        const lines = linesOf(all);
        const tags = chooseTags(new Map([...finalIds, ...ids].map(tagInputOf)) as never) as Map<string, Song['tags']>;
        const isNew = new Set(ids);
        const touches = (line: { source: string; target: string }) => isNew.has(line.source) || isNew.has(line.target);
        return {
          id: genre, songs: ids.map((id) => songOf(id, tags, lines.connected)), edges: lines.edges.filter(touches),
          relations: lines.relations.filter(touches), listenCounts: countsOf(ids), without,
        };
      };
      // In a pool of another genre most of the first songs may not count: then the next ones are tried as well.
      let right: string[] = [];
      for (let round = 0; round < GENRE_ROUNDS && right.length < lacking && next < ranked.length; round++) {
        const attempt = compose([...right, ...await take()].slice(0, room));
        const mixed = vectorizeTags(withGenreSongs({ nodes: songs, edges, relations, listenCounts }, attempt).nodes);
        right = attempt.songs.filter((song) => inGenre(genre, mixed.get(song.id)!)).map((song) => song.id);
      }
      return right.length > 0 ? compose(right.slice(0, lacking)) : none;
    }
    const more = request.genre ? await moreOf(request.genre) : null;
    if (deadline.aborted) degraded = true;
    const prior = catalog.model && catalog.ranking
      ? priorOf(catalog.ranking, catalog.model, { songs, more: more?.songs ?? [], edges: more ? [...edges, ...more.edges] : edges, listenCounts: { ...listenCounts, ...more?.listenCounts }, influence, latest: heard }) : null;

    const worthAsking = (ids: readonly string[]) => [...new Set(ids)].filter((id) => !cached(id) || stale.includes(id));
    const forLearned = worthAsking(learnedIn).slice(0, LEARNED_LISTS);
    const later = [...new Set([...worthAsking(handOverIds).slice(0, BACKGROUND_LISTS - forLearned.length), ...forLearned])];

    // The names of the removed songs, for the list of them on the screen. Only what is stored: nothing is asked for.
    const taken = db.getSongs([...excluded]);
    const removed = [...excluded].flatMap((id): SongBrief[] => {
      const row = taken.get(id);
      return row && row.title !== '' ? [{ id, title: row.title, artist: row.artist, ...(coverKnown(row, catalog.now()) ? { cover: true } : {}) }] : [];
    });

    const response = {
      songs, edges, relations, listenCounts, ...(prior ? { prior } : {}), missing: missingHeard, pendingArtists, degraded,
      ...(removed.length ? { removed } : {}), ...(more ? { genre: more } : {}),
    };
    return { response, later, late };
  }

  return { build, expect, expectNothing: () => { guess?.stop.abort(); around = undefined; } };
}

export const buildPool = (request: PoolRequest, catalog: Catalog, deadline: AbortSignal) =>
  createPoolService(catalog).build(request, deadline);
