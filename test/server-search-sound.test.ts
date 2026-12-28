// @vitest-environment node
/** Titles typed as they sound ("하입보이" for "Hype boy"), and artists of one letter with a title ("비 깡"); on the shipped songs, without internet. */
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bootstrap } from '../server/db.ts';
import { ONE_LETTER } from '../server/search-intent.ts';
import { LONG, SOUND_ALONE, SOUND_ALONE_LONG, SOUND_WITH_ARTIST, soundsLike } from '../server/search-sound.ts';
import { createSearch } from '../server/search.ts';
import type { SearchService } from '../server/search.ts';
import { plain, plainTitle } from '../scripts/select.mjs';
import { readIntent } from '../src/core/index.ts';
import { addSong, setup, sid } from './server-world.ts';

const HANGUL_TITLES = JSON.parse(readFileSync(new URL('./fixtures/hangul-titles.json', import.meta.url), 'utf8')) as
  Record<'usual' | 'new' | 'fresh', string[][]> & { songs: string[] };

describe('the sound of a title', () => {
  it.each([
    ['하입보이', 'Hype Boy'], ['디토', 'Ditto'], ['어텐션', 'Attention'], ['슈퍼샤이', 'Super Shy'], ['러브다이브', 'LOVE DIVE'], ['버터', 'Butter'],
    ['다이너마이트', 'Dynamite'], ['보헤미안 랩소디', 'Bohemian Rhapsody'], ['블랙맘바', 'Black Mamba'], ['넥스트 레벨', 'Next Level'],
    ['예스터데이', 'Yesterday'], ['스멜스 라이크 틴 스피릿', 'Smells Like Teen Spirit'], ['깡', 'GANG'],
    // Silent letters, long vowels, letters that sound in several ways, short forms, letters read by their names.
    ['골든아워', 'golden hour'], ['쉐이프오브유', 'Shape of You'], ['새비지', 'Savage'], ['다이아몬즈', 'Diamonds'], ['미스터브라이트사이드', 'Mr. Brightside'], ['세븐링스', '7 rings'],
    ['사이언티스트', 'The Scientist'], ['디엠', 'DM'], ['배드가이', 'bad guy'],
  ])('%s is %s', (typed, title) => {
    expect(soundsLike(typed)!(title)).toBeLessThanOrEqual(typed.replace(/ /g, '').length >= LONG ? SOUND_ALONE_LONG : SOUND_ALONE);
  });

  it('a title that only resembles it is further away', () => {
    expect(soundsLike('하입보이')!('Happy')).toBeGreaterThan(SOUND_ALONE);
    expect(soundsLike('다이너마이트')!('Day ’n’ Nite')).toBeGreaterThan(SOUND_ALONE_LONG);
    expect(soundsLike('좋은날')!('Attention')).toBeGreaterThan(SOUND_WITH_ARTIST);
  });

  it('says nothing about other scripts and about too little to go by', () => {
    expect(soundsLike('hype boy')).toBeNull();
    expect(soundsLike('하입 boy')).toBeNull();
    expect(soundsLike('아이')).toBeNull();
    expect(soundsLike('디토')!('밤편지')).toBe(1);
  });
});

describe('a search by the sound', () => {
  let search: SearchService;
  let t: ReturnType<typeof setup>;
  beforeAll(async () => {
    const bootstrap = JSON.parse(readFileSync(new URL('../server/data/bootstrap.json', import.meta.url), 'utf8')) as Bootstrap;
    t = setup({ auto: true, bootstrap });
    const rain = ONE_LETTER.get('비')!;
    t.world.artistNames.set(rain.id, rain.name);
    Object.assign(addSong(t.world, 900, 900, { title: 'GANG', listens: 500 }), { artist: rain.name, artists: [{ id: rain.id, name: rain.name }] });
    Object.assign(addSong(t.world, 901, 901, { title: 'Rainism', listens: 900 }), { artist: rain.name, artists: [{ id: rain.id, name: rain.name }] });
    HANGUL_TITLES.songs.forEach((title, i) => addSong(t.world, 910 + i, 910 + i, { title, listens: 500 }));
    await t.catalog.loadSongs([sid(900), sid(901), ...HANGUL_TITLES.songs.map((_, i) => sid(910 + i))], 'user');
    t.world.down = true;
    search = createSearch(t.catalog);
  });
  const first = async (q: string) => {
    const answer = await search.search(q, 'local');
    return { title: answer.songs[0]?.title, artist: answer.songs[0]?.artist, intent: readIntent(answer.evidence ?? null).intent };
  };

  it.each(['하입보이', '하입 보이'])('%s finds the song and puts songs first', async (q) => {
    expect(await first(q)).toMatchObject({ title: 'Hype boy', intent: 'song' });
  });

  it.each(['뉴진스 하입보이', '하입보이 뉴진스', '뉴진스하입보이', 'newjeans 하입보이'])('%s: with the artist', async (q) => {
    expect(await first(q)).toMatchObject({ title: 'Hype boy', artist: 'NewJeans', intent: 'both' });
  });

  it('finds English titles written in Hangul, each first (test/fixtures/hangul-titles.json)', async () => {
    const same = (a: string, b: string) => [plain(a), plainTitle(a)].includes(plain(b));
    for (const set of ['usual', 'new', 'fresh'] as const) {
      const missed: string[] = [];
      for (const [q, title] of HANGUL_TITLES[set]) {
        const { songs } = await search.search(q!, 'local');
        if (!songs[0] || !same(songs[0].title, title!)) missed.push(`${q} (${title}): ${songs[0]?.title ?? 'nothing'}`);
      }
      expect(missed.length, missed.join('\n')).toBeLessThanOrEqual(1);
    }
  });

  it('does not take Korean words for English titles', async () => {
    const words = '사랑 바람 하늘 눈물 안녕 그대 오늘 내일 친구 겨울 가을 벚꽃엔딩 너의의미 비밀정원 빨간맛 소나기 거짓말 어머니 고마워 바다 나무 편지 시간 광화문에서 팔레트 애상 시작 산책 도깨비불 스토커 예뻤어'.split(' ');
    const wrong: string[] = [];
    for (const q of words) {
      const { songs } = await search.search(q, 'local');
      for (const s of songs) if (!/[가-힣]/.test(s.title + s.artist)) wrong.push(`${q}: ${s.title}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each(['비 깡', '깡 비'])('%s: an artist of one letter with a title', async (q) => {
    expect(await first(q)).toMatchObject({ title: 'GANG', artist: 'RAIN', intent: 'both' });
  });

  it('a word of one letter in a title is no artist', async () => {
    expect((await search.search('비 오는 날', 'local')).songs.map((s) => s.artist)).not.toContain('RAIN');
  });

  it('a title that is written in Hangul comes without guesses', async () => {
    const { songs } = await search.search('밤편지', 'local');
    expect(songs[0]!.title).toContain('밤편지');
    expect(songs.every((s) => /[가-힣]/.test(s.title + s.artist) || s.artist === 'IU')).toBe(true);
  });
});
