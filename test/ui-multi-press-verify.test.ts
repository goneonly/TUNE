// @vitest-environment jsdom
/**
 * Independent check of pressing several songs in a row. The model below is written from the specification, not from the
 * app: a list of settled listens, a list of waiting ones, one due time or one live request. Random sequences of events
 * run against the app and the model, and everything that can be seen from outside is compared after every step.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportResponse, PoolRequest, PoolResponse, SongBrief } from '../src/api/types';
import { TEXTS } from '../src/ui/app';
import { CONNECT_TEXTS } from '../src/ui/connect';
import { STORAGE_KEY } from '../src/ui/storage';
import { control } from './ui-recommender';
import { $, all, byText, card, fakeApi, type FakeApi, flush, IDS, lastRecommender, offline, poolFor, press, PROFILE, S, save, songId, start, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

/** From the specification, on purpose not imported from the app. */
const QUIET = 500;
const UNDO = 5000;
const UNDO_MAX = 30_000;
const CAP = 100;

const rejections: unknown[] = [];
const onRejection = (reason: unknown) => { rejections.push(reason); };

/** An app that is thrown away must not go on listening to the window: it would answer the events of the next one. */
const listeners: [string, EventListenerOrEventListenerObject, unknown][] = [];
const realAdd = window.addEventListener.bind(window);
const leavePage = () => {
  for (const [type, listener, options] of listeners.splice(0)) window.removeEventListener(type, listener, options as AddEventListenerOptions);
  vi.clearAllTimers();
  document.body.innerHTML = '';
};
const dropApp = () => {
  leavePage();
  localStorage.clear();
};

beforeEach(() => {
  window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: unknown) => {
    listeners.push([type, listener, options]);
    realAdd(type, listener, options as AddEventListenerOptions);
  }) as typeof window.addEventListener;
  localStorage.clear();
  vi.useFakeTimers();
  rejections.length = 0;
  process.on('unhandledRejection', onRejection);
});
afterEach(() => {
  dropApp();
  window.addEventListener = realAdd;
  process.off('unhandledRejection', onRejection);
  control.fail = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  expect(rejections).toEqual([]);
});

const marks = () => all('.card[data-pending]').filter((c) => c.getAttribute('aria-hidden') !== 'true').map((c) => c.dataset.key!).sort();
const reds = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id!);
const busy = () => $('.recommendations > .recs').hasAttribute('aria-busy');
const basis = () => vi.mocked(lastRecommender().recommend).mock.lastCall![1];
const liveCalls = (api: FakeApi) => api.open('pool').filter((c) => !c.signal.aborted);
const bodyOf = (call: { args: unknown[] }) => call.args[0] as PoolRequest;
const removedNow = () => (stored() as unknown as { feedback?: { removed: string[] } }).feedback?.removed ?? [];
const menu = (item: string) => { $('.avatar').click(); byText(item).click(); if (item === '기록 지우기') byText(item)?.click(); };
const removeRow = (id: string) => $(`.rec-row[data-id="${id}"]`).closest('li')!.querySelector<HTMLElement>('[data-tool="remove"], .rec-tools > button:last-child')!.click();
const fire = () => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
const brief = (id: string): SongBrief => ({ id, title: `새 노래 ${id.slice(-2)}`, artist: '새 가수' });
const pick = async (id: string, api: FakeApi) => {
  api.catalog.set(id, brief(id));
  api.handlers.search = () => ({ songs: [brief(id)], artists: [] });
  const input = $<HTMLInputElement>('.search-input');
  input.value = brief(id).title;
  input.dispatchEvent(new Event('input'));
  await wait(100);
  $('.search-heard').click();
  await flush();
};
const held = async (history: string[] = [], reduced = true) => {
  const api = await startSignedUp(history, reduced);
  api.hold.add('pool');
  return api;
};
const answer = async (api: FakeApi, missing: string[] = []) => {
  const call = liveCalls(api)[0]!;
  call.resolve({ ...poolFor(bodyOf(call), api.catalog), missing });
  await flush();
};
const expectRest = async (api: FakeApi) => {
  expect(marks()).toEqual([]);
  expect(busy()).toBe(false);
  expect($('.working').hidden).toBe(true);
  const count = api.of('pool').length;
  await wait(30_000);
  expect(api.of('pool')).toHaveLength(count);
  expect(liveCalls(api)).toHaveLength(0);
};

