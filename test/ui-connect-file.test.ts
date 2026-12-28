// @vitest-environment jsdom
import { File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchRequest, MatchResponse } from '../src/api/types';
import { CONNECT_TEXTS, FILE_TEXTS, PLATFORMS } from '../src/ui/connect';
import { FILE_MESSAGES } from '../src/ui/history-file';
import { cleanLink } from '../src/ui/listens';
import { STORAGE_KEY } from '../src/ui/storage';
import { KNOWN, SECRET, spotifyRow, youtubeRow } from './history-samples';
import { $, all, byText, fakeApi, flush, PROFILE, S, start, startSignedUp, type FakeApi } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const [QUEEN, BTS, IU] = KNOWN;
const dialog = () => $<HTMLDialogElement>('dialog.connect');
const section = () => $('#connect-file');
const tileOf = (name: string) => all('dialog.connect button.platform-option').find((b) => b.textContent!.includes(name)) as HTMLButtonElement;
const problem = () => section().querySelector('.field-error')!.textContent;
const visible = (selector: string) => all(selector).filter((e) => !e.closest('[hidden]'));
const linkOf = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!).link as { platform: string; user: string; listens: { id: string }[]; services: string[] } | undefined;
const pools = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as { history: string[] }).history);
const openConnect = async () => { $('.avatar').click(); byText('들은 기록 가져오기').click(); await flush(); };

function withFiles() {
  const api = fakeApi();
  const calls: { request: MatchRequest; signal: AbortSignal; resolve: (r: MatchResponse) => void; reject: (e: unknown) => void }[] = [];
  api.importListens = () => new Promise(() => {});
  api.matchTracks = (request, signal) => new Promise((resolve, reject) => {
    calls.push({ request, signal, resolve, reject });
    signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
  });
  return { api, calls };
}
const answer = (ids: (string | null)[], degraded = false): MatchResponse =>
  ({ ids, songs: ids.flatMap((id) => (id ? [{ id, title: `곡 ${id.slice(-2)}`, artist: '가수' }] : [])), degraded });
