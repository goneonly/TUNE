// @vitest-environment jsdom
/** Several songs pressed in a row: one state (settled listens + waiting presses), one request, one answer for all of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolRequest, SongBrief } from '../src/api/types';
import { PRESS_QUIET_MS, TEXTS, WORKING_DELAY_MS, WORKING_LONG_MS } from '../src/ui/app';
import { STORAGE_KEY } from '../src/ui/storage';
import { control } from './ui-recommender';
import { $, all, byText, card, fakeApi, type FakeApi, flush, IDS, lastRecommender, offline, poolFor, press, S, save, songId, start, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const QUIET = PRESS_QUIET_MS;
const NEW = songId(50);
const NEWER = songId(51);
const brief = (id: string, title: string): SongBrief => ({ id, title, artist: '새 가수' });

const pending = () => all('.card[data-pending]').map((c) => c.dataset.key).sort();
const heard = () => all('.card[data-heard]').map((c) => c.dataset.key).sort();
const latest = () => all('.card[data-latest]').map((c) => c.dataset.key);
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const problem = () => $('.notice.problem');
const asked = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as PoolRequest).history);
const isBusy = () => $('.recommendations > .recs').hasAttribute('aria-busy');
const basis = () => vi.mocked(lastRecommender().recommend).mock.lastCall![1];
const menu = (item: string) => { $('.avatar').click(); byText(item).click(); if (item === '기록 지우기') byText(item)?.click(); };
const otherTab = (state: Parameters<typeof save>[0] | null) => {
  if (state) save(state);
  else localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
};
const removed = () => (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { feedback: { removed: string[] } }).feedback.removed;
const pick = async (id: string, title: string, api: FakeApi) => {
  api.catalog.set(id, brief(id, title));
  api.handlers.search = () => ({ songs: [brief(id, title)], artists: [] });
  const input = $<HTMLInputElement>('.search-input');
  input.value = title;
  input.dispatchEvent(new Event('input'));
  await wait(100);
  $('.search-heard').click();
};
/** Nothing is left behind: no marks, no busy list, no message, and no request or timer that comes later. */
const expectRest = async (api: FakeApi) => {
  expect(pending()).toEqual([]);
  expect(isBusy()).toBe(false);
  expect($('.working').hidden).toBe(true);
  expect(api.open('pool')).toHaveLength(0);
  const count = api.of('pool').length;
  await wait(20_000);
  expect(api.of('pool')).toHaveLength(count);
  expect($('.working').hidden).toBe(true);
};
const held = async (history: string[] = []) => {
  const api = await startSignedUp(history);
  api.hold.add('pool');
  return api;
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  control.fail = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('pressing several songs', () => {
  it('marks and saves every one at once, and asks once for all of them after the quiet time', async () => {
    const api = await held();
    for (const id of [S.s07, S.s08, S.s09]) press(card(id));
    expect(stored().history).toEqual([S.s07, S.s08, S.s09]);
    expect(pending()).toEqual([S.s07, S.s08, S.s09]);
    expect($('.count b').textContent).toBe('3');
    expect(isBusy()).toBe(true);
    await wait(QUIET - 1);
    expect(asked(api)).toEqual([[]]);
    await wait(1);
    expect(asked(api)).toEqual([[], [S.s07, S.s08, S.s09]]);
    const before = lastRecommender();
    api.open('pool')[0]!.resolve();
    await flush();
    expect(lastRecommender()).not.toBe(before);
    expect(lastRecommender().recommend).toHaveBeenCalledTimes(1);
    expect(basis()).toEqual([S.s07, S.s08, S.s09]);
    expect(heard()).toEqual([S.s07, S.s08, S.s09]);
    expect(latest()).toEqual([S.s09]);
    await expectRest(api);
  });

  it('names the state for screen readers, on the song and in the announcement', async () => {
    const api = await held();
    press(card(S.s07));
    press(card(S.s08));
    for (const id of [S.s07, S.s08]) {
      expect(card(id).getAttribute('aria-label')).toContain('들은 곡으로 기록했고 주변의 노래를 찾는 중');
      expect(card(id).getAttribute('aria-label')).not.toContain('아직 듣지 않은 곡');
      expect(card(id).getAttribute('aria-label')).not.toContain('누르면');
    }
    expect($('#app > .sr-only').textContent).toContain('곡 s08');
    expect($('#app > .sr-only').textContent).toContain(TEXTS.recordedMore(2));
    await wait(QUIET);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(card(S.s07).getAttribute('aria-label')).toContain('전에 들은 곡');
    expect(card(S.s08).getAttribute('aria-label')).toContain('방금 들은 곡');
  });

  it('the message covers all of them, and is long only when one search takes long', async () => {
    const api = await held();
    press(card(S.s07));
    press(card(S.s08));
    press(card(S.s09));
    await wait(QUIET + WORKING_DELAY_MS);
    expect($('.working').textContent).toBe("'곡 s09' 외 2곡 주변의 노래를 찾고 있어요");
    await wait(WORKING_LONG_MS - WORKING_DELAY_MS);
    expect($('.working').textContent).toBe(TEXTS.workingLong);
    press(card(S.s10));
    expect($('.working').textContent).toBe("'곡 s10' 외 3곡 주변의 노래를 찾고 있어요");
    await wait(QUIET);
    api.open('pool')[0]!.resolve();
    await flush();
    await expectRest(api);
  });

  it('a press during a request cancels it at once and starts the quiet time again', async () => {
    const api = await held();
    api.ignoreAbort = true;
    press(card(S.s07));
    await wait(QUIET);
    const first = api.open('pool')[0]!;
    press(card(S.s08));
    expect(first.signal.aborted).toBe(true);
    // The late answer comes in the quiet time: it belongs to nothing any more.
    first.resolve();
    await flush();
    expect(basis()).toEqual([]);
    expect(pending()).toEqual([S.s07, S.s08]);
    await wait(QUIET);
    expect(asked(api)).toEqual([[], [S.s07], [S.s07, S.s08]]);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(basis()).toEqual([S.s07, S.s08]);
    await expectRest(api);
  });

  it('a song that is waiting already is not recorded twice and restarts nothing', async () => {
    const api = await held();
    press(card(S.s07));
    press(card(S.s08));
    await wait(QUIET - 100);
    press(card(S.s07));
    press(card(S.s08));
    await wait(100);
    expect(asked(api)).toEqual([[], [S.s07, S.s08]]);
    press(card(S.s07));
    expect(api.open('pool')).toHaveLength(1);
    expect(stored().history).toEqual([S.s07, S.s08]);
    api.open('pool')[0]!.resolve();
    await flush();
    // Settled: s07 is an earlier listen now and can be listened to again, on its page.
    press(card(S.s07));
    expect(stored().history).toEqual([S.s07, S.s08]);
    byText('들었어요').click();
    expect(stored().history).toEqual([S.s07, S.s08, S.s07]);
  });

  it('also while the graph moves, from the search, and from the details', async () => {
    const api = fakeApi();
    await startSignedUp([], false, api);
    press(card(S.s07));
    await wait(QUIET + 200); // the graph moves now
    press(card(S.s08));
    await pick(NEW, '새 노래', api);
    press(card(S.s03));
    expect($('.details').hidden).toBe(false);
    byText('이 곡 들었어요').click();
    expect(stored().history).toEqual([S.s07, S.s08, NEW, S.s03]);
    // Still red, so it still opens; recording it again does nothing.
    press(card(S.s03));
    byText('이 곡 들었어요').click();
    expect(stored().history).toEqual([S.s07, S.s08, NEW, S.s03]);
    await wait(QUIET);
    expect(asked(api).at(-1)).toEqual([S.s07, S.s08, NEW, S.s03]);
    expect(basis()).toEqual([S.s07, S.s08, NEW, S.s03]);
    await wait(5000);
    await expectRest(api);
  });

  it('a mouse can press the next song close by, but a double click still counts once', async () => {
    await held();
    const at = (id: string, x: number) => {
      for (const type of ['pointerdown', 'pointerup']) {
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 });
        Object.defineProperty(e, 'pointerType', { value: 'mouse' });
        card(id).dispatchEvent(e);
      }
    };
    at(S.s07, 100);
    at(S.s08, 103);
    at(S.s09, 118);
    expect(stored().history).toEqual([S.s07, S.s09]);
  });
});

