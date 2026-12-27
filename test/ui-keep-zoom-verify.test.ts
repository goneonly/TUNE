// @vitest-environment jsdom
/**
 * Independent check of "a listen keeps the zoom": every way to listen in every state of the view, and random mixes of both,
 * against a small model in which only the person's own zoom changes the ratio. The clock is faked before d3 loads, so its transitions run on it too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_SHARE } from '../src/ui/tree';
import { $, all, byText, card, fakeApi, offline, S, songId, startSignedUp, stored, wait, type FakeApi } from './ui-stub';

vi.hoisted(() => { vi.useFakeTimers(); });
vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const HOME = 1 / HOME_SHARE;
const W = 904;
const H = 687;
const FAR = songId(200);
const canvas = () => $<SVGSVGElement>('svg.tree');
const view = () => ({ ...(canvas() as unknown as { __zoom: { k: number; x: number; y: number } }).__zoom });
const send = (type: string, target: EventTarget, x: number, y: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(e, { view: { value: window }, pointerType: { value: 'mouse' } });
  target.dispatchEvent(e);
};
const moveMouse = (x: number, y: number) => send('pointermove', canvas(), x, y);
const leave = () => canvas().dispatchEvent(new MouseEvent('pointerleave'));
const wheel = (deltaY: number, x = 300, y = 300) =>
  canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX: x, clientY: y }));
/** The button goes down, the mouse moves by `by` px, and the button goes up. */
const mouse = (el: Element, x: number, y: number, by = 0) => {
  send('pointerdown', el, x, y);
  send('mousedown', el, x, y);
  if (by) {
    send('pointermove', el, x + by, y);
    send('mousemove', window, x + by, y);
  }
  send('pointerup', el, x + by, y);
  send('mouseup', window, x + by, y);
  send('click', el, x + by, y);
};
const drawn = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const visible = ([x, y]: [number, number]) => x >= 0 && y >= 0 && x <= W && y <= H;
const pressMouse = (id: string, by = 0) => mouse(card(id), ...drawn(id), by);
async function pick(api: FakeApi, id: string, title: string): Promise<void> {
  api.handlers.search = () => ({ songs: [{ id, title, artist: '가수' }], artists: [] });
  const input = $<HTMLInputElement>('header input');
  input.focus();
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.value = title;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(1500);
  all('[role="option"]').find((o) => o.textContent!.includes(title))!.parentElement!.querySelector<HTMLElement>('.search-heard')!.click();
}
/** The latest song stays at `at`, or as near as the edges of the graph allow. */
function expectPlace(id: string, at: [number, number]): void {
  const { k, x, y } = view();
  const now = drawn(id);
  const clampedX = Math.abs(x) < 0.01 || Math.abs(x - W * (1 - k)) < 0.01;
  const clampedY = Math.abs(y) < 0.01 || Math.abs(y - H * (1 - k)) < 0.01;
  if (!clampedX) expect(now[0]).toBeCloseTo(at[0], 0);
  if (!clampedY) expect(now[1]).toBeCloseTo(at[1], 0);
  expect(visible(now)).toBe(true);
}
const expectInside = (id: string) => {
  const [x, y] = drawn(id);
  const { k, x: vx, y: vy } = view();
  // Only at the end of the graph a song may be nearer to the edge than the margin.
  if (vx < -0.01) expect(x).toBeGreaterThanOrEqual(69.9);
  if (vx > W * (1 - k) + 0.01) expect(x).toBeLessThanOrEqual(W - 69.9);
  if (vy < -0.01) expect(y).toBeGreaterThanOrEqual(69.9);
  if (vy > H * (1 - k) + 0.01) expect(y).toBeLessThanOrEqual(H - 69.9);
  expect(visible([x, y])).toBe(true);
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

interface State { name: string; k: number | null; follows: boolean; set(): void | Promise<void> }
const STATES: State[] = [
  { name: '75%, no mouse', k: HOME, follows: true, set() {} },
  { name: '75%, mouse at the edge', k: HOME, follows: true, set: () => moveMouse(2, 2) },
  { name: '75%, mouse gone again', k: HOME, follows: true, set: async () => { moveMouse(2, 2); await wait(400); leave(); } },
  { name: '전체 보기', k: 1, follows: true, set: () => byText('전체 보기').click() },
  { name: '+', k: HOME * 1.6, follows: false, set: () => byText('+').click() },
  { name: '−', k: 1, follows: false, set: () => byText('−').click() },
  { name: 'max zoom', k: 8, follows: false, set: () => { for (let i = 0; i < 6; i++) byText('+').click(); } },
  { name: 'wheel', k: null, follows: false, set: () => { wheel(-400, 500, 300); } },
  { name: 'drag', k: HOME, follows: false, set: () => mouse(canvas(), 300, 300, 40) },
];
const LISTENS: { name: string; run(api: FakeApi): void | Promise<void>; id: string | null; slip?: number }[] = [
  { name: 'a press', id: S.s07, run: () => pressMouse(S.s07) },
  { name: 'an unsteady press', id: S.s07, slip: 3, run: () => pressMouse(S.s07, 3) },
  { name: 'a song from search that is in the graph', id: S.s09, run: (api) => pick(api, S.s09, '곡 s09') },
  { name: 'a song from search that is new', id: FAR, run: (api) => { api.catalog.set(FAR, { id: FAR, title: '먼 노래', artist: '가수' }); return pick(api, FAR, '먼 노래'); } },
  { name: 'Enter', id: S.s08, run: () => { card(S.s08).focus(); card(S.s08).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); } },
  { name: 'quick presses', id: S.s10, run: async () => { for (const id of [S.s07, S.s08, S.s10]) { card(id).dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(100); } } },
  { name: 'a press that fails and counts', id: S.s07, run: (api) => { api.handlers.pool = () => { throw offline; }; pressMouse(S.s07); } },
  { name: 'a song from search that is taken back', id: null, run: (api) => { api.handlers.pool = () => { throw offline; }; return pick(api, FAR, '먼 노래'); } },
  { name: 'a song nobody knows', id: null, run: (api) => pick(api, FAR, '먼 노래') },
];

