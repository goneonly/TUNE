// The one-minute check against the real services (design doc 9.3). Run: npm run smoke   (add --record to save fixtures)
// It uses the real catalog, pool and recommender, with a fresh database in a temporary folder.
// An outage of a service is reported as "not checked", never as a failure.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCatalog } from '../server/catalog.ts';
import { POOL_DEADLINE_MS } from '../server/config.ts';
import { importBootstrap, openDb } from '../server/db.ts';
import type { Bootstrap } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import { createSources } from '../server/sources.ts';
import { createUpstream, UpstreamError } from '../server/upstream.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import { DEFAULT_SETTINGS, NO_TASTE, createRecommender } from '../src/core/index.ts';
import type { Taste } from '../src/core/index.ts';

const record = process.argv.includes('--record');
const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const bootstrap = JSON.parse(readFileSync(root('server/data/bootstrap.json'), 'utf8')) as Bootstrap;
const artistIds = JSON.parse(readFileSync(root('src/data/artist-ids.json'), 'utf8')) as Record<string, string>;

// --- every request start is logged, to prove the gap per host
const starts = new Map<string, number[]>();
const realFetch = globalThis.fetch;
const countedFetch: typeof fetch = (input, init) => {
  const { host } = new URL(String(input));
  starts.set(host, [...(starts.get(host) ?? []), Date.now()]);
  return realFetch(input, init);
};

const folder = mkdtempSync(join(tmpdir(), 'tune-smoke-'));
const db = openDb(join(folder, 'catalog.db'));
importBootstrap(db, bootstrap);
const upstream = createUpstream({ fetch: countedFetch });
const catalog = createCatalog({ db, upstream, genreSeeds: bootstrap.genreSeeds });
const poolService = createPoolService(catalog);

interface Outcome { name: string; status: 'ok' | 'fail' | 'unchecked'; note: string }
const outcomes: Outcome[] = [];
const pools: { name: string; request: PoolRequest; response: PoolResponse }[] = [];

const isOutage = (error: unknown) => error instanceof UpstreamError && error.kind !== 'bad-response';
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The first search hit that really is the song asked for. */
async function findSong(title: string, artist: string): Promise<string> {
  const hits = await catalog.sources.searchRecordings(`${title} ${artist}`, { priority: 'user' });
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const hit = hits.find((h) => same(h.title, title) && same(h.artist, artist)) ?? hits.find((h) => same(h.title, title));
  if (!hit) throw new Error(`no search result for ${title}`);
  db.addNamedSongs([hit]);
  return hit.id;
}

async function scenario(name: string, taste: Taste, find?: [string, string]) {
  const started = Date.now();
  try {
    const history = find ? [await findSong(...find)] : [];
    const request: PoolRequest = { taste, history };
    const response = await poolService.build(request, AbortSignal.timeout(POOL_DEADLINE_MS));
    const recommender = createRecommender({
      nodes: response.songs, edges: response.edges, listenCounts: response.listenCounts, relations: response.relations,
    });
    const result = recommender.recommend(taste, history, DEFAULT_SETTINGS);
    const titles = new Map(response.songs.map((song) => [song.id, `${song.artist} - ${song.title}`]));
    const elapsed = Date.now() - started;
    const tagOnly = response.songs.filter((song) => song.tagOnly).length;
    console.log(`\n${name}\n  time ${seconds(elapsed)}, pool ${response.songs.length} songs, ${response.edges.length} lines (${tagOnly} without lines, ${response.relations?.length ?? 0} artist relations)`
      + `${response.degraded ? ', DEGRADED' : ''}${response.pendingArtists.length ? ', artists pending' : ''}${response.missing.length ? ', missing listened song' : ''}`);
    result.recommendations.forEach((rec) => console.log(`  ${rec.rank}. ${titles.get(rec.id)}`));
    pools.push({ name, request, response });
    if (result.recommendations.length === 5 && elapsed <= POOL_DEADLINE_MS + 2000) outcomes.push({ name, status: 'ok', note: seconds(elapsed) });
    else if (response.degraded) outcomes.push({ name, status: 'unchecked', note: 'a service had trouble, so only stored songs were used' });
    else outcomes.push({ name, status: 'fail', note: `${result.recommendations.length} recommendations in ${seconds(elapsed)}` });
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.log(`\n${name}\n  ${message}`);
    outcomes.push({ name, status: isOutage(error) || (error instanceof Error && error.name === 'NoSongsError') ? 'unchecked' : 'fail', note: message });
  }
}

const overall = Date.now();
await scenario('1. taste only: jazz', { genres: { jazz: 2 }, artists: {}, eras: [] });
await scenario('2. taste only: K-pop + IU', { genres: { kpop: 2 }, artists: { [artistIds.IU!]: 2 }, eras: [] });
await scenario('3. listen: Supernova (aespa)', NO_TASTE, ['Supernova', 'aespa']);
await scenario('4. listen: Karma Police (Radiohead)', NO_TASTE, ['Karma Police', 'Radiohead']);
await scenario('5. listen: 밤편지 (IU), no similar songs', NO_TASTE, ['밤편지', 'IU']);
await scenario('6. listen: NO PAIN (Silica Gel), no similar songs', NO_TASTE, ['NO PAIN', 'Silica Gel']);
console.log(`\nall six: ${seconds(Date.now() - overall)}`);

