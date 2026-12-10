// Multiobjective Evolutionary Algorithm Based on Decomposition, from ypea/algorithms/moead.py (MOEAD). The weight
// vectors are ypea's das_dennis (benchmarks/multi.py), which NSGA-III shares for its reference points.

import { npSum } from "../numpy.ts";
import { betterKeys } from "../pareto.ts";
import { type Context, initialPopulation, type Method, popSize } from "./common.ts";
import { nsgaParams, variation } from "./nsga2.ts";

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
  return Math.round(c);
}

/**
 * ypea's das_dennis: uniform points on the unit simplex, the largest lattice with at most `nPoints` points, as rows
 * of m. The lattice with h divisions has comb(h + m - 1, m - 1) points with coordinates j / h, in the order of
 * Python's itertools.combinations of the bar positions.
 */
export function dasDennis(nPoints: number, m: number): number[][] {
  if (m < 1 || nPoints < 1) throw new Error("das_dennis needs n_points >= 1 and m >= 1");
  if (m === 1) return [[1]];
  let h = 1;
  while (comb(h + m, m - 1) <= nPoints) h++;
  const slots = h + m - 1, out: number[][] = [], bars = Array.from({ length: m - 1 }, (_, i) => i);
  for (;;) {
    const edges = [-1, ...bars, slots];
    out.push(Array.from({ length: m }, (_, k) => (edges[k + 1] - edges[k] - 1) / h));
    // the next combination in lexicographic order
    let i = m - 2;
    while (i >= 0 && bars[i] === slots - (m - 1) + i) i--;
    if (i < 0) return out;
    bars[i]++;
    for (let j = i + 1; j < m - 1; j++) bars[j] = bars[j - 1] + 1;
  }
}

/** sqrt of the sum of squares in NumPy's order: np.linalg.norm of one row. */
export function norm(v: ArrayLike<number>): number {
  return Math.sqrt(npSum(Array.from(v, (x) => x * x)));
}

/**
 * ypea's aggregate for one row f (objectives turned into minimization) and one weight vector w: the value of the
 * subproblem, smaller is better. A zero weight times an infinite value counts as 0, and NaN as infinity.
 */
export function aggregate(f: ArrayLike<number>, w: ArrayLike<number>, ideal: ArrayLike<number>, method: string, theta: number): number {
  const m = w.length, t = new Float64Array(m);
  let g: number;
  if (method === "tchebycheff") {
    g = -Infinity;
    for (let k = 0; k < m; k++) {
      const v = w[k] > 0 ? w[k] * Math.abs(f[k] - ideal[k]) : 0;
      // np.max returns NaN as soon as one value is NaN
      g = Number.isNaN(v) || Number.isNaN(g) ? NaN : Math.max(g, v);
    }
  } else if (method === "weighted_sum") {
    for (let k = 0; k < m; k++) t[k] = w[k] > 0 ? w[k] * f[k] : 0;
    g = npSum(t);
  } else {
    const length = norm(w), u = Array.from(w, (x) => x / length), diff = Array.from(f, (x, k) => x - ideal[k]);
    for (let k = 0; k < m; k++) t[k] = diff[k] * u[k];
    const d1 = npSum(t);
    g = d1 + theta * norm(diff.map((x, k) => x - d1 * u[k]));
  }
  return Number.isNaN(g) ? Infinity : g;
}

