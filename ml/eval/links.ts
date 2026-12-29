// How to join the songs that the model found to the others, on a server that has few co-listen lists (docs/impl/dl/in-app.md).
//   node ml/eval/links.ts val                     250 people of val: the choice
//   node ml/eval/links.ts final --cases=DIR --choice=NAME
//
// Rules, written before measuring:
// - The world is `live`: only the lists that a pool asks for itself are there. The present app (`as is`) is the one to beat.
// - A line between two songs gets the weight max(what it has now, gain * cosine of the two vectors). Nothing else changes.
//   found/any: only songs of the model without a list of their own, or every song without one. heard/all: joined to the listens only, or to the whole pool.
// - `lists`: the lists of the songs of the model are there as well. No choice, it shows what waiting for the real lists would bring.
// - The choice is the best NDCG@5 of val. It goes into the app only if it beats `as is` there. Then it is measured once with the people of ml/data/new.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { DEFAULT_SETTINGS, NO_TASTE, vectorizeTags } from '../../src/core/index.ts';
import type { CoListen, Dataset } from '../../src/core/index.ts';
import { buildGraph } from '../../src/core/graph.ts';
import type { Catalog } from '../../server/catalog.ts';
import { openDb } from '../../server/db.ts';
import { createPoolService } from '../../server/pool.ts';
import { openModel } from '../../server/taste-model.ts';
import { lines, readAll, readVectors } from './data.ts';
import type { Case, OutSong } from './data.ts';
import { evalCatalog } from './db.ts';
import { formula } from './methods.ts';
import { bootstrap, mean, ndcg } from './metrics.ts';
import { historyOf, removedOf } from './pools.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const GAINS = [0.2, 0.35, 0.5, 0.65, 0.8];
const CHOICES = ['found', 'any'].flatMap((scope) => ['heard', 'all'].flatMap((to) => GAINS.map((gain) => `${scope} ${to} ${gain}`)));
type Row = Case & { heard: string[] };
interface Seen { ndcg: number; found: number; hit: number }
const THREADS = 6;

