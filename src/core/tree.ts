// The strongest-path tree around ME, docs 5.5 and onboarding docs chapter 4, step 8.
import { strongestPaths } from './paths.ts';
import type { Step } from './paths.ts';
import { ME } from './types.ts';
import type { Origin, TreeNode } from './types.ts';

/** A direct step from ME to a song. */
export interface Start { value: number; origin: Origin }

export function growTree(
  ids: readonly string[],
  starts: ReadonlyMap<number, Start>,
  steps: readonly (readonly Step[])[],
  lineBetween: (parent: number, child: number) => Pick<TreeNode, 'weight' | 'tagOnlyLink'>,
): Map<string, TreeNode> {
  const tree = new Map<string, TreeNode>([
    [ME, { id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null }],
  ]);
  const widest = Math.max(...[...starts.values()].map((s) => s.value));
  const values = new Map([...starts].map(([b, { value }]) => [b, value]));
  for (const [b, { parent, strength, depth }] of strongestPaths(ids.length, values, (a) => steps[a]!)) {
    const id = ids[b]!;
    if (parent === null) {
      const { value, origin } = starts.get(b)!;
      tree.set(id, { id, parent: ME, strength, depth, weight: value / widest, tagOnlyLink: false, origin });
    } else {
      tree.set(id, { id, parent: ids[parent]!, strength, depth, ...lineBetween(parent, b), origin: null });
    }
  }
  return tree;
}
