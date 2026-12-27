// @vitest-environment jsdom
/** 연결 강조, 추천 흐름, 소리 물결 on a tree of its own (design doc 21). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { flowTime, FLOW_LEAST_MS, FLOW_MOST_MS, stretch } from '../src/ui/flow';
import { keepLit, LINK_FADE_MS, LINK_REST_MS, relatedTo } from '../src/ui/focus-links';
import { SILENCE_MS } from '../src/ui/ripple';
import type { Role, Scene, SceneNode } from '../src/ui/select';
import { createTree, type Motion } from '../src/ui/tree';
import { $, all, byText, card, wait } from './ui-stub';

/**
 * ME ── a ── b ── c(rec 1)
 *  │    └── d
 *  └─ e ── f(rec 2)
 */
const node = (id: string, parent: string | null, x: number, y: number, role: Role = 'song', rank: number | null = null): SceneNode => ({
  id, parent, x, y, role, rank, latest: false, heard: false, taste: false, depth: 1, dashed: false,
  origin: parent ? 'taste' : null, weight: 0.5, closeness: 0.5, room: 1, onPath: false,
});
const NODES = () => [
  node(ME, null, 450, 300, 'me'),
  node('a', ME, 350, 300), node('b', 'a', 250, 300), node('c', 'b', 150, 300, 'rec', 1), node('d', 'a', 350, 180),
  node('e', ME, 600, 300), node('f', 'e', 750, 300, 'rec', 2),
];
const scene = (nodes = NODES()): Scene => ({ width: 900, height: 600, nodes });

const canvas = () => $<SVGSVGElement>('svg.tree');
const pointer = (type: string, x: number, y: number, pointerType = 'mouse', init: MouseEventInit = {}, target: Element = canvas()) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const over = (id: string) => pointer('pointermove', ...place(id));
const leave = () => pointer('pointerleave', 0, 0);
const state = () => canvas().getAttribute('data-links');
const lit = () => all('.card.lit').map((c) => (c.dataset.key === ME ? 'ME' : c.dataset.key!)).sort();
const litLines = () => all('.edge.lit').map((e) => e.dataset.child!).sort();
const key = (el: Element, name: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

const wheel = (deltaY: number, x = 450, y = 300) => canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX: x, clientY: y }));

/** jsdom guesses at :focus-visible; here the test says whether the focus came from the keyboard. */
let focusVisible = true;
const matches = Element.prototype.matches;
const pressed: string[] = [];
let reduced = false;
type Tree = ReturnType<typeof createTree>;
async function make({ whole = true, still = false } = {}): Promise<Tree> {
  reduced = still;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  pressed.length = 0;
  const tree = createTree({
    song: (id) => ({ id, title: `노래 ${id}`, artist: '가수' }), name: () => '지원', reason: () => null,
    onPress: (id) => { pressed.push(id); }, onResize: () => {}, isNarrow: () => false,
  });
  document.body.replaceChildren(tree.el, tree.controls);
  tree.update(scene(), 'none');
  if (whole) byText('전체 보기').click();
  await wait(1500);
  return tree;
}

