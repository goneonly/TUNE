// The new formula: taste, walk scores and final five, docs 5.2 - 5.5 and onboarding docs chapter 4.
import { activePairs, feedbackParts, lossFactor, nudgeProfile, pairOf } from './feedback.ts';
import type { GenreId } from './genres.ts';
import type { Graph } from './graph.ts';
import { beats, byValueThenId } from './order.ts';
import type { Step } from './paths.ts';
import { cosine, norm } from './tags.ts';
import type { TagVector } from './tags.ts';
import { inGenre } from './taste.ts';
import { growTree } from './tree.ts';
import type { Start } from './tree.ts';
import { FEEDBACK, ME, NO_FEEDBACK } from './types.ts';
import type { Breakdown, Feedback, Prior, Recommendation, Result, Settings, TasteSong, TreeNode } from './types.ts';

const TASTE_GAIN = 2; // g
const MAX_STEPS = 200;
const TOLERANCE = 1e-6;
const CANDIDATES = 30;
const MIN_TASTE_WEIGHT = 0.2;
export const PICKS = 5;
/** With a small genre chosen, the picks of one artist: few artists stand for it, and one of them would fill the list. */
const PICKS_PER_ARTIST = 2;

/** Listened song -> influence. The latest listen has elapsed = 1; repeats add up. */
export function listenInfluence(history: readonly string[], d: number): Map<string, number> {
  const influence = new Map<string, number>();
  history.forEach((id, i) => {
    const elapsed = history.length - i;
    influence.set(id, (influence.get(id) ?? 0) + elapsed ** -d);
  });
  return influence;
}

/** Sum of share * vector / |vector|; empty vectors add nothing. */
function tasteProfile(parts: readonly { share: number; vector: TagVector }[]): TagVector {
  const profile = new Map<string, number>();
  for (const { share, vector } of parts) {
    const length = norm(vector);
    if (length === 0) continue;
    for (const [tag, x] of vector) profile.set(tag, (profile.get(tag) ?? 0) + (share * x) / length);
  }
  return profile;
}

/** Move probabilities P(a -> b). A song without lines stays where it is. */
function moveProbabilities(graph: Graph, tasteMultiplier: readonly number[]): Step[][] {
  return graph.neighbors.map((lines, a) => {
    if (lines.length === 0) return [{ to: a, value: 1 }];
    const raw = lines.map(({ to, link }) => link.w * tasteMultiplier[to]!);
    const sum = raw.reduce((total, x) => total + x, 0);
    return lines.map(({ to }, i) => ({ to, value: raw[i]! / sum }));
  });
}

/**
 * Dynamic programming table for one starting point (docs 5.3); only the previous row is kept.
 * start holds the probability to start at each song: 1 at a listened song, or r(b) for the sign-up taste.
 */
function walkScores(moves: readonly Step[][], start: ReadonlyMap<number, number>, alpha: number): Float64Array {
  let current = new Float64Array(moves.length);
  for (const [b, share] of start) current[b] = share;
  for (let k = 0; k < MAX_STEPS; k++) {
    const next = new Float64Array(moves.length);
    for (const [b, share] of start) next[b] = alpha * share;
    moves.forEach((steps, a) => {
      const mass = (1 - alpha) * current[a]!;
      if (mass === 0) return;
      for (const { to, value } of steps) next[to]! += mass * value;
    });
    let change = 0;
    for (let b = 0; b < next.length; b++) change += Math.abs(next[b]! - current[b]!);
    current = next;
    if (change < TOLERANCE) break;
  }
  return current;
}

/**
 * history must already be clean (see cleanHistory). signUp is the taste vector behind tasteSongs.
 * feedback: the user's adjustments of earlier recommendations (live catalog docs 14).
 * genre: recommends only songs of this genre; every score stays what it is without it.
 * prior: what was learned about the songs (Dataset.prior). observe: lets the training look at the scores before that.
 * artistOf: the main artist of a song; when given, no artist gets more than PICKS_PER_ARTIST places as long as there are others.
 */
