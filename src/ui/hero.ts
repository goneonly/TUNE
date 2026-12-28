/**
 * The small graph on the first sign-up screen: me in the middle and three songs around me, 120 degrees apart, one near, one farther, one far.
 * It drifts slowly, leans toward the mouse, and every node can be pulled and springs back. Decoration only.
 * No frame runs while the page is hidden, the graph is out of sight or after stop(). With reduced motion nothing moves by itself.
 */
import './hero.css';
import { setAttrs, svg } from './dom';
import { fitName } from './text';

export interface Hero {
  el: SVGSVGElement;
  /** The text in the parent circle; '나' when empty. */
  setName(name: string): void;
  /** The parent circle: the app flies it to the middle of the graph after sign-up. */
  circle(): SVGCircleElement;
  /** The opening: me first, then the lines grow and the songs appear, near to far. Before it, everything is there and at rest. */
  enter(): void;
  /** The end: no frames and no listeners any more. */
  stop(): void;
}

const WIDTH = 420;
const HEIGHT = 220;
/** Left of the middle, so that the whole picture is centred. */
const HOME = { x: 172, y: 110 };
const MY_RADIUS = 36;
/** Near, middle, far: degrees (clockwise from the right), distance and radius. */
const SONGS = [
  { angle: 102, distance: 80, r: 17 },
  { angle: 222, distance: 114, r: 14 },
  { angle: -18, distance: 176, r: 11 },
] as const;
/** At least 44 px on a phone, where the picture is about 0.8 as large. */
const HIT_RADIUS = 32;

/** Springs: per second². The damping lets them swing over once. */
const PULL = 90;
const DAMPING = 10;
const SCALE_PULL = 220;
const SCALE_DAMPING = 18;
/** Seconds. A late frame counts as this much, in steps of at most MAX_STEP. */
const MAX_FRAME = 1 / 20;
const MAX_STEP = 1 / 60;

const SWING = 4.5;
const SWING_SECONDS = 14;
const LEAN = 9;
const LEAN_REACH = 90;
const HOT_SCALE = 1.18;
/** How far I can be pulled, so that my songs still fit around me. */
const MY_REACH = { x: 50, y: 24 };
const PULSE_SECONDS = 0.55;
/** The opening, in seconds. */
const ME_IN = 0.45;
const LINES_FROM = 0.3;
const LINE_GAP = 0.26;
const LINE_IN = 0.36;
const SONG_IN = 0.36;
const ENTER_SECONDS = LINES_FROM + 2 * LINE_GAP + LINE_IN + SONG_IN;

interface Node { g: SVGGElement; r: number; x: number; y: number; vx: number; vy: number; scale: number; vs: number }
interface Point { x: number; y: number }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const part = (time: number, from: number, length: number) => clamp((time - from) / length, 0, 1);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Goes a little over 1 and comes back. */
const pop = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

