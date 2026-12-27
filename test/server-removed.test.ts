// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { parsePoolRequest } from '../server/routes.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import type { EraId } from '../src/core/index.ts';
import { addSong, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const none = { genres: {}, artists: {}, eras: [] as EraId[] };
const taste = { genres: {}, artists: {}, eras: [] as string[] };
const codeOf = (work: () => unknown) => { try { work(); return null; } catch (error) { return (error as { code?: string }).code ?? null; } };
const ids = (response: PoolResponse) => response.songs.map((song) => song.id);
const request = (history: string[], removed?: string[]): PoolRequest =>
  ({ taste: none, history, ...(removed ? { removed } : {}) });
async function run(t: Setup, req: PoolRequest) {
  return t.clock.until(createPoolService(t.catalog).build(req, new AbortController().signal));
}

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

describe('removed songs: the request', () => {
  it('accepts up to 200 removed song ids and keeps each once', () => {
    expect(parsePoolRequest({ taste, history: [], removed: [sid(1), sid(1), sid(2)] }).removed).toEqual([sid(1), sid(2)]);
    const many = Array.from({ length: 200 }, (_, i) => sid(i + 1));
    expect(parsePoolRequest({ taste, history: [], removed: many }).removed).toHaveLength(200);
  });

  it('leaves the key out when nothing was removed', () => {
    expect(parsePoolRequest({ taste, history: [], removed: [] })).toEqual({ taste, history: [] });
    expect(parsePoolRequest({ taste, history: [] })).toEqual({ taste, history: [] });
  });

  it('refuses a removed list that is not a list, too long, or has a bad id', () => {
    expect(codeOf(() => parsePoolRequest({ taste, history: [], removed: 'x' }))).toBe('bad_removed');
    expect(codeOf(() => parsePoolRequest({ taste, history: [], removed: Array.from({ length: 201 }, (_, i) => sid(i + 1)) }))).toBe('too_many_removed');
    expect(codeOf(() => parsePoolRequest({ taste, history: [], removed: ['nope'] }))).toBe('bad_id');
  });
});

describe('removed songs: the pool', () => {
  it('a removed neighbour is not in the pool; the rest keeps its order', async () => {
    const t = smallWorld();
    await t.clock.until(t.catalog.similar(sid(2), 'user'));
    await t.clock.until(t.catalog.loadListens([1, 2, 3, 4, 5, 6].map(sid), 'user'));
    const response = await run(t, request([sid(1)], [sid(4)]));
    expect(ids(response)).toEqual([sid(1), sid(2), sid(3), sid(6), sid(5)]);
  });

  it('a removed song is not widened', async () => {
    const t = smallWorld();
    const response = await run(t, request([sid(1)], [sid(2)]));
    expect(ids(response)).toEqual([sid(1), sid(4), sid(3)]);
    const asked = t.callsTo('similar-recordings').map((c) => ((c.body as { recording_mbids: string[] }[])[0]!).recording_mbids[0]);
    expect(asked).not.toContain(sid(2));
  });

  it('a listened song stays even when it was removed', async () => {
    const t = smallWorld();
    const response = await run(t, request([sid(1)], [sid(1)]));
    expect(ids(response)).toContain(sid(1));
  });

  it('nothing about removing leaves the computer', async () => {
    const t = smallWorld();
    await run(t, request([sid(1)], [sid(4)]));
    expect(JSON.stringify(t.calls)).not.toContain('removed');
  });
});

describe('removed songs: their names', () => {
  it('come along for the songs that are stored, and nothing is asked for them', async () => {
    const t = smallWorld();
    await run(t, request([sid(1)]));
    const before = t.calls.length;
    const response = await run(t, request([sid(1)], [sid(4), sid(99)]));
    expect(response.removed).toEqual([{ id: sid(4), title: expect.any(String), artist: expect.any(String) }]);
    expect(response.removed![0]!.title).not.toBe('');
    expect(JSON.stringify(t.calls.slice(before))).not.toContain(sid(99));
  });

  it('the key is left out when nothing was removed', async () => {
    expect(await run(smallWorld(), request([sid(1)]))).not.toHaveProperty('removed');
  });
});
