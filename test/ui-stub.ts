/** A fake Api and helpers for tests that run the whole app in jsdom. The calculation is faked too: see ui-recommender.ts. */
import { vi } from 'vitest';
import type {
  Api, ArtistBrief, ArtistsResponse, PoolRequest, PoolResponse, SearchMode, SearchResponse, SongBrief,
} from '../src/api/types';
import type { Song } from '../src/core/types';
import { PRESS_QUIET_MS, startApp } from '../src/ui/app';
import type { Profile } from '../src/ui/profile';
import { STORAGE_KEY } from '../src/ui/storage';
import { lastRecommender, made } from './ui-recommender';

export { lastRecommender, made };

const uuid = (block: string, n: number) => `00000000-0000-4000-${block}-${n.toString(16).padStart(12, '0')}`;
export const songId = (n: number) => uuid('8000', n);
export const artistId = (n: number) => uuid('9000', n);

export const IDS = Array.from({ length: 14 }, (_, i) => songId(i));
const KEYS = ['s00', 's01', 's02', 's03', 's04', 's05', 's06', 's07', 's08', 's09', 's10', 's11', 's12', 's13'] as const;
/** The ids by name: S.s00 ... S.s13. */
export const S = Object.fromEntries(IDS.map((id, i) => [KEYS[i], id])) as Record<(typeof KEYS)[number], string>;
export const EVIL = '<img src=x onerror=alert(1)>';
export const BTS = artistId(0);
/** More than fit on the first screen, and more than may be chosen. */
export const ARTISTS: ArtistBrief[] = ['BTS', 'Queen', 'IU', ...Array.from({ length: 27 }, (_, i) => `artist ${i}`)].map((name, i) => ({ id: artistId(i), name, genres: [] }));
export const artist = (name: string) => ARTISTS.find((a) => a.name === name)!;
export const PROFILE: Profile = { name: '지원', birthYear: 1998, genres: { jazz: 2 }, artists: { [BTS]: 1 }, artistNames: { [BTS]: 'BTS' }, eras: ['1990s'], platform: 'youtube' };

export const song = (id: string, title: string, artistName = '가수'): Song => ({
  id, title, artist: artistName, region: 'KR', releaseDate: null, tagOnly: false, tags: [], artists: [{ id: artistId(100), name: artistName }],
});
/** A song of the sample pool by number. */
export const baseSong = (i: number): Song => song(songId(i), i === 1 ? EVIL : `곡 s${String(i).padStart(2, '0')}`);

// ---- The fake Api -----------------------------------------------------------------

type Kind = 'pool' | 'search' | 'artists' | 'artistSongs';
export interface Call {
  kind: Kind;
  args: unknown[];
  signal: AbortSignal;
  done: boolean;
  /** Answers with the value, or with what the handler of its kind says. */
  resolve(value?: unknown): void;
  reject(error: unknown): void;
}
export const offline = { code: 'offline', message: '서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.' };
export const abortError = () => new DOMException('The request was cancelled.', 'AbortError');

/** The pool for a request: the 14 songs, the songs of `catalog` that were listened to, and those that nobody knows as missing. */
export function poolFor(request: PoolRequest, catalog: ReadonlyMap<string, SongBrief> = new Map()): PoolResponse {
  const songs = IDS.map((_, i) => baseSong(i));
  const missing: string[] = [];
  for (const id of new Set(request.history)) {
    if (songs.some((s) => s.id === id)) continue;
    const known = catalog.get(id);
    if (known) songs.push(song(id, known.title, known.artist));
    else missing.push(id);
  }
  const chain = songs.filter((s) => !s.title.includes('외톨이'));
  return {
    songs,
    edges: chain.slice(1).map((s, i) => (chain[i]!.id < s.id ? { source: chain[i]!.id, target: s.id, score: 5 } : { source: s.id, target: chain[i]!.id, score: 5 })),
    listenCounts: Object.fromEntries(songs.map((s) => [s.id, 10])),
    missing, pendingArtists: [], degraded: false,
  };
}

export interface FakeApi extends Api {
  calls: Call[];
  /** Kinds whose calls wait until a test answers them. */
  hold: Set<Kind>;
  /** A server that goes on answering although the request was cancelled. */
  ignoreAbort: boolean;
  /** Songs that search results and pools may contain besides the 14 of the sample. */
  catalog: Map<string, SongBrief>;
  handlers: {
    pool: (request: PoolRequest) => PoolResponse;
    search: (q: string, mode: SearchMode) => SearchResponse;
    artists: () => ArtistsResponse;
    artistSongs: (id: string) => SongBrief[];
  };
  warmed: string[][];
  of(kind: Kind): Call[];
  /** Calls that are still waiting for an answer. */
  open(kind: Kind): Call[];
}

