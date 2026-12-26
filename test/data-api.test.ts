// The ListenBrainz client against a fake network and an in-memory disk. No real requests.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClient } from '../scripts/api.mjs';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs/promises', () => ({
  mkdir: async () => undefined,
  writeFile: async (path: string, text: string) => { disk.set(path, text); },
  rename: async (from: string, to: string) => { disk.set(to, disk.get(from)!); disk.delete(from); },
  readFile: async (path: string) => {
    if (!disk.has(path)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return disk.get(path);
  },
}));

let starts: { time: number; url: string; body: unknown }[];
let replies: (() => Response)[];
const ok = (body: unknown) => () => new Response(JSON.stringify(body));
const fail = (status: number, headers = {}) => () => new Response('', { status, headers });
const row = (id: string, score: number) => ({ recording_mbid: id, score, recording_name: id });

beforeEach(() => {
  disk.clear();
  starts = [];
  replies = [];
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    starts.push({ time: Date.now(), url, body: JSON.parse(init.body) });
    return replies.shift()!();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const finish = async <T>(work: Promise<T>) => {
  const settled = work.then((value) => ({ value }), (error: Error) => ({ error }));
  await vi.runAllTimersAsync();
  return settled as Promise<{ value?: T; error?: Error }>;
};

it('asks for one song at a time, at most once per second, and remembers answers', async () => {
  const client = createClient('/cache');
  replies = [ok([row('x', 5)]), ok([]), ok([row('y', 7)])];
  const { value } = await finish((async () => [await client.similar('a'), await client.similar('b'), await client.similar('c'), await client.similar('a')])());
  expect(value).toEqual([[{ id: 'x', score: 5 }], [], [{ id: 'y', score: 7 }], [{ id: 'x', score: 5 }]]);
  expect(starts.map((s) => (s.body as [{ recording_mbids: string[] }])[0].recording_mbids)).toEqual([['a'], ['b'], ['c']]);
  for (let i = 1; i < starts.length; i++) expect(starts[i]!.time - starts[i - 1]!.time).toBeGreaterThanOrEqual(1000);

  await finish(createClient('/cache').similar('b')); // a new run reads the cache
  expect(starts).toHaveLength(3);
});

it('waits and retries on 429 and 503', async () => {
  replies = [fail(429, { 'Retry-After': '10' }), fail(503), ok([row('x', 5)])];
  const { value } = await finish(createClient('/cache').similar('a'));
  expect(value).toEqual([{ id: 'x', score: 5 }]);
  expect(starts[1]!.time - starts[0]!.time).toBeGreaterThanOrEqual(10_000);
  expect(starts[2]!.time - starts[1]!.time).toBeGreaterThanOrEqual(4_000);
});

it('gives up after six tries, at once on a permanent error, and caches neither', async () => {
  replies = Array.from({ length: 6 }, () => fail(503));
  expect((await finish(createClient('/cache').similar('a'))).error?.message).toMatch(/503, gave up after 6 tries/);
  expect(starts).toHaveLength(6);
  replies = [fail(400)];
  expect((await finish(createClient('/cache').similar('a'))).error?.message).toMatch(/400/);
  expect(starts).toHaveLength(7);
  expect(disk.size).toBe(0);
});

it('asks for metadata 50 songs at a time and marks unknown songs', async () => {
  const wanted = Array.from({ length: 60 }, (_, i) => `id${i}`);
  replies = [ok({ id0: { recording: { name: 'Zero' } } }), ok({})];
  const { value } = await finish(createClient('/cache').metadata(wanted));
  expect(starts.map((s) => (s.body as { recording_mbids: string[] }).recording_mbids.length)).toEqual([50, 10]);
  expect(value!.size).toBe(60);
  expect(value!.get('id0')).toEqual({ recording: { name: 'Zero' } });
  expect(value!.get('id1')).toBeNull();
});
