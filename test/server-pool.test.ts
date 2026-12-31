// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { AHEAD_REQUESTS, DECAY, NEIGHBOURS_KEPT, PER_ARTIST, POOL_SIZE, TTL } from '../server/config.ts';
import { createPoolService, NoSongsError } from '../server/pool.ts';
import type { PoolObserver } from '../server/pool.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import type { EraId } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const none = { genres: {}, artists: {}, eras: [] as EraId[] };
const request = (history: string[], taste: Partial<PoolRequest['taste']> = {}): PoolRequest => ({ taste: { ...none, ...taste }, history });

async function run(t: Setup, req: PoolRequest, deadline: AbortSignal = new AbortController().signal, observe?: PoolObserver) {
  const service = createPoolService(t.catalog, observe);
  return t.clock.until(service.build(req, deadline));
}
const ids = (response: PoolResponse) => response.songs.map((song) => song.id);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 10);

/** The example from the design: heard song H with three similar songs, and one of those has a list of its own. */
function smallWorld() {
  const t = setup();
  addSong(t.world, 1, 1, { listens: 100 });
  addSong(t.world, 2, 2, { listens: 100 });
  addSong(t.world, 3, 3, { listens: 400 });
  addSong(t.world, 4, 4, { listens: 25 });
  addSong(t.world, 5, 5, { listens: 900 });
  addSong(t.world, 6, 6, { listens: 100 });
  t.world.similar.set(sid(1), [{ id: sid(2), score: 100 }, { id: sid(3), score: 50 }, { id: sid(4), score: 25 }]);
  t.world.similar.set(sid(2), [{ id: sid(5), score: 60 }, { id: sid(6), score: 30 }]);
  return t;
}

describe('pool: scores by hand', () => {
  it('adds the shares of a list, then 0.3 of the list of the best candidate', async () => {
    const t = smallWorld();
    // The list of song 2 is stored already; the list of song 1 is fetched on the spot.
    await t.clock.until(t.catalog.similar(sid(2), 'user'));
    await t.clock.until(t.catalog.loadListens([sid(1), sid(2), sid(3), sid(4), sid(5), sid(6)], 'user'));
    let seen: Parameters<PoolObserver>[0] | undefined;
    const response = await run(t, request([sid(1)]), undefined, (info) => { seen = info; });

    // strength(1,2) = 100/sqrt(100*100) = 1, (1,3) = 50/sqrt(100*400) = 0.25, (1,4) = 25/sqrt(100*25) = 0.5; the biggest is 1
    // song 2: strength(2,5) = 60/sqrt(100*900) = 0.2, (2,6) = 30/sqrt(100*100) = 0.3, so 5 gets 0.3 * 1 * 0.2/0.3 and 6 gets 0.3 * 1
    close(seen!.weights.get(sid(1))!, 1);
    close(seen!.r.get(sid(2))!, 1);
    close(seen!.r.get(sid(4))!, 0.5);
    close(seen!.r.get(sid(3))!, 0.25);
    close(seen!.r.get(sid(6))!, 0.3);
    close(seen!.r.get(sid(5))!, 0.2);
    // the neighbours of the listened song first (best first), then what its best neighbour brings in
    expect(ids(response)).toEqual([sid(1), sid(2), sid(4), sid(3), sid(6), sid(5)]);
    expect(response.listenCounts[sid(5)]).toBe(900);
    expect(response.degraded).toBe(false);
    expect(response.missing).toEqual([]);
  });

  it('keeps only the lines whose two songs are in the pool, once, with the larger score', async () => {
    const t = smallWorld();
    t.world.similar.set(sid(2), [{ id: sid(1), score: 120 }, { id: sid(5), score: 60 }, { id: sid(99), score: 5 }]);
    const response = await run(t, request([sid(1)]));
    await t.clock.until(t.catalog.similar(sid(2), 'user')); // now stored, to be used by the next pool
    const again = await run(t, request([sid(1)]));
    expect(again.edges.filter((e) => e.source === sid(1) && e.target === sid(2))).toEqual([{ source: sid(1), target: sid(2), score: 120 }]);
    expect(again.edges.every((e) => e.source < e.target)).toBe(true);
    expect(again.edges.every((e) => ids(again).includes(e.source) && ids(again).includes(e.target))).toBe(true);
    expect(ids(response)).toContain(sid(1));
  });

  it('gives each song its album, and the year of the album when the release date is missing', async () => {
    const t = smallWorld();
    t.world.songs.get(sid(1))!.date = '2024-05-13';
    t.world.songs.get(sid(1))!.album = 'Armageddon';
    t.world.songs.get(sid(2))!.album = 'Older';
    t.world.songs.get(sid(2))!.year = 2017;
    const response = await run(t, request([sid(1)]));
    const byId = new Map(response.songs.map((song) => [song.id, song]));
    expect(byId.get(sid(1))).toMatchObject({ album: 'Armageddon', releaseDate: '2024-05-13' });
    expect(byId.get(sid(2))).toMatchObject({ album: 'Older', releaseDate: '2017' });
    expect(byId.get(sid(3))).toMatchObject({ album: null, releaseDate: null });
  });

  it('says which songs have a cover and how long they are (server/covers.ts)', async () => {
    const t = smallWorld();
    t.world.songs.get(sid(1))!.caa = { caa_release_mbid: aid(900), caa_id: 38_000_000_001 };
    t.world.songs.get(sid(1))!.length = 178_000;
    t.world.songs.get(sid(2))!.caa = { release_group_mbid: aid(901) };
    const response = await run(t, request([sid(1)]));
    const byId = new Map(response.songs.map((song) => [song.id, song]));
    expect(byId.get(sid(1))).toMatchObject({ cover: true, lengthMs: 178_000 });
    expect(byId.get(sid(2))).toMatchObject({ cover: true });
    expect(byId.get(sid(2))!.lengthMs).toBeUndefined();
    expect(byId.get(sid(3))!.cover).toBeUndefined();
  });
});

