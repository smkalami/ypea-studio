// Non-dominated Sorting Genetic Algorithm II, from ypea/algorithms/nsga.py (NSGAII). Its parts that the other
// solvers with several objectives share (the sort, the crowding distance, SBX and polynomial mutation) live in
// pareto.ts and operators.ts.

import type { Population } from "../evaluator.ts";
import { NativeOperators, polynomialMutation, sbx } from "../operators.ts";
import { crowdingDistance, nondominatedSort } from "../pareto.ts";
import type { Rng } from "../rng.ts";
import { type Context, initialPopulation, type Method, type ParamSpec, popSize, searchSpace } from "./common.ts";

/** Rows `idx` of a population with m objectives per row. */
export function takeRows(pop: Population, idx: ArrayLike<number>, dim: number, m: number): Population {
  const n = idx.length, X = new Float64Array(n * dim), F = new Float64Array(n * m), V = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    const i = idx[t];
    X.set(pop.X.subarray(i * dim, (i + 1) * dim), t * dim);
    F.set(pop.F.subarray(i * m, (i + 1) * m), t * m);
    V[t] = pop.V[i];
  }
  return { n, X, F, V };
}

/** Populations one after another (ypea's Population.concat). */
export function concatRows(a: Population, b: Population): Population {
  const join = (p: Float64Array, q: Float64Array) => {
    const out = new Float64Array(p.length + q.length);
    out.set(p);
    out.set(q, p.length);
    return out;
  };
  return { n: a.n + b.n, X: join(a.X, b.X), F: join(a.F, b.F), V: join(a.V, b.V) };
}

/**
 * ypea's crowded_tournament: the winners of `n` binary tournaments, the lower front first, then the larger
 * crowding distance, and a full tie by a fair coin. Draw order: every first competitor, every second, every coin.
 */
export function crowdedTournament(rng: Rng, rank: ArrayLike<number>, crowd: ArrayLike<number>, n: number): Int32Array {
  const size = rank.length, a = new Int32Array(n), b = new Int32Array(n), coin = new Float64Array(n), out = new Int32Array(n);
  for (let i = 0; i < n; i++) a[i] = rng.integers(0, size);
  for (let i = 0; i < n; i++) b[i] = rng.integers(0, size);
  for (let i = 0; i < n; i++) coin[i] = rng.random();
  for (let i = 0; i < n; i++) {
    const p = a[i], q = b[i], tie = rank[p] === rank[q] && crowd[p] === crowd[q];
    out[i] = rank[p] < rank[q] || (rank[p] === rank[q] && crowd[p] > crowd[q]) || (tie && coin[i] < 0.5) ? p : q;
  }
  return out;
}

/** The settings of SBX and polynomial mutation, written in a script as ypea's operator objects. */
export const OPERATOR_SETTINGS = ["crossover_eta", "crossover_prob", "mutation_eta", "mutation_prob"];

/**
 * The crossover and the mutation of the NSGA solvers on batches of codes: SBX and polynomial mutation on the codes,
 * or with space "native" the native operators of each variable type, Real variables keeping the code operators
 * (ypea's native_variation with code_types=(Real,)).
 */
export function variation(ctx: Context) {
  const { rng, dim } = ctx, s = ctx.settings as Record<string, number>;
  const native = searchSpace(ctx.method, ctx.settings, ctx.evaluator.problem.variables.map((v) => v.spec.type)) === "native" ? new NativeOperators(ctx.evaluator.problem.variables, {}, ["real"]) : null;
  // ypea takes SBX and polynomial mutation as objects on the codes, which space "native" refuses: there decimal
  // numbers get the paper's operators, so the four settings must keep their defaults
  const own = OPERATOR_SETTINGS.filter((key) => ctx.settings[key] !== ctx.method.params[key].default);
  if (native && own.length) throw new Error(`${ctx.method.name}: with space "native", decimal numbers get SBX and polynomial mutation with their default settings, so ${own.join(", ")} must keep the default`);
  const cx = ([x1, x2]: Float64Array[], rows: number, d: number) => sbx(x1, x2, rows, d, rng, s.crossover_eta, s.crossover_prob);
  const mut = ([x]: Float64Array[], rows: number, d: number) => [polynomialMutation(x, rows, d, rng, s.mutation_eta, ctx.settings.mutation_prob as number | null)];
  return {
    crossover: (x1: Float64Array, x2: Float64Array, rows: number) => (native ? native.apply("crossover", [x1, x2], rows, rng, cx) : cx([x1, x2], rows, dim)),
    mutate: (x: Float64Array, rows: number) => (native ? native.apply("mutate", [x], rows, rng, mut) : mut([x], rows, dim))[0],
  };
}

