/**
 * Reads the history files that Spotify, Google Takeout, Apple and ListenBrainz give to a person
 * (docs/impl/v3/a-history-file.md). Everything happens in this browser, in short slices, so that a file of 100 MB does
 * not freeze the page. Such files also hold IP addresses, devices and places: only title, artist, time (and the
 * MusicBrainz id) are taken out, nothing else is kept, and file names are never kept or shown.
 */
import { ID_PATTERN, MAX_FILE_TRACKS, MAX_TRACK_NAME } from '../api/types';
import type { NamedTrack } from '../api/types';
import { isRecord } from './profile';
import { readZip, ZipError } from './unzip';

export const FILE_SERVICES = ['spotify', 'youtube-music', 'apple-music', 'listenbrainz'] as const;
export type FileService = (typeof FILE_SERVICES)[number];

/** What came out of the files: the latest different songs, and when each was played. */
export interface HistoryRead {
  /** At most MAX_FILE_TRACKS, the latest first. This, and only this, goes to the server. */
  tracks: NamedTrack[];
  /** Newest first; `track` is a place in `tracks`. */
  plays: { at: number; track: number }[];
  /** For every song without an artist in the files: when it was played last. */
  nameless: number[];
  services: FileService[];
  /** Files with a history in them that could not be read, beside those that could. */
  failed: number;
}

export const FILE_MESSAGES = {
  html: '이 파일은 HTML 형식이라 읽을 수 없어요. Google 테이크아웃에서 기록의 형식을 JSON으로 바꿔 다시 받아 주세요.',
  locked: '암호가 걸린 zip이에요. 암호를 풀고 다시 골라 주세요.',
  'too-big': '파일이 너무 커요. zip을 풀어 듣기 기록 파일만 골라 주세요.',
  'old-browser': '이 브라우저에서는 zip을 열 수 없어요. zip을 풀어 안의 파일을 고르거나, 브라우저를 업데이트해 주세요.',
  unreadable: '파일을 열지 못했어요. 폴더가 아니라 파일을 골랐는지 확인해 주세요.',
  broken: '파일이 깨졌거나 끝까지 받지 못했어요. 다시 내려받아 골라 주세요.',
  'no-artist': '노래는 있는데 가수 이름이 없어요. 풀지 않은 zip을 그대로 고르거나, Apple Music - Track Play History.csv도 함께 골라 주세요.',
  'only-names': '이 파일만으로는 들은 기록을 알 수 없어요. 풀지 않은 zip을 그대로 고르거나, Apple Music Play Activity.csv도 함께 골라 주세요.',
  'no-music': '파일은 읽었지만 음악을 들은 기록이 없어요. 30초 미만으로 들은 노래, 팟캐스트, 일반 YouTube 영상은 세지 않아요.',
  empty: '빈 파일이에요. 듣기 기록이 든 파일인지 확인해 주세요.',
  unknown: '듣기 기록이 든 파일이 아니에요. 서비스에서 받은 zip 파일을 그대로 골라 주세요.',
} as const;
export type FileProblem = keyof typeof FILE_MESSAGES;
/** When nothing could be used, the first of these that happened is told. */
const PROBLEM_ORDER = Object.keys(FILE_MESSAGES) as FileProblem[];

/** `message` is Korean and says what to do. */
export class HistoryFileError extends Error {
  readonly code: FileProblem;
  constructor(code: FileProblem) {
    super(FILE_MESSAGES[code]);
    this.name = 'HistoryFileError';
    this.code = code;
  }
}

/** Limits against zip bombs and against files that are no history. Changed only by tests. */
export const FILE_LIMITS = {
  /** Unpacked bytes read in all. */
  total: 1024 ** 3,
  /** A zip inside a zip has to be unpacked into memory. */
  nested: 300 * 1024 ** 2,
  /** Zips inside each other, the chosen one included. */
  depth: 3,
  /** Files looked at inside one zip. */
  entries: 10_000,
  /** Characters of one JSON object or one CSV field. */
  item: 1_000_000,
};
const LEAST_MS = 30_000;
const SLICE_MS = 12;
const PIECE = 128 * 1024;
const HEAD = 64 * 1024;

