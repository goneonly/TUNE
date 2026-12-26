// Test helpers for the server: a fake clock that only moves when the test moves it, and a scripted fetch.
import type { Sleep } from '../server/upstream.ts';

const nextTask = () => new Promise<void>((resolve) => setImmediate(resolve));

interface Timer { at: number; seq: number; fire: () => void }

export function createClock(start = 1_000_000_000) {
  let current = start;
  let seq = 0;
  const timers: Timer[] = [];
  const now = () => current;

  const sleep: Sleep = (ms, signal) => new Promise<void>((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const timer: Timer = { at: current + Math.max(0, ms), seq: seq++, fire: () => finish() };
    const finish = () => {
      const i = timers.indexOf(timer);
      if (i >= 0) timers.splice(i, 1);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    timers.push(timer);
    signal?.addEventListener('abort', finish, { once: true });
  });

  const earliest = () => timers.reduce<Timer | undefined>(
    (best, t) => (!best || t.at < best.at || (t.at === best.at && t.seq < best.seq) ? t : best), undefined);

  /** Let every promise that can run, run. */
  const settle = async () => { for (let i = 0; i < 3; i++) await nextTask(); };

  /** Move time forward by `ms`, firing timers in order. */
  async function advance(ms: number) {
    const target = current + ms;
    for (;;) {
      await settle();
      const next = earliest();
      if (!next || next.at > target) break;
      current = Math.max(current, next.at);
      next.fire();
    }
    current = target;
    await settle();
  }

  /** Move time forward until `promise` settles (or nothing is left to wait for). */
  async function until<T>(promise: Promise<T>): Promise<T> {
    let done = false;
    const watched = promise.finally(() => { done = true; });
    watched.catch(() => {});
    for (let guard = 0; guard < 100_000; guard++) {
      await settle();
      if (done) break;
      const next = earliest();
      if (!next) break;
      current = Math.max(current, next.at);
      next.fire();
    }
    return promise;
  }

  return { now, sleep, advance, until, settle, pending: () => timers.length };
}

export interface Call { url: string; host: string; at: number; method: string; body: unknown; headers: Record<string, string> }

export type Reply = Response | Error | 'hang';
export type Handler = (call: Call, index: number) => Reply | Promise<Reply>;

export const jsonReply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
export const htmlReply = (status = 200) =>
  new Response('<html><body>Verifying your browser…</body></html>', { status, headers: { 'Content-Type': 'text/html' } });
export const statusReply = (status: number, headers: Record<string, string> = {}) =>
  new Response('', { status, headers });

/** A fetch that records every call with the fake time and answers with `handler`. */
export function createFakeFetch(clock: { now(): number }, handler: Handler) {
  const calls: Call[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const text = typeof init?.body === 'string' ? init.body : undefined;
    const call: Call = {
      url, host: new URL(url).host, at: clock.now(), method: init?.method ?? 'GET',
      body: text === undefined ? undefined : JSON.parse(text),
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
    };
    const index = calls.push(call) - 1;
    const signal = init?.signal ?? undefined;
    const aborted = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (signal?.aborted) throw aborted();
    const reply = await Promise.race([
      Promise.resolve(handler(call, index)),
      new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(aborted()), { once: true })),
    ]);
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(aborted()), { once: true }));
    }
    if (reply instanceof Error) throw reply;
    return reply;
  }) as typeof fetch;
  return { fetch: fakeFetch, calls };
}

/** The gaps (ms) between consecutive starts of the calls to one host. */
export const gapsOf = (calls: readonly Call[], host: string) => {
  const times = calls.filter((c) => c.host === host).map((c) => c.at);
  return times.slice(1).map((t, i) => t - times[i]!);
};
