/** Places the whole tree around its root, like branches growing in every direction. Pure geometry: no DOM. */

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface LayoutNode {
  id: string;
  /** null for a root. The old formula can have several roots. */
  parent: string | null;
  /** Strength of the line to the parent, 0..1. Among siblings, the stronger lines are drawn shorter. */
  weight?: number;
  /** Place of the song's genre on the circle of genres, 0 .. KINDS - 1. Songs of one kind are laid out together as far as the tree allows. */
  kind?: number;
}
/** Size of a drawn node. `minor` marks a small grey node that has no name, whatever its height. */
export interface NodeBox extends Size { minor?: boolean }

/** Room kept free along the edges of the view, for labels. */
const MARGIN = 24;
/** Names keep this distance from the edge of the view, or they look cut off. */
const LABEL_INSET = 6;
/**
 * On a view wider than high a horizontal distance counts for less than a vertical one: the look was tuned so, when nodes
 * were flat cards. Nodes are circles now, and on a narrow view (a phone) every px of width counts in full.
 */
const FLAT = 0.72;
const TICKS = 240;
/** So many of them are one step of layoutSteps. */
const STEP_TICKS = 80;

// Tuned on the real trees until they looked like the reference: long main branches that end in small fans.
// Lengths are in units of the even spacing between nodes.
/** Nodes push each other apart up to this distance. */
const REACH = 3;
const CHARGE = 0.12;
/** Length of a line to a leaf, and how much longer it gets with the size of the branch behind it. */
const SHORT = 0.3;
const GROW = 0.7;
/** Extra length of the lines at the root (half as much one step further) and extra push of the nodes there: names go here. */
const NEAR_ROOT = 0.5;
const ROOM = 4;
/** Nodes closer than this, in px, would soon touch: they are pushed apart much harder. */
const CLEAR = 13;
const PULL = 0.35;
/** Keeps a branch growing away from where it came from, instead of folding back. */
const BEND = 0.4;
const STRAIGHT = 0.9;
/** Lines push away nodes that are closer than this. */
const NEAR = 0.6;
const EDGE = 1;
/** Distance that nodes keep from lines at all costs, reached after RAMP ticks. */
const FLOOR = 0.08;
const RAMP = 100;
/** Pull of the middle of the view on the root. */
const CENTRE = 4;
const WALL = 1;

/** Free space, in px, between a node and the lines and nodes around it. */
const SPACE = 3;
/** At most this much of it may be missing in the end. */
const SLACK = 1.5;
/**
 * Most pairs of a node and a line are far apart, and comparing the node with the box around the line shows it at once. This much
 * room (px) for rounding errors makes sure that only pairs are skipped that the exact distance would skip as well.
 */
const FAR_ENOUGH = 1e-6;
const CLEAR_TICKS = 25;
/** Furthest move in one of these ticks, in px. */
const CLEAR_STEP = 5;
/** Nodes larger than the grey ones have names, which need this much space between them, if there is any. */
const NAME_SPACE = 34;
const NAME_TICKS = 24;
/** Rounds of shifting in one attempt, with leaves and twigs hung elsewhere in between. */
const ROUNDS = 12;
/** So many rounds in a row that free no further node end the attempt. */
const IDLE_ROUNDS = 3;
/** With more than this share of the nodes still in trouble after LATE_ROUND rounds, hardly any attempt gets there. */
const LATE_ROUND = 3;
const LATE = 0.25;
/** The first attempts give up that early and push hard from the walls; the later ones, for the few trees that are hard from every angle, do neither. */
const HASTY_TURNS = 3;
/**
 * A crowded tree can end with nodes that found no free place, or with the root far from the middle (as a share of the view).
 * Then it starts again from another angle, this many times in all, and the best attempt counts.
 */
const TURNS = 8;
/** On a phone songs with 70 leaves often fail from several angles and are fine from the next one: it tries longer and never gives up early. */
const PORTRAIT_TURNS = 9;
const OFF_CENTRE = 0.2;
/** With more than this share of the nodes in trouble there is simply no room, and more attempts only take time. */
const HOPELESS = 0.5;
/** A first attempt in trouble says little (a deep tree on a narrow view was fine from the second angle): this many are made before giving up. */
const PATIENCE = 2;
/** Places that are tried for a leaf or twig: around its parent, at these shares of the length of its line. */
const REHANG_LENGTHS = [1, 0.75, 1.3, 0.55, 1.7, 2.2, 3, 4];
const REHANG_ANGLES = 48;
const COS = Array.from({ length: REHANG_ANGLES }, (_, k) => Math.cos((k * Math.PI) / 24));
const SIN = Array.from({ length: REHANG_ANGLES }, (_, k) => Math.sin((k * Math.PI) / 24));
/** Size up to which a branch may be hung elsewhere as a whole. */
const TWIG = 6;
const GREY: Size = { width: 14, height: 5 };
/** Length of a line to the strongest sibling and to the weakest, as a share of the usual length. */
const STRONG_LENGTH = 0.55;
const WEAK_LENGTH = 1.5;
/** Strongest hold of a line, as a multiple of PULL. */
const STIFF = 2.5;
/** Up to this many siblings and from this spacing between nodes (px) on, the full contrast in length is shown. */
const SIBLINGS = 16;
const ROOMY = 50;
/**
 * In a view at least as high as it is wide (a phone), a song with more than SIBLINGS leaves lays them on this many rings,
 * one after the other around it, each ring RING_STEP times the usual length further out. Otherwise they push each other to the edges.
 */
