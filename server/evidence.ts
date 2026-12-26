// Evidence for songs without co-listen data (design: Korean non-idol songs): the album's tags, the artists who
// played on a song, the order of similar artists for a bridge, and the artist relations a pool sends.
import { GENRES, RELATION_KINDS, RELATION_WEIGHT } from '../src/core/index.ts';
import type { GenreId, Relation, RelationKind } from '../src/core/index.ts';
import { ID_PATTERN } from '../src/api/types.ts';
import { BRIDGE_ARTIST_CANDIDATES, GENRE_MATCH_BONUS, MAX_PERFORMERS, RELATIONS_PER_SONG, THIN_TAGS } from './config.ts';
import { genresFromTags } from './db.ts';
import type { RawTag, StoredTags } from './db.ts';

/** Relations of ④ recording.rels that mean someone sang or played on the recording. */
export const PERFORMER_TYPES: readonly string[] = ['vocal', 'instrument', 'performer'];

const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

/** The artists of ④ recording.rels who sang or played on the recording, credited ones left out, in order, once each. */
export function pickPerformers(rels: unknown, credited: ReadonlySet<string>): string[] {
  if (!Array.isArray(rels)) return [];
  const found: string[] = [];
  for (const rel of rels as unknown[]) {
    if (found.length >= MAX_PERFORMERS) break;
    if (typeof rel !== 'object' || rel === null) continue;
    const { artist_mbid: id, type } = rel as { artist_mbid?: unknown; type?: unknown };
    if (!isId(id) || typeof type !== 'string' || !PERFORMER_TYPES.includes(type)) continue;
    if (credited.has(id) || found.includes(id)) continue;
    found.push(id);
  }
  return found;
}

/** The stored performers (JSON string[]); anything that is not a list of ids is nothing. */
export function parsePerformers(json: string | null): string[] {
  if (json === null) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as unknown[]).filter(isId) : [];
  } catch { return []; }
}

/** The stored genres of an artist (JSON GenreId[]); only known genre ids. */
export function parseGenreList(json: string | null): GenreId[] {
  if (json === null) return [];
  try {
    const value: unknown = JSON.parse(json);
    const known = new Set<string>(GENRES.map(({ id }) => id));
    return Array.isArray(value) ? (value as unknown[]).filter((id): id is GenreId => typeof id === 'string' && known.has(id)) : [];
  } catch { return []; }
}

/** The tags of a song for the graph: with fewer than THIN_TAGS of its own it also takes the tags of its album. */
export function withAlbumTags(tags: StoredTags): RawTag[] {
  const album = tags.release_group ?? [];
  if (tags.recording.length >= THIN_TAGS || album.length === 0) return tags.recording;
  const merged = new Map<string, RawTag>();
  for (const { tag, count, genre_mbid } of tags.recording) merged.set(tag, { tag, count, ...(genre_mbid ? { genre_mbid } : {}) });
  for (const { tag, count, genre_mbid } of album) {
    const known = merged.get(tag);
    if (!known) merged.set(tag, { tag, count, ...(genre_mbid ? { genre_mbid } : {}) });
    else merged.set(tag, { tag, count: Math.max(known.count, count), ...((known.genre_mbid ?? genre_mbid) ? { genre_mbid: (known.genre_mbid ?? genre_mbid)! } : {}) });
  }
  return [...merged.values()];
}

/** The genres a bridge looks for: the artist's own, else those of the song's, album's and artist's tags. */
export function startGenres(artistGenres: readonly GenreId[], tags: StoredTags | null): GenreId[] {
  if (artistGenres.length > 0) return [...artistGenres];
  if (tags === null) return [];
  return genresFromTags([...tags.recording, ...(tags.release_group ?? []), ...tags.artist]);
}

