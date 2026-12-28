// An artist under several names, for one question only: are two songs with the same title the same song (pool.ts)?
// "I Shot the Sheriff" by The Wailers and by Bob Marley is one song; by Eric Clapton it is another one.
import { mainArtist, plain } from '../scripts/select.mjs';
import type { BootstrapSong } from './db.ts';

/** MusicBrainz id of an artist -> the names it is credited with, plain. */
export type ArtistNames = ReadonlyMap<string, ReadonlySet<string>>;

/** The names that the shipped songs credit an artist with. Only those: a pool must not depend on what the store learned since. */
export function artistNamesOf(songs: readonly Pick<BootstrapSong, 'artists'>[]): ArtistNames {
  const names = new Map<string, Set<string>>();
  for (const { artists } of songs) for (const { id, name } of artists) names.set(id, (names.get(id) ?? new Set()).add(plain(name)));
  return names;
}

/** "Bob Marley & The Wailers" -> "Bob Marley", "Dave Brubeck Quartet" -> "Dave Brubeck". Two artists joined by "&" stay as they are. */
const withoutBand = (name: string) => name.replace(/\s+(?:&|and|\+)\s+(?:the|his|her)\s.+$/iu, '').replace(/\s+(?:trio|quartet|quintet|sextet|septet|octet|orchestra)$/iu, '');

/** What a song's main artist can be recognized by: the id and every name, with and without the band. */
export function artistKeys(artist: { id: string; name: string } | undefined, credit: string, names: ArtistNames): string[] {
  const spoken = [artist?.name ?? mainArtist(credit), mainArtist(credit)];
  const keys = [...new Set([...(artist ? [`id:${artist.id}`, ...(names.get(artist.id) ?? [])] : []), ...spoken.flatMap((name) => [plain(name), plain(withoutBand(name))])])];
  // A name of signs only ("!!!") says nothing next to an id.
  return keys.length > 1 ? keys.filter((key) => key !== '') : keys;
}
