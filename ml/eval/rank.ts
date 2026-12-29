// The signals of every song of a pool, to learn the choice of the five songs from (docs/impl/dl/ranking.md). ml/rank.py reads them.
//   node ml/eval/rank.ts --cases=DIR --split=train|val|test --world=live|full --out=NAME [--cut=last3|last10] [--data=ml/data] [--model=server/data/taste-model.bin]
//   -> ml/data/ranking/NAME.{json,x.f32,sim.f32}
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { cleanHistory, DEFAULT_SETTINGS, NO_FEEDBACK, vectorizeTags } from '../../src/core/index.ts';
import { NO_TASTE } from '../../src/core/index.ts';
import type { Dataset } from '../../src/core/index.ts';
import { buildGraph } from '../../src/core/graph.ts';
import { listenInfluence, recommend } from '../../src/core/recommend.ts';
import { cosine, norm } from '../../src/core/tags.ts';
import type { Catalog } from '../../server/catalog.ts';
import { openDb } from '../../server/db.ts';
import { createPoolService } from '../../server/pool.ts';
import { openModel } from '../../server/taste-model.ts';
import { lines, readAll } from './data.ts';
import type { Case, OutSong } from './data.ts';
import { evalCatalog } from './db.ts';
import { ndcg } from './metrics.ts';
import { historyOf, removedOf } from './pools.ts';
import type { Cut } from './pools.ts';

export const SIGNALS = ['walk', 'average', 'nearest', 'latest', 'listens', 'artist', 'artistHeard', 'found', 'tags', 'joined', 'korean', 'learned'] as const;
const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
type Row = Omit<Case, 'split'> & { split: string; heard: string[]; person?: number };
const THREADS = 6;
interface Out { case: Case['case']; person: number; n: number; targets: number; hits: number[]; listens: number[]; now: number; picks: number[]; korean: boolean; x: Float32Array; sim: Float32Array }

async function work(rows: Row[], world: string, cut: Cut, data: string, file: string): Promise<Out[]> {
  const model = openModel(readFileSync(file));
  const korean = new Set<string>();
  for await (const song of lines<OutSong>(`${data}/out/songs.jsonl`)) if (song.region === 'KR') korean.add(song.id);
  const { catalog } = evalCatalog(openDb(`${data}/eval.db`), JSON.parse(readFileSync(`${data}/genre-seeds.json`, 'utf8')) as Record<string, string[]>);
  let found: string[] = [];
  let asked = new Set<string>();
  const own: Catalog = { ...catalog, model: { ...model, find: (...args) => (found = model.find(...args)) } };
  const live: Catalog = { ...own, cachedSimilar: (id) => { asked.add(id); return own.cachedSimilar(id); }, db: { ...own.db, listsOf: (ids) => own.db.listsOf(ids.filter((id) => asked.has(id))) } };
  const service = createPoolService(world === 'live' ? live : own);
  const out: Out[] = [];
  for (const row of rows) {
    const history = historyOf(row, cut);
    asked = new Set();
    found = [];
    const pool = await service.build({ taste: NO_TASTE, history, removed: removedOf(row, history) }, new AbortController().signal);
    const dataset: Dataset = { nodes: pool.songs, edges: pool.edges, relations: pool.relations ?? [], listenCounts: pool.listenCounts };
    const vectors = vectorizeTags(dataset.nodes);
    const graph = buildGraph(dataset, vectors);
    const inside = new Map(dataset.nodes.map((song) => [song.id, song]));
    const heard = cleanHistory(history, inside);
    let walked: ReadonlyMap<string, number> = new Map();
    const result = recommend(graph, new Map(), [], heard, DEFAULT_SETTINGS, NO_FEEDBACK, null, null, null, (scores) => { walked = scores; });
    const listened = new Set(heard);
    const songs = dataset.nodes.filter((song) => !listened.has(song.id) && walked.get(song.id)! > 0)
      .sort((a, b) => (a.id < b.id ? -1 : 1)); // songs with the same score are chosen in this order
    const n = songs.length;
    const best = Math.max(...songs.map((song) => walked.get(song.id)!));
    const influence = listenInfluence(history, DEFAULT_SETTINGS.d);
    const total = [...influence.values()].reduce((a, b) => a + b, 0);
    const latest = [...new Set([...history].reverse())];
    // As in server/ranking.ts: a song that the model does not know gets the average of the others.
    const filled = (near: (id: string) => number | undefined) => {
      const values = songs.map((song) => near(song.id));
      const known = values.filter((v) => v !== undefined);
      const usual = known.reduce((a, b) => a + b, 0) / (known.length || 1);
      return values.map((v) => v ?? usual);
    };
    const none = () => undefined;
    const all = filled(model.nearTo(influence) ?? none);
    const three = filled(model.nearTo(latest.slice(0, 3).map((id) => [id, 1] as const)) ?? model.nearTo(influence) ?? none);
    const singles = latest.slice(0, 12).flatMap((id) => model.nearTo([[id, 1]]) ?? []);
    const nearest = filled((id) => (model.has(id) ? Math.max(0, ...singles.map((one) => one(id) ?? 0)) : undefined));
    const profile = new Map<string, number>();
    const byArtist = new Map<string, number>();
    let koreanShare = 0;
    for (const [id, w] of influence) {
      const song = inside.get(id);
      if (korean.has(id)) koreanShare += w / total;
      if (!song) continue;
      byArtist.set(song.artists[0]!.id, (byArtist.get(song.artists[0]!.id) ?? 0) + w / total);
      const vector = vectors.get(id)!;
      const length = norm(vector);
      if (length > 0) for (const [tag, v] of vector) profile.set(tag, (profile.get(tag) ?? 0) + (w * v) / length);
    }
    const logs = songs.map((song) => Math.log(dataset.listenCounts![song.id]!));
    const middle = logs.reduce((a, b) => a + b, 0) / n;
    const spread = Math.sqrt(logs.reduce((a, b) => a + (b - middle) ** 2, 0) / n) || 1;
    const rankOf = new Map(found.map((id, i) => [id, i]));
    const joined = new Set(dataset.edges.flatMap((edge) => [edge.source, edge.target]));
    const x = new Float32Array(n * SIGNALS.length);
    songs.forEach(({ id, artists, region }, i) => x.set([
      Math.log(walked.get(id)! / best), all[i]!, nearest[i]!, three[i]!, (logs[i]! - middle) / spread,
      byArtist.get(artists[0]!.id) ?? 0, byArtist.has(artists[0]!.id) ? 1 : 0, rankOf.has(id) ? 1 - rankOf.get(id)! / 100 : 0, cosine(profile, vectors.get(id)!), joined.has(id) ? 1 : 0,
      region === 'KR' ? koreanShare : 0, model.has(id) ? 1 : 0,
    ], i * SIGNALS.length));
    const sim = new Float32Array(n * n);
    const place = songs.map((song) => graph.index.get(song.id)!);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const [a, b] = [place[i]!, place[j]!];
      if (i !== j) sim[i * n + j] = Math.max(graph.hasTags[a] && graph.hasTags[b] ? graph.tagSim(a, b) : graph.coListen(a, b), graph.relation(a, b)?.value ?? 0);
    }
    const targets = new Set(row.targets);
    const where = new Map(songs.map((song, i) => [song.id, i]));
    const picks = result.recommendations.map((r) => r.id);
    out.push({
      case: row.case, person: row.person ?? Number(row.case), n, targets: targets.size, hits: songs.flatMap((song, i) => (targets.has(song.id) ? [i] : [])),
      listens: songs.map((song) => dataset.listenCounts![song.id]!), now: ndcg(picks, targets), picks: picks.map((id) => where.get(id)!), korean: row.targets.some((id) => korean.has(id)), x, sim,
    });
  }
  return out;
}