export function orderSimilarArtists(
  rows: readonly { id: string; score: number }[], genresOfArtist: (id: string) => readonly GenreId[],
  wanted: readonly GenreId[], hasSongs: (id: string) => boolean, count: number,
): string[] {
  const top = Math.max(0, ...rows.map((row) => row.score));
  if (top <= 0) return [];
  const ranked = rows.filter((row) => row.score > 0).map((row) => {
    const match = wanted.length > 0 && genresOfArtist(row.id).some((genre) => wanted.includes(genre));
    return { id: row.id, rank: (row.score / top) * (match ? 1 + GENRE_MATCH_BONUS : 1) };
  }).sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, BRIDGE_ARTIST_CANDIDATES);
  // Among the best few, artists whose songs are stored come first: no wait for MusicBrainz.
  return [...ranked.filter((row) => hasSongs(row.id)), ...ranked.filter((row) => !hasSongs(row.id))].slice(0, count).map((row) => row.id);
}

export interface RelationInput {
  /** The songs of the pool, in pool order. */
  ids: readonly string[];
  /** Credited artists per song, the main artist first. */
  credits: ReadonlyMap<string, readonly { id: string }[]>;
  /** Artists who sang or played on each song (not credited). */
  performers: ReadonlyMap<string, readonly string[]>;
  /** Stored similar artists (③) per artist, with scores. */
  similar: ReadonlyMap<string, readonly { id: string; score: number }[]>;
  /** Songs that have a co-listen line in the pool: a pair of two such songs gets no relation. */
  connected: ReadonlySet<string>;
}

export function buildRelations({ ids, credits, performers, similar, connected }: RelationInput): Relation[] {
  const order = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  const best = new Map<string, { relation: Relation; value: number }>();
  const consider = (a: string, b: string, kind: RelationKind, strength: number) => {
    if (a === b || !(strength > 0) || (connected.has(a) && connected.has(b))) return;
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = `${source} ${target}`;
    const capped = Math.min(1, strength);
    const value = RELATION_WEIGHT[kind] * capped;
    const known = best.get(key);
    if (known && (known.value > value || (known.value === value && RELATION_KINDS.indexOf(known.relation.kind) <= RELATION_KINDS.indexOf(kind)))) return;
    best.set(key, { relation: { source, target, kind, strength: capped }, value });
  };
  const byArtist = new Map<string, string[]>(); // every credited artist -> its songs
  const byMain = new Map<string, string[]>();   // main artist -> its songs
  for (const id of ids) {
    const list = credits.get(id) ?? [];
    for (const { id: artist } of list) byArtist.set(artist, [...(byArtist.get(artist) ?? []), id]);
    if (list[0]) byMain.set(list[0].id, [...(byMain.get(list[0].id) ?? []), id]);
  }
  for (const songs of byArtist.values()) {
    for (let i = 0; i < songs.length; i++) for (let j = i + 1; j < songs.length; j++) consider(songs[i]!, songs[j]!, 'artist', 1);
  }
  for (const a of ids) for (const artist of performers.get(a) ?? []) for (const b of byArtist.get(artist) ?? []) consider(a, b, 'member', 1);
  for (const a of ids) {
    const main = credits.get(a)?.[0]?.id;
    const rows = main ? (similar.get(main) ?? []) : [];
    const top = Math.max(0, ...rows.map((row) => row.score));
    if (top <= 0) continue;
    for (const { id: other, score } of rows) {
      if (other === main || !(score > 0)) continue;
      for (const b of byMain.get(other) ?? []) consider(a, b, 'similar', score / top);
    }
  }
  // Each song keeps its RELATIONS_PER_SONG strongest; a pair stays when one of its two songs keeps it.
  const partners = new Map<string, { other: string; value: number; key: string }[]>();
  for (const [key, { relation, value }] of best) {
    partners.set(relation.source, [...(partners.get(relation.source) ?? []), { other: relation.target, value, key }]);
    partners.set(relation.target, [...(partners.get(relation.target) ?? []), { other: relation.source, value, key }]);
  }
  const kept = new Set<string>();
  for (const list of partners.values()) {
    list.sort((x, y) => y.value - x.value || order(x.other, y.other));
    for (const { key } of list.slice(0, RELATIONS_PER_SONG)) kept.add(key);
  }
  return [...kept].map((key) => best.get(key)!.relation).sort((x, y) => order(x.source, y.source) || order(x.target, y.target));
}
