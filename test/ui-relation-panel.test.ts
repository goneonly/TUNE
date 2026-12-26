// @vitest-environment jsdom
// The score breakdown names the artist relation behind a line (live catalog design, Korean non-idol songs).
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, ME, type Breakdown, type Result } from '../src/core/types';
import { createPanel } from '../src/ui/panel';
import { all, IDS, PROFILE } from './ui-stub';

const [P, R] = [IDS[1]!, IDS[2]!];
const result = (link: Extract<Breakdown['link'], { kind: 'song' }>): Result => ({
  root: ME, tasteSongs: [], tasteWeight: 1,
  tree: new Map([
    [ME, { id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null }],
    [P, { id: P, parent: ME, strength: 1, depth: 1, weight: 1, tagOnlyLink: false, origin: 'taste' }],
    [R, { id: R, parent: P, strength: 0.6, depth: 2, weight: 0.6, tagOnlyLink: true, origin: null }],
  ]),
  recommendations: [{
    id: R, rank: 1, score: 0.7, breakdown: {
      link, tasteMultiplier: 1, walk: { from: ME, value: 0.1 }, combined: { value: 0.2, shares: [{ from: ME, share: 1 }] },
      diversity: { relevance: 0.7, penalty: 0, similarTo: null, finalScore: 0.7 },
    },
  }],
});
const show = (r: Result) => {
  document.body.innerHTML = '';
  const panel = createPanel({
    song: (x) => ({ id: x, title: `곡 ${x.slice(-2)}`, artist: '가수' }),
    onSelect() {}, onBack() {}, onMe() {}, onRetake() {}, onFormula() {}, onCompare() {}, onListen() {}, onSetting() {}, onSettingDone() {},
  });
  document.body.append(panel.el);
  panel.update({ page: 'song', profile: PROFILE, history: [], compare: false, formula: 'new', results: { new: r, old: null }, selected: R, settings: DEFAULT_SETTINGS, degraded: false });
};

beforeEach(() => { document.body.innerHTML = ''; });

describe('the line between two songs', () => {
  it('names the artist relation and its value', () => {
    show(result({ kind: 'song', parent: P, w: 0.6, coListen: 0, tagSim: 0.1, relation: { kind: 'artist', value: 0.6 } }));
    const first = all('.steps > li')[0]!.textContent!;
    expect(first).toContain('같은 가수의 노래라서 이어졌어요.');
    expect(first).toContain('가수 관계 0.60');
    expect(first).toContain('곡 정보(태그) 비슷함 0.10');
  });

  it('says the line rests on tags alone when there is no relation', () => {
    show(result({ kind: 'song', parent: P, w: 0.1, coListen: 0, tagSim: 0.1 }));
    expect(all('.steps > li')[0]!.textContent).toContain('함께 들은 데이터가 없어 곡 정보로만 연결했어요.');
  });
});
