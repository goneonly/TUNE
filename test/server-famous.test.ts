// @vitest-environment node
// The shipped best known songs (server/famous.ts, data/famous.json): there with the first search, and without the services.
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFamous, packFamous } from '../server/famous.ts';
import type { Famous, PackedFamous } from '../server/famous.ts';
import { artistNamesOf, ONE_LETTER } from '../server/search-intent.ts';
import { createSearch } from '../server/search.ts';
import { isVariantSong } from '../server/variants.ts';
import { plain } from '../scripts/select.mjs';
import { addSong, aid, setup, sid } from './server-world.ts';

const artist = (n: number, name: string, titles: [string, number][]): Famous['artists'][number] => ({
  id: aid(n), name, songs: titles.map(([title, listeners], i) => ({ id: sid(n * 100 + i), title, artist: name, artists: [{ id: aid(n), name }], listens: 10 * listeners, listeners })),
});
const FILE: Famous = { collectedAt: '2026-12-31', artists: [artist(1, 'Epik High', [['Fan', 30], ['Run', 20], ['Fly', 10]]), artist(2, 'Coldplay', [['Yellow', 90]])] };

function world() {
  const t = setup();
  return { t, search: createSearch(t.catalog, createFamous(packFamous(FILE))) };
}

describe('the shipped best known songs', () => {
  it('are in the first answer from the store, without a request, by the Korean name and in Latin letters', async () => {
    for (const q of ['에픽하이', '에픽 하이', 'epik high']) {
      const { t, search } = world();
      const found = await search.search(q, 'local');
      expect(found.songs.map((s) => s.title)).toEqual(['Fan', 'Run', 'Fly']);
      expect(found.artists[0]!.name).toBe('Epik High');
      expect(t.callsTo('/')).toHaveLength(0);
    }
  });

  it('stand before other songs of the artist whose listeners the store does not know, and give the artist its name', async () => {
    const { t, search } = world();
    addSong(t.world, 5, 1, { title: 'Side Track', listens: 1_000_000 });
    t.db.setTopAt(aid(1), 1); // only its id is known
    await t.clock.until(t.catalog.loadSongs([sid(5)], 'user'));
    await t.clock.until(t.catalog.loadListens([sid(5)], 'user'));
    t.db.sqlite.exec(`UPDATE songs SET listeners = NULL; UPDATE artists SET name = '', search = ' '`);
    const found = await search.search('에픽하이', 'local');
    expect(found.songs.map((s) => s.title)).toEqual(['Fan', 'Run', 'Fly', 'Side Track']);
    expect(found.artists.map((a) => a.name)).toEqual(['Epik High']);
  });

  it('are found with a title too', async () => {
    const { search } = world();
    expect((await search.search('에픽하이 fly', 'local')).songs[0]!.title).toBe('Fly');
    expect((await search.search('yellow coldplay', 'local')).songs[0]!.title).toBe('Yellow');
  });

  it('stand in the order of the file, whatever their numbers are, also in the list of the artist', async () => {
    const t = setup();
    const file = { ...FILE, artists: [artist(1, 'Epik High', Array.from({ length: 12 }, (_, i) => [`Song ${i}`, 10 + i] as [string, number]))] };
    const search = createSearch(t.catalog, createFamous(packFamous(file)));
    const wanted = Array.from({ length: 10 }, (_, i) => `Song ${i}`);
    expect((await search.search('에픽하이', 'local')).songs.map((s) => s.title)).toEqual(wanted.slice(0, 8));
    expect((await t.clock.until(search.artistSongs(aid(1)))).map((s) => s.title)).toEqual(wanted);
  });

  it('do not come for a word that only happens to be the name of an artist', async () => {
    const { t, search } = world();
    await search.search('coldplay blues', 'local');
    expect(t.db.songCount()).toBe(0);
  });

  it('come into the store only when somebody looks for that artist', async () => {
    const { t, search } = world();
    await search.search('coldplay', 'local');
    expect(t.db.songCount()).toBe(1);
    await search.search('something else', 'local');
    expect(t.db.songCount()).toBe(1);
  });

  it('leave alone what the store knows already', async () => {
    const { t, search } = world();
    addSong(t.world, 100, 1, { title: 'Fan', listens: 777, listeners: 99 });
    await t.clock.until(t.catalog.loadSongs([sid(100)], 'user'));
    await t.clock.until(t.catalog.loadListens([sid(100)], 'user'));
    await search.search('에픽하이', 'local');
    expect(t.db.getSongs([sid(100)]).get(sid(100))).toMatchObject({ listens: 777, listeners: 99, meta_missing: 0 });
  });
});