describe('pool: shares', () => {
  it('shares sum to 1; the taste gets max(0.2, own / (own + listens)) and each chosen item an equal part by strength', async () => {
    const t = setup({ genreSeeds: { kpop: [sid(21), sid(22), sid(23), sid(24)] } });
    for (let n = 21; n <= 24; n++) addSong(t.world, n, 20 + n);
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    for (let n = 31; n <= 34; n++) addSong(t.world, n, 9, { listens: 5000 - n });
    t.world.artistSongs.set(aid(9), [sid(31), sid(32), sid(33), sid(34)]);
    await t.clock.until(t.catalog.loadSongs([sid(21), sid(22), sid(23), sid(24)], 'user'));
    let seen: Parameters<PoolObserver>[0] | undefined;
    await run(t, request([sid(1), sid(2)], { genres: { kpop: 1 }, artists: { [aid(9)]: 2 } }), undefined, (info) => { seen = info; });

    const own = 3 ** -DECAY;
    const listens = 2 ** -DECAY + 1;
    const taste = Math.max(0.2, own / (own + listens));
    const total = [...seen!.weights.values()].reduce((sum, w) => sum + w, 0);
    close(total, 1);
    // artist (strength 2 of 3): its 3 songs; genre (strength 1 of 3): its first 3 seeds
    for (const n of [31, 32, 33]) close(seen!.weights.get(sid(n))!, taste * (2 / 3) / 3);
    expect(seen!.weights.has(sid(34))).toBe(false);
    for (const n of [21, 22, 23]) close(seen!.weights.get(sid(n))!, taste * (1 / 3) / 3);
    close(seen!.weights.get(sid(2))!, (1 - taste) * 1 / (1 + 2 ** -DECAY));
    close(seen!.weights.get(sid(1))!, (1 - taste) * 2 ** -DECAY / (1 + 2 ** -DECAY));
  });

  it('gives all the weight to the taste before the first listen, and puts songs of the chosen era first among the seeds of a genre', async () => {
    const t = setup({ genreSeeds: { rock: [sid(1), sid(2), sid(3), sid(4)] } });
    addSong(t.world, 1, 1, { date: '1975-01-01' }); addSong(t.world, 2, 2, { date: '1985-01-01' });
    addSong(t.world, 3, 3, { date: '1995-01-01' }); addSong(t.world, 4, 4, { date: '1990-06-01' });
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(3), sid(4)], 'user'));
    let seen: Parameters<PoolObserver>[0] | undefined;
    const response = await run(t, request([], { genres: { rock: 2 }, eras: ['1990s'] }), undefined, (info) => { seen = info; });
    expect([...seen!.weights.keys()].sort()).toEqual([sid(1), sid(3), sid(4)].sort());
    for (const w of seen!.weights.values()) close(w, 1 / 3);
    expect(ids(response).slice(0, 3)).toEqual([sid(3), sid(4), sid(1)]);
  });
});

