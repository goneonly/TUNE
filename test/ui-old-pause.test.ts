// @vitest-environment jsdom
/** A graph of the old formula that takes long is calculated in short steps: the page goes on, and nothing shows a mix of before and after. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESS_QUIET_MS, TEXTS } from '../src/ui/app';
import type { PoolResponse } from '../src/api/types';
import type { Result } from '../src/core/types';
import type * as Select from '../src/ui/select';
import { layoutSteps, layoutTree, type LayoutNode } from '../src/ui/layout';
import scenario from './fixtures/api/pools/scenario-6.json';
import { $, all, byText, card, flush, press, S, startSignedUp, wait } from './ui-stub';

/** While `slow.on`, every scene of the old formula is one that takes long, until the test lets it go. */
const slow = vi.hoisted(() => ({ on: false, open: [] as (() => void)[], asked: 0 }));
vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));
vi.mock('../src/ui/select', async (importOriginal) => {
  const real = await importOriginal<typeof Select>();
  return {
    ...real,
    prepareScene: (...input: Parameters<typeof Select.prepareScene>) => {
      slow.asked++;
      return slow.on ? new Promise<void>((resolve) => { slow.open.push(resolve); }) : real.prepareScene(...input);
    },
  };
});
const finish = async () => {
  slow.on = false;
  slow.open.splice(0).forEach((resolve) => resolve());
  await flush();
};

const real = await vi.importActual<typeof Select>('../src/ui/select');
const { createRecommender } = await vi.importActual<typeof import('../src/core/index')>('../src/core/index');

describe('prepareScene', () => {
  const response = scenario.response as unknown as PoolResponse;
  const recommender = createRecommender({ nodes: response.songs, edges: response.edges, listenCounts: response.listenCounts });
  const own: string[] = response.songs.map((s) => s.id);
  const heard = Array.from({ length: 10 }, (_, i) => own[(7 + i * (Math.floor(own.length / 10) + 3)) % own.length]!);
  const result: Result = recommender.recommendOld(heard);
  const phone = { width: 375, height: 640 };
  const other = { width: 390, height: 674 };

  it('comes to the same places as the calculation in one go', async () => {
    const ready = real.prepareScene(result, heard, phone);
    expect(ready).not.toBeNull();
    // The same scene again waits for the same calculation.
    expect(real.prepareScene(result, heard, phone)).toBe(ready);
    await ready;
    expect(real.prepareScene(result, heard, phone)).toBeNull();
    const ahead = real.buildScene(result, heard, phone);
    real.buildScene(result, heard, { width: 904, height: 687 });
    expect(real.buildScene(result, heard, phone)).toEqual(ahead);
  });

  it('drops a scene that is not wanted any more', async () => {
    const first = real.prepareScene(result, heard, other);
    const second = real.prepareScene(result, heard, { ...phone, height: 641 });
    expect(first).not.toBeNull();
    await first;
    await second;
    expect(real.prepareScene(result, heard, { ...phone, height: 641 })).toBeNull();
    expect(real.prepareScene(result, heard, other)).not.toBeNull();
  });

  it('goes in many steps', () => {
    const nodes: LayoutNode[] = [{ id: 'me', parent: null }, ...Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, parent: i < 6 ? 'me' : `s${i % 6}` }))];
    const steps = layoutSteps(nodes, 'me', phone);
    let count = 0;
    let step = steps.next();
    for (; !step.done; step = steps.next()) count++;
    expect(count).toBeGreaterThanOrEqual(4);
    expect(step.value).toEqual(layoutTree(nodes, 'me', phone));
  });
});

describe('the screen while the graph of the old formula is calculated', () => {
  const reds = () => all('.card[data-look="rec"]').map((c) => c.dataset.key).sort();
  const NEW = [S.s02, S.s03, S.s04, S.s05, S.s06].sort();
  const pressed = () => all('[aria-pressed="true"]').map((b) => b.textContent);

  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
  afterEach(async () => { await finish(); slow.asked = 0; vi.useRealTimers(); vi.unstubAllGlobals(); });

  const compare = async () => {
    const api = await startSignedUp([S.s01, S.s00]);
    byText('옛 공식과 비교').click();
    slow.on = true;
    return api;
  };

  it('stays as it was, then changes as a whole', async () => {
    await compare();
    const [before, panel, buttons] = [reds(), $('aside').innerHTML, pressed()];
    expect(before).toEqual(NEW);
    byText('옛 공식').click();
    await flush();
    expect(reds()).toEqual(before);
    expect($('aside').innerHTML).toBe(panel);
    expect($('.working').hidden).toBe(true);
    await wait(400);
    expect($('.working').textContent).toBe(TEXTS.drawing);
    await finish();
    await wait(2000);
    expect(reds()).not.toEqual(before);
    expect(pressed()).not.toEqual(buttons);
    expect($('.working').hidden).toBe(true);
  });

  it('new formula pressed meanwhile: the late graph is dropped', async () => {
    await compare();
    byText('옛 공식').click();
    byText('새 공식').click();
    expect($('.working').hidden).toBe(true);
    await finish();
    await wait(2000);
    expect(reds()).toEqual(NEW);
  });

  it('a song pressed meanwhile counts, and the graph of the old formula still comes', async () => {
    const api = await compare();
    byText('옛 공식').click();
    press(card(S.s07));
    await finish();
    expect(all('.card[data-pending]').map((c) => c.dataset.key)).toEqual([S.s07]);
    await wait(PRESS_QUIET_MS + 5000);
    expect(api.of('pool')).toHaveLength(2);
    expect(card(S.s07).hasAttribute('data-latest')).toBe(true);
    expect(all('.card[data-pending]')).toHaveLength(0);
    expect(reds()).toEqual([S.s13, S.s12, S.s11, S.s10, S.s09].sort());
  });

  it('an answer waits with the marks on until its graph is ready, and a press meanwhile makes it stale', async () => {
    const api = await compare();
    await finish();
    byText('옛 공식').click();
    await wait(2000);
    slow.on = true;
    press(card(S.s07));
    await wait(PRESS_QUIET_MS + 3000);
    expect(api.of('pool')).toHaveLength(2);
    expect(slow.open.length).toBeGreaterThan(0);
    expect(all('.card[data-pending]').map((c) => c.dataset.key)).toEqual([S.s07]);
    press(card(S.s08));
    await finish();
    expect(all('.card[data-pending]').map((c) => c.dataset.key).sort()).toEqual([S.s07, S.s08]);
    await wait(PRESS_QUIET_MS + 5000);
    expect(api.of('pool')).toHaveLength(3);
    expect(all('.card[data-pending]')).toHaveLength(0);
    expect(card(S.s08).hasAttribute('data-latest')).toBe(true);
  });

  it('never asks ahead for the new formula', async () => {
    await compare();
    slow.asked = 0;
    press(card(S.s07));
    await wait(PRESS_QUIET_MS + 3000);
    expect(slow.asked).toBe(0);
  });
});