export function createHero(options: { still?: boolean } = {}): Hero {
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => typeof requestAnimationFrame !== 'function' || (options.still ?? query?.matches ?? false);

  // ---- The picture --------------------------------------------------------

  const el = svg('svg', { class: 'hero', 'aria-hidden': 'true', focusable: 'false', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, width: WIDTH, height: HEIGHT });
  const node = (r: number, ...inside: SVGElement[]): Node => {
    const g = svg('g', { class: 'hero-node' });
    g.append(...inside, svg('circle', { class: 'hero-hit', r: Math.max(r, HIT_RADIUS) }));
    return { g, r, x: HOME.x, y: HOME.y, vx: 0, vy: 0, scale: 1, vs: 0 };
  };
  const myCircle = svg('circle', { class: 'hero-me', r: MY_RADIUS });
  const myName = svg('g');
  const me = node(MY_RADIUS, myCircle, myName);
  const songs = SONGS.map(({ r }, i) => node(r, svg('circle', { class: 'hero-dot', r, 'data-red': i === 2 })));
  const lines = SONGS.map((_, i) => svg('line', { class: 'hero-line', 'data-red': i === 2 }));
  const pulses = SONGS.map(() => ({ el: svg('circle', { class: 'hero-pulse', r: 3.5, visibility: 'hidden' }), at: -1, out: true }));
  const nodes = [me, ...songs];
  el.append(...lines, ...pulses.map((pulse) => pulse.el), ...songs.map((song) => song.g), me.g);

  // ---- State --------------------------------------------------------------

  let raf = 0;
  let last = 0;
  /** Seconds of drift so far. It starts at 0, exactly at rest. */
  let time = 0;
  /** Seconds since enter(); at the end when there is no opening. */
  let opening = ENTER_SECONDS;
  let shown = '';
  let stopped = false;
  let inSight = true;
  let pointer: Point | null = null;
  let hovered: Node | null = null;
  let drag: { node: Node; id: number; dx: number; dy: number; to: Point } | null = null;

  // ---- Where everything wants to be ---------------------------------------

  function goalOf(which: Node): Point {
    if (which === me) {
      const goal = { ...HOME };
      // A pulled song pulls me a little.
      if (drag && drag.node !== me) {
        goal.x += clamp((drag.to.x - HOME.x) * 0.08, -14, 14);
        goal.y += clamp((drag.to.y - HOME.y) * 0.08, -10, 10);
      }
      return lean(goal, 0.4);
    }
    const i = songs.indexOf(which);
    const { angle, distance } = SONGS[i]!;
    const turn = ((angle + SWING * Math.sin((time * 2 * Math.PI) / SWING_SECONDS)) * Math.PI) / 180;
    const far = distance * (1 + 0.025 * Math.sin(time * (0.7 + i * 0.13)));
    return lean({ x: me.x + far * Math.cos(turn), y: me.y + far * Math.sin(turn) }, 1);
  }

  function lean(goal: Point, share: number): Point {
    if (!pointer || drag || still()) return goal;
    const dx = pointer.x - goal.x;
    const dy = pointer.y - goal.y;
    const away = Math.hypot(dx, dy);
    if (away >= LEAN_REACH || away < 0.01) return goal;
    const by = Math.min(away, LEAN * share * (1 - away / LEAN_REACH) * 1.5);
    return { x: goal.x + (dx / away) * by, y: goal.y + (dy / away) * by };
  }

  /** Inside the box, and a song never under me. */
  function keep(which: Node): void {
    const edge = which.r * HOT_SCALE + 2;
    const inside = () => {
      const x = clamp(which.x, edge, WIDTH - edge);
      const y = clamp(which.y, edge, HEIGHT - edge);
      if (x !== which.x) which.vx = 0;
      if (y !== which.y) which.vy = 0;
      which.x = x;
      which.y = y;
    };
    inside();
    if (which === me) return;
    const dx = which.x - me.x;
    const dy = which.y - me.y;
    const away = Math.hypot(dx, dy);
    const least = MY_RADIUS + which.r + 6;
    if (away >= least) return;
    which.x = me.x + (away ? dx / away : 1) * least;
    which.y = me.y + (away ? dy / away : 0) * least;
    inside();
  }

  function follow(which: Node, to: Point): void {
    which.vx = which.vy = 0;
    if (which === me) {
      // The farther, the harder it goes.
      which.x = HOME.x + MY_REACH.x * Math.tanh((to.x - HOME.x) / MY_REACH.x);
      which.y = HOME.y + MY_REACH.y * Math.tanh((to.y - HOME.y) / MY_REACH.y);
    } else {
      which.x = to.x;
      which.y = to.y;
    }
    keep(which);
  }

  const scaleGoal = (which: Node) => (which === drag?.node || (!drag && which === hovered) ? (which === me ? 1.08 : HOT_SCALE) : 1);

  function move(dt: number): void {
    // I go first: the songs hang on me.
    for (const one of nodes) {
      if (drag?.node === one) follow(one, drag.to);
      else {
        const goal = goalOf(one);
        one.vx += ((goal.x - one.x) * PULL - one.vx * DAMPING) * dt;
        one.vy += ((goal.y - one.y) * PULL - one.vy * DAMPING) * dt;
        one.x += one.vx * dt;
        one.y += one.vy * dt;
        keep(one);
      }
      one.vs += ((scaleGoal(one) - one.scale) * SCALE_PULL - one.vs * SCALE_DAMPING) * dt;
      one.scale += one.vs * dt;
    }
  }

  /** Everything where it belongs at once, without frames. */
  function settle(): void {
    for (const one of nodes) {
      if (drag?.node === one) follow(one, drag.to);
      else {
        Object.assign(one, goalOf(one), { vx: 0, vy: 0 });
        keep(one);
      }
      one.scale = scaleGoal(one);
      one.vs = 0;
    }
    draw();
  }

  // ---- Drawing ------------------------------------------------------------

  function place(which: Node, share: number): void {
    which.g.setAttribute('transform', `translate(${which.x.toFixed(2)},${which.y.toFixed(2)}) scale(${Math.max(0, which.scale * share).toFixed(3)})`);
  }

  function draw(): void {
    place(me, pop(part(opening, 0, ME_IN)));
    songs.forEach((song, i) => {
      const from = LINES_FROM + i * LINE_GAP;
      const grown = easeOut(part(opening, from, LINE_IN));
      place(song, pop(part(opening, from + LINE_IN * 0.8, SONG_IN)));
      // From my edge outward; the part under my circle is not seen.
      const away = Math.hypot(song.x - me.x, song.y - me.y) || 1;
      const edge = MY_RADIUS / away;
      const end = grown ? edge + (1 - edge) * grown : 0;
      setAttrs(lines[i]!, {
        x1: me.x.toFixed(2), y1: me.y.toFixed(2),
        x2: (me.x + (song.x - me.x) * end).toFixed(2), y2: (me.y + (song.y - me.y) * end).toFixed(2),
      });
      const pulse = pulses[i]!;
      if (pulse.at < 0) return;
      const t = pulse.out ? pulse.at : 1 - pulse.at;
      const at = edge + (1 - edge - song.r / away) * t;
      setAttrs(pulse.el, { cx: (me.x + (song.x - me.x) * at).toFixed(2), cy: (me.y + (song.y - me.y) * at).toFixed(2) });
    });
  }

  function markHot(): void {
    const hot = drag?.node ?? hovered;
    lines.forEach((line, i) => line.toggleAttribute('data-hot', hot === me || hot === songs[i]));
    el.toggleAttribute('data-dragging', drag !== null);
  }

  // ---- Pulses -------------------------------------------------------------

  function endPulse(i: number): void {
    pulses[i]!.at = -1;
    pulses[i]!.el.setAttribute('visibility', 'hidden');
  }

  /** A small dot along the line, from me or to me. One that is on its way goes on. */
  function send(i: number, out: boolean): void {
    if (still() || stopped || opening < ENTER_SECONDS || pulses[i]!.at >= 0) return;
    Object.assign(pulses[i]!, { at: 0, out });
    pulses[i]!.el.setAttribute('visibility', 'visible');
  }

  function movePulses(dt: number): void {
    pulses.forEach((pulse, i) => {
      if (pulse.at < 0) return;
      pulse.at += dt / PULSE_SECONDS;
      if (pulse.at < 1) return;
      endPulse(i);
      // Whoever it reaches swells for a moment.
      if (pulse.out) songs[i]!.vs += 2.5;
      else me.vs += 1;
    });
  }

  // ---- Frames -------------------------------------------------------------

  const canRun = () => !stopped && inSight && !document.hidden && el.isConnected && !still();

  function sleep(): void {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  }

  /** Something changed: go on moving, or show it at once where nothing may move. */
  function wake(): void {
    if (stopped) return;
    if (still()) {
      sleep();
      opening = ENTER_SECONDS;
      time = 0;
      pulses.forEach((_, i) => endPulse(i));
      settle();
    } else if (!raf && canRun()) raf = requestAnimationFrame(frame);
  }

  function frame(now: number): void {
    raf = 0;
    if (!canRun()) {
      last = 0;
      if (still()) wake();
      return;
    }
    const dt = last ? clamp((now - last) / 1000, 0, MAX_FRAME) : MAX_STEP;
    last = now;
    opening = Math.min(ENTER_SECONDS, opening + dt);
    // The drift waits for the opening.
    if (opening >= ENTER_SECONDS) time += dt;
    movePulses(dt);
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6));
    for (let i = 0; i < steps; i++) move(dt / steps);
    draw();
    raf = requestAnimationFrame(frame);
  }

  // ---- Mouse and finger ---------------------------------------------------

  function spot(e: PointerEvent): Point {
    const box = el.getBoundingClientRect();
    const zoom = box.width ? WIDTH / box.width : 1;
    return { x: (e.clientX - box.left) * zoom, y: (e.clientY - box.top) * zoom };
  }
  const nodeAt = (target: EventTarget | null) => {
    const g = target instanceof Element ? target.closest('.hero-node') : null;
    return nodes.find((one) => one.g === g) ?? null;
  };

  function onDown(e: PointerEvent): void {
    const pressed = nodeAt(e.target);
    if (!pressed || drag || e.button > 0 || e.isPrimary === false) return;
    const at = spot(e);
    drag = { node: pressed, id: e.pointerId, dx: pressed.x - at.x, dy: pressed.y - at.y, to: { x: pressed.x, y: pressed.y } };
    try { el.setPointerCapture?.(e.pointerId); } catch { /* The pointer is already gone: the window listeners do. */ }
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('pointercancel', onRelease);
    if (pressed === me) songs.forEach((_, i) => send(i, true));
    else send(songs.indexOf(pressed), false);
    markHot();
    wake();
  }

  function onDrag(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    const at = spot(e);
    drag.to = { x: at.x + drag.dx, y: at.y + drag.dy };
    wake();
  }

  function onRelease(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    // A finger that is gone points at nothing.
    if (e.pointerType !== 'mouse') pointer = hovered = null;
    letGo();
    wake();
  }

  function letGo(): void {
    window.removeEventListener('pointermove', onDrag);
    window.removeEventListener('pointerup', onRelease);
    window.removeEventListener('pointercancel', onRelease);
    const id = drag?.id;
    drag = null;
    if (id !== undefined && el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
    markHot();
  }

  function onMove(e: PointerEvent): void {
    if (e.pointerType === 'touch') return;
    pointer = spot(e);
    if (drag) return;
    const over = nodeAt(e.target);
    if (over !== hovered) {
      hovered = over;
      markHot();
    }
    wake();
  }

  function onLeave(): void {
    pointer = hovered = null;
    markHot();
    wake();
  }

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('lostpointercapture', onRelease);
  // The name field keeps the focus (and a phone its keyboard) when a node is pressed.
  el.addEventListener('mousedown', (e) => { if (nodeAt(e.target)) e.preventDefault(); });
  // For browsers that do not know touch-action inside an SVG.
  el.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });

  document.addEventListener('visibilitychange', wake);
  query?.addEventListener?.('change', wake);
  // Also tells when the graph is put into the page, or back into it.
  const sight = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      inSight = entries.at(-1)!.isIntersecting;
      if (inSight) wake();
      else sleep();
    })
    : null;
  sight?.observe(el);

  // ---- For the sign-up ----------------------------------------------------

  function setName(name: string): void {
    const text = name.trim() || '나';
    if (text === shown) return;
    const first = !shown;
    shown = text;
    const { size, lines: rows } = fitName(text, MY_RADIUS * 1.6, [18, 16, 14, 12]);
    const top = size * 0.36 - ((rows.length - 1) * size * 1.15) / 2;
    myName.replaceChildren(...rows.map((row, i) => {
      const line = svg('text', { y: (top + i * size * 1.15).toFixed(1), 'font-size': size });
      line.textContent = row;
      return line;
    }));
    if (first || stopped) return;
    songs.forEach((_, i) => send(i, true));
    wake();
  }

  setName('');
  settle();

  return {
    el,
    setName,
    circle: () => myCircle,
    enter() {
      // Nothing would ever finish an opening that cannot run.
      if (stopped || still() || (!sight && !el.isConnected)) return;
      if (drag) letGo();
      pulses.forEach((_, i) => endPulse(i));
      opening = 0;
      time = 0;
      settle();
      wake();
    },
    stop() {
      if (stopped) return;
      if (drag) letGo();
      stopped = true;
      sleep();
      sight?.disconnect();
      document.removeEventListener('visibilitychange', wake);
      query?.removeEventListener?.('change', wake);
      pulses.forEach((_, i) => endPulse(i));
      opening = ENTER_SECONDS;
      draw();
    },
  };
}
