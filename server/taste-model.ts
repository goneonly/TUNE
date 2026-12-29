// The learned songs (docs/impl/dl/in-app.md): 60,000 songs as 128 numbers each, learned from listening sessions with skip-gram (ml/).
// It only finds songs that are near the listens. Which five are recommended is decided by the present formula (src/core).
// The file is made by ml/export.ts. Without it, or with LEARNED=off, the pools are what they were before.
import { existsSync, readFileSync } from 'node:fs';
import { PER_ARTIST } from './config.ts';

export interface TasteModel {
  songs: number;
  has(id: string): boolean;
  /** Nearness to the average of these songs (id -> weight); null when none of them was learned. */
  nearTo(songs: Iterable<readonly [string, number]>): Nearness | null;
  /**
   * The songs nearest to the average of the listens (id -> weight), best first, at most `most`; well-known songs a little earlier. Never one of the
   * listens or of `closed`, one song per title and artist, PER_ARTIST per artist. Empty when none of the listens was learned.
   */
  find(listens: ReadonlyMap<string, number>, closed: ReadonlySet<string>, most: number, popular: number): string[];
}

/** How near a song is to a mix of songs, -1..1; undefined for a song that was not learned. */
export type Nearness = (id: string) => number | undefined;

export interface ModelRow { id: string; vector: ArrayLike<number>; artist: number; key: number; listens: number; fit: boolean }

const MAGIC = 'TUNEVEC1';
const HEAD = 16;
/** Bytes per song besides the numbers: id 16, artist 4, title and artist 4, listens 4, fit 1. */
const REST = 29;

const hexOf = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex');
const idOf = (bytes: Buffer) => bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

export function packModel(rows: readonly ModelRow[], dim: number): Buffer {
  const n = rows.length;
  const file = Buffer.alloc(HEAD + n * (REST + dim));
  file.write(MAGIC, 0, 'latin1');
  file.writeUInt32LE(n, 8);
  file.writeUInt32LE(dim, 12);
  rows.forEach((row, i) => {
    const id = hexOf(row.id);
    if (id.length !== 16) throw new Error(`not an id: ${row.id}`);
    id.copy(file, HEAD + 16 * i);
    file.writeUInt32LE(row.artist, HEAD + 16 * n + 4 * i);
    file.writeUInt32LE(row.key, HEAD + 20 * n + 4 * i);
    file.writeUInt32LE(row.listens, HEAD + 24 * n + 4 * i);
    file.writeUInt8(row.fit ? 1 : 0, HEAD + 28 * n + i);
    let top = 0;
    for (let k = 0; k < dim; k++) top = Math.max(top, Math.abs(row.vector[k]!));
    // Whole numbers from -127 to 127: a quarter of the size, and the length does not matter for the direction.
    if (top > 0) for (let k = 0; k < dim; k++) file.writeInt8(Math.round((127 * row.vector[k]!) / top), HEAD + REST * n + dim * i + k);
  });
  return file;
}

export function openModel(file: Buffer): TasteModel {
  if (file.length < HEAD || file.toString('latin1', 0, 8) !== MAGIC) throw new Error('not a model file');
  const n = file.readUInt32LE(8);
  const dim = file.readUInt32LE(12);
  if (file.length !== HEAD + n * (REST + dim)) throw new Error('the model file is not complete');
  const ids = Array.from({ length: n }, (_, i) => idOf(file.subarray(HEAD + 16 * i, HEAD + 16 * i + 16)));
  const index = new Map(ids.map((id, i) => [id, i]));
  const numbers = (from: number) => Uint32Array.from({ length: n }, (_, i) => file.readUInt32LE(from + 4 * i));
  const artist = numbers(HEAD + 16 * n);
  const key = numbers(HEAD + 20 * n);
  const listens = numbers(HEAD + 24 * n);
  const fit = file.subarray(HEAD + 28 * n, HEAD + 29 * n);
  const values = new Int8Array(n * dim);
  values.set(new Int8Array(file.buffer, file.byteOffset + HEAD + REST * n, n * dim));
  const most = Math.log1p(listens.reduce((top, x) => Math.max(top, x), 1));
  const fame = Float32Array.from(listens, (x) => Math.log1p(x) / most);
  /** 1 / length of each row; 0 for a song that was not learned. */
  const scale = Float32Array.from({ length: n }, (_, i) => {
    let sum = 0;
    for (let k = i * dim; k < (i + 1) * dim; k++) sum += values[k]! ** 2;
    return sum === 0 ? 0 : 1 / Math.sqrt(sum);
  });

  /** The average of these songs, length 1. */
  const averageOf = (songs: Iterable<readonly [string, number]>): Float32Array | null => {
    const want = new Float64Array(dim);
    for (const [id, weight] of songs) {
      const row = index.get(id);
      if (row !== undefined) for (let k = 0; k < dim; k++) want[k]! += weight * scale[row]! * values[row * dim + k]!;
    }
    const length = Math.hypot(...want);
    return length === 0 ? null : Float32Array.from(want, (x) => x / length);
  };

  return {
    songs: n,
    has: (id) => index.has(id),
    nearTo(songs) {
      const near = averageOf(songs);
      if (!near) return null;
      return (id) => {
        const row = index.get(id);
        if (row === undefined || scale[row] === 0) return undefined;
        let dot = 0;
        for (let k = 0; k < dim; k++) dot += near[k]! * values[row * dim + k]!;
        return dot * scale[row]!;
      };
    },
    find(heard, closed, limit, popular) {
      const near = averageOf(heard);
      if (!near) return [];
      const order: { row: number; value: number }[] = [];
      for (let row = 0; row < n; row++) {
        if (!fit[row]) continue;
        let dot = 0;
        for (let k = 0, at = row * dim; k < dim; k++, at++) dot += near[k]! * values[at]!;
        if (dot > 0) order.push({ row, value: dot * scale[row]! + popular * fame[row]! });
      }
      order.sort((a, b) => b.value - a.value || a.row - b.row);
      const keys = new Set<number>();
      for (const id of [...heard.keys(), ...closed]) { const row = index.get(id); if (row !== undefined) keys.add(key[row]!); }
      const perArtist = new Map<number, number>();
      const found: string[] = [];
      for (const { row } of order) {
        if (found.length >= limit) break;
        const same = perArtist.get(artist[row]!) ?? 0;
        if (same >= PER_ARTIST || keys.has(key[row]!) || heard.has(ids[row]!) || closed.has(ids[row]!)) continue;
        keys.add(key[row]!);
        perArtist.set(artist[row]!, same + 1);
        found.push(ids[row]!);
      }
      return found;
    },
  };
}

/** The model of the file, or undefined: turned off, not there or broken. A pool never depends on it. */
export function loadTasteModel(path: string, env: Readonly<Record<string, string | undefined>>, log: (line: string) => void): TasteModel | undefined {
  if (env.LEARNED === 'off') { log('학습한 모델: 끔'); return undefined; }
  if (!existsSync(path)) { log('학습한 모델: 파일이 없어 쓰지 않아요.'); return undefined; }
  try {
    const model = openModel(readFileSync(path));
    log(`학습한 모델: ${model.songs}곡`);
    return model;
  } catch (error) {
    log(`학습한 모델: 읽지 못해 쓰지 않아요 (${error instanceof Error ? error.message : error}).`);
    return undefined;
  }
}
