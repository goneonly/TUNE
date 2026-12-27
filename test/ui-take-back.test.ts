// @vitest-environment jsdom
// One listen taken back, a song taken out of the history, and the page of any song (design doc 23).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolRequest } from '../src/api/types';
import { PRESS_QUIET_MS as QUIET, TEXTS } from '../src/ui/app';
import { adopt, idsOf, listenTo, putBack, without, withoutSong, type Listens } from '../src/ui/history';
import { UNDO_MAX_MS, UNDO_MS } from '../src/ui/offers';
import { SONG_TEXTS } from '../src/ui/panel';
import { REWIND_TEXTS } from '../src/ui/rewind';
import { STORAGE_KEY } from '../src/ui/storage';
import {
  $, all, byText, card, flush, lastRecommender, offline, poolFor, press, PROFILE, S, save, songId, start, startSignedUp, stored, wait, type FakeApi,
} from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const notice = () => $('.notice');
const noticeText = () => (notice().hidden ? null : $('.notice span').textContent);
const undo = () => byText(TEXTS.undo);
const live = () => $('#app > .sr-only[aria-live]').textContent ?? '';
const asked = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as PoolRequest).history);
const basis = () => vi.mocked(lastRecommender().recommend).mock.lastCall![1];
const pending = () => all('.card[data-pending]').map((c) => c.dataset.key).sort();
const removed = () => (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { feedback: { removed: string[] } }).feedback.removed;
const removeRow = (id: string) => $(`.rec-row[data-id="${id}"]`).closest('li')!.querySelector<HTMLElement>('[data-tool="remove"]')!.click();
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const count = () => $('.count').textContent;
const link = (ids: string[]) => ({
  platform: 'listenbrainz', user: 'test-listener', listens: ids.map((id, i) => ({ id, at: i + 1 })), importedAt: 99, found: ids.length, missed: 0, scanned: ids.length, degraded: false,
});
const held = async (history: string[] = []) => {
  const api = await startSignedUp(history);
  api.hold.add('pool');
  return api;
};
const answer = async (api: FakeApi, missing: string[] = []) => {
  const call = api.open('pool').find((c) => !c.signal.aborted)!;
  call.resolve({ ...poolFor(call.args[0] as PoolRequest, api.catalog), missing });
  await flush();
};
const said = () => new Promise<string[]>((resolve) => {
  const heard: string[] = [];
  const watcher = new MutationObserver(() => heard.push(live()));
  watcher.observe($('#app > .sr-only[aria-live]'), { childList: true, characterData: true, subtree: true });
  void flush().then(() => { watcher.disconnect(); resolve(heard); });
});

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the listens as single things (history.ts)', () => {
  const [a, b, c] = [S.s01, S.s02, S.s03];
  const settled = (...ids: string[]): Listens => ({ settled: ids.map((id) => listenTo(id)), waiting: [] });
  const ids = ({ settled: s, waiting }: Listens) => idsOf([...s, ...waiting]);

  it('takes out every listen to a song and puts them back in the exact order, with what came since behind them', () => {
    const before = settled(a, b, a, c, b);
    const after = withoutSong(before, b);
    expect(ids(after)).toEqual([a, c]);
    expect(ids(putBack(after, before, after))).toEqual([a, b, a, c, b]);
    const later = { ...after, waiting: [listenTo(b)] };
    expect(ids(putBack(later, before, after))).toEqual([a, b, a, c, b]);
    const other = { ...after, waiting: [listenTo(S.s09)] };
    const back = putBack(other, before, after);
    expect(ids(back)).toEqual([a, b, a, c, b, S.s09]);
    expect(back.waiting.map((l) => l.id)).toEqual([S.s09]);
  });

  it('one of two listens to the same song goes, not the other', () => {
    const now = settled(a, b, a);
    expect(ids(without(now, now.settled[0]!))).toEqual([b, a]);
    expect(ids(without(now, now.settled[2]!))).toEqual([a, b]);
  });

  it('a full history: the undo of a press brings the oldest back, taking a song out does not', () => {
    const full = settled(...Array.from({ length: 100 }, (_, i) => songId(100 + i)));
    const mine = listenTo(a);
    const pressed = { settled: full.settled, waiting: [mine] };
    expect(ids(pressed)).toHaveLength(100);
    expect(ids(pressed)[0]).toBe(songId(101));
    expect(ids(without(pressed, mine))).toEqual(ids(full));
    const out = withoutSong(pressed, songId(150));
    expect(ids(out)).toHaveLength(99);
    expect(ids(out)[0]).toBe(songId(101));
  });

  it('another tab: the listens that stay are the same things', () => {
    const now = settled(a, b, a);
    expect(adopt(now, [a, b, a])).toBe(now);
    const next = adopt(now, [a, b, a, c]);
    expect(next.settled.slice(0, 3)).toEqual(now.settled);
    expect(next.settled.every((l, i) => i > 2 || l === now.settled[i])).toBe(true);
    // The last one was taken back there: the earlier listen to the song is the one that stays.
    expect(adopt(now, [a, b]).settled[0]).toBe(now.settled[0]);
    expect(adopt(now, [])).toEqual({ settled: [], waiting: [] });
  });
});

