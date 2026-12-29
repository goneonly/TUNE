// The seven calls of design doc 2.2 as functions, with a check of the shape of every answer.
// If a service changes, only this file needs to change (doc 12).
import { ID_PATTERN } from '../src/api/types.ts';
import {
  LABS, LB, MB, METADATA_BATCH, POPULARITY_BATCH, SIMILAR_ARTISTS_ALGORITHM, SIMILAR_RECORDINGS_ALGORITHM,
} from './config.ts';
import { pickPerformers } from './evidence.ts';
import { UpstreamError } from './upstream.ts';
import type { Priority, Upstream } from './upstream.ts';

export interface Call {
  priority: Priority; signal?: AbortSignal;
  /** ④ and ⑤: called when the request leaves the line. */
  onLeave?: () => void;
}

/** ④ for one song. The shape the scripts' chooseTags and regionOf read; artist tags say whose tag they are. */
export interface MetaTag { tag: string; count: number; genre_mbid?: string; artist_mbid?: string }
export interface RecordingMetadata {
  /** length: the song's length in milliseconds, when known. */
  recording: { name: string; first_release_date?: string; length?: number };
  artist: { name: string; artists: { artist_mbid: string; name: string; area?: string }[] };
  tag: { recording: MetaTag[]; artist: MetaTag[]; /** The album's (release group's) tags. */ release_group?: MetaTag[] };
  /** Artists who sang or played on the recording (recording.rels), credited ones left out. */
  performers?: string[];
  /** The album (release) the song is on, when the answer names one. */
  release?: {
    name?: string; year?: number;
    /** The Cover Art Archive picture of the release: the release that has it, and the picture's own number. */
    caa_release_mbid?: string; caa_id?: number;
    release_group_mbid?: string;
  };
}

/** ① A recording found by name. */
export interface RecordingHit { id: string; title: string; artist: string }
/** ② A song listened to together with another. The names let us store the song before we know more. */
export interface SimilarRow { id: string; score: number; title: string | null; artist: string | null }
/** ③ */
export interface SimilarArtistRow { id: string; name: string; score: number }
/** ⑥ */
export interface ArtistHit { id: string; name: string; score: number; country: string | null; tags: { tag: string; count: number }[]; aliases?: string[] }
/** ⑦ */
export interface ArtistRecording { id: string; title: string; artist: string; artists: { id: string; name: string }[] }

const bad = (what: string) => new UpstreamError('bad-response', `bad-response: ${what}`);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : null);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const array = (value: unknown, what: string): unknown[] => {
  if (!Array.isArray(value)) throw bad(`${what} is not a list`);
  return value;
};

/** Characters that mean something to the search syntax of MusicBrainz. */
export const escapeLucene = (query: string) => query.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');

/** How often a song was listened to, and by how many people. */
export interface Popularity { listens: number | null; listeners: number | null }

