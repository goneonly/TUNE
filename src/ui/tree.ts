/** Draws a Scene as SVG, animates between scenes, zooms, and reports presses (docs 6.1, 6.2, 6.5, 6.6). */
import { easeCubicInOut, select, timer, zoom, zoomIdentity, type Timer, type ZoomTransform } from 'd3';
import type { SongBrief } from '../api/types';
import { ME } from '../core/types';
import { h, setAttrs, svg } from './dom';
import { arrangeLabels, drawLabel, isIn, isMajor, labelText, named, type LabelText, type Spot as LabelSpot } from './labels';
import { HOVER_HOLD, HOVER_MS, hoverScale } from './hover';
import { boxOf, LENS_NAMES, LENS_RADIUS, lensFor, lensPoint, pickNames, type Box, type NameCandidate } from './lens';
import type { Point, Size } from './layout';
import { drawnSize, neighbour, outlineOf, pathTo, type Direction, type Role, type Scene, type SceneNode } from './select';
import { fitName } from './text';
import type { GenreGroup } from '../core/groups';
import type { GenreId } from '../core/types';
import { createGroupLayer } from './groups';
import { createOffScreen } from './off-screen';
import { createFocusLinks } from './focus-links';
import { createFlow, type Spot } from './flow';
import { createRipple } from './ripple';
import { AREA_CLEAR, AREA_MISS, AREA_MISS_NAME, AREA_MS, AREA_QUIET_MS, fitPlaces, fitView, sameView } from './area-press';
import { createEffectPreview, type Effect } from './preview-effect';
import { createHand, DECIDE_MS } from './hand';

/** What a song looks like right now. During an animation this can lag behind the calculated result. */
export type Look = Role;
/** listen = the full sequence of docs 6.5, grow = the same out of ME after signing up, adjust = a quick 250ms move, none = straight to the end. */
export type Motion = 'listen' | 'grow' | 'adjust' | 'none';
/**
 * What a new scene does to the zoom. false: back to the home view. true: the view stays as it is.
 * 'zoom' (a listen): the ratio the person asked for stays; while the view follows the mouse it goes on doing so,
 * otherwise the latest song keeps its place on the screen.
 */
export type KeepView = boolean | 'zoom';

export interface TreeOptions {
  song: (id: string) => SongBrief;
  /** Name of the user, for the circle in the middle. */
  name: () => string;
  /** Why a song is a taste song; null when it is none. */
  reason: (id: string) => string | null;
  /** Big and small genre of a song in words; null when unknown. */
  genre?: (id: string) => string | null;
  onPress: (id: string, look: Look) => void;
  /** What the recommendations would become after listening to a song (preview-effect.ts); null when there is nothing to say now. */
  effect?: (id: string) => Effect | null;
  /** A press on an empty place of a genre area, or on its name (area-press.ts). Without it the areas are only decoration. */
  onArea?: (group: GenreGroup) => void;
  onResize: () => void;
  /** In narrow windows one finger and the wheel scroll the page instead of the tree. */
  isNarrow: () => boolean;
}

interface Card {
  node: SceneNode;
  el: SVGGElement;
  look: Look;
  /** Centre, before zooming. */
  x: number;
  y: number;
  /** Where it is drawn: on the screen, after the zoom and the lens. */
  sx: number;
  sy: number;
  /** Size factor of the lens (1 outside it), and whether the song is inside it. */
  scale: number;
  inside: boolean;
  /** How far it has grown under the mouse in the whole view (hover.ts): 0 at rest .. 1 full size. */
  swell: number;
  opacity: number;
  label: { el: SVGGElement; text: LabelText | null; offset: Point | null };
  /** Starting point of the current move; read when the move begins so that it continues from the current place. */
  from: { x: number; y: number; opacity: number; offset: Point | null } | null;
  /** Where the label goes; null hides it. */
  offset: Point | null;
  /** Song to grow out of, for a new song. */
  growFrom: string | null;
  start: number;
  end: number;
  leaving: boolean;
  /** When the song turns red, in ms from the start of the animation. */
  redAt: number;
}

/** A song as it was on the screen at some moment, with its name if it had one. */
interface Seen { card: Card; look: Look; x: number; y: number; half: number; name: Box | null }

interface Edge {
  child: string;
  parent: string;
  line: SVGLineElement;
  opacity: number;
  isNew: boolean;
  leaving: boolean;
}

const PRESS_END = 150;
const MOVE_END = 900;
const UNFOLD_START = 450;
const UNFOLD_END = 1050;
const RED_END = 1350;
const ADJUST_END = 250;
/** A press counts when the pointer moved less than this, in px; a finger is less steady than a mouse. */
const PRESS_SLOP = { mouse: 5, touch: 10 };
/** A second press this soon and this close to the first is the other half of a double click. */
const DOUBLE_CLICK_MS = 500;
const DOUBLE_CLICK_SLOP = 24;
/** Two taps of a finger this far apart, on two different songs, are two presses although they lie within that distance. */
const NEXT_TAP_SLOP = 12;
const NEXT_SONG_SLOP = 8;
/** The songs are small, so a press or a pointer this close to one, in px, belongs to it. */
const REACH = 12;
/** So close that it beats the name of a genre area lying there. */
const TOUCHING = 3;

/** Room kept free around a song when names are placed; red songs can have a ring. */
const CLEAR: Record<Look, number> = { me: 4, rec: 12, song: 4 };
/** From this opacity on a new song counts as there. */
const APPEARED = 0.2;
const MAX_ZOOM = 8;
/** At first, and after every new scene, this share of the width and height is in view. */
export const HOME_SHARE = 0.75;
/** The room of '최종 선택' in the lower right corner (carousel.css); on a phone the button stands below the graph. */
const CORNER = { width: 134, height: 82 };
const HOME_ZOOM = 1 / HOME_SHARE;
/** The view reaches the pointer's side within about this long (time constant of the glide, ms). */
const FOLLOW_TAU_MS = 50;
const LENS_FADE_MS = 120;
/**
 * A mouse that slows down below this speed (px per ms) inside the lens has found its target: the lens and the view stay where
 * they are, so that the magnified songs stop moving under it. They follow again when it goes further than SETTLE_RADIUS (px)
 * from there, or faster than FLICK_SPEED.
 */
const SETTLE_SPEED = 0.1;
const SETTLE_RADIUS = 48;
const FLICK_SPEED = 1;
/** A mouse that has not moved for this long has stopped. */
export const REST_MS = 50;
/** After this long the view follows it: later, so that a mouse that only stutters on its way to a song finds the song where it was seen. */
export const FOLLOW_AFTER_MS = 150;
/** After a stop shorter than this the movement goes on. */
const STUTTER_MS = 80;
/** A movement no longer than this is a straight reach for something that was seen when it began, without a second look on the way. */
const REACH_MS = 500;
/** A press this soon after the mouse has stopped belongs to the reach. */
const QUICK_PRESS_MS = 200;
/** How fast the lens slides onto that song (time constant, ms). */
const SETTLE_TAU_MS = 20;
/** While the view glides, the names are arranged again this often at most. */
const REARRANGE_MS = 120;
const ZOOM_STEP = 1.6;
/** From this zoom on, all songs show their title where there is room. */
const TITLES_FROM = 1.5;
/** Songs grow a little when zoomed in; text keeps its size. */
const growth = (k: number) => Math.min(1.5, k ** 0.3);

