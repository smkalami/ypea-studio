// Quality indicators of a set of objective vectors, every objective minimized, from ypea's indicators.py, with
// NumPy's order of additions (numpy.ts), so that each value matches ypea's bit for bit. `points` is the set, for
// example the front of a run, and `front` a sample of the true Pareto front. An empty set gives Infinity for the
// distance indicators and 0 for the hypervolume.
//
// The hypervolume is exact for 1 to 3 objectives. ypea estimates it above 3 objectives from NumPy's own random
// generator, which Studio cannot repeat, so Studio gives no hypervolume there.

import { npMean, npSum } from "./numpy.ts";

export type Points = number[][];

/** For each row of a, the smallest distance to the rows of b, counted only where a is worse with `plus`. */
function minDist(a: Points, b: Points, plus = false): Float64Array {
  const m = b[0].length, sq = new Float64Array(m);
  return Float64Array.from(a, (p) => {
    let best = Infinity;
    for (const q of b) {
      for (let k = 0; k < m; k++) {
        const d = plus ? Math.max(p[k] - q[k], 0) : p[k] - q[k];
        sq[k] = d * d;
      }
      best = Math.min(best, npSum(sq));
    }
    return Math.sqrt(best);
  });
}

function check(points: Points, front: Points) {
  if (!front.length) throw new Error("the reference front is empty");
}

/** Generational distance: the mean distance from each point to the nearest point of the front. */
export function gd(points: Points, front: Points): number {
  check(points, front);
  return points.length ? npMean(minDist(points, front)) : Infinity;
}

/** Inverted generational distance: the mean distance from each point of the front to the set. */
export function igd(points: Points, front: Points): number {
  check(points, front);
  return points.length ? npMean(minDist(front, points)) : Infinity;
}

/** GD+: GD with the distance counted only where a point is worse than the front. */
export function gdPlus(points: Points, front: Points): number {
  check(points, front);
  return points.length ? npMean(minDist(points, front, true)) : Infinity;
}

/** IGD+: IGD with the distance counted only where the set is worse than the front. */
export function igdPlus(points: Points, front: Points): number {
  check(points, front);
  if (!points.length) return Infinity;
  // d+(a, z) = ||max(a - z, 0)|| for each front point z against every point a
  const m = front[0].length, sq = new Float64Array(m);
  return npMean(Float64Array.from(front, (z) => {
    let best = Infinity;
    for (const a of points) {
      for (let k = 0; k < m; k++) {
        const d = Math.max(a[k] - z[k], 0);
        sq[k] = d * d;
      }
      best = Math.min(best, npSum(sq));
    }
    return Math.sqrt(best);
  }));
}

/** Rows in lexicographic order, first column first (np.lexsort with the columns reversed). */
const lexicographic = (a: number[], b: number[]) => {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k];
  return 0;
};

/** ypea's _hv2: the exact area for two objectives, every point strictly inside the reference point. */
function hv2(points: Points, ref: number[]): number {
  return hv2Sorted(points.map((r, i) => [r[0], r[1], i]).sort(byXyIndex), ref);
}
const byXyIndex = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
/** _hv2 of points already sorted by x, then y, then their place. */
function hv2Sorted(p: number[][], ref: number[]): number {
  const terms = new Float64Array(p.length);
  let prev = ref[1];
  p.forEach(([x, y], i) => {
    terms[i] = (ref[0] - x) * Math.max(prev - y, 0);
    prev = Math.min(prev, y);
  });
  return npSum(terms);
}

/** ypea's _hv3: the exact volume for three objectives, as slabs along the third objective, added in order. */
function hv3(points: Points, ref: number[]): number {
  const p = points.map((r, i) => [r, i] as const).sort((a, b) => a[0][2] - b[0][2] || a[1] - b[1]).map(([r]) => r);
  let total = 0;
  // the slab of the first i + 1 points, kept sorted as _hv2 sorts them: each new point goes in its place, so each slab costs O(n), not a sort
  const sorted: number[][] = [];
  for (let i = 0; i < p.length; i++) {
    const row = [p[i][0], p[i][1], i];
    let lo = 0, hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (byXyIndex(sorted[mid], row) < 0) lo = mid + 1;
      else hi = mid;
    }
    sorted.splice(lo, 0, row);
    const depth = (i + 1 < p.length ? p[i + 1][2] : ref[2]) - p[i][2];
    if (depth > 0) total += hv2Sorted(sorted, ref) * depth;
  }
  return total;
}

/** Does a dominate b, both minimized? */
const paretoDominates = (a: number[], b: number[]) => a.every((x, k) => x <= b[k]) && a.some((x, k) => x < b[k]);

/**
 * The volume dominated by `points` and bounded by the reference point `ref`: exact for 1 to 3 objectives.
 * Points that do not strictly dominate `ref` add nothing, and neither do dominated and repeated points.
 * Above 3 objectives ypea gives a Monte Carlo estimate that Studio cannot repeat, so this throws.
 */
