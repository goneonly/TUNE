// @vitest-environment jsdom
/** 누르기 전 미리 보기, 장르 영역 누르기, 취향 되감기 (design doc 22), with the real calculation. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolRequest, PoolResponse } from '../src/api/types';
import { createRecommender, type GenreSongs } from '../src/core/index';
import { DEFAULT_SETTINGS, type GenreId, type Song } from '../src/core/types';
import { PRESS_QUIET_MS, TEXTS } from '../src/ui/app';
import { AREA_MS, areaAt, fitView, sameArea } from '../src/ui/area-press';
import { EFFECT_REST_MS, effectOf, effectText } from '../src/ui/preview-effect';
import { REWIND_STEP_MS, REWIND_TEXTS } from '../src/ui/rewind';
import { STORAGE_KEY } from '../src/ui/storage';
import type { SceneNode } from '../src/ui/select';
import { createTree, HOME_SHARE } from '../src/ui/tree';
import { $, all, artistId, byText, card, fakeApi, type FakeApi, flush, looks, offline, press, save, songId, start, wait } from './ui-stub';

// d3 keeps the clock and the animation frames it finds when it is loaded; these follow the fake time, so the glides of the view do too.
vi.hoisted(() => {
  Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => Date.now() } });
  window.requestAnimationFrame = (run) => Number(setTimeout(() => run(performance.now()), 16));
});

const HOME = 1 / HOME_SHARE;
const song = (n: number, tag: string): Song => ({
  id: songId(n), title: `${tag} ${n}`, artist: `가수 ${n}`, region: 'OTHER', releaseDate: null, tagOnly: false, artists: [{ id: artistId(n), name: `가수 ${n}` }],
  tags: [{ name: tag, count: 5 }], cover: true,
});
const range = (from: number, count: number, tag: string) => Array.from({ length: count }, (_, i) => song(from + i, tag));
const ROCK = range(100, 14, 'rock');
const KPOP = range(200, 12, 'k-pop');
const JAZZ = range(300, 4, 'jazz');
const MORE = range(400, 12, 'jazz');
const chain = (songs: Song[]) => songs.slice(1).map((s, i) => ({ source: songs[i]!.id, target: s.id, score: 30 - i }));
const counts = (songs: Song[]) => Object.fromEntries(songs.map((s) => [s.id, 100]));
const more = (): GenreSongs => ({
  id: 'jazz', songs: MORE, edges: [{ source: JAZZ[0]!.id, target: MORE[0]!.id, score: 9 }, ...chain(MORE)], relations: [], listenCounts: counts(MORE), without: [],
});
function pool(request: PoolRequest): PoolResponse {
  const songs = [...ROCK, ...KPOP, ...JAZZ];
  return {
    songs, edges: [...chain(ROCK), ...chain(KPOP), ...chain(JAZZ), { source: ROCK[0]!.id, target: KPOP[0]!.id, score: 3 }, { source: ROCK[0]!.id, target: JAZZ[0]!.id, score: 3 }],
    listenCounts: counts(songs), missing: [], pendingArtists: [], degraded: false,
    ...(request.genre ? { genre: request.genre === 'jazz' ? more() : { id: request.genre, songs: [], edges: [], relations: [], listenCounts: {}, without: [] } } : {}),
  };
}
const HISTORY = [ROCK[0]!, KPOP[0]!, ROCK[1]!, JAZZ[1]!, KPOP[1]!, ROCK[2]!].map((s) => s.id);
const PROFILE = { name: '지원', birthYear: null, genres: { metal: 1 }, artists: {}, artistNames: {}, eras: [], platform: 'youtube' };

async function open(history = HISTORY, { reduced = true, api = fakeApi() }: { reduced?: boolean; api?: FakeApi } = {}): Promise<FakeApi> {
  api.handlers.pool = pool;
  save({ profile: PROFILE, history });
  return start(reduced, api);
}
const canvas = () => $<SVGSVGElement>('svg.tree');
const zoomOf = () => ({ ...(canvas() as unknown as { __zoom: { k: number; x: number; y: number } }).__zoom });
const place = (el: Element) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(el.getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const pointer = (type: string, x: number, y: number, pointerType = 'mouse', target: EventTarget = canvas()) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'view', { value: window });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
const click = async (x: number, y: number, kind = 'mouse') => {
  pointer('pointerdown', x, y, kind);
  if (kind === 'mouse') pointer('mousedown', x, y);
  pointer('pointerup', x, y, kind);
  if (kind === 'mouse') pointer('mouseup', x, y, kind, window);
  pointer('click', x, y, kind);
  await flush();
};
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id!);
const chosen = () => all('.categories button[aria-pressed="true"]').map((b) => b.textContent);
const category = (name: string) => all('.categories button').find((b) => b.textContent === name)!;
const saved = () => JSON.stringify(Object.entries({ ...localStorage }).sort());
/** The whole view: the songs stand still and nothing grows the reach of the lens. */
const whole = async () => {
  byText('전체 보기').click();
  await wait(400);
};
/** An empty spot (no song within reach) in an area of this genre, on the screen. */
function spotIn(genre: GenreId): [number, number] {
  const { x, y, k } = zoomOf();
  const songs = all('.card').map((c) => place(c));
  const names = all('.genre-label').map((n) => place(n));
  // Beside the name of a song a press counts for no area either.
  const titles = all('.label').filter((n) => n.getAttribute('display') !== 'none' && n.childNodes.length).map((n) => place(n));
  const circles = all('.genre-group').flatMap((g) => [...g.children].map((c) => ({
    genre: g.dataset.genre ?? g.getAttribute('data-genre'), cx: Number(c.getAttribute('cx')), cy: Number(c.getAttribute('cy')), r: Number(c.getAttribute('r')),
  })));
  for (const c of circles.filter((one) => one.genre === genre)) {
    for (let a = 0; a < 96; a++) {
      const far = c.r * [0.5, 0.7, 0.9][Math.floor(a / 32)]!;
      const px = c.cx + far * Math.cos((a * Math.PI) / 16);
      const py = c.cy + far * Math.sin((a * Math.PI) / 16);
      const nearest = circles.filter((o) => Math.hypot(o.cx - px, o.cy - py) <= o.r).sort((p, q) => Math.hypot(p.cx - px, p.cy - py) - Math.hypot(q.cx - px, q.cy - py))[0];
      const [sx, sy] = [x + k * px, y + k * py];
      if (nearest?.genre !== genre || sx < 0 || sy < 0 || sx > 904 || sy > 687) continue;
      if (songs.some(([qx, qy]) => Math.hypot(qx - sx, qy - sy) < 40) || names.some(([qx, qy]) => Math.hypot(x + k * qx - sx, y + k * qy - sy) < 30)) continue;
      if (titles.some(([qx, qy]) => Math.abs(qx - sx) < 60 && Math.abs(qy - sy) < 28)) continue;
      return [sx, sy];
    }
  }
  throw new Error(`no empty spot in ${genre}`);
}
/** Whether an area of the genre, as far as it lies in the graph, is in view and fills it one way or the other. */
const seesArea = (genre: GenreId) => {
  const { x, y, k } = zoomOf();
  return all('.genre-group').filter((g) => g.getAttribute('data-genre') === genre).some((g) => {
    const circles = [...g.children].map((c) => ['cx', 'cy', 'r'].map((n) => Number(c.getAttribute(n))) as [number, number, number]);
    const left = x + k * Math.max(0, Math.min(...circles.map(([cx, , r]) => cx - r)));
    const right = x + k * Math.min(904, Math.max(...circles.map(([cx, , r]) => cx + r)));
    const top = y + k * Math.max(0, Math.min(...circles.map(([, cy, r]) => cy - r)));
    const bottom = y + k * Math.min(687, Math.max(...circles.map(([, cy, r]) => cy + r)));
    return left >= -1 && top >= -1 && right <= 905 && bottom <= 688 && (k > 3.99 || right - left > 860 || bottom - top > 640);
  });
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(async () => {
  // d3 keeps one timer for all graphs: one that never came would hold up the next test.
  await wait(5000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('누르기 전 미리 보기', () => {
  const rest = async (id: string, ms = EFFECT_REST_MS + 20) => {
    pointer('pointermove', ...place(card(id)));
    await wait(ms);
  };
  const line = () => $('.tooltip .effect-line')?.textContent ?? null;
  const expected = (id: string, history = HISTORY) => {
    const p = pool({ history, taste: PROFILE } as never);
    const r = createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts, relations: p.relations });
    const run = (h: string[]) => r.recommend(PROFILE as never, h, DEFAULT_SETTINGS).recommendations;
    return effectOf(run(history), run([...history, id]));
  };
  const grey = () => looks('song').filter((id) => !HISTORY.includes(id!)) as string[];
  /** A song that changes the five. */
  const changing = () => grey().find((id) => expected(id).come.length > 0)!;

  it('says it in words', () => {
    const r = (...ids: string[]) => ids.map((id, i) => ({ id, rank: i + 1 }));
    expect(effectOf(r('a', 'b', 'c'), r('d', 'a', 'e'))).toEqual({ come: [{ id: 'd', rank: 1 }, { id: 'e', rank: 3 }], go: ['b', 'c'], reordered: false });
    expect(effectText(effectOf(r('a', 'b', 'c'), r('d', 'a', 'e')))).toBe('들으면 추천 2곡이 바뀌어요 (예상)');
    expect(effectText(effectOf(r('a', 'b'), r('a', 'b')))).toBe('추천이 그대로예요 (예상)');
    expect(effectText(effectOf(r('a', 'b'), r('b', 'a')))).toBe('들으면 추천 순서만 바뀌어요 (예상)');
  });

  it('shows after a rest what listening would change, and records, saves and sends nothing', async () => {
    const api = await open();
    await whole();
    const before = saved();
    const calls = api.calls.length;
    const id = changing();
    await rest(id, EFFECT_REST_MS - 60);
    expect(all('.effect-come')).toHaveLength(0);
    await wait(100);
    const effect = expected(id);
    expect(all('.effect-come').map((g) => [g.getAttribute('data-id'), Number(g.textContent)])).toEqual(effect.come.map((r) => [r.id, r.rank]));
    expect(all('.card[data-going]').map((c) => c.getAttribute('data-key')).sort()).toEqual([...effect.go].sort());
    expect(line()).toBe(effectText(effect));
    expect(card(id).getAttribute('aria-description')).toBe(effectText(effect));
    expect(card(effect.come[0]!.id).classList.contains('keep-lit')).toBe(true);
    await wait(5000);
    expect([saved(), api.calls.length]).toEqual([before, calls]);
    pointer('pointerleave', 0, 0);
    expect([all('.effect-come').length, all('[data-going], [aria-description], .keep-lit').length]).toEqual([0, 0]);
  });

  it('the keyboard focus gives it too, in the description of the song', async () => {
    await open();
    const key = (k: string) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const id = changing();
    // jsdom only guesses at :focus-visible.
    const { matches } = Element.prototype;
    const guess = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? document.activeElement === this : matches.call(this, selector);
    });
    card(id).focus();
    await wait(EFFECT_REST_MS + 50);
    expect(card(id).getAttribute('aria-description')).toBe(effectText(expected(id)));
    expect(line()).toBe(effectText(expected(id)));
    key('Escape');
    expect(card(id).hasAttribute('aria-description')).toBe(false);
    guess.mockRestore();
  });

  it('ends at once on a press, a zoom, a drag and a new scene', async () => {
    const api = await open();
    await whole();
    const id = changing();
    const shows = () => all('.effect-come').length > 0;
    await rest(id);
    expect(shows()).toBe(true);
    canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -200, clientX: 300, clientY: 300 }));
    expect(shows()).toBe(false);
    await wait(500);
    await whole();
    pointer('pointerleave', 0, 0);
    await rest(id);
    expect(shows()).toBe(true);
    pointer('pointerdown', ...place(card(id)));
    expect(shows()).toBe(false);
    pointer('pointermove', 500, 500, 'mouse', window);
    pointer('pointerup', 500, 500, 'mouse', window);
    pointer('pointerleave', 0, 0);
    await rest(id);
    expect(shows()).toBe(true);
    category('K-pop').click();
    expect(shows()).toBe(false);
    category('종합').click();
    pointer('pointerleave', 0, 0);
    await rest(id);
    await click(...place(card(id)));
    expect(shows()).toBe(false);
    // While the answer is on its way the five are about to change: nothing is said.
    const other = grey().find((g) => g !== id)!;
    api.hold.add('pool');
    await rest(other, EFFECT_REST_MS + PRESS_QUIET_MS);
    expect(line()).toBeNull();
  });

  it('not for a recommendation, the latest song, a finger or the old formula', async () => {
    await open();
    await whole();
    for (const id of [rows()[0]!, HISTORY.at(-1)!]) {
      await rest(id);
      expect(line()).toBeNull();
    }
    pointer('pointerleave', 0, 0);
    pointer('pointermove', ...place(card(changing())), 'touch');
    await wait(1000);
    expect(line()).toBeNull();
    byText('옛 공식과 비교').click();
    byText('옛 공식').click();
    await whole();
    await rest(looks('song').find((id) => !HISTORY.includes(id!))!);
    expect(line()).toBeNull();
  });
});

