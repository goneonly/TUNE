import { describe, expect, it } from 'vitest';
import { ME, type Origin, type Result, type TasteSong, type TreeNode } from '../src/core/types';
import { buildScene, drawnSize, neighbour, pathTo, type Scene } from '../src/ui/select';

const VIEW = { width: 904, height: 687 };

/** Builds a tree from "child: parent" pairs; strength halves with every step. */
function makeResult(parents: Record<string, string>, recs: string[], taste: string[] = [], origin: Origin = 'listen'): Result {
  const tree = new Map<string, TreeNode>([[ME, { id: ME, parent: null, depth: 0, strength: 1, weight: 0, tagOnlyLink: false, origin: null }]]);
  const add = (id: string): TreeNode => {
    const known = tree.get(id);
    if (known) return known;
    const parent = parents[id]!;
    const above = add(parent);
    const node = { id, parent, depth: above.depth + 1, strength: above.strength / 2, weight: 0.5, tagOnlyLink: false, origin: parent === ME ? origin : null };
    tree.set(id, node);
    return node;
  };
  Object.keys(parents).forEach(add);
  return {
    root: ME, tree, tasteWeight: 0.5,
    tasteSongs: taste.map((id): TasteSong => ({ id, score: 1, share: 1 / taste.length, reasons: { genres: ['jazz'], artist: null, era: null } })),
    recommendations: recs.map((id, i) => ({ id, rank: i + 1, score: 1 - i / 10, breakdown: null })),
  };
}

const ids = (scene: Scene) => scene.nodes.map((n) => n.id);
const find = (scene: Scene, id: string) => scene.nodes.find((n) => n.id === id)!;

describe('songs in the graph', () => {
  it('shows me and every song inside the view, whatever their number and depth', () => {
    const wide = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`w${i}`, i < 9 ? ME : `w${Math.floor(i / 5)}`]));
    const chain = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`c${i + 1}`, i ? `c${i}` : ME]));
    const scene = buildScene(makeResult({ ...wide, ...chain }, ['w99', 'c12']), [], VIEW);
    expect(scene.nodes).toHaveLength(113);
    expect(scene).toMatchObject(VIEW);
    for (const { x, y } of scene.nodes) expect(x > 0 && x < VIEW.width && y > 0 && y < VIEW.height).toBe(true);
    expect(scene.nodes[0]).toMatchObject({ id: ME, role: 'me', parent: null });
    expect(find(scene, 'c12')).toMatchObject({ role: 'rec', rank: 2, depth: 12, parent: 'c11' });
  });

  it('marks the paths to the recommendations and no other song', () => {
    const scene = buildScene(makeResult({ a: ME, b: 'a', c: 'b', after: 'c', weak: ME }, ['c']), [], VIEW);
    expect(scene.nodes.filter((n) => n.onPath).map((n) => n.id)).toEqual([ME, 'a', 'b', 'c']);
  });

  it('lets a song be several things at once', () => {
    const scene = buildScene(makeResult({ a: ME, b: ME, c: ME, d: ME }, ['a'], ['a', 'b', 'c']), ['b', 'd'], VIEW);
    expect(find(scene, 'a')).toMatchObject({ role: 'rec', taste: true, heard: false });
    expect(find(scene, 'b')).toMatchObject({ role: 'song', taste: true, heard: true, latest: false });
    expect(find(scene, 'c')).toMatchObject({ taste: true, heard: false });
    expect(find(scene, 'd')).toMatchObject({ taste: false, heard: true, latest: true });
  });

  it('gives every kind of song a size of its own, and room for the taste outline', () => {
    const plain = { taste: false, heard: false, latest: false, closeness: 0 };
    const size = (of: Partial<typeof plain>, look: 'rec' | 'song' = 'song') => drawnSize({ ...plain, ...of }, look, VIEW);
    const width = (of: Partial<typeof plain>, look: 'rec' | 'song' = 'song') => size(of, look).width;
    // Every song is a circle, larger the closer it is to the taste.
    for (const of of [{}, { heard: true }, { latest: true, heard: true }, { closeness: 1 }]) expect(size(of).width).toBe(size(of).height);
    expect(width({})).toBeLessThan(width({ closeness: 0.5 }));
    expect(width({ closeness: 0.5 })).toBeLessThan(width({ closeness: 1 }));
    // Marks stay visible on far songs.
    expect(width({})).toBeLessThan(width({ heard: true }));
    expect(width({ heard: true })).toBeLessThan(width({ heard: true, latest: true }));
    expect(width({ heard: true, closeness: 1 })).toBe(width({ closeness: 1 }));
    expect(width({ heard: true, latest: true, closeness: 1 })).toBeLessThan(width({}, 'rec'));
    expect(width({}, 'rec')).toBeLessThan(width({ closeness: 1 }, 'rec'));
    expect(width({ taste: true }, 'rec')).toBeGreaterThan(width({}, 'rec'));
  });

  it('shows me alone when there is nothing else', () => {
    expect(ids(buildScene(makeResult({}, []), [], VIEW))).toEqual([ME]);
  });
});

describe('arrow keys', () => {
  const parents = { a: ME, b: ME, c: ME, a1: 'a', a2: 'a', b1: 'b', b2: 'b', b11: 'b1' };
  const tree = buildScene(makeResult(parents, ['b2']), [], VIEW);

  it('reach every song', () => {
    const seen = new Set<string>();
    const todo = [ME as string];
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
      if (seen.has(id)) continue;
      seen.add(id);
      for (const d of ['up', 'down', 'left', 'right'] as const) todo.push(neighbour(tree, id, d) ?? id);
    }
    expect(seen.size).toBe(tree.nodes.length);
  });

  it('lead to the parent, towards a recommendation, and through the siblings first', () => {
    expect(neighbour(tree, 'b11', 'up')).toBe('b1');
    expect(neighbour(tree, 'b11', 'first')).toBe(ME);
    expect(neighbour(tree, ME, 'up')).toBeNull();
    expect(neighbour(tree, ME, 'down')).toBe('b');
    expect(neighbour(tree, 'b', 'down')).toBe('b2');
    const row = ids(tree).filter((id) => find(tree, id).depth === 2);
    expect(row.map((id) => id[0]).join('')).toMatch(/^(aabb|bbaa)$/);
    expect(neighbour(tree, row[0]!, 'right')).toBe(row[1]);
    expect(neighbour(tree, row[2]!, 'left')).toBe(row[1]);
    expect(neighbour(tree, row[3]!, 'right')).toBeNull();
  });

  it('paths start with me', () => {
    expect(pathTo(makeResult(parents, []).tree, 'b11')).toEqual([ME, 'b', 'b1', 'b11']);
  });
});
