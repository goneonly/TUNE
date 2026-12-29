// @vitest-environment jsdom
/** The recap while ListenBrainz is connected: only what the platform reports, for a period, with progress, failures and deletion. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, readPlatformRecap } from '../src/api/client';
import type { PlatformRecap, RecapAnswer, RecapPeriod, RecapRequest } from '../src/api/types';
import { CONNECT_TEXTS } from '../src/ui/connect';
import { PLATFORM_RECAP_TEXTS as T, RECAP_TEXTS } from '../src/ui/recap';
import { isFresh, readRecaps, RECAP_FRESH_MS, RECAP_KEEP_MS, RECAP_KEY, writeRecap } from '../src/ui/recap-store';
import { STORAGE_KEY } from '../src/ui/storage';
import { $, abortError, all, byText, fakeApi, type FakeApi, flush, offline, PROFILE, S, start } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const NOW = Date.UTC(2026, 11, 26, 13);
const row = (label: string, count: number, share: number, sub: string | null = null) => ({ key: label, label, sub, count, share });
const recapOf = (period: RecapPeriod, extra: Partial<PlatformRecap> = {}): PlatformRecap => ({
  period, source: 'stats', songs: 2, capped: false, genreShare: 0.87, eraShare: 0.5, updatedAt: Date.UTC(2026, 11, 25, 5), degraded: false,
  recap: {
    total: 1234, counted: 1234, artists: [row(`${period} 가수`, 1234, 1)], songs: [row('없는 노래', 1000, 0.81, '누군가'), row('둘째', 234, 0.19, '누군가')],
    genres: [row('재즈', 9.5, 1)], eras: [row('90년대', 6, 1)], albums: [],
  },
  ...extra,
});
const account = { platform: 'listenbrainz' as const, user: 'listener' };
const LINK = { ...account, listens: [{ id: S.s03, at: 1_700_000_000_000 }], importedAt: 1_700_000_000_000, found: 1, missed: 0, scanned: 1, degraded: false };
const source = () => localStorage;

interface Ask { request: RecapRequest; signal: AbortSignal; answer: (a: RecapAnswer) => void; fail: (e: unknown) => void }
function withRecap(api: FakeApi = fakeApi()) {
  const asks: Ask[] = [];
  api.platformRecap = (request, signal) => new Promise((resolve, reject) => {
    asks.push({ request, signal, answer: resolve, fail: reject });
    signal.addEventListener('abort', () => reject(abortError()));
  });
  return { api, asks };
}
async function begin({ link = LINK as object | null, history = [S.s07] } = {}) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history, settings: {}, ...(link ? { link } : {}) }));
  const { api, asks } = withRecap();
  api.importListens = () => new Promise(() => {});
  await start(true, api);
  return { api, asks };
}
const menu = async (item: string) => {
  $('.avatar').click();
  byText(item).click();
  if (item === '기록 지우기') byText(item).click();
  await flush();
};
const lead = () => $('#recap-lead').textContent;
const state = () => ($('.rc-state').hidden ? null : $('.rc-state').textContent);
const spoken = () => all('.rc-list > li .sr-only').map((s) => s.textContent);
const period = (name: string) => all('.rc-periods button').find((b) => b.textContent === name)!;
const done = (recap: PlatformRecap): RecapAnswer => ({ done: true, recap });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the recap without a platform', () => {
  it('is the same as before: this app\'s listens, no periods, no request', async () => {
    const { asks } = await begin({ link: null });
    await menu(RECAP_TEXTS.menu);
    expect(lead()).toBe(RECAP_TEXTS.lead(1));
    expect($('.rc-periods').hidden).toBe(true);
    expect($('.rc-source').hidden).toBe(true);
    expect(asks).toHaveLength(0);
  });
});

describe('the recap of a connected platform', () => {
  it('asks for this year when it opens, shows the progress, and then only what the platform reported, with its name', async () => {
    const { asks } = await begin();
    expect(asks).toHaveLength(0);
    await menu(RECAP_TEXTS.menu);
    expect(asks.map((a) => a.request)).toEqual([{ platform: 'listenbrainz', user: 'listener', period: 'year' }]);
    expect(all('.rc-periods button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['이번 달', 'false'], ['올해', 'true'], ['전체', 'false']]);
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록으로 만들어요. 이 앱에서 누른 노래는 넣지 않아요.');
    expect(state()).toBe('ListenBrainz에서 통계를 받고 있어요.');
    expect(spoken()).toEqual([]);
    asks[0]!.answer({ done: false, step: 'listens', counted: 3000 });
    await flush();
    expect(state()).toBe('ListenBrainz의 들은 기록을 세고 있어요. 지금까지 3,000번.');
    expect(asks).toHaveLength(2);
    asks[1]!.answer({ done: false, step: 'songs', counted: 3100 });
    await flush();
    expect(state()).toBe('노래의 장르와 발매 연도를 찾고 있어요.');
    asks[2]!.answer(done(recapOf('year')));
    await flush();
    expect(state()).toBeNull();
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록(올해) 1,234번을 셌어요. 이 앱에서 누른 노래는 넣지 않았어요.');
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    expect($('.rc-source').textContent).toContain('ListenBrainz가 2026년 12월 25일에 계산한 통계예요.');
    all('.rc-switch button').find((b) => b.textContent === '노래')!.click();
    expect(spoken()[0]).toBe('1위 없는 노래, 누군가 1,000번');
    all('.rc-switch button').find((b) => b.textContent === '장르')!.click();
    expect($('.rc-note').textContent).toBe('한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 아는 것은 들은 기록의 87%예요. 나머지는 뺐어요.');
    all('.rc-switch button').find((b) => b.textContent === '시대')!.click();
    expect($('.rc-note').textContent).toBe('발매 연도로 나눴어요. 연도를 아는 것은 들은 기록의 50%예요. 나머지는 뺐어요.');
    expect(T.eraShare(1)).toBe('발매 연도로 나눴어요.');
  });

  it('says honestly when not everything was counted', () => {
    const { recap } = recapOf('all');
    expect(T.source('ListenBrainz', recapOf('all', { capped: true, songs: 1000 }))).toContain('가장 많이 들은 1,000곡까지만 셌어요.');
    expect(T.source('ListenBrainz', recapOf('all', { source: 'listens', capped: true, updatedAt: null, recap: { ...recap, counted: 10_000 } })))
      .toBe('ListenBrainz의 들은 기록을 하나씩 셌어요. 최근 10,000번까지만 셌어요.');
  });

  it('another period stops the first question; closing the window stops it too', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    period('이번 달').click();
    await flush();
    expect(asks[0]!.signal.aborted).toBe(true);
    expect(asks[1]!.request.period).toBe('month');
    byText(RECAP_TEXTS.close).click();
    expect(asks[1]!.signal.aborted).toBe(true);
    await flush();
    expect(asks).toHaveLength(2);
  });

  it('keeps the answer: opened again it is there without a question until it is old, and 새로 받기 asks at once', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.answer(done(recapOf('year')));
    await flush();
    byText(RECAP_TEXTS.close).click();
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(1);
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    byText(T.again).click();
    await flush();
    expect(asks).toHaveLength(2);
    expect(document.activeElement).toBe(period('올해'));
    // The old one stays while a newer one is on its way.
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    asks[1]!.fail(offline);
    await flush();
    expect(state()).toBe(offline.message);
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    byText(T.retry).click();
    await flush();
    asks[2]!.answer(done(recapOf('year', { source: 'listens', updatedAt: null })));
    await flush();
    expect($('.rc-source').textContent).toContain('들은 기록을 하나씩 셌어요.');
    byText(RECAP_TEXTS.close).click();
    vi.setSystemTime(NOW + RECAP_FRESH_MS);
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(4);
  });

  it('a failure without anything to show says why and offers to try again', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.fail({ code: 'user_not_found', message: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.' });
    await flush();
    expect(state()).toBe('ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.');
    expect(byText(T.retry)).toBeDefined();
    expect(spoken()).toEqual([]);
  });

  it('a period without listens says so', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.answer(done(recapOf('year', { songs: 0, recap: { total: 0, counted: 0, artists: [], songs: [], genres: [], eras: [], albums: [] }, genreShare: 0, eraShare: 0 })));
    await flush();
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록(올해)이 없어요. 다른 기간을 골라 보세요.');
    expect($('.rc-empty').hidden).toBe(true);
  });
});

describe('deleting', () => {
  const loaded = async () => {
    const t = await begin();
    await menu(RECAP_TEXTS.menu);
    t.asks[0]!.answer(done(recapOf('year')));
    await flush();
    byText(RECAP_TEXTS.close).click();
    expect(localStorage.getItem(RECAP_KEY)).not.toBeNull();
    return t;
  };

  it('disconnecting deletes the recap, and the next one is about this app again', async () => {
    await loaded();
    await menu('들은 기록 가져오기');
    byText(CONNECT_TEXTS.disconnect).click();
    byText(CONNECT_TEXTS.confirmYes).click();
    await flush();
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
    byText(CONNECT_TEXTS.close).click();
    await menu(RECAP_TEXTS.menu);
    expect(lead()).toBe(RECAP_TEXTS.lead(1));
  });

  it('clearing the listens deletes it too; the connection stays, so it is asked for again', async () => {
    const { asks } = await loaded();
    await menu('기록 지우기');
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(2);
  });

  it('deleting the profile deletes it', async () => {
    await loaded();
    await menu('프로필 삭제');
    all('dialog[open] button').find((b) => b.textContent === '삭제')!.click();
    await flush();
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
  });
});

describe('what is stored', () => {
  it('belongs to one account, is dropped when it is too old, and nothing broken gets through', () => {
    writeRecap(source, account, { at: NOW, recap: recapOf('year') });
    writeRecap(source, account, { at: NOW, recap: recapOf('month') });
    expect(Object.keys(readRecaps(source, account, NOW))).toEqual(['month', 'year']);
    expect(readRecaps(source, { ...account, user: 'someone else' }, NOW)).toEqual({});
    expect(readRecaps(source, account, NOW + RECAP_KEEP_MS)).toEqual({});
    localStorage.setItem(RECAP_KEY, '{broken');
    expect(readRecaps(source, account, NOW)).toEqual({});
    localStorage.setItem(RECAP_KEY, JSON.stringify({ version: 1, ...account, periods: { year: { at: NOW, recap: { ...recapOf('year'), recap: { total: 1 } } }, all: { at: NOW, recap: recapOf('year') } } }));
    expect(readRecaps(source, account, NOW)).toEqual({});
  });

  it('is fresh for six hours, and never across the start of a month or a year', () => {
    const at = Date.UTC(2026, 11, 31, 22);
    expect(isFresh({ at, recap: recapOf('all') }, at + RECAP_FRESH_MS - 1)).toBe(true);
    expect(isFresh({ at, recap: recapOf('all') }, at + RECAP_FRESH_MS)).toBe(false);
    expect(isFresh({ at, recap: recapOf('year') }, at + 3 * 3_600_000)).toBe(false);
    expect(isFresh({ at, recap: recapOf('month') }, at + 1000)).toBe(true);
  });
});

describe('the client', () => {
  const ask = (body: unknown) => {
    const seen: [string, RequestInit][] = [];
    const client = createApiClient((async (url: string, init: RequestInit) => {
      seen.push([url, init]);
      return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch);
    return { seen, answer: client.platformRecap!({ ...account, period: 'year' }, new AbortController().signal) };
  };
  it('sends the user and the period only, and checks the answer', async () => {
    const { seen, answer } = ask({ done: true, recap: recapOf('year') });
    await expect(answer).resolves.toEqual({ done: true, recap: recapOf('year') });
    expect(seen[0]![0]).toBe('/api/connect/listenbrainz/recap');
    expect(JSON.parse(seen[0]![1].body as string)).toEqual({ user: 'listener', period: 'year' });
    await expect(ask({ done: false, step: 'listens', counted: 3 }).answer).resolves.toEqual({ done: false, step: 'listens', counted: 3 });
    for (const wrong of [{}, { done: true }, { done: false, step: 'x', counted: 1 }, { done: true, recap: { ...recapOf('year'), genreShare: 2 } }]) {
      await expect(ask(wrong).answer).rejects.toMatchObject({ code: 'bad_response' });
    }
    expect(readPlatformRecap(null)).toBeNull();
  });
});
