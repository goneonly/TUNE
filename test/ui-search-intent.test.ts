// @vitest-environment jsdom
/** The order of the result window follows what the query is for (core/intent.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import type { ArtistBrief, SearchMode, SearchResponse, SongBrief } from '../src/api/types';
import { NO_EVIDENCE, type Evidence } from '../src/core/intent';
import { createSearch } from '../src/ui/search';
import { artistId, fakeApi, flush, offline, songId, wait, type FakeApi } from './ui-stub';

const song = (n: number, title = `노래 ${n}`): SongBrief => ({ id: songId(n), title, artist: '가수' });
const artist = (n: number, name = `가수 ${n}`): ArtistBrief => ({ id: artistId(n), name, genres: [] });
const evidence = (part: Partial<Evidence>): Evidence => ({ ...NO_EVIDENCE, ...part });

let api: FakeApi;
let answers: Record<SearchMode, SearchResponse>;
const names = () => [...document.querySelectorAll('[role="option"] .search-title')].map((el) => el.textContent);
const selected = () => document.querySelector('[role="option"][aria-selected="true"] .search-title')!.textContent;
const search = async (text: string, ms = 1000) => {
  const input = document.querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(ms);
};
const SONGS = [song(1), song(2), song(3)];
const ARTISTS = [artist(1), artist(2)];

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
  answers = { local: { songs: SONGS, artists: ARTISTS }, songs: { songs: SONGS, artists: [] }, artists: { songs: [], artists: ARTISTS } };
  api.handlers.search = (_q, mode) => answers[mode];
  document.body.replaceChildren(createSearch({ api, noteFor: () => '', onPick: () => {}, onListen: () => {} }));
});
afterEach(() => vi.useRealTimers());

const say = (e: Evidence) => { for (const mode of ['local', 'songs', 'artists'] as const) answers[mode] = { ...answers[mode], evidence: e }; };

describe('the order of the window', () => {
  it('a song, or a song with its artist: the songs first', async () => {
    say(evidence({ song: 5 }));
    await search('밤편지');
    expect(names()).toEqual(['노래 1', '노래 2', '노래 3', '가수 1', '가수 2']);
    expect(selected()).toBe('노래 1');
    say(evidence({ both: 5, artist: 9 }));
    await search('밤편지 아이유');
    expect(names()[0]).toBe('노래 1');
  });

  it('an artist: the artist, its songs, then other artists', async () => {
    say(evidence({ artist: 5 }));
    await search('아이유');
    expect(names()).toEqual(['가수 1', '노래 1', '노래 2', '노래 3', '가수 2']);
    expect(api.of('artistSongs')).toHaveLength(0);
  });

  it('both a song and an artist: both, the better known one first', async () => {
    say(evidence({ song: 9, artist: 5 }));
    await search('karma police');
    expect(names()[0]).toBe('노래 1');
    expect(names()).toContain('가수 1');
    say(evidence({ song: 5, artist: 9 }));
    await search('dua lipa');
    expect(names()[0]).toBe('가수 1');
    expect(names()).toContain('노래 1');
  });

  it('without evidence it is as before: the artists, then the songs', async () => {
    await search('무엇');
    expect(names()).toEqual(['가수 1', '가수 2', '노래 1', '노래 2', '노래 3']);
  });

  it('an answer that comes later adds what it knows; the highlighted row stays the same one', async () => {
    answers.local = { songs: SONGS, artists: ARTISTS, evidence: evidence({ song: 3 }) };
    answers.artists = { songs: [], artists: ARTISTS, evidence: evidence({ artist: 8 }) };
    await search('이름', 100);
    expect(names()[0]).toBe('노래 1');
    await wait(1000);
    expect(names()[0]).toBe('가수 1');
    expect(selected()).toBe('노래 1');
  });
});

describe('an artist with few known songs', () => {
  beforeEach(() => {
    answers = { local: { songs: [], artists: [] }, songs: { songs: [song(1)], artists: [] }, artists: { songs: [], artists: ARTISTS, evidence: evidence({ artist: 1 }) } };
  });

  it('gets its most listened songs once, after everything else has answered', async () => {
    api.handlers.artistSongs = () => [song(7), song(1), song(8)];
    api.hold.add('artistSongs');
    await search('새 가수');
    expect(names()).toEqual(['가수 1', '노래 1', '가수 2']);
    expect(document.querySelector<HTMLElement>('.search-more')!.hidden).toBe(false);
    expect(api.of('artistSongs').map((c) => c.args)).toEqual([[artistId(1)]]);
    api.open('artistSongs')[0]!.resolve();
    await flush();
    expect(names()).toEqual(['가수 1', '노래 1', '노래 7', '노래 8', '가수 2']);
    expect(document.querySelector<HTMLElement>('.search-more')!.hidden).toBe(true);
    expect(api.of('artistSongs')).toHaveLength(1);
  });

  it('keeps what there is when that fails, and stops when something else is typed', async () => {
    api.hold.add('artistSongs');
    await search('새 가수');
    api.open('artistSongs')[0]!.reject(offline);
    await flush();
    expect(names()).toEqual(['가수 1', '노래 1', '가수 2']);
    await search('새 가수 이름');
    const call = api.open('artistSongs')[0]!;
    await search('다른 말', 50);
    expect(call.signal.aborted).toBe(true);
  });
});

describe('the client', () => {
  const ask = (body: unknown) => createApiClient((async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })) as typeof fetch)
    .search('iu', 'local', new AbortController().signal);
  it('takes evidence with the right shape only', async () => {
    const answer = { songs: [], artists: [], evidence: evidence({ artist: 3 }) };
    await expect(ask(answer)).resolves.toEqual(answer);
    await expect(ask({ songs: [], artists: [] })).resolves.toEqual({ songs: [], artists: [] });
    for (const wrong of [{ artist: 3 }, 'x', evidence({ song: -1 })]) await expect(ask({ ...answer, evidence: wrong })).rejects.toMatchObject({ code: 'bad_response' });
  });
});
