// @vitest-environment jsdom
/** The graph under a hand that is pressing: scenes wait, and presses count for what was seen (design doc 26). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenreGroup } from '../src/core/groups';
import { ME } from '../src/core/types';
import { PRESS_QUIET_MS } from '../src/ui/app';
import { createGroupLayer } from '../src/ui/groups';
import { createHand, DECIDE_MS, HOLD_MOST_MS, MOVE_CALM_MS, PRESS_CALM_MS, TOUCH_CALM_MS } from '../src/ui/hand';
import { arrangeLabels, labelText, named, type Spot } from '../src/ui/labels';
import type { SceneNode } from '../src/ui/select';
import { createTree } from '../src/ui/tree';
import { $, all, byText, card, flush, S, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

// d3 keeps the clock and the animation frames it finds when it is loaded; these follow the fake time.
vi.hoisted(() => {
  Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => Date.now() } });
  window.requestAnimationFrame = (run) => Number(setTimeout(() => run(performance.now()), 16));
});

const canvas = () => $<SVGSVGElement>('svg.tree');
const pointer = (type: string, x: number, y: number, pointerType = 'mouse', target: Element = canvas()) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const click = (x: number, y: number, how = 'mouse') => { pointer('pointerdown', x, y, how); pointer('pointerup', x, y, how); };

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// First: d3 keeps its own idea of the time from one test to the next, and the moments matter here.
describe('the tree on its own', () => {
  const node = (id: string, x: number, y: number, more: Partial<SceneNode> = {}): SceneNode => ({
    id, x, y, latest: false, heard: false, role: id === ME ? 'me' : 'song', rank: null, taste: false, depth: id === ME ? 0 : 1,
    parent: id === ME ? null : ME, dashed: false, origin: id === ME ? null : 'taste', weight: 0.5, closeness: 0.5, room: 1, onPath: false, ...more,
  });
  const pressed: string[] = [];
  const areas: string[] = [];
  const make = async (nodes: SceneNode[], whole = true) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    pressed.length = 0; areas.length = 0;
    const tree = createTree({
      song: (id) => ({ id, title: `노래 ${id}`, artist: '가수' }), name: () => '지원', reason: () => null, onArea: (g) => { areas.push(g.genre); },
      onPress: (id) => { pressed.push(id); }, onResize: () => {}, isNarrow: () => false,
    });
    document.body.replaceChildren(tree.el, tree.controls);
    tree.update({ width: 900, height: 600, nodes: [node(ME, 450, 300), ...nodes] }, 'none');
    tree.setGroups([{ genre: 'kpop', ids: nodes.map((n) => n.id), circles: [{ x: 450, y: 300, r: 900 }], top: { x: 450, y: 20 } } as GenreGroup]);
    if (whole) byText('전체 보기').click();
    await wait(1500);
    return tree;
  };
  const next = (nodes: SceneNode[]) => ({ width: 900, height: 600, nodes: [node(ME, 450, 300), ...nodes] });
  /** a and b change places. */
  const A = [node('a', 200, 200), node('b', 700, 450)];
  const B = [node('a', 700, 450), node('b', 200, 200)];

  it('while the songs still move, a place where both are possible is ignored; the old one counts where nothing is now', async () => {
    const press = async (at: number, scene: SceneNode[]) => {
      const tree = await make(A);
      tree.update(next(scene), 'listen', true);
      await wait(400);
      for (let t = 400; t < at; t += 50) { pointer('pointermove', 300 - (t - 400) / 10, 300); await wait(50); }
      click(200, 200);
      return pressed.join();
    };
    expect(await press(650, [node('a', 700, 450), node('b', 600, 100)])).toBe('a');
    expect(await press(850, B)).toBe('');
    expect(await press(1000, B)).toBe('b');
  });

  it('a hand that set off before the change gets the song it had seen, one that set off later the new one', async () => {
    let tree = await make(A);
    pointer('pointermove', 300, 300);
    await wait(30);
    tree.update(next(B), 'listen', true);
    for (let i = 1; i <= 10; i++) { pointer('pointermove', 300 - i * 10, 300 - i * 10); await wait(50); }
    click(200, 200);
    expect(pressed).toEqual(['a']);

    tree = await make(A);
    tree.update(next(B), 'none', true);
    await wait(700);
    for (let i = 1; i <= 10; i++) { pointer('pointermove', 300 - i * 10, 300 - i * 10); await wait(16); }
    await wait(300);
    click(200, 200);
    expect(pressed).toEqual(['b']);
  });

  it('nothing is pressed where the hand had seen nothing, and no area either', async () => {
    const tree = await make(A);
    pointer('pointermove', 400, 100);
    tree.update(next([node('a', 300, 100), node('b', 700, 450)]), 'none', true);
    for (let i = 1; i <= 5; i++) { pointer('pointermove', 400 - i * 20, 100); await wait(30); }
    click(300, 100);
    expect(pressed).toEqual([]);
    pointer('pointermove', 150, 500);
    click(150, 500);
    expect(areas).toEqual([]);
  });

  it('a press on a title is a press on its song, also when the lens has taken the title away meanwhile', async () => {
    await make([node('t', 300, 300, { taste: true }), node('u', 700, 500)], false);
    pointer('pointermove', 800, 100);
    await wait(1500);
    const label = $('.label[data-key="t"]');
    expect(label.getAttribute('display')).toBeNull();
    const [x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(label.getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
    for (let i = 1; i <= 12; i++) { pointer('pointermove', 800 + ((x - 800) * i) / 12, 100 + ((y - 100) * i) / 12); await wait(16); }
    await wait(300);
    // Inside the lens the ordinary name is gone.
    expect(label.getAttribute('display')).toBe('none');
    expect(card('t').hasAttribute('data-hover')).toBe(true);
    click(x, y);
    expect(pressed).toEqual(['t']);
    expect(areas).toEqual([]);
  });

  it('a title wins over a song that lies under it or that the lens pushes there; the song counts at a second look', async () => {
    const small = Array.from({ length: 12 }, (_, i) => node(`s${i}`, 300 + 34 * Math.cos((i * Math.PI) / 6), 300 + 34 * Math.sin((i * Math.PI) / 6), { closeness: 0 }));
    await make([node('t', 300, 300, { role: 'rec', rank: 1 }), ...small], false);
    pointer('pointermove', 800, 100);
    await wait(1500);
    const [x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec($('.label[data-key="t"]').getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
    for (const [dx, dy] of [[0, 0], [-12, 0], [12, 4], [0, -5]] as const) {
      pointer('pointermove', 800, 100);
      await wait(1500);
      for (let i = 1; i <= 12; i++) { pointer('pointermove', 800 + ((x + dx - 800) * i) / 12, 100 + ((y + dy - 100) * i) / 12); await wait(16); }
      await wait(300);
      click(x + dx, y + dy);
      expect(pressed.at(-1)).toBe('t');
      await wait(600);
    }
    // Looked at again, a song that is drawn free of the name can be pressed.
    const [id, at] = small.map((n) => [n.id, place(n.id)] as const).find(([, p]) => Math.hypot(p[0] - x, p[1] - y) > 40)!;
    pointer('pointermove', ...at);
    await wait(300);
    click(...at);
    expect(pressed.at(-1)).toBe(id);
  });

  it('a near miss beside a song or a title chooses no area; an empty place does', async () => {
    await make([node('t', 300, 300, { taste: true }), node('a-song-with-a-long-name', 650, 200, { taste: true })]);
    const r = 6.5;
    click(300, 300 - r - 25);
    await wait(1000);
    expect(areas).toEqual([]);
    const label = $('.label[data-key="a-song-with-a-long-name"]');
    const [lx, ly] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(label.getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
    const half = labelText(node('x', 0, 0), { id: 'x', title: '노래 a-song-with-a-long-name', artist: '' }, 110).width / 2;
    const beside = [lx + half + 6, lx - half - 6].find((x) => Math.hypot(x - 650, ly - 200) > 45)!;
    click(beside, ly);
    await wait(1000);
    expect(areas).toEqual([]);
    click(150, 500);
    expect(areas).toEqual(['kpop']);
    expect(pressed).toEqual([]);
  });

  it('a press right after a straight reach gets the song, before the lens has settled', async () => {
    for (const start of [[700, 500], [100, 500], [600, 60], [60, 250], [420, 560]] as [number, number][]) {
      await make([node('a', 300, 300), node('b', 325, 315), node('c', 285, 325), node('d', 310, 275)], false);
      pointer('pointermove', ...start);
      await wait(1500);
      for (const id of ['a', 'b', 'c', 'd']) {
        pointer('pointermove', ...start);
        await wait(1500);
        const to = place(id);
        for (let i = 1; i <= 12; i++) { pointer('pointermove', start[0] + ((to[0] - start[0]) * i) / 12, start[1] + ((to[1] - start[1]) * i) / 12); await wait(16); }
        click(...to);
        expect(pressed.at(-1)).toBe(id);
        await wait(600);
      }
    }
  });

  it('a genre name does not lie on the name of a song', async () => {
    const tree = await make([node('t', 300, 300, { taste: true })]);
    const at = /translate\(([-\d.]+),([-\d.]+)\)/.exec($('.label[data-key="t"]').getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
    tree.setGroups([{ genre: 'kpop', ids: ['t'], circles: [{ x: at[0], y: at[1] + 30, r: 80 }], top: { x: at[0], y: at[1] - 12 } } as GenreGroup]);
    const name = $('.genre-label');
    const y = Number(/,([-\d.]+)\)/.exec(name.getAttribute('transform')!)![1]);
    expect(name.getAttribute('display') === 'none' || Math.abs(y - at[1]) > 12).toBe(true);
  });
});

describe('the hand', () => {
  const settled = async (hand: ReturnType<typeof createHand>) => { let done = false; void hand.calm().then(() => { done = true; }); await flush(); return () => done; };

  it('is calm at once without a press or a movement', async () => {
    expect((await settled(createHand()))()).toBe(true);
  });

  it('is calm some time after the last press, not after the first', async () => {
    const hand = createHand();
    hand.down(); hand.up();
    const done = await settled(hand);
    await wait(PRESS_CALM_MS - 100);
    hand.down(); hand.up();
    await wait(PRESS_CALM_MS - 10);
    expect(done()).toBe(false);
    await wait(20);
    expect(done()).toBe(true);
  });

  it('is calm soon after the mouse has stopped or left, and waits no longer than the most', async () => {
    const hand = createHand();
    hand.moved();
    let done = await settled(hand);
    await wait(MOVE_CALM_MS + 5);
    expect(done()).toBe(true);
    hand.moved();
    hand.left();
    expect((await settled(hand))()).toBe(true);
    hand.moved();
    done = await settled(hand);
    for (let t = 0; t < HOLD_MOST_MS - 100; t += 50) { hand.moved(); await wait(50); }
    expect(done()).toBe(false);
    for (let t = 0; t < 200; t += 50) { hand.moved(); await wait(50); }
    expect(done()).toBe(true);
  });

  it('knows which scene a press was meant for', async () => {
    const hand = createHand();
    hand.moved();
    await wait(50);
    const changed = performance.now();
    hand.moved();
    await wait(50);
    hand.moved();
    expect(hand.meantOld(changed)).toBe(true);
    await wait(DECIDE_MS + 100);
    hand.moved();
    expect(hand.meantOld(changed)).toBe(false);
    // One long movement that began before the change.
    const again = createHand();
    again.moved();
    const at = performance.now() + 1;
    for (let t = 0; t < 2 * DECIDE_MS; t += 50) { await wait(50); again.moved(); }
    expect(again.meantOld(at)).toBe(true);
    // A finger comes from nowhere: it decided a moment before it came down.
    const finger = createHand();
    finger.down();
    expect(finger.meantOld(performance.now() - 100)).toBe(true);
    expect(finger.meantOld(performance.now() - 2 * DECIDE_MS - 50)).toBe(false);
  });

  it('gives a finger a little longer', async () => {
    const hand = createHand();
    hand.down(true); hand.up();
    const done = await settled(hand);
    await wait(TOUCH_CALM_MS - 20);
    expect(done()).toBe(false);
    await wait(30);
    expect(done()).toBe(true);
  });

  it('counts from the end of a long press', async () => {
    const hand = createHand();
    hand.down();
    await wait(1000);
    hand.up();
    const done = await settled(hand);
    await wait(PRESS_CALM_MS - 50);
    expect(done()).toBe(false);
  });
});

describe('pressing in the app', () => {
  it('no new graph while the next press may come, and one press with a resting mouse waits hardly longer', async () => {
    const api = await startSignedUp([], false);
    await wait(2000);
    byText('전체 보기').click();
    await wait(1500);
    const asked = api.of('pool').length;
    const heard = () => all('.card[data-heard]').length;
    click(...place(S.s07));
    await wait(PRESS_QUIET_MS + 50);
    expect(api.of('pool').length).toBe(asked + 1);
    expect(heard()).toBe(0);
    expect(card(S.s07).hasAttribute('data-pending')).toBe(true);
    // The answer is here; the second press makes it worthless, and nothing has moved.
    click(...place(S.s08));
    await wait(PRESS_CALM_MS - 100);
    expect(heard()).toBe(0);
    await wait(150);
    expect(all('.card[data-pending]')).toHaveLength(0);
    expect(stored().history).toEqual([S.s07, S.s08]);
    expect(heard()).toBe(2);
  });

  it('a mouse that moves over the graph holds it back as well, but not for ever', async () => {
    await startSignedUp([], false);
    await wait(2000);
    click(...place(S.s07));
    const heard = () => all('.card[data-heard]').length;
    for (let t = 0; t < PRESS_QUIET_MS + 1500; t += 100) { pointer('pointermove', 300 + t / 20, 200); await wait(100); }
    expect(heard()).toBe(0);
    for (let t = 0; t < 1500; t += 100) { pointer('pointermove', 300 + t / 20, 260); await wait(100); }
    expect(heard()).toBe(1);
  });

  it('a click without a place (keyboard, assistive technology) does not wait', async () => {
    await startSignedUp([], true);
    card(S.s07).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wait(PRESS_QUIET_MS + 20);
    expect(all('.card[data-heard]')).toHaveLength(1);
  });
});

describe('names', () => {
  it('a name wins over a song that its letters cover, and not over one that is seen at its edge', () => {
    const title = { id: 't', x: 100, y: 70, half: 12, name: { left: 60, right: 140, top: 90, bottom: 104 } };
    const at = (x: number, y: number) => ({ id: 'dot', x, y, half: 4, name: null });
    expect(named([title], 100, 97)).toBe(title);
    expect(named([title], 100, 110)).toBeNull();
    for (const dot of [at(100, 97), at(80, 94)]) expect(named([dot, title], dot.x, dot.y)).toBe(title);
    // On the edge: pressed on the song it is the song, further along the name it is the name.
    for (const dot of [at(142, 97), at(100, 103), at(58, 97)]) {
      const [x, y] = [Math.min(140, Math.max(60, dot.x)), Math.min(104, dot.y)];
      expect(named([dot, title], x, y)).toBeNull();
      expect(named([dot, title], 85, 97)).toBe(title);
    }
  });

  it('the songs listened to lately get a name after the recommendations and before the taste songs', () => {
    const spot = (id: string, x: number, more: Partial<SceneNode>): Spot => {
      const n = { id, x, y: 200, role: 'song', rank: null, latest: false, heard: false, taste: false, parent: null, depth: 1, dashed: false, origin: null, weight: 1, closeness: 1, room: 1, onPath: false, ...more } as SceneNode;
      return { node: n, x, y: 200, width: 12, height: 12, label: labelText(n, { id, title: '제법 긴 노래의 제목', artist: '가수' }, 110) };
    };
    // A low view with one free place, between the two songs that both want it.
    const { width } = spot('x', 0, {}).label!;
    const view = { width: width + 48, height: 22 };
    for (const [heard, taste] of [[10, view.width - 10], [view.width - 10, 10]] as const) {
      const spots = [spot('taste', taste, { taste: true }), spot('heard', heard, { heard: true, recent: 2 })];
      for (const one of spots) Object.assign(one, { y: 11 });
      const names = arrangeLabels(spots, view);
      const alone = arrangeLabels(spots.slice(0, 1), view);
      expect([names.has('heard'), names.has('taste'), alone.has('taste')]).toEqual([true, false, true]);
    }
  });

  it('five of the songs listened to are to be named, the latest first', async () => {
    const history = [S.s03, S.s04, S.s05, S.s06, S.s07, S.s09, S.s10];
    await startSignedUp(history, true);
    byText('전체 보기').click();
    await wait(1500);
    const named = all('.label[data-key]').filter((l) => l.getAttribute('display') !== 'none' && l.childNodes.length).map((l) => l.dataset.key!);
    expect(named.filter((id) => history.includes(id)).sort()).toEqual(history.slice(-5).sort());
  });

  it('a genre name moves out of the way of a song name, and goes when there is no room in its area', () => {
    const layer = createGroupLayer();
    const group = { genre: 'kpop', ids: ['a', 'b', 'c'], circles: [{ x: 300, y: 200, r: 60 }], top: { x: 300, y: 140 } } as GenreGroup;
    const view = { x: 0, y: 0, k: 1 };
    layer.set([group], { width: 600, height: 400 });
    layer.follow(view);
    const name = layer.el.querySelector('.genre-label')!;
    const y = () => Number(/,([-\d.]+)\)/.exec(name.getAttribute('transform')!)![1]);
    const first = y();
    layer.avoid([], view);
    expect(y()).toBe(first);
    layer.avoid([{ left: 280, right: 320, top: first - 10, bottom: first + 2 }], view);
    expect(y()).toBeGreaterThan(first + 10);
    expect(layer.named(300, y() - 4, view)).toBe(group);
    expect(layer.named(300, first - 8, view)).toBeNull();
    layer.avoid([{ left: 200, right: 400, top: 100, bottom: 300 }], view);
    expect(name.getAttribute('display')).toBe('none');
    expect(layer.named(300, first, view)).toBeNull();
    layer.avoid([], view);
    expect(name.hasAttribute('display')).toBe(false);
    expect(y()).toBe(first);
  });
});
