// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { AHEAD_IDLE_MS, BLOCK_PAUSE_MS, MIN_GAP_MS, TIMEOUT_MS } from '../server/config.ts';
import { createUpstream, UpstreamError } from '../server/upstream.ts';
import type { UpstreamOptions } from '../server/upstream.ts';
import { createClock, createFakeFetch, gapsOf, htmlReply, jsonReply, statusReply } from './server-helpers.ts';
import type { Handler } from './server-helpers.ts';

const A = 'https://a.example/x';
const B = 'https://b.example/x';

function setup(handler: Handler, extra: Partial<UpstreamOptions> = {}) {
  const clock = createClock();
  const net = createFakeFetch(clock, handler);
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, ...extra });
  return { clock, net, upstream };
}
const ok = () => jsonReply({ ok: true });
const kindOf = async (promise: Promise<unknown>) => {
  try { await promise; return 'resolved'; } catch (error) { return error instanceof UpstreamError ? error.kind : String(error); }
};

describe('upstream: pacing', () => {
  it('starts requests to one host at least 1.1 s apart, and to other hosts at the same time', async () => {
    const { clock, net, upstream } = setup(ok);
    const all = Promise.all([
      upstream.request(A + '1', { priority: 'user' }), upstream.request(A + '2', { priority: 'user' }),
      upstream.request(A + '3', { priority: 'user' }), upstream.request(B + '1', { priority: 'user' }),
      upstream.request(B + '2', { priority: 'user' }),
    ]);
    await clock.until(all);
    expect(gapsOf(net.calls, 'a.example').every((gap) => gap >= MIN_GAP_MS)).toBe(true);
    expect(gapsOf(net.calls, 'b.example').every((gap) => gap >= MIN_GAP_MS)).toBe(true);
    const firstA = net.calls.find((c) => c.host === 'a.example')!.at;
    const firstB = net.calls.find((c) => c.host === 'b.example')!.at;
    expect(firstA).toBe(firstB);
  });

  it('serves user requests before background requests that are still waiting', async () => {
    const { clock, net, upstream } = setup(ok);
    const first = upstream.request(A + 'first', { priority: 'background' });
    await clock.settle();
    const background = upstream.request(A + 'background', { priority: 'background' });
    const user = upstream.request(A + 'user', { priority: 'user' });
    await clock.until(Promise.all([first, background, user]));
    expect(net.calls.map((c) => c.url.slice(A.length))).toEqual(['first', 'user', 'background']);
  });

  it('sends work ahead only after everything else, and only when no user has asked for a while', async () => {
    const { clock, net, upstream } = setup(ok);
    const start = clock.now();
    const first = upstream.request(A + 'user 1', { priority: 'user' });
    const ahead = upstream.request(A + 'ahead', { priority: 'ahead' });
    const background = upstream.request(A + 'background', { priority: 'background' });
    await clock.advance(1200);
    const second = upstream.request(A + 'user 2', { priority: 'user' });
    await clock.until(Promise.all([first, ahead, background, second]));
    expect(net.calls.map((c) => decodeURIComponent(c.url.slice(A.length)))).toEqual(['user 1', 'background', 'user 2', 'ahead']);
    expect(net.calls[3]!.at - net.calls[2]!.at).toBeGreaterThanOrEqual(AHEAD_IDLE_MS);
    expect(net.calls[3]!.at - start).toBeGreaterThanOrEqual(AHEAD_IDLE_MS + 2200);
  });

  it('drops cancelled work ahead from the line, but finishes the one that is on its way, which a user can join', async () => {
    const clock = createClock();
    let release = () => {};
    const net = createFakeFetch(clock, () => new Promise<Response>((resolve) => { release = () => resolve(ok()); }));
    const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep });
    const cancel = new AbortController();
    const onItsWay = upstream.request(A + '1', { priority: 'ahead', signal: cancel.signal });
    await clock.settle();
    const waiting = kindOf(upstream.request(A + '2', { priority: 'ahead', signal: cancel.signal }));
    cancel.abort();
    const user = upstream.request(A + '1', { priority: 'user' });
    release();
    await clock.settle();
    expect(await waiting).toBe('aborted');
    expect(await Promise.all([onItsWay, user])).toEqual([{ ok: true }, { ok: true }]);
    await clock.advance(20_000);
    expect(net.calls).toHaveLength(1);
  });

  it('raises a waiting request to user priority when a user joins it', async () => {
    const { clock, net, upstream } = setup(ok);
    const first = upstream.request(A + 'first', { priority: 'user' });
    await clock.settle();
    const other = upstream.request(A + 'other', { priority: 'background' });
    const shared = upstream.request(A + 'shared', { priority: 'background' });
    const joined = upstream.request(A + 'shared', { priority: 'user' });
    await clock.until(Promise.all([first, other, shared, joined]));
    expect(net.calls.map((c) => c.url.slice(A.length))).toEqual(['first', 'shared', 'other']);
  });

  it('sends the User-Agent and nothing that identifies the user', async () => {
    const { clock, net, upstream } = setup(ok);
    await clock.until(upstream.request(A, { priority: 'user', body: { query: 'x' } }));
    expect(net.calls[0]!.headers['User-Agent']).toBe('tune/0.2');
    expect(Object.keys(net.calls[0]!.headers).sort()).toEqual(['Accept', 'Content-Type', 'User-Agent']);
  });

  it('adds CONTACT to the User-Agent only when it is given', async () => {
    const { clock, net, upstream } = setup(ok, { userAgent: 'tune/0.2 (someone@example.com)' });
    await clock.until(upstream.request(A, { priority: 'user' }));
    expect(net.calls[0]!.headers['User-Agent']).toBe('tune/0.2 (someone@example.com)');
  });
});

