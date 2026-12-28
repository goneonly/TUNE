import { describe, expect, it } from 'vitest';
import { phonePlace, type Box, type PhoneView } from '../src/ui/notice-place';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, right: left + width, top, bottom: top + height });
/** The page at 375x812 as measured, scrolled by y. `area`: the text of the notice, as px² of its height times its width. */
function page(y: number, { area = 8000, playing = false } = {}): PhoneView {
  const graph = box(0, 105 - y, 375, 640);
  return {
    width: 375, height: 812, graph, rowLeft: 8,
    gap: { left: 121, right: 315, top: 4 - y, bottom: 52 - y },
    taken: [
      box(0, -y, 375, 105), graph, box(16, 753 - y, 343, 44), box(16, 860 - y, 343, 72),
      ...[1040, 1110, 1180, 1250, 1320, 1390, 1460].map((top) => box(16, top - y, 343, 66)),
      playing ? box(12, 700, 351, 100) : box(12, 1559 - y, 351, 64),
    ],
    heightAt: (width) => Math.max(40, Math.ceil(area / width)),
  };
}
const covered = (view: PhoneView, place: NonNullable<ReturnType<typeof phonePlace>>) => {
  const top = place.bottom - view.heightAt(place.width);
  // The top bar is one box here; its empty part is free.
  return view.taken.slice(1).filter((b) => b.top < place.bottom && b.bottom > top);
};

describe('the place of a notice on a phone', () => {
  it('at the top of the page: between the name and the menu, also while the play bar is fixed', () => {
    for (const playing of [false, true]) {
      const view = page(0, { playing });
      const place = phonePlace(view)!;
      expect(place).toMatchObject({ left: 121, width: 194 });
      expect(place.bottom).toBeLessThanOrEqual(52);
      expect(covered(view, place)).toEqual([]);
    }
  });

  it('a long text takes the whole row, not the graph', () => {
    const place = phonePlace(page(0, { area: 13000 }))!;
    expect(place).toMatchObject({ left: 8, width: 307 });
    expect(place.bottom).toBeLessThanOrEqual(52);
  });

  it('scrolled: in the sentence below the graph, or in another strip with nothing to press', () => {
    for (const [y, playing] of [[60, false], [300, false], [600, false], [200, true], [600, true]] as const) {
      const view = page(y, { playing });
      const place = phonePlace(view)!;
      expect(place).not.toBeNull();
      expect(covered(view, place)).toEqual([]);
      expect(place.bottom).toBeLessThanOrEqual(playing ? 696 : 804);
    }
  });

  it('nothing free: the upper edge while the graph fills the window, else the usual place; always inside the window', () => {
    expect(phonePlace(page(30))).toEqual({ left: 8, width: 359, bottom: 48 });
    const list = page(1000);
    list.taken.push(box(16, 0, 343, 812));
    expect(phonePlace(list)).toBeNull();
  });
});
