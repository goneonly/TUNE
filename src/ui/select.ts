/**
 * Turns a result into a scene: ME and every song of the tree with its place and its part in the story (docs 6.2).
 * Pure: no DOM, no score calculation.
 */
import type { GenreId } from '../core/genres';
import { GENRE_CIRCLE } from '../core/groups';
import { ME, type Origin, type Result, type TreeNode } from '../core/types';
import { layoutSteps, layoutTree, type LayoutNode, type NodeBox, type Point, type Size } from './layout';

/** me = the user in the middle, rec = recommended and red, song = everything else. */
export type Role = 'me' | 'rec' | 'song';

export interface SceneNode {
  /** Song id or ME. */
  id: string;
  parent: string | null;
  role: Role;
  rank: number | null;
  /** Represents the sign-up taste. A song can be this and also recommended or listened to. */
  taste: boolean;
  heard: boolean;
  /** The latest listen; `heard` is true as well. */
  latest: boolean;
  /** 1 for the latest song that was listened to, 2 for the one before, up to RECENT; undefined for the others. */
  recent?: number;
  /** On the strongest path to a recommendation. */
  onPath: boolean;
  /** Weight and kind of the line to the parent. */
  weight: number;
  dashed: boolean;
  origin: Origin | null;
  depth: number;
  /** How close the song is to the taste, 0..1: its rank among the songs by the strength of its path from ME. Closer is larger. */
  closeness: number;
  /** Below 1 when the tree is crowded for the view: grey and marked songs are drawn that much smaller. */
  room: number;
  /** Centre of the node. */
  x: number;
  y: number;
}

export interface Scene {
  /** In reading order: every song is followed by the songs that hang from it. */
  nodes: SceneNode[];
  width: number;
  height: number;
}

/** So many of the songs listened to last get a name. */
export const RECENT = 5;

type Kind = 'me' | 'rec' | 'latest' | 'marked' | 'plain';
/**
 * Every node is a circle. Radius in px from the farthest song to the closest one; marked songs never go below `least`,
 * so their marks stay visible. ME has one size.
 */
const RADII: Record<Exclude<Kind, 'me'>, { far: number; near: number; least: number }> = {
  rec: { far: 9, near: 12, least: 9 },
  latest: { far: 8.5, near: 8.8, least: 8.5 },
  marked: { far: 2.5, near: 6.5, least: 4 },
  plain: { far: 2.5, near: 6.5, least: 2.5 },
};
const ME_SIZE = 64;
/** A phone or a low window has less room between the songs. */
const SMALL = 0.75;
const SMALL_ME_SIZE = 44;
/** Space per song (px) from which the songs have their full size, and the least share of it they are given. */
const ROOMY = 48;
const CROWDED = 0.7;
const isSmall = ({ width, height }: Size) => width * height < 450_000;

/** How far the taste outline lies outside a song that is filled because it is recommended or listened to; otherwise 0. */
export function outlineOf(node: Pick<SceneNode, 'taste' | 'heard'>, look: Role, view: Size): number {
  return node.taste && (look === 'rec' || node.heard) ? (isSmall(view) ? 2 : 3) : 0;
}

/**
 * Size of the circle with the outline (width = height). A red song that has not turned red yet looks like any other,
 * so the look counts and not the role. `minor` marks a plain grey song, which has no name.
 */
export function drawnSize(node: Pick<SceneNode, 'taste' | 'heard' | 'latest'> & { closeness?: number; room?: number }, look: Role, view: Size): Size & { minor: boolean } {
  const kind = look !== 'song' ? look : node.latest ? 'latest' : node.heard || node.taste ? 'marked' : 'plain';
  const small = isSmall(view);
  if (kind === 'me') {
    const d = small ? SMALL_ME_SIZE : ME_SIZE;
    return { width: d, height: d, minor: false };
  }
  const { far, near, least } = RADII[kind];
  const r = Math.max(least, far + (near - far) * Math.min(1, Math.max(0, node.closeness ?? 0.5))) * (small ? SMALL : 1) * (kind === 'rec' ? 1 : node.room ?? 1);
  const d = Math.round(2 * r * 2) / 2 + 2 * outlineOf(node, look, view);
  return { width: d, height: d, minor: kind === 'plain' };
}

