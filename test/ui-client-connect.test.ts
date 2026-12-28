import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';

const ID = '00000000-0000-4000-8000-000000000001';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const good = { listens: [{ id: ID, at: 1_700_000_000_000 }], songs: [{ id: ID, title: 'T', artist: 'A' }], found: 1, missed: 0, scanned: 1, degraded: false };

function client(answer: (url: string, init: RequestInit) => Response | Promise<Response>, timeout?: number) {
  const fetchMock = vi.fn((url: string | URL | Request, init?: RequestInit) => Promise.resolve(answer(String(url), init ?? {})));
  return { api: createApiClient(fetchMock as unknown as typeof fetch, timeout), fetchMock };
}
const signal = () => new AbortController().signal;
const request = { platform: 'listenbrainz' as const, user: 'test-listener' };

afterEach(() => vi.useRealTimers());

describe('importListens', () => {
  it("posts the user to the platform's import address", async () => {
    const { api, fetchMock } = client(() => json(good));
    expect(await api.importListens!(request, signal())).toEqual(good);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/connect/listenbrainz/import');
    expect(init!.method).toBe('POST');
    expect(JSON.parse(String(init!.body))).toEqual({ user: 'test-listener' });
  });

  it('checks the shape of the answer', async () => {
    for (const bad of [
      { ...good, listens: [{ id: 'not-an-id', at: 5 }] },
      { ...good, found: -1 },
      { ...good, degraded: undefined },
      { ...good, listens: [{ id: ID, at: 0 }] },
      { ...good, songs: [{ id: ID }] },
    ]) {
      const { api } = client(() => json(bad));
      await expect(api.importListens!(request, signal())).rejects.toMatchObject({ code: 'bad_response' });
    }
  });

  it("passes the server's error on", async () => {
    const { api } = client(() => json({ error: { code: 'user_not_found', message: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.' } }, 404));
    await expect(api.importListens!(request, signal())).rejects.toMatchObject({ code: 'user_not_found', message: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.' });
  });

  it('waits twice the usual time', async () => {
    vi.useFakeTimers();
    const { api } = client((_url, init) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }), 100);
    let outcome: unknown = 'waiting';
    api.importListens!(request, signal()).catch((error) => { outcome = error; });
    await vi.advanceTimersByTimeAsync(150);
    expect(outcome).toBe('waiting');
    await vi.advanceTimersByTimeAsync(100);
    expect(outcome).toMatchObject({ code: 'timeout' });
  });
});

describe('matchTracks', () => {
  const tracks = [{ title: 'T', artist: 'A' }, { title: 'U', artist: 'B', mbid: ID }];
  const answer = { ids: [ID, null], songs: [{ id: ID, title: 'T', artist: 'A' }], degraded: false };

  it('sends the names and nothing else', async () => {
    const { api, fetchMock } = client(() => json(answer));
    const extra = { tracks: tracks.map((track) => ({ ...track, at: 5, ip: '203.0.113.9' })), file: 'x.zip' };
    expect(await api.matchTracks!(extra, signal())).toEqual(answer);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect([url, init!.method]).toEqual(['/api/connect/file/match', 'POST']);
    expect(JSON.parse(String(init!.body))).toEqual({ tracks });
  });

  it('checks the shape of the answer', async () => {
    for (const bad of [{ ...answer, ids: [ID] }, { ...answer, ids: ['x', null] }, { ...answer, songs: null }, { ...answer, degraded: 1 }]) {
      const { api } = client(() => json(bad));
      await expect(api.matchTracks!({ tracks }, signal())).rejects.toMatchObject({ code: 'bad_response' });
    }
  });
});
