// @vitest-environment node
// The learned order of the five songs (docs/impl/dl/ranking.md): it only shifts scores, and nothing depends on it.
import './server-setup.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadRanking, priorOf } from '../server/ranking.ts';
import type { Ranking, RankingInput } from '../server/ranking.ts';
import { openModel, packModel } from '../server/taste-model.ts';
import { readPool } from '../src/api/client.ts';
import { createRecommender, DEFAULT_SETTINGS, NO_FEEDBACK, NO_TASTE } from '../src/core/index.ts';
import type { Dataset, Song } from '../src/core/index.ts';
import { sid } from './server-world.ts';

const zero: Ranking = { walk: 1, average: 0, nearest: 0, latest: 0, listens: 0, tags: 0, joined: 0 };
const song = (n: number, extra: Partial<Song> = {}): Song => ({ id: sid(n), title: `노래 ${n}`, artists: [{ id: sid(100 + n), name: `가수 ${n}` }], tags: [{ name: 'rock', count: 1 }], ...extra }) as Song;
const model = openModel(packModel([[1, [1, 0]], [2, [0.9, 0.1]], [3, [0, 1]], [4, [-1, 0]]].map(([n, vector]) => ({ id: sid(n as number), vector: vector as number[], artist: n as number, key: n as number, listens: 100, fit: true })), 2));
const songs = [1, 2, 3, 4, 5].map((n) => song(n));
const listenCounts = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [sid(n), n * 10]));
const input = (extra: Partial<RankingInput> = {}): RankingInput => ({ songs, more: [], edges: [], listenCounts, influence: new Map([[sid(1), 1]]), latest: [sid(1)], ...extra });

describe('the learned factors', () => {
  it('are larger for songs near the listens, and none is given to a listened song', () => {
    const { factors, power } = priorOf({ ...zero, walk: 0.5, average: 2 }, model, input())!;
    expect(power).toBe(0.5);
    expect(factors[sid(2)]!).toBeGreaterThan(factors[sid(3)]!);
    expect(factors[sid(3)]!).toBeGreaterThan(factors[sid(4)]!);
    expect(sid(1) in factors).toBe(false);
  });
  it('leave a song that the model does not know in the middle', () => {
    expect(priorOf({ ...zero, average: 2, nearest: 1, latest: 1 }, model, input())!.factors[sid(5)]).toBe(1);
  });
  it('are missing when no listen is known', () => {
    expect(priorOf(zero, model, input({ influence: new Map([[sid(5), 1]]), latest: [sid(5)] }))).toBeNull();
    expect(priorOf(zero, model, input({ influence: new Map(), latest: [] }))).toBeNull();
  });
  it('do not change for the pool when a genre adds songs, which get factors too', () => {
    const ranking = { ...zero, average: 2, nearest: 1, listens: 1, joined: 1 };
    const [alone, both] = [priorOf(ranking, model, input())!, priorOf(ranking, model, input({ more: [song(6)] }))!];
    for (const [id, x] of Object.entries(alone.factors)) expect(both.factors[id]).toBe(x);
    expect(both.factors[sid(6)]).toBeGreaterThan(0);
  });
});

describe('the recommendation with learned factors', () => {
  const data: Dataset = { nodes: songs, edges: [2, 3, 4, 5].map((n) => ({ source: sid(1), target: sid(n), score: 10 })), relations: [], listenCounts };
  const run = (prior?: Dataset['prior'], feedback = NO_FEEDBACK) => createRecommender({ ...data, prior }).recommend(NO_TASTE, [sid(1)], DEFAULT_SETTINGS, feedback);
  it('is the same as before without them, and says so in the breakdown', () => {
    const plain = run();
    expect(plain.recommendations.every((r) => !('learned' in r.breakdown!))).toBe(true);
    expect(run({ power: 1, factors: {} }).recommendations.map((r) => r.id)).toEqual(plain.recommendations.map((r) => r.id));
  });
  it('puts a song with a large factor first and shows the factor', () => {
    const [first] = run({ power: 0.5, factors: { [sid(4)]: 50 } }).recommendations;
    expect(first!.id).toBe(sid(4));
    expect(first!.breakdown!.learned).toBe(50);
  });
  it('never brings back a removed song', () => {
    const { recommendations } = run({ power: 0.5, factors: { [sid(4)]: 50 } }, { ...NO_FEEDBACK, removed: [sid(4)] });
    expect(recommendations.map((r) => r.id)).not.toContain(sid(4));
  });
});

it('the browser takes a pool with factors and refuses broken ones', () => {
  const pool = { songs: [], edges: [], listenCounts: {}, missing: [], pendingArtists: [], degraded: false };
  expect(readPool({ ...pool, prior: { power: 0.5, factors: { [sid(1)]: 2 } } })?.prior).toEqual({ power: 0.5, factors: { [sid(1)]: 2 } });
  expect(readPool(pool)).not.toHaveProperty('prior');
  for (const prior of [{ power: 0, factors: {} }, { power: 1 }, { power: 1, factors: { a: -1 } }, null]) expect(readPool({ ...pool, prior })).toBeNull();
});

it('is left out when it is turned off, missing or broken; the shipped file loads', () => {
  const dir = mkdtempSync(`${tmpdir()}/tune-ranking-`);
  const load = (path: string, env = {}) => loadRanking(path, env, () => {});
  const shipped = fileURLToPath(new URL('../server/data/ranking.json', import.meta.url));
  try {
    writeFileSync(`${dir}/half`, '{"walk": 1}');
    writeFileSync(`${dir}/other`, 'no json');
    expect([load(`${dir}/half`), load(`${dir}/other`), load(`${dir}/missing`), load(shipped, { LEARNED_ORDER: 'off' })]).toEqual([undefined, undefined, undefined, undefined]);
    expect(load(shipped)?.walk).toBeGreaterThan(0);
  } finally { rmSync(dir, { recursive: true }); }
});
