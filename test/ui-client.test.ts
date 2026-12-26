import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, isAbort, MESSAGES, toApiError } from '../src/api/client';
import type { PoolResponse } from '../src/api/types';

const ID = '00000000-0000-4000-8000-000000000001';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const song = { id: ID, title: 'T', artist: 'A', region: 'KR', releaseDate: null, tagOnly: false, tags: [{ name: 'k-pop', count: 3 }], artists: [{ id: ID, name: 'A' }] };
const pool: PoolResponse = { songs: [song as PoolResponse['songs'][number]], edges: [], listenCounts: { [ID]: 5 }, missing: [], pendingArtists: [], degraded: false };
const request = { taste: { genres: { jazz: 2 as const }, artists: {}, eras: [] }, history: [] };

/** A client whose fetch is `answer`; calls are recorded. */
function client(answer: (url: string, init: RequestInit) => Response | Promise<Response>, timeout?: number) {
  const fetchMock = vi.fn((url: string | URL | Request, init?: RequestInit) => Promise.resolve(answer(String(url), init ?? {})));
  return { api: createApiClient(fetchMock as unknown as typeof fetch, timeout), fetchMock };
}
const signal = () => new AbortController().signal;

afterEach(() => vi.useRealTimers());

describe('requests', () => {
  it('asks for a search with the query encoded and cut to 100 characters', async () => {
    const { api, fetchMock } = client(() => json({ songs: [{ id: ID, title: 'T', artist: 'A' }], artists: [] }));
    expect(await api.search('  밤편지 & IU ', 'songs', signal())).toEqual({ songs: [{ id: ID, title: 'T', artist: 'A' }], artists: [] });
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/search?q=${encodeURIComponent('밤편지 & IU')}&mode=songs`);
    await api.search('가'.repeat(150), 'local', signal());
    expect(decodeURIComponent(/q=([^&]*)/.exec(String(fetchMock.mock.calls[1]![0]))![1]!)).toBe('가'.repeat(100));
  });

  it('does not ask the songs and artists modes about symbols, emoji, a lone jamo or a lone letter', async () => {
    const { api, fetchMock } = client(() => json({ songs: [], artists: [] }));
    for (const q of ['!!!', '😀', 'ㅂ', 'a', '   ']) {
      for (const mode of ['songs', 'artists'] as const) expect(await api.search(q, mode, signal())).toEqual({ songs: [], artists: [] });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    await api.search('!!!', 'local', signal());
    await api.search('밤', 'songs', signal());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks for artists of the chosen genres, and for the songs of one artist', async () => {
    const { api, fetchMock } = client((url) => json(url.includes('/songs') ? [] : { artists: [{ id: ID, name: 'IU', genres: ['kpop'] }] }));
    expect((await api.artists({ jazz: 2, kpop: 1 }, signal())).artists[0]!.name).toBe('IU');
    expect(decodeURIComponent(String(fetchMock.mock.calls[0]![0]))).toBe('/api/artists?genres=jazz:2,kpop:1&limit=120');
    await api.artists({}, signal());
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/artists?limit=120');
    expect(await api.artistSongs(ID, signal())).toEqual([]);
    expect(fetchMock.mock.calls[2]![0]).toBe(`/api/artists/${ID}/songs`);
  });

  it('posts the pool request as JSON and returns the checked answer', async () => {
    const { api, fetchMock } = client(() => json(pool));
    expect(await api.pool(request, signal())).toEqual(pool);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/pool');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
  });

  it('warm sends the artists, ignores every failure and never throws', async () => {
    const { api, fetchMock } = client(() => new Response(null, { status: 202 }));
    api.warm([ID]);
    api.warm([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: JSON.stringify({ artists: [ID] }) });
    const failing = createApiClient((() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch);
    expect(() => failing.warm([ID])).not.toThrow();
    await Promise.resolve();
  });
});

describe('errors', () => {
  it('a network failure is offline, with a Korean message', async () => {
    const api = createApiClient((() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch);
    await expect(api.pool(request, signal())).rejects.toMatchObject({ code: 'offline', message: MESSAGES.offline });
    expect(MESSAGES.offline).toMatch(/서버/);
  });

  it('uses the code and message the server sends', async () => {
    const { api } = client(() => json({ error: { code: 'no_songs', message: '지금은 노래를 불러올 수 없어요.' } }, 503));
    await expect(api.pool(request, signal())).rejects.toMatchObject({ code: 'no_songs', message: '지금은 노래를 불러올 수 없어요.' });
  });

  it('a 5xx without an error body, or with HTML, says the server has a problem', async () => {
    for (const answer of [() => new Response('<html>Bad gateway</html>', { status: 502 }), () => new Response('', { status: 500 }), () => json({ oops: 1 }, 500)]) {
      await expect(client(answer).api.pool(request, signal())).rejects.toMatchObject({ code: 'server', message: MESSAGES.server });
    }
  });

  it('other failures: a bad request, and an answer that is not JSON', async () => {
    await expect(client(() => json({ nope: true }, 400)).api.search('a', 'local', signal())).rejects.toMatchObject({ code: 'request' });
    await expect(client(() => new Response('<html>hi</html>', { status: 200 })).api.search('a', 'local', signal())).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('a malformed answer is an error, not a crash', async () => {
    const wrong: [string, unknown][] = [
      ['search', { songs: [{ id: 1 }], artists: [] }], ['search', { songs: [] }], ['search', null], ['search', []],
    ];
    for (const [, body] of wrong) {
      await expect(client(() => json(body)).api.search('ab', 'songs', signal())).rejects.toMatchObject({ code: 'bad_response' });
    }
    await expect(client(() => json({ artists: [{ id: ID, name: 'x' }] })).api.artists({}, signal())).rejects.toMatchObject({ code: 'bad_response' });
    await expect(client(() => json({ not: 'a list' })).api.artistSongs(ID, signal())).rejects.toMatchObject({ code: 'bad_response' });
    const broken: Partial<Record<keyof PoolResponse, unknown>>[] = [
      { songs: 'x' }, { songs: [{ ...song, region: 'JP' }] }, { songs: [{ ...song, artists: [] }] }, { songs: [{ ...song, tags: [{ name: 1 }] }] },
      { edges: [{ source: 'a' }] }, { listenCounts: { a: 'many' } }, { listenCounts: null }, { missing: [1] }, { pendingArtists: 'x' }, { degraded: 'no' },
    ];
    for (const part of broken) {
      await expect(client(() => json({ ...pool, ...part })).api.pool(request, signal())).rejects.toMatchObject({ code: 'bad_response' });
    }
  });

  it('turns anything into an ApiError for the screen', () => {
    expect(toApiError({ code: 'x', message: 'm' })).toEqual({ code: 'x', message: 'm' });
    expect(toApiError(new TypeError('boom'))).toMatchObject({ code: 'unknown', message: MESSAGES.server });
    expect(toApiError(undefined)).toMatchObject({ code: 'unknown' });
    expect(isAbort(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbort({ code: 'offline' })).toBe(false);
  });
});

describe('cancelling and waiting', () => {
  it('a signal that is already aborted sends nothing', async () => {
    const { api, fetchMock } = client(() => json(pool));
    const controller = new AbortController();
    controller.abort();
    const error = await api.pool(request, controller.signal).catch((e: unknown) => e);
    expect(isAbort(error)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborting the caller signal rejects with an AbortError and cancels the fetch', async () => {
    let seen: AbortSignal | null | undefined;
    const api = createApiClient(((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      seen = init.signal;
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as unknown as typeof fetch);
    const controller = new AbortController();
    const pending = api.pool(request, controller.signal).catch((e: unknown) => e);
    controller.abort();
    const error = await pending;
    expect(isAbort(error)).toBe(true);
    expect(seen!.aborted).toBe(true);
  });

  it('gives up after 20 seconds with a timeout error, even without the caller aborting', async () => {
    vi.useFakeTimers();
    const api = createApiClient(((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as unknown as typeof fetch);
    const pending = api.pool(request, signal()).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(19_999);
    let done = false;
    void pending.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ code: 'timeout', message: MESSAGES.timeout });
  });

  it('the timer does not outlive a finished call', async () => {
    vi.useFakeTimers();
    const { api } = client(() => json(pool));
    await api.pool(request, signal());
    expect(vi.getTimerCount()).toBe(0);
  });
});
