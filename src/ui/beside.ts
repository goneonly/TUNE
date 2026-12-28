/** Where related artists go when an artist of the sign-up screen is chosen (design doc chapter 29). Only the order; nothing here draws. */
import type { ArtistBrief } from '../api/types';

/** So many related artists stand near a chosen one. */
export const BESIDE = 4;

/**
 * Puts related artists beside `id`: first in its row, nearest first, then in the row below. The artist itself, everything above
 * its row and the chosen artists of its row keep their places, so that a second press meets the same artist;
 * the others make room downwards. Always new ones come, also when the neighbours were related already:
 * otherwise a press would seem to do nothing. Artists that are above or in the row are not brought again.
 */
export function placeBeside(order: readonly ArtistBrief[], id: string, related: readonly ArtistBrief[], isChosen: (id: string) => boolean, columns: number): ArtistBrief[] {
  const at = order.findIndex((a) => a.id === id);
  if (at < 0) return [...order];
  const start = at - (at % columns);
  const end = Math.min(start + columns, order.length);
  const settled = new Set(order.slice(0, end).map((a) => a.id));
  const added = related.filter((a) => a.id !== id && !settled.has(a.id) && !isChosen(a.id)).slice(0, BESIDE);
  if (!added.length) return [...order];
  const addedIds = new Set(added.map((a) => a.id));
  const rest = order.filter((a) => !addedIds.has(a.id));

  // The last row stands in the middle: as many on the left as on the right leave the artist where it is.
  if (rest.length === end) {
    const side = Math.min(added.length >> 1, (columns - (end - start)) >> 1);
    if (side > 0) {
      const right = added.slice(0, side * 2).filter((_, i) => i % 2 === 0);
      const left = added.slice(0, side * 2).filter((_, i) => i % 2 === 1).reverse();
      return [...rest.slice(0, at), ...left, rest[at]!, ...right, ...rest.slice(at + 1)];
    }
  }

  const slots = new Map<number, ArtistBrief>();
  for (let row = 0; slots.size < added.length; row++) {
    const middle = at + row * columns;
    const free = Array.from({ length: columns }, (_, i) => start + row * columns + i)
      .filter((i) => i !== at && !(i < end && isChosen(rest[i]!.id)))
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || b - a);
    for (const i of free) if (slots.size < added.length) slots.set(i, added[slots.size]!);
  }
  const waiting = [...rest.slice(start, end).filter((_, i) => slots.has(start + i)), ...rest.slice(end)];
  const out: ArtistBrief[] = [];
  const total = rest.length + added.length;
  while (out.length < total) {
    const i = out.length;
    const next = slots.get(i) ?? (i < end ? rest[i]! : waiting.shift());
    if (next) {
      out.push(next);
      slots.delete(i);
    } else {
      // Nobody is left to stand between: the last ones close up.
      out.push(...slots.values());
      break;
    }
  }
  return out;
}
