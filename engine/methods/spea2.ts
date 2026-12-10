// Strength Pareto Evolutionary Algorithm 2, from ypea/algorithms/spea2.py (SPEA2). The sort, the domination rule,
// SBX and polynomial mutation are shared with NSGA-II (pareto.ts, nsga2.ts and operators.ts).

import type { Population } from "../evaluator.ts";
import { npSum } from "../numpy.ts";
import { dominates } from "../pareto.ts";
import { type Context, initialPopulation, type Method, popSize } from "./common.ts";
import { concatRows, nsgaParams, takeRows, variation } from "./nsga2.ts";

/**
 * ypea's distances: Euclidean distances between the n rows of F (m per row), infinite to itself and where a value
 * is not finite. The squares are added in NumPy's order (npSum), so every distance is exact.
 */
export function distances(F: ArrayLike<number>, n: number, m: number): Float64Array {
  const d = new Float64Array(n * n), sq = new Float64Array(m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < m; k++) {
        const g = F[i * m + k] - F[j * m + k];
        sq[k] = g * g;
      }
      const v = Math.sqrt(npSum(sq));
      d[i * n + j] = i === j || Number.isNaN(v) ? Infinity : v;
    }
  }
  return d;
}

/** ypea's spea2_fitness with k = floor(sqrt(n)): raw fitness plus density, smaller is better. */
export function spea2Fitness(dom: Uint8Array, F: ArrayLike<number>, n: number, m: number): Float64Array {
  const strength = new Float64Array(n), raw = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) strength[i] += dom[i * n + j];
  // dom.T @ strength: whole numbers, so the order of the sum does not matter
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (dom[i * n + j]) raw[j] += strength[i];
  if (n < 2) return raw;
  const k = Math.min(Math.max(Math.floor(Math.sqrt(n)), 1), n - 1), d = distances(F, n, m);
  for (let i = 0; i < n; i++) {
    const row = d.slice(i * n, (i + 1) * n).sort();
    raw[i] += 1 / (row[k - 1] + 2);
  }
  return raw;
}

/**
 * ypea's truncate: the indices of `size` rows kept. One row at a time goes, the one whose sorted distances to the
 * rows still kept come first lexicographically (the first of equal lists). Each row's sorted list is kept and
 * shortened as rows go, which gives the same lists as sorting again.
 */
export function truncate(F: ArrayLike<number>, n: number, m: number, size: number): number[] {
  const d = distances(F, n, m), keep = Array.from({ length: n }, (_, i) => i);
  const lists = keep.map((i) => Array.from(d.subarray(i * n, (i + 1) * n)).sort((a, b) => a - b));
  const before = (a: number[], b: number[]) => {
    for (let t = 0; t < a.length; t++) if (a[t] !== b[t]) return a[t] < b[t];
    return false;
  };
  while (keep.length > size) {
    let worst = 0;
    for (let t = 1; t < keep.length; t++) if (before(lists[keep[t]], lists[keep[worst]])) worst = t;
    const gone = keep[worst];
    keep.splice(worst, 1);
    for (const i of keep) {
      const list = lists[i];
      list.splice(list.indexOf(d[i * n + gone]), 1);
    }
  }
  return keep;
}

export const spea2: Method = {
  id: "spea2",
  name: "Strength Pareto Evolutionary Algorithm 2",
  ypea: "SPEA2",
  objectives: "multi",
  memetic: false,
  objects: {
    crossover: ["operators.SBX", { eta: "crossover_eta", prob: "crossover_prob" }],
    mutation: ["operators.PolynomialMutation", { eta: "mutation_eta", prob: "mutation_prob" }],
  },
  suits: ["real", "integer", "binary", "ordering"],
  params: {
    pop_size: popSize,
    archive_size: { kind: "number", default: null, min: 1, max: 1e6, integer: true, nullable: true, help: "Size of the algorithm's own archive, from which parents are drawn. Empty uses the population size." },
    ...nsgaParams(20, 0.9),
  },
  start(ctx) {
    const { rng, evaluator: ev, dim } = ctx;
    const { signs } = ev.problem, m = signs.length, n = ctx.settings.pop_size as number;
    const size = (ctx.settings.archive_size as number | null) ?? n;
    const { crossover, mutate } = variation(ctx);
    const select = (union: Population): [Population, Float64Array] => {
      const u = union.n, dom = new Uint8Array(u * u), Fm = new Float64Array(u * m);
      for (let i = 0; i < u; i++) for (let j = 0; j < u; j++) dom[i * u + j] = +dominates(signs, union.F, union.V, i, union.F, union.V, j, ev.problem.penalty);
      for (let i = 0; i < u; i++) for (let k = 0; k < m; k++) Fm[i * m + k] = signs[k] * union.F[i * m + k];
      const fit = spea2Fitness(dom, Fm, u, m);
      const nondom = [...fit.keys()].filter((i) => fit[i] < 1);
      let chosen: number[];
      if (nondom.length > size) {
        const sub = new Float64Array(nondom.length * m);
        nondom.forEach((i, t) => sub.set(Fm.subarray(i * m, (i + 1) * m), t * m));
        chosen = truncate(sub, nondom.length, m, size).map((t) => nondom[t]);
      } else chosen = [...fit.keys()].sort((a, b) => fit[a] - fit[b] || a - b).slice(0, size);
      return [takeRows(union, chosen, dim, m), Float64Array.from(chosen, (i) => fit[i])];
    };
    let pop = initialPopulation(ctx, n);
    let [archive, fitness] = select(pop);
    ctx.population = () => pop;
    return () => {
      const a = archive.n, pairs = Math.floor((n + 1) / 2), count = 2 * pairs;
      const i0 = Array.from({ length: count }, () => rng.integers(0, a)), i1 = Array.from({ length: count }, () => rng.integers(0, a));
      const winner = i0.map((p, t) => (fitness[p] <= fitness[i1[t]] ? p : i1[t]));
      const X = takeRows(archive, winner, dim, m).X;
      const [c1, c2] = crossover(X.slice(0, pairs * dim), X.slice(pairs * dim), pairs);
      const both = new Float64Array(count * dim);
      both.set(c1);
      both.set(c2, pairs * dim);
      pop = ev.evaluate(mutate(both.slice(0, n * dim), n));
      [archive, fitness] = select(concatRows(archive, pop));
    };
  },
};