describe('when songs fail', () => {
  it('takes back exactly the missing ones and says which', async () => {
    const api = await held([S.s05]);
    for (const id of [S.s07, S.s08, S.s09, S.s10]) press(card(id));
    await wait(QUIET);
    const call = api.open('pool')[0]!;
    call.resolve({ ...poolFor(call.args[0] as PoolRequest), missing: [S.s08, S.s10] });
    await flush();
    expect(stored().history).toEqual([S.s05, S.s07, S.s09]);
    expect(basis()).toEqual([S.s05, S.s07, S.s09]);
    expect(problem().textContent).toContain("노래 2곡은 기록하지 않았어요: '곡 s08', '곡 s10'.");
    expect(byText('다시 시도')).toBeUndefined();
    await expectRest(api);
  });

  it('gives a full history its oldest listen back', async () => {
    const full = Array.from({ length: 100 }, (_, i) => IDS[i % 2]!);
    const api = await held(full);
    press(card(S.s07));
    press(card(S.s08));
    expect(stored().history).toHaveLength(100);
    await wait(QUIET);
    const call = api.open('pool')[0]!;
    call.resolve({ ...poolFor(call.args[0] as PoolRequest), missing: [S.s07, S.s08] });
    await flush();
    expect(stored().history).toEqual(full);
  });

  it.each(['beforeunload', 'pagehide'])('a reload (%s) breaks off the request: nothing is taken back', async (type) => {
    const api = await held();
    await pick(NEW, '새 노래', api);
    await wait(QUIET);
    expect(stored().history).toEqual([NEW]);
    window.dispatchEvent(new Event(type));
    api.open('pool').at(-1)!.reject(offline);
    await wait(0);
    expect(stored().history).toEqual([NEW]);
    expect(problem().hidden).toBe(true);
    // The page stayed after all: it asks again, and now a failure counts.
    const count = api.of('pool').length;
    await wait(3000);
    expect(api.of('pool')).toHaveLength(count + 1);
    api.open('pool').at(-1)!.reject(offline);
    await wait(0);
    expect(stored().history).toEqual([]);
  });

  it('a total failure keeps those in the pool, and the retry asks for all of them', async () => {
    const api = await held();
    press(card(S.s07));
    await pick(NEW, '새 노래', api);
    await pick(NEWER, '더 새 노래', api);
    press(card(S.s08));
    await wait(QUIET);
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect(stored().history).toEqual([S.s07, S.s08]);
    expect(basis()).toEqual([S.s07, S.s08]);
    expect(problem().textContent).toContain(TEXTS.songsFailed(['새 노래', '더 새 노래'], 2));
    await expectRest(api);
    byText('다시 시도').click();
    // At once: no quiet time after the retry button.
    expect(asked(api).at(-1)).toEqual([S.s07, S.s08, NEW, NEWER]);
    expect(stored().history).toEqual([S.s07, S.s08, NEW, NEWER]);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(basis()).toEqual([S.s07, S.s08, NEW, NEWER]);
    expect(problem().hidden).toBe(true);
    await expectRest(api);
  });

  it('a removed song that could not be recorded stays removed', async () => {
    const api = await held();
    $(`.rec-row[data-id="${S.s02}"]`).closest('li')!.querySelector<HTMLElement>('[data-tool="remove"], .rec-tools > button:last-child')!.click();
    expect(removed()).toEqual([S.s02]);
    press(card(S.s02));
    press(card(S.s07));
    expect(removed()).toEqual([]);
    await wait(QUIET);
    const call = api.open('pool')[0]!;
    call.resolve({ ...poolFor(call.args[0] as PoolRequest), missing: [S.s02] });
    await flush();
    expect(stored().history).toEqual([S.s07]);
    expect(removed()).toEqual([S.s02]);
    expect(rows()).not.toContain(S.s02);
  });
});