// ---- The model -------------------------------------------------------------------

const add = (list: string[], id: string) => (list.at(-1) === id ? list : [...list, id].slice(-CAP));
/** One listen. Two listens to the same song are two of these. */
interface One { id: string; wasRemoved: boolean }
const ids = (list: One[]) => list.reduce<string[]>((all, { id }) => add(all, id), []);
const single = (list: One[]) => list.filter((one, i) => one.id !== list[i - 1]?.id);
/** waits: null: five seconds from the start. Otherwise whether new recommendations are being looked for since: the five seconds come after them. */
interface Undo { text: string; start: number; until: number; waits: boolean | null; valid: () => boolean; run: () => void }
/** A pool with the state that it was shown for. */
interface Shown { key: string; songs: Set<string>; missing: string[]; asked: string[] }

class Model {
  settled: One[];
  waiting: One[] = [];
  removed: string[] = [];
  /** The pool that was applied last; the ones before, the latest last; and the one a reload would find. */
  shown: Shown;
  before: Shown[] = [];
  stored: Shown | null = null;
  now = 0;
  due: number | null = null;
  live = false;
  owed = false;
  requests = 1;
  retry: string[] | null = null;
  undos: Undo[] = [];
  /** The recommendations on the screen. A press alone does not change them; an answer, an adjustment or a slider does. */
  red: string[] = [];
  constructor(history: string[]) {
    this.settled = history.map((id) => ({ id, wasRemoved: false }));
    this.shown = { key: this.key, songs: new Set(IDS), missing: [], asked: [] };
    this.before = [this.shown];
    this.draw();
    this.store();
  }

