// Strongest paths by Dijkstra, docs 5.5 and 5.6.

export interface Step { to: number; value: number }

/** parent = null: the path starts at this song, i.e. it hangs directly below ME. */
export interface Path { parent: number | null; strength: number; depth: number }

/**
 * best(b) = max(starts(b), max over a of best(a) * value(a -> b)). starts(b) is the direct step from ME to b.
 * All values are at most 1, so a finished song can never be improved later,
 * and every parent is finished before its child: the result has no cycles.
 */
export function strongestPaths(size: number, starts: ReadonlyMap<number, number>, stepsFrom: (a: number) => readonly Step[]): Map<number, Path> {
  const open = new Map<number, Path>([...starts].map(([b, strength]) => [b, { parent: null, strength, depth: 1 }]));
  const done = new Map<number, Path>();

  while (open.size > 0 && done.size < size) {
    let a = -1;
    let path: Path | undefined;
    for (const [i, candidate] of open) {
      if (!path || candidate.strength > path.strength || (candidate.strength === path.strength && i < a)) {
        a = i;
        path = candidate;
      }
    }
    open.delete(a);
    done.set(a, path!);

    for (const { to, value } of stepsFrom(a)) {
      if (done.has(to)) continue;
      const strength = path!.strength * value;
      if (strength > (open.get(to)?.strength ?? 0)) open.set(to, { parent: a, strength, depth: path!.depth + 1 });
    }
  }
  return done;
}
