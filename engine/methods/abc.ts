// Artificial Bee Colony, from ypea/algorithms/bee_colony.py.

import { npSum } from "../numpy.ts";
import { argsort, copyRow, type Method, minKeys, popSize, initialPopulation, randomPopulation, selectionProbs } from "./common.ts";

export const abc: Method = {
  id: "abc",
  name: "Artificial Bee Colony",
  ypea: "ABC",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, min: 2, help: "Number of food sources, each with its employed bee." },
    onlooker_count: {
      kind: "number", default: null, min: 0, max: 1e6, integer: true, nullable: true,
      help: "Onlooker bees per iteration. Empty gives the number of food sources.",
    },
    max_acceleration: { kind: "number", default: 1, min: 1e-9, max: 100, help: "Limit a of the random factor in [-a, a] that moves a bee toward or away from a partner." },
    trial_limit: {
      kind: "number", default: null, min: 1, max: 1e9, integer: true, nullable: true,
      help: "A source that fails this many times in a row is abandoned for a random one. Empty gives the onlooker count times the number of codes.",
    },
    fitness: {
      kind: "choice", default: "auto", options: ["auto", "paper", "rank"],
      help: "How onlookers choose a source. paper: by 1 / (1 + f), or 1 + |f| for a negative f. rank: by rank. auto: paper, or ranks when the problem has constraints.",
    },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const n = ctx.settings.pop_size as number, a = ctx.settings.max_acceleration as number;
    const onlookers = (ctx.settings.onlooker_count as number | null) ?? n;
    // the paper's limit is SN * D (onlookers = SN). Without onlookers, SN * D directly
    const limit = (ctx.settings.trial_limit as number | null) || Math.max((onlookers || n) * d, 1);
    const useRanks = ctx.settings.fitness === "rank" || (ctx.settings.fitness === "auto" && ev.constrained);
    const pop = initialPopulation(ctx, n);
    ctx.population = () => pop;
    const trials = new Float64Array(n);

    const probs = (): Float64Array => {
      if (useRanks) return selectionProbs(ev, pop);
      const fit = minKeys(ev, pop).map((k) => (k >= 0 ? 1 / (1 + Math.max(k, 0)) : 1 - Math.min(k, 0)));
      const total = npSum(fit);
      if (!(Number.isFinite(total) && total > 0)) return selectionProbs(ev, pop);
      return fit.map((x) => x / total);
    };

    // one random component of each source in `src` moves by phi times its distance to a random partner
    const search = (src: number[]) => {
      const m = src.length;
      // draw order: all partners, then all components, then all factors
      const k = src.map((s) => {
        const r = rng.integers(0, n - 1);
        return r >= s ? r + 1 : r;
      });
      const j = src.map(() => rng.integers(0, d));
      const phi = src.map(() => rng.uniform(-a, a));
      const X = new Float64Array(m * d);
      for (let r = 0; r < m; r++) {
        X.set(pop.X.subarray(src[r] * d, (src[r] + 1) * d), r * d);
        const c = r * d + j[r];
        X[c] = X[c] + phi[r] * (X[c] - pop.X[k[r] * d + j[r]]);
      }
      return ev.evaluate(X);
    };

    return () => {
      // employed bees
      const employed = search(Array.from({ length: n }, (_, i) => i));
      for (let i = 0; i < n; i++) {
        if (ev.better(employed.F[i], employed.V[i], pop.F[i], pop.V[i])) {
          copyRow(pop, i, employed, i, d);
          trials[i] = 0;
        } else trials[i]++;
      }

      // onlooker bees: each source keeps the best candidate its onlookers found
      if (onlookers) {
        const p = probs();
        const src = Array.from({ length: onlookers }, () => rng.choice(p));
        const found = search(src);
        const best = new Map<number, number>();
        for (const q of argsort(ev, found)) if (!best.has(src[q])) best.set(src[q], q);
        const improved = [...best].filter(([s, q]) => ev.better(found.F[q], found.V[q], pop.F[s], pop.V[s]));
        for (const [s, q] of improved) copyRow(pop, s, found, q, d);
        for (const s of src) trials[s]++;
        for (const [s] of improved) trials[s] = 0;
      }

      // scout bee: at most one per iteration
      let i = 0;
      for (let q = 1; q < n; q++) if (trials[q] > trials[i]) i = q;
      if (trials[i] >= limit) {
        copyRow(pop, i, randomPopulation(ctx, 1), 0, d);
        trials[i] = 0;
      }
    };
  },
};
