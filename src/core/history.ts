import { MAX_HISTORY } from './types.ts';

/**
 * The listens that count (docs 5.2, 5.8, 6.7): unknown ids are dropped, the same song
 * several times in a row is one listen, and only the latest 100 remain.
 */
export function cleanHistory(history: readonly string[], known: { has(id: string): boolean }): string[] {
  return history
    .filter((id) => known.has(id))
    .filter((id, i, kept) => id !== kept[i - 1])
    .slice(-MAX_HISTORY);
}
