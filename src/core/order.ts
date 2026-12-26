// Tie rule, docs 5.8: compare in units of 1e-12, then the smaller id wins.

const units = (x: number) => Math.round(x * 1e12);

/** True when a clearly beats b, i.e. the difference survives rounding. */
export const beats = (a: number, b: number) => units(a) > units(b);

/** Sort order: larger value first, then smaller id. */
export function byValueThenId(aValue: number, aId: string, bValue: number, bId: string): number {
  const diff = units(bValue) - units(aValue);
  if (diff !== 0) return diff;
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}
