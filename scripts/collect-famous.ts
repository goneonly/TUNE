// Builds server/data/famous.json: the best known songs of Korean and other well-known artists, so that a first search of one shows them without waiting for
// MusicBrainz (server/famous.ts). The candidates come from ml/famous.py; how many people know them, and their names, from ListenBrainz.
// Names that are in ml/data/kr/eval.db already are not asked for. A few minutes, one request per 1.1 s; answers are kept
// in ml/data/korean/famous-*.jsonl (delete them for new numbers).
// Run: node scripts/collect-famous.ts artists && python3 ml/famous.py 0 12 && node scripts/collect-famous.ts
//   (python3 ml/famous.py 0 12 has to be run once before all that.) artists: only asks where the artists of famous-unplaced.json are from.
//   A number after it: so many Korean artists at most are looked up at MusicBrainz this time; the next run goes on, and the file is written each time.
//   Artist ids after that, with commas: these are looked up first (it is a matter of hours for all when MusicBrainz is busy).
// Songs of Korean artists that nobody of the sample played come from MusicBrainz, when the sample does not fill the artist's thirty.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { fame } from '../server/catalog.ts';
import { MB, METADATA_BATCH, POPULARITY_BATCH } from '../server/config.ts';
import { packFamous } from '../server/famous.ts';
import type { FamousArtist } from '../server/famous.ts';
import { createSources } from '../server/sources.ts';
import type { ArtistRecording, Popularity } from '../server/sources.ts';
import { createUpstream } from '../server/upstream.ts';
import { isPlaceholderArtist, isVariantSong } from '../server/variants.ts';
import { plain, plainTitle } from './select.mjs';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
/** Songs per artist in the file, and how many more are looked at because two may turn out to be one song, or a remix. */
const SONGS = 30;
const LOOKED_AT = 42;
/** An artist whose best known song has fewer listeners is left out, and so is a song with fewer. */
const LEAST_ARTIST = 25;
const LEAST_SONG = 5;
/** Few people of the service listen to Korean artists: those that are well known in Korea may have a dozen (장범준 17, 심수봉, 나훈아). */
const LEAST_KOREAN_ARTIST = 10;
/** Further songs per Korean artist, for a search with such a title (server/famous.ts). */
const MORE = 120;

