// Genre areas behind the graph: the main genre of every drawn song, and the clusters of one genre (backlog 5). No DOM here.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import { vectorsOf } from './shares.ts';
import type { TagVector } from './tags.ts';
import { genresOf } from './taste.ts';
import type { Song } from './types.ts';

/** A cluster needs at least this many songs. */
export const MIN_GROUP = 3;
/** link = LINK_FACTOR * the average spacing of the songs, clamped to LINK_MIN..LINK_MAX px. */
export const LINK_FACTOR = 1.4;
export const LINK_MIN = 40;
export const LINK_MAX = 110;
/** Each song's circle reaches this far beyond half the link, so neighbours always overlap. */
export const AREA_PAD = 8;

/**
 * The genres in a circle, those that are often linked next to each other (counted on the lines of 19 real song pools).
 * The graph lays its branches around ME in this order (ui/layout.ts), so that songs of one genre come to lie together.
 * Fixed, so that a new listen does not turn the whole graph around.
 */
export const GENRE_CIRCLE: readonly GenreId[] = [
  'alternative', 'rock', 'ballad', 'country', 'metal', 'reggae', 'blues', 'jazz', 'rnb', 'hiphop', 'electronic', 'kpop', 'jpop', 'pop',
];

export interface GroupPoint { id: string; x: number; y: number; genre: GenreId | null }
export interface GroupCircle { x: number; y: number; r: number }
export interface GenreGroup {
  genre: GenreId;
  /** Ascending. */
  ids: string[];
  /** One per id, in the order of ids. */
  circles: GroupCircle[];
  /** The top of the area: the circle of the song with the smallest y (then smallest x), at y - r. */
  top: { x: number; y: number };
}

const cache = new WeakMap<ReadonlyMap<string, Song>, Map<string, GenreId>>();

/** Song id -> its best genre (genresOf(vector)[0]); songs without a genre are left out. Cached per songs map when vectors is not given. */
export function mainGenres(songs: ReadonlyMap<string, Song>, vectors?: ReadonlyMap<string, TagVector>): Map<string, GenreId> {
  if (!vectors) {
    const hit = cache.get(songs);
    if (hit) return hit;
  }
  const vs = vectors ?? vectorsOf(songs);
  const genres = new Map<string, GenreId>();
  for (const id of songs.keys()) {
    const best = genresOf(vs.get(id) ?? new Map())[0];
    if (best !== undefined) genres.set(id, best);
  }
  if (!vectors) cache.set(songs, genres);
  return genres;
}

export function linkDistance(view: { width: number; height: number }, count: number): number {
  return Math.min(LINK_MAX, Math.max(LINK_MIN, LINK_FACTOR * Math.sqrt((view.width * view.height) / Math.max(1, count))));
}

export function genreGroups(
  points: readonly GroupPoint[],
  view: { width: number; height: number },
  link = linkDistance(view, points.length),
): GenreGroup[] {
  const r = link / 2 + AREA_PAD;
  const found: GenreGroup[] = [];
  for (const { id: genre } of GENRES) {
    const members = points.filter((p) => p.genre === genre).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const parent = members.map((_, i) => i);
    const root = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
      return i;
    };
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        if (Math.hypot(members[i]!.x - members[j]!.x, members[i]!.y - members[j]!.y) <= link) parent[root(i)] = root(j);
      }
    }
    const clusters = new Map<number, GroupPoint[]>();
    members.forEach((p, i) => {
      const key = root(i);
      clusters.set(key, [...(clusters.get(key) ?? []), p]);
    });
    for (const cluster of clusters.values()) {
      if (cluster.length < MIN_GROUP) continue;
      const circles = cluster.map((p) => ({ x: p.x, y: p.y, r }));
      const highest = circles.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
      found.push({ genre, ids: cluster.map((p) => p.id), circles, top: { x: highest.x, y: highest.y - r } });
    }
  }
  const at = (g: GenreGroup) => GENRES.findIndex((x) => x.id === g.genre);
  return found.sort((a, b) => b.ids.length - a.ids.length || at(a) - at(b) || (a.ids[0]! < b.ids[0]! ? -1 : 1));
}