/**
 * The settings of SBX and polynomial mutation, of `space` and of `max_archive`, shared by NSGA-II, NSGA-III, SPEA2
 * and MOEA/D. Only the defaults of the crossover differ between them, as in ypea.
 */
export function nsgaParams(crossoverEta: number, crossoverProb: number): Record<string, ParamSpec> {
  return {
    crossover_eta: { kind: "number", default: crossoverEta, min: 0, max: 1000, help: "Distribution index of simulated binary crossover (SBX). Larger values keep the children closer to their parents." },
    crossover_prob: { kind: "number", default: crossoverProb, min: 0, max: 1, help: "Probability that a pair of parents is crossed." },
    mutation_eta: { kind: "number", default: 20, min: 0, max: 1000, help: "Distribution index of polynomial mutation. Larger values give smaller changes." },
    mutation_prob: { kind: "number", default: null, min: 0, max: 1, nullable: true, help: "Probability that each code changes. Empty gives 1 / n for n codes." },
    space: { kind: "choice", default: "auto", options: ["auto", "encoded", "native"], help: "What crossover and mutation work on: the codes in [0, 1], or the values themselves (an ordering stays an ordering). Decimal numbers keep SBX and polynomial mutation. Auto works on the values when every variable is an ordering, a selection or a set of groups and the four settings above keep their defaults, and on the codes otherwise." },
    max_archive: { kind: "number", default: null, min: 1, max: 1e6, integer: true, nullable: true, help: "Largest size of the front. Empty keeps every non-dominated solution. When there are more, the most crowded are dropped." },
  };
}

export const nsga2: Method = {
  id: "nsga2",
  name: "Non-dominated Sorting Genetic Algorithm II",
  ypea: "NSGAII",
  objectives: "multi",
  // ypea allows local_search here, but every local search it has solves one objective, so its check refuses them all
  memetic: false,
  objects: {
    crossover: ["operators.SBX", { eta: "crossover_eta", prob: "crossover_prob" }],
    mutation: ["operators.PolynomialMutation", { eta: "mutation_eta", prob: "mutation_prob" }],
  },
  suits: ["real", "integer", "binary", "ordering"],
  params: {
    pop_size: popSize,
    ...nsgaParams(20, 0.9),
  },
  start(ctx) {
    const { rng, evaluator: ev, dim } = ctx;
    const { signs } = ev.problem, m = signs.length, n = ctx.settings.pop_size as number;
    const { crossover, mutate } = variation(ctx);
    const rankAndCrowd = (p: Population) => {
      const rank = nondominatedSort(signs, p.F, p.V, p.n, ev.problem.penalty);
      return { rank, crowd: crowdingDistance(m, p.F, p.n, rank) };
    };
    let pop = initialPopulation(ctx, n);
    let { rank, crowd } = rankAndCrowd(pop);
    ctx.population = () => pop;
    return () => {
      const idx = crowdedTournament(rng, rank, crowd, 2 * Math.floor((n + 1) / 2)), half = idx.length / 2;
      const [y1, y2] = crossover(takeRows(pop, idx.filter((_, i) => i % 2 === 0), dim, m).X, takeRows(pop, idx.filter((_, i) => i % 2 === 1), dim, m).X, half);
      // the children interleaved, y1[0], y2[0], y1[1], ..., and the first n of them mutated
      const y = new Float64Array(n * dim);
      for (let c = 0; c < n; c++) y.set((c % 2 ? y2 : y1).subarray((c >> 1) * dim, ((c >> 1) + 1) * dim), c * dim);
      const merged = concatRows(pop, ev.evaluate(mutate(y, n)));
      const next = rankAndCrowd(merged);
      // np.lexsort((-crowd, rank)): by front, then the largest distance first, stable
      const keep = Int32Array.from({ length: merged.n }, (_, i) => i)
        .sort((a, b) => next.rank[a] - next.rank[b] || (next.crowd[b] > next.crowd[a] ? 1 : next.crowd[b] < next.crowd[a] ? -1 : 0) || a - b)
        .subarray(0, n);
      pop = takeRows(merged, keep, dim, m);
      rank = Int32Array.from(keep, (i) => next.rank[i]);
      crowd = Float64Array.from(keep, (i) => next.crowd[i]);
    };
  },
};
