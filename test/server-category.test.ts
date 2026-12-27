// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { POOL_SIZE } from '../server/config.ts';
import { createPoolService } from '../server/pool.ts';
import { parsePoolRequest } from '../server/routes.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import { CATEGORY_WANTED, inGenre, vectorizeTags, withGenreSongs } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const taste = { genres: {}, artists: {}, eras: [] };
const tags = (tag: string) => ({ tags: [{ tag, count: 5, genre_mbid: 'g' }], artistTags: [{ tag, count: 5, genre_mbid: 'g' }] });
const run = (t: Setup, req: PoolRequest) => t.clock.until(createPoolService(t.catalog).build(req, new AbortController().signal));
const dataset = (pool: PoolResponse) => ({ nodes: pool.songs, edges: pool.edges, relations: pool.relations, listenCounts: pool.listenCounts });

/** Song 1 (jazz) has `rock` rock songs as neighbours; `stored` more jazz songs are in the store, tied to nothing. */
async function world(rock = 20, stored = 30) {
  const t = setup();
  addSong(t.world, 1, 1, { ...tags('jazz'), listens: 100 });
  for (let n = 2; n < 2 + rock; n++) addSong(t.world, n, n, tags('rock'));
  t.world.similar.set(sid(1), Array.from({ length: rock }, (_, i) => ({ id: sid(2 + i), score: 200 - i })));
  for (let n = 500; n < 500 + stored; n++) addSong(t.world, n, n, tags('jazz'));
  await t.clock.until(t.catalog.loadSongs(Array.from({ length: stored }, (_, i) => sid(500 + i)), 'user'));
  await t.clock.until(t.catalog.loadListens(Array.from({ length: stored }, (_, i) => sid(500 + i)), 'user'));
  return t;
}

describe('a pool for a chosen category', () => {
  it('is the same pool as without one, and brings songs of the genre next to it', async () => {
    const t = await world();
    const plain = await run(t, { taste, history: [sid(1)] });
    expect(plain).not.toHaveProperty('genre');
    const { genre, ...rest } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(rest).toEqual(plain);
    expect(genre!.id).toBe('jazz');
    expect(genre!.songs).toHaveLength(CATEGORY_WANTED);
    // The most listened stored ones first: nothing else tells them apart here.
    expect(genre!.songs[0]!.id).toBe(sid(529));
    const mixed = withGenreSongs(dataset(plain), genre!);
    const vectors = vectorizeTags(mixed.nodes);
    expect(genre!.songs.every((s) => inGenre('jazz', vectors.get(s.id)!))).toBe(true);
    expect(Object.keys(genre!.listenCounts).sort()).toEqual(genre!.songs.map((s) => s.id).sort());
  });

  it('adds nothing when the pool has enough of the genre, and only what is missing otherwise', async () => {
    const t = await world(20);
    expect((await run(t, { taste, history: [sid(1)], genre: 'rock' })).genre).toEqual({
      id: 'rock', songs: [], edges: [], relations: [], listenCounts: {}, without: [],
    });
    const few = await world(4);
    addSong(few.world, 900, 900, tags('rock'));
    await few.clock.until(few.catalog.loadSongs([sid(900)], 'user'));
    expect((await run(few, { taste, history: [sid(1)], genre: 'rock' })).genre!.songs.map((s) => s.id)).toEqual([sid(900)]);
  });

  it('never brings a listened or removed song, and at most two of one artist', async () => {
    const t = await world();
    for (let n = 600; n < 606; n++) addSong(t.world, n, 77, { ...tags('jazz'), listens: 90_000 + n });
    await t.clock.until(t.catalog.loadSongs(Array.from({ length: 6 }, (_, i) => sid(600 + i)), 'user'));
    await t.clock.until(t.catalog.loadListens(Array.from({ length: 6 }, (_, i) => sid(600 + i)), 'user'));
    const { genre } = await run(t, { taste, history: [sid(529), sid(1)], removed: [sid(528)], genre: 'jazz' });
    const got = genre!.songs.map((s) => s.id);
    expect(got).not.toContain(sid(529));
    expect(got).not.toContain(sid(528));
    expect(genre!.songs.filter((s) => s.artists[0]!.id === aid(77))).toHaveLength(2);
  });

  it('keeps the graph at 150 songs: ordinary songs of other genres make room, never listened ones or neighbours', async () => {
    const t = await world(180);
    const pool = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(pool.songs).toHaveLength(POOL_SIZE);
    const { songs, without } = pool.genre!;
    expect(without).toHaveLength(songs.length);
    expect(without).not.toContain(sid(1));
    // The nearest neighbours stay; the last songs of the pool go.
    expect(without).toEqual(pool.songs.slice(-songs.length).map((s) => s.id).reverse());
    expect(withGenreSongs(dataset(pool), pool.genre!).nodes).toHaveLength(POOL_SIZE);
  });

  it('sends the lines between the added songs and the pool', async () => {
    const t = await world(3);
    t.world.similar.set(sid(529), [{ id: sid(1), score: 40 }, { id: sid(528), score: 30 }, { id: sid(700), score: 9 }]);
    await t.clock.until(t.catalog.similar(sid(529), 'user'));
    const { genre } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(genre!.edges).toEqual([{ source: sid(1), target: sid(529), score: 40 }, { source: sid(528), target: sid(529), score: 30 }]);
    expect(genre!.songs.find((s) => s.id === sid(529))!.tagOnly).toBe(false);
  });

  it('goes on with the next stored songs when the first ones do not count as the genre in this pool', async () => {
    const t = await world(20, 0);
    // The best known ones have the genre by their artist, but the song itself is something else.
    const rock = { tags: [{ tag: 'rock', count: 90, genre_mbid: 'g' }], artistTags: [{ tag: 'rock', count: 90, genre_mbid: 'g' }, { tag: 'jazz', count: 1, genre_mbid: 'g' }] };
    for (let n = 500; n < 530; n++) addSong(t.world, n, n, { ...rock, listens: 90_000 + n });
    for (let n = 530; n < 550; n++) addSong(t.world, n, n, { ...tags('jazz'), listens: n });
    const ids = Array.from({ length: 50 }, (_, i) => sid(500 + i));
    await t.clock.until(t.catalog.loadSongs(ids, 'user'));
    await t.clock.until(t.catalog.loadListens(ids, 'user'));
    const { genre } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(genre!.songs).toHaveLength(CATEGORY_WANTED);
  });

  it('asks the services for nothing more when the songs are stored', async () => {
    const t = await world();
    // Each pool fetches a few more lists of its best songs; after some pools all of them are stored.
    for (let i = 0; i < 6; i++) await run(t, { taste, history: [sid(1)] });
    const before = t.calls.length;
    await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(t.calls.length).toBe(before);
  });
});

describe('the genre of a pool request', () => {
  const body = { taste, history: [] };
  it('is one of the 12, or left out', () => {
    expect(parsePoolRequest({ ...body, genre: 'jazz' })).toEqual({ ...body, genre: 'jazz' });
    expect(parsePoolRequest(body)).toEqual(body);
    expect(parsePoolRequest({ ...body, genre: 'jazz', removed: [sid(1)] })).toEqual({ ...body, genre: 'jazz', removed: [sid(1)] });
    for (const genre of ['klassik', '', null, 3, ['jazz'], '%']) expect(() => parsePoolRequest({ ...body, genre })).toThrow('알 수 없는 장르예요.');
  });
});
