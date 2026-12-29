// The comparison of docs/impl/dl/candidates.md: the present pool against a pool whose last places go to songs found by the vectors.
//   node ml/eval/candidates.ts tune                 choices by val -> ml/runs/candidates-val.json
//   node ml/eval/candidates.ts final --cases=DIR    new people, once -> ml/runs/candidates-final.json
// Needs the steps db and pools of run.ts. --pools=NAME: the folder in ml/data/pools (the newest one by default).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { DEFAULT_SETTINGS } from '../../src/core/index.ts';
import { openDb } from '../../server/db.ts';
import { readAll, readVectors } from './data.ts';
import type { Case, OutSong } from './data.ts';
import { candidatesOf, formula } from './methods.ts';
import { bootstrap, ceiling, mean, median, ndcg } from './metrics.ts';
import { datasetOf, historyOf, removedOf, songBook } from './pools.ts';
import type { StoredPool } from './pools.ts';
import { joining, nearness, shelfOf, staying, widerDataset } from './wider.ts';
import type { Choice, Way } from './wider.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const OUT = root('data/out');
const NAME = 'item2vec';
const SEEDS = [1, 2, 3];
const THREADS = 6;
const PLACES = [15, 30, 60];
const WAYS: Way[] = ['average', 'nearest', 'sum'];
const FAME = [0, 0.2, 0.4, 0.8];
const SHARES = [0, 0.25, 0.5, 1];
const GRID: Choice[] = PLACES.flatMap((places) => WAYS.flatMap((way) => FAME.map((popular) => ({ places, way, popular }))));

type Row = Case & { heard: string[] };
interface Item { row: Row; pool: StoredPool }
type Work = { kind: 'grid' } | { kind: 'shares'; choice: Choice } | { kind: 'score'; choice: Choice; share: number };
interface Picked { ndcg: number; hits: number; fromNew: number; listens: number[]; picks: string[] }
interface Scored { krAny: boolean; base: Picked & { ceiling: number }; fame: Picked & { ceiling: number }; wide: (Picked & { ceiling: number })[]; ms: number }

async function work(items: Item[], task: Work): Promise<unknown[]> {
  const book = songBook(await readAll<OutSong>(`${OUT}/songs.jsonl`));
  const shelf = shelfOf(book);
  const db = openDb(root('data/eval.db'));
  const vectors = (task.kind === 'score' ? SEEDS : [1]).map((seed) => readVectors(OUT, NAME, seed));
  const everything = new Float32Array(book.songs.length).fill(1);
  return items.map(({ row, pool }) => {
    const dataset = datasetOf(pool, book);
    const history = historyOf(row, 'full');
    const removed = removedOf(row, history);
    const targets = new Set(row.targets);
    const holds = (added: number[]) => ceiling([
      ...staying(dataset, history, added.length).map((i) => dataset.nodes[i]!.id), ...added.map((r) => book.songs[r]!.id)].filter((id) => !history.includes(id)), targets);
    if (task.kind === 'grid') {
      const nears = new Map(WAYS.map((way) => [way, nearness(vectors[0]!, book, history, way)]));
      const lists = new Map(WAYS.flatMap((way) => FAME.map((popular) =>
        [`${way} ${popular}`, joining(dataset, history, removed, nears.get(way)!, popular, Math.max(...PLACES), book, shelf)] as const)));
      const fame = joining(dataset, history, removed, everything, 1, Math.max(...PLACES), book, shelf);
      return [holds([]), ...PLACES.map((places) => holds(fame.slice(0, places))), ...GRID.map(({ places, way, popular }) => holds(lists.get(`${way} ${popular}`)!.slice(0, places)))];
    }
    const { places, way, popular } = task.choice;
    const pick = (added: number[], share: number, own = vectors[0]!): Picked => {
      const data = widerDataset(dataset, history, added, share, own, book, (ids) => db.listsOf(ids));
      const picks = formula(data, history, DEFAULT_SETTINGS);
      if (picks.some((id) => row.heard.includes(id))) throw new Error(`case ${row.case}: a heard song was recommended`);
      const fresh = new Set(added.map((r) => book.songs[r]!.id));
      return {
        ndcg: ndcg(picks, targets), hits: picks.filter((id) => targets.has(id)).length, fromNew: picks.filter((id) => fresh.has(id)).length,
        listens: picks.map((id) => book.songs[book.index.get(id)!]!.listens), picks,
      };
    };
    const found = (own: (typeof vectors)[number]) => joining(dataset, history, removed, nearness(own, book, history, way), popular, places, book, shelf);
    if (task.kind === 'shares') { const added = found(vectors[0]!); return SHARES.map((share) => pick(added, share).ndcg); }
    const fame = joining(dataset, history, removed, everything, 1, places, book, shelf);
    const started = performance.now();
    const added = vectors.map(found);
    const ms = (performance.now() - started) / vectors.length;
    return {
      krAny: row.targets.some((id) => book.songs[book.index.get(id)!]!.region === 'KR'), ms,
      base: { ...pick([], 0), ceiling: holds([]) }, fame: { ...pick(fame, 0), ceiling: holds(fame) },
      wide: vectors.map((own, i) => ({ ...pick(added[i]!, task.share, own), ceiling: holds(added[i]!) })),
    } satisfies Scored;
  });
}

