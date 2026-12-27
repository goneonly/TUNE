// @vitest-environment jsdom
/** The bar '추천 카테고리': one choice changes the five, the graph, the cards and the play bar; the real calculation runs here. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import type { PoolRequest, PoolResponse } from '../src/api/types';
import type { GenreSongs } from '../src/core/index';
import type { Song } from '../src/core/types';
import { PRESS_QUIET_MS, TEXTS, WORKING_DELAY_MS } from '../src/ui/app';
import { CATEGORY_TEXTS } from '../src/ui/category';
import { cleanFeedback, STORAGE_KEY } from '../src/ui/storage';
import { $, all, artistId, byText, card, fakeApi, type FakeApi, flush, looks, offline, press, save, settle, songId, start, wait } from './ui-stub';

const song = (n: number, tag: string, title = `${tag} ${n}`): Song => ({
  id: songId(n), title, artist: `가수 ${n}`, region: 'OTHER', releaseDate: null, tagOnly: false, artists: [{ id: artistId(n), name: `가수 ${n}` }],
  tags: [{ name: tag, count: 5 }],
});
const range = (from: number, count: number, tag: string) => Array.from({ length: count }, (_, i) => song(from + i, tag));
/** 14 rock songs and 12 K-pop songs, 2 of jazz; the server has 12 more of jazz. */
const ROCK = range(100, 14, 'rock');
const KPOP = range(200, 12, 'k-pop');
const JAZZ = range(300, 2, 'jazz');
const MORE = range(400, 12, 'jazz');
const chain = (songs: Song[]) => songs.slice(1).map((s, i) => ({ source: songs[i]!.id, target: s.id, score: 30 - i }));
const counts = (songs: Song[]) => Object.fromEntries(songs.map((s) => [s.id, 100]));
const more = (): GenreSongs => ({
  id: 'jazz', songs: MORE, edges: [{ source: JAZZ[0]!.id, target: MORE[0]!.id, score: 9 }, ...chain(MORE)], relations: [], listenCounts: counts(MORE), without: [ROCK[13]!.id],
});
function pool(request: PoolRequest): PoolResponse {
  const songs = [...ROCK, ...KPOP, ...JAZZ, ...MORE.filter((s) => request.history.includes(s.id))];
  return {
    songs, edges: [...chain(ROCK), ...chain(KPOP), ...chain(JAZZ), { source: ROCK[0]!.id, target: KPOP[0]!.id, score: 3 }, { source: ROCK[0]!.id, target: JAZZ[0]!.id, score: 3 }],
    listenCounts: counts(songs), missing: [], pendingArtists: [], degraded: false,
    ...(request.genre ? { genre: request.genre === 'jazz' ? more() : { id: request.genre, songs: [], edges: [], relations: [], listenCounts: {}, without: [] } } : {}),
  };
}
const HISTORY = [ROCK[0]!.id, KPOP[0]!.id, ROCK[1]!.id, JAZZ[1]!.id, KPOP[1]!.id, ROCK[2]!.id];
const PROFILE = { name: '지원', birthYear: null, genres: { metal: 1 }, artists: {}, artistNames: {}, eras: [], platform: 'youtube' };