const RINGS = 3;
const RING_STEP = 0.8;
/** In such a view the walls push back from this far away, in units of the spacing; elsewhere from half of it. */
const PORTRAIT_WALL = 0.7;
/** And this much harder: a song's dozens of leaves would otherwise line up along the edges. */
const PORTRAIT_PUSH = 4;
/** Within this many px of the edge of the room a node counts as lined up there. */
const AT_EDGE = 6;
/** With more than this share of the nodes there, a clean attempt is not good enough yet: up to CLEAN_TURNS clean ones are compared. */
const EDGE_SHARE = 0.1;
const CLEAN_TURNS = 3;
/** From this attempt on a graph whose only fault is a root away from the middle is taken: the search has taken long enough. */
const LONG_SEARCH = 4;
/** And from this one on a graph with two small faults: another second of standing still would be worse. */
const VERY_LONG_SEARCH = 8;

/** Number of kinds (genres) on the circle; core/groups.ts has their order. */
export const KINDS = 14;
/** Nodes of different kinds push each other apart harder, those of one kind less. */
const STRANGERS = 2;
const FAMILY = 0.7;
/** Pull of a node towards the middle of all nodes of its kind, reached after KIN_RAMP ticks. */
const KIN = 0.05;
const KIN_RAMP = 60;
/** The kinds count in full in the first attempts, half in the next ones and not at all in the others: a clean graph goes first. */
const KIN_BY_TURN = [1, 1, 0.5, 0.5];

/**
 * Centre of every node, in pixels inside `view` (0,0 = top left). `root` sits near the middle.
 * The same input always gives the same result. `sizeOf` is the size of the drawn node: no line passes through or
 * right beside a node it does not belong to. The arrangement as a whole does not depend on the sizes.
 *
 * It starts from a fan-shaped arrangement without crossings and lets the nodes push each other apart.
 * In one step a node and a line near it may together use up only part of the distance between them,
 * so no crossing can appear on the way.
 */
