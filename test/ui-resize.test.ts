// @vitest-environment jsdom
/** What is watched for its size never gets another size from the work that follows (docs/impl/v3/c-small-fixes.md). */
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createFinalPick } from '../src/ui/carousel';
import { createTree } from '../src/ui/tree';

afterEach(() => { vi.unstubAllGlobals(); });

it('the graph watches the room it has, and the cards the whole window', () => {
  const watched: string[] = [];
  vi.stubGlobal('ResizeObserver', class { observe(el: Element) { watched.push(el.className); } unobserve() {} disconnect() {} });
  const tree = createTree({ song: (id) => ({ id, title: id, artist: '가수' }), name: () => '테스트', reason: () => null, onPress: () => {}, onResize: () => {}, isNarrow: () => true });
  createFinalPick({ platform: () => 'youtube' });
  expect(watched).toEqual(['tree-room', 'final-pick']);
  expect(tree.el.querySelector('.tree-room')).not.toBeNull();
  // On a phone the height of the frame follows from the graph, so only the width may be watched there.
  const css = readFileSync('src/ui/style.css', 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 899px)'));
  expect(phone).toContain('.tree-room { height: 0; }');
});
