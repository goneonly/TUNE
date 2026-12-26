// Removed song ids and artist relations in the pool request and answer (live catalog design, Korean non-idol songs).
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import type { PoolResponse } from '../src/api/types';

const ID = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const song = { id: ID, title: 'T', artist: 'A', region: 'KR', releaseDate: null, tagOnly: false, tags: [{ name: 'k-pop', count: 3 }], artists: [{ id: ID, name: 'A' }] };
const pool: PoolResponse = { songs: [song as PoolResponse['songs'][number]], edges: [], listenCounts: { [ID]: 5 }, missing: [], pendingArtists: [], degraded: false };
const request = { taste: { genres: { jazz: 2 as const }, artists: {}, eras: [] }, history: [] };
const signal = () => new AbortController().signal;

function client(answer: () => Response) {
  const fetchMock = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(answer()));
  return { api: createApiClient(fetchMock as unknown as typeof fetch), fetchMock };
}

describe('removed songs and artist relations', () => {
  it('posts removed song ids as given', async () => {
    const { api, fetchMock } = client(() => json(pool));
    await api.pool({ ...request, removed: [ID] }, signal());
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ body: JSON.stringify({ ...request, removed: [ID] }) });
  });

  it('returns the artist relations of the pool', async () => {
    const relations = [{ source: ID, target: ID2, kind: 'member', strength: 1 }];
    const { api } = client(() => json({ ...pool, relations }));
    expect((await api.pool(request, signal())).relations).toEqual(relations);
  });

  it('an answer without relations has no relations key', async () => {
    const { api } = client(() => json(pool));
    expect(await api.pool(request, signal())).not.toHaveProperty('relations');
  });

  it('a malformed relation is a bad answer', async () => {
    for (const relation of [{ source: ID, target: ID2, kind: 'friend', strength: 1 }, { source: ID, target: ID2, kind: 'artist', strength: 2 }]) {
      const { api } = client(() => json({ ...pool, relations: [relation] }));
      await expect(api.pool(request, signal())).rejects.toMatchObject({ code: 'bad_response' });
    }
  });
});
