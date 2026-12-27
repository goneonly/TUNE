/**
 * 추천 흐름 (design doc 21): a light runs once from ME along the path to a recommended song, and every song on the way lights up as it passes.
 * Drawn in a layer of its own from the places the songs have on the screen at that moment, so it follows the zoom, a drag and the lens.
 * With reduced motion the whole path is marked for the same time instead. Nothing runs when no light is on its way.
 */
import './fx.css';
import { easeSinInOut } from 'd3';
import { setAttrs, svg } from './dom';

/** Centre and radius of a song as it is drawn now, on the screen; null when it is not there. */
export type Spot = { x: number; y: number; r: number };
export type SpotOf = (id: string) => Spot | null;

/** All in all, for a song next to ME and for one far away. */
export const FLOW_LEAST_MS = 1000;
export const FLOW_MOST_MS = 1300;
const PER_STEP_MS = 75;
/** After the light has arrived, the last song glows this much longer. */
const GLOW_MS = 320;
/** Length of the tail, in px. */
const TAIL = 70;

export const flowTime = (steps: number) => Math.min(FLOW_MOST_MS, FLOW_LEAST_MS + PER_STEP_MS * Math.max(0, steps - 1));

/** The part of a line through `points` between two distances from its start, with the corners in between. */
export function stretch(points: readonly { x: number; y: number }[], from: number, to: number): { x: number; y: number }[] {
  const part: { x: number; y: number }[] = [];
  let gone = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const at = (d: number) => (length ? { x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length } : { x: b.x, y: b.y });
    if (gone + length >= from && gone <= to) {
      if (!part.length) part.push(at(Math.max(0, from - gone)));
      part.push(at(Math.min(length, to - gone)));
    }
    gone += length;
  }
  return part;
}

export function createFlow(spotOf: SpotOf, prefersStill: () => boolean) {
  const el = svg('g', { class: 'flow', 'aria-hidden': 'true', 'pointer-events': 'none' });
  const tail = svg('polyline', { class: 'flow-tail' });
  const light = svg('circle', { class: 'flow-light', r: 5 });
  let run: { path: readonly string[]; still: boolean; time: number; began: number | null; now: number; glows: SVGCircleElement[]; passed: (number | null)[] } | null = null;
  let raf = 0;
  let over: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    if (!run) return;
    run = null;
    cancelAnimationFrame(raf);
    clearTimeout(over);
    el.replaceChildren();
  }

  function draw(): void {
    if (!run) return;
    const { path, still, time, began, now, glows, passed } = run;
    const spots = path.map(spotOf);
    // A song of the path is gone: so is the path.
    if (spots.some((s) => !s)) return stop();
    const points = spots as Spot[];
    const ends = points.map(() => 0);
    for (let i = 1; i < points.length; i++) ends[i] = ends[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    const length = ends.at(-1)!;
    const elapsed = began === null ? 0 : now - began;
    const travelled = easeSinInOut(Math.min(1, elapsed / (time - GLOW_MS)));
    const head = still ? length : travelled * length;
    const part = stretch(points, still ? 0 : Math.max(0, head - TAIL), head);
    setAttrs(tail, { points: part.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') });
    const front = part.at(-1) ?? points[0]!;
    if (!still) {
      // It goes out when it has arrived; the tail runs into the song with it.
      const left = travelled < 1 ? 1 : Math.max(0, 1 - (elapsed - (time - GLOW_MS)) / GLOW_MS);
      setAttrs(light, { cx: front.x.toFixed(1), cy: front.y.toFixed(1), opacity: left.toFixed(2) });
      setAttrs(tail, { opacity: left.toFixed(2) });
    }
    glows.forEach((glow, i) => {
      const { x, y, r } = points[i]!;
      if (passed[i] === null && (still || travelled >= 1 || head >= ends[i]! - r)) passed[i] = elapsed;
      const age = passed[i] === null ? 1 : still ? 0 : Math.min(1, (elapsed - passed[i]!) / GLOW_MS);
      setAttrs(glow, { cx: x.toFixed(1), cy: y.toFixed(1), r: (r + 3 + (still ? 0 : 5 * age)).toFixed(1), opacity: (1 - age).toFixed(2) });
    });
  }

  function frame(time: number): void {
    if (!run) return;
    run.began ??= time;
    run.now = time;
    if (time - run.began >= run.time) return stop();
    draw();
    if (run) raf = requestAnimationFrame(frame);
  }

  return {
    el,
    /** Sends the light along these songs, ME first; again from the start when it is on its way already. */
    play(path: readonly string[]): void {
      stop();
      if (path.length < 2) return;
      const still = prefersStill();
      const time = flowTime(path.length - 1);
      const glows = path.map(() => svg('circle', { class: 'flow-glow', opacity: 0 }));
      run = { path, still, time, began: null, now: 0, glows, passed: path.map(() => null) };
      el.replaceChildren(tail, ...glows, ...(still ? [] : [light]));
      setAttrs(tail, { opacity: null });
      draw();
      if (!run) return;
      if (!still) raf = requestAnimationFrame(frame);
      // Browsers pause animation frames in hidden tabs; the light must not wait there.
      over = setTimeout(stop, still ? time : time + 250);
    },
    stop,
    /** The songs were drawn somewhere else (zoom, drag, lens). */
    follow(): void {
      if (run) draw();
    },
    /** The song the light is on its way to. */
    get target(): string | null { return run?.path.at(-1) ?? null; },
  };
}
