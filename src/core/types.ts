// Contract between src/core (pure calculation) and src/ui.
// Formulas: design docs chapter 5, extended by the onboarding docs chapter 4.
import type { EraId, GenreId } from './genres.ts';
import type { SmallGenreId } from './small-genres.ts';

export * from './genres.ts';

/**
 * Id of the user, the centre of every graph. It appears as Result.root, as TreeNode.id / parent and
 * in breakdowns, but it is not a song: Recommender.songs does not contain it.
 */
export const ME = '@me';

/** 1 = 좋아요, 2 = 정말 좋아요. Leave out what is not chosen. */
export type Strength = 1 | 2;

/** MusicBrainz artist id (UUID). Two different artists can share a name, so artists are told apart by id. */
export type ArtistId = string;

/** The sign-up answers. */
export interface Taste {
  genres: Partial<Record<GenreId, Strength>>;
  /** Key: artist id (any artist in Song.artists counts). Ids that no song has are ignored. At most MAX_ARTISTS. */
  artists: Record<ArtistId, Strength>;
  eras: EraId[];
  /** Small genres below the chosen big ones (small-genres.ts). Optional: without any, everything is as if there were none. Sent to the TUNE server with the pool request, never to outside services. */
  small?: readonly SmallGenreId[];
}

export const NO_TASTE: Taste = { genres: {}, artists: {}, eras: [] };

/** A song that represents the sign-up taste. It may already have been listened to. */
export interface TasteSong {
  id: string;
  /** a(b) */
  score: number;
  /** r(b); all shares sum to 1. */
  share: number;
  /** Why it is here; at least one of genres and artist is filled. */
  reasons: {
    /** Chosen genres this song belongs to, best fit first. */
    genres: GenreId[];
    /** Display name of the chosen artist (the strongest chosen one among Song.artists), or null. */
    artist: string | null;
    /** The chosen era the song was released in, or null. */
    era: EraId | null;
  };
}

export interface Tag { name: string; count: number }

export interface Song {
  id: string;
  title: string;
  artist: string;
  region: 'KR' | 'OTHER';
  releaseDate: string | null;
  /** No co-listen data: connected through tags only. */
  tagOnly: boolean;
  tags: Tag[];
  /** Every credited artist; the first one is the main artist. At least one. */
  artists: { id: ArtistId; name: string }[];
  /** Name of the album (release) the song first came out on, when known. */
  album?: string | null;
  /** True when an album cover is known: GET /api/cover/<id> can answer with a picture. */
  cover?: boolean;
  /** The song's length in milliseconds, when known. */
  lengthMs?: number | null;
}

export interface CoListen { source: string; target: string; score: number }

/** Kinds of relation between the artists of two songs (live catalog design, chapter on Korean non-idol songs). */
export const RELATION_KINDS = ['artist', 'member', 'similar'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];
/** The value of a line from a relation of strength 1, next to tag similarity (0..1). */
export const RELATION_WEIGHT: Readonly<Record<RelationKind, number>> = { artist: 0.6, member: 0.5, similar: 0.5 };
/** The score of a song becomes score ^ power * factor; a song without a factor has 1. All of them are above 0. */
export interface Prior { power: number; factors: Record<string, number> }

/**
 * A relation between the artists of two songs, made by the server. source < target, 0 < strength <= 1.
 * It counts only for a pair where at least one of the two songs has no co-listen line.
 */
export interface Relation { source: string; target: string; kind: RelationKind; strength: number }

export interface Dataset {
  /** Only the collected sample file has it; a pool from the server does not. */
  meta?: {
    schemaVersion: number; collectedAt: string; source: string;
    algorithm: string; nodeCount: number; edgeCount: number;
  };
  nodes: Song[];
  edges: CoListen[];
  /**
   * Total listens per song id. When given, a song's co-listen total is its listen count (at least 1)
   * instead of the sum of its raw scores; songs without co-listen lines are unaffected.
   */
  listenCounts?: Record<string, number>;
  /** Artist relations (Relation). Without them the graph is exactly what it was. */
  relations?: Relation[];
  /** What was learned about how well each song fits this person (server/ranking.ts). Without it nothing changes. */
  prior?: Prior;
  /** What a model learned about pairs of these songs (docs/impl/dl). Without it the graph is exactly what it was. */
  learned?: Learned;
}

/**
 * pairs: source < target, score 0..1 (the cosine of the two learned vectors, below 0 counts as 0). A pair that is not here
 * keeps its weight. share: the part of the learned value in the weight of a line, 0..1; 0 is the same as no learned values.
 */
export interface Learned { pairs: CoListen[]; share: number }

/** An undirected line kept after pruning. */
export interface Link {
  a: string;
  b: string;
  /** Blended weight w. */
  w: number;
  /** Normalized co-listen strength, 0..1. */
  coListen: number;
  /** Tag cosine similarity, 0..1. */
  tagSim: number;
  /** The artist relation behind this line, when one counts (value = RELATION_WEIGHT[kind] * strength). */
  relation?: { kind: RelationKind; value: number };
  /** The learned value of this pair, 0..1, when Dataset.learned has one and counts. */
  learned?: number;
}

export interface Settings { alpha: number; d: number; lambda: number }

/** Why a song hangs directly below ME: a sign-up taste song, a listened song, or both. */
export type Origin = 'taste' | 'listen' | 'both';

