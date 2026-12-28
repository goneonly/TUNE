// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import {
  createCsvSplitter, createObjectSplitter, encodingOf, FILE_LIMITS, FILE_MESSAGES, HistoryFileError, readHistory, timeOf, type FileProblem,
} from '../src/ui/history-file';
import {
  APPLE_COLUMNS, appleRow, appleTracks, csv, KNOWN, listenBrainzRow, SECRET, spotifyRow, spotifyYearRow, youtubeRow, zip, type Entry,
} from './history-samples';

const [QUEEN, BTS, IU, RADIOHEAD] = KNOWN;
const MBID = '00000000-0000-4000-8000-000000000001';
const file = (name: string, data: string | Uint8Array) => new File([data as BlobPart], name);
const read = (...files: Blob[]) => readHistory(files, { signal: new AbortController().signal });
const names = async (...files: Blob[]) => (await read(...files)).tracks.map((t) => `${t.artist} / ${t.title}`);
const problem = async (...files: Blob[]): Promise<FileProblem> => {
  try { await read(...files); } catch (error) {
    if (!(error instanceof HistoryFileError)) throw error;
    expect(error.message).toBe(FILE_MESSAGES[error.code]);
    return error.code;
  }
  throw new Error('it did not fail');
};
const limits = { ...FILE_LIMITS };
afterEach(() => { Object.assign(FILE_LIMITS, limits); });

describe('the pieces', () => {
  it('finds the objects wherever the text is cut', () => {
    const text = '[{"a":"}{\\"\\\\","b":{"c":[{}]}}, {"d":1}]\n{"e":"\\\\"}';
    for (let size = 1; size <= text.length; size++) {
      const found: string[] = [];
      const splitter = createObjectSplitter((t) => found.push(t));
      for (let i = 0; i < text.length; i += size) splitter.push(text.slice(i, i + size));
      expect(found.map((t) => JSON.parse(t))).toEqual([{ a: '}{"\\', b: { c: [{}] } }, { d: 1 }, { e: '\\' }]);
      expect(splitter.end()).toBe(true);
    }
    const cut = createObjectSplitter(() => {});
    cut.push('[{"a":1},{"b"');
    expect(cut.end()).toBe(false);
  });

  it('reads quoted CSV fields wherever the text is cut', () => {
    const text = 'a,b,c\r\n"1,\r\n2","say ""hi""",\r\n\r\n"",x"y,"z"';
    for (let size = 1; size <= text.length; size++) {
      const rows: string[][] = [];
      const splitter = createCsvSplitter(',', (row) => rows.push(row));
      for (let i = 0; i < text.length; i += size) splitter.push(text.slice(i, i + size));
      expect(splitter.end()).toBe(true);
      expect(rows).toEqual([['a', 'b', 'c'], ['1,\r\n2', 'say "hi"', ''], ['', 'x"y', 'z']]);
    }
    const cut = createCsvSplitter(',', () => {});
    cut.push('a,"b');
    expect(cut.end()).toBe(false);
  });

  it('reads times as UTC unless they say otherwise', () => {
    const noon = Date.UTC(2024, 4, 1, 12, 30);
    for (const text of ['2024-05-01 12:30', '2024-05-01T12:30:00Z', '2024-05-01T12:30:00.123Z', '2024-05-01 12:30:00 UTC', '2024-05-01T21:30:00+09:00', '2024-05-01T07:30:00-0500']) {
      expect(timeOf(text)).toBe(noon);
    }
    for (const text of ['', 'yesterday', null, 5, '2024']) expect(timeOf(text)).toBe(0);
  });

  it('knows UTF-16 without a mark', () => {
    expect(encodingOf(Buffer.from('[{"a":1}]', 'utf16le'))).toBe('utf-16le');
    expect(encodingOf(Buffer.from('[{"a":1}]', 'utf16le').swap16())).toBe('utf-16be');
    expect(encodingOf(Buffer.from('[{"제목":1}]'))).toBe('utf-8');
  });
});

