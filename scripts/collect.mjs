// Collects test/fixtures/songs.json from ListenBrainz (docs, chapter 4). Run: npm run collect
// Responses are kept in .cache/, so an interrupted run continues where it stopped.
// Delete .cache/ to collect fresh data.
import { fileURLToPath } from 'node:url';
import { ALGORITHM, createClient, writeAtomically } from './api.mjs';
import { chooseTags, collectEdges, growSelection, plain, plainTitle, regionOf } from './select.mjs';
import { validateDataset } from './validate.mjs';

const OUTPUT = fileURLToPath(new URL('../test/fixtures/songs.json', import.meta.url));
const CACHE = fileURLToPath(new URL('../.cache', import.meta.url));

const GROWN_SONGS = 144; // seeds included, tag-only songs not
const MIN_SIMILAR = 20;

const KR_SEEDS = [
  ['NewJeans', 'Ditto'], ['BTS', 'Dynamite'], ['IU', 'Celebrity'], ['Red Velvet', 'Psycho'],
  ['aespa', 'Next Level'], ['LE SSERAFIM', 'ANTIFRAGILE'], ['NewJeans', 'Hype boy'],
  ['BLACKPINK', 'How You Like That'],
];
const OTHER_SEEDS = [
  ['Radiohead', 'Creep'], ['The Weeknd', 'Blinding Lights'], ['Queen', 'Bohemian Rhapsody'],
  ['Kendrick Lamar', 'HUMBLE.'], ['Miles Davis', 'So What'], ['Daft Punk', 'One More Time'],
  ['Adele', 'Rolling in the Deep'], ['Dolly Parton', 'Jolene'], ['Metallica', 'Enter Sandman'],
  ['Bob Marley & The Wailers', 'No Woman, No Cry'],
];
// Used in order when a seed cannot be found or has too little data.
const KR_SUBSTITUTES = [['IVE', 'LOVE DIVE'], ['TWICE', 'Feel Special'], ['Stray Kids', "God's Menu"]];
const OTHER_SUBSTITUTES = [['Nirvana', 'Smells Like Teen Spirit'], ['Coldplay', 'Viva la Vida'], ['Eminem', 'Lose Yourself']];
const TAG_ONLY = [
  ['IU', '밤편지'], ['BTS', '봄날'], ['버스커 버스커', '벚꽃 엔딩'],
  ['잔나비', '주저하는 연인들을 위해'], ['hyukoh', '위잉위잉'], ['윤하', '사건의 지평선'],
];

const client = createClient(CACHE);

/** Recordings that really are this song: the canonical one first, then search results. */
async function* recordingsOf([artist, title]) {
  const matches = (song) => song && plain(song.artist) === plain(artist) && plainTitle(song.title) === plainTitle(title);
  const canonical = await client.lookup(artist, title);
  if (matches(canonical)) yield canonical.id;
  for (const song of (await client.search(`${title} ${artist}`)).filter(matches).slice(0, 3)) {
    if (song.id !== canonical?.id) yield song.id;
  }
}

async function findSeeds(wanted, substitutes) {
  const spare = [...substitutes];
  const seeds = [];
  for (let song of wanted) {
    let found;
    while (song && !found) {
      for await (const id of recordingsOf(song)) {
        const count = (await client.similar(id)).length;
        console.log(`seed ${song.join(' - ')}: ${id}, ${count} similar songs`);
        if (count >= MIN_SIMILAR) { found = id; break; }
      }
      if (!found) {
        const next = spare.shift();
        console.log(`seed ${song.join(' - ')} is not usable, trying ${next?.join(' - ') ?? 'nothing else'}`);
        song = next;
      }
    }
    if (!found) throw new Error('Not enough usable seeds');
    seeds.push(found);
  }
  return seeds;
}

async function findTagOnly() {
  const ids = [];
  for (const song of TAG_ONLY) {
    const { value: id } = await recordingsOf(song).next();
    const known = id !== undefined && (await client.metadata([id])).get(id);
    if (known) ids.push(id);
    else console.log(`tag-only ${song.join(' - ')} was not found, leaving it out`);
  }
  return ids;
}

async function collect() {
  const seeds = [...await findSeeds(KR_SEEDS, KR_SUBSTITUTES), ...await findSeeds(OTHER_SEEDS, OTHER_SUBSTITUTES)];
  let tagOnly = await findTagOnly();

  // Whether a tag is usable depends on the whole selection, so untagged songs show up only afterwards.
  const banned = new Set();
  let ids, metadata, tags;
  for (;;) {
    const grown = await growSelection({
      seeds, reserved: tagOnly, banned, size: GROWN_SONGS,
      similar: client.similar, metadata: client.metadata,
      onPick: ({ meta, count }) =>
        console.log(`${count}/${GROWN_SONGS} ${meta.recording.name} - ${meta.artist.name} (${client.requestCount()} requests)`),
    });
    ids = [...grown, ...tagOnly];
    metadata = await client.metadata(ids);
    tags = chooseTags(new Map(ids.map((id) => [id, metadata.get(id)])));
    const untagged = ids.filter((id) => tags.get(id).length === 0);
    if (untagged.length === 0) break;
    console.log(`without usable tags, leaving out: ${untagged.map((id) => metadata.get(id).recording.name).join(', ')}`);
    const untaggedSeed = seeds.find((id) => untagged.includes(id));
    if (untaggedSeed) throw new Error(`Seed ${untaggedSeed} has no usable tags`);
    tagOnly = tagOnly.filter((id) => !untagged.includes(id));
    untagged.forEach((id) => banned.add(id));
  }

  const edges = await collectEdges(ids, client.similar);
  const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  const nodes = ids.map((id) => {
    const meta = metadata.get(id);
    return {
      id,
      title: meta.recording.name,
      artist: meta.artist.name,
      region: regionOf(meta),
      releaseDate: meta.recording.first_release_date || null,
      artists: meta.artist.artists.map((a) => ({ id: a.artist_mbid, name: a.name })),
      tagOnly: tagOnly.includes(id) && !connected.has(id),
      tags: tags.get(id),
    };
  });
  return {
    meta: {
      schemaVersion: 1,
      collectedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      source: 'ListenBrainz',
      algorithm: ALGORITHM,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    },
    nodes,
    edges,
  };
}

try {
  const dataset = await collect();
  const problems = validateDataset(dataset);
  if (problems.length > 0) throw new Error(`Validation failed:\n- ${problems.join('\n- ')}`);
  await writeAtomically(OUTPUT, `${JSON.stringify(dataset, null, 1)}\n`);
  console.log(`Wrote ${dataset.nodes.length} songs and ${dataset.edges.length} lines after ${client.requestCount()} requests.`);
} catch (error) {
  console.error(`Collection failed, songs.json is unchanged. ${error.message}`);
  process.exitCode = 1;
}
