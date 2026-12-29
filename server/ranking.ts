// How well each song of a pool fits the listens, as learned from people who are no users of TUNE (docs/impl/dl/ranking.md, ml/rank.py).
// The walk of src/core still decides what is near; this only shifts its scores. Not among the signals, on purpose: whether the artist was heard
// before, and whether a song is Korean (both narrowed the choice).
import { existsSync, readFileSync } from 'node:fs';
import { vectorizeTags } from '../src/core/index.ts';
import type { CoListen, Prior, Song } from '../src/core/index.ts';
import { cosine, norm } from '../src/core/tags.ts';
import type { TasteModel } from './taste-model.ts';

const SIGNALS = ['average', 'nearest', 'latest', 'listens', 'tags', 'joined'] as const;
type Signal = (typeof SIGNALS)[number];
/** walk: the power on the score of the walk. The others: weight of each signal in the logarithm of the factor. */
export type Ranking = Record<Signal | 'walk', number>;

const LATEST = 3;
const SINGLES = 12;

export interface RankingInput {
  songs: readonly Song[];
  /** Songs next to the pool (a chosen genre). They change nothing about the others. */
  more: readonly Song[];
  edges: readonly CoListen[];
  listenCounts: Readonly<Record<string, number>>;
  /** Listened song -> influence. */
  influence: ReadonlyMap<string, number>;
  /** The listened songs, latest first, each once. */
  latest: readonly string[];
}

const mean = (values: readonly number[]) => (values.length === 0 ? 0 : values.reduce((sum, x) => sum + x, 0) / values.length);

/** null: nothing is known about the listens. */
export function priorOf(ranking: Ranking, model: TasteModel, { songs, more, edges, listenCounts, influence, latest }: RankingInput): Prior | null {
  const average = model.nearTo(influence);
  if (!average) return null;
  const three = model.nearTo(latest.slice(0, LATEST).map((id) => [id, 1] as const)) ?? average;
  const singles = latest.slice(0, SINGLES).flatMap((id) => model.nearTo([[id, 1]]) ?? []);
  const nearest = (id: string) => (model.has(id) ? Math.max(0, ...singles.map((near) => near(id) ?? 0)) : undefined);

  const everything = [...songs, ...more];
  const vectors = vectorizeTags(everything);
  const profile = new Map<string, number>();
  for (const song of songs) {
    const weight = influence.get(song.id);
    if (weight === undefined) continue;
    const vector = vectors.get(song.id)!;
    const length = norm(vector);
    if (length > 0) for (const [tag, x] of vector) profile.set(tag, (profile.get(tag) ?? 0) + (weight * x) / length);
  }
  const joined = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  const others = songs.filter((song) => !influence.has(song.id));
  const logs = others.map((song) => Math.log(listenCounts[song.id]!));
  const middle = mean(logs);
  const spread = Math.sqrt(mean(logs.map((x) => (x - middle) ** 2))) || 1;

  const valueOf: Record<Signal, (song: Song) => number | undefined> = {
    average: ({ id }) => average(id),
    nearest: ({ id }) => nearest(id),
    latest: ({ id }) => three(id),
    listens: ({ id }) => (Math.log(listenCounts[id]!) - middle) / spread,
    tags: ({ id }) => cosine(profile, vectors.get(id)!),
    joined: ({ id }) => (joined.has(id) ? 1 : 0),
  };
  // A song that the model does not know is neither better nor worse for it: it gets the average of the pool. So does every signal as a whole.
  const logOf = new Map(everything.map((song) => [song.id, 0]));
  for (const signal of SIGNALS) {
    const values = new Map(everything.map((song) => [song.id, valueOf[signal](song)]));
    const usual = mean(others.flatMap((song) => values.get(song.id) ?? []));
    for (const [id, value] of values) if (value !== undefined) logOf.set(id, logOf.get(id)! + ranking[signal] * (value - usual));
  }
  return { power: ranking.walk, factors: Object.fromEntries([...logOf].filter(([id]) => !influence.has(id)).map(([id, x]) => [id, Number(Math.exp(x).toPrecision(5))])) };
}

/** What the file says, or undefined: turned off, not there or broken. The five are then chosen as before. */
export function loadRanking(path: string, env: Readonly<Record<string, string | undefined>>, log: (line: string) => void): Ranking | undefined {
  if (env.LEARNED_ORDER === 'off') { log('학습한 순서: 끔'); return undefined; }
  try {
    if (!existsSync(path)) throw new Error('파일이 없어요');
    const read = JSON.parse(readFileSync(path, 'utf8')) as Ranking;
    if (![...SIGNALS, 'walk' as const].every((name) => Number.isFinite(read[name])) || !(read.walk > 0)) throw new Error('값이 모자라요');
    log('학습한 순서: 켬');
    return read;
  } catch (error) {
    log(`학습한 순서: 쓰지 않아요 (${error instanceof Error ? error.message : error}).`);
    return undefined;
  }
}