export function createSources(upstream: Upstream) {
  /**
   * ④ and ⑤ take many ids at once, and everybody waits in the same line. So ids go along with a request of the same kind that has not
   * left yet, as long as they fit: one place in the line instead of two. Everybody gets the whole answer and takes what they asked for.
   */
  interface Group { key: string; ids: Set<string>; open: boolean; onLeave: (() => void)[] }
  const groups = new Map<string, Group>();
  let groupNumber = 0;
  function askTogether(url: string, ids: readonly string[], size: number, bodyOf: (ids: string[]) => unknown, call: Call): Promise<unknown> {
    const kind = `${call.priority} ${url}`;
    let group = groups.get(kind);
    if (!group?.open || new Set([...group.ids, ...ids]).size > size) {
      group = { key: `together ${++groupNumber} ${url}`, ids: new Set(), open: true, onLeave: [] };
      groups.set(kind, group);
    }
    const mine = group;
    for (const id of ids) mine.ids.add(id);
    if (call.onLeave) mine.onLeave.push(call.onLeave);
    const body = () => { mine.open = false; mine.onLeave.forEach((left) => left()); return bodyOf([...mine.ids]); };
    const leave = () => { mine.open = false; }; // answered, failed or dropped: nobody may join any more
    const answer = upstream.request(url, { priority: call.priority, signal: call.signal, key: mine.key, body });
    answer.then(leave, leave);
    return answer;
  }

  /** ① POST LABS/recording-search/json. At most 10 rows. */
  async function searchRecordings(query: string, call: Call): Promise<RecordingHit[]> {
    const rows = array(await upstream.request(`${LABS}/recording-search/json`, { ...call, body: [{ query }] }), 'recording-search');
    const hits: RecordingHit[] = [];
    for (const row of rows) {
      if (!isRecord(row) || !isId(row.recording_mbid)) continue;
      const title = text(row.recording_name);
      const artist = text(row.artist_credit_name);
      if (title && artist) hits.push({ id: row.recording_mbid, title, artist });
    }
    return hits;
  }

  /** ② POST LABS/similar-recordings/json, one song at a time. */
  async function similarRecordings(id: string, call: Call): Promise<SimilarRow[]> {
    const body = [{ recording_mbids: [id], algorithm: SIMILAR_RECORDINGS_ALGORITHM }];
    const rows = array(await upstream.request(`${LABS}/similar-recordings/json`, { ...call, body }), 'similar-recordings');
    const found = new Map<string, SimilarRow>();
    for (const row of rows) {
      if (!isRecord(row) || !isId(row.recording_mbid) || row.recording_mbid === id) continue;
      if (typeof row.score !== 'number' || !Number.isFinite(row.score) || row.score <= 0) continue;
      const score = Math.max(1, Math.round(row.score));
      if (score <= (found.get(row.recording_mbid)?.score ?? 0)) continue;
      found.set(row.recording_mbid, {
        id: row.recording_mbid, score, title: text(row.recording_name), artist: text(row.artist_credit_name),
      });
    }
    return [...found.values()].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  }

  /** ③ POST LABS/similar-artists/json. */
  async function similarArtists(id: string, call: Call): Promise<SimilarArtistRow[]> {
    const body = [{ artist_mbids: [id], algorithm: SIMILAR_ARTISTS_ALGORITHM }];
    const rows = array(await upstream.request(`${LABS}/similar-artists/json`, { ...call, body }), 'similar-artists');
    const found: SimilarArtistRow[] = [];
    for (const row of rows) {
      if (!isRecord(row) || !isId(row.artist_mbid) || row.artist_mbid === id) continue;
      if (typeof row.score !== 'number' || !Number.isFinite(row.score)) continue;
      found.push({ id: row.artist_mbid, name: text(row.name) ?? '', score: Math.round(row.score) });
    }
    return found.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  }

  /**
   * ④ POST LB/metadata/recording/, up to 100 ids. The Map holds an entry for every id the service knows
   * and null for every id it does not know (it leaves those out of its answer).
   * An answer with an unusable shape is left out of the Map altogether.
   */
  async function recordingMetadata(ids: readonly string[], call: Call): Promise<Map<string, RecordingMetadata | null>> {
    const result = new Map<string, RecordingMetadata | null>();
    if (ids.length === 0) return result;
    if (ids.length > METADATA_BATCH) throw new RangeError(`at most ${METADATA_BATCH} ids`);
    const answer = await askTogether(`${LB}/metadata/recording/`, ids, METADATA_BATCH, (all) => ({ recording_mbids: all, inc: 'tag artist release' }), call);
    if (!isRecord(answer)) throw bad('metadata is not an object');
    for (const id of ids) {
      const entry = answer[id];
      if (entry === undefined || entry === null) { result.set(id, null); continue; }
      const meta = readMetadata(entry);
      if (meta) result.set(id, meta);
    }
    return result;
  }

  function readMetadata(entry: unknown): RecordingMetadata | null {
    if (!isRecord(entry) || !isRecord(entry.recording) || !isRecord(entry.artist)) return null;
    const title = text(entry.recording.name);
    const credit = text(entry.artist.name);
    if (!title || !credit || !Array.isArray(entry.artist.artists)) return null;
    const artists: RecordingMetadata['artist']['artists'] = [];
    for (const artist of entry.artist.artists as unknown[]) {
      if (!isRecord(artist) || !isId(artist.artist_mbid)) continue;
      const area = text(artist.area);
      artists.push({ artist_mbid: artist.artist_mbid, name: text(artist.name) ?? credit, ...(area ? { area } : {}) });
    }
    if (artists.length === 0) return null;
    const tags = (value: unknown): MetaTag[] => {
      if (!Array.isArray(value)) return [];
      const list: MetaTag[] = [];
      for (const item of value as unknown[]) {
        if (!isRecord(item) || typeof item.tag !== 'string' || typeof item.count !== 'number') continue;
        const genre = typeof item.genre_mbid === 'string' ? item.genre_mbid : undefined;
        const owner = isId(item.artist_mbid) ? item.artist_mbid : undefined;
        list.push({ tag: item.tag, count: item.count, ...(genre ? { genre_mbid: genre } : {}), ...(owner ? { artist_mbid: owner } : {}) });
      }
      return list;
    };
    const tag = isRecord(entry.tag) ? entry.tag : {};
    const released = text(entry.recording.first_release_date);
    const release = isRecord(entry.release) ? entry.release : {};
    const album = text(release.name);
    const year = Number.isInteger(release.year) && (release.year as number) > 0 ? release.year as number : null;
    const length = Number.isInteger(entry.recording.length) && (entry.recording.length as number) > 0 ? entry.recording.length as number : null;
    const caaRelease = isId(release.caa_release_mbid) ? release.caa_release_mbid : null;
    const caaId = Number.isSafeInteger(release.caa_id) && (release.caa_id as number) > 0 ? release.caa_id as number : null;
    const group = isId(release.release_group_mbid) ? release.release_group_mbid : null;
    const pictures = {
      ...(caaRelease && caaId ? { caa_release_mbid: caaRelease, caa_id: caaId } : {}),
      ...(group ? { release_group_mbid: group } : {}),
    };
    const albumTags = tags(tag.release_group);
    const performers = pickPerformers(entry.recording.rels, new Set(artists.map((artist) => artist.artist_mbid)));
    return {
      recording: { name: title, ...(released ? { first_release_date: released } : {}), ...(length ? { length } : {}) },
      artist: { name: credit, artists },
      tag: { recording: tags(tag.recording), artist: tags(tag.artist), ...(albumTags.length > 0 ? { release_group: albumTags } : {}) },
      ...(performers.length > 0 ? { performers } : {}),
      ...(album || year || caaRelease || group
        ? { release: { ...(album ? { name: album } : {}), ...(year ? { year } : {}), ...pictures } } : {}),
    };
  }

  /** ⑤ POST LB/popularity/recording, up to 1000 ids (an empty list is a 400, so it is never sent). */
  async function popularity(ids: readonly string[], call: Call): Promise<Map<string, Popularity>> {
    const result = new Map<string, Popularity>();
    if (ids.length === 0) return result;
    if (ids.length > POPULARITY_BATCH) throw new RangeError(`at most ${POPULARITY_BATCH} ids`);
    const rows = array(await askTogether(`${LB}/popularity/recording`, ids, POPULARITY_BATCH, (all) => ({ recording_mbids: all }), call), 'popularity');
    const wanted = new Set(ids);
    for (const row of rows) {
      if (!isRecord(row) || !isId(row.recording_mbid) || !wanted.has(row.recording_mbid)) continue;
      const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null);
      result.set(row.recording_mbid, { listens: count(row.total_listen_count), listeners: count(row.total_user_count) });
    }
    return result;
  }

  /** ⑥ GET MB/artist?query=. Matches aliases too. */
  async function searchArtists(query: string, call: Call): Promise<ArtistHit[]> {
    const url = `${MB}/artist?fmt=json&limit=5&query=${encodeURIComponent(escapeLucene(query))}`;
    const answer = await upstream.request(url, call);
    if (!isRecord(answer)) throw bad('artist search is not an object');
    const hits: ArtistHit[] = [];
    for (const row of array(answer.artists, 'artists')) {
      if (!isRecord(row) || !isId(row.id)) continue;
      const name = text(row.name);
      if (!name) continue;
      const score = typeof row.score === 'number' ? row.score : Number(row.score);
      const tags = Array.isArray(row.tags)
        ? (row.tags as unknown[]).flatMap((tag) =>
          (isRecord(tag) && typeof tag.name === 'string' ? [{ tag: tag.name, count: typeof tag.count === 'number' ? tag.count : 1 }] : []))
        : [];
      const aliases = Array.isArray(row.aliases)
        ? (row.aliases as unknown[]).flatMap((alias) => (isRecord(alias) && typeof alias.name === 'string' ? [alias.name] : []))
        : [];
      hits.push({ id: row.id, name, score: Number.isFinite(score) ? score : 0, country: text(row.country), tags, aliases });
    }
    return hits;
  }

  /** ⑦ GET MB/recording: the recordings that fit a question, in no useful order: at most 100 of them, and how many there are in all. */
  async function recordingsFor(query: string, call: Call): Promise<{ recordings: ArtistRecording[]; total: number }> {
    const answer = await upstream.request(`${MB}/recording?fmt=json&limit=100&query=${encodeURIComponent(query)}`, call);
    if (!isRecord(answer)) throw bad('recording search is not an object');
    const rows = array(answer.recordings, 'recordings');
    const found: ArtistRecording[] = [];
    for (const row of rows) {
      if (!isRecord(row) || !isId(row.id)) continue;
      const title = text(row.title);
      const credits = Array.isArray(row['artist-credit']) ? (row['artist-credit'] as unknown[]) : [];
      const artists: { id: string; name: string }[] = [];
      let credit = '';
      for (const part of credits) {
        if (!isRecord(part) || !isRecord(part.artist)) continue;
        const name = text(part.name) ?? text(part.artist.name);
        if (!name) continue;
        credit += name + (typeof part.joinphrase === 'string' ? part.joinphrase : '');
        if (isId(part.artist.id)) artists.push({ id: part.artist.id, name: text(part.artist.name) ?? name });
      }
      if (title && credit.trim() && artists.length > 0) found.push({ id: row.id, title, artist: credit.trim(), artists });
    }
    return { recordings: found, total: Number(answer.count) || rows.length };
  }

  /** ⑦ for the official studio releases of one artist; all of its recordings when there are none. */
  async function artistRecordings(artistId: string, call: Call): Promise<ArtistRecording[]> {
    const strict = await recordingsFor(`arid:${artistId} AND status:official AND primarytype:(album OR single OR ep) AND NOT secondarytype:(live OR remix OR compilation)`, call);
    return strict.total > 0 ? strict.recordings : (await recordingsFor(`arid:${artistId}`, call)).recordings;
  }

  return { searchRecordings, similarRecordings, similarArtists, recordingMetadata, popularity, searchArtists, artistRecordings, recordingsFor };
}

export type Sources = ReturnType<typeof createSources>;
