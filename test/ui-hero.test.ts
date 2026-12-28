// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHero, type Hero } from '../src/ui/hero';

/** Frames only come when the test asks for them. */
let frames = new Map<number, FrameRequestCallback>();
let ids = 0;
let now = 1000;
let hero: Hero;

const tick = (ms = 16) => {
  now += ms;
  const due = [...frames.values()];
  frames = new Map();
  due.forEach((run) => run(now));
};
const run = (ms: number) => { for (let t = 0; t < ms; t += 16) tick(); };

const make = (options?: { still?: boolean }) => {
  hero = createHero(options);
  document.body.append(hero.el);
  return hero;
};
/** The songs near to far, then me. */
const groups = () => [...hero.el.querySelectorAll('.hero-node')];
const spotOf = (g: Element) => {
  const [x, y, scale] = g.getAttribute('transform')!.match(/-?\d+(\.\d+)?/g)!.map(Number) as [number, number, number];
  return { x, y, scale };
};
const spots = () => groups().map(spotOf);
const branches = () => {
  const [a, b, c, me] = spots() as [Spot, Spot, Spot, Spot];
  return [a, b, c].map((s) => ({ away: Math.hypot(s.x - me.x, s.y - me.y), angle: (Math.atan2(s.y - me.y, s.x - me.x) * 180) / Math.PI }));
};
type Spot = ReturnType<typeof spotOf>;
const gaps = () => {
  const [a, b, c] = branches().map((one) => one.angle) as [number, number, number];
  return [b - a, c - b, a - c].map((gap) => (gap + 720) % 360);
};
const pointer = (type: string, target: EventTarget, x: number, y: number, more: PointerEventInit = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  for (const [key, value] of Object.entries({ pointerId: 1, pointerType: 'mouse', isPrimary: true, ...more })) Object.defineProperty(e, key, { value });
  target.dispatchEvent(e);
};
const hit = (i: number) => groups()[i]!.querySelector('.hero-hit')!;
const pulsing = () => hero.el.querySelectorAll('.hero-pulse[visibility="visible"]').length;
const inBox = () => spots().every(({ x, y, scale }) => [x, y, scale].every(Number.isFinite) && x >= 10 && x <= 410 && y >= 10 && y <= 210);

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++ids, cb); return ids; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => {
  hero.stop();
  hero.el.remove();
  vi.unstubAllGlobals();
});

