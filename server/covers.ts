// Album covers (design doc 5.3 and 8): GET /api/cover/<songId>?size=250|500. The picture comes from the Cover Art Archive
// (coverartarchive.org, which sends it on to archive.org) through this server, so the browser never talks to a third party.
// Only the release (or release group) id of the song travels, never anything about the user. Pictures are kept on disk
// under DATA_DIR/covers/; "no picture" is kept in the store for 7 days.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COVER_SIZES, ID_PATTERN } from '../src/api/types.ts';
import type { CacheStats, CoverUsage } from './cache.ts';
import { CACHE, TIMEOUT_MS, cacheLimits, userAgent } from './config.ts';
import type { Db, SongRow } from './db.ts';

export const CAA = 'https://coverartarchive.org';
export { COVER_SIZES };
export type CoverSize = (typeof COVER_SIZES)[number];
/** The gap between two requests to the same host (the Cover Art Archive asks for no more than a few a second). */
export const COVER_GAP_MS = 300;
export const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const COVER_MISSING_TTL = 7 * 86_400_000;
const MAX_REDIRECTS = 5;

/** coverartarchive.org, archive.org and its mirrors (ia800…us.archive.org). Nothing else, also not after a redirect. */
export function coverHostAllowed(url: URL): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return host === 'coverartarchive.org' || host === 'archive.org' || host.endsWith('.archive.org');
}
/** The queue a host belongs to: all archive.org mirrors share one. */
const hostGroup = (url: URL) => (url.hostname.toLowerCase().endsWith('archive.org') && url.hostname.toLowerCase() !== 'coverartarchive.org' ? 'archive.org' : url.hostname.toLowerCase());

type CoverFields = Pick<SongRow, 'cover_release' | 'cover_id' | 'release_group' | 'cover_missing_at'>;

/** True when the song has a picture we can ask for, and the archive did not say "none" in the last 7 days. */
export function coverKnown(row: CoverFields | undefined, now: number): boolean {
  if (!row) return false;
  const known = (row.cover_release !== null && row.cover_id !== null) || row.release_group !== null;
  return known && !(row.cover_missing_at !== null && now - row.cover_missing_at < COVER_MISSING_TTL);
}

/** The addresses to try, best first: the release's own picture, then the front of its release group. */
export function coverUrls(row: CoverFields, size: CoverSize): string[] {
  const urls: string[] = [];
  if (row.cover_release !== null && row.cover_id !== null && ID_PATTERN.test(row.cover_release) && Number.isSafeInteger(row.cover_id)) {
    urls.push(`${CAA}/release/${row.cover_release}/${row.cover_id}-${size}.jpg`);
  }
  if (row.release_group !== null && ID_PATTERN.test(row.release_group)) urls.push(`${CAA}/release-group/${row.release_group}/front-${size}`);
  return urls;
}

/** The type of picture from its first bytes; what is kept on disk carries no header. */
export function sniffImage(body: Uint8Array): string | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => body[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && body[8] === 0x57 && body[9] === 0x45 && body[10] === 0x42 && body[11] === 0x50) return 'image/webp';
  return null;
}

export class CoverError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoverError';
  }
}

export interface Cover { type: string; body: Buffer }

export interface CoverService {
  /** null: no such song, or no picture. Throws CoverError when the archive could not be asked or sent no picture. */
  get(id: string, size: CoverSize): Promise<Cover | null>;
  /** How many pictures the folder holds and how big they are together (design doc 4.3). */
  usage?(): CoverUsage;
  /** Removes the least recently used pictures while the folder is over its cap. Returns how many went. */
  evict?(): number;
}

/** A picture's modification time is its last use; it is set again when it is served, at most once an hour. */
const TOUCH_EVERY_MS = 3_600_000;
const COVER_FILE = /^[0-9a-f-]{36}-\d+\.jpg$/;

export interface CoverOptions {
  db: Db;
  /** Pictures go to <dir>/<songId>-<size>.jpg. */
  dir: string;
  fetch?: typeof fetch;
  now?: () => number;
  gapMs?: number;
  timeoutMs?: number;
  /** One line per answer: host, status and duration. Never an id. */
  log?: (line: string) => void;
  /** The cap of the folder in bytes (config.ts cacheLimits). Over it, the least recently used pictures go first. */
  capBytes?: number;
  stats?: CacheStats;
}

