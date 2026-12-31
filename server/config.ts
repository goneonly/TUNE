// Every constant of the server (design doc 5.0, 2.2 and 4.1). Change nothing here without a reason.

export const MIN_GAP_MS = 1100;
/** Hosts that want a longer gap than MIN_GAP_MS. iTunes Search allows roughly 20 calls a minute (design doc 13). */
export const HOST_GAP_MS: Readonly<Record<string, number>> = { 'itunes.apple.com': 3100 };
export const gapOf = (host: string) => Math.max(MIN_GAP_MS, HOST_GAP_MS[host] ?? 0);
export const TIMEOUT_MS = 10_000;
export const TRIES = 5;
export const TRIES_BACKGROUND = 3;
/** Work ahead (upstream.ts) is not worth a second try, and waits until no user has asked the host for this long. */
export const TRIES_AHEAD = 1;
export const AHEAD_IDLE_MS = 1500;
/** Likely work (the song that is probably pressed next): one more try, and background work leaves it the line for this long after each answer. */
export const TRIES_LIKELY = 2;
export const AFTER_LIKELY_MS = 700;
export const BLOCK_PAUSE_MS = 600_000;
/**
 * On a deployed server: the most requests that wait for one host. More people at once get what is stored right away,
 * instead of a place in a line that is longer than anybody waits. A pool gives up after 12 s, about 11 requests.
 */
export const MAX_WAITING = { user: 40, likely: 10, background: 300, ahead: 40 } as const;

export const POOL_SIZE = 150;
export const PER_ARTIST = 3;
export const HISTORY_IN_POOL = 30;
export const HISTORY_SEEDS = 12;
export const SONGS_PER_LIKED_ARTIST = 3;
export const SEEDS_PER_GENRE = 3;
/** With small genres chosen: starting songs of a big genre that carry them (at least one for each), and songs of the big genre next to them. */
export const SMALL_SEEDS = 4;
export const SEEDS_BESIDE_SMALL = 2;
/** Songs kept per small genre to choose from (server/small-seeds.ts), and the length from which a list counts as good. */
export const SMALL_SEEDS_KEPT = 12;
/** Shipped songs of the chosen small genres that a pool takes in, all of them together, before songs that only have room there. */
export const SMALL_FILL = 40;
/** Songs found by the learned model (taste-model.ts): the most that join a pool, how many are looked at, and how much being well known counts. Chosen in docs/impl/dl/candidates.md. */
export const LEARNED_PLACES = 60;
export const LEARNED_LOOK = 100;
export const LEARNED_POPULAR = 0.4;
/** The lists of so many of them are asked for in the background, so that later pools know who listens to them together. */
export const LEARNED_LISTS = 6;
export const MIN_RICH_LIST = 10;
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
/** Up to so many songs of a full pool may be unknown without anybody waiting for them: they are asked for after the answer (pool.ts). */
export const LATE_SONGS = 12;
export const DECAY = 0.86;
/** The most list requests one pool hands to the background queue. */
export const BACKGROUND_LISTS = 16;
/** After a pool: this many of its recommendations are prepared as if they had been pressed, with this many requests at most (pool.ts). */
export const AHEAD_SONGS = 5;
/** So many of them come before the lists that are asked for in the background (BACKGROUND_LISTS), the others after. */
export const AHEAD_FIRST = 2;
export const AHEAD_REQUESTS = 30;
/** The most requests for one song that is probably pressed next. */
export const LIKELY_REQUESTS = 14;
/** Lists that work ahead has laid ready, at most (in memory, about 20 KB each). */
export const PREPARED_LISTS = 300;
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
/** What one request of ⑦ gives at most, and how many recordings a part of a longer list should have, so that it stays below (catalog.ts completeArtist). */
export const ARTIST_PAGE = 100;
export const ARTIST_PART = 80;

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

// The recap of a connected platform (docs/impl/v2/2-platform-recap.md). No table, no stored user.
/** Most played songs asked for with the one request for the statistics (what ListenBrainz gives at most). */
export const RECAP_TOP_SONGS = 1000;
/** Statistics calculated longer ago than this are used only when no listen is newer; otherwise the listens are counted. */
export const RECAP_STATS_AGE_MS = 7 * DAY;
/** Without statistics: listens per request, and requests at most. Together the most listens that are counted (10,000). */
export const RECAP_PAGE = 1000;
export const RECAP_PAGES = 10;
/** Most played songs whose tags and release year are looked up (100 per request, stored ones are not asked for again). */
export const RECAP_LOOKUPS = 500;
/** Songs without an id that are looked for in the store by title and artist. */
export const RECAP_MATCHES = 100;
/** One question of the screen is answered after this long at the latest, with the progress. */
export const RECAP_WAIT_MS = 1000;
/** Nobody asked for this long: the counting stops. */
export const RECAP_IDLE_MS = 8000;
/** The counting ends after this long, with what has come. */
export const RECAP_DEADLINE_MS = 90_000;
/** Recaps counted at the same time (a person who tries all periods leaves some behind until they are idle). */
export const RECAP_JOBS = 6;