const abortError = () => new DOMException('Reading was cancelled.', 'AbortError');
const isAbort = (error: unknown) => (error as { name?: unknown } | null)?.name === 'AbortError';

/** Lets the page draw and react. A message is not slowed down in a tab in the background, unlike a timer. */
const breathe = () => new Promise<void>((resolve) => {
  if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

// ---- Text of a file, piece by piece ----------------------------------------------

/** Hands over every complete {...} that is not inside another one: the rows of a JSON array, or of JSON lines. */
export function createObjectSplitter(onObject: (text: string) => void) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let kept = '';
  return {
    push(text: string): void {
      let from = depth > 0 ? 0 : -1;
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === 92) escaped = true;
          else if (c === 34) quoted = false;
        } else if (c === 34) quoted = true;
        else if (c === 123) {
          if (depth++ === 0) from = i;
        } else if (c === 125 && depth > 0 && --depth === 0) {
          onObject(kept + text.slice(from, i + 1));
          kept = '';
          from = -1;
        }
      }
      if (from >= 0) kept += text.slice(from);
      if (kept.length > FILE_LIMITS.item) throw new HistoryFileError('broken');
    },
    /** False when the text ended in the middle of something. */
    end: () => depth === 0 && !quoted,
  };
}

/** Rows of a CSV: fields may be quoted and then hold commas, line breaks and "" for a quote. */
export function createCsvSplitter(separator: string, onRow: (fields: string[]) => void) {
  const cut = separator.charCodeAt(0);
  let row: string[] = [];
  let field = '';
  let quoted = false;
  /** The last character closed a quoted field, unless another quote follows. */
  let closed = false;
  let afterReturn = false;
  const endRow = () => {
    if (row.length > 1 || row[0] !== '') onRow(row);
    row = [];
  };
  return {
    push(text: string): void {
      let from = 0;
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (quoted) {
          if (c === 34) {
            field += text.slice(from, i);
            from = i + 1;
            quoted = false;
            closed = true;
          }
          continue;
        }
        if (c === 34) {
          if (closed) { field += '"'; quoted = true; from = i + 1; }
          else if (field === '' && from === i) { quoted = true; from = i + 1; }
          closed = false;
          continue;
        }
        closed = false;
        const wasReturn = afterReturn;
        afterReturn = c === 13;
        if (c === 10 && wasReturn) { from = i + 1; continue; }
        if (c !== cut && c !== 10 && c !== 13) continue;
        row.push(field + text.slice(from, i));
        field = '';
        from = i + 1;
        if (c !== cut) endRow();
      }
      field += text.slice(from);
      if (field.length > FILE_LIMITS.item) throw new HistoryFileError('broken');
    },
    /** False when the text ended inside a quoted field. */
    end(): boolean {
      if (quoted) return false;
      if (field !== '' || row.length > 0) { row.push(field); field = ''; endRow(); }
      return true;
    },
  };
}

/** The encoding by its mark, or by the zero bytes that plain letters have in UTF-16. */
export function encodingOf(head: Uint8Array): 'utf-8' | 'utf-16le' | 'utf-16be' {
  if (head[0] === 0xff && head[1] === 0xfe) return 'utf-16le';
  if (head[0] === 0xfe && head[1] === 0xff) return 'utf-16be';
  const zeros = [0, 0];
  const length = Math.min(head.length, 1000);
  for (let i = 0; i < length; i++) if (head[i] === 0) zeros[i % 2]!++;
  if (zeros[1]! > length / 8 && zeros[1]! > zeros[0]!) return 'utf-16le';
  return zeros[0]! > length / 8 ? 'utf-16be' : 'utf-8';
}

// ---- What kind of file it is ------------------------------------------------------

type Kind = 'zip' | 'spotify' | 'spotify-year' | 'youtube' | 'youtube-html' | 'listenbrainz' | 'apple' | 'apple-names' | 'empty';

const has = (text: string, key: string) => new RegExp(`"${key}"\\s*:`).test(text);
const columnKey = (name: string) => name.trim().toLowerCase();