beforeEach(() => {
  vi.useFakeTimers();
  focusVisible = true;
  Element.prototype.matches = function (this: Element, selector: string) {
    return selector === ':focus-visible' ? focusVisible && document.activeElement === this : matches.call(this, selector);
  } as typeof matches;
});
afterEach(() => {
  Element.prototype.matches = matches;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('연결 강조', () => {
  it('knows the neighbours and the path, and nothing else', () => {
    const of = (id: string) => { const { songs, lines } = relatedTo(NODES(), id); return [[...songs].sort(), [...lines].sort()]; };
    expect(of('b')).toEqual([[ME, 'a', 'b', 'c'].sort(), ['a', 'b', 'c']]);
    expect(of('a')).toEqual([[ME, 'a', 'b', 'd'].sort(), ['a', 'b', 'd']]);
    expect(of(ME)).toEqual([[ME, 'a', 'e'].sort(), ['a', 'e']]);
    expect(of('nobody')).toEqual([[], []]);
  });

  it('starts after a rest and ends when the mouse leaves; afterwards nothing is left behind', async () => {
    await make();
    const before = canvas().innerHTML;
    over('b');
    await wait(LINK_REST_MS - 20);
    expect(state()).toBeNull();
    await wait(30);
    expect(state()).toBe('on');
    expect(lit()).toEqual(['ME', 'a', 'b', 'c']);
    expect(litLines()).toEqual(['a', 'b', 'c']);
    expect(all('.label.lit').map((l) => l.dataset.key)).toContain('c');
    const line = $<SVGLineElement>('.edge[data-child="b"]');
    expect(Number.parseFloat(line.style.strokeWidth)).toBeGreaterThan(Number(line.getAttribute('stroke-width')));
    leave();
    expect(state()).toBe('off');
    expect(lit()).toEqual([]);
    await wait(LINK_FADE_MS + 200);
    expect(state()).toBeNull();
    expect(canvas().innerHTML.replace(/ (class|style)=""/g, '').replace(/ data-child/g, ' data-child')).toBe(before);
  });

  it('passing over songs changes nothing', async () => {
    await make();
    for (const id of ['a', 'b', 'c', 'd', 'a', 'b']) {
      over(id);
      await wait(LINK_REST_MS - 30);
      expect(state()).toBeNull();
    }
    leave();
    await wait(500);
    expect(state()).toBeNull();
  });

  it('from song to song it changes without going out in between; passing on to a third one ends it', async () => {
    await make();
    over('b');
    await wait(150);
    over('e');
    expect(state()).toBe('on');
    expect(lit()).toContain('b');
    await wait(150);
    expect(lit()).toEqual(['ME', 'e', 'f']);
    over('b');
    await wait(30);
    over('d');
    expect(state()).toBe('off');
    await wait(150);
    expect(lit()).toEqual(['ME', 'a', 'd']);
    // Back to the first one before the second was rested on: it simply stays.
    over('e');
    await wait(30);
    over('d');
    await wait(300);
    expect(lit()).toEqual(['ME', 'a', 'd']);
  });

  it('coming back at once is not cut short by the end of the fade', async () => {
    await make();
    over('b');
    await wait(150);
    leave();
    over('b');
    await wait(LINK_FADE_MS + 100);
    expect(state()).toBe('on');
  });

  it('the lines keep their extra width when the song is chosen meanwhile', async () => {
    const tree = await make();
    over('c');
    await wait(150);
    const line = $<SVGLineElement>('.edge[data-child="c"]');
    const before = Number.parseFloat(line.style.strokeWidth);
    tree.select('c');
    expect(Number(line.getAttribute('stroke-width'))).toBeGreaterThan(1.5);
    expect(Number.parseFloat(line.style.strokeWidth)).toBeGreaterThan(Math.max(before, Number(line.getAttribute('stroke-width'))));
  });

  it('a hand that shakes while it presses keeps it, with the lens too', async () => {
    await make();
    wheel(-200, ...place('b'));
    await wait(600);
    over('b');
    await wait(300);
    const [x, y] = place('b');
    pointer('pointerdown', x, y);
    pointer('pointermove', x + 2, y, 'mouse', { buttons: 1 });
    expect(state()).toBe('on');
    expect(lit()).toContain('b');
  });

  it('is off while dragging, and for a finger', async () => {
    await make();
    over('b');
    await wait(150);
    const [x, y] = place('b');
    pointer('pointerdown', x, y);
    expect(state()).toBe('on');
    pointer('pointermove', x + 30, y, 'mouse', { buttons: 1 });
    expect(state()).toBe('off');
    pointer('pointermove', x, y, 'mouse', { buttons: 1 });
    await wait(300);
    expect(state()).toBeNull();
    pointer('pointerup', x, y);
    leave();

    pointer('pointerdown', x, y, 'touch');
    pointer('pointerup', x, y, 'touch');
    pointer('pointermove', x, y, 'touch');
    card('b').focus();
    await wait(300);
    expect(state()).toBeNull();
  });

  it('is off while the person zooms, and comes back when the zoom has ended', async () => {
    await make();
    over('b');
    await wait(150);
    wheel(-100, place('b')[0], 300);
    expect(state()).toBe('off');
    await wait(120);
    expect(state()).not.toBe('on');
    await wait(600);
    expect(state()).toBe('on');
    expect(lit()).toContain('b');
  });

  it.each<Motion>(['adjust', 'listen'])('goes at once when the scene changes (%s) and stays off until the songs stand still', async (motion) => {
    const tree = await make();
    document.elementFromPoint = () => canvas();
    over('b');
    await wait(150);
    tree.update(scene(), motion, true);
    expect(state()).toBeNull();
    expect(lit()).toEqual([]);
    await wait(20);
    pointer('pointermove', 251, 300);
    await wait(180);
    expect(state()).toBeNull();
    await wait(1700);
    expect(state()).toBe('on');
    expect(lit()).toContain('b');
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('a rest that began before a scene change does not light the new scene', async () => {
    const tree = await make();
    over('b');
    await wait(50);
    tree.update(scene(NODES().filter((n) => !['b', 'c'].includes(n.id))), 'adjust', true);
    leave();
    await wait(1000);
    expect(state()).toBeNull();
    expect(all('.lit')).toEqual([]);
  });

  it('the keyboard focus does the same, song after song, until it leaves; the mouse takes over when it moves', async () => {
    await make();
    card('a').focus();
    await wait(150);
    expect(lit()).toEqual(['ME', 'a', 'b', 'd']);
    key(card('a'), 'ArrowUp');
    expect(state()).toBe('on');
    await wait(150);
    expect(lit()).toEqual(['ME', 'a', 'e']);
    over('f');
    await wait(150);
    expect(lit()).toEqual(['ME', 'e', 'f']);
    pointer('pointermove', 450, 590);
    await wait(300);
    // The focus is still on ME, but the mouse was the last to speak.
    expect(state()).toBeNull();
    key(card(ME), 'Shift');
    await wait(150);
    expect(lit()).toEqual(['ME', 'a', 'e']);
    (document.activeElement as HTMLElement).blur();
    expect(state()).toBe('off');
  });

  it('a focus from a mouse press does not count as one of the keyboard', async () => {
    await make();
    focusVisible = false;
    card('a').focus();
    await wait(300);
    expect(state()).toBeNull();
  });

  it('a focus given by the program is no wish', async () => {
    const tree = await make();
    tree.focus(true);
    await wait(300);
    expect(document.activeElement).toBe(card(ME));
    expect(state()).toBeNull();
  });

  it('keeps the songs of other features unfaded, also in the next scene, until told otherwise', async () => {
    const tree = await make();
    keepLit(canvas(), ['f', 'nobody']);
    const kept = () => all('.keep-lit').map((e) => `${e.classList[0]} ${e.dataset.key}`);
    expect(kept()).toEqual(['card f', 'label f']);
    over('b');
    await wait(150);
    leave();
    tree.update(scene(), 'none');
    expect(kept()).toEqual(['card f', 'label f']);
    keepLit(canvas(), ['e']);
    expect(kept()).toEqual(['card e', 'label e']);
    keepLit(canvas(), []);
    expect(kept()).toEqual([]);
  });

  it('names of the lens belong to the right side', async () => {
    await make({ whole: false });
    const spots: SceneNode[] = [...NODES(), node('near', ME, 250, 330), node('child', 'b', 230, 270)];
    document.body.replaceChildren();
    const tree = createTree({ song: (id) => ({ id, title: id, artist: '가수' }), name: () => '지원', reason: () => null, onPress: () => {}, onResize: () => {}, isNarrow: () => false });
    document.body.replaceChildren(tree.el, tree.controls);
    tree.update(scene(spots), 'none');
    wheel(-200, 250, 300);
    await wait(600);
    // The names come with the lens, after the song has lit up.
    over('b');
    await wait(400);
    expect(lit()).toContain('b');
    const names = all('.lens-name').filter((el) => el.getAttribute('display') !== 'none');
    expect(names.map((el) => el.dataset.id)).toEqual(expect.arrayContaining(['near', 'child']));
    for (const el of names) expect(el.classList.contains('lit')).toBe(lit().includes(el.dataset.id!));
  });

  it('changes no place, no name for screen readers and no order of the songs at rest', async () => {
    await make({ whole: false });
    over('b');
    await wait(1500);
    leave();
    over('b');
    await wait(90);
    const read = () => all('.card').map((c) => [c.dataset.key, c.getAttribute('transform'), c.getAttribute('aria-label'), c.getAttribute('tabindex'), c.getAttribute('opacity')].join('|'));
    const before = read();
    await wait(30);
    expect(state()).toBe('on');
    expect(read()).toEqual(before);
  });
});

describe('추천 흐름', () => {
  const light = () => document.querySelector('.flow-light');
  const at = () => [Number(light()!.getAttribute('cx')), Number(light()!.getAttribute('cy'))] as [number, number];
  const glowing = () => all('.flow-glow').map((g) => Number(g.getAttribute('opacity')) > 0);

  it('takes 1 to 1.3 s', () => {
    expect(flowTime(1)).toBe(FLOW_LEAST_MS);
    expect(flowTime(3)).toBeGreaterThan(flowTime(2));
    expect(flowTime(50)).toBe(FLOW_MOST_MS);
  });

  it('cuts a line with its corners', () => {
    const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(stretch(line, 5, 15)).toEqual([{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }]);
    expect(stretch(line, 0, 20)).toEqual(line);
    expect(stretch(line, 2, 4)).toEqual([{ x: 2, y: 0 }, { x: 4, y: 0 }]);
    expect(stretch([line[0]!, line[0]!], 0, 0).every((p) => Number.isFinite(p.x))).toBe(true);
  });

  it('runs from ME over every song of the path to the red one, once', async () => {
    const tree = await make();
    tree.select('c');
    tree.flow('c');
    expect($('.flow').getAttribute('aria-hidden')).toBe('true');
    expect($('.flow').getAttribute('pointer-events')).toBe('none');
    expect(at()).toEqual([450, 300]);
    expect(all('.flow-glow')).toHaveLength(4);
    const xs: number[] = [];
    const lights = [false, false, false, false];
    for (let t = 0; t < 1100; t += 40) {
      await wait(40);
      if (!light()) break;
      xs.push(at()[0]);
      const now = glowing();
      now.forEach((on, i) => { if (on) lights[i] = true; });
      // No song lights up before the light is there.
      if (at()[0] > 270) expect(now[2]).toBe(false);
      expect(at()[1]).toBe(300);
    }
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
    expect(xs.at(-1)).toBe(150);
    expect(lights).toEqual([true, true, true, true]);
    await wait(flowTime(3) - 1000);
    expect($('.flow').childNodes).toHaveLength(0);
    await wait(2000);
    expect($('.flow').childNodes).toHaveLength(0);
  });

  it('starts again when it is called again, and the first end does not cut the second run short', async () => {
    const tree = await make();
    tree.select('c');
    tree.flow('c');
    await wait(700);
    expect(at()[0]).toBeLessThan(300);
    tree.flow('c');
    expect(at()[0]).toBe(450);
    await wait(800);
    expect(light()).not.toBeNull();
    await wait(800);
    expect(light()).toBeNull();
  });

  it('stops when another song is chosen, when the details close and when the scene changes', async () => {
    const tree = await make();
    const go = async () => {
      tree.select('c');
      tree.flow('c');
      await wait(200);
      expect(light()).not.toBeNull();
    };
    await go();
    tree.select('c');
    expect(light()).not.toBeNull();
    tree.select('f');
    expect(light()).toBeNull();
    await go();
    tree.select(null);
    expect(light()).toBeNull();
    await go();
    tree.update(scene(), 'adjust', true);
    expect(light()).toBeNull();
    await wait(2000);
    expect(light()).toBeNull();
  });

  it('waits for a scene animation, unless the choice is gone by then', async () => {
    const tree = await make();
    tree.select('c');
    tree.update(scene(), 'adjust', true);
    tree.flow('c');
    expect(light()).toBeNull();
    await wait(700);
    expect(light()).not.toBeNull();
    tree.update(scene(), 'adjust', true);
    tree.flow('c');
    tree.select(null);
    await wait(600);
    expect(light()).toBeNull();
  });

  it('a wait for the light does not outlive the next scene', async () => {
    const tree = await make();
    tree.select('c');
    tree.update(scene(), 'adjust', true);
    tree.flow('c');
    tree.update(scene(), 'adjust', true);
    await wait(700);
    expect(light()).toBeNull();
  });

  it('the marked path follows the zoom with reduced motion too', async () => {
    const tree = await make({ still: true });
    tree.select('c');
    tree.flow('c');
    wheel(-300);
    expect(place('c')[0]).not.toBeCloseTo(150, 0);
    expect(Number(all('.flow-glow')[3]!.getAttribute('cx'))).toBeCloseTo(place('c')[0], 0);
  });

  it('is only for red songs', async () => {
    const tree = await make();
    tree.flow('b');
    tree.flow('nobody');
    await wait(50);
    expect(light()).toBeNull();
  });

  it('follows the zoom', async () => {
    const tree = await make();
    tree.select('c');
    tree.flow('c');
    await wait(100);
    wheel(-300);
    await wait(20);
    const [x, y] = place(ME);
    const [x2] = place('c');
    expect(x - x2).toBeGreaterThan(400);
    const glow = all('.flow-glow');
    expect([Number(glow[0]!.getAttribute('cx')), Number(glow[0]!.getAttribute('cy'))].map(Math.round)).toEqual([x, y].map(Math.round));
    expect(Number(glow[3]!.getAttribute('cx'))).toBeCloseTo(x2, 0);
  });

  it('with reduced motion the path is marked for the same time and nothing moves', async () => {
    const tree = await make({ still: true });
    tree.select('c');
    tree.flow('c');
    const shown = $('.flow').innerHTML;
    expect(light()).toBeNull();
    expect($('.flow-tail').getAttribute('points')!.split(' ')).toHaveLength(4);
    expect(glowing()).toEqual([true, true, true, true]);
    await wait(flowTime(3) - 30);
    expect($('.flow').innerHTML).toBe(shown);
    await wait(60);
    expect($('.flow').innerHTML).toBe('');
  });
});

describe('소리 물결', () => {
  const rings = () => all('.ripple circle');
  const now = (id: string, seconds: number, how: 'playing' | 'loading' = 'playing') => ({ id, state: how, seconds });

  it('starts with the sound and not before, stays with it, and stops with it', async () => {
    const tree = await make();
    tree.sound(now('c', 0, 'loading'));
    tree.sound(now('c', 0));
    expect(rings()).toHaveLength(0);
    tree.sound(now('c', 0.05));
    expect(rings()).toHaveLength(3);
    expect($('.ripple').getAttribute('transform')).toBe('translate(150.0,300.0)');
    expect($('.ripple').getAttribute('aria-hidden')).toBe('true');
    expect($('.ripple').getAttribute('pointer-events')).toBe('none');
    const first = rings()[0];
    for (let s = 0.1; s < 1; s += 0.05) { await wait(50); tree.sound(now('c', s)); }
    // The same rings go on: a new ring at every report would never get anywhere.
    expect(rings()[0]).toBe(first);
    tree.sound(null);
    expect(rings()).toHaveLength(0);
  });

  it('stops when no progress comes (paused from outside, loading), and goes on with it', async () => {
    const tree = await make();
    tree.sound(now('c', 1));
    await wait(SILENCE_MS - 20);
    expect(rings()).toHaveLength(3);
    await wait(40);
    expect(rings()).toHaveLength(0);
    tree.sound(now('c', 1.05));
    expect(rings()).toHaveLength(3);
  });

  it('goes over to the next song only when that one sounds', async () => {
    const tree = await make();
    tree.sound(now('c', 1));
    tree.sound(now('f', 0, 'loading'));
    expect(rings()).toHaveLength(0);
    tree.sound(now('f', 0.1));
    expect($('.ripple').getAttribute('transform')).toBe('translate(750.0,300.0)');
  });

  it('shows nothing for a song outside the graph, also after a scene without it', async () => {
    const tree = await make();
    tree.sound(now('elsewhere', 1));
    expect(rings()).toHaveLength(0);
    tree.sound(now('c', 1));
    tree.update(scene(NODES().filter((n) => n.id !== 'c')), 'none', true);
    expect(rings()).toHaveLength(0);
    tree.sound(now('c', 1.1));
    tree.update(scene(), 'none', true);
    expect(rings()).toHaveLength(3);
  });

  it('follows the zoom and the lens', async () => {
    const tree = await make();
    tree.sound(now('c', 1));
    wheel(-300);
    for (let i = 0; i < 14; i++) { await wait(50); tree.sound(now('c', 1.1 + i / 20)); }
    const [x, y] = place('c');
    expect(x).not.toBeCloseTo(150, 0);
    expect($('.ripple').getAttribute('transform')).toBe(`translate(${x.toFixed(1)},${y.toFixed(1)})`);
  });

  it('is one still ring with reduced motion', async () => {
    const tree = await make({ still: true });
    tree.sound(now('c', 1));
    expect(rings().map((r) => r.getAttribute('class'))).toEqual(['ripple-still']);
  });
});