describe('upstream: identical requests', () => {
  it('shares one answer between identical requests, but not between different bodies', async () => {
    const { clock, net, upstream } = setup((call) => jsonReply({ got: call.body }));
    const results = await clock.until(Promise.all([
      upstream.request(A, { priority: 'user', body: { a: 1 } }), upstream.request(A, { priority: 'background', body: { a: 1 } }),
      upstream.request(A, { priority: 'user', body: { a: 2 } }),
    ]));
    expect(net.calls).toHaveLength(2);
    expect(results).toEqual([{ got: { a: 1 } }, { got: { a: 1 } }, { got: { a: 2 } }]);
  });

  it('keeps going for the others when one of the sharing callers cancels', async () => {
    const { clock, net, upstream } = setup(ok);
    const blocker = upstream.request(A + 'blocker', { priority: 'user' });
    await clock.settle();
    const cancel = new AbortController();
    const first = upstream.request(A + 'same', { priority: 'user', signal: cancel.signal });
    const second = upstream.request(A + 'same', { priority: 'user' });
    cancel.abort();
    expect(await kindOf(first)).toBe('aborted');
    await clock.until(Promise.all([blocker, second]));
    expect(net.calls.map((c) => c.url.slice(A.length))).toEqual(['blocker', 'same']);
  });

  it('does not send a request nobody waits for any more', async () => {
    const { clock, net, upstream } = setup(ok);
    const blocker = upstream.request(A + 'blocker', { priority: 'user' });
    await clock.settle();
    const cancel = new AbortController();
    const waiting = upstream.request(A + 'later', { priority: 'background', signal: cancel.signal });
    cancel.abort();
    expect(await kindOf(waiting)).toBe('aborted');
    await clock.until(blocker);
    await clock.advance(10_000);
    expect(net.calls.map((c) => c.url.slice(A.length))).toEqual(['blocker']);
  });

  it('rejects at once when the signal is already cancelled', async () => {
    const { net, upstream } = setup(ok);
    expect(await kindOf(upstream.request(A, { priority: 'user', signal: AbortSignal.abort() }))).toBe('aborted');
    expect(net.calls).toHaveLength(0);
  });
});

