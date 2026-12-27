/**
 * 소리 물결 (design doc 21): soft rings around the song whose 10-second preview sounds right now. The rings are a CSS animation (fx.css);
 * this file only puts them where the song is. The player reports its progress about every 50 ms, so when the reports stay away the
 * sound does too (paused from outside, still loading), and the rings go until it moves on.
 */
import './fx.css';
import { setAttrs, svg } from './dom';
import type { SpotOf } from './flow';
import type { PreviewNow } from './preview';

/** No progress for this long means no sound. */
export const SILENCE_MS = 300;
const RINGS = 3;
/** The rings of a very small song start this wide, in px, or they would hardly be seen. */
const LEAST_RADIUS = 8;

export function createRipple(spotOf: SpotOf, prefersStill: () => boolean) {
  const el = svg('g', { class: 'ripple', 'aria-hidden': 'true', 'pointer-events': 'none' });
  let playing: string | null = null;
  let silence: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    clearTimeout(silence);
    if (playing === null) return;
    playing = null;
    el.replaceChildren();
  }

  function follow(): void {
    if (playing === null) return;
    const spot = spotOf(playing);
    // Not in this graph, or not there yet: the rings wait.
    if (!spot) return el.replaceChildren();
    if (!el.childNodes.length) {
      const still = prefersStill();
      el.append(...Array.from({ length: still ? 1 : RINGS }, () => svg('circle', { class: still ? 'ripple-still' : 'ripple-ring' })));
    }
    el.setAttribute('transform', `translate(${spot.x.toFixed(1)},${spot.y.toFixed(1)})`);
    const r = (Math.max(LEAST_RADIUS, spot.r) + (el.childNodes.length === 1 ? 8 : 2)).toFixed(1);
    if (el.firstElementChild!.getAttribute('r') !== r) for (const ring of el.children) setAttrs(ring, { r });
  }

  return {
    el,
    /** What the player says: rings only once the sound has really begun to move. */
    sound(now: PreviewNow | null): void {
      if (now?.state !== 'playing' || now.seconds <= 0) return stop();
      clearTimeout(silence);
      silence = setTimeout(stop, SILENCE_MS);
      if (playing === now.id) return;
      stop();
      silence = setTimeout(stop, SILENCE_MS);
      playing = now.id;
      follow();
    },
    /** The songs were drawn somewhere else. */
    follow,
  };
}
