// Sign-up taste: onboarding docs, chapters 3 and 4.
import { describe, expect, it } from 'vitest';
import {
  createRecommender, DEFAULT_SETTINGS, eraOf, ERAS, erasForBirthYear, genresOf, GENRES, mainArtist, MAX_ARTISTS, ME,
  NO_TASTE, vectorizeTags,
} from '../src/core';
import type { Dataset, GenreId, Strength, Taste, TasteSong } from '../src/core';
import { mainArtists } from './artists';
import songs from './fixtures/songs.json';

const dataset = songs as unknown as Dataset;
const rec = createRecommender(dataset);
const taste = (part: Partial<Taste>): Taste => ({ ...NO_TASTE, ...part });
const tasteSongs = (t: Taste) => rec.recommend(t, [], DEFAULT_SETTINGS).tasteSongs;
const artistOf = (id: string) => rec.songs.get(id)!.artists[0]!.name;
const artistIdOf = (id: string) => rec.songs.get(id)!.artists[0]!.id;
const artistsByCount = mainArtists(dataset);
/** Taste.artists for chosen artist names; the fixture has no two artists with the same name. */
const idOf = (name: string) => artistsByCount.find((a) => a.name === name)!.id;
const choose = (names: readonly string[], strength: Strength = 1): Taste['artists'] =>
  Object.fromEntries(names.map((name) => [idOf(name), strength]));
const tagsOf = (id: string) => rec.songs.get(id)!.tags.map((t) => t.name);
/** The genres of the collected sample. Blues and J-pop came later, with songs of their own: test/more-genres.test.ts. */
const SAMPLED = GENRES.filter(({ id }) => id !== 'blues' && id !== 'jpop');
const tagsFor = (id: GenreId): readonly string[] => GENRES.find((g) => g.id === id)!.tags;

describe('genres', () => {
  const inData = new Set(dataset.nodes.flatMap((s) => s.tags.map((t) => t.name)));

  it('every song belongs to at least one genre', () => {
    const grouped = new Set<string>(GENRES.flatMap((g) => g.tags));
    expect(dataset.nodes.filter((s) => !s.tags.some((t) => grouped.has(t.name))).map((s) => s.title)).toEqual([]);
  });

  it('uses only tags that exist in the data', () => {
    expect(SAMPLED.flatMap((g) => g.tags).filter((tag) => !inData.has(tag))).toEqual([]);
  });

  it.each(SAMPLED.map((g) => g.id))('%s alone gives its own songs and five recommendations', (id) => {
    const { tasteSongs: chosen, recommendations } = rec.recommend(taste({ genres: { [id]: 1 } }), [], DEFAULT_SETTINGS);
    expect(chosen.length).toBeGreaterThanOrEqual(3); // country has only a few typical songs in the data
    for (const s of chosen) {
      expect(tagsOf(s.id).some((tag) => tagsFor(id).includes(tag))).toBe(true);
      expect(s.reasons).toEqual({ genres: [id], artist: null, era: null });
    }
    expect(recommendations).toHaveLength(5);
  });

  it.each<GenreId>(['jazz', 'kpop', 'metal', 'hiphop', 'reggae'])('%s alone recommends only that genre', (id) => {
    for (const { id: song } of rec.recommend(taste({ genres: { [id]: 1 } }), [], DEFAULT_SETTINGS).recommendations) {
      expect(tagsOf(song).some((tag) => tagsFor(id).includes(tag))).toBe(true);
    }
  });

  it('a genre liked very much gets a larger share', () => {
    const share = (genres: Taste['genres']) => tasteSongs(taste({ genres }))
      .filter((s) => s.reasons.genres.includes('jazz')).reduce((sum, s) => sum + s.share, 0);
    expect(share({ jazz: 2, metal: 1 })).toBeGreaterThan(share({ jazz: 1, metal: 1 }));
    expect(share({ jazz: 1, metal: 1 })).toBeGreaterThan(share({ jazz: 1, metal: 2 }));
  });
});