export function layoutTree(
  nodes: readonly LayoutNode[], root: string, view: Size, sizeOf: (id: string) => NodeBox = () => GREY,
): Map<string, Point> {
  const steps = layoutSteps(nodes, root, view, sizeOf);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same in short steps of about a hundredth of a second, so that the page can go on in between (select.ts). */
export function* layoutSteps(
  nodes: readonly LayoutNode[], root: string, view: Size, sizeOf: (id: string) => NodeBox = () => GREY,
): Generator<void, Map<string, Point>> {
  const tree = readTree(nodes, root);
  const n = tree.ids.length;
  if (!n) return new Map();
  // Every node is a circle now, so on a narrow view a horizontal distance counts in full: there is little width to spare.
  const portrait = view.height >= view.width;
  const flat = portrait ? 1 : FLAT;
  const box = { w: Math.max(1, (view.width - 2 * MARGIN) * flat), h: Math.max(1, view.height - 2 * MARGIN) };
  const sizes = tree.ids.map(sizeOf);
  const core = Math.max(sizes[0]!.width * flat, sizes[0]!.height) / 2;
  let best: { x: Float64Array; y: Float64Array; faults: number; edge: number } | undefined;
  let clean = 0;
  for (let turn = 0; turn < HASTY_TURNS + (portrait ? PORTRAIT_TURNS : TURNS); turn++) {
    const hasty = turn < HASTY_TURNS;
    // The patient attempts begin with the angles without a pull between kinds: a graph that failed so far most often comes out clean there.
    const angle = hasty ? turn : (turn - HASTY_TURNS + KIN_BY_TURN.length) % (portrait ? PORTRAIT_TURNS : TURNS);
    const { x, y } = fan(tree, box, angle);
    const move = relax(tree, x, y, box, core, portrait, KIN_BY_TURN[angle] ?? 0, portrait && hasty ? PORTRAIT_PUSH : WALL);
    for (let tick = 0; tick < TICKS; tick += STEP_TICKS) {
      yield;
      move(tick, tick + STEP_TICKS);
    }
    const free = clear(tree, x, y, box, sizes.map((s) => (s.width / 2) * flat), sizes.map((s) => s.height / 2), sizes.map((s) => !s.minor && s.height > GREY.height), hasty);
    let stuck: number | null = null;
    while (stuck === null) {
      yield;
      stuck = free();
    }
    const off = Math.max(Math.abs(x[0]! / box.w), Math.abs(y[0]! / box.h));
    const faults = stuck + countCrossings(tree, x, y) + (off > OFF_CENTRE ? 1 + off : 0);
    const edge = portrait ? edgeShare(x, y, box) : 0;
    if (!best || faults < best.faults || (faults === best.faults && edge < best.edge)) best = { x, y, faults, edge };
    if (faults < 1) clean++;
    if (best.faults < 1 && (best.edge <= EDGE_SHARE || clean >= CLEAN_TURNS)) break;
    if (turn + 1 >= LONG_SEARCH && best.faults < 2) break;
    if (turn + 1 >= VERY_LONG_SEARCH && best.faults < 3) break;
    if (!portrait && turn + 1 >= PATIENCE && best.faults > HOPELESS * tree.ids.length) break;
  }
  const { x, y } = best!;
  return new Map(tree.ids.map((id, i) => [id, {
    x: view.width / 2 + x[i]! / flat,
    y: view.height / 2 + y[i]!,
  }]));
}

/** Share of the nodes that lie along the edges of the room. */
function edgeShare(x: Float64Array, y: Float64Array, box: { w: number; h: number }): number {
  let count = 0;
  for (let i = 0; i < x.length; i++) if (box.w / 2 - Math.abs(x[i]!) < AT_EDGE || box.h / 2 - Math.abs(y[i]!) < AT_EDGE) count++;
  return count / x.length;
}

interface Tree {
  /** Parents come before their children; index 0 is the main root. */
  ids: string[];
  /** Index of the parent. Other roots hang from the main one here (parent 0), but `loose` marks that no line is drawn. */
  parent: Int32Array;
  loose: Uint8Array;
  children: number[][];
  /** Number of nodes in the subtree, itself included. */
  size: Float64Array;
  /** Share of the usual length of the line to the parent: short for the strongest of its siblings, long for weak ones. */
  stretch: Float64Array;
  /** Kind of every node, -1 when it has none. */
  kind: Int32Array;
}

function readTree(nodes: readonly LayoutNode[], root: string): Tree {
  const known = new Map(nodes.map((n) => [n.id, n]));
  const below = new Map<string, string[]>();
  const tops: string[] = [];
  for (const { id, parent } of known.values()) {
    if (id === root) continue;
    if (parent === null || !known.has(parent)) tops.push(id);
    else below.set(parent, [...(below.get(parent) ?? []), id]);
  }
  const ids: string[] = known.has(root) ? [root] : tops.splice(0, 1);
  const parent = [-1];
  const loose = [0];
  const children: number[][] = [];
  for (let i = 0; i < ids.length; i++) {
    const own = below.get(ids[i]!) ?? [];
    children.push([]);
    for (const id of i ? own : [...own, ...tops]) {
      children[i]!.push(ids.length);
      parent.push(i);
      loose.push(own.includes(id) ? 0 : 1);
      ids.push(id);
    }
  }
  const size = new Float64Array(ids.length).fill(1);
  for (let i = ids.length - 1; i > 0; i--) size[parent[i]!]! += size[i]!;
  const stretch = new Float64Array(ids.length).fill(1);
  const weightOf = (i: number) => (loose[i] ? undefined : known.get(ids[i]!)!.weight);
  children.forEach((own) => {
    const strongest = Math.max(0, ...own.map((c) => weightOf(c) ?? 0));
    for (const c of own) {
      const w = weightOf(c);
      if (w !== undefined && strongest > 0) stretch[c] = WEAK_LENGTH - (WEAK_LENGTH - STRONG_LENGTH) * Math.min(1, Math.max(0, w / strongest));
    }
  });
  const kind = Int32Array.from(ids, (id) => known.get(id)!.kind ?? -1);
  orderByKind(parent, children, kind);
  return { ids, parent: Int32Array.from(parent), loose: Uint8Array.from(loose), children, size, stretch, kind };
}

/**
 * Puts the branches in the order of the circle of kinds: around the root as they come on the circle, and further out so that a
 * branch of another kind lies on the side where that kind is. Branches of one kind keep the order of the input.
 */
function orderByKind(parent: readonly number[], children: readonly number[][], kind: Int32Array): void {
  // What a branch mostly consists of; a tie goes to its first node's own kind, then to the first on the circle.
  const counts = children.map(() => new Uint16Array(KINDS));
  const main = new Int32Array(kind);
  for (let i = children.length - 1; i >= 0; i--) {
    const own = counts[i]!;
    if (kind[i]! >= 0) own[kind[i]!]!++;
    own.forEach((count, k) => { if (count > 0 && (main[i]! < 0 || count > own[main[i]!]!)) main[i] = k; });
    if (i > 0) own.forEach((count, k) => { counts[parent[i]!]![k]! += count; });
  }
  children.forEach((own, i) => {
    const place = (c: number) => {
      if (main[c]! < 0) return 0;
      return i === 0 || main[i]! < 0 ? main[c]! : ((main[c]! - main[i]! + KINDS + KINDS / 2) % KINDS) - KINDS / 2;
    };
    own.sort((a, b) => place(a) - place(b) || a - b);
  });
}

/**
 * Rings around the node that best balances the tree. Every branch gets its own slice of the circle,
 * never so wide that a line could leave it. `turn` is the angle of the whole, in radians.
 */
function fan({ ids, children, size, parent }: Tree, box: { w: number; h: number }, turn: number) {
  const n = ids.length;
  let hub = 0;
  for (let next: number | undefined = 0; next !== undefined;) {
    hub = next;
    next = children[hub]!.find((c) => size[c]! > n / 2);
  }
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const rings: { i: number; from: number; middle: number; width: number }[][] = [[{ i: hub, from: -1, middle: turn, width: 2 * Math.PI }]];
  for (let ring = rings[0]!, d = 0; ring.length; d++) {
    const next: typeof ring = [];
    for (const { i, from, middle, width } of ring) {
      const room = d ? Math.min(width, 2 * Math.acos(d / (d + 1))) : width;
      // Seen from the hub, the way back to the root is a branch like any other.
      const share = (j: number) => (j === parent[i] ? n - size[i]! : size[j]!) ** 0.8;
      const around = [...children[i]!, ...(i ? [parent[i]!] : [])].filter((j) => j !== from);
      const total = around.reduce((sum, j) => sum + share(j), 0);
      let at = middle - room / 2;
      for (const j of around) {
        const part = (room * share(j)) / total;
        next.push({ i: j, from: i, middle: at + part / 2, width: part });
        at += part;
      }
    }
    rings.push(next);
    ring = next;
  }
  const outer = Math.max(1, rings.length - 2);
  rings.forEach((ring, d) => {
    for (const { i, middle } of ring) {
      x[i] = (d / outer) * box.w * 0.48 * Math.cos(middle);
      y[i] = (d / outer) * box.h * 0.48 * Math.sin(middle);
    }
  });
  return { x, y };
}

/**
 * Returns what does the ticks `from` up to `to`; all TICKS have to be done, in order.
 * Moves the nodes in place, around 0,0 and inside the box. `core` is the radius of the root: its lines start at its edge.
 * `kin` 0..1: how much the kinds of the nodes count. `push`: how hard the walls push back.
 */
function relax({ ids, parent, loose, size, children, stretch: full, kind }: Tree, x: Float64Array, y: Float64Array, box: { w: number; h: number }, core: number, portrait: boolean, kin: number, push: number): (from: number, to: number) => void {
  const n = ids.length;
  /** Distance between neighbours if the nodes were spread evenly. */
  const gap = Math.min(70, Math.sqrt((box.w * box.h) / n));
  const reach2 = (REACH * gap) ** 2;
  const near = gap * NEAR;
  const depth = new Int32Array(n);
  for (let i = 1; i < n; i++) depth[i] = depth[parent[i]!]! + 1;
  const weight = Float64Array.from(depth, (d) => (d === 0 ? ROOM : d === 1 ? Math.sqrt(ROOM) : 1));
  // Lines of different lengths need room between them: among many siblings or on a small view the contrast is smaller.
  const stretch = Float64Array.from(full, (f, i) => (i ? 1 + (f - 1) * Math.min(1, SIBLINGS / children[parent[i]!]!.length) * Math.min(1, gap / ROOMY) : 1));
  const length = Float64Array.from(size, (s, i) => gap * stretch[i]! * (SHORT * (1 + GROW * Math.sqrt(s)) + (depth[i] === 1 ? NEAR_ROOT : depth[i] === 2 ? NEAR_ROOT / 2 : 0)) + (depth[i] === 1 ? core : 0));
  // The fan puts siblings next to each other in this order, so neighbours end up on different rings.
  if (portrait) {
    for (const own of children) {
      const leaves = own.filter((c) => !loose[c] && !children[c]!.length);
      if (leaves.length > SIBLINGS) leaves.forEach((c, k) => { length[c]! *= 1 + RING_STEP * (k % RINGS); });
    }
  }
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const guard = new Guard(parent, box);
  const wall = gap * (portrait ? PORTRAIT_WALL : 0.5);
  const strangers = 1 + (STRANGERS - 1) * kin;
  const family = 1 + (FAMILY - 1) * kin;
  const middleX = new Float64Array(KINDS);
  const middleY = new Float64Array(KINDS);
  const members = new Float64Array(KINDS);
  for (const k of kind) if (k >= 0) members[k]!++;

  return (from, to) => {
    for (let tick = from; tick < to; tick++) {
      const most = gap * (0.03 + 0.7 * (1 - tick / TICKS));
      const floor = gap * FLOOR * Math.min(1, tick / RAMP);
      fx.fill(0);
      fy.fill(0);
      for (let i = 0; i < n; i++) {
        const xi = x[i]!;
        const yi = y[i]!;
        const kindI = kind[i]!;
        const charge = CHARGE * weight[i]!;
        const clear = i ? CLEAR : CLEAR + core;
        const clear2 = clear * clear;
        let fxi = fx[i]!;
        let fyi = fy[i]!;
        for (let j = i + 1; j < n; j++) {
          const dx = xi - x[j]!;
          const dy = yi - y[j]!;
          const d2 = dx * dx + dy * dy + 0.01;
          if (d2 > reach2) continue;
          let push = charge * weight[j]! * gap * gap * (1 / d2 - 1 / reach2);
          if (kindI >= 0 && kind[j]! >= 0) push *= kindI === kind[j]! ? family : strangers;
          if (d2 < clear2) push += clear / Math.sqrt(d2) - 1;
          fxi += dx * push; fyi += dy * push;
          fx[j]! -= dx * push; fy[j]! -= dy * push;
        }
        fx[i] = fxi;
        fy[i] = fyi;
      }
      guard.reset();
      const seen = Math.max(near, 2.5 * most);
      const seen2 = seen * seen;
      for (let b = 1; b < n; b++) {
        if (loose[b]) continue;
        const a = parent[b]!;
        const ax = x[a]!;
        const ay = y[a]!;
        const dx = x[b]! - ax;
        const dy = y[b]! - ay;
        const len2 = dx * dx + dy * dy + 1e-12;
        const d = Math.sqrt(len2);
        // A strong line also holds harder, or the push around the root would undo its shorter length.
        const pull = (PULL * Math.min(STIFF, stretch[b]! ** -2) * (d - length[b]!)) / d;
        fx[b]! -= dx * pull; fy[b]! -= dy * pull;
        fx[a]! += dx * pull; fy[a]! += dy * pull;
        const g = parent[a]!;
        if (g >= 0 && !loose[a]) {
          const hx = x[b]! - x[g]!;
          const hy = y[b]! - y[g]!;
          const h = Math.hypot(hx, hy) + 1e-9;
          const want = STRAIGHT * (length[a]! + length[b]!);
          if (h < want) {
            const push = (BEND * (want - h)) / h;
            fx[b]! += hx * push; fy[b]! += hy * push;
            fx[g]! -= hx * push; fy[g]! -= hy * push;
          }
        }
        const left = Math.min(ax, x[b]!) - seen - FAR_ENOUGH;
        const right = Math.max(ax, x[b]!) + seen + FAR_ENOUGH;
        const top = Math.min(ay, y[b]!) - seen - FAR_ENOUGH;
        const bottom = Math.max(ay, y[b]!) + seen + FAR_ENOUGH;
        for (let v = 0; v < n; v++) {
          const xv = x[v]!;
          if (xv < left || xv > right) continue;
          const yv = y[v]!;
          if (yv < top || yv > bottom || v === a || v === b) continue;
          const px = xv - ax;
          const py = yv - ay;
          const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
          const ox = px - t * dx;
          const oy = py - t * dy;
          const o2 = ox * ox + oy * oy;
          if (o2 > seen2) continue;
          const o = Math.sqrt(o2) + 1e-9;
          guard.add(v, b, Math.max(0, o - floor), ox / o, oy / o);
          if (o < near && t > 0 && t < 1) {
            const push = (EDGE * (near - o)) / o;
            fx[v]! += ox * push; fy[v]! += oy * push;
            fx[a]! -= ox * push * (1 - t); fy[a]! -= oy * push * (1 - t);
            fx[b]! -= ox * push * t; fy[b]! -= oy * push * t;
          }
        }
      }
      const pull = KIN * kin * Math.min(1, tick / KIN_RAMP);
      if (pull > 0) {
        middleX.fill(0);
        middleY.fill(0);
        for (let i = 1; i < n; i++) {
          const k = kind[i]!;
          if (k >= 0) { middleX[k]! += x[i]! / members[k]!; middleY[k]! += y[i]! / members[k]!; }
        }
        for (let i = 1; i < n; i++) {
          const k = kind[i]!;
          if (k >= 0) { fx[i]! += (middleX[k]! - x[i]!) * pull; fy[i]! += (middleY[k]! - y[i]!) * pull; }
        }
      }
      fx[0]! -= x[0]! * CENTRE;
      fy[0]! -= y[0]! * CENTRE;
      for (let i = 0; i < n; i++) {
        const wx = box.w / 2 - Math.abs(x[i]!);
        const wy = box.h / 2 - Math.abs(y[i]!);
        if (wx < wall) fx[i]! -= Math.sign(x[i]!) * push * (wall - wx);
        if (wy < wall) fy[i]! -= Math.sign(y[i]!) * push * (wall - wy);
        const step = Math.min(1, most / (Math.hypot(fx[i]!, fy[i]!) + 1e-9));
        fx[i]! *= step;
        fy[i]! *= step;
      }
      guard.move(x, y, fx, fy);
    }
  };
}

/** Carries out the steps of all nodes at once, cut down so that no node gets across a line or out of the box. */
class Guard {
  // Node-line pairs that are close together: the node, the line's child end, the free distance and its direction.
  private count = 0;
  private readonly node: Int32Array;
  private readonly line: Int32Array;
  private readonly free: Float64Array;
  private readonly ux: Float64Array;
  private readonly uy: Float64Array;
  private readonly scale: Float64Array;
  private readonly parent: Int32Array;
  private readonly box: { w: number; h: number };

  constructor(parent: Int32Array, box: { w: number; h: number }) {
    this.parent = parent;
    this.box = box;
    const n = parent.length;
    this.node = new Int32Array(n * n);
    this.line = new Int32Array(n * n);
    this.free = new Float64Array(n * n);
    this.ux = new Float64Array(n * n);
    this.uy = new Float64Array(n * n);
    this.scale = new Float64Array(n);
  }

  reset(): void { this.count = 0; }

  /** The node and the line may come closer by `free` together. The direction leads from the line to the node. */
  add(node: number, line: number, free: number, ux: number, uy: number): void {
    const k = this.count++;
    this.node[k] = node;
    this.line[k] = line;
    this.free[k] = free * 0.4;
    this.ux[k] = ux;
    this.uy[k] = uy;
  }

  /** Bends each step away from the lines and walls it would hit, then shortens what still goes too far. */
  move(x: Float64Array, y: Float64Array, fx: Float64Array, fy: Float64Array): void {
    const { count, node, line, free, ux, uy, scale, parent, box } = this;
    const n = parent.length;
    scale.fill(1);
    // Written out instead of a helper: these are the most frequent steps of the whole layout.
    for (const last of [false, true]) {
      for (let k = 0; k < count; k++) {
        const v = node[k]!;
        const b = line[k]!;
        const a = parent[b]!;
        const room = free[k]!;
        const dirX = ux[k]!;
        const dirY = uy[k]!;
        // The node towards the line, then the two ends of the line towards the node.
        let go = -(fx[v]! * dirX + fy[v]! * dirY);
        if (go > room) {
          if (last) { if (room / go < scale[v]!) scale[v] = room / go; } else { fx[v]! += dirX * (go - room); fy[v]! += dirY * (go - room); }
        }
        go = fx[b]! * dirX + fy[b]! * dirY;
        if (go > room) {
          if (last) { if (room / go < scale[b]!) scale[b] = room / go; } else { fx[b]! -= dirX * (go - room); fy[b]! -= dirY * (go - room); }
        }
        go = fx[a]! * dirX + fy[a]! * dirY;
        if (go > room) {
          if (last) { if (room / go < scale[a]!) scale[a] = room / go; } else { fx[a]! -= dirX * (go - room); fy[a]! -= dirY * (go - room); }
        }
      }
      for (let i = 0; i < n; i++) {
        const goX = Math.abs(fx[i]!);
        const goY = Math.abs(fy[i]!);
        const roomX = (box.w / 2 - x[i]! * Math.sign(fx[i]!)) / 2;
        const roomY = (box.h / 2 - y[i]! * Math.sign(fy[i]!)) / 2;
        if (goX > roomX) { if (last) scale[i] = Math.min(scale[i]!, roomX / goX); else fx[i] = Math.sign(fx[i]!) * roomX; }
        if (goY > roomY) { if (last) scale[i] = Math.min(scale[i]!, roomY / goY); else fy[i] = Math.sign(fy[i]!) * roomY; }
      }
    }
    for (let i = 0; i < n; i++) {
      x[i]! += fx[i]! * scale[i]!;
      y[i]! += fy[i]! * scale[i]!;
    }
  }
}

/**
 * Frees every drawn box of lines and other boxes: by small shifts, or else by hanging a leaf or twig elsewhere around its parent.
 * Returns what does one round: it gives null while there is more to do, and in the end the number of nodes that are still too close
 * to something. `hasty`: ends as soon as success has become unlikely.
 */
function clear(
  tree: Tree, x: Float64Array, y: Float64Array, box: { w: number; h: number }, halfW: number[], halfH: number[], named: boolean[], hasty: boolean,
): () => number | null {
  const { ids, parent, loose, children, size } = tree;
  const n = ids.length;
  const guard = new Guard(parent, box);
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const reaches = Float64Array.from(halfW, (w, v) => w + halfH[v]! + SPACE + 3 * CLEAR_STEP);
  /** Two nodes further apart sideways than the half width of one and this have nothing to do with each other. */
  const widest = Math.max(...halfW) + NAME_SPACE + FAR_ENOUGH;
  let yielding = false;
  const stuck = new Set<number>();
  let least = Infinity;
  let idle = 0;
  let blocker = 0;
  let round = 0;
  return () => {
    for (let tick = 0; tick < CLEAR_TICKS; tick++) {
      stuck.clear();
      const naming = !round && tick < NAME_TICKS;
      let close = false;
      fx.fill(0);
      fy.fill(0);
      guard.reset();
      for (let i = 0; i < n; i++) {
        const xi = x[i]!;
        const yi = y[i]!;
        const wide = halfW[i]! + widest;
        for (let j = i + 1; j < n; j++) {
          const dx = xi - x[j]!;
          if (dx > wide || dx < -wide) continue;
          const dy = yi - y[j]!;
          const space = naming && named[i] && named[j] ? NAME_SPACE : SPACE;
          const px = halfW[i]! + halfW[j]! + space - Math.abs(dx);
          const py = halfH[i]! + halfH[j]! + space - Math.abs(dy);
          if (px <= 0 || py <= 0) continue;
          if (space > SPACE) close = true;
          if (px > space - SPACE + SLACK && py > space - SPACE + SLACK) stuck.add(i).add(j);
          const goX = px < py ? (Math.sign(dx) || 1) * px / 2 : 0;
          const goY = px < py ? 0 : (Math.sign(dy) || 1) * py / 2;
          fx[i]! += goX; fy[i]! += goY;
          fx[j]! -= goX; fy[j]! -= goY;
        }
      }
      for (let b = 1; b < n; b++) {
        if (loose[b]) continue;
        const a = parent[b]!;
        const ax = x[a]!;
        const ay = y[a]!;
        const dx = x[b]! - ax;
        const dy = y[b]! - ay;
        const len2 = dx * dx + dy * dy + 1e-12;
        const left = Math.min(ax, x[b]!) - FAR_ENOUGH;
        const right = Math.max(ax, x[b]!) + FAR_ENOUGH;
        const top = Math.min(ay, y[b]!) - FAR_ENOUGH;
        const bottom = Math.max(ay, y[b]!) + FAR_ENOUGH;
        for (let v = 0; v < n; v++) {
          const reach = reaches[v]!;
          const xv = x[v]!;
          if (xv + reach < left || xv - reach > right) continue;
          const yv = y[v]!;
          if (yv + reach < top || yv - reach > bottom || v === a || v === b) continue;
          const px = xv - ax;
          const py = yv - ay;
          const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
          const ox = px - t * dx;
          const oy = py - t * dy;
          const o2 = ox * ox + oy * oy;
          if (o2 > reach * reach) continue;
          const o = Math.sqrt(o2) + 1e-9;
          let keep = 0;
          if (t > 0 && t < 1) {
            keep = (halfW[v]! * Math.abs(ox) + halfH[v]! * Math.abs(oy)) / o + SPACE;
            if (o < keep - SLACK) stuck.add(v).add(b);
            if (o < keep) {
              const go = (keep - o) / o / 2;
              fx[v]! += ox * go; fy[v]! += oy * go;
              fx[a]! -= ox * go * (1 - t); fy[a]! -= oy * go * (1 - t);
              fx[b]! -= ox * go * t; fy[b]! -= oy * go * t;
            }
          }
          guard.add(v, b, Math.max(0, o - (yielding && !children[v]!.length && !named[v] ? 0 : keep)), ox / o, oy / o);
        }
      }
      if (!stuck.size && !close) return 0;
      for (let i = 0; i < n; i++) {
        // Leaves go along with their parent, or they would hold it back.
        if (i && !loose[i] && !children[i]!.length) { fx[i]! += fx[parent[i]!]!; fy[i]! += fy[parent[i]!]!; }
        const step = Math.min(1, CLEAR_STEP / (Math.hypot(fx[i]!, fy[i]!) + 1e-9));
        fx[i]! *= step;
        fy[i]! *= step;
      }
      guard.move(x, y, fx, fy);
    }
    if (stuck.size > HOPELESS * n) return stuck.size;
    // Rounds that free nobody only take time: another angle is the better chance.
    idle = stuck.size < least ? 0 : idle + 1;
    least = Math.min(least, stuck.size);
    if (hasty && (idle >= IDLE_ROUNDS || (round >= LATE_ROUND && stuck.size > LATE * n))) return stuck.size;
    let moved = false;
    for (const most of [1, TWIG]) {
      if (moved) break;
      for (const i of stuck) if (i && !loose[i] && size[i]! <= most) moved = rehang(i) || moved;
    }
    // Otherwise the leaves in the way have to give in; the next round finds them a place again.
    yielding = !moved;
    return ++round < ROUNDS ? null : stuck.size;
  };

  /** Moves a leaf or twig to the closest place around its parent where it is in nobody's way, if there is one. */
  function rehang(top: number): boolean {
    const a = parent[top]!;
    const twig = [top];
    for (const i of twig) twig.push(...children[i]!);
    const length = Math.hypot(x[top]! - x[a]!, y[top]! - y[a]!);
    const moves: Move[] = [];
    // Neighbouring places are mostly blocked by the same node, so the last one found is asked first.
    blocker = 0;
    for (const stretch of REHANG_LENGTHS) {
      for (let k = 0; k < REHANG_ANGLES; k++) {
        const mx = x[a]! + length * stretch * COS[k]! - x[top]!;
        const my = y[a]! + length * stretch * SIN[k]! - y[top]!;
        if (fits(twig, mx, my, SPACE - SLACK)) moves.push({ x: mx, y: my, xx: mx ** 2, yy: my ** 2 });
      }
    }
    if (!moves.length) return false;
    moves.sort((p, q) => p.xx + p.yy - q.xx - q.yy);
    const move = moves.find((m) => fits(twig, m.x, m.y, SPACE)) ?? moves[0]!;
    for (const i of twig) { x[i]! += move.x; y[i]! += move.y; }
    return true;
  }

  /** Whether the twig and the lines to it would be clear of everything after the move. */
  function fits(twig: readonly number[], mx: number, my: number, space: number): boolean {
    for (const i of twig) {
      const px = x[i]! + mx;
      const py = y[i]! + my;
      if (Math.abs(px) > box.w / 2 || Math.abs(py) > box.h / 2) return false;
      const a = parent[i]!;
      const along = i !== twig[0];
      const ax = along ? x[a]! + mx : x[a]!;
      const ay = along ? y[a]! + my : y[a]!;
      const wide = halfW[i]! + space;
      const high = halfH[i]! + space;
      if (blocks(blocker, i, a, along, twig, px, py, ax, ay, mx, my, space, wide, high)) return false;
      for (let v = 0; v < n; v++) {
        if (blocks(v, i, a, along, twig, px, py, ax, ay, mx, my, space, wide, high)) { blocker = v; return false; }
      }
    }
    return true;
  }

  /** Whether node `v` or the line to it is in the way of node `i` of the twig at px,py with its line from ax,ay. */
  function blocks(
    v: number, i: number, a: number, along: boolean, twig: readonly number[], px: number, py: number, ax: number, ay: number,
    mx: number, my: number, space: number, wide: number, high: number,
  ): boolean {
    if (v === i) return false;
    const xv = x[v]!;
    const yv = y[v]!;
    if (twig.length > 1 && twig.includes(v)) return !along && hits(ax, ay, px, py, xv + mx, yv + my, halfW[v]! + space, halfH[v]! + space);
    if (Math.abs(px - xv) < halfW[i]! + halfW[v]! + space && Math.abs(py - yv) < halfH[i]! + halfH[v]! + space) return true;
    if (v !== a && hits(ax, ay, px, py, xv, yv, halfW[v]! + space, halfH[v]! + space)) return true;
    const b = parent[v]!;
    if (b < 0 || loose[v]) return false;
    const xb = x[b]!;
    const yb = y[b]!;
    return hits(xb, yb, xv, yv, px, py, wide, high) || (v !== a && b !== a && crosses(ax, ay, px, py, xb, yb, xv, yv));
  }
}

interface Move extends Point { /** Squares of the two parts. */ xx: number; yy: number }

function countCrossings({ ids, parent, loose }: Tree, x: Float64Array, y: Float64Array): number {
  let count = 0;
  for (let i = 1; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = parent[i]!;
      const b = parent[j]!;
      if (loose[i] || loose[j] || a === b || a === j || b === i) continue;
      if (crosses(x[a]!, y[a]!, x[i]!, y[i]!, x[b]!, y[b]!, x[j]!, y[j]!)) count++;
    }
  }
  return count;
}