/** One step of the strongest-path tree. Only ME has parent = null (strength 1, depth 0, weight 0). */
export interface TreeNode {
  id: string;
  /** Song id or ME. */
  parent: string | null;
  /** Product of the step values along the path. */
  strength: number;
  depth: number;
  /**
   * Weight of the line to the parent, for drawing (0..1).
   * For lines from ME: relative to the strongest line from ME, which has 1.
   */
  weight: number;
  /** True when a line between two songs rests on tags alone. */
  tagOnlyLink: boolean;
  /**
   * Set only when parent is ME. A taste or listened song hangs below another song instead when
   * the path through that song is stronger; use tasteSongs and the history to mark those.
   */
  origin: Origin | null;
}

/** The five parts of the score breakdown (docs 6.3). */
export interface Breakdown {
  /**
   * (1) Line to what is directly above it in the tree. kind 'me' means that the song itself is a taste song:
   * weight is TreeNode.weight, and the reasons are in Result.tasteSongs.
   */
  link:
    | { kind: 'me'; parent: typeof ME; weight: number }
    | { kind: 'song'; parent: string; w: number; coListen: number; tagSim: number; relation?: { kind: RelationKind; value: number } };
  /** (2) 1 + g * cos(profile, tags). The profile holds the sign-up genres and the listened songs. */
  tasteMultiplier: number;
  /** (3) Walk score from the starting point that contributes most: a listened song, or ME for the sign-up taste. */
  walk: { from: string; value: number };
  /**
   * (4) Combined score, and the share of each starting point (sums to 1, descending).
   * from is a listened song, or ME for the sign-up taste.
   */
  combined: { value: number; shares: { from: string; share: number }[] };
  /** The learned factor on the combined score (Prior), only when there is one for these listens; combined.value is without it. */
  learned?: number;
  /** (5) finalScore = relevance - penalty; similarTo is the pick that caused the penalty. */
  diversity: { relevance: number; penalty: number; similarTo: string | null; finalScore: number };
  /** (6) Set only when the user's adjustments (Feedback) changed this song's score or rank. */
  feedback?: FeedbackEffect;
}

/** What the adjustments did to one recommended song (live catalog docs 14). */
export interface FeedbackEffect {
  /** The taste multiplier without the feedback; step (2) shows the one with it. */
  tasteMultiplierBefore: number;
  /** Share of the combined score that comes from songs that were moved up (FEEDBACK start), 0..1. */
  seedShare: number;
  /** Factor on the combined score for having been moved down: 1 = none, at least 0.8. */
  penalty: number;
  /** True when the user's own order, not the score, put the song at this rank. */
  manualOrder: boolean;
}

/**
 * One press of 위로 or 아래로: `id` went from rank `from` to rank `to` and swapped places with `other`.
 * `at` is the time (ms), only a record. `after` is the latest listen at that moment (null: none yet); while it is
 * still the latest, the two songs of the latest move keep the ranks the user gave them.
 * `list` is the category (genre) whose five were shown; left out for '종합'. The order of the two songs counts in every
 * list, the exact ranks only in that one.
 */
export interface Move { id: string; from: number; to: number; at: number; other: string; after?: string | null; list?: GenreId }

/** The user's adjustments of the recommendations, oldest first. Stays in the browser. */
export interface Feedback { removed: string[]; moves: Move[] }

export const NO_FEEDBACK: Feedback = { removed: [], moves: [] };
/** Kept per list; older entries are dropped. */
export const MAX_FEEDBACK = 200;
/**
 * Starting point of the songs that were moved up, next to ME and the listened songs. It appears in
 * Breakdown.walk / combined.shares, but never in the tree.
 */
export const FEEDBACK = '@feedback';

export interface Recommendation { id: string; rank: number; score: number; breakdown: Breakdown | null }

export interface Result {
  root: typeof ME;
  recommendations: Recommendation[];
  /** ME and every song reachable from it, so every recommendation too. ME is the only root. */
  tree: Map<string, TreeNode>;
  /**
   * Usually up to 12, at most 24 when many artists and genres are chosen. Every chosen artist (up to MAX_ARTISTS)
   * and genre is represented. Songs of chosen artists first, then by score. Always empty for the old formula.
   */
  tasteSongs: TasteSong[];
  /**
   * How much the sign-up taste counts against all listens together, 0..1.
   * 1 before the first listen, then falling to 0.2 at the lowest; 0 without taste and for the old formula.
   */
  tasteWeight: number;
}

export interface Recommender {
  /** Does not contain ME. */
  songs: Map<string, Song>;
  links: Link[];
  /**
   * history is oldest first; the last entry is the latest listen.
   * genre: only songs of this genre are recommended ('추천 카테고리'). The scores and the tree are the same as without it.
   */
  recommend(taste: Taste, history: readonly string[], settings: Settings, feedback?: Feedback, genre?: GenreId | null): Result;
  /** Old formula (docs 5.6): knows no taste, so nothing without listens. breakdown is null. Removed songs are left out. */
  recommendOld(history: readonly string[], feedback?: Feedback): Result;
}

export const DEFAULT_SETTINGS: Settings = { alpha: 0.25, d: 0.86, lambda: 0.7 };
export const SETTING_RANGES: Record<keyof Settings, { min: number; max: number; step: number }> = {
  alpha: { min: 0.1, max: 0.6, step: 0.05 },
  d: { min: 0, max: 1.5, step: 0.02 },
  lambda: { min: 0.3, max: 1, step: 0.05 },
};
export const MAX_HISTORY = 100;