describe('장르 영역 누르기', () => {
  it('finds the area of the nearest song, the same area in another scene, and the view it fills', () => {
    const group = (genre: GenreId, ids: string[], x: number) => ({ genre, ids, circles: ids.map((_, i) => ({ x: x + i * 40, y: 100, r: 40 })), top: { x, y: 60 } });
    const [a, b, c] = [group('rock', ['a', 'b', 'c'], 100), group('jazz', ['d', 'e', 'f'], 210), group('rock', ['g', 'h', 'i', 'j'], 500)];
    expect(areaAt([a, b, c], { x: 190, y: 100 })).toBe(a);
    expect(areaAt([a, b, c], { x: 200, y: 100 })).toBe(b);
    expect(areaAt([a, b, c], { x: 400, y: 300 })).toBeNull();
    expect(sameArea([a, b, c], 'rock', ['b'])).toBe(a);
    expect(sameArea([a, b, c], 'rock', [])).toBe(c);
    expect(sameArea([a, b, c], 'pop', ['b'])).toBeNull();
    const view = fitView(a, { width: 900, height: 600 });
    expect(view.k).toBe(4);
    expect(view.x + view.k * 60).toBeGreaterThanOrEqual(0);
    const wide = { ...a, circles: [{ x: 0, y: 0, r: 40 }, { x: 900, y: 600, r: 40 }] };
    expect(fitView(wide, { width: 900, height: 600 })).toEqual({ k: 1, x: 0, y: 0 });
  });

  it.each([['with motion', false], ['with reduced motion', true]])('chooses the genre and fills the view; again goes back, %s', async (_, reduced) => {
    await open(HISTORY, { reduced });
    await wait(500);
    await whole();
    await click(...spotIn('kpop'));
    expect(chosen()).toEqual(['K-pop']);
    await wait(AREA_MS + 1000);
    expect(seesArea('kpop')).toBe(true);
    const near = zoomOf().k;
    expect(near).toBeGreaterThan(1);
    await click(...spotIn('kpop'));
    expect(chosen()).toEqual(['종합']);
    await wait(2000);
    expect(zoomOf().k).toBeCloseTo(HOME, 2);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).history).toEqual(HISTORY);
  });

  it('fits the area again when more songs of the genre changed the scene, but not after the person moved the view', async () => {
    for (const moved of [false, true]) {
      localStorage.clear();
      const api = await open();
      await whole();
      api.hold.add('pool');
      await click(...spotIn('jazz'));
      await wait(AREA_MS + 100);
      if (moved) {
        canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, clientX: 300, clientY: 300 }));
        await wait(400);
      }
      const view = zoomOf();
      api.open('pool')[0]!.resolve();
      await wait(AREA_MS + 1000);
      expect(all('.card').length).toBeGreaterThan(35);
      if (moved) expect(zoomOf()).toEqual(view);
      else expect(seesArea('jazz')).toBe(true);
    }
  });

  it('a press during the flight does not stop it, and a listen keeps the ratio', async () => {
    await open(HISTORY, { reduced: false });
    await wait(500);
    await whole();
    const spot = spotIn('kpop');
    await click(...spot);
    await wait(150);
    // The other half of a double click: it chooses nothing, but d3 stops the view for it.
    await click(...spot);
    expect(chosen()).toEqual(['K-pop']);
    await wait(AREA_MS + 600);
    expect(seesArea('kpop')).toBe(true);
    const { k } = zoomOf();
    const id = looks('song').find((one) => KPOP.some((s) => s.id === one) && !HISTORY.includes(one!))!;
    press(card(id));
    await wait(3000);
    expect(zoomOf().k).toBeCloseTo(k, 5);
    category('종합').click();
    await wait(2000);
    expect(zoomOf().k).toBeCloseTo(HOME, 2);
  });

  it('a choice in the bar takes the view along only while it lies on an area', async () => {
    await open();
    await whole();
    category('K-pop').click();
    await wait(1000);
    expect(zoomOf().k).toBe(1);
    category('종합').click();
    await wait(1000);
    expect(zoomOf().k).toBe(1);
    await click(...spotIn('rock'));
    await wait(1000);
    category('K-pop').click();
    await wait(1000);
    expect(seesArea('kpop')).toBe(true);
  });

  it('works with a finger and on the name; not outside, after a drag, or with the areas switched off', async () => {
    await open();
    await whole();
    await click(...spotIn('kpop'), 'touch');
    expect(chosen()).toEqual(['K-pop']);
    category('종합').click();
    await wait(1000);
    await whole();
    const label = all('.genre-label').find((n) => n.getAttribute('data-genre') === 'rock')!;
    await wait(600);
    await click(place(label)[0], place(label)[1] - 4);
    expect(chosen()).toEqual(['록']);
    category('종합').click();
    await wait(1000);
    await whole();
    const [x, y] = spotIn('kpop');
    pointer('pointermove', x + 1, y);
    pointer('pointermove', x, y);
    expect(canvas().getAttribute('data-area')).toBe('kpop');
    expect(all('.genre-group[data-hover]').map((g) => g.getAttribute('data-genre'))).toEqual(['kpop']);
    await wait(600);
    pointer('pointerdown', x, y);
    pointer('pointermove', x + 40, y, 'mouse', window);
    pointer('pointerup', x + 40, y, 'mouse', window);
    expect(chosen()).toEqual(['종합']);
    byText('장르 영역').click();
    expect(canvas().hasAttribute('data-area')).toBe(false);
    await wait(600);
    await click(x, y);
    expect(chosen()).toEqual(['종합']);
  });

  it('only zooms while comparing', async () => {
    await open();
    byText('옛 공식과 비교').click();
    await whole();
    await click(...spotIn('kpop'));
    await wait(1000);
    expect(seesArea('kpop')).toBe(true);
    expect($('.recommendations h2').textContent).toBe('공식 비교');
    await click(...spotIn('kpop'));
    await wait(1500);
    expect(zoomOf().k).toBeCloseTo(HOME, 2);
  });
});

