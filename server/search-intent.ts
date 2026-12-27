// Names of artists as people type them, and what a query says about a song: is it the title, the artist, or both
// (docs/impl/v2/4-search-intent.md)? The decision itself is in src/core/intent.ts.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { KOREAN_NAMES } from '../src/core/index.ts';
import type { Evidence } from '../src/core/index.ts';
import type { Db, SongRow } from './db.ts';
import { isVariantSong, isVariantTitle } from './variants.ts';

/**
 * More Korean names and short names, for search only: name in the data source -> what people type. Unlike KOREAN_NAMES they are
 * not part of the stored search text, so this list can grow without rebuilding the store.
 */
const MORE_NAMES: Record<string, string[]> = {
  BTS: ['방탄'], BLACKPINK: ['블핑'], 'Stray Kids': ['스트레이 키즈', '스키즈'], SEVENTEEN: ['세븐틴'], EXO: ['엑소'], BIGBANG: ['빅뱅'], '2NE1': ['투애니원'],
  PSY: ['싸이'], ZICO: ['지코'], AKMU: ['악동뮤지션', '악뮤'], DAY6: ['데이식스'], '10cm': ['십센치'], 'Zion.T': ['자이언티'], Crush: ['크러쉬'], 'Epik High': ['에픽하이'], 'Dynamic Duo': ['다이나믹 듀오', '다듀'], Beenzino: ['빈지노'], hyukoh: ['혁오'], STAYC: ['스테이씨'],
  NMIXX: ['엔믹스'], GFRIEND: ['여자친구'], 'OH MY GIRL': ['오마이걸'], Apink: ['에이핑크'], "Girls' Generation": ['소녀시대'], 'NCT DREAM': ['엔시티 드림'],
  Heize: ['헤이즈'], MeloMance: ['멜로망스'], BOL4: ['볼빨간사춘기'], TXT: ['투모로우바이투게더'], 'G-DRAGON': ['지드래곤'], ROSÉ: ['로제'], JENNIE: ['제니'],
  'The Beatles': ['비틀즈', '비틀스'], Radiohead: ['라디오헤드'], Coldplay: ['콜드플레이'], Adele: ['아델'], Nirvana: ['너바나'], Metallica: ['메탈리카'], Oasis: ['오아시스'],
  'Taylor Swift': ['테일러 스위프트'], 'Bruno Mars': ['브루노 마스'], 'Justin Bieber': ['저스틴 비버'], 'Ed Sheeran': ['에드 시런'], 'Billie Eilish': ['빌리 아일리시'],
  'Ariana Grande': ['아리아나 그란데'], 'Michael Jackson': ['마이클 잭슨'], 'Maroon 5': ['마룬 파이브'], 'Dua Lipa': ['두아 리파'], 'The Weeknd': ['위켄드', '더 위켄드'],
};

/** Korean name (plain) -> name in the data source, and the other way round with every Korean name. */
export const KOREAN_TO_ENGLISH = new Map<string, string>();
export const ENGLISH_TO_KOREAN = new Map<string, string[]>();
const learn = (english: string, names: string[]) => {
  const usable = names.map(plain).filter((name) => [...name].length >= 2);
  for (const name of usable) if (!KOREAN_TO_ENGLISH.has(name)) KOREAN_TO_ENGLISH.set(name, english);
  ENGLISH_TO_KOREAN.set(plain(english), [...new Set([...(ENGLISH_TO_KOREAN.get(plain(english)) ?? []), ...usable])]);
};
for (const [english, korean] of Object.entries(KOREAN_NAMES)) {
  const parts = korean.split(' ');
  learn(english, [korean, ...(parts.length <= 2 ? parts : [])]);
}
for (const [english, names] of Object.entries(MORE_NAMES)) learn(english, names);

/**
 * Artists known by one letter, with their MusicBrainz id, because others have the same Latin name. The letter counts only when it
 * is the whole query: "비 오는 날" is not about Rain.
 */
export const ONE_LETTER: ReadonlyMap<string, { id: string; name: string }> = new Map([
  ['비', { id: 'bb305ccc-645b-43b7-a23e-b27e6b00e87f', name: 'RAIN' }], ['딘', { id: '2b983abf-ef53-483e-a5f0-356e745008bd', name: 'DEAN' }],
  ['넬', { id: 'e156615d-3ddd-4491-9584-4b9d971472c4', name: 'NELL' }], ['린', { id: '4c9a6b5d-a631-4c28-9c3c-67f4dd2f9845', name: 'Lyn' }],
  ['퀸', { id: '0383dadf-2a4e-4d10-a46a-e9e041da8eb3', name: 'Queen' }],
]);
for (const [letter, { name }] of ONE_LETTER) ENGLISH_TO_KOREAN.set(plain(name), [...(ENGLISH_TO_KOREAN.get(plain(name)) ?? []), letter]);

/** Songs that people write in Hangul but the data source only has in Latin letters: artist -> what is typed -> title. Only together with the artist. */
const LATIN_TITLES: Record<string, Record<string, string>> = { Beenzino: { 아쿠아맨: 'Aqua Man' } };

/** "빈지노 아쿠아맨" -> "Aqua Man Beenzino", in any order; every other query as it is. */
export function withLatinTitle(q: string): string {
  const whole = plain(q);
  for (const [artist, titles] of Object.entries(LATIN_TITLES)) {
    for (const [typed, title] of Object.entries(titles)) {
      if (namesOfCredit(artist).some((name) => whole === name + plain(typed) || whole === plain(typed) + name)) return `${title} ${artist}`;
    }
  }
  return q;
}