export const moead: Method = {
  id: "moead",
  name: "Multiobjective Evolutionary Algorithm Based on Decomposition",
  ypea: "MOEAD",
  objectives: "multi",
  memetic: false,
  renamed: { batch: ["update", { false: "steady", true: "generational" }] },
  objects: {
    crossover: ["operators.SBX", { eta: "crossover_eta", prob: "crossover_prob" }],
    mutation: ["operators.PolynomialMutation", { eta: "mutation_eta", prob: "mutation_prob" }],
  },
  suits: ["real", "integer", "binary", "ordering"],
  params: {
    pop_size: { ...popSize, help: "Number of subproblems wanted. The weights are the largest even lattice with at most this many points, so with three or more objectives the population can be smaller." },
    neighbors: { kind: "number", default: 20, min: 2, max: 1e6, integer: true, help: "Size of each neighborhood: the subproblems with the closest weights, itself included." },
    decomposition: { kind: "choice", default: "tchebycheff", options: ["tchebycheff", "weighted_sum", "pbi"], help: "How each subproblem joins the objectives into one value: Tchebycheff, a weighted sum (reaches only the convex parts of a front), or the penalty-based boundary intersection." },
    theta: { kind: "number", default: 5, min: 0, max: 1e6, help: "Penalty factor of the boundary intersection (pbi)." },
    ...nsgaParams(20, 1),
    update: { kind: "choice", default: "steady", options: ["steady", "generational"], help: "Steady follows the paper: each child updates the population before the next is bred. Generational breeds all children of an iteration first and evaluates them together." },
  },
  start(ctx: Context) {
    const { rng, evaluator: ev, dim } = ctx, s = ctx.settings;
    const { signs } = ev.problem, m = signs.length;
    if ((s.pop_size as number) < m) throw new Error(`MOEA/D needs a population size of at least the number of objectives (${m})`);
    const weights = dasDennis(s.pop_size as number, m), n = weights.length, t = Math.min(s.neighbors as number, n);
    const B = weights.map((wi) => {
      const dist = weights.map((wj) => norm(wi.map((x, k) => x - wj[k])));
      return Int32Array.from(dist.keys()).sort((a, b) => dist[a] - dist[b] || a - b).subarray(0, t);
    });
    const { crossover, mutate } = variation(ctx);
    const method = s.decomposition as string, theta = s.theta as number;
    const minimized = (F: Float64Array, i: number) => Array.from({ length: m }, (_, k) => signs[k] * F[i * m + k]);
    const pop = initialPopulation(ctx, n);
    const ideal = new Float64Array(m).fill(Infinity);
    for (let i = 0; i < n; i++) minimized(pop.F, i).forEach((f, k) => (ideal[k] = Math.min(ideal[k], f)));
    ctx.population = () => pop;
    const update = (i: number, X: Float64Array, F: Float64Array, V: Float64Array, row: number) => {
      const child = minimized(F, row);
      child.forEach((f, k) => (ideal[k] = Math.min(ideal[k], f)));
      const js = B[i];
      const gNew = Array.from(js, (j) => aggregate(child, weights[j], ideal, method, theta));
      const gOld = Array.from(js, (j) => aggregate(minimized(pop.F, j), weights[j], ideal, method, theta));
      js.forEach((j, q) => {
        // the child replaces the solution unless the solution is strictly better (the project's rule on the subproblem values)
        const old = betterKeys(gOld[q], pop.V[j], gNew[q], V[row], ev.problem.penalty);
        if (old) return;
        pop.X.set(X.subarray(row * dim, (row + 1) * dim), j * dim);
        pop.F.set(F.subarray(row * m, (row + 1) * m), j * m);
        pop.V[j] = V[row];
      });
    };
    return () => {
      const k = Int32Array.from({ length: n }, () => rng.integers(0, t));
      const k2 = Int32Array.from({ length: n }, (_, i) => (k[i] + 1 + rng.integers(0, t - 1)) % t);
      const rows = (pick: Int32Array, i: number) => pop.X.subarray(B[i][pick[i]] * dim, (B[i][pick[i]] + 1) * dim);
      if (s.update === "generational") {
        const x1 = new Float64Array(n * dim), x2 = new Float64Array(n * dim);
        for (let i = 0; i < n; i++) {
          x1.set(rows(k, i), i * dim);
          x2.set(rows(k2, i), i * dim);
        }
        const start = ev.nfe, children = ev.evaluate(mutate(crossover(x1, x2, n)[0], n));
        for (let i = 0; i < ev.nfe - start; i++) update(i, children.X, children.F, children.V, i);
        return;
      }
      for (let i = 0; i < n; i++) {
        const y = crossover(rows(k, i).slice(), rows(k2, i).slice(), 1)[0];
        const child = ev.evaluate(mutate(y, 1));
        update(i, child.X, child.F, child.V, 0);
        if (ev.done) break;
      }
    };
  },
};