export function createCoverService({
  db, dir, fetch: doFetch = (input, init) => fetch(input, init), now = Date.now, gapMs = COVER_GAP_MS, timeoutMs = TIMEOUT_MS,
  log = () => {}, capBytes = cacheLimits().coverBytes, stats,
}: CoverOptions): CoverService & { usage(): CoverUsage; evict(): number } {
  const agent = userAgent();
  /** What the folder holds; read from the disk the first time it is needed, then kept up to date. */
  let held: { files: number; bytes: number } | null = null;
  let evicted = 0;

  function scan() {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { /* no folder yet */ }
    const files: { file: string; bytes: number; used: number }[] = [];
    for (const name of names) {
      if (!COVER_FILE.test(name)) continue;
      try {
        const info = statSync(join(dir, name));
        files.push({ file: join(dir, name), bytes: info.size, used: info.mtimeMs });
      } catch { /* removed meanwhile */ }
    }
    held = { files: files.length, bytes: files.reduce((sum, f) => sum + f.bytes, 0) };
    return files;
  }

  function usage(): CoverUsage {
    if (!held) scan();
    return { ...held!, capBytes, evicted };
  }

  function evict(): number {
    if (!held) scan();
    if (held!.bytes <= capBytes) return 0;
    const files = scan().sort((a, b) => a.used - b.used || (a.file < b.file ? -1 : 1));
    const target = capBytes * CACHE.keepRatio;
    let gone = 0;
    for (const f of files) {
      if (held!.bytes <= target) break;
      try { unlinkSync(f.file); } catch { continue; }
      held!.bytes -= f.bytes;
      held!.files--;
      gone++;
    }
    evicted += gone;
    if (gone > 0) log(`표지 정리: ${gone}개를 지웠어요 (상한 ${Math.round(capBytes / 1024 / 1024)}MB)`);
    return gone;
  }

  /** File times follow `now`, so that the order of use holds also with a test clock. */
  const stamp = (file: string) => { const t = now() / 1000; try { utimesSync(file, t, t); } catch { /* gone */ } };
  const inFlight = new Map<string, Promise<Cover | null>>();
  /** Per host group: the promise of the last start, so that starts are gapMs apart. */
  const lanes = new Map<string, Promise<void>>();

  function slot(url: URL): Promise<void> {
    const group = hostGroup(url);
    const previous = lanes.get(group) ?? Promise.resolve();
    const mine = previous.then(() => new Promise<void>((resolve) => setTimeout(resolve, gapMs)));
    lanes.set(group, mine);
    void mine.finally(() => { if (lanes.get(group) === mine) lanes.delete(group); });
    return previous;
  }

  /** One address, following redirects by hand so that every hop is checked. null: the archive has no such picture. */
  async function download(start: string): Promise<Cover | null> {
    let url = new URL(start);
    const signal = AbortSignal.timeout(timeoutMs);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!coverHostAllowed(url)) throw new CoverError('cover: redirect to a host that is not allowed');
      await slot(url);
      const started = now();
      let response: Response;
      try {
        response = await doFetch(url.href, {
          headers: { 'User-Agent': agent, Accept: 'image/*' }, redirect: 'manual', referrerPolicy: 'no-referrer', signal,
        });
      } catch (error) {
        throw new CoverError(`cover: ${signal.aborted ? 'timeout' : error instanceof Error ? error.name : 'network'}`);
      }
      log(`${url.hostname} ${response.status} ${now() - started}ms`);
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('Location');
        await response.body?.cancel().catch(() => {});
        if (!location) throw new CoverError('cover: redirect without a location');
        url = new URL(location, url);
        continue;
      }
      if (response.status === 404) { await response.body?.cancel().catch(() => {}); return null; }
      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel().catch(() => {});
        throw new CoverError(`cover: HTTP ${response.status}`);
      }
      const declaredType = (response.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!declaredType.startsWith('image/')) {
        await response.body?.cancel().catch(() => {});
        throw new CoverError('cover: the answer is not a picture');
      }
      if (Number(response.headers.get('Content-Length')) > MAX_COVER_BYTES) {
        await response.body?.cancel().catch(() => {});
        throw new CoverError('cover: too large');
      }
      const body = await readLimited(response, signal);
      const type = sniffImage(body);
      if (!type) throw new CoverError('cover: the answer is not a picture');
      return { type, body };
    }
    throw new CoverError('cover: too many redirects');
  }

  async function readLimited(response: Response, signal: AbortSignal): Promise<Buffer> {
    if (!response.body) return Buffer.alloc(0);
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_COVER_BYTES) { await reader.cancel().catch(() => {}); throw new CoverError('cover: too large'); }
        parts.push(value);
      }
    } catch (error) {
      if (error instanceof CoverError) throw error;
      throw new CoverError(`cover: ${signal.aborted ? 'timeout' : 'network'}`);
    }
    return Buffer.concat(parts);
  }

  async function fetchCover(id: string, size: CoverSize, row: SongRow, file: string): Promise<Cover | null> {
    for (const url of coverUrls(row, size)) {
      const found = await download(url);
      if (!found) continue;
      mkdirSync(dir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, found.body);
      renameSync(temp, file);
      stamp(file);
      if (held) { held.files++; held.bytes += found.body.length; }
      evict();
      if (row.cover_missing_at !== null) db.setCoverMissing(id, null);
      return found;
    }
    db.setCoverMissing(id, now());
    return null;
  }

  async function get(id: string, size: CoverSize): Promise<Cover | null> {
    if (!ID_PATTERN.test(id) || !COVER_SIZES.includes(size)) return null;
    const file = join(dir, `${id}-${size}.jpg`);
    if (existsSync(file)) {
      const body = readFileSync(file);
      const type = sniffImage(body);
      if (type) {
        stats?.hit('covers');
        try { if (now() - statSync(file).mtimeMs >= TOUCH_EVERY_MS) stamp(file); } catch { /* gone */ }
        return { type, body };
      }
    }
    const row = db.getSong(id);
    if (!row || !coverKnown(row, now())) return null;
    stats?.miss('covers');
    const key = `${id}-${size}`;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = fetchCover(id, size, row, file).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  return { get, usage, evict };
}