describe('eras', () => {
  it('reads the decade of a release date', () => {
    expect(['1959-08-17', '1979', '1980-01', '1999', '2000', '2019-12-31', '2023'].map(eraOf))
      .toEqual(['1970s', '1970s', '1980s', '1990s', '2000s', '2010s', '2020s']);
    expect([null, '', 'soon'].map(eraOf)).toEqual([null, null, null]);
  });

  it('preselects the eras of the ages 10 to 19', () => {
    expect(erasForBirthYear(1995)).toEqual(['2000s', '2010s']); // 2005 - 2014
    expect(erasForBirthYear(1990)).toEqual(['2000s']); // 2000 - 2009
    expect(erasForBirthYear(1960)).toEqual(['1970s']);
    expect(erasForBirthYear(2012)).toEqual(['2020s']); // 2022 - 2031
    for (const year of [null, NaN, 2024]) expect(erasForBirthYear(year)).toEqual([]);
  });

  it('a matching era raises the score by half, and no era changes nothing', () => {
    const score = (eras: Taste['eras']) => new Map(tasteSongs(taste({ genres: { metal: 1 }, eras })).map((s) => [s.id, s]));
    const plain = score([]);
    const eighties = score(['1980s']);
    expect([...eighties.values()].some((s) => s.reasons.era === '1980s')).toBe(true);
    for (const [id, s] of eighties) {
      const matches = eraOf(rec.songs.get(id)!.releaseDate) === '1980s';
      expect(s.reasons.era).toBe(matches ? '1980s' : null);
      expect(s.score).toBeCloseTo(plain.get(id)!.score * (matches ? 1.5 : 1), 12);
    }
  });

  it('an era without a genre or artist chooses nothing', () => {
    const result = rec.recommend(taste({ eras: ERAS.map((e) => e.id) }), [], DEFAULT_SETTINGS);
    expect(result).toMatchObject({ tasteSongs: [], recommendations: [], tasteWeight: 0 });
  });
});

describe('artists', () => {
  it('chosen artists come first, even outside the chosen genres', () => {
    const chosen = tasteSongs(taste({ genres: { jazz: 2 }, artists: { [idOf('IU')]: 1, [idOf('Kendrick Lamar')]: 2 } }));
    expect(chosen.slice(0, 4).map((s) => artistOf(s.id))).toEqual(['Kendrick Lamar', 'Kendrick Lamar', 'IU', 'IU']);
    expect(chosen.slice(0, 4).map((s) => s.reasons.artist)).toEqual(['Kendrick Lamar', 'Kendrick Lamar', 'IU', 'IU']);
    expect(chosen.slice(4).every((s) => s.reasons.artist === null)).toBe(true);
  });

  it('takes at most two songs per artist', () => {
    const threeSongs = artistsByCount.filter((a) => a.songCount === 3).map((a) => a.name);
    expect(threeSongs).toContain('NewJeans');
    const chosen = tasteSongs(taste({ genres: { kpop: 1 }, artists: choose(['NewJeans'], 2) }));
    expect(chosen.filter((s) => artistOf(s.id) === 'NewJeans')).toHaveLength(2);
  });

  it('shows every chosen artist before anyone gets a second song', () => {
    const names = artistsByCount.filter((a) => a.songCount > 1).slice(0, 10).map((a) => a.name);
    const chosen = tasteSongs(taste({ genres: { jazz: 1 }, artists: choose(names) }));
    expect(chosen).toHaveLength(12);
    expect(new Set(chosen.map((s) => artistOf(s.id)))).toEqual(new Set(names));
  });

  it('ignores unknown artists, also names that every object has', () => {
    const base = taste({ genres: { jazz: 1 } });
    const odd = { ...base, artists: { nobody: 2, toString: 1 } as Taste['artists'] };
    expect(rec.recommend(odd, [], DEFAULT_SETTINGS)).toEqual(rec.recommend(base, [], DEFAULT_SETTINGS));
  });

  it('finds the main artist of a credit', () => {
    expect(mainArtist('Post Malone feat. Quavo')).toBe('Post Malone');
    expect(mainArtist('Gorillaz featuring Shaun Ryder')).toBe('Gorillaz');
    expect(mainArtist('K/DA feat. Madison Beer & Kim Petras')).toBe('K/DA');
  });

  it('counts a credited artist too: IU on a song by someone else makes it a taste song of IU', () => {
    const featured = dataset.nodes.find((n) => n.artists.length > 1 && n.artists[0]!.name === 'Post Malone')!;
    const guest = featured.artists[1]!;
    const chosen = tasteSongs(taste({ artists: { [guest.id]: 2 } }));
    expect(chosen.map((s) => s.id)).toContain(featured.id);
    expect(chosen.find((s) => s.id === featured.id)!.reasons.artist).toBe(guest.name);
  });

  it('names the genres of a tag vector, best first, and none for an empty one', () => {
    expect(genresOf(new Map())).toEqual([]);
    const soWhat = dataset.nodes.find((n) => n.title === 'So What')!;
    const tags = vectorizeTags(dataset.nodes).get(soWhat.id)!;
    expect(genresOf(tags)[0]).toBe('jazz');
    expect(genresOf(new Map([['k-pop', 1 + Math.log(5)]]))[0]).toBe('kpop');
  });
});

