/** 장르 영역 누르기 (design doc 22): which genre area lies at a place, and the view that an area fills. Pure numbers; groups.ts draws, tree.ts moves. */
import './area-press.css';
import type { GenreGroup } from '../core/groups';
import type { GenreId } from '../core/types';

/** How long the view takes to an area. */
export const AREA_MS = 450;
/** A small area does not get larger than this, or its few songs would lie far apart. */
export const AREA_MOST = 4;
/** An empty place counts for the area only this far from every song (from its edge, in px): a missed click on a song must not move the view. */
export const AREA_CLEAR = 24;
/** Beside a song a miss reaches a little further, and the names of songs count as well. */
export const AREA_MISS = 28;
export const AREA_MISS_NAME = 10;
/** And only this long after the last press on a song. */
export const AREA_QUIET_MS = 700;
/** Room between the area and the edge of the graph, in px. */
const MARGIN = 16;

type Place = { x: number; y: number };

/** The area at a place of the scene. Where several overlap, that of the nearest song. */
export function areaAt(groups: readonly GenreGroup[], { x, y }: Place): GenreGroup | null {
  let best: GenreGroup | null = null;
  let nearest = Infinity;
  for (const group of groups) {
    for (const c of group.circles) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d <= c.r && d < nearest) [best, nearest] = [group, d];
    }
  }
  return best;
}

/** The area of a genre that has the most of these songs; the largest one when it has none of them. */
export function sameArea(groups: readonly GenreGroup[], genre: GenreId, ids: readonly string[]): GenreGroup | null {
  const had = new Set(ids);
  const shared = (g: GenreGroup) => g.ids.filter((id) => had.has(id)).length;
  return groups.filter((g) => g.genre === genre).sort((a, b) => shared(b) - shared(a) || b.ids.length - a.ids.length)[0] ?? null;
}

/** The view (translate, then scale) in which the area fills the graph as far as the zoom and the edges allow. */
export function fitView({ circles }: GenreGroup, { width, height }: { width: number; height: number }): Place & { k: number } {
  // What lies beyond the edge of the graph cannot be seen anyway.
  const left = Math.max(0, Math.min(...circles.map((c) => c.x - c.r)));
  const right = Math.min(width, Math.max(...circles.map((c) => c.x + c.r)));
  const top = Math.max(0, Math.min(...circles.map((c) => c.y - c.r)));
  const bottom = Math.min(height, Math.max(...circles.map((c) => c.y + c.r)));
  const k = Math.min(AREA_MOST, Math.max(1, Math.min((width - 2 * MARGIN) / (right - left), (height - 2 * MARGIN) / (bottom - top))));
  const shift = (size: number, middle: number) => Math.min(0, Math.max(size * (1 - k), size / 2 - k * middle));
  return { k, x: shift(width, (left + right) / 2), y: shift(height, (top + bottom) / 2) };
}

/** Room around the five songs of a category, for their names. */
const NAMES = { x: 80, y: 48 };

/** The view, no closer than `most`, in which all these places can be seen with room for the names. */
export function fitPlaces(places: readonly Place[], { width, height }: { width: number; height: number }, most: number): Place & { k: number } {
  const [xs, ys] = [places.map((p) => p.x), places.map((p) => p.y)];
  const room = { x: Math.min(NAMES.x, width * 0.15), y: Math.min(NAMES.y, height * 0.1) };
  const axis = (all: number[], size: number, margin: number) => (size - 2 * margin) / Math.max(1, Math.max(...all) - Math.min(...all));
  const k = Math.min(most, Math.max(1, Math.min(axis(xs, width, room.x), axis(ys, height, room.y))));
  const shift = (size: number, all: number[]) => Math.min(0, Math.max(size * (1 - k), size / 2 - (k * (Math.min(...all) + Math.max(...all))) / 2));
  return { k, x: shift(width, xs), y: shift(height, ys) };
}

/** Whether two views look the same: within `px` on the screen and `share` of the zoom. */
export const sameView = (a: Place & { k: number }, b: Place & { k: number }, px = 0.5, share = 0.001) =>
  Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px && Math.abs(a.k / b.k - 1) <= share;
