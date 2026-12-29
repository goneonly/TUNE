// @vitest-environment jsdom
/** What the screen tells the server before a press, and the waiting message on a phone (docs/impl/v3/d-search-wait.md). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import { TEXTS, WORKING_DELAY_MS, WORKING_LONG_MS } from '../src/ui/app';
import { $, card, fakeApi, flush, press, S, songId, startSignedUp, type, wait, type FakeApi } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const NEW = songId(50);
let told: string[];
async function open(history: string[] = []): Promise<FakeApi> {
  const api = fakeApi();
  told = [];
  api.likely = (id) => { told.push(id); };
  api.catalog.set(NEW, { id: NEW, title: '새 노래', artist: '새 가수' });
  api.handlers.search = () => ({ songs: [api.catalog.get(NEW)!], artists: [] });
  return startSignedUp(history, true, api);
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a song that will probably be pressed', () => {
  it('is told once, from the search result to the press', async () => {
    await open();
    type('.search-input', '새 노래');
    await wait(500);
    expect(told).toEqual([NEW]);
    press($('[role="option"]')); // its page
    await flush();
    expect(told).toEqual([NEW]);
  });

  it('is told at the press at the latest, before the quiet time is over', async () => {
    const api = await open();
    const before = api.of('pool').length;
    press(card(S.s07));
    await flush();
    expect(told).toEqual([S.s07]);
    expect(api.of('pool')).toHaveLength(before);
  });

  it('is not one that was listened to', async () => {
    await open([NEW]);
    type('.search-input', '새 노래');
    await wait(500);
    expect(told).toEqual([]);
  });
});

it('sends the id of the song and nothing else, and no broken id', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 202 }));
  const api = createApiClient(fetch as never);
  api.likely!(NEW);
  api.likely!('nonsense');
  await flush();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect([path, init.method, init.body]).toEqual(['/api/likely', 'POST', JSON.stringify({ song: NEW })]);
});

it('shows a short waiting message at the top of the window only while the one above the graph is out of sight', async () => {
  const api = await open();
  let top = -700;
  const box = $('.tree-frame .working, .tree .working, .working');
  // As in a browser: what is hidden has no place.
  box.getBoundingClientRect = () => (box.hidden ? { top: 0, bottom: 0, height: 0, width: 0, left: 0, right: 0, x: 0, y: 0, toJSON: () => null }
    : { top, bottom: top + 30, height: 30, width: 200, left: 0, right: 200, x: 0, y: top, toJSON: () => null });
  const away = $('.working.away');
  api.hold.add('pool');
  press(card(S.s07));
  await wait(500 + WORKING_DELAY_MS - 1);
  expect(away.hidden).toBe(true);
  await wait(1);
  expect([away.hidden, away.textContent]).toEqual([false, TEXTS.workingShort]);
  top = 100;
  window.dispatchEvent(new Event('scroll'));
  expect(away.hidden).toBe(true);
  top = -700;
  window.dispatchEvent(new Event('scroll'));
  await wait(WORKING_LONG_MS);
  expect(away.textContent).toBe(TEXTS.workingLong);
  api.open('pool')[0]!.resolve();
  await wait(100);
  expect(away.hidden).toBe(true);
});
