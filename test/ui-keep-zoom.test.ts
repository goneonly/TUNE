// @vitest-environment jsdom
/** A listen keeps the zoom: the ratio in every state, and the place of the latest song when the person zoomed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import type { Scene, SceneNode } from '../src/ui/select';
import { createTree, HOME_SHARE, type KeepView, type Motion } from '../src/ui/tree';
import { $, all, byText, card, fakeApi, offline, poolFor, press, S, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const HOME = 1 / HOME_SHARE;
const W = 904;
const H = 687;
const canvas = () => $<SVGSVGElement>('svg.tree');
const zoomOf = () => ({ ...(canvas() as unknown as { __zoom: { k: number; x: number; y: number } }).__zoom });
/** `pinch`: a trackpad pinch, which browsers send as Ctrl + wheel; the only wheel that zooms in narrow windows. */
const wheel = (deltaY: number, x = 300, y = 300, pinch = false) =>
  canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: pinch ? deltaY / 10 : deltaY, ctrlKey: pinch, clientX: x, clientY: y }));
const pointer = (type: string, target: EventTarget, x: number, y: number, pointerType = 'mouse') => {
  // d3 reads `view` of the mouse events that start a drag.
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'view', { value: window });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
/** A mouse press as a browser sends it, with the pointer moving by `slip` px while the button is down. */
const mousePress = (el: Element, x: number, y: number, slip = 0) => {
  pointer('pointerdown', el, x, y);
  pointer('mousedown', el, x, y);
  if (slip) {
    pointer('pointermove', el, x + slip, y);
    pointer('mousemove', window, x + slip, y);
  }
  pointer('pointerup', el, x + slip, y);
  pointer('mouseup', window, x + slip, y);
  pointer('click', el, x + slip, y);
};
const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const disabled = () => ['+', '−', '전체 보기'].map((text) => byText(text).getAttribute('aria-disabled') === 'true');

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([['with motion', false], ['with reduced motion', true]])('a listen keeps the ratio, %s', (_, reduced) => {
  it('전체 보기 stays 전체 보기', async () => {
    await startSignedUp([], reduced);
    byText('전체 보기').click();
    await wait(1500);
    for (const id of [S.s07, S.s08]) {
      press(card(id));
      await wait(3000);
      expect(zoomOf()).toMatchObject({ k: 1, x: 0, y: 0 });
      expect(disabled()).toEqual([false, true, true]);
      expect(canvas().hasAttribute('data-zoomed')).toBe(false);
    }
    expect(stored().history).toEqual([S.s07, S.s08]);
  });

  it('the first 75% view stays, and goes on following the mouse', async () => {
    await startSignedUp([], reduced);
    press(card(S.s07));
    await wait(3000);
    expect(zoomOf().k).toBeCloseTo(HOME);
    pointer('pointermove', canvas(), 0, 0);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(0, 1);
    pointer('pointermove', canvas(), W, H);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(W * (1 - HOME), 0);
    expect(canvas().hasAttribute('data-zoomed')).toBe(false);
  });

  it('a ratio from the wheel stays, does not follow, and the pressed song keeps its place', async () => {
    await startSignedUp([], reduced);
    wheel(-500, ...place(S.s07));
    await wait(500);
    const { k } = zoomOf();
    expect(k).toBeGreaterThan(HOME);
    const at = place(S.s07);
    press(card(S.s07));
    await wait(3000);
    expect(zoomOf().k).toBe(k);
    expect(place(S.s07)[0]).toBeCloseTo(at[0], 0);
    expect(place(S.s07)[1]).toBeCloseTo(at[1], 0);
    const after = zoomOf();
    pointer('pointermove', canvas(), 800, 600);
    await wait(1500);
    expect(zoomOf()).toEqual(after);
    expect(canvas().hasAttribute('data-zoomed')).toBe(true);
  });

  it.each([['+', HOME * 1.6], ['−', 1], ['전체 보기', 1]])('%s that is still running ends at the ratio asked for', async (text, k) => {
    await startSignedUp([], reduced);
    byText(text).click();
    await wait(60);
    press(card(S.s07));
    await wait(3000);
    expect(zoomOf().k).toBeCloseTo(k, 6);
  });

  it('`이 곡 들었어요` and a failed listen keep it too', async () => {
    const api = fakeApi();
    await startSignedUp([], reduced, api);
    wheel(-400);
    await wait(500);
    const { k } = zoomOf();
    press(card(S.s01));
    byText('이 곡 들었어요').click();
    await wait(3000);
    expect(stored().history).toEqual([S.s01]);
    expect(zoomOf().k).toBe(k);
    // The song is in the pool that is there: it counts, with a notice.
    api.handlers.pool = () => { throw offline; };
    press(card(S.s09));
    await wait(3000);
    expect($('.problem').hidden).toBe(false);
    expect(zoomOf().k).toBe(k);
  });
});

