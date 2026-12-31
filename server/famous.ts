// The best known songs of Korean and other well-known artists that ship with the server (data/famous.json, made by scripts/collect-famous.ts).
// They are put into the store only when somebody looks for the artist, so that nothing changes for everybody else: not the pools, not the
// artists at sign-up.
import { readFileSync } from 'node:fs';
import { plain, plainTitle } from '../scripts/select.mjs';
import type { Db } from './db.ts';

export interface FamousSong { id: string; title: string; artist: string; artists: { id: string; name: string }[]; listens: number; listeners: number }
/** songs: best known first, by the listens the model learns from (scripts/collect-famous.ts), not by the two numbers. */
export interface FamousArtist {
  id: string; name: string; songs: FamousSong[];
  /** Further songs of Korean artists, in the same order: only for a search of the artist with such a title. Never among the best known ones. */
  more?: FamousSong[];
  /** What else the artist is called in Hangul, from MusicBrainz. */
  names?: string[];
}
export interface Famous { collectedAt: string; artists: FamousArtist[] }

/** A song in the file: id, title, listens, listeners, and only where it is not just the artist's name: the credit and the artists in it. */
type PackedSong = [string, string, number, number] | [string, string, number, number, string, [string, string][]];
interface PackedExtra { more?: PackedSong[]; names?: string[] }
export interface PackedFamous { collectedAt: string; artists: ([id: string, name: string, songs: PackedSong[]] | [id: string, name: string, songs: PackedSong[], extra: PackedExtra])[] }

const packSong = (id: string, name: string, s: FamousSong): PackedSong => (s.artist === name && s.artists.length === 1 && s.artists[0]!.id === id && s.artists[0]!.name === name
  ? [s.id, s.title, s.listens, s.listeners] : [s.id, s.title, s.listens, s.listeners, s.artist, s.artists.map((a) => [a.id, a.name])]);

export const packFamous = ({ collectedAt, artists }: Famous): PackedFamous => ({
  collectedAt,
  artists: artists.map(({ id, name, songs, more = [], names = [] }) => {
    const packed = songs.map((song) => packSong(id, name, song));
    if (more.length === 0 && names.length === 0) return [id, name, packed];
    return [id, name, packed, { ...(more.length > 0 ? { more: more.map((song) => packSong(id, name, song)) } : {}), ...(names.length > 0 ? { names } : {}) }];
  }),
});

const unpackSong = (id: string, name: string, [song, title, listens, listeners, credit, artists]: PackedSong): FamousSong => ({
  id: song, title, listens, listeners, artist: credit ?? name, artists: artists?.map(([own, called]) => ({ id: own, name: called })) ?? [{ id, name }],
});

export interface FamousSongs {
  /** The artists of exactly one of these plain names, best known first; "Bob Marley" is also "Bob Marley & The Wailers". */
  named(names: readonly string[]): string[];
  /** This artist is "X & The Y" and was only found as X, one of these plain names. */
  isBand(artistId: string, names: readonly string[]): boolean;
  /** The artists whose name is this plain one but for the accents: "rose" -> ROSÉ. */
  accented(name: string): { id: string; name: string }[];
  songs(artistId: string): FamousSong[];
  /** Every artist that has names in Hangul here, with them. */
  names(): { name: string; names: string[] }[];
  /** The artist has a song of exactly this plain title. */
  sings(artistId: string, title: string): boolean;
  /**
   * Stores the songs of an artist that the store does not have, or not with their listeners. With a plain title also the further
   * songs (FamousArtist.more) whose title begins with it.
   */
  bring(db: Db, artistId: string, title?: string): void;
}

/** "Bob Marley & The Wailers" -> "Bob Marley". A single word ("Echo", "Sly") is too little to go by, unless it is a shipped artist too. Two joined by "&" stay as they are. */
export const withoutBand = (name: string) => name.replace(/\s+(?:&|and|\+)\s+(?:the|his|her)\s.+$/iu, '');
/** Without the accents of Latin letters; the marks of other scripts are letters of their own. */
export const withoutAccents = (text: string) => text.normalize('NFD').replace(/(?<=\p{Script=Latin}\p{M}*)[\u0300-\u036f]/gu, '').normalize('NFC');

export const loadFamous = (path: string): FamousSongs => createFamous(JSON.parse(readFileSync(path, 'utf8')) as PackedFamous);

/** The songs stay packed until somebody asks for the artist: there are tens of thousands. */
export function createFamous({ collectedAt, artists }: PackedFamous): FamousSongs {
  const at = Date.parse(collectedAt);
  const byId = new Map(artists.map((artist) => [artist[0], artist]));
  const byName = new Map<string, string[]>();
  const learn = (name: string, id: string) => { if (!byName.get(plain(name))?.includes(id)) byName.set(plain(name), [...(byName.get(plain(name)) ?? []), id]); };
  for (const [id, name] of artists) learn(name, id);
  // After every artist's own name: those come first.
  for (const [id, , , extra] of artists) for (const name of extra?.names ?? []) learn(name, id);
  const accents = new Map<string, { id: string; name: string }[]>();
  for (const [id, name] of artists) {
    const leader = withoutBand(name);
    if (leader !== name && (/\s/.test(leader) || byName.has(plain(leader)))) learn(leader, id);
    const bare = plain(withoutAccents(name));
    if (bare !== plain(name)) accents.set(bare, [...(accents.get(bare) ?? []), { id, name }]);
  }
  const songs = (artistId: string) => {
    const artist = byId.get(artistId);
    return artist ? artist[2].map((song) => unpackSong(artist[0], artist[1], song)) : [];
  };
  return {
    named: (names) => [...new Set(names.flatMap((name) => byName.get(name) ?? []))],
    isBand: (artistId, names) => { const name = byId.get(artistId)?.[1] ?? ''; return withoutBand(name) !== name && !names.includes(plain(name)); },
    accented: (name) => accents.get(name) ?? [],
    songs,
    names: () => artists.flatMap(([, name, , extra]) => (extra?.names ? [{ name, names: extra.names }] : [])),
    sings: (artistId, title) => title !== '' && [...(byId.get(artistId)?.[2] ?? []), ...(byId.get(artistId)?.[3]?.more ?? [])]
      .some((song) => plain(song[1]) === title || plainTitle(song[1]) === title),
    bring(db, artistId, title = '') {
      const artist = byId.get(artistId);
      if (!artist) return;
      // The store may know an artist by its id only.
      if (!db.getArtists([artistId]).get(artistId)?.name) db.upsertArtist(artistId, artist[1]);
      // One letter is the beginning of too many titles: it has to be the whole title.
      const fits = (own: string) => own === title || ([...title].length >= 2 && own.startsWith(title));
      const further = title === '' ? [] : (artist[3]?.more ?? []).filter((song) => fits(plain(song[1])) || fits(plainTitle(song[1])));
      const all = [...songs(artistId), ...further.map((song) => unpackSong(artist[0], artist[1], song))];
      const stored = db.getSongs(all.map((song) => song.id));
      const lacking = all.filter((song) => stored.get(song.id)?.listeners == null);
      if (lacking.length === 0) return;
      db.addNamedSongs(lacking);
      db.setListens(lacking.map((song) => [song.id, song.listens, song.listeners] as const), at);
    },
  };
}