/** Whether the line from a to b runs through a box around c. */
function hits(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, halfW: number, halfH: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  // Apart along one of the three directions in which two such shapes can be apart.
  return !(Math.max(ax, bx) < cx - halfW || Math.min(ax, bx) > cx + halfW || Math.max(ay, by) < cy - halfH || Math.min(ay, by) > cy + halfH
    || Math.abs((cx - ax) * dy - (cy - ay) * dx) > halfW * Math.abs(dy) + halfH * Math.abs(dx));
}

function crosses(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px) > 0;
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
}

export interface LabelRequest extends Size {
  /** Node the label belongs to. Requests are in order of importance. */
  id: string;
}
/** An obstacle box around a node, centred on it. */
export type NodeSize = (id: string) => Size;

/** Distances between a node and its label that are tried, in px. */
const LABEL_GAPS = [3, 7, 12, 18, 26, 40, 60];
/** Further away than this, a name no longer seems to belong to its node. */
const NEARBY = 20;
/** A label must not cover another label or a labelled node, whatever else that costs. */
const FORBIDDEN = 1e5;
/** Next, it must not be closer to another labelled or large node than to its own. */
const MISLEADING = 2000;
/** Height from which a node counts as large, in px. */
export const RIVAL = 14;

/**
 * Centre of each label, beside its node, clear of other labels, of nodes, and of the edges of `view`,
 * and with as few `links` (pairs of ids) behind it as possible.
 * A label without a clear place, or that would seem to belong to another node, is left out.
 *
 * Every label takes the cheapest of about 250 places around its node, and moves again as the others move.
 * Covering another label costs more from round to round, so that they make way for each other.
 */