/** Rank of every song by the strength of its path from ME (log scale), as 0 (weakest) .. 1 (strongest); ties share a rank. */
function closenessOf(tree: ReadonlyMap<string, TreeNode>): Map<string, number> {
  const songs = [...tree.values()].filter((n) => n.parent !== null).map((n) => ({ id: n.id, at: Math.log(Math.max(1e-12, n.strength)) }));
  songs.sort((a, b) => a.at - b.at);
  const result = new Map<string, number>();
  for (let i = 0; i < songs.length;) {
    let j = i;
    while (j + 1 < songs.length && songs[j + 1]!.at === songs[i]!.at) j++;
    for (let k = i; k <= j; k++) result.set(songs[k]!.id, songs.length > 1 ? (i + j) / 2 / (songs.length - 1) : 1);
    i = j + 1;
  }
  return result;
}

type Tree = ReadonlyMap<string, TreeNode>;

type SceneInput = [result: Result, history: readonly string[], view: Size, genres?: ReadonlyMap<string, GenreId>];

/** `genres`: the main genre of every song that has one (core/groups.ts); songs of one genre are laid out together as far as the tree allows. */
export function buildScene(...input: SceneInput): Scene {
  const [{ tree }, , view, genres] = input;
  const byId = songsOf(...input);
  const spots = arrange(arrangementOf(tree, view, byId, genres));
  return { nodes: readingOrder(tree, spots).map((id) => ({ ...byId.get(id)!, ...spots.get(id)! })), ...view };
}

/** So many steps of layoutSteps are done at once, which is enough for most graphs; then the page gets its turn after every PAUSE_MS. */
const STEPS_AT_ONCE = 8;
const PAUSE_MS = 10;
let ahead: { key: string; ready: Promise<void> } | null = null;

/**
 * Calculates the places for a scene ahead of buildScene. Null: buildScene has nothing long to do any more. Otherwise the rest is done in
 * short steps, so that the page does not stand still, and the promise resolves when buildScene can be called; it also does when another
 * scene was wanted meanwhile, which ends this calculation.
 */
export function prepareScene(...input: SceneInput): Promise<void> | null {
  const [{ tree }, , view, genres] = input;
  const wanted = arrangementOf(tree, view, songsOf(...input), genres);
  if (latest?.key === wanted.key) {
    ahead = null;
    return null;
  }
  if (ahead?.key === wanted.key) return ahead.ready;
  ahead = null;
  const steps = layoutSteps(wanted.nodes, ME, view, wanted.sizeOf);
  const goOn = (enough: () => boolean): boolean => {
    do {
      const step = steps.next();
      if (step.done) {
        latest = { key: wanted.key, spots: step.value };
        return true;
      }
    } while (!enough());
    return false;
  };
  let count = 0;
  if (goOn(() => ++count >= STEPS_AT_ONCE)) return null;
  const mine = { key: wanted.key, ready: Promise.resolve() };
  mine.ready = (async () => {
    for (;;) {
      await nextTurn();
      if (ahead !== mine) return;
      const until = performance.now() + PAUSE_MS;
      if (goOn(() => performance.now() >= until)) break;
    }
    ahead = null;
  })();
  ahead = mine;
  return mine.ready;
}

/** Lets the page do what is waiting: input, and drawing. A message, because timers rest for up to a second in a tab that is not seen. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel !== 'function') return void setTimeout(resolve, 0);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(null);
  });
}

/** ME and the songs of the tree with their part in the story, still without a place. */
function songsOf(...[result, history, view]: SceneInput): Map<string, SceneNode> {
  const { tree, recommendations } = result;
  const ranks = new Map(recommendations.map((r) => [r.id, r.rank]));
  const onPath = new Set(recommendations.flatMap((r) => pathTo(tree, r.id)));
  const listened = new Set(history);
  const recent = [...new Set([...history].reverse())].filter((id) => tree.has(id)).slice(0, RECENT);
  const taste = new Set(result.tasteSongs.map((s) => s.id));
  const closeness = closenessOf(tree);
  const room = Math.min(1, Math.max(CROWDED, Math.sqrt((view.width * view.height) / Math.max(1, tree.size)) / ROOMY));
  const nodes = [...tree.values()].map(({ id, parent, weight, tagOnlyLink, origin, depth }): SceneNode => ({
    id, parent, weight, origin, depth, dashed: tagOnlyLink, closeness: closeness.get(id) ?? 1, room, rank: ranks.get(id) ?? null, onPath: onPath.has(id),
    role: id === ME ? 'me' : ranks.has(id) ? 'rec' : 'song',
    taste: taste.has(id), heard: listened.has(id), latest: id === history.at(-1), recent: recent.indexOf(id) + 1 || undefined, x: 0, y: 0,
  }));
  return new Map(nodes.map((n) => [n.id, n]));
}

