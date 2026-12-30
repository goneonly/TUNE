// The contract between the server (server/) and the screen (src/ui, src/api/client.ts): design doc 5.3 and 7.1.
// Plain data only, so that both sides, and Node's type stripping, can import it. Do not add behaviour here.
import type { CoListen, Evidence, GenreId, GenreSongs, Recap, Prior, Relation, SmallGenreId, Song, Taste } from '../core/index.ts';

/** Every song and artist id is a MusicBrainz UUID; the server answers 400 `bad_id` to anything else. */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the server sends instead of the body on any error. `message` is Korean and fit to show on screen. */
export interface ApiError { code: string; message: string }
/** The JSON body of an error response. */
export interface ApiErrorBody { error: ApiError }

/** A song in a list or a search result, before the user has chosen it. */
export interface SongBrief {
  id: string; title: string; artist: string;
  /** True when an album cover is known (GET /api/cover/<id>); left out otherwise. */
  cover?: boolean;
}

/**
 * GET /api/cover/<songId>?size=250|500 (design doc 5.3): the album cover from the Cover Art Archive, through this server.
 * The picture's bytes (image/jpeg or the archive's type), kept by the browser for 7 days. 404 when there is no cover.
 */
export const COVER_SIZES = [250, 500] as const;

/** An artist in a list or a search result. genres: the artist's own genres, best fit first; can be empty. */
export interface ArtistBrief { id: string; name: string; genres: GenreId[] }

/** GET /api/search?q=<1-100 characters>&mode=local|songs|artists. At most 8 songs and 3 artists. */
export type SearchMode = 'local' | 'songs' | 'artists';
/** evidence: what speaks for a song, an artist or both (core/intent.ts); the screen orders the two groups by it. Left out by old servers. */
export interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[]; evidence?: Evidence }

/**
 * GET /api/artists?genres=jazz:2,kpop:1&small=bebop,cool%20jazz&limit=<1-120, default 60>: artists for the sign-up screen.
 * small: chosen small genres, left out without any. fitting: only with small genres; so many artists at the front were chosen for them
 * and for the big genres without one, whatever their own big genres are.
 */
export interface ArtistsResponse { artists: ArtistBrief[]; fitting?: number }
// GET /api/artists/<id>/similar answers with ArtistsResponse too: at most 24 artists to show beside a chosen one, best first.
// GET /api/artists/<id>/songs answers with SongBrief[] (the artist's 10 most listened songs).
// POST /api/warm { artists: string[] } answers 202 without a body.

/**
 * POST /api/pool. history: song ids, oldest first, at most MAX_HISTORY (100). The server rejects with 400
 * a request that has a field Taste does not have, such as a name or a birth year.
 * removed: songs the user took out of the recommendations (at most MAX_FEEDBACK); left out when there are none. Only song ids.
 * genre: the category chosen in the bar above the five songs; left out for '종합'. It stays on this computer.
 */
export interface PoolRequest { taste: Taste; history: string[]; removed?: string[]; genre?: GenreId }

/** Up to 150 songs around the taste and the latest listens, ready for createRecommender({ nodes, edges, listenCounts }). */
export interface PoolResponse {
  /** The core Song, with `artists`. */
  songs: Song[];
  /** Only lines whose two songs are both in `songs`; source < target. */
  edges: CoListen[];
  /** Artist relations between songs of `songs` (design: Korean non-idol songs); the server always sends them. */
  relations?: Relation[];
  /** Every song in `songs`; 1 or more. */
  listenCounts: Record<string, number>;
  /** What was learned about the songs of `songs` and of `genre` for these listens; left out without a model or without a listen it knows. */
  prior?: Prior;
  /** Listened songs the services know nothing about. */
  missing: string[];
  /** Chosen artists whose songs are still being looked for; ask again in a few seconds. */
  pendingArtists: string[];
  /** An outside service had trouble, so only stored information was used. */
  degraded: boolean;
  /** The names of the removed songs of the request that the server knows; left out when there are none. They are in no list above. */
  removed?: SongBrief[];
  /** Only when the request named a genre: more songs of it (none when the pool has enough). Everything above is the same without it. */
  genre?: GenreSongs;
}

