// The best known songs of Korean and other well-known artists that ship with the server (data/famous.json, made by scripts/collect-famous.ts).
// They are put into the store only when somebody looks for the artist, so that nothing changes for everybody else: not the pools, not the
// artists at sign-up.
import { readFileSync } from 'node:fs';
import { plain, plainTitle } from '../scripts/select.mjs';
import type { Db } from './db.ts';

export interface FamousSong { id: string; title: string; artist: string; artists: { id: string; name: string }[]; listens: number; listeners: number }
/** songs: best known first, by the listens the model learns from (scripts/collect-famous.ts), not by the two numbers. */
export interface FamousArtist { id: string; name: string; songs: FamousSong[] }
export interface Famous { collectedAt: string; artists: FamousArtist[] }

/** A song in the file: id, title, listens, listeners, and only where it is not just the artist's name: the credit and the artists in it. */
type PackedSong = [string, string, number, number] | [string, string, number, number, string, [string, string][]];
export interface PackedFamous { collectedAt: string; artists: [id: string, name: string, songs: PackedSong[]][] }

export const packFamous = ({ collectedAt, artists }: Famous): PackedFamous => ({
  collectedAt,
  artists: artists.map(({ id, name, songs }) => [id, name, songs.map((s): PackedSong => (s.artist === name && s.artists.length === 1 && s.artists[0]!.name === name
    ? [s.id, s.title, s.listens, s.listeners] : [s.id, s.title, s.listens, s.listeners, s.artist, s.artists.map((a) => [a.id, a.name])]))]),
});

const unpackSong = (id: string, name: string, [song, title, listens, listeners, credit, artists]: PackedSong): FamousSong => ({
  id: song, title, listens, listeners, artist: credit ?? name, artists: artists?.map(([own, called]) => ({ id: own, name: called })) ?? [{ id, name }],
});

export interface FamousSongs {
  /** The artists of exactly one of these plain names, best known first. */
  named(names: readonly string[]): string[];
  songs(artistId: string): FamousSong[];
  /** The artist has a song of exactly this plain title. */
  sings(artistId: string, title: string): boolean;
  /** Stores the songs of an artist that the store does not have, or not with their listeners. */
  bring(db: Db, artistId: string): void;
}

export const loadFamous = (path: string): FamousSongs => createFamous(JSON.parse(readFileSync(path, 'utf8')) as PackedFamous);

/** The songs stay packed until somebody asks for the artist: there are tens of thousands. */
export function createFamous({ collectedAt, artists }: PackedFamous): FamousSongs {
  const at = Date.parse(collectedAt);
  const byId = new Map(artists.map((artist) => [artist[0], artist]));
  const byName = new Map<string, string[]>();
  for (const [id, name] of artists) byName.set(plain(name), [...(byName.get(plain(name)) ?? []), id]);
  const songs = (artistId: string) => {
    const artist = byId.get(artistId);
    return artist ? artist[2].map((song) => unpackSong(artist[0], artist[1], song)) : [];
  };
  return {
    named: (names) => [...new Set(names.flatMap((name) => byName.get(name) ?? []))],
    songs,
    sings: (artistId, title) => title !== '' && (byId.get(artistId)?.[2] ?? []).some((song) => plain(song[1]) === title || plainTitle(song[1]) === title),
    bring(db, artistId) {
      const artist = byId.get(artistId);
      if (!artist) return;
      // The store may know an artist by its id only.
      if (!db.getArtists([artistId]).get(artistId)?.name) db.upsertArtist(artistId, artist[1]);
      const all = songs(artistId);
      const stored = db.getSongs(all.map((song) => song.id));
      const lacking = all.filter((song) => stored.get(song.id)?.listeners == null);
      if (lacking.length === 0) return;
      db.addNamedSongs(lacking);
      db.setListens(lacking.map((song) => [song.id, song.listens, song.listeners] as const), at);
    },
  };
}
