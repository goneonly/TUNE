// @vitest-environment jsdom
/** What the person opened stays open, and numbers and songs on the screen belong to the same listens (docs/impl/v3/c-small-fixes.md 4). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportResponse } from '../src/api/types';
import { PRESS_QUIET_MS } from '../src/ui/app';
import { CONNECT_TEXTS } from '../src/ui/connect';
import { arrangeLabels, labelText, type Spot } from '../src/ui/labels';
import { fitWords } from '../src/ui/text';
import { $, all, byText, card, fakeApi, flush, looks, poolFor, press, S, song, songId, startSignedUp, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const open = (id: string) => all('.recommendations .rec-row').find((row) => row.dataset.id === id || row.querySelector(`[data-id="${id}"]`))!;

describe('an open page', () => {
  it('stays with its song when the new pool does not even have it', async () => {
    const api = await startSignedUp();
    const rec = looks('rec')[0]!;
    const title = open(rec).querySelector('.name')!.textContent!;
    api.hold.add('pool');
    press(card(S.s07));
    press(card(rec));
    expect($('.song-head h2').textContent).toBe(title);
    await wait(PRESS_QUIET_MS);
    const call = api.open('pool')[0]!;
    const whole = poolFor(call.args[0] as Parameters<typeof poolFor>[0], api.catalog);
    call.resolve({ ...whole, songs: whole.songs.filter((s) => s.id !== rec), edges: whole.edges.filter((e) => e.source !== rec && e.target !== rec) });
    await wait(5000);
    expect(looks('rec')).not.toContain(rec);
    expect($('.song-head h2').closest('[hidden]')).toBeNull();
    expect($('.song-head h2').textContent).toBe(title);
    expect(document.body.textContent).not.toContain('알 수 없는 노래');
  });
});

describe('an import', () => {
  it('changes the numbers together with the songs', async () => {
    const api = fakeApi();
    const answer: ImportResponse = { listens: [{ id: songId(30), at: 1 }], songs: [{ id: songId(30), title: '가져온 곡', artist: '가수' }], found: 1, missed: 0, scanned: 1, degraded: false };
    api.importListens = () => Promise.resolve(answer);
    await startSignedUp([S.s07], true, api);
    const shown = () => [$('.balance').textContent, looks('rec').join()];
    const before = shown();
    api.hold.add('pool');
    byText('들은 기록 가져오기')?.click();
    all('[role="menuitem"]').find((b) => b.textContent === '들은 기록 가져오기')!.click();
    $('dialog.connect button.platform-option').click();
    const input = $<HTMLInputElement>('#connect-lb-user');
    input.value = 'test-listener';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    byText(CONNECT_TEXTS.import).click();
    await flush();
    expect(api.open('pool')).toHaveLength(1);
    expect(shown()).toEqual(before);
    const call = api.open('pool')[0]!;
    const pool = poolFor(call.args[0] as Parameters<typeof poolFor>[0], api.catalog);
    call.resolve({ ...pool, songs: [song(songId(30), '가져온 곡'), ...pool.songs] });
    await wait(5000);
    expect(shown()).not.toEqual(before);
    expect(card(songId(30)).getAttribute('data-heard')).not.toBeNull();
  });
});

describe('names', () => {
  it('stay clear of a button that covers the graph', () => {
    const node = { id: 'r', x: 540, y: 340, role: 'rec', rank: 1, parent: null, latest: false, heard: false, taste: false, depth: 1, dashed: false, origin: null, weight: 1, closeness: 1, room: 1, onPath: false } as const;
    const spot = (): Spot => ({ node, x: 440, y: 370, width: 30, height: 30, label: labelText(node, { id: 'r', title: '제목이 조금 긴 노래', artist: '가수' }, 168) });
    const button = { x: 533, y: 359, width: 134, height: 82 };
    const one = spot();
    const at = arrangeLabels([one], { width: 600, height: 400 }, [button]).get('r')!;
    const [x, y] = [one.x + at.x, one.y + at.y];
    const apart = Math.abs(x - button.x) >= (one.label!.width + button.width) / 2 || Math.abs(y - button.y) >= (one.label!.height + button.height) / 2;
    expect(apart).toBe(true);
  });

  it('are never broken inside a word: an ellipsis at the smallest size', () => {
    expect(fitWords('Queen', 86, 15)).toEqual({ share: 1, text: 'Queen' });
    const long = fitWords('Supercalifragilistic Band', 86, 15);
    expect(long.text).toMatch(/^Superc\w+… Band$/);
  });
});