/** What src/ui talks to. src/api/client.ts calls the server; tests give a fake. A rejected promise is an ApiError or an AbortError. */
export interface Api {
  search(q: string, mode: SearchMode, signal: AbortSignal): Promise<SearchResponse>;
  artists(genres: Taste['genres'], signal: AbortSignal, small?: readonly SmallGenreId[]): Promise<ArtistsResponse>;
  artistSongs(id: string, signal: AbortSignal): Promise<SongBrief[]>;
  /** GET /api/artists/<id>/similar. Optional so that fakes without it still fit; the sign-up then shows no related artists. */
  similarArtists?(id: string, signal: AbortSignal): Promise<ArtistsResponse>;
  /** Ask the server to fetch the songs of chosen artists ahead of time. A failure is ignored. */
  warm(artists: string[]): void;
  /**
   * POST /api/likely { song }: this song is on the screen and will probably be pressed next; the server gets ready for it. Only the id travels,
   * 202 without a body, a failure is ignored. Optional so that fakes without it still fit.
   */
  likely?(song: string): void;
  pool(request: PoolRequest, signal: AbortSignal): Promise<PoolResponse>;
  /** GET /api/preview/<songId>. Optional so that fakes without it still fit; the screen then shows no play buttons. */
  preview?(id: string, signal: AbortSignal): Promise<PreviewResponse>;
  /** POST /api/connect/<platform>/import. Optional so that fakes without it still fit; the screen then shows ListenBrainz as 준비 중. */
  importListens?(request: ImportRequest, signal: AbortSignal): Promise<ImportResponse>;
  /** POST /api/connect/file/match. Optional so that fakes without it still fit; the screen then offers no history files. */
  matchTracks?(request: MatchRequest, signal: AbortSignal): Promise<MatchResponse>;
  /** POST /api/connect/<platform>/recap. Optional so that fakes without it still fit; the recap then counts the listens of this app. */
  platformRecap?(request: RecapRequest, signal: AbortSignal): Promise<RecapAnswer>;
}

/**
 * GET /api/preview/<songId> (design doc 13): a 30-second clip on Apple's servers (the screen plays 10 seconds of it)
 * and the song's page there. Both null when iTunes has no matching track. 404 `unknown_song` for a song not in the store.
 */
export interface PreviewResponse { previewUrl: string | null; trackUrl: string | null }

/** Music platforms whose listens can be imported (docs/impl/D-platform-connect.md). Only ListenBrainz for now. */
export type LinkPlatform = 'listenbrainz';
/** A user name on the platform: 1-64 characters after NFC and trimming, no control characters, no / or \. */
export const MAX_USER_LENGTH = 64;
export const USER_PATTERN = /^[^\p{Cc}\p{Cf}\/\\]{1,64}$/u;

/** POST /api/connect/<platform>/import with the body { user }. Nothing is stored on the server. */
export interface ImportRequest { platform: LinkPlatform; user: string }
/** One imported listen: a song of the catalog and when it was played (epoch ms, from the platform). */
export interface ImportedListen { id: string; at: number }
export interface ImportResponse {
  /** Oldest first, at most 100, the same song twice in a row only once. */
  listens: ImportedListen[];
  /** One per song in `listens`, in the order they first appear, for their names. */
  songs: SongBrief[];
  /** Different songs in `listens`. */
  found: number;
  /** Different tracks (title + main artist) among the listens considered that matched no song. */
  missed: number;
  /** Listens read from the platform (at most 300). */
  scanned: number;
  /** A lookup failed or ran out of time: some tracks were not checked. */
  degraded: boolean;
}

/**
 * POST /api/connect/file/match (docs/impl/v3/a-history-file.md): the songs of a history file that the browser read.
 * Only these names travel, never when or how often a song was played; nothing about them is stored or logged.
 */
export const MAX_FILE_TRACKS = 300;
/** Longest title and artist, in UTF-16 units. */
export const MAX_TRACK_NAME = 200;
export interface NamedTrack { title: string; artist: string; mbid?: string }
export interface MatchRequest { tracks: NamedTrack[] }
export interface MatchResponse {
  /** One per track of the request, in its order; null for a track that matched no song. */
  ids: (string | null)[];
  /** One per song in `ids`, for their names. */
  songs: SongBrief[];
  /** A lookup failed or ran out of time: some tracks were not checked. */
  degraded: boolean;
}

/** The periods of a platform's recap: this month, this year, everything. Months and years begin at 0:00 UTC, as on ListenBrainz. */
export const RECAP_PERIODS = ['month', 'year', 'all'] as const;
export type RecapPeriod = (typeof RECAP_PERIODS)[number];
/** POST /api/connect/<platform>/recap with the body { user, period }. Nothing about the user is stored on the server. */
export interface RecapRequest { platform: LinkPlatform; user: string; period: RecapPeriod }

/** What a platform reported about one period (docs/impl/v2/2-platform-recap.md). */
export interface PlatformRecap {
  period: RecapPeriod;
  /** stats: the platform's own statistics. listens: the listens themselves, counted here. */
  source: 'stats' | 'listens';
  /** The Top 10 lists. total and counted are the listens that were counted. */
  recap: Recap;
  /** Different songs that were counted. */
  songs: number;
  /** There is more than was counted: only the most played 1,000 songs (stats) or the latest 10,000 listens (listens). */
  capped: boolean;
  /** Share of the listens (0..1) whose song has a genre, and a release year. */
  genreShare: number;
  eraShare: number;
  /** When the platform calculated its statistics (epoch ms); null for counted listens. */
  updatedAt: number | null;
  /** Tags and years of some songs could not be looked up now. */
  degraded: boolean;
}
/** Counting can take a while: until it is done the answer is how far it is, and the screen asks again. */
export type RecapAnswer =
  | { done: true; recap: PlatformRecap }
  | { done: false; step: 'stats' | 'listens' | 'songs'; counted: number };