const file = (rows: unknown, name = `${SECRET}.json`) => new NodeFile([typeof rows === 'string' ? rows : JSON.stringify(rows)], name);
const spotify = () => file([spotifyRow(1, QUEEN), spotifyRow(2, BTS), spotifyRow(3, IU)]);
/** What the browser does after files were chosen in its own window. */
function pick(...files: unknown[]) {
  const input = $<HTMLInputElement>('#connect-file input[type=file]');
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 5 });
async function importFile(calls: ReturnType<typeof withFiles>['calls'], ids: (string | null)[] = [S.s07, S.s06, S.s05]) {
  await openConnect();
  if (section().hidden) tileOf('Spotify').click();
  const before = calls.length;
  pick(spotify());
  await until(() => expect(calls).toHaveLength(before + 1));
  calls.at(-1)!.resolve(answer(ids));
  await flush();
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('기록 파일', () => {
  it('three services say that a file can be brought, and the tile tells how', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    expect(PLATFORMS.filter((p) => p.file).map((p) => p.id)).toEqual(['apple-music', 'spotify', 'youtube-music']);
    expect(all('dialog.connect .platforms button')).toHaveLength(4);
    for (const name of ['Spotify', 'YouTube Music', 'Apple Music']) {
      expect(tileOf(name).textContent).toContain(CONNECT_TEXTS.file);
      tileOf(name).click();
      expect(all('dialog.connect [aria-expanded=true]')).toEqual([tileOf(name)]);
      expect($('#connect-file-title').textContent).toBe(`${name} 기록 파일`);
      expect(section().querySelectorAll('li')).toHaveLength(3);
      const link = section().querySelector('a')!;
      expect(link.href).toMatch(/^https:\/\//);
      expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
      expect(document.activeElement).toBe($('#connect-file-title'));
    }
    // Only one section at a time.
    tileOf('ListenBrainz').click();
    expect(section().hidden).toBe(true);
    expect($('#connect-lb').hidden).toBe(false);
    tileOf('Spotify').click();
    expect($('#connect-lb').hidden).toBe(true);
    tileOf('Spotify').click();
    expect(section().hidden).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('imports a file; only titles and artists leave the browser, and only ids and times are stored', async () => {
    const { api, calls } = withFiles();
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((kind) => vi.spyOn(console, kind));
    await startSignedUp([S.s02], true, api);
    await importFile(calls, [S.s07, null, S.s05]);
    expect(calls[0]!.request).toEqual({ tracks: [{ title: '좋은 날', artist: 'IU' }, { title: 'Dynamite', artist: 'BTS' }, { title: 'Bohemian Rhapsody', artist: 'Queen' }] });
    expect($('#connect-live').textContent).toBe('들은 기록 2번(서로 다른 노래 2곡)을 가져왔어요. 1곡은 찾지 못했어요.');
    expect(section().querySelector('.connect-result')!.textContent).toBe('들은 기록 2번(서로 다른 노래 2곡)을 가져왔어요. 1곡은 찾지 못했어요.');
    expect(tileOf('Spotify').textContent).toContain(CONNECT_TEXTS.fileOn);
    expect(tileOf('ListenBrainz').textContent).toContain(CONNECT_TEXTS.off);
    expect(linkOf()).toMatchObject({ platform: 'file', user: '', services: ['spotify'] });
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s05, S.s07]);
    expect(linkOf()!.listens.every((l) => Object.keys(l).sort().join() === 'at,id')).toBe(true);
    await flush();
    expect(pools(api).at(-1)).toEqual([S.s05, S.s07, S.s02]);
    const kept = Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n') + document.documentElement.outerHTML;
    for (const text of [SECRET, 'Bohemian', '좋은 날']) expect(kept).not.toContain(text);
    expect(JSON.stringify(api.calls.map((c) => c.args))).not.toContain('Bohemian');
    expect(JSON.stringify(logs.flatMap((log) => log.mock.calls))).not.toMatch(/Bohemian|좋은 날|SECRET/);
  });

  it('an older version of the app sees no link, and this one reads it again', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await importFile(calls);
    const stored = linkOf()!;
    // What cleanLink of the versions before asked for first.
    expect(stored.platform === 'listenbrainz').toBe(false);
    expect(cleanLink(stored)).toEqual(stored);
    expect(cleanLink({ ...stored, listens: [] })).toBeNull();
    expect(cleanLink({ ...stored, services: ['spotify', 'other', 3], nameless: -1 })).toMatchObject({ services: ['spotify'], nameless: 0 });
    await start(true, api);
    await openConnect();
    expect(section().hidden).toBe(false);
    expect(byText(FILE_TEXTS.other)).toBeDefined();
  });

  it('asks before something that was imported is replaced, both ways', async () => {
    const { api, calls } = withFiles();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 3, profile: PROFILE, history: [], settings: {},
      link: { platform: 'listenbrainz', user: 'test-listener', listens: [{ id: S.s05, at: 1_700_000_000_000 }], importedAt: 1_700_000_100_000, found: 1, missed: 0, scanned: 1, degraded: false },
    }));
    await start(true, api);
    await openConnect();
    expect($('#connect-lb').hidden).toBe(false);
    tileOf('Spotify').click();
    const asking = () => until(() => expect(byText(FILE_TEXTS.replaceNo)).toBeDefined());
    // A file that holds nothing never asks.
    pick(file('hello', 'photo.jpg'));
    await until(() => expect(problem()).toBe(`${FILE_MESSAGES.unknown} ${CONNECT_TEXTS.kept}`));
    expect(byText(FILE_TEXTS.replaceNo)).toBeUndefined();
    pick(spotify());
    await asking();
    expect($('.connect-replace').textContent).toContain('ListenBrainz 연결과 기록 1곡을 Spotify 기록으로 바꿀까요?');
    expect(document.activeElement!.textContent).toBe(FILE_TEXTS.replaceNo);
    expect(calls).toHaveLength(0);
    byText(FILE_TEXTS.replaceNo).click();
    await flush();
    expect(calls).toHaveLength(0);
    expect(linkOf()!.user).toBe('test-listener');
    pick(spotify());
    await asking();
    byText(FILE_TEXTS.replaceYes).click();
    await until(() => expect(calls).toHaveLength(1));
    expect(linkOf()!.user).toBe('test-listener');
    calls[0]!.resolve(answer([S.s07, S.s06, null]));
    await flush();
    expect(linkOf()!.platform).toBe('file');
    // Now the other way: a name for ListenBrainz, which is looked up before the question.
    const listens = { listens: [{ id: S.s05, at: 1 }], songs: [], found: 1, missed: 0, scanned: 1, degraded: false };
    const asked = vi.spyOn(api, 'importListens').mockResolvedValueOnce({ ...listens, listens: [], found: 0, scanned: 0 }).mockResolvedValue(listens);
    tileOf('ListenBrainz').click();
    $<HTMLInputElement>('#connect-lb-user').value = 'test-listener';
    byText(CONNECT_TEXTS.import).click();
    await flush();
    expect($('#connect-lb-problem').textContent).toBe(`가져올 들은 기록이 없어요. ${CONNECT_TEXTS.kept}`);
    byText(CONNECT_TEXTS.import).click();
    await flush();
    expect(asked).toHaveBeenCalledTimes(2);
    expect($('.connect-replace').textContent).toContain('Spotify 기록 2곡을 ListenBrainz 기록으로 바꿀까요?');
    expect(linkOf()!.platform).toBe('file');
    byText(FILE_TEXTS.replaceYes).click();
    expect(linkOf()!.platform).toBe('listenbrainz');
  });

  it('a question behind the closed window waits, also after an offer took its place', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await importFile(calls);
    pick(spotify());
    byText('닫기').click();
    await until(() => expect($('.notice').textContent).toContain('Spotify 기록 3곡을 Spotify 기록으로 바꿀까요?'));
    // Closing the window over the question does not answer it either.
    byText('확인하기').click();
    expect(document.activeElement!.textContent).toBe(FILE_TEXTS.replaceNo);
    expect($('.notice').hidden).toBe(true);
    byText('닫기').click();
    expect(byText('확인하기')).toBeDefined();
    await openConnect();
    byText(FILE_TEXTS.replaceYes).click();
    await until(() => expect(calls).toHaveLength(2));
    byText('닫기').click();
    calls[1]!.resolve(answer([S.s07, null, S.s05]));
    await flush();
    expect(linkOf()!.listens).toHaveLength(2);
    expect($('.notice').textContent).toContain('1곡은 찾지 못했어요.');
    // Opening shows what was not found.
    await openConnect();
    expect($('.connect-missed').hidden).toBe(false);
  });

  it('lists the songs that were not found, closed, and forgets them with the window', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await importFile(calls, [S.s07, null, S.s05]);
    const box = $<HTMLDetailsElement>('.connect-missed');
    expect([box.hidden, box.open]).toEqual([false, false]);
    expect(box.querySelector('summary')!.textContent).toBe('찾지 못한 노래 1곡 보기');
    expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Dynamite – BTS']);
    expect(JSON.stringify(Object.values({ ...localStorage }))).not.toContain('Dynamite');
    byText('닫기').click();
    expect(box.hidden).toBe(true);
    expect(box.textContent).not.toContain('Dynamite');
  });

  it('says what is wrong with a file and keeps what there was', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    tileOf('YouTube Music').click();
    for (const [data, text] of [
      ['', FILE_MESSAGES.empty], ['<a href="https://www.youtube.com/watch?v=1">', FILE_MESSAGES.html], ['hello', FILE_MESSAGES.unknown],
      ['[{"header":"YouTube Music","title":"x","time":"2024', FILE_MESSAGES.broken],
      [JSON.stringify([youtubeRow(1, QUEEN, { subtitles: undefined })]), FILE_MESSAGES['no-artist']],
    ] as const) {
      pick(file(data));
      await until(() => expect(problem()).toBe(text));
      expect(document.activeElement!.textContent).toBe(FILE_TEXTS.choose);
    }
    expect(calls).toHaveLength(0);
    expect(linkOf()).toBeUndefined();
  });

  it('when the songs cannot be found now, 다시 시도 needs no file', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    tileOf('Spotify').click();
    pick(spotify());
    await until(() => expect(calls).toHaveLength(1));
    calls[0]!.reject({ code: 'busy', message: '지금 기록을 가져오는 사람이 많아요.' });
    await flush();
    expect(problem()).toBe('지금 기록을 가져오는 사람이 많아요.');
    byText(FILE_TEXTS.retry).click();
    await flush();
    expect(calls[1]!.request).toEqual(calls[0]!.request);
    calls[1]!.resolve(answer([null, null, null], true));
    await flush();
    expect(problem()).toBe(FILE_TEXTS.noneNow);
    byText(FILE_TEXTS.retry).click();
    await flush();
    calls[2]!.resolve(answer([null, null, null]));
    await flush();
    expect(problem()).toBe(FILE_TEXTS.none(3));
    expect(byText(FILE_TEXTS.retry)).toBeUndefined();
    expect(linkOf()).toBeUndefined();
  });

  it('취소 stops it, closing does not', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    tileOf('Spotify').click();
    pick(spotify());
    expect(document.activeElement!.textContent).toBe('취소');
    byText('취소').click();
    expect($('#connect-live').textContent).toBe(CONNECT_TEXTS.cancelled);
    expect(document.activeElement!.textContent).toBe(FILE_TEXTS.choose);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toHaveLength(0);
    pick(spotify());
    await until(() => expect(calls).toHaveLength(1));
    byText('닫기').click();
    expect(calls[0]!.signal.aborted).toBe(false);
    calls[0]!.resolve(answer([S.s05, S.s06, S.s07]));
    await flush();
    expect(linkOf()!.listens).toHaveLength(3);
    expect(visible('dialog.connect .connect-progress')).toHaveLength(0);
  });

  it('연동 해제 asks, then goes back to the direct listens', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([S.s02], true, api);
    await importFile(calls);
    byText(CONNECT_TEXTS.disconnect).click();
    expect(visible('.connect-confirm-text')[0]!.textContent).toBe(FILE_TEXTS.confirm(3));
    byText('해제').click();
    await flush();
    expect(linkOf()).toBeUndefined();
    expect($('.count').textContent).toBe('들은 기록 1');
    expect($('#connect-live').textContent).toBe(FILE_TEXTS.disconnected);
    expect(tileOf('Spotify').textContent).toContain(CONNECT_TEXTS.file);
    expect(document.activeElement!.textContent).toBe(FILE_TEXTS.choose);
  });

  it('기록 지우기 leaves no empty link, and 되돌리기 brings it back', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await importFile(calls);
    byText('닫기').click();
    $('.avatar').click();
    byText('기록 지우기').click();
    expect($('#clear-text').textContent).toContain('지워지는 것: 파일에서 가져온 기록.');
    expect($('#clear-text').textContent).not.toContain('플랫폼 연결');
    byText('기록 지우기').click();
    await flush();
    expect(linkOf()).toBeUndefined();
    byText('되돌리기').click();
    await flush();
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s05, S.s06, S.s07]);
  });

  it('the recap counts the listens here, not those of a platform', async () => {
    const { api, calls } = withFiles();
    api.platformRecap = vi.fn(() => new Promise<never>(() => {}));
    await startSignedUp([], true, api);
    await importFile(calls);
    byText('닫기').click();
    $('.avatar').click();
    byText('리캡 보기').click();
    await flush();
    expect(api.platformRecap).not.toHaveBeenCalled();
    expect($('#recap-lead').textContent).toContain('최근 들은 기록 3번');
  });

  it('files can be dropped on the window', async () => {
    const { api, calls } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [spotify()] } });
    dialog().dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(section().hidden).toBe(false);
    await until(() => expect(calls).toHaveLength(1));
  });

  it('Tab goes through the link and the button, not the hidden field', async () => {
    const { api } = withFiles();
    await startSignedUp([], true, api);
    await openConnect();
    tileOf('Spotify').click();
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      order.push(document.activeElement!.tagName === 'A' ? 'link' : document.activeElement!.textContent!.slice(0, 6));
    }
    expect(order).toEqual(['link', '파일 고르기', '닫기', 'LBList', 'AApple', 'SSpoti', 'YYouTu']);
  });
});

it('닫기 stays at the lower edge of the window', () => {
  const css = readFileSync('src/ui/connect.css', 'utf8');
  expect(/\.connect \.connect-buttons \{[^}]*position: sticky; bottom: -24px;/.test(css)).toBe(true);
});
