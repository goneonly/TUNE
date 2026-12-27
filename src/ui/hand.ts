/**
 * The hand on the graph (design doc 26): a new scene waits while the hand is still pressing or on its way, and a press that was
 * already on its way when a scene changed counts for what the hand had seen. Times in ms; tree.ts tells what happens.
 */

/** After a press on the graph the next one can be expected for this long. */
export const PRESS_CALM_MS = 800;
/** A finger does not show that it is on its way, so it gets a little longer. */
export const TOUCH_CALM_MS = 950;
/** A mouse that moved over the graph this recently is on its way. */
export const MOVE_CALM_MS = 200;
/** A new scene waits no longer than this. */
export const HOLD_MOST_MS = 2500;
/** A movement that began this soon after the scene changed was still meant for the old one: nobody decides faster. */
export const DECIDE_MS = 250;
/** A stop shorter than this does not end a movement. */
const STUTTER_MS = 80;

export function createHand(clock: () => number = () => performance.now()) {
  let pressedAt = -Infinity;
  let movedAt = -Infinity;
  let setOffAt = -Infinity;
  let isDown = false;
  let calmMs = PRESS_CALM_MS;

  /** How long the hand has to stay as it is until it counts as calm; 0 when it is. */
  const wait = () => {
    const now = clock();
    return isDown ? MOVE_CALM_MS : Math.max(0, pressedAt + calmMs - now, movedAt + MOVE_CALM_MS - now);
  };

  return {
    /** The mouse moved over the graph. */
    moved(): void {
      const now = clock();
      if (now - movedAt > STUTTER_MS) setOffAt = now;
      movedAt = now;
    },
    /** A finger or a button came down on the graph. */
    down(touch = false): void {
      isDown = true;
      calmMs = touch ? TOUCH_CALM_MS : PRESS_CALM_MS;
      pressedAt = clock();
    },
    up(): void {
      if (isDown) pressedAt = clock();
      isDown = false;
    },
    /** The mouse left the graph: it is on its way to something else. */
    left(): void {
      movedAt = -Infinity;
    },
    /** Resolves when the hand is calm, at once when it is already, and after HOLD_MOST_MS in any case. */
    async calm(): Promise<void> {
      const until = clock() + HOLD_MOST_MS;
      for (let ms = wait(); ms > 0 && clock() < until; ms = wait()) {
        await new Promise((resolve) => setTimeout(resolve, Math.ceil(Math.min(ms, until - clock()))));
      }
    },
    /** Whether a press right now, soon after a change of the scene, was meant for the one before it. */
    meantOld(changedAt: number): boolean {
      const now = clock();
      // A finger, or a mouse that has rested since before: whoever presses later than this has seen what is there now.
      if (setOffAt < changedAt && movedAt < changedAt) return now - changedAt < 2 * DECIDE_MS;
      return setOffAt < changedAt + DECIDE_MS;
    },
  };
}