  get all(): string[] { return ids([...this.settled, ...this.waiting]); }
  get pool(): Set<string> { return this.shown.songs; }
  get key(): string { return JSON.stringify(this.all); }
  /** It is about this history, has the songs that were brought back, and names those that are out. */
  suits({ key, songs, asked }: Shown): boolean {
    return key === this.key && asked.every((id) => this.removed.includes(id) || songs.has(id)) && this.removed.every((id) => asked.includes(id) || songs.has(id));
  }
  apply(shown: Shown): string[] {
    this.shown = shown;
    this.before = [...this.before.filter((s) => s.key !== shown.key), shown].slice(-8);
    return this.finish((id) => shown.missing.includes(id));
  }
  /** Goes back to the pool that this state had before. */
  back(): boolean {
    const known = [...this.before, ...(this.stored ? [this.stored] : [])].find((s) => this.suits(s));
    if (known) this.apply(known);
    return known !== undefined;
  }
  /** After every step: what the browser keeps, and how long the offers last. */
  store(): void {
    if (!this.waiting.length && this.suits(this.shown)) this.stored = this.shown;
    else if (this.stored?.key !== this.key) this.stored = null;
    for (const u of this.undos) {
      if (u.waits === null || (!this.owed && !u.waits)) continue;
      u.until = this.owed ? u.start + UNDO_MAX : Math.min(u.start + UNDO_MAX, this.now + UNDO);
      u.waits = this.owed;
    }
  }
  /** The page is loaded again. True when the server has to be asked. */
  reload(): boolean {
    this.settled = this.all.map((id) => ({ id, wasRemoved: false }));
    this.waiting = [];
    this.undos = [];
    this.retry = null;
    this.due = null;
    this.live = this.owed = false;
    this.before = [];
    if (this.back()) return false;
    this.requests++;
    return true;
  }
  /** What 되돌리기 takes back now: the newest thing that still can be. */
  get undo(): Undo | null { return this.undos.filter((u) => u.until > this.now && u.valid()).at(-1) ?? null; }
  offer(text: string, run: () => void, valid = () => true, waits: boolean | null = null): void {
    this.undos.push({ text, run, valid, waits, start: this.now, until: this.now + UNDO });
  }
  useUndo(): void {
    const top = this.undo!;
    this.undos = this.undos.filter((u) => u !== top);
    top.run();
  }
  draw(): void {
    const heard = ids(this.settled);
    this.red = [...this.pool].filter((id) => !heard.includes(id) && !this.removed.includes(id)).slice(0, 5);
  }
  note(id: string): One | null {
    if (this.all.at(-1) === id || this.waiting.some((w) => w.id === id)) return null;
    const one = { id, wasRemoved: this.removed.includes(id) };
    this.waiting.push(one);
    this.removed = this.removed.filter((r) => r !== id);
    return one;
  }
  listen(id: string): void {
    const one = this.note(id);
    if (!one) return;
    this.live = false;
    this.owed = true;
    this.retry = null;
    this.due = this.now + QUIET;
    this.offer('기록했어요', () => {
      if (one.wasRemoved) this.removed.push(id);
      this.put([...this.settled, ...this.waiting].filter((o) => o !== one));
      this.changed();
    }, () => [...this.settled, ...this.waiting].includes(one), false);
  }
  /** The listens in this order; those that wait, and all behind them, go on waiting. */
  put(list: One[], waits = new Set(this.waiting)): void {
    const kept = single(list);
    const from = kept.findIndex((one) => waits.has(one));
    this.settled = from < 0 ? kept : kept.slice(0, from);
    this.waiting = from < 0 ? [] : kept.slice(from);
  }
  /** Listens went or came back: nothing is asked when this state was shown before. */
  changed(): void {
    this.live = false;
    this.retry = null;
    this.due = null;
    if (this.back()) return;
    this.draw();
    this.owed = true;
    this.due = this.now + QUIET;
  }
  /** Puts back what is in `old` and was not in `rest`; what came since stands behind it. */
  putBack(old: One[], oldWaiting: One[], rest: One[]): void {
    const now = [...this.settled, ...this.waiting];
    const waits = new Set([...this.waiting, ...oldWaiting.filter((one) => !now.includes(one))]);
    this.put([...old.filter((one) => now.includes(one) || !rest.includes(one)), ...now.filter((one) => !old.includes(one))], waits);
  }
  takeOut(id: string): void {
    const [old, oldWaiting] = [[...this.settled, ...this.waiting], this.waiting];
    const again = old.some((one) => one.id === id && one.wasRemoved);
    this.put(single(old).slice(-CAP).filter((one) => one.id !== id));
    const rest = [...this.settled, ...this.waiting];
    if (again) this.removed.push(id);
    this.offer('뺐어요', () => {
      this.putBack(old, oldWaiting, rest);
      if (again) this.removed = this.removed.filter((r) => r !== id);
      this.changed();
    }, undefined, false);
    this.changed();
  }
  ask(): void {
    this.due = null;
    this.live = false;
    this.retry = null;
    if (this.back()) return;
    this.live = true;
    this.owed = true;
    this.retry = null;
    this.requests++;
  }
  finish(gone: (id: string) => boolean): string[] {
    const out = this.waiting.filter((w) => gone(w.id));
    this.settled = single([...this.settled, ...this.waiting.filter((w) => !gone(w.id))]);
    for (const { id, wasRemoved } of out) if (wasRemoved && !this.removed.includes(id)) this.removed.push(id);
    this.waiting = [];
    this.live = this.owed = false;
    this.draw();
    return [...new Set(out.map((w) => w.id))];
  }
  ok(pool: PoolResponse): void {
    this.apply({ key: this.key, songs: new Set(pool.songs.map((s) => s.id)), missing: pool.missing, asked: [...this.removed] });
  }
  fail(): void { this.retry = this.finish((id) => !this.pool.has(id)); }
  pressRetry(): void {
    this.retry!.forEach((id) => this.note(id));
    this.ask();
  }
  remove(id: string): void {
    this.removed.push(id);
    this.offer('추천에서 뺐어요', () => { this.removed = this.removed.filter((r) => r !== id); this.draw(); }, () => this.removed.includes(id));
    this.draw();
  }
  clear(): void {
    const { removed, waiting } = this;
    const old = [...this.settled, ...waiting];
    this.settled = [];
    this.waiting = [];
    this.removed = [];
    this.draw();
    this.ask();
    this.offer('지웠어요', () => {
      this.removed = [...removed, ...this.removed.filter((id) => !removed.includes(id))];
      // What was still waiting then has never been answered for: it waits again, and so does all that came after it.
      this.putBack(old, waiting, []);
      this.draw();
      this.ask();
    });
  }
  /** Another tab added a listen at the end, took the last one back or cleared all. */
  other(kind: 'add' | 'back' | 'clear', id: string): void {
    const now = [...this.settled, ...this.waiting];
    const before = JSON.stringify(this.all);
    if (kind === 'clear') this.put([]);
    else if (kind === 'back') this.put(now.slice(0, -1));
    else if (this.all.at(-1) !== id) this.put([...now, { id, wasRemoved: false }]);
    this.draw();
    if (JSON.stringify(this.all) !== before) this.ask();
  }
  pass(ms: number): void {
    const end = this.now + ms;
    // What is over is over: it does not come back when something else is looked for.
    const expire = () => { this.undos = this.undos.filter((u) => u.until > this.now); };
    if (this.due !== null && this.due <= end) {
      this.now = this.due;
      expire();
      this.ask();
      this.store();
    }
    this.now = end;
    expire();
  }
}