describe('되돌리기 after a press', () => {
  it('names the song, stays until the result was there for five seconds, and is told once', async () => {
    const api = await held();
    const heard = said();
    press(card(S.s07));
    expect(noticeText()).toBe("'곡 s07' 들은 곡으로 기록했어요");
    expect(await heard).toHaveLength(1);
    expect(live()).toContain('곡 s07');
    expect(live()).toContain('지금 되돌릴 수 있어요.');
    // While the new recommendations are looked for it stays; its five seconds begin when they are there.
    await wait(UNDO_MS + 3000);
    expect(undo()).toBeDefined();
    await answer(api);
    await wait(UNDO_MS - 1);
    expect(undo()).toBeDefined();
    await wait(1);
    expect(notice().hidden).toBe(true);
    expect(stored().history).toEqual([S.s07]);
  });

  it('is not offered longer than 30 seconds, whatever the server does; that of × lasts five as before', async () => {
    const api = await held();
    press(card(S.s07));
    removeRow(S.s02);
    expect(noticeText()).toBe(TEXTS.removed('곡 s02'));
    await wait(UNDO_MS);
    expect(noticeText()).toBe(TEXTS.recorded('곡 s07'));
    await wait(UNDO_MAX_MS - UNDO_MS - 1);
    expect(undo()).toBeDefined();
    await wait(1);
    expect(notice().hidden).toBe(true);
    await answer(api);
    expect(notice().hidden).toBe(true);
  });

  it('a failure starts the five seconds too', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(QUIET + 8000);
    api.open('pool')[0]!.reject(offline);
    await flush();
    await wait(UNDO_MS - 1);
    expect(undo()).toBeDefined();
    await wait(1);
    expect(undo()).toBeUndefined();
  });

  it('a press that was not answered yet: nothing was asked and nothing will be', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(QUIET - 1);
    undo().click();
    expect(stored().history).toEqual([S.s05]);
    expect(pending()).toEqual([]);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    await wait(20_000);
    expect(api.of('pool')).toHaveLength(1);
    expect($('.working').hidden).toBe(true);
  });

  it('during the request: it is cancelled, its late answer means nothing, and no other is needed', async () => {
    const api = await held([S.s05]);
    api.ignoreAbort = true;
    press(card(S.s07));
    await wait(QUIET);
    const call = api.open('pool')[0]!;
    undo().click();
    expect(call.signal.aborted).toBe(true);
    call.resolve();
    await wait(20_000);
    expect(basis()).toEqual([S.s05]);
    expect(stored().history).toEqual([S.s05]);
    expect(asked(api)).toEqual([[S.s05], [S.s05, S.s07]]);
  });

  it('after the answer: everything follows at once, with the pool of before; nothing is asked', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(QUIET);
    await answer(api);
    expect(count()).toBe('들은 기록 2');
    undo().click();
    expect([count(), basis(), card(S.s07).hasAttribute('data-heard'), card(S.s05).hasAttribute('data-latest')]).toEqual(['들은 기록 1', [S.s05], false, true]);
    expect($('.balance').textContent).toContain('들은 기록 1번');
    await wait(20_000);
    expect(asked(api)).toEqual([[S.s05], [S.s05, S.s07]]);
  });

  it('while loading the menu and the panel show the same number of listens', async () => {
    await held([S.s05]);
    press(card(S.s07));
    press(card(S.s08));
    expect(count()).toBe('들은 기록 3');
    expect($('.balance').textContent).toContain('들은 기록 3번');
  });

  it('several presses: the last one first, then the one before', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(200);
    press(card(S.s08));
    await wait(200);
    press(card(S.s09));
    expect(noticeText()).toContain('곡 s09');
    undo().focus();
    undo().click();
    expect(stored().history).toEqual([S.s07, S.s08]);
    expect(noticeText()).toContain('곡 s08');
    expect(live()).toContain(TEXTS.stillOffered(TEXTS.recorded('곡 s08')));
    expect(document.activeElement).toBe(undo());
    // The two that are left still wait, as one request.
    await wait(QUIET);
    expect(asked(api)).toEqual([[], [S.s07, S.s08]]);
    undo().click();
    expect(noticeText()).toContain('곡 s07');
    await wait(QUIET);
    await answer(api);
    await wait(UNDO_MS - 1);
    expect(undo()).toBeDefined();
    await wait(1);
    expect(notice().hidden).toBe(true);
    expect(stored().history).toEqual([S.s07]);
  });

  it('a double click and a held key take back one listen only', async () => {
    await held();
    press(card(S.s07));
    press(card(S.s08));
    const button = undo();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(stored().history).toEqual([S.s07]);
    const held2 = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    button.dispatchEvent(held2);
    expect(held2.defaultPrevented).toBe(true);
  });

  it('the undo of something else comes back when the press is taken back, and is not lost to a message', async () => {
    await held();
    removeRow(S.s02);
    await wait(1000);
    press(card(S.s07));
    expect(noticeText()).toContain('곡 s07');
    undo().click();
    expect(noticeText()).toBe(TEXTS.removed('곡 s02'));
    // A message covers it only until it is closed.
    byText(REWIND_TEXTS.button.join('')).click();
    expect(noticeText()).toBe(REWIND_TEXTS.none);
    byText(TEXTS.close).click();
    expect(noticeText()).toBe(TEXTS.removed('곡 s02'));
    undo().click();
    expect(removed()).toEqual([]);
    expect(notice().hidden).toBe(true);
  });

  it('a removed song that was pressed: out again after the undo, and its own undo still works', async () => {
    await held();
    removeRow(S.s02);
    press(card(S.s02));
    expect(removed()).toEqual([]);
    undo().click();
    expect([removed(), stored().history]).toEqual([[S.s02], []]);
    expect(rows()).not.toContain(S.s02);
    expect(noticeText()).toBe(TEXTS.removed('곡 s02'));
    undo().click();
    expect(rows()).toContain(S.s02);
  });

  it('a song that could not be recorded has nothing to take back: the one before is offered', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(QUIET);
    await answer(api);
    press(card(S.s08));
    await wait(QUIET);
    await answer(api, [S.s08]);
    expect(stored().history).toEqual([S.s07]);
    expect(noticeText()).toContain('곡 s07');
    undo().click();
    expect(stored().history).toEqual([]);
  });

  it('another tab took it back or cleared all: the offer goes; one it added stays', async () => {
    await held([S.s05]);
    press(card(S.s07));
    const other = (history: string[]) => {
      save({ history });
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    };
    other([S.s05, S.s07, S.s09]);
    undo().click();
    expect(stored().history).toEqual([S.s05, S.s09]);
    press(card(S.s08));
    other([S.s05]);
    expect(undo()).toBeUndefined();
    expect(stored().history).toEqual([S.s05]);
  });

  it('a full history gets its oldest listen back', async () => {
    const full = Array.from({ length: 100 }, (_, i) => [S.s05, S.s06, S.s07][i % 3]!);
    const api = await held(full);
    press(card(S.s09));
    await wait(QUIET);
    await answer(api);
    expect(stored().history).toEqual([...full.slice(1), S.s09]);
    undo().click();
    expect(stored().history).toEqual(full);
  });

  it('keeps the zoom', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(QUIET);
    await answer(api);
    await wait(100);
    all('.zoom button')[0]!.click();
    await wait(1000);
    const k = () => ($('svg.tree') as unknown as { __zoom: { k: number } }).__zoom.k;
    const before = k();
    expect(before).toBeGreaterThan(1.5);
    undo().click();
    expect(k()).toBe(before);
    await wait(QUIET + 1000);
    expect(k()).toBe(before);
  });
});

