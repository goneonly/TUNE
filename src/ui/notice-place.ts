/** Where a notice stands on a phone: on neither the graph nor anything that can be pressed, as long as there is such a place. */

export interface Box { left: number; right: number; top: number; bottom: number }

export interface PhoneView {
  width: number;
  height: number;
  /** The empty part of the top row, between the name of the app and the menu, and where that row begins. In the window: above it when scrolled away. */
  gap: Box;
  rowLeft: number;
  /** The graph, the top bar, the play bar and everything that can be pressed. */
  taken: Box[];
  graph: Box;
  /** How high the notice is when it may be this wide. */
  heightAt: (width: number) => number;
}

/** From the edges of the window and from what the notice stays clear of, in px. */
const GAP = 4;
const EDGE = 8;

/**
 * 1. The empty part of the top row. 2. The lowest strip across the page with nothing to press (the sentence below the graph, a heading of the panel).
 * 3. The top row over the name of the app, for long texts: its button only brings the graph home, which the buttons below the graph do too.
 * 4. The upper edge of the window while the graph fills it. No place is free then; the search field or the outermost songs are the least loss.
 * null: the place of style.css, at the bottom.
 */
export function phonePlace({ width, height, gap, rowLeft, taken, graph, heightAt }: PhoneView): { left: number; width: number; bottom: number } | null {
  const rowInView = gap.top >= 0;
  const inRow = (left: number) => {
    const wide = gap.right - left;
    const high = wide > 0 ? heightAt(wide) : Infinity;
    return rowInView && high <= gap.bottom - gap.top ? { left, width: wide, bottom: (gap.top + gap.bottom + high) / 2 } : null;
  };
  const beside = inRow(gap.left);
  if (beside) return beside;

  const across = { left: EDGE, width: width - 2 * EDGE };
  const high = heightAt(across.width);
  let floor = height - EDGE;
  for (const { top, bottom } of [...taken].sort((a, b) => b.bottom - a.bottom)) {
    if (floor - Math.max(bottom + GAP, EDGE) >= high) break;
    floor = Math.min(floor, top - GAP);
  }
  if (floor - high >= EDGE) return { ...across, bottom: floor };

  return inRow(rowLeft) ?? (graph.bottom > height / 2 ? { ...across, bottom: EDGE + high } : null);
}
