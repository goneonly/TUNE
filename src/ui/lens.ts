/** The lens around the mouse (design doc 7.6): a graphical fisheye on the screen positions, and names for the songs inside it. */
import type { Point, Size } from './layout';

/** Screen px around the pointer that the lens reaches. */
export const LENS_RADIUS = 140;
/** Distortion of the fisheye: a point at the centre of the lens is pushed out (D + 1) times as far as it is from it. */
export const LENS_DISTORTION = 2.5;
/** How much more a song grows at the centre of the lens: 1 + 1.2 = 2.2 times. */
export const LENS_GROWTH = 1.2;
/** Most names shown at a time. */
export const LENS_NAMES = 10;

export interface Lensed extends Point {
  /** Factor for the size of the song: 1 outside, up to 1 + `LENS_GROWTH` at the centre. */
  scale: number;
  /** Inside the lens, that is nearer than its radius. */
  inside: boolean;
}

/**
 * Where a screen position is drawn with the lens at `center`. `strength` 0..1 fades the lens in and out.
 * The distance from the centre goes through g(r) = (D + 1) r / (D r + 1) on r = d / radius: increasing, 0 at 0, 1 at 1 (so no jump at the edge,
 * and songs along a ray from the centre never change order).
 */
export function lensPoint(p: Point, center: Point, strength = 1, radius = LENS_RADIUS): Lensed {
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const d = Math.hypot(dx, dy);
  if (strength <= 0 || d >= radius) return { x: p.x, y: p.y, scale: 1, inside: false };
  const r = d / radius;
  const D = LENS_DISTORTION * strength;
  const factor = d === 0 ? 1 : (radius * ((D + 1) * r)) / (D * r + 1) / d;
  return { x: center.x + dx * factor, y: center.y + dy * factor, scale: 1 + LENS_GROWTH * strength * (1 - r), inside: true };
}

/**
 * Where the centre of a full lens has to be so that what lies at `from` is drawn at `to`: behind it, on the line through both.
 * The lens moves nothing further than about 0.3 of its radius; beyond that this is the centre that comes closest.
 */
export function lensFor(from: Point, to: Point, radius = LENS_RADIUS): Point {
  const wanted = Math.hypot(to.x - from.x, to.y - from.y);
  if (wanted < 0.01) return { ...from };
  const D = LENS_DISTORTION;
  // The push g(r) - r grows from 0 up to here and then falls again.
  let low = 0;
  let high = ((Math.sqrt(D + 1) - 1) / D) * radius;
  const push = (d: number) => ((D + 1) * d) / ((D * d) / radius + 1) - d;
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (push(middle) < wanted) low = middle;
    else high = middle;
  }
  return { x: from.x - ((to.x - from.x) / wanted) * high, y: from.y - ((to.y - from.y) / wanted) * high };
}

export interface Box { left: number; right: number; top: number; bottom: number }
export const boxOf = ({ x, y }: Point, { width, height }: Size): Box => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });
export const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export interface NameCandidate extends Point {
  id: string;
  /** The drawn size of the song itself. */
  node: Size;
  /** The size of its title. */
  title: Size;
}
export interface PlacedName extends Point {
  /** Where the text starts: `start` is to the right of the song, `end` to the left. */
  anchor: 'start' | 'end' | 'middle';
}

/**
 * Titles for the songs near the pointer. `candidates` come nearest first. A title goes right of its song, else left, above or below,
 * and is left out when it would overlap another shown title, a song box in `blocked`, or the edge of `bounds`.
 */
export function pickNames(candidates: readonly NameCandidate[], blocked: readonly Box[], bounds: Size, max = LENS_NAMES): Map<string, PlacedName> {
  const placed = new Map<string, PlacedName>();
  const taken: Box[] = [...blocked];
  const gap = 3;
  for (const c of candidates) {
    if (placed.size >= max) break;
    const { width: nw, height: nh } = c.node;
    const { width: tw, height: th } = c.title;
    const tries: [Point, PlacedName['anchor']][] = [
      [{ x: c.x + nw / 2 + gap + tw / 2, y: c.y }, 'start'],
      [{ x: c.x - nw / 2 - gap - tw / 2, y: c.y }, 'end'],
      [{ x: c.x, y: c.y - nh / 2 - gap - th / 2 }, 'middle'],
      [{ x: c.x, y: c.y + nh / 2 + gap + th / 2 }, 'middle'],
    ];
    for (const [centre, anchor] of tries) {
      const mine = boxOf(centre, c.title);
      if (mine.left < 0 || mine.top < 0 || mine.right > bounds.width || mine.bottom > bounds.height) continue;
      if (taken.some((other) => overlaps(mine, other))) continue;
      taken.push(mine);
      placed.set(c.id, { x: anchor === 'start' ? mine.left : anchor === 'end' ? mine.right : centre.x, y: centre.y, anchor });
      break;
    }
  }
  return placed;
}