async function inParallel<T>(items: Item[], task: Work): Promise<T[]> {
  const size = Math.ceil(items.length / THREADS);
  const parts = await Promise.all(Array.from({ length: Math.ceil(items.length / size) }, (_, i) => new Promise<T[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { items: items.slice(i * size, (i + 1) * size), task } });
    worker.on('message', (rows: T[]) => { resolve(rows); void worker.terminate(); });
    worker.on('error', reject);
  })));
  return parts.flat();
}

const flag = (name: string) => process.argv.find((f) => f.startsWith(`--${name}=`))?.split('=')[1];

async function itemsOf(split: 'val' | 'test', dir: string, pools: string): Promise<Item[]> {
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${dir}/work/heard.jsonl`)).map((r) => [r.case, r.heard]));
  const rows = (await readAll<Case>(`${dir}/out/cases.jsonl`)).filter((r) => r.split === split).map((r) => ({ ...r, heard: heard.get(r.case)! }));
  const files = readdirSync(pools).map((name) => ({ name, match: new RegExp(`^${split}-full-(\\d+)-\\d+\\.json$`).exec(name) })).filter((f) => f.match)
    .sort((a, b) => Number(a.match![1]) - Number(b.match![1]));
  const stored = files.flatMap(({ name }) => JSON.parse(readFileSync(`${pools}/${name}`, 'utf8')) as StoredPool[]);
  if (stored.length !== rows.length) throw new Error(`${stored.length} pools for ${rows.length} cases`);
  return rows.map((row, i) => ({ row, pool: stored[i]! }));
}

const newest = (dir: string) => readdirSync(dir).map((name) => `${dir}/${name}`).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]!;
const columns = (rows: number[][]) => rows[0]!.map((_, k) => mean(rows.map((row) => row[k]!)));

function report(title: string, rows: Scored[]) {
  const wide = (row: Scored, key: 'ndcg' | 'ceiling' | 'hits' | 'fromNew') => mean(row.wide.map((w) => w[key]));
  const line = (name: string, of: (row: Scored) => Picked[], hold: (row: Scored) => number) => ({
    name, ceiling: mean(rows.map(hold)), ndcg: mean(rows.flatMap((r) => of(r).map((p) => p.ndcg))), anyHit: mean(rows.flatMap((r) => of(r).map((p) => Number(p.hits > 0)))),
    fromNew: mean(rows.flatMap((r) => of(r).map((p) => p.fromNew))), medianListens: median(rows.flatMap((r) => of(r).flatMap((p) => p.listens))),
    differentSongs: mean(of(rows[0]!).map((_, i) => new Set(rows.flatMap((r) => of(r)[i]!.picks)).size)),
  });
  const result = {
    title, people: rows.length,
    lines: [line('present', (r) => [r.base], (r) => r.base.ceiling), line('popular songs added', (r) => [r.fame], (r) => r.fame.ceiling), line('found by vectors', (r) => r.wide, (r) => wide(r, 'ceiling'))],
    ndcgPerSeed: SEEDS.map((_, i) => mean(rows.map((r) => r.wide[i]!.ndcg))),
    ceiling: bootstrap(rows.map((r) => wide(r, 'ceiling') - r.base.ceiling)), ndcg: bootstrap(rows.map((r) => wide(r, 'ndcg') - r.base.ndcg)),
    againstPopular: { ceiling: bootstrap(rows.map((r) => wide(r, 'ceiling') - r.fame.ceiling)), ndcg: bootstrap(rows.map((r) => wide(r, 'ndcg') - r.fame.ndcg)) },
    peopleBetter: rows.filter((r) => wide(r, 'ndcg') > r.base.ndcg + 1e-9).length, peopleWorse: rows.filter((r) => wide(r, 'ndcg') < r.base.ndcg - 1e-9).length,
    searchMs: median(rows.map((r) => r.ms)),
  };
  console.log(JSON.stringify(result, (_, v: unknown) => (typeof v === 'number' ? Number(v.toFixed(5)) : v), 1));
  return result;
}
const both = (rows: Scored[]) => [report('all', rows), report('heard Korean songs', rows.filter((r) => r.krAny))];

async function tune() {
  const items = await itemsOf('val', root('data'), flag('pools') ?? newest(root('data/pools')));
  const values = columns(await inParallel<number[]>(items, { kind: 'grid' }));
  const [present, ...rest] = values;
  const popular = rest.slice(0, PLACES.length);
  const grid = GRID.map((choice, i) => ({ ...choice, ceiling: rest[PLACES.length + i]! }));
  const choice = grid.reduce((best, x) => (x.ceiling > best.ceiling + 1e-12 ? x : best));
  console.log(`targets in the pool: present ${present!.toFixed(4)}, popular songs added ${PLACES.map((p, i) => `${p}: ${popular[i]!.toFixed(4)}`).join(', ')}`);
  for (const g of [...grid].sort((a, b) => b.ceiling - a.ceiling)) console.log(`${g.ceiling.toFixed(4)} places ${g.places} ${g.way} popular ${g.popular}`);
  const shares = columns(await inParallel<number[]>(items, { kind: 'shares', choice }));
  const share = SHARES[shares.reduce((best, x, i) => (x > shares[best]! + 1e-12 ? i : best), 0)]!;
  console.log('NDCG per share', SHARES.map((s, i) => `${s}: ${shares[i]!.toFixed(4)}`).join(', '));
  const val = both(await inParallel<Scored>(items, { kind: 'score', choice, share }));
  writeFileSync(root('runs/candidates-val.json'), JSON.stringify({ present, popular, grid, choice, shares, share, val }, null, 1));
}

async function final() {
  const file = root('runs/candidates-final.json');
  if (existsSync(file)) throw new Error('ml/runs/candidates-final.json is there: it has been measured already');
  const dir = flag('cases');
  if (!dir) throw new Error('say where the new people are: --cases=DIR');
  const { choice, share } = JSON.parse(readFileSync(root('runs/candidates-val.json'), 'utf8')) as { choice: Choice; share: number };
  const rows = await inParallel<Scored>(await itemsOf('test', dir, flag('pools') ?? newest(`${dir}/pools`)), { kind: 'score', choice, share });
  writeFileSync(file, JSON.stringify({ choice, share, result: both(rows), rows }, null, 1));
}

if (!isMainThread) {
  const { items, task } = workerData as { items: Item[]; task: Work };
  parentPort!.postMessage(await work(items, task));
} else if (process.argv[2] === 'tune') await tune();
else if (process.argv[2] === 'final') await final();
else { console.error('Steps: tune, final'); process.exitCode = 1; }