export function fakeApi(): FakeApi {
  const calls: Call[] = [];
  const api: FakeApi = {
    calls, hold: new Set(), ignoreAbort: false, catalog: new Map(), warmed: [],
    handlers: {
      pool: (request) => poolFor(request, api.catalog),
      search: () => ({ songs: [], artists: [] }),
      artists: () => ({ artists: ARTISTS }),
      artistSongs: () => [],
    },
    of: (kind) => calls.filter((c) => c.kind === kind),
    open: (kind) => calls.filter((c) => c.kind === kind && !c.done),
    search: (q, mode, signal) => run('search', [q, mode], signal),
    artists: (genres, signal) => run('artists', [genres], signal),
    artistSongs: (id, signal) => run('artistSongs', [id], signal),
    pool: (request, signal) => run('pool', [request], signal),
    warm: (artists) => { api.warmed.push(artists); },
  };
  function run<T>(kind: Kind, args: unknown[], signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const call: Call = {
        kind, args, signal, done: false,
        resolve(value) {
          if (call.done) return;
          call.done = true;
          try {
            resolve((value ?? (api.handlers[kind] as (...a: unknown[]) => unknown)(...args)) as T);
          } catch (error) {
            reject(error);
          }
        },
        reject(error) {
          if (call.done) return;
          call.done = true;
          reject(error);
        },
      };
      calls.push(call);
      if (signal.aborted) return call.reject(abortError());
      signal.addEventListener('abort', () => { if (!api.ignoreAbort) call.reject(abortError()); });
      if (!api.hold.has(kind)) queueMicrotask(() => call.resolve());
    });
  }
  return api;
}

/** Lets promises and their follow-ups run. Works with fake timers too. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}
/** Advances fake time, letting promises run in between. */
export async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}
/**
 * Lets the pool of a listen arrive: after a press the app waits a short quiet time before it asks (PRESS_QUIET_MS).
 * Returns at once when nothing is being looked for.
 */
export async function settle(): Promise<void> {
  await flush();
  if (!document.querySelector('.recommendations[data-busy]')) return;
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(PRESS_QUIET_MS);
  else await new Promise((resolve) => setTimeout(resolve, PRESS_QUIET_MS + 20));
  await flush();
}

// ---- The page ---------------------------------------------------------------------

export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
export const card = (id: string) => $<SVGGElement>(`.card[data-key="${id}"]`);
export const press = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
/** A visible button by its text. */
export const byText = (text: string) => all('button').find((b) => b.textContent === text && !b.closest('[hidden], dialog:not([open])'))!;
export const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { version: number; profile: Profile; history: string[]; settings: Record<string, number> };
export const looks = (look: string) => all(`.card[data-look="${look}"]`).map((c) => c.getAttribute('data-key'));
export const type = (selector: string, value: string) => {
  const input = $<HTMLInputElement>(selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
export const save = (state: { profile?: unknown; history?: string[]; settings?: unknown }) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history: [], settings: {}, ...state }));

/** One page holds one app: what an earlier one listens to in the window goes with it, as on a reload. */
let leave: (() => void)[] = [];
function open(api: FakeApi): void {
  leave.splice(0).forEach((stop) => stop());
  const add = window.addEventListener;
  window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions) => {
    add.call(window, type, listener, options);
    leave.push(() => window.removeEventListener(type, listener, options));
  }) as typeof window.addEventListener;
  try {
    startApp($('#app'), api);
  } finally {
    window.addEventListener = add;
  }
}

/** Starts the app with whatever is stored, and lets the first pool arrive. */
export async function start(reduced = true, api: FakeApi = fakeApi(), settle = true): Promise<FakeApi> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduced-motion') }));
  document.body.innerHTML = '<div id="app"></div>';
  made.length = 0;
  open(api);
  if (settle) await flush();
  return api;
}
/** Starts with a finished profile. */
export async function startSignedUp(history: string[] = [], reduced = true, api: FakeApi = fakeApi()): Promise<FakeApi> {
  save({ history });
  return start(reduced, api);
}
