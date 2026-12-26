import { describe, expect, it } from 'vitest';
import type { CollectedDataset as Dataset } from '../scripts/validate.mjs';
import { validateDataset } from '../scripts/validate.mjs';
import songs from './fixtures/songs.json';

const dataset = songs as unknown as Dataset;

it('the shipped dataset passes every check', () => {
  expect(validateDataset(dataset)).toEqual([]);
});

it('the shipped dataset describes itself', () => {
  expect(dataset.meta.schemaVersion).toBe(1);
  expect(dataset.meta.algorithm).toBe('session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30');
  expect(Number.isNaN(Date.parse(dataset.meta.collectedAt))).toBe(false);
  for (const { artists } of dataset.nodes) {
    expect(artists.length).toBeGreaterThanOrEqual(1);
    for (const { id, name } of artists) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(name).not.toBe('');
    }
  }
  expect(dataset.nodes.filter((n) => n.tagOnly).length).toBeLessThanOrEqual(6);
  for (const { releaseDate } of dataset.nodes) if (releaseDate !== null) expect(releaseDate).toMatch(/^\d{4}(-\d\d){0,2}$/);
});

describe('each check catches its own mistake', () => {
  const broken = (change: (d: Dataset) => void) => {
    const copy = structuredClone(dataset);
    change(copy);
    copy.meta.nodeCount = copy.nodes.length;
    copy.meta.edgeCount = copy.edges.length;
    return validateDataset(copy).join('\n');
  };
  const kr = (d: Dataset) => d.nodes.filter((n) => n.region === 'KR');

  it.each<[string, RegExp, (d: Dataset) => void]>([
    ['duplicate id', /duplicate id/, (d) => { d.nodes.push(structuredClone(d.nodes[0]!)); }],
    ['unknown song in a line', /unknown song/, (d) => { d.edges[0]!.target = 'zzz'; }],
    ['reversed line', /source must be smaller/, (d) => { const e = d.edges[0]!; [e.source, e.target] = [e.target, e.source]; }],
    ['line to itself', /source must be smaller/, (d) => { d.edges[0]!.source = d.edges[0]!.target; }],
    ['duplicate line', /duplicate line/, (d) => { d.edges.push({ ...d.edges[0]! }); }],
    ['zero score', /score 0/, (d) => { d.edges[0]!.score = 0; }],
    ['fractional score', /score 1\.5/, (d) => { d.edges[0]!.score = 1.5; }],
    ['no artists', /^no artists/m, (d) => { d.nodes[0]!.artists = []; }],
    ['no tags', /^0 tags/m, (d) => { d.nodes[0]!.tags = []; }],
    ['nine tags', /^9 tags/m, (d) => { d.nodes[0]!.tags = Array.from({ length: 9 }, (_, i) => ({ name: `t${i}`, count: 1 })); }],
    ['four songs by one artist', /^4 songs by same/m, (d) => { d.nodes.slice(0, 4).forEach((n, i) => { n.artist = i ? 'Same feat. Guest' : 'SAME'; }); }],
    ['song without lines', /no lines/, (d) => { const { id } = d.nodes[0]!; d.edges = d.edges.filter((e) => e.source !== id && e.target !== id); }],
    ['too few KR songs', /39 KR songs/, (d) => { kr(d).slice(39).forEach((n) => { n.region = 'OTHER'; }); }],
    ['too few KR-OTHER lines', /lines between KR and other songs/, (d) => { d.nodes.forEach((n) => { n.region = 'KR'; }); }],
  ])('%s', (_, message, change) => {
    expect(broken(change)).toMatch(message);
  });

  it('wrong counts in meta', () => {
    const copy = structuredClone(dataset);
    copy.meta.nodeCount++;
    copy.meta.edgeCount--;
    expect(validateDataset(copy)).toHaveLength(2);
  });
});