async function open(history = HISTORY, api: FakeApi = fakeApi()): Promise<FakeApi> {
  api.handlers.pool = pool;
  save({ profile: PROFILE, history });
  return start(true, api);
}
const names = () => all('.categories button').map((b) => b.textContent);
const chosen = () => all('.categories button[aria-pressed="true"]').map((b) => b.textContent);
const choose = async (name: string) => {
  all('.categories button').find((b) => b.textContent === name)!.click();
  await flush();
};
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id!);
const asked = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as PoolRequest).genre);
const tagOf = (id: string) => [...ROCK, ...KPOP, ...JAZZ, ...MORE].find((s) => s.id === id)!.tags[0]!.name;
const title = () => $('.recommendations h2').textContent;
const heardBy = (text: string) => $('#app > .sr-only').textContent!.includes(text);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the bar', () => {
  it('stands right above the heading of the recommendations: 종합 and the three most listened genres, 종합 chosen', async () => {
    await open();
    expect(names()).toEqual(['종합', '록', 'K-pop', '재즈']);
    expect(chosen()).toEqual(['종합']);
    expect($('.app > header').nextElementSibling).toBe($('main'));
    expect(all('.categories')).toHaveLength(1);
    expect($('.recommendations').firstElementChild).toBe($('.categories'));
    const next = all('.recommendations > *').filter((el) => !el.hidden)[1]!;
    expect(next).toBe($('.recommendations h2'));
    expect($('.categories').getAttribute('role')).toBe('group');
    expect($('.categories').getAttribute('aria-label')).toBe('추천 카테고리');
    expect(title()).toBe('추천 5곡');
  });

  it('is filled with the sign-up genres when fewer were listened to', async () => {
    await open([ROCK[0]!.id]);
    expect(names()).toEqual(['종합', '록', '메탈']);
  });

  it('is on the list page only: not with a song, my taste or the comparison', async () => {
    await open();
    const shows = () => !$('.categories').closest('[hidden]');
    expect(shows()).toBe(true);
    press(card(rows()[0]!));
    expect(shows()).toBe(false);
    $('.details .back').click();
    expect(shows()).toBe(true);
    $('.recommendations > .balance').click();
    expect($('.page.me').hidden).toBe(false);
    expect(shows()).toBe(false);
    $('.page.me .back').click();
    expect(shows()).toBe(true);
    byText('옛 공식과 비교').click();
    expect(title()).toBe('공식 비교');
    expect(shows()).toBe(false);
    $('.recommendations > .back').click();
    expect(shows()).toBe(true);
  });

  it('scrolls sideways when the names do not fit, with the margin of the panel', () => {
    const css = readFileSync('src/ui/category.css', 'utf8');
    expect(css).toMatch(/overflow-x: auto;\s+scroll-padding: 0 var\(--edge\);/);
    expect(css).not.toContain('flex-wrap');
  });

  it('moves only itself to bring the chosen button to the middle, once per choice, also after it was hidden', async () => {
    await open();
    const bar = $('.categories');
    const at = { 종합: 24, 록: 80, 'K-pop': 200, 재즈: 330 } as Record<string, number>;
    let width = 300;
    Object.defineProperty(bar, 'clientWidth', { get: () => width });
    for (const b of all('.categories button')) {
      Object.defineProperty(b, 'offsetLeft', { get: () => at[b.textContent!] });
      Object.defineProperty(b, 'offsetWidth', { get: () => 60 });
    }
    await choose('K-pop');
    expect(bar.scrollLeft).toBe(80);
    bar.scrollLeft = 5; // moved by hand: an adjustment leaves it there
    $('.recommendations [data-tool="down"]').click();
    expect(bar.scrollLeft).toBe(5);
    width = 0;
    press(card(rows()[0]!));
    width = 300;
    $('.details .back').click();
    expect(bar.scrollLeft).toBe(80);
  });

  it('keeps the focus, and can be used while the songs are busy', async () => {
    const api = fakeApi();
    await open(HISTORY, api);
    api.handlers.pool = () => new Promise<PoolResponse>(() => {}) as never;
    const jazz = all('.categories button').find((b) => b.textContent === '재즈')!;
    jazz.focus();
    await choose('재즈');
    expect($('.recommendations > .recs').getAttribute('aria-busy')).toBe('true');
    expect(jazz.closest('[aria-busy]')).toBeNull();
    expect(document.activeElement).toBe(jazz);
    await choose('록');
    expect(chosen()).toEqual(['록']);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
  });

  it('is not saved: a reload starts with 종합', async () => {
    const api = await open();
    await choose('K-pop');
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('category');
    await start(true, api);
    expect(chosen()).toEqual(['종합']);
  });
});

