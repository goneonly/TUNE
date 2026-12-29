// Reads what the training made (ml/data/out, contract chapter 3).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export interface OutSong {
  id: string; title: string; artist: string; artists: { id: string; name: string }[]; tags: { name: string; count: number }[];
  region: 'KR' | 'OTHER'; releaseDate: string | null; listens: number; users: number;
}
export interface OutList { id: string; similar: [string, number][] }
export type Split = 'val' | 'test';
export interface Case {
  case: number | string; split: Split; history: string[]; targets: string[]; kr: boolean;
  /** Every song heard before the cut (contract, chapter 7), from ml/data/work/heard.jsonl. */
  heard?: string[];
}
export interface VectorInfo { dim: number; count: number; name: string; seed: number; settings?: unknown }
/** One row per song of songs.jsonl, length 1 or all 0 (not learned). */
export interface Vectors { info: VectorInfo; values: Float32Array }

export async function* lines<T>(path: string): AsyncGenerator<T> {
  for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) {
    if (line.trim() !== '') yield JSON.parse(line) as T;
  }
}

export async function readAll<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  for await (const row of lines<T>(path)) rows.push(row);
  return rows;
}

/** `shared`: in memory that worker threads can use as well. */
export function readVectors(dir: string, name: string, seed: number): Vectors {
  const info = JSON.parse(readFileSync(`${dir}/vectors-${name}-s${seed}.json`, 'utf8')) as VectorInfo;
  const bytes = readFileSync(`${dir}/vectors-${name}-s${seed}.f32`);
  if (bytes.length !== info.dim * info.count * 4) throw new Error(`vectors-${name}-s${seed}: ${bytes.length} bytes do not fit ${info.count} x ${info.dim}`);
  const shared = new SharedArrayBuffer(bytes.length);
  new Uint8Array(shared).set(bytes);
  return { info, values: new Float32Array(shared) };
}

/** Name -> seeds, from the file names. */
export function vectorSets(dir: string): Map<string, number[]> {
  const sets = new Map<string, number[]>();
  if (!existsSync(dir)) return sets;
  for (const file of readdirSync(dir).sort()) {
    const match = /^vectors-(.+)-s(\d+)\.json$/.exec(file);
    if (match) sets.set(match[1]!, [...(sets.get(match[1]!) ?? []), Number(match[2])].sort((a, b) => a - b));
  }
  return sets;
}