describe('pool: choosing', () => {
  it('takes at most 3 songs of one artist from the candidates, and keeps a listened song whatever the limit', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: 100 });
    for (let n = 2; n <= 8; n++) addSong(t.world, n, 2, { listens: 100 });
    addSong(t.world, 9, 3, { listens: 100 });
    t.world.similar.set(sid(1), [2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: sid(n), score: 100 - n })));
    const response = await run(t, request([sid(1), sid(8), sid(7), sid(6), sid(5)]));
    const byArtist = response.songs.filter((song) => song.artists[0]!.id === aid(2)).map((song) => song.id);
    expect(ids(response)).toEqual(expect.arrayContaining([sid(8), sid(7), sid(6), sid(5), sid(1)]));
    expect(byArtist.length).toBe(4); // the four listened songs; no candidate of that artist is added after them
    expect(PER_ARTIST).toBe(3);

    const fresh = smallWorldWithManyOfOneArtist();
    const pool = await run(fresh, request([sid(1)]));
    expect(pool.songs.filter((song) => song.artists[0]!.id === aid(2))).toHaveLength(3);
    expect(pool.songs).toHaveLength(1 + 3 + 1);
  });

  it('leaves out a second recording of the same title and artist, but never a listened one', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: 100 });
    addSong(t.world, 2, 2, { title: 'Hello', listens: 100 });
    addSong(t.world, 3, 2, { title: 'Hello (Remastered)', listens: 100 });
    addSong(t.world, 4, 3, { title: 'Other', listens: 100 });
    t.world.similar.set(sid(1), [{ id: sid(2), score: 90 }, { id: sid(3), score: 80 }, { id: sid(4), score: 10 }]);
    const response = await run(t, request([sid(1)]));
    expect(ids(response)).toEqual([sid(1), sid(2), sid(4)]);
    const both = await run(t, request([sid(3), sid(1), sid(2)]));
    expect(ids(both)).toEqual(expect.arrayContaining([sid(1), sid(2), sid(3)]));
  });

  it('never has more than 150 songs', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: 100 });
    const list = [];
    for (let n = 2; n <= 400; n++) { addSong(t.world, n, 100 + n, { listens: 100 }); list.push({ id: sid(n), score: 1000 - n }); }
    t.world.similar.set(sid(1), list);
    const response = await run(t, request([sid(1)]));
    expect(response.songs).toHaveLength(POOL_SIZE);
    expect(new Set(ids(response)).size).toBe(POOL_SIZE);
  });

  it('answers the same for the same stored information and the same request', async () => {
    const first = await run(smallWorld(), request([sid(1)]));
    const second = await run(smallWorld(), request([sid(1)]));
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

function smallWorldWithManyOfOneArtist() {
  const t = setup();
  addSong(t.world, 1, 1, { listens: 100 });
  for (let n = 2; n <= 8; n++) addSong(t.world, n, 2, { listens: 100 });
  addSong(t.world, 9, 3, { listens: 100 });
  t.world.similar.set(sid(1), [2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: sid(n), score: 100 - n })));
  return t;
}