export function recommend(
  graph: Graph, signUp: TagVector, tasteSongs: TasteSong[], history: readonly string[], settings: Settings,
  feedback: Feedback = NO_FEEDBACK, genre: GenreId | null = null, artistOf: ((id: string) => string) | null = null,
  prior: Prior | null = null, observe: ((scores: ReadonlyMap<string, number>) => void) | null = null,
): Result {
  const { alpha, d, lambda } = settings;
  const { ids, index } = graph;

  const influence = listenInfluence(history, d);
  const listenTotal = [...influence.values()].reduce((sum, w) => sum + w, 0);
  // Without taste songs the sign-up taste has nowhere to start from and does not count.
  const own = (history.length + 1) ** -d;
  const tasteWeight = tasteSongs.length === 0 ? 0 : Math.max(MIN_TASTE_WEIGHT, own / (own + listenTotal));

  // Every starting point with its final share: ME stands for the sign-up taste, the others are listened songs.
  const points = [...influence].map(([from, w]) => {
    const b = index.get(from)!;
    return { from, share: (1 - tasteWeight) * (w / listenTotal), start: new Map([[b, 1]]), vector: graph.vectors[b]! };
  });
  if (tasteSongs.length > 0) {
    const start = new Map(tasteSongs.map((s) => [index.get(s.id)!, s.share]));
    points.unshift({ from: ME, share: tasteWeight, start, vector: signUp });
  }
  const known = (id: string) => { const b = index.get(id); return b === undefined ? undefined : graph.vectors[b]; };
  const fb = feedbackParts(feedback, d, known);
  const baseProfile = tasteProfile(points);
  const profile = nudgeProfile(baseProfile, fb);
  const tasteMultiplier = graph.vectors.map((v) => 1 + TASTE_GAIN * cosine(profile, v));
  const moves = moveProbabilities(graph, tasteMultiplier);

  const sources = points.map(({ from, share, start }) => ({ from, share, walk: walkScores(moves, start, alpha) }));
  const base = ids.map((_, b) => sources.reduce((sum, q) => sum + Math.sqrt(q.share * q.walk[b]!), 0) ** 2);

  // Songs moved up start a small walk of their own. It is mixed in linearly with s = f * sum(m) / raw, so it can
  // never weigh more than the feedback share. A moved-up song gets nothing from its own start: the user's order
  // already places it (pickDiverse), and the start is there to lift the songs around it.
  const seedTotal = [...fb.seeds.values()].reduce((sum, m) => sum + m, 0);
  const s = seedTotal > 0 ? (fb.share * seedTotal) / fb.raw : 0;
  const seedWalk = new Float64Array(ids.length);
  if (s > 0) {
    const start = new Map([...fb.seeds].map(([id, m]) => [index.get(id)!, m / seedTotal]));
    seedWalk.set(walkScores(moves, start, alpha));
    for (const b of start.keys()) seedWalk[b] = 0;
  }
  const penalty = ids.map((id) => lossFactor(fb, id));
  const walked = ids.map((_, b) => (1 - s) * base[b]! + s * seedWalk[b]!);
  observe?.(new Map(ids.map((id, b) => [id, walked[b]!])));
  // What the user took back counts in full, whatever was learned.
  const factor = (b: number) => prior?.factors[ids[b]!] ?? 1;
  const combined = walked.map((value, b) => penalty[b]! * (prior ? value ** prior.power * factor(b) : value));

  // The tree shows ME, the taste and the listens: the feedback start is not drawn.
  const starts = new Map<number, Start>();
  for (const { from, share, start } of points) {
    for (const [b, part] of start) {
      const other = starts.get(b);
      starts.set(b, {
        value: share * part + (other?.value ?? 0),
        origin: other ? 'both' : from === ME ? 'taste' : 'listen',
      });
    }
  }
  const tree = growTree(ids, starts, moves, (a, b) => {
    const { w, coListen } = lineBetween(graph, a, b);
    return { weight: w, tagOnlyLink: coListen === 0 };
  });

  // A removed song is never a candidate; one that only the feedback start reaches has no place in the tree.
  const eligible = (b: number) => !influence.has(ids[b]!) && !fb.removed.has(ids[b]!) && combined[b]! > 0 && tree.has(ids[b]!)
    && (genre === null || inGenre(genre, graph.vectors[b]!));
  const pairs = activePairs(feedback.moves).filter((p) => index.has(p.winner) && index.has(p.loser));
  const top = ids.map((_, b) => b).filter(eligible)
    .sort((x, y) => byValueThenId(combined[x]!, ids[x]!, combined[y]!, ids[y]!))
    .slice(0, CANDIDATES);
  // A song that the user put above another stays a candidate, so that it can keep its place.
  const winners = pairs.map((p) => index.get(p.winner)!).filter((b) => eligible(b) && !top.includes(b));
  const candidates = [...top, ...winners.filter((b, i) => winners.indexOf(b) === i)];
  // The latest move keeps its two songs where the user put them, as long as nothing was listened to since. Another list
  // (category) has other ranks: there only the order of the two counts.
  const last = feedback.moves.at(-1);
  const lastPair = last ? pairOf(last) : null;
  const pin = last && lastPair && last.after !== undefined && last.after === (history.at(-1) ?? null)
    && (last.list ?? null) === genre
    && index.has(lastPair.winner) && index.has(lastPair.loser)
    ? { winner: index.get(lastPair.winner)!, loser: index.get(lastPair.loser)!, rank: Math.min(last.from, last.to) } : null;
  const recommendations = pickDiverse(graph, candidates, combined, lambda, pairs, pin, artistOf).map(
    ({ song: b, diversity, manual }, i): Recommendation => {
      const id = ids[b]!;
      const parts = sources
        .map((q) => ({ from: q.from, part: Math.sqrt(q.share * q.walk[b]!), walk: q.walk[b]! }))
        .sort((x, y) => byValueThenId(x.part, x.from, y.part, y.from));
      const partSum = parts.reduce((sum, p) => sum + p.part, 0);
      // The part of V(b) that the moved-up songs gave; the walks share the rest as before.
      const mixed = (1 - s) * base[b]! + s * seedWalk[b]!;
      const seedShare = mixed > 0 ? (s * seedWalk[b]!) / mixed : 0;
      const shares = parts.map((p) => ({ from: p.from, share: partSum > 0 ? ((1 - seedShare) * p.part) / partSum : 0 }));
      if (seedShare > 0) shares.push({ from: FEEDBACK, share: seedShare });
      shares.sort((x, y) => byValueThenId(x.share, x.from, y.share, y.from));
      const breakdown: Breakdown = {
        link: linkAbove(graph, tree, id),
        tasteMultiplier: tasteMultiplier[b]!,
        walk: { from: parts[0]!.from, value: parts[0]!.walk },
        combined: { value: penalty[b]! * walked[b]!, shares },
        ...(prior ? { learned: factor(b) } : {}),
        diversity,
      };
      if (fb.raw > 0) {
        const effect = {
          tasteMultiplierBefore: 1 + TASTE_GAIN * cosine(baseProfile, graph.vectors[b]!),
          seedShare, penalty: penalty[b]!, manualOrder: manual,
        };
        if (beats(Math.abs(effect.tasteMultiplierBefore - tasteMultiplier[b]!), 0) || seedShare > 0 || effect.penalty < 1 || manual) {
          breakdown.feedback = effect;
        }
      }
      return { id, rank: i + 1, score: diversity.finalScore, breakdown };
    });

  return { root: ME, recommendations, tree, tasteSongs, tasteWeight };
}

