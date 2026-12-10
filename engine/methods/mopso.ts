// Multi-Objective Particle Swarm Optimization, from ypea/algorithms/mopso.py (MOPSO).

import type { Population } from "../evaluator.ts";
import { npSum } from "../numpy.ts";
import { dominates, nondominatedSort } from "../pareto.ts";
import { type Context, initialPopulation, type Method, popSize, progress } from "./common.ts";
import { concatRows, takeRows } from "./nsga2.ts";

/**
 * ypea's hypercubes: the hypercube of each of n rows of F (m per row) in a grid of `divisions` parts per objective,
 * as its index among the occupied hypercubes in lexicographic order (np.unique of the rows), and the count of each.
 */
export function hypercubes(F: ArrayLike<number>, n: number, m: number, divisions: number): { index: Int32Array; counts: number[] } {
  const lo = new Float64Array(m).fill(Infinity), hi = new Float64Array(m).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) {
      const f = F[i * m + k];
      if (Number.isFinite(f)) {
        lo[k] = Math.min(lo[k], f);
        hi[k] = Math.max(hi[k], f);
      }
    }
  }
  const cell = new Float64Array(n * m);
  for (let k = 0; k < m; k++) {
    const span = hi[k] - lo[k], ok = Number.isFinite(span) && span > 0;
    for (let i = 0; i < n; i++) {
      const f = F[i * m + k], c = !Number.isFinite(f) ? divisions - 1 : ok ? Math.floor(((f - lo[k]) / span) * divisions) : 0;
      cell[i * m + k] = Math.min(Math.max(c, 0), divisions - 1);
    }
  }
  const lex = (a: number, b: number) => {
    for (let k = 0; k < m; k++) if (cell[a * m + k] !== cell[b * m + k]) return cell[a * m + k] - cell[b * m + k];
    return 0;
  };
  const order = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => lex(a, b) || a - b);
  const index = new Int32Array(n), counts: number[] = [];
  order.forEach((i, t) => {
    if (t === 0 || lex(order[t - 1], i) !== 0) counts.push(0);
    index[i] = counts.length - 1;
    counts[counts.length - 1]++;
  });
  return { index, counts };
}

/** ypea's mutation_probability: (1 - t) ** (5 / rate), and 0 when rate is 0. */
export function mutationProbability(t: number, rate: number): number {
  const e = 5 / rate;
  // Python's float power: an exponent of 1 is exact in both languages, any other can differ in the last digit
  return rate > 0 ? (e === 1 ? 1 - t : Math.pow(1 - t, e)) : 0;
}