describe('pool: songs without a list (bridges)', () => {
  it('connects through the same artist and similar artists, with half the weight shared by the bridge songs', async () => {
    const t = setup();
    addSong(t.world, 1, 10, { listens: 100 });
    for (const n of [2, 3, 4]) addSong(t.world, n, 10, { listens: 1000 - n });
    addSong(t.world, 5, 20, { listens: 700 }); addSong(t.world, 6, 20, { listens: 600 }); addSong(t.world, 7, 20, { listens: 500 });
    addSong(t.world, 8, 21, { listens: 400 });
    t.world.artistSongs.set(aid(10), [sid(1), sid(2), sid(3), sid(4)]);
    t.world.artistSongs.set(aid(20), [sid(5), sid(6), sid(7)]);
    t.world.artistSongs.set(aid(21), [sid(8)]);
    t.world.similarArtists.set(aid(10), [{ id: aid(21), score: 50 }, { id: aid(20), score: 40 }]);
    // song 1 has no co-listen data at all; its metadata gives the artist
    let seen: Parameters<PoolObserver>[0] | undefined;
    const response = await run(t, request([sid(1)]), undefined, (info) => { seen = info; });
    // same artist: the 3 most listened (not song 1 itself: 2, 3, 4); similar artists: 2 songs each (5, 6) and (8); 6 songs
    const bridge = [sid(2), sid(3), sid(4), sid(5), sid(6), sid(8)];
    for (const id of bridge) close(seen!.r.get(id)!, 0.5 / bridge.length);
    expect(seen!.r.has(sid(7))).toBe(false);
    // song 4 is the fourth song of artist 10 (song 1 and the bridge songs 2 and 3 are in already): the limit of 3 holds
    expect(ids(response)).toEqual(expect.arrayContaining(bridge.filter((id) => id !== sid(4))));
    expect(ids(response)).not.toContain(sid(4));
    expect(response.songs.every((song) => song.tagOnly)).toBe(true); // there is no co-listen line at all
  });

  it('falls back to the songs that stand for the genre of the artist when there are too few', async () => {
    const t = setup({ genreSeeds: { pop: [sid(11), sid(12), sid(13), sid(14), sid(15), sid(16)] } });
    for (let n = 11; n <= 16; n++) addSong(t.world, n, 30 + n);
    addSong(t.world, 1, 10, { listens: 100 });
    addSong(t.world, 2, 10, { listens: 90 });
    t.world.artistSongs.set(aid(10), [sid(1), sid(2)]);
    let seen: Parameters<PoolObserver>[0] | undefined;
    await run(t, request([sid(1)]), undefined, (info) => { seen = info; });
    // song 2 + 5 genre songs share 0.5
    const bridge = [sid(2), sid(11), sid(12), sid(13), sid(14), sid(15)];
    for (const id of bridge) close(seen!.r.get(id)!, 0.5 / bridge.length);
    expect(seen!.r.has(sid(16))).toBe(false);
  });
});

describe('pool: when things go wrong', () => {
  it('answers from the store when the deadline has already passed, and says it is degraded', async () => {
    const t = smallWorld();
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(3), sid(4)], 'user'));
    t.world.down = true;
    const before = t.calls.length;
    const response = await run(t, request([sid(1)]), AbortSignal.abort());
    expect(ids(response)).toEqual([sid(1), sid(2), sid(3), sid(4)]);
    expect(response.degraded).toBe(true);
    expect(t.calls.length).toBe(before); // nothing was sent after the deadline
  });

  it('answers from the store when every service fails', async () => {
    const t = smallWorld();
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(3), sid(4)], 'user'));
    t.world.down = true;
    const response = await run(t, request([sid(1)]));
    expect(ids(response)).toEqual([sid(1), sid(2), sid(3), sid(4)]);
    expect(response.degraded).toBe(true);
  });

  it('reports no songs when there is nothing at all', async () => {
    const t = setup();
    t.world.down = true;
    await expect(t.clock.until(createPoolService(t.catalog).build(request([sid(1)]), new AbortController().signal))).rejects.toBeInstanceOf(NoSongsError);
  });

  it('puts a listened song that the service does not know into missing and out of the songs', async () => {
    const t = smallWorld();
    addSong(t.world, 7, 7, { known: false });
    const response = await run(t, request([sid(1), sid(7)]));
    expect(response.missing).toEqual([sid(7)]);
    expect(ids(response)).not.toContain(sid(7));
    expect(ids(response)).toContain(sid(1));
  });

  it('reports the chosen artist whose songs are not ready when time is up', async () => {
    const t = smallWorld();
    addSong(t.world, 50, 5, { listens: 10 });
    t.world.artistSongs.set(aid(5), [sid(50)]);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(3), sid(4)], 'user'));
    t.world.stall = ['musicbrainz.org'];
    const abort = new AbortController();
    const service = createPoolService(t.catalog);
    const pending = service.build(request([sid(1)], { artists: { [aid(5)]: 1 } }), abort.signal);
    await t.clock.settle();
    abort.abort();
    const response = await t.clock.until(pending);
    expect(response.pendingArtists).toEqual([aid(5)]);
    expect(response.degraded).toBe(true);
    expect(ids(response)).toContain(sid(1));
    // the request for the artist is not dropped: when the service answers, the next pool has the songs
    t.world.stall = [];
    await t.clock.advance(60_000);
    const next = await run(t, request([sid(1)], { artists: { [aid(5)]: 1 } }));
    expect(next.pendingArtists).toEqual([]);
    expect(ids(next)).toContain(sid(50));
  });
});

