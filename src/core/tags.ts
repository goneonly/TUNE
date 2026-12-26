// Tag vectors, docs 4.3.
import type { Song } from './types.ts';

/** Tag name -> value. A song without usable tags has an empty vector. */
export type TagVector = ReadonlyMap<string, number>;

/** (1 + ln count) * ln(1 + N / df): common tags weigh less. */
export function vectorizeTags(songs: readonly Pick<Song, 'id' | 'tags'>[]): Map<string, TagVector> {
  const songsWithTag = new Map<string, Set<string>>();
  for (const song of songs) {
    for (const tag of song.tags) {
      if (!songsWithTag.has(tag.name)) songsWithTag.set(tag.name, new Set());
      songsWithTag.get(tag.name)!.add(song.id);
    }
  }

  const vectors = new Map<string, TagVector>();
  for (const song of songs) {
    const vector = new Map<string, number>();
    for (const tag of song.tags) {
      if (!(tag.count >= 1)) continue; // ln(count) is only meaningful from 1 up
      const df = songsWithTag.get(tag.name)!.size;
      vector.set(tag.name, (1 + Math.log(tag.count)) * Math.log(1 + songs.length / df));
    }
    vectors.set(song.id, vector);
  }
  return vectors;
}

export function norm(v: TagVector): number {
  let sum = 0;
  for (const x of v.values()) sum += x * x;
  return Math.sqrt(sum);
}

/** Cosine similarity, 0 when either side is empty. Tag values are never negative, so it stays in 0..1. */
export function cosine(a: TagVector, b: TagVector): number {
  const length = norm(a) * norm(b);
  if (length === 0) return 0;
  let dot = 0;
  for (const [name, x] of a) dot += x * (b.get(name) ?? 0);
  return Math.min(1, dot / length);
}