describe('the shipped songs behind a name in Hangul or a title', () => {
  const rain = ONE_LETTER.get('비')!;
  const song = (n: number, id: string, name: string, title: string) => ({ id: sid(n), title, artist: name, artists: [{ id, name }], listens: 100, listeners: 10 });
  const file: Famous = { collectedAt: '2026-12-31', artists: [
    { id: rain.id, name: 'RAIN', songs: [song(1, rain.id, 'RAIN', 'Rainism'), song(2, rain.id, 'RAIN', '깡 (GANG)')] },
    { id: aid(1), name: 'Moss Garden', songs: [song(11, aid(1), 'Moss Garden', 'NO PAIN')], more: [song(12, aid(1), 'Moss Garden', '만약에'), song(13, aid(1), 'Moss Garden', '만약에 우리')], names: ['이끼정원'] },
    { id: aid(2), name: '이끼', songs: [song(21, aid(2), '이끼', '돌')] },
    { id: aid(3), name: '별', songs: [song(31, aid(3), '별', '12월 32일')] },
  ] };
  const open = () => { const t = setup(); return { t, search: createSearch(t.catalog, createFamous(packFamous(file))) }; };
  const titles = async (q: string) => (await open().search.search(q, 'local')).songs.map((s) => s.title);

  it('come for an artist of one letter with a title of it, in any order, and for nothing else', async () => {
    for (const q of ['비 깡', '깡 비']) expect((await titles(q))[0], q).toBe('깡 (GANG)');
    expect(await titles('별')).toEqual(['12월 32일']); // a name of one letter that is not in ONE_LETTER
    for (const q of ['비 오는 날', '비밀', '나비']) { const { t, search } = open(); await search.search(q, 'local'); expect(t.db.songCount(), q).toBe(0); }
  });

  it('come by a name that only the file knows', async () => {
    for (const q of ['이끼정원', '이끼 정원', 'moss garden']) {
      const found = await open().search.search(q, 'local');
      expect(found.songs.map((s) => s.title), q).toEqual(['NO PAIN']);
      expect(found.artists[0]!.name, q).toBe('Moss Garden');
    }
    expect((await titles('이끼정원 no pain'))[0]).toBe('NO PAIN');
    expect((await titles('이끼'))[0]).toBe('돌');
  });

  it('come for a title that is not among the best known ones only together with the artist', async () => {
    for (const q of ['이끼정원 만약에', '만약에 moss garden', '이끼정원만약에']) expect((await titles(q))[0], q).toBe('만약에');
    const { t, search } = open();
    await search.search('이끼정원', 'local');
    await search.search('만약에', 'local');
    expect(t.db.songCount()).toBe(1);
    expect((await t.clock.until(search.artistSongs(aid(1)))).map((s) => s.title)).toEqual(['NO PAIN']);
  });

  it('are packed and unpacked without a loss, and an artist without them stays as short as before', () => {
    const packed = packFamous(file);
    expect(packed.artists.map((one) => one.length)).toEqual([3, 4, 3, 3]);
    expect(createFamous(packed).names()).toEqual([{ name: 'Moss Garden', names: ['이끼정원'] }]);
  });
});

describe('a shipped artist under another name', () => {
  const act = (n: number, name: string, titles: [string, number][], credit = name) => {
    const one = artist(n, name, titles);
    return { ...one, songs: one.songs.map((song) => ({ ...song, artist: credit, artists: [{ id: aid(n), name: credit }] })) };
  };
  const twoCredits = artist(5, '東方神起', [['Share The World', 90], ['Catch Me', 60], ['Purple Line', 50]]);
  twoCredits.songs = twoCredits.songs.map((song) => (song.title === 'Catch Me' ? song : { ...song, artist: 'Tohoshinki', artists: [{ id: aid(5), name: 'Tohoshinki' }] }));
  const file: Famous = { collectedAt: '2026-12-31', artists: [
    act(1, 'Bob Marley & The Wailers', [['Three Little Birds', 900], ['Could You Be Loved', 800], ['Redemption Song', 100]]), act(2, 'Bob Marley', [['Sun Is Shining', 200], ['Could You Be Loved?', 150]]),
    act(3, 'ROSÉ', [['APT.', 70], ['Messy', 60]]), act(4, 'Blue Öyster Cult', [['Godzilla', 40]]), twoCredits,
    act(6, 'Echo & the Bunnymen', [['The Cutter', 30]]), act(7, 'Simon & Garfunkel', [['America', 30]]),
    act(8, 'Selena Gomez & the Scene', [['Naturally', 50]]), act(10, 'Selena Gomez', [['Come & Get It', 20]]),
  ] };
  const look = async (q: string) => {
    const t = setup();
    t.db.addNamedSongs([{ id: sid(900), title: 'Rose Garden', artist: 'Someone', artists: [{ id: aid(90), name: 'Someone' }] }]);
    const found = await createSearch(t.catalog, createFamous(packFamous(file))).search(q, 'local');
    return { songs: found.songs.map((s) => s.title), artists: found.artists.map((a) => a.name) };
  };

  it('the leader has the songs with the band too, every title once; the band comes first only when it is far better known', async () => {
    expect((await look('bob marley')).songs).toEqual(['Three Little Birds', 'Could You Be Loved', 'Sun Is Shining', 'Redemption Song']);
    expect((await look('bob marley redemption song')).songs[0]).toBe('Redemption Song');
    expect((await look('selena gomez')).songs).toEqual(['Come & Get It', 'Naturally']);
    for (const q of ['echo', 'simon']) expect((await look(q)).songs, q).toEqual([]);
  });

  it('every spelling of the credit counts the same', async () => {
    for (const q of ['동방신기', 'tohoshinki', 'tvxq', '東方神起']) expect((await look(q)).songs, q).toEqual(['Share The World', 'Catch Me', 'Purple Line']);
  });

  it('is found without its accents; one word alone may mean something else', async () => {
    expect(await look('blue oyster cult')).toEqual({ songs: ['Godzilla'], artists: ['Blue Öyster Cult'] });
    for (const q of ['apt rose', 'rose apt']) expect((await look(q)).songs[0], q).toBe('APT.');
    const rose = await look('rose');
    expect(rose.artists).toContain('ROSÉ');
    expect(rose.songs[0]).toBe('Rose Garden');
    expect(rose.songs).toContain('APT.');
  });
});