describe('pool: what leaves the computer', () => {
  it('sends ids and nothing of the taste: no genre, era or strength', async () => {
    const t = smallWorld();
    addSong(t.world, 50, 5, { listens: 10 });
    t.world.artistSongs.set(aid(5), [sid(50)]);
    await run(t, request([sid(1)], { genres: { jazz: 2, kpop: 1 }, artists: { [aid(5)]: 2 }, eras: ['1990s'] }));
    await t.clock.advance(60_000);
    const sent = JSON.stringify(t.calls.map((c) => [c.url, c.body, c.headers]));
    for (const secret of ['jazz', 'kpop', '1990s', 'genres', 'eras', 'strength', 'birth', 'name']) expect(sent).not.toContain(secret);
    expect(t.calls.length).toBeGreaterThan(3);
  });
});

describe('pool: the background', () => {
  it('fetches the lists it could not wait for, but not more than 16, and asks for them as background', async () => {
    const t = setup();
    for (let n = 1; n <= 40; n++) addSong(t.world, n, n, { listens: 100 });
    const history = Array.from({ length: 12 }, (_, i) => sid(i + 1));
    for (let n = 1; n <= 12; n++) t.world.similar.set(sid(n), [{ id: sid(30 + n), score: 10 }]);
    await run(t, request(history));
    const before = t.callsTo('similar-recordings').length;
    await t.clock.advance(60_000);
    const asked = t.callsTo('similar-recordings').map((c) => ((c.body as { recording_mbids: string[] }[])[0]!).recording_mbids[0]);
    expect(new Set(asked).size).toBe(asked.length);
    expect(before).toBeLessThanOrEqual(6 + 4); // starting songs and candidates
    expect(asked.length).toBeLessThanOrEqual(before + 16 + AHEAD_REQUESTS); // and the work ahead (server-small-pool.test.ts)
    for (const id of history) expect(asked).toContain(id); // all 12 starting songs got their lists, 6 now and 6 afterwards
  });
});

describe('pool: the listened song comes first', () => {
  it('asks for the list of the latest listened song before waiting for the songs of a chosen artist', async () => {
    const t = smallWorld();
    addSong(t.world, 50, 5, { listens: 10 });
    t.world.artistSongs.set(aid(5), [sid(50)]);
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2)], 'user'));
    t.world.stall = ['musicbrainz.org'];
    const abort = new AbortController();
    const pending = createPoolService(t.catalog).build(request([sid(2), sid(1)], { artists: { [aid(5)]: 1 } }), abort.signal);
    await t.clock.settle();
    const askedIds = () => t.callsTo('similar-recordings').map((c) => ((c.body as { recording_mbids: string[] }[])[0]!).recording_mbids[0]);
    expect(askedIds()).toEqual([sid(1)]); // at once, while the songs of the artist are still being waited for
    await t.clock.advance(1200);
    expect(askedIds()).toEqual([sid(1), sid(2)]); // the latest first, then the one before
    abort.abort();
    await t.clock.until(pending);
  });

  it('gets the lists of the best neighbours at once, so that the first pool has the lines the next one would have', async () => {
    const t = smallWorld(); // nothing stored: the list of song 2 is not known
    let seen: Parameters<PoolObserver>[0] | undefined;
    const response = await run(t, request([sid(1)]), undefined, (info) => { seen = info; });
    close(seen!.r.get(sid(6))!, 0.3);
    close(seen!.r.get(sid(5))!, 0.2);
    expect(response.edges.some((e) => e.source === sid(2) && e.target === sid(5))).toBe(true);
    const asked = t.callsTo('similar-recordings').length;
    await t.clock.advance(60_000);
    expect(t.callsTo('similar-recordings').length).toBeLessThanOrEqual(asked + 3); // little is left for the background
  });

  it('says degraded when the list of the listened song cannot be had in time', async () => {
    const t = smallWorld();
    t.world.stall = ['similar-recordings'];
    const abort = new AbortController();
    const pending = createPoolService(t.catalog).build(request([sid(1)]), abort.signal);
    await t.clock.settle();
    abort.abort();
    const response = await t.clock.until(pending);
    expect(response.degraded).toBe(true);
    expect(ids(response)).toContain(sid(1));
  });

  it('is not degraded when the listened song simply has no similar songs', async () => {
    const t = smallWorld();
    t.world.similar.set(sid(1), []);
    const response = await run(t, request([sid(1)]));
    expect(response.degraded).toBe(false);
  });

  it('keeps the best 40 neighbours of the listened song in the pool, however much the taste brings in', async () => {
    const seeds = [201, 202, 203];
    const t = setup({ genreSeeds: { rock: seeds.map(sid) } });
    addSong(t.world, 1, 1, { listens: 100 });
    for (const n of seeds) addSong(t.world, n, n, { listens: 100 });
    // 50 neighbours of the listened song with fast falling scores; 3 x 50 neighbours of the taste songs, all as strong as can be
    for (let k = 0; k < 50; k++) addSong(t.world, 1000 + k, 1000 + k, { listens: 100 });
    t.world.similar.set(sid(1), Array.from({ length: 50 }, (_, k) => ({ id: sid(1000 + k), score: Math.round(1000 * 0.9 ** k) })));
    seeds.forEach((seed, i) => {
      for (let k = 0; k < 50; k++) addSong(t.world, 2000 + i * 100 + k, 2000 + i * 100 + k, { listens: 100 });
      t.world.similar.set(sid(seed), Array.from({ length: 50 }, (_, k) => ({ id: sid(2000 + i * 100 + k), score: 100 })));
    });
    const response = await run(t, request([sid(1)], { genres: { rock: 2 } }));
    const inPool = new Set(ids(response));
    for (let k = 0; k < NEIGHBOURS_KEPT; k++) expect(inPool.has(sid(1000 + k)), `neighbour ${k}`).toBe(true);
    expect(response.songs.length).toBeLessThanOrEqual(POOL_SIZE);
  });
});

