// Builds server/data/famous.json: the best known songs of Korean and other well-known artists, so that a first search of one shows them without waiting for
// MusicBrainz (server/famous.ts). The candidates come from ml/famous.py; how many people know them, and their names, from ListenBrainz.
// Names that are in ml/data/kr/eval.db already are not asked for. A few minutes, one request per 1.1 s; answers are kept
// in ml/data/korean/famous-*.jsonl (delete them for new numbers). Run: python3 ml/famous.py 0 12 && node scripts/collect-famous.ts
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { fame } from '../server/catalog.ts';
import { METADATA_BATCH, POPULARITY_BATCH } from '../server/config.ts';
import { packFamous } from '../server/famous.ts';
import type { FamousArtist } from '../server/famous.ts';
import { createSources } from '../server/sources.ts';
import type { Popularity } from '../server/sources.ts';
import { createUpstream } from '../server/upstream.ts';
import { isPlaceholderArtist, isVariantSong } from '../server/variants.ts';
import { plainTitle } from './select.mjs';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
/** Songs per artist in the file, and how many more are looked at because two may turn out to be one song, or a remix. */
const SONGS = 30;
const LOOKED_AT = 42;
/** An artist whose best known song has fewer listeners is left out, and so is a song with fewer. */
const LEAST_ARTIST = 25;
const LEAST_SONG = 5;

const candidates = JSON.parse(readFileSync(root('ml/data/korean/famous.json'), 'utf8')) as Record<string, [id: string, people: number][]>;
const upstream = createUpstream({ timeoutMs: 60_000, log: (line) => { if (!/ 200 /.test(line)) console.log(line); } });
const sources = createSources(upstream);
const call = { priority: 'user' } as const;

/** Asks for what is not in the file yet, and adds every answer to it: a run that stops because the service is slow goes on from there. */
async function inBatches<T>(file: string, ids: readonly string[], size: number, ask: (batch: string[]) => Promise<Map<string, T>>): Promise<Map<string, T>> {
  const path = root(`ml/data/korean/${file}`);
  const all = new Map<string, T>(existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as [string, T]) : []);
  const left = ids.filter((id) => !all.has(id));
  for (let i = 0, failed = 0; i < left.length;) {
    try {
      const rows = [...await ask(left.slice(i, i + size))];
      for (const [id, value] of rows) all.set(id, value);
      appendFileSync(path, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
      i += size;
      failed = 0;
      if ((i / size) % 20 === 0) console.log(`${file}: ${i} of ${left.length}`);
    } catch (error) {
      if (++failed >= 5) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 20_000 * failed); });
    }
  }
  return all;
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
const best = Object.entries(candidates)
  .map(([artist, all]) => {
    const heard = all.filter(([id]) => people(id) >= LEAST_SONG);
    const most = Math.max(...heard.map(([id]) => value(id)));
    const score = new Map(heard.map(([id, inSample]) => [id, inSample + DOUBT * value(id) / most]));
    return { artist, ids: [...score].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).slice(0, LOOKED_AT).map(([id]) => id) };
  })
  .filter(({ ids }) => ids.some((id) => people(id) >= LEAST_ARTIST));

interface Named { title: string; artist: string; artists: { id: string; name: string }[] }
const names = new Map<string, Named>();
const wanted = best.flatMap(({ ids }) => ids);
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

const artists: FamousArtist[] = [];
for (const { artist, ids } of best) {
  const seen = new Set<string>();
  const songs: FamousArtist['songs'] = [];
  const called = new Map<string, number>();
  for (const id of ids) {
    const meta = names.get(id);
    const own = meta?.artists[0];
    if (!meta || own?.id !== artist || isVariantSong(meta)) continue;
    called.set(own.name, (called.get(own.name) ?? 0) + 1);
    const title = plainTitle(meta.title);
    if (seen.has(title) || songs.length >= SONGS) continue;
    seen.add(title);
    songs.push({ id, ...meta, listens: numbers.get(id)!.listens ?? 0, listeners: people(id) });
  }
  // Credits differ from song to song ("Cure", "The Cure"): the most usual one is the name.
  const name = [...called].sort(([, a], [, b]) => b - a)[0]?.[0] ?? '';
  if (songs.length > 0 && !isPlaceholderArtist(name)) artists.push({ id: artist, name, songs });
}
const audience = ({ songs }: FamousArtist) => Math.max(...songs.map(({ listeners }) => listeners));
artists.sort((a, b) => audience(b) - audience(a) || (a.id < b.id ? -1 : 1));
writeFileSync(root('server/data/famous.json'), `${JSON.stringify(packFamous({ collectedAt: new Date().toISOString().slice(0, 10), artists }))}\n`);
console.log(`famous.json: ${artists.length} artists, ${artists.reduce((sum, { songs }) => sum + songs.length, 0)} songs`);
process.exit(0);