describe('a view that stopped without being asked to', () => {
  it('a press with an unsteady hand does not end the following', async () => {
    await startSignedUp([], true);
    const [x, y] = place(S.s07);
    mousePress(card(S.s07), x, y, 3);
    await wait(3000);
    expect(stored().history).toEqual([S.s07]);
    pointer('pointermove', canvas(), 0, 0);
    await wait(1500);
    expect(zoomOf().k).toBeCloseTo(HOME);
    expect(zoomOf().x).toBeCloseTo(0, 1);
  });

  it('nor does it stop + or 전체 보기 halfway', async () => {
    for (const [text, k] of [['+', HOME * 1.6], ['전체 보기', 1]] as const) {
      localStorage.clear();
      await startSignedUp([], false);
      byText(text).click();
      await wait(60);
      const [x, y] = place(S.s07);
      mousePress(card(S.s07), x, y, 3);
      await wait(3000);
      expect(stored().history).toEqual([S.s07]);
      expect(zoomOf().k).toBeCloseTo(k, 6);
    }
  });

  it('a real drag does end it', async () => {
    await startSignedUp([], true);
    mousePress(canvas(), 300, 300, 60);
    await wait(500);
    press(card(S.s07));
    await wait(3000);
    const after = zoomOf();
    expect(after.k).toBeCloseTo(HOME);
    pointer('pointermove', canvas(), W, H);
    await wait(1500);
    expect(zoomOf()).toEqual(after);
  });
});

it('a listen that is taken back leaves the view where it was', async () => {
  const api = fakeApi();
  await startSignedUp([S.s07], true, api);
  wheel(-700, 60, 60);
  await wait(500);
  const before = zoomOf();
  const id = '00000000-0000-4000-8000-0000000000ff';
  api.catalog.set(id, { id, title: '먼 노래', artist: '가수' });
  api.handlers.search = () => ({ songs: [{ id, title: '먼 노래', artist: '가수' }], artists: [] });
  api.handlers.pool = () => { throw offline; };
  const input = $<HTMLInputElement>('header input');
  input.focus();
  input.value = '먼';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(2000);
  const option = all('[role="option"]').find((o) => o.textContent!.includes('먼 노래'))!;
  option.click();
  await wait(3000);
  expect(stored().history).toEqual([S.s07]);
  expect(zoomOf().k).toBe(before.k);
  expect(zoomOf().x).toBeCloseTo(before.x, 6);
  expect(zoomOf().y).toBeCloseTo(before.y, 6);
  api.handlers.pool = (request) => poolFor(request, api.catalog);
});