if (!isMainThread) {
  const { rows, world, cut, data, file } = workerData as { rows: Row[]; world: string; cut: Cut; data: string; file: string };
  parentPort!.postMessage(await work(rows, world, cut, data, file));
} else {
  const flag = (name: string) => process.argv.find((f) => f.startsWith(`--${name}=`))!.split('=')[1]!;
  const other = (name: string, usual: string) => process.argv.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3) ?? usual;
  const data = other('data', root('data'));
  const model = other('model', root('../server/data/taste-model.bin'));
  const dir = flag('cases');
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${dir}/work/heard.jsonl`)).map((r) => [r.case, r.heard]));
  const rows = (await readAll<Row>(`${dir}/out/cases.jsonl`)).filter((r) => r.split === flag('split')).map((r) => ({ ...r, heard: heard.get(r.case)! }));
  // Every sixth case to the same thread: the cuts are spread evenly.
  const parts = await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise<Out[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { rows: rows.filter((_, k) => k % THREADS === i), world: flag('world'), cut: other('cut', 'full') as Cut, data, file: model } });
    worker.on('message', (part: Out[]) => { resolve(part); void worker.terminate(); });
    worker.on('error', reject);
  })));
  const all = parts.flat();
  const file = root(`data/ranking/${flag('out')}`);
  mkdirSync(root('data/ranking'), { recursive: true });
  const bytes = (key: 'x' | 'sim') => Buffer.concat(all.map((o) => Buffer.from(o[key].buffer, o[key].byteOffset, o[key].byteLength)));
  writeFileSync(`${file}.x.f32`, bytes('x'));
  writeFileSync(`${file}.sim.f32`, bytes('sim'));
  writeFileSync(`${file}.json`, JSON.stringify({ signals: SIGNALS, lambda: DEFAULT_SETTINGS.lambda, cases: all.map(({ x: _x, sim: _sim, ...rest }) => rest) }));
  console.log(flag('out'), all.length, 'cases, NDCG@5 now', (all.reduce((sum, o) => sum + o.now, 0) / all.length).toFixed(4), 'songs per case', (all.reduce((sum, o) => sum + o.n, 0) / all.length).toFixed(1));
}
