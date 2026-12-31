// Search and the artist lists of the sign-up screen (design doc 5.5).
import { createHash } from 'node:crypto';
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import type { ArtistBrief, ArtistsResponse, SearchMode, SearchResponse, SongBrief } from '../src/api/types.ts';
import { GENRES, readIntent } from '../src/core/index.ts';
import type { Evidence, GenreId, SmallGenreId, Taste } from '../src/core/index.ts';
import { createArtistList } from './artist-list.ts';
import { fame, fameOf } from './catalog.ts';
import type { Catalog } from './catalog.ts';
import { TTL } from './config.ts';
import { withoutBand } from './famous.ts';
import type { FamousSong, FamousSongs } from './famous.ts';
import type { ArtistHit, RecordingHit } from './sources.ts';
import { genresFromTags, searchWords } from './db.ts';
import { coverKnown } from './covers.ts';
import type { ArtistRow, SongRow } from './db.ts';
import { artistNamesOf, bothInPart, cutOff, evidenceOf, KOREAN_TO_ENGLISH, learnNames, namesOfCredit, ONE_LETTER, readingOf, withLatinTitle } from './search-intent.ts';
import { LONG, SOUND_ALONE, SOUND_ALONE_LONG, SOUND_WITH_ARTIST, soundsLike } from './search-sound.ts';
import { isPlaceholderArtist, isVariantSong } from './variants.ts';

const MAX_SONGS = 8;
const MAX_ARTISTS_SHOWN = 3;
const MIN_ARTIST_SCORE = 70;
const LOCAL_CANDIDATES = 300;
const ARTIST_SONGS = 10;
/** Artists offered beside a chosen one at sign-up, and how long the screen waits for the outside service before the genre decides. */
const RELATED_ARTISTS = 24;
export const RELATED_WAIT_MS = 2000;
/** The songs of an artist that is searched for the first time wait for its best known ones no longer than this, counted from the question. */
export const HITS_WAIT_MS = 2000;
/** So many titles at most are compared by their sound, and so many of the closest are shown. */
const SOUND_TITLES = 20_000;
const SOUND_SHOWN = 3;

const isAbortLike = (error: unknown) =>
  (error instanceof Error && error.name === 'AbortError') || (typeof error === 'object' && error !== null && (error as { kind?: string }).kind === 'aborted');

const GENRE_IDS = new Set<string>(GENRES.map(({ id }) => id));
const parseGenres = (json: string | null): GenreId[] => {
  if (!json) return [];
  try {
    return (JSON.parse(json) as string[]).filter((id): id is GenreId => GENRE_IDS.has(id));
  } catch { return []; }
};

const compareKeys = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};

// ---- What is worth asking for

const HANGUL = /\p{Script=Hangul}/u;
const JAMO = /^[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff]$/u;
const ONE_IS_ENOUGH = /^(?:[\uac00-\ud7a3]|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana})$/u;

/** Text made only of symbols, emoji or one jamo means nothing; the outside services also need 2 letters (1 for Hangul, Han or kana). */
export function worthSearching(q: string, mode: SearchMode): boolean {
  const letters = [...plain(q)];
  if (letters.length === 0) return false;
  if (letters.length === 1 && JAMO.test(letters[0]!)) return false;
  if (mode === 'local' || letters.length >= 2) return true;
  return ONE_IS_ENOUGH.test(letters[0]!);
}

// ---- Korean names of artists: the outside song search only knows the names in Latin letters

/** The query with each known Korean artist name (one word or two) replaced by the artist's name in Latin letters; null when none is. */
export function withEnglishArtists(q: string): string | null {
  const tokens = q.trim().split(/\s+/).filter((token) => token !== '');
  const out: string[] = [];
  let changed = false;
  for (let i = 0; i < tokens.length; i++) {
    const two = i + 1 < tokens.length ? KOREAN_TO_ENGLISH.get(plain(tokens[i]! + tokens[i + 1]!)) : undefined;
    const one = KOREAN_TO_ENGLISH.get(plain(tokens[i]!));
    if (two !== undefined) { out.push(two); i++; changed = true; }
    else if (one !== undefined) { out.push(one); changed = true; }
    else out.push(tokens[i]!);
  }
  return changed ? out.join(' ') : null;
}

