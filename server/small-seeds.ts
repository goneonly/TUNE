// The songs that stand for a small genre (src/core/small-genres.ts) when a pool is gathered: the starting songs of the pool (pool.ts, step 1).
import type { Bootstrap, BootstrapSong, StoredTags } from './db.ts';
import { SMALL_GENRES } from '../src/core/small-genres.ts';
import { MIN_RICH_LIST, SMALL_FILL } from './config.ts';
import { isPlaceholderArtist, isVariantSong } from './variants.ts';

/** The tag against the most used one of the same list: 0..1. A tag that only one person gave says less. */
export const shareOf = (tags: StoredTags['artist'], name: string) => {
  const count = tags.find((t) => t.tag === name)?.count ?? 0;
  return count >= 1 ? (count / Math.max(...tags.map((t) => t.count))) * (count >= 2 ? 1 : ONE_VOTE) : 0;
};
const ONE_VOTE = 0.6;
/** A song whose list is shipped can start a pool without a question to a service. */
const RICH_BONUS = 0.3;

/** How much a song belongs to a small genre, by its own tags and those of its main artist: 0..2. */
export const smallStrength = (tags: StoredTags, mainArtist: string | undefined, small: string) => shareOf(tags.recording, small)
  + shareOf(tags.artist.filter((t) => t.artist_mbid === undefined || t.artist_mbid === mainArtist), small);

/** One song per artist first, then the second ones, and so on; the order is kept otherwise. */
export function spreadArtists<T>(songs: readonly T[], artistOf: (song: T) => string): T[] {
  const seen = new Map<string, number>();
  return songs.map((song) => {
    const turn = seen.get(artistOf(song)) ?? 0;
    seen.set(artistOf(song), turn + 1);
    return { song, turn };
  }).sort((a, b) => a.turn - b.turn).map(({ song }) => song);
}

/**
 * The shipped songs of every small genre, best first. Only the shipped ones, in an order that no later answer of a service changes:
 * otherwise the same taste would start from other songs after every new song in the store, and the recommendations would jump.
 * A song with a shipped list goes a little ahead of one whose list has to be asked for.
 * Songs that were added later count only for the small genres they were added for: the others keep the songs they had, and with them their recommendations.
 */
export function smallSeedsOf({ songs, lists, filled = [] }: Pick<Bootstrap, 'songs' | 'lists' | 'filled'>): Record<string, string[]> {
  const rich = (song: BootstrapSong) => (lists[song.id]?.length ?? 0) >= MIN_RICH_LIST;
  /** Known to have no songs beside it, or hardly any: it would start nothing. */
  const poor = (song: BootstrapSong) => lists[song.id] !== undefined && !rich(song);
  const usable = songs.filter((song) => !poor(song) && !isVariantSong(song) && !isPlaceholderArtist(song.artists[0]?.name ?? ''));
  return Object.fromEntries(SMALL_GENRES.map(({ id: small }) => {
    const ranked = usable.filter((song) => !song.later || filled.includes(small)).map((song) => ({ song, strength: smallStrength(song.tags, song.artists[0]!.id, small) })).filter(({ strength }) => strength > 0)
      .map(({ song, strength }) => ({ song, value: strength + (rich(song) ? RICH_BONUS : 0) }))
      .sort((a, b) => b.value - a.value || (a.song.id < b.song.id ? -1 : 1)).map(({ song }) => song);
    return [small, spreadArtists(ranked, (song) => song.artists[0]!.id).slice(0, SMALL_FILL).map((song) => song.id)];
  }));
}
