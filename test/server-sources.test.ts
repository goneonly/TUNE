// @vitest-environment node
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSources, escapeLucene } from '../server/sources.ts';
import { createUpstream } from '../server/upstream.ts';
import { createClock, createFakeFetch, jsonReply } from './server-helpers.ts';

/** Real answers recorded by `npm run smoke -- --record`. */
const recorded = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/api/${name}.json`, import.meta.url), 'utf8')) as
  { request: { url: string; body: any }; response: any };

function sourcesAnswering(answer: unknown) {
  const clock = createClock();
  const net = createFakeFetch(clock, () => jsonReply(answer));
  const sources = createSources(createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep }));
  return { sources, clock, calls: net.calls };
}
const call = { priority: 'user' as const };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('sources with real answers', () => {
  it('① recording search: titles and artists with ids', async () => {
    const fixture = recorded('recording-search');
    const t = sourcesAnswering(fixture.response);
    const hits = await t.clock.until(t.sources.searchRecordings('Supernova aespa', call));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(10);
    expect(hits[0]).toMatchObject({ title: 'Supernova', artist: 'aespa' });
    for (const hit of hits) expect(hit.id).toMatch(ID);
    expect(t.calls[0]!.url).toBe('https://labs.api.listenbrainz.org/recording-search/json');
    expect(t.calls[0]!.body).toEqual([{ query: 'Supernova aespa' }]);
  });

  it('② similar recordings: ids, integer scores, names, best first, without the song itself', async () => {
    const fixture = recorded('similar-recordings');
    const t = sourcesAnswering(fixture.response);
    const own = fixture.request.body[0].recording_mbids[0] as string;
    const rows = await t.clock.until(t.sources.similarRecordings(own, call));
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((row) => ID.test(row.id) && Number.isInteger(row.score) && row.score > 0 && row.id !== own)).toBe(true);
    expect(rows.map((r) => r.score)).toEqual([...rows.map((r) => r.score)].sort((a, b) => b - a));
    expect(rows[0]!.title).toEqual(expect.any(String));
    expect(t.calls[0]!.body).toEqual([{ recording_mbids: [own], algorithm: 'session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30' }]);
  });

  it('② an unknown or lonely song gives an empty list', async () => {
    const fixture = recorded('similar-recordings-empty');
    expect(fixture.response).toEqual([]);
    const t = sourcesAnswering(fixture.response);
    expect(await t.clock.until(t.sources.similarRecordings(fixture.request.body[0].recording_mbids[0], call))).toEqual([]);
  });

  it('③ similar artists', async () => {
    const fixture = recorded('similar-artists');
    const t = sourcesAnswering(fixture.response);
    const rows = await t.clock.until(t.sources.similarArtists(fixture.request.body[0].artist_mbids[0], call));
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((row) => ID.test(row.id) && row.name !== '')).toBe(true);
    expect(rows[0]!.score).toBeGreaterThanOrEqual(rows[rows.length - 1]!.score);
  });

  it('④ metadata: known ids have name, artists with area, tags; the unknown id is null', async () => {
    const fixture = recorded('metadata-recording');
    const ids = fixture.request.body.recording_mbids as string[];
    const t = sourcesAnswering(fixture.response);
    const found = await t.clock.until(t.sources.recordingMetadata(ids, call));
    expect([...found.keys()]).toEqual(ids);
    const [supernova, bampyeonji, unknown] = ids.map((id) => found.get(id));
    expect(supernova?.recording.name).toBe('Supernova');
    expect(supernova?.release).toEqual({
      name: 'Armageddon', year: 2024,
      caa_id: 38928384936, caa_release_mbid: 'ca9f5594-dad7-49aa-a5b0-5994c7c6ab9c', release_group_mbid: '3f5eba8d-4dc1-4599-a936-21f501787f8e',
    });
    expect(supernova?.artist.artists[0]).toMatchObject({ name: 'aespa' });
    expect(bampyeonji?.artist.artists[0]?.area).toBe('South Korea');
    expect(supernova?.tag.artist.length).toBeGreaterThan(0);
    expect(supernova?.tag.artist.every((tag) => ID.test(tag.artist_mbid ?? ''))).toBe(true);
    expect(unknown).toBeNull();
    expect(t.calls[0]!.body).toEqual({ recording_mbids: ids, inc: 'tag artist release' });
  });

  it('⑤ popularity: counts, and null for what is unknown; an empty list is never sent', async () => {
    const fixture = recorded('popularity-recording');
    const ids = fixture.request.body.recording_mbids as string[];
    const t = sourcesAnswering(fixture.response);
    const found = await t.clock.until(t.sources.popularity(ids, call));
    expect([...found.keys()].sort()).toEqual([...ids].sort());
    expect([...found.values()].flatMap(({ listens, listeners }) => [listens, listeners]).every((count) => count === null || count >= 0)).toBe(true);
    expect([...found.values()].some(({ listeners }) => listeners !== null && listeners > 0)).toBe(true);
    expect(await t.sources.popularity([], call)).toEqual(new Map());
    expect(t.calls).toHaveLength(1);
  });

  it('⑥ artist search: id, name, score, tags with counts', async () => {
    const fixture = recorded('musicbrainz-artist');
    const t = sourcesAnswering(fixture.response);
    const hits = await t.clock.until(t.sources.searchArtists('aespa', call));
    expect(hits[0]).toMatchObject({ name: 'aespa' });
    expect(hits[0]!.score).toBeGreaterThanOrEqual(70);
    expect(t.calls[0]!.url).toMatch(/^https:\/\/musicbrainz\.org\/ws\/2\/artist\?fmt=json&limit=5&query=aespa$/);
  });

  it('⑦ recordings of an artist: title, credit and artist ids', async () => {
    const fixture = recorded('musicbrainz-recording');
    const t = sourcesAnswering(fixture.response);
    const artist = /arid:([0-9a-f-]{36})/.exec(decodeURIComponent(fixture.request.url))![1]!;
    const rows = await t.clock.until(t.sources.artistRecordings(artist, call));
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((row) => ID.test(row.id) && row.title !== '' && row.artists.length > 0)).toBe(true);
    expect(rows.some((row) => row.artists.some((a) => a.id === artist))).toBe(true);
    expect(decodeURIComponent(t.calls[0]!.url)).toContain('status:official AND primarytype:(album OR single OR ep) AND NOT secondarytype:(live OR remix OR compilation)');
  });
});

describe('sources: answers of the wrong shape', () => {
  it('reports bad-response for a body that is not what the address promises', async () => {
    for (const answer of [{ oops: 1 }, 'text', null, 5]) {
      const t = sourcesAnswering(answer);
      await expect(t.clock.until(t.sources.searchRecordings('x', call))).rejects.toMatchObject({ kind: 'bad-response' });
      await expect(t.clock.until(t.sources.similarRecordings(`00000000-0000-4000-8000-000000000001`, call))).rejects.toMatchObject({ kind: 'bad-response' });
    }
    const t = sourcesAnswering([1, 2]);
    await expect(t.clock.until(t.sources.recordingMetadata(['00000000-0000-4000-8000-000000000001'], call))).rejects.toMatchObject({ kind: 'bad-response' });
  });

  it('skips rows without a valid id or name instead of failing', async () => {
    const t = sourcesAnswering([{ recording_mbid: 'x', recording_name: 'a', artist_credit_name: 'b' }, { recording_mbid: '00000000-0000-4000-8000-000000000001', recording_name: '', artist_credit_name: 'b' }, 5]);
    expect(await t.clock.until(t.sources.searchRecordings('x', call))).toEqual([]);
  });

  it('escapes the characters of the search syntax', () => {
    expect(escapeLucene('AC/DC (live) + "x"')).toBe('AC\\/DC \\(live\\) \\+ \\"x\\"');
  });
});

describe('sources: album tags and performers of ④', () => {
  it('④ reads the album\'s tags and the artists who played on the recording', async () => {
    const song = '00000000-0000-4000-8000-000000000001';
    const lead = 'aaaaaaaa-0000-4000-8000-000000000001';
    const member = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
    const t = sourcesAnswering({
      [song]: {
        recording: {
          name: 'Song', rels: [
            { artist_mbid: lead, artist_name: 'Lead', type: 'vocal' },
            { artist_mbid: member(2), artist_name: 'Two', type: 'instrument' },
            { artist_mbid: member(2), artist_name: 'Two', type: 'vocal' },
            { artist_mbid: member(3), artist_name: 'Three', type: 'producer' },
            { artist_mbid: 'nope', artist_name: 'Four', type: 'vocal' },
            { artist_mbid: member(5), artist_name: 'Five', type: 'performer' },
          ],
        },
        artist: { name: 'Lead', artists: [{ artist_mbid: lead, name: 'Lead' }] },
        tag: { recording: [], artist: [], release_group: [{ tag: 'k-pop', count: 2 }, { tag: 5, count: 1 }] },
      },
    });
    const found = await t.clock.until(t.sources.recordingMetadata([song], call));
    expect(found.get(song)?.tag.release_group).toEqual([{ tag: 'k-pop', count: 2 }]);
    expect(found.get(song)?.performers).toEqual([member(2), member(5)]);
  });
});
