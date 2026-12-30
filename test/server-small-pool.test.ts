// @vitest-environment node
// The songs of a chosen small genre in the pool, and the work ahead for the next press (docs/impl/v3/b-small-genre-pool.md).
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AHEAD_REQUESTS, BACKGROUND_LISTS, SEEDS_BESIDE_SMALL, SEEDS_PER_GENRE, SMALL_SEEDS } from '../server/config.ts';
import type { Bootstrap } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolObserver } from '../server/pool.ts';
import { parsePoolRequest } from '../server/routes.ts';
import { artistKeys, artistNamesOf } from '../server/same-artist.ts';
import { smallSeedsOf } from '../server/small-seeds.ts';
import type { PoolRequest } from '../src/api/types.ts';
import { createRecommender, DEFAULT_SETTINGS, SMALL_GENRES } from '../src/core/index.ts';
import type { SmallGenreId, Taste } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const bootstrap = JSON.parse(readFileSync(new URL('../server/data/bootstrap.json', import.meta.url), 'utf8')) as Bootstrap;
const jazz = (small?: SmallGenreId[], more: Partial<Taste> = {}): Taste => ({ genres: { jazz: 2 }, artists: {}, eras: [], ...(small ? { small } : {}), ...more });

/** Songs 1-8 stand for jazz, 11-18 for cool jazz, 21-28 for bebop; none has a list. */
async function world() {
  const range = (from: number) => Array.from({ length: 8 }, (_, i) => sid(from + i));
  const t = setup({ genreSeeds: { jazz: range(1), rock: range(31) } });
  Object.assign(t.catalog.smallSeeds, { 'cool jazz': range(11), bebop: range(21) });
  for (const n of [...range(1), ...range(11), ...range(21), ...range(31)].map((id) => parseInt(id.slice(-12), 16))) {
    addSong(t.world, n, n, { date: n % 10 === 8 ? '1995-01-01' : '1960-01-01' });
  }
  await t.clock.until(t.catalog.loadSongs([...t.world.songs.keys()], 'user'));
  return t;
}
async function starts(t: Setup, taste: Taste) {
  let seen: Parameters<PoolObserver>[0] | undefined;
  await t.clock.until(createPoolService(t.catalog, (info) => { seen = info; }).build({ taste, history: [] }, new AbortController().signal));
  return [...seen!.weights.keys()].sort();
}
const list = (...ns: number[]) => ns.map(sid).sort();

describe('the starting songs with a small genre', () => {
  it('are its best songs first, and some of the big genre beside them', async () => {
    const t = await world();
    expect(await starts(t, jazz())).toEqual(list(1, 2, 3));
    expect(await starts(t, jazz([]))).toEqual(list(1, 2, 3));
    expect(await starts(t, jazz(['cool jazz']))).toEqual(list(11, 12, 13, 14, 1, 2));
    expect([SMALL_SEEDS, SEEDS_BESIDE_SMALL, SEEDS_PER_GENRE]).toEqual([4, 2, 3]);
  });

  it('are shared fairly among several, and songs of a chosen era go first', async () => {
    const t = await world();
    expect(await starts(t, jazz(['cool jazz', 'bebop']))).toEqual(list(11, 12, 21, 22, 1, 2));
    expect(await starts(t, jazz(['cool jazz', 'bebop'], { eras: ['1990s'] }))).toEqual(list(18, 11, 28, 21, 8, 1));
  });

  it('leave the other big genres as they were', async () => {
    const t = await world();
    expect(await starts(t, jazz(['bebop'], { genres: { jazz: 1, rock: 1 } }))).toEqual(list(21, 22, 23, 24, 1, 2, 31, 32, 33));
  });

  it('come from the rest of the store when few are shipped, and from the big genre when there are too few', async () => {
    const t = await world();
    t.catalog.smallSeeds['cool jazz'] = [sid(11)];
    t.catalog.smallSeeds.bebop = [];
    addSong(t.world, 50, 50, { tags: [{ tag: 'cool jazz', count: 2 }], listens: 10 });
    addSong(t.world, 51, 51, { tags: [{ tag: 'cool jazz', count: 1 }], listens: 900 });
    addSong(t.world, 52, 51, { tags: [{ tag: 'cool jazz', count: 1 }], listens: 800 });
    addSong(t.world, 53, 53, { tags: [{ tag: 'cool jazz', count: 0 }], listens: 9000 });
    addSong(t.world, 54, 54, { title: 'Song (Karaoke)', tags: [{ tag: 'cool jazz', count: 5 }], listens: 9000 });
    await t.clock.until(t.catalog.loadSongs([50, 51, 52, 53, 54].map(sid), 'user'));
    await t.clock.until(t.catalog.loadListens([50, 51, 52, 53, 54].map(sid), 'user'));
    expect(await starts(t, jazz(['cool jazz']))).toEqual(list(11, 50, 51, 52, 1, 2));
    expect(await starts(t, jazz(['bebop']))).toEqual(list(1, 2, 3));
  });
});

