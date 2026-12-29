// Finds more songs for the shipped store (server/data/bootstrap.json): blues, J-pop, and the small genres that had few clear songs.
// Known songs by name (scripts/more-songs.json), then songs that MusicBrainz has under the tag, most listened first. A song is taken
// only when it is clearly of the genre by its tags. Writes scripts/more-picked.json; then run `npm run bootstrap`.
// Answers are kept in .cache/, so nothing is asked twice. Run: node scripts/collect-more.ts
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isPlaceholderArtist, isVariantSong } from '../server/variants.ts';
import { GENRES, genresOf, SMALL_GENRES } from '../src/core/index.ts';
import type { GenreId } from '../src/core/index.ts';
import { SMALL_CLEAR, smallShare } from '../src/core/small-genres.ts';
import { genreFit } from '../src/core/taste.ts';
import { createClient, writeAtomically } from './api.mjs';
import { chooseTags, plainTitle } from './select.mjs';
import type { ApiMetadata } from './select.mjs';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const OUTPUT = root('scripts/more-picked.json');

/** Pages of 100 asked of MusicBrainz for a tag, where the known songs are too few. */
const PAGES: Record<string, number> = {
  'cloud rap': 4, 'hardcore hip hop': 5, 'piano rock': 3, 'city pop': 3, 'glam metal': 2, 'arena rock': 2, 'modal jazz': 2, 'alternative r&b': 3,
  'chicago blues': 2, 'delta blues': 2, 'conscious hip hop': 2, trap: 2, 'country blues': 2, 'acoustic blues': 2, indietronica: 2,
};
/** Songs taken per small genre and per big genre, and of one artist. */
const PER_SMALL = 16;
const ENOUGH_SMALL = 13;
const PER_BIG = 110;
const PER_ARTIST = 2;
const PER_ARTIST_BIG = 3;
/** Songs of a tag looked at: the most listened ones, and none that hardly anybody listens to. */
const LOOK = 60;
const LEAST_LISTENS = 500;
/** Left out because they would stand in the way of a search: the band Queen, and 바다 (which sounds like it). */
const OMIT = new Set(['Kanaria - QUEEN', 'Daniel Powter - Bad Day']);
/** Songs that may start a pool: tried, kept, and the length of a good list. */
const SEEDS_TRIED = 16;
const SEEDS = 8;
const MIN_SIMILAR = 20;

const known = JSON.parse(readFileSync(root('scripts/more-songs.json'), 'utf8')) as Record<string, string[]>;
const client = createClient(root('.cache'));

const NEW_BIG: GenreId[] = ['blues', 'jpop'];
const isBig = (key: string): key is GenreId => NEW_BIG.includes(key as GenreId);
const smallBelow = (big: GenreId) => SMALL_GENRES.filter((g) => g.parents[0] === big).map((g) => g.id as string);
/** The genres to fill: the new big ones, the small ones below them, and the small ones that had few. */
const targets = [...new Set([...NEW_BIG.flatMap(smallBelow), ...Object.keys(known).filter((key) => !isBig(key)), ...NEW_BIG])];

/** Songs of the list of known ones go first. */
const byName = new Set<string>();
const KNOWN_BONUS = 1.5;

// --- candidates
const candidates = new Map<string, Set<string>>(targets.map((key) => [key, new Set()]));
const add = (key: string, id: string) => candidates.get(key)!.add(id);
for (const [key, names] of Object.entries(known)) {
  const pairs = names.map((line) => line.split('|') as [string, string]);
  for (const [i, song] of (await client.lookupAll(pairs)).entries()) {
    if (!song || plainTitle(song.title) !== plainTitle(pairs[i]![1])) continue;
    byName.add(song.id);
    // A song that was looked for as blues may as well be clear for one of the small genres of blues.
    for (const each of isBig(key) ? [key, ...smallBelow(key)] : [key]) add(each, song.id);
  }
}
for (const [tag, pages] of Object.entries(PAGES)) {
  const found = new Map<string, { id: string; title: string; artist: string }>();
  for (let page = 0; page < pages; page++) {
    // MusicBrainz is often busy. After the waits of the client the rest is left out; the next run asks for it again.
    const rows = await client.tagged(tag, page).catch((error: Error) => { console.log(`${tag}, page ${page + 1}: ${error.message}`); return []; });
    for (const row of rows) if (row.share >= SMALL_CLEAR && !isVariantSong(row) && !isPlaceholderArtist(row.artist)) found.set(row.id, row);
    if (rows.length < 100) break;
  }
  const listens = await client.popularity([...found.keys()]);
  const best = [...found.keys()].filter((id) => listens.get(id)! >= LEAST_LISTENS).sort((a, b) => listens.get(b)! - listens.get(a)! || (a < b ? -1 : 1)).slice(0, LOOK);
  const big = GENRES.find((g) => isBig(g.id) && (g.tags as readonly string[]).includes(tag))?.id;
  for (const id of best) for (const key of [tag, big]) if (key && candidates.has(key)) add(key, id);
}

