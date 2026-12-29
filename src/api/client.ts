// What the screen uses to talk to the local server (design doc 7.1). Every failure becomes an ApiError or an AbortError;
// a malformed answer is an error too, never a crash further down.
import { checkHint } from './place.ts';
import type { CoListen, Evidence, GenreId, GenreSongs, Prior, Relation, Song, Taste } from '../core/index.ts';
import { cleanSmall, EVIDENCE_KEYS, GENRES, RECAP_KINDS, RECAP_SIZE, RELATION_KINDS } from '../core/index.ts';
import type {
  Api, ApiError, ArtistBrief, ArtistsResponse, PoolRequest, PoolResponse, SearchMode, SearchResponse, SongBrief,
} from './types.ts';
import { ID_PATTERN, RECAP_PERIODS } from './types.ts';
import type { ImportedListen, ImportRequest, ImportResponse, MatchRequest, MatchResponse, PlatformRecap, PreviewResponse, RecapAnswer, RecapRequest } from './types.ts';

/** The client gives up on a request after this long (the server itself answers a pool within 12 seconds). */
export const CLIENT_TIMEOUT_MS = 20_000;
/** Most artists the sign-up screen asks for; the server fills what the chosen genres do not cover. */
const ARTIST_LIMIT = 120;
const MAX_QUERY = 100;

/** The error every rejected call carries: `code` for the program, `message` (Korean) to show on screen. */
export class ClientError extends Error implements ApiError {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export const MESSAGES = {
  offline: `서버에 연결할 수 없어요. ${checkHint()}`,
  timeout: '서버가 너무 늦게 답해요. 잠시 뒤에 다시 시도해 주세요.',
  server: '서버에 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.',
  badResponse: '서버의 답을 이해하지 못했어요. 화면을 새로고침해 보세요.',
  request: '요청을 처리하지 못했어요. 화면을 새로고침한 뒤 다시 시도해 주세요.',
};

/**
 * Whether the services (songs and artists modes) are worth asking. Hangul syllables, Han and kana say a lot in one
 * character; otherwise two letters or digits are needed. Only symbols, emoji, a lone jamo or a lone letter ask nothing.
 */
export function asksServices(query: string): boolean {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\uac00-\ud7a3]/u.test(query)) return true;
  return (query.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}

const abortError = () => new DOMException('The request was cancelled.', 'AbortError');

/** True for what a cancelled request rejects with. */
export function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/** An ApiError from anything that was thrown; unknown things become a generic one. */
export function toApiError(error: unknown): ApiError {
  if (typeof error === 'object' && error !== null) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof code === 'string' && typeof message === 'string' && message) return { code, message };
  }
  return { code: 'unknown', message: MESSAGES.server };
}

// ---- Checking what the server sent -------------------------------------------

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isList = <T>(value: unknown, test: (item: unknown) => item is T): value is T[] => Array.isArray(value) && value.every(test);

const isSongBrief = (v: unknown): v is SongBrief => isObject(v) && isString(v.id) && isString(v.title) && isString(v.artist);
const isArtistBrief = (v: unknown): v is ArtistBrief =>
  isObject(v) && isString(v.id) && isString(v.name) && isList(v.genres, isString);
const isTag = (v: unknown): v is Song['tags'][number] => isObject(v) && isString(v.name) && isNumber(v.count);
const isCredit = (v: unknown): v is Song['artists'][number] => isObject(v) && isString(v.id) && isString(v.name);
const isSong = (v: unknown): v is Song =>
  isObject(v) && isString(v.id) && isString(v.title) && isString(v.artist) && (v.region === 'KR' || v.region === 'OTHER')
  && (v.releaseDate === null || isString(v.releaseDate)) && typeof v.tagOnly === 'boolean' && isList(v.tags, isTag)
  && isList(v.artists, isCredit) && v.artists.length > 0;
