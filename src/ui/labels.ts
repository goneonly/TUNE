/** Names beside the songs: what they say, how big they are and where they fit. */
import type { SongBrief } from '../api/types';
import { setAttrs, svg } from './dom';
import { placeLabels, RIVAL, type Point, type Size } from './layout';
import type { SceneNode } from './select';
import { FONT_FAMILY, measureWith, wrapText, type Measure } from './text';

interface Line { text: string; style: 'title' | 'artist' | 'minor'; height: number }
export interface LabelText extends Size { lines: Line[] }

const FONTS: Record<Line['style'], Measure> = {
  title: measureWith(`600 13px ${FONT_FAMILY}`),
  artist: measureWith(`12px ${FONT_FAMILY}`),
  minor: measureWith(`11px ${FONT_FAMILY}`),
};

/** The names to know first: of the latest listen and of the recommendations. */
export const isMajor = (node: SceneNode) => node.role === 'rec' || node.latest;

/** Major songs get title and artist, others only a small title. */
export function labelText(node: SceneNode, { title, artist }: SongBrief, maxWidth: number): LabelText {
  const lines: Line[] = [];
  const add = (text: string, style: Line['style'], height: number) =>
    lines.push({ text: wrapText(text, maxWidth, 1, FONTS[style]).lines[0]!, style, height });
  if (isMajor(node)) {
    add(title, 'title', 16);
    add(artist, 'artist', 14);
  } else add(title, 'minor', 14);
  return {
    lines,
    width: Math.ceil(Math.max(...lines.map((l) => FONTS[l.style](l.text)))),
    height: lines.reduce((sum, l) => sum + l.height, 0),
  };
}

/** Fills a label. `offset` is where its centre lies, seen from the node: the text leans towards the node. */
export function drawLabel(el: SVGGElement, label: LabelText, offset: Point): void {
  const side = Math.abs(offset.x) < label.width / 2 ? 0 : Math.sign(offset.x);
  let y = -label.height / 2;
  el.replaceChildren(...label.lines.map(({ text, style, height }) => {
    const line = svg('text', { class: style, x: (-side * label.width) / 2, y: y + height - 3.5 });
    y += height;
    line.textContent = text;
    return line;
  }));
  setAttrs(el, { 'text-anchor': side > 0 ? 'start' : side < 0 ? 'end' : 'middle' });
}

export interface Spot extends Point, Size {
  node: SceneNode;
  /** Undefined: this song shows no name at the moment. Where only a shorter one fits, arrangeLabels puts that here. */
  label?: LabelText;
  /** Shorter forms of the name, longest first, for when the whole one has no room. */
  shorter?: readonly LabelText[];
}

/**
 * Offsets of the labels from their nodes. A song goes without its name where that could only stand closer to another song
 * (the panel lists the recommendations too), and names of minor songs must cover nothing. `blocked`: where something else covers the graph.
 */
export function arrangeLabels(spots: readonly Spot[], view: Size, blocked: readonly (Point & Size)[] = []): Map<string, Point> {
  const offsets = new Map<string, Point>();
  const places = new Map<string, Point>(spots.map((s) => [s.node.id, s]));
  const sizes = new Map<string, Size>(spots.map((s) => [s.node.id, s]));
  const taken: Box[] = spots.map(box);
  const links = spots.flatMap(({ node }) => (node.parent === null ? [] : [[node.parent, node.id] as const]));
  const importance = ({ node }: Spot) => (node.latest ? 0 : node.rank ?? (node.recent ? 5 + node.recent / 10 : node.taste ? 6 : node.onPath ? 7 : node.heard ? 8 : 9));
  const wanted = spots.filter((s) => s.label).sort((a, b) => importance(a) - importance(b));

  const place = (turn: readonly Spot[], major: boolean): void => {
    const found = placeLabels(
      turn.map((s) => ({ id: s.node.id, width: s.label!.width, height: s.label!.height })), places, (id) => sizes.get(id)!, view, links, blocked);
    for (const spot of turn) {
      const at = found.get(spot.node.id);
      if (!at) continue;
      const size = { width: spot.label!.width, height: spot.label!.height };
      const mine = box({ ...at, ...size });
      if (!major && (outside(mine, view) || taken.some((other) => overlap(mine, other)))) continue;
      taken.push(mine);
      offsets.set(spot.node.id, { x: at.x - spot.x, y: at.y - spot.y });
      // The minor names have to go around this one.
      places.set(`label:${spot.node.id}`, at);
      sizes.set(`label:${spot.node.id}`, size);
    }
  };
  const majors = wanted.filter((s) => isMajor(s.node));
  place(majors, true);
  // A recommendation without a name is worse than one with a cut name. One at a time, around the names that are there.
  const again = (spot: Spot): void => {
    const whole = spot.label!;
    for (const label of [whole, ...(spot.shorter ?? [])]) {
      if (offsets.has(spot.node.id)) return;
      if (label !== whole && label.width >= spot.label!.width) continue;
      spot.label = label;
      place([spot], true);
    }
    if (!offsets.has(spot.node.id)) spot.label = whole;
  };
  majors.forEach(again);
  // The room kept around a small song without a name makes it look like a rival for the name; it is none for a bold one.
  for (const { node, label, width, height } of spots) {
    if (node.role === 'song' && !node.latest && !label && height >= RIVAL) sizes.set(node.id, { width: Math.min(width, RIVAL - 0.1), height: RIVAL - 0.1 });
  }
  majors.forEach(again);
  for (const { node, width, height } of spots) sizes.set(node.id, { width, height });
  place(wanted.filter((s) => !isMajor(s.node) && s.node.recent), false);
  // The songs listened to lately come before the other minor ones, with a cut name if need be: they lead to 기록에서 빼기.
  for (const spot of wanted.filter((s) => !isMajor(s.node) && s.node.recent)) {
    const whole = spot.label!;
    for (const label of spot.shorter ?? []) {
      if (offsets.has(spot.node.id)) break;
      if (label.width >= spot.label!.width) continue;
      spot.label = label;
      place([spot], false);
    }
    if (!offsets.has(spot.node.id)) spot.label = whole;
  }
  place(wanted.filter((s) => !isMajor(s.node) && !s.node.recent), false);
  return offsets;
}

/** `room`: this much further out; below 0 further in. */
export const isIn = (b: Box | null, x: number, y: number, room = 0): boolean =>
  b !== null && x >= b.left - room && x <= b.right + room && y >= b.top - room && y <= b.bottom + room;

/** The letters of a name keep about this far from the edge of its box, in px. */
const LETTERS = 3;

/**
 * The song whose name is at a place on the screen. A name wins over the songs it covers; a song whose middle the letters leave free is
 * seen beside them, and there it is pressed itself.
 */
export function named<T extends Point & { half: number; name: Box | null }>(all: readonly T[], x: number, y: number): T | null {
  const one = all.find((each) => isIn(each.name, x, y));
  if (!one) return null;
  const isFree = (each: T) => each !== one && Math.hypot(x - each.x, y - each.y) <= each.half + 1 && !isIn(one.name, each.x, each.y, -LETTERS);
  return all.some(isFree) ? null : one;
}

interface Box { left: number; right: number; top: number; bottom: number }
const box = ({ x, y, width, height }: Point & Size): Box =>
  ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const outside = (a: Box, view: Size) => a.left < 0 || a.top < 0 || a.right > view.width || a.bottom > view.height;