describe('the page of a song', () => {
  it('black opens it, the latest too: what it is, how often it was heard, and both buttons', async () => {
    await held([S.s07, S.s05, S.s07, S.s08]);
    press(card(S.s07));
    expect($('.details').hidden).toBe(false);
    expect($('.details h2').textContent).toBe('곡 s07');
    expect($('.song-rank').textContent).toBe(SONG_TEXTS.heard);
    expect($('.song-heard .times').textContent).toBe('들은 기록 2번');
    expect(all('.details .steps')).toHaveLength(0);
    byText('추천 5곡').click();
    press(card(S.s08));
    expect($('.song-rank').textContent).toBe(SONG_TEXTS.latest);
    expect($('.details .listen').hidden).toBe(true);
    expect(byText(SONG_TEXTS.takeOut)).toBeDefined();
    expect(stored().history).toEqual([S.s07, S.s05, S.s07, S.s08]);
    byText('추천 5곡').click();
    expect($('.recommendations').hidden).toBe(false);
  });

  it('들었어요 records it again, with its own undo', async () => {
    await held([S.s07, S.s05]);
    press(card(S.s07));
    byText(SONG_TEXTS.listen).click();
    expect(stored().history).toEqual([S.s07, S.s05, S.s07]);
    expect($('.recommendations').hidden).toBe(false);
    undo().click();
    expect(stored().history).toEqual([S.s07, S.s05]);
  });

  it('기록에서 빼기 takes all its listens out at once, and 되돌리기 restores the exact order', async () => {
    const api = await held([S.s07, S.s05, S.s07, S.s08]);
    press(card(S.s07));
    const heard = said();
    byText(SONG_TEXTS.takeOut).click();
    expect(await heard).toHaveLength(1);
    expect([stored().history, basis(), count()]).toEqual([[S.s05, S.s08], [S.s05, S.s08], '들은 기록 2']);
    expect(noticeText()).toBe(TEXTS.takenOut('곡 s07', 2));
    // The page stays, without what is no longer true; the focus is on its heading.
    expect($('.song-heard').hidden).toBe(true);
    expect($('.song-rank').textContent).toBe(SONG_TEXTS.fresh);
    expect(document.activeElement).toBe($('.details h2'));
    await wait(QUIET);
    expect(asked(api).slice(1)).toEqual([[S.s05, S.s08]]);
    await answer(api);
    press(card(S.s09));
    undo().click();
    undo().click();
    expect(stored().history).toEqual([S.s07, S.s05, S.s07, S.s08]);
    expect(noticeText()).toBeNull();
    await wait(20_000);
    expect(api.of('pool')).toHaveLength(2);
  });

  it('a song that still waits: taken out, no request for it remains', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(QUIET);
    press(card(S.s03));
    byText('이 곡 들었어요').click();
    press(card(S.s03));
    byText(SONG_TEXTS.takeOut).click();
    await wait(QUIET);
    expect(asked(api).at(-1)).toEqual([S.s05, S.s07]);
    expect(api.open('pool')).toHaveLength(1);
    await answer(api);
    expect(stored().history).toEqual([S.s05, S.s07]);
  });

  it('a failure after it keeps the history as it is now', async () => {
    const api = await held([S.s07, S.s05]);
    press(card(S.s07));
    byText(SONG_TEXTS.takeOut).click();
    await wait(QUIET);
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect($('.notice.problem').textContent).toContain(TEXTS.keptPool);
    expect(undo()).toBeDefined();
    undo().click();
    expect(stored().history).toEqual([S.s07, S.s05]);
  });

  it('works after a reload in the middle of the request', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(QUIET);
    expect(api.open('pool')).toHaveLength(1);
    await start();
    expect(undo()).toBeUndefined();
    press(card(S.s07));
    byText(SONG_TEXTS.takeOut).click();
    expect(stored().history).toEqual([]);
  });

  it('imported listens cannot be taken out, and the page says so', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history: [S.s08, S.s09], settings: {}, link: link([S.s09, S.s07, S.s08]) }));
    await start();
    press(card(S.s07));
    expect(byText(SONG_TEXTS.takeOut)).toBeUndefined();
    expect($('.song-heard').textContent).toContain(SONG_TEXTS.imported(1));
    byText('추천 5곡').click();
    press(card(S.s09));
    expect($('.song-heard').textContent).toContain('들은 기록 1번');
    byText(SONG_TEXTS.takeOut).click();
    expect(stored().history).toEqual([S.s08]);
    expect($('.song-heard').hidden).toBe(false);
    expect($('.song-heard').textContent).toContain(SONG_TEXTS.imported(1));
    expect(byText(SONG_TEXTS.takeOut)).toBeUndefined();
    expect(card(S.s09).hasAttribute('data-heard')).toBe(true);
  });

  it('a song that only a search knows: its names, no facts, and 들었어요', async () => {
    const api = await held();
    const id = songId(77);
    api.catalog.set(id, { id, title: '새 노래', artist: '새 가수' });
    api.handlers.search = () => ({ songs: [{ id, title: '새 노래', artist: '새 가수' }], artists: [] });
    const input = $<HTMLInputElement>('.search-input');
    input.value = '새 노래';
    input.dispatchEvent(new Event('input'));
    await wait(100);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect([$('.details').hidden, $('.details h2').textContent, $('.details .artist').textContent, $('.song-rank').textContent]).toEqual([false, '새 노래', '새 가수', SONG_TEXTS.fresh]);
    expect(stored().history).toEqual([]);
    // It stays open while other things change.
    const slider = $<HTMLInputElement>('#setting-lambda');
    slider.value = '0.4';
    slider.dispatchEvent(new Event('input'));
    expect($('.details').hidden).toBe(false);
    byText(SONG_TEXTS.listen).click();
    expect(stored().history).toEqual([id]);
    expect(noticeText()).toBe(TEXTS.recorded('새 노래'));
  });

  it('추천 변화 보기: black songs rest, and an undo ends it', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    await wait(QUIET);
    await answer(api);
    byText(REWIND_TEXTS.button.join('')).click();
    press(card(S.s05));
    expect($('.details').hidden).toBe(true);
    undo().click();
    expect($('.tree-area').classList.contains('rewinding')).toBe(false);
    expect(basis()).toEqual([S.s05]);
  });
});
