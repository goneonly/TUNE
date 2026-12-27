// @vitest-environment node
/** What a search is for: 55 queries with the right answer (test/fixtures/search-queries.json), on the shipped songs, without internet. */
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { plain, plainTitle } from '../scripts/select.mjs';
import type { Bootstrap } from '../server/db.ts';
import { artistNameOf, bothInPart, cutOff, namesOfCredit, ONE_LETTER, readingOf } from '../server/search-intent.ts';
import { createSearch } from '../server/search.ts';
import type { SearchService } from '../server/search.ts';
import { mergeEvidence, NO_EVIDENCE, readIntent } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

interface Query { q: string; kind: 'song' | 'artist' | 'both' | 'unsure'; first?: 'song' | 'artist'; song?: [string, string]; artist?: string }
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
const QUERIES = read<Query[]>('./fixtures/search-queries.json');

/** Songs that are not shipped, and the listens of those that decide (as ListenBrainz had them in December 2026, rounded). */
const EXTRA: [title: string, artist: string, listens: number][] = [
  ['Karma Police (cover)', 'Someone', 9_000_000], ['Cuba', 'Karma Police', 900], ['Weekend', 'Mac Miller feat. Miguel', 41_000], ['Prom', 'Weekend', 3000],
  ['Dua Lipa', 'Jack Harlow', 9600], ['Levitating', 'Dua Lipa', 900_000], ['Post Malone', 'Sam Feldt feat. RANI', 26_000], ['Circles', 'Post Malone', 800_000],
  ['The Cure', 'Lady Gaga', 35_000], ['Boys Don’t Cry', 'The Cure', 1_500_000], ['Boston', 'Augustana', 90_000], ['봄날', '다른 가수', 10],
  ['Dynamite', 'Taio Cruz', 5000], ['Bohemian Rhapsody', 'Some Orchestra', 100],
];
const LISTENS: Record<string, number> = {
  'Karma Police|Radiohead': 3_900_000, 'Creep|Radiohead': 2_900_000, 'More Than a Feeling|Boston': 700_000, 'Weekend|TAEYEON': 18_000, 'Dynamite|BTS': 90_000,
  '봄날|BTS': 22_000, '밤편지|IU': 2000, 'Bohemian Rhapsody|Queen': 4_000_000, 'Hype boy|NewJeans': 60_000,
};

async function store(): Promise<{ t: Setup; search: SearchService }> {
  const bootstrap = read<Bootstrap>('../server/data/bootstrap.json');
  const t = setup({ auto: true, bootstrap });
  EXTRA.forEach(([title, name, listens], i) => {
    const main = name.split(' feat. ')[0]!;
    const known = [...t.world.artistNames].find(([, other]) => other === main)?.[0] ?? aid(700 + i);
    t.world.artistNames.set(known, main);
    const song = addSong(t.world, 700 + i, 700 + i, { title, listens });
    Object.assign(song, { artist: name, artists: [{ id: known, name: main }] });
  });
  const ids = EXTRA.map((_, i) => sid(700 + i));
  await t.catalog.loadSongs(ids, 'user');
  await t.catalog.loadListens(ids, 'user');
  t.db.setListens(bootstrap.songs.map((s) => [s.id, LISTENS[`${s.title}|${s.artist}`] ?? 100] as const), t.clock.now());
  t.world.down = true; // from here on nothing but the store answers
  return { t, search: createSearch(t.catalog) };
}

let t: Setup;
let search: SearchService;
beforeAll(async () => { ({ t, search } = await store()); });

/** The answer with its reading, as src/ui/search.ts orders the two groups. */
async function firstRows(q: string) {
  const answer = await search.search(q, 'local');
  const { intent, first } = readIntent(mergeEvidence([answer.evidence]));
  return { intent, first, ...answer };
}
const isSong = ([title, artist]: [string, string]) => (s: { title: string; artist: string }) => plainTitle(s.title) === plain(title) && s.artist === artist;

