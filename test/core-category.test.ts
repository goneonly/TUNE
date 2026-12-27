/** '추천 카테고리': which genres are in the bar, and five songs of one genre with the same scores as without it. */
import { describe, expect, it } from 'vitest';
import { countOfGenre, createRecommender, inGenre, moveSong, NO_FEEDBACK, topCategories, vectorizeTags, withGenreSongs } from '../src/core/index';
import { DEFAULT_SETTINGS, type Dataset, type Feedback, type GenreId, type Song, type Taste } from '../src/core/types';

const song = (id: string, tags: Record<string, number>): Song => ({
  id, title: id, artist: `a-${id}`, region: 'OTHER', releaseDate: null, tagOnly: false, artists: [{ id: `a-${id}`, name: `a-${id}` }],
  tags: Object.entries(tags).map(([name, count]) => ({ name, count })),
});
/** Eight rock songs and seven jazz songs, each tied to the next; r0 is tied to j0. */
const rock = Array.from({ length: 8 }, (_, i) => song(`r${i}`, { rock: 5, 'classic rock': 3 }));
const jazz = Array.from({ length: 7 }, (_, i) => song(`j${i}`, { jazz: 5, bebop: 3 }));
const chain = (list: Song[]) => list.slice(1).map((s, i) => ({ source: list[i]!.id, target: s.id, score: 20 - i }));
const data: Dataset = { nodes: [...rock, ...jazz], edges: [...chain(rock), ...chain(jazz), { source: 'j0', target: 'r0', score: 3 }] };
const taste: Taste = { genres: { rock: 1 }, artists: {}, eras: [] };
const recommender = createRecommender(data);
const five = (genre: GenreId | null, history: string[] = ['r0'], feedback: Feedback = NO_FEEDBACK) =>
  recommender.recommend(taste, history, DEFAULT_SETTINGS, feedback, genre).recommendations;
const ids = (list: { id: string }[]) => list.map((r) => r.id);

describe('the genres of the bar', () => {
  it('are the three most listened ones, in that order', () => {
    expect(topCategories(['jazz', 'kpop', 'rock', 'pop'], { metal: 2 })).toEqual(['jazz', 'kpop', 'rock']);
  });

  it('are filled with the sign-up genres, stronger first, then in the order of GENRES, without a repeat', () => {
    expect(topCategories(['jazz'], { rock: 1, pop: 1, metal: 2, jazz: 2 })).toEqual(['jazz', 'metal', 'pop']);
    expect(topCategories([], { reggae: 1, kpop: 1 })).toEqual(['kpop', 'reggae']);
    expect(topCategories(['ballad'], {})).toEqual(['ballad']);
  });

  it('keep the chosen one in the last place when it is no longer among them', () => {
    expect(topCategories(['jazz', 'kpop', 'rock'], {}, 'metal')).toEqual(['jazz', 'kpop', 'metal']);
    expect(topCategories(['jazz', 'kpop', 'rock'], {}, 'kpop')).toEqual(['jazz', 'kpop', 'rock']);
    expect(topCategories(['jazz'], {}, 'metal')).toEqual(['jazz', 'metal']);
  });
});

