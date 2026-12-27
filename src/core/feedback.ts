// The user's adjustments of the five recommendations: live catalog docs chapter 14.
// Pure functions only; the same feedback always gives the same result.
import type { GenreId } from './genres.ts';
import { norm } from './tags.ts';
import type { TagVector } from './tags.ts';
import { MAX_FEEDBACK, NO_FEEDBACK } from './types.ts';
import type { Feedback, Move } from './types.ts';

/** Weight of one removal and of one move before the recency decay. */
export const REMOVE_WEIGHT = 0.3;
export const MOVE_WEIGHT = 0.25;
/** The feedback share never reaches this. */
export const FEEDBACK_CAP = 0.2;

/** Who won a move: `id` when it went up, else the song it swapped with. */
export const pairOf = ({ id, from, to, other }: Move) =>
  (to < from ? { winner: id, loser: other } : { winner: other, loser: id });

/** What the feedback adds to one calculation. Everything is empty without feedback. */
export interface FeedbackParts {
  /** f = CAP * raw / (raw + 1), always below CAP. */
  share: number;
  /** Sum of all weights (removals and moves). */
  raw: number;
  /** D: towards the winners' tags, away from the removed songs' tags (divided by raw). Can be negative. */
  direction: Map<string, number>;
  /** Winner -> sum of its move weights, for winners that `vectorOf` knows. */
  seeds: Map<string, number>;
  /** Loser -> sum of its move weights. */
  losses: Map<string, number>;
  removed: Set<string>;
}

/** e^(-d) per entry of a list, the latest has e = 1 (like listens, recommend.ts listenInfluence). */
const decay = (count: number, i: number, d: number) => (count - i) ** -d;

/** vectorOf answers undefined for songs that are not in the current pool: they count in raw, but add nothing else. */
export function feedbackParts(
  feedback: Feedback, d: number, vectorOf: (id: string) => TagVector | undefined,
): FeedbackParts {
  const direction = new Map<string, number>();
  const seeds = new Map<string, number>();
  const losses = new Map<string, number>();
  let raw = 0;
  const push = (id: string, weight: number) => {
    const vector = vectorOf(id);
    const length = vector ? norm(vector) : 0;
    if (!vector || length === 0) return;
    for (const [tag, x] of vector) direction.set(tag, (direction.get(tag) ?? 0) + (weight * x) / length);
  };
  feedback.removed.forEach((id, i, all) => {
    const r = REMOVE_WEIGHT * decay(all.length, i, d);
    raw += r;
    push(id, -r);
  });
  feedback.moves.forEach((move, i, all) => {
    const m = MOVE_WEIGHT * decay(all.length, i, d);
    raw += m;
    const { winner, loser } = pairOf(move);
    push(winner, m);
    if (vectorOf(winner)) seeds.set(winner, (seeds.get(winner) ?? 0) + m);
    losses.set(loser, (losses.get(loser) ?? 0) + m);
  });
  if (raw > 0) for (const [tag, x] of direction) direction.set(tag, x / raw);
  return { share: raw > 0 ? (FEEDBACK_CAP * raw) / (raw + 1) : 0, raw, direction, seeds, losses, removed: new Set(feedback.removed) };
}

/** profile' = max(0, (1 - f) * profile + f * D) per tag. */
export function nudgeProfile(profile: TagVector, parts: FeedbackParts): TagVector {
  if (parts.share === 0) return profile;
  const f = parts.share;
  const next = new Map<string, number>();
  for (const [tag, x] of profile) next.set(tag, (1 - f) * x);
  for (const [tag, x] of parts.direction) next.set(tag, (next.get(tag) ?? 0) + f * x);
  for (const [tag, x] of next) if (!(x > 0)) next.delete(tag);
  return next;
}

/** Factor on V(b) for having lost moves: 1 - f * loss / raw, at least 1 - CAP. */
export const lossFactor = (parts: FeedbackParts, id: string) =>
  (parts.raw > 0 ? 1 - (parts.share * (parts.losses.get(id) ?? 0)) / parts.raw : 1);

/** The pairs "winner above loser" that hold now: a later move of the same two songs replaces an earlier one. */
export function activePairs(moves: readonly Move[]): { winner: string; loser: string }[] {
  const pairs: { winner: string; loser: string }[] = [];
  for (const move of moves) {
    const pair = pairOf(move);
    const old = pairs.findIndex((p) => (p.winner === pair.winner && p.loser === pair.loser) || (p.winner === pair.loser && p.loser === pair.winner));
    if (old >= 0) pairs.splice(old, 1);
    pairs.push(pair);
  }
  return pairs;
}

/** A simple stand-in for the order rule of recommend.ts (pickDiverse): applies the moves oldest first: a winner that stands below its loser goes right above it. */
export function userOrder(order: readonly string[], moves: readonly Move[]): string[] {
  const list = [...order];
  for (const move of moves) {
    const { winner, loser } = pairOf(move);
    const w = list.indexOf(winner);
    const l = list.indexOf(loser);
    if (w < 0 || l < 0 || w < l) continue;
    list.splice(w, 1);
    list.splice(l, 0, winner);
  }
  return list;
}

// ---- Changing the feedback (the screen calls these) -------------------------

const latest = <T>(items: T[]) => items.slice(-MAX_FEEDBACK);

/** Never recommend `id` again; removing it twice changes nothing. */
export function removeSong(feedback: Feedback, id: string): Feedback {
  if (feedback.removed.includes(id)) return feedback;
  return { ...feedback, removed: latest([...feedback.removed, id]) };
}

/** Takes a removal back (undo), or forgets it because the song was listened to after all. */
export function restoreSong(feedback: Feedback, id: string): Feedback {
  if (!feedback.removed.includes(id)) return feedback;
  return { ...feedback, removed: feedback.removed.filter((x) => x !== id) };
}

/**
 * One press of 위로 (step -1) or 아래로 (step 1) on `id` in the shown `order`. Nothing happens at the ends.
 * A press that exactly undoes the latest move (in the same list) takes that move away instead of adding one.
 * after: the latest listen now (see Move.after); left out, the move does not keep its place.
 * list: the category whose five are shown (see Move.list); null for '종합'.
 */
export function moveSong(
  feedback: Feedback, order: readonly string[], id: string, step: -1 | 1, at: number, after?: string | null, list: GenreId | null = null,
): Feedback {
  const from = order.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= order.length) return feedback;
  const move: Move = { id, from: from + 1, to: to + 1, at, other: order[to]!, ...(after !== undefined ? { after } : {}), ...(list !== null ? { list } : {}) };
  const last = feedback.moves.at(-1);
  if (last && (last.list ?? null) === list) {
    const a = pairOf(last);
    const b = pairOf(move);
    if (a.winner === b.loser && a.loser === b.winner) return { ...feedback, moves: feedback.moves.slice(0, -1) };
  }
  return { ...feedback, moves: latest([...feedback.moves, move]) };
}

export const hasFeedback = (feedback: Feedback) => feedback.removed.length > 0 || feedback.moves.length > 0;

export { NO_FEEDBACK };
