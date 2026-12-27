// What a search is for: a song, an artist, or a song together with its artist. No DOM and no network here.

/** What speaks for each reading of a query: the listens (at least 1) of the best match, 0 when there is none. */
export interface Evidence {
  /** The title and the artist are both in the query, in any order. */
  both: number;
  /** A song is named exactly what was typed. */
  song: number;
  /** An artist is named exactly what was typed: its most listened song. */
  artist: number;
  /** A title, or the name of an artist, begins with what was typed. */
  songStart: number;
  artistStart: number;
}
export type Intent = 'song' | 'artist' | 'both' | 'unsure';

export const NO_EVIDENCE: Readonly<Evidence> = { both: 0, song: 0, artist: 0, songStart: 0, artistStart: 0 };
export const EVIDENCE_KEYS = Object.keys(NO_EVIDENCE) as (keyof Evidence)[];

/** The answers of a search come one after the other and each knows a part: the best of every kind counts. */
export function mergeEvidence(list: readonly (Evidence | undefined)[]): Evidence | null {
  const known = list.filter((e): e is Evidence => e !== undefined);
  if (known.length === 0) return null;
  return Object.fromEntries(EVIDENCE_KEYS.map((key) => [key, Math.max(...known.map((e) => e[key]))])) as unknown as Evidence;
}

/** The reading, and whether the songs or the artists stand first. 'unsure' shows both, the better known one first. */
export function readIntent(e: Evidence | null): { intent: Intent; first: 'songs' | 'artists' } {
  if (!e) return { intent: 'unsure', first: 'artists' };
  if (e.both > 0) return { intent: 'both', first: 'songs' };
  if (e.song > 0 && e.artist > 0) return { intent: 'unsure', first: e.song > e.artist ? 'songs' : 'artists' };
  if (e.song > 0) return { intent: 'song', first: 'songs' };
  if (e.artist > 0) return { intent: 'artist', first: 'artists' };
  return { intent: 'unsure', first: e.songStart > e.artistStart ? 'songs' : 'artists' };
}
