// Addresses, input checks and the static files (design doc 3.3 and 5.3).
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { cleanSmall, ERAS, GENRES, MAX_ARTISTS, MAX_FEEDBACK, MAX_HISTORY, SMALL_GENRES } from '../src/core/index.ts';
import type { EraId, GenreId, SmallGenreId, Strength, Taste } from '../src/core/index.ts';
import { ID_PATTERN, MAX_FILE_TRACKS, MAX_TRACK_NAME, RECAP_PERIODS, USER_PATTERN } from '../src/api/types.ts';
import type { ApiErrorBody, NamedTrack, PoolRequest, RecapPeriod, SearchMode } from '../src/api/types.ts';
import type { CacheKeeper } from './cache.ts';
import type { Catalog } from './catalog.ts';
import { MAX_BODY_BYTES, MAX_QUERY_LENGTH, POOL_DEADLINE_MS } from './config.ts';
import { createCompany, createLimiter, HOME, SITE_HEADERS, visitorOf } from './deploy.ts';
import type { Company, Kind, Limiter, Site } from './deploy.ts';
import { NoSongsError } from './pool.ts';
import type { PoolService } from './pool.ts';
import { COVER_SIZES } from './covers.ts';
import type { CoverService, CoverSize } from './covers.ts';
import type { PreviewService } from './preview.ts';
import type { SearchService } from './search.ts';
import { CONNECT_MESSAGES, ConnectError } from './connect.ts';
import type { ConnectService } from './connect.ts';
import type { RecapService } from './platform-recap.ts';

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const GENRE_IDS = new Set<string>(GENRES.map(({ id }) => id));
const SMALL_IDS = new Set<string>(SMALL_GENRES.map(({ id }) => id));
const ERA_IDS = new Set<string>(ERAS.map(({ id }) => id));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const isStrength = (value: unknown): value is Strength => value === 1 || value === 2;

/**
 * At home localhost or 127.0.0.1, any port: anything else could be a web page talking to this server by a rebinding trick.
 * On the internet only the names of the site.
 */
export const hostAllowed = (host: string | undefined, site: Site = HOME) => host !== undefined
  && (site.open ? site.hosts.has(host.toLowerCase().replace(/:\d{1,5}$/, '')) : /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(host));

/** What a request counts as; undefined for the ones that are not counted. */
export function kindOf(path: string, mode: string | null): Kind | undefined {
  if (path === '/api/search') return mode === 'songs' || mode === 'artists' ? 'ask' : 'look';
  if (path === '/api/artists') return 'look';
  if (path === '/api/pool') return 'pool';
  if (path === '/api/likely') return 'likely';
  if (path.startsWith('/api/cover/')) return 'cover';
  if (path.startsWith('/api/connect/')) return path.endsWith('/recap') ? 'recap' : 'connect';
  return 'ask';
}

/** The other end of the connection is this computer. /api/cache-stats answers only then. */
export const isLocalAddress = (address: string | undefined) =>
  address === '127.0.0.1' || address === '::ffff:127.0.0.1' || address === '::1';

const bad = (code: string, message: string) => new HttpError(400, code, message);

/** Fields a body may have: anything else (a name, a birth year) is refused, so that it can never travel on. */
function onlyKeys(value: Record<string, unknown>, allowed: string[], what: string) {
  const extra = Object.keys(value).find((key) => !allowed.includes(key));
  if (extra !== undefined) throw bad('unknown_field', `${what}에 받을 수 없는 항목이 있어요.`);
}

