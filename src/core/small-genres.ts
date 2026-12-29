// Small genres below the big ones. The names are the official genre names of MusicBrainz, exactly as its genre list spells them
// (https://musicbrainz.org/ws/2/genre/all?fmt=txt, 2,232 names, read on 2026-12-26; tags and genres of MusicBrainz: CC BY-NC-SA 3.0,
// https://musicbrainz.org/doc/MusicBrainz_Database). Only the names that the app needs are kept here; nothing is asked for at run time.
// Chosen by how often they occur among the 2,783 tagged songs of the app's real data: at most the 6 most frequent per big genre, each in
// 15 songs or more. Those of blues and J-pop came with their songs (scripts/collect-more.ts), a dozen clear songs or more each.
// K-pop has none: MusicBrainz knows no small genre of it that our songs carry.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import type { Song, Tag, Taste } from './types.ts';

/** id = the MusicBrainz name = the tag of the songs. parents: the big genres it belongs to, the main one first. */
export const SMALL_GENRES = [
  { id: 'pop rock', label: '팝 록', parents: ['pop', 'rock'] },
  { id: 'dance-pop', label: '댄스 팝', parents: ['pop'] },
  { id: 'synth-pop', label: '신스팝', parents: ['pop'] },
  { id: 'electropop', label: '일렉트로팝', parents: ['pop'] },
  { id: 'indie pop', label: '인디 팝', parents: ['pop', 'alternative'] },
  { id: 'alternative pop', label: '얼터너티브 팝', parents: ['pop'] },
  { id: 'classic rock', label: '클래식 록', parents: ['rock'] },
  { id: 'hard rock', label: '하드 록', parents: ['rock'] },
  { id: 'blues rock', label: '블루스 록', parents: ['rock', 'blues'] },
  { id: 'arena rock', label: '아레나 록', parents: ['rock'] },
  { id: 'art rock', label: '아트 록', parents: ['rock'] },
  { id: 'progressive rock', label: '프로그레시브 록', parents: ['rock'] },
  { id: 'alternative rock', label: '얼터너티브 록', parents: ['alternative'] },
  { id: 'indie rock', label: '인디 록', parents: ['alternative'] },
  { id: 'new wave', label: '뉴 웨이브', parents: ['alternative'] },
  { id: 'grunge', label: '그런지', parents: ['alternative'] },
  { id: 'dream pop', label: '드림 팝', parents: ['alternative'] },
  { id: 'indietronica', label: '인디트로니카', parents: ['alternative'] },
  { id: 'pop rap', label: '팝 랩', parents: ['hiphop'] },
  { id: 'trap', label: '트랩', parents: ['hiphop'] },
  { id: 'hardcore hip hop', label: '하드코어 힙합', parents: ['hiphop'] },
  { id: 'conscious hip hop', label: '컨셔스 힙합', parents: ['hiphop'] },
  { id: 'cloud rap', label: '클라우드 랩', parents: ['hiphop'] },
  { id: 'alternative hip hop', label: '얼터너티브 힙합', parents: ['hiphop'] },
  { id: 'contemporary r&b', label: '컨템퍼러리 R&B', parents: ['rnb'] },
  { id: 'soul', label: '소울', parents: ['rnb'] },
  { id: 'funk', label: '펑크(funk)', parents: ['rnb'] },
  { id: 'alternative r&b', label: '얼터너티브 R&B', parents: ['rnb'] },
  { id: 'neo soul', label: '네오 소울', parents: ['rnb'] },
  { id: 'pop soul', label: '팝 소울', parents: ['rnb'] },
  { id: 'house', label: '하우스', parents: ['electronic'] },
  { id: 'disco', label: '디스코', parents: ['electronic'] },
  { id: 'electro', label: '일렉트로', parents: ['electronic'] },
  { id: 'electronica', label: '일렉트로니카', parents: ['electronic'] },
  { id: 'electro house', label: '일렉트로 하우스', parents: ['electronic'] },
  { id: 'downtempo', label: '다운템포', parents: ['electronic'] },
  { id: 'hard bop', label: '하드 밥', parents: ['jazz'] },
  { id: 'cool jazz', label: '쿨 재즈', parents: ['jazz'] },
  { id: 'bebop', label: '비밥', parents: ['jazz'] },
  { id: 'post-bop', label: '포스트 밥', parents: ['jazz'] },
  { id: 'modal jazz', label: '모달 재즈', parents: ['jazz'] },
  { id: 'jazz fusion', label: '재즈 퓨전', parents: ['jazz'] },
  { id: 'folk rock', label: '포크 록', parents: ['country'] },
  { id: 'folk', label: '포크', parents: ['country'] },
  { id: 'folk pop', label: '포크 팝', parents: ['country'] },
  { id: 'country rock', label: '컨트리 록', parents: ['country'] },
  { id: 'country pop', label: '컨트리 팝', parents: ['country'] },
  { id: 'indie folk', label: '인디 포크', parents: ['country'] },
  { id: 'heavy metal', label: '헤비메탈', parents: ['metal'] },
  { id: 'alternative metal', label: '얼터너티브 메탈', parents: ['metal'] },
  { id: 'thrash metal', label: '스래시 메탈', parents: ['metal'] },
  { id: 'nu metal', label: '뉴 메탈', parents: ['metal'] },
  { id: 'speed metal', label: '스피드 메탈', parents: ['metal'] },
  { id: 'glam metal', label: '글램 메탈', parents: ['metal'] },
  { id: 'roots reggae', label: '루츠 레게', parents: ['reggae'] },
  { id: 'dancehall', label: '댄스홀', parents: ['reggae'] },
  { id: 'ska', label: '스카', parents: ['reggae'] },
  { id: 'dub', label: '덥', parents: ['reggae'] },
  { id: 'soft rock', label: '소프트 록', parents: ['ballad', 'rock'] },
  { id: 'singer-songwriter', label: '싱어송라이터', parents: ['ballad'] },
  { id: 'piano rock', label: '피아노 록', parents: ['ballad'] },
  { id: 'electric blues', label: '일렉트릭 블루스', parents: ['blues'] },
  { id: 'chicago blues', label: '시카고 블루스', parents: ['blues'] },
  { id: 'delta blues', label: '델타 블루스', parents: ['blues'] },
  { id: 'country blues', label: '컨트리 블루스', parents: ['blues'] },
  { id: 'acoustic blues', label: '어쿠스틱 블루스', parents: ['blues'] },
  { id: 'j-rock', label: 'J-록', parents: ['jpop'] },
  { id: 'city pop', label: '시티 팝', parents: ['jpop'] },
] as const satisfies readonly { id: string; label: string; parents: readonly GenreId[] }[];