function compare(api: FakeApi, m: Model, log: string[]): void {
  m.store();
  const seen = {
    history: stored().history, removed: [...removedNow()].sort(), live: liveCalls(api).length, requests: api.of('pool').length,
    busy: busy(), marks: marks(), reds: [...reds()].sort(),
    body: liveCalls(api).map((c) => bodyOf(c).history),
  };
  const onScreen = new Set(m.waiting.map((w) => w.id).filter((id) => card(id) && card(id).getAttribute('aria-hidden') !== 'true'));
  expect(seen, log.join('\n')).toEqual({
    history: m.all, removed: [...m.removed].sort(), live: m.live ? 1 : 0, requests: m.requests,
    busy: m.owed, marks: [...onScreen].sort(), reds: [...m.red].sort(),
    body: m.live ? [m.all] : [],
  });
  for (const el of all('.card[role=treeitem]')) {
    if (el.getAttribute('aria-hidden') === 'true') continue;
    const waiting = m.waiting.some((w) => w.id === el.dataset.key);
    expect(el.getAttribute('aria-label')!.includes('찾는 중'), log.join('\n')).toBe(waiting);
  }
  expect(byText('되돌리기') !== undefined, `undo\n${log.join('\n')}`).toBe(m.undo !== null);
  if (m.undo) expect($('.notice span').textContent, log.join('\n')).toContain(m.undo.text);
  expect(byText('다시 시도') !== undefined, `retry\n${log.join('\n')}`).toBe(m.retry !== null);
}