describe('pool: no variants, no [unknown]', () => {
  it('leaves covers, remixes and the like and songs of [unknown] out, unless heard or chosen by artist', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { title: 'Original', listens: 100 });
    addSong(t.world, 2, 2, { title: 'Other', listens: 100 });
    addSong(t.world, 3, 3, { title: 'Other (Remix)', listens: 100 });
    addSong(t.world, 4, 4, { title: "Can't Stop (English Version)", listens: 100 });
    t.world.artistNames.set(aid(5), '[unknown]');
    addSong(t.world, 5, 5, { title: 'Nameless', listens: 100 });
    addSong(t.world, 6, 6, { title: 'Original (Live)', listens: 100 }); // heard
    addSong(t.world, 7, 7, { title: 'Chosen (Karaoke Version)', listens: 100 }); // chosen by artist
    addSong(t.world, 8, 8, { title: 'Fine', listens: 100 });
    t.world.similar.set(sid(1), [2, 3, 4, 5, 6, 8].map((n) => ({ id: sid(n), score: 100 - n })));
    t.world.artistSongs.set(aid(7), [sid(7)]);
    const response = await run(t, request([sid(1), sid(6)], { artists: { [aid(7)]: 1 } }));
    const got = ids(response);
    for (const n of [1, 2, 6, 7, 8]) expect(got, `song ${n}`).toContain(sid(n));
    for (const n of [3, 4, 5]) expect(got, `song ${n}`).not.toContain(sid(n));
  });
});

describe('pool: while the store fills', () => {
  it('changes only while lists come in, and stops changing once they are stored', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: 100 });
    // song 1 lists songs 2..12; each of those lists two songs of its own
    for (let n = 2; n <= 12; n++) {
      addSong(t.world, n, n, { listens: 100 });
      addSong(t.world, 100 + 2 * n, 100 + 2 * n, { listens: 100 });
      addSong(t.world, 101 + 2 * n, 101 + 2 * n, { listens: 100 });
      t.world.similar.set(sid(n), [{ id: sid(100 + 2 * n), score: 50 }, { id: sid(101 + 2 * n), score: 40 }]);
    }
    t.world.similar.set(sid(1), Array.from({ length: 11 }, (_, i) => ({ id: sid(i + 2), score: 100 - i })));
    const service = createPoolService(t.catalog);
    const build = () => t.clock.until(service.build(request([sid(1)]), new AbortController().signal));
    const first = await build();
    await t.clock.advance(120_000); // the lists handed to the background arrive
    const second = await build();
    await t.clock.advance(120_000);
    const third = await build();
    expect(JSON.stringify(second)).not.toBe(JSON.stringify(first));
    expect(JSON.stringify(third)).toBe(JSON.stringify(second));
  });
});