describe.each([['motion', false], ['reduced motion', true]])('every listen in every view, %s', (_, reduced) => {
  for (const state of STATES) {
    it.each(LISTENS)(`${state.name}: $name`, async ({ run, id, slip = 0 }) => {
      const api = fakeApi();
      await startSignedUp([], reduced, api);
      await state.set();
      await wait(1000);
      const before = view();
      if (state.k !== null) expect(before.k).toBeCloseTo(state.k, 6);
      // The lens moves songs near the mouse, so places are compared only without it.
      const at = id && document.contains(card(id)) ? drawn(id) : null;
      // The view goes along with the hand while the button is down.
      if (at) at[0] += slip;
      await run(api);
      await wait(4000);
      expect(all('.card[data-pending]')).toHaveLength(0);
      expect(stored().history.at(-1)).toBe(id ?? undefined);
      const after = view();
      expect(after.k).toBeCloseTo(before.k, 6);
      expect(['+', '−', '전체 보기'].map((t) => byText(t).getAttribute('aria-disabled') === 'true')).toEqual([after.k >= 8, after.k <= 1, after.k <= 1]);
      if (!state.follows && id) {
        expect(canvas().hasAttribute('data-zoomed')).toBe(after.k > 1);
        if (at && visible(at)) expectPlace(id, at);
        else expectInside(id);
      } else if (id === null && !state.follows) {
        expect(after.x).toBeCloseTo(before.x, 4);
        expect(after.y).toBeCloseTo(before.y, 4);
      }
      moveMouse(W, H);
      await wait(1500);
      if (state.follows) expect(view().x).toBeCloseTo(W * (1 - after.k), 0);
      else expect(view()).toEqual(after);
    });
  }
});