describe('Spotify', () => {
  it('reads the full history: no podcasts, private sessions or skipped songs', async () => {
    const rows = [
      spotifyRow(1, QUEEN), spotifyRow(2, BTS, { incognito_mode: true }), spotifyRow(3, IU), spotifyRow(4, RADIOHEAD, { ms_played: 29_999 }),
      spotifyRow(5, ['Host', 'Talk'], { spotify_track_uri: null, master_metadata_track_name: null, spotify_episode_uri: 'spotify:episode:1' }),
      spotifyRow(6, ['Host', 'Talk'], { spotify_track_uri: 'spotify:episode:1' }),
    ];
    const result = await read(file('Streaming_History_Audio_2024_0.json', JSON.stringify(rows)));
    expect(result.tracks).toEqual([{ title: '좋은 날', artist: 'IU' }, { title: 'Bohemian Rhapsody', artist: 'Queen' }]);
    expect(result.plays).toEqual([{ at: Date.UTC(2024, 4, 1, 12, 3), track: 0 }, { at: Date.UTC(2024, 4, 1, 12, 1), track: 1 }]);
    expect(result).toMatchObject({ services: ['spotify'], nameless: [], failed: 0 });
  });

  it('reads the account data, and a play that is in both files once', async () => {
    const year = file('StreamingHistory_music_0.json', JSON.stringify([spotifyYearRow(1, QUEEN), spotifyYearRow(3, IU), spotifyYearRow(4, BTS, 1000)], null, 2));
    expect((await read(year)).plays).toHaveLength(2);
    const full = file('endsong_0.json', JSON.stringify([spotifyRow(1, QUEEN, { ts: '2024-05-01T12:01:42Z' }), spotifyRow(9, QUEEN)]));
    const both = await read(year, full, full);
    expect(both.tracks).toHaveLength(2);
    expect(both.plays.map((p) => p.track)).toEqual([0, 1, 0]);
  });

  it('a podcast file alone is no music history', async () => {
    expect(await problem(file('StreamingHistory_podcast_0.json', JSON.stringify([{ endTime: '2024-05-01 12:00', podcastName: 'P', episodeName: 'E', msPlayed: 1e6 }])))).toBe('unknown');
  });
});

describe('YouTube Music', () => {
  it('reads the watch history in English and Korean, without videos, searches and removed songs', async () => {
    const rows = [
      youtubeRow(9, QUEEN), youtubeRow(8, BTS, { title: 'Dynamite을(를) 시청했습니다.' }), youtubeRow(7, IU, { title: '좋은 날 시청함', header: 'YouTube' }),
      youtubeRow(6, ['Channel', 'A video'], { header: 'YouTube', titleUrl: 'https://www.youtube.com/watch?v=1' }),
      youtubeRow(5, ['x', 'y'], { title: 'Searched for queen', titleUrl: 'https://music.youtube.com/search?q=queen', subtitles: undefined }),
      youtubeRow(4, ['x', 'y'], { title: 'Watched https://music.youtube.com/watch?v=1', subtitles: undefined }),
      youtubeRow(3, ['x', 'Creep'], { subtitles: undefined }),
    ];
    const result = await read(file('시청 기록.json'.normalize('NFD'), JSON.stringify(rows)));
    expect(result.tracks.map((t) => t.artist)).toEqual(['Queen', 'BTS', 'IU']);
    expect(result.tracks.map((t) => t.title)).toEqual(['Bohemian Rhapsody', 'Dynamite', '좋은 날']);
    expect(result.nameless).toEqual([Date.UTC(2024, 4, 1, 12, 3)]);
    expect(result.services).toEqual(['youtube-music']);
  });

  it('says what to do about HTML and about a history without music', async () => {
    const page = '<html><body><a href="https://www.youtube.com/watch?v=1">x</a></body></html>';
    expect(await problem(file('watch-history.html', page))).toBe('html');
    expect(await problem(file('takeout.zip', zip([{ name: 'Takeout/YouTube/history/watch-history.html', data: page }])))).toBe('html');
    expect(await problem(file('watch-history.json', JSON.stringify([youtubeRow(1, QUEEN, { header: 'YouTube', titleUrl: 'https://www.youtube.com/watch?v=1' })])))).toBe('no-music');
  });
});