function csvHeader(text: string): { separator: string; columns: string[] } {
  const line = text.slice(0, 20_000).split(/[\r\n]/, 1)[0]!;
  const separator = [',', '\t', ';'].sort((a, b) => line.split(b).length - line.split(a).length)[0]!;
  let columns: string[] = [];
  const splitter = createCsvSplitter(separator, (row) => { columns = row; });
  splitter.push(line);
  splitter.end();
  return { separator, columns: columns.map(columnKey) };
}

/** By the content of its beginning; the name only decides where the content leaves it open. */
export function kindOfText(text: string, name: string): Exclude<Kind, 'zip'> | null {
  const start = text.trimStart();
  if (start === '' || /^\[\s*\]\s*$/.test(start)) return 'empty';
  const file = name.normalize('NFC').split('/').at(-1)!;
  const watched = /watch.?history|시청.?기록/i.test(file);
  if (start.startsWith('<')) return watched || /youtube\.com\/watch\?v=/.test(start) ? 'youtube-html' : null;
  if (start.startsWith('[') || start.startsWith('{')) {
    if (has(start, 'master_metadata_track_name')) return 'spotify';
    if (has(start, 'listened_at') && has(start, 'track_metadata')) return 'listenbrainz';
    if (has(start, 'endTime') && has(start, 'trackName') && has(start, 'artistName')) return /podcast/i.test(file) ? null : 'spotify-year';
    if (has(start, 'time') && has(start, 'title') && (watched || /"header"\s*:\s*"YouTube/.test(start))) return 'youtube';
    return null;
  }
  const { columns } = csvHeader(start);
  if (columns.includes('song name')) return 'apple';
  if (columns.includes('track description') || (columns.includes('track name') && columns.includes('last played date'))) return 'apple-names';
  return null;
}

// ---- Rows to plays ------------------------------------------------------------------

interface Play { at: number; title: string; artist: string | null; mbid?: string }

/** One line, no control characters, not longer than the server takes. Null when nothing is left. */
function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, MAX_TRACK_NAME).replace(/[\ud800-\udbff]$/, '').trim();
  return text || null;
}

