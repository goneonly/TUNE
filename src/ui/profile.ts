/** The sign-up answers: what counts as valid, and how they are put into words. */
import { ID_PATTERN } from '../api/types';
import { cleanSmall } from '../core/small-genres';
import { ERAS, GENRES, MAX_ARTISTS, type ArtistId, type EraId, type GenreId, type Strength, type Taste, type TasteSong } from '../core/types';
import { cleanPlatform, type PlatformId } from './platform';
import { asObject, letters } from './text';

export interface Profile extends Taste {
  name: string;
  birthYear: number | null;
  /** Display names of the chosen artists; every key of `artists` has one. They stay in the browser. */
  artistNames: Record<ArtistId, string>;
  /** Where a song opens when its card is pressed (platform-menu.ts). It stays in the browser: tasteOf leaves it out. */
  platform: PlatformId;
}

/** What may be sent to the server: the taste, and nothing else from the profile (no name, no year of birth, no artist names). */
export const tasteOf = ({ genres, artists, eras, small }: Taste): Taste => (
  { genres: { ...genres }, artists: { ...artists }, eras: [...eras], ...(small?.length ? { small: [...small] } : {}) });

export const MAX_NAME = 20;
export const FIRST_BIRTH_YEAR = 1900;

/** Without outer spaces, repeated spaces and invisible control characters. */
export const cleanName = (text: string) => text.normalize('NFC').replace(/(?!\u200d)[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();

/** What is wrong with a name, or null when it is fine. */
export function nameProblem(text: string): string | null {
  const name = cleanName(text);
  const { length } = letters(name);
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name)) return '이름을 입력해 주세요.';
  return length > MAX_NAME ? `이름은 ${MAX_NAME}자까지 쓸 수 있어요. 지금 ${length}자예요.` : null;
}

/** null = left empty, undefined = not a possible year. */
export function readBirthYear(text: string, thisYear = new Date().getFullYear()): number | null | undefined {
  const digits = text.normalize('NFKC').trim();
  if (!digits) return null;
  const year = /^\d{4}$/.test(digits) ? Number(digits) : NaN;
  return year >= FIRST_BIRTH_YEAR && year <= thisYear ? year : undefined;
}

/** One more press: 좋아요, 정말 좋아요, off. */
export const nextStrength = (now: Strength | undefined): Strength | undefined => (now === undefined ? 1 : now === 1 ? 2 : undefined);

/** A copy of `choices` with `key` set, or removed when the strength is undefined. New choices go to the end. */
export function choose<K extends string>(choices: Partial<Record<K, Strength>>, key: K, strength: Strength | undefined): Partial<Record<K, Strength>> {
  const next = { ...choices };
  if (strength === undefined) delete next[key];
  else next[key] = strength;
  return next;
}

/** Reads a stored profile. Unknown genres and eras, artists without an id or a name are left out; null without a usable name or genre. */
export function cleanProfile(value: unknown): Profile | null {
  if (!isRecord(value) || typeof value.name !== 'string' || nameProblem(value.name)) return null;
  const choicesFrom = (from: unknown, knows: (key: string) => boolean) => (isRecord(from)
    ? Object.entries(from).filter((entry): entry is [string, Strength] => knows(entry[0]) && (entry[1] === 1 || entry[1] === 2)) : []);
  const genres = choicesFrom(value.genres, (id) => GENRES.some((g) => g.id === id));
  if (!genres.length) return null;
  const { birthYear, eras } = value;
  const names = isRecord(value.artistNames) ? value.artistNames : {};
  const small = cleanSmall(value.small, (big) => genres.some(([id]) => id === big));
  const artists = choicesFrom(value.artists, (id) => ID_PATTERN.test(id) && typeof names[id] === 'string' && names[id] !== '').slice(0, MAX_ARTISTS);
  return {
    name: cleanName(value.name),
    birthYear: typeof birthYear === 'number' ? readBirthYear(String(birthYear)) ?? null : null,
    genres: Object.fromEntries(genres),
    artists: Object.fromEntries(artists),
    artistNames: Object.fromEntries(artists.map(([id]) => [id, names[id] as string])),
    eras: ERAS.map((era) => era.id).filter((id) => Array.isArray(eras) && eras.includes(id)),
    // Left out when nothing was chosen, as in profiles saved before there were small genres.
    ...(small.length ? { small } : {}),
    // Profiles saved before there was a choice have no platform: they get the default (YouTube).
    platform: cleanPlatform(value.platform),
  };
}

export const genreLabel = (id: GenreId) => GENRES.find((g) => g.id === id)!.label;
export const eraLabel = (id: EraId) => ERAS.find((e) => e.id === id)!.label;
export const STRENGTH_LABELS: Record<Strength, string> = { 1: '좋아요', 2: '정말 좋아요' };

/** Why a song represents the taste: "BTS를 좋아해서", "재즈, 록을 좋아해서". The era is only an addition, never a reason on its own. */
export function reasonText({ reasons }: TasteSong): string {
  const liked = reasons.artist ?? reasons.genres.map(genreLabel).join(', ');
  return `${asObject(liked)} 좋아해서${reasons.era ? ` (${eraLabel(reasons.era)} 노래)` : ''}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