export function placeLabels(
  labels: readonly LabelRequest[], positions: ReadonlyMap<string, Point>, sizeOf: NodeSize, view: Size,
  links: readonly (readonly [string, string])[] = [], blocked: readonly Box[] = [],
): Map<string, Point> {
  const labelled = new Set(labels.map((l) => l.id));
  const obstacles = [...positions].map(([id, { x, y }]) => ({ id, x, y, ...sizeOf(id), labelled: labelled.has(id) }));
  const lines = links.flatMap(([a, b]) => (positions.has(a) && positions.has(b) ? [{ a, b, from: positions.get(a)!, to: positions.get(b)! }] : []));
  const known = labels.filter((l) => positions.has(l.id));
  const options = known.map((label) => spotsAround(label, positions.get(label.id)!, sizeOf(label.id), view)
    .map((spot) => ({ ...spot, cost: spot.cost + costOfCovering(spot, label.id, obstacles) + costOfLines(spot, label.id, lines) + (blocked.some((other) => overlapArea(spot, other) > 0) ? MISLEADING : 0) }))
    .sort((a, b) => a.cost - b.cost));

  const chosen: (Spot | undefined)[] = known.map(() => undefined);
  const left = new Set(known.keys());
  const isBad = (i: number) => costOf(chosen[i]!, i, chosen, FORBIDDEN) >= MISLEADING;
  negotiate(options, chosen, left);
  while (true) {
    negotiate(options, chosen, left);
    const bad = [...left].filter(isBad);
    if (!bad.length) break;
    // One less may be enough for the others.
    left.delete(bad.at(-1)!);
    chosen[bad.at(-1)!] = undefined;
  }
  return new Map([...left].map((i) => [known[i]!.id, { x: chosen[i]!.x, y: chosen[i]!.y }]));
}