describe('the shipped songs of the small genres', () => {
  const seeds = smallSeedsOf(bootstrap);
  const songs = new Map(bootstrap.songs.map((song) => [song.id, song]));
  it('are enough for every small genre, all carry its tag, and come from many artists', () => {
    for (const { id } of SMALL_GENRES) {
      const own = seeds[id]!;
      expect(own.length, id).toBeGreaterThanOrEqual(2 * SMALL_SEEDS);
      for (const song of own) {
        const { tags } = songs.get(song)!;
        expect([...tags.recording, ...tags.artist].some((t) => t.tag === id && t.count >= 1), id).toBe(true);
      }
      expect(new Set(own.slice(0, SMALL_SEEDS).map((song) => songs.get(song)!.artists[0]!.id)).size, id).toBe(SMALL_SEEDS);
    }
  });
  it('do not depend on the order of the shipped songs', () => {
    expect(smallSeedsOf({ ...bootstrap, songs: [...bootstrap.songs].reverse() })).toEqual(seeds);
  });
});

describe('the pool', () => {
  it('takes in the other shipped songs of a chosen small genre too, also when every service is down', async () => {
    const t = await world();
    const build = (taste: Taste) => t.clock.until(createPoolService(t.catalog).build({ taste, history: [] }, new AbortController().signal));
    const plainPool = (await build(jazz())).songs.map((song) => song.id);
    expect(plainPool.filter((id) => list(11, 12, 13, 14, 15, 16, 17, 18).includes(id))).toEqual([]);
    const pool = (await build(jazz(['cool jazz', 'bebop']))).songs.map((song) => song.id);
    expect(pool).toEqual(expect.arrayContaining(list(11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28)));
  });

  it('has a song once when a band and its leader both have it, but keeps the covers of others', async () => {
    const t = setup({ genreSeeds: { pop: [1, 2, 3].map(sid) } });
    t.world.artistNames.set(aid(1), 'Bob Marley');
    t.world.artistNames.set(aid(2), 'Bob Marley & The Wailers');
    t.world.artistNames.set(aid(3), 'Eric Clapton');
    for (const n of [1, 2, 3]) addSong(t.world, n, n, { title: 'I Shot the Sheriff' });
    addSong(t.world, 4, 2, { title: 'I Shot the Sheriff (false start)' });
    const pool = await t.clock.until(createPoolService(t.catalog).build({ taste: { genres: { pop: 1 }, artists: {}, eras: [] }, history: [] }, new AbortController().signal));
    expect(pool.songs.map((song) => song.id).sort()).toEqual([sid(1), sid(3)]);
    // An outtake of the band is no double of the leader's song.
    t.catalog.genreSeeds.pop = [sid(4), sid(1), sid(3)];
    const other = await t.clock.until(createPoolService(t.catalog).build({ taste: { genres: { pop: 1 }, artists: {}, eras: [] }, history: [] }, new AbortController().signal));
    expect(other.songs.map((song) => song.id)).toEqual(expect.arrayContaining([sid(1), sid(4)]));
    // Listened songs all stay.
    const heard = await t.clock.until(createPoolService(t.catalog).build({ taste: { genres: {}, artists: {}, eras: [] }, history: [sid(1), sid(2)] }, new AbortController().signal));
    expect(heard.songs.map((song) => song.id)).toEqual(expect.arrayContaining([sid(1), sid(2)]));
  });
});

