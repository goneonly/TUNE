// Checks the server's own pools with the shipped model against those without it (docs/impl/dl/in-app.md).
//   node ml/eval/in-app.ts --cases=DIR [--split=val]     people: the test (or val) cases of DIR (ml/data/new, ml/data)
// off: no model; on: the model finds songs; order: it also changes the order (docs/impl/dl/ranking.md).
// Two worlds: `full`, every co-listen list is stored (like the comparison); `live`, only the lists a pool asks for are there, like on a young server.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { DEFAULT_SETTINGS, NO_TASTE } from '../../src/core/index.ts';
import type { Catalog } from '../../server/catalog.ts';
import { openDb } from '../../server/db.ts';
import { createPoolService } from '../../server/pool.ts';
import { loadRanking } from '../../server/ranking.ts';
import { openModel } from '../../server/taste-model.ts';
import { readAll } from './data.ts';
import type { Case } from './data.ts';
import { evalCatalog } from './db.ts';
import { formula } from './methods.ts';
import { bootstrap, ceiling, mean, ndcg } from './metrics.ts';
import { historyOf, removedOf } from './pools.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
type Row = Case & { heard: string[] };
const KINDS = ['full off', 'full on', 'full order', 'live off', 'live on', 'live order'] as const;
interface Seen { ceiling: number; ndcg: number; learned: number; picked: number; ms: number }
const THREADS = 5;

if (!isMainThread) {
  const rows = workerData as Row[];
  const model = openModel(readFileSync(root('../server/data/taste-model.bin')));
  const db = openDb(root('data/eval.db'));
  const { catalog } = evalCatalog(db, JSON.parse(readFileSync(root('data/genre-seeds.json'), 'utf8')) as Record<string, string[]>);
  let found = new Set<string>();
  const watched = { ...model, find: (...args: Parameters<typeof model.find>) => { const ids = model.find(...args); found = new Set(ids); return ids; } };
  let asked = new Set<string>();
  const young = (own: Catalog): Catalog => ({
    ...own, cachedSimilar: (id) => { asked.add(id); return own.cachedSimilar(id); },
    db: { ...own.db, listsOf: (ids) => own.db.listsOf(ids.filter((id) => asked.has(id))) },
  });
  const on = { ...catalog, model: watched };
  const ranking = loadRanking(root('../server/data/ranking.json'), {}, () => {});
  if (!ranking) throw new Error('no ranking.json');
  const order = { ...on, ranking };
  const services = { 'full off': catalog, 'full on': on, 'full order': order, 'live off': young(catalog), 'live on': young(on), 'live order': young(order) };
  const out: Record<string, Seen>[] = [];
  for (const row of rows) {
    const history = historyOf(row, 'full');
    const removed = removedOf(row, history);
    const targets = new Set(row.targets);
    const seen: Record<string, Seen> = {};
    for (const kind of KINDS) {
      asked = new Set();
      found = new Set();
      const from = performance.now();
      const pool = await createPoolService(services[kind]).build({ taste: NO_TASTE, history, removed }, new AbortController().signal);
      const ms = performance.now() - from;
      const picks = formula({ nodes: pool.songs, edges: pool.edges, relations: pool.relations ?? [], listenCounts: pool.listenCounts, prior: pool.prior }, history, DEFAULT_SETTINGS);
      seen[kind] = {
        ceiling: ceiling(pool.songs.map((song) => song.id).filter((id) => !history.includes(id)), targets), ndcg: ndcg(picks, targets),
        learned: pool.songs.filter((song) => found.has(song.id)).length, picked: picks.filter((id) => found.has(id)).length, ms,
      };
    }
    out.push(seen);
  }
  parentPort!.postMessage(out);
} else {
  const dir = process.argv.find((flag) => flag.startsWith('--cases='))?.slice(8);
  if (!dir) throw new Error('say where the people are: --cases=DIR');
  const split = process.argv.find((flag) => flag.startsWith('--split='))?.slice(8) ?? 'test';
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${dir}/work/heard.jsonl`)).map((r) => [r.case, r.heard]));
  const rows = (await readAll<Case>(`${dir}/out/cases.jsonl`)).filter((r) => r.split === split).map((r) => ({ ...r, heard: heard.get(r.case)! }));
  const size = Math.ceil(rows.length / THREADS);
  const seen = (await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise<Record<string, Seen>[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: rows.slice(i * size, (i + 1) * size) });
    worker.on('message', (part: Record<string, Seen>[]) => { resolve(part); void worker.terminate(); });
    worker.on('error', reject);
  })))).flat();
  for (const kind of KINDS) {
    const of = (key: keyof Seen) => mean(seen.map((s) => s[kind]![key]));
    console.log(kind.padEnd(9), `targets in the pool ${(100 * of('ceiling')).toFixed(2)}%  NDCG@5 ${of('ndcg').toFixed(4)}  learned: in the pool ${of('learned').toFixed(1)}, of the five ${of('picked').toFixed(2)}  ${of('ms').toFixed(0)} ms`);
  }
  for (const world of ['full', 'live']) for (const [a, b] of [['on', 'off'], ['order', 'on']]) for (const key of ['ceiling', 'ndcg'] as const) {
    const { mean: middle, low, high } = bootstrap(seen.map((s) => s[`${world} ${a}`]![key] - s[`${world} ${b}`]![key]));
    console.log(`${world} ${a} - ${b}, ${key}: ${middle.toFixed(4)} (${low.toFixed(4)} .. ${high.toFixed(4)})`);
  }
}
