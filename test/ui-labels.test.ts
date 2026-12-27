// @vitest-environment jsdom
/** Names of the recommendations where there is little room (labels.ts). */
import { describe, expect, it } from 'vitest';
import { arrangeLabels, labelText, type Spot } from '../src/ui/labels';
import type { SceneNode } from '../src/ui/select';

const node = (id: string, role: 'rec' | 'song', x: number, y: number): SceneNode => ({
  id, x, y, role, parent: null, rank: role === 'rec' ? 1 : null, latest: false, heard: false, taste: false, depth: 1, dashed: false,
  origin: null, weight: 0.5, closeness: 0.5, room: 1, onPath: false,
});
const brief = { id: 'r', title: '아주 길고 긴 노래 제목입니다 정말로', artist: '가수' };
const rec = (x: number, y: number): Spot => {
  const n = node('r', 'rec', x, y);
  return { node: n, x, y, width: 30, height: 30, label: labelText(n, brief, 168), shorter: [104, 72].map((w) => labelText(n, brief, w)) };
};
const dot = (id: string, x: number, y: number): Spot => ({ node: node(id, 'song', x, y), x, y, width: 17, height: 17 });
const VIEW = { width: 600, height: 400 };

describe('the name of a recommendation', () => {
  it('is whole where there is room', () => {
    const spot = rec(300, 200);
    const whole = spot.label;
    expect(arrangeLabels([spot], VIEW).has('r')).toBe(true);
    expect(spot.label).toBe(whole);
  });

  it('is there also among small grey songs on all sides, and those keep their real size for the names after it', () => {
    const ring = Array.from({ length: 10 }, (_, i) => dot(`d${i}`, 300 + 42 * Math.cos((i * Math.PI) / 5), 200 + 42 * Math.sin((i * Math.PI) / 5)));
    const spots = [rec(300, 200), ...ring];
    expect(arrangeLabels(spots, VIEW).has('r')).toBe(true);
    expect(spots.slice(1).every((s) => s.width === 17 && s.height === 17)).toBe(true);
  });

  it('is cut where only a shorter one fits', () => {
    const wall = (id: string, x: number): Spot => ({ node: { ...node(id, 'song', x, 200), role: 'me' }, x, y: 200, width: 20, height: 400 });
    const spot = rec(300, 200);
    const whole = spot.label!;
    expect(arrangeLabels([spot, wall('w1', 230), wall('w2', 370)], VIEW).has('r')).toBe(true);
    expect(spot.label!.width).toBeLessThan(whole.width);
  });
});