const isEdge = (v: unknown): v is CoListen => isObject(v) && isString(v.source) && isString(v.target) && isNumber(v.score);
const isPrior = (v: unknown): v is Prior => isObject(v) && isNumber(v.power) && v.power > 0 && isObject(v.factors)
  && Object.values(v.factors).every((x) => isNumber(x) && x > 0);
const isRelation = (v: unknown): v is Relation => isObject(v) && isString(v.source) && isString(v.target)
  && (RELATION_KINDS as readonly string[]).includes(v.kind as string) && isNumber(v.strength) && v.strength > 0 && v.strength <= 1;

const bad = () => new ClientError('bad_response', MESSAGES.badResponse);

function searchResponse(value: unknown): SearchResponse {
  if (!isObject(value) || !isList(value.songs, isSongBrief) || !isList(value.artists, isArtistBrief)) throw bad();
  const { evidence } = value;
  if (evidence !== undefined && !(isObject(evidence) && EVIDENCE_KEYS.every((key) => isNumber(evidence[key]) && evidence[key] >= 0))) throw bad();
  return { songs: value.songs, artists: value.artists, ...(evidence !== undefined ? { evidence: evidence as unknown as Evidence } : {}) };
}

function artistsResponse(value: unknown): ArtistsResponse {
  if (!isObject(value) || !isList(value.artists, isArtistBrief) || !(value.fitting === undefined || isCount(value.fitting))) throw bad();
  return { artists: value.artists, ...(value.fitting !== undefined ? { fitting: value.fitting } : {}) };
}

function songList(value: unknown): SongBrief[] {
  if (!isList(value, isSongBrief)) throw bad();
  return value;
}

function genreSongs(value: unknown): GenreSongs {
  if (!isObject(value) || !GENRES.some((g) => g.id === value.id) || !isList(value.songs, isSong) || !isList(value.edges, isEdge)
    || !isList(value.relations, isRelation) || !isObject(value.listenCounts) || !Object.values(value.listenCounts).every(isNumber)
    || !isList(value.without, isString)) throw bad();
  return {
    id: value.id as GenreId, songs: value.songs, edges: value.edges, relations: value.relations,
    listenCounts: value.listenCounts as Record<string, number>, without: value.without,
  };
}

function poolResponse(value: unknown): PoolResponse {
  if (!isObject(value) || !isList(value.songs, isSong) || !isList(value.edges, isEdge) || !isObject(value.listenCounts)
    || !Object.values(value.listenCounts).every(isNumber) || !isList(value.missing, isString)
    || !isList(value.pendingArtists, isString) || typeof value.degraded !== 'boolean'
    || (value.relations !== undefined && !isList(value.relations, isRelation))
    || (value.prior !== undefined && !isPrior(value.prior))
    || (value.removed !== undefined && !isList(value.removed, isSongBrief))) throw bad();
  return {
    songs: value.songs, edges: value.edges,
    ...(value.relations !== undefined ? { relations: value.relations as Relation[] } : {}),
    listenCounts: value.listenCounts as Record<string, number>,
    ...(value.prior !== undefined ? { prior: value.prior as Prior } : {}),
    missing: value.missing, pendingArtists: value.pendingArtists, degraded: value.degraded,
    ...(value.removed !== undefined ? { removed: value.removed } : {}),
    ...(value.genre !== undefined ? { genre: genreSongs(value.genre) } : {}),
  };
}

/** A stored pool (pool-store.ts) with the right shape; null otherwise. */
export function readPool(value: unknown): PoolResponse | null {
  try { return poolResponse(value); } catch { return null; }
}