describe('an artist under several names', () => {
  const names = artistNamesOf(bootstrap.songs);
  const same = (a: [string, string], b: [string, string]) => {
    const keys = artistKeys({ id: b[0], name: b[1] }, b[1], names);
    return artistKeys({ id: a[0], name: a[1] }, a[1], names).some((key) => keys.includes(key));
  };
  const idOf = (name: string) => bootstrap.songs.flatMap((song) => song.artists).find((artist) => artist.name === name)!.id;
  it('is known by the shared id, by the names it is credited with, and without its band', () => {
    expect(same(['x', 'Dave Brubeck'], ['y', 'Dave Brubeck Quartet'])).toBe(true);
    expect(same(['x', 'Bob Marley'], ['y', 'Bob Marley & The Wailers'])).toBe(true);
    expect(same([idOf('Bob Marley & The Wailers'), 'Bob Marley'], ['y', 'The Wailers'])).toBe(true);
    expect(same(['x', 'Anything'], ['x', 'Something else'])).toBe(true);
  });
  it('is not mixed up with others', () => {
    for (const [a, b] of [['Bob Marley', 'Eric Clapton'], ['Bob Marley', 'Peter Tosh'], ['Zedd', 'Zedd & Alessia Cara'], ['Red Velvet', 'Red Velvet - IRENE & SEULGI'], ['!!!', '???']]) {
      expect(same(['x', a!], ['y', b!]), `${a} / ${b}`).toBe(false);
    }
  });
});

describe('the request', () => {
  const body = (small: unknown) => ({ taste: { genres: { jazz: 1 }, artists: {}, eras: [], small }, history: [] });
  it('takes known small genres of the chosen big ones and drops the others', () => {
    expect(parsePoolRequest(body(['cool jazz', 'hard rock', 'nonsense', 3, 'cool jazz'])).taste.small).toEqual(['cool jazz']);
    expect(parsePoolRequest(body(['hard rock'])).taste).not.toHaveProperty('small');
    expect(parsePoolRequest(body([])).taste).not.toHaveProperty('small');
    for (const small of ['cool jazz', null, { 0: 'cool jazz' }]) expect(() => parsePoolRequest(body(small))).toThrow('취향 형식이 올바르지 않아요.');
  });
});

describe('work ahead', () => {
  /** Every song is listened to together with the next eight. */
  function chain() {
    const t = setup({ genreSeeds: { pop: [sid(1), sid(2), sid(3)] } });
    for (let n = 1; n <= 200; n++) {
      addSong(t.world, n, n);
      t.world.similar.set(sid(n), Array.from({ length: 8 }, (_, i) => ({ id: sid(n + i + 1), score: 90 - 10 * i })));
    }
    return t;
  }
  const request = (history: string[]): PoolRequest => ({ taste: { genres: { pop: 1 }, artists: {}, eras: [] }, history });
  const never = () => new AbortController().signal;

  it('prepares the pools after a press on a recommendation, so that nobody waits for such a press', async () => {
    const t = chain();
    const service = createPoolService(t.catalog);
    const pool = await t.clock.until(service.build(request([]), never()));
    const five = createRecommender({ nodes: pool.songs, edges: pool.edges, listenCounts: pool.listenCounts, relations: pool.relations })
      .recommend(request([]).taste, [], DEFAULT_SETTINGS).recommendations.map(({ id }) => id);
    await t.clock.advance(200_000);
    const at = t.clock.now();
    await t.clock.until(service.build(request([five[0]!]), never()));
    expect(t.clock.now()).toBe(at);
  });

  it('is limited', async () => {
    const t = chain();
    await t.clock.until(createPoolService(t.catalog).build(request([]), never()));
    const answered = t.calls.length;
    await t.clock.advance(600_000);
    expect(t.calls.length).toBeGreaterThan(answered);
    expect(t.calls.length - answered).toBeLessThanOrEqual(BACKGROUND_LISTS + AHEAD_REQUESTS);
  });

  it('is not counted as a use of the cache', async () => {
    const t = chain();
    await t.clock.until(createPoolService(t.catalog).build(request([]), never()));
    const seen = JSON.stringify(t.catalog.stats);
    await t.clock.advance(9000);
    expect(t.catalog.ahead.left).toBeLessThan(AHEAD_REQUESTS);
    expect(JSON.stringify(t.catalog.stats)).toBe(seen);
  });

  it('ends as soon as somebody asks for a pool, and does not begin while another one is waited for', async () => {
    const t = chain();
    const service = createPoolService(t.catalog);
    await t.clock.until(service.build(request([]), never()));
    await t.clock.advance(5000);
    t.world.stall = ['similar-recordings'];
    const stop = new AbortController();
    const slow = service.build(request([sid(150)]), stop.signal);
    await t.clock.settle();
    const { left } = t.catalog.ahead;
    t.world.stall = [];
    await t.clock.until(service.build(request([sid(1)]), never()));
    await t.clock.advance(3000);
    expect(t.catalog.ahead.left).toBe(left);
    stop.abort();
    await t.clock.until(slow);
  });
});