describe('the reading of a query', () => {
  it('has at least 40 labelled queries of every kind, Korean and English', () => {
    expect(QUERIES.length).toBeGreaterThanOrEqual(40);
    for (const kind of ['song', 'artist', 'both', 'unsure']) expect(QUERIES.filter((x) => x.kind === kind).length).toBeGreaterThanOrEqual(5);
    expect(new Set(QUERIES.map((x) => x.q)).size).toBe(QUERIES.length);
  });

  it.each(QUERIES.map((x) => [x.q, x.kind, x] as const))('%s: %s', async (q, kind, want) => {
    const got = await firstRows(q);
    expect(got.intent).toBe(kind);
    if (kind === 'song' || kind === 'both') {
      expect(got.first).toBe('songs');
      expect(got.songs[0]).toSatisfy(isSong(want.song!));
    } else if (kind === 'artist') {
      expect(got.first).toBe('artists');
      expect(got.artists[0]!.name).toBe(want.artist);
      // Then the songs of that artist.
      expect(got.songs.length).toBeGreaterThan(0);
      expect(namesOfCredit(got.songs[0]!.artist)).toContain(plain(want.artist!));
    } else {
      expect(got.first).toBe(want.first === 'song' ? 'songs' : 'artists');
      expect(got.artists.map((a) => a.name)).toContain(want.artist);
      expect(got.songs.some(isSong(want.song!))).toBe(true);
    }
  });

  it('is the same whichever word comes first', async () => {
    for (const [a, b] of [['밤편지 아이유', '아이유 밤편지'], ['creep radiohead', 'radiohead creep'], ['hype boy 뉴진스', '뉴진스 hype boy']] as const) {
      const [x, y] = [await search.search(a, 'local'), await search.search(b, 'local')];
      expect(x.songs[0]).toEqual(y.songs[0]);
      expect(x.evidence!.both).toBe(y.evidence!.both);
    }
  });

  it('a title with a part of the name of its artist: that song first, but never before a song that is named so', async () => {
    const { t: own, search: mine } = await store();
    const add = async (n: number, title: string, artist: string, listens: number) => {
      own.world.down = false;
      own.world.artistNames.set(aid(n), artist);
      addSong(own.world, n, n, { title, listens });
      await own.catalog.loadSongs([sid(n)], 'user');
      await own.catalog.loadListens([sid(n)], 'user');
      own.world.down = true;
    };
    await add(800, 'Blinding Lights', 'The Weeknd', 900_000);
    await add(801, 'Take Five', 'Dave Brubeck Quartet', 80_000);
    await add(802, 'Dancing', 'Queen Someone', 9_000_000);
    await add(803, 'Fly', 'Epik High', 5000);
    for (const [q, title] of [['blinding lights weeknd', 'Blinding Lights'], ['weeknd blinding lights', 'Blinding Lights'], ['brubeck take five', 'Take Five'], ['에픽하이 fly', 'Fly'], ['dancing queen', 'Dancing Queen']] as const) {
      const answer = await mine.search(q, 'local');
      expect(readIntent(answer.evidence ?? null).first).toBe('songs');
      expect(answer.songs[0]!.title).toBe(title);
    }
    expect(bothInPart('wonderwall acoustic', { title: 'Wonderwall', artist: 'Acoustic Covers' })).toBe(false);
  });

  it('says nothing when nothing speaks for any reading', async () => {
    expect(await search.search('zzz qqq', 'local')).toEqual({ songs: [], artists: [] });
  });
});