async function walk(seed: number, reduced: boolean): Promise<void> {
  let x = (seed * 7919) % 2147483647;
  const next = (n: number) => (x = (x * 48271) % 2147483647) % n;
  dropApp();
  const length = [0, 1, 7, 96, 99, 100][next(6)]!;
  const history = Array.from({ length }, (_, i) => IDS[[0, 1, 5][i % 3]!]!);
  const api = await held(history, reduced);
  await wait(3000);
  api.ignoreAbort = next(2) === 0;
  const m = new Model(history);
  const late: ReturnType<FakeApi['open']> = [];
  const log = [`seed ${seed} reduced ${reduced} history ${length}`];
  compare(api, m, log);
  for (let i = 0; i < 30; i++) {
    late.push(...api.open('pool').filter((c) => c.signal.aborted && !late.includes(c)));
    const roll = next(100);
    if (roll < 38) {
      const id = IDS[next(IDS.length)]!;
      const el = card(id);
      if (!el || el.getAttribute('aria-hidden') === 'true') continue;
      const red = el.dataset.look === 'rec' && m.red.includes(id);
      const black = !red && ids(m.settled).includes(id);
      log.push(`press ${id.slice(-2)} ${red ? 'red' : black ? 'black' : 'grey'}`);
      press(el);
      if (red || black) {
        expect($('.details').hidden, log.join('\n')).toBe(false);
        const times = m.all.filter((other) => other === id).length;
        const shown = byText('기록에서 빼기') ? $('.song-heard .times').textContent : '';
        expect(shown, log.join('\n')).toBe(times ? `들은 기록 ${times}번` : '');
        const again = byText(red ? '이 곡 들었어요' : '들었어요');
        const then = next(4);
        if (then === 0 && again) {
          log.push('  들었어요');
          again.click();
          m.listen(id);
        } else if (then < 3 && times) {
          log.push('  기록에서 빼기');
          byText('기록에서 빼기').click();
          m.takeOut(id);
        }
      } else m.listen(id);
    } else if (roll < 46) {
      const id = songId(50 + next(4));
      log.push(`search ${id.slice(-2)}`);
      await pick(id, api);
      m.pass(100);
      m.listen(id);
    } else if (roll < 62) {
      const ms = [1, 100, 250, 499, 500, 501, 1300, 5000][next(8)]!;
      log.push(`wait ${ms}`);
      await wait(ms);
      m.pass(ms);
    } else if (roll < 76) {
      const call = liveCalls(api)[0];
      if (!call) continue;
      const kind = next(5);
      if (kind === 0) { log.push('offline'); call.reject(offline); m.fail(); }
      else if (kind === 1) {
        log.push('unusable pool');
        control.fail = true;
        call.resolve(poolFor(bodyOf(call), api.catalog));
        await flush();
        control.fail = false;
        m.fail();
      } else {
        const sent = [...new Set(bodyOf(call).history)];
        // Also settled songs are named: only what was waiting may be taken back.
        const missing = kind === 2 ? [] : sent.filter(() => next(3) === 0);
        const pool = { ...poolFor(bodyOf(call), api.catalog), missing };
        log.push(`ok, missing ${missing.map((id) => id.slice(-2)).join(' ')}`);
        call.resolve(pool);
        m.ok(pool);
      }
    } else if (roll < 82) {
      const call = late.splice(next(Math.max(1, late.length)), 1)[0];
      if (!call) continue;
      log.push('late answer');
      if (next(2)) call.resolve({ ...poolFor(bodyOf(call), api.catalog), missing: bodyOf(call).history });
      else call.reject(offline);
    } else if (roll < 88) {
      if (!m.undo) continue;
      log.push(`undo ${m.undo.text}`);
      byText('되돌리기').click();
      m.useUndo();
    } else if (roll < 91) {
      if (!m.retry) continue;
      log.push('retry');
      byText('다시 시도').click();
      m.pressRetry();
    } else if (roll < 92) {
      if (!m.all.length) continue;
      log.push('clear');
      menu('기록 지우기');
      m.clear();
    } else if (roll < 95) {
      const id = reds()[next(5)];
      if (!id) continue;
      log.push(`remove ${id.slice(-2)}`);
      if (!$('.details').hidden) byText('추천 5곡').click();
      removeRow(id);
      m.remove(id);
    } else if (roll < 96) {
      const five = reds();
      leavePage();
      api.open('pool').forEach((c) => { c.done = true; });
      const asks = m.reload();
      log.push(`reload${asks ? ', asks' : ''}`);
      await start(reduced, api);
      if (asks) {
        const pool = poolFor(bodyOf(liveCalls(api)[0]!), api.catalog);
        liveCalls(api)[0]!.resolve(pool);
        m.ok(pool);
      } else expect(reds(), log.join('\n')).toEqual(five);
      await flush();
    } else if (roll < 97) {
      log.push('slider');
      const slider = $<HTMLInputElement>('#setting-lambda');
      slider.value = String(0.3 + next(5) / 10);
      slider.dispatchEvent(new Event('input'));
      m.draw();
    } else if (roll < 98) {
      log.push('taste questions, left again');
      menu('취향 다시 고르기');
      byText('취소').click();
      if (m.owed) { m.live = false; m.ask(); }
    } else {
      if (m.all.length >= CAP - 1) continue;
      const id = IDS[next(IDS.length)]!;
      const kind = (['clear', 'back', 'add', 'add'] as const)[next(4)]!;
      const list = kind === 'clear' ? [] : kind === 'back' ? m.all.slice(0, -1) : add(m.all, id);
      // A song that waits here cannot be added a second time by the made-up tab: which one waits would be a guess.
      if (kind === 'add' && m.waiting.some((w) => w.id === id)) continue;
      log.push(`other tab: ${kind} ${id.slice(-2)}`);
      const now = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...now, history: list }));
      fire();
      m.other(kind, id);
    }
    await flush();
    compare(api, m, log);
  }
  log.push('the end');
  await wait(QUIET);
  m.pass(QUIET);
  if (m.live) {
    const pool = poolFor(bodyOf(liveCalls(api)[0]!), api.catalog);
    liveCalls(api)[0]!.resolve(pool);
    m.ok(pool);
  }
  late.forEach((c) => c.resolve());
  await flush();
  compare(api, m, log);
  expect(basis(), log.join('\n')).toEqual(stored().history);
  await expectRest(api);
}