/** Milliseconds, 0 when it is no time. A time without a zone is UTC, whatever zone this computer is in. */
export function timeOf(value: unknown): number {
  const m = typeof value === 'string'
    ? /^\s*(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(?:Z|UTC|([+-])(\d\d):?(\d\d))?\s*$/i.exec(value) : null;
  if (!m) return 0;
  const n = (i: number) => Number(m[i] ?? 0);
  const zone = (m[7] === '-' ? -1 : 1) * (n(8) * 60 + n(9)) * 60_000;
  return Date.UTC(n(1), n(2) - 1, n(3), n(4), n(5), n(6)) - zone;
}

/** Same letters and digits, whatever the case, the spaces and the punctuation. */
const same = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || text;

type Row = Record<string, unknown>;
function spotifyPlay(row: Row): Play | null {
  const uri = row.spotify_track_uri;
  if (row.incognito_mode === true || (typeof uri === 'string' && !uri.startsWith('spotify:track:')) || !(Number(row.ms_played) >= LEAST_MS)) return null;
  const title = clean(row.master_metadata_track_name);
  return title ? { at: timeOf(row.ts), title, artist: clean(row.master_metadata_album_artist_name) } : null;
}
function spotifyYearPlay(row: Row): Play | null {
  const title = clean(row.trackName);
  return title && Number(row.msPlayed) >= LEAST_MS ? { at: timeOf(row.endTime), title, artist: clean(row.artistName) } : null;
}
function youtubePlay(row: Row): Play | null {
  const url = typeof row.titleUrl === 'string' ? row.titleUrl : '';
  if (row.header !== 'YouTube Music' && !/^https?:\/\/music\.youtube\.com\//.test(url)) return null;
  // Searches and visited pages are in the same list; a removed video has its address for a title.
  if (url !== '' && !/\/watch\?/.test(url)) return null;
  const title = clean(typeof row.title === 'string'
    ? row.title.replace(/^Watched\s+/, '').replace(/\s*(?:을\(를\)|을|를)\s*시청했습니다\.?\s*$/, '').replace(/\s+시청함\s*$/, '') : null);
  if (!title || /^https?:\/\//.test(title)) return null;
  const channel = Array.isArray(row.subtitles) && isRecord(row.subtitles[0]) ? clean(row.subtitles[0].name) : null;
  return { at: timeOf(row.time), title, artist: channel && clean(channel.replace(/\s+-\s+Topic$/, '')) };
}
function listenBrainzPlay(row: Row): Play | null {
  const meta = isRecord(row.track_metadata) ? row.track_metadata : {};
  const mapping = isRecord(meta.mbid_mapping) ? meta.mbid_mapping : {};
  const title = clean(meta.track_name);
  const mbid = mapping.recording_mbid;
  return title ? {
    at: Number(row.listened_at) * 1000, title, artist: clean(meta.artist_name),
    ...(typeof mbid === 'string' && ID_PATTERN.test(mbid) ? { mbid } : {}),
  } : null;
}
const JSON_ROWS = { spotify: spotifyPlay, 'spotify-year': spotifyYearPlay, youtube: youtubePlay, listenbrainz: listenBrainzPlay } as const;
const SERVICE_OF: Record<keyof typeof JSON_ROWS | 'apple', FileService> = {
  spotify: 'spotify', 'spotify-year': 'spotify', youtube: 'youtube-music', listenbrainz: 'listenbrainz', apple: 'apple-music',
};

/** The artist of an album, not of the song. */
const isVarious = (artist: string) => /^(various artists|여러 아티스트)$/i.test(artist);
function applePlay(cell: (column: string) => string): Play | null {
  const type = cell('event type');
  if ((type !== '' && type !== 'PLAY_END') || /video/i.test(cell('media type'))) return null;
  const title = clean(cell('song name'));
  const [start, end] = [timeOf(cell('event start timestamp')), timeOf(cell('event end timestamp'))];
  const at = end || start || timeOf(cell('event timestamp'));
  const played = cell('play duration milliseconds').trim();
  const ms = played !== '' ? Number(played) : start && end ? end - start : LEAST_MS;
  if (!title || !(ms >= LEAST_MS)) return null;
  const artist = clean(cell('artist name')) ?? clean(cell('container artist name'));
  return { at, title, artist: artist && !isVarious(artist) ? artist : null };
}

/** Artists by title, from the lists that say "artist - title". A title with two artists says nothing. */
function createArtistNames() {
  const names = new Map<string, string | null>();
  function learn(title: string, artist: string) {
    const key = same(title);
    const known = names.get(key);
    if (known === undefined) names.set(key, artist);
    else if (known !== null && same(known) !== same(artist)) names.set(key, null);
  }
  return {
    learn,
    /** Either side may hold " - " itself: every place is remembered, and the exact title of a play decides. */
    describe(text: string) {
      for (let i = text.indexOf(' - '); i > 0; i = text.indexOf(' - ', i + 3)) {
        const [artist, title] = [clean(text.slice(0, i)), clean(text.slice(i + 3))];
        if (artist && title && !isVarious(artist)) learn(title, artist);
      }
    },
    of: (title: string) => names.get(same(title)) ?? null,
  };
}

// ---- Reading ----------------------------------------------------------------------------

interface Source { name: string; size: number; open(): Promise<ReadableStream<Uint8Array>>; blob?: Blob }
/** The part of the whole that one file is, for the progress. */
interface Span { from: number; to: number }

/** Never of use, and there may be thousands of them in a Takeout. */
const OTHER_FILES = /(^|\/)(__MACOSX\/|\.)|\.(jpe?g|png|gif|webp|heic|svg|mp[34]|m4[av]|mov|webm|wav|flac|pdf|docx?|xlsx?|pptx?|ics|vcf|mbox|eml|css|js)$/i;

export interface ReadOptions {
  signal: AbortSignal;
  /** 0..1 */
  onProgress?: (share: number) => void;
}

export async function readHistory(files: readonly Blob[], { signal, onProgress = () => {} }: ReadOptions): Promise<HistoryRead> {
  const plays: Play[] = [];
  const names = createArtistNames();
  const services = new Set<FileService>();
  const problems = new Set<FileProblem>();
  let failed = 0;
  let spent = 0;
  let sawNames = false;
  let since = performance.now();

  async function pace(): Promise<void> {
    if (signal.aborted) throw abortError();
    if (performance.now() - since < SLICE_MS) return;
    await breathe();
    since = performance.now();
    if (signal.aborted) throw abortError();
  }

  /** Every piece of a file, until `onPiece` returns false. */
  async function eachPiece(source: Source, onPiece: (piece: Uint8Array, before: number) => boolean | void): Promise<void> {
    const reader = (await source.open()).getReader();
    let read = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (let i = 0; i < value.length; i += PIECE) {
          const piece = value.subarray(i, i + PIECE);
          spent += piece.length;
          if (spent > FILE_LIMITS.total) throw new HistoryFileError('too-big');
          const more = onPiece(piece, read);
          read += piece.length;
          if (more === false) return;
          await pace();
        }
      }
      if (read !== source.size) throw new HistoryFileError('broken');
    } finally {
      reader.cancel().catch(() => {});
    }
  }

  async function headOf(source: Source): Promise<Uint8Array> {
    const head = new Uint8Array(Math.min(HEAD, source.size));
    let length = 0;
    if (head.length > 0) {
      await eachPiece(source, (piece) => {
        const part = piece.subarray(0, head.length - length);
        head.set(part, length);
        length += part.length;
        return length < head.length;
      });
    }
    return head.subarray(0, length);
  }

  async function readRows(source: Source, kind: Exclude<Kind, 'zip' | 'empty' | 'youtube-html'>, encoding: string, head: string, span: Span): Promise<void> {
    // Only kept once the whole file was read: half a file would look like an old history.
    const found: Play[] = [];
    const described: string[] = [];
    let splitter: { push(text: string): void; end(): boolean };
    if (kind === 'apple' || kind === 'apple-names') {
      let columns: Map<string, number> | null = null;
      splitter = createCsvSplitter(csvHeader(head).separator, (row) => {
        if (!columns) { columns = new Map(row.map((name, i) => [columnKey(name), i])); return; }
        const cell = (name: string) => row[columns!.get(name) ?? -1] ?? '';
        if (kind === 'apple-names') { described.push(cell('track description') || cell('track name')); return; }
        const play = applePlay(cell);
        if (play) found.push(play);
      });
    } else {
      const toPlay = JSON_ROWS[kind];
      splitter = createObjectSplitter((text) => {
        let row: unknown;
        try { row = JSON.parse(text); } catch { throw new HistoryFileError('broken'); }
        const play = isRecord(row) ? toPlay(row) : null;
        if (play) found.push(play);
      });
    }
    const decoder = new TextDecoder(encoding);
    let last = '';
    await eachPiece(source, (piece, before) => {
      const text = decoder.decode(piece, { stream: true });
      last = text.trimEnd().at(-1) ?? last;
      splitter.push(text);
      onProgress(span.from + (span.to - span.from) * Math.min(1, before / source.size));
    });
    splitter.push(decoder.decode());
    if (!splitter.end() || (head.trimStart().startsWith('[') && last !== ']')) throw new HistoryFileError('broken');
    for (const text of described) { names.describe(text); await pace(); }
    if (kind === 'apple-names') { sawNames = true; return; }
    const latest = Date.now() + 86_400_000;
    const good = found.filter((play) => play.at > 0 && play.at < latest);
    if (good.length === 0) { problems.add('no-music'); return; }
    services.add(SERVICE_OF[kind]);
    for (const play of good) {
      if (kind === 'apple' && play.artist) names.learn(play.title, play.artist);
      plays.push(play);
    }
  }

  async function unpack(source: Source): Promise<Blob> {
    if (source.size > FILE_LIMITS.nested) throw new HistoryFileError('too-big');
    const parts: BlobPart[] = [];
    let size = 0;
    await eachPiece(source, (piece) => {
      size += piece.length;
      if (size > FILE_LIMITS.nested) throw new HistoryFileError('too-big');
      parts.push(piece as Uint8Array<ArrayBuffer>);
    });
    return new Blob(parts);
  }

  /** True when the file, or one inside it, is of a known kind. Its problems are noted, not thrown. */
  async function readOne(source: Source, depth: number, span: Span): Promise<boolean> {
    let known = false;
    try {
      const head = await headOf(source);
      if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 3 || head[2] === 5)) {
        if (depth > FILE_LIMITS.depth) return false;
        const inside = (await readZip(source.blob ?? await unpack(source))).filter(({ name }) => !OTHER_FILES.test(name));
        if (inside.length > FILE_LIMITS.entries) throw new HistoryFileError('too-big');
        const all = inside.reduce((sum, entry) => sum + entry.packed + 1, 0);
        let done = 0;
        for (const entry of inside) {
          const at = (bytes: number) => span.from + (span.to - span.from) * (bytes / all);
          const part = { from: at(done), to: at(done += entry.packed + 1) };
          known = await readOne(entry, depth + 1, part) || known;
          onProgress(part.to);
        }
        return known;
      }
      const encoding = encodingOf(head);
      const text = new TextDecoder(encoding).decode(head, { stream: true });
      const kind = kindOfText(text, source.name);
      if (kind === null) return false;
      known = true;
      if (kind === 'empty' || kind === 'youtube-html') problems.add(kind === 'empty' ? 'empty' : 'html');
      else await readRows(source, kind, encoding, text, span);
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw abortError();
      failed++;
      known = true;
      problems.add(error instanceof HistoryFileError ? error.code : error instanceof ZipError ? error.problem
        // What a broken deflate stream throws; anything else comes from the file itself.
        : error instanceof TypeError ? 'broken' : 'unreadable');
    }
    return known;
  }

  if (signal.aborted) throw abortError();
  const all = files.reduce((sum, file) => sum + file.size + 1, 0);
  let done = 0;
  for (const file of files) {
    const span = { from: done / all, to: (done += file.size + 1) / all };
    const source: Source = { name: (file as File).name ?? '', size: file.size, open: async () => file.stream(), blob: file };
    if (!await readOne(source, 1, span)) problems.add('unknown');
    onProgress(span.to);
  }

  const result = latestOf(plays, names.of);
  if (result.tracks.length === 0) {
    if (result.nameless.length > 0) problems.add('no-artist');
    else if (sawNames) problems.add('only-names');
    throw new HistoryFileError(PROBLEM_ORDER.find((code) => problems.has(code)) ?? 'unknown');
  }
  return { ...result, services: FILE_SERVICES.filter((service) => services.has(service)), failed };
}

