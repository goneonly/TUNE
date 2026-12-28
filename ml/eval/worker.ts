// One of the worker threads of ml/eval/run.ts: takes a part of the cases and one kind of work at a time.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { openDb } from '../../server/db.ts';
import { createPoolService } from '../../server/pool.ts';
import { readAll } from './data.ts';
import type { Case, OutSong, Vectors } from './data.ts';
import { evalCatalog } from './db.ts';
import { buildPool, datasetOf, historyOf, removedOf, songBook } from './pools.ts';
import type { Cut, StoredPool } from './pools.ts';
import { scoreCase, tuneMixed, tunePresent, widenCase } from './score.ts';
import type { Frozen, Wide } from './score.ts';

export interface WorkerData { out: string; dbFile: string; genreSeeds: Record<string, string[]> }
export type Work = { cases: Case[]; cut: Cut; file: string } & (
  | { kind: 'pools' }
  | { kind: 'present' }
  | { kind: 'mixed'; vectors: Vectors }
  | { kind: 'score'; frozen: Frozen | null; vectors: Vectors[] }
  | { kind: 'wide'; vectors: Vectors; choices: Wide[] });
export interface PoolStats { cases: number; removed: number; mostRemoved: number; songs: number; edges: number; degraded: number; asked: string[] }

const { out, dbFile, genreSeeds } = workerData as WorkerData;
const book = songBook(await readAll<OutSong>(`${out}/songs.jsonl`));

let store: ReturnType<typeof openDb> | undefined; // open until the thread ends; the comparison never writes to it

async function pools(work: Work): Promise<PoolStats> {
  store ??= openDb(dbFile);
  const { catalog, asked } = evalCatalog(store, genreSeeds);
  const service = createPoolService(catalog);
  const stats: PoolStats = { cases: work.cases.length, removed: 0, mostRemoved: 0, songs: 0, edges: 0, degraded: 0, asked };
  const made: StoredPool[] = [];
  for (const row of work.cases) {
    const history = historyOf(row, work.cut);
    const removed = removedOf(row, history);
    const pool = await buildPool(service, book, history, removed);
    const gone = new Set(removed);
    if (pool.songs.some((i) => gone.has(book.songs[i]!.id))) throw new Error(`case ${row.case}: a removed song is in the pool`);
    stats.removed += removed.length;
    stats.mostRemoved = Math.max(stats.mostRemoved, removed.length);
    stats.songs += pool.songs.length;
    stats.edges += pool.edges.length / 3;
    stats.degraded += Number(pool.degraded);
    made.push(pool);
  }
  // Background work of the last pool has had its chance to ask before this is counted.
  await new Promise((resolve) => setTimeout(resolve, 20));
  writeFileSync(`${work.file}.part`, JSON.stringify(made));
  renameSync(`${work.file}.part`, work.file);
  return stats;
}

async function run(work: Work): Promise<unknown> {
  if (work.kind === 'pools') return existsSync(work.file) ? null : pools(work);
  const stored = JSON.parse(readFileSync(work.file, 'utf8')) as StoredPool[];
  return work.cases.map((row, i) => {
    const dataset = datasetOf(stored[i]!, book);
    const history = historyOf(row, work.cut);
    const targets = new Set(row.targets);
    switch (work.kind) {
      case 'present': return tunePresent(dataset, history, targets);
      case 'mixed': return tuneMixed(dataset, history, targets, work.vectors, book);
      case 'score': return scoreCase({ ...row, case: String(row.case) }, dataset, history, work.frozen, work.vectors, book);
      case 'wide': return widenCase(targets, dataset, history, work.vectors, book, work.choices, removedOf(row, history));
      default: throw new Error('unknown work');
    }
  });
}

parentPort!.on('message', (work: Work) => {
  run(work).then((result) => parentPort!.postMessage({ result }), (error: unknown) => parentPort!.postMessage({ error: String((error as Error).stack ?? error) }));
});
parentPort!.postMessage({ ready: true });
