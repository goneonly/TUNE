// Makes the file that the server reads (server/data/taste-model.bin) from the learned vectors.
//   node ml/export.ts [--data=ml/data] [--seed=1] [--name=item2vec] [--file=server/data/taste-model.bin]
// Seed 1: the one the settings were chosen with. Only the songs of work/learn.json go in, when prepare.py wrote one.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { packModel } from '../server/taste-model.ts';
import { readAll, readVectors } from './eval/data.ts';
import type { OutSong } from './eval/data.ts';
import { songBook } from './eval/pools.ts';
import { shelfOf } from './eval/wider.ts';

const flag = (name: string) => process.argv.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
const DATA = flag('data') ?? fileURLToPath(new URL('data', import.meta.url));
const OUT = `${DATA}/out`;
const FILE = flag('file') ?? fileURLToPath(new URL('../server/data/taste-model.bin', import.meta.url));
const { info: { dim }, values } = readVectors(OUT, flag('name') ?? 'item2vec', Number(flag('seed') ?? 1));
const songs = await readAll<OutSong>(`${OUT}/songs.jsonl`);
const shelf = shelfOf(songBook(songs));
/** Texts as numbers: only whether two are the same counts, no names go into the file. */
const numbered = (texts: string[]) => { const seen = new Map<string, number>(); return texts.map((text) => { if (!seen.has(text)) seen.set(text, seen.size); return seen.get(text)!; }); };
const artist = numbered(shelf.artist);
const key = numbered(shelf.key);
const LEARN = `${DATA}/work/learn.json`;
const learn = existsSync(LEARN) ? new Set(JSON.parse(readFileSync(LEARN, 'utf8')) as string[]) : null;
const rows = songs.map(({ id, listens }, i) => ({
  id, listens, artist: artist[i]!, key: key[i]!, fit: shelf.fit[i]!, vector: values.subarray(i * dim, (i + 1) * dim),
})).filter(({ id }) => !learn || learn.has(id));
const file = packModel(rows, dim);
writeFileSync(FILE, file);
console.log(`${rows.length} songs, ${(file.length / 1e6).toFixed(1)} MB`);
