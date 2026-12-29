// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportRequest, ImportResponse } from '../src/api/types';
import { CONNECT_TEXTS, PLATFORMS } from '../src/ui/connect';
import { STORAGE_KEY } from '../src/ui/storage';
import { $, all, byText, fakeApi, flush, PROFILE, S, start, startSignedUp, stored, type FakeApi, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const dialog = () => $<HTMLDialogElement>('dialog.connect');
const tile = () => $<HTMLButtonElement>('dialog.connect button.platform-option');
const input = () => $<HTMLInputElement>('#connect-lb-user');
const openConnect = async () => {
  $('.avatar').click();
  byText('들은 기록 가져오기').click();
  await flush();
};
const key = (target: Element, name: string, shift = false) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey: shift, bubbles: true, cancelable: true }));
const typeUser = (value: string) => {
  input().value = value;
  input().dispatchEvent(new Event('input', { bubbles: true }));
};
const linkOf = () => (stored() as unknown as { link?: { user: string; listens: { id: string; at: number }[]; importedAt: number | null } }).link;

function withImport(api: FakeApi = fakeApi()) {
  const calls: { request: ImportRequest; signal: AbortSignal; resolve: (r: ImportResponse) => void; reject: (e: unknown) => void }[] = [];
  api.importListens = (request, signal) => new Promise((resolve, reject) => {
    calls.push({ request, signal, resolve, reject });
    signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
  });
  return { api, calls };
}
const answer = (ids: string[], extra: Partial<ImportResponse> = {}): ImportResponse => ({
  listens: ids.map((id, i) => ({ id, at: 1_700_000_000_000 + i * 1000 })),
  songs: [...new Set(ids)].map((id) => ({ id, title: `곡 ${id.slice(-2)}`, artist: '가수' })),
  found: new Set(ids).size, missed: 0, scanned: ids.length, degraded: false, ...extra,
});
/** Opens the section, types a name and presses the import button. */
async function begin(calls: ReturnType<typeof withImport>['calls'], name = 'test-listener') {
  await openConnect();
  tile().click();
  typeUser(name);
  byText(CONNECT_TEXTS.import).click();
  await flush();
  return calls[calls.length - 1]!;
}
/** The pool requests that the app sent, newest last. */
const pools = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as { history: string[] }).history);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('들은 기록 가져오기', () => {
  it('sits right after 내 취향 보기 and focuses the ListenBrainz tile', async () => {
    const { api } = withImport();
    await startSignedUp([], true, api);
    expect(all('[role="menuitem"]').map((b) => b.textContent).slice(0, 2)).toEqual(['내 취향 보기', '들은 기록 가져오기']);
    expect(dialog().hasAttribute('open')).toBe(false);
    await openConnect();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect($('#connect-title').textContent).toBe('들은 기록 가져오기');
    expect($('#connect-text').textContent).toBe(CONNECT_TEXTS.note);
    expect(document.activeElement).toBe(tile());
  });

  it('shows ListenBrainz as the only control and nine tiles with a reason', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetchSpy);
    const before = api.calls.length;
    await openConnect();
    const names = all('dialog.connect .platforms > li').map((t) => t.querySelector('.platform-name')!.textContent);
    expect(names).toEqual(['ListenBrainz', 'Apple Music', 'Spotify', 'YouTube Music', '멜론', '지니', 'FLO', '벅스', 'Deezer', 'Last.fm']);
    const soon = all('dialog.connect li.platform');
    expect(soon).toHaveLength(9);
    PLATFORMS.slice(1).forEach((p, i) => {
      const t = soon[i]!;
      expect(t.getAttribute('aria-disabled')).toBe('true');
      expect(t.textContent).toBe(`${p.mark}${p.name}${CONNECT_TEXTS.soon}${p.why}`);
      expect(p.why).not.toBe('');
      expect(t.querySelector('button, a, input, [tabindex]')).toBeNull();
      expect(t.hasAttribute('tabindex')).toBe(false);
      expect(t.querySelector('img')).toBeNull();
      t.click();
    });
    expect(soon[0]!.textContent).toContain('유료 개발자 계정 필요');
    expect(soon[8]!.textContent).toContain('유료 Pro 계정 필요');
    expect(all('dialog.connect .platforms button')).toHaveLength(1);
    await flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(api.calls.length).toBe(before);
    expect(dialog().hasAttribute('open')).toBe(true);
  });

  it('without importListens ListenBrainz is 준비 중 too', async () => {
    await startSignedUp();
    await openConnect();
    const tiles = all('dialog.connect .platforms > li');
    expect(tiles).toHaveLength(10);
    for (const t of tiles) {
      expect(t.getAttribute('aria-disabled')).toBe('true');
      expect(t.textContent).toContain('준비 중');
    }
    expect(tiles[0]!.textContent).toContain(CONNECT_TEXTS.unsupported);
    expect(all('dialog.connect button').map((b) => b.textContent).filter((t) => t === '닫기')).toEqual(['닫기']);
    expect(all('dialog.connect .platforms button')).toHaveLength(0);
    expect(document.activeElement!.textContent).toBe('닫기');
  });

  it('pressing the tile opens the section and sends nothing', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    await openConnect();
    expect($('#connect-lb').hidden).toBe(true);
    tile().click();
    expect(tile().getAttribute('aria-expanded')).toBe('true');
    expect($('#connect-lb').hidden).toBe(false);
    expect(document.activeElement).toBe(input());
    expect(calls).toHaveLength(0);
    tile().click();
    expect(tile().getAttribute('aria-expanded')).toBe('false');
    expect($('#connect-lb').hidden).toBe(true);
  });

  it('an empty or bad name is refused before asking', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    await openConnect();
    tile().click();
    byText(CONNECT_TEXTS.import).click();
    expect($('#connect-lb-problem').textContent).toBe('사용자 이름을 입력해 주세요.');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input());
    typeUser('a/b');
    expect($('#connect-lb-problem').textContent).toBe('');
    expect(input().hasAttribute('aria-invalid')).toBe(false);
    byText(CONNECT_TEXTS.import).click();
    expect($('#connect-lb-problem').textContent).toBe('사용자 이름에 쓸 수 없는 글자가 있어요.');
    typeUser('x'.repeat(65));
    key(input(), 'Enter');
    expect($('#connect-lb-problem').textContent).toBe('사용자 이름은 64자까지예요.');
    expect(calls).toHaveLength(0);
  });

  it('imports, shows the result and saves the link', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls);
    expect(call.request).toEqual({ platform: 'listenbrainz', user: 'test-listener' });
    expect($('.connect-progress').hidden).toBe(false);
    expect((byText(CONNECT_TEXTS.import) as HTMLButtonElement).disabled).toBe(true);
    expect(input().readOnly).toBe(true);
    expect(document.activeElement!.textContent).toBe('취소');
    expect($('.connect-progress-text').textContent).toBe(CONNECT_TEXTS.working);

    call.resolve(answer([S.s05, S.s06, S.s05], { missed: 2 }));
    await flush();
    expect($('.connect-result').textContent).toBe('들은 기록 3번(서로 다른 노래 2곡)을 가져왔어요. 2곡은 찾지 못했어요.');
    expect($('#connect-live').textContent).toBe('들은 기록 3번(서로 다른 노래 2곡)을 가져왔어요. 2곡은 찾지 못했어요.');
    expect($('.connect-user').textContent).toBe('연결한 사용자: test-listener');
    expect($('.connect-when').textContent).toContain('마지막으로 가져온 때: ');
    expect($('.connect-progress').hidden).toBe(true);
    expect(document.activeElement!.textContent).toBe('다시 가져오기');
    expect(tile().textContent).toContain('연결됨');
    expect(linkOf()!.user).toBe('test-listener');
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s05, S.s06, S.s05]);
    expect(linkOf()!.importedAt).toBeGreaterThan(0);
  });

  it('imported listens go first into the pool request and the menu count', async () => {
    const { api, calls } = withImport();
    await startSignedUp([S.s02], true, api);
    const call = await begin(calls);
    call.resolve(answer([S.s05, S.s06]));
    await flush();
    await flush();
    expect(pools(api).at(-1)).toEqual([S.s05, S.s06, S.s02]);
    expect($('.menu-head .count b').textContent).toBe('3');
  });

  it('the user name is shown as text', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls, '<img src=x onerror=alert(1)>');
    call.resolve(answer([S.s05]));
    await flush();
    const strong = $('.connect-user strong');
    expect(strong.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(strong.children).toHaveLength(0);
    expect($('dialog.connect img')).toBeNull();
  });

  it('says when it takes long', async () => {
    vi.useFakeTimers();
    try {
      const { api, calls } = withImport();
      await startSignedUp([], true, api);
      await begin(calls);
      expect($('.connect-progress-text').textContent).toBe(CONNECT_TEXTS.working);
      await wait(7900);
      expect($('.connect-progress-text').textContent).toBe(CONNECT_TEXTS.working);
      await wait(200);
      expect($('.connect-progress-text').textContent).toBe('조금 더 걸리고 있어요. 30초 안에 끝나요.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows each error under the field and keeps nothing', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls, 'test-nobody');
    call.reject({ code: 'user_not_found', message: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.' });
    await flush();
    expect($('#connect-lb-problem').textContent).toBe('ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input());
    expect(input().readOnly).toBe(false);
    expect(linkOf()).toBeUndefined();
    // The server being off is told the same way.
    byText(CONNECT_TEXTS.import).click();
    await flush();
    calls[1]!.reject({ code: 'offline', message: '서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.' });
    await flush();
    expect($('#connect-lb-problem').textContent).toBe('서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.');
    expect(linkOf()).toBeUndefined();
  });

  it('only 취소 aborts the import; behind the closed window it goes on and tells its result', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const first = await begin(calls);
    byText(CONNECT_TEXTS.cancel).click();
    await flush();
    expect(first.signal.aborted).toBe(true);
    expect($('#connect-live').textContent).toBe(CONNECT_TEXTS.cancelled);
    expect($('.connect-progress').hidden).toBe(true);
    expect(document.activeElement).toBe(input());
    first.resolve(answer([S.s05]));
    await flush();
    expect(linkOf()).toBeUndefined();

    byText(CONNECT_TEXTS.import).click();
    await flush();
    const second = calls[1]!;
    key(document.activeElement!, 'Escape');
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(second.signal.aborted).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    expect($('.notice').textContent).toContain(CONNECT_TEXTS.behind);
    // Opened again it shows how far it is.
    await openConnect();
    expect($('.notice').hidden).toBe(true);
    expect($('.connect-progress').closest('[hidden]')).toBeNull();
    expect(document.activeElement!.textContent).toBe('취소');
    byText(CONNECT_TEXTS.close).click();
    second.resolve(answer([S.s05]));
    await flush();
    expect(linkOf()!.listens).toHaveLength(1);
    expect($('.notice').textContent).toContain('들은 기록 1번(서로 다른 노래 1곡)을 가져왔어요.');
    expect(document.activeElement).toBe($('.avatar'));
  });

  it('a failure behind the closed window is told, and shown when it opens', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls, 'test-nobody');
    byText(CONNECT_TEXTS.close).click();
    call.reject({ code: 'user_not_found', message: '찾지 못했어요.' });
    await flush();
    expect($('.notice').textContent).toContain('찾지 못했어요.');
    await openConnect();
    expect($('#connect-lb').hidden).toBe(false);
    expect($('#connect-lb-problem').textContent).toBe('찾지 못했어요.');
  });

  it('프로필 삭제 stops an import behind the closed window', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls);
    byText(CONNECT_TEXTS.close).click();
    $('.avatar').click();
    byText('프로필 삭제').click();
    byText('삭제').click();
    await flush();
    expect(call.signal.aborted).toBe(true);
    call.resolve(answer([S.s05]));
    await flush();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(input().value).toBe('');
  });

  it('re-import replaces the listens; a failure keeps the old ones', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const first = await begin(calls);
    first.resolve(answer([S.s05, S.s06]));
    await flush();
    byText(CONNECT_TEXTS.again).click();
    await flush();
    expect(calls[1]!.request.user).toBe('test-listener');
    calls[1]!.resolve(answer([S.s07]));
    await flush();
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s07]);
    byText(CONNECT_TEXTS.again).click();
    await flush();
    calls[2]!.reject({ code: 'unavailable', message: 'ListenBrainz에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.' });
    await flush();
    expect($('#connect-lb-again-problem').textContent).toBe('ListenBrainz에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요. 전에 가져온 기록은 그대로예요.');
    expect(document.activeElement!.textContent).toBe('다시 가져오기');
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s07]);
  });

  it('disconnect asks first, then forgets the user and the listens', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls);
    call.resolve(answer([S.s05, S.s06]));
    await flush();
    await flush();
    byText(CONNECT_TEXTS.disconnect).click();
    expect($('.connect-confirm-text').textContent).toBe('연동을 해제하면 사용자 이름, 가져온 기록 2번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.');
    expect(document.activeElement!.textContent).toBe('취소');
    byText('취소').click();
    expect($('.connect-confirm').hidden).toBe(true);
    expect(document.activeElement!.textContent).toBe(CONNECT_TEXTS.disconnect);
    expect(linkOf()!.user).toBe('test-listener');

    byText(CONNECT_TEXTS.disconnect).click();
    byText('해제').click();
    await flush();
    await flush();
    expect(linkOf()).toBeUndefined();
    // Back at the state before the import, with the pool of then: nothing is asked.
    expect(pools(api)).toEqual([[], [S.s05, S.s06]]);
    expect($('.count').textContent).toBe('들은 기록 0');
    expect(document.activeElement).toBe(tile());
    expect($('#connect-live').textContent).toBe(CONNECT_TEXTS.disconnected);
    expect(input().value).toBe('');
    expect($('.connect-form').hidden).toBe(false);
  });

  it('opens expanded when connected', async () => {
    const { api } = withImport();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 3, profile: PROFILE, history: [], settings: {},
      link: { platform: 'listenbrainz', user: 'test-listener', listens: [{ id: S.s05, at: 1_700_000_000_000 }], importedAt: 1_700_000_100_000, found: 1, missed: 0, scanned: 1, degraded: false },
    }));
    await start(true, api);
    await openConnect();
    expect($('#connect-lb').hidden).toBe(false);
    expect(tile().getAttribute('aria-expanded')).toBe('true');
    expect(tile().textContent).toContain('연결됨');
    expect($('.connect-user').textContent).toBe('연결한 사용자: test-listener');
    expect(pools(api)[0]).toEqual([S.s05]);
  });

  it('기록 지우기 clears imported listens too, and 되돌리기 brings them back', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls);
    call.resolve(answer([S.s05, S.s06]));
    await flush();
    byText(CONNECT_TEXTS.close).click();
    $('.avatar').click();
    byText('기록 지우기').click();
    expect($('#clear-text').textContent).toContain('지워지는 것: 연동해서 가져온 기록.');
    byText('기록 지우기').click();
    await flush();
    expect(linkOf()!.listens).toEqual([]);
    expect(linkOf()!.importedAt).toBeNull();
    expect(linkOf()!.user).toBe('test-listener');
    await openConnect();
    expect($('.connect-result').textContent).toBe('가져온 기록이 없어요.');
    byText(CONNECT_TEXTS.close).click();
    byText('되돌리기').click();
    await flush();
    expect(linkOf()!.listens.map((l) => l.id)).toEqual([S.s05, S.s06]);
    expect(linkOf()!.importedAt).toBeGreaterThan(0);
  });

  it('프로필 삭제 removes the link', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    const call = await begin(calls);
    call.resolve(answer([S.s05]));
    await flush();
    expect(localStorage.getItem(STORAGE_KEY)).toContain('test-listener');
    byText(CONNECT_TEXTS.close).click();
    $('.avatar').click();
    byText('프로필 삭제').click();
    byText('삭제').click();
    await flush();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('Tab stays inside the dialog and skips what is hidden or disabled', async () => {
    const { api, calls } = withImport();
    await startSignedUp([], true, api);
    await openConnect();
    // Closed section: the tile and 닫기.
    expect(document.activeElement).toBe(tile());
    key(tile(), 'Tab');
    expect(document.activeElement!.textContent).toBe('닫기');
    key(document.activeElement!, 'Tab');
    expect(document.activeElement).toBe(tile());
    key(tile(), 'Tab', true);
    expect(document.activeElement!.textContent).toBe('닫기');
    // Open section, not connected: tile, field, import, 닫기.
    tile().click();
    expect(document.activeElement).toBe(input());
    key(input(), 'Tab');
    expect(document.activeElement!.textContent).toBe(CONNECT_TEXTS.import);
    key(document.activeElement!, 'Tab');
    expect(document.activeElement!.textContent).toBe('닫기');
    key(document.activeElement!, 'Tab');
    expect(document.activeElement).toBe(tile());
    // While importing the disabled controls are skipped.
    typeUser('test-listener');
    byText(CONNECT_TEXTS.import).click();
    await flush();
    expect(calls).toHaveLength(1);
    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      key(document.activeElement!, 'Tab');
      order.push(document.activeElement!.id || document.activeElement!.textContent!);
    }
    expect(order).toEqual(['닫기', 'LBListenBrainz이름으로 가져오기', 'connect-lb-user', '취소', '닫기']);
  });

  it('Escape, 닫기 and the backdrop close it', async () => {
    await startSignedUp();
    await openConnect();
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    await openConnect();
    byText('닫기').click();
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    await openConnect();
    dialog().dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    expect(dialog().hasAttribute('open')).toBe(false);
  });
});
