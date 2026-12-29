// @vitest-environment node
// The song that is probably pressed next (docs/impl/v3/d-search-wait.md): prepared early, never in the way, and without any effect on the answer.
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { LIKELY_REQUESTS } from '../server/config.ts';
import { ALONE_MS, createCompany } from '../server/deploy.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import { addSong, setup, sid } from './server-world.ts';

/** Every song is listened to together with the next eight; songs 100 and up are known by nobody yet. */
function chain() {
  const t = setup({ genreSeeds: { pop: [sid(1), sid(2), sid(3)] } });
  for (let n = 1; n <= 200; n++) {
    addSong(t.world, n, n);
    t.world.similar.set(sid(n), Array.from({ length: 8 }, (_, i) => ({ id: sid(n + i + 1), score: 90 - 10 * i })));
  }
  return { ...t, service: createPoolService(t.catalog) };
}
const request = (history: string[]): PoolRequest => ({ taste: { genres: { pop: 1 }, artists: {}, eras: [] }, history });
const never = () => new AbortController().signal;
/** What a search does with the songs it shows. */
const found = (t: ReturnType<typeof chain>, n: number) => t.db.addNamedSongs([{ id: sid(n), title: `Song ${n}`, artist: `Artist ${n}` }]);

describe('a song that is probably pressed next', () => {
  it('is ready when it is pressed after a while, and sooner than without when it is pressed early; the answer is the same', async () => {
    const run = async (pause: number, expected: boolean): Promise<{ took: number; pool: PoolResponse }> => {
      const t = chain();
      await t.clock.until(t.service.build(request([]), never()));
      found(t, 150);
      if (expected) void t.service.expect(sid(150));
      await t.clock.advance(pause);
      const at = t.clock.now();
      const pool = await t.clock.until(t.service.build(request([sid(150)]), never()));
      return { took: t.clock.now() - at, pool };
    };
    const [without, early] = [await run(0, false), await run(2500, true)];
    const [rested, late] = [await run(200_000, false), await run(200_000, true)];
    expect(without.took).toBeGreaterThan(3000);
    expect(early.took).toBeLessThan(without.took - 1500);
    expect(late.took).toBe(0);
    expect(early.pool).toEqual(without.pool);
    expect(late.pool).toEqual(rested.pool);
    expect(rested.took).toBeGreaterThan(3000);
  });

  it('goes before the work that is left from the last pool', async () => {
    const t = chain();
    await t.clock.until(t.service.build(request([]), never()));
    await t.clock.advance(1500);
    found(t, 150);
    const before = t.callsTo('similar-recordings').length;
    void t.service.expect(sid(150));
    await t.clock.advance(5000);
    const asked = t.callsTo('similar-recordings').slice(before).map((call) => (call.body as { recording_mbids: string[] }[])[0]!.recording_mbids[0]!);
    expect(asked.slice(0, 4)).toEqual([150, 151, 152, 153].map(sid));
  });

  it('asks only for songs of the store, a limited number of times, and stores no list that nobody asked for', async () => {
    const t = chain();
    await t.clock.until(t.service.expect(sid(150)));
    expect(t.calls).toHaveLength(0);
    found(t, 150);
    await t.clock.until(t.service.expect(sid(150)));
    expect(t.calls.length).toBeGreaterThan(3);
    expect(t.calls.length).toBeLessThanOrEqual(LIKELY_REQUESTS);
    expect(t.catalog.cachedSimilar(sid(150))).toBeNull();
    const calls = t.calls.length;
    await t.clock.until(t.service.expect(sid(150))); // all of it is ready
    expect(t.calls).toHaveLength(calls);
  });

  it('makes room for the next one, for a pool, and for other people', async () => {
    const t = chain();
    for (const n of [120, 150, 180]) found(t, n);
    const listsOf = (from: number) => t.callsTo('similar-recordings').filter((call) => {
      const n = parseInt((call.body as { recording_mbids: string[] }[])[0]!.recording_mbids[0]!.slice(-12), 16);
      return n >= from && n < from + 20;
    }).length;
    void t.service.expect(sid(120));
    await t.clock.settle();
    void t.service.expect(sid(150));
    await t.clock.advance(1500);
    expect(listsOf(120)).toBe(1); // it was on its way already
    t.service.expectNothing();
    await t.clock.advance(20_000);
    expect(listsOf(150)).toBeLessThanOrEqual(1);
    void t.service.expect(sid(180));
    await t.clock.settle();
    const pool = t.service.build(request([sid(1)]), never());
    await t.clock.settle();
    await t.service.expect(sid(150)); // somebody waits: nothing is begun
    await t.clock.until(pool);
    expect(listsOf(180)).toBe(1);
    expect(listsOf(150)).toBeLessThanOrEqual(1);
  });
});

describe('information that is on its way for work ahead', () => {
  it('is waited for by a user when it has left the line, and asked for anew when it still stands there', async () => {
    const t = chain();
    t.catalog.likely.left = 10;
    const cancel = new AbortController();
    void t.catalog.loadSongs([sid(1)], 'likely', cancel.signal).catch(() => {});
    await t.clock.settle(); // on its way
    void t.catalog.loadSongs([sid(2)], 'likely', cancel.signal).catch(() => {});
    const user = t.catalog.loadSongs([sid(1), sid(2)], 'user');
    cancel.abort();
    await t.clock.until(user);
    expect(t.callsTo('/metadata/').map((call) => (call.body as { recording_mbids: string[] }).recording_mbids)).toEqual([[sid(1)], [sid(2)]]);
    expect([...t.db.getSongs([sid(1), sid(2)]).values()].every((row) => row.meta_at !== null)).toBe(true);
  });
});

describe('company on a public server', () => {
  it('is another visitor who asked for something lately', () => {
    let now = 0;
    const company = createCompany(() => now);
    expect([company.came('a'), company.came('a'), company.alone('a'), company.alone('b')]).toEqual([false, false, true, false]);
    expect([company.came('b'), company.alone('a'), company.alone('b')]).toEqual([true, false, false]);
    now += ALONE_MS;
    expect([company.came('b'), company.alone('b'), company.alone('a')]).toEqual([false, true, false]);
  });
});
