// @vitest-environment node
// The learned model in the pool (docs/impl/dl/in-app.md): it only takes places that were filled because there was room, and nothing depends on it.
import './server-setup.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LEARNED_PLACES, NEIGHBOURS_KEPT, PER_ARTIST, POOL_SIZE } from '../server/config.ts';
import { createPoolService } from '../server/pool.ts';
import { loadTasteModel, openModel, packModel } from '../server/taste-model.ts';
import type { ModelRow } from '../server/taste-model.ts';
import type { PoolRequest } from '../src/api/types.ts';
import { addSong, setup, sid } from './server-world.ts';

const never = () => new AbortController().signal;
const row = (n: number, vector: number[], extra: Partial<ModelRow> = {}): ModelRow => ({ id: sid(n), vector, artist: n, key: n, listens: 100, fit: true, ...extra });
const modelOf = (rows: ModelRow[]) => openModel(packModel(rows, 2));
const listens = (...ns: number[]) => new Map(ns.map((n) => [sid(n), 1]));
const none = new Set<string>();

describe('the model file', () => {
  const model = modelOf([
    row(1, [1, 0]), row(2, [0.9, 0.1]), row(3, [0.5, 0.5]), row(4, [0, 1]), row(5, [-1, 0]), row(6, [0, 0]), row(7, [1, 0.01], { fit: false }),
  ]);
  it('finds the nearest songs, best first; none that points away, was not learned or may not be recommended', () => {
    expect(model.find(listens(1), none, 10, 0)).toEqual([sid(2), sid(3)]);
    expect(model.find(listens(4), none, 1, 0)).toEqual([sid(3)]);
  });
  it('knows nothing without a learned listen, and leaves out what is closed', () => {
    expect(model.find(new Map(), none, 10, 0)).toEqual([]);
    expect(model.find(listens(6, 99), none, 10, 0)).toEqual([]);
    expect(model.find(listens(1), new Set([sid(2)]), 10, 0)).toEqual([sid(3)]);
  });
  it('takes one song per title and artist, and only a few of one artist', () => {
    const many = modelOf([row(1, [1, 0]), ...[2, 3, 4, 5, 6].map((n) => row(n, [1, n / 100], { artist: 50 })), row(7, [1, 0.5], { key: 8 }), row(8, [1, 0.6]), row(9, [1, 0.001], { key: 1 })]);
    expect(many.find(listens(1), none, 10, 0)).toEqual([...[2, 3, 4].slice(0, PER_ARTIST).map(sid), sid(7)]);
  });
  it('puts well-known songs earlier', () => {
    const two = modelOf([row(1, [1, 0]), row(2, [1, 0.1], { listens: 1 }), row(3, [1, 0.2], { listens: 100000 })]);
    expect(two.find(listens(1), none, 2, 0)[0]).toBe(sid(2));
    expect(two.find(listens(1), none, 2, 0.4)[0]).toBe(sid(3));
  });
  it('is left out when it is turned off, missing or broken, and the server goes on', () => {
    const dir = mkdtempSync(`${tmpdir()}/tune-model-`);
    const lines: string[] = [];
    const load = (name: string, env = {}) => loadTasteModel(`${dir}/${name}`, env, (line) => lines.push(line));
    try {
      const file = packModel([row(1, [1, 0])], 2);
      writeFileSync(`${dir}/good`, file);
      writeFileSync(`${dir}/half`, file.subarray(0, file.length - 1));
      writeFileSync(`${dir}/other`, 'something else entirely');
      expect(load('good')?.songs).toBe(1);
      expect(load('good', { LEARNED: 'off' })).toBeUndefined();
      expect([load('half'), load('other'), load('missing')]).toEqual([undefined, undefined, undefined]);
      expect(lines).toHaveLength(5);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('ships with the server and finds songs', () => {
    const shipped = loadTasteModel(fileURLToPath(new URL('../server/data/taste-model.bin', import.meta.url)), {}, () => {})!;
    expect(shipped.songs).toBe(60000);
    const start = '00007960-9d81-4192-b548-ad33d6b0ca54';
    const found = shipped.find(new Map([[start, 1]]), none, 100, 0.4);
    expect(new Set(found).size).toBe(100);
    expect(found).not.toContain(start);
  });
});

/** Song 1 has 45 neighbours, and each of those the songs after it: more than a pool holds. The model knows 1 and the songs 1001 to 1100. */
function world(on = true) {
  const model = modelOf([row(1, [1, 0]), ...Array.from({ length: 100 }, (_, i) => row(1001 + i, [1, (i + 1) / 1000]))]);
  const t = setup({ genreSeeds: { pop: [sid(500), sid(501), sid(502)] }, ...(on ? { model } : {}) });
  for (let n = 1; n <= 502; n++) addSong(t.world, n, n);
  for (let n = 1001; n <= 1100; n++) addSong(t.world, n, n);
  const list = (from: number, size: number) => Array.from({ length: size }, (_, i) => ({ id: sid(from + i), score: 100 - i }));
  t.world.similar.set(sid(1), list(2, 45));
  for (let n = 2; n <= 46; n++) t.world.similar.set(sid(n), list(47 + 40 * (n - 2) % 400, 40));
  return { ...t, service: createPoolService(t.catalog) };
}
const request = (history: number[], genres: PoolRequest['taste']['genres'] = {}): PoolRequest => ({ taste: { genres, artists: {}, eras: [] }, history: history.map(sid) });
const isLearned = (id: string) => parseInt(id.slice(-12), 16) > 1000;

describe('the learned songs in a pool', () => {
  it('take the last places only: the listen, its best neighbours and the chosen taste stay', async () => {
    const [t, before] = [world(), world(false)];
    const pool = await t.clock.until(t.service.build(request([1], { pop: 1 }), never()));
    const old = await before.clock.until(before.service.build(request([1], { pop: 1 }), never()));
    const ids = pool.songs.map((song) => song.id);
    expect(old.songs).toHaveLength(POOL_SIZE);
    expect(ids).toHaveLength(POOL_SIZE);
    expect(ids.filter(isLearned)).toHaveLength(LEARNED_PLACES);
    for (const n of [1, 500, 501, 502, ...Array.from({ length: NEIGHBOURS_KEPT }, (_, i) => i + 2)]) expect(ids).toContain(sid(n));
    expect(old.songs.some((song) => isLearned(song.id))).toBe(false);
  });
  it('do nothing before the first listen, and nothing for a listen that was not learned', async () => {
    for (const history of [[], [3]]) {
      const [t, before] = [world(), world(false)];
      const pool = await t.clock.until(t.service.build(request(history, { pop: 1 }), never()));
      expect(pool).toEqual(await before.clock.until(before.service.build(request(history, { pop: 1 }), never())));
    }
  });
  it('leave a removed song out', async () => {
    const t = world();
    const pool = await t.clock.until(t.service.build({ ...request([1]), removed: [sid(1001)] }, never()));
    expect(pool.songs.map((song) => song.id)).not.toContain(sid(1001));
    expect(pool.songs.filter((song) => isLearned(song.id))).toHaveLength(LEARNED_PLACES);
  });
  it('leave their places to the others when nothing is known about them', async () => {
    const t = world();
    for (let n = 1001; n <= 1100; n++) t.world.songs.get(sid(n))!.known = false;
    const pool = await t.clock.until(t.service.build(request([1]), never()));
    expect(pool.songs.some((song) => isLearned(song.id))).toBe(false);
    expect(pool.songs.length).toBeGreaterThan(100);
  });
  it('are the same with and without the song having been expected', async () => {
    const run = async (expected: boolean) => {
      const t = world();
      t.db.addNamedSongs([{ id: sid(1), title: 'Song 1', artist: 'Artist 1' }]);
      if (expected) await t.clock.until(t.service.expect(sid(1)));
      const at = t.clock.now();
      const pool = await t.clock.until(t.service.build(request([1]), never()));
      return { pool, took: t.clock.now() - at };
    };
    const [plain, ready] = [await run(false), await run(true)];
    expect(ready.pool).toEqual(plain.pool);
    expect(ready.took).toBeLessThan(plain.took);
  });
});
