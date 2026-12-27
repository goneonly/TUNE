/** Everything that stays between visits, in this browser only (onboarding docs chapter 6, live catalog docs 7.5). */
import { ID_PATTERN } from '../api/types';
import { DEFAULT_SETTINGS, GENRES, MAX_FEEDBACK, MAX_HISTORY, SETTING_RANGES, type Feedback, type Move, type Settings } from '../core/types';
import artistIds from '../data/artist-ids.json';
import { cleanLink, type Link } from './listens';
import { POOL_KEY } from './pool-store';
import { cleanProfile, isRecord, type Profile } from './profile';
import { RECAP_KEY } from './recap-store';

export const STORAGE_KEY = 'tune:v3';
/** The same v3 data, saved while the app was still called Music Rec. */
export const RENAMED_KEY = 'music-rec-graph:v3';
/** Before the catalog came from the server: artists were kept by name, songs were the 149 sample ids. */
export const V2_KEY = 'music-rec-graph:v2';
/** Before there were profiles: { version: 1, history, settings }. */
export const OLD_KEY = 'music-rec-graph:v1';
/** Every key that this version still reads, so that another tab changing one of them is noticed. */
export const LEGACY_KEYS: readonly string[] = [RENAMED_KEY, V2_KEY, OLD_KEY];
const VERSION = 3;

/** feedback: the adjustments of the recommendations (live catalog docs 14); left out, it is saved empty. */
/** link: the connected platform and its imported listens (docs/impl/D-platform-connect.md); left out when there is none. */
export interface Saved { profile: Profile | null; history: string[]; settings: Settings; feedback?: Feedback; link?: Link | null }
/**
 * ok = read, or nothing there yet; imported = listens from before there were profiles;
 * damaged = something was stored but the history could not be read; no-profile = only the profile could not be read;
 * blocked = the browser refuses storage.
 */
export type LoadStatus = 'ok' | 'imported' | 'damaged' | 'no-profile' | 'blocked';
/** migrated: the data came from an older version, so it should be saved again in the new one. */
export type Loaded = Saved & { feedback: Feedback; link?: Link; status: LoadStatus; migrated: boolean };
type StorageSource = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Adds one listen. Pressing the song that is already the latest changes nothing. */
export function appendListen(history: readonly string[], id: string): string[] {
  return history.at(-1) === id ? [...history] : [...history, id].slice(-MAX_HISTORY);
}

export function cleanSettings(value: unknown): Settings {
  const input = isRecord(value) ? value : {};
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const { min, max, step } = SETTING_RANGES[key];
    const v = input[key];
    if (typeof v !== 'number' || !(v >= min && v <= max)) continue;
    // Snap to the slider's grid so the number shown is the number used.
    settings[key] = Math.min(max, Number((min + Math.round((v - min) / step) * step).toFixed(4)));
  }
  return settings;
}

/** The ids that look like a song id, without a repeat of the one before, and at most the latest 100. */
function cleanIds(history: readonly unknown[]): string[] {
  return history
    .filter((id): id is string => typeof id === 'string' && ID_PATTERN.test(id))
    .filter((id, i, kept) => id !== kept[i - 1])
    .slice(-MAX_HISTORY);
}

/**
 * Reads stored adjustments. Data from before there were any has none: that is an empty feedback, not damage.
 * Ids must look like song ids; a removed song is kept once; each list keeps its latest 200.
 */
export function cleanFeedback(value: unknown): Feedback {
  const input = isRecord(value) ? value : {};
  const isId = (id: unknown): id is string => typeof id === 'string' && ID_PATTERN.test(id);
  const removed = (Array.isArray(input.removed) ? input.removed : []).filter(isId)
    .filter((id, i, all) => all.indexOf(id) === i).slice(-MAX_FEEDBACK);
  const rank = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5;
  const moves = (Array.isArray(input.moves) ? input.moves : [])
    .filter((m): m is Move => isRecord(m) && isId(m.id) && isId(m.other) && m.id !== m.other && rank(m.from) && rank(m.to)
      && Math.abs(m.from - (m.to as number)) === 1 && typeof m.at === 'number' && Number.isFinite(m.at))
    .map(({ id, from, to, at, other, after, list }) => ({
      id, from, to, at, other, ...(after === null || isId(after) ? { after } : {}), ...(GENRES.some((g) => g.id === list) ? { list } : {}),
    }))
    .slice(-MAX_FEEDBACK);
  return { removed, moves };
}

