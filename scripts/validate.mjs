// Dataset checks, docs 4.4. Used by collect.mjs before writing and by the data test.
import { mainArtist, MAX_PER_ARTIST, MAX_TAGS, plain } from './select.mjs';

export const MIN_KR_SONGS = 40;
export const MIN_CROSS_LINES = 10;

/** Returns every problem found; an empty list means the dataset is good. */
export function validateDataset({ meta, nodes, edges }) {
  const problems = [];
  const name = (node) => `${node.title} / ${node.artist} (${node.id})`;

  if (meta.nodeCount !== nodes.length) problems.push(`meta says ${meta.nodeCount} songs, found ${nodes.length}`);
  if (meta.edgeCount !== edges.length) problems.push(`meta says ${meta.edgeCount} lines, found ${edges.length}`);

  const byId = new Map();
  const perArtist = new Map();
  for (const node of nodes) {
    if (byId.has(node.id)) problems.push(`duplicate id: ${name(node)}`);
    byId.set(node.id, node);

    if (!Array.isArray(node.artists) || node.artists.length < 1) problems.push(`no artists: ${name(node)}`);
    if (node.tags.length < 1 || node.tags.length > MAX_TAGS) problems.push(`${node.tags.length} tags: ${name(node)}`);
    if (node.tags.some((tag) => !(tag.count >= 1))) problems.push(`tag count below 1: ${name(node)}`);
    if (new Set(node.tags.map((tag) => tag.name)).size !== node.tags.length) problems.push(`repeated tag: ${name(node)}`);

    const artist = plain(mainArtist(node.artist));
    perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
  }
  for (const [artist, count] of perArtist) {
    if (count > MAX_PER_ARTIST) problems.push(`${count} songs by ${artist}`);
  }

  const pairs = new Set();
  const connected = new Set();
  let crossLines = 0;
  for (const { source, target, score } of edges) {
    const label = `${source} - ${target}`;
    if (source >= target) problems.push(`source must be smaller than target: ${label}`);
    if (pairs.has(label)) problems.push(`duplicate line: ${label}`);
    pairs.add(label);
    if (!Number.isInteger(score) || score <= 0) problems.push(`score ${score}: ${label}`);
    if (!byId.has(source) || !byId.has(target)) {
      problems.push(`line to an unknown song: ${label}`);
      continue;
    }
    connected.add(source).add(target);
    if (byId.get(source).region !== byId.get(target).region) crossLines++;
  }
  for (const node of nodes) {
    if (!node.tagOnly && !connected.has(node.id)) problems.push(`no lines: ${name(node)}`);
    if (node.tagOnly && connected.has(node.id)) problems.push(`marked tagOnly but has lines: ${name(node)}`);
  }

  const kr = nodes.filter((node) => node.region === 'KR').length;
  if (kr < MIN_KR_SONGS) problems.push(`${kr} KR songs, need ${MIN_KR_SONGS}`);
  if (crossLines < MIN_CROSS_LINES) problems.push(`${crossLines} lines between KR and other songs, need ${MIN_CROSS_LINES}`);
  return problems;
}