describe('the tree on its own, with a layout that changes', () => {
  const node = (id: string, x: number, y: number, latest = false): SceneNode => ({
    id, x, y, latest, heard: latest, role: id === ME ? 'me' : 'song', rank: null, taste: false, depth: id === ME ? 0 : 1,
    parent: id === ME ? null : ME, dashed: false, origin: id === ME ? null : 'taste', weight: 0.5, closeness: 0.5,
  } as unknown as SceneNode);
  const scene = (...nodes: SceneNode[]): Scene => ({ width: 900, height: 600, nodes: [node(ME, 450, 300), ...nodes] } as Scene);
  const make = (narrow = false) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const tree = createTree({
      song: (id) => ({ id, title: id, artist: '가수' }), name: () => '지원', reason: () => null, onPress: () => {}, onResize: () => {}, isNarrow: () => narrow,
    });
    document.body.replaceChildren(tree.el, tree.controls);
    return tree;
  };
  const show = async (tree: ReturnType<typeof make>, next: Scene, motion: Motion, keep: KeepView = false) => {
    tree.update(next, motion, keep);
    await wait(0);
  };

  it.each([['wide', false], ['narrow', true]])('the visible latest song keeps its place and glides from there without a jump (%s)', async (_, narrow) => {
    const tree = make(narrow);
    await show(tree, scene(node('a', 500, 320), node('b', 300, 200)), 'none');
    wheel(-700, 450, 300, narrow);
    await wait(500);
    const { k } = zoomOf();
    const [a, b] = [place('a'), place('b')];
    tree.update(scene(node('a', 420, 280, true), node('b', 600, 400)), 'listen', 'zoom');
    // The first frame: nothing has moved yet.
    expect(place('a')[0]).toBeCloseTo(a[0], 1);
    expect(place('b')[0]).toBeCloseTo(b[0], 1);
    expect(place('b')[1]).toBeCloseTo(b[1], 1);
    await wait(3000);
    expect(zoomOf().k).toBe(k);
    expect(place('a')[0]).toBeCloseTo(a[0], 1);
    expect(place('a')[1]).toBeCloseTo(a[1], 1);
    // The genre areas have the same view.
    expect($('.genre-groups').getAttribute('transform')).toContain(`scale(${k.toFixed(4)})`);
  });

  it('the pan limits win: a song that is now at the edge of the graph is still visible', async () => {
    const tree = make();
    await show(tree, scene(node('a', 450, 300)), 'none');
    wheel(-300, 450, 300);
    await wait(500);
    await show(tree, scene(node('a', 10, 10, true)), 'listen', 'zoom');
    await wait(3000);
    const { x, y, k } = zoomOf();
    expect([Math.abs(x), Math.abs(y)]).toEqual([0, 0]);
    expect(place('a')).toEqual([10 * k, 10 * k].map((v) => Number(v.toFixed(2))));
  });

  it.each([['new to the graph', false], ['known but out of view', true]])('a song that was not visible comes well inside (%s)', async (_, known) => {
    const tree = make();
    const others = [node('b', 440, 310)];
    await show(tree, scene(...others, ...(known ? [node('a', 20, 20)] : [])), 'none');
    wheel(-700, 450, 300);
    await wait(500);
    const { k } = zoomOf();
    await show(tree, scene(...others, node('a', 700, 500, true)), 'listen', 'zoom');
    await wait(3000);
    expect(zoomOf().k).toBe(k);
    const [x, y] = place('a');
    expect(x).toBeGreaterThanOrEqual(70 - 0.1);
    expect(x).toBeLessThanOrEqual(830 + 0.1);
    expect(y).toBeGreaterThanOrEqual(70 - 0.1);
    expect(y).toBeLessThanOrEqual(530 + 0.1);
  });

  it('a view that was only moved to show a song follows again after the listen', async () => {
    const tree = make();
    await show(tree, scene(node('a', 5, 5)), 'none');
    tree.reveal('a');
    expect(zoomOf().x).toBeCloseTo(0, 6);
    await show(tree, scene(node('a', 400, 300, true)), 'listen', 'zoom');
    await wait(3000);
    expect(zoomOf().k).toBeCloseTo(HOME);
    pointer('pointermove', canvas(), 900, 600);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(900 * (1 - HOME), 0);
  });

  it('a second listen while the songs still move keeps the ratio', async () => {
    const tree = make();
    await show(tree, scene(node('a', 500, 320), node('b', 300, 200)), 'none');
    wheel(-300, 450, 300);
    await wait(500);
    const { k } = zoomOf();
    await show(tree, scene(node('a', 420, 280, true), node('b', 600, 400)), 'listen', 'zoom');
    await wait(500);
    const b = place('b');
    tree.update(scene(node('a', 300, 200), node('b', 460, 330, true)), 'listen', 'zoom');
    expect(place('b')[0]).toBeCloseTo(b[0], 1);
    await wait(3000);
    expect(zoomOf().k).toBe(k);
    expect(place('b')[0]).toBeCloseTo(b[0], 0);
  });

  it('a zoom that is on its way when the graph comes ends where it was going, around the latest song', async () => {
    // d3 keeps the real animation frames, so this one runs in real time.
    vi.useRealTimers();
    const tree = make();
    tree.update(scene(node('a', 500, 320)), 'none');
    byText('+').click();
    await vi.waitFor(() => expect(zoomOf().k).toBeGreaterThan(HOME + 0.01), { interval: 5 });
    const a = place('a');
    expect(zoomOf().k).toBeLessThan(HOME * 1.6 - 0.01);
    tree.update(scene(node('a', 430, 300, true)), 'listen', 'zoom');
    expect(zoomOf().k).toBeCloseTo(HOME * 1.6, 9);
    expect(place('a')[0]).toBeCloseTo(a[0], 1);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    expect(zoomOf().k).toBeCloseTo(HOME * 1.6, 9);
    expect(place('a')[0]).toBeCloseTo(a[0], 1);
    expect(place('a')[1]).toBeCloseTo(a[1], 1);
  });
});