/** The latest different songs and their plays, each play once even when it is in two files. */
function latestOf(plays: readonly Play[], artistOf: (title: string) => string | null): Pick<HistoryRead, 'tracks' | 'plays' | 'nameless'> {
  const tracks: NamedTrack[] = [];
  const places = new Map<string, number>();
  const kept: HistoryRead['plays'] = [];
  const nameless = new Map<string, number>();
  const seen = new Set<string>();
  for (const { at, title, artist: named, mbid } of [...plays].sort((a, b) => b.at - a.at)) {
    const artist = named ?? artistOf(title);
    if (!artist) {
      if (!nameless.has(same(title))) nameless.set(same(title), at);
      continue;
    }
    const key = `${same(title)}\u0000${same(artist)}`;
    let track = places.get(key);
    if (track === undefined) {
      if (tracks.length === MAX_FILE_TRACKS) break;
      track = tracks.push({ title, artist }) - 1;
      places.set(key, track);
    }
    if (mbid) tracks[track]!.mbid ??= mbid;
    // Spotify's two kinds of files give the same play once with seconds and once without.
    const play = `${track} ${Math.floor(at / 60_000)}`;
    if (seen.has(play)) continue;
    seen.add(play);
    kept.push({ at, track });
  }
  return { tracks, plays: kept, nameless: [...nameless.values()] };
}
