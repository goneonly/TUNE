// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isPlaceholderArtist, isVariantSong, isVariantTitle } from '../server/variants.ts';

describe('variants', () => {
  it('knows covers, remixes, mashups, karaoke, live and other versions', () => {
    for (const title of [
      'Dynamite (BTS cover)', 'Dynamite (instrumental)', 'Dynamite - Live', 'Love On Dynamite (BTS vs. Galantis)',
      'Can’t Stop (English Version)', 'Smells Like Teen Spirit - Nirvana (Drum Cover)', 'Imagine (Piano Version)',
      'Shape of You (Ed Sheeran remix)', 'Flowers [Sped Up]', 'Flowers (slowed + reverb)', 'Billie Jean (8-bit)',
      'Hotel California (Lullaby Version)', 'Hotel California Karaoke Version', 'Imagine (Karaoke)', 'Song (Radio Edit)',
      'Song (Extended Mix)', 'Song – Acoustic', 'Hype Boy (Tribute to NewJeans)', 'Gangnam Style (Mashup)', 'Gangnam Style (Japanese ver.)',
      '벚꽃 엔딩 (Cover)', '좋은날 (라이브)', '좋은날 (Inst.)', 'Imagine (カバー)', 'Song (LIVE)', 'Song [Mix]', 'Song {Cover}', 'Song（Remix）',
    ]) expect(isVariantTitle(title), title).toBe(true);
  });

  it('leaves songs that only look like it alone', () => {
    for (const title of [
      'Dynamite', 'Live and Let Die', 'Cover Me', 'Remix', 'Live', 'Piano Man', 'Mixed Signals', 'Tribute', 'Lullaby', 'Edit Your Mind',
      'Versions of Me', 'Hotel California', 'Imagine - John Lennon', 'Heroes (2017 Remaster)', 'Song (feat. Someone)', '(I Can’t Get No) Satisfaction',
      'Delivery', 'Olive', '벚꽃 엔딩', 'Smells Like Teen Spirit', 'Bohemian Rhapsody - Remastered 2011', 'Love Story (Taylor’s Version)'.replace('Taylor’s Version', 'Original'),
    ]) expect(isVariantTitle(title), title).toBe(false);
  });

  it('does not count a word the query itself has', () => {
    expect(isVariantTitle('Dynamite (BTS cover)', 'dynamite cover')).toBe(false);
    expect(isVariantTitle('Shape of You (remix)', 'shape of you remix')).toBe(false);
    expect(isVariantTitle('Imagine - Live', 'imagine live')).toBe(false);
    expect(isVariantTitle('Imagine (instrumental)', 'imagine live')).toBe(true);
    expect(isVariantTitle('Song (Karaoke Version)', 'song karaoke')).toBe(true); // "version" is not in the query
  });

  it('knows variant artists', () => {
    expect(isVariantSong({ title: 'Imagine', artist: 'Karaoke Hits' })).toBe(true);
    expect(isVariantSong({ title: 'Hotel California', artist: 'Lullaby Renditions' })).toBe(true);
    expect(isVariantSong({ title: 'Imagine', artist: 'John Lennon' })).toBe(false);
    expect(isVariantSong({ title: 'Imagine', artist: 'Karaoke Hits' }, 'imagine karaoke')).toBe(false);
  });

  it('knows the special-purpose artists', () => {
    for (const name of ['[unknown]', '[no artist]', '[Anonymous]', ' [Unknown] ', 'Various Artists', 'various artists', '[traditional]']) {
      expect(isPlaceholderArtist(name), name).toBe(true);
    }
    for (const name of ['Unknown Mortal Orchestra', 'IU', 'Various Cruelties', 'No Artist Band', '[unknown] band', '아이유']) {
      expect(isPlaceholderArtist(name), name).toBe(false);
    }
  });
});