export const mopso: Method = {
  id: "mopso",
  name: "Multi-Objective Particle Swarm Optimization",
  ypea: "MOPSO",
  objectives: "multi",
  memetic: false,
  renamed: { mutation_rate: ["mutation_decay"] },
  suits: ["real", "integer", "binary"],
  params: {
    pop_size: { ...popSize, help: "Number of particles." },
    w: { kind: "number", default: 0.7, min: 0, max: 10, help: "Inertia weight: how much of its velocity a particle keeps. The paper uses 0.4." },
    c1: { kind: "number", default: 1, min: 0, max: 10, help: "Pull toward the particle's own best position." },
    c2: { kind: "number", default: 1, min: 0, max: 10, help: "Pull toward the particle's leader, taken from the repository." },
    repository_size: { kind: "number", default: 100, min: 1, max: 1e6, integer: true, help: "Largest number of non-dominated positions kept as leaders." },
    divisions: { kind: "number", default: 30, min: 1, max: 1e4, integer: true, help: "Grid divisions per objective, used to prefer leaders in sparse regions." },
    mutation_decay: { kind: "number", default: 0.5, min: 0, max: 1e6, help: "How fast mutation fades: the probability is (1 - t) ** (5 / mutation_decay) at a share t of the run. 0 turns mutation off." },
    max_archive: { kind: "number", default: null, min: 1, max: 1e6, integer: true, nullable: true, help: "Largest size of the front. Empty keeps every non-dominated solution. When there are more, the most crowded are dropped." },
  },
  start(ctx: Context) {
    const { rng, evaluator: ev, dim } = ctx, s = ctx.settings;
    const { signs } = ev.problem, m = signs.length, n = s.pop_size as number;
    const [w, c1, c2, divisions] = [s.w, s.c1, s.c2, s.divisions] as number[];
    const cubes = (rep: Population) => {
      const Fm = Float64Array.from(rep.F, (f, i) => signs[i % m] * f);
      return hypercubes(Fm, rep.n, m, divisions);
    };
    let repository: Population | null = null;
    const updateRepository = (fresh: Population): Population => {
      let rep = repository === null ? fresh : concatRows(repository, fresh);
      const rank = nondominatedSort(signs, rep.F, rep.V, rep.n, ev.problem.penalty);
      rep = takeRows(rep, [...rank.keys()].filter((i) => rank[i] === 0), dim, m);
      // equal objective values and violation: the first copy only
      const seen = new Set<string>(), first: number[] = [];
      for (let i = 0; i < rep.n; i++) {
        const key = [...rep.F.subarray(i * m, (i + 1) * m), rep.V[i]].map((v) => (v === 0 ? 0 : v)).join(",");
        if (!seen.has(key)) {
          seen.add(key);
          first.push(i);
        }
      }
      rep = takeRows(rep, first, dim, m);
      while (rep.n > (s.repository_size as number)) {
        const { index, counts } = cubes(rep), most = Math.max(...counts);
        const crowded = [...counts.keys()].filter((c) => counts[c] === most);
        const cube = crowded[rng.integers(0, crowded.length)];
        const members = [...index.keys()].filter((i) => index[i] === cube);
        const drop = members[rng.integers(0, members.length)];
        rep = takeRows(rep, [...index.keys()].filter((i) => i !== drop), dim, m);
      }
      return rep;
    };
    let pop = initialPopulation(ctx, n);
    let velocity = new Float64Array(n * dim);
    const pbest: Population = { n, X: pop.X.slice(), F: pop.F.slice(), V: pop.V.slice() };
    repository = updateRepository(pop);
    ctx.population = () => pop;
    return () => {
      const rep = repository!, { index, counts } = cubes(rep);
      // select_leaders: a hypercube by roulette with fitness 10 / count, then one of its members
      const fit = counts.map((c) => 10 / c), total = npSum(fit), p = fit.map((f) => f / total);
      const cube = Array.from({ length: n }, () => rng.choice(p));
      const order = Int32Array.from(index.keys()).sort((a, b) => index[a] - index[b] || a - b);
      const start = [0];
      for (let c = 1; c < counts.length; c++) start.push(start[c - 1] + counts[c - 1]);
      const leader = cube.map((c) => order[start[c] + rng.integers(0, counts[c])]);
      const r1 = rng.fill(new Float64Array(n * dim)), r2 = rng.fill(new Float64Array(n * dim));
      const X = new Float64Array(n * dim), V = new Float64Array(n * dim);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < dim; k++) {
          const q = i * dim + k, x = pop.X[q], L = rep.X[leader[i] * dim + k];
          let v = w * velocity[q] + c1 * r1[q] * (pbest.X[q] - x) + c2 * r2[q] * (L - x);
          const y = x + v;
          if (y < 0 || y > 1) v = -v;
          V[q] = v;
          X[q] = Math.min(Math.max(y, 0), 1);
        }
      }
      // mutate: with probability p a row gets one component redrawn within p of its value
      const pm = mutationProbability(progress(ctx), s.mutation_decay as number);
      const flip = Array.from({ length: n }, () => rng.random() < pm);
      const which = Array.from({ length: n }, () => rng.integers(0, dim));
      const u = Array.from({ length: n }, () => rng.random());
      for (let i = 0; i < n; i++) {
        if (!flip[i]) continue;
        const q = i * dim + which[i], x = X[q], lo = Math.max(x - pm, 0), hi = Math.min(x + pm, 1);
        X[q] = lo + u[i] * (hi - lo);
      }
      velocity = V;
      pop = ev.evaluate(X);
      repository = updateRepository(pop);
      const better = Array.from({ length: n }, (_, i) => dominates(signs, pop.F, pop.V, i, pbest.F, pbest.V, i, ev.problem.penalty));
      const worse = Array.from({ length: n }, (_, i) => dominates(signs, pbest.F, pbest.V, i, pop.F, pop.V, i, ev.problem.penalty));
      const coin = Array.from({ length: n }, () => rng.random() < 0.5);
      for (let i = 0; i < n; i++) {
        if (!(better[i] || (!worse[i] && coin[i]))) continue;
        pbest.X.set(pop.X.subarray(i * dim, (i + 1) * dim), i * dim);
        pbest.F.set(pop.F.subarray(i * m, (i + 1) * m), i * m);
        pbest.V[i] = pop.V[i];
      }
    };
  },
};
