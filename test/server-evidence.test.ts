// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE } from '../src/core/index.ts';
import type { EraId } from '../src/core/index.ts';
import { buildRelations, orderSimilarArtists, pickPerformers, startGenres, withAlbumTags } from '../server/evidence.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolObserver } from '../server/pool.ts';
import type { PoolRequest } from '../src/api/types.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const none = { genres: {}, artists: {}, eras: [] as EraId[] };
const request = (history: string[], taste: Partial<PoolRequest['taste']> = {}): PoolRequest => ({ taste: { ...none, ...taste }, history });

async function run(t: Setup, req: PoolRequest, deadline: AbortSignal = new AbortController().signal, observe?: PoolObserver) {
  const service = createPoolService(t.catalog, observe);
  return t.clock.until(service.build(req, deadline));
}

describe('evidence: pure functions', () => {
  it('pickPerformers keeps vocal, instrument and performer, without credited artists, once, at most 4', () => {
    const rels = [
      { artist_mbid: aid(1), type: 'vocal' }, { artist_mbid: aid(2), type: 'instrument' }, { artist_mbid: aid(2), type: 'vocal' },
      { artist_mbid: aid(3), type: 'producer' }, { artist_mbid: 'x', type: 'instrument' }, { artist_mbid: aid(4), type: 'performer' },
      { artist_mbid: aid(5), type: 'vocal' }, { artist_mbid: aid(6), type: 'vocal' }, { artist_mbid: aid(7), type: 'vocal' },
    ];
    expect(pickPerformers(rels, new Set([aid(1)]))).toEqual([aid(2), aid(4), aid(5), aid(6)]);
    expect(pickPerformers(null, new Set())).toEqual([]);
  });

  it("withAlbumTags adds the album's tags to a song with fewer than 3 of its own", () => {
    const thin = {
      recording: [{ tag: 'rock', count: 1 }], artist: [],
      release_group: [{ tag: 'rock', count: 2 }, { tag: 'indie rock', count: 1, genre_mbid: 'g' }],
    };
    expect(withAlbumTags(thin)).toEqual([{ tag: 'rock', count: 2 }, { tag: 'indie rock', count: 1, genre_mbid: 'g' }]);
    const full = { recording: [{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }, { tag: 'c', count: 1 }], artist: [], release_group: [{ tag: 'd', count: 9 }] };
    expect(withAlbumTags(full)).toBe(full.recording);
  });

  it('startGenres falls back to the song and album tags', () => {
    expect(startGenres([], { recording: [], artist: [], release_group: [{ tag: 'indie rock', count: 1 }] })).toEqual(['alternative']);
    expect(startGenres(['ballad'], null)).toEqual(['ballad']);
    expect(startGenres([], null)).toEqual([]);
  });

  it('orderSimilarArtists puts artists of the same genre first, then stored ones among the best six', () => {
    const rows = [{ id: aid(20), score: 44 }, { id: aid(21), score: 27 }, { id: aid(22), score: 20 }, { id: aid(23), score: 12 }];
    const genres = new Map([[aid(20), ['kpop']], [aid(21), ['alternative']], [aid(22), ['rock']], [aid(23), ['alternative']]]);
    const of = (id: string) => (genres.get(id) ?? []) as ['kpop'];
    expect(orderSimilarArtists(rows, of, ['alternative'], () => true, 3)).toEqual([aid(21), aid(20), aid(23)]);
    expect(orderSimilarArtists(rows, of, ['alternative'], (id) => id === aid(22) || id === aid(23), 3)).toEqual([aid(23), aid(22), aid(21)]);
  });

  it("buildRelations keeps the six strongest per song and a pair when either side keeps it", () => {
    const ids = Array.from({ length: 9 }, (_, i) => sid(i + 1));
    const credits = new Map(ids.map((id) => [id, [{ id: aid(1) }]]));
    const found = buildRelations({ ids, credits, performers: new Map(), similar: new Map(), connected: new Set() });
    expect(found).toHaveLength(33);
    const has = (a: number, b: number) => found.some((r) => r.source === sid(a) && r.target === sid(b));
    expect(has(7, 8) || has(7, 9) || has(8, 9)).toBe(false);
    expect(has(1, 8)).toBe(true);
    expect(found.every((r) => r.kind === 'artist' && r.strength === 1 && r.source < r.target)).toBe(true);
  });

  it('buildRelations skips pairs of two connected songs and keeps the strongest kind', () => {
    const ids = [sid(1), sid(2)];
    const credits = new Map([[sid(1), [{ id: aid(1) }]], [sid(2), [{ id: aid(1) }]]]);
    const input = { ids, credits, performers: new Map(), similar: new Map() };
    expect(buildRelations({ ...input, connected: new Set(ids) })).toEqual([]);
    expect(buildRelations({ ...input, connected: new Set([sid(1)]) })).toEqual([{ source: sid(1), target: sid(2), kind: 'artist', strength: 1 }]);
    // song 2 also credits artist 1 as a second artist, and artist 1 lists artist 2 as similar: the artist line is stronger
    const featured = new Map([[sid(1), [{ id: aid(1) }]], [sid(2), [{ id: aid(2) }, { id: aid(1) }]]]);
    const similar = new Map([[aid(1), [{ id: aid(2), score: 10 }]]]);
    expect(buildRelations({ ids, credits: featured, performers: new Map(), similar, connected: new Set() }))
      .toEqual([{ source: sid(1), target: sid(2), kind: 'artist', strength: 1 }]);
    // a member line and a similar line of the same value: the member comes first in the order of kinds
    const member = buildRelations({
      ids, credits: new Map([[sid(1), [{ id: aid(1) }]], [sid(2), [{ id: aid(2) }]]]),
      performers: new Map([[sid(1), [aid(2)]]]), similar: new Map([[aid(1), [{ id: aid(2), score: 10 }]]]), connected: new Set(),
    });
    expect(member).toEqual([{ source: sid(1), target: sid(2), kind: 'member', strength: 1 }]);
  });
});