/** 200 sequences in the normal run; `SEQUENCES=2000 npx vitest run test/ui-multi-press-verify.test.ts` for a long one. */
const SEQUENCES = Number(process.env.SEQUENCES ?? 200);

describe('any order of events agrees with the model', () => {
  for (let block = 0; block < 5; block++) {
    // The last block runs with the animation, so songs are pressed while the graph moves.
    const reduced = block < 4;
    it(`${SEQUENCES / 5} sequences, ${reduced ? 'without' : 'with'} animation, part ${block + 1}`, async () => {
      for (let i = 1; i <= SEQUENCES / 5; i++) await walk(block * 100_000 + i, reduced);
    }, 60_000 + SEQUENCES * 500);
  }
});

// ---- Single cases ------------------------------------------------------------------

describe('single cases', () => {
  it('waits exactly 500 ms after the last press', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(499);
    press(card(S.s08));
    await wait(499);
    expect(api.of('pool')).toHaveLength(1);
    await wait(1);
    expect(bodyOf(liveCalls(api)[0]!).history).toEqual([S.s07, S.s08]);
  });

  it('the latest listen of a connected platform is the latest song too: pressing it records nothing', async () => {
    const link = { platform: 'listenbrainz', user: 'test-listener', listens: [{ id: S.s05, at: 1 }, { id: S.s09, at: 2 }], importedAt: 3, found: 2, missed: 0, scanned: 2, degraded: false };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history: [], settings: {}, link }));
    const api = await start();
    api.hold.add('pool');
    expect(card(S.s09).hasAttribute('data-latest')).toBe(true);
    press(card(S.s09));
    expect(stored().history).toEqual([]);
    expect(marks()).toEqual([]);
    await expectRest(api);
  });

  it('the names say what a press does also for the song that was the latest one before', async () => {
    const api = await held([S.s05]);
    expect(card(S.s05).getAttribute('aria-label')).toContain('방금 들은 곡. 누르면 노래 화면을 봅니다');
    press(card(S.s07));
    // s05 is not the latest listen any more, and can be listened to again on its page.
    expect(card(S.s05).getAttribute('aria-label')).toContain('전에 들은 곡. 누르면 노래 화면을 봅니다');
    press(card(S.s05));
    expect(stored().history).toEqual([S.s05, S.s07]);
    byText('들었어요').click();
    expect(stored().history).toEqual([S.s05, S.s07, S.s05]);
    await wait(QUIET);
    await answer(api, [S.s05, S.s07]);
    expect(stored().history).toEqual([S.s05]);
    expect(card(S.s05).getAttribute('aria-label')).toContain('방금 들은 곡');
    await expectRest(api);
  });

  it('an import and a disconnect while songs wait', async () => {
    const api = fakeApi();
    let done: (r: ImportResponse) => void = () => {};
    api.importListens = () => new Promise((resolve) => { done = resolve; });
    await startSignedUp([], true, api);
    api.hold.add('pool');
    press(card(S.s07));
    menu('들은 기록 가져오기');
    $('dialog.connect button.platform-option').click();
    const input = $<HTMLInputElement>('#connect-lb-user');
    input.value = 'test-listener';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    byText(CONNECT_TEXTS.import).click();
    await wait(QUIET);
    const first = liveCalls(api)[0]!;
    done({ listens: [{ id: S.s05, at: 1 }], songs: [brief(S.s05)], found: 1, missed: 0, scanned: 1, degraded: false });
    await flush();
    expect(first.signal.aborted).toBe(true);
    expect(liveCalls(api).map((c) => bodyOf(c).history)).toEqual([[S.s05, S.s07]]);
    expect(stored().history).toEqual([S.s07]);
    expect(marks()).toEqual([S.s07]);
    // Another tab disconnects; the song that waits is not touched by that.
    save({ history: [S.s07] });
    fire();
    await flush();
    expect(liveCalls(api).map((c) => bodyOf(c).history)).toEqual([[S.s07]]);
    expect(marks()).toEqual([S.s07]);
    await answer(api, [S.s07]);
    expect(stored().history).toEqual([]);
    await expectRest(api);
  });

  it('another tab takes back a song that waits here: an earlier listen to it is not mistaken for it', async () => {
    const api = await held([S.s07, S.s05]);
    press(card(S.s08));
    press(card(S.s07));
    byText('들었어요').click();
    expect(stored().history).toEqual([S.s07, S.s05, S.s08, S.s07]);
    save({ history: [S.s07, S.s05, S.s08] });
    fire();
    await flush();
    expect(marks()).toEqual([S.s08]);
    expect(basis()).toEqual([S.s07, S.s05]);
    await answer(api, [S.s07]);
    expect(stored().history).toEqual([S.s07, S.s05, S.s08]);
    await expectRest(api);
  });

  it('songs that were taken out of the recommendations: only the one that could not be recorded is out again', async () => {
    const api = await held();
    removeRow(S.s02);
    removeRow(S.s03);
    for (const id of [S.s02, S.s03, S.s08]) press(card(id));
    expect(removedNow()).toEqual([]);
    await wait(QUIET);
    await answer(api, [S.s03, S.s08]);
    expect(stored().history).toEqual([S.s02]);
    expect(removedNow()).toEqual([S.s03]);
    expect(reds()).not.toContain(S.s03);
    await expectRest(api);
  });

  it('a resize and a hidden tab leave the wait alone', async () => {
    const api = await held([S.s05]);
    press(card(S.s07));
    press(card(S.s08));
    Object.defineProperty($('.tree'), 'clientWidth', { value: 700, configurable: true });
    window.dispatchEvent(new Event('resize'));
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(QUIET);
    expect(marks()).toEqual([S.s07, S.s08]);
    await answer(api);
    hidden.mockRestore();
    expect(basis()).toEqual([S.s05, S.s07, S.s08]);
    await expectRest(api);
  });

  it('forty songs waiting at once', async () => {
    const api = await held(Array.from({ length: 90 }, (_, i) => IDS[i % 2]!));
    for (let i = 0; i < 40; i++) await pick(songId(100 + i), api);
    const expected = [...Array.from({ length: 60 }, (_, i) => IDS[i % 2]!), ...Array.from({ length: 40 }, (_, i) => songId(100 + i))];
    expect(stored().history).toEqual(expected);
    await wait(QUIET);
    expect(liveCalls(api)).toHaveLength(1);
    liveCalls(api)[0]!.reject(offline);
    await flush();
    // None of them is in the pool: the full history from before is back.
    expect(stored().history).toEqual(Array.from({ length: 90 }, (_, i) => IDS[i % 2]!));
    byText('다시 시도').click();
    expect(stored().history).toEqual(expected);
    await answer(api);
    expect(basis()).toEqual(expected);
    await expectRest(api);
  });

  it('a new taste that arrives ends the old failure notice, and the retry of a failed one keeps the songs', async () => {
    const api = await held();
    press(card(S.s07));
    await wait(QUIET);
    liveCalls(api)[0]!.reject(offline);
    await flush();
    expect($('.notice.problem').textContent).toContain(TEXTS.keptPool);
    menu('취향 다시 고르기');
    for (let i = 0; i < 6 && !byText('취향 저장'); i++) $('.signup .primary').click();
    byText('취향 저장').click();
    await flush();
    await answer(api);
    await wait(1000);
    expect($('.signup')).toBeNull();
    expect($('.notice.problem').hidden).toBe(true);
    expect(basis()).toEqual([S.s07]);
    await expectRest(api);
  });
});