describe('every choice is represented', () => {
  const allGenres = Object.fromEntries(SAMPLED.map((g) => [g.id, 1])) as Taste['genres'];
  const represented = (chosen: TasteSong[]) => new Set(chosen.flatMap((s) => s.reasons.genres));
  const perArtist = (chosen: TasteSong[]) => {
    const count = new Map<string, number>();
    for (const s of chosen) count.set(artistIdOf(s.id), (count.get(artistIdOf(s.id)) ?? 0) + 1);
    return Math.max(...count.values());
  };

  it('all genres of the sample, also at different strengths', () => {
    for (const strong of [null, ...SAMPLED.map((g) => g.id)]) {
      const chosen = tasteSongs(taste({ genres: strong ? { ...allGenres, [strong]: 2 } : allGenres }));
      expect(chosen).toHaveLength(12);
      expect(represented(chosen).size).toBe(SAMPLED.length);
      expect(perArtist(chosen)).toBeLessThanOrEqual(2);
    }
  });

  it('many combinations of genres', () => {
    for (let mask = 1; mask < 2 ** SAMPLED.length; mask += 7) {
      const ids = SAMPLED.map((g) => g.id).filter((_, i) => mask & (1 << i));
      const chosen = tasteSongs(taste({ genres: Object.fromEntries(ids.map((id) => [id, 1])) }));
      expect([...represented(chosen)].sort()).toEqual([...ids].sort());
    }
  });

  it('twelve artists and all genres together stay within 24 songs', () => {
    const kpopArtists = new Set(dataset.nodes.filter((n) => n.tags.some((t) => t.name === 'k-pop')).map((n) => n.artists[0]!.name));
    const kpop = artistsByCount.filter((a) => kpopArtists.has(a.name)).slice(0, MAX_ARTISTS).map((a) => a.name);
    expect(kpop).toHaveLength(12);
    const chosen = tasteSongs(taste({ genres: allGenres, artists: choose(kpop) }));
    expect(chosen.length).toBeGreaterThan(12);
    expect(chosen.length).toBeLessThanOrEqual(24);
    expect(new Set(chosen.slice(0, 12).map((s) => artistOf(s.id)))).toEqual(new Set(kpop));
    expect(represented(chosen).size).toBe(SAMPLED.length);
    expect(perArtist(chosen)).toBeLessThanOrEqual(2);
  });

  it('more artists than allowed do not make the set grow past 24', () => {
    const everyone = Object.fromEntries(artistsByCount.map((a) => [a.id, 1])) as Taste['artists'];
    expect(tasteSongs(taste({ genres: allGenres, artists: everyone })).length).toBeLessThanOrEqual(24);
  });
});

