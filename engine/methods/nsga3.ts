// Reference-point-based Non-dominated Sorting Genetic Algorithm III, from ypea/algorithms/nsga.py (NSGAIII and its
// helpers default_divisions, reference_points, normalize, associate and niching). It is NSGA-II with parents picked
// at random and the last front cut by niching around reference points instead of by crowding distance.

import type { Population } from "../evaluator.ts";
import { nondominatedSort } from "../pareto.ts";
import type { Rng } from "../rng.ts";
import { type Context, initialPopulation, type Method, popSize } from "./common.ts";
import { dasDennis, norm } from "./moead.ts";
import { concatRows, nsgaParams, takeRows, variation } from "./nsga2.ts";

function comb(n: number, k: number): number {
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
  return Math.round(c);
}

/** ypea's default_divisions: one layer of p divisions, or two layers (boundary, inside). */
export function defaultDivisions(m: number): number[] {
  if (m <= 5) return [({ 2: 99, 3: 12, 4: 8, 5: 6 } as Record<number, number>)[m]];
  return m <= 10 ? [3, 2] : [2, 1];
}

/** ypea's reference_points: the Das and Dennis points of each layer, the inside layer shrunk by half toward the center. */
export function referencePoints(m: number, divisions: number[]): number[][] {
  const layers = divisions.map((q) => dasDennis(comb(q + m - 1, m - 1), m));
  if (layers.length === 2) layers[1] = layers[1].map((row) => row.map((x) => 0.5 * x + 0.5 / m));
  return layers.flat();
}

/**
 * The solution of e x = 1 for a square matrix e (rows), by LU with partial pivoting as LAPACK's dgesv does it, or
 * null when a pivot is exactly zero (NumPy's LinAlgError). The result only steers choices (the intercepts of the
 * normalization), never a stored value.
 */
function solveOnes(e: number[][]): number[] | null {
  const m = e.length, a = e.map((row) => row.slice()), b = new Array<number>(m).fill(1);
  for (let j = 0; j < m; j++) {
    let p = j;
    for (let i = j + 1; i < m; i++) if (Math.abs(a[i][j]) > Math.abs(a[p][j])) p = i;
    if (a[p][j] === 0) return null;
    [a[j], a[p]] = [a[p], a[j]];
    [b[j], b[p]] = [b[p], b[j]];
    const r = 1 / a[j][j];
    for (let i = j + 1; i < m; i++) {
      const l = a[i][j] * r;
      for (let k = j + 1; k < m; k++) a[i][k] -= l * a[j][k];
      b[i] -= l * b[j];
    }
  }
  for (let j = m - 1; j >= 0; j--) {
    let s = b[j];
    for (let k = j + 1; k < m; k++) s -= a[j][k] * b[k];
    b[j] = s / a[j][j];
  }
  return b;
}

/** ypea's _intercepts: the intercepts of the hyperplane through the translated extreme points, or null. */
function intercepts(e: number[][]): number[] | null {
  const b = solveOnes(e);
  if (b === null) return null;
  const a = b.map((x) => 1 / x);
  // np.allclose(e @ b, 1): within 1e-8 + 1e-5
  const close = e.every((row) => Math.abs(row.reduce((s, x, k) => s + x * b[k], 0) - 1) <= 1e-8 + 1e-5);
  return close && a.every((x) => Number.isFinite(x) && x > 1e-6) ? a : null;
}

/** The state of the normalization that NSGA-III keeps over a run. */
interface Normal {
  ideal: number[] | null;
  extremes: number[][] | null;
}

/**
 * ypea's normalize (Algorithm 2 of Deb and Jain 2014): rows f (to be minimized) translated by the ideal point and
 * divided by the intercepts. Rows with a value that is not finite are left out and come back as NaN.
 */
