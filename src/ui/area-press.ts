/** 장르 영역 누르기 (design doc 22): which genre area lies at a place, and the view that an area fills. Pure numbers; groups.ts draws, tree.ts moves. */
import './area-press.css';
import type { GenreGroup } from '../core/groups';
import type { GenreId } from '../core/types';

/** How long the view takes to an area. */
export const AREA_MS = 450;
/** A small area does not get larger than this, or its few songs would lie far apart. */
export const AREA_MOST = 4;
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

/** Whether two views look the same: within `px` on the screen and `share` of the zoom. */
export const sameView = (a: Place & { k: number }, b: Place & { k: number }, px = 0.5, share = 0.001) =>
  Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px && Math.abs(a.k / b.k - 1) <= share;
