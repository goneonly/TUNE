// The choices of the sign-up screen, onboarding docs chapter 3. Song tags are grouped here;
// tags that say nothing about the genre ("5+ wochen", "english", "2010s", ...) belong to no group.

export const GENRES = [
  { id: 'kpop', label: 'K-pop', tags: ['k-pop', 'kpop', 'girl group', 'boy group', 'idol solo', '2nd gen k-pop', '3rd gen k-pop', '4th gen k-pop'] },
  { id: 'pop', label: '팝', tags: ['pop', 'dance-pop', 'electropop', 'synth-pop', 'synthpop', 'pop rock', 'teen pop', 'indie pop', 'art pop', 'europop'] },
  { id: 'rock', label: '록', tags: ['rock', 'classic rock', 'hard rock', 'album rock', 'arena rock', 'blues rock', 'pop rock', 'glam rock', 'art rock', 'progressive rock'] },
  { id: 'alternative', label: '얼터너티브·인디', tags: ['alternative rock', 'alternative', 'indie rock', 'indie', 'alternative and punk', 'alternative & punk', 'alternative pop/rock', 'alternative/indie rock', 'new wave', 'post-punk'] },
  { id: 'hiphop', label: '힙합', tags: ['hip hop', 'rap', 'trap', 'pop rap', 'conscious hip hop', 'southern hip hop', 'west coast hip hop', 'cloud rap', 'emo rap', 'hip-hop/rap'] },
  { id: 'rnb', label: 'R&B·소울', tags: ['r&b', 'contemporary r&b', 'alternative r&b', 'soul', 'neo soul', 'pop soul', 'blue-eyed soul', 'rhythm and blues'] },
  { id: 'electronic', label: '일렉트로닉·댄스', tags: ['electronic', 'electronica', 'house', 'dance', 'edm', 'deep house', 'electro house', 'french house', 'techno', 'trance', 'electro', 'disco', 'club/dance', 'alternative dance'] },
  { id: 'jazz', label: '재즈', tags: ['jazz', 'cool jazz', 'bebop', 'hard bop', 'post-bop', 'modal jazz', 'jazz fusion', 'free jazz', 'classic jazz', 'jazz standard'] },
  { id: 'country', label: '컨트리·포크', tags: ['country', 'country pop', 'classic country', 'country rock', 'bluegrass', 'folk rock', 'folk pop', 'americana'] },
  { id: 'metal', label: '메탈', tags: ['metal', 'heavy metal', 'thrash metal', 'speed metal', 'british metal', 'classic metal'] },
  { id: 'reggae', label: '레게', tags: ['reggae', 'roots reggae', 'ska', 'rocksteady', 'jamaican ska', 'dub'] },
  { id: 'ballad', label: '발라드·싱어송라이터', tags: ['ballad', 'korean ballad', 'singer-songwriter', 'singer/songwriter', 'soft rock', 'adult contemporary', 'piano rock'] },
  // Later ones stand at the end, so that ties among the others are decided as before. "blues rock" stays with rock.
  { id: 'blues', label: '블루스', tags: ['blues', 'electric blues', 'chicago blues', 'delta blues', 'country blues', 'classic blues', 'acoustic blues', 'texas blues', 'soul blues', 'jump blues'] },
  { id: 'jpop', label: 'J-pop', tags: ['j-pop', 'jpop', 'j-rock', 'city pop', 'kayōkyoku', 'shibuya-kei', 'visual kei', 'japanese pop', 'idol kayō', 'yakousei'] },
] as const satisfies readonly { id: string; label: string; tags: readonly string[] }[];

export type GenreId = (typeof GENRES)[number]['id'];

/** First and last release year, both included. */
export const ERAS = [
  { id: '1970s', label: '70년대 이전', from: 0, to: 1979 },
  { id: '1980s', label: '80년대', from: 1980, to: 1989 },
  { id: '1990s', label: '90년대', from: 1990, to: 1999 },
  { id: '2000s', label: '2000년대', from: 2000, to: 2009 },
  { id: '2010s', label: '2010년대', from: 2010, to: 2019 },
  { id: '2020s', label: '2020년대', from: 2020, to: 2029 },
] as const satisfies readonly { id: string; label: string; from: number; to: number }[];

export type EraId = (typeof ERAS)[number]['id'];

/** Era of a release date such as "1994-05-10" or "1994"; null when the date is missing. */
export function eraOf(releaseDate: string | null): EraId | null {
  if (releaseDate === null) return null;
  const year = Number.parseInt(releaseDate, 10);
  return ERAS.find((era) => year >= era.from && year <= era.to)?.id ?? null;
}

/** Eras to preselect: those in which the user was 10 to 19 years old. */
export function erasForBirthYear(birthYear: number | null): EraId[] {
  if (birthYear === null) return [];
  return ERAS.filter((era) => birthYear + 10 <= era.to && birthYear + 19 >= era.from).map((era) => era.id);
}

/** The main artist of a credit: "Post Malone feat. Quavo" -> "Post Malone". Taste.artists uses these names. */
export const mainArtist = (credit: string) => credit.split(/\s(?:feat\.?|ft\.?|featuring)\s/i)[0]!.trim();

/** The most artists the sign-up screen may accept. Taste songs are picked for no more than this many. */
export const MAX_ARTISTS = 12;