/** Everything an artist of this credit may be called, plain: the whole credit, its main artist, each artist in it, and their Korean names. */
export function namesOfCredit(credit: string): string[] {
  const parts = [credit, mainArtist(credit), ...credit.split(/\s(?:feat\.?|ft\.?|featuring|with|x|&|and)\s|[,;/&]/i)].map(plain);
  return [...new Set([...parts, ...parts.flatMap((part) => ENGLISH_TO_KOREAN.get(part) ?? [])])].filter((name) => name !== '');
}

/** The plain name of the artist that a query is, in the data source's spelling when it was typed in Korean. */
export const artistNameOf = (whole: string) => plain(KOREAN_TO_ENGLISH.get(whole) ?? whole);

/** Every plain name the artist of this query may have in the store: 혁오 is stored in Hangul, credited as "hyukoh". */
export const artistNamesOf = (whole: string) => [...new Set([whole, artistNameOf(whole), ...(ENGLISH_TO_KOREAN.get(artistNameOf(whole)) ?? [])])];

/** A title with only a part of the artist's name on the other side of it: "blinding lights weeknd", "brubeck take five"; not "wonderwall acoustic". */
export function bothInPart(q: string, row: Pick<SongRow, 'title' | 'artist'>): boolean {
  const words = q.trim().split(/\s+/).map(plain).filter((word) => word !== '');
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = row.artist.split(/\s+/).map(plain);
  return words.some((_, i) => i > 0 && [[words.slice(0, i), words.slice(i)], [words.slice(i), words.slice(0, i)]].some(([title, rest]) =>
    titles.includes(title!.join('')) && rest!.every((word) => names.includes(word)) && rest!.some((word) => [...word].length >= 3)
    && !isVariantTitle(`song (${rest!.join(' ')})`)));
}

export type Reading = Record<keyof Evidence, 0 | 1>;

/** How one song fits the query (`whole`: plain text of it, without spaces, so that spaces never matter). */
export function readingOf(whole: string, row: Pick<SongRow, 'title' | 'artist'>): Reading {
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = namesOfCredit(row.artist);
  const song = titles.includes(whole);
  const artist = names.includes(whole);
  /** The artist's name at one end of the query, and the title (or, from two letters on, its beginning) is the rest. */
  const both = !song && !artist && names.some((name) => {
    if ([...name].length < 2) return false;
    const rests = [whole.startsWith(name) ? whole.slice(name.length) : '', whole.endsWith(name) ? whole.slice(0, -name.length) : ''];
    return rests.some((rest) => rest !== '' && titles.some((title) => title === rest || ([...rest].length >= 2 && title.startsWith(rest))));
  });
  const start = whole !== '';
  return {
    both: both ? 1 : 0, song: song ? 1 : 0, artist: artist ? 1 : 0,
    songStart: start && titles.some((title) => title.startsWith(whole)) ? 1 : 0, artistStart: start && names.some((name) => name.startsWith(whole)) ? 1 : 0,
  };
}

/** The best known match of every kind among the found songs; `named`: an artist of exactly this name is known, even without songs. */
export function evidenceOf(q: string, rows: readonly SongRow[], named: boolean): Evidence {
  const whole = plain(q);
  const found: Evidence = { both: 0, song: 0, artist: named ? 1 : 0, songStart: 0, artistStart: 0 };
  for (const row of rows) {
    const reading = readingOf(whole, row);
    const listens = Math.max(1, row.listens ?? 0);
    // A cover or a remix does not make the title well known; the artist of it is one all the same.
    const variant = isVariantSong(row, q);
    for (const key of Object.keys(found) as (keyof Evidence)[]) {
      if (reading[key] && !(variant && (key === 'song' || key === 'songStart'))) found[key] = Math.max(found[key], listens);
    }
  }
  // A part of a name counts only when nothing is named exactly like the query: "dancing queen" is a song, not "Dancing" by Queen.
  if (!found.both && !found.song && !found.artist) {
    for (const row of rows) if (bothInPart(q, row)) found.both = Math.max(found.both, row.listens ?? 0, 1);
  }
  return found;
}

/**
 * A query written without spaces ("아이유밤편지", "newjeansditto") cut into an artist that is known and the title: the longest name first.
 * Null when there are spaces, or no known name stands at one end. korean: the name is a Korean one of three letters or more.
 */
export function cutOff(q: string, db: Db): { artist: string; title: string; korean: boolean } | null {
  if (/\s/.test(q.trim())) return null;
  const whole = plain(q);
  const known = [
    ...[...KOREAN_TO_ENGLISH].map(([name, artist]) => ({ name, artist, korean: [...name].length >= 3 })),
    ...db.artistsAtEnds(whole).map(({ name }) => ({ name: plain(name), artist: name, korean: false })),
  ];
  const fits = known.filter(({ name }) => [...name].length >= (/^[\x20-\x7e]+$/.test(name) ? 3 : 2) && name.length < whole.length && (whole.startsWith(name) || whole.endsWith(name)))
    .sort((a, b) => b.name.length - a.name.length || (a.artist < b.artist ? -1 : 1));
  const [best] = fits;
  return best ? { artist: best.artist, korean: best.korean, title: whole.startsWith(best.name) ? whole.slice(best.name.length) : whole.slice(0, -best.name.length) } : null;
}