/** Font sizes tried for the name in the circle, as shares of its width. */
const NAME_SIZES = [0.25, 0.22, 0.19, 0.17];
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const prefersStill = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const pairOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function createTree({ song, name, reason, genre, onPress, effect: effectOf, onArea, onResize, isNarrow }: TreeOptions) {
  const edgeLayer = svg('g');
  const labelLayer = svg('g', { 'aria-hidden': 'true' });
  const lensLayer = svg('g', { class: 'lens-names', 'aria-hidden': 'true' });
  const cardLayer = svg('g');
  const groups = createGroupLayer();
  // Chrome makes an <svg> with focus listeners a Tab stop of its own; only the songs should be one.
  const canvas = svg('svg', { class: 'tree', tabindex: -1 });
  // Names lie on top: where one has to cover a grey song, the name stays readable and the song pressable. The genre areas lie behind everything.
  canvas.append(groups.el, edgeLayer, cardLayer, labelLayer, lensLayer);
  // The light on the way to a recommendation and the rings of a preview lie above the lines and behind the songs.
  const flow = createFlow(spotOf, prefersStill);
  const ripple = createRipple(spotOf, prefersStill);
  cardLayer.before(flow.el, ripple.el);
  const effect = createEffectPreview({
    canvas, spotOf, compute: (id) => effectOf?.(id) ?? null,
    onShow: (id) => {
      const card = cards.get(id);
      if (card && !tooltip.hidden) showTooltip(card);
    },
  });
  cardLayer.after(effect.el);
  /** 취향 되감기 (rewind.ts): the songs and the areas can be looked at, but not pressed. */
  let locked = false;
  const tooltip = h('div', { class: 'tooltip', 'aria-hidden': 'true', hidden: true });
  // Marks at the edge for recommendations outside the view. A view that follows the mouse brings the songs by itself, and the marks would only flicker.
  const offScreen = createOffScreen({
    songs: () => ((follow && !isNarrow()) || clock || view.k <= 1 ? [] : scene.nodes.flatMap((n) => (n.role === 'rec' ? [{ id: n.id, rank: n.rank!, title: song(n.id).title }] : []))),
    spotOf, view: () => scene, corner: () => (isNarrow() ? null : CORNER),
    onPress: (id) => {
      const node = scene.nodes.find((n) => n.id === id);
      if (node) centre(node);
    },
  });
  const room = h('div', { class: 'tree-room', 'aria-hidden': 'true' });
  const frame = h('div', { class: 'tree-frame' }, canvas, offScreen.el, tooltip, room);

  const cards = new Map<string, Card>();
  let edges: Edge[] = [];
  let scene: Scene = { nodes: [], width: 0, height: 0 };
  /** Counts the scenes that were drawn. */
  let scenes = 0;
  let view: ZoomTransform = zoomIdentity;
  /** Size of the songs. Follows the zoom, but glides back when a new scene resets the zoom. */
  let grown = 1;
  let grownFrom = 1;
  let clock: Timer | null = null;
  let safety: ReturnType<typeof setTimeout> | undefined;
  let duration = 0;
  /** The one song that Tab reaches; arrow keys move it. */
  let current: string | null = null;
  let selected: string | null = null;
  let hovered: Card | null = null;
  /** The song drawn above the others because it grows, and the song it stands before in the reading order (null: the last one). */
  let raised: { el: SVGGElement; next: Element | null } | null = null;
  /** The songs that were pressed and whose recommendations are still on their way. */
  let pendingIds: ReadonlySet<string> = new Set();
  /** The view glides with the mouse until the person zooms or drags; `followK` is the zoom it keeps meanwhile. */
  let follow = true;
  let followK = HOME_ZOOM;
  /**
   * What the person last asked for, for the next listen: following at `followK`, or a ratio of their own. `follow` and `goal` can
   * differ from it for a while: bringing a song into view, or a click with an unsteady hand, stops the view without being a wish.
   * `at`: the view that a genre area fills, or that shows the five (`fitted`: the app chose it, not the person); it belongs to the scene it was made for.
   */
  let wish: { follow: boolean; k: number; at?: ZoomTransform; area?: { genre: GenreId; ids: readonly string[] }; fitted?: boolean } = { follow: true, k: HOME_ZOOM };
  /** The mouse (not a finger or a pen) is the pointer; only then the view follows and the lens works. */
  let mouse = false;
  /** The lens: where it is on the canvas, and how strong (0..1, fades in and out). */
  let lensAt: { x: number; y: number } | null = null;
  /** Where the lens was when the songs were last drawn. */
  let shownLens: { x: number; y: number } | null = null;
  /** The mouse came onto a song near the lens: the lens and the view stay put (see the pointermove listener). */
  let held = false;
  /** The mouse slowed down inside the lens; the lens stays put (see the pointermove listener). */
  let settled = false;
  /** The last mouse move, for its speed. */
  let lastMove: { x: number; y: number; time: number } | null = null;
  let strength = 0;
  /** Where the lens is sliding to after a reach; null when it is where it should be. */
  let lensGoal: { x: number; y: number } | null = null;
  /** The mouse stands still. */
  let resting = true;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  /** The view waits until the mouse has rested for a while. */
  let waiting = false;
  let followTimer: ReturnType<typeof setTimeout> | undefined;
  /** The movement of the mouse that is under way: when it began and where the songs were seen then. */
  let reach: { began: number; seen: Seen[] } | null = null;
  /** What was seen when the last movement of the mouse began: a press on a name counts for its song, also when the lens has taken the name away. */
  let seenThen: Seen[] = [];
  /** Whether a new scene has to wait for the hand, and what was on the screen before the last one (hand.ts). */
  const hand = createHand();
  let old: { at: number; seen: Seen[] } | null = null;
  /** The keyboard moved the focus: the lens waits until the mouse moves again. */
  let keyboardOff = false;
  /** A button is down and the pointer has moved: a drag. */
  let dragging = false;
  let raf = 0;
  let lastFrame = 0;
  let lastArranged = 0;

  // ---- Drawing ----------------------------------------------------------

  function createCard(node: SceneNode): Card {
    const el = svg('g', { class: 'card', 'data-key': node.id, tabindex: -1 });
    const label = svg('g', { class: 'label', 'data-key': node.id });
    cardLayer.append(el);
    labelLayer.append(label);
    const card: Card = {
      node, el, look: 'song', x: node.x, y: node.y, sx: node.x, sy: node.y, scale: 1, inside: false, swell: 0, opacity: 1,
      label: { el: label, text: null, offset: null }, from: null, offset: null, growFrom: null, start: 0, end: 0, leaving: false, redAt: 0,
    };
    cards.set(node.id, card);
    return card;
  }

  /** A song that is fading in or out cannot be pressed, hovered or reached by the keyboard. */
  const live = (card: Card) => !card.leaving && card.opacity >= APPEARED;

  function sizeOf(card: Card): Size {
    const { width, height } = drawnSize(card.node, card.look, scene);
    return { width: width * grown * card.scale, height: height * grown * card.scale };
  }

  /** Width of a song without the lens and without the growth under the mouse. */
  const restWidth = (card: Card) => drawnSize(card.node, card.look, scene).width * grown;
  /** Factor of the growth under the mouse in the whole view: 1 at rest. */
  const swellOf = (card: Card) => (card.swell ? 1 + (hoverScale(restWidth(card)) - 1) * card.swell : 1);
  /** Where a song is drawn right now and how large, for what is drawn around it. */
  function spotOf(id: string): Spot | null {
    const card = cards.get(id);
    return card && live(card) ? { x: card.sx, y: card.sy, r: (restWidth(card) * scaleOf(card)) / 2 } : null;
  }
  /** Factor of the drawn size. While the lens gives way to the growth of one song, or the other way round, the larger counts. */
  const scaleOf = (card: Card) => Math.max(card.scale, swellOf(card));

  /** Rebuilds the inside of a song. The <g> itself is kept, so focus stays on it. */
  function paint(card: Card, look: Look): void {
    const { node, el } = card;
    card.look = look;
    const { width, height } = drawnSize(node, look, scene);
    if (look === 'me') el.replaceChildren(...drawMe(width));
    else {
      // Every song is a circle; closer to the taste is larger.
      const circle = (className: string, grow: number) => svg('circle', { class: className, r: Math.max(0.5, width / 2 + grow) });
      const outline = outlineOf(node, look, scene);
      el.replaceChildren(circle('ring', 4), ...(outline ? [circle('outline', -0.75)] : []), circle('box', -outline));
      if (look === 'rec') {
        const size = Math.round((height - 2 * outline) * 0.62);
        el.append(textAt(String(node.rank), 0, size * 0.36, 'badge', size));
      }
    }
    setAttrs(el, {
      'data-look': look,
      'data-taste': node.taste,
      'data-heard': node.heard,
      'data-latest': node.latest,
      'data-pending': pendingIds.has(node.id),
      'aria-hidden': card.leaving ? 'true' : null,
      role: 'treeitem',
      'aria-level': node.depth + 1,
      'aria-label': describe(card),
    });
    markSelected(card);
  }

  function drawMe(width: number): SVGElement[] {
    const { size, lines } = fitName(name(), width * 0.8, NAME_SIZES.map((share) => Math.round(share * width)));
    const top = size * 0.36 - ((lines.length - 1) * size * 1.15) / 2;
    return [
      svg('circle', { class: 'ring', r: width / 2 + 4 }), svg('circle', { class: 'box', r: width / 2 }),
      ...lines.map((line, i) => textAt(line, 0, top + i * size * 1.15, 'me-name', size)),
    ];
  }

  /** Everything a song is at the moment, most important first. */
  function statesOf({ node, look }: Card): string[] {
    const why = reason(node.id);
    const isPending = pendingIds.has(node.id);
    const isLatest = node.latest && !pendingIds.size;
    return [
      ...(look === 'rec' ? [`추천 ${node.rank}위`] : []),
      ...(isPending ? ['들은 곡으로 기록했고 주변의 노래를 찾는 중'] : isLatest ? ['방금 들은 곡'] : node.heard ? ['전에 들은 곡'] : []),
      ...(why ? [`취향 곡: ${why}`] : []),
      ...(look !== 'rec' && !node.heard && !isPending ? ['아직 듣지 않은 곡'] : []),
    ];
  }

  function describe(card: Card): string {
    if (card.look === 'me') return `${name()}, 나.${locked ? '' : ' 누르면 내 취향 요약을 봅니다.'}`;
    const { title, artist } = song(card.node.id);
    const what = locked ? '' : card.look === 'rec' ? ' 누르면 점수 내역을 봅니다.' : card.node.heard ? ' 누르면 노래 화면을 봅니다.' : pendingIds.has(card.node.id) ? '' : ' 누르면 들은 곡으로 기록합니다.';
    return `${title}, ${artist}. ${statesOf(card).join('. ')}.${what}`;
  }

  function markSelected(card: Card): void {
    const on = card.look === 'rec' && card.node.id === selected;
    setAttrs(card.el, { 'data-selected': on, 'aria-current': on ? 'true' : null });
  }

  /** Darkens the paths to the songs that are red by now, and most of all the one to the selected song. */
  function markPaths(): void {
    const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
    const red = scene.nodes.filter((n) => n.role === 'rec' && cards.get(n.id)?.look === 'rec');
    const lit = new Set(red.flatMap((n) => pathTo(nodes, n.id)));
    const chosen = new Set(red.filter((n) => n.id === selected).flatMap((n) => pathTo(nodes, n.id)));
    for (const { child, line, leaving } of edges) {
      const node = nodes.get(child);
      if (leaving || !node) continue;
      const level = chosen.has(child) ? 2 : lit.has(child) ? 1 : 0;
      if (line.getAttribute('data-path') === String(level)) continue;
      // From me to a listened song, only the weight counts: the more recent the listen, the thicker the line.
      const listened = node.origin === 'listen' || node.origin === 'both';
      const width = listened ? 1.4 + 4.6 * node.weight : 0.8 + node.weight + [0, 0.9, 2][level]!;
      setAttrs(line, { 'data-path': level, 'data-listen': listened, 'stroke-width': width.toFixed(2) });
    }
    // Dark lines are drawn over the others.
    const level = ({ line }: Edge) => Number(line.getAttribute('data-path') ?? 0);
    edgeLayer.append(...[...edges].sort((a, b) => level(a) - level(b)).map((e) => e.line));
    links.refresh();
  }

  /** Where every song is drawn: the zoom, then the lens. */
  function project(): void {
    shownLens = lensAt;
    const s = lensAt ? strength : 0;
    for (const card of cards.values()) {
      const x = view.applyX(card.x);
      const y = view.applyY(card.y);
      if (s > 0 && lensAt) {
        const at = lensPoint({ x, y }, lensAt, s);
        Object.assign(card, { sx: at.x, sy: at.y, scale: at.scale, inside: at.inside });
      } else Object.assign(card, { sx: x, sy: y, scale: 1, inside: false });
    }
  }

  function place(): void {
    groups.follow(view);
    project();
    for (const card of cards.values()) {
      const { sx: x, sy: y } = card;
      const size = grown * scaleOf(card);
      drawRing(card);
      setAttrs(card.el, {
        transform: `translate(${x.toFixed(2)},${y.toFixed(2)})${size === 1 ? '' : ` scale(${size.toFixed(3)})`}`,
        opacity: card.opacity < 1 ? card.opacity.toFixed(3) : null,
      });
      // A name appears together with the look it belongs to.
      const { el, offset } = card.label;
      const shown = offset !== null && card.look === card.node.role && !card.leaving && !card.inside;
      setAttrs(el, {
        display: shown ? null : 'none',
        transform: shown ? `translate(${(x + offset.x).toFixed(2)},${(y + offset.y).toFixed(2)})` : null,
        opacity: card.opacity < 1 ? card.opacity.toFixed(3) : null,
      });
    }
    for (const edge of edges) {
      const a = cards.get(edge.parent);
      const b = cards.get(edge.child);
      if (!a || !b) continue;
      // A line is never more visible than the songs at its ends.
      const opacity = Math.min(edge.opacity, a.opacity, b.opacity);
      setAttrs(edge.line, {
        x1: a.sx.toFixed(2), y1: a.sy.toFixed(2), x2: b.sx.toFixed(2), y2: b.sy.toFixed(2),
        opacity: opacity < 1 ? opacity.toFixed(3) : null,
      });
    }
    flow.follow();
    effect.follow();
    ripple.follow();
    offScreen.follow();
    // The names of the lens lie beside songs that have just moved.
    showNames();
  }

  /** A song that grows keeps its ring 4 px away and its lines as thin as they are: only the song itself gets larger. */
  function drawRing(card: Card): void {
    if (!card.swell && !card.el.hasAttribute('data-grown')) return;
    setAttrs(card.el, { 'data-grown': card.swell > 0 });
    const r = drawnSize(card.node, card.look, scene).width / 2 + 4 / swellOf(card);
    card.el.querySelector('.ring')?.setAttribute('r', String(Number(r.toFixed(3))));
  }

  /** Decides which names are visible at this zoom, and where. `now` puts them there without a glide. */
  function arrange(now: boolean): void {
    const grownNow = growth(view.k);
    const maxWidth = isNarrow() ? 104 : 168;
    const spots: LabelSpot[] = [];
    for (const card of cards.values()) {
      card.offset = null;
      if (card.leaving) continue;
      const { node } = card;
      const [x, y] = view.apply([node.x, node.y]);
      if (x < 0 || y < 0 || x > scene.width || y > scene.height) continue;
      const named = node.role !== 'me' && (isMajor(node) || node.taste || node.recent || view.k >= TITLES_FROM);
      const label = named ? labelText(node, song(node.id), isMajor(node) ? maxWidth : 110) : undefined;
      card.label.text = label ?? null;
      const { width, height } = drawnSize(node, node.role, scene);
      const clear = CLEAR[node.role] * grownNow;
      spots.push({ node, x, y, width: width * grownNow + clear, height: height * grownNow + clear, label, shorter: isMajor(node) ? [labelText(node, song(node.id), 104), labelText(node, song(node.id), 72)] : node.recent ? [labelText(node, song(node.id), 72)] : undefined });
    }
    const labels = new Map(spots.map((s) => [s.node.id, s]));
    for (const [id, offset] of arrangeLabels(spots, scene, isNarrow() ? [] : [{ x: scene.width - CORNER.width / 2, y: scene.height - CORNER.height / 2, ...CORNER }])) {
      const card = cards.get(id)!;
      card.offset = offset;
      card.label.text = labels.get(id)!.label!;
      drawLabel(card.label.el, card.label.text!, offset);
      card.label.el.setAttribute('data-role', card.node.role);
    }
    for (const card of cards.values()) if (now || !card.offset || !card.label.offset) card.label.offset = card.offset;
  }

  // ---- Changing scenes --------------------------------------------------

  function update(next: Scene, motion: Motion, keepView: KeepView = false): void {
    const mode: Motion = prefersStill() || document.hidden || (!cards.size && motion !== 'grow') ? 'none' : motion;
    const unfolds = mode === 'listen' || mode === 'grow';
    const hadFocus = frame.contains(document.activeElement);
    stopClock();
    old = cards.size ? { at: performance.now(), seen: lookAround() } : null;
    forgetReach();
    seenThen = [];
    links.clear();
    flow.stop();
    effect.clear();
    flowNext = null;
    if (mode !== 'none') groups.hide();
    setHovered(null);
    grownFrom = grown;
    scene = next;
    scenes++;
    const { width, height } = next;
    setAttrs(canvas, { width, height, role: 'tree', 'aria-label': '추천 그래프. 방향키로 이동하고 Enter로 누릅니다.' });
    zoomer.extent([[0, 0], [width, height]]).translateExtent([[0, 0], [width, height]]);
    // '전체 보기' is a wish that no change of the graph ends: only another view, or a graph that grows for the first time.
    if (keepView === 'zoom' || (!keepView && old && motion !== 'grow' && (wish.follow ? followK : wish.k) === 1)) keepZoom();
    else if (!keepView) resetView();

    const nodes = new Map(next.nodes.map((n) => [n.id, n]));
    const depth = Math.max(1, ...next.nodes.map((n) => n.depth));
    for (const node of next.nodes) {
      const known = cards.get(node.id);
      const card = known ?? createCard(node);
      const wasRed = known !== undefined && known.look === 'rec';
      Object.assign(card, { node, from: null, leaving: false, growFrom: null, redAt: 0 });
      if (!known) {
        card.opacity = 0;
        card.growFrom = node.parent;
      }
      [card.start, card.end] = !unfolds ? [0, ADJUST_END] : known ? [PRESS_END, MOVE_END] : unfoldTime(node.depth, depth);
      const waits = unfolds && node.role === 'rec' && !wasRed;
      if (waits) card.redAt = UNFOLD_END + (node.rank! - 1) * 60;
      paint(card, waits ? 'song' : node.role);
      setAttrs(card.el, { 'data-pressed': mode === 'listen' && node.latest });
    }
    for (const card of cards.values()) {
      if (nodes.has(card.node.id)) continue;
      Object.assign(card, { from: null, leaving: true, growFrom: null });
      [card.start, card.end] = unfolds ? [PRESS_END, MOVE_END / 2] : [0, 150];
      // It stays pressable while it is visible, and it is no longer red.
      paint(card, 'song');
    }

    // A line between the same two songs stays, whichever of them is now closer to me.
    const kept = new Map(edges.filter((e) => !e.leaving).map((e) => [pairOf(e.parent, e.child), e]));
    const leavingEdges = new Set(edges);
    edges = next.nodes.filter((n) => n.parent !== null).map((node) => {
      const parent = node.parent!;
      let edge = kept.get(pairOf(parent, node.id));
      if (edge) {
        leavingEdges.delete(edge);
        edge.isNew = edge.opacity < 1;
        Object.assign(edge, { child: node.id, parent });
      } else {
        edge = { child: node.id, parent, line: svg('line', { class: 'edge' }), opacity: 0, isNew: true, leaving: false };
      }
      setAttrs(edge.line, { 'data-child': node.id, 'data-path': null, 'data-dashed': node.dashed });
      return edge;
    });
    for (const edge of leavingEdges) {
      edge.leaving = true;
      edges.push(edge);
    }
    markPaths();
    arrange(mode === 'none');

    if (!current || !nodes.has(current) || !cards.get(current) || !live(cards.get(current)!)) current = ME;
    updateTabStop();
    if (hadFocus && !nodes.has(focusedKey() ?? '')) focus(current, keepView !== 'zoom');

    duration = unfolds ? RED_END : ADJUST_END;
    if (mode === 'none') return finish();
    tick(0);
    clock = timer(tick);
    // Browsers pause animation frames in hidden tabs; the end state must still arrive.
    safety = setTimeout(finish, duration + 250);
  }

  /** New songs grow out of their parents, one step from me after the other. */
  function unfoldTime(depth: number, deepest: number): [number, number] {
    if (depth === 0) return [UNFOLD_START - 100, UNFOLD_START];
    const length = 250;
    const start = UNFOLD_START + (deepest > 1 ? ((UNFOLD_END - UNFOLD_START - length) * (depth - 1)) / (deepest - 1) : 0);
    return [start, start + length];
  }

  function tick(elapsed: number): void {
    if (elapsed >= duration) return finish();
    const eased = new Map<string, number>();
    let turned = false;
    for (const card of cards.values()) {
      const progress = Math.min(1, Math.max(0, (elapsed - card.start) / (card.end - card.start)));
      if (elapsed >= card.start) {
        if (!card.from) {
          const origin = card.growFrom ? cards.get(card.growFrom) : undefined;
          if (origin) [card.x, card.y] = [origin.x, origin.y];
          card.from = { x: card.x, y: card.y, opacity: card.opacity, offset: card.label.offset };
        }
        const k = easeCubicInOut(progress);
        eased.set(card.node.id, k);
        if (!card.leaving) {
          card.x = mix(card.from.x, card.node.x, k);
          card.y = mix(card.from.y, card.node.y, k);
          const { offset } = card.from;
          if (offset && card.offset) card.label.offset = { x: mix(offset.x, card.offset.x, k), y: mix(offset.y, card.offset.y, k) };
        }
        card.opacity = mix(card.from.opacity, card.leaving ? 0 : 1, Math.min(1, k * 1.5));
      }
      if (card.redAt && elapsed >= card.redAt) {
        card.redAt = 0;
        paint(card, 'rec');
        turned = true;
      }
      if (card.leaving && progress === 1) remove(card);
    }
    for (const edge of edges) {
      if (edge.leaving) edge.opacity = Math.min(edge.opacity, 1 - Math.min(1, elapsed / PRESS_END));
      else if (edge.isNew) edge.opacity = Math.max(edge.opacity, (eased.get(edge.child) ?? 0) * 2 - 1);
    }
    if (elapsed > PRESS_END) cardLayer.querySelector('[data-pressed]')?.removeAttribute('data-pressed');
    grown = mix(grownFrom, growth(view.k), easeCubicInOut(Math.min(1, elapsed / Math.min(duration, MOVE_END))));
    if (turned) markPaths();
    updateTabStop();
    place();
  }

  function finish(): void {
    stopClock();
    for (const card of [...cards.values()]) {
      if (card.leaving) {
        remove(card);
        continue;
      }
      Object.assign(card, { x: card.node.x, y: card.node.y, opacity: 1, redAt: 0 });
      card.label.offset = card.offset;
      card.el.removeAttribute('data-pressed');
      if (card.look !== card.node.role) paint(card, card.node.role);
    }
    for (const edge of edges) {
      if (edge.leaving) edge.line.remove();
      edge.opacity = 1;
    }
    edges = edges.filter((e) => !e.leaving);
    grown = growth(view.k);
    markPaths();
    updateTabStop();
    place();
    groups.show();
    putInReadingOrder();
    // The songs moved, so another one may be under the pointer now.
    if (pointer) setHovered(cardNear(pointer.x, pointer.y));
    else showFocused();
    relate();
    if (flowNext !== null) sendFlow(flowNext);
    wake();
  }

  function stopClock(): void {
    clock?.stop();
    clock = null;
    clearTimeout(safety);
  }

  function remove(card: Card): void {
    if (focusedKey() === card.node.id) focus(current);
    card.el.remove();
    card.label.el.remove();
    cards.delete(card.node.id);
  }

  /** Orders the songs for screen readers. The focused one is never moved: moving it would drop the focus. */
  function putInReadingOrder(): void {
    raised = null;
    const order = scene.nodes.map((n) => cards.get(n.id)!.el);
    const anchor = order.findIndex((el) => el === document.activeElement);
    if (anchor < 0) return cardLayer.append(...order);
    order[anchor]!.before(...order.slice(0, anchor));
    cardLayer.append(...order.slice(anchor + 1));
  }

  // ---- Zoom -------------------------------------------------------------

  const zoomer = zoom<SVGSVGElement, unknown>()
    .scaleExtent([1, MAX_ZOOM])
    .clickDistance(PRESS_SLOP.mouse)
    .filter((e: Event) => {
      if (e instanceof WheelEvent) return !isNarrow() || e.ctrlKey; // A trackpad pinch arrives as Ctrl + wheel.
      if (e instanceof MouseEvent) return !e.ctrlKey && e.button === 0;
      return !isNarrow() || (e as TouchEvent).touches.length > 1;
    })
    .on('zoom', (e: { transform: ZoomTransform; sourceEvent: unknown }) => {
      const before = view.k;
      view = e.transform;
      showZoom();
      if (resetting) return;
      // The wheel, a drag and a pinch are the person's own: the view stays where they put it.
      // Right after the wheel, d3 gives the steps of a + or − that event too; it counts once.
      if (e.sourceEvent && e.sourceEvent !== counted) {
        counted = e.sourceEvent;
        surface.interrupt();
        goal = view.k;
        follow = false;
        // While `down` is set the pointer has hardly moved: that is still a press, not a drag.
        if (!down || view.k !== before) wish = { follow, k: goal };
      }
      moved = true;
      zooming = true;
      forgetReach();
      seenThen = [];
      old = null;
      effect.clear();
      relate();
      if (!clock) grown = growth(view.k);
      hideTooltip();
      place();
      // Into the whole view or out of it: the lens and the growth of one song take turns, also when the mouse does not move.
      if (before === 1 || view.k === 1) wake();
    })
    .on('end', (e: { sourceEvent: Event | null }) => {
      zooming = false;
      // The press of a button or finger stops a zoom that is still running. If it was no drag, the zoom goes on to the ratio asked for.
      if (e.sourceEvent && e.sourceEvent.type !== 'wheel' && (Math.abs(view.k - wish.k) > 0.001 || (wish.at && !sameView(view, wish.at)))) resume();
      // A plain click is a gesture too, but it changes nothing.
      if (!moved) return;
      moved = false;
      arrange(true);
      place();
      if (!clock) showFocused();
      relate();
      // Other songs lie under the mouse now, although it did not move.
      if (wish.at) wake();
    });
  const surface = select(canvas).call(zoomer).on('dblclick.zoom', null);
  let resetting = false;
  /** The last event of the person that changed the view. */
  let counted: unknown = null;
  /** The view changed since the names were last arranged. */
  let moved = false;

  /** The view that shows `HOME_SHARE` of the graph around me; at k 1 the whole of it. */
  function homeView(k: number): ZoomTransform {
    const me = scene.nodes.find((n) => n.id === ME);
    const x = clamp(scene.width / 2 - k * (me?.x ?? scene.width / 2), scene.width * (1 - k), 0);
    const y = clamp(scene.height / 2 - k * (me?.y ?? scene.height / 2), scene.height * (1 - k), 0);
    return zoomIdentity.translate(x, y).scale(k);
  }

  /** The view is the whole graph, or on its way there: no lens. `there`: it has arrived, so the song under the mouse grows. */
  const isWhole = (there = false) => (follow ? followK : goal) === 1 && (!there || view.k === 1);

  /** Sets the view without it counting as the person's own zoom. */
  function setView(next: ZoomTransform): void {
    resetting = true;
    surface.interrupt().call(zoomer.transform, next);
    resetting = false;
  }

  /** Changes the view under a new scene: the songs keep their place on the screen and glide from there. */
  function changeView(next: ZoomTransform): void {
    for (const card of cards.values()) [card.x, card.y] = next.invert(view.apply([card.x, card.y]));
    // A zoom that is still running ends here; its names must not be arranged for the old scene.
    moved = false;
    setView(next);
  }

  function resetView(): void {
    follow = true;
    followK = HOME_ZOOM;
    goal = HOME_ZOOM;
    wish = { follow, k: goal };
    changeView(homeView(HOME_ZOOM));
  }

  /** The new scene of a listen: the ratio stays what the person asked for, also when the zoom was still on its way there. */
  function keepZoom(): void {
    follow = wish.follow;
    goal = wish.k;
    // From an area only the ratio stays: its place belongs to the scene before.
    wish = { follow, k: goal, fitted: wish.fitted };
    changeView(follow ? followTarget() : latestView(goal));
  }

  /** The view at zoom k in which the latest song of the new scene is where it was on the screen, or well inside if it was not visible. */
  function latestView(k: number): ZoomTransform {
    const { width, height } = scene;
    const within = (x: number, y: number) => zoomIdentity.translate(clamp(x, width * (1 - k), 0), clamp(y, height * (1 - k), 0)).scale(k);
    const [cx, cy] = view.invert([width / 2, height / 2]);
    const same = within(width / 2 - k * cx, height / 2 - k * cy);
    const node = scene.nodes.find((n) => n.latest);
    if (!node) return same;
    const card = cards.get(node.id);
    if (card) {
      const [x, y] = view.apply([card.x, card.y]);
      if (x >= 0 && y >= 0 && x <= width && y <= height) return within(x - k * node.x, y - k * node.y);
      // A listen that was taken back leaves the graph as it was, so the view stays too.
      if (card.node.latest && Math.hypot(card.node.x - node.x, card.node.y - node.y) < 0.5) return same;
    }
    const [dx, dy] = inward(node, same);
    return within(same.x + dx, same.y + dy);
  }

  /** Where the view wants to be: the mouse at the left edge shows the left edge, in the middle the middle. Without the mouse, the home view. */
  function followTarget(): ZoomTransform {
    if (!mouse || !pointer || followK === 1) return homeView(followK);
    const area = canvas.getBoundingClientRect();
    const px = clamp(pointer.x - area.left, 0, scene.width);
    const py = clamp(pointer.y - area.top, 0, scene.height);
    return zoomIdentity.translate((1 - followK) * px, (1 - followK) * py).scale(followK);
  }

  const zoomButton = (text: string, name: string, onClick: () => void) => {
    const button = h('button', { type: 'button', 'aria-label': name, title: name }, text);
    button.addEventListener('click', onClick);
    return button;
  };
  const moveView = () => surface.interrupt().transition().duration(prefersStill() ? 0 : 200);
  /** Several quick clicks add up, although the zoom is still on its way. */
  let goal = 1;
  const zoomTo = (k: number) => {
    goal = Math.min(MAX_ZOOM, Math.max(1, k));
    if (goal === 1) moveView().call(zoomer.transform, zoomIdentity);
    else moveView().call(zoomer.scaleTo, goal);
    wish = { follow, k: goal };
  };
  const resume = () => {
    ({ follow, k: goal } = wish);
    if (follow) wake();
    else if (wish.at) flyTo(wish.at);
    else zoomTo(goal);
  };
  const flyTo = (to: ZoomTransform) => surface.interrupt().transition().duration(prefersStill() ? 0 : AREA_MS).call(zoomer.transform, to);
  /** Lets a genre area of the present scene fill the view; it stays so until the person moves the view or listens to a song. */
  function showArea(group: GenreGroup): void {
    const { x, y, k } = fitView(group, scene);
    follow = false;
    goal = k;
    wish = { follow, k, at: zoomIdentity.translate(x, y).scale(k), area: { genre: group.genre, ids: group.ids } };
    flyTo(wish.at!);
  }
  /**
   * Moves the app's own view, never the person's, so that these songs and ME are in it: where they are in the first view that one stays,
   * otherwise the graph is drawn as large as it can be with all of them.
   */
  function showSongs(ids: readonly string[]): void {
    if (!(wish.fitted || (wish.follow && wish.k === HOME_ZOOM))) return;
    const places = scene.nodes.filter((n) => n.id === ME || ids.includes(n.id));
    if (places.length < 2) return;
    const home = homeView(HOME_ZOOM);
    const sees = (n: SceneNode) => {
      const [x, y] = home.apply([n.x, n.y]);
      return x >= AREA_CLEAR && y >= AREA_CLEAR && x <= scene.width - AREA_CLEAR && y <= scene.height - AREA_CLEAR;
    };
    if (places.every(sees)) {
      if (wish.fitted) goHome();
      return;
    }
    const { x, y, k } = fitPlaces(places, scene, HOME_ZOOM);
    const at = zoomIdentity.translate(x, y).scale(k);
    if (wish.at && sameView(at, wish.at, 8, 0.03)) return;
    follow = false;
    goal = k;
    wish = { follow, k, at, fitted: true };
    flyTo(at);
  }
  const zoomIn = zoomButton('+', '확대', () => { follow = false; zoomTo(goal * ZOOM_STEP); });
  const zoomOut = zoomButton('−', '축소', () => { follow = false; zoomTo(goal / ZOOM_STEP < 1.05 ? 1 : goal / ZOOM_STEP); });
  // The whole graph; the view goes on following the mouse from there, which at this zoom has nothing left to show.
  const zoomAll = zoomButton('전체 보기', '전체 보기', () => {
    follow = true;
    followK = 1;
    goal = 1;
    wish = { follow, k: goal };
    // A + or − that has only just begun would go on otherwise.
    surface.interrupt();
    wake();
  });
  /**
   * Back to the first view: ME in the middle at the home zoom, following the mouse again. The mouse counts as elsewhere until it
   * moves over the graph again, so that the view also stays in the middle when the button was pressed with the keyboard.
   */
  const goHome = () => {
    follow = true;
    followK = HOME_ZOOM;
    goal = HOME_ZOOM;
    wish = { follow, k: goal };
    pointer = null;
    settled = false;
    lastMove = null;
    forgetReach();
    setHovered(null);
    surface.interrupt();
    showZoom();
    wake();
  };
  const controls = h('div', { class: 'zoom', role: 'group', 'aria-label': '그래프 확대와 축소' }, zoomIn, zoomOut, zoomAll);

  function showZoom(): void {
    const { k } = view;
    setAttrs(canvas, { 'data-zoomed': follow ? k > followK + 0.001 : k > 1 });
    setAttrs(zoomIn, { 'aria-disabled': k >= MAX_ZOOM ? 'true' : null });
    for (const button of [zoomOut, zoomAll]) setAttrs(button, { 'aria-disabled': k <= 1 ? 'true' : null });
  }

  /** How far a view has to move, in px on the screen, so that a song at its final place is well inside it. */
  function inward(node: SceneNode, at: ZoomTransform): [number, number] {
    const [x, y] = at.apply([node.x, node.y]);
    const margin = Math.min(70, scene.width / 5, scene.height / 5);
    return [
      Math.max(0, margin - x) - Math.max(0, x - (scene.width - margin)),
      Math.max(0, margin - y) - Math.max(0, y - (scene.height - margin)),
    ];
  }

  /** Moves the zoomed view so that a song, at its final place, is well inside it. */
  function reveal(node: SceneNode): void {
    if (view.k === 1) return;
    const [dx, dy] = inward(node, view);
    if (!dx && !dy) return;
    goal = view.k;
    // A ratio of the person's own ends here; a view that followed goes on following after the next listen.
    if (!wish.follow) wish = { follow: false, k: goal };
    follow = false;
    surface.interrupt().call(zoomer.translateBy, dx / view.k, dy / view.k);
  }

  /** Glides to a song without changing the ratio, as if the person had dragged it into the middle. */
  function centre(node: SceneNode): void {
    follow = false;
    goal = view.k;
    wish = { follow, k: goal };
    moveView().call(zoomer.translateTo, node.x, node.y);
  }

  // ---- Focus and keyboard -----------------------------------------------

  function focusedKey(): string | null {
    const el = document.activeElement;
    return el && cardLayer.contains(el) ? el.getAttribute('data-key') : null;
  }

  function updateTabStop(): void {
    for (const card of cards.values()) {
      const ghost = !live(card);
      // A song that is not there yet or no more cannot be focused at all, not even by a click.
      if ((card.el.getAttribute('data-ghost') !== null) !== ghost) setAttrs(card.el, { 'data-ghost': ghost });
      const tabindex = ghost ? null : card.node.id === current ? '0' : '-1';
      if (card.el.getAttribute('tabindex') !== tabindex) setAttrs(card.el, { tabindex });
    }
  }

  /** True while the program, not the person, moves the focus: no tooltip then. */
  let quietFocus = false;

  /** `show` false: the view and the page stay where they are. */
  function focus(key: string | null, show = true): void {
    const card = key === null ? undefined : cards.get(key);
    if (!card || !live(card)) return;
    current = key;
    updateTabStop();
    if (show) reveal(card.node);
    card.el.focus({ preventScroll: true });
    if (!show) return;
    // In narrow windows the page scrolls.
    const y = view.applyY(card.node.y);
    const half = sizeOf(card).height / 2 + 24;
    const top = canvas.getBoundingClientRect().top + y;
    if (top < half) window.scrollBy(0, top - half);
    else if (top + half > window.innerHeight) window.scrollBy(0, top + half - window.innerHeight);
  }

  const KEYS: Record<string, Direction> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Home: 'first',
  };
  canvas.addEventListener('keydown', (e) => {
    // A click beside the songs focuses the canvas itself; the keys go on from the last song.
    const card = cards.get(focusedKey() ?? current ?? '');
    if (!card || e.ctrlKey || e.metaKey || e.altKey) return;
    // The keyboard is in charge until the mouse moves again.
    keyboardOff = true;
    byKeys = true;
    relate();
    wake();
    const direction = KEYS[e.key];
    if (direction) {
      e.preventDefault();
      pointer = null;
      const to = neighbour(scene, card.node.id, direction);
      focus(to !== null && cards.get(to) && live(cards.get(to)!) ? to : card.node.id);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Holding the key down must not record song after song.
      if (!e.repeat && focusedKey()) press(card, card.look);
    } else if (e.key === 'Escape') {
      effect.clear();
      hideTooltip();
    }
  });
  canvas.addEventListener('focusin', (e) => {
    const card = cardOf(e.target);
    if (!card) return;
    if (!card.leaving && card.node.id !== current) {
      current = card.node.id;
      updateTabStop();
    }
    // A focus that the program gives (after signing up) is not a request to read about the song.
    if (quietFocus) hideTooltip();
    else showTooltip(card);
    byKeys = !quietFocus && card.el.matches(':focus-visible');
    relate();
  });
  canvas.addEventListener('focusout', (e) => {
    hideTooltip();
    // On to the next song: focusin follows.
    if (e.relatedTarget instanceof Node && cardLayer.contains(e.relatedTarget)) return;
    byKeys = false;
    relate();
  });

  // ---- Pointer ----------------------------------------------------------

  function cardOf(target: EventTarget | null): Card | undefined {
    const el = target instanceof Element ? target.closest('.card, .label') : null;
    // The names of the lens change hands, so they tell their song in another way.
    const card = el ? cards.get(el.getAttribute('data-key') ?? el.getAttribute('data-id') ?? '') : undefined;
    return card && live(card) ? card : undefined;
  }

  /**
   * The song a place on the screen belongs to: the nearest one within reach, or the one whose name is there.
   * In the whole view a grown song counts with the size it has at rest, so a neighbour that it covers can still be reached,
   * but it is given up only when another one is nearer by HOVER_HOLD: on the line between two songs nothing flickers.
   */
  function cardNear(clientX: number, clientY: number, target: Element | null = document.elementFromPoint?.(clientX, clientY) ?? null): Card | null {
    if (!target || !canvas.contains(target)) return null;
    const area = canvas.getBoundingClientRect();
    let best: Card | null = null;
    let distance = REACH;
    let nearest = Infinity;
    const large = grownCard();
    for (const card of cards.values()) {
      if (!live(card)) continue; // Not visible yet, or on its way out.
      const { width, height } = sizeOf(card);
      // The songs as they are drawn, lens included: the one that is seen under the pointer is the one that is pressed.
      const dx = Math.max(0, Math.abs(clientX - area.left - card.sx) - width / 2);
      const dy = Math.max(0, Math.abs(clientY - area.top - card.sy) - height / 2);
      const d = Math.hypot(dx, dy) - (card === large ? HOVER_HOLD : 0);
      // Where songs overlap, the one whose middle is nearer.
      const middle = Math.hypot(clientX - area.left - card.sx, clientY - area.top - card.sy);
      if (d < distance || (d === distance && (!best || middle < nearest))) [best, distance, nearest] = [card, d, middle];
    }
    // The grown song is seen here, also where a name lies on it: what is seen is what is pressed.
    if (best && best === large && Math.hypot(clientX - area.left - best.sx, clientY - area.top - best.sy) <= (restWidth(best) * scaleOf(best)) / 2) return best;
    // A name is its song, whatever lies below it, and also where the lens took it away, or pushed another song there, while the mouse came.
    // By numbers and not by asking the page, which would have to lay itself out in every frame.
    const [px, py] = [clientX - area.left, clientY - area.top];
    const now = named(lookAround(), px, py);
    if (now) return now.card;
    const then = named(seenThen, px, py);
    if (then && live(then.card)) return then.card;
    if (best && distance <= TOUCHING) return best;
    // The name of a genre area can be pressed as well, although songs are near everywhere.
    // Between quick presses the songs come first: a miss by a few px still counts for the song.
    if (!(best && pressing()) && nameAt(clientX, clientY)) return null;
    return best;
  }
  /** The genre area whose name, or whose empty ground, is at a place on the screen; null while it cannot be pressed. */
  /** Songs are being pressed one after the other: an empty place that is hit meanwhile was meant for a song. */
  let lastPress = -Infinity;
  const pressing = () => pendingIds.size > 0 || performance.now() - lastPress < AREA_QUIET_MS;
  const nameAt = (clientX: number, clientY: number): GenreGroup | null => {
    if (!onArea || locked || clock) return null;
    const area = canvas.getBoundingClientRect();
    return groups.named(clientX - area.left, clientY - area.top, view);
  };
  const areaAt = (clientX: number, clientY: number): GenreGroup | null => {
    if (!onArea || locked || clock) return null;
    const area = canvas.getBoundingClientRect();
    const name = nameAt(clientX, clientY);
    if (name || pressing()) return name;
    // Clear of the songs as they are drawn, and as they would be without the lens, which pushes them away from the pointer.
    const [sx, sy] = [clientX - area.left, clientY - area.top];
    if (seenThen.some((one) => isIn(one.name, sx, sy, AREA_MISS_NAME))) return null;
    for (const card of cards.values()) {
      if (!live(card)) continue;
      if (isIn(nameBox(card), sx, sy, AREA_MISS_NAME)) return null;
      const far = Math.min(Math.hypot(card.sx - sx, card.sy - sy) - sizeOf(card).width / 2, Math.hypot(view.applyX(card.x) - sx, view.applyY(card.y) - sy) - restWidth(card) / 2);
      if (far < AREA_MISS) return null;
    }
    const [x, y] = view.invert([sx, sy]);
    return groups.at({ x, y });
  };
  /** The area under the mouse shows that it can be pressed. */
  function markArea(): void {
    const group = pointer && mouse && !hovered && !dragging ? areaAt(pointer.x, pointer.y) : null;
    groups.mark(group);
    setAttrs(canvas, { 'data-area': group?.genre });
  }
  /** Events without a real place (assistive technology, scripts) name their target directly. */
  const cardAt = (e: MouseEvent) => {
    const target = e.target as Element;
    return target.closest('.card') && !e.isTrusted ? cardOf(target) ?? null : cardNear(e.clientX, e.clientY, target) ?? cardOf(target) ?? null;
  };

  // Songs move, so a normal click can start on one and end on another.
  // What counts is the song, and its colour, at the moment the button goes down.
  let down: { card: Card | null; area: GenreGroup | null; look: Look; x: number; y: number; slop: number } | null = null;
  let handled = -Infinity;

  // The screen can change between the two halves of a double click (a new tree, a closed notice or
  // search list), so the second half must not count for whatever is under the pointer by then.
  // While the graph has not changed since the first half, a mouse press a little further on is aimed at another song.
  let last: { time: number; x: number; y: number; scene: number; card: Card | null } = { time: -Infinity, x: 0, y: 0, scene: -1, card: null };
  let repeated = false;
  window.addEventListener('pointerdown', (e) => {
    const time = performance.now();
    const onGraph = e.target instanceof Node && canvas.contains(e.target);
    const card = onGraph && e.pointerType === 'touch' ? cardAt(e) : null;
    const same = onGraph && last.scene === scenes;
    const slop = same && e.pointerType === 'mouse' ? NEXT_SONG_SLOP
      : same && e.pointerType === 'touch' && card && last.card && card !== last.card ? NEXT_TAP_SLOP : DOUBLE_CLICK_SLOP;
    repeated = time - last.time < DOUBLE_CLICK_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= slop;
    last = { time, x: e.clientX, y: e.clientY, scene: onGraph ? scenes : -1, card };
  }, { capture: true });

  /**
   * The song a press is meant for. Usually the one that is there now. When the graph changed while the hand was on its way, the one it had
   * seen there; while the songs still move and both are possible, none: a lost press is better than a wrong listen. `sure` false: no press at all.
   */
  function aimAt(e: PointerEvent): { card: Card | null; look: Look; sure: boolean } {
    const now = performance.now();
    const area = canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - area.left, e.clientY - area.top];
    const card = cardAt(e);
    const take = (one: Seen | null) => ({ card: one?.card ?? null, look: one?.look ?? 'song' as Look, sure: one !== null });
    if (old && (clock || now - old.at < 2 * DECIDE_MS)) {
      const was = seenAt(old.seen, x, y);
      if (hand.meantOld(old.at)) return take(was);
      if (clock && now - old.at < MOVE_END && was && was.card !== card) return take(card ? null : was);
    } else if (reach && lastMove && !isWhole() && e.pointerType === 'mouse' && now - lastMove.time < QUICK_PRESS_MS && lastMove.time - reach.began <= REACH_MS) {
      // Straight to a song and pressed at once: the lens has not brought it back yet (see `rest`).
      const was = seenAt(reach.seen, x, y);
      if (was && live(was.card)) return { card: was.card, look: was.card.look, sure: true };
    }
    return { card, look: card?.look ?? 'song', sure: true };
  }

  canvas.addEventListener('pointerdown', (e) => {
    fingers = e.pointerType === 'touch';
    // A finger covers what it presses, so nothing grows for it.
    if (e.pointerType === 'touch' && isWhole()) {
      mouse = false;
      wake();
    }
    const counts = !repeated && e.button === 0 && e.isPrimary !== false;
    const aim = counts ? aimAt(e) : { card: null, look: 'song' as Look, sure: true };
    hand.down(fingers);
    const { card } = aim;
    const slop = e.pointerType === 'touch' ? PRESS_SLOP.touch : PRESS_SLOP.mouse;
    down = { card, area: counts && !card && aim.sure ? areaAt(e.clientX, e.clientY) : null, look: aim.look, x: e.clientX, y: e.clientY, slop };
    handled = -Infinity;
    relate();
  });
  // Once dragged, it is no press any more, even if the pointer comes back.
  const dragged = (e: MouseEvent) => down !== null && Math.hypot(e.clientX - down.x, e.clientY - down.y) > down.slop;
  window.addEventListener('pointermove', (e) => {
    if (!dragged(e)) return;
    down = null;
    repeated = true;
    dragging = true;
    relate();
    wake();
  });
  window.addEventListener('pointercancel', () => { hand.up(); down = null; dragging = false; wake(); });
  window.addEventListener('pointerup', (e) => {
    hand.up();
    const start = dragged(e) ? null : down;
    if (repeated || down) handled = performance.now();
    down = null;
    if (dragging) {
      dragging = false;
      relate();
      wake();
    }
    if (start?.area && !start.card) onArea?.(start.area);
    if (!start?.card) return;
    // A press beside a small song counts for it, so the focus goes there too.
    if (canvas.contains(document.activeElement)) start.card.el.focus({ preventScroll: true });
    press(start.card, start.look);
  });
  // Assistive technology and scripts send only a click, without pointer events.
  canvas.addEventListener('click', (e) => {
    if (performance.now() - handled <= 400) return;
    const card = cardAt(e);
    if (card) press(card, card.look);
  });

  function press(card: Card, look: Look): void {
    if (locked) return;
    lastPress = performance.now();
    effect.clear();
    hideTooltip();
    onPress(card.node.id, look);
  }

  // ---- Hover and tooltip ------------------------------------------------

  /** Last place of the mouse over the tree; null when it is elsewhere or the keyboard took over. */
  let pointer: { x: number; y: number } | null = null;

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY };
    // A hand that shakes a little while it presses does not let go of the grown song.
    const large = grownCard();
    const over = e.buttons ? (large && down?.card === large ? large : null) : cardAt(e);
    setHovered(over);
    hand.moved();
    // Only the mouse gets the lens and the gliding view.
    mouse = e.pointerType === 'mouse';
    if (!mouse) return;
    keyboardOff = false;
    byKeys = false;
    fingers = false;
    relate();
    // Near the pointer the view and the lens move songs several times as fast as the pointer itself, so a song
    // that is aimed at would flee from it. While the pointer is on a song (as drawn, inside the lens), the lens stays where it was drawn
    // and the view does not glide (see `step`): the song stays under the pointer and a press gets it.
    const area = canvas.getBoundingClientRect();
    const at = { x: e.clientX - area.left, y: e.clientY - area.top };
    const now = performance.now();
    if (!reach || (resting && now - (lastMove?.time ?? -Infinity) > STUTTER_MS)) {
      reach = { began: now, seen: lookAround() };
      seenThen = reach.seen;
    }
    resting = false;
    lensGoal = null;
    clearTimeout(restTimer);
    restTimer = setTimeout(rest, REST_MS);
    waiting = true;
    clearTimeout(followTimer);
    followTimer = setTimeout(goOn, FOLLOW_AFTER_MS);
    const speed = lastMove ? Math.hypot(e.clientX - lastMove.x, e.clientY - lastMove.y) / Math.max(1, now - lastMove.time) : Infinity;
    lastMove = { x: e.clientX, y: e.clientY, time: now };
    // A quick flick overshoots small songs; once the mouse slows down near the target, the lens stops moving under it.
    const fromLens = shownLens ? Math.hypot(at.x - shownLens.x, at.y - shownLens.y) : Infinity;
    settled = shownLens !== null && strength >= 0.99 && fromLens < SETTLE_RADIUS && speed < FLICK_SPEED && (settled || speed < SETTLE_SPEED);
    if (!isWhole() && (settled || (over && shownLens && strength > 0 && fromLens < LENS_RADIUS))) {
      lensAt = shownLens;
      held = true;
      return wake();
    }
    held = false;
    lensAt = at;
    wake();
  });
  /** Every song as it is on the screen now, and its name. */
  function lookAround(): Seen[] {
    return [...cards.values()].filter(live).map((card) => ({
      card, look: card.look, x: card.sx, y: card.sy, half: sizeOf(card).width / 2, name: lensBoxes.get(card.node.id) ?? nameBox(card),
    }));
  }
  /** Where the name beside a song is on the screen; null when it shows none (lens names apart). */
  function nameBox(card: Card): Box | null {
    const { offset, text, el } = card.label;
    if (!offset || !text || el.getAttribute('display') === 'none') return null;
    return boxOf({ x: card.sx + offset.x, y: card.sy + offset.y }, text);
  }

  /** The song that was at a place on the screen: the one whose name was there, or else the nearest one within reach. */
  function seenAt(seen: readonly Seen[], x: number, y: number): Seen | null {
    let best: Seen | null = null;
    let least = REACH;
    for (const one of seen) {
      const d = Math.hypot(x - one.x, y - one.y) - one.half;
      if (d < least) [best, least] = [one, d];
    }
    return named(seen, x, y) ?? best;
  }

  /** What was seen at the start of the movement does not count any more: the songs or the view have changed. */
  function forgetReach(): void {
    clearTimeout(restTimer);
    reach = null;
    lensGoal = null;
    resting = true;
    goOn();
  }
  function goOn(): void {
    clearTimeout(followTimer);
    waiting = false;
    wake();
  }

  /**
   * The mouse has stopped. When it went straight to a place where a song was seen, the lens slides so that this song is drawn there
   * again: the lens came along with the mouse and has pushed it away meanwhile. A song the mouse was led to by a second look wins.
   */
  function rest(): void {
    resting = true;
    const from = reach;
    wake();
    if (!from || !pointer || !mouse || keyboardOff || down || dragging || clock || isWhole()) return;
    const area = canvas.getBoundingClientRect();
    const [x, y] = [pointer.x - area.left, pointer.y - area.top];
    let best: Seen | null = null;
    let least = REACH;
    for (const one of from.seen) {
      const d = Math.hypot(x - one.x, y - one.y) - one.half;
      if (d < least && live(one.card)) [best, least] = [one, d];
    }
    // On a name nothing has to be brought back: the name is its song already.
    const meant = best && !named(from.seen, x, y) && (!hovered || performance.now() - from.began <= REACH_MS) ? best : null;
    if (!meant && !hovered) return;
    if (meant && Math.hypot(meant.card.sx - meant.x, meant.card.sy - meant.y) > 1) {
      const [bx, by] = view.apply([meant.card.x, meant.card.y]);
      lensGoal = lensFor({ x: bx, y: by }, meant);
    }
    // The mouse is on its song: neither the lens nor the view moves on under it.
    held = true;
    settled = true;
  }

  canvas.addEventListener('pointerleave', () => {
    hand.left();
    seenThen = [];
    pointer = null;
    settled = false;
    lastMove = null;
    forgetReach();
    setHovered(null);
    wake();
  });

  // ---- The glide of the view and the lens, one step per animation frame ----

  function wake(): void {
    if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(step);
  }

  function step(time: number): void {
    raf = 0;
    const dt = lastFrame ? Math.min(64, time - lastFrame) : 16;
    lastFrame = time;
    const still = prefersStill();
    let busy = false;
    let redraw = false;
    let panned = false;

    const wantLens = mouse && pointer !== null && !keyboardOff && !clock && !dragging && !isWhole();
    // The mouse is on a song, or slowed down in the lens: the view does not glide under it. A ratio that was asked for still comes.
    const hold = held && wantLens && (hovered !== null || settled) && view.k === followK;
    const goalStrength = wantLens ? 1 : 0;
    if (strength !== goalStrength) {
      strength = still ? goalStrength : clamp(strength + (goalStrength > strength ? dt : -dt) / LENS_FADE_MS, 0, 1);
      busy = strength !== goalStrength;
      redraw = true;
    }
    // The pointer may have moved since the last frame.
    if (wantLens) redraw = true;
    if (lensGoal && lensAt) {
      const a = still ? 1 : 1 - Math.exp(-dt / SETTLE_TAU_MS);
      const [dx, dy] = [lensGoal.x - lensAt.x, lensGoal.y - lensAt.y];
      const near = Math.abs(dx) + Math.abs(dy) < 0.3;
      lensAt = near ? lensGoal : { x: lensAt.x + dx * a, y: lensAt.y + dy * a };
      if (near) lensGoal = null;
      busy ||= !near;
    }

    // Under a moving mouse the view stands still, or a song would slide away from the hand that reaches for it. A ratio still comes.
    if (follow && !hold && (!waiting || view.k !== followK)) {
      const target = followTarget();
      const a = still ? 1 : 1 - Math.exp(-dt / FOLLOW_TAU_MS);
      const [dx, dy, dk] = [target.x - view.x, target.y - view.y, target.k - view.k];
      if (dx || dy || dk) {
        const near = Math.abs(dx) + Math.abs(dy) + Math.abs(dk) * 100 < 0.05;
        setView(near ? target : zoomIdentity.translate(view.x + dx * a, view.y + dy * a).scale(view.k + dk * a));
        busy ||= !near;
        panned = true;
      }
    }

    // In the whole view only the song under the mouse changes, in its place.
    const target = grownCard();
    raise(target);
    for (const card of cards.values()) {
      const full = card === target ? 1 : 0;
      if (card.swell === full) continue;
      card.swell = still ? full : clamp(card.swell + (full ? dt : -dt) / HOVER_MS, 0, 1);
      busy ||= card.swell !== full;
      redraw = true;
    }

    if (panned && !clock && (!busy || time - lastArranged > REARRANGE_MS)) {
      arrange(true);
      lastArranged = time;
    }
    // Before the songs are drawn, or the last frame of a glide would leave them with the size of the frame before.
    if (!clock && panned) grown = growth(view.k);
    if (redraw || panned) {
      place();
      if (!clock) {
        const before = hovered;
        hoverNow();
        // The song under the mouse has its tooltip instead of a name.
        if (hovered !== before) showNames();
      }
    } else if (!strength && lensNames.length) showNames();

    if (busy) wake();
    if (!raf) lastFrame = 0;
  }

  /** The song that grows: the one under the mouse while the whole graph is in view and stands still. */
  function grownCard(): Card | null {
    return hovered && mouse && !keyboardOff && !clock && !dragging && isWhole(true) ? hovered : null;
  }

  /** Draws a song above the others by putting it last, and the one before it back in its place in the reading order. */
  function raise(card: Card | null): void {
    const el = card?.el ?? null;
    if (el === (raised?.el ?? null)) return;
    if (raised?.el.parentNode === cardLayer) putBefore(raised.el, raised.next?.parentNode === cardLayer ? raised.next : null);
    raised = el && { el, next: el.nextElementSibling };
    if (el) putBefore(el, null);
  }

  /** Moves a song in the drawing order. The focused one stays where it is, or it would lose the focus: the others move around it. */
  function putBefore(el: SVGGElement, next: Element | null): void {
    if (el.nextElementSibling === next) return;
    if (el !== document.activeElement) {
      cardLayer.insertBefore(el, next);
      return;
    }
    const order = [...cardLayer.children].filter((other) => other !== el);
    const at = next ? order.indexOf(next) : order.length;
    el.before(...order.slice(0, at));
    el.after(...order.slice(at));
  }

  /** The song under the pointer after things moved: it gets the tooltip, and the tooltip goes along. */
  function hoverNow(): void {
    if (!pointer || !mouse || dragging) return;
    const card = cardNear(pointer.x, pointer.y, canvas);
    if (card !== hovered) setHovered(card);
    else if (!card) markArea();
    else if (!tooltip.hidden) placeTooltip(card);
  }

  // ---- Names near the pointer ----

  const lensNames: SVGGElement[] = [];
  /** Where the names of the lens are, by song. */
  const lensBoxes = new Map<string, Box>();
  function showNames(): void {
    const shown: { el: SVGGElement; x: number; y: number; id: string; anchor: string }[] = [];
    const ready = lensAt !== null && strength >= 0.99 && !clock && !keyboardOff && !dragging;
    if (ready) {
      const bounds = { width: scene.width, height: scene.height };
      const big: Box[] = [];
      const candidates: (NameCandidate & { d: number })[] = [];
      for (const card of cards.values()) {
        if (!live(card)) continue;
        const size = sizeOf(card);
        const pad = card.look === 'song' ? 0 : 2;
        // All songs and the names that stay where they are keep clear: a song under a name could not be seen, and a press there is one on the name.
        const least = card.look !== 'song' || card.node.latest ? 1 : 0.8;
        big.push(boxOf({ x: card.sx, y: card.sy }, { width: size.width * least + pad, height: size.height * least + pad }));
        const { offset, text } = card.label;
        if (!card.inside && offset && text && card.label.el.getAttribute('display') !== 'none') {
          big.push(boxOf({ x: card.sx + offset.x, y: card.sy + offset.y }, { width: text.width, height: text.height }));
        }
        if (!card.inside || card === hovered || card.node.id === ME) continue;
        const title = labelText({ ...card.node, role: 'song', latest: false }, song(card.node.id), 130);
        candidates.push({ id: card.node.id, x: card.sx, y: card.sy, node: size, title: { width: title.width, height: title.height }, d: Math.hypot(card.sx - lensAt!.x, card.sy - lensAt!.y) });
      }
      candidates.sort((a, b) => a.d - b.d);
      const placed = pickNames(candidates.slice(0, LENS_NAMES * 3), big, bounds, LENS_NAMES);
      for (const [id, at] of placed) {
        const el = lensNames[shown.length] ?? lensLayer.appendChild(svg('g', { class: 'label lens-name' }));
        lensNames[shown.length] = el;
        shown.push({ el, id, ...at });
      }
    }
    for (const [i, el] of lensNames.entries()) {
      const one = shown[i];
      if (!one) {
        setAttrs(el, { display: 'none' });
        continue;
      }
      if (el.getAttribute('data-id') !== one.id) {
        const text = svg('text', { class: 'minor' });
        text.textContent = song(one.id).title;
        el.replaceChildren(text);
        setAttrs(el, { 'data-id': one.id });
      }
      setAttrs(el, { display: null, 'text-anchor': one.anchor, transform: `translate(${one.x.toFixed(1)},${(one.y + 4).toFixed(1)})` });
    }
    links.renamed();
    // Genre names give way to the names of songs.
    const songs = [...cards.values()].map(nameBox).filter((box): box is Box => box !== null);
    lensBoxes.clear();
    for (const { x, y, id, anchor } of shown) {
      const { width, height } = labelText({ ...cards.get(id)!.node, role: 'song', latest: false }, song(id), 130);
      const box = boxOf({ x: anchor === 'start' ? x + width / 2 : anchor === 'end' ? x - width / 2 : x, y }, { width, height });
      lensBoxes.set(id, box);
      songs.push(box);
    }
    groups.avoid(songs, view);
  }

  function setHovered(card: Card | null): void {
    if (card !== hovered) {
      hovered?.el.removeAttribute('data-hover');
      card?.el.setAttribute('data-hover', '');
      hovered = card;
      if (isWhole()) wake();
      setAttrs(canvas, { 'data-over': card ? card.look : null });
      relate();
    }
    if (card) showTooltip(card);
    else hideTooltip();
    markArea();
  }

  // ---- 연결 강조 (focus-links.ts), 추천 흐름 (flow.ts) ----

  /** The person zooms, or a + or − is on its way. */
  let zooming = false;
  /** The keyboard was the last to point at a song, and not the mouse. */
  let byKeys = false;
  /** The last press was a finger's, and no key came after it. */
  let fingers = false;
  window.addEventListener('keydown', () => { fingers = false; }, { capture: true });
  const links = createFocusLinks({
    canvas, names: lensNames, nodes: () => scene.nodes, lines: () => edges,
    song: (id) => {
      const card = cards.get(id);
      return card ? [card.el, card.label.el] : [];
    },
  });

  /** Tells which song's connections stand out now: the one the mouse is on or, after a key, the focused one. Never while things move. */
  function relate(): void {
    const focused = byKeys ? cards.get(focusedKey() ?? '') : undefined;
    const card = clock || dragging || zooming || fingers ? null
      : byKeys ? (focused?.el.matches(':focus-visible') ? focused : null)
      // A hand that shakes while it presses is still on its song.
      : mouse ? down?.card ?? hovered : null;
    links.show(card?.node.id ?? null);
    // 누르기 전 미리 보기: only a song that a press would record now, and not while it is being pressed.
    effect.aim(card && !down && !locked && card.look === 'song' && !card.leaving && !card.node.heard && !pendingIds.has(card.node.id) ? card.node.id : null);
  }

  /** The song whose light starts when the scene stands still. */
  let flowNext: string | null = null;
  function sendFlow(id: string): void {
    flowNext = clock ? id : null;
    if (clock) return;
    if (cards.get(id)?.look !== 'rec') return flow.stop();
    flow.play(pathTo(new Map(scene.nodes.map((n) => [n.id, n])), id));
  }

  function showFocused(): void {
    const card = cards.get(focusedKey() ?? '');
    if (card?.el.matches(':focus-visible')) showTooltip(card);
  }

  function showTooltip(card: Card): void {
    if (clock || card.leaving) return hideTooltip();
    if (card.look === 'me') tooltip.replaceChildren(h('strong', {}, name()), locked ? '' : h('span', { class: 'state' }, '누르면 내 취향 요약을 봐요'));
    else {
      const { title, artist } = song(card.node.id);
      const kind = genre?.(card.node.id);
      tooltip.replaceChildren(h('strong', {}, title), h('span', {}, artist), kind ? h('span', { class: 'genre' }, kind) : '', ...statesOf(card).map((state) => h('span', { class: 'state' }, state)), effect.line(card.node.id) ?? '');
    }
    tooltip.hidden = false;
    placeTooltip(card);
  }

  function placeTooltip(card: Card): void {
    const half = tooltip.offsetWidth / 2;
    const y = card.sy;
    // Beside the size the song will have, so that the tooltip does not move while the song grows.
    const full = card === grownCard() ? restWidth(card) * hoverScale(restWidth(card)) : 0;
    const gap = Math.max(sizeOf(card).height, full) / 2 + 10;
    const x = Math.min(Math.max(card.sx, half + 4), frame.clientWidth - half - 4);
    const { offsetHeight: height } = tooltip;
    // The songs that would come are often neighbours: the side that hides fewer of their circles.
    const hides = (top: number) => effect.hidden({ left: x - half, right: x + half, top, bottom: top + height });
    const fitsBelow = y + gap + height <= frame.clientHeight;
    const above = y - gap - height >= 0 && !(fitsBelow && hides(y + gap) < hides(y - gap - height));
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${above ? y - gap - tooltip.offsetHeight : y + gap}px`;
  }

  function hideTooltip(): void {
    tooltip.hidden = true;
  }

  // Not the frame itself: on a phone its height follows from the graph that onResize draws, and a watched size that changes while it is being
  // reported makes the browser complain about a loop. `room` has only the sizes that the graph depends on (style.css).
  if (typeof ResizeObserver === 'function') new ResizeObserver(onResize).observe(room);

  return {
    el: frame,
    /** The zoom buttons, to be placed outside the drawing so that they never cover a song. */
    controls,
    update,
    select(id: string | null): void {
      if (selected === id) return;
      selected = id;
      cards.forEach(markSelected);
      markPaths();
      if (flow.target !== id) flow.stop();
      if (flowNext !== id) flowNext = null;
    },
    /** 추천 흐름: a light runs from ME to this recommended song, once; again when it is called again. After a scene animation, if one runs. */
    flow: sendFlow,
    /** 소리 물결: what the preview player plays right now (null: nothing). */
    sound: ripple.sound,
    /** Resolves when the hand on the graph is calm, so that a new scene does not come under it (hand.ts). */
    calm: hand.calm,
    /** Marks exactly these songs as pressed while their recommendations are being looked for: their outlines pulse. */
    pending(ids: ReadonlySet<string>): void {
      const before = pendingIds;
      pendingIds = new Set(ids);
      effect.clear();
      for (const card of cards.values()) {
        const { id } = card.node;
        // The song that was the latest one is an earlier listen while newer ones wait.
        if (before.has(id) !== pendingIds.has(id) || card.node.latest) setAttrs(card.el, { 'data-pending': pendingIds.has(id), 'aria-label': describe(card) });
      }
      if (hovered && !tooltip.hidden) showTooltip(hovered);
    },
    /** Glides back to the first view, whatever the view is now. The songs do not change. */
    goHome,
    /** The first view, or a wider one when these songs are not all in it. '전체 보기' stays. */
    showFirst(ids: readonly string[]): void {
      if (wish.k === 1) return;
      goHome();
      showSongs(ids);
    },
    /** Brings a song into view when the tree is zoomed in. */
    reveal(id: string): void {
      const node = scene.nodes.find((n) => n.id === id);
      if (node) reveal(node);
    },
    /** Moves the keyboard focus to the song or person that Tab would reach. */
    focus: (quiet = false) => {
      quietFocus = quiet;
      try {
        focus(current);
      } finally {
        quietFocus = false;
      }
    },
    /** The genre areas behind the songs (groups.ts), for the scene that was last given to update. [] removes them. */
    setGroups(list: readonly GenreGroup[]): void {
      groups.set(list, scene);
      groups.follow(view);
      showNames();
      markArea();
    },
    /** 장르 영역 누르기: glides to the area of this genre that holds the most of these songs. False when the scene has none. */
    showArea(genre: GenreId, ids: readonly string[] = []): boolean {
      const group = groups.of(genre, ids);
      if (group) showArea(group);
      return group !== null;
    },
    /** The genre whose area fills the view; null since the person moved the view. */
    area: (): GenreId | null => wish.area?.genre ?? null,
    showSongs,
    /** The view was moved by showSongs, and the person has not moved it since. */
    isFitted: (): boolean => wish.fitted === true,
    /** After a new scene that kept the view: while an area fills the view it goes on doing so. */
    refitArea(): void {
      const group = wish.area && groups.of(wish.area.genre, wish.area.ids);
      if (group && !sameView(fitView(group, scene), wish.at!, 8, 0.03)) showArea(group);
    },
    /** 취향 되감기: songs and areas cannot be pressed and say so. */
    lock(on: boolean): void {
      if (locked === on) return;
      locked = on;
      effect.clear();
      setAttrs(canvas, { 'data-locked': on });
      for (const card of cards.values()) card.el.setAttribute('aria-label', describe(card));
      markArea();
    },
    /** Where ME is on the screen. */
    myPlace(): { x: number; y: number; size: number } | null {
      const me = scene.nodes.find((n) => n.id === ME);
      if (!me) return null;
      const area = canvas.getBoundingClientRect();
      return { x: area.left + me.x, y: area.top + me.y, size: drawnSize(me, 'me', scene).width };
    },
  };
}

function textAt(content: string, x: number, y: number, className: string, size: number): SVGTextElement {
  const el = svg('text', { x, y: y.toFixed(1), class: className, 'font-size': size });
  el.textContent = content;
  return el;
}