let latest: { key: string; spots: Map<string, Point> } | null = null;

interface Arrangement { key: string; nodes: LayoutNode[]; view: Size; sizeOf: (id: string) => NodeBox }

/** What the places depend on. */
function arrangementOf(tree: Tree, view: Size, songs: ReadonlyMap<string, SceneNode>, genres: ReadonlyMap<string, GenreId> = new Map()): Arrangement {
  const sizeOf = (id: string) => {
    const node = songs.get(id)!;
    return drawnSize(node, node.role, view);
  };
  // Branches go around ME by genre and then in a fixed order, so that a new listen moves the others as little as possible.
  // Stronger lines are drawn shorter.
  const kindOf = (id: string) => (genres.has(id) ? GENRE_CIRCLE.indexOf(genres.get(id)!) : undefined);
  const nodes = [...tree.values()].map(({ id, parent, weight }) => ({ id, parent, weight, kind: kindOf(id) })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const key = JSON.stringify([view, nodes.map((n) => [n.id, n.parent, n.weight, n.kind ?? -1, sizeOf(n.id).width, sizeOf(n.id).height])]);
  return { key, nodes, view, sizeOf };
}

/** Many changes concern neither the tree nor the sizes, so the last arrangement is kept. */
function arrange({ key, nodes, view, sizeOf }: Arrangement): Map<string, Point> {
  if (ahead?.key !== key) ahead = null;
  if (latest?.key !== key) latest = { key, spots: layoutTree(nodes, ME, view, sizeOf) };
  return latest.spots;
}

/** ME first, then branch by branch, clockwise around each song. */
function readingOrder(tree: Tree, spots: ReadonlyMap<string, Point>): string[] {
  const children = new Map<string, string[]>();
  for (const { id, parent } of tree.values()) if (parent !== null) children.set(parent, [...(children.get(parent) ?? []), id]);
  const angle = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x);
  const order: string[] = [];
  const todo: string[] = [ME];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    order.push(id);
    const here = spots.get(id)!;
    const parent = tree.get(id)!.parent;
    const start = parent === null ? -Math.PI / 2 : angle(here, spots.get(parent)!);
    const turn = (child: string) => (angle(here, spots.get(child)!) - start + 4 * Math.PI) % (2 * Math.PI);
    todo.push(...(children.get(id) ?? []).sort((a, b) => turn(b) - turn(a) || (a < b ? 1 : -1)));
  }
  return order;
}

export type Direction = 'up' | 'down' | 'left' | 'right' | 'first';

/**
 * Where an arrow key leads: up = parent, down = a child (towards a recommendation if there is one),
 * left and right = the sibling before and after, then the next songs of the same depth, first = ME.
 */
export function neighbour({ nodes }: Scene, id: string, direction: Direction): string | null {
  const from = nodes.find((n) => n.id === id);
  if (!from) return null;
  if (direction === 'first') return ME;
  if (direction === 'up') return from.parent;
  if (direction === 'down') {
    const children = nodes.filter((n) => n.parent === id);
    return children.sort((a, b) => Number(b.onPath) - Number(a.onPath) || b.weight - a.weight)[0]?.id ?? null;
  }
  // Reading order keeps siblings together.
  const level = nodes.filter((n) => n.depth === from.depth);
  return level[level.indexOf(from) + (direction === 'left' ? -1 : 1)]?.id ?? null;
}

/** From ME to `id` along the strongest connection, both included. */
export function pathTo(tree: ReadonlyMap<string, { parent: string | null }>, id: string): string[] {
  const path: string[] = [];
  for (let at: string | null = id; at !== null; at = tree.get(at)?.parent ?? null) path.unshift(at);
  return path;
}