describe('Apple Music', () => {
  const activity = (rows: string[][]) => csv([APPLE_COLUMNS, ...rows]);
  const mixed = activity([
    appleRow(9, 'Bohemian Rhapsody', 'Queen'), appleRow(8, 'Dynamite'), appleRow(7, 'Hello'), appleRow(6, 'Creep', 'Various Artists'),
    appleRow(5, 'Lyrics', 'X', { type: 'LYRIC_DISPLAY' }), appleRow(4, 'Clip', 'X', { media: 'VIDEO' }), appleRow(3, 'Short', 'X', { ms: '1200' }),
  ]);
  const history = appleTracks(['BTS - Dynamite', 'Adele - Hello', 'Lionel Richie - Hello', 'Radiohead - Creep']);

  it('fills in artists from the other list, unless a title has two', async () => {
    const result = await read(file('a.csv', mixed), file('b.csv', history));
    expect(result.tracks).toEqual([{ title: 'Bohemian Rhapsody', artist: 'Queen' }, { title: 'Dynamite', artist: 'BTS' }, { title: 'Creep', artist: 'Radiohead' }]);
    expect(result.nameless).toHaveLength(1);
    expect(result.services).toEqual(['apple-music']);
  });

  it('reads the zip in the zip that Apple sends, with the daily list', async () => {
    const daily = csv([['Country', 'Play Duration Milliseconds', 'Track Description'], ['KR', '1', 'BTS - Dynamite']]);
    const inner = zip([
      { name: 'Apple Music Activity/Apple Music Play Activity.csv', data: activity([appleRow(8, 'Dynamite')]), descriptor: true },
      { name: 'Apple Music Activity/Apple Music - Play History Daily Tracks.csv', data: daily },
      { name: 'Account.csv', data: `Name,Address\r\n${SECRET},x\r\n` },
    ]);
    const outer = zip([{ name: 'Apple Media Services information/', data: '', stored: true }, { name: 'Apple Media Services information/Apple_Media_Services.zip', data: inner, stored: true }]);
    expect(await names(file('data.zip', outer))).toEqual(['BTS / Dynamite']);
  });

  it('reads UTF-16 and UTF-8 with a mark', async () => {
    const text = activity([appleRow(3, '좋은 날', 'IU')]);
    const little = Buffer.from(`\ufeff${text}`, 'utf16le');
    for (const bytes of [Buffer.from(`\ufeff${text}`), little, Buffer.from(little).swap16(), Buffer.from(text, 'utf16le')]) {
      expect(await names(file('x.csv', bytes))).toEqual(['IU / 좋은 날']);
    }
  });

  it('says which file is missing', async () => {
    expect(await problem(file('a.csv', activity([appleRow(8, 'Dynamite')])))).toBe('no-artist');
    expect(await problem(file('b.csv', history))).toBe('only-names');
  });
});

it('ListenBrainz: reads JSON lines and keeps the MusicBrainz id', async () => {
  const lines = [listenBrainzRow(1, QUEEN, MBID), listenBrainzRow(2, IU)].map((row) => JSON.stringify(row)).join('\n');
  const result = await read(file('export.zip', zip([{ name: 'listens/2024/5.jsonl', data: lines }, { name: 'feedback.jsonl', data: '{"recording_mbid":"x","score":1}' }])));
  expect(result.tracks).toEqual([{ title: '좋은 날', artist: 'IU' }, { title: 'Bohemian Rhapsody', artist: 'Queen', mbid: MBID }]);
  expect(result.services).toEqual(['listenbrainz']);
});

