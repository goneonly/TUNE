/**
 * The recaps a connected platform gave (docs/impl/v2/2-platform-recap.md): only the Top 10 lists and a few numbers, in this browser,
 * apart from tune:v3. They go when the platform is disconnected or replaced, the listens are cleared or the profile is deleted.
 */
import { readPlatformRecap } from '../api/client';
import type { LinkPlatform, PlatformRecap, RecapPeriod } from '../api/types';
import { RECAP_PERIODS } from '../api/types';
import { isRecord } from './profile';

export const RECAP_KEY = 'tune:recap';
/** Shown without asking the platform again for this long; its statistics change about once a day. */
export const RECAP_FRESH_MS = 6 * 3_600_000;
/** Older ones are dropped. */
export const RECAP_KEEP_MS = 30 * 86_400_000;

type Source = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface StoredRecap { at: number; recap: PlatformRecap }
export type StoredRecaps = Partial<Record<RecapPeriod, StoredRecap>>;
export interface Account { platform: LinkPlatform; user: string }

/** The stored recaps of this account; those of another account, too old ones and unreadable ones do not count. */
export function readRecaps(source: Source, account: Account, now = Date.now()): StoredRecaps {
  let data: unknown;
  try { data = JSON.parse(source().getItem(RECAP_KEY) ?? 'null'); } catch { return {}; }
  if (!isRecord(data) || data.version !== 1 || data.platform !== account.platform || data.user !== account.user || !isRecord(data.periods)) return {};
  const found: StoredRecaps = {};
  for (const period of RECAP_PERIODS) {
    const entry = data.periods[period];
    if (!isRecord(entry) || typeof entry.at !== 'number' || !(entry.at <= now && now - entry.at < RECAP_KEEP_MS)) continue;
    const recap = readPlatformRecap(entry.recap);
    if (recap && recap.period === period) found[period] = { at: entry.at, recap };
  }
  return found;
}

/** A refused write is no problem: the recap is asked for again next time. */
export function writeRecap(source: Source, account: Account, entry: StoredRecap): void {
  const periods = { ...readRecaps(source, account, entry.at), [entry.recap.period]: entry };
  try { source().setItem(RECAP_KEY, JSON.stringify({ version: 1, ...account, periods })); } catch { /* full or refused */ }
}

export function clearRecaps(source: Source): void {
  try { source().removeItem(RECAP_KEY); } catch { /* refused: nothing could be stored either */ }
}

/** Fresh enough to be shown without asking again: young, and from the same month or year (UTC, like the periods) as now. */
export function isFresh({ at, recap }: StoredRecap, now = Date.now()): boolean {
  if (now - at >= RECAP_FRESH_MS) return false;
  const length = recap.period === 'month' ? 7 : recap.period === 'year' ? 4 : 0;
  return new Date(at).toISOString().slice(0, length) === new Date(now).toISOString().slice(0, length);
}