export function normalize(f: number[][], state: Normal, first: boolean[], feasible: boolean[]): number[][] {
  const m = f[0]?.length ?? 0, fin = f.map((r) => r.every(Number.isFinite));
  const out = f.map((r) => r.map(() => NaN));
  if (!fin.some(Boolean)) return out;
  const anyFeasible = fin.some((x, i) => x && feasible[i]);
  const fu = f.filter((_, i) => fin[i] && (!anyFeasible || feasible[i]));
  const lowest = Array.from({ length: m }, (_, k) => Math.min(...fu.map((r) => r[k])));
  const ideal = state.ideal === null ? lowest : state.ideal.map((x, k) => Math.min(x, lowest[k]));
  const cand = state.extremes === null ? fu : [...state.extremes, ...fu];
  const extremes = Array.from({ length: m }, (_, j) => {
    let best = 0, bestValue = Infinity;
    cand.forEach((r, c) => {
      let asf = -Infinity;
      for (let i = 0; i < m; i++) asf = Math.max(asf, (r[i] - ideal[i]) / (i === j ? 1 : 1e-6));
      if (asf < bestValue) [best, bestValue] = [c, asf];
    });
    return cand[best];
  });
  state.ideal = ideal;
  state.extremes = extremes;
  let a = intercepts(extremes.map((r) => r.map((x, k) => x - ideal[k])));
  if (a === null) {
    const ff = f.filter((_, i) => fin[i]), firstFin = first.filter((_, i) => fin[i]);
    const worst = (mask: boolean[]) => Array.from({ length: m }, (_, k) => Math.max(...ff.filter((_, i) => mask[i]).map((r) => r[k] - ideal[k])));
    const all = ff.map(() => true), wide = worst(all);
    a = worst(firstFin.some(Boolean) ? firstFin : all).map((x, k) => (x > 1e-6 ? x : wide[k]));
  }
  const scale = a.map((x) => Math.max(x, 1e-12));
  f.forEach((r, i) => {
    if (fin[i]) out[i] = r.map((x, k) => (x - ideal[k]) / scale[k]);
  });
  return out;
}

/** ypea's associate: the nearest reference line of each row and the distance to it (line 0 and infinity for NaN rows). */
export function associate(fn: number[][], ref: number[][]): { pi: Int32Array; dist: Float64Array } {
  const u = ref.map((r) => {
    const length = norm(r);
    return r.map((x) => x / length);
  });
  const pi = new Int32Array(fn.length), dist = new Float64Array(fn.length);
  fn.forEach((row, i) => {
    let best = 0, bestD = Infinity;
    if (row.some(Number.isNaN)) {
      dist[i] = Infinity;
      return;
    }
    u.forEach((uh, h) => {
      // (fn @ u.T)[i, h]
      let proj = 0;
      for (let k = 0; k < row.length; k++) proj += row[k] * uh[k];
      const d = norm(row.map((x, k) => x - proj * uh[k]));
      if (d < bestD) [best, bestD] = [h, d];
    });
    pi[i] = best;
    dist[i] = bestD;
  });
  return { pi, dist };
}

/** ypea's niching (Algorithm 4): k members of the last front (`last`), picked one at a time. */
export function niching(k: number, pi: Int32Array, dist: Float64Array, last: boolean[], rhoIn: number[], rng: Rng): number[] {
  const rho = rhoIn.slice(), active = rho.map(() => true), free = last.slice(), out: number[] = [];
  while (out.length < k) {
    let low = Infinity;
    rho.forEach((r, j) => active[j] && r < low && (low = r));
    const jmin = [...rho.keys()].filter((j) => active[j] && rho[j] === low);
    const j = jmin[rng.integers(0, jmin.length)];
    const members = [...free.keys()].filter((i) => free[i] && pi[i] === j);
    if (!members.length) {
      active[j] = false;
      continue;
    }
    let s: number;
    if (rho[j] === 0) {
      s = members[0];
      for (const i of members) if (dist[i] < dist[s]) s = i;
    } else s = members[rng.integers(0, members.length)];
    out.push(s);
    free[s] = false;
    rho[j]++;
  }
  return out;
}