describe('the parts of the reading', () => {
  it('one song: the title, the artist, both in any order, or the beginning', () => {
    const song = { title: '밤편지 (Through the Night)', artist: 'IU' };
    const at = (q: string) => Object.entries(readingOf(plain(q), song)).filter(([, yes]) => yes).map(([key]) => key);
    expect(at('밤편지')).toEqual(['song', 'songStart']);
    expect(at('아이유')).toEqual(['artist', 'artistStart']);
    expect(at('밤편지 IU')).toEqual(['both']);
    for (const q of ['아이유 밤편지', '밤편지아이유', 'iu밤편', '밤편 아이유']) expect(at(q)).toContain('both');
    expect(at('아이유 밤')).not.toContain('both'); // one letter of a title says too little
    expect(at('아이유 노래')).not.toContain('both');
  });

  it('knows short and Korean names', () => {
    expect(artistNameOf('방탄')).toBe('bts');
    expect(artistNameOf('라디오헤드')).toBe('radiohead');
    expect(artistNameOf('queen')).toBe('queen');
    expect(namesOfCredit('IU feat. SUGA')).toEqual(expect.arrayContaining(['iu', '아이유', 'suga']));
  });

  it('cuts a query without spaces where a known name stands at an end', () => {
    expect(cutOff('아이유밤편지', t.db)).toEqual({ artist: 'IU', title: '밤편지', korean: true });
    expect(cutOff('newjeansditto', t.db)).toMatchObject({ artist: 'NewJeans', title: 'ditto' });
    expect(cutOff('아이유 밤편지', t.db)).toBeNull();
    expect(cutOff('아이유', t.db)).toBeNull();
  });

  it('the more known one comes first; answers that come later add what they know', () => {
    const e = (part: Partial<typeof NO_EVIDENCE>) => ({ ...NO_EVIDENCE, ...part });
    expect(readIntent(e({ song: 5, artist: 9 }))).toEqual({ intent: 'unsure', first: 'artists' });
    expect(readIntent(e({ song: 9, artist: 5 }))).toEqual({ intent: 'unsure', first: 'songs' });
    expect(readIntent(e({ song: 9, artist: 5, both: 1 }))).toEqual({ intent: 'both', first: 'songs' });
    expect(readIntent(e({ songStart: 2, artistStart: 1 }))).toEqual({ intent: 'unsure', first: 'songs' });
    expect(readIntent(null)).toEqual({ intent: 'unsure', first: 'artists' });
    expect(readIntent(mergeEvidence([undefined, e({ song: 3 }), e({ artist: 7 })]))).toEqual({ intent: 'unsure', first: 'artists' });
  });
});

describe('what the services are asked', () => {
  it('one request each, as before; two words for a query without spaces only when that is sure', async () => {
    const { t: own, search: mine } = await store();
    own.world.down = false;
    const asked = async (q: string) => {
      const before = own.callsTo('recording-search').length;
      await mine.search(q, 'songs');
      const calls = own.callsTo('recording-search').slice(before);
      expect(calls).toHaveLength(1);
      return (calls[0]!.body as { query: string }[])[0]!.query;
    };
    expect(await asked('아이유밤편지')).toBe('밤편지 IU');
    expect(await asked('newjeansditto')).toBe('ditto NewJeans');
    expect(await asked('방탄 봄날')).toBe('BTS 봄날');
    expect(await asked('queensomething')).toBe('queensomething');
  });
});