describe('취향 되감기', () => {
  const slider = () => $<HTMLInputElement>('.rewind input');
  const to = async (n: number) => {
    slider().value = String(n);
    slider().dispatchEvent(new Event('input', { bubbles: true }));
    await wait(300);
  };
  const isOpen = () => !$('.rewind').hidden;
  const begin = async () => {
    byText('추천 변화 보기').click();
    await flush();
  };
  const words = () => $('.rewind-step').textContent;
  const five = (n: number) => {
    const p = pool({ history: HISTORY } as never);
    return createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts, relations: p.relations })
      .recommend(PROFILE as never, HISTORY.slice(0, n), DEFAULT_SETTINGS).recommendations.map((r) => r.id);
  };

  it('shows the graph and the five after so many listens; nothing is saved or sent, and closing brings now back', async () => {
    const api = await open();
    const now = rows();
    const before = saved();
    const calls = api.calls.length;
    await begin();
    expect([isOpen(), $('.below-tree').hidden]).toEqual([true, true]);
    expect(document.activeElement).toBe(slider());
    expect(slider().getAttribute('aria-valuetext')).toBe('지금, 6번째: rock 102 - 가수 102');
    expect($('.rewind .note').textContent).toBe(REWIND_TEXTS.honest);
    expect(rows()).toEqual(now);
    for (const n of [3, 1, 5]) {
      await to(n);
      expect(rows()).toEqual(five(n));
      expect(card(HISTORY[n - 1]!).hasAttribute('data-latest')).toBe(true);
      expect(all('.card[data-heard]')).toHaveLength(new Set(HISTORY.slice(0, n)).size);
      expect(slider().getAttribute('aria-valuetext')).toBe(words());
    }
    await to(0);
    expect(words()).toBe('가입 직후');
    expect(all('.card[data-heard]')).toHaveLength(0);
    // No cover is asked for that was not there before.
    for (const img of all('.recommendations img')) expect(now.some((id) => img.getAttribute('src')!.includes(id))).toBe(true);
    byText('닫기').click();
    await wait(400);
    expect([isOpen(), $('.below-tree').hidden]).toEqual([false, false]);
    expect(rows()).toEqual(now);
    expect(document.activeElement).toBe(byText('추천 변화 보기'));
    expect([saved(), api.calls.length]).toEqual([before, calls]);
  });

  it('songs, adjustments, categories and settings rest', async () => {
    const api = await open();
    await begin();
    await to(4);
    const before = [saved(), rows().join(), api.calls.length];
    press(card(looks('song').find((id) => !HISTORY.includes(id!))!));
    press(card(rows()[0]!));
    press(card('@me'));
    $('.rec-row').click();
    all('.rec-tool').forEach((b) => b.click());
    all('.categories button').forEach((b) => b.click());
    $('.recommendations > .balance').click();
    await wait(2000);
    expect([saved(), rows().join(), api.calls.length]).toEqual(before);
    expect($('.recommendations').hidden).toBe(false);
    expect(all('.rec-tool, .category').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect($<HTMLInputElement>('#setting-alpha').disabled).toBe(true);
    expect(card(rows()[0]!).getAttribute('aria-label')).not.toContain('누르면');
    byText('닫기').click();
    expect(all('.category').some((b) => b.hasAttribute('aria-disabled'))).toBe(false);
    expect(card(rows()[0]!).getAttribute('aria-label')).toContain('누르면');
  });

  it('▶ plays the steps to now and stops there; ❚❚ and the slider stop it', async () => {
    await open();
    await begin();
    $('.rewind-play').click();
    expect(words()).toBe('가입 직후');
    await wait(REWIND_STEP_MS + 10);
    expect(words()).toContain('1번째');
    await wait(REWIND_STEP_MS);
    $('.rewind-play').click();
    await wait(REWIND_STEP_MS * 3);
    expect(words()).toContain('2번째');
    $('.rewind-play').click();
    await wait(REWIND_STEP_MS * 5);
    expect(words()).toContain('6번째');
    expect($('.rewind-play').getAttribute('aria-label')).toBe(REWIND_TEXTS.play);
    $('.rewind-play').click();
    await to(3);
    await wait(REWIND_STEP_MS * 3);
    expect(words()).toContain('3번째');
  });

  it('plays at most the last 30, passes over songs that are not in the pool and says how many are missing', async () => {
    const old = Array.from({ length: 20 }, (_, i) => songId(900 + i));
    const known = [...ROCK, ...KPOP].map((s) => s.id);
    await open([...old, ...known]);
    await begin();
    expect($('.rewind .note').textContent).toContain(REWIND_TEXTS.missing(20));
    $('.rewind-play').click();
    expect(slider().value).toBe('16');
    expect(words()).toContain(REWIND_TEXTS.skipped);
    await wait(REWIND_STEP_MS + 10);
    expect(slider().value).toBe('21');
  });

  it('keeps the zoom from step to step', async () => {
    await open();
    byText('+').click();
    await wait(500);
    const { k } = zoomOf();
    await begin();
    for (const n of [2, 5, 0]) {
      await to(n);
      expect(zoomOf().k).toBe(k);
    }
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(400);
    expect(isOpen()).toBe(false);
    expect(zoomOf().k).toBe(k);
  });

  it('a pending answer brings now back, also when it fails', async () => {
    for (const fails of [false, true]) {
      localStorage.clear();
      const api = await open();
      api.hold.add('pool');
      const id = looks('song').find((one) => !HISTORY.includes(one!))!;
      press(card(id));
      await wait(PRESS_QUIET_MS + 50);
      await begin();
      await to(2);
      expect(isOpen()).toBe(true);
      if (fails) api.open('pool')[0]!.reject(offline);
      else api.open('pool')[0]!.resolve();
      await wait(500);
      expect(isOpen()).toBe(false);
      expect(card(id).hasAttribute('data-latest')).toBe(true);
      expect(all('.card[data-heard]')).toHaveLength(HISTORY.length + 1);
    }
  });

  it('another tab, an undo, the profile menu and the deletion end it correctly', async () => {
    await open();
    const again = async () => {
      await begin();
      await to(1);
      expect(isOpen()).toBe(true);
    };
    const gone = rows()[0]!;
    $('.rec-remove').click();
    await again();
    byText(TEXTS.undo).click();
    await wait(400);
    expect([isOpen(), rows()[0]]).toEqual([false, gone]);

    await again();
    const other = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    other.history.push(JAZZ[2]!.id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(other));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await wait(1000);
    expect([isOpen(), card(JAZZ[2]!.id).hasAttribute('data-latest')]).toEqual([false, true]);

    await again();
    byText('취향 다시 고르기') ?? $('.profile button').click();
    all('button').find((b) => b.textContent === '취향 다시 고르기')!.click();
    expect(isOpen()).toBe(false);
    document.querySelector('.signup')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(1000);

    await again();
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await wait(100);
    expect(isOpen()).toBe(false);
    expect(document.querySelector('.signup')).not.toBeNull();
  });

  it('without listens the button gives the reason', async () => {
    await open([]);
    expect(byText('추천 변화 보기').getAttribute('aria-disabled')).toBe('true');
    await begin();
    expect(isOpen()).toBe(false);
    expect($('.notice').textContent).toContain(REWIND_TEXTS.none);
  });
});