describe('choosing a category', () => {
  it('changes the five, the red songs, the title, the cards and the play bar together, without a request when there are enough', async () => {
    const api = fakeApi();
    api.preview = async () => ({ previewUrl: null, trackUrl: null });
    await open(HISTORY, api);
    const before = rows();
    await choose('K-pop');
    expect(chosen()).toEqual(['K-pop']);
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'k-pop')).toBe(true);
    expect(looks('rec').sort()).toEqual([...rows()].sort());
    expect(title()).toBe('K-pop 추천 5곡');
    const titles = rows().map((id) => KPOP.find((s) => s.id === id)!.title);
    expect($('.pb-play').getAttribute('aria-label')).toBe(`'${titles[0]}' 10초 미리듣기`);
    byText('최종 선택').click();
    const cards = all('.fp-track button.fp-card').map((c) => c.textContent!);
    expect(titles.every((name) => cards.some((text) => text.includes(name)))).toBe(true);
    expect(cards).toHaveLength(5);
    byText('닫기').click();
    expect(heardBy('K-pop 추천을 보여줘요. K-pop 추천 5곡: 1위')).toBe(true);
    expect(asked(api)).toEqual([undefined]);
    await choose('종합');
    expect(rows()).toEqual(before);
    expect(title()).toBe('추천 5곡');
  });

  it('opens the reasons under the name of the category, and the list has the bar again', async () => {
    await open();
    await choose('K-pop');
    press(card(rows()[0]!));
    expect($('.details').hidden).toBe(false);
    expect($('.song-rank').textContent).toBe('K-pop 추천 1위');
    expect($('.details .back').textContent).toBe('K-pop 추천 5곡');
    $('.details .back').click();
    expect($('.details').hidden).toBe(true);
    await choose('록');
    expect(rows().every((id) => tagOf(id) === 'rock')).toBe(true);
  });

  it('compares the old formula only in 종합', async () => {
    await open();
    byText('옛 공식과 비교').click();
    expect($('.comparison').hidden).toBe(false);
    await choose('K-pop');
    expect($('.comparison').hidden).toBe(true);
    expect(byText('옛 공식과 비교')).toBeUndefined();
    await choose('종합');
    expect(byText('옛 공식과 비교')).toBeDefined();
  });

  it('shares the adjustments: what was removed in one list is gone from all', async () => {
    await open();
    await choose('K-pop');
    const gone = rows()[0]!;
    $<HTMLButtonElement>(`.rec-remove[data-id="${gone}"]`).click();
    await flush();
    expect(rows()).toHaveLength(5);
    expect(rows()).not.toContain(gone);
    for (const name of ['종합', '록', 'K-pop']) {
      await choose(name);
      expect(rows()).not.toContain(gone);
    }
  });

  it('keeps a move for its own list, and stores which one it was', async () => {
    await open();
    await choose('K-pop');
    const before = rows();
    $<HTMLButtonElement>(`.rec-up[data-id="${before[4]}"]`).click();
    expect(rows().slice(3)).toEqual([before[4], before[3]]);
    const move = (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { feedback: { moves: unknown[] } }).feedback.moves[0];
    expect(move).toMatchObject({ list: 'kpop', from: 5, to: 4 });
    expect(cleanFeedback({ removed: [], moves: [move] }).moves[0]).toEqual(move);
    expect(cleanFeedback({ removed: [], moves: [{ ...(move as object), list: 'nonsense' }] }).moves[0]).not.toHaveProperty('list');
  });
});