describe('the small graph of the sign-up', () => {
  it('has three songs 120 degrees apart at three distances, complete without enter()', () => {
    make();
    gaps().forEach((gap) => expect(gap).toBeCloseTo(120, 0));
    const [near, middle, far] = branches().map((one) => one.away) as [number, number, number];
    expect(middle - near).toBeGreaterThan(25);
    expect(far - middle).toBeGreaterThan(25);
    expect(spots().every((s) => s.scale === 1)).toBe(true);
    // Every line ends at its song.
    hero.el.querySelectorAll('.hero-line').forEach((line, i) => {
      expect(Number(line.getAttribute('x2'))).toBeCloseTo(spots()[i]!.x, 1);
      expect(Number(line.getAttribute('y2'))).toBeCloseTo(spots()[i]!.y, 1);
    });
    expect(hero.el.getAttribute('aria-hidden')).toBe('true');
    expect(hero.circle().classList.contains('hero-me')).toBe(true);
  });

  it('shows the name, or 나, and a new letter sends a pulse', () => {
    make();
    const name = () => hero.el.querySelector('text')!.textContent;
    expect(name()).toBe('나');
    hero.setName('');
    expect(pulsing()).toBe(0);
    hero.setName('지원');
    expect(name()).toBe('지원');
    expect(pulsing()).toBe(3);
    run(1200);
    expect(pulsing()).toBe(0);
    hero.setName(' ');
    expect(name()).toBe('나');
  });

  it('keeps the angles and the order of the distances while it drifts', () => {
    make();
    hero.enter();
    run(3000);
    const before = spots()[2]!;
    for (let i = 0; i < 20; i++) {
      run(1000);
      // The springs follow a little late, so not to the last digit.
      gaps().forEach((gap) => expect(Math.abs(gap - 120)).toBeLessThan(1.5));
      const away = branches().map((one) => one.away);
      expect(away).toEqual([...away].sort((a, b) => a - b));
      expect(inBox()).toBe(true);
    }
    expect(spots()[2]).not.toEqual(before);
  });

  it('opens with me first, then near, middle and far', () => {
    make();
    hero.enter();
    expect(spots().map((s) => s.scale)).toEqual([0, 0, 0, 0]);
    const order: number[] = [];
    for (let t = 0; t < 2500; t += 16) {
      tick();
      spots().forEach((s, i) => { if (s.scale > 0.5 && !order.includes(i)) order.push(i); });
    }
    expect(order).toEqual([3, 0, 1, 2]);
    spots().forEach((s) => expect(s.scale).toBeCloseTo(1, 1));
  });

  it.each([0, 1, 2, 3])('node %i follows the pointer inside the box and springs back', (i) => {
    make();
    const home = spots()[i]!;
    pointer('pointerdown', hit(i), home.x, home.y);
    expect(pulsing()).toBe(i === 3 ? 3 : 1);
    pointer('pointermove', window, home.x + 20, home.y - 12);
    tick();
    expect(spots()[i]!.x).toBeGreaterThan(home.x + 12);
    pointer('pointermove', window, 5000, -5000);
    run(200);
    expect(inBox()).toBe(true);
    pointer('pointerup', window, 5000, -5000, { pointerType: 'touch' });
    run(3000);
    // Only the slow drift is left.
    expect(Math.hypot(spots()[i]!.x - home.x, spots()[i]!.y - home.y)).toBeLessThan(18);
    expect(hero.el.hasAttribute('data-dragging')).toBe(false);
  });

  it.each(['pointercancel', 'lostpointercapture'])('lets go on %s', (type) => {
    make();
    pointer('pointerdown', hit(0), 150, 190);
    expect(hero.el.hasAttribute('data-dragging')).toBe(true);
    pointer(type, hero.el, 150, 190);
    expect(hero.el.hasAttribute('data-dragging')).toBe(false);
  });

  it('marks the line of the node under the mouse', () => {
    make();
    const { x, y } = spots()[1]!;
    pointer('pointermove', hit(1), x, y);
    run(500);
    expect(spots()[1]!.scale).toBeGreaterThan(1.1);
    expect([...hero.el.querySelectorAll('.hero-line')].map((line) => line.hasAttribute('data-hot'))).toEqual([false, true, false]);
    pointer('pointerleave', hero.el, 0, 0);
    expect(hero.el.querySelector('[data-hot]')).toBeNull();
  });

  it('survives a huge gap in time', () => {
    make();
    hero.enter();
    run(2500);
    pointer('pointerdown', hit(2), 340, 55);
    pointer('pointermove', window, 20, 200);
    tick();
    pointer('pointerup', window, 20, 200);
    for (const gap of [3_600_000, 16, 1e9, 0, -50, 16]) {
      tick(gap);
      expect(inBox()).toBe(true);
    }
    run(3000);
    gaps().forEach((gap) => expect(Math.abs(gap - 120)).toBeLessThan(1.5));
  });

  it('leaves no frame after stop(), when it is taken out, or while the page is hidden', () => {
    make();
    hero.enter();
    tick();
    expect(frames.size).toBe(1);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    tick();
    expect(frames.size).toBe(0);
    hidden.mockRestore();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(frames.size).toBe(1);
    hero.el.remove();
    tick();
    expect(frames.size).toBe(0);
    document.body.append(hero.el);
    hero.enter();
    pointer('pointerdown', hit(0), 150, 190);
    expect(frames.size).toBe(1);
    hero.stop();
    hero.stop();
    expect(frames.size).toBe(0);
    pointer('pointermove', window, 10, 10);
    pointer('pointermove', hit(0), 10, 10);
    document.dispatchEvent(new Event('visibilitychange'));
    hero.enter();
    hero.setName('끝');
    expect(frames.size).toBe(0);
    // Stopped in the middle of the opening, it is still complete.
    expect(spots().every((s) => s.scale > 0.9)).toBe(true);
  });

  it('with reduced motion only follows the hand, and is back at once', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    make();
    const rest = spots();
    hero.enter();
    hero.setName('지원');
    expect(spots()).toEqual(rest);
    pointer('pointerdown', hit(0), rest[0]!.x, rest[0]!.y);
    pointer('pointermove', window, rest[0]!.x - 40, rest[0]!.y);
    expect(spots()[0]!.x).toBeCloseTo(rest[0]!.x - 40, 0);
    pointer('pointerup', window, 0, 0, { pointerType: 'touch' });
    expect(spots()).toEqual(rest);
    expect(pulsing()).toBe(0);
    expect(frames.size).toBe(0);
  });

  it('works where there are no animation frames', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    make({ still: false });
    const rest = spots();
    hero.enter();
    pointer('pointerdown', hit(1), 90, 30);
    pointer('pointerup', window, 90, 30, { pointerType: 'touch' });
    expect(spots()).toEqual(rest);
  });
});
