// Imports the public listens of a ListenBrainz user and matches them to songs of the catalog
// (docs/impl/D-platform-connect.md). Nothing about the user is stored or logged here: the user name only
// goes into the one request to ListenBrainz, and the result goes back to the browser. The songs of a history file
// (docs/impl/v3/a-history-file.md) come as names only and are matched in the same way.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { ID_PATTERN } from '../src/api/types.ts';
import type { ImportResponse, ImportedListen, LinkPlatform, MatchResponse, NamedTrack, SongBrief } from '../src/api/types.ts';
import type { Catalog } from './catalog.ts';
import { ACR_BATCH, IMPORT_DEADLINE_MS, IMPORT_LOOKUPS, IMPORT_MAX_LISTENS, IMPORT_SCAN, LABS, LB } from './config.ts';
import { coverKnown } from './covers.ts';
import type { SongRow } from './db.ts';
import { UpstreamError } from './upstream.ts';
import type { Upstream } from './upstream.ts';

export const CONNECT_MESSAGES = {
  unknownPlatform: '지원하지 않는 플랫폼이에요.',
  userNotFound: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.',
  private: '이 사용자의 들은 기록은 공개되어 있지 않아요.',
  busy: '이미 기록을 가져오고 있어요. 끝난 뒤에 다시 시도해 주세요.',
  crowded: '지금 기록을 가져오는 사람이 많아요. 잠시 뒤에 다시 시도해 주세요.',
  rateLimited: 'ListenBrainz가 지금 요청을 받지 않아요. 잠시 뒤에 다시 시도해 주세요.',
  unavailable: 'ListenBrainz에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  timeout: '기록을 가져오는 데 너무 오래 걸려요. 잠시 뒤에 다시 시도해 주세요.',
} as const;

/** Files matched at the same time, for everybody and for one visitor: a school behind one address must not wait for one of its own for long. */
export const MATCHES_AT_ONCE = 6;
export const MATCHES_PER_VISITOR = 3;
/** Looking for names in the store pauses after this long, so that other requests are answered in between. */
const LOOK_MS = 25;

/** A failure with the status and the Korean message the route sends as it is. */
export class ConnectError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ConnectError';
    this.status = status;
    this.code = code;
  }
}

/** One listen as the platform gave it, newest first. */
export interface RawListen { at: number; title: string; artist: string; mbid: string | null }

export interface ConnectService {
  importListens(platform: LinkPlatform, user: string, signal: AbortSignal): Promise<ImportResponse>;
  /** Songs for the names from a history file. `visitor` is only counted while the request runs. */
  matchTracks(tracks: readonly NamedTrack[], visitor: string, signal: AbortSignal): Promise<MatchResponse>;
}

interface Track { key: string; title: string; artist: string; mbid: string | null }

export interface ConnectOptions {
  catalog: Catalog;
  upstream: Upstream;
  /** The signal that ends one import; tests give one that has already fired. */
  deadline?: (ms: number) => AbortSignal;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

/** The same track whatever the version marks or guests: "Song (Remastered)" by "A feat. B" is "song" by "a". */
export const trackKey = (title: string, artist: string) => `${plainTitle(title)}\u0000${plain(mainArtist(artist))}`;

/** GET LB/user/<name>/listens: payload.listens[], newest first. Rows without a time, a title or an artist are skipped. */
export function parseListens(answer: unknown): RawListen[] {
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.listens)) {
    throw new UpstreamError('bad-response', 'bad-response: listens');
  }
  const listens: RawListen[] = [];
  for (const row of answer.payload.listens as unknown[]) {
    if (!isRecord(row) || !Number.isSafeInteger(row.listened_at) || (row.listened_at as number) <= 0) continue;
    const meta = isRecord(row.track_metadata) ? row.track_metadata : null;
    const title = text(meta?.track_name);
    const artist = text(meta?.artist_name);
    if (!meta || !title || !artist) continue;
    const mapping = isRecord(meta.mbid_mapping) ? meta.mbid_mapping : {};
    const info = isRecord(meta.additional_info) ? meta.additional_info : {};
    const mbid = isId(mapping.recording_mbid) ? mapping.recording_mbid : isId(info.recording_mbid) ? info.recording_mbid : null;
    listens.push({ at: (row.listened_at as number) * 1000, title, artist, mbid });
  }
  return listens.sort((a, b) => b.at - a.at).slice(0, IMPORT_SCAN);
}