export const nsga3: Method = {
  id: "nsga3",
  name: "Non-dominated Sorting Genetic Algorithm III",
  ypea: "NSGAIII",
  objectives: "multi",
  memetic: false,
  autoPopSize: true,
  objects: {
    crossover: ["operators.SBX", { eta: "crossover_eta", prob: "crossover_prob" }],
    mutation: ["operators.PolynomialMutation", { eta: "mutation_eta", prob: "mutation_prob" }],
  },
  suits: ["real", "integer", "binary", "ordering"],
  params: {
    divisions: { kind: "number", default: null, min: 1, max: 1000, integer: true, nullable: true, help: "Divisions p of each objective for the reference points: comb(m + p - 1, p) points for m objectives. Empty picks them from the number of objectives, as in the paper's Table I." },
    divisions_inside: { kind: "number", default: null, min: 1, max: 1000, integer: true, nullable: true, help: "Divisions of a second, inside layer of reference points, shrunk by half toward the center, as the paper does for many objectives. Empty gives one layer." },
    pop_size: { ...popSize, default: null, nullable: true, help: "Number of candidates per iteration. Empty gives the smallest multiple of 4 at least as large as the number of reference points." },
    ...nsgaParams(30, 1),
  },
  start(ctx: Context) {
    const { rng, evaluator: ev, dim } = ctx, s = ctx.settings;
    const { signs } = ev.problem, m = signs.length;
    if (s.divisions_inside !== null && s.divisions === null) throw new Error("NSGA-III: divisions_inside needs divisions as well");
    const divisions = s.divisions === null ? defaultDivisions(m) : s.divisions_inside === null ? [s.divisions as number] : [s.divisions as number, s.divisions_inside as number];
    const ref = referencePoints(m, divisions);
    const n = (s.pop_size as number | null) ?? Math.ceil(ref.length / 4) * 4;
    const { crossover, mutate } = variation(ctx);
    const state: Normal = { ideal: null, extremes: null };
    let pop = initialPopulation(ctx, n);
    ctx.population = () => pop;
    const survive = (merged: Population) => {
      const rank = nondominatedSort(signs, merged.F, merged.V, merged.n, ev.problem.penalty);
      const last = Int32Array.from(rank).sort()[n - 1];
      let sel = [...rank.keys()].filter((i) => rank[i] <= last);
      const f = sel.map((i) => signs.map((sg, k) => sg * merged.F[i * m + k]));
      const fn = normalize(f, state, sel.map((i) => rank[i] === 0), sel.map((i) => merged.V[i] <= 0));
      if (sel.length > n) {
        const { pi, dist } = associate(fn, ref);
        const before = sel.map((i) => rank[i] < last), rho = ref.map(() => 0);
        before.forEach((b, t) => b && rho[pi[t]]++);
        const picked = niching(n - before.filter(Boolean).length, pi, dist, before.map((b) => !b), rho, rng);
        sel = [...sel.filter((_, t) => before[t]), ...picked.map((t) => sel[t])];
      }
      pop = takeRows(merged, sel, dim, m);
    };
    return () => {
      const k = 2 * Math.floor((n + 1) / 2), size = pop.n;
      const idx = Array.from({ length: k }, () => rng.integers(0, size)), half = k / 2;
      const [y1, y2] = crossover(takeRows(pop, idx.filter((_, i) => i % 2 === 0), dim, m).X, takeRows(pop, idx.filter((_, i) => i % 2 === 1), dim, m).X, half);
      const y = new Float64Array(n * dim);
      for (let c = 0; c < n; c++) y.set((c % 2 ? y2 : y1).subarray((c >> 1) * dim, ((c >> 1) + 1) * dim), c * dim);
      survive(concatRows(pop, ev.evaluate(mutate(y, n))));
    };
  },
};
