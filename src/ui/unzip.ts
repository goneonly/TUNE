/**
 * Reads the files inside a zip in the browser, without a library: the list at its end, then one entry at a time as a
 * stream. Sizes come from the list, so entries written with a data descriptor work too. What an entry really holds is
 * counted by the reader (history-file.ts), which is what stops a zip bomb.
 */
export type ZipProblem = 'broken' | 'locked' | 'old-browser';
export class ZipError extends Error {
  readonly problem: ZipProblem;
  constructor(problem: ZipProblem) {
    super(problem);
    this.name = 'ZipError';
    this.problem = problem;
  }
}

export interface ZipEntry {
  /** With its folders, as written in the zip. */
  name: string;
  /** Bytes inside the zip, and unpacked as the zip claims. */
  packed: number;
  size: number;
  /** Rejects with a ZipError when the entry cannot be read. */
  open(): Promise<ReadableStream<Uint8Array>>;
}

const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_PLACE = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** The end record is 22 bytes and may carry a comment of up to 65,535. */
const TAIL = 22 + 0xffff;
const MAX_LIST_BYTES = 64 * 1024 * 1024;

const view = async (blob: Blob, from: number, to: number) => new DataView(await blob.slice(from, to).arrayBuffer());

/** The entries of a zip, in its order, without folders. */
export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const tailAt = Math.max(0, blob.size - TAIL);
  const tail = await view(blob, tailAt, blob.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0 && end < 0; i--) {
    if (tail.getUint32(i, true) === END && i + 22 + tail.getUint16(i + 20, true) <= tail.byteLength) end = i;
  }
  if (end < 0) throw new ZipError('broken');
  let count = tail.getUint16(end + 10, true);
  let length = tail.getUint32(end + 12, true);
  let start = tail.getUint32(end + 16, true);
  // Larger than 4 GB, or more than 65,535 entries: the numbers are in the zip64 record.
  if ((count === 0xffff || length === 0xffffffff || start === 0xffffffff) && end >= 20 && tail.getUint32(end - 20, true) === END64_PLACE) {
    const at = Number(tail.getBigUint64(end - 12, true));
    if (at + 56 > blob.size) throw new ZipError('broken');
    const record = await view(blob, at, at + 56);
    if (record.getUint32(0, true) !== END64) throw new ZipError('broken');
    count = Number(record.getBigUint64(32, true));
    length = Number(record.getBigUint64(40, true));
    start = Number(record.getBigUint64(48, true));
  }
  if (start + length > blob.size || length > MAX_LIST_BYTES) throw new ZipError('broken');

  const list = await view(blob, start, start + length);
  const names = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== CENTRAL) throw new ZipError('broken');
    const flags = list.getUint16(at + 8, true);
    const method = list.getUint16(at + 10, true);
    const nameLength = list.getUint16(at + 28, true);
    const extraLength = list.getUint16(at + 30, true);
    const next = at + 46 + nameLength + extraLength + list.getUint16(at + 32, true);
    if (next > list.byteLength) throw new ZipError('broken');
    const name = names.decode(new Uint8Array(list.buffer, list.byteOffset + at + 46, nameLength)).normalize('NFC');
    let packed = list.getUint32(at + 20, true);
    let size = list.getUint32(at + 24, true);
    let offset = list.getUint32(at + 42, true);
    // zip64: only the numbers that did not fit are in the extra field, in this order.
    const extraEnd = at + 46 + nameLength + extraLength;
    for (let e = at + 46 + nameLength; e + 4 <= extraEnd; e += 4 + list.getUint16(e + 2, true)) {
      if (list.getUint16(e, true) !== 1) continue;
      let p = e + 4;
      const big = (now: number) => {
        if (now !== 0xffffffff || p + 8 > extraEnd) return now;
        p += 8;
        return Number(list.getBigUint64(p - 8, true));
      };
      size = big(size);
      packed = big(packed);
      offset = big(offset);
    }
    at = next;
    if (name.endsWith('/')) continue;
    entries.push({
      name, packed, size,
      async open() {
        if (flags & 1) throw new ZipError('locked');
        if (method !== 0 && method !== 8) throw new ZipError('broken');
        if (offset + 30 > blob.size) throw new ZipError('broken');
        const local = await view(blob, offset, offset + 30);
        if (local.getUint32(0, true) !== LOCAL) throw new ZipError('broken');
        const from = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        if (from + packed > blob.size) throw new ZipError('broken');
        const bytes = blob.slice(from, from + packed).stream();
        if (method === 0) return bytes;
        let inflate: DecompressionStream;
        try { inflate = new DecompressionStream('deflate-raw'); } catch { throw new ZipError('old-browser'); }
        return bytes.pipeThrough(inflate as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
      },
    });
  }
  return entries;
}