export function createConnectService({ catalog, upstream, deadline = (ms) => AbortSignal.timeout(ms) }: ConnectOptions): ConnectService {
  const { db } = catalog;
  let running = false;
  /** Visitors whose file is being matched, once per request. */
  const matching: string[] = [];
  /** A song that can be used: its information has come and the service knows it. */
  const usable = (row: SongRow | undefined) => !!row && row.meta_at !== null && row.meta_missing === 0;

  /** Turns a failure of the listens request into what the user is told. */
  function refusal(error: unknown, stop: AbortSignal): ConnectError {
    if (stop.aborted) return new ConnectError(503, 'timeout', CONNECT_MESSAGES.timeout);
    if (error instanceof UpstreamError) {
      if (error.status === 404) return new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
      if (error.status === 401 || error.status === 403) return new ConnectError(403, 'private', CONNECT_MESSAGES.private);
      if (error.kind === 'busy' || error.kind === 'blocked') return new ConnectError(503, 'rate_limited', CONNECT_MESSAGES.rateLimited);
    }
    return new ConnectError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
  }

  /** A song of the store with the same plain title and main artist; name-only rows count too (their information is asked for later). */
  function matchLocal(title: string, artist: string): SongRow | null {
    // One word each: songs.search is plain(title) + ' ' + plain(artist), so these are substrings of it even when
    // the stored title carries a version mark ("Song (Remastered)").
    const words = [plainTitle(title), plain(mainArtist(artist))].filter((word) => word !== '');
    const key = trackKey(title, artist);
    return db.searchSongs(words, 20).find((row) => trackKey(row.title, row.artist) === key) ?? null;
  }

  /** Labs acr-lookup, ACR_BATCH rows a request. A batch that fails is left out and reported. */
  async function lookupNames(tracks: { key: string; title: string; artist: string }[], stop: AbortSignal) {
    const found = new Map<string, string>();
    let failed = false;
    for (let i = 0; i < tracks.length; i += ACR_BATCH) {
      const batch = tracks.slice(i, i + ACR_BATCH);
      try {
        const body = batch.map(({ title, artist }) => ({ artist_credit_name: artist, recording_name: title }));
        const rows = await upstream.request(`${LABS}/acr-lookup/json`, { body, priority: 'user', signal: stop });
        if (!Array.isArray(rows)) throw new UpstreamError('bad-response', 'bad-response: acr-lookup');
        for (const row of rows as unknown[]) {
          if (!isRecord(row) || !Number.isInteger(row.index) || !isId(row.recording_mbid)) continue;
          const track = batch[row.index as number];
          if (track && !found.has(track.key)) found.set(track.key, row.recording_mbid);
        }
      } catch {
        failed = true;
        if (stop.aborted) break;
      }
    }
    return { found, failed };
  }

  /** Song ids for different tracks, by key. The tracks looked up by name (at most `lookups`) are the first ones. */
  async function resolveTracks(tracks: readonly Track[], lookups: number, signal: AbortSignal, stop: AbortSignal) {
    let degraded = false;
    const resolved = new Map<string, string>();
    const load = async (ids: string[]) => {
      if (!ids.length) return;
      try { await catalog.loadSongs(ids, 'user', stop); } catch { degraded = true; }
    };

    // 1. The ids the platform gave.
    const named = [...new Set(tracks.flatMap((t) => (t.mbid ? [t.mbid] : [])))];
    await load(named);
    const rows = db.getSongs(named);
    for (const track of tracks) if (track.mbid && usable(rows.get(track.mbid))) resolved.set(track.key, track.mbid);

    // 2. The store, by plain title and main artist. 3. Labs, by name, at most `lookups` tracks.
    const later: { key: string; id: string }[] = [];
    const ask: { key: string; title: string; artist: string }[] = [];
    // Each look reads through the whole store: 300 of them in one go would keep everybody else waiting for seconds.
    let since = performance.now();
    for (const track of tracks) {
      if (resolved.has(track.key)) continue;
      if (performance.now() - since > LOOK_MS) {
        await new Promise((resolve) => setImmediate(resolve));
        since = performance.now();
        if (stop.aborted) break;
      }
      const row = matchLocal(track.title, track.artist);
      if (row && usable(row)) resolved.set(track.key, row.id);
      else if (row) later.push({ key: track.key, id: row.id });
      else if (ask.length < lookups) ask.push(track);
    }
    if (ask.length && !stop.aborted) {
      const { found, failed } = await lookupNames(ask, stop);
      if (failed) degraded = true;
      for (const [key, id] of found) later.push({ key, id });
    }
    await load([...new Set(later.map((entry) => entry.id))]);
    const laterRows = db.getSongs(later.map((entry) => entry.id));
    for (const { key, id } of later) if (!resolved.has(key) && usable(laterRows.get(id))) resolved.set(key, id);
    if (stop.aborted && !signal.aborted) degraded = true;
    if (signal.aborted) throw new UpstreamError('aborted', 'aborted');
    return { resolved, degraded };
  }

  function briefs(ids: readonly string[]): SongBrief[] {
    const rows = db.getSongs([...ids]);
    const now = catalog.now();
    return ids.flatMap((id) => {
      const row = rows.get(id);
      return row ? [{ id, title: row.title, artist: row.artist, ...(coverKnown(row, now) ? { cover: true } : {}) }] : [];
    });
  }

  async function importListens(platform: LinkPlatform, user: string, signal: AbortSignal): Promise<ImportResponse> {
    if (platform !== 'listenbrainz') throw new ConnectError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
    if (running) throw new ConnectError(429, 'busy', CONNECT_MESSAGES.busy);
    running = true;
    try {
      const timer = deadline(IMPORT_DEADLINE_MS);
      const stop = AbortSignal.any([signal, timer]);
      let raw: RawListen[];
      try {
        const url = `${LB}/user/${encodeURIComponent(user)}/listens?count=${IMPORT_SCAN}`;
        raw = parseListens(await upstream.request(url, { priority: 'user', signal: stop }));
      } catch (error) {
        if (signal.aborted) throw error;
        throw refusal(error, timer);
      }
      if (raw.length === 0) return { listens: [], songs: [], found: 0, missed: 0, scanned: 0, degraded: false };

      // Different tracks, newest listen first. The newest listen that names an id gives the track its id.
      const tracks = new Map<string, Track>();
      for (const listen of raw) {
        const key = trackKey(listen.title, listen.artist);
        const track = tracks.get(key);
        if (!track) tracks.set(key, { key, title: listen.title, artist: listen.artist, mbid: listen.mbid });
        else if (!track.mbid && listen.mbid) track.mbid = listen.mbid;
      }
      const { resolved, degraded } = await resolveTracks([...tracks.values()], IMPORT_LOOKUPS, signal, stop);

      // The window: newest first, until IMPORT_MAX_LISTENS listens matched.
      const taken: ImportedListen[] = [];
      const missedKeys = new Set<string>();
      for (const listen of raw) {
        if (taken.length >= IMPORT_MAX_LISTENS) break;
        const key = trackKey(listen.title, listen.artist);
        const id = resolved.get(key);
        if (id) taken.push({ id, at: listen.at });
        else missedKeys.add(key);
      }
      const listens = taken.reverse().filter((listen, i, all) => listen.id !== all[i - 1]?.id);
      const ids = [...new Set(listens.map((listen) => listen.id))];
      return { listens, songs: briefs(ids), found: ids.length, missed: missedKeys.size, scanned: raw.length, degraded };
    } finally {
      running = false;
    }
  }

  async function matchTracks(tracks: readonly NamedTrack[], visitor: string, signal: AbortSignal): Promise<MatchResponse> {
    if (matching.filter((other) => other === visitor).length >= MATCHES_PER_VISITOR || matching.length >= MATCHES_AT_ONCE) {
      throw new ConnectError(429, 'busy', CONNECT_MESSAGES.crowded);
    }
    matching.push(visitor);
    try {
      const stop = AbortSignal.any([signal, deadline(IMPORT_DEADLINE_MS)]);
      const keys = tracks.map(({ title, artist }) => trackKey(title, artist));
      const different = new Map<string, Track>();
      tracks.forEach(({ title, artist, mbid }, i) => {
        const key = keys[i]!;
        const track = different.get(key);
        if (!track) different.set(key, { key, title, artist, mbid: mbid ?? null });
        else track.mbid ??= mbid ?? null;
      });
      const { resolved, degraded } = await resolveTracks([...different.values()], tracks.length, signal, stop);
      return { ids: keys.map((key) => resolved.get(key) ?? null), songs: briefs([...new Set(resolved.values())]), degraded };
    } finally {
      matching.splice(matching.indexOf(visitor), 1);
    }
  }

  return { importListens, matchTracks };
}
