// Candidates found by the learned vectors (docs/impl/dl/candidates.md): they take the last places of a pool; the present formula still picks the five.
import type { CoListen, Dataset } from '../../src/core/index.ts';
import { listenInfluence } from '../../src/core/recommend.ts';
import { DEFAULT_SETTINGS } from '../../src/core/index.ts';
import { chooseTags, plain, plainTitle } from '../../scripts/select.mjs';
import { HISTORY_SEEDS, PER_ARTIST, POOL_SIZE } from '../../server/config.ts';
import { isPlaceholderArtist, isVariantSong } from '../../server/variants.ts';
import type { Vectors } from './data.ts';
import { profileOf } from './methods.ts';
import type { SongBook } from './pools.ts';

/** average: near the average of the listens. nearest: near one of the latest songs. sum: near many of them, the later ones counting more. */
export type Way = 'average' | 'nearest' | 'sum';
export interface Choice { places: number; way: Way; popular: number }

/** What does not depend on the person, worked out once. */
export interface Shelf { artist: string[]; key: string[]; fit: boolean[]; fame: Float32Array }

export function shelfOf(book: SongBook): Shelf {
  const most = Math.log1p(book.songs.reduce((top, song) => Math.max(top, song.listens), 1));
  const artist = book.songs.map((song) => plain(song.artists[0]?.name ?? song.artist));
  return {
    artist,
    key: book.songs.map((song, row) => `${plainTitle(song.title)}\u0000${artist[row]}`),
    // Without an artist entry a song never gets into a pool (server/pool.ts, step 6).
    fit: book.songs.map((song) => song.title !== '' && song.artists.length > 0 && !isVariantSong(song) && !isPlaceholderArtist(song.artists[0]!.name)),
    fame: Float32Array.from(book.songs, (song) => Math.log1p(song.listens) / most),
  };
}

/** How near every song is to the listens, 0..1; 0 for songs that were not learned. */
export function nearness(vectors: Vectors, book: SongBook, history: readonly string[], way: Way): Float32Array {
  const { info: { dim }, values } = vectors;
  const near = new Float32Array(book.songs.length);
  const wants: { of: ArrayLike<number>; from: number; weight: number }[] = [];
  if (way === 'average') wants.push({ of: profileOf(vectors, book, history), from: 0, weight: 1 });
  else {
    const influence = listenInfluence(history, DEFAULT_SETTINGS.d);
    const latest = [...new Set([...history].reverse())].slice(0, HISTORY_SEEDS).filter((id) => book.index.has(id));
    const total = latest.reduce((sum, id) => sum + influence.get(id)!, 0);
    for (const id of latest) wants.push({ of: values, from: book.index.get(id)! * dim, weight: influence.get(id)! / total });
  }
  for (const { of, from, weight } of wants) {
    for (let row = 0; row < near.length; row++) {
      let dot = 0;
      for (let k = 0; k < dim; k++) dot += of[from + k]! * values[row * dim + k]!;
      if (dot <= 0) continue;
      near[row] = way === 'sum' ? near[row]! + weight * dot : Math.max(near[row]!, dot);
    }
  }
  return near;
}

/** The rows that would join, best first, at most `most`. The limits of the pool hold. */
export function joining(
  dataset: Dataset, history: readonly string[], removed: readonly string[], near: Float32Array, popular: number, most: number, book: SongBook, shelf: Shelf,
): number[] {
  const rows = dataset.nodes.map((song) => book.index.get(song.id)!);
  const closed = new Set([...rows, ...[...history, ...removed].map((id) => book.index.get(id)!)]);
  const keys = new Set(rows.map((row) => shelf.key[row]!));
  const perArtist = new Map<string, number>();
  const count = (row: number) => perArtist.set(shelf.artist[row]!, (perArtist.get(shelf.artist[row]!) ?? 0) + 1);
  rows.forEach(count);
  const order: { row: number; value: number }[] = [];
  near.forEach((value, row) => { if (value > 0 && shelf.fit[row] && !closed.has(row)) order.push({ row, value: value + popular * shelf.fame[row]! }); });
  order.sort((a, b) => b.value - a.value || a.row - b.row);
  const added: number[] = [];
  for (const { row } of order) {
    if (added.length >= most) break;
    if (keys.has(shelf.key[row]!) || (perArtist.get(shelf.artist[row]!) ?? 0) >= PER_ARTIST) continue;
    keys.add(shelf.key[row]!);
    count(row);
    added.push(row);
  }
  return added;
}

