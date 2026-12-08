// What the front viewer of the benchmark gallery decides without a page: the pair of objectives of
// the 2-D chart, and how a drag or a key turns the 3-D view. FrontView.tsx shows them.

import { HOME_VIEW, type View3d } from "../../export/figures/build.ts";

export type Pair = [x: number, y: number];

/**
 * The pair after the select of one axis (0 across, 1 up) chose objective `value`. Choosing the
 * objective that the other axis shows swaps the two, so both axes never show the same objective.
 */
export function choosePair(pair: Pair, axis: 0 | 1, value: number): Pair {
  const next: Pair = [...pair];
  if (next[1 - axis] === value) next[1 - axis] = pair[axis];
  next[axis] = value;
  return next;
}

/** The ways a front can be shown: the 3-D view only for exactly three objectives. */
export const modesOf = (objectives: number): ("2-D" | "3-D")[] => (objectives === 3 ? ["2-D", "3-D"] : ["2-D"]);

/** An azimuth from -180 to 180 degrees, and an elevation held from -90 to 90, so that the view never turns upside down. */
const tidy = ({ azim, elev }: View3d): View3d => ({ azim: ((((azim + 180) % 360) + 360) % 360) - 180, elev: Math.max(-90, Math.min(90, elev)) });

/** Degrees of turn for a pixel of drag, and for one press of an arrow key. */
export const DRAG = 0.5, STEP = 5;

/** The view after a drag of (dx, dy) pixels from `start`: to the right turns the box to the right, down tips its top toward the viewer. */
export const dragView = (start: View3d, dx: number, dy: number): View3d => tidy({ azim: start.azim - dx * DRAG, elev: start.elev + dy * DRAG });

/** The view after a key, or undefined when the key does not turn it. Home goes back to matplotlib's default view. */
export function keyView(view: View3d, key: string): View3d | undefined {
  if (key === "Home") return HOME_VIEW;
  const turn = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }[key];
  return turn && tidy({ azim: view.azim + turn[0], elev: view.elev + turn[1] });
}

/** The mark nearest to a point of the chart, in its own units: the index of a probe, or undefined when there is none. */
export function nearestMark(probes: readonly { x: number; y: number }[], x: number, y: number): number | undefined {
  let best: number | undefined, distance = Infinity;
  probes.forEach((p, k) => {
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < distance) [best, distance] = [k, d];
  });
  return best;
}

/**
 * The mark after a key on the front chart of Try It: the right and left arrows step to the next and the previous
 * solution in the order of the front (by its first objective), Home and End go to the first and the last. `at` is the
 * mark now, undefined when none is picked. Undefined for any other key.
 */
export function stepMark(count: number, at: number | undefined, key: string): number | undefined {
  if (count === 0) return undefined;
  const last = count - 1;
  return { ArrowRight: Math.min(last, (at ?? -1) + 1), ArrowLeft: Math.max(0, (at ?? count) - 1), Home: 0, End: last }[key];
}