if (record) {
  try { await saveFixtures(); } catch (error) { console.log(`recording failed: ${error instanceof Error ? error.message : error}`); outcomes.push({ name: 'record', status: 'unchecked', note: 'a service had trouble' }); }
}

// --- requests per host: the start of two requests to one host must be 1.1 s apart
console.log('\nrequests per host (gap between starts):');
let gapFailure = false;
for (const [host, times] of starts) {
  const gaps = times.slice(1).map((t, i) => t - times[i]!);
  const smallest = gaps.length ? Math.min(...gaps) : Infinity;
  console.log(`  ${host}: ${times.length} requests, smallest gap ${gaps.length ? `${smallest} ms` : '-'}`);
  if (smallest < 1095) gapFailure = true;
}
if (gapFailure) outcomes.push({ name: 'request gap', status: 'fail', note: 'two requests to one host started less than 1.1 s apart' });

console.log('\nresult:');
for (const outcome of outcomes) console.log(`  ${outcome.status === 'ok' ? 'ok       ' : outcome.status === 'unchecked' ? '확인하지 못함' : 'FAIL     '} ${outcome.name} (${outcome.note})`);

upstream.close();
db.close();
rmSync(folder, { recursive: true, force: true });
process.exit(outcomes.some((o) => o.status === 'fail') ? 1 : 0);

/** Real answers to one request of each kind, for the tests of sources.ts, and the six pools for the layout check. */
async function saveFixtures() {
  const out = root('test/fixtures/api');
  mkdirSync(`${out}/pools`, { recursive: true });
  const seen: { url: string; body: unknown; response: unknown }[] = [];
  const recordingFetch: typeof fetch = async (input, init) => {
    const response = await realFetch(input, init);
    if (!response.ok) return response; // only real answers are kept, not a 503
    const copy = response.clone();
    const text = await copy.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* keep the text */ }
    // One answer of MusicBrainz is half a megabyte: keep its first rows, which are real rows of the real answer.
    if (typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { recordings?: unknown[] }).recordings)) {
      const answer = parsed as { recordings: unknown[] };
      parsed = { ...answer, recordings: answer.recordings.slice(0, 12) };
    }
    seen.push({ url: String(input), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, response: parsed });
    return response;
  };
  const sources = createSources(createUpstream({ fetch: recordingFetch }));
  const call = { priority: 'user' as const };
  const supernova = await findSong('Supernova', 'aespa');
  const bampyeonji = await findSong('밤편지', 'IU');
  // The services answer 503 now and then; try each call again a few times.
  const again = async <T>(work: () => Promise<T>): Promise<T> => {
    for (let n = 1; ; n++) {
      try { return await work(); } catch (error) { if (n >= 4) throw error; }
    }
  };
  await again(() => sources.searchRecordings('Supernova aespa', call));
  await again(() => sources.similarRecordings(supernova, call));
  await again(() => sources.similarRecordings(bampyeonji, call));
  await again(() => sources.recordingMetadata([supernova, bampyeonji, '00000000-0000-4000-8000-000000000000'], call));
  await again(() => sources.popularity([supernova, bampyeonji], call));
  const aespa = (await again(() => sources.searchArtists('aespa', call)))[0]!;
  await again(() => sources.similarArtists(aespa.id, call));
  await again(() => sources.artistRecordings(aespa.id, call));
  const name = (entry: { url: string; body: unknown }, index: number) => {
    const u = entry.url;
    if (u.includes('recording-search')) return 'recording-search';
    if (u.includes('similar-recordings')) return (entry.body as { recording_mbids: string[] }[])[0]!.recording_mbids[0] === bampyeonji ? 'similar-recordings-empty' : 'similar-recordings';
    if (u.includes('similar-artists')) return 'similar-artists';
    if (u.includes('metadata/recording')) return 'metadata-recording';
    if (u.includes('popularity')) return 'popularity-recording';
    if (u.includes('/artist?')) return 'musicbrainz-artist';
    if (u.includes('/recording?')) return 'musicbrainz-recording';
    return `other-${index}`;
  };
  const written = new Set<string>();
  seen.forEach((entry, index) => {
    const file = name(entry, index);
    if (written.has(file)) return;
    written.add(file);
    writeFileSync(`${out}/${file}.json`, JSON.stringify({ request: { url: entry.url, body: entry.body }, response: entry.response }) + '\n');
  });
  pools.forEach((entry, index) => writeFileSync(`${out}/pools/scenario-${index + 1}.json`, JSON.stringify(entry) + '\n'));
  console.log(`\nrecorded ${written.size} responses and ${pools.length} pools in test/fixtures/api/`);
}