/** Cost of a place for label `i`, given where the others are. */
function costOf(spot: Spot, i: number, chosen: readonly (Spot | undefined)[], price: number): number {
  let cost = spot.cost;
  chosen.forEach((other, j) => {
    if (other && j !== i) cost += clash(spot, other, 3, price);
  });
  return cost;
}

/** Lets the labels in `left` take turns moving to the cheapest place. `options` are sorted by cost. */
function negotiate(options: readonly Spot[][], chosen: (Spot | undefined)[], left: ReadonlySet<number>): void {
  for (let round = 0, changed = true, price = 30; round < 24 && (changed || price < FORBIDDEN); round++, price *= 2) {
    changed = false;
    for (const i of left) {
      let best = options[i]![0]!;
      let least = Infinity;
      for (const spot of options[i]!) {
        if (spot.cost >= least) break;
        const cost = costOf(spot, i, chosen, Math.min(price, FORBIDDEN));
        if (cost < least) [best, least] = [spot, cost];
      }
      if (best !== chosen[i]) changed = true;
      chosen[i] = best;
    }
  }
}

type Box = Point & Size;
interface Spot extends Box { cost: number }

function spotsAround({ width, height }: LabelRequest, node: Point, size: Size, view: Size): Spot[] {
  const spots: Spot[] = [];
  const add = (x: number, y: number, cost: number) => {
    // Near an edge the label slides along its node instead of leaving the view.
    const spot = { x: into(x, width + 2 * LABEL_INSET, view.width), y: into(y, height + 2 * LABEL_INSET, view.height), width, height, cost };
    const moved = Math.abs(spot.x - x) + Math.abs(spot.y - y);
    spot.cost += moved * 0.05 + (overlapArea(spot, { ...node, ...size }) > 0 ? 2 * FORBIDDEN : 0);
    spots.push(spot);
  };
  for (const gap of LABEL_GAPS) {
    const far = gap + gap ** 2 / 40 + (gap > NEARBY ? MISLEADING : 0);
    const dx = size.width / 2 + gap + width / 2;
    const dy = size.height / 2 + gap + height / 2;
    for (const side of [1, -1]) {
      for (const shift of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) add(node.x + (shift * width) / 2, node.y - side * dy, far + Math.abs(shift));
      for (const shift of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) add(node.x + side * dx, node.y + (shift * height) / 2, far + 0.5 + Math.abs(shift));
    }
  }
  return spots;
}

