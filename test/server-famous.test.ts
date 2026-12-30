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
    expect((await search.artistSongs(aid(1))).map((s) => s.title)).toEqual(wanted);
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
