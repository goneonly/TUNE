/**
 * The connection to a music platform and the listens imported from it (docs/impl/D-platform-connect.md).
 * Kept in tune:v3 as `link`, in this browser only. The user name goes to this computer's server, which uses it
 * for the one request to the platform and keeps nothing.
 */
import { ID_PATTERN, MAX_USER_LENGTH, USER_PATTERN } from '../api/types';
import type { ImportResponse, ImportedListen, LinkPlatform } from '../api/types';
import { MAX_HISTORY } from '../core/types';
import { isRecord } from './profile';

export interface Link {
  platform: LinkPlatform;
  /** As it was entered (NFC, trimmed). */
  user: string;
  /** Oldest first, at most 100; the same song twice in a row only once. */
  listens: ImportedListen[];
  /** When the listens were imported (ms); null after 기록 지우기 emptied them. */
  importedAt: number | null;
  found: number;
  missed: number;
  scanned: number;
  degraded: boolean;
}

/** The name as it is sent, or null when it cannot be one. */
export function cleanUser(text: string): string | null {
  const user = text.normalize('NFC').trim();
  return USER_PATTERN.test(user) ? user : null;
}

/** What is wrong with a typed name, or null. */
export function userProblem(text: string): string | null {
  const user = text.normalize('NFC').trim();
  if (!user) return '사용자 이름을 입력해 주세요.';
  if ([...user].length > MAX_USER_LENGTH) return `사용자 이름은 ${MAX_USER_LENGTH}자까지예요.`;
  return USER_PATTERN.test(user) ? null : '사용자 이름에 쓸 수 없는 글자가 있어요.';
}

const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : 0);

/** Song-id listens with a time, sorted by time, without a repeat in a row, the latest 100. */
export function cleanListens(value: unknown): ImportedListen[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((l): l is ImportedListen => isRecord(l) && typeof l.id === 'string' && ID_PATTERN.test(l.id)
      && typeof l.at === 'number' && Number.isFinite(l.at) && l.at > 0)
    .map(({ id, at }) => ({ id, at }))
    .sort((a, b) => a.at - b.at)
    .filter((l, i, all) => l.id !== all[i - 1]?.id)
    .slice(-MAX_HISTORY);
}

/** A stored link, or null when there is none or it cannot be read (that is no damage: the rest still loads). */
export function cleanLink(value: unknown): Link | null {
  if (!isRecord(value) || value.platform !== 'listenbrainz' || typeof value.user !== 'string') return null;
  const user = cleanUser(value.user);
  if (user === null) return null;
  const importedAt = typeof value.importedAt === 'number' && Number.isFinite(value.importedAt) && value.importedAt > 0 ? value.importedAt : null;
  const listens = importedAt === null ? [] : cleanListens(value.listens);
  return {
    platform: 'listenbrainz', user, listens, importedAt,
    found: count(value.found), missed: count(value.missed), scanned: count(value.scanned), degraded: value.degraded === true,
  };
}

/** The link after an import: the new listens replace the earlier ones. */
export function linkFrom(user: string, response: ImportResponse, now: number): Link {
  return {
    platform: 'listenbrainz', user, listens: cleanListens(response.listens), importedAt: now,
    found: response.found, missed: response.missed, scanned: response.scanned, degraded: response.degraded,
  };
}

/** The same connection without imported listens (기록 지우기). */
export const emptied = (link: Link): Link => ({ ...link, listens: [], importedAt: null, found: 0, missed: 0, scanned: 0, degraded: false });

/**
 * Every listen that counts, oldest first: the imported ones, then the ones pressed in this app (they count as newer:
 * they have no time, and they are what the user wants now). The same song twice in a row once; the latest 100.
 */
export function listensOf(direct: readonly string[], link: Link | null | undefined): string[] {
  const imported = link?.listens.map((listen) => listen.id) ?? [];
  return [...imported, ...direct].filter((id, i, all) => id !== all[i - 1]).slice(-MAX_HISTORY);
}