/** A band stands before the songs of its leader alone when its best known song has so many times the listeners: Bob Marley 12, Tom Petty 1, Selena Gomez 2.5. */
const BAND_FIRST = 4;
/** The songs of the artist, then those with the band; the better known first of each where the band is the far better known of the two. */
function withBand(own: FamousSong[], band: FamousSong[]): FamousSong[] {
  const best = (songs: FamousSong[]) => Math.max(0, ...songs.map(({ listeners }) => listeners));
  if (best(band) < BAND_FIRST * best(own)) return [...own, ...band];
  const [left, right, out] = [[...own], [...band], [] as FamousSong[]];
  const worth = (song: FamousSong | undefined) => (song ? fame(song.listens, song.listeners) : -1);
  while (left.length > 0 || right.length > 0) out.push((worth(right[0]) >= worth(left[0]) ? right : left).shift()!);
  return out;
}

/**
 * The key of an outside answer in the store (design doc 4.3): the mode and the query as the service gets it, in
 * NFKC lower case with single spaces. Hashed, so that the file holds no list of what was searched.
 */
export function searchKey(mode: 'songs' | 'artists', query: string): string {
  const normal = query.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
  return createHash('sha256').update(`${mode}\u0000${normal}`).digest('hex');
}

export interface SearchService {
  search(q: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse>;
  artistSongs(artistId: string, signal?: AbortSignal): Promise<SongBrief[]>;
  /** small: chosen small genres below the chosen big ones; their artists go first (artist-list.ts). */
  artists(genres: Taste['genres'], limit: number, small?: readonly SmallGenreId[]): ArtistsResponse;
  /** Artists to show beside a chosen one: similar ones by what people listen to, then others of its genres. */
  relatedArtists(artistId: string, signal?: AbortSignal): Promise<ArtistsResponse>;
}

/** The place of each shipped song of an artist (famous.ts), best known first. */
type Hits = ReadonlyMap<string, number>;

export function createSearch(catalog: Catalog, famous?: FamousSongs): SearchService {
  const { db } = catalog;
  for (const { name, names } of famous?.names() ?? []) learnNames(name, names);

  /** The shipped artists of this plain name, best known first. */
  const famousCalled = (name: string): string[] =>
    (ONE_LETTER.has(name) ? [ONE_LETTER.get(name)!.id] : famous?.named(artistNamesOf(name)) ?? []);

  /** "태연만약에" -> "태연 만약에": a query in Hangul without a space, when a shipped artist has exactly this title; every other one as it is. */
  function spaced(q: string): string {
    const letters = [...plain(q)];
    if (!famous || /\s/.test(q.trim()) || !letters.every((letter) => HANGUL.test(letter)) || famousCalled(letters.join('')).length > 0) return q;
    for (let i = letters.length - 2; i >= 2; i--) {
      const [left, right] = [letters.slice(0, i).join(''), letters.slice(i).join('')];
      for (const [name, title] of [[left, right], [right, left]] as const) if (famousCalled(name).some((id) => famous.sings(id, title))) return `${left} ${right}`;
    }
    return q;
  }

  /**
   * "blue oyster cult" -> "Blue Öyster Cult", "apt rose" -> "apt ROSÉ": the accents of a shipped artist, when the query is a name of several words or stands
   * beside a title of it. One word alone may mean anything ("rose"): then the artist is only added to what is found.
   */
  function withAccents(q: string): string {
    if (!famous) return q;
    const tokens = q.trim().split(/\s+/);
    if (tokens.length === 1 || famousCalled(plain(q)).length > 0) return q;
    const [whole] = famous.accented(plain(q));
    if (whole) return whole.name;
    for (const n of [3, 2, 1].filter((count) => count < tokens.length)) {
      for (const [name, title, first] of [[tokens.slice(0, n), tokens.slice(n), true], [tokens.slice(-n), tokens.slice(0, -n), false]] as const) {
        const found = famous.accented(plain(name.join(''))).find(({ id }) => famous.sings(id, plain(title.join(''))));
        if (found) return first ? `${found.name} ${title.join(' ')}` : `${title.join(' ')} ${found.name}`;
      }
    }
    return q;
  }

  /**
   * Stores the shipped songs of the artist that the query is, before the store is searched; also of one that stands in it by a name in Hangul
   * ("에픽하이 fly"), or in Latin letters or by one letter beside a title of it ("yellow coldplay", "비 깡", but not the band Love for "love story").
   * When the query is such an artist: the place of each of its shipped songs, best known first. They need no waiting then.
   */
  function bringFamous(q: string): Hits | null {
    if (!famous) return null;
    const whole = plain(q);
    const ids = famousCalled(whole);
    const tokens = q.trim().split(/\s+/);
    for (const id of ids) famous.bring(db, id);
    const pairs = [1, 2, 3].filter((n) => n < tokens.length)
      .flatMap((n) => [[tokens.slice(0, n), tokens.slice(n)], [tokens.slice(-n), tokens.slice(0, -n)]])
      .map((pair) => pair.map((words) => plain(words.join(''))) as [string, string]);
    for (const [name, title] of pairs) {
      const sure = [...name].length >= 2 && HANGUL.test(name);
      for (const id of famousCalled(name)) if (sure || famous.sings(id, title)) famous.bring(db, id, title);
    }
    for (const { id } of famous.accented(whole)) famous.bring(db, id);
    const isBand = (id: string) => famous.isBand(id, artistNamesOf(whole));
    const songsOf = (band: boolean) => ids.filter((id) => isBand(id) === band).flatMap((id) => famous.songs(id));
    const hits = withBand(songsOf(false), songsOf(true));
    return hits.length > 0 ? new Map(hits.map((song, i) => [song.id, i])) : null;
  }

  /**
   * The outside answer for a query: stored for TTL.search, else asked for (user first) and stored. When asking fails,
   * an older stored answer is used; with none, the failure goes to the caller. Failures are never stored.
   */
  async function outside<T>(mode: 'songs' | 'artists', query: string, ask: () => Promise<T>): Promise<T> {
    const key = searchKey(mode, query);
    const stored = db.getSearch(key);
    if (stored && catalog.now() - stored.fetchedAt < TTL.search) {
      catalog.stats.hit('search');
      return stored.hits as T;
    }
    catalog.stats.miss('search');
    try {
      const hits = await ask();
      db.saveSearch(key, mode, hits, catalog.now());
      return hits;
    } catch (error) {
      if (stored && !isAbortLike(error)) return stored.hits as T;
      throw error;
    }
  }

  const brief = (row: SongRow): SongBrief => ({
    id: row.id, title: row.title, artist: row.artist, ...(coverKnown(row, catalog.now()) ? { cover: true } : {}),
  });

  /** The stored artists that the query names exactly; one that is known by its letter is there even before it is stored. */
  function artistsNamed(whole: string): (ArtistRow & { listens: number })[] {
    const known = ONE_LETTER.get(whole);
    if (!known) return artistNamesOf(whole).flatMap((name) => db.artistsNamed(name));
    const stored = db.artistsNamed(plain(known.name)).find((row) => row.id === known.id);
    return [stored ?? { ...known, search: '', genres: null, top_at: null, similar_at: null, listens: 0 }, ...db.artistsNamed(whole)];
  }

  const isOneLetter = (q: string) => [...plain(q)].length === 1;

  /** Stored songs that hold every word, and those a common word would crowd out: songs of exactly this title, songs of the artist of this name. */
  function localSongs(q: string, english: string | null = null): SongRow[] {
    const whole = plain(q);
    const found = [
      ...db.searchSongs(searchWords(q), LOCAL_CANDIDATES), ...(english ? db.searchSongs(searchWords(english), LOCAL_CANDIDATES) : []),
      ...db.songsTitled(whole, 20),
    ];
    // One letter is in the middle of far too many names: only titles that begin with it count, and the artist's own songs.
    const kept = isOneLetter(q) ? found.filter((row) => readingOf(whole, row).songStart) : found;
    const own = [...artistsNamed(whole), ...(famous?.accented(whole) ?? [])].flatMap((artist) => db.songsOfArtist(artist.id));
    return [...new Map([...kept, ...own].map((row) => [row.id, row])).values()];
  }

  /**
   * When the query is a title with its artist (in any order), the songs that match both come first; when it is an artist, its songs.
   * Songs that hold every word of the query come first; then the song itself before covers, remixes and the like
   * (unless the query asks for them); then the exact title (once the artist's words are set aside); then songs whose
   * artist holds the words of the query that the title does not; then the title that starts with it, then more listens.
   */
  function rankSongs(q: string, rows: SongRow[], alternative: string | null, intent: string, heard: readonly string[] = [], hits: Hits | null = null): SongBrief[] {
    const typed = plain(q);
    const forms = [q, ...(alternative ? [alternative] : [])].map((form) => ({ whole: plain(form), words: searchWords(form), called: artistNamesOf(plain(form)) }));
    const keyOf = (row: SongRow) => {
      const title = plain(row.title);
      const core = plainTitle(row.title); // without "(강남스타일)", "- Remastered", "feat. ..."
      const names = namesOfCredit(row.artist); // also the Korean ones
      const artist = names.join(' ');
      let best: number[] | undefined;
      for (const { whole, words, called } of forms) {
        const theirs = whole !== '' && names.some((name) => called.includes(name));
        const inTitle = (word: string) => title.includes(word);
        const missing = theirs ? 0 : words.filter((word) => !inTitle(word) && !artist.includes(word)).length;
        const byArtist = words.filter((word) => !inTitle(word) && (theirs || artist.includes(word)));
        const rest = words.filter((word) => !byArtist.includes(word)).join('');
        const exact = (text: string) => whole !== '' && (text === whole || (rest !== '' && text === rest));
        const grade = exact(title) || exact(core) ? 0
          : whole !== '' && (title.startsWith(whole) || artist.startsWith(whole) || theirs || (rest !== '' && title.startsWith(rest))) ? 1 : 2;
        // A song named exactly what was typed ("karma police" → Radiohead's song) beats songs by an artist of that name.
        const key = [missing > 0 ? 1 : 0, isVariantSong(row, q) ? 1 : 0, grade === 0 ? 0 : 1, byArtist.length > 0 ? 0 : 1, grade];
        if (!best || compareKeys(key, best) < 0) best = key;
      }
      const reading = readingOf(typed, row);
      const first = intent === 'both' ? reading.both || bothInPart(q, row) : intent === 'artist' ? reading.artist : intent === 'song' ? reading.song : 0;
      const sound = heard.indexOf(row.id);
      return [sound < 0 ? heard.length : sound, first ? 0 : 1, ...best!];
    };
    const value = fameOf(rows, hits !== null);
    const place = (row: SongRow) => hits?.get(row.id) ?? hits?.size ?? 0;
    const ordered = rows.map((row) => ({ row, key: keyOf(row) })).sort((a, b) => {
      return compareKeys(a.key, b.key) || place(a.row) - place(b.row) || value(b.row) - value(a.row) || (b.row.listens ?? 0) - (a.row.listens ?? 0) || (a.row.id < b.row.id ? -1 : 1);
    });
    const seen = new Set<string>();
    const result: SongBrief[] = [];
    for (const { row } of ordered) {
      const key = `${plainTitle(row.title)}\u0000${plain(withoutBand(mainArtist(row.artist)))}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(brief(row));
      if (result.length >= MAX_SONGS) break;
    }
    return result;
  }

  const artistBrief = (row: { id: string; name: string; genres: string | null }): ArtistBrief =>
    ({ id: row.id, name: row.name, genres: parseGenres(row.genres) });

  /** The query is the name of the artist, in Latin letters or (for the artists in KOREAN_NAMES) in Korean. */
  const isNamed = (row: { id: string; name: string }, whole: string) =>
    (ONE_LETTER.has(whole) ? ONE_LETTER.get(whole)!.id === row.id || plain(row.name) === whole : artistNamesOf(whole).includes(plain(row.name)));

  function rankArtists(q: string, rows: { id: string; name: string; genres: string | null; listens: number; remote?: number }[]) {
    const whole = plain(q);
    const seen = new Set<string>();
    return rows.filter((row) => row.name !== '' && !isPlaceholderArtist(row.name) && !seen.has(row.id) && seen.add(row.id))
      .sort((a, b) =>
        Number(b.id === ONE_LETTER.get(whole)?.id) - Number(a.id === ONE_LETTER.get(whole)?.id) || Number(isNamed(b, whole)) - Number(isNamed(a, whole))
        || (b.listens - a.listens) || (Number(b.genres !== null) - Number(a.genres !== null))
        || ((b.remote ?? 0) - (a.remote ?? 0)) || (a.name < b.name ? -1 : 1))
      // Two MusicBrainz entries with the same name look identical on screen: only the one with more known about it stays.
      .filter((row, i, all) => all.findIndex((other) => plain(other.name) === plain(row.name)) === i)
      .slice(0, MAX_ARTISTS_SHOWN).map(artistBrief);
  }

  /** Nothing is said when nothing speaks for any reading. */
  const told = (evidence: Evidence) => (Object.values(evidence).some((listens) => listens > 0) ? { evidence } : {});

  /** An artist that is known by this one letter stands before songs of that title. */
  const weighed = (q: string, evidence: Evidence): Evidence =>
    (ONE_LETTER.has(plain(q)) ? { ...evidence, artist: Math.max(evidence.artist, evidence.song) } : evidence);

  /** The songs in the order of what the query is for, and what speaks for it. */
  function songsFor(q: string, rows: SongRow[], alternative: string | null, hits: Hits | null = null) {
    const evidence = weighed(q, evidenceOf(q, rows, artistsNamed(plain(q)).length > 0));
    // What was typed says it all, or titles hold it as it is: no guess by the sound.
    const clear = evidence.both || evidence.song || evidence.artist || evidence.songStart;
    const heard = clear ? null : bySound(q);
    if (heard) evidence[heard.reading] = Math.max(1, heard.rows[0]!.listens ?? 0);
    const all = heard ? [...new Map([...heard.rows, ...rows].map((row) => [row.id, row])).values()] : rows;
    return { songs: rankSongs(q, all, alternative, readIntent(evidence).intent, heard?.rows.map((row) => row.id), hits), ...told(evidence) };
  }

  /** The ways to read a query as an artist that is known by exactly this name and a title: "비 깡", "하입보이 뉴진스", "뉴진스하입보이". */
  function artistAndTitle(q: string): { artist: ArtistRow; title: string }[] {
    const tokens = q.trim().split(/\s+/);
    if (tokens.length === 1) {
      const cut = cutOff(q, db);
      return cut ? artistsNamed(plain(cut.artist)).slice(0, 1).map((artist) => ({ artist, title: cut.title })) : [];
    }
    return [3, 2, 1].filter((n) => n < tokens.length).flatMap((n) => [
      { name: tokens.slice(0, n), title: tokens.slice(n) }, { name: tokens.slice(-n), title: tokens.slice(0, -n) },
    ]).flatMap(({ name, title }) => artistsNamed(plain(name.join(''))).slice(0, 1).map((artist) => ({ artist, title: title.join(' ') })));
  }

  /**
   * Songs whose title sounds like what was typed in Hangul ("하입보이" → Hype boy), closest first; with the name of the artist also
   * those of exactly this title, for the names that readingOf leaves out because they are one letter long.
   */
  function bySound(q: string): { reading: 'both' | 'song'; rows: SongRow[] } | null {
    for (const { artist, title } of artistAndTitle(q)) {
      const sound = soundsLike(title);
      const found = db.songsOfArtist(artist.id)
        .map((row) => ({ row, far: plainTitle(row.title) === plain(title) ? 0 : sound?.(titleOnly(row.title)) ?? 1 }))
        .filter(({ far }) => far <= SOUND_WITH_ARTIST);
      if (found.length) return { reading: 'both', rows: closest(found) };
    }
    const sound = soundsLike(q);
    if (!sound) return null;
    const limit = [...plain(q)].length >= LONG ? SOUND_ALONE_LONG : SOUND_ALONE;
    const found = db.latinTitles(SOUND_TITLES).map((row) => ({ row, far: sound(titleOnly(row.title)) })).filter(({ far }) => far <= limit);
    if (!found.length) return null;
    const best = closest(found);
    const full = db.getSongs(best.map((row) => row.id));
    return { reading: 'song', rows: best.flatMap((row) => full.get(row.id) ?? []) };
  }

  const titleOnly = (title: string) => title.replace(/[([].*?[)\]]/g, ' ').replace(/\s[-–—]\s.*$/, '').replace(/\s(feat|ft)\.?\s.*$/i, '');
  const closest = <T extends Pick<SongRow, 'id' | 'listens'>>(found: { row: T; far: number }[]): T[] =>
    found.sort((a, b) => Math.round((a.far - b.far) * 50) || (b.row.listens ?? 0) - (a.row.listens ?? 0) || (a.row.id < b.row.id ? -1 : 1))
      .slice(0, SOUND_SHOWN).map(({ row }) => row);

  /** Waits for work that never fails, but no longer than this. */
  async function within(work: Promise<void>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise<void>((resolve) => { timer = setTimeout(resolve, Math.max(0, ms)); })]).finally(() => clearTimeout(timer));
  }

  async function search(typed: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse> {
    const q = withAccents(spaced(withLatinTitle(typed)));
    if (!worthSearching(q, mode)) return { songs: [], artists: [] };
    const famousHere = bringFamous(q);
    // A known Korean artist name is asked for by its name in Latin letters; what is stored is searched with both.
    // A title and an artist without a space between them are looked for as two words. The services are asked that way only when
    // it is sure ("goosebumps" is no song of Goose): a long Korean name, or a stored song that fits.
    const named = withEnglishArtists(q);
    const cut = named === null ? cutOff(q, db) : null;
    const apart = cut && `${cut.title} ${cut.artist}`;
    const english = named ?? apart;
    const outsideQuery = named ?? (apart && (cut.korean || evidenceOf(q, localSongs(q, apart), false).both > 0) ? apart : q);
    const words = searchWords(q);
    // The service also matches on loose spellings and on single alias words ("hype boy" → Bob Dylan via "Boy Dylan",
    // "IU" → Kali Uchis), and its scores are relative (the first is always 100). An artist stays only if a word of the
    // query is in its name, or one of its names or aliases is the whole query ("jannabi" → 잔나비).
    const queryWords = [...new Set([...words, ...searchWords(outsideQuery)])].filter((word) => word.length >= 2);
    const wholeQueries = [plain(q), plain(outsideQuery)].filter((form) => form !== '');
    const namesQuery = (hit: { name: string; aliases?: string[] }) => {
      const own = plain(hit.name);
      // Word by word: "IU" must not match the middle of "Kali Uchis" or "Pastorius".
      const nameWords = searchWords(hit.name).filter((word) => word.length >= 2);
      const shares = nameWords.some((name) => queryWords.some((word) => name.startsWith(word) || word.startsWith(name)));
      if (own !== '' && (shares || wholeQueries.includes(own))) return true;
      return (hit.aliases ?? []).some((alias) => { const a = plain(alias); return a !== '' && wholeQueries.includes(a); });
    };
    // What is stored is found by any part of the name; a name that holds a word of the query only in its middle
    // ("iu" in "Kali Uchis") is dropped. A stored artist found by its Korean name stays.
    const midWord = (name: string) => !namesQuery({ name }) && queryWords.some((word) => plain(name).includes(word));
    const exact = artistsNamed(plain(q));
    const beginsWith = (row: ArtistRow) => row.search.split(' ').some((name) => name.startsWith(plain(q)));
    const localArtists = isOneLetter(q)
      ? (exact.length > 0 ? exact : db.searchArtists(words, 20).filter(beginsWith)).map((row) => ({ ...row, remote: 0 }))
      : [...exact, ...(famous?.accented(plain(q)) ?? []).flatMap(({ name }) => db.artistsNamed(plain(name))), ...db.searchArtists(words, 20), ...(english ? db.searchArtists(searchWords(english), 20) : [])]
      .filter((row) => !midWord(row.name))
      .map((row) => ({ ...row, remote: 0 }));
    if (mode === 'local') {
      return { ...songsFor(q, localSongs(q, english), english, famousHere), artists: rankArtists(q, localArtists) };
    }
    if (mode === 'songs') {
      let rows = localSongs(q, english);
      const started = performance.now();
      try {
        const hits = await outside<RecordingHit[]>('songs', outsideQuery,
          () => catalog.sources.searchRecordings(outsideQuery, { priority: 'user', signal }));
        db.addNamedSongs(hits);
        // Only now, so that the artist search, which asks the same service, went out before it.
        if (exact[0]) {
          const hitsHere = catalog.completeArtist(exact[0].id);
          if (!famousHere) await within(hitsHere, HITS_WAIT_MS - (performance.now() - started));
          rows = localSongs(q, english);
        }
        const ids = new Set(rows.map((row) => row.id));
        const extra = [...db.getSongs(hits.map((hit) => hit.id)).values()].filter((row) => !ids.has(row.id) && !row.meta_missing)
          .filter((row) => !isOneLetter(q) || readingOf(plain(q), row).songStart);
        rows = [...rows, ...extra];
        await catalog.loadListens(rows.map((row) => row.id), 'user', signal, true);
        rows = [...db.getSongs(rows.map((row) => row.id)).values()];
      } catch {
        // The services are out of reach: what we have stored is the answer.
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
      const answer = songsFor(q, rows, english, famousHere);
      if (answer.evidence?.both || answer.evidence?.song || answer.evidence?.artist || answer.evidence?.songStart) return { ...answer, artists: [] };
      // An artist is named and the rest fits no stored song: with the artist's best known songs at hand it may.
      const [named] = artistAndTitle(q);
      if (!named) return { ...answer, artists: [] };
      try {
        await catalog.topSongs(named.artist.id, ARTIST_SONGS, 'user', signal);
      } catch {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        return { ...answer, artists: [] };
      }
      return { ...songsFor(q, rows, english), artists: [] };
    }
    let found = localArtists;
    try {
      // The whole answer is stored; what fits this query is chosen each time.
      const hits = (await outside<ArtistHit[]>('artists', outsideQuery,
        () => catalog.sources.searchArtists(outsideQuery, { priority: 'user', signal })))
        .filter((hit) => hit.score >= MIN_ARTIST_SCORE && !isPlaceholderArtist(hit.name) && namesQuery(hit));
      for (const hit of hits) {
        const tags = genresFromTags(hit.tags);
        db.upsertArtist(hit.id, hit.name, tags.length > 0 ? tags : null);
      }
      const stored = db.getArtists(hits.map((hit) => hit.id));
      found = [...found, ...hits.flatMap((hit) => {
        const row = stored.get(hit.id);
        return row ? [{ ...row, listens: 0, remote: hit.score }] : [];
      })];
    } catch {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    }
    const artists = rankArtists(q, found);
    if (artists[0] && isNamed(artists[0], plain(q))) void catalog.completeArtist(artists[0].id);
    // An artist that only the outside service knew counts as well, and so does what the song search has stored meanwhile.
    return { songs: [], artists, ...told(weighed(q, evidenceOf(q, localSongs(q, english), artists.some((a) => isNamed(a, plain(q)))))) };
  }

  async function artistSongs(artistId: string, signal?: AbortSignal): Promise<SongBrief[]> {
    famous?.bring(db, artistId);
    const hits = (famous?.songs(artistId) ?? []).slice(0, ARTIST_SONGS).map((song) => song.id);
    // As many shipped songs as are shown: nothing to ask or wait for.
    const others = hits.length < ARTIST_SONGS ? await catalog.topSongs(artistId, ARTIST_SONGS, 'user', signal, true) : [];
    void catalog.completeArtist(artistId);
    const rows = db.getSongs([...hits, ...others]);
    const seen = new Set<string>();
    return [...hits, ...others].flatMap((id) => {
      const row = rows.get(id);
      const title = row && plainTitle(row.title);
      if (!row || !title || seen.has(title)) return [];
      seen.add(title);
      return [brief(row)];
    }).slice(0, ARTIST_SONGS);
  }

  const withSmall = createArtistList(catalog);
  function artists(genres: Taste['genres'], limit: number, small: readonly SmallGenreId[] = []): ArtistsResponse {
    if (small.length > 0) return withSmall(artists(genres, Infinity).artists, genres, small, limit);
    // Chosen genres, stronger first, then in the order of GENRES.
    const wanted = GENRES.map(({ id }) => id).filter((id) => genres[id]).sort((a, b) => genres[b]! - genres[a]!);
    const all = db.artistsWithSongs().filter((row) => row.name !== '' && !isPlaceholderArtist(row.name)).map((row) => {
      const own = parseGenres(row.genres);
      const fit = wanted.reduce((sum, genre) => sum + (own.includes(genre) ? genres[genre]! : 0), 0);
      return { row, fit, own };
    });
    // The genres of an artist stand in the order of how much they are its own. Its listens count for the first one in full, for the second
    // a quarter, for the third a ninth: Norah Jones, a little blues as well, does not stand before Muddy Waters.
    const known = ({ row, own }: (typeof all)[number], among: readonly GenreId[]) => {
      const place = own.findIndex((genre) => among.includes(genre));
      return row.listens / (place + 1 || 1) ** 2;
    };
    const order = (among: readonly GenreId[]) => (a: (typeof all)[number], b: (typeof all)[number]) =>
      b.fit - a.fit || known(b, among) - known(a, among) || b.row.listens - a.row.listens || (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0)
      || (a.row.id < b.row.id ? -1 : 1);
    all.sort(order(wanted));
    // Artists that fit come first; the rest follow by listens, so a short list is filled up.
    if (wanted.length < 2) return { artists: all.slice(0, limit).map(({ row }) => artistBrief(row)) };
    // One line per chosen genre in the order above; a genre of strength 2 gives two artists a round, strength 1 one.
    // An artist that fits several genres stands in several lines (and comes early in each, by its fit) but is taken once.
    const lines = wanted.map((genre) => ({ genre, items: all.filter((x) => x.own.includes(genre)).sort(order([genre])), next: 0 }));
    const taken = new Set<string>();
    const out: typeof all = [];
    let moved = true;
    while (out.length < limit && moved) {
      moved = false;
      for (const line of lines) {
        for (let k = 0; k < genres[line.genre]! && out.length < limit; k++) {
          while (line.next < line.items.length && taken.has(line.items[line.next]!.row.id)) line.next++;
          const item = line.items[line.next];
          if (!item) break;
          taken.add(item.row.id); out.push(item); line.next++; moved = true;
        }
      }
    }
    // Then the artists of no chosen genre, in the old order.
    for (const item of all) { if (out.length >= limit) break; if (!taken.has(item.row.id)) { taken.add(item.row.id); out.push(item); } }
    return { artists: out.map(({ row }) => artistBrief(row)) };
  }

  async function relatedArtists(artistId: string, signal?: AbortSignal): Promise<ArtistsResponse> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer that comes too late for the screen is still stored, for the graph and for the next visitor.
    const similar = await Promise.race([
      catalog.similarArtists(artistId, 'user', signal).catch(() => [] as string[]),
      new Promise<string[]>((resolve) => { timer = setTimeout(() => resolve([]), RELATED_WAIT_MS); }),
    ]).finally(() => clearTimeout(timer));
    const self = db.getArtists([artistId]).get(artistId);
    const names = new Set(self ? [plain(self.name)] : []);
    const found: ArtistBrief[] = [];
    const add = (row: { id: string; name: string; genres: string | null } | undefined) => {
      if (!row || row.id === artistId || row.name === '' || isPlaceholderArtist(row.name) || found.length >= RELATED_ARTISTS) return;
      const name = plain(row.name);
      if (names.has(name)) return;
      names.add(name);
      found.push(artistBrief(row));
    };
    const known = db.getArtists(similar);
    for (const id of similar) add(known.get(id));
    const own = parseGenres(self?.genres ?? null);
    if (found.length < RELATED_ARTISTS && own.length > 0) {
      const shared = (row: { genres: string | null }) => parseGenres(row.genres).filter((genre) => own.includes(genre)).length;
      db.artistsWithSongs().map((row) => ({ row, fit: shared(row) })).filter(({ fit }) => fit > 0)
        .sort((a, b) => b.fit - a.fit || b.row.listens - a.row.listens || (a.row.id < b.row.id ? -1 : 1))
        .forEach(({ row }) => add(row));
    }
    return { artists: found };
  }

  return { search, artistSongs, artists, relatedArtists };
}