const korean = (name: string) => root(`ml/data/korean/${name}`);
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, signal?.aborted ? 0 : ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});
const TIMEOUT = 60_000;
/** MusicBrainz often answers 503 to everybody and asks to come back after a second: so the waits stay short here. A 403 or 429 is meant for us and ends the run. */
const upstream = createUpstream({
  timeoutMs: TIMEOUT, sleep: (ms, signal) => wait(ms === TIMEOUT ? ms : Math.min(ms, 2000), signal),
  log: (line) => {
    if (/ (403|429) /.test(line)) { console.log(`${line}: stopped`); process.exit(1); }
    if (!/ (200|503) /.test(line)) console.log(line);
  },
});
const sources = createSources(upstream);
const call = { priority: 'user' } as const;
const linesOf = <T>(name: string): T[] => (existsSync(korean(name)) ? readFileSync(korean(name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as T) : []);

/** Names in Hangul of Korean artists, from MusicBrainz, except those of the passport. */
type KoreanNames = [id: string, names: string[]];
/** So many ids fit into one question. */
const ARTISTS_AT_ONCE = 100;
const LOOKUPS = Number(process.argv[2] ?? Infinity);
const FIRST = new Set((process.argv[3] ?? '').split(','));

const candidates = JSON.parse(readFileSync(korean('famous.json'), 'utf8')) as Record<string, [id: string, people: number][]>;
const isKorean = new Set(JSON.parse(readFileSync(korean('famous-korean.json'), 'utf8')) as string[]);

/** Asks for what is not in the file yet, and adds every answer to it: a run that stops because the service is slow goes on from there. */
async function inBatches<T>(file: string, ids: readonly string[], size: number, ask: (batch: string[]) => Promise<Map<string, T>>, needed = true): Promise<Map<string, T>> {
  const all = new Map<string, T>(linesOf<[string, T]>(file));
  const left = ids.filter((id) => !all.has(id));
  for (let i = 0, failed = 0; i < left.length;) {
    try {
      const rows = [...await ask(left.slice(i, i + size))];
      for (const [id, value] of rows) all.set(id, value);
      appendFileSync(korean(file), rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
      i += size;
      failed = 0;
      if ((i / size) % 20 === 0) console.log(`${file}: ${i} of ${left.length}`);
    } catch (error) {
      if (++failed >= 5) {
        if (needed) throw error;
        console.log(`${file}: the service is busy, ${left.length - i} are left for the next run`);
        return all;
      }
      await wait((needed ? 20_000 : 3000) * failed);
    }
  }
  return all;
}

if (process.argv[2] === 'artists') {
  // The metadata of a song tells where its artists are from; each answers for the first one.
  const songs = Object.entries(JSON.parse(readFileSync(korean('famous-unplaced.json'), 'utf8')) as Record<string, string>);
  const artistOf = new Map(songs.map(([artist, song]) => [song, artist]));
  const songOf = new Map(songs);
  await inBatches<string | null>('famous-artists.jsonl', songs.map(([artist]) => artist), METADATA_BATCH, async (batch) => {
    const found = await sources.recordingMetadata(batch.map((artist) => songOf.get(artist)!), call);
    return new Map([...found].map(([song, meta]) => [artistOf.get(song)!, meta?.artist.artists.find((one) => one.artist_mbid === artistOf.get(song))?.area ?? null]));
  });
  process.exit(0);
}
const numbers = await inBatches<Popularity>('famous-numbers.jsonl', Object.values(candidates).flat().map(([id]) => id), POPULARITY_BATCH, (batch) => sources.popularity(batch, call));
const people = (id: string) => numbers.get(id)?.listeners ?? 0;
/** On the scale of people again: fame is a product of three. */
const value = (id: string) => Math.cbrt(fame(numbers.get(id)?.listens ?? 0, people(id)));
/**
 * By how many people of the sample listened to a song: they are people of today. The service counts since 2005, which puts every track of an early
 * album before the later hits (Ed Sheeran: Drunk before Shape of You). But few people of the sample listen to many of the Korean artists, so the
 * fame at the service counts too, as much as this many people for the artist's most famous song.
 */
const DOUBT = 40;
interface Scored { id: string; score: number }
const byScore = (a: Scored, b: Scored) => b.score - a.score || (a.id < b.id ? -1 : 1);
/** For Korean artists every candidate is looked at, not only the first ones: what is not among the thirty is kept for searches with its title. */
const best = Object.entries(candidates)
  .map(([artist, all]) => {
    const heard = all.filter(([id]) => people(id) >= LEAST_SONG);
    const most = Math.max(...heard.map(([id]) => value(id)));
    const scored = heard.map(([id, inSample]): Scored => ({ id, score: inSample + DOUBT * value(id) / most }));
    return { artist, most, ids: scored.sort(byScore).slice(0, isKorean.has(artist) ? undefined : LOOKED_AT) };
  })
  .filter(({ artist, ids }) => isKorean.has(artist) || ids.some(({ id }) => people(id) >= LEAST_ARTIST));

interface Named { title: string; artist: string; artists: { id: string; name: string }[] }
const names = new Map<string, Named>();
const wanted = best.flatMap(({ ids }) => ids.map(({ id }) => id));
const KNOWN = root('ml/data/kr/eval.db');
if (existsSync(KNOWN)) {
  const store = new DatabaseSync(KNOWN, { readOnly: true });
  const song = store.prepare('SELECT title, artist FROM songs WHERE id = ? AND meta_missing = 0');
  const credited = store.prepare('SELECT a.id, a.name FROM song_artists sa JOIN artists a ON a.id = sa.artist_id WHERE sa.song_id = ? ORDER BY sa.position');
  for (const id of wanted) {
    const row = song.get(id) as { title: string; artist: string } | undefined;
    const artists = (credited.all(id) as Named['artists']).map(({ id: own, name }) => ({ id: own, name }));
    if (row && row.title && artists.length > 0 && artists.every(({ name }) => name)) names.set(id, { ...row, artists });
  }
}
const unnamed = wanted.filter((id) => !names.has(id));
console.log(`${wanted.length} songs, ${unnamed.length} names to ask for`);
for (const [id, meta] of await inBatches('famous-names.jsonl', unnamed, METADATA_BATCH, (batch) => sources.recordingMetadata(batch, call))) {
  if (meta) names.set(id, { title: meta.recording.name, artist: meta.artist.name, artists: meta.artist.artists.map((a) => ({ id: a.artist_mbid, name: a.name })) });
}

/** The songs of the artist itself among these, every title once. */
function pick(artist: string, ids: readonly Scored[], seen = new Set<string>()): (Scored & Named)[] {
  return ids.flatMap(({ id, score }) => {
    const meta = names.get(id);
    if (!meta || meta.artists[0]?.id !== artist || isVariantSong(meta)) return [];
    const title = plainTitle(meta.title);
    if (seen.has(title)) return [];
    seen.add(title);
    return [{ id, score, ...meta }];
  });
}
/** Credits differ from song to song ("Cure", "The Cure"), the most usual one first. */
function creditsOf(artist: string, ids: readonly Scored[]): string[] {
  const called = new Map<string, number>();
  for (const { id } of ids) {
    const meta = names.get(id);
    if (meta?.artists[0]?.id === artist && !isVariantSong(meta)) called.set(meta.artists[0].name, (called.get(meta.artists[0].name) ?? 0) + 1);
  }
  return [...called].sort(([, a], [, b]) => b - a).map(([name]) => name);
}

interface Aliases { artists: { id: string; name: string; aliases?: { name: string; type?: string | null }[] }[] }
const hangul = (name: string) => /\p{Script=Hangul}/u.test(name);
/** A credit that is only a name: not "리사 (LISA)" nor "혜림 of Wonder Girls". */
const isName = (credit: string) => /^[\p{Script=Hangul}\p{N} ]+$/u.test(credit) && hangul(credit);
const calledInKorea = LOOKUPS > 0 ? await inBatches<KoreanNames[1]>('famous-aliases.jsonl', best.filter(({ artist }) => isKorean.has(artist)).map(({ artist }) => artist), ARTISTS_AT_ONCE, async (batch) => {
  const { artists: found } = await upstream.request(`${MB}/artist?fmt=json&limit=${ARTISTS_AT_ONCE}&query=${encodeURIComponent(`arid:(${batch.join(' OR ')})`)}`, call) as Aliases;
  const named = new Map(found.map(({ id, name, aliases = [] }) => [id, [...new Set([name, ...aliases.filter(({ type }) => type !== 'Legal name').map((alias) => alias.name)])].filter(hangul)]));
  return new Map(batch.map((id) => [id, named.get(id) ?? []]));
}, false) : new Map(linesOf<KoreanNames>('famous-aliases.jsonl'));

// The sample does not fill the thirty of most Korean artists, and lacks songs that everybody in Korea knows (이적: 다행이다). Artists who write their name in
// Hangul first: the sample hardly listens to them, while it knows the groups that sing for the world. Then the best known ones.
const top = (ids: readonly { id: string }[]) => Math.max(0, ...ids.map(({ id }) => people(id)));
const short = best.filter(({ artist, ids }) => isKorean.has(artist) && pick(artist, ids.slice(0, LOOKED_AT)).length < SONGS).map((one) => ({ ...one, local: isName(creditsOf(one.artist, one.ids)[0] ?? '') }))
  .sort((a, b) => Number(FIRST.has(b.artist)) - Number(FIRST.has(a.artist)) || Number(b.local) - Number(a.local) || top(b.ids) - top(a.ids) || (a.artist < b.artist ? -1 : 1));
const looked = new Set(linesOf<[string]>('famous-recordings.jsonl').map(([artist]) => artist));
const recordings = await inBatches<ArtistRecording[]>('famous-recordings.jsonl', [
  ...short.filter(({ artist }) => looked.has(artist)), ...short.filter(({ artist }) => !looked.has(artist)).slice(0, LOOKUPS),
].map(({ artist }) => artist), 1, async ([artist]) => new Map([[artist!, (await sources.recordingsFor(`arid:${artist}`, call)).recordings]]), false);
console.log(`${short.length} Korean artists are short of songs, ${short.filter(({ artist }) => recordings.has(artist)).length} of them were looked up`);
const added = new Map(short.map(({ artist, ids }) => {
  const known = new Set(ids.map(({ id }) => id));
  return [artist, (recordings.get(artist) ?? []).filter((song) => !known.has(song.id) && song.artists[0]?.id === artist)];
}));
for (const [id, value] of await inBatches<Popularity>('famous-numbers.jsonl', [...added.values()].flat().map(({ id }) => id), POPULARITY_BATCH, (batch) => sources.popularity(batch, call))) numbers.set(id, value);
for (const song of [...added.values()].flat()) if (!names.has(song.id)) names.set(song.id, { title: song.title, artist: song.artist, artists: song.artists });

const artists: FamousArtist[] = [];
for (const { artist, most, ids } of best) {
  const seen = new Set<string>();
  const first = pick(artist, ids.slice(0, LOOKED_AT), seen);
  // Songs from MusicBrainz stand where the same rule puts them, with nobody of the sample; a title that the sample has already keeps its recording.
  const further = pick(artist, ids.slice(LOOKED_AT), seen);
  const found = (added.get(artist) ?? []).filter(({ id }) => people(id) >= LEAST_SONG);
  const scale = most > 0 ? most : Math.max(1, ...found.map(({ id }) => value(id)));
  const others = found.map(({ id }): Scored => ({ id, score: DOUBT * value(id) / scale }));
  const all = [...first, ...pick(artist, others.sort(byScore), seen)].sort(byScore);
  const full = ({ id, title, artist: credit, artists: credited }: Scored & Named) => ({ id, title, artist: credit, artists: credited, listens: numbers.get(id)!.listens ?? 0, listeners: people(id) });
  const songs = all.slice(0, SONGS).map(full);
  const more = isKorean.has(artist) ? [...all.slice(SONGS), ...further].sort(byScore).slice(0, MORE).map(full) : [];
  const name = creditsOf(artist, ids.slice(0, LOOKED_AT))[0] ?? creditsOf(artist, others)[0] ?? '';
  if (songs.length === 0 || isPlaceholderArtist(name) || (top(ids.slice(0, LOOKED_AT)) < LEAST_ARTIST && top(songs) < LEAST_KOREAN_ARTIST)) continue;
  const korean = [...new Map([...(calledInKorea.get(artist) ?? []), ...(isKorean.has(artist) ? creditsOf(artist, [...ids, ...others]).filter(isName) : [])].filter((one) => [...plain(one)].length >= 2 && plain(one) !== plain(name)).map((one) => [plain(one), one])).values()];
  artists.push({ id: artist, name, songs, more, names: korean });
}
// A name that is another artist's own one says nothing about this one.
const own = new Set(artists.map(({ name }) => plain(name)));
for (const artist of artists) artist.names = artist.names!.filter((name) => !own.has(plain(name)));
const audience = ({ songs }: FamousArtist) => Math.max(...songs.map(({ listeners }) => listeners));
artists.sort((a, b) => audience(b) - audience(a) || (a.id < b.id ? -1 : 1));
writeFileSync(root('server/data/famous.json'), `${JSON.stringify(packFamous({ collectedAt: new Date().toISOString().slice(0, 10), artists }))}\n`);
const total = (list: 'songs' | 'more') => artists.reduce((sum, one) => sum + one[list]!.length, 0);
console.log(`famous.json: ${artists.length} artists, ${total('songs')} songs, ${total('more')} further ones, ${artists.filter((one) => one.names!.length > 0).length} artists with names in Hangul`);
process.exit(0);