describe('a category with few songs', () => {
  it('shows what there is at once, says that it looks for more, and then shows five; 종합 does not change', async () => {
    const api = await open();
    const before = rows();
    api.hold.add('pool');
    await choose('재즈');
    expect(rows()).toEqual([JAZZ[0]!.id]);
    expect($('.recommendations > .note').textContent).toBe('추천할 수 있는 재즈 노래가 1곡뿐이에요.');
    expect($('.recommendations > .recs').getAttribute('aria-busy')).toBe('true');
    await wait(WORKING_DELAY_MS);
    expect($('.working').textContent).toBe('재즈 노래를 더 찾고 있어요');
    expect(asked(api)).toEqual([undefined, 'jazz']);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'jazz')).toBe(true);
    expect($('.working').hidden).toBe(true);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    expect(card(ROCK[13]!.id)).toBeNull(); // made room
    await choose('종합');
    expect(rows()).toEqual(before);
    expect(card(ROCK[13]!.id)).not.toBeNull();
    // Asked once: the answer is kept until the next pool.
    await choose('재즈');
    expect(rows()).toHaveLength(5);
    expect(asked(api)).toEqual([undefined, 'jazz']);
  });

  it('knows the names of songs that only the newer pool of the answer has', async () => {
    const api = await open();
    const NEW = song(600, 'rock', '새 모음의 노래');
    api.handlers.pool = (request) => {
      const answer = pool(request);
      return { ...answer, songs: [...answer.songs, NEW], edges: [...answer.edges, { source: ROCK[0]!.id, target: NEW.id, score: 9 }], listenCounts: { ...answer.listenCounts, [NEW.id]: 100 } };
    };
    await choose('재즈');
    expect(card(NEW.id).getAttribute('aria-label')).toContain('새 모음의 노래');
    await choose('종합');
    expect(card(NEW.id)).toBeNull();
  });

  it('another choice stops the search; its late answer changes nothing', async () => {
    const api = await open();
    api.ignoreAbort = true;
    api.hold.add('pool');
    await choose('재즈');
    const call = api.open('pool')[0]!;
    await choose('K-pop');
    expect(call.signal.aborted).toBe(true);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    const shown = rows();
    call.resolve();
    await flush();
    expect(rows()).toEqual(shown);
    expect(chosen()).toEqual(['K-pop']);
  });

  it('a failure keeps the songs there are and offers to try again', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect(rows()).toHaveLength(1);
    expect($('.notice.problem span').textContent).toBe(CATEGORY_TEXTS.failed('재즈'));
    byText(TEXTS.retry).click();
    await flush();
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect($('.notice.problem').hidden).toBe(true);
  });
});

describe('taking out many songs of a category', () => {
  /** Like the server: songs that were taken out are not brought again, the next ones are. */
  const STORE = range(400, 40, 'jazz');
  const refill = (request: PoolRequest): PoolResponse => {
    const songs = STORE.filter((s) => !request.removed?.includes(s.id)).slice(0, 12);
    const answer = pool(request);
    return request.genre === 'jazz' ? { ...answer, genre: { ...more(), songs, edges: [{ source: JAZZ[0]!.id, target: songs[0]!.id, score: 9 }, ...chain(songs)], listenCounts: counts(songs) } } : answer;
  };
  const take = async () => {
    const id = rows()[0]!;
    $<HTMLButtonElement>(`.rec-remove[data-id="${id}"]`).click();
    await flush();
    return id;
  };

  it('brings more when fewer than five are left, never the ones taken out, and 되돌리기 still works', async () => {
    const api = await open();
    api.handlers.pool = refill;
    await choose('재즈');
    expect(asked(api)).toEqual([undefined, 'jazz']);
    const gone: string[] = [];
    // 13 can be recommended: nine may go without a question, the tenth asks.
    for (let i = 0; i < 9; i++) gone.push(await take());
    gone.pop();
    expect(asked(api).slice(2)).toEqual(['jazz']);
    for (let i = 0; i < 8; i++) gone.push(await take());
    expect(rows()).toHaveLength(5);
    expect(rows().some((id) => gone.includes(id))).toBe(false);
    expect($('.recommendations > .note').hidden).toBe(true);
  });

  it('되돌리기 brings a song back although the songs that came meanwhile are without it', async () => {
    const api = await open();
    api.handlers.pool = refill;
    await choose('재즈');
    let last = '';
    for (const asks = api.of('pool').length; api.of('pool').length === asks;) last = await take();
    expect(card(last)).toBeNull();
    byText('되돌리기').click();
    await flush();
    expect(card(last)).not.toBeNull();
    expect(rows()).toHaveLength(5);
    expect(rows()).toContain(last);
  });
});