// ---- Every state with the events that the random sequences leave out ---------------

const saveTaste = () => {
  menu('취향 다시 고르기');
  for (let i = 0; i < 6 && !byText('취향 저장'); i++) $('.signup .primary').click();
  byText('취향 저장').click();
};
const otherTab = (change: Record<string, unknown>) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(STORAGE_KEY)!), ...change }));
  fire();
};
const LINK = { platform: 'listenbrainz', user: 'test-listener', listens: [{ id: S.s10, at: 1 }], importedAt: 3, found: 1, missed: 0, scanned: 1, degraded: false };

/** Every state starts with s05 heard. Where a song was pressed it is s07. */
const STATES: Record<string, { reduced?: boolean; history: string[]; go(api: FakeApi): Promise<void> }> = {
  idle: { history: [S.s05], go: async () => {} },
  'quiet time': { history: [S.s05, S.s07], go: async () => { press(card(S.s07)); await wait(200); } },
  'request in flight': { history: [S.s05, S.s07], go: async () => { press(card(S.s07)); await wait(QUIET); } },
  animating: { reduced: false, history: [S.s05, S.s07], go: async (api) => { press(card(S.s07)); await wait(QUIET); await answer(api); await wait(200); } },
  'failure shown': { history: [S.s05, S.s07], go: async (api) => { press(card(S.s07)); await wait(QUIET); liveCalls(api)[0]!.reject(offline); await flush(); } },
  'undo offered': { history: [S.s05], go: async () => { removeRow(S.s02); } },
};
const EVENTS: Record<string, { imported?: string[]; run(): void | Promise<void> }> = {
  'compare and old formula': { run: () => { byText('옛 공식과 비교').click(); byText('옛 공식').click(); } },
  'move a recommendation': { run: () => { $('.recs .rec-row').closest('li')!.querySelector<HTMLElement>('[data-tool="down"]')!.click(); } },
  'connect in another tab': { imported: [S.s10], run: () => otherTab({ link: LINK }) },
  'profile changed in another tab': { run: () => otherTab({ profile: { ...PROFILE, genres: { rock: 2 } } }) },
  'new taste saved': { run: saveTaste },
  resize: { run: () => { Object.defineProperty($('.tree'), 'clientWidth', { value: 700, configurable: true }); window.dispatchEvent(new Event('resize')); } },
  'tab hidden': { run: () => { vi.spyOn(document, 'hidden', 'get').mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); } },
};