// --- choosing
const ids = [...new Set([...candidates.values()].flatMap((set) => [...set]))];
const info = await client.metadata(ids);
const listens = await client.popularity(ids);
const usable = ids.filter((id) => {
  const meta = info.get(id);
  return meta?.artist?.artists?.length && meta.recording?.name && !isVariantSong({ title: meta.recording.name, artist: meta.artist.name }) && !isPlaceholderArtist(meta.artist.name);
});
const tags = chooseTags(new Map(usable.map((id) => [id, info.get(id)!])));
const metaOf = (id: string) => info.get(id) as ApiMetadata;
const isOmitted = (meta: ApiMetadata | null | undefined) => OMIT.has(`${meta?.artist?.name} - ${meta?.recording?.name}`);
const artistOf = (id: string) => metaOf(id).artist.artists[0]!.artist_mbid;
const vectorOf = (id: string) => new Map(tags.get(id)!.map((t) => [t.name, 1 + Math.log(t.count)]));
const ownShare = (id: string, small: string) => smallShare((metaOf(id).tag?.recording ?? []).map((t) => ({ name: t.tag, count: t.count })), small as never);
/** A song found by its tag only: several people gave it, or the artist has it as well. */
const isVouched = (id: string, key: string) => {
  const names: readonly string[] = isBig(key) ? GENRES.find((g) => g.id === key)!.tags : [key];
  const count = (list: { tag: string; count: number }[] | undefined) => Math.max(0, ...(list ?? []).filter((t) => names.includes(t.tag)).map((t) => t.count));
  return count(metaOf(id).tag?.recording) >= 2 || count(metaOf(id).tag?.artist) >= 1;
};
/** Its artist is of the big genre: enough where a small genre has too few songs otherwise. */
const isNear = (id: string, key: string) => {
  const artist = new Map((metaOf(id).tag?.artist ?? []).filter((t) => t.count >= 1).map((t) => [t.tag, 1 + Math.log(t.count)]));
  return !isBig(key) && genresOf(artist).some((big) => (SMALL_GENRES.find((g) => g.id === key)!.parents as readonly string[]).includes(big));
};
/** Clear by its own tags and also next to those of its artist, and of the big genre as well: one person may have tagged a pop song "cloud rap". */
const strengthOf = (id: string, key: string) => {
  const genres = genresOf(vectorOf(id));
  if (isBig(key)) return genres.includes(key) ? genreFit(key, vectorOf(id)) : 0;
  const { parents } = SMALL_GENRES.find((g) => g.id === key)!;
  return genres.some((id) => (parents as readonly string[]).includes(id)) ? Math.min(ownShare(id, key), smallShare(tags.get(id)!, key as never)) : 0;
};


const picked: Record<string, string[]> = {};
for (const key of targets) {
  const least = isBig(key) ? 0.2 : SMALL_CLEAR;
  const ranked = [...candidates.get(key)!].filter((id) => tags.has(id) && strengthOf(id, key) >= least && !isOmitted(metaOf(id)))
    .map((id) => ({ id, value: strengthOf(id, key) ** 0.5 * Math.log(1 + listens.get(id)!) * (byName.has(id) ? KNOWN_BONUS : 1) }))
    .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1));
  const perArtist = new Map<string, number>();
  const titles = new Set<string>();
  const own: string[] = [];
  const take = (upTo: number, perOne: number, fits: (id: string) => boolean) => {
    for (const { id } of ranked) {
      const artist = artistOf(id);
      const title = `${artist} ${plainTitle(metaOf(id).recording.name)}`;
      if (own.length >= upTo || (perArtist.get(artist) ?? 0) >= perOne || titles.has(title) || !fits(id)) continue;
      own.push(id);
      titles.add(title);
      perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    }
  };
  const isSure = (id: string) => byName.has(id) || isVouched(id, key);
  if (isBig(key)) take(PER_BIG, PER_ARTIST_BIG, isSure);
  else {
    take(PER_SMALL, PER_ARTIST, isSure);
    // Too few: one song each of other artists, then a third one of the same.
    take(ENOUGH_SMALL, 1, (id) => isNear(id, key));
    take(ENOUGH_SMALL, PER_ARTIST + 1, isSure);
  }
  picked[key] = own;
  console.log(`${key}: ${own.length} songs of ${perArtist.size} artists, e.g. ${own.slice(0, 4).map((id) => `${metaOf(id).artist.name} - ${metaOf(id).recording.name}`).join(', ')}`);
}

// --- songs that stand for a new big genre: one per artist, with a good list
const seeds: Record<string, string[]> = {};
for (const key of NEW_BIG) {
  const artists = new Set<string>();
  const tried = picked[key]!.filter((id) => !artists.has(artistOf(id)) && artists.add(artistOf(id))).slice(0, SEEDS_TRIED);
  const good: string[] = [];
  for (const id of tried) if (good.length < SEEDS && (await client.similar(id)).length >= MIN_SIMILAR) good.push(id);
  seeds[key] = good;
  console.log(`${key} starts with ${good.map((id) => `${metaOf(id).artist.name} - ${metaOf(id).recording.name}`).join(', ')}`);
}
// The build needs the information of the songs in those lists as well.
const inLists = new Set((await Promise.all(Object.values(seeds).flat().map((id) => client.similar(id)))).flat().map((row) => row.id));
const beside = await client.metadata([...inLists]);
const omit = [...inLists].filter((id) => isOmitted(beside.get(id))).sort();

const text = JSON.stringify({ seeds, omit, songs: picked }, null, 1);
if (!existsSync(OUTPUT) || readFileSync(OUTPUT, 'utf8') !== `${text}\n`) await writeAtomically(OUTPUT, `${text}\n`);
console.log(`${new Set(Object.values(picked).flat()).size} songs, ${client.requestCount()} requests.`);
