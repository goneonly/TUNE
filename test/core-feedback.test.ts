// Adjusting the five recommendations: live catalog docs chapter 14.
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, FEEDBACK, MAX_FEEDBACK, NO_FEEDBACK, NO_TASTE } from '../src/core';
import type { Dataset, Feedback, Song, TagVector, Taste } from '../src/core';
import {
  FEEDBACK_CAP, feedbackParts, lossFactor, moveSong, nudgeProfile, removeSong, restoreSong, userOrder,
} from '../src/core/feedback';
import songs from './fixtures/songs.json';

const near = (actual: number | undefined, expected: number, within = 1e-4) =>
  expect(Math.abs((actual ?? NaN) - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
const ids = (r: { recommendations: { id: string }[] }) => r.recommendations.map((x) => x.id);

// The four songs of design docs 5.9.
const song = (id: string): Song => ({
  id, title: id, artist: id, region: 'OTHER', releaseDate: null, tagOnly: false, tags: [], artists: [{ id, name: id }],
});
const tiny: Dataset = {
  nodes: ['A', 'B', 'C', 'D'].map(song),
  edges: [{ source: 'A', target: 'B', score: 16 }, { source: 'A', target: 'C', score: 9 }],
};
const vectors = new Map<string, TagVector>([
  ['A', new Map([['x', 1]])], ['B', new Map([['x', 0.8], ['y', 0.6]])],
  ['C', new Map([['x', 0.6], ['y', 0.8]])], ['D', new Map([['y', 1]])],
]);
const small = createRecommender(tiny, vectors);

describe('hand-computed example (design docs 5.9 songs, listened [A], no taste)', () => {
  const before = small.recommend(NO_TASTE, ['A'], DEFAULT_SETTINGS);

  it('without feedback it is the documented result and has no feedback step', () => {
    expect(ids(before)).toEqual(['B', 'C', 'D']);
    expect(before.recommendations.every((r) => r.breakdown!.feedback === undefined)).toBe(true);
  });

  it('removing B: r = .3, f = .2 * .3 / 1.3, the profile keeps its direction, so C and D score as before', () => {
    const fb: Feedback = { removed: ['B'], moves: [] };
    const parts = feedbackParts(fb, DEFAULT_SETTINGS.d, (id) => vectors.get(id));
    near(parts.raw, 0.3, 1e-12);
    near(parts.share, 0.2 * 0.3 / 1.3, 1e-12); // .046154
    // profile = (1 - f)(1, 0) + f(-.8, -.6) = (.916923, -.027692) -> y is cut to 0
    const profile = nudgeProfile(new Map([['x', 1]]), parts);
    near(profile.get('x'), 1 - parts.share - 0.8 * parts.share, 1e-12);
    expect(profile.has('y')).toBe(false);

    const after = small.recommend(NO_TASTE, ['A'], DEFAULT_SETTINGS, fb);
    expect(ids(after)).toEqual(['C', 'D']);
    const [c, d] = after.recommendations;
    near(c!.breakdown!.combined.value, 0.2069);
    near(d!.breakdown!.combined.value, 0.0592);
    near(c!.score, 0.7);
    // D: .7 * sqrt(V_D / V_C) - .3 * cos(C, D) = .7 * sqrt(.0592 / .2069) - .3 * .8 = .1344
    near(d!.score, 0.7 * Math.sqrt(d!.breakdown!.combined.value / c!.breakdown!.combined.value) - 0.3 * 0.8, 1e-12);
    near(d!.score, 0.1344, 3e-4);
  });

  it('moving C above B: m = .25, f = .04, B gets x.96, C starts a walk with share .04, the order follows the user', () => {
    const fb = moveSong(NO_FEEDBACK, ['B', 'C', 'D'], 'C', -1, 1);
    expect(fb.moves).toEqual([{ id: 'C', from: 2, to: 1, at: 1, other: 'B' }]);
    const parts = feedbackParts(fb, DEFAULT_SETTINGS.d, (id) => vectors.get(id));
    near(parts.share, 0.04, 1e-12);
    near(lossFactor(parts, 'B'), 0.96, 1e-12);
    near(lossFactor(parts, 'C'), 1, 1e-12);

    const after = small.recommend(NO_TASTE, ['A'], DEFAULT_SETTINGS, fb);
    expect(ids(after)).toEqual(['C', 'B', 'D']);
    const [c, b, d] = after.recommendations.map((r) => r.breakdown!);
    expect(b!.feedback!.penalty).toBeCloseTo(0.96, 12);
    // C itself is placed by the order, not by its own start; D, next to C, is lifted by it.
    expect(c!.combined.shares.find((s) => s.from === FEEDBACK)?.share ?? 0).toBe(0);
    expect(c!.feedback!.manualOrder).toBe(true);
    expect(d!.feedback!.seedShare).toBeGreaterThan(0);
    expect(d!.combined.shares.some((s) => s.from === FEEDBACK)).toBe(true);
    // profile = .96(1, 0) + .04(.6, .8) = (.984, .032): D's multiplier goes from 1 to 1 + 2 * .032 / |profile|
    near(d!.feedback!.tasteMultiplierBefore, 1, 1e-12);
    near(d!.tasteMultiplier, 1 + (2 * 0.032) / Math.hypot(0.984, 0.032), 1e-9);
    // The tree is not changed by the feedback start: nothing new hangs below ME.
    expect([...after.tree.values()].filter((n) => n.parent === '@me').map((n) => n.id)).toEqual(['A']);
  });
});

describe('on the sample data', () => {
  const rec = createRecommender(songs as unknown as Dataset);
  const taste: Taste = { ...NO_TASTE, genres: { kpop: 2, pop: 1 } };
  const history = rec.recommend(taste, [], DEFAULT_SETTINGS).recommendations.slice(0, 2).map((r) => r.id);
  const run = (fb: Feedback, h = history) => rec.recommend(taste, h, DEFAULT_SETTINGS, fb);
  const base = run(NO_FEEDBACK);

  it('a removed song never comes back, also after many more removals and listens', () => {
    let fb = NO_FEEDBACK;
    const gone: string[] = [];
    let h = history;
    for (let i = 0; i < 12; i++) {
      const top = run(fb, h).recommendations;
      expect(top.length).toBe(5);
      gone.push(top[0]!.id);
      fb = removeSong(fb, top[0]!.id);
      if (i % 4 === 3) h = [...h, top[2]!.id];
      const now = ids(run(fb, h));
      expect(now.filter((id) => gone.includes(id))).toEqual([]);
      expect(ids(rec.recommendOld(h, fb)).filter((id) => gone.includes(id))).toEqual([]);
    }
    expect(new Set(gone).size).toBe(12);
  });

  it('undoing a removal gives exactly the result from before', () => {
    const id = base.recommendations[1]!.id;
    const removed = removeSong(NO_FEEDBACK, id);
    expect(ids(run(removed))).not.toContain(id);
    const undone = restoreSong(removed, id);
    expect(undone).toEqual(NO_FEEDBACK);
    expect(run(undone).recommendations).toEqual(base.recommendations);
  });

  it('the same adjustments always give the same result, and the shown order follows them', () => {
    const order = ids(base);
    let fb = moveSong(NO_FEEDBACK, order, order[3]!, -1, 10);
    const second = ids(run(fb));
    expect(second.indexOf(order[3]!)).toBeLessThan(second.indexOf(order[2]!));
    fb = moveSong(fb, second, order[0]!, 1, 20);
    const a = run(fb);
    const b = run(JSON.parse(JSON.stringify(fb)) as Feedback);
    expect(b.recommendations).toEqual(a.recommendations);
    const third = ids(a);
    if (third.includes(order[0]!) && third.includes(second[1]!)) {
      expect(third.indexOf(second[1]!)).toBeLessThan(third.indexOf(order[0]!));
    }
    // The time of a press is only a record: it does not change the result.
    const later = { ...fb, moves: fb.moves.map((m) => ({ ...m, at: m.at + 1e9 })) };
    expect(run(later).recommendations).toEqual(a.recommendations);
  });

  it('one press of 위로 or 아래로 moves the song by one place, the others keep their order', () => {
    const order = ids(base);
    for (let i = 0; i < order.length; i++) {
      for (const step of [-1, 1] as const) {
        if (i + step < 0 || i + step >= order.length) continue;
        const now = ids(run(moveSong(NO_FEEDBACK, order, order[i]!, step, 1, history.at(-1))));
        const expected = [...order];
        [expected[i], expected[i + step]] = [expected[i + step]!, expected[i]!];
        expect(now.slice(0, Math.max(i, i + step) + 1), `${i} ${step}`).toEqual(expected.slice(0, Math.max(i, i + step) + 1));
      }
    }
  });

  it('the latest move keeps its ranks only until the next listen; then the pair still holds, as an order', () => {
    const order = ids(base);
    const fb = moveSong(NO_FEEDBACK, order, order[4]!, -1, 1, history.at(-1));
    expect(fb.moves[0]!.after).toBe(history.at(-1));
    const pinned = ids(run(fb));
    expect(pinned.slice(3, 5)).toEqual([order[4], order[3]]);
    const later = [...history, order[0]!];
    const after = run(fb, later);
    const shown = ids(after);
    if (shown.includes(order[3]!)) expect(shown.indexOf(order[4]!)).toBeLessThan(shown.indexOf(order[3]!));
    // Without `after` (older data) a move never pins.
    const { after: _ignored, ...plain } = fb.moves[0]!;
    expect(ids(run({ ...fb, moves: [plain] }, later))).toEqual(shown);
  });

  it('a press that undoes the latest move takes it away', () => {
    const up = moveSong(NO_FEEDBACK, ['a', 'b', 'c'], 'c', -1, 1); // c over b
    expect(moveSong(up, ['a', 'c', 'b'], 'c', 1, 2)).toEqual(NO_FEEDBACK); // b over c again
    expect(moveSong(up, ['a', 'c', 'b'], 'b', -1, 2)).toEqual(NO_FEEDBACK); // the same, pressed on b
    expect(moveSong(up, ['a', 'c', 'b'], 'a', 1, 2).moves.length).toBe(2);
    // Nothing happens at the ends of the list.
    const order = ids(base);
    expect(moveSong(NO_FEEDBACK, order, order[0]!, -1, 1)).toBe(NO_FEEDBACK);
    expect(moveSong(NO_FEEDBACK, order, order[4]!, 1, 1)).toBe(NO_FEEDBACK);
  });

  it('the feedback influence stays below 20%, however much there is', () => {
    const order = ids(base);
    const many: Feedback = {
      removed: rec.links.map((l) => l.a).filter((id, i, all) => all.indexOf(id) === i && !order.includes(id)).slice(0, MAX_FEEDBACK),
      moves: Array.from({ length: MAX_FEEDBACK }, (_, i) => ({ id: order[1]!, from: 2, to: 1, at: i, other: order[0]! })),
    };
    const parts = feedbackParts(many, DEFAULT_SETTINGS.d, () => new Map([['pop', 1]]));
    expect(parts.share).toBeLessThan(FEEDBACK_CAP);
    expect(parts.share).toBeGreaterThan(0.15);
    expect(lossFactor(parts, order[0]!)).toBeGreaterThanOrEqual(1 - FEEDBACK_CAP);
    // The start of the moved-up songs gets s = f * sum(m) / raw <= f.
    const seedTotal = [...parts.seeds.values()].reduce((a, b) => a + b, 0);
    expect((parts.share * seedTotal) / parts.raw).toBeLessThan(FEEDBACK_CAP);
    // The taste profile moves by at most f: |profile' - profile| <= f * (|profile| + |D|) with |D| <= 1.
    const profile = new Map([['pop', 1]]);
    const nudged = nudgeProfile(profile, parts);
    expect(Math.abs((nudged.get('pop') ?? 0) - 1)).toBeLessThanOrEqual(2 * parts.share);
    const result = run(many);
    for (const r of result.recommendations) {
      expect(r.breakdown!.feedback?.penalty ?? 1).toBeGreaterThanOrEqual(1 - FEEDBACK_CAP);
    }
    expect(result.recommendations.length).toBe(5);
    expect(ids(result)).not.toEqual([]);
  });

});

describe('removing pushes the taste away from the removed tags', () => {
  it('listened [B] (x .8, y .6), D (y) removed: C (more y) counts less, A (x) more', () => {
    const before = small.recommend(NO_TASTE, ['B'], DEFAULT_SETTINGS);
    const after = small.recommend(NO_TASTE, ['B'], DEFAULT_SETTINGS, removeSong(NO_FEEDBACK, 'D'));
    const multiplier = (r: typeof before, id: string) => r.recommendations.find((x) => x.id === id)!.breakdown!.tasteMultiplier;
    expect(ids(after)).not.toContain('D');
    expect(multiplier(after, 'C')).toBeLessThan(multiplier(before, 'C'));
    expect(multiplier(after, 'A')).toBeGreaterThan(multiplier(before, 'A'));
    const c = after.recommendations.find((x) => x.id === 'C')!.breakdown!;
    expect(c.feedback!.tasteMultiplierBefore).toBeCloseTo(multiplier(before, 'C'), 12);
  });
});

describe('userOrder and the size limit', () => {
  it('applies moves oldest first, the latest wins', () => {
    const m = (id: string, other: string, at: number) => ({ id, from: 2, to: 1, at, other });
    expect(userOrder(['a', 'b', 'c'], [m('c', 'a', 1)])).toEqual(['c', 'a', 'b']);
    expect(userOrder(['a', 'b', 'c'], [m('c', 'a', 1), m('a', 'c', 2)])).toEqual(['a', 'c', 'b']);
    expect(userOrder(['a', 'b'], [m('x', 'a', 1)])).toEqual(['a', 'b']);
  });

  it('keeps the latest 200 of each list', () => {
    let fb = NO_FEEDBACK;
    for (let i = 0; i < MAX_FEEDBACK + 5; i++) fb = removeSong(fb, `s${i}`);
    expect(fb.removed.length).toBe(MAX_FEEDBACK);
    expect(fb.removed[0]).toBe('s5');
    expect(removeSong(fb, 's9')).toBe(fb);
  });
});