describe('listening while a category is chosen', () => {
  it('a press taken back at once: no pool for it, the genre and its songs stay; a genre that was being looked for is looked for again', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    expect(asked(api)).toEqual([undefined, 'jazz']);
    press(card(ROCK[6]!.id));
    expect(api.open('pool').filter((c) => !c.signal.aborted)).toHaveLength(0);
    byText(TEXTS.undo).click();
    await flush();
    expect(asked(api)).toEqual([undefined, 'jazz', 'jazz']);
    api.open('pool').at(-1)!.resolve();
    await flush();
    const five = rows();
    expect(five.every((id) => tagOf(id) === 'jazz')).toBe(true);
    press(card(ROCK[6]!.id));
    byText(TEXTS.undo).click();
    await wait(PRESS_QUIET_MS + 1000);
    expect(asked(api)).toHaveLength(3);
    expect([rows(), chosen()]).toEqual([five, ['재즈']]);
  });

  it('a song taken out of the history changes the genres of the bar at once', async () => {
    await open([KPOP[0]!.id, JAZZ[1]!.id, JAZZ[0]!.id]);
    expect(names()).toEqual(['종합', '재즈', 'K-pop', '메탈']);
    press(card(KPOP[0]!.id));
    byText('기록에서 빼기').click();
    expect(names()).toEqual(['종합', '재즈', '메탈']);
    byText(TEXTS.undo).click();
    expect(names()).toEqual(['종합', '재즈', 'K-pop', '메탈']);
  });

  it('asks once for the presses together with the genre, and stays in the category', async () => {
    const api = await open();
    await choose('재즈');
    const asks = api.of('pool').length;
    press(card(MORE[0]!.id === rows()[0] ? ROCK[5]!.id : ROCK[6]!.id));
    press(card(KPOP[5]!.id));
    await settle();
    expect(api.of('pool')).toHaveLength(asks + 1);
    expect((api.of('pool').at(-1)!.args[0] as PoolRequest).history).toHaveLength(HISTORY.length + 2);
    expect(asked(api).at(-1)).toBe('jazz');
    expect(chosen()).toEqual(['재즈']);
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'jazz')).toBe(true);
  });

  it('a press while more songs are looked for takes over: one request with both', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    press(card(ROCK[6]!.id));
    expect(api.open('pool')).toHaveLength(0);
    await wait(PRESS_QUIET_MS);
    expect(api.open('pool')).toHaveLength(1);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
  });

  it('choosing while a listen is on its way asks again with the genre, and keeps the press', async () => {
    const api = await open();
    api.hold.add('pool');
    press(card(ROCK[6]!.id));
    await wait(PRESS_QUIET_MS);
    const first = api.open('pool')[0]!;
    await choose('재즈');
    expect(first.signal.aborted).toBe(true);
    const second = api.open('pool')[0]!;
    expect(second.args[0]).toMatchObject({ genre: 'jazz', history: [...HISTORY, ROCK[6]!.id] });
    // 종합 needs nothing that this request does not bring.
    await choose('종합');
    expect(second.signal.aborted).toBe(false);
    second.resolve();
    await flush();
    expect(card(ROCK[6]!.id).hasAttribute('data-heard')).toBe(true);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    expect(chosen()).toEqual(['종합']);
  });

  it('a choice during the quiet time does not start a request of its own', async () => {
    const api = await open();
    api.hold.add('pool');
    press(card(ROCK[6]!.id));
    await choose('재즈');
    expect(api.open('pool')).toHaveLength(0);
    await wait(PRESS_QUIET_MS);
    expect(api.open('pool')).toHaveLength(1);
    expect(asked(api).at(-1)).toBe('jazz');
  });

  it('the order follows the listens when their pool has come; the chosen one stays in the last place until another is chosen', async () => {
    const api = await open([ROCK[0]!.id, ROCK[1]!.id, KPOP[0]!.id, JAZZ[0]!.id]);
    api.catalog.clear();
    api.handlers.pool = (request) => {
      const answer = pool(request);
      return { ...answer, songs: [...answer.songs, ...METAL], listenCounts: { ...answer.listenCounts, ...counts(METAL) } };
    };
    expect(names()).toEqual(['종합', '록', 'K-pop', '재즈']);
    await choose('재즈');
    for (const s of KPOP.slice(1, 3)) press(card(s.id));
    await settle();
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']);
    for (const s of METAL.slice(0, 2)) press(card(s.id));
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']);
    await settle();
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']); // metal has more listens, but jazz is chosen
    expect(chosen()).toEqual(['재즈']);
    await choose('록');
    expect(names()).toEqual(['종합', 'K-pop', '록', '메탈']);
  });

  it('stays when the questions are left, and starts again with 종합 after new answers', async () => {
    await open();
    await choose('K-pop');
    const retake = () => {
      $('.avatar').click();
      byText('취향 다시 고르기').click();
    };
    retake();
    byText('취소').click();
    await flush();
    expect(chosen()).toEqual(['K-pop']);
    retake();
    for (let i = 0; i < 4 && $('.signup'); i++) {
      $<HTMLButtonElement>('.signup .primary').click();
      await flush();
    }
    await wait(1000);
    expect(chosen()).toEqual(['종합']);
    expect(rows()).toHaveLength(5);
  });

  it('a search that the questions interrupt goes on when they are left', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    $('.avatar').click();
    byText('취향 다시 고르기').click();
    byText('취소').click();
    await flush();
    expect(api.open('pool')).toHaveLength(1);
    expect(asked(api).at(-1)).toBe('jazz');
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
  });
});
const METAL = range(500, 4, 'metal');