describe('any file', () => {
  const history = JSON.stringify([spotifyRow(1, QUEEN)]);

  it('is known by its content when it was renamed', async () => {
    expect(await names(file('내 음악.txt', history))).toEqual(['Queen / Bohemian Rhapsody']);
    expect(await names(file('data', zip([{ name: 'x.bin', data: history }])))).toEqual(['Queen / Bohemian Rhapsody']);
  });

  it('reads stored, deflated and streamed entries, a zip with a comment and several services at once', async () => {
    const entries: Entry[] = [
      { name: 'a.json', data: history, stored: true }, { name: 'b.json', data: JSON.stringify([spotifyRow(2, BTS)]), descriptor: true },
      { name: 'photo.jpg', data: 'x' }, { name: '__MACOSX/._a.json', data: 'x' },
    ];
    const result = await read(file('x.zip', zip(entries, 'made by a test')), file('w.json', JSON.stringify([youtubeRow(3, IU)])));
    expect(result.tracks.map((t) => t.artist)).toEqual(['IU', 'BTS', 'Queen']);
    expect(result.services).toEqual(['spotify', 'youtube-music']);
  });

  it('tells what is wrong', async () => {
    expect(await problem(file('a.json', ''))).toBe('empty');
    expect(await problem(file('a.json', '[]'))).toBe('empty');
    expect(await problem(file('a.txt', 'hello, world'))).toBe('unknown');
    expect(await problem(file('a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])))).toBe('unknown');
    expect(await problem(file('a.zip', zip([{ name: 'readme.txt', data: 'hello' }])))).toBe('unknown');
    expect(await problem(file('a.json', history.slice(0, -40)))).toBe('broken');
    expect(await problem(file('a.json', `${history.slice(0, -1)},`))).toBe('broken');
    expect(await problem(file('a.zip', zip([{ name: 'a.json', data: history }]).slice(0, -60)))).toBe('broken');
    expect(await problem(file('a.zip', zip([{ name: 'a.json', data: history, locked: true }])))).toBe('locked');
    const bent = zip([{ name: 'a.json', data: history }]);
    bent.fill(0xff, 60, 90);
    expect(await problem(file('a.zip', bent))).toBe('broken');
    const folder = { name: 'folder', size: 96, stream: () => new ReadableStream({ start: (c) => c.error(new DOMException('no', 'NotFoundError')) }) };
    expect(await problem(folder as unknown as Blob)).toBe('unreadable');
  });

  it('keeps what can be read beside a broken file', async () => {
    const result = await read(file('a.json', history), file('b.json', JSON.stringify([spotifyRow(5, BTS)]).slice(0, -40)));
    expect(result.tracks.map((t) => t.artist)).toEqual(['Queen']);
    expect(result.failed).toBe(1);
  });

  it('stops at a zip bomb, in one file, in many and in zips inside each other', async () => {
    Object.assign(FILE_LIMITS, { total: 3_000_000, nested: 1_000_000 });
    const long = `[${`${JSON.stringify(spotifyRow(1, QUEEN))},`.repeat(8000)}${JSON.stringify(spotifyRow(2, QUEEN))}]`;
    expect(await problem(file('a.zip', zip([{ name: 'a.json', data: long }])))).toBe('too-big');
    // The list claims little; what comes out is counted.
    expect(await problem(file('a.zip', zip([{ name: 'a.zip', data: Buffer.concat([zip([]), Buffer.alloc(2_000_000)]), claims: 10 }])))).toBe('too-big');
    let nested = zip([{ name: 'a.json', data: history }]);
    expect(await names(file('a.zip', nested))).toHaveLength(1);
    for (let i = 0; i < 3; i++) nested = zip([{ name: 'a.zip', data: nested }]);
    expect(await problem(file('a.zip', nested))).toBe('unknown');
  });

  it('gives at most 300 different songs, the latest first, and says how far it is', async () => {
    const rows = Array.from({ length: 700 }, (_, i) => spotifyRow(i, ['A', `Song ${i % 350}`]));
    const shares: number[] = [];
    const result = await readHistory([file('a.json', JSON.stringify(rows))], { signal: new AbortController().signal, onProgress: (share) => shares.push(share) });
    expect(result.tracks).toHaveLength(300);
    expect(result.tracks[0]!.title).toBe('Song 349');
    expect(shares.at(-1)).toBe(1);
    expect(shares.every((share, i) => share >= (shares[i - 1] ?? 0) && share <= 1)).toBe(true);
  });

  it('can be stopped in the middle, and lets others run meanwhile', async () => {
    const big = new Blob(['[', ...Array.from({ length: 200 }, () => `${JSON.stringify(spotifyRow(1, QUEEN))},`.repeat(200)), JSON.stringify(spotifyRow(1, QUEEN)), ']']);
    const stop = new AbortController();
    let last = 0;
    const reading = readHistory([big], { signal: stop.signal, onProgress: (share) => { last = share; if (share > 0.3) stop.abort(); } });
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    expect(last).toBeLessThan(0.9);
  });

  it('takes nothing out of a file but titles, artists and times', async () => {
    const result = await read(
      file(`${SECRET}.json`, JSON.stringify([spotifyRow(1, QUEEN)])), file('b.json', JSON.stringify([youtubeRow(2, IU)])),
      file('c.csv', csv([APPLE_COLUMNS, appleRow(3, 'Dynamite', 'BTS')])), file('d.jsonl', JSON.stringify(listenBrainzRow(4, RADIOHEAD, MBID))),
    );
    expect(result.tracks).toHaveLength(4);
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(new Set(result.tracks.flatMap((t) => Object.keys(t)))).toEqual(new Set(['title', 'artist', 'mbid']));
  });

  it('cleans names that are too long or hold control characters', async () => {
    const [track] = (await read(file('a.json', JSON.stringify([spotifyRow(1, ['A\u0000\nB\u200b', '😀'.repeat(150)])])))).tracks;
    expect(track!.artist).toBe('A B');
    expect(track!.title).toBe('😀'.repeat(100));
  });
});