export function parseTaste(value: unknown): Taste {
  if (!isRecord(value)) throw bad('bad_taste', '취향 형식이 올바르지 않아요.');
  onlyKeys(value, ['genres', 'artists', 'eras', 'small'], '취향');
  const { genres, artists, eras } = value;
  if (value.small !== undefined && !Array.isArray(value.small)) throw bad('bad_taste', '취향 형식이 올바르지 않아요.');
  if (!isRecord(genres) || !isRecord(artists) || !Array.isArray(eras)) throw bad('bad_taste', '취향 형식이 올바르지 않아요.');
  const parsedGenres: Taste['genres'] = {};
  for (const [id, strength] of Object.entries(genres)) {
    if (!GENRE_IDS.has(id)) throw bad('bad_genre', '알 수 없는 장르예요.');
    if (!isStrength(strength)) throw bad('bad_strength', '좋아하는 정도는 1이나 2여야 해요.');
    parsedGenres[id as GenreId] = strength;
  }
  const parsedArtists: Taste['artists'] = {};
  const artistIds = Object.keys(artists);
  if (artistIds.length > MAX_ARTISTS) throw bad('too_many_artists', `가수는 ${MAX_ARTISTS}팀까지 고를 수 있어요.`);
  for (const id of artistIds) {
    if (!isId(id)) throw bad('bad_id', '가수 번호가 올바르지 않아요.');
    const strength = artists[id];
    if (!isStrength(strength)) throw bad('bad_strength', '좋아하는 정도는 1이나 2여야 해요.');
    parsedArtists[id] = strength;
  }
  const parsedEras: EraId[] = [];
  for (const era of eras as unknown[]) {
    if (typeof era !== 'string' || !ERA_IDS.has(era)) throw bad('bad_era', '알 수 없는 시대예요.');
    if (!parsedEras.includes(era as EraId)) parsedEras.push(era as EraId);
  }
  const small = cleanSmall(value.small, (big) => parsedGenres[big] !== undefined);
  return { genres: parsedGenres, artists: parsedArtists, eras: parsedEras, ...(small.length > 0 ? { small } : {}) };
}