describe('what work ahead brings', () => {
  it('is laid ready, and stored only when somebody asks for it: a pool is the same with and without it', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 40 }]);
    await expect(t.catalog.similar(sid(1), 'ahead')).rejects.toMatchObject({ kind: 'busy' }); // no work ahead was allowed yet
    t.catalog.ahead.left = 1;
    expect(await t.clock.until(t.catalog.similar(sid(1), 'ahead'))).toEqual([{ id: sid(2), score: 40 }]);
    expect(t.catalog.cachedSimilar(sid(1))).toBeNull();
    expect(t.db.listsOf([sid(1)]).size).toBe(0);
    expect(await t.clock.until(t.catalog.similar(sid(1), 'user'))).toEqual([{ id: sid(2), score: 40 }]);
    expect(t.catalog.cachedSimilar(sid(1))).toEqual([{ id: sid(2), score: 40 }]);
    expect(t.callsTo('similar-recordings')).toHaveLength(1);
  });

  it('renews nothing that is old', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 40 }]);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    await t.clock.until(t.catalog.loadListens([sid(1)], 'user'));
    await t.clock.advance(100 * 86_400_000);
    const before = t.calls.length;
    t.catalog.ahead.left = 10;
    await t.clock.until(t.catalog.similar(sid(1), 'ahead'));
    await t.clock.until(t.catalog.loadListens([sid(1)], 'ahead'));
    await t.clock.advance(60_000);
    expect(t.calls.length).toBe(before);
  });
});

describe('questions for many songs', () => {
  it('that wait at the same time go out as one, and everybody gets their own part', async () => {
    const t = setup();
    for (let n = 1; n <= 9; n++) addSong(t.world, n, n);
    await t.clock.until(t.catalog.loadSongs(Array.from({ length: 9 }, (_, i) => sid(i + 1)), 'user'));
    await t.clock.advance(5000); // the line is free again
    const start = t.callsTo('/popularity/').length;
    const { sources } = t.catalog;
    const cancel = new AbortController();
    const first = sources.popularity([sid(1)], { priority: 'user' });
    const others = [sources.popularity([sid(2), sid(3)], { priority: 'user' }), sources.popularity([sid(3), sid(4)], { priority: 'user' })];
    const gone = sources.popularity([sid(5)], { priority: 'user', signal: cancel.signal }).catch((error: { kind: string }) => error.kind);
    const later = sources.popularity([sid(6)], { priority: 'background' });
    cancel.abort();
    const answers = await t.clock.until(Promise.all([first, ...others]));
    expect(answers.map((answer) => [...answer.keys()])).toEqual([[sid(1)], [sid(2), sid(3)], [sid(3), sid(4)]]);
    expect(answers[2]!.get(sid(4))).toMatchObject({ listens: 1004 });
    expect(await gone).toBe('aborted');
    await t.clock.until(later);
    expect(t.callsTo('/popularity/')).toHaveLength(start + 3); // the first left at once, the two together, the background one alone
    // What has left cannot grow any more.
    await t.clock.until(sources.popularity([sid(7)], { priority: 'user' }));
    expect(t.callsTo('/popularity/')).toHaveLength(start + 4);
  });
});