describe('five songs of a genre', () => {
  it('without a genre nothing changes', () => {
    expect(recommender.recommend(taste, ['r0'], DEFAULT_SETTINGS, NO_FEEDBACK, null)).toEqual(recommender.recommend(taste, ['r0'], DEFAULT_SETTINGS));
  });

  it('are songs of that genre that were not listened to, ranked by the same scores in the same tree', () => {
    const all = recommender.recommend(taste, ['r0', 'j1'], DEFAULT_SETTINGS);
    const only = recommender.recommend(taste, ['r0', 'j1'], DEFAULT_SETTINGS, NO_FEEDBACK, 'jazz');
    expect(only.recommendations).toHaveLength(5);
    expect(only.recommendations.every((r) => r.id.startsWith('j') && r.id !== 'j1')).toBe(true);
    expect(only.recommendations.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(only.tree).toEqual(all.tree);
    expect(only.tasteWeight).toBe(all.tasteWeight);
    for (const rec of only.recommendations) {
      const same = all.recommendations.find((r) => r.id === rec.id);
      if (same) expect(rec.breakdown!.combined).toEqual(same.breakdown!.combined);
    }
  });

  it('are fewer when there are not enough, and none for a genre nobody has', () => {
    expect(five('jazz', ['j0', 'j1', 'j2', 'j3'])).toHaveLength(3);
    expect(five('metal')).toEqual([]);
  });

  it('leave out what was removed in any list', () => {
    const first = five('jazz')[0]!.id;
    expect(ids(five('jazz', ['r0'], { removed: [first], moves: [] }))).not.toContain(first);
  });

  it('a stray tag is not enough to count as the genre', () => {
    const vectors = vectorizeTags([song('x', { rock: 9, pop: 9, soul: 9, jazz: 1, a: 9, b: 9, c: 9 }), song('y', { jazz: 5 })]);
    expect(inGenre('jazz', vectors.get('x')!)).toBe(false);
    expect(inGenre('jazz', vectors.get('y')!)).toBe(true);
    expect(countOfGenre(recommender.songs, 'jazz', new Set(['j0', 'r1']))).toBe(6);
  });
});

describe('moves are shared by the lists', () => {
  const lift = (genre: GenreId | null) => {
    const before = ids(five(genre));
    const fb = moveSong(NO_FEEDBACK, before, before[4]!, -1, 1, 'r0', genre);
    return { before, fb };
  };

  it('the ranks given by a move count in the list where it was made', () => {
    const { before, fb } = lift('jazz');
    expect(fb.moves[0]).toMatchObject({ list: 'jazz', from: 5, to: 4 });
    expect(ids(five('jazz', ['r0'], fb)).slice(3)).toEqual([before[4], before[3]]);
  });

  it('in another list only the order of the two songs counts, not the ranks', () => {
    const before = ids(five('jazz'));
    const fb: Feedback = { removed: [], moves: [{ id: before[1]!, from: 4, to: 3, at: 1, other: before[0]!, after: 'r0' }] };
    // A move from rank 4 to 3 in 종합: here the two are the best, so they stay at the top, in the new order.
    expect(ids(five('jazz', ['r0'], fb)).slice(0, 2)).toEqual([before[1], before[0]]);
    // The same move made in this list would have put them at 3 and 4.
    const here = { ...fb, moves: [{ ...fb.moves[0]!, list: 'jazz' as const }] };
    expect(ids(five('jazz', ['r0'], here)).slice(2, 4)).toEqual([before[1], before[0]]);
  });

  it('the opposite press takes a move back only in the same list', () => {
    const up = moveSong(NO_FEEDBACK, ['a', 'b'], 'b', -1, 1, null, 'jazz');
    expect(moveSong(up, ['b', 'a'], 'b', 1, 2, null, 'jazz')).toEqual(NO_FEEDBACK);
    expect(moveSong(up, ['b', 'a'], 'b', 1, 2, null).moves).toHaveLength(2);
    expect(moveSong(NO_FEEDBACK, ['a', 'b'], 'b', -1, 1, null).moves[0]).not.toHaveProperty('list');
  });
});

describe('a pool with more songs of a genre', () => {
  it('adds them with their lines, leaves out the ones named, and does not change the pool', () => {
    const copy = structuredClone(data);
    const extra = song('j9', { jazz: 4 });
    const more = {
      songs: [extra], edges: [{ source: 'j0', target: 'j9', score: 7 }, { source: 'j9', target: 'r7', score: 1 }],
      relations: [{ source: 'j1', target: 'j9', kind: 'similar' as const, strength: 1 }], listenCounts: { j9: 12 }, without: ['r7'],
    };
    const mixed = withGenreSongs(data, more);
    expect(data).toEqual(copy);
    expect(mixed.nodes.map((s) => s.id)).toEqual([...data.nodes.map((s) => s.id).filter((id) => id !== 'r7'), 'j9']);
    expect(mixed.edges.some((e) => e.source === 'r7' || e.target === 'r7')).toBe(false);
    expect(mixed.edges).toContainEqual({ source: 'j0', target: 'j9', score: 7 });
    expect(mixed.relations).toHaveLength(1);
    expect(mixed.listenCounts).toMatchObject({ j9: 12 });
    expect(createRecommender(mixed).recommend(taste, ['j0', 'j1', 'j2', 'j3'], DEFAULT_SETTINGS, NO_FEEDBACK, 'jazz').recommendations.map((r) => r.id)).toContain('j9');
  });
});
