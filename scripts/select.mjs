// Which songs and tags go into the dataset (docs 4.2, 4.3). No network access here.

export const MAX_PER_ARTIST = 3;
export const MAX_TAGS = 8;
const LOOKAHEAD = 50; // ranked candidates whose metadata is requested together

/** Letters and digits only, lower case. */
export const plain = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Title without "(... ver.)", "- Remastered" or "feat. ..." so that versions count as one song. */
export function plainTitle(title) {
  const base = title.replace(/[([].*?[)\]]/g, ' ').replace(/\s[-–—]\s.*$/, '').replace(/\s(feat|ft)\.?\s.*$/i, '');
  return plain(base) || plain(title) || title;
}

/** Credit without guests: "IU feat. SUGA" -> "IU". */
export const mainArtist = (credit) => credit.split(/\s(?:feat\.?|ft\.?|featuring)\s/i)[0].trim();

const firstArtist = (meta) => meta?.artist?.artists?.[0];
const PLACEHOLDER_ARTISTS = new Set(['variousartists', 'unknown', 'noartist', 'anonymous', 'traditional']);

/**
 * Grows one cluster per seed, adding one song per cluster in turn, until `size` songs are chosen.
 * Rank = sum(score / highest score of that list) / (1 + songs of other clusters listing the candidate).
 *
 * reserved: ids that are added later but already count toward the artist limit.
 * similar(id) -> [{ id, score }], metadata(ids) -> Map(id -> metadata or null).
 * Returns the ids in the order they were chosen, seeds first.
 */
export async function growSelection({ seeds, reserved = [], banned = new Set(), size, similar, metadata, onPick = () => {} }) {
  const chosen = new Set(seeds);
  const perArtist = new Map();
  const songKeys = new Set();
  const info = await metadata([...seeds, ...reserved]);
  const keyOf = (id) => `${firstArtist(info.get(id)).artist_mbid} ${plainTitle(info.get(id).recording.name)}`;
  const register = (id) => {
    const artist = firstArtist(info.get(id)).artist_mbid;
    perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    songKeys.add(keyOf(id));
  };
  const allowed = (id) => {
    const artist = firstArtist(info.get(id));
    return Boolean(artist?.artist_mbid)
      && Boolean(info.get(id).recording?.name)
      && !PLACEHOLDER_ARTISTS.has(plain(artist.name ?? ''))
      && (perArtist.get(artist.artist_mbid) ?? 0) < MAX_PER_ARTIST
      && !songKeys.has(keyOf(id));
  };

  const listedBy = new Map(); // candidate -> how many chosen songs list it
  const lists = new Map();
  const addList = async (id) => {
    const rows = (await similar(id)).filter((row) => row.id !== id);
    lists.set(id, rows);
    for (const row of rows) listedBy.set(row.id, (listedBy.get(row.id) ?? 0) + 1);
  };

  for (const id of [...seeds, ...reserved]) register(id);
  for (const id of seeds) await addList(id);

  const clusters = seeds.map((id) => [id]);
  const active = new Set(clusters);
  while (chosen.size < size && active.size > 0) {
    for (const cluster of clusters) {
      if (chosen.size >= size) break;
      if (!active.has(cluster)) continue;

      const strength = new Map();
      const listedInside = new Map();
      for (const member of cluster) {
        const rows = lists.get(member);
        const highest = Math.max(...rows.map((row) => row.score));
        for (const { id, score } of rows) {
          if (chosen.has(id) || banned.has(id) || reserved.includes(id)) continue;
          strength.set(id, (strength.get(id) ?? 0) + score / highest);
          listedInside.set(id, (listedInside.get(id) ?? 0) + 1);
        }
      }
      const ranked = [...strength]
        .map(([id, sum]) => ({ id, rank: sum / (1 + listedBy.get(id) - listedInside.get(id)) }))
        .sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1));

      let pick;
      for (let i = 0; i < ranked.length && !pick; i += LOOKAHEAD) {
        const ids = ranked.slice(i, i + LOOKAHEAD).map((candidate) => candidate.id);
        for (const [id, meta] of await metadata(ids.filter((id) => !info.has(id)))) info.set(id, meta);
        pick = ids.find(allowed);
      }
      if (!pick) {
        active.delete(cluster); // limits only get tighter, so this cluster is finished
        continue;
      }
      chosen.add(pick);
      cluster.push(pick);
      register(pick);
      await addList(pick);
      onPick({ id: pick, meta: info.get(pick), count: chosen.size });
    }
  }
  return [...chosen];
}

/**
 * Up to eight tags per song: the song's own first, then the artist's, each by count.
 * Kept: genre tags, and tags used on songs of at least two different artists.
 */
export function chooseTags(metadataById) {
  const byCount = (a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1);
  const artistsWithTag = new Map();
  for (const meta of metadataById.values()) {
    for (const { tag } of [...(meta.tag?.recording ?? []), ...(meta.tag?.artist ?? [])]) {
      if (!artistsWithTag.has(tag)) artistsWithTag.set(tag, new Set());
      artistsWithTag.get(tag).add(firstArtist(meta).artist_mbid);
    }
  }
  const usable = ({ tag, count, genre_mbid }) =>
    count >= 1 && !/(^|[^a-z])temp([^a-z]|$)|charts/i.test(tag) && (Boolean(genre_mbid) || artistsWithTag.get(tag).size >= 2);

  const result = new Map();
  for (const [id, meta] of metadataById) {
    const tags = new Map();
    for (const group of [meta.tag?.recording ?? [], meta.tag?.artist ?? []]) {
      for (const { tag, count } of group.filter(usable).sort(byCount)) {
        if (tags.size < MAX_TAGS && !tags.has(tag)) tags.set(tag, count);
      }
    }
    result.set(id, [...tags].map(([name, count]) => ({ name, count })));
  }
  return result;
}

/** One line per unordered pair of chosen songs; a pair may appear in only one of the two lists. */
export async function collectEdges(ids, similar) {
  const chosen = new Set(ids);
  const edges = new Map();
  for (const id of ids) {
    for (const row of await similar(id)) {
      if (row.id === id || !chosen.has(row.id)) continue;
      const [source, target] = id < row.id ? [id, row.id] : [row.id, id];
      const key = `${source} ${target}`;
      const known = edges.get(key);
      if (known && known.score !== row.score) {
        throw new Error(`The two directions of ${key} disagree: ${known.score} and ${row.score}`);
      }
      edges.set(key, { source, target, score: row.score });
    }
  }
  return [...edges.values()].sort((a, b) => (a.source + a.target < b.source + b.target ? -1 : 1));
}

export const regionOf = (meta) => (firstArtist(meta).area === 'South Korea' ? 'KR' : 'OTHER');
