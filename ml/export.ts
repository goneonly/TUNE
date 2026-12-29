// Makes the file that the server reads (server/data/taste-model.bin) from the learned vectors.
//   node ml/export.ts [seed]      seed 1 by default: the one the settings were chosen with
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { packModel } from '../server/taste-model.ts';
import { readAll, readVectors } from './eval/data.ts';
import type { OutSong } from './eval/data.ts';
import { songBook } from './eval/pools.ts';
import { shelfOf } from './eval/wider.ts';

const OUT = fileURLToPath(new URL('data/out', import.meta.url));
const FILE = fileURLToPath(new URL('../server/data/taste-model.bin', import.meta.url));
const { info: { dim }, values } = readVectors(OUT, 'item2vec', Number(process.argv[2] ?? 1));
const songs = await readAll<OutSong>(`${OUT}/songs.jsonl`);
const shelf = shelfOf(songBook(songs));
/** Texts as numbers: only whether two are the same counts, no names go into the file. */
const numbered = (texts: string[]) => { const seen = new Map<string, number>(); return texts.map((text) => { if (!seen.has(text)) seen.set(text, seen.size); return seen.get(text)!; }); };
const artist = numbered(shelf.artist);
const key = numbered(shelf.key);
const file = packModel(songs.map(({ id, listens }, i) => ({
  id, listens, artist: artist[i]!, key: key[i]!, fit: shelf.fit[i]!, vector: values.subarray(i * dim, (i + 1) * dim),
})), dim);
writeFileSync(FILE, file);
console.log(`${songs.length} songs, ${(file.length / 1e6).toFixed(1)} MB`);
