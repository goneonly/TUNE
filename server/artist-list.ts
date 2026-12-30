// The artists offered at sign-up when small genres are chosen (src/core/small-genres.ts): those that fit them first, then the usual order (search.ts).
import type { ArtistBrief, ArtistsResponse } from '../src/api/types.ts';
import { GENRES } from '../src/core/index.ts';
import type { GenreId, SmallGenreId, Taste } from '../src/core/index.ts';
import { SMALL_CLEAR, SMALL_GENRES } from '../src/core/small-genres.ts';
import type { Catalog } from './catalog.ts';
import type { StoredTags } from './db.ts';
import { shareOf } from './small-seeds.ts';
import { isVariantSong } from './variants.ts';

/** The most artists that come before the usual order: two screens of the sign-up. */
export const SMALL_LISTED = 48;
/** Counts as a song without the tag: a single song says less about an artist than several, and one vote on it (0.6 / 2) is not enough. */
const DOUBT = 1;
/** An artist that fits less than clearly still goes before the usual order, from here on and with a tag that more than one person gave. */
const SOME = 0.1;
/** An artist without listens that are known still counts like one with so many. */
const FEW_LISTENS = 10;
/** The artists of a small genre are looked up again after this long, for songs and listens that were stored meanwhile. */
const KEPT_MS = 60_000;

interface Row { artist: string; title: string; credit: string; listens: number | null; tags: string; artists: number }

/**
 * The main artists that fit a small genre, best first. How well: the share of the tag among the artist's own tags, and on average among
 * those of the artist's songs. Those that fit clearly first. From 1 on an artist clearly fits, and among those the better known go first, so that the screen shows names people know.
 */
function fittingArtists(rows: readonly Row[], small: SmallGenreId): string[] {
  const found = new Map<string, { own: number; songs: number; tagged: number; listens: number; agreed: boolean }>();
  for (const row of rows) {
    if (isVariantSong({ title: row.title, artist: row.credit })) continue;
    const tags = JSON.parse(row.tags) as StoredTags;
    const known = found.get(row.artist) ?? { own: 0, songs: 0, tagged: 0, listens: 0, agreed: false };
    found.set(row.artist, known);
    // With several artists a tag has to say whose it is.
    const own = tags.artist.filter((t) => t.artist_mbid === row.artist || (t.artist_mbid === undefined && row.artists === 1));
    known.own = Math.max(known.own, shareOf(own, small));
    known.agreed ||= [...own, ...tags.recording].some((t) => t.tag === small && t.count >= 2);
    known.songs += shareOf(tags.recording, small);
    // A song without any tag says nothing, also not against the artist.
    if (tags.recording.length > 0) known.tagged++;
    known.listens += row.listens ?? 0;
  }
  return [...found].map(([id, { own, songs, tagged, listens, agreed }]) => ({ id, fit: own + songs / (tagged + DOUBT), listens, agreed }))
    .filter(({ fit, agreed }) => fit > SMALL_CLEAR || (agreed && fit > SOME))
    .map(({ id, fit, listens }) => ({ id, clear: fit > SMALL_CLEAR, value: Math.min(1, fit) * Math.log10(FEW_LISTENS + listens) }))
    .sort((a, b) => Number(b.clear) - Number(a.clear) || b.value - a.value || (a.id < b.id ? -1 : 1)).map(({ id }) => id);
}

export function createArtistList({ db, now }: Pick<Catalog, 'db' | 'now'>) {
  const kept = new Map<SmallGenreId, { at: number; ids: string[] }>();
  // Every tagged song of the main artists who have the tag somewhere. The stored tags are JSON, so the quoted name is found as text.
  const rowsOf = db.sqlite.prepare(
    `SELECT sa.artist_id AS artist, s.title, s.artist AS credit, s.listens, s.tags,
       (SELECT COUNT(*) FROM song_artists other WHERE other.song_id = s.id) AS artists
     FROM song_artists sa JOIN songs s ON s.id = sa.song_id
     WHERE sa.position = 0 AND s.meta_missing = 0 AND s.tags IS NOT NULL AND sa.artist_id IN (
       SELECT has.artist_id FROM songs t JOIN song_artists has ON has.song_id = t.id AND has.position = 0
       WHERE t.meta_missing = 0 AND instr(t.tags, ?) > 0)`);
  const fitting = (small: SmallGenreId) => {
    const at = now();
    const known = kept.get(small);
    if (known && at - known.at < KEPT_MS) return known.ids;
    const ids = fittingArtists(rowsOf.all(JSON.stringify(small)) as unknown as Row[], small);
    kept.set(small, { at, ids });
    return ids;
  };

  /**
   * usual: every artist in the order without small genres. One line per chosen small genre and one per chosen big genre without any take turns,
   * two artists a round when the genre is liked a lot; it ends with the last artist of the small ones. Then the usual order.
   */
  return (usual: readonly ArtistBrief[], genres: Taste['genres'], small: readonly SmallGenreId[], limit: number): ArtistsResponse => {
    const byId = new Map(usual.map((artist) => [artist.id, artist]));
    const strength = (ids: readonly GenreId[]) => Math.max(...ids.map((id) => genres[id] ?? 0));
    const chosen = SMALL_GENRES.filter(({ id }) => small.includes(id));
    const plain = GENRES.map(({ id }) => id).filter((id) => genres[id] && !chosen.some(({ parents }) => (parents as readonly GenreId[]).includes(id)));
    const lines = [
      ...chosen.map(({ id, parents }) => ({ small: true, turns: strength(parents), next: 0, items: fitting(id).flatMap((artist) => byId.get(artist) ?? []) })),
      ...plain.map((id) => ({ small: false, turns: strength([id]), next: 0, items: usual.filter((artist) => artist.genres.includes(id)) })),
    ];
    const first = new Set<ArtistBrief>();
    const most = Math.min(limit, SMALL_LISTED);
    const waiting = (line: (typeof lines)[number]) => {
      while (line.next < line.items.length && first.has(line.items[line.next]!)) line.next++;
      return line.next < line.items.length;
    };
    while (first.size < most && lines.some((line) => line.small && waiting(line))) {
      for (const line of lines) {
        for (let k = 0; k < line.turns && first.size < most && waiting(line); k++) first.add(line.items[line.next]!);
      }
    }
    return { artists: [...first, ...usual.filter((artist) => !first.has(artist))].slice(0, limit), fitting: first.size };
  };
}
