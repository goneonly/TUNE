// Every request to an outside service goes through here (design doc 5.1): one queue per host, a gap between
// starts, user requests before background ones, identical requests shared, retries, and block detection.
import {
  AFTER_LIKELY_MS, AHEAD_IDLE_MS, BLOCK_PAUSE_MS, TIMEOUT_MS, TRIES, TRIES_AHEAD, TRIES_BACKGROUND, TRIES_LIKELY, gapOf, userAgent,
} from './config.ts';

/**
 * ahead: work for what somebody may ask next (pool.ts). It goes only when nothing else waits for the host and nobody has asked it for a
 * while (AHEAD_IDLE_MS). Cancelled, it leaves the line; one that is on its way already is finished, because its place in the line is spent.
 * likely: the same for the one song that somebody is probably about to press (a search result): right after what users wait for.
 */
export type Priority = 'user' | 'likely' | 'background' | 'ahead';
/** Work that nobody waits for yet. */
export type Early = 'likely' | 'ahead';
export const isEarly = (priority: Priority): priority is Early => priority === 'likely' || priority === 'ahead';
export type UpstreamErrorKind = 'busy' | 'blocked' | 'timeout' | 'network' | 'bad-response' | 'aborted';

export class UpstreamError extends Error {
  kind: UpstreamErrorKind;
  /** The HTTP status of a refused request (bad-response), when there was one. */
  status?: number;
  constructor(kind: UpstreamErrorKind, message: string) {
    super(message);
    this.name = 'UpstreamError';
    this.kind = kind;
  }
}

export const isAbort = (error: unknown) => error instanceof UpstreamError && error.kind === 'aborted';

/** Resolves after `ms`, or at once when `signal` aborts. */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface UpstreamOptions {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: Sleep;
  /** One line per answer: host, status and duration. Never the query or an id. */
  log?: (line: string) => void;
  /** How long an answer may take; TIMEOUT_MS when left out. Only for scripts that nobody waits for. */
  timeoutMs?: number;
  userAgent?: string;
  /** The most requests of each kind that wait for one host; one more fails at once as busy. No limit when left out. */
  maxWaiting?: Readonly<Record<Priority, number>>;
}

export interface RequestOptions {
  /** With a key it may be a function: called once, when the request leaves, so that a waiting request can still grow (sources.ts). */
  body?: unknown; priority: Priority; signal?: AbortSignal; area?: string;
  /** Requests with the same key are the same request. The address and the body when left out. */
  key?: string;
}

export interface Upstream {
  /**
   * An answer without content (204) is null. `area` names a group of addresses that a host blocks apart from its others
   * (the statistics of ListenBrainz): when one of them answers with a block page, only that group rests.
   */
  request(url: string, options: RequestOptions): Promise<unknown>;
  close(): void;
}

const realSleep: Sleep = (ms, signal) => new Promise<void>((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
  const timer = setTimeout(finish, ms);
  signal?.addEventListener('abort', finish, { once: true });
});

/** A longer Retry-After than this is not worth waiting for: the caller has long given up. */
const MAX_RETRY_AFTER_MS = 60_000;

interface Waiter {
  resolve(value: unknown): void;
  reject(error: Error): void;
  signal: AbortSignal | undefined;
  onAbort: (() => void) | undefined;
}

interface Entry {
  key: string;
  url: string;
  host: string;
  body: string | undefined;
  /** Gives the body when the request leaves. */
  late: (() => unknown) | undefined;
  area: string;
  priority: Priority;
  seq: number;
  attempts: number;
  notBefore: number;
  waiters: Set<Waiter>;
  controller: AbortController | undefined;
  inFlight: boolean;
}

interface HostState {
  /** Earliest start of the next request. */
  nextStart: number;
  /** The host asked us to rest (rate limit headers, 429). */
  restUntil: number;
  /** Blocked as a bot: fail at once until then. By area; '' is the host itself. */
  blockedUntil: Map<string, number>;
  /** When a user last asked this host for something, or got it. */
  userAt: number;
  /** The same for likely work: its next question follows from the answer, and nothing else should take the place in the line meanwhile. */
  likelyAt: number;
  queue: Entry[];
  pumping: boolean;
  wake: AbortController | undefined;
}

export const RANK: Readonly<Record<Priority, number>> = { user: 0, likely: 1, background: 2, ahead: 3 };
const MOST_TRIES: Readonly<Record<Priority, number>> = { user: TRIES, likely: TRIES_LIKELY, background: TRIES_BACKGROUND, ahead: TRIES_AHEAD };

type Outcome =
  | { kind: 'done'; value: unknown }
  | { kind: 'fail'; error: UpstreamError }
  | { kind: 'retry'; error: UpstreamError; retryAfterMs: number; restHost: boolean };

