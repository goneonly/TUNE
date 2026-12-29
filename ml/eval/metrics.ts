// The numbers of the comparison (docs/impl/dl/contract.md, chapter 5). Pure functions, tested with examples done by hand.
import { cosine } from '../../src/core/tags.ts';
import type { TagVector } from '../../src/core/tags.ts';

export const AT = 5;

/** Share of the targets among the first five. */
export function recall(picks: readonly string[], targets: ReadonlySet<string>): number {
  return targets.size === 0 ? 0 : picks.slice(0, AT).filter((id) => targets.has(id)).length / targets.size;
}

/** Hits count 1 / log2(rank + 1); the best possible order has min(5, targets) hits in front. */
export function ndcg(picks: readonly string[], targets: ReadonlySet<string>): number {
  let best = 0;
  for (let i = 0; i < Math.min(AT, targets.size); i++) best += 1 / Math.log2(i + 2);
  let sum = 0;
  picks.slice(0, AT).forEach((id, i) => { if (targets.has(id)) sum += 1 / Math.log2(i + 2); });
  return best === 0 ? 0 : sum / best;
}

/** Share of the targets that can be recommended at all: they are in the pool and were not heard before. */
export function ceiling(pool: Iterable<string>, targets: ReadonlySet<string>): number {
  const inside = new Set(pool);
  return targets.size === 0 ? 0 : [...targets].filter((id) => inside.has(id)).length / targets.size;
}

/** Average tag similarity over all pairs of picks, 0 for fewer than two. */
export function likeness(picks: readonly string[], vectors: ReadonlyMap<string, TagVector>): number {
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < picks.length; i++) {
    for (let j = i + 1; j < picks.length; j++) { sum += cosine(vectors.get(picks[i]!)!, vectors.get(picks[j]!)!); pairs++; }
  }
  return pairs === 0 ? 0 : sum / pairs;
}

export const mean = (values: readonly number[]) => (values.length === 0 ? 0 : values.reduce((sum, x) => sum + x, 0) / values.length);

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

/** Small seeded generator (mulberry32). */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Paired bootstrap: the mean of the differences per person, and the middle 95% of the means of `rounds` new draws. */
export function bootstrap(differences: readonly number[], rounds = 1000, seed = 1) {
  const n = differences.length;
  const next = random(seed);
  const means = Array.from({ length: rounds }, () => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += differences[Math.floor(next() * n)]!;
    return n === 0 ? 0 : sum / n;
  }).sort((a, b) => a - b);
  const rank = (p: number) => means[Math.min(rounds - 1, Math.max(0, Math.ceil(p * rounds) - 1))]!;
  return { mean: mean(differences), low: rank(0.025), high: rank(0.975) };
}