it('the search for more songs of a genre is told in the panel too, once for screen readers', async () => {
  const api = await open();
  api.hold.add('pool');
  category('재즈').click();
  await wait(400);
  expect($('.panel-line').textContent).toBe('재즈 노래를 더 찾고 있어요');
  expect($('.panel-line').hidden).toBe(false);
  expect($('.recommendations h2').nextElementSibling).toBe($('.panel-line'));
  expect($('.panel-line').getAttribute('aria-hidden')).toBe('true');
  expect($('.working').getAttribute('role')).toBe('status');
  api.open('pool')[0]!.resolve();
  await wait(400);
  expect($('.panel-line').hidden).toBe(true);
});

describe('what a blind tester stumbled over', () => {
  /** An empty place of the scene in an area of the genre, this far from the edge of a song. */
  const near = (id: string, by: number): [number, number] => {
    const [x, y] = place(card(id));
    const r = Number(card(id).querySelector('.box')!.getAttribute('r'));
    const others = all('.card').filter((c) => c !== (card(id) as unknown)).map((c) => place(c));
    const spots = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).map((a) => [x + (r + by) * Math.cos(a), y + (r + by) * Math.sin(a)] as [number, number]);
    return spots.sort((p, q) => Math.min(...others.map(([ox, oy]) => Math.hypot(ox - q[0], oy - q[1]))) - Math.min(...others.map(([ox, oy]) => Math.hypot(ox - p[0], oy - p[1]))))[0]!;
  };

  it('a missed click on a song, and a click between quick presses, do not choose a genre; its name can still be pressed', async () => {
    const api = await open();
    await whole();
    const song = looks('song').find((id) => KPOP.some((s) => s.id === id) && !HISTORY.includes(id!))!;
    const empty = spotIn('kpop');
    const label = place(all('.genre-label').find((n) => n.getAttribute('data-genre') === 'kpop')!);
    await click(...near(song, 18));
    expect(chosen()).toEqual(['종합']);
    await wait(600);
    api.hold.add('pool');
    await click(...place(card(song)));
    await wait(600);
    // Waiting for the answer, however long it takes.
    await click(...empty);
    await wait(2000);
    await click(...empty);
    expect(chosen()).toEqual(['종합']);
    expect(zoomOf().k).toBe(1);
    await wait(600);
    await click(label[0], label[1] - 4);
    expect(chosen()).toEqual(['K-pop']);
  });

  it('songs beyond the first view bring it to them, together with ME; the view of the person stays', async () => {
    const node = (id: string, x: number, y: number): SceneNode => ({
      id, x, y, latest: false, heard: false, role: id === '@me' ? 'me' : 'song', rank: null, taste: false, depth: id === '@me' ? 0 : 1, onPath: false, room: 1,
      parent: id === '@me' ? null : '@me', dashed: false, origin: id === '@me' ? null : 'taste', weight: 0.5, closeness: 0.5,
    });
    const scene = { width: 900, height: 600, nodes: [node('@me', 450, 300), node('near', 500, 250), node('far', 15, 80), node('low', 60, 300), node('right', 890, 590)] };
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const make = async () => {
      const tree = createTree({
        song: (id) => ({ id, title: id, artist: '가수' }), name: () => '지원', reason: () => null, onPress: () => {}, onResize: () => {}, isNarrow: () => false,
      });
      document.body.replaceChildren(tree.el, tree.controls);
      tree.update(scene, 'none');
      await wait(500);
      return tree;
    };
    const seen = (...ids: string[]) => ids.every((id) => {
      const [x, y] = place(card(id));
      return x >= 0 && y >= 0 && x <= 900 && y <= 600;
    });
    const tree = await make();
    const first = zoomOf();
    tree.showSongs(['near']);
    await wait(1000);
    expect([zoomOf(), tree.isFitted()]).toEqual([first, false]);
    expect(seen('far')).toBe(false);
    tree.showSongs(['far', 'low']);
    await wait(1000);
    expect([seen('far', 'low', '@me'), tree.isFitted()]).toEqual([true, true]);
    expect(zoomOf().k).toBeGreaterThan(1.2);
    // The other corner of the graph: only the whole of it holds them all.
    tree.showSongs(['far', 'right']);
    await wait(1000);
    expect([seen('far', 'right', '@me'), tree.isFitted()]).toEqual([true, true]);
    tree.showSongs(['near']);
    await wait(1000);
    expect([+zoomOf().k.toFixed(3), tree.isFitted()]).toEqual([+HOME.toFixed(3), false]);
    canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500, clientX: 800, clientY: 500 }));
    await wait(500);
    const own = zoomOf();
    tree.showSongs(['far', 'low']);
    await wait(1000);
    expect([zoomOf(), tree.isFitted()]).toEqual([own, false]);
  });

  it('a choice in the bar keeps the zoom of the person', async () => {
    await open();
    canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500, clientX: 10, clientY: 10 }));
    await wait(500);
    const own = zoomOf();
    for (const name of ['K-pop', '록', '종합']) {
      category(name).click();
      await wait(1500);
      expect(zoomOf()).toEqual(own);
    }
  });

  it('the heading does not promise five songs while there are fewer', async () => {
    const api = await open();
    const heading = () => $('.recommendations h2').textContent;
    api.hold.add('pool');
    category('재즈').click();
    await flush();
    expect(rows().length).toBeLessThan(5);
    expect(heading()).toBe('재즈 추천');
    api.open('pool')[0]!.resolve({ ...pool({ history: HISTORY } as never), genre: { id: 'jazz', songs: [], edges: [], relations: [], listenCounts: {}, without: [] } });
    await wait(500);
    expect(heading()).toBe(`재즈 추천 ${rows().length}곡`);
    category('종합').click();
    expect(heading()).toBe('추천 5곡');
  });

  it('an undo leaves the page where it is', async () => {
    await open();
    $('.rec-remove').click();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    byText(TEXTS.undo).focus();
    focus.mockClear();
    byText(TEXTS.undo).click();
    expect(focus.mock.calls.length).toBeGreaterThan(0);
    for (const [options] of focus.mock.calls) expect(options).toEqual({ preventScroll: true });
    focus.mockRestore();
  });

  it('the legend explains the dashed circles, and the hint names the white songs', async () => {
    await open();
    expect($('.legend .key-come').parentElement!.textContent).toContain('새로 추천될 곡');
    expect($('.rule').textContent).toContain('흰색');
  });
});