export function parsePoolRequest(body: unknown): PoolRequest {
  if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
  onlyKeys(body, ['taste', 'history', 'removed', 'genre'], '요청');
  const taste = parseTaste(body.taste);
  const { history, removed } = body;
  if (!Array.isArray(history) || history.length > MAX_HISTORY) throw bad('bad_history', `들은 기록은 ${MAX_HISTORY}곡까지 보낼 수 있어요.`);
  if (!history.every(isId)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
  if (body.genre !== undefined && (typeof body.genre !== 'string' || !GENRE_IDS.has(body.genre))) throw bad('bad_genre', '알 수 없는 장르예요.');
  const chosen = body.genre !== undefined ? { genre: body.genre as GenreId } : {};
  if (removed === undefined) return { taste, history: history as string[], ...chosen };
  if (!Array.isArray(removed)) throw bad('bad_removed', '뺀 곡 목록이 올바르지 않아요.');
  if (removed.length > MAX_FEEDBACK) throw bad('too_many_removed', `뺀 곡은 ${MAX_FEEDBACK}곡까지 보낼 수 있어요.`);
  if (!removed.every(isId)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
  const unique = [...new Set(removed as string[])];
  return { taste, history: history as string[], ...(unique.length > 0 ? { removed: unique } : {}), ...chosen };
}

/** A match request may be larger than the others: MAX_FILE_TRACKS names of three bytes a character. */
const MAX_MATCH_BYTES = 400 * 1024;

export function parseTracks(body: unknown): NamedTrack[] {
  if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
  onlyKeys(body, ['tracks'], '요청');
  const { tracks } = body;
  if (!Array.isArray(tracks) || tracks.length < 1 || tracks.length > MAX_FILE_TRACKS) throw bad('bad_tracks', `노래는 1곡에서 ${MAX_FILE_TRACKS}곡까지 보낼 수 있어요.`);
  const isName = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TRACK_NAME;
  return (tracks as unknown[]).map((track) => {
    if (!isRecord(track)) throw bad('bad_track', '노래 형식이 올바르지 않아요.');
    onlyKeys(track, ['title', 'artist', 'mbid'], '노래');
    const { title, artist, mbid } = track;
    if (!isName(title) || !isName(artist)) throw bad('bad_track', '노래 형식이 올바르지 않아요.');
    if (mbid !== undefined && !isId(mbid)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
    return { title: title.trim(), artist: artist.trim(), ...(mbid !== undefined ? { mbid } : {}) };
  });
}

function parseGenreQuery(value: string | null): Taste['genres'] {
  const genres: Taste['genres'] = {};
  if (value === null || value === '') return genres;
  for (const part of value.split(',')) {
    const [id, strength, ...rest] = part.split(':');
    if (!id || !GENRE_IDS.has(id) || rest.length > 0) throw bad('bad_genre', '알 수 없는 장르예요.');
    if (strength !== '1' && strength !== '2') throw bad('bad_strength', '좋아하는 정도는 1이나 2여야 해요.');
    genres[id as GenreId] = Number(strength) as Strength;
  }
  return genres;
}

/** Small genres by name, with commas between them. Known ones below a genre that is not chosen are left out, as in a taste. */
function parseSmallQuery(value: string | null, genres: Taste['genres']): SmallGenreId[] {
  if (value === null || value === '') return [];
  const names = value.split(',');
  if (!names.every((name) => SMALL_IDS.has(name))) throw bad('bad_genre', '알 수 없는 장르예요.');
  return cleanSmall(names, (big) => genres[big] !== undefined);
}

export interface Services {
  catalog: Catalog; search: SearchService; pool: PoolService; preview?: PreviewService; covers?: CoverService; cache?: CacheKeeper;
  connect?: ConnectService; recaps?: RecapService; site?: Site; limiter?: Limiter; company?: Company;
}

export function createApi({ catalog, search, pool, preview, covers, cache, connect, recaps, site = HOME, limiter = createLimiter(), company = createCompany() }: Services) {
  /** The connections of a platform are for this computer only, or for everybody when the server is on the internet. */
  const mayConnect = (req: IncomingMessage) => site.open || isLocalAddress(req.socket?.remoteAddress);
  function send(res: ServerResponse, status: number, body?: unknown) {
    if (res.headersSent || res.writableEnded) return;
    if (body === undefined) { res.writeHead(status).end(); return; }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  const fail = (res: ServerResponse, error: HttpError) =>
    send(res, error.status, { error: { code: error.code, message: error.message } } satisfies ApiErrorBody);

  function readJson(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<unknown> {
    const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    if (type !== 'application/json') return Promise.reject(new HttpError(415, 'bad_content_type', '요청은 JSON이어야 해요.'));
    const declared = Number(req.headers['content-length']);
    if (declared > limit) {
      req.resume();
      return Promise.reject(new HttpError(413, 'too_large', '요청이 너무 커요.'));
    }
    return new Promise((resolveBody, reject) => {
      const parts: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) { reject(new HttpError(413, 'too_large', '요청이 너무 커요.')); req.destroy(); return; }
        parts.push(chunk);
      });
      req.on('end', () => {
        try { resolveBody(JSON.parse(Buffer.concat(parts).toString('utf8'))); }
        catch { reject(bad('bad_json', '요청을 읽을 수 없어요.')); }
      });
      req.on('error', reject);
    });
  }

  async function route(req: IncomingMessage, res: ServerResponse, signal: AbortSignal) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    // Only the path is checked, as it was written: the query may hold any text (AC/DC, a\\b, </script>, %2F).
    const rawPath = (req.url ?? '').split(/[?#]/, 1)[0]!;
    if (rawPath.includes('..') || rawPath.includes('//') || rawPath.includes('\\') || /%2e|%2f|%5c/i.test(rawPath)) {
      throw new HttpError(404, 'not_found', '없는 주소예요.');
    }
    const method = req.method ?? 'GET';
    const need = (allowed: string) => { if (method !== allowed) throw new HttpError(405, 'method_not_allowed', '지원하지 않는 요청이에요.'); };

    if (site.open) {
      const kind = kindOf(path, url.searchParams.get('mode'));
      const wait = kind ? limiter.take(visitorOf(req), kind) : 0;
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        throw new HttpError(429, 'too_many', '요청이 너무 많아요. 잠시 뒤에 다시 시도해 주세요.');
      }
      if (kind && kind !== 'look' && kind !== 'cover' && kind !== 'likely' && company.came(visitorOf(req))) pool.expectNothing();
    }
    if (path === '/api/search') {
      need('GET');
      const q = (url.searchParams.get('q') ?? '').trim();
      if (q.length < 1 || q.length > MAX_QUERY_LENGTH) throw bad('bad_query', `검색어는 1자에서 ${MAX_QUERY_LENGTH}자까지예요.`);
      const mode = url.searchParams.get('mode') ?? 'local';
      if (mode !== 'local' && mode !== 'songs' && mode !== 'artists') throw bad('bad_mode', '검색 방식이 올바르지 않아요.');
      return send(res, 200, await search.search(q, mode as SearchMode, signal));
    }
    if (path === '/api/artists') {
      need('GET');
      const genres = parseGenreQuery(url.searchParams.get('genres'));
      const small = parseSmallQuery(url.searchParams.get('small'), genres);
      const raw = url.searchParams.get('limit');
      const limit = raw === null ? 60 : /^\d{1,3}$/.test(raw) ? Number(raw) : 0;
      if (limit < 1 || limit > 120) throw bad('bad_limit', '개수는 1에서 120 사이여야 해요.');
      return send(res, 200, search.artists(genres, limit, small));
    }
    const related = /^\/api\/artists\/([^/]+)\/similar$/.exec(path);
    if (related) {
      need('GET');
      if (!isId(related[1])) throw bad('bad_id', '가수 번호가 올바르지 않아요.');
      return send(res, 200, await search.relatedArtists(related[1], signal));
    }
    const songs = /^\/api\/artists\/([^/]+)\/songs$/.exec(path);
    if (songs) {
      need('GET');
      if (!isId(songs[1])) throw bad('bad_id', '가수 번호가 올바르지 않아요.');
      try {
        return send(res, 200, await search.artistSongs(songs[1], signal));
      } catch (error) {
        if (signal.aborted) return;
        console.error('artist songs failed:', error instanceof Error ? error.message : error);
        throw new HttpError(503, 'unavailable', '지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.');
      }
    }
    const coverPath = /^\/api\/cover\/([^/]+)$/.exec(path);
    if (coverPath && covers) {
      need('GET');
      if (!isId(coverPath[1])) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
      const size = Number(url.searchParams.get('size') ?? '250');
      if (!COVER_SIZES.includes(size as CoverSize)) throw bad('bad_size', '크기는 250이나 500이어야 해요.');
      let cover;
      try {
        cover = await covers.get(coverPath[1], size as CoverSize);
      } catch (error) {
        if (signal.aborted) return;
        console.error('cover failed:', error instanceof Error ? error.message : error);
        throw new HttpError(503, 'unavailable', '지금은 앨범 표지를 불러올 수 없어요.');
      }
      if (cover === null) throw new HttpError(404, 'no_cover', '앨범 표지가 없어요.');
      if (res.headersSent || res.writableEnded) return;
      res.writeHead(200, {
        'Content-Type': cover.type, 'Content-Length': cover.body.length, 'Cache-Control': 'max-age=604800',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(cover.body);
      return;
    }
    const previewPath = /^\/api\/preview\/([^/]+)$/.exec(path);
    if (previewPath && preview) {
      need('GET');
      if (!isId(previewPath[1])) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
      let answer;
      try {
        answer = await preview.lookup(previewPath[1], signal);
      } catch (error) {
        if (signal.aborted) return;
        console.error('preview failed:', error instanceof Error ? error.message : error);
        throw new HttpError(503, 'unavailable', '지금은 미리듣기를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.');
      }
      if (answer === null) throw new HttpError(404, 'unknown_song', '모르는 노래예요.');
      return send(res, 200, answer);
    }
    if (path === '/api/cache-stats' && cache) {
      need('GET');
      if (site.open || !isLocalAddress(req.socket?.remoteAddress)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 볼 수 있어요.');
      return send(res, 200, cache.report());
    }
    const connectPath = /^\/api\/connect\/([^/]+)\/import$/.exec(path);
    if (connectPath && connect) {
      need('POST');
      if (!mayConnect(req)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 쓸 수 있어요.');
      if (connectPath[1] !== 'listenbrainz') throw new HttpError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['user'], '요청');
      const user = typeof body.user === 'string' ? body.user.normalize('NFC').trim() : '';
      if (!USER_PATTERN.test(user)) throw bad('bad_user', '사용자 이름을 확인해 주세요.');
      try {
        return send(res, 200, await connect.importListens('listenbrainz', user, signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ConnectError) throw new HttpError(error.status, error.code, error.message);
        // Never the user name: only the kind of error.
        console.error('import failed:', error instanceof Error ? error.name : 'error');
        throw new HttpError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
      }
    }
    if (path === '/api/connect/file/match' && connect) {
      need('POST');
      if (!mayConnect(req)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 쓸 수 있어요.');
      const tracks = parseTracks(await readJson(req, MAX_MATCH_BYTES));
      try {
        return send(res, 200, await connect.matchTracks(tracks, visitorOf(req), signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ConnectError) throw new HttpError(error.status, error.code, error.message);
        // Never a title or an artist: only the kind of error.
        console.error('match failed:', error instanceof Error ? error.name : 'error');
        throw new HttpError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
      }
    }
    const recapPath = /^\/api\/connect\/([^/]+)\/recap$/.exec(path);
    if (recapPath && recaps) {
      need('POST');
      if (!mayConnect(req)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 쓸 수 있어요.');
      if (recapPath[1] !== 'listenbrainz') throw new HttpError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['user', 'period'], '요청');
      const user = typeof body.user === 'string' ? body.user.normalize('NFC').trim() : '';
      if (!USER_PATTERN.test(user)) throw bad('bad_user', '사용자 이름을 확인해 주세요.');
      if (!(RECAP_PERIODS as readonly unknown[]).includes(body.period)) throw bad('bad_period', '기간이 올바르지 않아요.');
      try {
        return send(res, 200, await recaps.recap(user, body.period as RecapPeriod, signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ConnectError) throw new HttpError(error.status, error.code, error.message);
        // Never the user name: only the kind of error.
        console.error('recap failed:', error instanceof Error ? error.name : 'error');
        throw new HttpError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
      }
    }
    if (path === '/api/warm') {
      need('POST');
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['artists'], '요청');
      const { artists } = body;
      if (!Array.isArray(artists) || artists.length > MAX_ARTISTS) throw bad('too_many_artists', `가수는 ${MAX_ARTISTS}팀까지 보낼 수 있어요.`);
      if (!artists.every(isId)) throw bad('bad_id', '가수 번호가 올바르지 않아요.');
      for (const id of new Set(artists as string[])) catalog.topSongs(id, 10, 'background').catch(() => {});
      return send(res, 202);
    }
    if (path === '/api/likely') {
      need('POST');
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['song'], '요청');
      if (!isId(body.song)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
      if (!site.open || company.alone(visitorOf(req))) void pool.expect(body.song);
      return send(res, 202);
    }
    if (path === '/api/pool') {
      need('POST');
      const request = parsePoolRequest(await readJson(req));
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(POOL_DEADLINE_MS)]);
      try {
        return send(res, 200, await pool.build(request, deadline));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof NoSongsError) throw new HttpError(503, 'no_songs', '지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.');
        throw error;
      }
    }
    throw new HttpError(404, 'not_found', '없는 주소예요.');
  }

  return async function handleApi(req: IncomingMessage, res: ServerResponse) {
    if (site.open) for (const [name, value] of Object.entries(SITE_HEADERS)) res.setHeader(name, value);
    // For the platform that runs the server, which asks with a host name of its own. It says nothing about the site.
    if (req.url === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) { send(res, 200, { ok: true }); return; }
    if (!hostAllowed(req.headers.host, site)) { fail(res, new HttpError(403, 'bad_host', '이 주소로는 열 수 없어요.')); return; }
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    try {
      await route(req, res, gone.signal);
    } catch (error) {
      if (error instanceof HttpError) fail(res, error);
      else {
        console.error('request failed:', error instanceof Error ? error.name : 'error');
        fail(res, new HttpError(500, 'server_error', '서버에 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.'));
      }
    }
  };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json',
};

/** Serves the files of `root`. A path that leaves it, or any file that is not there, is a 404 (or index.html for a page). */
export function createStatic(root: string, site: Site = HOME) {
  const base = resolve(root);
  return function serveStatic(req: IncomingMessage, res: ServerResponse) {
    if (site.open) for (const [name, value] of Object.entries(SITE_HEADERS)) res.setHeader(name, value);
    if (!hostAllowed(req.headers.host, site)) { res.writeHead(403).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let pathname: string;
    try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (pathname.includes('\0')) { res.writeHead(400).end(); return; }
    let file = resolve(join(base, normalize(pathname)));
    if (file !== base && !file.startsWith(base + sep)) { res.writeHead(404).end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(pathname) !== '' && pathname !== '/') { res.writeHead(404).end(); return; }
      file = join(base, 'index.html');
      if (!existsSync(file)) { res.writeHead(404).end(); return; }
    }
    // The names of the built files change with their content; the page itself is asked for again every time.
    const built = file.startsWith(join(base, 'assets') + sep);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
      ...(site.open ? { 'Cache-Control': built ? 'public, max-age=31536000, immutable' : 'no-cache' } : {}),
    });
    if (req.method === 'HEAD') { res.end(); return; }
    if (!site.previews && file === join(base, 'index.html')) {
      res.end(readFileSync(file, 'utf8').replace('<html', '<html data-previews="off"'));
      return;
    }
    createReadStream(file).pipe(res);
  };
}