export function hypervolume(points: Points, ref: number[]): number {
  const m = ref.length;
  if (m > 3) throw new Error("Studio computes the hypervolume exactly for up to 3 objectives only");
  let p = points.filter((r) => r.every((x, k) => x < ref[k]));
  if (!p.length) return 0;
  if (m === 1) return ref[0] - Math.min(...p.map((r) => r[0]));
  // np.unique(axis=0): sorted rows, each once, then the non-dominated ones in that order
  p = [...p].sort(lexicographic).filter((r, i, all) => i === 0 || lexicographic(r, all[i - 1]) !== 0);
  p = p.filter((r) => !p.some((q) => paretoDominates(q, r)));
  return m === 2 ? hv2(p, ref) : hv3(p, ref);
}

/** Schott's spacing: the spread of the nearest-neighbor L1 distances, 0 when evenly spaced. NaN for fewer than 2 points. */
export function spacing(points: Points): number {
  const n = points.length;
  if (n < 2) return NaN;
  const m = points[0].length, diff = new Float64Array(m);
  const d = Float64Array.from(points, (p, i) => {
    let best = Infinity;
    points.forEach((q, j) => {
      if (i === j) return;
      for (let k = 0; k < m; k++) diff[k] = Math.abs(p[k] - q[k]);
      best = Math.min(best, npSum(diff));
    });
    return best;
  });
  const mean = npMean(d);
  return Math.sqrt(npSum(d.map((x) => (mean - x) * (mean - x))) / (n - 1));
}

/** What the indicators of a run are measured against: ypea's experiment rule (experiment/runner.py, _indicators). */
export interface IndicatorBasis {
  /** The true front, every objective minimized (multiplied by its sign), or null. */
  front: Points | null;
  /** The hypervolume's reference point, every objective minimized, in the same units as the front. */
  refPoint: number[];
  ideal: number[];
  scale: number[];
  signs: number[];
}

/**
 * ypea's indicator basis: with a true front, the objectives are normalized by the front's ideal and nadir points
 * (an objective with no range is not scaled), and the default reference point is 1.1 in every normalized
 * objective. Without a front, the reference point must be given. Null when there is neither.
 */
export function indicatorBasis(signs: number[], front?: Points, refPoint?: number[]): IndicatorBasis | null {
  const m = signs.length;
  if (!front && !refPoint) return null;
  let ideal = new Array(m).fill(0), scale = new Array(m).fill(1), minimized: Points | null = null;
  if (front) {
    minimized = front.map((r) => r.map((x, k) => signs[k] * x));
    ideal = signs.map((_, k) => Math.min(...minimized!.map((r) => r[k])));
    const nadir = signs.map((_, k) => Math.max(...minimized!.map((r) => r[k])));
    scale = nadir.map((x, k) => (x > ideal[k] ? x - ideal[k] : 1));
  }
  const ref = refPoint ? refPoint.map((x, k) => signs[k] * x) : ideal.map((x, k) => x + 1.1 * scale[k]);
  return { front: minimized, refPoint: ref, ideal, scale, signs };
}

export interface FrontIndicators {
  /** The number of feasible points with finite values that the indicators measure. */
  points: number;
  /** The hypervolume of the normalized points, or null above 3 objectives. */
  hypervolume: number | null;
  spacing: number;
  /** Null without a true front. */
  gd: number | null;
  igd: number | null;
  gdPlus: number | null;
  igdPlus: number | null;
}

/**
 * ypea's front_indicators, with GD, GD+, IGD+ and spacing beside IGD and the hypervolume: only feasible rows with
 * finite values count, every objective minimized. The distances are in the objectives' own units, and the
 * hypervolume is of the normalized points against the normalized reference point.
 */
export function frontIndicators(basis: IndicatorBasis, objectives: Points, violations: ArrayLike<number>): FrontIndicators {
  const { signs, ideal, scale, front } = basis;
  const F = objectives.map((r) => r.map((x, k) => signs[k] * x)).filter((r, i) => violations[i] <= 0 && r.every(Number.isFinite));
  const normalize = (r: number[]) => r.map((x, k) => (x - ideal[k]) / scale[k]);
  return {
    points: F.length,
    hypervolume: signs.length <= 3 ? hypervolume(F.map(normalize), normalize(basis.refPoint)) : null,
    spacing: spacing(F),
    gd: front ? gd(F, front) : null,
    igd: front ? igd(F, front) : null,
    gdPlus: front ? gdPlus(F, front) : null,
    igdPlus: front ? igdPlus(F, front) : null,
  };
}

/**
 * A reference point for the hypervolume when a project has neither a true front nor `ref_point` (owner, 2026-12-07):
 * in each objective, the worst value of the given points plus 10% of their range, the usual choice in papers. Only
 * feasible points with finite values count. An objective with no range adds 10% of the size of its worst value, or
 * 0.1 when that is 0. The point is in the objectives' own senses, as `ref_point` is. Null without such a point.
 */
export function derivedRefPoint(signs: number[], fronts: { objectives: Points; violations: ArrayLike<number> }[]): number[] | null {
  const F = fronts.flatMap(({ objectives, violations }) =>
    objectives.map((r) => r.map((x, k) => signs[k] * x)).filter((r, i) => violations[i] <= 0 && r.every(Number.isFinite)));
  if (!F.length) return null;
  return signs.map((sign, k) => {
    const worst = Math.max(...F.map((r) => r[k])), best = Math.min(...F.map((r) => r[k])), range = worst - best;
    return sign * (worst + 0.1 * (range > 0 ? range : Math.abs(worst) > 0 ? Math.abs(worst) : 1));
  });
}
