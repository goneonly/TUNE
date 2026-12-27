/**
 * Recommendations outside the view: while the person has zoomed in, a small red mark at the edge of the graph shows in which direction
 * each of them lies; pressing it brings the song into view. Only for the eyes and the hand: the keyboard walks to every song anyway.
 */
import './off-screen.css';
import { h, setAttrs } from './dom';
import type { Spot } from './flow';

export const OFF_SCREEN_TEXT = (rank: number, title: string) => `추천 ${rank}위 '${title}' 보기`;

/** Distance of the middle of a mark from the edge, and from the middle of the next mark, in px. */
export const MARK_INSET = 22;
export const MARK_GAP = 40;

export interface Mark { id: string; x: number; y: number; /** Direction of the song, in degrees; 0 is to the right. */ angle: number }

/**
 * Where the marks stand for songs at these places on the screen: on the way from the middle of the view to the song, at the edge.
 * Marks that would touch move along the edge. Songs in the view get none. Pure; tested directly.
 */
export function marksFor(songs: readonly { id: string; x: number; y: number; r: number }[], { width, height }: { width: number; height: number }): Mark[] {
  const [w, h_] = [width - 2 * MARK_INSET, height - 2 * MARK_INSET];
  if (w <= 0 || h_ <= 0) return [];
  const round = 2 * (w + h_);
  const [cx, cy] = [width / 2, height / 2];
  const out = songs.filter(({ x, y, r }) => x + r < 0 || y + r < 0 || x - r > width || y - r > height).map(({ id, x, y }) => {
    const [dx, dy] = [x - cx, y - cy];
    const k = Math.min(w / 2 / Math.max(1e-6, Math.abs(dx)), h_ / 2 / Math.max(1e-6, Math.abs(dy)));
    const [ex, ey] = [dx * k + w / 2, dy * k + h_ / 2];
    // Way along the edge, clockwise from the upper left corner.
    const top = Math.abs(ey) < 1e-6, right = Math.abs(ex - w) < 1e-6, bottom = Math.abs(ey - h_) < 1e-6;
    return { id, at: top ? ex : right ? w + ey : bottom ? 2 * w + h_ - ex : round - ey, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
  }).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  // A few rounds of pushing neighbours apart; the edge is a ring, so the last one is next to the first.
  const gap = Math.min(MARK_GAP, round / Math.max(1, out.length));
  for (let n = 0; n < 20 && out.length > 1; n++) {
    out.forEach((a, i) => {
      const last = i === out.length - 1;
      const b = out[last ? 0 : i + 1]!;
      const missing = gap - (b.at + (last ? round : 0) - a.at);
      if (missing <= 0.01) return;
      a.at -= missing / 2;
      b.at += missing / 2;
    });
  }
  return out.map(({ id, at, angle }) => {
    const t = ((at % round) + round) % round;
    const [x, y] = t < w ? [t, 0] : t < w + h_ ? [w, t - w] : t < 2 * w + h_ ? [2 * w + h_ - t, h_] : [0, round - t];
    return { id, x: x + MARK_INSET, y: y + MARK_INSET, angle };
  });
}

export interface OffScreenOptions {
  /** The recommended songs of the scene; none while the marks have to stay away. */
  songs: () => readonly { id: string; rank: number; title: string }[];
  spotOf: (id: string) => Spot | null;
  view: () => { width: number; height: number };
  /** Size of the lower right corner that something else covers ('최종 선택'); null when nothing does. */
  corner?: () => { width: number; height: number } | null;
  onPress: (id: string) => void;
}

export function createOffScreen({ songs, spotOf, view, corner, onPress }: OffScreenOptions) {
  const el = h('div', { class: 'off-screen', 'aria-hidden': 'true' });
  const buttons = new Map<string, HTMLButtonElement>();

  function buttonOf(id: string): HTMLButtonElement {
    let button = buttons.get(id);
    if (!button) {
      button = h('button', { type: 'button', tabindex: -1, 'data-key': id }, h('span', { class: 'off-arrow' }), h('span', { class: 'off-rank' }));
      button.addEventListener('click', () => onPress(id));
      buttons.set(id, button);
      el.append(button);
    }
    return button;
  }

  return {
    el,
    /** Puts the marks where they belong now; called whenever the songs are drawn. */
    follow(): void {
      const known = new Map(songs().map((s) => [s.id, s]));
      const marks = known.size ? marksFor([...known.keys()].flatMap((id) => { const spot = spotOf(id); return spot ? [{ id, ...spot }] : []; }), view()) : [];
      const covered = corner?.();
      if (covered) {
        const { width, height } = view();
        for (const mark of marks) {
          if (mark.x <= width - covered.width || mark.y <= height - covered.height) continue;
          // Along its edge, out of the corner.
          if (mark.y >= height - MARK_INSET - 0.5) mark.x = width - covered.width;
          else mark.y = height - covered.height;
        }
      }
      const shown = new Set(marks.map((m) => m.id));
      for (const [id, button] of buttons) {
        if (shown.has(id)) continue;
        button.remove();
        buttons.delete(id);
      }
      for (const { id, x, y, angle } of marks) {
        const button = buttonOf(id);
        const { rank, title } = known.get(id)!;
        button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        (button.firstElementChild as HTMLElement).style.transform = `rotate(${angle.toFixed(1)}deg)`;
        if (button.lastElementChild!.textContent !== String(rank)) button.lastElementChild!.textContent = String(rank);
        setAttrs(button, { title: OFF_SCREEN_TEXT(rank, title) });
      }
    },
  };
}