describe('names that were missing', () => {
  /** A store with these songs besides the shipped ones: [title, credit, artist id, listens]. */
  async function withSongs(songs: [string, string, string, number][]) {
    const { t: own, search: mine } = await store();
    own.world.down = false;
    songs.forEach(([title, name, id, listens], i) => {
      own.world.artistNames.set(id, name);
      Object.assign(addSong(own.world, 900 + i, 900 + i, { title, listens }), { artist: name, artists: [{ id, name }] });
    });
    const ids = songs.map((_, i) => sid(900 + i));
    await own.catalog.loadSongs(ids, 'user');
    await own.catalog.loadListens(ids, 'user');
    own.world.down = true;
    return { own, mine, ids };
  }
  const RAIN = ONE_LETTER.get('비')!.id;

  it('비 is the singer Rain, not every name with that letter; another Rain is not meant', async () => {
    const { mine } = await withSongs([
      ['GANG', 'RAIN', RAIN, 50], ['비', '폴킴', aid(901), 9000], ['비밀', '권은비', aid(902), 8000], ['Door', '권은비', aid(902), 7000], ['She', '잔나비', aid(903), 9000],
      ['Lemon Tree', 'Rain', aid(904), 90_000],
    ]);
    for (const mode of ['local', 'songs', 'artists'] as const) {
      const answer = await mine.search('비', mode);
      expect(readIntent(answer.evidence ?? null).first).toBe('artists');
      if (mode !== 'songs') expect(answer.artists.map((a) => a.id)).toEqual([RAIN]);
      if (mode !== 'artists') expect(answer.songs.map((s) => s.title)).toEqual(['비', 'GANG', '비밀']);
    }
  });

  it('an artist known by one letter is offered before anything of it is stored; the letter in a longer query is a word', async () => {
    expect((await search.search('비', 'local')).artists).toEqual([{ id: RAIN, name: 'RAIN', genres: [] }]);
    expect((await search.search('퀸', 'local')).artists[0]!.name).toBe('Queen');
    expect((await search.search('비 오는 날', 'local')).artists).toEqual([]);
  });

  it('any other letter finds names and titles that begin with it, an exact name alone', async () => {
    const { mine } = await withSongs([['Heart Attack', '츄', aid(905), 10], ['빗츄', '다른 가수', aid(906), 500], ['꽃비', '꽃잎 밴드', aid(907), 5]]);
    const chuu = await mine.search('츄', 'local');
    expect(chuu.artists.map((a) => a.name)).toEqual(['츄']);
    expect(chuu.songs.map((s) => s.title)).toEqual(['Heart Attack']);
    const flower = await mine.search('꽃', 'local');
    expect(flower.artists.map((a) => a.name)).toEqual(['꽃잎 밴드']);
    expect(flower.songs.every((s) => s.title.startsWith('꽃'))).toBe(true);
  });

  it('다이나믹 듀오, 다듀 and 빈지노 by name and with a song, also without a space', async () => {
    const { mine } = await withSongs([['BAAAM', 'Dynamic Duo', aid(910), 40], ['Aqua Man', 'Beenzino', aid(911), 60], ['Break', 'Beenzino', aid(911), 50], ['Aquaman', 'Somebody', aid(912), 9000]]);
    for (const [q, name] of [['다이나믹 듀오', 'Dynamic Duo'], ['다이나믹듀오', 'Dynamic Duo'], ['다듀', 'Dynamic Duo'], ['빈지노', 'Beenzino']] as const) {
      const answer = await mine.search(q, 'local');
      expect(readIntent(answer.evidence ?? null)).toEqual({ intent: 'artist', first: 'artists' });
      expect(answer.artists[0]!.name).toBe(name);
      expect(answer.songs[0]!.artist).toBe(name);
    }
    for (const [q, title] of [['다듀 baaam', 'BAAAM'], ['baaam 다이나믹 듀오', 'BAAAM'], ['빈지노 break', 'Break'], ['빈지노 아쿠아맨', 'Aqua Man'], ['아쿠아맨 빈지노', 'Aqua Man'], ['빈지노아쿠아맨', 'Aqua Man']] as const) {
      const answer = await mine.search(q, 'local');
      expect(readIntent(answer.evidence ?? null).intent).toBe('both');
      expect(answer.songs[0]!.title).toBe(title);
    }
  });

  it('혁오 is stored in Hangul but credited in Latin letters: both ways find the song, with one request', async () => {
    const { own, mine } = await withSongs([['TOMBOY', '혁오', aid(920), 90], ['위잉위잉', 'hyukoh', aid(920), 70]]);
    own.world.artistNames.set(aid(920), '혁오');
    for (const q of ['혁오 위잉위잉', '위잉위잉 혁오', '혁오위잉위잉']) expect((await mine.search(q, 'local')).songs[0]!.title).toBe('위잉위잉');
    own.world.down = false;
    const before = own.callsTo('recording-search').length;
    await mine.search('혁오 위잉위잉', 'songs');
    await mine.search('빈지노 아쿠아맨', 'songs');
    expect(own.callsTo('recording-search').slice(before).map((c) => (c.body as { query: string }[])[0]!.query)).toEqual(['hyukoh 위잉위잉', 'Aqua Man Beenzino']);
  });
});
