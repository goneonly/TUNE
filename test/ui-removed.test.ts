// @vitest-environment jsdom
// '뺀 곡 N곡' (removed.ts), and the question before 기록 지우기 (menu.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Feedback } from '../src/core/types';
import { REMOVED_TEXTS } from '../src/ui/removed';
import { STORAGE_KEY } from '../src/ui/storage';
import { $, all, byText, fakeApi, flush, IDS, poolFor, PROFILE, S, songId, start, startSignedUp, stored, wait, type FakeApi } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const fold = () => $<HTMLDetailsElement>('.removed-songs');
const names = () => all('.removed-songs .name').map((n) => n.textContent);
const backs = () => all('.removed-back');
const five = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const remove = (id: string) => $(`.rec-tool[data-tool="remove"][data-id="${id}"]`).click();
const feedback = () => (stored() as unknown as { feedback: Feedback }).feedback;
const live = () => $('#app > .sr-only[aria-live]').textContent ?? '';
const saved = (removed: string[], history: string[] = []) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history, settings: {}, feedback: { removed, moves: [] } }));
/** A server like the real one: removed songs are not among the songs, and `named` of them are named. */
const realServer = (named: (id: string) => boolean = () => true): FakeApi => {
  const api = fakeApi();
  api.handlers.pool = (request) => {
    const pool = poolFor(request);
    const out = request.removed ?? [];
    const songs = pool.songs.filter((s) => !out.includes(s.id));
    const has = new Set(songs.map((s) => s.id));
    return {
      ...pool, songs, edges: pool.edges.filter((e) => has.has(e.source) && has.has(e.target)),
      removed: out.filter(named).map((id) => ({ id, title: `뺀 노래 ${IDS.indexOf(id)}`, artist: '가수' })),
    };
  };
  return api;
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the list of removed songs', () => {
  it('is there only when a song was removed: below the list, before 계산 조절, newest first', async () => {
    await startSignedUp();
    expect(fold().hidden).toBe(true);
    remove(S.s02);
    remove(S.s03);
    expect(fold().hidden).toBe(false);
    expect(fold().open).toBe(false);
    expect(fold().querySelector('summary')!.textContent).toBe('뺀 곡 2곡');
    expect(names()).toEqual(['곡 s03', '곡 s02']);
    expect(fold().nextElementSibling).toBe($('.settings'));
    expect(backs().map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
      [REMOVED_TEXTS.back, "'곡 s03' 다시 추천받기"], [REMOVED_TEXTS.back, "'곡 s02' 다시 추천받기"]]);
  });

  it('다시 추천받기 brings the song back at once, says so, and the focus goes to the next one, at last to the heading', async () => {
    const api = await startSignedUp();
    remove(S.s02);
    remove(S.s03);
    remove(S.s04);
    fold().open = true;
    backs()[1]!.focus();
    backs()[1]!.click();
    expect(feedback().removed).toEqual([S.s02, S.s04]);
    expect(five()).toContain(S.s03);
    expect(live()).toContain("'곡 s03' 다시 추천에 넣었어요. 추천 5곡");
    expect(document.activeElement).toBe(backs()[1]);
    expect(backs()[1]!.dataset.id).toBe(S.s02);
    // The last row goes: the focus moves up to the one before it.
    backs()[1]!.click();
    expect((document.activeElement as HTMLElement).dataset.id).toBe(S.s04);
    expect(fold().open).toBe(true);
    backs()[0]!.click();
    expect(fold().hidden).toBe(true);
    expect(document.activeElement).toBe($('.recommendations h2'));
    expect(five()).toEqual(IDS.slice(0, 5));
    // The songs were here all the time: nothing was asked for.
    expect(api.of('pool')).toHaveLength(1);
  });

  it('takes away the undo of the same removal, and leaves that of another', async () => {
    await startSignedUp();
    remove(S.s02);
    remove(S.s03);
    backs()[1]!.click();
    expect($('.notice').hidden).toBe(false);
    backs()[0]!.click();
    expect($('.notice').hidden).toBe(true);
    expect(feedback().removed).toEqual([]);
  });

  it('되돌리기 and listening to the song empty it too', async () => {
    await startSignedUp();
    remove(S.s02);
    byText('되돌리기').click();
    expect(fold().hidden).toBe(true);
  });

  it('after a reload the names come with the pool, and a song that is not in it comes back with a new one', async () => {
    saved([S.s01, S.s02]);
    const api = await start(true, realServer());
    expect(names()).toEqual(['뺀 노래 2', '뺀 노래 1']);
    expect(five()).not.toContain(S.s02);
    backs()[0]!.click();
    await flush();
    expect(api.of('pool')).toHaveLength(2);
    expect(api.of('pool')[1]!.args[0]).toMatchObject({ removed: [S.s01] });
    expect(five()).toContain(S.s02);
    expect(names()).toEqual(['뺀 노래 1']);
  });

  it('a song nobody can name can still be brought back', async () => {
    saved([S.s01]);
    await start(true, realServer(() => false));
    expect(names()).toEqual(['알 수 없는 노래']);
    backs()[0]!.click();
    await flush();
    expect(fold().hidden).toBe(true);
    expect(five()).toContain(S.s01);
  });

  it('the server cannot be reached: the song is no longer removed, and it can be tried again', async () => {
    saved([S.s01]);
    const api = await start(true, realServer());
    api.handlers.pool = () => { throw { code: 'offline', message: 'x' }; };
    backs()[0]!.click();
    await flush();
    expect(feedback().removed).toEqual([]);
    expect($('.problem').hidden).toBe(false);
    api.handlers.pool = (request) => poolFor(request);
    byText('다시 시도').click();
    await flush();
    expect(five()).toContain(S.s01);
  });

  it('brought back while a listen waits for its pool: one request covers both', async () => {
    vi.useFakeTimers();
    saved([S.s01]);
    const api = await start(true, realServer());
    $(`.card[data-key="${S.s08}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    backs()[0]!.click();
    await wait(3000);
    expect(api.of('pool')).toHaveLength(2);
    expect(api.of('pool')[1]!.args[0]).toMatchObject({ history: [S.s08] });
    expect(api.of('pool')[1]!.args[0]).not.toHaveProperty('removed');
    expect(five()).toContain(S.s01);
    expect(all('.card[data-pending]')).toHaveLength(0);
  });

  it('follows another tab: a song removed there is named, one brought back there leaves', async () => {
    const api = await start(true, (saved([]), realServer()));
    const other = songId(90);
    const pool = api.handlers.pool;
    api.handlers.pool = (r) => ({ ...pool(r), removed: r.removed?.map((id) => ({ id, title: '다른 탭의 노래', artist: '가수' })) });
    saved([other]);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await flush();
    expect(names()).toEqual(['다른 탭의 노래']);
    // A change there that has nothing to do with it asks for nothing.
    const count = api.of('pool').length;
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await flush();
    expect(api.of('pool')).toHaveLength(count);
    saved([]);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await flush();
    expect(fold().hidden).toBe(true);
  });

  it('rests while 추천 변화 보기 is open', async () => {
    await startSignedUp([S.s07, S.s08]);
    remove(S.s02);
    expect(fold().inert).toBeFalsy();
    all('.below-tree button').find((b) => b.textContent!.includes('변화 보기'))!.click();
    expect(fold().inert).toBe(true);
    backs()[0]!.click();
    expect(feedback().removed).toEqual([S.s02]);
    byText('닫기').click();
    expect(fold().inert).toBe(false);
  });

  it('a name from outside is only text', async () => {
    await startSignedUp();
    remove(S.s01);
    expect(names()).toEqual(['<img src=x onerror=alert(1)>']);
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });
});

describe('기록 지우기 asks first', () => {
  const dialog = () => $<HTMLDialogElement>('dialog[aria-labelledby="clear-title"]');
  const ask = () => { $('.avatar').click(); byText('기록 지우기').click(); };

  it('says what goes, starts on 취소, and 취소 changes nothing', async () => {
    await startSignedUp([S.s07]);
    remove(S.s02);
    ask();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect($('#clear-title').textContent).toBe('기록을 지울까요?');
    expect($('#clear-text').textContent).toBe('지워지는 것: 들은 기록, 순위 조정과 뺀 곡. 이름, 취향, 계산 조절 값은 그대로 남아요. 지운 뒤 5초 동안 되돌릴 수 있어요.');
    expect(document.activeElement!.textContent).toBe('취소');
    byText('취소').click();
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(stored().history).toEqual([S.s07]);
    expect(feedback().removed).toEqual([S.s02]);
  });

  it('기록 지우기 clears, the removed songs go too, and 되돌리기 brings all of it back', async () => {
    await startSignedUp([S.s07]);
    remove(S.s02);
    ask();
    byText('기록 지우기').click();
    await flush();
    expect(stored().history).toEqual([]);
    expect(fold().hidden).toBe(true);
    byText('되돌리기').click();
    await flush();
    expect(stored().history).toEqual([S.s07]);
    expect(names()).toEqual(['곡 s02']);
  });

  it('a press beside the window cancels; one that began inside does not', async () => {
    await startSignedUp([S.s07]);
    ask();
    const el = dialog();
    el.getBoundingClientRect = () => new DOMRect(100, 100, 200, 200);
    const at = (type: string, x: number) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 150 }));
    at('pointerdown', 150);
    at('click', 20);
    expect(el.hasAttribute('open')).toBe(true);
    at('pointerdown', 20);
    at('click', 20);
    expect(el.hasAttribute('open')).toBe(false);
    expect(stored().history).toEqual([S.s07]);
  });

  it('with nothing to clear it does not ask; another tab that deletes the profile closes the question', async () => {
    await startSignedUp();
    ask();
    expect(dialog().hasAttribute('open')).toBe(false);
    expect($('.notice span').textContent).toBe('지울 기록이 없어요.');
    await startSignedUp([S.s07]);
    ask();
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    expect(dialog().hasAttribute('open')).toBe(false);
  });
});

describe('들었어요 in the search', () => {
  const find = async (api: FakeApi, id: string, title: string) => {
    api.catalog.set(id, { id, title, artist: '가수' });
    api.handlers.search = () => ({ songs: [{ id, title, artist: '가수' }], artists: [] });
    const input = $<HTMLInputElement>('.search-input');
    input.value = title;
    input.dispatchEvent(new Event('input'));
    await wait(100);
  };

  it('picking the row itself, also with Enter, opens the page of the song and records nothing', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp();
    await find(api, songId(70), '새 노래');
    $('.search-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(1000);
    expect($('.details').hidden).toBe(false);
    expect($('.details h2').textContent).toBe('새 노래');
    expect(document.activeElement).toBe($('.details h2'));
    expect($('.search-popup').hidden).toBe(true);
    expect(stored().history).toEqual([]);
    expect(api.of('pool')).toHaveLength(1);
    // The page has what the row had: from here the keyboard records it.
    byText('들었어요').click();
    expect(stored().history).toEqual([songId(70)]);
  });

  it('records a recommended song as well, and says so when it is the latest one already', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp();
    await find(api, S.s03, '곡 s03');
    $('.search-heard').click();
    expect(stored().history).toEqual([S.s03]);
    expect($('.search-popup').hidden).toBe(true);
    expect(live()).toContain('들은 곡으로 기록했어요: 곡 s03');
    await wait(1000);
    await find(api, S.s03, '곡 s03');
    $('.search-heard').click();
    expect(stored().history).toEqual([S.s03]);
    expect(live()).toBe("'곡 s03' 방금 들은 곡이에요.");
  });

  it('▶ plays a song that only the search knows, records nothing, leaves the window open, and an answer for the graph does not stop it', async () => {
    vi.useFakeTimers();
    const pause = vi.fn();
    vi.stubGlobal('Audio', class {
      currentTime = 1; volume = 1; src = ''; preload = '';
      play = () => Promise.resolve(); pause = pause; load() {} removeAttribute() {} addEventListener() {} removeEventListener() {}
    });
    const api = fakeApi();
    api.preview = async () => ({ previewUrl: 'https://audio.example/1.m4a', trackUrl: null });
    await startSignedUp([], true, api);
    $(`.card[data-key="${S.s08}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await find(api, songId(70), '새 노래');
    const play = $('.search-popup .preview-play');
    expect(play.getAttribute('aria-label')).toBe('새 노래 10초 미리듣기');
    play.click();
    await wait(1000);
    expect(api.of('pool')).toHaveLength(2);
    expect(play.dataset.state).toBe('playing');
    expect(pause).not.toHaveBeenCalled();
    expect($('.search-popup').hidden).toBe(false);
    expect(stored().history).toEqual([S.s08]);
    expect($('.pb-title').textContent).toBe('새 노래');
  });
});
