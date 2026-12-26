// @vitest-environment jsdom
// '내 음악 취향' below the cards of '최종 선택' (src/ui/taste-rank.ts).
import { describe, expect, it, vi } from 'vitest';
import type { GenreShare } from '../src/core/shares';
import type { Song } from '../src/core/types';
import { createFinalPick } from '../src/ui/carousel';
import { createTasteRank, MAX_ROWS, TASTE_RANK_TEXTS, tasteRows } from '../src/ui/taste-rank';
import { $, all, startSignedUp } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const SHARES: GenreShare[] = [
  { genre: 'jazz', share: 0.421 }, { genre: 'rock', share: 0.309 }, { genre: 'pop', share: 0.27 },
];
const NINE: GenreShare[] = (['kpop', 'pop', 'rock', 'alternative', 'hiphop', 'rnb', 'electronic', 'jazz', 'country'] as const)
  .map((genre, i) => ({ genre, share: (9 - i) / 45 }));

const spokenRows = () => all('.tr-list > li').map((li) => li.querySelector('.sr-only')!.textContent);

describe('tasteRows', () => {
  it('ranks with Korean labels and percentages that sum to 100', () => {
    expect(tasteRows(SHARES).map((r) => [r.rank, r.label, r.percent])).toEqual([[1, '재즈', '42%'], [2, '록', '31%'], [3, '팝', '27%']]);
  });

  it(`shows at most ${MAX_ROWS} rows and sums the rest into '그 밖'`, () => {
    const rows = tasteRows(NINE);
    expect(rows).toHaveLength(MAX_ROWS);
    expect(rows.at(-1)).toMatchObject({ rank: null, label: TASTE_RANK_TEXTS.rest });
    expect(rows.at(-1)!.share).toBeCloseTo(3 / 45, 12);
    expect(rows.reduce((s, r) => s + Number.parseInt(r.percent, 10), 0)).toBe(100);
    expect(tasteRows(NINE.slice(0, MAX_ROWS)).every((r) => r.rank !== null)).toBe(true);
  });
});

describe('createTasteRank', () => {
  it('is an ordered list that reads as "1위 재즈 42퍼센트"', () => {
    const rank = createTasteRank();
    document.body.replaceChildren(rank.el);
    expect(rank.el.hidden).toBe(true);
    rank.update(SHARES);
    expect(rank.el.hidden).toBe(false);
    expect($('.taste-rank h3').textContent).toBe('내 음악 취향');
    expect($('.tr-list').tagName).toBe('OL');
    expect(spokenRows()).toEqual(['1위 재즈 42퍼센트', '2위 록 31퍼센트', '3위 팝 27퍼센트']);
    expect(all('.tr-line').every((el) => el.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect($('.tr-note').textContent).toBe(TASTE_RANK_TEXTS.note);
  });

  it('draws bars as wide as the share, the first one marked', () => {
    const rank = createTasteRank();
    document.body.replaceChildren(rank.el);
    rank.update(SHARES);
    expect(all('.tr-fill').map((f) => (f as HTMLElement).style.width)).toEqual(['42.1%', '30.9%', '27%']);
    expect(all('.tr-row.tr-first')).toHaveLength(1);
  });

  it("reads the '그 밖' row without a rank, updates and hides again", () => {
    const rank = createTasteRank();
    document.body.replaceChildren(rank.el);
    rank.update(NINE);
    expect(spokenRows().at(-1)).toBe('그 밖 7퍼센트');
    rank.update([{ genre: 'metal', share: 1 }]);
    expect(spokenRows()).toEqual(['1위 메탈 100퍼센트']);
    rank.update([]);
    expect(rank.el.hidden).toBe(true);
  });
});

describe('in the final pick', () => {
  const song = (n: number): Song => ({ id: `s${n}`, title: `t${n}`, artist: 'a', region: 'KR', releaseDate: null, tagOnly: false, tags: [], artists: [{ id: 'a', name: 'a' }] });

  it('sits below the cards row', () => {
    const pick = createFinalPick({ platform: () => 'youtube' });
    document.body.replaceChildren(pick.button, pick.el);
    pick.update([1, 2, 3].map(song));
    pick.updateTaste(SHARES);
    const body = pick.el.querySelector('.fp-body')!;
    const order = [...body.children].map((c) => c.className);
    expect(order.indexOf('taste-rank')).toBeGreaterThan(order.indexOf('fp-viewport'));
  });

  it('the app fills it from the sign-up taste', async () => {
    await startSignedUp();
    $<HTMLButtonElement>('.final-pick-button').click();
    // The stub profile chose only jazz and its pool has no tags: jazz is everything.
    expect(spokenRows()).toEqual(['1위 재즈 100퍼센트']);
    expect($('.taste-rank').hidden).toBe(false);
  });
});