describe('presses, choices and answers in any order', () => {
  /** A small fixed random number generator, so that a failure can be repeated. */
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))('end at rest, in the chosen category, and with the same 종합 as a fresh start (%i)', async (seed) => {
    const next = random(seed);
    const api = await open();
    api.hold.add('pool');
    for (let step = 0; step < 14; step++) {
      const at = Math.floor(next() * 5);
      const waiting = api.open('pool').at(-1);
      if (at === 0) press(card([...ROCK, ...KPOP][Math.floor(next() * 26)]!.id) ?? document.body);
      else if (at === 1) await choose(names()[Math.floor(next() * names().length)]!);
      else if (at === 2) await wait(next() * 700);
      else if (at === 3) waiting?.resolve();
      else if (next() < 0.4) waiting?.reject(offline);
      await flush();
    }
    for (let i = 0; i < 4; i++) {
      await wait(PRESS_QUIET_MS);
      for (const call of api.open('pool')) call.resolve();
      await flush();
    }
    expect(api.open('pool')).toHaveLength(0);
    expect($('.recommendations > .recs').hasAttribute('aria-busy')).toBe(false);
    expect($('.working').hidden).toBe(true);
    expect(all('.card[data-pending]')).toHaveLength(0);
    const [now] = chosen();
    const tag = ({ 종합: null, 록: 'rock', 'K-pop': 'k-pop', 재즈: 'jazz' } as Record<string, string | null>)[now!];
    expect(rows()).toHaveLength(5);
    if (tag) expect(rows().every((id) => tagOf(id) === tag)).toBe(true);
    await choose('종합');
    const shown = rows();
    api.hold.clear();
    await start(true, api);
    expect(rows()).toEqual(shown);
  });
});

describe('the answer of the server', () => {
  const answer = (genre: unknown) => createApiClient((async () => new Response(JSON.stringify({ ...pool({ taste: { genres: {}, artists: {}, eras: [] }, history: [] }), genre }),
    { headers: { 'Content-Type': 'application/json' } })) as typeof fetch).pool({ taste: { genres: {}, artists: {}, eras: [] }, history: [], genre: 'jazz' }, new AbortController().signal);

  it('is taken with the songs of the genre, and refused when they have the wrong shape', async () => {
    await expect(answer(more())).resolves.toMatchObject({ genre: { id: 'jazz' } });
    for (const wrong of [{ ...more(), id: 'nonsense' }, { ...more(), without: [1] }, { ...more(), songs: [{}] }, 'jazz']) await expect(answer(wrong)).rejects.toMatchObject({ code: 'bad_response' });
  });
});