describe('the first frame of the new graph', () => {
  it.each(STATES)('$name: every song is still where it was, and glides from there', async ({ set }) => {
    const api = fakeApi();
    await startSignedUp([S.s08], false, api);
    await set();
    await wait(1000);
    api.hold.add('pool');
    card(S.s07).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wait(800);
    const ids = all('.card').map((c) => c.getAttribute('data-key')!);
    const before = ids.map(drawn);
    api.open('pool')[0]!.resolve();
    // No time passes: this is what the first frame shows.
    await wait(0);
    expect(card(S.s07).hasAttribute('data-latest')).toBe(true);
    ids.map(drawn).forEach((at, i) => {
      expect(Math.hypot(at[0] - before[i]![0], at[1] - before[i]![1]), ids[i]).toBeLessThan(0.1);
    });
    await wait(3000);
    // The areas of the genres are drawn with the same view.
    expect($('.genre-groups').getAttribute('transform')).toContain(`scale(${view().k.toFixed(4)})`);
  });
});

it('a retry after a taken-back song keeps the ratio and brings the song into view', async () => {
  const api = fakeApi();
  await startSignedUp([S.s07], false, api);
  wheel(-700, 60, 60);
  await wait(500);
  const { k } = view();
  const works = api.handlers.pool;
  api.handlers.pool = () => { throw offline; };
  api.catalog.set(FAR, { id: FAR, title: '먼 노래', artist: '가수' });
  await pick(api, FAR, '먼 노래');
  await wait(3000);
  expect(stored().history).toEqual([S.s07]);
  api.handlers.pool = works;
  $('.problem button').click();
  await wait(4000);
  expect(stored().history).toEqual([S.s07, FAR]);
  expect(view().k).toBe(k);
  expectInside(FAR);
});

it('a listen from the details keeps the ratio although the details moved the view', async () => {
  await startSignedUp([], false);
  wheel(-700, 60, 60);
  await wait(500);
  const { k } = view();
  $('.recs .rec-row').click();
  await wait(500);
  expect(view().k).toBeCloseTo(k, 9);
  byText('이 곡 들었어요').click();
  await wait(4000);
  expect(stored().history).toHaveLength(1);
  expect(view().k).toBeCloseTo(k, 9);
});

describe('a click while the zoom is still on its way', () => {
  it.each([['+', HOME * 1.6], ['−', 1], ['전체 보기', 1]])('%s goes on to the ratio asked for, so that no later listen has to', async (text, k) => {
    for (const slip of [0, 3]) {
      localStorage.clear();
      await startSignedUp([], false);
      byText(text).click();
      await wait(60);
      mouse(canvas(), 5, 5, slip);
      await wait(1000);
      expect(view().k).toBeCloseTo(k, 6);
      pressMouse(S.s07);
      await wait(4000);
      expect(view().k).toBeCloseTo(k, 6);
    }
  });

  it('a drag still ends it where it is', async () => {
    await startSignedUp([], false);
    byText('+').click();
    await wait(60);
    mouse(canvas(), 300, 300, 40);
    const { k } = view();
    expect(k).toBeGreaterThan(HOME);
    expect(k).toBeLessThan(HOME * 1.6 - 0.01);
    await wait(1000);
    expect(view().k).toBe(k);
    pressMouse(S.s07);
    await wait(4000);
    expect(view().k).toBeCloseTo(k, 9);
  });
});

