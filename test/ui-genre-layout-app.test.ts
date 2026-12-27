// @vitest-environment jsdom
/** The app gives the genres of its pool to the layout, for both formulas, whether or not the genre areas are switched on. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import { createRecommender, mainGenres } from '../src/core';
import type { Dataset } from '../src/core/types';
import * as select from '../src/ui/select';
import data from './fixtures/songs.json';
import { byText, fakeApi, startSignedUp } from './ui-stub';

vi.mock('../src/ui/select', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/ui/select')>();
  return { ...real, buildScene: vi.fn(real.buildScene) };
});

const dataset = data as unknown as Dataset;
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('passes the main genres of the pool', async () => {
  const api = fakeApi();
  api.handlers.pool = (): PoolResponse => ({ songs: dataset.nodes, edges: dataset.edges, listenCounts: {}, missing: [], pendingArtists: [], degraded: false });
  await startSignedUp([dataset.nodes[3]!.id], true, api);
  const genres = mainGenres(createRecommender(dataset).songs);
  expect(genres.size).toBeGreaterThan(50);
  expect(vi.mocked(select.buildScene).mock.lastCall![3]).toEqual(genres);
  byText('장르 영역').click();
  byText('옛 공식과 비교').click();
  byText('옛 공식').click();
  expect(vi.mocked(select.buildScene).mock.lastCall![3]).toEqual(genres);
});
