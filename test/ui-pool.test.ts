// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongBrief } from '../src/api/types';
import { ME } from '../src/core/types';
import { PRESS_QUIET_MS, TEXTS, WORKING_DELAY_MS, WORKING_LONG_MS } from '../src/ui/app';
import { control } from './ui-recommender';
import { $, all, BTS, byText, card, fakeApi, flush, IDS, lastRecommender, looks, offline, poolFor, PROFILE, press, S, save, settle, song, songId, start, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const problem = () => $('.notice.problem');
const working = () => $('.working');
const NEW = songId(50);
const brief = (id: string, title: string): SongBrief => ({ id, title, artist: '새 가수' });

beforeEach(() => localStorage.clear());
afterEach(() => {
  control.fail = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the first pool', () => {
  it('is asked for with the taste and the history only: no name, no year, no artist names', async () => {
    const api = await startSignedUp([S.s07]);
    const [first, ...others] = api.of('pool');
    expect(others).toEqual([]);
    expect(first!.args[0]).toEqual({
      taste: { genres: { jazz: 2 }, artists: { [BTS]: 1 }, eras: ['1990s'] }, history: [S.s07],
    });
    const text = JSON.stringify(first!.args[0]);
    for (const secret of ['지원', '1998', 'BTS']) expect(text).not.toContain(secret);
  });

  it('shows the first graph only when the pool is there, and a waiting screen before', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    save({});
    await start(true, api);
    expect($('.app').hidden).toBe(true);
    expect($('.startup').hidden).toBe(false);
    expect($('.startup').textContent).toContain('노래를 불러오고 있어요');
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.startup').hidden).toBe(true);
    expect($('.app').hidden).toBe(false);
    expect(looks('rec')).toHaveLength(5);
  });

  it('keeps the whole history, also what the pool no longer has, and calculates with what is there', async () => {
    const old = songId(90);
    await startSignedUp([old, S.s03]);
    expect(stored().history).toEqual([old, S.s03]);
    expect($('.count b').textContent).toBe('2');
    expect(lastRecommender().recommend).toHaveBeenLastCalledWith(expect.anything(), [old, S.s03], expect.anything(), expect.anything());
  });
});

describe('the startup failure screen', () => {
  it('says that the server is missing, and tries again', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    save({});
    await start(true, api);
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect($('.app').hidden).toBe(true);
    expect($('.startup').textContent).toContain('노래를 불러올 수 없어요. 서버가 실행 중인지 확인해 주세요.');
    expect(document.activeElement).toBe(byText('다시 시도'));
    byText('다시 시도').click();
    await flush();
    expect($('.startup').textContent).toContain('노래를 불러오고 있어요');
    expect(api.of('pool')).toHaveLength(2);
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.app').hidden).toBe(false);
    expect($('.startup').hidden).toBe(true);
  });

  it('adds the words of the server for any other trouble, and an answer that makes no sense is trouble too', async () => {
    const api = fakeApi();
    api.handlers.pool = () => { throw { code: 'no_songs', message: '지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.' }; };
    save({});
    await start(true, api);
    expect($('.startup-detail').textContent).toBe('지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.');
    // A pool that the calculation cannot use does not crash the page either.
    api.handlers.pool = (request) => poolFor(request);
    control.fail = true;
    byText('다시 시도').click();
    await flush();
    expect($('.startup').textContent).toContain('노래를 불러올 수 없어요');
    expect($('.startup-detail').textContent).toBe('서버의 답을 이해하지 못했어요. 화면을 새로고침해 보세요.');
    control.fail = false;
    byText('다시 시도').click();
    await flush();
    expect($('.app').hidden).toBe(false);
  });
});