describe('zooms that follow each other at once', () => {
  it('+ right after the wheel is no turn of the wheel: a listen on its way still gets the whole step', async () => {
    await startSignedUp([], false);
    wheel(-200);
    const { k } = view();
    await wait(30);
    byText('+').click();
    await wait(60);
    expect(view().k).toBeLessThan(k * 1.6 - 0.01);
    pressMouse(S.s07);
    await wait(4000);
    expect(view().k).toBeCloseTo(k * 1.6, 6);
  });

  it('the wheel ends a − that began between two turns of it', async () => {
    await startSignedUp([], false);
    wheel(-400);
    await wait(30);
    byText('−').click();
    await wait(30);
    wheel(-100);
    const { k } = view();
    await wait(1000);
    expect(view().k).toBe(k);
  });

  // At 100% the glide has nothing to do until the + has moved the view, so it depends on the moment in the frame.
  it.each([0, 4, 8, 12, 16, 20, 40])('전체 보기 ends a + that began %i ms ago', async (ms) => {
    await startSignedUp([], false);
    byText('전체 보기').click();
    await wait(1003);
    moveMouse(400, 300);
    await wait(500);
    moveMouse(500, 300);
    byText('+').click();
    await wait(ms);
    byText('전체 보기').click();
    await wait(1000);
    expect(view().k).toBe(1);
  });
});

it('전체 보기 comes although the mouse rests on the graph, and a listen changes nothing about it', async () => {
  await startSignedUp([], false);
  // The lens is there and the mouse has stopped in it.
  for (const x of [400, 401, 402]) {
    moveMouse(x, 300);
    await wait(300);
  }
  byText('전체 보기').click();
  await wait(1000);
  expect(view().k).toBe(1);
  pressMouse(S.s07);
  await wait(4000);
  expect(view().k).toBe(1);
});

it('a taken-back song leaves the view alone, also when the latest listen is out of sight', async () => {
  const api = fakeApi();
  await startSignedUp([S.s07], false, api);
  const [x, y] = drawn(S.s07);
  wheel(-900, x < W / 2 ? W - 20 : 20, y < H / 2 ? H - 20 : 20);
  await wait(500);
  expect(visible(drawn(S.s07))).toBe(false);
  const before = view();
  api.handlers.pool = () => { throw offline; };
  await pick(api, FAR, '먼 노래');
  await wait(4000);
  expect(stored().history).toEqual([S.s07]);
  expect(view().k).toBe(before.k);
  expect(view().x).toBeCloseTo(before.x, 6);
  expect(view().y).toBeCloseTo(before.y, 6);
});

it('the details of a song out of sight stop the following only until the next listen', async () => {
  await startSignedUp([], false);
  // The recommendation that is farthest from the middle, seen from the opposite corner.
  const off = (row: HTMLElement) => { const [x, y] = drawn(row.dataset.id!); return Math.max(Math.abs(x - W / 2) / W, Math.abs(y - H / 2) / H); };
  const [first] = all('.recs .rec-row').sort((a, b) => off(b) - off(a));
  const [x, y] = drawn(first!.dataset.id!);
  moveMouse(x < W / 2 ? W : 0, y < H / 2 ? H : 0);
  await wait(1500);
  const before = view();
  first!.click();
  await wait(500);
  // It did move the view: otherwise this test shows nothing.
  expect(view()).not.toEqual(before);
  pressMouse(S.s07);
  await wait(4000);
  moveMouse(0, 0);
  await wait(1500);
  moveMouse(W, H);
  await wait(1500);
  expect(view().k).toBeCloseTo(HOME, 9);
  expect(view().x).toBeCloseTo(W * (1 - HOME), 0);
});

it('what is not a listen still goes back to the first view, and the sliders still leave it alone', async () => {
  const api = fakeApi();
  await startSignedUp([S.s07], false, api);
  wheel(-400);
  await wait(500);
  const zoomed = view();
  const slider = $<HTMLInputElement>('input[type="range"]');
  slider.value = slider.max;
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(1500);
  expect(view()).toEqual(zoomed);
  api.hold.add('pool');
  all('button, [role="menuitem"]').find((b) => b.textContent === '기록 지우기')!.click();
  $('dialog[open] .primary').click();
  // At once, not only when the new songs have come.
  expect(view().k).toBeCloseTo(HOME, 9);
  api.open('pool').at(-1)!.resolve();
  await wait(4000);
  expect(stored().history).toEqual([]);
  expect(view().k).toBeCloseTo(HOME, 9);
});

