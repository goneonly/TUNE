// The contract between the server (server/) and the screen (src/ui, src/api/client.ts): design doc 5.3 and 7.1.
// Plain data only, so that both sides, and Node's type stripping, can import it. Do not add behaviour here.
import type { CoListen, GenreId, Relation, Song, Taste } from '../core/index.ts';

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
export interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[] }

/** GET /api/artists?genres=jazz:2,kpop:1&limit=<1-120, default 60>: artists for the sign-up screen. */
export interface ArtistsResponse { artists: ArtistBrief[] }
// GET /api/artists/<id>/songs answers with SongBrief[] (the artist's 10 most listened songs).
// POST /api/warm { artists: string[] } answers 202 without a body.

/**
 * POST /api/pool. history: song ids, oldest first, at most MAX_HISTORY (100). The server rejects with 400
 * a request that has a field Taste does not have, such as a name or a birth year.
 * removed: songs the user took out of the recommendations (at most MAX_FEEDBACK); left out when there are none. Only song ids.
 */
export interface PoolRequest { taste: Taste; history: string[]; removed?: string[] }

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
  /** Listened songs the services know nothing about. */
  missing: string[];
  /** Chosen artists whose songs are still being looked for; ask again in a few seconds. */
  pendingArtists: string[];
  /** An outside service had trouble, so only stored information was used. */
  degraded: boolean;
}

/** What src/ui talks to. src/api/client.ts calls the server; tests give a fake. A rejected promise is an ApiError or an AbortError. */
export interface Api {
  search(q: string, mode: SearchMode, signal: AbortSignal): Promise<SearchResponse>;
  artists(genres: Taste['genres'], signal: AbortSignal): Promise<ArtistsResponse>;
  artistSongs(id: string, signal: AbortSignal): Promise<SongBrief[]>;
  /** Ask the server to fetch the songs of chosen artists ahead of time. A failure is ignored. */
  warm(artists: string[]): void;
  pool(request: PoolRequest, signal: AbortSignal): Promise<PoolResponse>;
  /** GET /api/preview/<songId>. Optional so that fakes without it still fit; the screen then shows no play buttons. */
  preview?(id: string, signal: AbortSignal): Promise<PreviewResponse>;
  /** POST /api/connect/<platform>/import. Optional so that fakes without it still fit; the screen then shows ListenBrainz as 준비 중. */
  importListens?(request: ImportRequest, signal: AbortSignal): Promise<ImportResponse>;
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