describe('taste and listens together', () => {
  const jazz = taste({ genres: { jazz: 1 } });
  const others = dataset.nodes.filter((s) => s.region === 'KR').map((s) => s.id);

  it('the taste fades with every listen, but its share never falls below 0.2', () => {
    const { d } = DEFAULT_SETTINGS;
    let floored = 0;
    for (let n = 0; n <= 20; n++) {
      const { tasteWeight } = rec.recommend(jazz, others.slice(0, n), DEFAULT_SETTINGS);
      const listens = Array.from({ length: n }, (_, i) => (i + 1) ** -d).reduce((a, b) => a + b, 0);
      const raw = (n + 1) ** -d / ((n + 1) ** -d + listens);
      expect(tasteWeight).toBeCloseTo(Math.max(0.2, raw), 12);
      if (tasteWeight === 0.2) floored++;
    }
    expect(floored).toBe(18); // from the third listen on
  });

  it('the listens share the rest in their own proportions', () => {
    const history = others.slice(0, 6);
    const { tree } = rec.recommend(jazz, history, DEFAULT_SETTINGS);
    const direct = history.filter((id) => tree.get(id)!.parent === ME);
    expect(direct).toContain(history[5]);
    const weights = history.map((_, i) => (6 - i) ** -DEFAULT_SETTINGS.d);
    const total = weights.reduce((a, b) => a + b, 0);
    for (const id of direct) {
      expect(tree.get(id)!.strength).toBeCloseTo((0.8 * weights[history.indexOf(id)]!) / total, 12);
    }
  });

  it('every breakdown names ME as a starting point', () => {
    for (const { breakdown } of rec.recommend(jazz, others.slice(0, 2), DEFAULT_SETTINGS).recommendations) {
      expect(breakdown!.combined.shares.some((s) => s.from === ME && s.share > 0)).toBe(true);
    }
  });

  it('a listened taste song stays a taste song but is not recommended', () => {
    const [first] = tasteSongs(jazz);
    const result = rec.recommend(jazz, [first!.id], DEFAULT_SETTINGS);
    expect(result.tasteSongs).toEqual(tasteSongs(jazz));
    expect(result.tree.get(first!.id)).toMatchObject({ parent: ME, origin: 'both', weight: 1 });
    expect(result.tree.get(first!.id)!.strength)
      .toBeCloseTo(1 - result.tasteWeight + result.tasteWeight * first!.share, 12);
    expect(result.recommendations.map((r) => r.id)).not.toContain(first!.id);
  });

  it('one stray tag does not make a pop song jazz', () => {
    expect(tasteSongs(jazz).map((s) => rec.songs.get(s.id)!.title)).not.toContain('Blinding Lights');
  });

  it('every song can be reached, also from the jazz songs that nobody hears together with others', () => {
    expect(rec.recommend(jazz, [], DEFAULT_SETTINGS).tree.size).toBe(dataset.nodes.length + 1);
  });

  it('still recommends when all taste songs have been listened to', () => {
    const heard = tasteSongs(jazz).map((s) => s.id);
    const { recommendations, tree } = rec.recommend(jazz, heard, DEFAULT_SETTINGS);
    expect(recommendations).toHaveLength(5);
    for (const { id } of recommendations) {
      expect(heard).not.toContain(id);
      expect(tree.has(id)).toBe(true);
    }
  });

  it('an empty taste leaves the listens alone', () => {
    const result = rec.recommend(NO_TASTE, others.slice(0, 3), DEFAULT_SETTINGS);
    expect(result.tasteWeight).toBe(0);
    for (const { breakdown } of result.recommendations) {
      expect(breakdown!.combined.shares.map((s) => s.from)).not.toContain(ME);
    }
  });

  it('different tastes give different songs', () => {
    const picks = (['jazz', 'kpop', 'metal'] as const).flatMap((id) =>
      rec.recommend(taste({ genres: { [id]: 1 } }), [], DEFAULT_SETTINGS).recommendations.map((r) => r.id));
    expect(new Set(picks).size).toBe(15);
  });

  it('is fast enough for a slider', () => {
    const run = () => rec.recommend(jazz, others.slice(0, 15), DEFAULT_SETTINGS);
    for (let i = 0; i < 20; i++) run();
    const start = performance.now();
    for (let i = 0; i < 10; i++) run();
    expect((performance.now() - start) / 10).toBeLessThan(50 * (process.env.CI ? 5 : 1)); // about 3 ms; generous for busy machines
  });
});
