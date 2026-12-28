// The numbers of the comparison (ml/eval/metrics.ts), with examples done by hand.
import { describe, expect, it } from 'vitest';
import { bootstrap, ceiling, likeness, median, ndcg, recall } from '../ml/eval/metrics.ts';

const five = ['a', 'b', 'c', 'd', 'e'];

describe('recall and NDCG at 5', () => {
  it('counts two hits of eight targets', () => {
    const targets = new Set(['a', 'c', 't1', 't2', 't3', 't4', 't5', 't6']);
    expect(recall(five, targets)).toBe(2 / 8);
    // Hits at ranks 1 and 3: 1 + 1/2 = 1.5. Best: 1 + 0.6309 + 0.5 + 0.4307 + 0.3869 = 2.9485.
    expect(ndcg(five, targets)).toBeCloseTo(1.5 / 2.948459, 6);
  });

  it('takes min(5, targets) for the best order', () => {
    // One target at rank 2: (1 / log2 3) / 1.
    expect(ndcg(five, new Set(['b']))).toBeCloseTo(0.63093, 5);
    expect(ndcg(five, new Set(['a', 'b']))).toBeCloseTo(1, 12);
    expect(ndcg(five, new Set(five))).toBeCloseTo(1, 12);
  });

  it('knows only the first five, and is 0 without hits or targets', () => {
    expect(recall([...five, 'x'], new Set(['x']))).toBe(0);
    expect(ndcg([...five, 'x'], new Set(['x']))).toBe(0);
    expect(ndcg([], new Set(['a']))).toBe(0);
    expect(ndcg(five, new Set())).toBe(0);
  });
});

describe('the other numbers', () => {
  it('ceiling: targets that are in the pool', () => {
    expect(ceiling(['a', 'b', 'q'], new Set(['a', 'q', 'x', 'y']))).toBe(0.5);
  });

  it('likeness: the average cosine of all pairs', () => {
    const vectors = new Map([['a', new Map([['pop', 1]])], ['b', new Map([['pop', 2]])], ['c', new Map([['jazz', 1]])]]);
    expect(likeness(['a', 'b', 'c'], vectors)).toBeCloseTo(1 / 3, 12); // 1, 0, 0
    expect(likeness(['a'], vectors)).toBe(0);
  });

  it('median', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('paired bootstrap', () => {
  it('has no width when everybody gains the same, and is repeatable', () => {
    expect(bootstrap([0.5, 0.5, 0.5])).toEqual({ mean: 0.5, low: 0.5, high: 0.5 });
    const values = Array.from({ length: 200 }, (_, i) => (i % 2 ? 1 : -1));
    const first = bootstrap(values);
    expect(bootstrap(values)).toEqual(first);
    // Standard error 1 / sqrt(200) = 0.0707, so about -0.139 .. 0.139.
    expect(first.mean).toBe(0);
    expect(first.low).toBeGreaterThan(-0.17);
    expect(first.low).toBeLessThan(-0.11);
    expect(first.high).toBeGreaterThan(0.11);
    expect(first.high).toBeLessThan(0.17);
  });
});
