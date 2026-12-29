// The comparison of ml/eval on a small made-up world: 240 songs in 4 groups that are heard together.
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, NO_TASTE } from '../src/core';
import type { Dataset } from '../src/core';
import { openDb } from '../server/db.ts';
import type { Db } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolResponse } from '../src/api/types.ts';
import type { OutList, OutSong, Vectors } from '../ml/eval/data.ts';
import { evalCatalog, fillDb, genreSeedsOf } from '../ml/eval/db.ts';
import { candidatesOf, formula, learnedPairs, popular, vectorsOnly, widened } from '../ml/eval/methods.ts';
import { buildPool, datasetOf, historyOf, removedOf, songBook } from '../ml/eval/pools.ts';
import type { StoredPool } from '../ml/eval/pools.ts';
import { MIXED_GRID, PRESENT_GRID, scoreCase, tuneMixed, tunePresent } from '../ml/eval/score.ts';
import { aid, sid } from './server-world.ts';

const GROUPS = ['k-pop', 'jazz', 'rock', 'house'];
const SIZE = 60;
const songs: OutSong[] = Array.from({ length: GROUPS.length * SIZE }, (_, n) => {
  const group = Math.floor(n / SIZE);
  const artist = Math.floor(n / 2);
  return {
    id: sid(n), title: `Tune ${n}`, artist: `Artist ${artist}`, artists: [{ id: aid(artist), name: `Artist ${artist}` }],
    tags: [{ name: GROUPS[group]!, count: 3 }, ...(n % 3 === 0 ? [{ name: 'live favourite', count: 1 }] : [])],
    region: group === 0 ? 'KR' : 'OTHER', releaseDate: '2020-01-01', listens: 50 + ((n * 37) % 400), users: 9,
  };
});
/** Every song but the last of each group is heard with the 25 after it (in a circle). */
const lists: OutList[] = songs.map(({ id }, n) => {
  const [group, at] = [Math.floor(n / SIZE), n % SIZE];
  return { id, similar: at === SIZE - 1 ? [] : Array.from({ length: 25 }, (_, k): [string, number] => [sid(group * SIZE + ((at + k + 1) % (SIZE - 1))), 60 - k]) };
});
/** Groups 0 and 1 are close to each other; the last song of a group has no vector. */
const vectors: Vectors = (() => {
  const values = new Float32Array(songs.length * 3);
  songs.forEach((_, n) => {
    if (n % SIZE === SIZE - 1) return;
    const angle = [0, 0.5, 1.6, 2.4][Math.floor(n / SIZE)]! + (n % SIZE) / 400;
    values.set([Math.cos(angle), Math.sin(angle), 0], n * 3);
  });
  return { info: { dim: 3, count: songs.length, name: 'made-up', seed: 1 }, values };
})();
const book = songBook(songs);
const history = historyOf({ history: [sid(1), sid(1), sid(5), sid(61), sid(3), sid(2)] }, 'full');

let db: Db;
let asked: string[];
let answer: PoolResponse;
let stored: StoredPool;
let dataset: Dataset;
beforeAll(async () => {
  db = openDb();
  await fillDb(db, songs, lists);
  const made = evalCatalog(db, genreSeedsOf(songs));
  asked = made.asked;
  const service = createPoolService(made.catalog);
  answer = await service.build({ taste: NO_TASTE, history }, new AbortController().signal);
  stored = JSON.parse(JSON.stringify(await buildPool(service, book, history))) as StoredPool;
  dataset = datasetOf(stored, book);
});

describe('the store and the pools', () => {
  it('asks no outside service, not even for a song that nothing is heard with', async () => {
    const pool = await buildPool(createPoolService(evalCatalog(db, genreSeedsOf(songs)).catalog), book, [sid(SIZE - 1)]);
    expect(pool.songs.length).toBeGreaterThan(5); // through songs of the genre
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked).toEqual([]);
    expect(answer.degraded).toBe(false);
    expect(pool.degraded).toBe(false);
  });

  it('keeps a pool in a short form without losing anything the formula reads', () => {
    expect(answer.songs.length).toBeGreaterThan(50);
    expect(answer.edges.length).toBeGreaterThan(50);
    expect(dataset.edges).toEqual(answer.edges);
    expect(dataset.relations).toEqual(answer.relations);
    expect(dataset.listenCounts).toEqual(answer.listenCounts);
    expect(dataset.nodes).toEqual(answer.songs.map(({ album: _, ...song }) => song));
  });

  it('leaves every other heard song out of the pool, however many there are', async () => {
    const service = createPoolService(evalCatalog(db, genreSeedsOf(songs)).catalog);
    const heard = [...history, ...answer.songs.slice(5, 15).map((song) => song.id), ...Array.from({ length: 30 }, (_, n) => sid(n))];
    const many = [...heard, ...Array.from({ length: 5000 }, (_, n) => sid(100_000 + n))]; // more than the app would ever send
    const removed = removedOf({ heard: many }, history);
    expect(removed.some((id) => history.includes(id))).toBe(false);
    const pool = datasetOf(await buildPool(service, book, history, removed), book);
    const ids = pool.nodes.map((song) => song.id);
    expect(ids.length).toBeGreaterThan(10);
    for (const id of history) expect(ids).toContain(id);
    expect(ids.filter((id) => removed.includes(id))).toEqual([]);
    const row = { case: '0', kr: false, targets: [sid(40)], heard: many };
    expect(scoreCase(row, pool, history, null, [vectors], book).krAny).toBe(true);
    expect(() => scoreCase(row, dataset, history, null, [vectors], book)).toThrow('heard before');
    const wide = widened(pool, history, vectors, book, 30, 'latest', removed);
    expect(wide.filter((id) => removed.includes(id))).toEqual([]);
  });

  it('cuts the history after cleaning it up', () => {
    expect(historyOf({ history: ['a', 'b', 'b', 'c', 'c', 'd'] }, 'last3')).toEqual(['b', 'c', 'd']);
    expect(history).toEqual([sid(1), sid(5), sid(61), sid(3), sid(2)]);
  });
});