const into = (at: number, length: number, total: number) =>
  length >= total ? total / 2 : Math.min(total - length / 2, Math.max(length / 2, at));

function costOfCovering(spot: Spot, own: string, obstacles: readonly (Box & { id: string; labelled: boolean })[]): number {
  let cost = 0;
  const owner = obstacles.find((o) => o.id === own)!;
  const reach = distance(spot, owner) + 6;
  for (const other of obstacles) {
    if (other === owner || Math.abs(spot.x - other.x) > reach + (spot.width + other.width) / 2
      || Math.abs(spot.y - other.y) > reach + (spot.height + other.height) / 2) continue;
    if (other.labelled) cost += clash(spot, other, 2, FORBIDDEN);
    // A name must be closest to its own node, or it reads as the name of the other one.
    if ((other.labelled || other.height >= RIVAL) && distance(spot, other) < reach) cost += MISLEADING;
    const area = overlapArea(spot, other);
    if (area > 0) cost += 25 + area * 0.3;
    // Close to someone else's node it is unclear whose name this is, and that node's lines run here too.
    else cost += Math.max(0, reach - distance(spot, other)) * (other.labelled ? 1 : 0.35);
  }
  return cost;
}

function costOfLines(spot: Spot, own: string, lines: readonly { a: string; b: string; from: Point; to: Point }[]): number {
  let cost = 0;
  for (const { a, b, from, to } of lines) {
    if (hits(from.x, from.y, to.x, to.y, spot.x, spot.y, spot.width / 2, spot.height / 2)) cost += a === own || b === own ? 4 : 8;
  }
  return cost;
}

/** Cost of two boxes that must not touch (`price`) and should keep `margin` between them. */
function clash(a: Box, b: Box, margin: number, price: number): number {
  const area = overlapArea(a, b);
  if (area > 0) return price + (area * price) / 1e4;
  return distance(a, b) < margin ? 15 : 0;
}

function overlapArea(a: Box, b: Box): number {
  const w = (a.width + b.width) / 2 - Math.abs(a.x - b.x);
  const h = (a.height + b.height) / 2 - Math.abs(a.y - b.y);
  return w > 0 && h > 0 ? Math.min(w, a.width, b.width) * Math.min(h, a.height, b.height) : 0;
}

/** Free space between two boxes; 0 when they touch. */
function distance(a: Box, b: Box): number {
  return Math.hypot(
    Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2),
    Math.max(0, Math.abs(a.y - b.y) - (a.height + b.height) / 2),
  );
}