describe('evidence: a Korean indie song without co-listen data', () => {
  it('gets bridges and relations', async () => {
    const t = setup();
    const w = t.world;
    addSong(w, 1, 10, {
      title: '벚꽃', tags: [], artistTags: [], listens: 500,
      albumTags: [{ tag: 'indie rock', count: 1, genre_mbid: 'g-indie' }],
      performers: [{ id: aid(11), name: 'Jang', type: 'instrument' }, { id: aid(19), name: 'Producer', type: 'producer' }],
    });
    addSong(w, 2, 10, { tags: [], artistTags: [], listens: 400 });
    addSong(w, 3, 10, { tags: [], artistTags: [], listens: 300 });
    for (const [n, listens] of [[4, 800], [5, 700]] as const) addSong(w, n, 11, { tags: [], artistTags: [{ tag: 'indie rock', count: 2, genre_mbid: 'g-indie' }], listens });
    for (const n of [6, 7]) addSong(w, n, 20, { artistTags: [{ tag: 'k-pop', count: 5 }] });
    for (const n of [8, 9]) addSong(w, n, 21, { artistTags: [{ tag: 'indie rock', count: 5 }] });
    for (const n of [10, 11]) addSong(w, n, 22, { artistTags: [{ tag: 'rock', count: 5 }] });
    for (const n of [12, 13]) addSong(w, n, 23, { artistTags: [{ tag: 'indie rock', count: 5 }] });
    w.artistSongs.set(aid(10), [sid(1), sid(2), sid(3)]);
    w.artistSongs.set(aid(11), [sid(4), sid(5)]);
    w.artistSongs.set(aid(20), [sid(6), sid(7)]);
    w.artistSongs.set(aid(21), [sid(8), sid(9)]);
    w.artistSongs.set(aid(22), [sid(10), sid(11)]);
    w.artistSongs.set(aid(23), [sid(12), sid(13)]);
    w.similarArtists.set(aid(10), [{ id: aid(20), score: 44 }, { id: aid(21), score: 27 }, { id: aid(22), score: 20 }, { id: aid(23), score: 12 }]);
    // loads the songs of the similar artists, which gives their genres and "stored songs"
    await t.clock.until(t.catalog.loadSongs([6, 7, 8, 9, 10, 11, 12, 13].map(sid), 'user'));

    let seen: Parameters<PoolObserver>[0] | undefined;
    const response = await run(t, request([sid(1)]), undefined, (info) => { seen = info; });

    expect(JSON.parse(t.db.getSong(sid(1))!.performers!)).toEqual([aid(11)]);
    const bridge = [2, 3, 4, 5, 8, 9, 6, 7, 12, 13].map(sid);
    expect(bridge).toHaveLength(10);
    for (const id of bridge) expect(seen!.r.get(id)).toBeCloseTo(0.05, 10);
    expect(seen!.r.has(sid(10))).toBe(false);
    expect(seen!.r.has(sid(11))).toBe(false);

    const start = response.songs.find((song) => song.id === sid(1))!;
    expect(start.tags).toContainEqual({ name: 'indie rock', count: 1 });

    const relations = response.relations!;
    const find = (a: number, b: number) => relations.find((r) => r.source === sid(a) && r.target === sid(b));
    expect(find(1, 2)).toEqual({ source: sid(1), target: sid(2), kind: 'artist', strength: 1 });
    expect(find(1, 4)).toEqual({ source: sid(1), target: sid(4), kind: 'member', strength: 1 });
    expect(find(1, 8)!.kind).toBe('similar');
    expect(find(1, 8)!.strength).toBeCloseTo(27 / 44, 5);
    expect(find(1, 6)).toMatchObject({ kind: 'similar', strength: 1 });
    expect(relations.every((r) => r.source < r.target)).toBe(true);
    expect(relations.some((r) => r.source === sid(10) || r.target === sid(10))).toBe(false);

    const make = (withRelations: boolean) => createRecommender({
      nodes: response.songs, edges: response.edges, listenCounts: response.listenCounts,
      ...(withRelations ? { relations } : {}),
    });
    expect(make(true).recommend(NO_TASTE, [sid(1)], DEFAULT_SETTINGS).tree.has(sid(2))).toBe(true);
    expect(make(false).recommend(NO_TASTE, [sid(1)], DEFAULT_SETTINGS).tree.has(sid(2))).toBe(false);
  });
});
