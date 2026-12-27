/** The whole graph (전체 보기) has no lens: only the song under the mouse grows, in its place (design doc 7.6). Pure numbers; tree.ts draws. */

/** A song under the mouse is at least this wide, in px. */
export const HOVER_LEAST = 20;
/** Larger ones grow by this share, but by no more than HOVER_MOST px. */
export const HOVER_SHARE = 0.3;
export const HOVER_MOST = 12;
/** How long a song takes to grow or to go back. */
export const HOVER_MS = 120;
/** The grown song is left only when another one is nearer by this much, in px. */
export const HOVER_HOLD = 3;

/** Factor for the size of a song of this diameter (px) when it has grown completely. */
export function hoverScale(diameter: number): number {
  if (!(diameter > 0)) return 1;
  return Math.max(HOVER_LEAST, diameter + Math.min(diameter * HOVER_SHARE, HOVER_MOST)) / diameter;
}