describe('listening (design doc 7.2)', () => {
  it('records and saves at once, but leaves the recommendations until the pool has come, then changes them once', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp();
    const before = rows();
    api.hold.add('pool');
    press(card(S.s07));
    expect(stored().history).toEqual([S.s07]);
    expect($('.count b').textContent).toBe('1');
    expect(rows()).toEqual(before);
    expect(looks('rec').sort()).toEqual(IDS.slice(0, 5).sort());
    expect(lastRecommender().recommend).toHaveBeenCalledTimes(1);
    await settle();
    api.open('pool')[0]!.resolve();
    await flush();
    expect(lastRecommender().recommend).toHaveBeenCalledTimes(1);
    expect(stored().history).toEqual([S.s07]);
    expect(api.of('pool')).toHaveLength(2);
    expect(api.of('pool')[1]!.args[0]).toMatchObject({ history: [S.s07] });
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s07]);
  });

  it('does not show a notice when the answer comes within 0.3 seconds after asking', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp();
    api.hold.add('pool');
    press(card(S.s07));
    await settle();
    await wait(WORKING_DELAY_MS - 10);
    expect(working().hidden).toBe(true);
    api.open('pool')[0]!.resolve();
    await wait(1000);
    expect(working().hidden).toBe(true);
  });

  it('shows what is going on after 0.3 s, and says it takes longer after 8 s', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp();
    api.hold.add('pool');
    press(card(S.s07));
    await wait(PRESS_QUIET_MS);
    expect(working().hidden).toBe(true);
    await wait(WORKING_DELAY_MS);
    expect(working().hidden).toBe(false);
    expect(working().textContent).toBe("'곡 s07' 주변의 노래를 찾고 있어요");
    expect($('.recommendations > .recs').getAttribute('aria-busy')).toBe('true');
    expect(card(S.s07).hasAttribute('data-pending')).toBe(true);
    await wait(WORKING_LONG_MS - WORKING_DELAY_MS);
    expect(working().textContent).toBe('조금 더 걸리고 있어요');
    api.open('pool')[0]!.resolve();
    await flush();
    expect(working().hidden).toBe(true);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    expect(document.querySelector('[data-pending]')).toBeNull();
  });

  it('another song can be pressed meanwhile: the first request is cancelled and both listens stay', async () => {
    const api = await startSignedUp();
    api.hold.add('pool');
    press(card(S.s07));
    await settle();
    press(card(S.s08));
    await settle();
    const [, first, second] = api.of('pool');
    expect(first!.signal.aborted).toBe(true);
    expect(second!.signal.aborted).toBe(false);
    expect(stored().history).toEqual([S.s07, S.s08]);
    expect(second!.args[0]).toMatchObject({ history: [S.s07, S.s08] });
    second!.resolve();
    await flush();
    expect(all('.card[data-heard]').map((c) => c.dataset.key).sort()).toEqual([S.s07, S.s08].sort());
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
  });

  it('a late answer of an older request is never used, even from a server that ignores the cancel', async () => {
    const api = await startSignedUp();
    api.hold.add('pool');
    api.ignoreAbort = true;
    press(card(S.s07));
    await settle();
    press(card(S.s08));
    await settle();
    const [, first, second] = api.of('pool');
    // The newer answer has one song less around: s13 is gone. The older one still has it.
    second!.resolve({ ...poolFor({ taste: PROFILE, history: [] }), songs: poolFor({ taste: PROFILE, history: [] }).songs.slice(0, 13), edges: [] });
    await flush();
    const recommends = lastRecommender();
    first!.resolve();
    await flush();
    expect(lastRecommender()).toBe(recommends);
    expect(all('.card')).toHaveLength(14);
    expect(card(S.s13)).toBeNull();
  });

  it('a recommended song is not recorded: its score breakdown opens and nothing is asked', async () => {
    const api = await startSignedUp();
    press(card(S.s03));
    await flush();
    expect($('.details h2').textContent).toBe('곡 s03');
    expect(api.of('pool')).toHaveLength(1);
  });

  it('a search result that is not in the pool is listened to, and the pool is asked with it', async () => {
    const api = fakeApi();
    api.catalog.set(NEW, brief(NEW, '새 노래'));
    api.handlers.search = () => ({ songs: [brief(NEW, '새 노래')], artists: [] });
    vi.useFakeTimers();
    await startSignedUp([], true, api);
    const input = $<HTMLInputElement>('.search-input');
    input.value = '새 노래';
    input.dispatchEvent(new Event('input'));
    await wait(100);
    $('.search-heard').click();
    await settle();
    expect(stored().history).toEqual([NEW]);
    expect(api.of('pool').at(-1)!.args[0]).toMatchObject({ history: [NEW] });
    expect(card(NEW)).not.toBeNull();
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([NEW]);
  });

  it('says when the new song has no connections at all, and not for one that has', async () => {
    const api = fakeApi();
    const lonely = songId(60);
    api.handlers.pool = (request) => {
      const pool = poolFor(request);
      return { ...pool, missing: [], songs: [...pool.songs, song(lonely, '외톨이')], listenCounts: { ...pool.listenCounts, [lonely]: 4 } };
    };
    await startSignedUp([], true, api);
    await tapSong(S.s07);
    expect(problem().hidden).toBe(true);
    await tapSong(lonely);
    // Beside the undo of the press, not over it.
    expect(byText(TEXTS.undo)).toBeDefined();
    expect(problem().hidden).toBe(false);
    expect(problem().textContent).toContain(TEXTS.noLinks);
    expect(TEXTS.noLinks).toBe('이 노래는 아직 이어지는 데이터가 없어요. 다른 노래를 더 들으면 추천에 반영돼요.');
  });
});

