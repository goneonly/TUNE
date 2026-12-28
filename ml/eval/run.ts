// The comparison (docs/impl/dl/contract.md, chapter 5). Steps, in this order:
//   node ml/eval/run.ts db              songs and lists of ml/data/out -> ml/data/eval.db
//   node ml/eval/run.ts pools           the pool of every case and history length, kept in ml/data/pools
//   node ml/eval/run.ts base            the methods without training on val
//                                       (before that, ml/data/work/heard.jsonl says which songs are no candidates)
//   node ml/eval/run.ts tune            settings by val, frozen in ml/runs/val.json
//   node ml/eval/run.ts test            the numbers of test, once: ml/runs/test.json
//   node ml/eval/run.ts time            milliseconds of one calculation, on one thread, after tune
//   node ml/eval/run.ts look            three val cases with names, to be read by a person, after tune
// --limit=200 takes only the first cases of a split (a trial; the results get other file names, and test is refused).
// --data=DIR and --runs=DIR: other folders than ml/data and ml/runs, for a rehearsal with made-up data.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { DEFAULT_SETTINGS } from '../../src/core/index.ts';
import { openDb } from '../../server/db.ts';
import { lines, readAll, readVectors, vectorSets } from './data.ts';
import type { Case, OutList, OutSong, Split } from './data.ts';
import { fillDb, genreSeedsOf } from './db.ts';
import { bootstrap, mean, median } from './metrics.ts';
import { candidatesOf, formula, learnedPairs, oldFormula, popular, vectorsOnly } from './methods.ts';
import { CUTS, datasetOf, historyOf, songBook } from './pools.ts';
import type { Cut, StoredPool } from './pools.ts';
import { MIXED_GRID, PRESENT_GRID, WIDE_GRID } from './score.ts';
import type { CaseScores, Frozen, Wide } from './score.ts';
import type { PoolStats, Work, WorkerData } from './worker.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const THREADS = 6;
const CHUNK = 25;
/** A group with fewer cases than this says nothing (contract, chapter 7). */
const ENOUGH = 30;
const [step = '', ...flags] = process.argv.slice(2);
const flag = (name: string) => flags.find((f) => f.startsWith(`--${name}=`))?.split('=')[1];
const DATA = flag('data') ?? root('data');
const RUNS = flag('runs') ?? root('runs');
const OUT = `${DATA}/out`;
const DB = `${DATA}/eval.db`;
const limit = Number(flag('limit') ?? Infinity);
const trial = Number.isFinite(limit) ? `trial-${limit}-` : '';
const started = Date.now();
const say = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(5)}s ${text}`);
const cuts = Object.keys(CUTS) as Cut[];

const digest = (paths: string[]) => {
  const hash = createHash('sha256');
  for (const path of paths) hash.update(readFileSync(path));
  return hash.digest('hex').slice(0, 12);
};
/** Pools depend on the data and on the code that makes them, not on the method. */
const poolKey = () => digest([
  ...['songs', 'lists', 'cases'].map((name) => `${OUT}/${name}.jsonl`), `${DATA}/work/heard.jsonl`,
  ...['pool', 'catalog', 'config', 'db', 'evidence', 'variants'].map((name) => root(`../server/${name}.ts`)),
  root('../scripts/select.mjs'), root('eval/db.ts'), root('eval/pools.ts'),
]);

/** removeHeard false: as if chapter 7 of the contract did not exist; only for the one number on val that shows the difference. */
async function casesOf(split: Split, removeHeard = true): Promise<Case[]> {
  const cases = (await readAll<Case>(`${OUT}/cases.jsonl`)).filter((row) => row.split === split).slice(0, limit);
  if (!removeHeard) return cases;
  const heard = new Map((await readAll<{ case: Case['case']; heard: string[] }>(`${DATA}/work/heard.jsonl`)).map((row) => [row.case, row.heard]));
  return cases.map((row) => {
    const list = heard.get(row.case);
    if (!list) throw new Error(`heard.jsonl does not know case ${row.case}`);
    const all = new Set(list);
    if (row.history.some((id) => !all.has(id)) || row.targets.some((id) => all.has(id))) throw new Error(`case ${row.case}: heard does not fit history and targets`);
    return { ...row, heard: list };
  });
}

/** Runs pieces of work on the threads and gives the answers in the order of the pieces. */
async function inParallel<T>(work: Work[], label: string): Promise<T[]> {
  const data: WorkerData = { out: OUT, dbFile: DB, genreSeeds: JSON.parse(readFileSync(`${DATA}/genre-seeds.json`, 'utf8')) as Record<string, string[]> };
  const results = new Array<T>(work.length);
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(THREADS, work.length) }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: data });
    let current = -1;
    const give = () => {
      if (next >= work.length) { void worker.terminate().then(() => resolve()); return; }
      current = next++;
      worker.postMessage(work[current]);
    };
    worker.on('error', reject);
    worker.on('message', (message: { ready?: true; result?: T; error?: string }) => {
      if (message.error !== undefined) { void worker.terminate(); reject(new Error(message.error)); return; }
      if (!message.ready) {
        results[current] = message.result!;
        done++;
        if (done % Math.max(1, Math.round(work.length / 10)) === 0) say(`${label} ${done}/${work.length}`);
      }
      give();
    });
  })));
  return results;
}

/** The cases of a split in pieces; the file of a piece holds its pools. `extra` says what to do with them. */
function pieces(cases: Case[], split: Split, cut: Cut, extra: object): Work[] {
  const dir = `${DATA}/pools/${poolKey()}`;
  mkdirSync(dir, { recursive: true });
  return Array.from({ length: Math.ceil(cases.length / CHUNK) }, (_, i) => {
    const part = cases.slice(i * CHUNK, (i + 1) * CHUNK);
    return { cases: part, cut, file: `${dir}/${split}-${cut}-${i}-${part.length}${part[0]!.heard ? '' : '-unremoved'}.json`, ...extra } as Work;
  });
}

async function makeDb() {
  const songs = await readAll<OutSong>(`${OUT}/songs.jsonl`);
  for (const end of ['', '-wal', '-shm']) rmSync(DB + end, { force: true });
  const db = openDb(DB);
  say(`filling the store with ${songs.length} songs`);
  say(JSON.stringify(await fillDb(db, songs, lines<OutList>(`${OUT}/lists.jsonl`))));
  db.close();
  const seeds = genreSeedsOf(songs);
  writeFileSync(`${DATA}/genre-seeds.json`, JSON.stringify(seeds));
  say(`genre seeds: ${Object.entries(seeds).map(([genre, ids]) => `${genre} ${ids.length}`).join(', ')}`);
}

async function makePools(splits: Split[], removeHeard = true, wanted = cuts) {
  // Held open meanwhile: SQLite locks the file for a moment whenever the last connection closes.
  const holder = openDb(DB);
  for (const split of splits) {
    const cases = await casesOf(split, removeHeard);
    for (const cut of wanted) {
      const stats = (await inParallel<PoolStats | null>(pieces(cases, split, cut, { kind: 'pools' }), `pools ${split} ${cut}`)).filter((s) => s !== null);
      const sum = (pick: (s: PoolStats) => number) => stats.reduce((total, s) => total + pick(s), 0);
      const made = sum((s) => s.cases);
      if (made === 0) { say(`pools ${split} ${cut}: ${cases.length} cases, all there already`); continue; }
      say(`pools ${split} ${cut}: ${cases.length} cases, ${made} new, songs per pool ${(sum((s) => s.songs) / made).toFixed(1)}, lines ${(sum((s) => s.edges) / made).toFixed(0)}, `
        + `removed ${(sum((s) => s.removed) / made).toFixed(0)} (most ${Math.max(...stats.map((s) => s.mostRemoved))}), degraded ${sum((s) => s.degraded)}, outside requests refused ${sum((s) => s.asked.length)} ${[...new Set(stats.flatMap((s) => s.asked))].join(' ')}`);
    }
  }
  holder.sqlite.close();
}

/** Numbers of one method over some cases. */
function summary(rows: CaseScores[], method: string, songs: OutSong[]) {
  const scored = rows.map((row) => row.methods[method]!);
  const picks = scored.flatMap((s) => s.picks);
  return {
    ndcg: mean(scored.map((s) => s.ndcg)), recall: mean(scored.map((s) => s.recall)),
    anyHit: mean(scored.map((s) => Number(s.recall > 0))), artists: mean(scored.map((s) => s.artists)), likeness: mean(scored.map((s) => s.likeness)),
    medianListens: median(picks.map((i) => songs[i]!.listens)), differentSongs: new Set(picks).size, picks: mean(scored.map((s) => s.picks.length)),
  };
}
type Summary = ReturnType<typeof summary>;

function report(rows: CaseScores[], songs: OutSong[]) {
  const names = Object.keys(rows[0]?.methods ?? {});
  const methods: Record<string, Summary> = {};
  for (const name of names) methods[name] = summary(rows, name, songs);
  // The learned methods: the average over the seeds, and the lowest and highest seed.
  const seeds: Record<string, { average: Summary; ndcgLow: number; ndcgHigh: number }> = {};
  for (const group of ['vectors', 'mixed']) {
    const own = names.filter((name) => name.startsWith(`${group}-s`)).map((name) => methods[name]!);
    if (own.length === 0) continue;
    const average = Object.fromEntries(Object.keys(own[0]!).map((key) => [key, mean(own.map((s) => s[key as keyof Summary]))])) as Summary;
    seeds[group] = { average, ndcgLow: Math.min(...own.map((s) => s.ndcg)), ndcgHigh: Math.max(...own.map((s) => s.ndcg)) };
  }
  const perCase = (row: CaseScores, method: string, key: 'ndcg' | 'recall' | 'artists' | 'likeness') => (method in row.methods ? row.methods[method]![key]
    : mean(names.filter((name) => name.startsWith(`${method}-s`)).map((name) => row.methods[name]![key])));
  const compare = (a: string, b: string, key: Parameters<typeof perCase>[2]) => bootstrap(rows.map((row) => perCase(row, a, key) - perCase(row, b, key)));
  const has = (name: string) => names.some((n) => n === name || n.startsWith(`${name}-s`));
  const differences: Record<string, ReturnType<typeof bootstrap>> = {};
  for (const [a, b] of [['mixed', 'tuned'], ['mixed', 'present'], ['tuned', 'present'], ['vectors', 'tuned'], ['tuned', 'popular']] as const) {
    if (!has(a) || !has(b)) continue;
    for (const key of a === 'mixed' && b === 'tuned' ? ['ndcg', 'recall', 'artists', 'likeness'] as const : ['ndcg'] as const) differences[`${a} - ${b}, ${key}`] = compare(a, b, key);
  }
  return { cases: rows.length, canBeJudged: rows.length >= ENOUGH, pool: mean(rows.map((r) => r.pool)), ceiling: mean(rows.map((r) => r.ceiling)), someTargetInPool: mean(rows.map((r) => Number(r.ceiling > 0))), methods, seeds, differences };
}

function show(title: string, r: ReturnType<typeof report>) {
  say(`${title}: ${r.cases} cases${r.canBeJudged ? '' : ' (TOO FEW: cannot be judged)'}, pool ${r.pool.toFixed(1)}, targets in the pool ${(100 * r.ceiling).toFixed(1)}%, some target ${(100 * r.someTargetInPool).toFixed(1)}%`);
  for (const [name, s] of Object.entries(r.methods)) {
    console.log(`       ${name.padEnd(12)} NDCG ${s.ndcg.toFixed(4)}  recall ${s.recall.toFixed(4)}  hit ${s.anyHit.toFixed(3)}  artists ${s.artists.toFixed(2)}  alike ${s.likeness.toFixed(3)}  listens ${s.medianListens}  songs ${s.differentSongs}`);
  }
  for (const [name, d] of Object.entries(r.differences)) console.log(`       ${name}: ${d.mean.toFixed(4)} (${d.low.toFixed(4)} .. ${d.high.toFixed(4)})`);
}

async function segments(split: Split, frozen: Frozen | null, name: string | null, seeds: number[], songs: OutSong[]) {
  const cases = await casesOf(split);
  const vectors = name === null ? [] : seeds.map((seed) => readVectors(OUT, name, seed));
  const rowsOf: Partial<Record<Cut, CaseScores[]>> = {};
  for (const cut of cuts) rowsOf[cut] = (await inParallel<CaseScores[]>(pieces(cases, split, cut, { kind: 'score', frozen, vectors }), `score ${split} ${cut}`)).flat();
  const all = {
    all: report(rowsOf.full!, songs), kr: report(rowsOf.full!.filter((r) => r.kr), songs), krAny: report(rowsOf.full!.filter((r) => r.krAny), songs),
    notKr: report(rowsOf.full!.filter((r) => !r.krAny), songs),
    last10: report(rowsOf.last10!, songs), last3: report(rowsOf.last3!, songs),
  };
  for (const [title, r] of Object.entries(all)) show(`${split} ${title}`, r);
  return { segments: all, rows: rowsOf };
}

const bestOf = (sums: number[]) => sums.reduce((best, x, i) => (x > sums[best]! + 1e-12 ? i : best), 0);
const averages = (parts: number[][][]) => {
  const rows = parts.flat();
  return (rows[0] ?? []).map((_, k) => mean(rows.map((row) => row[k]!)));
};
const save = (name: string, value: unknown) => {
  mkdirSync(RUNS, { recursive: true });
  writeFileSync(`${RUNS}/${name}`, JSON.stringify(value, null, 1));
  say(`written: ml/runs/${name}`);
};

interface ValFile { frozen: Frozen; name: string; seeds: number[]; wide: Wide }

async function tune() {
  const cases = await casesOf('val');
  const sets = vectorSets(OUT);
  const wanted = flag('name');
  const names = wanted ? [wanted] : [...sets.keys()];
  if (names.length !== 1) throw new Error(`say which vectors with --name=: ${names.join(', ')}`);
  const name = names[0]!;
  const seeds = sets.get(name)!;
  const first = readVectors(OUT, name, seeds[0]!);
  const present = averages(await inParallel(pieces(cases, 'val', 'full', { kind: 'present' }), 'grid of the present formula'));
  const mixed = averages(await inParallel(pieces(cases, 'val', 'full', { kind: 'mixed', vectors: first }), 'grid of the mixed formula'));
  const wide = averages(await inParallel(pieces(cases, 'val', 'full', { kind: 'wide', vectors: first, choices: WIDE_GRID }), 'wider pool'));
  const file = {
    name, seeds, tunedWithSeed: seeds[0]!, cases: cases.length,
    frozen: { present: PRESENT_GRID[bestOf(present)]!, mixed: MIXED_GRID[bestOf(mixed)]! }, wide: WIDE_GRID[bestOf(wide)]!,
    presentGrid: PRESENT_GRID.map((settings, i) => ({ ...settings, ndcg: present[i]! })),
    mixedGrid: MIXED_GRID.map((settings, i) => ({ ...settings, ndcg: mixed[i]! })),
    wideGrid: WIDE_GRID.map((choice, i) => ({ ...choice, ceiling: wide[i]! })),
  } satisfies ValFile & Record<string, unknown>;
  say(`present: ${JSON.stringify(file.frozen.present)} ${Math.max(...present).toFixed(4)}; mixed: ${JSON.stringify(file.frozen.mixed)} ${Math.max(...mixed).toFixed(4)}; wider: ${JSON.stringify(file.wide)}`);
  for (const share of new Set(MIXED_GRID.map((m) => m.share))) {
    say(`best with share ${share}: ${Math.max(...mixed.filter((_, i) => MIXED_GRID[i]!.share === share)).toFixed(4)}`);
  }
  const { segments: val } = await segments('val', file.frozen, name, seeds, await readAll<OutSong>(`${OUT}/songs.jsonl`));
  // Once, on val only: the same settings when songs heard before the history stay candidates.
  await makePools(['val'], false, ['full']);
  const songs = await readAll<OutSong>(`${OUT}/songs.jsonl`);
  const old = pieces(await casesOf('val', false), 'val', 'full', { kind: 'score', frozen: file.frozen, vectors: seeds.map((seed) => readVectors(OUT, name, seed)) });
  const valUnremoved = report((await inParallel<CaseScores[]>(old, 'score without removing')).flat(), songs);
  show('val all, heard songs not removed', valUnremoved);
  save(`${trial}val.json`, { ...file, defaults: DEFAULT_SETTINGS, val, valUnremoved });
}

async function test() {
  if (trial) throw new Error('test is measured once, with all cases');
  if (existsSync(`${RUNS}/test.json`)) throw new Error('ml/runs/test.json is there: test has been measured already');
  const { frozen, name, seeds, wide } = JSON.parse(readFileSync(`${RUNS}/val.json`, 'utf8')) as ValFile;
  const { segments: result, rows } = await segments('test', frozen, name, seeds, await readAll<OutSong>(`${OUT}/songs.jsonl`));
  const cases = await casesOf('test');
  const wider: Record<string, number> = {};
  for (const seed of seeds) {
    const parts = await inParallel<number[][]>(pieces(cases, 'test', 'full', { kind: 'wide', vectors: readVectors(OUT, name, seed), choices: [wide] }), `wider pool s${seed}`);
    wider[`s${seed}`] = averages(parts)[0]!;
  }
  say(`extra: ceiling ${result.all.ceiling.toFixed(4)} -> ${JSON.stringify(wider)} with ${JSON.stringify(wide)}`);
  save('test.json', { frozen, name, seeds, poolKey: poolKey(), test: result, extra: { choice: wide, ceiling: wider } });
  save('test-cases.json', rows);
}

/** The first `count` val cases with everything a method needs, on this thread. */
async function someCases(count: number, from = 0) {
  const { frozen, name, seeds } = JSON.parse(readFileSync(`${RUNS}/${trial}val.json`, 'utf8')) as ValFile;
  const book = songBook(await readAll<OutSong>(`${OUT}/songs.jsonl`));
  const vectors = readVectors(OUT, name, seeds[0]!);
  const cases = (await casesOf('val')).slice(from, from + count);
  const all = pieces(await casesOf('val'), 'val', 'full', { kind: 'score' });
  const stored = all.flatMap((piece, i) => (i * CHUNK < from + count ? JSON.parse(readFileSync(piece.file, 'utf8')) as StoredPool[] : [])).slice(from, from + count);
  return { frozen, book, vectors, rows: cases.map((row, i) => ({ row, history: historyOf(row, 'full'), dataset: datasetOf(stored[i]!, book) })) };
}

async function time() {
  const { frozen, book, vectors, rows } = await someCases(120);
  const { share, ...settings } = frozen.mixed;
  const ways: Record<string, (r: (typeof rows)[number]) => unknown> = {
    popular: (r) => popular(r.dataset, r.history), old: (r) => oldFormula(r.dataset, r.history), present: (r) => formula(r.dataset, r.history, DEFAULT_SETTINGS),
    tuned: (r) => formula(r.dataset, r.history, frozen.present), vectors: (r) => vectorsOnly(r.dataset, r.history, vectors, book),
    mixed: (r) => formula({ ...r.dataset, learned: { pairs: learnedPairs(r.dataset, vectors, book), share } }, r.history, settings),
  };
  const result: Record<string, { median: number; p95: number }> = {};
  for (const [name, way] of Object.entries(ways)) {
    const spent = rows.map((r) => { const t = performance.now(); way(r); return performance.now() - t; }).slice(20).sort((a, b) => a - b); // the first 20 warm up
    result[name] = { median: median(spent), p95: spent[Math.floor(spent.length * 0.95)]! };
    say(`${name}: ${result[name].median.toFixed(1)} ms, 95% under ${result[name].p95.toFixed(1)} ms`);
  }
  save(`${trial}time.json`, result);
}

async function look() {
  const { frozen, book, vectors, rows } = await someCases(3, Number(flag('from') ?? 0));
  const { share, ...settings } = frozen.mixed;
  for (const { row, history, dataset } of rows) {
    const targets = new Set(row.targets);
    const name = (id: string) => { const song = book.songs[book.index.get(id)!]!; return `${song.artist} - ${song.title} (${song.listens})`; };
    const print = (title: string, ids: string[]) => console.log(`  ${title}\n${ids.map((id) => `    ${targets.has(id) ? '*' : ' '} ${name(id)}`).join('\n')}`);
    console.log(`case ${row.case}: ${history.length} listens, ${targets.size} targets, ${candidatesOf(dataset, history).filter((id) => targets.has(id)).length} of them in the pool of ${dataset.nodes.length}`);
    print('latest listens', [...history].reverse().slice(0, 8));
    print('some targets', row.targets.slice(0, 8));
    print('popular', popular(dataset, history));
    print('old', oldFormula(dataset, history));
    print('present', formula(dataset, history, DEFAULT_SETTINGS));
    print('tuned', formula(dataset, history, frozen.present));
    print('vectors', vectorsOnly(dataset, history, vectors, book));
    print('mixed', formula({ ...dataset, learned: { pairs: learnedPairs(dataset, vectors, book), share } }, history, settings));
  }
}

if (step === 'db') await makeDb();
else if (step === 'pools') await makePools((flag('split')?.split(',') ?? ['val', 'test']) as Split[]);
else if (step === 'base') save(`${trial}base.json`, (await segments('val', null, null, [], await readAll<OutSong>(`${OUT}/songs.jsonl`))).segments);
else if (step === 'tune') await tune();
else if (step === 'test') await test();
else if (step === 'time') await time();
else if (step === 'look') await look();
else { console.error('Steps: db, pools, base, tune, test, time, look'); process.exitCode = 1; }
