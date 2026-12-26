// @vitest-environment jsdom
// The whole app with the real calculation, over the sample file as if it were a pool from the server.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import type { Dataset } from '../src/core/types';
import data from './fixtures/songs.json';
import { $, all, card, fakeApi, looks, press, save, settle, start, stored } from './ui-stub';

const dataset = data as unknown as Dataset;
const pool: PoolResponse = {
  songs: dataset.nodes, edges: dataset.edges, listenCounts: Object.fromEntries(dataset.nodes.map((n) => [n.id, 1000])),
  missing: [], pendingArtists: [], degraded: false,
};

beforeEach(() => localStorage.clear());

describe('with the real calculation', () => {
  it('draws the first graph from a pool, listens, and gets new recommendations from the next pool', async () => {
    const api = fakeApi();
    api.handlers.pool = () => pool;
    const kpop = dataset.nodes.find((n) => n.region === 'KR')!;
    save({ profile: { name: '지원', birthYear: null, genres: { kpop: 2 }, artists: { [kpop.artists[0]!.id]: 1 }, artistNames: { [kpop.artists[0]!.id]: kpop.artists[0]!.name }, eras: [] } });
    await start(true, api);
    expect($('.app').hidden).toBe(false);
    expect(looks('rec')).toHaveLength(5);
    expect(all('.card').length).toBeGreaterThan(100);
    const first = all('.recs .rec-row')[0]!.dataset.id!;
    const grey = all('.card[data-look="song"]').find((c) => c.dataset.key !== first)!.dataset.key!;
    press(card(grey));
    await settle();
    expect(stored().history).toEqual([grey]);
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([grey]);
    expect(looks('rec')).toHaveLength(5);
    expect($('.balance b').textContent).not.toBe('100%');
    vi.unstubAllGlobals();
  });
});
