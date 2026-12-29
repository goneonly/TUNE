// Builds server/data/bootstrap.json (design doc 4.2) and src/data/artist-ids.json from the collected sample
// (test/fixtures/songs.json), the songs added later (scripts/more-picked.json, made by collect-more.ts) and the responses kept in
// .cache/. No network. Run: npm run bootstrap
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiMetadata } from './select.mjs';
import { mainArtist, regionOf } from './select.mjs';
import { GENRES, genresOf, vectorizeTags } from '../src/core/index.ts';
import type { GenreId, Song } from '../src/core/index.ts';
import { pickPerformers } from '../server/evidence.ts';
import { cosine } from '../src/core/tags.ts';
import type { Bootstrap, BootstrapSong, RawTag } from '../server/db.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const CACHE = root('.cache');
const SONGS = root('test/fixtures/songs.json');
const MORE = root('scripts/more-picked.json');
const OUTPUT = root('server/data/bootstrap.json');
const ARTIST_IDS = root('src/data/artist-ids.json');

const SEEDS_PER_GENRE = 8;
const MIN_SIMILAR = 20;
/** Per group and song: chooseTags keeps 8, so the best few more are enough, and the file stays small. */
const MAX_RAW_TAGS = 12;
/** The album's tags are kept to 6, to keep the file small. */
const MAX_ALBUM_TAGS = 6;

if (!existsSync(`${CACHE}/similar`) || !existsSync(`${CACHE}/metadata`)) {
  console.error('.cache/ not found: run `npm run collect` first (needs the internet, takes a long time).');
  process.exit(1);
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const sample = readJson<{ meta: { collectedAt: string }; nodes: Song[] }>(SONGS);

/** songs: genre -> songs of it. seeds: a genre without songs in the sample -> the songs that start a pool. */
const more = readJson<{ songs: Record<string, string[]>; seeds: Partial<Record<GenreId, string[]>>; omit: string[] }>(MORE);

const similar = new Map<string, [string, number][]>();
for (const file of readdirSync(`${CACHE}/similar`).filter((name) => name.endsWith('.json')).sort()) {
  const rows = readJson<{ id: string; score: number }[]>(`${CACHE}/similar/${file}`);
  similar.set(file.slice(0, -'.json'.length), rows.map((row) => [row.id, row.score]));
}
const metadataOf = (id: string): ApiMetadata | null => {
  const file = `${CACHE}/metadata/${id}.json`;
  return existsSync(file) ? readJson<ApiMetadata | null>(file) : null;
};

const rawTags = (meta: ApiMetadata): BootstrapSong['tags'] => {
  const keep = (list: { tag: string; count: number; genre_mbid?: string; artist_mbid?: string }[] | undefined): RawTag[] =>
    (list ?? []).filter((t) => t.count >= 1)
      .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1)).slice(0, MAX_RAW_TAGS).map((t) => ({
      tag: t.tag, count: t.count,
      ...(t.genre_mbid ? { genre_mbid: t.genre_mbid } : {}),
      // Only a song with several artists needs to say whose tag it is.
      ...(t.artist_mbid && meta.artist.artists.length > 1 ? { artist_mbid: t.artist_mbid } : {}),
    }));
  const album = keep(meta.tag?.release_group).slice(0, MAX_ALBUM_TAGS);
  return { recording: keep(meta.tag?.recording), artist: keep(meta.tag?.artist), ...(album.length > 0 ? { release_group: album } : {}) };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
/** The Cover Art Archive picture and the length (server/covers.ts), only when they have the expected shape. */
const extras = (meta: ApiMetadata): Pick<BootstrapSong, 'coverRelease' | 'coverId' | 'releaseGroup' | 'lengthMs'> => {
  const release = meta.release ?? {};
  const cover = typeof release.caa_release_mbid === 'string' && UUID.test(release.caa_release_mbid) && positive(release.caa_id);
  return {
    ...(cover ? { coverRelease: release.caa_release_mbid, coverId: release.caa_id } : {}),
    ...(typeof release.release_group_mbid === 'string' && UUID.test(release.release_group_mbid) ? { releaseGroup: release.release_group_mbid } : {}),
    ...(positive(meta.recording.length) ? { lengthMs: meta.recording.length } : {}),
  };
};

/** Artists who sang or played on the song (recording.rels), credited ones left out. */
const performersOf = (meta: ApiMetadata) => {
  const list = pickPerformers(meta.recording.rels, new Set(meta.artist.artists.map((a) => a.artist_mbid)));
  return list.length > 0 ? { performers: list } : {};
};

const fromMetadata = (id: string, meta: ApiMetadata): BootstrapSong => ({
  id, title: meta.recording.name, artist: meta.artist.name,
  artists: meta.artist.artists.map((a) => ({ id: a.artist_mbid, name: a.name })),
  region: regionOf(meta), releaseDate: meta.recording.first_release_date ?? (meta.release?.year ? String(meta.release.year) : null),
  ...(meta.release?.name ? { album: meta.release.name } : {}), tags: rawTags(meta), ...extras(meta), ...performersOf(meta),
});

