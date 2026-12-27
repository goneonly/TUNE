/**
 * The listens pressed in this app as single things (design doc 23): two listens to the same song are two objects, so that one of them
 * can be taken back whatever happened since. Everything else (storage, server, calculation) sees only the ids of idsOf().
 */
import { MAX_HISTORY } from '../core/types';

/** wasRemoved: the song had been taken out of the recommendations; this listen undid that. */
export interface Listen { readonly id: string; readonly wasRemoved: boolean }

/** settled: a pool has answered for them. waiting: pressed since. Settled ones never stand behind waiting ones. */
export interface Listens { readonly settled: readonly Listen[]; readonly waiting: readonly Listen[] }

export const listenTo = (id: string, wasRemoved = false): Listen => ({ id, wasRemoved });

/** The same song twice in a row counts once. */
const once = (list: readonly Listen[]) => list.filter((listen, i) => listen.id !== list[i - 1]?.id);

/** What counts and is saved: at most the latest 100. Older ones stay in the list meanwhile, so that taking one back brings them back. */
export const idsOf = (list: readonly Listen[]): string[] => once(list).slice(-MAX_HISTORY).map(({ id }) => id);

/** Splits a list at the first listen that waits; those after it wait too, because their order must stay. */
export function arrange(list: readonly Listen[], waits: (listen: Listen) => boolean): Listens {
  const all = once(list);
  const at = all.findIndex(waits);
  return at < 0 ? { settled: all, waiting: [] } : { settled: all.slice(0, at), waiting: all.slice(at) };
}

const allOf = ({ settled, waiting }: Listens) => [...settled, ...waiting];

/** Without this one listen (되돌리기 after a press). */
export const without = (now: Listens, listen: Listen): Listens =>
  arrange(allOf(now).filter((other) => other !== listen), (other) => now.waiting.includes(other));

/** Without every listen to a song (기록에서 빼기). Listens that had already dropped out of the latest 100 do not come back for it. */
export const withoutSong = (now: Listens, id: string): Listens =>
  arrange(once(allOf(now)).slice(-MAX_HISTORY).filter((other) => other.id !== id), (other) => now.waiting.includes(other));

/**
 * Takes a removal back: `before` and `after` are the listens around it. What went comes back to its place,
 * what was pressed since stays behind it, and what was dropped since for another reason stays away.
 */
export function putBack(now: Listens, before: Listens, after: Listens): Listens {
  const [present, old, left] = [now, before, after].map((each) => new Set(allOf(each))) as [Set<Listen>, Set<Listen>, Set<Listen>];
  const list = [...[...old].filter((l) => present.has(l) || !left.has(l)), ...[...present].filter((l) => !old.has(l))];
  return arrange(list, (l) => now.waiting.includes(l) || (!present.has(l) && before.waiting.includes(l)));
}

/** Takes over the listens another tab saved. Those that are still among them stay the same things; the longest common order decides which. */
export function adopt(now: Listens, saved: readonly string[]): Listens {
  const mine = allOf(now);
  const own = idsOf(mine);
  if (own.length === saved.length && own.every((id, i) => id === saved[i])) return now;
  const [m, n] = [mine.length, saved.length];
  const length = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      length[i]![j] = mine[i]!.id === saved[j] ? length[i + 1]![j + 1]! + 1 : Math.max(length[i + 1]![j]!, length[i]![j + 1]!);
    }
  }
  const list: Listen[] = [];
  let i = 0;
  // Of two equal ones the earlier is taken: an earlier listen to a song is not mistaken for the one that waits.
  for (let j = 0; j < n; j++) {
    while (i < m && mine[i]!.id !== saved[j] && length[i + 1]![j]! === length[i]![j]!) i++;
    if (i < m && mine[i]!.id === saved[j]) list.push(mine[i++]!);
    else list.push(listenTo(saved[j]!));
  }
  return arrange(list, (l) => now.waiting.includes(l));
}