/** Only https addresses count; anything else becomes null, so the screen never plays an unexpected address. */
function previewResponse(value: unknown): PreviewResponse {
  const url = (v: unknown) => (v === null ? null : isString(v) && /^https:\/\//.test(v) ? v : undefined);
  if (!isObject(value)) throw bad();
  const previewUrl = url(value.previewUrl);
  const trackUrl = url(value.trackUrl);
  if (previewUrl === undefined || trackUrl === undefined) throw bad();
  return { previewUrl, trackUrl };
}

const isListen = (v: unknown): v is ImportedListen => isObject(v) && isString(v.id) && ID_PATTERN.test(v.id) && isNumber(v.at) && v.at > 0;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function importResponse(value: unknown): ImportResponse {
  if (!isObject(value) || !isList(value.listens, isListen) || !isList(value.songs, isSongBrief) || !isCount(value.found)
    || !isCount(value.missed) || !isCount(value.scanned) || typeof value.degraded !== 'boolean') throw bad();
  return { listens: value.listens, songs: value.songs, found: value.found, missed: value.missed, scanned: value.scanned, degraded: value.degraded };
}

/** `asked`: how many tracks were sent; the answer has as many ids. */
function matchResponse(value: unknown, asked: number): MatchResponse {
  const isMatch = (v: unknown): v is string | null => v === null || (isString(v) && ID_PATTERN.test(v));
  if (!isObject(value) || !isList(value.ids, isMatch) || value.ids.length !== asked || !isList(value.songs, isSongBrief)
    || typeof value.degraded !== 'boolean') throw bad();
  return { ids: value.ids, songs: value.songs, degraded: value.degraded };
}

const isShare = (v: unknown): v is number => isNumber(v) && v >= 0 && v <= 1 + 1e-9;
const isRecapRow = (v: unknown) => isObject(v) && isString(v.key) && isString(v.label) && (v.sub === null || isString(v.sub)) && isNumber(v.count) && v.count > 0 && isShare(v.share);

/** A platform's recap with the right shape, from the server or from what is stored (recap-store.ts); null otherwise. */
export function readPlatformRecap(value: unknown): PlatformRecap | null {
  if (!isObject(value) || !(RECAP_PERIODS as readonly unknown[]).includes(value.period) || (value.source !== 'stats' && value.source !== 'listens')) return null;
  const { recap } = value;
  if (!isObject(recap) || !isCount(recap.total) || !isCount(recap.counted) || !isCount(value.songs) || typeof value.capped !== 'boolean'
    || typeof value.degraded !== 'boolean' || !isShare(value.genreShare) || !isShare(value.eraShare) || !(value.updatedAt === null || isNumber(value.updatedAt))) return null;
  if (!RECAP_KINDS.every((kind) => { const rows = recap[kind]; return Array.isArray(rows) && rows.length <= RECAP_SIZE && rows.every(isRecapRow); })) return null;
  return value as unknown as PlatformRecap;
}

function recapAnswer(value: unknown): RecapAnswer {
  if (!isObject(value)) throw bad();
  if (value.done === false && (value.step === 'stats' || value.step === 'listens' || value.step === 'songs') && isCount(value.counted)) {
    return { done: false, step: value.step, counted: value.counted };
  }
  const recap = value.done === true ? readPlatformRecap(value.recap) : null;
  if (!recap) throw bad();
  return { done: true, recap };
}

// ---- The client ---------------------------------------------------------------

/** The error the server sent, if the body has the right shape. */
function errorFrom(body: unknown): ApiError | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message } = body.error;
  return isString(code) && isString(message) && message ? { code, message } : null;
}

