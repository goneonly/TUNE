// A small pretend world behind a fake fetch: songs, lists, artists and their popularity.
import { createCatalog } from '../server/catalog.ts';
import type { Catalog } from '../server/catalog.ts';
import { importBootstrap, openDb } from '../server/db.ts';
import type { Bootstrap } from '../server/db.ts';
import type { Ranking } from '../server/ranking.ts';
import type { TasteModel } from '../server/taste-model.ts';
import { createUpstream } from '../server/upstream.ts';
import { createClock, createFakeFetch, jsonReply, statusReply } from './server-helpers.ts';
import type { Call } from './server-helpers.ts';

export const sid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
export const aid = (n: number) => `aaaaaaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface WorldSong {
  id: string; title: string; artist: string; artists: { id: string; name: string }[];
  tags?: { tag: string; count: number; genre_mbid?: string }[];
  artistTags?: { tag: string; count: number; genre_mbid?: string }[];
  date?: string; area?: string; listens?: number | null; listeners?: number;
  /** The album (release) ④ names, and its year. */
  album?: string; year?: number;
  /** ④'s Cover Art Archive fields of the release, and the length in ms. */
  caa?: { caa_release_mbid?: string; caa_id?: number; release_group_mbid?: string }; length?: number;
  /** ④ tag.release_group */
  albumTags?: { tag: string; count: number; genre_mbid?: string }[];
  /** ④ recording.rels */
  performers?: { id: string; name: string; type: string }[];
  /** false: the metadata service does not know this id. */
  known?: boolean;
}

export interface World {
  songs: Map<string, WorldSong>;
  similar: Map<string, { id: string; score: number }[]>;
  artistSongs: Map<string, string[]>;
  similarArtists: Map<string, { id: string; score: number }[]>;
  artistNames: Map<string, string>;
  /** Every request answers 503. */
  down: boolean;
  /** Requests whose address contains one of these never get an answer. */
  stall: string[];
  /** Loose matches the artist search adds to every answer (aliases, spellings), with their score. */
  looseArtists?: { id: string; name: string; score: number; aliases?: string[] }[];
}

export function createWorld(): World {
  return { songs: new Map(), similar: new Map(), artistSongs: new Map(), similarArtists: new Map(), artistNames: new Map(), down: false, stall: [] };
}

/** Adds a song of artist `a` (named "Artist a") and returns it. */
export function addSong(world: World, n: number, a: number, extra: Partial<WorldSong> = {}): WorldSong {
  const name = world.artistNames.get(aid(a)) ?? `Artist ${a}`;
  world.artistNames.set(aid(a), name);
  const song: WorldSong = {
    id: sid(n), title: `Song ${n}`, artist: name, artists: [{ id: aid(a), name }],
    tags: [{ tag: 'pop', count: 4 }], artistTags: [{ tag: 'pop', count: 6 }], listens: 1000 + n, ...extra,
  };
  world.songs.set(song.id, song);
  return song;
}

const metaOf = (song: WorldSong) => ({
  recording: {
    name: song.title, ...(song.date ? { first_release_date: song.date } : {}), ...(song.length ? { length: song.length } : {}),
    ...(song.performers ? { rels: song.performers.map((p) => ({ artist_mbid: p.id, artist_name: p.name, type: p.type })) } : {}),
  },
  artist: { name: song.artist, artists: song.artists.map((a) => ({ artist_mbid: a.id, name: a.name, ...(song.area ? { area: song.area } : {}) })) },
  tag: {
    recording: song.tags ?? [],
    artist: (song.artistTags ?? []).flatMap((t) => song.artists.map((a) => ({ ...t, artist_mbid: a.id }))),
    ...(song.albumTags ? { release_group: song.albumTags } : {}),
  },
  ...(song.album || song.year || song.caa
    ? { release: { ...(song.album ? { name: song.album } : {}), ...(song.year ? { year: song.year } : {}), ...song.caa } } : {}),
});

export function handlerOf(world: World) {
  return (call: Call): Response | 'hang' => {
    if (world.down) return statusReply(503);
    if (world.stall.some((part) => call.url.includes(part))) return 'hang';
    const { url } = call;
    const body = call.body as Record<string, unknown> | unknown[] | undefined;
    if (url.includes('/similar-recordings/')) {
      const id = ((body as { recording_mbids: string[] }[])[0]!).recording_mbids[0]!;
      return jsonReply((world.similar.get(id) ?? []).map((row) => ({
        recording_mbid: row.id, score: row.score, reference_mbid: id,
        recording_name: world.songs.get(row.id)?.title ?? `Song ${row.id.slice(-4)}`,
        artist_credit_name: world.songs.get(row.id)?.artist ?? 'Someone',
      })));
    }
    if (url.includes('/metadata/recording/')) {
      const ids = (body as { recording_mbids: string[] }).recording_mbids;
      return jsonReply(Object.fromEntries(ids.flatMap((id) => {
        const song = world.songs.get(id);
        return song && song.known !== false ? [[id, metaOf(song)]] : [];
      })));
    }
    if (url.includes('/popularity/recording')) {
      const ids = (body as { recording_mbids: string[] }).recording_mbids;
      if (ids.length === 0) return statusReply(400);
      return jsonReply(ids.map((id) => ({
        recording_mbid: id, total_listen_count: world.songs.get(id)?.listens ?? null, total_user_count: world.songs.get(id)?.listeners ?? null,
      })));
    }
    if (url.includes('/similar-artists/')) {
      const id = ((body as { artist_mbids: string[] }[])[0]!).artist_mbids[0]!;
      return jsonReply((world.similarArtists.get(id) ?? []).map((row) => ({
        artist_mbid: row.id, name: world.artistNames.get(row.id) ?? 'x', score: row.score,
      })));
    }
    if (url.includes('/recording?')) {
      const query = decodeURIComponent(new URL(url).searchParams.get('query') ?? '');
      const artistId = /arid:([0-9a-f-]{36})/.exec(query)![1]!;
      const strict = query.includes('status:official');
      const ids = strict ? (world.artistSongs.get(artistId) ?? []) : (world.artistSongs.get(`loose:${artistId}`) ?? world.artistSongs.get(artistId) ?? []);
      return jsonReply({
        count: ids.length,
        recordings: ids.map((id) => {
          const song = world.songs.get(id)!;
          return { id, title: song.title, 'artist-credit': song.artists.map((a) => ({ name: a.name, joinphrase: '', artist: { id: a.id, name: a.name } })) };
        }),
      });
    }
    if (url.includes('/recording-search/')) {
      const query = String(((body as { query: string }[])[0]!).query).toLowerCase().split(/\s+/);
      return jsonReply([...world.songs.values()]
        .filter((s) => query.every((w) => `${s.title} ${s.artist}`.toLowerCase().includes(w))).slice(0, 10)
        .map((s) => ({ recording_mbid: s.id, recording_name: s.title, artist_credit_name: s.artist, release_name: 'x' })));
    }
    if (url.includes('/artist?')) {
      const query = (new URL(url).searchParams.get('query') ?? '').toLowerCase();
      return jsonReply({
        artists: [...world.artistNames].filter(([, name]) => name.toLowerCase().includes(query.replace(/\\/g, '')))
          .map(([id, name]) => ({ id, name, score: 100, country: 'KR', tags: [{ count: 3, name: 'k-pop' }] }))
          .concat((world.looseArtists ?? []).map((a) => ({ ...a, aliases: (a.aliases ?? []).map((name) => ({ name })), country: 'US', tags: [] }))),
      });
    }
    return statusReply(404);
  };
}

export interface Setup {
  world: World; clock: ReturnType<typeof createClock>; catalog: Catalog; db: ReturnType<typeof openDb>;
  calls: Call[]; callsTo(part: string): Call[];
}

/** A clock for tests that cannot drive time by hand (a real HTTP server): waiting only moves the clock forward. */
function createAutoClock(): ReturnType<typeof createClock> {
  const manual = createClock();
  let virtual = manual.now();
  const sleep: typeof manual.sleep = (ms, signal) => new Promise<void>((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    if (ms >= 10_000) { signal?.addEventListener('abort', () => resolve(), { once: true }); return; } // a time-out never comes
    virtual += ms;
    setImmediate(resolve);
  });
  return { ...manual, now: () => virtual, sleep };
}

export function setup(options: { bootstrap?: Bootstrap; genreSeeds?: Record<string, string[]>; auto?: boolean; model?: TasteModel; ranking?: Ranking } = {}): Setup {
  const world = createWorld();
  const clock = options.auto ? createAutoClock() : createClock();
  const net = createFakeFetch(clock, handlerOf(world));
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep });
  const db = openDb();
  if (options.bootstrap) importBootstrap(db, options.bootstrap);
  const catalog = createCatalog({ db, upstream, now: clock.now, genreSeeds: options.genreSeeds ?? options.bootstrap?.genreSeeds ?? {}, model: options.model, ranking: options.ranking });
  return { world, clock, catalog, db, calls: net.calls, callsTo: (part) => net.calls.filter((c) => c.url.includes(part)) };
}