/** The latest move while nothing was listened to since: its two songs stand at the ranks the user gave them. */
export interface Pin { winner: number; loser: number; rank: number }

/**
 * MMR (docs 5.4): each pick loses points for resembling the picks before it.
 * Adjustments (live catalog docs 14):
 * - pairs: when the best pick is a song that the user put below another song that is still a candidate, that other
 *   song is picked first (following such steps, without going round in a circle).
 * - pin: the winner of the latest move is picked at its rank and the loser right after it; until then neither is picked.
 */
function pickDiverse(
  graph: Graph, candidates: readonly number[], combined: readonly number[], lambda: number,
  pairs: readonly { winner: string; loser: string }[] = [], pin: Pin | null = null, artistOf: ((id: string) => string) | null = null,
) {
  const { ids, hasTags } = graph;
  const similarity = (a: number, b: number) =>
    Math.max(hasTags[a] && hasTags[b] ? graph.tagSim(a, b) : graph.coListen(a, b), graph.relation(a, b)?.value ?? 0);
  const best = Math.max(...candidates.map((b) => combined[b]!));

  const picks: { song: number; diversity: Breakdown['diversity']; manual: boolean }[] = [];
  const remaining = new Set(candidates);
  const scoreOf = (song: number) => {
    let closest: number | null = null;
    let closestSim = 0;
    for (const pick of picks) {
      const sim = similarity(song, pick.song);
      if (beats(sim, closestSim)) [closest, closestSim] = [pick.song, sim];
    }
    const relevance = lambda * Math.sqrt(combined[song]! / best);
    const penalty = (1 - lambda) * closestSim;
    return {
      song,
      diversity: {
        relevance, penalty, finalScore: relevance - penalty,
        similarTo: penalty > 0 && closest !== null ? ids[closest]! : null,
      },
    };
  };
  const take = (song: number, manual: boolean) => {
    if (picks.length >= PICKS || !remaining.has(song)) return;
    picks.push({ ...scoreOf(song), manual });
    remaining.delete(song);
  };
  /** "Miles Davis" and "Miles Davis Quintet" are one here. */
  const sameArtist = (a: string, b: string) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
  /** The artist has all its places. A song that the user put above another keeps its place whatever it is. */
  const isFull = (song: number) => artistOf !== null && !pairs.some((p) => p.winner === ids[song])
    && picks.filter((p) => sameArtist(artistOf(ids[p.song]!), artistOf(ids[song]!))).length >= PICKS_PER_ARTIST;
  let pinned = pin !== null && remaining.has(pin.winner) ? pin : null;
  while (picks.length < PICKS && remaining.size > 0) {
    const waiting = [...remaining].filter((song) => !pinned || (song !== pinned.winner && song !== pinned.loser));
    const open = waiting.filter((song) => !isFull(song));
    const scored = (open.length > 0 ? open : waiting).map(scoreOf);
    if (pinned && (picks.length >= pinned.rank - 1 || scored.length === 0)) {
      take(pinned.winner, true);
      take(pinned.loser, true);
      pinned = null;
      continue;
    }
    scored.sort((x, y) => byValueThenId(x.diversity.finalScore, ids[x.song]!, y.diversity.finalScore, ids[y.song]!));
    let pick = scored[0]!;
    const seen = new Set([pick.song]);
    for (;;) {
      const loser = ids[pick.song]!;
      // The best-scored song still waiting that the user put above this one.
      const above = scored.find((x) => !seen.has(x.song) && pairs.some((p) => p.loser === loser && p.winner === ids[x.song]));
      if (!above) break;
      seen.add(above.song);
      pick = above;
    }
    take(pick.song, pick !== scored[0]);
  }
  return picks;
}

const lineBetween = (graph: Graph, a: number, b: number) =>
  graph.neighbors[a]!.find(({ to }) => to === b)!.link;

function linkAbove(graph: Graph, tree: ReadonlyMap<string, TreeNode>, id: string): Breakdown['link'] {
  // A song with a score is always reachable, so it has a node with a parent.
  const { parent, weight } = tree.get(id)!;
  if (parent === ME) return { kind: 'me', parent: ME, weight };
  const { w, coListen, tagSim, relation } = lineBetween(graph, graph.index.get(parent!)!, graph.index.get(id)!);
  return { kind: 'song', parent: parent!, w, coListen, tagSim, ...(relation ? { relation } : {}) };
}