describe('upstream: retries', () => {
  it('retries a 503 twice and then succeeds, waiting longer each time', async () => {
    const { clock, net, upstream } = setup((_, i) => (i < 2 ? statusReply(503) : jsonReply({ n: i })));
    const result = await clock.until(upstream.request(A, { priority: 'user' }));
    expect(result).toEqual({ n: 2 });
    expect(net.calls).toHaveLength(3);
    const [first, second, third] = net.calls.map((c) => c.at);
    expect(second! - first!).toBe(MIN_GAP_MS + 1000);
    expect(third! - second!).toBe(MIN_GAP_MS + 2000);
  });

  it('waits for Retry-After (seconds), and a 429 rests the whole host', async () => {
    const { clock, net, upstream } = setup((call, i) =>
      i === 0 ? statusReply(429, { 'Retry-After': '7' }) : jsonReply({ url: call.url }));
    const a = upstream.request(A + '1', { priority: 'user' });
    await clock.settle();
    const other = upstream.request(A + '2', { priority: 'user' });
    await clock.until(Promise.all([a, other]));
    const times = net.calls.map((c) => c.at);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(7000);
    expect(times[2]! - times[0]!).toBeGreaterThanOrEqual(7000);
  });

  it('rests the host for X-RateLimit-Reset-In seconds when X-RateLimit-Remaining is 0', async () => {
    const { clock, net, upstream } = setup((_, i) =>
      i === 0 ? jsonReply({}, 200, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset-In': '9' }) : ok());
    await clock.until(Promise.all([upstream.request(A + '1', { priority: 'user' }), upstream.request(A + '2', { priority: 'user' })]));
    expect(net.calls[1]!.at - net.calls[0]!.at).toBeGreaterThanOrEqual(9000);
  });

  it('gives up after 5 tries for a user request and 3 for a background request', async () => {
    const user = setup(() => statusReply(503));
    expect(await kindOf(user.clock.until(user.upstream.request(A, { priority: 'user' })))).toBe('busy');
    expect(user.net.calls).toHaveLength(5);
    const background = setup(() => statusReply(500));
    expect(await kindOf(background.clock.until(background.upstream.request(A, { priority: 'background' })))).toBe('busy');
    expect(background.net.calls).toHaveLength(3);
  });

  it('does not retry other 4xx answers', async () => {
    const { clock, net, upstream } = setup(() => statusReply(400));
    expect(await kindOf(clock.until(upstream.request(A, { priority: 'user' })))).toBe('bad-response');
    expect(net.calls).toHaveLength(1);
  });

  it('retries a failed connection, then reports network', async () => {
    const { clock, net, upstream } = setup(() => new TypeError('fetch failed'));
    expect(await kindOf(clock.until(upstream.request(A, { priority: 'background' })))).toBe('network');
    expect(net.calls).toHaveLength(3);
  });

  it('times out a request that never answers, then retries', async () => {
    const { clock, net, upstream } = setup((_, i) => (i === 0 ? 'hang' : ok()));
    const result = await clock.until(upstream.request(A, { priority: 'user' }));
    expect(result).toEqual({ ok: true });
    expect(net.calls).toHaveLength(2);
    expect(net.calls[1]!.at - net.calls[0]!.at).toBeGreaterThanOrEqual(TIMEOUT_MS);
  });

  it('reports timeout when every try times out', async () => {
    const { clock, upstream } = setup(() => 'hang');
    expect(await kindOf(clock.until(upstream.request(A, { priority: 'background' })))).toBe('timeout');
  });

  it('rejects an answer that is not valid JSON as bad-response', async () => {
    const { clock, upstream } = setup(() => new Response('{oops', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await kindOf(clock.until(upstream.request(A, { priority: 'user' })))).toBe('bad-response');
  });
});

describe('upstream: bot block', () => {
  it('treats a 200 HTML answer as blocked without retrying, and rests the host for ten minutes', async () => {
    const { clock, net, upstream } = setup((_, i) => (i === 0 ? htmlReply() : ok()));
    expect(await kindOf(clock.until(upstream.request(A + '1', { priority: 'user' })))).toBe('blocked');
    expect(net.calls).toHaveLength(1);

    await clock.advance(60_000);
    expect(await kindOf(upstream.request(A + '2', { priority: 'user' }))).toBe('blocked');
    expect(net.calls).toHaveLength(1); // failed at once, nothing sent
    expect(await kindOf(clock.until(upstream.request(B, { priority: 'user' })))).toBe('resolved'); // other hosts are fine

    await clock.advance(BLOCK_PAUSE_MS);
    expect(await clock.until(upstream.request(A + '3', { priority: 'user' }))).toEqual({ ok: true });
  });

  it('treats JSON content type with a body that starts with "<" as blocked too', async () => {
    const { clock, upstream } = setup(() => new Response('<!DOCTYPE html>', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await kindOf(clock.until(upstream.request(A, { priority: 'user' })))).toBe('blocked');
  });

  it('fails the requests of that host that are still waiting', async () => {
    const { clock, net, upstream } = setup(() => htmlReply());
    const first = upstream.request(A + '1', { priority: 'user' });
    const second = upstream.request(A + '2', { priority: 'background' });
    const third = upstream.request(A + '3', { priority: 'background' });
    const kinds = await clock.until(Promise.all([kindOf(first), kindOf(second), kindOf(third)]));
    expect(kinds).toEqual(['blocked', 'blocked', 'blocked']);
    expect(net.calls).toHaveLength(1);
  });
});

describe('upstream: close and log', () => {
  it('rejects waiting requests and refuses new ones after close', async () => {
    const { clock, upstream } = setup(ok);
    const first = upstream.request(A + '1', { priority: 'user' });
    await clock.settle();
    const waiting = upstream.request(A + '2', { priority: 'user' });
    upstream.close();
    expect(await kindOf(waiting)).toBe('aborted');
    await clock.settle();
    expect(await kindOf(upstream.request(A + '3', { priority: 'user' }))).toBe('aborted');
    await first.catch(() => {});
  });

  it('logs host, status and duration only', async () => {
    const lines: string[] = [];
    const { clock, upstream } = setup(ok, { log: (line) => lines.push(line) });
    await clock.until(upstream.request(A + 'secret-id?q=private', { priority: 'user', body: { q: 'private' } }));
    expect(lines).toEqual(['a.example 200 0ms']);
  });
});