export function createUpstream(options: UpstreamOptions = {}): Upstream {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? realSleep;
  const log = options.log ?? (() => {});
  const agent = options.userAgent ?? userAgent();

  const hosts = new Map<string, HostState>();
  const shared = new Map<string, Entry>();
  let seq = 0;
  let closed = false;

  const hostOf = (host: string): HostState => {
    let state = hosts.get(host);
    if (!state) {
      state = { nextStart: 0, restUntil: 0, blockedUntil: new Map(), userAt: -Infinity, likelyAt: -Infinity, queue: [], pumping: false, wake: undefined };
      hosts.set(host, state);
    }
    return state;
  };

  const settle = (entry: Entry, result: { value: unknown } | { error: Error }) => {
    if (shared.get(entry.key) === entry) shared.delete(entry.key);
    const waiters = [...entry.waiters];
    entry.waiters.clear();
    for (const waiter of waiters) {
      if (waiter.onAbort) waiter.signal?.removeEventListener('abort', waiter.onAbort);
      if ('error' in result) waiter.reject(result.error);
      else waiter.resolve(result.value);
    }
  };

  const wakePump = (state: HostState) => { state.wake?.abort(); };

  async function pump(state: HostState) {
    if (state.pumping) return;
    state.pumping = true;
    try {
      for (;;) {
        state.queue = state.queue.filter((entry) => entry.waiters.size > 0);
        if (state.queue.length === 0 || closed) break;
        const t = now();
        const slot = Math.max(state.nextStart, state.restUntil);
        // Work ahead waits as long as there is anything else, even a request that rests before its next try.
        const others = state.queue.filter((entry) => entry.priority !== 'ahead');
        const line = others.length > 0 ? others : state.queue;
        const readyFrom = (entry: Entry) => (entry.priority === 'ahead' ? Math.max(entry.notBefore, Math.max(state.userAt, state.likelyAt) + AHEAD_IDLE_MS)
          : entry.priority === 'background' ? Math.max(entry.notBefore, state.likelyAt + AFTER_LIKELY_MS) : entry.notBefore);
        const readyAt = Math.min(...line.map(readyFrom));
        const wakeAt = Math.max(slot, readyAt);
        if (wakeAt > t) {
          state.wake = new AbortController();
          await sleep(wakeAt - t, state.wake.signal);
          state.wake = undefined;
          continue; // something may have arrived, left or changed while we slept
        }
        const ready = line.filter((entry) => readyFrom(entry) <= t);
        ready.sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.seq - b.seq);
        const entry = ready[0]!;
        state.queue.splice(state.queue.indexOf(entry), 1);
        state.nextStart = t + gapOf(entry.host);
        void attempt(entry, state);
      }
    } finally {
      state.pumping = false;
    }
  }

  function failArea(state: HostState, area: string, error: UpstreamError) {
    const failed = state.queue.filter((entry) => entry.area === area);
    state.queue = state.queue.filter((entry) => entry.area !== area);
    for (const entry of failed) settle(entry, { error });
  }

  async function attempt(entry: Entry, state: HostState) {
    entry.inFlight = true;
    entry.attempts++;
    if (entry.late) { entry.body = JSON.stringify(entry.late()); entry.late = undefined; }
    const controller = new AbortController();
    entry.controller = controller;
    const stopTimer = new AbortController();
    let timedOut = false;
    void sleep(options.timeoutMs ?? TIMEOUT_MS, stopTimer.signal).then(() => {
      if (!stopTimer.signal.aborted) { timedOut = true; controller.abort(); }
    });
    const started = now();
    let status = 0;
    let outcome: Outcome;
    try {
      const response = await doFetch(entry.url, {
        method: entry.body === undefined ? 'GET' : 'POST',
        headers: entry.body === undefined
          ? { 'User-Agent': agent, Accept: 'application/json' }
          : { 'User-Agent': agent, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: entry.body,
        signal: controller.signal,
      });
      status = response.status;
      const text = await response.text();
      outcome = classify(response, text, state);
    } catch (error) {
      if (timedOut) outcome = { kind: 'retry', error: new UpstreamError('timeout', 'timeout'), retryAfterMs: 0, restHost: false };
      else if (entry.waiters.size === 0 || closed) outcome = { kind: 'fail', error: new UpstreamError('aborted', 'aborted') };
      else {
        const reason = error instanceof Error ? error.name : 'error';
        outcome = { kind: 'retry', error: new UpstreamError('network', `network: ${reason}`), retryAfterMs: 0, restHost: false };
      }
    } finally {
      stopTimer.abort();
      entry.controller = undefined;
      entry.inFlight = false;
    }
    if (entry.priority === 'user') state.userAt = now();
    if (entry.priority === 'likely') state.likelyAt = now();
    log(`${entry.host} ${status || (timedOut ? 'timeout' : 'error')} ${now() - started}ms`);

    if (entry.waiters.size === 0) return; // everybody left while it was on its way
    if (outcome.kind === 'done') { settle(entry, { value: outcome.value }); return; }
    if (outcome.kind === 'fail') {
      if (outcome.error.kind === 'blocked') {
        state.blockedUntil.set(entry.area, now() + BLOCK_PAUSE_MS);
        settle(entry, { error: outcome.error });
        failArea(state, entry.area, new UpstreamError('blocked', 'blocked'));
      } else settle(entry, { error: outcome.error });
      return;
    }
    if (entry.attempts >= MOST_TRIES[entry.priority]) { settle(entry, { error: outcome.error }); return; }
    const pause = outcome.retryAfterMs > 0
      ? Math.min(outcome.retryAfterMs, MAX_RETRY_AFTER_MS)
      : gapOf(entry.host) + entry.attempts * 1000;
    entry.notBefore = now() + pause;
    if (outcome.restHost) state.restUntil = Math.max(state.restUntil, entry.notBefore);
    state.queue.push(entry);
    wakePump(state);
    void pump(state);
  }

  function classify(response: Response, text: string, state: HostState): Outcome {
    const remaining = response.headers.get('X-RateLimit-Remaining');
    const resetIn = Number(response.headers.get('X-RateLimit-Reset-In'));
    if (remaining !== null && Number(remaining) === 0 && resetIn > 0) {
      state.restUntil = Math.max(state.restUntil, now() + Math.min(resetIn * 1000, MAX_RETRY_AFTER_MS));
    }
    const { status } = response;
    if (status === 204) return { kind: 'done', value: null };
    if (status >= 200 && status < 300) {
      const type = response.headers.get('Content-Type') ?? '';
      // iTunes Search sends its JSON as text/javascript.
      if (!/json|javascript/i.test(type) || text.trimStart().startsWith('<')) {
        return { kind: 'fail', error: new UpstreamError('blocked', 'blocked: the answer is not JSON') };
      }
      try {
        return { kind: 'done', value: JSON.parse(text) as unknown };
      } catch {
        return { kind: 'fail', error: new UpstreamError('bad-response', 'bad-response: invalid JSON') };
      }
    }
    if (status === 429 || status >= 500) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      return {
        kind: 'retry', error: new UpstreamError('busy', `busy: HTTP ${status}`),
        retryAfterMs: retryAfter > 0 ? retryAfter * 1000 : 0, restHost: status === 429,
      };
    }
    const refused = new UpstreamError('bad-response', `bad-response: HTTP ${status}`);
    refused.status = status;
    return { kind: 'fail', error: refused };
  }

  function request(url: string, { body, priority, signal, area = '', key: given }: RequestOptions) {
    if (closed || signal?.aborted) return Promise.reject(new UpstreamError('aborted', 'aborted'));
    const { host } = new URL(url);
    const state = hostOf(host);
    if (now() < (state.blockedUntil.get(area) ?? 0)) return Promise.reject(new UpstreamError('blocked', 'blocked: resting'));

    if (priority === 'user') state.userAt = now();
    if (priority === 'likely') state.likelyAt = now();
    const late = typeof body === 'function' ? body as () => unknown : undefined;
    const text = body === undefined || late ? undefined : JSON.stringify(body);
    const key = given ?? `${text === undefined ? 'GET' : 'POST'} ${url} ${text ?? ''}`;
    let entry = shared.get(key);
    if (entry) {
      if (RANK[priority] < RANK[entry.priority]) entry.priority = priority;
    } else {
      const most = options.maxWaiting?.[priority] ?? Infinity;
      if (state.queue.filter((waiting) => waiting.priority === priority).length >= most) {
        return Promise.reject(new UpstreamError('busy', 'busy: too many are waiting'));
      }
      entry = {
        key, url, host, body: text, late, area, priority, seq: seq++, attempts: 0, notBefore: 0,
        waiters: new Set(), controller: undefined, inFlight: false,
      };
      shared.set(key, entry);
      state.queue.push(entry);
    }
    const joined = entry;
    return new Promise<unknown>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject, signal, onAbort: undefined };
      waiter.onAbort = () => {
        if (isEarly(priority) && joined.inFlight) return;
        if (!joined.waiters.delete(waiter)) return;
        reject(new UpstreamError('aborted', 'aborted'));
        if (joined.waiters.size > 0) return;
        // Nobody wants it any more: drop it from the line, or stop the request that is on its way.
        if (shared.get(joined.key) === joined) shared.delete(joined.key);
        joined.controller?.abort();
        wakePump(state);
      };
      signal?.addEventListener('abort', waiter.onAbort, { once: true });
      joined.waiters.add(waiter);
      wakePump(state);
      void pump(state);
    });
  }

  function close() {
    closed = true;
    for (const state of hosts.values()) {
      for (const entry of state.queue.splice(0)) settle(entry, { error: new UpstreamError('aborted', 'aborted') });
      wakePump(state);
    }
    for (const entry of [...shared.values()]) {
      entry.controller?.abort();
      settle(entry, { error: new UpstreamError('aborted', 'aborted') });
    }
  }

  return { request, close };
}
