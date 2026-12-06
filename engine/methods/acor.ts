// Ant Colony Optimization for Continuous Domains, from ypea/algorithms/acor.py.

import { axisSum, npSum } from "../numpy.ts";
import { argsort, concat, type Method, popSize, initialPopulation, take } from "./common.ts";

export const acor: Method = {
  id: "acor",
  name: "Ant Colony Optimization for Continuous Domains",
  ypea: "ACOR",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, min: 2, help: "Archive size (k): the best solutions found so far." },
    sample_count: { kind: "number", default: 50, min: 1, max: 1e6, integer: true, help: "New solutions (ants) per iteration (m)." },
    q: { kind: "number", default: 0.5, min: 1e-9, max: 100, help: "Intensification factor. Small values favor the best solutions of the archive." },
    zeta: { kind: "number", default: 1, min: 1e-9, max: 100, help: "Deviation distance ratio (the paper's xi). Larger values slow convergence." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const { pop_size: k, sample_count: m, q, zeta } = ctx.settings as Record<string, number>;
    const sortPop = (p: ReturnType<typeof initialPopulation>, keep: number) => take(p, argsort(ev, p).subarray(0, keep), d);
    let pop = sortPop(initialPopulation(ctx, k), k);
    ctx.population = () => pop;
    // Math.exp can differ from NumPy's exp in the last digit, so a guide draw that lands within
    // one unit in the last place of a boundary of the running total can pick another guide.
    const qk = q * k;
    const w = Float64Array.from({ length: k }, (_, l) => {
      const t = l / qk;
      return Math.exp(-0.5 * (t * t)) / (qk * Math.sqrt(2 * Math.PI));
    });
    const total = npSum(w);
    const weights = w.map((x) => x / total);
    const gaps = new Float64Array(k * d);
    return () => {
      const S = pop.X;
      // one guide per new solution, used for all its components
      const guide = Int32Array.from({ length: m }, () => rng.choice(weights));
      const X = new Float64Array(m * d);
      for (let s = 0; s < m; s++) {
        const g = guide[s] * d;
        for (let e = 0; e < k; e++) for (let c = 0; c < d; c++) gaps[e * d + c] = Math.abs(S[g + c] - S[e * d + c]);
        const sum = axisSum(gaps, k, d);
        for (let c = 0; c < d; c++) X[s * d + c] = S[g + c] + ((zeta * sum[c]) / (k - 1)) * rng.standardNormal();
      }
      // archive first, so the stable sort keeps old solutions on ties
      pop = sortPop(concat(pop, ev.evaluate(X)), k);
    };
  },
};