export function createApiClient(
  fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
  timeoutMs = CLIENT_TIMEOUT_MS,
): Api {
  /** One call. `check` throws when the answer does not have the expected shape. */
  async function call<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown; empty?: boolean; timeoutMs?: number }, signal: AbortSignal | undefined, check: (body: unknown) => T): Promise<T> {
    if (signal?.aborted) throw abortError();
    const own = new AbortController();
    let timedOut = false;
    const onAbort = () => own.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      own.abort();
    }, init.timeoutMs ?? timeoutMs);
    try {
      let response: Response;
      let text: string;
      try {
        response = await fetchImpl(path, {
          method: init.method, signal: own.signal,
          headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
        text = await response.text();
      } catch (error) {
        if (signal?.aborted) throw abortError();
        if (timedOut) throw new ClientError('timeout', MESSAGES.timeout);
        if (isAbort(error)) throw abortError();
        throw new ClientError('offline', MESSAGES.offline);
      }
      let body: unknown;
      let isJson = true;
      try {
        body = JSON.parse(text);
      } catch {
        isJson = false;
      }
      if (!response.ok) {
        const known = isJson ? errorFrom(body) : null;
        if (known) throw new ClientError(known.code, known.message);
        if (response.status >= 500) throw new ClientError('server', MESSAGES.server);
        throw new ClientError('request', MESSAGES.request);
      }
      // 202 for /api/warm and /api/likely has no body.
      if (!isJson && !(init.empty && text.trim() === '')) throw bad();
      return check(body);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    search(q, mode: SearchMode, signal) {
      const query = [...q.trim()].slice(0, MAX_QUERY).join('');
      // Nothing to look for: answered here, the server is not bothered.
      if (mode !== 'local' && !asksServices(query)) return Promise.resolve({ songs: [], artists: [] });
      return call(`/api/search?q=${encodeURIComponent(query)}&mode=${mode}`, { method: 'GET' }, signal, searchResponse);
    },
    artists(genres: Taste['genres'], signal, small = []) {
      const chosen = (Object.entries(genres) as [GenreId, number][]).filter(([id, strength]) => GENRES.some((g) => g.id === id) && (strength === 1 || strength === 2));
      const list = chosen.map(([id, strength]) => `${id}:${strength}`).join(',');
      const below = cleanSmall(small, (big) => chosen.some(([id]) => id === big)).join(',');
      return call(`/api/artists?${list ? `genres=${encodeURIComponent(list)}&` : ''}${below ? `small=${encodeURIComponent(below)}&` : ''}limit=${ARTIST_LIMIT}`, { method: 'GET' }, signal, artistsResponse);
    },
    artistSongs(id, signal) {
      return call(`/api/artists/${encodeURIComponent(id)}/songs`, { method: 'GET' }, signal, songList);
    },
    similarArtists(id, signal) {
      return call(`/api/artists/${encodeURIComponent(id)}/similar`, { method: 'GET' }, signal, artistsResponse);
    },
    warm(artists) {
      if (!artists.length) return;
      call('/api/warm', { method: 'POST', body: { artists }, empty: true }, undefined, () => null).catch(() => {});
    },
    likely(song) {
      if (!ID_PATTERN.test(song)) return;
      call('/api/likely', { method: 'POST', body: { song }, empty: true }, undefined, () => null).catch(() => {});
    },
    pool(request: PoolRequest, signal) {
      return call('/api/pool', { method: 'POST', body: request }, signal, poolResponse);
    },
    preview(id, signal) {
      return call(`/api/preview/${encodeURIComponent(id)}`, { method: 'GET' }, signal, previewResponse);
    },
    importListens(request: ImportRequest, signal) {
      // Reading 300 listens and matching them can take up to 30 seconds on the server.
      return call(`/api/connect/${encodeURIComponent(request.platform)}/import`,
        { method: 'POST', body: { user: request.user }, timeoutMs: timeoutMs * 2 }, signal, importResponse);
    },
    matchTracks({ tracks }: MatchRequest, signal) {
      // Built anew: nothing but these names can travel, whatever else the object holds.
      const body = { tracks: tracks.map(({ title, artist, mbid }) => ({ title, artist, ...(mbid ? { mbid } : {}) })) };
      return call('/api/connect/file/match', { method: 'POST', body, timeoutMs: timeoutMs * 2 }, signal, (value) => matchResponse(value, tracks.length));
    },
    platformRecap(request: RecapRequest, signal) {
      return call(`/api/connect/${encodeURIComponent(request.platform)}/recap`,
        { method: 'POST', body: { user: request.user, period: request.period } }, signal, recapAnswer);
    },
  };
}