describe('when the server fails (design doc 7.3)', () => {
  it('a song that is in the pool: calculates with it, says so, and tries again on request', async () => {
    const api = await startSignedUp();
    api.hold.add('pool');
    press(card(S.s07));
    await settle();
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect(stored().history).toEqual([S.s07]);
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s07]);
    expect(rows()).toEqual([S.s00, S.s01, S.s02, S.s03, S.s04]);
    expect(problem().hidden).toBe(false);
    expect(problem().textContent).toContain('새 노래를 불러오지 못해 지금 있는 노래로 추천했어요.');
    expect(lastRecommender().recommend).toHaveBeenLastCalledWith(expect.anything(), [S.s07], expect.anything(), expect.anything());
    api.hold.delete('pool');
    await click(byText('다시 시도'));
    expect(api.of('pool')).toHaveLength(3);
    expect(api.of('pool')[2]!.args[0]).toMatchObject({ history: [S.s07] });
    expect(problem().hidden).toBe(true);
    expect(stored().history).toEqual([S.s07]);
  });

  it('a song that is not in the pool: takes the listen back and offers to try again', async () => {
    const api = fakeApi();
    api.catalog.set(NEW, brief(NEW, '새 노래'));
    api.handlers.search = () => ({ songs: [brief(NEW, '새 노래')], artists: [] });
    vi.useFakeTimers();
    await startSignedUp([S.s05], true, api);
    api.hold.add('pool');
    const input = $<HTMLInputElement>('.search-input');
    input.value = '새 노래';
    input.dispatchEvent(new Event('input'));
    await wait(100);
    $('.search-heard').click();
    expect(stored().history).toEqual([S.s05, NEW]);
    await settle();
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect(stored().history).toEqual([S.s05]);
    expect(problem().textContent).toContain("'새 노래' 노래를 불러오지 못해서 기록하지 않았어요.");
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s05]);
    api.hold.delete('pool');
    await click(byText('다시 시도'));
    expect(stored().history).toEqual([S.s05, NEW]);
    expect(problem().hidden).toBe(true);
    expect(card(NEW)).not.toBeNull();
  });

  it('only stored songs were used: a small line under the list', async () => {
    const api = fakeApi();
    api.handlers.pool = (request) => ({ ...poolFor(request), degraded: true });
    await startSignedUp([], true, api);
    expect($('.degraded').hidden).toBe(false);
    expect($('.degraded').textContent).toBe('음악 정보 서비스가 늦어서, 이미 모아 둔 노래로 추천했어요.');
    expect(looks('rec')).toHaveLength(5);
    api.handlers.pool = (request) => poolFor(request);
    await tapSong(S.s07);
    expect($('.degraded').hidden).toBe(true);
  });

  it('a listen that the services know nothing about is taken back', async () => {
    const api = fakeApi();
    api.handlers.pool = (request) => ({ ...poolFor(request), missing: request.history.filter((id) => id === S.s07) });
    await startSignedUp([S.s05], true, api);
    await tapSong(S.s07);
    expect(stored().history).toEqual([S.s05]);
    expect(problem().textContent).toContain('이 노래는 정보가 없어 추천에 쓸 수 없어요.');
    expect(problem().querySelector('button')!.textContent).toBe('닫기');
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s05]);
  });

  it('a pool that cannot be used is a failure like any other', async () => {
    await startSignedUp();
    control.fail = true;
    await tapSong(S.s07);
    control.fail = false;
    expect(stored().history).toEqual([S.s07]);
    expect(problem().textContent).toContain('새 노래를 불러오지 못해 지금 있는 노래로 추천했어요.');
    expect($('.app').hidden).toBe(false);
  });

  it('a new listen closes the notice of the earlier failure', async () => {
    const api = await startSignedUp();
    api.handlers.pool = () => { throw offline; };
    await tapSong(S.s07);
    expect(problem().hidden).toBe(false);
    api.handlers.pool = (request) => poolFor(request);
    await tapSong(S.s08);
    expect(problem().hidden).toBe(true);
  });
});

