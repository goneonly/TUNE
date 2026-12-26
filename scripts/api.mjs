// ListenBrainz client: one request start per second per host, retries, and a cache on disk.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const ALGORITHM = 'session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30';

const LABS = 'https://labs.api.listenbrainz.org';
const API = 'https://api.listenbrainz.org';
const USER_AGENT = 'tune/0.1' + (process.env.CONTACT ? ` (${process.env.CONTACT})` : '');
const MIN_GAP_MS = 1100;
const TIMEOUT_MS = 60_000;
const MAX_TRIES = 6;
const METADATA_BATCH = 50;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function writeAtomically(path, text) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, text);
  await rename(temporary, path);
}

export function createClient(cacheDir) {
  const nextStart = new Map(); // host -> earliest time of the next request
  let requests = 0;

  async function post(url, body) {
    const { host } = new URL(url);
    for (let attempt = 1; ; attempt++) {
      const wait = (nextStart.get(host) ?? 0) - Date.now();
      if (wait > 0) await sleep(wait);
      nextStart.set(host, Date.now() + MIN_GAP_MS);
      requests++;

      let problem;
      let retryAfter = 0;
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.ok) return await response.json();
        problem = `HTTP ${response.status}`;
        retryAfter = Number(response.headers.get('Retry-After')) || 0;
        const temporary = response.status === 429 || response.status >= 500;
        if (!temporary) throw Object.assign(new Error(`${url}: ${problem}`), { permanent: true });
      } catch (error) {
        if (error.permanent) throw error;
        problem ??= error.message;
      }
      if (attempt === MAX_TRIES) throw new Error(`${url}: ${problem}, gave up after ${attempt} tries`);
      const pause = Math.max(retryAfter * 1000, 2000 * 2 ** (attempt - 1));
      console.log(`  ${problem}, retrying in ${Math.round(pause / 1000)} s`);
      await sleep(pause);
    }
  }

  const fileFor = (kind, key) => join(cacheDir, kind, `${encodeURIComponent(key)}.json`);

  async function readCache(kind, key) {
    try {
      return JSON.parse(await readFile(fileFor(kind, key), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    }
  }
  const writeCache = (kind, key, value) => writeAtomically(fileFor(kind, key), JSON.stringify(value));

  /** The canonical recording for an artist and title, or null. */
  async function lookup(artist, title) {
    const key = `${artist} - ${title}`;
    let found = await readCache('lookup', key);
    if (found === undefined) {
      const rows = await post(`${LABS}/acr-lookup/json`, [{ artist_credit_name: artist, recording_name: title }]);
      found = rows[0] ? toSong(rows[0]) : null;
      await writeCache('lookup', key, found);
    }
    return found;
  }

  /** Recordings matching free text, best first. */
  async function search(query) {
    let found = await readCache('search', query);
    if (found === undefined) {
      found = (await post(`${LABS}/recording-search/json`, [{ query }])).map(toSong);
      await writeCache('search', query, found);
    }
    return found;
  }

  /** Songs listened to together with one song. One song per request: batches silently lose rows. */
  async function similar(id) {
    let rows = await readCache('similar', id);
    if (rows === undefined) {
      const response = await post(`${LABS}/similar-recordings/json`, [{ recording_mbids: [id], algorithm: ALGORITHM }]);
      rows = response.map((row) => ({ id: row.recording_mbid, score: row.score }));
      await writeCache('similar', id, rows);
    }
    return rows;
  }

  /** Metadata by recording id; null for ids the service does not know. */
  async function metadata(ids) {
    const found = new Map();
    const missing = [];
    for (const id of new Set(ids)) {
      const cached = await readCache('metadata', id);
      if (cached === undefined) missing.push(id);
      else found.set(id, cached);
    }
    for (let i = 0; i < missing.length; i += METADATA_BATCH) {
      const batch = missing.slice(i, i + METADATA_BATCH);
      const response = await post(`${API}/1/metadata/recording/`, { recording_mbids: batch, inc: 'tag artist release' });
      for (const id of batch) {
        found.set(id, response[id] ?? null);
        await writeCache('metadata', id, response[id] ?? null);
      }
    }
    return found;
  }

  return { lookup, search, similar, metadata, requestCount: () => requests };
}

const toSong = (row) => ({ id: row.recording_mbid, title: row.recording_name, artist: row.artist_credit_name });