describe('everything else meanwhile', () => {
  it('sliders, adjustments and the formula calculate with the settled listens and leave the wait alone', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    press(card(S.s08));
    const slider = $<HTMLInputElement>('#setting-lambda');
    slider.value = '0.4';
    slider.dispatchEvent(new Event('input'));
    expect(basis()).toEqual([S.s05]);
    byText('옛 공식과 비교').click();
    byText('옛 공식').click();
    expect(pending()).toEqual([S.s07, S.s08]);
    await wait(QUIET);
    expect(asked(api)).toEqual([[S.s05], [S.s05, S.s07, S.s08]]);
    byText('비교 닫기')?.click();
    expect(pending()).toEqual([S.s07, S.s08]);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(basis()).toEqual([S.s05, S.s07, S.s08]);
    await expectRest(api);
  });

  it.each([['the quiet time', QUIET - 1], ['the request', QUIET]])('clearing during %s, and its undo, lose and duplicate nothing', async (_, ms) => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(ms);
    menu('기록 지우기');
    expect(stored().history).toEqual([]);
    expect(pending()).toEqual([]);
    expect(asked(api).at(-1)).toEqual([]);
    api.open('pool')[0]!.resolve();
    await flush();
    press(card(S.s09));
    await wait(QUIET);
    api.open('pool')[0]!.resolve();
    await flush();
    press(card(S.s10));
    // The newest first: s10, s09, then the clearing.
    byText('되돌리기').click();
    expect(stored().history).toEqual([S.s09]);
    byText('되돌리기').click();
    expect(stored().history).toEqual([]);
    byText('되돌리기').click();
    expect(stored().history).toEqual([S.s05, S.s07]);
    // s07 was never answered for, so it is checked now.
    const call = api.open('pool')[0]!;
    expect((call.args[0] as PoolRequest).history).toEqual([S.s05, S.s07]);
    call.resolve({ ...poolFor(call.args[0] as PoolRequest), missing: [S.s07] });
    await flush();
    expect(stored().history).toEqual([S.s05]);
    await expectRest(api);
  });

  it('another tab that adds a listen, clears, or takes one back', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    press(card(S.s08));
    otherTab({ history: [S.s05, S.s07, S.s08, S.s09] });
    expect(asked(api).at(-1)).toEqual([S.s05, S.s07, S.s08, S.s09]);
    expect(pending()).toEqual([S.s07, S.s08, S.s09]);
    otherTab({ history: [S.s05, S.s08, S.s09] });
    expect(pending()).toEqual([S.s08, S.s09]);
    const call = api.open('pool')[0]!;
    call.resolve({ ...poolFor(call.args[0] as PoolRequest), missing: [S.s08] });
    await flush();
    expect(stored().history).toEqual([S.s05, S.s09]);
    await expectRest(api);
    press(card(S.s10));
    otherTab({ history: [] });
    expect(pending()).toEqual([]);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(basis()).toEqual([]);
    await expectRest(api);
  });

  it('another tab that only moves a slider does not disturb the wait', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    otherTab({ history: [S.s05, S.s07], settings: { alpha: 0.4, d: 1, lambda: 0.5 } });
    expect(pending()).toEqual([S.s07]);
    expect(basis()).toEqual([S.s05]);
    await wait(QUIET);
    expect(asked(api)).toEqual([[S.s05], [S.s05, S.s07]]);
    api.open('pool')[0]!.resolve();
    await flush();
    await expectRest(api);
  });

  it.each([['the quiet time', 0], ['the request', QUIET]])('deleting the profile during %s, here or in another tab, stops everything', async (_, ms) => {
    for (const elsewhere of [true, false]) {
      const api = await held();
      press(card(S.s07));
      press(card(S.s08));
      await wait(ms);
      const count = api.of('pool').length;
      if (elsewhere) otherTab(null);
      else {
        menu('프로필 삭제');
        all('dialog[open] button').find((b) => b.textContent!.includes('삭제'))!.click();
      }
      await wait(20_000);
      expect(api.of('pool')).toHaveLength(count);
      expect(api.open('pool')).toHaveLength(0);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(pending()).toEqual([]);
      expect($('.signup')).not.toBeNull();
    }
  });

  it('leaving 취향 다시 고르기 without saving lets the waiting songs arrive', async () => {
    const api = await held();
    press(card(S.s07));
    menu('취향 다시 고르기');
    byText('취소').click();
    await flush();
    expect(asked(api).at(-1)).toEqual([S.s07]);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(basis()).toEqual([S.s07]);
    await expectRest(api);
  });

  it('saving a new taste takes the waiting songs along, also when another tab changes something meanwhile', async () => {
    const api = await held();
    press(card(S.s07));
    menu('취향 다시 고르기');
    for (let i = 0; i < 6 && !byText('취향 저장'); i++) $('.signup .primary').click();
    byText('취향 저장').click();
    await flush();
    expect(asked(api).at(-1)).toEqual([S.s07]);
    otherTab({ history: [S.s07, S.s08] });
    await flush();
    const open = api.open('pool');
    expect(open).toHaveLength(1);
    expect((open[0]!.args[0] as PoolRequest).history).toEqual([S.s07, S.s08]);
    open[0]!.resolve({ ...poolFor(open[0]!.args[0] as PoolRequest), missing: [S.s07] });
    await wait(1000);
    expect($('.signup')).toBeNull();
    expect(stored().history).toEqual([S.s08]);
    expect(basis()).toEqual([S.s08]);
    expect(problem().textContent).toContain('곡 s07');
    await expectRest(api);
  });

  it('a page closed in the quiet time has saved everything', async () => {
    await held();
    press(card(S.s07));
    press(card(S.s08));
    const api = await start();
    expect(asked(api)).toEqual([[S.s07, S.s08]]);
    expect(heard()).toEqual([S.s07, S.s08]);
  });

  it('a change from another tab while the first pool is loading does not leave the start screen behind', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    save({ history: [S.s05] });
    await start(true, api, false);
    otherTab({ history: [S.s05, S.s06] });
    await flush();
    expect(api.open('pool')).toHaveLength(1);
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.app').hidden).toBe(false);
    expect($('.startup').hidden).toBe(true);
    expect(basis()).toEqual([S.s05, S.s06]);
  });

  it('any order of events ends at rest, with what is saved being what is shown', async () => {
    // A small random walk with fixed seeds: the state is checked after every step and at the end.
    for (let seed = 1; seed <= 40; seed++) {
      localStorage.clear();
      let x = seed * 7919;
      const next = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const api = await held([S.s05]);
      api.ignoreAbort = seed % 2 === 0;
      const old: ReturnType<FakeApi['open']> = [];
      for (let i = 0; i < 25; i++) {
        const now = api.open('pool').filter((c) => !c.signal.aborted);
        old.push(...api.open('pool').filter((c) => c.signal.aborted));
        const kind = next(10);
        if (kind < 5) press(card(IDS[5 + next(9)]!) ?? document.body);
        else if (kind === 5) await wait(next(700));
        else if (kind === 6 && now[0]) {
          const request = now[0].args[0] as PoolRequest;
          if (next(3) === 0) now[0].reject(offline);
          else now[0].resolve({ ...poolFor(request), missing: next(2) ? request.history.slice(-1) : [] });
        } else if (kind === 7) old.pop()?.resolve();
        else if (kind === 8) (byText('되돌리기') ?? byText('다시 시도'))?.click();
        else if (kind === 9 && next(3) === 0) menu('기록 지우기');
        await flush();
        expect(api.open('pool').filter((c) => !c.signal.aborted).length).toBeLessThanOrEqual(1);
        if (pending().length) expect(isBusy()).toBe(true);
        const { history } = stored();
        expect(history.filter((id, k) => id === history[k - 1])).toEqual([]);
        expect(history.slice(0, basis().length)).toEqual(basis());
      }
      await wait(QUIET);
      api.open('pool').forEach((c) => c.resolve());
      await flush();
      expect(basis()).toEqual(stored().history);
      await expectRest(api);
    }
  }, 60_000);
});