async function work(rows: Row[], choices: string[]) {
  const model = openModel(readFileSync(root('../server/data/taste-model.bin')));
  const { info: { dim }, values } = readVectors(root('data/out'), 'item2vec', 1);
  const at = new Map<string, number>();
  for await (const song of lines<OutSong>(root('data/out/songs.jsonl'))) at.set(song.id, at.size);
  const cosine = (a: string, b: string) => {
    const [i, j] = [at.get(a)! * dim, at.get(b)! * dim];
    let sum = 0;
    for (let k = 0; k < dim; k++) sum += values[i + k]! * values[j + k]!;
    return sum;
  };
  const { catalog } = evalCatalog(openDb(root('data/eval.db')), JSON.parse(readFileSync(root('data/genre-seeds.json'), 'utf8')) as Record<string, string[]>);
  let found = new Set<string>();
  let asked = new Set<string>();
  let more = false;
  const base: Catalog = { ...catalog, model: { ...model, find: (...args) => { const ids = model.find(...args); found = new Set(ids); return ids; } } };
  const live: Catalog = {
    ...base, cachedSimilar: (id) => { asked.add(id); return base.cachedSimilar(id); },
    db: { ...base.db, listsOf: (ids) => base.db.listsOf(ids.filter((id) => asked.has(id) || (more && found.has(id)))) },
  };
  const service = createPoolService(live);
  const out: Record<string, Seen>[] = [];
  for (const row of rows) {
    const history = historyOf(row, 'full');
    const request = { taste: NO_TASTE, history, removed: removedOf(row, history) };
    const targets = new Set(row.targets);
    const poolOf = async (): Promise<Dataset> => {
      asked = new Set();
      const pool = await service.build(request, new AbortController().signal);
      return { nodes: pool.songs, edges: pool.edges, relations: pool.relations ?? [], listenCounts: pool.listenCounts };
    };
    const score = (data: Dataset): Seen => {
      const picks = formula(data, history, DEFAULT_SETTINGS);
      return { ndcg: ndcg(picks, targets), found: picks.filter((id) => found.has(id)).length, hit: Number(picks.some((id) => targets.has(id))) };
    };
    more = true;
    const seen: Record<string, Seen> = { lists: score(await poolOf()) };
    more = false;
    const data = await poolOf();
    // What the pool asked for before its lines were drawn; the songs of the model come after that.
    const own = new Set(data.nodes.map((song) => song.id).filter((id) => asked.has(id) && !(found.has(id) && !history.includes(id))));
    seen['as is'] = score(data);
    const heard = new Set(history);
    const graph = buildGraph(data, vectorizeTags(data.nodes));
    const joined = new Set(data.edges.flatMap((edge) => [edge.source, edge.target]));
    const weightNow = (a: string, b: string) => {
      const [i, j] = [graph.index.get(a)!, graph.index.get(b)!];
      const [tags, together] = [graph.tagSim(i, j), graph.coListen(i, j)];
      if (!joined.has(a) || !joined.has(b)) return Math.max(tags, graph.relation(i, j)?.value ?? 0);
      return !graph.hasTags[i] || !graph.hasTags[j] ? together : 0.5 * together + 0.5 * tags;
    };
    const pairs: { a: string; b: string; near: number; now: number }[] = [];
    data.nodes.forEach(({ id: a }) => {
      if (own.has(a)) return;
      for (const { id: b } of data.nodes) {
        if (a === b || (!own.has(b) && b < a)) continue;
        const near = cosine(a, b);
        if (near > 0) pairs.push({ a, b, near, now: weightNow(a, b) });
      }
    });
    for (const choice of choices) {
      const [scope, to, text] = choice.split(' ');
      const gain = Number(text);
      const learned: CoListen[] = pairs.filter(({ a, b, near, now }) => {
        const [fits, fitsToo] = [scope === 'any' || found.has(a), !own.has(b) && (scope === 'any' || found.has(b))];
        return gain * near > now && ((fits && (to === 'all' || heard.has(b))) || (fitsToo && (to === 'all' || heard.has(a))));
      }).map(({ a, b, near }) => ({ source: a, target: b, score: gain * near }));
      seen[choice] = score({ ...data, learned: { pairs: learned, share: 1 } });
    }
    out.push(seen);
  }
  return out;
}

if (!isMainThread) {
  const { rows, choices } = workerData as { rows: Row[]; choices: string[] };
  parentPort!.postMessage(await work(rows, choices));
} else {
  const flag = (name: string) => process.argv.find((f) => f.startsWith(`--${name}=`))?.split('=')[1];
  const split = process.argv[2] === 'final' ? 'test' : 'val';
  const dir = flag('cases') ?? root('data');
  const choices = split === 'test' ? [flag('choice')!] : CHOICES;
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${dir}/work/heard.jsonl`)).map((r) => [r.case, r.heard]));
  const rows = (await readAll<Case>(`${dir}/out/cases.jsonl`)).filter((r) => r.split === split).map((r) => ({ ...r, heard: heard.get(r.case)! }));
  const size = Math.ceil(rows.length / THREADS);
  const seen = (await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise<Record<string, Seen>[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { rows: rows.slice(i * size, (i + 1) * size), choices } });
    worker.on('message', (part: Record<string, Seen>[]) => { resolve(part); void worker.terminate(); });
    worker.on('error', reject);
  })))).flat();
  console.log(`${seen.length} people`);
  const names = ['as is', 'lists', ...choices].map((name) => ({ name, value: mean(seen.map((s) => s[name]!.ndcg)) })).sort((a, b) => b.value - a.value);
  for (const { name, value } of names) {
    const { mean: middle, low, high } = bootstrap(seen.map((s) => s[name]!.ndcg - s['as is']!.ndcg));
    console.log(name.padEnd(16), value.toFixed(4), `any hit ${(100 * mean(seen.map((s) => s[name]!.hit))).toFixed(1)}%`, `found by the model ${mean(seen.map((s) => s[name]!.found)).toFixed(2)}`, `difference ${middle.toFixed(4)} (${low.toFixed(4)} .. ${high.toFixed(4)})`);
  }
}
