// Candidates found by vectors (ml/eval/wider.ts) in a made-up world of 40 songs on a quarter circle.
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../src/core';
import type { OutSong, Vectors } from '../ml/eval/data.ts';
import { songBook } from '../ml/eval/pools.ts';
import { joining, nearness, shelfOf, staying, widerDataset } from '../ml/eval/wider.ts';
import { PER_ARTIST, POOL_SIZE } from '../server/config.ts';
import { aid, sid } from './server-world.ts';

const COUNT = 40;
/** Songs 20-29 are by one artist; 30 has no artist entry; 31 is a remix; 32 was not learned. */
const songs: OutSong[] = Array.from({ length: COUNT }, (_, n) => {
  const artist = n >= 20 && n < 30 ? 20 : n;
  return {
    id: sid(n), title: n === 31 ? 'Tune 31 (Remix)' : `Tune ${n}`, artist: `Artist ${artist}`, artists: n === 30 ? [] : [{ id: aid(artist), name: `Artist ${artist}` }],
    tags: [{ name: 'jazz', count: 2 }], region: 'OTHER', releaseDate: null, listens: n === 39 ? 5000 : 10, users: 5,
  };
});
const vectors: Vectors = (() => {
  const values = new Float32Array(COUNT * 2);
  songs.forEach((_, n) => { if (n !== 32) values.set([Math.cos(n / 30), Math.sin(n / 30)], n * 2); });
  return { info: { dim: 2, count: COUNT, name: 'made-up', seed: 1 }, values };
})();
const book = songBook(songs);
const shelf = shelfOf(book);
const datasetOfRows = (rows: number[]): Dataset => ({
  nodes: rows.map((n) => ({ ...songs[n]!, tagOnly: false })), edges: [{ source: sid(0), target: sid(1), score: 9 }], relations: [], listenCounts: Object.fromEntries(rows.map((n) => [sid(n), 10])),
});
const history = [sid(18)];
const pool = datasetOfRows([18, 0, 1]);
const near = (way: 'average' | 'nearest' | 'sum') => nearness(vectors, book, history, way);

describe('nearness', () => {
  it('is the same for one listened song whatever the way, highest for the song itself, 0 for a song that was not learned', () => {
    for (const way of ['average', 'nearest', 'sum'] as const) {
      const values = near(way);
      expect(values[18]).toBeCloseTo(1, 5);
      expect(values[17]).toBeCloseTo(Math.cos(1 / 30), 5);
      expect(values[32]).toBe(0);
    }
  });
});

describe('joining', () => {
  it('takes the nearest songs that may come: no heard, removed, pooled, remixed or unlearned one, none without an artist', () => {
    const rows = joining(pool, history, [sid(17)], near('average'), 0, COUNT, book, shelf);
    expect(rows[0]).toBe(19);
    for (const n of [0, 1, 17, 18, 30, 31, 32]) expect(rows).not.toContain(n);
  });
  it('keeps the limit per artist and the number asked for', () => {
    const rows = joining(pool, history, [], near('average'), 0, COUNT, book, shelf);
    expect(rows.filter((n) => n >= 20 && n < 30)).toHaveLength(PER_ARTIST);
    expect(joining(pool, history, [], near('average'), 0, 3, book, shelf)).toEqual(rows.slice(0, 3));
  });
  it('lets fame weigh when asked to', () => {
    expect(joining(pool, history, [], near('average'), 5, 1, book, shelf)).toEqual([39]);
  });
});

describe('staying', () => {
  it('lets the last songs go, but never a heard one', () => {
    const full = { ...pool, nodes: Array.from({ length: POOL_SIZE }, (_, i) => ({ ...pool.nodes[0]!, id: sid(i) })) };
    const stay = staying(full, [sid(POOL_SIZE - 1)], 2);
    expect(stay).toHaveLength(POOL_SIZE - 2);
    expect(stay.at(-1)).toBe(POOL_SIZE - 1);
    expect(stay).not.toContain(POOL_SIZE - 2);
  });
  it('lets nobody go while there is room', () => expect(staying(pool, history, 5)).toHaveLength(3));
});

describe('widerDataset', () => {
  const lists = new Map([[sid(19), [{ id: sid(18), score: 7 }, { id: sid(5), score: 7 }]], [sid(0), [{ id: sid(18), score: 99 }]]]);
  it('is the very same data set when nothing joins', () => expect(widerDataset(pool, history, [], 1, vectors, book, () => lists)).toBe(pool));
  it('brings the stored lines of the new songs, and only theirs', () => {
    const wide = widerDataset(pool, history, [19, 16], 0, vectors, book, () => lists);
    expect(wide.nodes.map((song) => song.id)).toEqual([18, 0, 1, 19, 16].map(sid));
    expect(wide.edges).toHaveLength(2);
    expect(wide.edges).toContainEqual({ source: sid(18), target: sid(19), score: 7 });
    expect(wide.nodes.at(-1)!.tagOnly).toBe(true);
    expect(wide.learned).toBeUndefined();
  });
  it('gives a learned value only between a new and a heard song', () => {
    const { learned } = widerDataset(pool, history, [19], 0.5, vectors, book, () => lists);
    expect(learned!.share).toBe(0.5);
    expect(learned!.pairs.map(({ source, target }) => [source, target].sort())).toEqual([[sid(18), sid(19)].sort()]);
    expect(learned!.pairs[0]!.score).toBeCloseTo(Math.cos(1 / 30), 5);
  });
});