describe('famous.json', () => {
  const data = JSON.parse(readFileSync(new URL('../server/data/famous.json', import.meta.url), 'utf8')) as PackedFamous;
  const famous = createFamous(data);

  it('has at most thirty songs per artist, no remixes, every id once', () => {
    const ids = data.artists.flatMap(([, , songs]) => songs.map(([id]) => id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(data.artists.map(([id]) => id)).size).toBe(data.artists.length);
    for (const [id] of data.artists) {
      const songs = famous.songs(id);
      expect(songs.length).toBeGreaterThan(0);
      expect(songs.length).toBeLessThanOrEqual(30);
      expect(songs.every((s) => s.artists[0]!.id === id && !isVariantSong(s))).toBe(true);
    }
  });

  it('has further songs that are not among the thirty, and names in Hangul', () => {
    const ids = data.artists.flatMap(([, , songs, extra]) => [...songs, ...(extra?.more ?? [])].map(([id]) => id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, name, , extra] of data.artists) {
      expect(extra === undefined || Boolean(extra.more?.length || extra.names?.length), name).toBe(true);
      expect((extra?.names ?? []).every((korean) => /\p{Script=Hangul}/u.test(korean) && plain(korean) !== plain(name)), name).toBe(true);
    }
  });

  it('knows Korean artists that few people of the sample listen to, whose titles are not in Hangul, or that sing with one letter', () => {
    const search = createSearch(setup().catalog, famous);
    return Promise.all(([
      ['실리카겔', 'NO PAIN'], ['장범준', '흔들리는 꽃들 속에서'], ['이적 다행이다', '다행이다'], ['태연 만약에', '만약에'], ['비 깡', '깡'], ['요네즈 켄시', 'Lemon'], ['米津玄師', 'Lemon'],
    ] as const).map(async ([q, title]) => {
      const found = (await search.search(q, 'local')).songs.map((s) => s.title);
      expect(q.includes(' ') && !q.startsWith('요') ? found.slice(0, 1) : found, q).toEqual(expect.arrayContaining([expect.stringContaining(title)]));
    }));
  });

  it('knows well-known artists by the names people type, with songs that everybody expects', () => {
    const first = (q: string, n: number) => {
      const id = ONE_LETTER.get(q)?.id ?? famous.named(artistNamesOf(plain(q)))[0];
      return id ? famous.songs(id).slice(0, n).map((s) => s.title) : [];
    };
    expect(first('에픽하이', 4)).toEqual(expect.arrayContaining(['Fan', 'Run', 'Fly']));
    expect(first('에픽하이', 30).some((title) => title.includes('우산'))).toBe(true);
    expect(first('방탄소년단', 3)).toEqual(expect.arrayContaining(['Dynamite', 'Butter']));
    expect(first('아이유', 10).some((title) => ['좋은 날', 'Good Day'].includes(title))).toBe(true);
    expect(first('nirvana', 5)).toContain('Smells Like Teen Spirit');
    expect(first('ed sheeran', 5)).toContain('Shape of You');
    for (const q of ['beyonce', 'bjork', '비욘세', '동방신기', '로이킴', 'the cure', '뮤즈', '에미넴']) expect(first(q, 1), q).toHaveLength(1);
    expect(first('lady gaga', 5)).toContain('Bad Romance');
    expect(first('daft punk', 30).some((title) => title.startsWith('Get Lucky'))).toBe(true);
    expect(first('queen', 5)).toContain('Bohemian Rhapsody');
    for (const q of ['비', '넬', '빈지노', '잔나비', '혁오', '볼빨간사춘기', '박효신', '성시경', '자우림', '빅뱅', '소녀시대', '다비치', '백예린', '원더걸스']) expect(first(q, 1), q).toHaveLength(1);
  });
});
