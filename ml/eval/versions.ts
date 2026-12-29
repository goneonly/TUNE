// Two versions of the model and its ranking against each other, on people that neither has learned from (docs/impl/dl/korean.md).
//   node ml/eval/versions.ts [--limit=60] --data=DIR --cases=DIR --old=MODEL.bin,RANKING.json --new=MODEL.bin,RANKING.json
// --data: the common songs and lists (out/songs.jsonl, eval.db). Several cuts of one person count as one: their average.
import { readFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { DEFAULT_SETTINGS, NO_TASTE } from '../../src/core/index.ts';
import { openDb } from '../../server/db.ts';
import { createPoolService } from '../../server/pool.ts';
import { loadRanking } from '../../server/ranking.ts';
import { openModel } from '../../server/taste-model.ts';
import { lines, readAll } from './data.ts';
import type { Case, OutSong } from './data.ts';
import { evalCatalog } from './db.ts';
import { formula } from './methods.ts';
import { bootstrap, ceiling, mean, median, ndcg } from './metrics.ts';
import { historyOf, removedOf } from './pools.ts';

type Row = Omit<Case, 'split'> & { person: number; heard: string[] };
const WORLDS = ['live', 'full'] as const;
const SIDES = ['old', 'new'] as const;
interface Seen { ndcg: number; hit: number; ceiling: number; koreanTargets: number; heardArtist: number; korean: number; listens: number[] }
interface Out { person: number; share: number; seen: Record<string, Seen> }
const THREADS = 6;

if (!isMainThread) {
  const { rows, data, versions } = workerData as { rows: Row[]; data: string; versions: Record<string, [string, string]> };
  const songs = new Map<string, { korean: boolean; artist: string; listens: number }>();
  for await (const song of lines<OutSong>(`${data}/out/songs.jsonl`)) songs.set(song.id, { korean: song.region === 'KR', artist: song.artists[0]?.id ?? song.artist, listens: song.listens });
  const { catalog } = evalCatalog(openDb(`${data}/eval.db`), JSON.parse(readFileSync(`${data}/genre-seeds.json`, 'utf8')) as Record<string, string[]>);
  const loaded = Object.entries(versions).map(([side, [file, weights]]) => {
    const ranking = loadRanking(weights, {}, () => {});
    if (!ranking) throw new Error(`${weights} does not load`);
    return { side, ranking, model: openModel(readFileSync(file)) };
  });
  // One service whose model is changed between two pools: the next pool ends what the server prepares after an answer. With a service each,
  // that work would go on, and would write into `asked` of another pool.
  let asked = new Set<string>();
  let now = loaded[0]!;
  let young = false;
  const service = createPoolService({
    ...catalog, get model() { return now.model; }, get ranking() { return now.ranking; },
    // Lets go of what the pool before left to do after its answer; that ended when this pool began. Without a pause it piles up, some MB each.
    loadListens: async (...args) => { await new Promise((resolve) => { setImmediate(resolve); }); return catalog.loadListens(...args); },
    cachedSimilar: (id) => { asked.add(id); return catalog.cachedSimilar(id); },
    db: { ...catalog.db, listsOf: (ids) => catalog.db.listsOf(young ? ids.filter((id) => asked.has(id)) : ids) },
  });
  const out: Out[] = [];
  for (const row of rows) {
    const history = historyOf(row, 'full');
    const removed = removedOf(row, history);
    const targets = new Set(row.targets);
    const artists = new Set(history.map((id) => songs.get(id)!.artist));
    const seen: Out['seen'] = {};
    for (const world of WORLDS) for (const version of loaded) {
      const kind = `${world} ${version.side}`;
      asked = new Set();
      now = version;
      young = world === 'live';
      const pool = await service.build({ taste: NO_TASTE, history, removed }, new AbortController().signal);
      const picks = formula({ nodes: pool.songs, edges: pool.edges, relations: pool.relations ?? [], listenCounts: pool.listenCounts, prior: pool.prior }, history, DEFAULT_SETTINGS);
      const of = picks.map((id) => songs.get(id)!);
      seen[kind] = {
        ndcg: ndcg(picks, targets), hit: Number(picks.some((id) => targets.has(id))), ceiling: ceiling(pool.songs.map((song) => song.id).filter((id) => !history.includes(id)), targets),
        koreanTargets: picks.filter((id) => targets.has(id) && songs.get(id)!.korean).length, heardArtist: of.filter((s) => artists.has(s.artist)).length, korean: of.filter((s) => s.korean).length, listens: of.map((s) => s.listens),
      };
    }
    out.push({ person: row.person, share: history.filter((id) => songs.get(id)!.korean).length / history.length, seen });
  }
  parentPort!.postMessage(out);
} else {
  const flag = (name: string) => process.argv.find((f) => f.startsWith(`--${name}=`))!.slice(name.length + 3);
  const dir = flag('cases');
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${dir}/work/heard.jsonl`)).map((r) => [r.case, r.heard]));
  const rows = (await readAll<Row>(`${dir}/out/cases.jsonl`)).map((r) => ({ ...r, heard: heard.get(r.case)! }));
  const limit = process.argv.find((f) => f.startsWith('--limit='))?.slice(8);
  if (limit) rows.splice(Number(limit));
  const versions = Object.fromEntries(SIDES.map((side) => [side, flag(side).split(',')]));
  // Held open meanwhile: SQLite locks the file for a moment whenever the last connection closes.
  const holder = openDb(`${flag('data')}/eval.db`);
  const all = (await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise<Out[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { rows: rows.filter((_, k) => k % THREADS === i), data: flag('data'), versions } });
    worker.on('message', (part: Out[]) => { resolve(part); void worker.terminate(); });
    worker.on('error', reject);
  })))).flat();
  holder.close();
  const byPerson = Map.groupBy(all, (o) => o.person);
  const people = [...byPerson.values()];
  const groups: [string, Out[][]][] = [['everyone', people],
    ...[0.05, 0.2, 0.5].map((least): [string, Out[][]] => [`Korean >= ${100 * least}%`, people.filter((own) => mean(own.map((o) => o.share)) >= least)])];
  for (const [name, some] of groups) {
    console.log(`\n${name}: ${some.length} people, ${some.flat().length} cases`);
    for (const world of WORLDS) {
      const of = (side: string, key: Exclude<keyof Seen, 'listens'>) => some.map((own) => mean(own.map((o) => o.seen[`${world} ${side}`]![key])));
      for (const side of SIDES) {
        const m = (key: Exclude<keyof Seen, 'listens'>) => mean(of(side, key));
        console.log(`  ${world} ${side}  NDCG@5 ${m('ndcg').toFixed(4)}  any hit ${(100 * m('hit')).toFixed(1)}%  in the pool ${(100 * m('ceiling')).toFixed(2)}%  Korean ${m('korean').toFixed(2)} of 5 (right ${m('koreanTargets').toFixed(3)})  heard artists ${m('heardArtist').toFixed(2)}  median listens ${median(some.flat().flatMap((o) => o.seen[`${world} ${side}`]!.listens))}`);
      }
      const olds = of('old', 'ndcg');
      const d = bootstrap(of('new', 'ndcg').map((x, i) => x - olds[i]!), 4000);
      console.log(`  ${world} new - old, NDCG@5: ${d.mean.toFixed(4)} (${d.low.toFixed(4)} .. ${d.high.toFixed(4)})`);
    }
  }
}
