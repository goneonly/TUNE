// Graph construction, docs 5.1. Runs once at start-up.
import { byValueThenId } from './order.ts';
import { cosine, norm } from './tags.ts';
import type { TagVector } from './tags.ts';
import { RELATION_KINDS, RELATION_WEIGHT } from './types.ts';
import type { Dataset, Link, RelationKind } from './types.ts';

const BETA = 0.5; // share of co-listening in the blended weight
const TOP_LINES = 5; // lines kept per song, and tag neighbours considered per song
const MIN_TAG_SIM = 0.3;

export interface Graph {
  /** All song ids in ascending order; every other array uses these positions. */
  ids: string[];
  index: Map<string, number>;
  vectors: TagVector[];
  hasTags: boolean[];
  /** Pruned lines (step 6). */
  links: Link[];
  neighbors: { to: number; link: Link }[][];
  /** Raw co-listen scores C, symmetric. */
  rawScores: Map<number, number>[];
  /** Normalized co-listen strength of any pair, 0..1. */
  coListen(a: number, b: number): number;
  /** Tag similarity of any pair, 0..1. */
  tagSim(a: number, b: number): number;
  /** The artist relation that counts for a pair: only when one of the two songs has no co-listen line. */
  relation(a: number, b: number): { kind: RelationKind; value: number } | null;
}

/** The learned value of each pair (key a * n + b with a < b), or null when nothing learned counts. */
function learnedPairs(learned: Dataset['learned'], index: ReadonlyMap<string, number>, n: number): Map<number, number> | null {
  if (!learned || !(learned.share > 0)) return null;
  const values = new Map<number, number>();
  for (const { source, target, score } of learned.pairs) {
    const a = index.get(source);
    const b = index.get(target);
    if (a === undefined || b === undefined || a === b || Number.isNaN(score)) continue;
    values.set(Math.min(a, b) * n + Math.max(a, b), Math.min(1, Math.max(0, score)));
  }
  return values.size > 0 ? values : null;
}