describe('the methods', () => {
  it('choose five songs that were not heard, from the same pool', () => {
    const free = new Set(candidatesOf(dataset, history));
    for (const id of history) expect(free.has(id)).toBe(false);
    const learned = { pairs: learnedPairs(dataset, vectors, book), share: 0.5 };
    for (const picks of [popular(dataset, history), vectorsOnly(dataset, history, vectors, book), formula(dataset, history, DEFAULT_SETTINGS),
      formula({ ...dataset, learned }, history, DEFAULT_SETTINGS)]) {
      expect(new Set(picks).size).toBe(5);
      for (const id of picks) expect(free.has(id)).toBe(true);
    }
  });

  it('popular takes the most listened ones', () => {
    const listens = (id: string) => songs[book.index.get(id)!]!.listens;
    const picks = popular(dataset, history);
    const rest = candidatesOf(dataset, history).filter((id) => !picks.includes(id));
    expect(Math.min(...picks.map(listens))).toBeGreaterThanOrEqual(Math.max(...rest.map(listens)));
  });

  it('learned pairs are cosines from 0 to 1, without the songs that have no vector', () => {
    const pairs = learnedPairs(dataset, vectors, book);
    for (const { source, target, score } of pairs) {
      expect(source < target).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
      expect([source, target]).not.toContain(sid(SIZE - 1));
    }
    const near = pairs.find((p) => p.source === sid(1) && p.target === sid(2))!;
    expect(near.score).toBeCloseTo(Math.cos(1 / 400), 5);
  });

  it('a wider pool keeps the heard songs, the size and the limit per artist', () => {
    const ids = widened(dataset, history, vectors, book, 30, 'average');
    expect(ids.length).toBeLessThanOrEqual(150);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of history) expect(ids).toContain(id);
    expect(ids.some((id) => !dataset.nodes.some((song) => song.id === id))).toBe(true);
    expect(widened(dataset, history, vectors, book, 0, 'average')).toEqual(dataset.nodes.map((song) => song.id));
  });
});

describe('tuning', () => {
  it('tries equally many combinations, and share 0 is the present formula', () => {
    expect(PRESENT_GRID).toHaveLength(20);
    expect(MIXED_GRID).toHaveLength(20);
    const targets = new Set([sid(4), sid(6), sid(9), sid(12), sid(70)]);
    const present = tunePresent(dataset, history, targets);
    const mixed = tuneMixed(dataset, history, targets, vectors, book);
    MIXED_GRID.forEach(({ share, ...settings }, i) => {
      if (share !== 0) return;
      const same = PRESENT_GRID.findIndex((s) => JSON.stringify(s) === JSON.stringify(settings));
      expect(same).toBeGreaterThanOrEqual(0);
      expect(mixed[i]).toBe(present[same]);
    });
  });

  it('gives the same scores every time', () => {
    const row = { case: '0', kr: true, targets: [sid(4), sid(6), sid(9), sid(12), sid(70)] };
    const frozen = { present: DEFAULT_SETTINGS, mixed: { ...DEFAULT_SETTINGS, share: 0.5 } };
    const once = scoreCase(row, dataset, history, frozen, [vectors], book);
    expect(scoreCase(row, dataset, history, frozen, [vectors], book)).toEqual(once);
    expect(Object.keys(once.methods)).toEqual(['popular', 'old', 'present', 'tuned', 'vectors-s1', 'mixed-s1']);
    expect(once.methods.tuned).toEqual(once.methods.present);
    expect(once.ceiling).toBeGreaterThan(0);
  });
});