/** v2 kept artists by name: the names that the sample knew become ids, the others are left out. */
function fromV2(profile: unknown, ids: Readonly<Record<string, string>>): unknown {
  if (!isRecord(profile) || !isRecord(profile.artists)) return profile;
  const artists: Record<string, unknown> = {};
  const artistNames: Record<string, string> = {};
  for (const [name, strength] of Object.entries(profile.artists)) {
    const id = Object.hasOwn(ids, name) ? ids[name] : undefined;
    if (id === undefined) continue;
    artists[id] = strength;
    artistNames[id] = name;
  }
  return { ...profile, artists, artistNames };
}

/**
 * Reads the newest data there is: v3 (under the new name, else the old one), else v2 (artist names become ids through `ids`), else v1 (listens and settings only).
 * Only the shape of the ids is checked: any song of the catalog may be in the history.
 */
export function load(source: StorageSource, ids: Readonly<Record<string, string>> = artistIds): Loaded {
  const fresh = { profile: null, history: [], settings: { ...DEFAULT_SETTINGS }, feedback: { removed: [], moves: [] }, migrated: false };
  let texts: (string | null)[];
  try {
    texts = [STORAGE_KEY, RENAMED_KEY, V2_KEY, OLD_KEY].map((key) => source().getItem(key));
  } catch {
    return { ...fresh, status: 'blocked' };
  }
  const found = texts.findIndex((text) => text !== null);
  if (found < 0) return { ...fresh, status: 'ok' };
  // 0 = v3, 1 = v3 under the old name, 2 = v2, 3 = v1
  const version = ([3, 3, 2, 1] as const)[found]!;
  let data: unknown;
  try {
    data = JSON.parse(texts[found]!);
  } catch {
    return { ...fresh, status: 'damaged' };
  }
  if (!isRecord(data) || data.version !== version) return { ...fresh, status: 'damaged' };
  const isOld = version === 1;
  const profile = isOld ? null : cleanProfile(version === 2 ? fromV2(data.profile, ids) : data.profile);
  const settings = cleanSettings(data.settings);
  const stored = Array.isArray(data.history) ? data.history : null;
  const history = cleanIds(stored ?? []);
  // Something was saved, but none of it could be used: say so instead of silently starting over.
  const lost = stored === null || (stored.length > 0 && !history.length);
  const status = lost ? 'damaged' : isOld ? (history.length ? 'imported' : 'ok') : profile ? 'ok' : 'no-profile';
  // Only version 3 can have adjustments.
  const feedback = cleanFeedback(version === 3 ? data.feedback : null);
  // A link that cannot be read is no damage: the rest still loads, as if nothing was connected.
  const link = version === 3 ? cleanLink(data.link) : null;
  return { profile, history, settings, feedback, ...(link ? { link } : {}), status, migrated: found > 0 && status !== 'damaged' };
}

/** Returns false when the browser refused to save. From here on the older entries are no longer needed. */
export function save(source: StorageSource, { profile, history, settings, feedback = { removed: [], moves: [] }, link = null }: Saved): boolean {
  try {
    const text = JSON.stringify({ version: VERSION, profile, history, settings, feedback, ...(link ? { link } : {}) });
    try {
      source().setItem(STORAGE_KEY, text);
    } catch {
      // Full: the stored pool only saves a question to the server, this is what the person made.
      source().removeItem(POOL_KEY);
      source().setItem(STORAGE_KEY, text);
    }
    for (const key of LEGACY_KEYS) source().removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** Removes everything. Returns false when the browser refused. */
export function erase(source: StorageSource): boolean {
  try {
    for (const key of [STORAGE_KEY, ...LEGACY_KEYS, RECAP_KEY, POOL_KEY]) source().removeItem(key);
    return true;
  } catch {
    return false;
  }
}