// --- songs: the sample and the added songs, and every song of the lists of the sample and of the added starting songs that has information
const sampleIds = new Set(sample.nodes.map((song) => song.id));
const songs = new Map<string, BootstrapSong>();
for (const song of sample.nodes) {
  const meta = metadataOf(song.id);
  if (!meta) throw new Error(`.cache/metadata has no information for the sample song ${song.id}`);
  songs.set(song.id, { ...fromMetadata(song.id, meta), artists: song.artists, region: song.region,
    releaseDate: song.releaseDate ?? (meta.release?.year ? String(meta.release.year) : null) });
}
const lists: Bootstrap['lists'] = {};
const addSong = (id: string) => {
  const meta = metadataOf(id);
  if (!meta) throw new Error(`.cache/metadata has no information for the added song ${id}`);
  if (!songs.has(id)) songs.set(id, fromMetadata(id, meta));
};
/** The first collection: what the file of now holds without the mark `later`. The later songs brought information for songs of the old lists too. */
const first = new Set(existsSync(OUTPUT) ? readJson<Bootstrap>(OUTPUT).songs.filter((song) => !song.later).map((song) => song.id) : sampleIds);
for (const id of new Set([...Object.values(more.songs), ...Object.values(more.seeds)].flat())) addSong(id);
for (const id of [...new Set([...sampleIds, ...Object.values(more.seeds).flat()])].sort()) {
  const rows = similar.get(id);
  if (!rows) continue;
  lists[id] = rows;
  for (const [other] of rows) {
    if (songs.has(other) || more.omit.includes(other)) continue;
    const meta = metadataOf(other);
    if (meta?.artist?.artists?.length && meta.recording?.name) songs.set(other, fromMetadata(other, meta));
  }
}

// --- genre seeds: the sample songs that fit a genre best, one per artist, with plenty of similar songs first
const unit = new Map(GENRES.map(({ id, tags }) => [id, new Map(tags.map((tag) => [tag, 1 / Math.sqrt(tags.length)]))]));
const vectors = vectorizeTags(sample.nodes);
const genreSeeds = {} as Record<GenreId, string[]>;
for (const { id: genre } of GENRES) {
  if (more.seeds[genre]) { genreSeeds[genre] = more.seeds[genre]; continue; }
  const fitting = sample.nodes
    .filter((song) => genresOf(vectors.get(song.id)!).includes(genre))
    .map((song) => ({ song, fit: cosine(unit.get(genre)!, vectors.get(song.id)!), count: similar.get(song.id)?.length ?? 0 }))
    .sort((a, b) => b.fit - a.fit || (a.song.id < b.song.id ? -1 : 1));
  const picked: string[] = [];
  const artists = new Set<string>();
  for (const rich of [true, false]) {
    for (const { song, count } of fitting) {
      const artist = song.artists[0]!.id;
      if (picked.length >= SEEDS_PER_GENRE || artists.has(artist) || (count >= MIN_SIMILAR) !== rich) continue;
      picked.push(song.id);
      artists.add(artist);
    }
  }
  if (picked.length === 0) throw new Error(`No sample song for the genre ${genre}`);
  genreSeeds[genre] = picked;
}

const sorted = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));
const bootstrap: Bootstrap = {
  version: 1,
  collectedAt: sample.meta.collectedAt,
  songs: [...songs.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map((song) => (first.has(song.id) ? song : { ...song, later: true as const })),
  lists: sorted(lists),
  genreSeeds,
  filled: Object.keys(more.songs).filter((key) => !more.seeds[key as GenreId]),
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(bootstrap) + '\n');

// --- artist name -> id, for moving old profiles (design doc 7.5)
const artistIds: Record<string, string> = {};
for (const song of sample.nodes) {
  const name = mainArtist(song.artist);
  const id = song.artists[0]!.id;
  if (artistIds[name] !== undefined && artistIds[name] !== id) console.warn(`"${name}" has two ids; keeping ${artistIds[name]}`);
  artistIds[name] ??= id;
}
mkdirSync(dirname(ARTIST_IDS), { recursive: true });
writeFileSync(ARTIST_IDS, JSON.stringify(sorted(artistIds), null, 2) + '\n');

const names = (id: string) => `${songs.get(id)?.artist} - ${songs.get(id)?.title}`;
console.log(`bootstrap.json: ${bootstrap.songs.length} songs (${sampleIds.size} of the sample, ${new Set(Object.values(more.songs).flat()).size} added by genre), ${Object.keys(lists).length} lists`);
for (const { id } of GENRES) console.log(`  ${id}: ${genreSeeds[id].length} seeds, e.g. ${names(genreSeeds[id][0]!)}`);
console.log(`artist-ids.json: ${Object.keys(artistIds).length} artists`);