async function tapSong(id: string) {
  press(card(id));
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}

describe('other reasons to ask again', () => {
  it('clearing the history asks for a new pool, undoing it brings the earlier one back; a failure keeps the undo', async () => {
    vi.useFakeTimers();
    const api = await startSignedUp([S.s06]);
    $('.avatar').click();
    byText('기록 지우기').click();
    await click(byText('기록 지우기'));
    expect(api.of('pool')).toHaveLength(2);
    expect(api.of('pool')[1]!.args[0]).toMatchObject({ history: [] });
    expect(stored().history).toEqual([]);
    expect($('.notice').hidden).toBe(false);
    await click(byText('되돌리기'));
    expect(api.of('pool')).toHaveLength(2);
    expect(stored().history).toEqual([S.s06]);
    // A failing pool after clearing leaves the undo notice alone.
    press(card(S.s07));
    await settle();
    await click(byText(TEXTS.undo));
    localStorage.removeItem('tune:pool');
    await start(true, api);
    api.handlers.pool = () => { throw offline; };
    $('.avatar').click();
    byText('기록 지우기').click();
    await click(byText('기록 지우기'));
    expect($('.notice').textContent).toContain('기록을 지웠어요.');
    expect(problem().hidden).toBe(false);
    expect(problem().textContent).toContain('새 노래를 불러오지 못해 지금 있는 노래로 추천했어요.');
    expect(looks('rec')).toHaveLength(5);
  });

  it('a change in another tab asks again, but a change of the sliders only does not', async () => {
    const api = await startSignedUp([S.s05]);
    save({ history: [S.s05], settings: { alpha: 0.4, d: 1, lambda: 0.5 } });
    window.dispatchEvent(new StorageEvent('storage', { key: 'tune:v3' }));
    await flush();
    expect(api.of('pool')).toHaveLength(1);
    save({ history: [S.s05, S.s06] });
    window.dispatchEvent(new StorageEvent('storage', { key: 'tune:v3' }));
    await flush();
    expect(api.of('pool')).toHaveLength(2);
    expect(api.of('pool')[1]!.args[0]).toMatchObject({ history: [S.s05, S.s06] });
  });

  it('the sliders and the comparison never ask the server', async () => {
    const api = await startSignedUp([S.s05]);
    const slider = $<HTMLInputElement>('#setting-lambda');
    slider.value = '0.4';
    slider.dispatchEvent(new Event('input'));
    byText('옛 공식과 비교').click();
    byText('옛 공식').click();
    press(card(ME));
    await flush();
    expect(api.of('pool')).toHaveLength(1);
  });
});

describe('graph nodes that come and go (design doc 7.6)', () => {
  it('a song that is fading out cannot be pressed, focused or hovered; a new one can only when it is there', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    // The first pool has 14 songs; after a listen, s12 and s13 are gone and a new song is there.
    const fresh = songId(70);
    api.catalog.set(fresh, brief(fresh, '새 노래'));
    await startSignedUp([], false, api);
    api.handlers.pool = (request) => {
      const pool = poolFor(request);
      return { ...pool, songs: [...pool.songs.slice(0, 12), song(fresh, '새 노래')], edges: [], listenCounts: { ...pool.listenCounts, [fresh]: 3 } };
    };
    press(card(S.s07));
    await settle();
    // Mid-way: s13 is on its way out.
    await wait(300);
    const leaving = card(S.s13);
    expect(leaving).not.toBeNull();
    expect(leaving.getAttribute('aria-hidden')).toBe('true');
    expect(leaving.hasAttribute('tabindex')).toBe(false);
    expect(leaving.hasAttribute('data-ghost')).toBe(true);
    press(leaving);
    leaving.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(stored().history).toEqual([S.s07]);
    // The new song is not there yet either.
    const incoming = card(fresh);
    expect(incoming.hasAttribute('data-ghost')).toBe(true);
    expect(incoming.hasAttribute('tabindex')).toBe(false);
    await wait(3000);
    expect(card(S.s13)).toBeNull();
    expect(card(fresh).hasAttribute('data-ghost')).toBe(false);
    expect(card(fresh).getAttribute('tabindex')).toBe('-1');
    expect(all('.card[tabindex="0"]')).toHaveLength(1);
  });
});