describe('pool: songs that are too few to wait for', () => {
  /**
   * Song 1 was listened to together with 2 to 51, and each of the next ten with 25 more. Everything is stored, but not the information
   * about `unknown`, and the lists of only `lists` of the ten: four more are asked for at once, the others after the answer.
   */
  async function fullWorld(unknown: readonly number[], { lists = 4, noRelease = [] as readonly number[] } = {}) {
    const t = setup();
    for (let n = 1; n <= 301; n++) addSong(t.world, n, n, { album: `Album ${n}` });
    t.world.similar.set(sid(1), Array.from({ length: 50 }, (_, i) => ({ id: sid(2 + i), score: 200 - i })));
    for (let n = 2; n <= 11; n++) t.world.similar.set(sid(n), Array.from({ length: 25 }, (_, i) => ({ id: sid(52 + (n - 2) * 25 + i), score: 100 - i })));
    const all = Array.from({ length: 301 }, (_, i) => i + 1);
    for (let n = 1; n <= 1 + lists; n++) await t.clock.until(t.catalog.similar(sid(n), 'user'));
    t.db.addNamedSongs(all.map((n) => ({ id: sid(n), title: `Song ${n}`, artist: `Artist ${n}` })));
    await t.clock.until(t.catalog.loadSongs(all.filter((n) => !unknown.includes(n)).map(sid), 'user'));
    await t.clock.until(t.catalog.loadListens(all.map(sid), 'user'));
    const old = t.clock.now() - TTL.song - 1;
    for (const n of noRelease) t.db.sqlite.prepare('UPDATE songs SET album = NULL, meta_at = ? WHERE id = ?').run(old, sid(n));
    const asked = () => t.callsTo('/metadata/').flatMap((call) => (call.body as { recording_mbids: string[] }).recording_mbids);
    const service = createPoolService(t.catalog);
    /** The pool, and the songs that were asked about before it was there. */
    const ask = async () => {
      const before = asked().length;
      return t.clock.until(service.build(request([sid(1)]), new AbortController().signal).then((pool) => ({ pool, waitedFor: asked().slice(before).sort() })));
    };
    return { ...t, ask, asked };
  }
  const far = [202, 227, 228]; // only in the lists that come last (of the songs 8 and 9)

  it('answers without a few unknown songs, asks for them afterwards, and has them the next time', async () => {
    const whole = await fullWorld([]);
    const t = await fullWorld(far);
    const [complete, first] = [await whole.ask(), await t.ask()];
    expect(first.waitedFor).toEqual([]);
    expect(first.pool.degraded).toBe(false);
    expect(ids(complete.pool)).toEqual(expect.arrayContaining(far.map(sid)));
    expect(ids(first.pool)).toEqual(ids(complete.pool).filter((id) => !far.map(sid).includes(id)));
    for (const world of [whole, t]) await world.clock.advance(60_000);
    expect(t.asked().filter((id) => far.map(sid).includes(id)).sort()).toEqual(far.map(sid)); // once
    expect((await t.ask()).pool).toEqual((await whole.ask()).pool);
  });

  it('uses songs without a release as they are, and asks for their album afterwards', async () => {
    const t = await fullWorld([], { noRelease: Array.from({ length: 30 }, (_, i) => 52 + i) });
    const first = await t.ask();
    expect(first.waitedFor).toEqual([]);
    expect(first.pool.songs.find((song) => song.id === sid(52))!.album).toBeNull();
    await t.clock.advance(60_000);
    expect((await t.ask()).pool.songs.find((song) => song.id === sid(52))!.album).toBe('Album 52');
  });

  it('waits when many are unknown, for one of the best neighbours of the listened song, and when no list is missing', async () => {
    const many = Array.from({ length: 50 }, (_, i) => 202 + i);
    for (const [unknown, lists] of [[many, 4], [[2], 4], [far, 10]] as const) {
      const { pool, waitedFor } = await (await fullWorld(unknown, { lists })).ask();
      expect(waitedFor).toContain(sid(unknown[0]!));
      expect(ids(pool)).toContain(sid(unknown[0]!));
    }
  });
});
