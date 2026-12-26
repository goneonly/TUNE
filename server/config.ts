// Every constant of the server (design doc 5.0, 2.2 and 4.1). Change nothing here without a reason.

export const MIN_GAP_MS = 1100;
/** Hosts that want a longer gap than MIN_GAP_MS. iTunes Search allows roughly 20 calls a minute (design doc 13). */
export const HOST_GAP_MS: Readonly<Record<string, number>> = { 'itunes.apple.com': 3100 };
export const gapOf = (host: string) => Math.max(MIN_GAP_MS, HOST_GAP_MS[host] ?? 0);
export const TIMEOUT_MS = 10_000;
export const TRIES = 5;
export const TRIES_BACKGROUND = 3;
export const BLOCK_PAUSE_MS = 600_000;

export const POOL_SIZE = 150;
export const PER_ARTIST = 3;
export const HISTORY_IN_POOL = 30;
export const HISTORY_SEEDS = 12;
export const SONGS_PER_LIKED_ARTIST = 3;
export const SEEDS_PER_GENRE = 3;
export const SYNC_LISTS = 6;
export const EXPAND = 10;
export const EXPAND_WEIGHT = 0.3;
export const BRIDGE_ARTISTS = 3;
export const BRIDGE_WEIGHT = 0.5;
export const POOL_DEADLINE_MS = 12_000;
/** Looking for the songs of chosen artists and bridge songs stops waiting this long after the pool request began, so that listens and information of the chosen songs still fit before the deadline. The requests themselves go on. */
export const SEARCH_PHASE_MS = 7000;
/** The best neighbours (songs listened to together) of the latest listened songs that every pool keeps, before any taste-based song. */
export const NEIGHBOURS_KEPT = 40;
/** Of the songs that would widen the pool, this many get their own list now (best first); the rest come in the background. */
export const EXPAND_SYNC = 4;
/** Waiting for those lists stops this long after the pool request began. The requests themselves go on. */
export const EXPAND_PHASE_MS = 8000;
export const UNKNOWN_LISTENS = 1000;
export const DECAY = 0.86;
/** The most list requests one pool hands to the background queue. */
export const BACKGROUND_LISTS = 16;
/** Artists who sang or played on a song (④ recording.rels) kept per song (design: Korean non-idol songs). */
export const MAX_PERFORMERS = 4;
/** Of those, how many a bridge asks for songs (2 songs each, like a similar artist). */
export const BRIDGE_PERFORMERS = 2;
/** Similar artists a bridge ranks before it prefers the ones with stored songs. */
export const BRIDGE_ARTIST_CANDIDATES = 6;
/** A similar artist that shares a genre with the start's artist ranks (1 + this) times higher. */
export const GENRE_MATCH_BONUS = 1;
/** A song with fewer tags of its own than this also takes the tags of its album (release group). */
export const THIN_TAGS = 3;
/** Artist relations kept per song in a pool answer, strongest first. */
export const RELATIONS_PER_SONG = 6;

export const LABS = 'https://labs.api.listenbrainz.org';
export const LB = 'https://api.listenbrainz.org/1';
export const MB = 'https://musicbrainz.org/ws/2';

export const SIMILAR_RECORDINGS_ALGORITHM =
  'session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30';
export const SIMILAR_ARTISTS_ALGORITHM =
  'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';

export const METADATA_BATCH = 100;
export const POPULARITY_BATCH = 1000;

const DAY = 86_400_000;
/** How long stored information stays fresh (design doc 4.1). Older information is replaced when it can be, kept when not. */
export const TTL = {
  similar: 30 * DAY,
  similarEmpty: 7 * DAY,
  song: 90 * DAY,
  songMissing: 7 * DAY,
  listens: 30 * DAY,
  top: 30 * DAY,
  similarArtists: 30 * DAY,
  /** The outside answer to one search (normalized query and mode). Short: new songs appear every day. */
  search: DAY,
} as const;

/**
 * How much the cache may hold (design doc 4.3). Over the cap, what was used least recently goes first, down to
 * KEEP_RATIO of the cap; it is fetched again when it is needed. CACHE_DB_MB and CACHE_COVERS_MB change the caps.
 */
export const CACHE = {
  dbMb: 500,
  coversMb: 1024,
  keepRatio: 0.9,
  /** Songs used within this time are never removed: a pool that is being built may still need them. */
  recentMs: 3_600_000,
  /** How often the server writes the access times down and checks the caps. */
  checkMs: 60_000,
  /** Outside search answers are dropped this long after they were fetched (they are used for TTL.search). */
  searchKeepMs: 7 * DAY,
} as const;

const megabytes = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return (value !== undefined && value.trim() !== '' && Number.isFinite(n) && n > 0 ? n : fallback) * 1024 * 1024;
};
export const cacheLimits = (env: NodeJS.ProcessEnv = process.env) => ({
  dbBytes: Math.round(megabytes(env.CACHE_DB_MB, CACHE.dbMb)),
  coverBytes: Math.round(megabytes(env.CACHE_COVERS_MB, CACHE.coversMb)),
});

export const SCHEMA_VERSION = 6;
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_QUERY_LENGTH = 100;

export const userAgent = (env: NodeJS.ProcessEnv = process.env) =>
  'tune/0.2' + (env.CONTACT ? ` (${env.CONTACT})` : '');

// Importing listens from a music platform (docs/impl/D-platform-connect.md). No table, no stored user.
/** Listens read with one request (ListenBrainz allows up to 1000). */
export const IMPORT_SCAN = 300;
/** Matched listens handed to the browser: the history keeps 100 (MAX_HISTORY). */
export const IMPORT_MAX_LISTENS = 100;
/** Different tracks looked up by name at most, newest first. */
export const IMPORT_LOOKUPS = 100;
/** Rows per Labs acr-lookup request. */
export const ACR_BATCH = 50;
/** One import gives up after this long. */
export const IMPORT_DEADLINE_MS = 30_000;