describe.each(Object.entries(STATES))('state: %s', (_, state) => {
  const begin = async () => {
    const api = await held([S.s05], state.reduced ?? true);
    await wait(2000);
    await state.go(api);
    return api;
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it.each(Object.entries(EVENTS))('%s loses nothing and ends at rest', async (_, event) => {
    const api = await begin();
    await event.run();
    await flush();
    expect(stored().history).toEqual(state.history);
    expect(liveCalls(api).length).toBeLessThanOrEqual(1);
    for (let i = 0; i < 3; i++) {
      await wait(QUIET);
      if (liveCalls(api).length) await answer(api);
    }
    await wait(2000);
    expect(stored().history).toEqual(state.history);
    expect(basis()).toEqual([...(event.imported ?? []), ...state.history]);
    expect(bodyOf(api.of('pool').at(-1)!).history).toEqual(basis());
    expect($('.signup')).toBeNull();
    await expectRest(api);
  });

  it.each([['here'], ['in another tab']])('the profile is deleted %s: nothing comes back', async (where) => {
    const api = await begin();
    if (where === 'here') {
      menu('프로필 삭제');
      all('dialog[open] button').find((b) => b.textContent!.includes('삭제'))!.click();
    } else {
      localStorage.removeItem(STORAGE_KEY);
      fire();
    }
    api.open('pool').forEach((c) => c.resolve());
    const count = api.of('pool').length;
    await wait(20_000);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(api.of('pool')).toHaveLength(count);
    expect(marks()).toEqual([]);
    expect($('.signup')).not.toBeNull();
  });
});

describe('state: start and questions', () => {
  it('a profile deleted elsewhere while the first pool loads: its answer opens nothing', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    api.ignoreAbort = true;
    save({ history: [S.s05] });
    await start(true, api, false);
    localStorage.removeItem(STORAGE_KEY);
    fire();
    api.open('pool')[0]!.resolve();
    await wait(5000);
    expect($('.app').hidden).toBe(true);
    expect($('.signup')).not.toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('a failed start asks again when another tab adds a listen', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    save({ history: [S.s05] });
    await start(true, api, false);
    api.open('pool')[0]!.reject(offline);
    await flush();
    otherTab({ history: [S.s05, S.s06] });
    await flush();
    await answer(api);
    expect($('.app').hidden).toBe(false);
    expect(basis()).toEqual([S.s05, S.s06]);
    await expectRest(api);
  });

  it('a new taste that cannot be loaded and is given up: the old taste and the waiting song stay', async () => {
    const api = await held([S.s05]);
    const before = stored().profile;
    press(card(S.s07));
    saveTaste();
    await flush();
    liveCalls(api)[0]!.reject(offline);
    await flush();
    byText('취소').click();
    await flush();
    expect(stored().profile).toEqual(before);
    expect(stored().history).toEqual([S.s05, S.s07]);
    await answer(api);
    expect(basis()).toEqual([S.s05, S.s07]);
    await wait(1000);
    await expectRest(api);
  });
});
