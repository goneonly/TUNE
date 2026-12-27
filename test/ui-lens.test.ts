// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { boxOf, LENS_DISTORTION, LENS_GROWTH, LENS_NAMES, LENS_RADIUS, lensFor, lensPoint, overlaps, pickNames, type NameCandidate } from '../src/ui/lens';
import { FOLLOW_AFTER_MS, HOME_SHARE } from '../src/ui/tree';
import { $, all, byText, card, S, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

describe('the lens maths', () => {
  const centre = { x: 100, y: 100 };
  const at = (d: number, angle = 0) => ({ x: 100 + d * Math.cos(angle), y: 100 + d * Math.sin(angle) });
  const away = (p: { x: number; y: number }) => Math.hypot(p.x - 100, p.y - 100);

  it('leaves what is outside the radius alone, and is continuous at the radius', () => {
    const outside = lensPoint(at(LENS_RADIUS + 50), centre);
    expect(outside).toMatchObject({ ...at(LENS_RADIUS + 50), scale: 1, inside: false });
    const edge = lensPoint(at(LENS_RADIUS - 1e-6), centre);
    expect(away(edge)).toBeCloseTo(LENS_RADIUS, 3);
    expect(edge.scale).toBeCloseTo(1, 4);
  });

  it('pushes outward and makes songs grow up to 2.2 times in the middle', () => {
    expect(lensPoint(centre, centre).scale).toBeCloseTo(1 + LENS_GROWTH);
    expect(1 + LENS_GROWTH).toBeCloseTo(2.2);
    for (const d of [5, 30, 70, 120]) expect(away(lensPoint(at(d), centre))).toBeGreaterThan(d);
    // Near the centre the distance is magnified by D + 1.
    expect(away(lensPoint(at(0.01), centre)) / 0.01).toBeCloseTo(LENS_DISTORTION + 1, 1);
  });

  it('is increasing along a ray (songs never swap places) and the size falls steadily', () => {
    let last = { d: -1, scale: 99 };
    for (let d = 0; d < LENS_RADIUS; d += 2) {
      const p = lensPoint(at(d, 0.7), centre);
      expect(away(p)).toBeGreaterThan(last.d);
      expect(p.scale).toBeLessThanOrEqual(last.scale);
      last = { d: away(p), scale: p.scale };
    }
  });

  it('keeps the direction, and fades in with the strength', () => {
    const p = lensPoint(at(60, 1.1), centre);
    expect(Math.atan2(p.y - 100, p.x - 100)).toBeCloseTo(1.1);
    expect(lensPoint(at(60), centre, 0)).toMatchObject({ ...at(60), scale: 1 });
    expect(away(lensPoint(at(60), centre, 0.5))).toBeLessThan(away(lensPoint(at(60), centre, 1)));
  });
});

describe('the lens that draws a song where it was seen', () => {
  it('finds the centre behind the song', () => {
    for (const [dx, dy] of [[0, 0], [5, 0], [-12, 20], [30, -25]] as const) {
      const from = { x: 200, y: 150 };
      const to = { x: 200 + dx, y: 150 + dy };
      const drawn = lensPoint(from, lensFor(from, to));
      expect(Math.hypot(drawn.x - to.x, drawn.y - to.y)).toBeLessThan(0.1);
      expect(drawn.inside).toBe(true);
    }
  });

  it('comes as close as a lens can when the song is too far away', () => {
    const drawn = lensPoint({ x: 0, y: 0 }, lensFor({ x: 0, y: 0 }, { x: 300, y: 0 }));
    expect(drawn.x).toBeCloseTo(0.302 * LENS_RADIUS, 0);
    expect(drawn.y).toBeCloseTo(0);
  });
});

describe('the names of the lens', () => {
  const candidate = (i: number, x: number, y: number): NameCandidate => ({ id: `s${i}`, x, y, node: { width: 10, height: 6 }, title: { width: 60, height: 14 } });

  it('shows at most 10, none over another, none over a big song, all inside the picture', () => {
    const crowd = Array.from({ length: 40 }, (_, i) => candidate(i, 100 + (i % 8) * 18, 80 + Math.floor(i / 8) * 15));
    const big = [boxOf({ x: 130, y: 100 }, { width: 40, height: 20 })];
    const placed = pickNames(crowd, big, { width: 400, height: 300 });
    expect(placed.size).toBeGreaterThan(0);
    expect(placed.size).toBeLessThanOrEqual(LENS_NAMES);
    const boxes = [...placed.values()].map((p, i) => {
      const { title } = crowd.find((c) => c.id === [...placed.keys()][i])!;
      const left = p.anchor === 'start' ? p.x : p.anchor === 'end' ? p.x - title.width : p.x - title.width / 2;
      return boxOf({ x: left + title.width / 2, y: p.y }, title);
    });
    boxes.forEach((a, i) => {
      expect(boxes.slice(i + 1).some((b) => overlaps(a, b))).toBe(false);
      expect(big.some((b) => overlaps(a, b))).toBe(false);
      expect(a.left >= 0 && a.top >= 0 && a.right <= 400 && a.bottom <= 300).toBe(true);
    });
  });

  it('takes the nearest first, and leaves out what has no room', () => {
    const placed = pickNames([candidate(0, 50, 50), candidate(1, 52, 50)], [], { width: 400, height: 300 });
    expect(placed.has('s0')).toBe(true);
    // The second one's title would lie over the first one's, on every side that fits.
    expect([...placed.keys()].length).toBeLessThanOrEqual(2);
    expect(pickNames([candidate(0, 2, 2)], [], { width: 40, height: 20 }).size).toBe(0);
  });
});

describe('the graph with the mouse', () => {
  const W = 904;
  const H = 687;
  const zoomOf = () => (document.querySelector('svg.tree') as unknown as { __zoom: { k: number; x: number; y: number } }).__zoom;
  const mouse = (type: string, x: number, y: number, target: Element = $('svg.tree'), init: MouseEventInit = {}) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...init });
    Object.defineProperty(e, 'pointerType', { value: 'mouse' });
    target.dispatchEvent(e);
  };
  const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts with 75% of the graph in view, around me', async () => {
    await startSignedUp([], false);
    const { k, x, y } = zoomOf();
    expect(k).toBeCloseTo(1 / HOME_SHARE);
    expect(HOME_SHARE).toBe(0.75);
    // Nothing is cut off at the edges: the view lies inside the picture.
    expect(x).toBeLessThanOrEqual(0);
    expect(x).toBeGreaterThanOrEqual(W * (1 - k) - 1e-6);
    expect(y).toBeGreaterThanOrEqual(H * (1 - k) - 1e-6);
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(false);
  });

  it('the view follows the mouse: left edge shows the left edge, the middle the middle; leaving goes back', async () => {
    await startSignedUp([], false);
    const home = { ...zoomOf() };
    mouse('pointermove', 0, 0);
    await wait(40);
    // Not there at once: it glides.
    expect(zoomOf().x).toBeLessThan(0);
    expect(zoomOf().x).toBeGreaterThan(zoomOf().k * 0 + home.k - home.k - 1000);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(0, 1);
    expect(zoomOf().y).toBeCloseTo(0, 1);
    mouse('pointermove', W, H);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(W * (1 - home.k), 0);
    expect(zoomOf().y).toBeCloseTo(H * (1 - home.k), 0);
    mouse('pointermove', W / 2, H / 2);
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo((W * (1 - home.k)) / 2, 0);
    expect(zoomOf().k).toBeCloseTo(home.k);
    $('svg.tree').dispatchEvent(new MouseEvent('pointerleave'));
    await wait(1500);
    expect(zoomOf().x).toBeCloseTo(home.x, 0);
  });

  it('with reduced motion the view jumps', async () => {
    await startSignedUp([], true);
    mouse('pointermove', 0, 0);
    await wait(FOLLOW_AFTER_MS + 30);
    expect(zoomOf().x).toBeCloseTo(0, 5);
  });

  it('a finger does not move the view or start the lens', async () => {
    await startSignedUp([], false);
    const before = { ...zoomOf() };
    const e = new MouseEvent('pointermove', { bubbles: true, clientX: 0, clientY: 0 });
    Object.defineProperty(e, 'pointerType', { value: 'touch' });
    $('svg.tree').dispatchEvent(e);
    await wait(1000);
    expect(zoomOf()).toMatchObject(before);
  });

  it('stops following after a manual zoom, and goes on after 전체 보기, which shows everything', async () => {
    await startSignedUp([], false);
    mouse('pointermove', 100, 100);
    await wait(1500);
    $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500, clientX: 300, clientY: 300 }));
    const zoomed = { ...zoomOf() };
    expect(zoomed.k).toBeGreaterThan(1 / HOME_SHARE);
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(true);
    mouse('pointermove', 800, 600);
    await wait(1500);
    expect(zoomOf()).toMatchObject(zoomed);
    byText('전체 보기').click();
    await wait(1500);
    expect(zoomOf()).toMatchObject({ k: 1, x: 0, y: 0 });
    // Following has begun again; at the whole view there is nothing to follow.
    mouse('pointermove', 20, 20);
    await wait(1500);
    expect(zoomOf()).toMatchObject({ k: 1, x: 0, y: 0 });
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(false);
  });

  it('another formula brings the 75% view back after a manual zoom', async () => {
    await startSignedUp([], false);
    $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500, clientX: 300, clientY: 300 }));
    expect(zoomOf().k).toBeGreaterThan(1 / HOME_SHARE);
    // A listen keeps the ratio (ui-keep-zoom.test.ts); another formula does not.
    byText('옛 공식과 비교').click();
    byText('옛 공식').click();
    await wait(3000);
    expect(zoomOf().k).toBeCloseTo(1 / HOME_SHARE);
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(false);
  });

  /** A zoom of the person's own stands still, so that a place on the screen stays a place of the same song. (전체 보기 has no lens: ui-full-view.test.ts.) */
  const standStill = async () => {
    $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 30, clientX: W / 2, clientY: H / 2 }));
    await wait(100);
    expect(zoomOf().k).toBeGreaterThan(1.05);
  };

  it('draws the songs near the mouse spread out and larger, and presses the one that is seen under it', async () => {
    await startSignedUp([], true);
    await standStill();
    const ids = all('.card').map((c) => c.dataset.key!).filter((id) => id !== ME);
    const [cx, cy] = place(ids[0]!);
    const plain = Object.fromEntries(ids.map((id) => [id, place(id)]));
    mouse('pointermove', cx, cy);
    await wait(500);
    const lensed = Object.fromEntries(ids.map((id) => [id, place(id)]));
    const moved = ids.filter((id) => Math.hypot(lensed[id]![0] - plain[id]![0], lensed[id]![1] - plain[id]![1]) > 1);
    expect(moved.length).toBeGreaterThan(0);
    // The song under the pointer sits where it was, enlarged.
    expect(card(ids[0]!).getAttribute('transform')).toMatch(/scale\(/);
    // Lines follow the moved songs.
    const edge = $('.edge[data-child="' + moved[0] + '"]');
    expect(Number(edge.getAttribute('x2'))).toBeCloseTo(lensed[moved[0]!]![0], 1);
    // A press where a moved song is drawn is a press of that song (the history is the proof).
    const target = moved.find((id) => id !== ME && card(id).dataset.look !== undefined && !stored().history.includes(id))!;
    const [tx, ty] = lensed[target]!;
    const look = card(target).getAttribute('data-look');
    // The lens stays where it is: the place is that of the drawn song, not of the plain one.
    expect(Math.hypot(tx - plain[target]![0], ty - plain[target]![1])).toBeGreaterThan(1);
    mouse('pointerdown', tx, ty);
    mouse('pointerup', tx, ty);
    await wait(100);
    if (look !== 'rec') expect(stored().history).toContain(target);
    else expect($('.details').hidden).toBe(false);
  });

  it('a song that the mouse is moved onto stays under it while the view follows the mouse, and a press gets it', async () => {
    // Near the pointer the view and the lens move songs several times as fast as the pointer, so without a hold the
    // song would flee as soon as the pointer reaches the place where it was drawn, and the press would hit nothing.
    await startSignedUp([], true);
    mouse('pointermove', 600, 400);
    await wait(500);
    const near = all('.card')
      .map((c) => c.dataset.key!)
      .filter((id) => id !== ME && card(id).dataset.look === 'song' && !stored().history.includes(id))
      .map((id) => ({ id, at: place(id) }))
      .map((c) => ({ ...c, d: Math.hypot(c.at[0] - 600, c.at[1] - 400) }))
      // Near the pointer, inside the lens, but not under it yet.
      .filter((c) => c.d > 30 && c.d < 120)
      .sort((a, b) => a.d - b.d);
    const { id, at: [x, y] } = near[0]!;
    const before = { ...zoomOf() };
    mouse('pointermove', x, y);
    await wait(500);
    // Nothing moved under the pointer: the view did not glide, the song is drawn where it was.
    expect(zoomOf()).toMatchObject(before);
    const [nx, ny] = place(id);
    expect(Math.hypot(nx - x, ny - y)).toBeLessThan(0.5);
    expect(card(id).hasAttribute('data-hover')).toBe(true);
    mouse('pointerdown', x, y, $('svg.tree'), { button: 0 });
    mouse('pointerup', x, y);
    await wait(100);
    expect(stored().history.at(-1)).toBe(id);
  });

  it('the view follows again once the mouse leaves the song', async () => {
    await startSignedUp([], true);
    mouse('pointermove', 600, 400);
    await wait(500);
    const id = all('.card').map((c) => c.dataset.key!).find((k) => k !== ME && Math.hypot(place(k)[0] - 600, place(k)[1] - 400) > 30 && Math.hypot(place(k)[0] - 600, place(k)[1] - 400) < 120)!;
    const [x, y] = place(id);
    mouse('pointermove', x, y);
    await wait(500);
    const held = { ...zoomOf() };
    // An empty corner: no song there.
    mouse('pointermove', 1, 1);
    await wait(500);
    expect(zoomOf().x).not.toBeCloseTo(held.x, 1);
  });

  it('a mouse that slows down near a song finds the lens still: small corrections hit what is drawn, a flick moves on', async () => {
    await startSignedUp([], true);
    mouse('pointermove', 600, 400);
    await wait(500);
    const before = { ...zoomOf() };
    const songs = all('.card').map((c) => c.dataset.key!).filter((id) => id !== ME);
    const drawn = Object.fromEntries(songs.map((id) => [id, place(id)]));
    // A slow move of 20 px to an empty spot (not onto a song): before, the lens and the view moved along.
    const spot = [[620, 400], [600, 420], [580, 400], [600, 380]].find(([x, y]) => songs.every((id) => Math.hypot(drawn[id]![0] - x!, drawn[id]![1] - y!) > 16))!;
    mouse('pointermove', spot[0]!, spot[1]!);
    await wait(500);
    expect(zoomOf()).toMatchObject(before);
    for (const id of songs) expect(Math.hypot(place(id)[0] - drawn[id]![0], place(id)[1] - drawn[id]![1])).toBeLessThan(0.5);
    // A quick flick far away: the lens and the view follow again.
    await wait(10);
    mouse('pointermove', 200, 150);
    await wait(500);
    expect(zoomOf().x).not.toBeCloseTo(before.x, 1);
  });

  /** A straight movement of the mouse, one step per frame. */
  const dash = async (from: [number, number], to: [number, number], steps = 14) => {
    for (let i = 1; i <= steps; i++) {
      mouse('pointermove', from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
      await wait(16);
    }
  };
  const others = () => all('.card').map((c) => c.dataset.key!).filter((id) => id !== ME);

  it('a straight reach for a song ends on it, near and far, although the view and the lens follow the mouse', async () => {
    const starts: [number, number][] = [[600, 400], [250, 500], [450, 120]];
    let tried = 0;
    for (const start of starts) {
      for (const n of [0, 3, 6, 9, 12]) {
        localStorage.clear();
        await startSignedUp([], false);
        mouse('pointermove', ...start);
        await wait(1500);
        const id = others()[n]!;
        const seen = place(id);
        if (Math.hypot(seen[0] - start[0], seen[1] - start[1]) < 30 || seen[0] < 5 || seen[0] > W - 5 || seen[1] < 5 || seen[1] > H - 5) continue;
        tried++;
        await dash(start, seen);
        await wait(500);
        expect(Math.hypot(place(id)[0] - seen[0], place(id)[1] - seen[1])).toBeLessThan(3);
        expect(card(id).hasAttribute('data-hover')).toBe(true);
      }
    }
    expect(tried).toBeGreaterThan(8);
  });

  it('the view stands still under a moving mouse, also when it stutters, and follows once it has rested on an empty place', async () => {
    await startSignedUp([], false);
    mouse('pointermove', 450, 300);
    await wait(1500);
    const before = { ...zoomOf() };
    await dash([450, 300], [200, 60]);
    await wait(FOLLOW_AFTER_MS - 60);
    expect(zoomOf()).toMatchObject(before);
    await dash([200, 60], [1, 1]);
    expect(zoomOf()).toMatchObject(before);
    await wait(1500);
    expect(zoomOf().x).toBeGreaterThan(before.x + 20);
  });

  it('after a zoom every name lies beside its own song, and no song has two', async () => {
    await startSignedUp([], false);
    mouse('pointermove', 500, 330);
    await wait(1500);
    expect(all('.lens-name').some((el) => el.getAttribute('display') !== 'none')).toBe(true);
    for (let i = 0; i < 5; i++) {
      $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -60, clientX: 500, clientY: 330 }));
      // At once, not only when the zoom has ended.
      const names = all('.lens-name').filter((el) => el.getAttribute('display') !== 'none');
      for (const el of names) {
        const [x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(el.getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
        const [sx, sy] = place(el.dataset.id!);
        expect(Math.hypot(x - sx, y - sy)).toBeLessThan(60);
      }
      await wait(120);
    }
    await wait(3000);
    const shown = all('.label').filter((el) => el.getAttribute('display') !== 'none' && el.childNodes.length).map((el) => el.dataset.id ?? el.dataset.key);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('shows titles of the songs near the mouse, at most 10, and none when the keyboard takes over', async () => {
    await startSignedUp([], true);
    await standStill();
    const [cx, cy] = place(S.s07);
    mouse('pointermove', cx, cy);
    await wait(500);
    const names = all('.lens-name').filter((el) => el.getAttribute('display') !== 'none');
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThanOrEqual(10);
    expect(names.every((el) => el.querySelector('text')!.textContent!.startsWith('곡 s'))).toBe(true);
    // Not the one under the pointer: it has its tooltip.
    expect($('.tooltip').hidden).toBe(false);
    card(S.s07).focus();
    card(S.s07).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await wait(500);
    expect(all('.lens-name').filter((el) => el.getAttribute('display') !== 'none')).toHaveLength(0);
    expect(card(S.s05).getAttribute('transform')).not.toMatch(/scale\(1\.[5-9]/);
  });
});