/** Positions of the pool's songs that stay when `added` songs come: the last ones that were not heard go. */
export function staying(dataset: Dataset, history: readonly string[], added: number): number[] {
  const heard = new Set(history);
  const stay = dataset.nodes.map((_, i) => i);
  let over = stay.length + added - POOL_SIZE;
  for (let i = stay.length - 1; i >= 0 && over > 0; i--) if (!heard.has(dataset.nodes[i]!.id)) { stay.splice(i, 1); over--; }
  return stay;
}

/** The data set with the new songs in it. `linesOf`: the stored co-listen lists. The learned value counts only between a new and a heard song. */
export function widerDataset(
  dataset: Dataset, history: readonly string[], added: readonly number[], share: number, vectors: Vectors, book: SongBook,
  linesOf: (ids: readonly string[]) => ReadonlyMap<string, readonly { id: string; score: number }[]>,
): Dataset {
  if (added.length === 0) return dataset;
  const kept = staying(dataset, history, added.length).map((i) => dataset.nodes[i]!);
  const fresh = added.map((row) => book.songs[row]!);
  const ids = [...kept, ...fresh].map((song) => song.id);
  const inside = new Set(ids);
  const isNew = new Set(fresh.map((song) => song.id));
  // The same choice of tags as in server/pool.ts, over the songs that are now in the pool.
  const tags = chooseTags(new Map(ids.map((id) => {
    const song = book.songs[book.index.get(id)!]!;
    return [id, { tag: { recording: song.tags.map(({ name, count }) => ({ tag: name, count })), artist: [] }, artist: { artists: [{ artist_mbid: song.artists[0]?.id ?? song.artist }] } }];
  })) as never) as Map<string, { name: string; count: number }[]>;

  const lines = new Map<string, CoListen>();
  const put = (a: string, b: string, score: number) => {
    const [source, target] = a < b ? [a, b] : [b, a];
    const known = lines.get(`${source} ${target}`);
    if (!known || score > known.score) lines.set(`${source} ${target}`, { source, target, score });
  };
  for (const { source, target, score } of dataset.edges) if (inside.has(source) && inside.has(target)) put(source, target, score);
  for (const [a, list] of linesOf(ids)) for (const { id: b, score } of list) if (a !== b && inside.has(b) && (isNew.has(a) || isNew.has(b))) put(a, b, score);
  const edges = [...lines.values()].sort((x, y) => (x.source + x.target < y.source + y.target ? -1 : 1));
  const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));

  const { info: { dim }, values } = vectors;
  const heard = [...new Set(history)].filter((id) => inside.has(id));
  const pairs: CoListen[] = [];
  for (const row of added) {
    for (const id of heard) {
      const other = book.index.get(id)!;
      let dot = 0;
      for (let k = 0; k < dim; k++) dot += values[row * dim + k]! * values[other * dim + k]!;
      if (dot > 0) pairs.push({ source: book.songs[row]!.id, target: id, score: Math.min(1, dot) });
    }
  }
  return {
    ...dataset,
    nodes: [
      ...kept.map((song) => ({ ...song, tags: tags.get(song.id)!, tagOnly: !connected.has(song.id) })),
      ...fresh.map(({ id, title, artist, region, releaseDate, artists }) => ({ id, title, artist, region, releaseDate, artists, tags: tags.get(id)!, tagOnly: !connected.has(id) })),
    ],
    edges,
    relations: (dataset.relations ?? []).filter(({ source, target }) => inside.has(source) && inside.has(target)),
    listenCounts: Object.fromEntries(ids.map((id) => [id, Math.max(1, book.songs[book.index.get(id)!]!.listens)])),
    ...(share > 0 ? { learned: { pairs, share } } : {}),
  };
}