export type SmallGenreId = (typeof SMALL_GENRES)[number]['id'];

const BY_ID = new Map<string, (typeof SMALL_GENRES)[number]>(SMALL_GENRES.map((g) => [g.id, g]));
export const smallGenreLabel = (id: SmallGenreId): string => BY_ID.get(id)!.label;
const belongsTo = (id: SmallGenreId, big: GenreId) => (BY_ID.get(id)!.parents as readonly GenreId[]).includes(big);

/** The small genres of a big one, in the order they are shown: its own first, then those it shares with another. */
export function smallGenresOf(big: GenreId): SmallGenreId[] {
  const own = SMALL_GENRES.filter((g) => g.parents[0] === big);
  return [...own, ...SMALL_GENRES.filter((g) => g.parents[0] !== big && belongsTo(g.id, big))].map((g) => g.id);
}

/** Known names only, each once, in the order of SMALL_GENRES, and only below a chosen big genre. */
export function cleanSmall(value: unknown, isChosen: (big: GenreId) => boolean): SmallGenreId[] {
  if (!Array.isArray(value)) return [];
  return SMALL_GENRES.filter((g) => value.includes(g.id) && g.parents.some(isChosen)).map((g) => g.id);
}

/** From this share on (smallShare) a song is clearly of a small genre: many carry its tag from one or two people only. */
export const SMALL_CLEAR = 0.3;

/** How clearly a song is of a small genre: the count of its tag against the most used tag of the song, 0..1. */
export function smallShare(tags: readonly Tag[], id: SmallGenreId): number {
  const count = tags.find((t) => t.name === id)?.count ?? 0;
  return count >= 1 ? count / Math.max(...tags.map((t) => t.count)) : 0;
}

/** The chosen small genres that count: known ones below a chosen big genre. */
export const chosenSmall = (taste: Pick<Taste, 'genres' | 'small'>): SmallGenreId[] =>
  (taste.small?.length ? cleanSmall(taste.small, (big) => (taste.genres[big] ?? 0) > 0) : []);

/** With fewer clear songs than this among all songs at hand, a small genre is said to have few. */
const SMALL_FEW = 10;

/**
 * The chosen small genres of which there are so few songs that others of their big genre were recommended instead, with that big genre;
 * so that such a list does not look like a mistake.
 */
export function fewOfSmall(songs: Iterable<Song>, five: readonly Song[], taste: Pick<Taste, 'genres' | 'small'>): { small: SmallGenreId; big: GenreId }[] {
  const chosen = chosenSmall(taste);
  if (chosen.length === 0) return [];
  const all = [...songs];
  const clear = (song: Song, id: SmallGenreId) => smallShare(song.tags, id) >= SMALL_CLEAR;
  const others = five.filter((song) => !chosen.some((id) => clear(song, id)));
  return chosen.flatMap((small) => {
    const big = BY_ID.get(small)!.parents.find((id) => (taste.genres[id] ?? 0) > 0)!;
    const tags: readonly string[] = GENRES.find((g) => g.id === big)!.tags;
    return all.filter((song) => clear(song, small)).length < SMALL_FEW && others.some((song) => song.tags.some((t) => tags.includes(t.name)))
      ? [{ small, big }] : [];
  });
}

/** The small genre of a song within its big one (mainGenres): the most used of its tags that lies there; null when none does. */
export function smallGenreOf(tags: readonly Tag[], big: GenreId | undefined): SmallGenreId | null {
  if (big === undefined) return null;
  let small: SmallGenreId | null = null;
  let most = 0;
  for (const id of smallGenresOf(big)) {
    const count = tags.find((t) => t.name === id)?.count ?? 0;
    if (count > most) [small, most] = [id, count];
  }
  return small;
}

/** "팝 · 댄스 팝", or "팝" when no small genre is known; null without a genre. */
export function genreText(tags: readonly Tag[], big: GenreId | undefined): string | null {
  if (big === undefined) return null;
  const small = smallGenreOf(tags, big);
  const name = GENRES.find((g) => g.id === big)!.label;
  return small === null ? name : `${name} · ${smallGenreLabel(small)}`;
}