/** mulberry32: the same seed gives the same run. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('random mixes of zooming and listening', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('only the person changes the ratio (seed %i)', async (seed) => {
    const next = random(seed);
    const any = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
    const api = fakeApi();
    await startSignedUp([], seed % 4 === 0, api);
    const works = api.handlers.pool;
    const log: string[] = [];
    const want = { k: HOME, follow: true };
    let extra = 0;
    const own = (k: number) => Object.assign(want, { k, follow: false });
    const zooms: Record<string, () => void> = {
      plus: () => { byText('+').click(); own(Math.min(8, want.k * 1.6)); },
      minus: () => { byText('−').click(); own(want.k / 1.6 < 1.05 ? 1 : want.k / 1.6); },
      all: () => { byText('전체 보기').click(); Object.assign(want, { k: 1, follow: true }); },
      wheel: () => {
        const before = view().k;
        wheel(any([-300, -120, 150, 400]), next() * W, next() * H);
        if (view().k !== before) own(view().k);
      },
      drag: () => { mouse(canvas(), 100 + next() * 600, 100 + next() * 400, 30); own(view().k); },
    };
    const inGraph = () => all('.card[data-look="song"]:not([data-ghost])').map((c) => c.getAttribute('data-key')!);
    const listens: Record<string, () => void | Promise<void>> = {
      press: () => { const id = any(inGraph()); pressMouse(id, any([0, 0, 3])); },
      click: () => { card(any(inGraph())).dispatchEvent(new MouseEvent('click', { bubbles: true })); },
      search: () => {
        const id = songId(300 + ++extra);
        if (next() < 0.7) api.catalog.set(id, { id, title: `새 노래 ${extra}`, artist: '가수' });
        return pick(api, id, `새 노래 ${extra}`);
      },
      server: () => { const down = next() < 0.4; api.handlers.pool = down ? () => { throw offline; } : works; },
      retry: () => { if (!$('.problem').hidden) $('.problem button').click(); },
      mouse: () => { if (next() < 0.3) leave(); else moveMouse(next() * W, next() * H); },
      empty: () => mouse(canvas(), 1, 1, any([0, 3])),
    };
    for (let step = 0; step < 30; step++) {
      const listening = next() < 0.65;
      const name = any(Object.keys(listening ? listens : zooms));
      log.push(name);
      await (listening ? listens : zooms)[name]!();
      // Sometimes the next thing happens at once, in the middle of a zoom, a request or an animation.
      const pause = any([0, 30, 90, 300, 700, 3000]);
      await wait(pause);
      if (pause < 3000) continue;
      await wait(1000);
      const { k, x, y } = view();
      expect(k, log.join(' ')).toBeCloseTo(want.k, 6);
      expect(x <= 1e-6 && y <= 1e-6 && x >= W * (1 - k) - 1e-6 && y >= H * (1 - k) - 1e-6, log.join(' ')).toBe(true);
      expect(byText('전체 보기').getAttribute('aria-disabled') === 'true', log.join(' ')).toBe(k <= 1);
    }
    // At the end everything has come, and the view follows the mouse exactly when the person left it so.
    api.handlers.pool = works;
    pressMouse(inGraph()[0]!);
    await wait(5000);
    expect(view().k, log.join(' ')).toBeCloseTo(want.k, 6);
    const still = view();
    moveMouse(W, H);
    await wait(1500);
    moveMouse(0, 0);
    await wait(1500);
    if (want.follow && want.k > 1) expect(Math.abs(view().x), log.join(' ')).toBeLessThan(0.1);
    else expect(view(), log.join(' ')).toEqual(still);
  });
});