export function buildGraph(dataset: Dataset, vectorsById: ReadonlyMap<string, TagVector>): Graph {
  const ids = dataset.nodes.map((n) => n.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const empty: TagVector = new Map();
  const vectors = ids.map((id) => vectorsById.get(id) ?? empty);
  const hasTags = vectors.map((v) => norm(v) > 0);

  const rawScores: Map<number, number>[] = ids.map(() => new Map());
  for (const { source, target, score } of dataset.edges) {
    const a = index.get(source);
    const b = index.get(target);
    if (a === undefined || b === undefined || a === b || !(score > 0)) continue;
    rawScores[a]!.set(b, score);
    rawScores[b]!.set(a, score);
  }

  // Step 1: divide by both songs' totals so popular songs do not win by volume alone.
  // With listenCounts a song's total is its listen count (design 6.1): lists may be missing in a pool.
  const totals = rawScores.map((row, a) => {
    if (row.size === 0) return 0; // no co-listen data
    const listens = dataset.listenCounts?.[ids[a]!];
    return listens !== undefined ? Math.max(1, listens) : [...row.values()].reduce((sum, x) => sum + x, 0);
  });
  // Step 1b: artist relations. They count only where co-listening says nothing about one of the two songs.
  const relations = new Map<number, { kind: RelationKind; value: number }>();
  for (const { source, target, kind, strength } of dataset.relations ?? []) {
    const a = index.get(source);
    const b = index.get(target);
    if (a === undefined || b === undefined || a === b) continue;
    if (!(RELATION_KINDS as readonly string[]).includes(kind) || !(strength > 0)) continue;
    if (totals[a] !== 0 && totals[b] !== 0) continue;
    const value = RELATION_WEIGHT[kind] * Math.min(1, strength);
    const key = Math.min(a, b) * n + Math.max(a, b);
    const known = relations.get(key);
    if (!known || value > known.value) relations.set(key, { kind, value });
  }
  const relation = (a: number, b: number) => relations.get(Math.min(a, b) * n + Math.max(a, b)) ?? null;
  const related = (a: number, b: number) => relation(a, b)?.value ?? 0;
  const normalized = rawScores.map((row, a) =>
    new Map([...row].map(([b, score]) => [b, score / Math.sqrt(totals[a]! * totals[b]!)])));

  // Step 2: scale by the 95th percentile (nearest rank) over undirected lines.
  const values = normalized.flatMap((row, a) => [...row].filter(([b]) => a < b).map(([, c]) => c));
  values.sort((x, y) => x - y);
  const p95 = values[Math.ceil(0.95 * values.length) - 1] ?? 1;
  const coListen = (a: number, b: number) => Math.min(1, (normalized[a]!.get(b) ?? 0) / p95);

  // Step 3.
  const sims = new Float64Array(n * n);
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) sims[a * n + b] = sims[b * n + a] = cosine(vectors[a]!, vectors[b]!);
  }
  const tagSim = (a: number, b: number) => sims[a * n + b]!;

  // Step 3b: what a model learned about pairs (Dataset.learned). Without it nothing below changes.
  const learned = learnedPairs(dataset.learned, index, n);
  const share = Math.min(1, dataset.learned?.share ?? 0);

  // Step 4: a pair is a candidate through co-listening or through close tags.
  const pairs = new Set<number>(); // a * n + b with a < b
  const addPair = (a: number, b: number) => pairs.add(Math.min(a, b) * n + Math.max(a, b));
  for (let a = 0; a < n; a++) {
    for (const b of rawScores[a]!.keys()) addPair(a, b);
    ids.map((_, b) => b)
      .filter((b) => b !== a)
      .sort((x, y) => byValueThenId(tagSim(a, x), ids[x]!, tagSim(a, y), ids[y]!))
      .slice(0, TOP_LINES)
      .filter((b) => tagSim(a, b) >= MIN_TAG_SIM)
      .forEach((b) => addPair(a, b));
  }
  for (const key of relations.keys()) pairs.add(key);
  if (learned) {
    const near: { to: number; value: number }[][] = ids.map(() => []);
    for (const [key, value] of learned) {
      if (value === 0) continue;
      const [a, b] = [Math.floor(key / n), key % n];
      near[a]!.push({ to: b, value });
      near[b]!.push({ to: a, value });
    }
    near.forEach((row, a) => row
      .sort((x, y) => byValueThenId(x.value, ids[x.to]!, y.value, ids[y.to]!))
      .slice(0, TOP_LINES)
      .forEach(({ to }) => addPair(a, to)));
  }

  // Step 5.
  const base = (a: number, b: number) => {
    if (totals[a] === 0 || totals[b] === 0) return Math.max(tagSim(a, b), related(a, b));
    if (!hasTags[a] || !hasTags[b]) return coListen(a, b);
    return BETA * coListen(a, b) + (1 - BETA) * tagSim(a, b);
  };
  /** A pair without a learned value keeps the weight it has without learning. */
  const weigh = (a: number, b: number) => {
    const value = learned?.get(Math.min(a, b) * n + Math.max(a, b));
    return value === undefined ? base(a, b) : (1 - share) * base(a, b) + share * value;
  };
  const candidates = [...pairs].map((key) => {
    const a = Math.floor(key / n);
    const b = key % n;
    return { a, b, w: weigh(a, b), name: `${ids[a]} ${ids[b]}` };
  }).filter((line) => line.w > 0); // only a learned 0 with share 1 can make a line worth nothing
  candidates.sort((x, y) => byValueThenId(x.w, x.name, y.w, y.name));

  // Step 6: strongest lines of each song, plus a maximum spanning forest (Kruskal).
  const kept = new Set<(typeof candidates)[number]>();
  const used = new Array<number>(n).fill(0);
  const group = ids.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  for (const line of candidates) {
    // Strongest first, so a song's first five lines are its top five.
    if (used[line.a]!++ < TOP_LINES) kept.add(line);
    if (used[line.b]!++ < TOP_LINES) kept.add(line);
    const [rootA, rootB] = [find(line.a), find(line.b)];
    if (rootA !== rootB) {
      group[rootA] = rootB;
      kept.add(line);
    }
  }

  // Step 7: groups that are still apart (such as the few jazz songs) get their closest pair by tags,
  // so that someone who has heard a whole group can still be recommended something.
  const apart: typeof candidates = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (find(a) === find(b) || !(tagSim(a, b) > 0 || related(a, b) > 0)) continue;
      const w = weigh(a, b);
      if (w > 0) apart.push({ a, b, w, name: `${ids[a]} ${ids[b]}` });
    }
  }
  apart.sort((x, y) => byValueThenId(x.w, x.name, y.w, y.name));
  for (const line of apart) {
    const [rootA, rootB] = [find(line.a), find(line.b)];
    if (rootA === rootB) continue;
    group[rootA] = rootB;
    kept.add(line);
  }

  const neighbors: Graph['neighbors'] = ids.map(() => []);
  const links = [...kept].map(({ a, b, w }) => {
    const found = relation(a, b);
    const value = learned?.get(Math.min(a, b) * n + Math.max(a, b));
    const link: Link = {
      a: ids[a]!, b: ids[b]!, w, coListen: coListen(a, b), tagSim: tagSim(a, b), ...(found ? { relation: { ...found } } : {}),
      ...(value !== undefined ? { learned: value } : {}),
    };
    neighbors[a]!.push({ to: b, link });
    neighbors[b]!.push({ to: a, link });
    return link;
  });

  return { ids, index, vectors, hasTags, links, neighbors, rawScores, coListen, tagSim, relation };
}
