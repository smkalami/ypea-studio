// Invasive Weed Optimization, from ypea/algorithms/iwo.py.

import { argsort, concat, type Method, minKeys, popSize, initialPopulation, ranks, take } from "./common.ts";

export const iwo: Method = {
  id: "iwo",
  name: "Invasive Weed Optimization",
  ypea: "IWO",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, default: 20, help: "Largest number of weeds. Competitive exclusion keeps the best ones." },
    initial_pop_size: { kind: "number", default: 10, min: 1, max: 1e6, integer: true, help: "Number of weeds at the start." },
    min_seed_count: { kind: "number", default: 0, min: 0, max: 1e6, integer: true, help: "Seeds of the worst weed. Not above the seeds of the best weed." },
    max_seed_count: { kind: "number", default: 5, min: 1, max: 1e6, integer: true, help: "Seeds of the best weed." },
    step_size: { kind: "number", default: 0.1, min: 0, max: 10, help: "Standard deviation of seed dispersal at the start, in code units." },
    final_step_size: { kind: "number", default: 0.001, min: 0, max: 10, help: "Standard deviation of seed dispersal at the end of the run." },
    modulation_index: { kind: "number", default: 3, min: 0, max: 100, help: "Exponent of the step size schedule." },
    fitness: {
      kind: "choice", default: "auto", options: ["auto", "paper", "rank"],
      help: "How the seed count is set. paper: linearly from the worst to the best objective value. rank: from the ranks. auto: paper, or ranks when the problem has constraints.",
    },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const s = ctx.settings as Record<string, number>;
    const smin = s.min_seed_count, smax = s.max_seed_count;
    if (smin > smax) throw new Error(`${iwo.name}: "min_seed_count" must not exceed "max_seed_count"`);
    const useRanks = ctx.settings.fitness === "rank" || (ctx.settings.fitness === "auto" && ev.constrained);
    let pop = initialPopulation(ctx, s.initial_pop_size);
    ctx.population = () => pop;

    /** For each weed, a number in [0, 1]: 0 for the worst weed, 1 for the best. */
    const seedRatio = (): Float64Array => {
      const n = pop.n;
      if (useRanks) return ranks(ev, pop).map((r) => 1 - r / Math.max(n - 1, 1));
      const k = minKeys(ev, pop);
      let best = Infinity, worst = -Infinity, any = false;
      for (const v of k) {
        if (!Number.isFinite(v)) continue;
        any = true;
        best = Math.min(best, v);
        worst = Math.max(worst, v);
      }
      if (!any) return new Float64Array(n).fill(1);
      // weeds with infinite or NaN values get the fewest seeds (ratio 0)
      if (worst === best) return k.map((v) => (Number.isFinite(v) ? 1 : 0));
      return k.map((v) => (Number.isFinite(v) ? (worst - v) / (worst - best) : 0));
    };

    return () => {
      const parents: number[] = [];
      seedRatio().forEach((ratio, i) => {
        for (let c = Math.floor(smin + (smax - smin) * ratio); c > 0; c--) parents.push(i);
      });
      let merged = pop;
      if (parents.length) {
        // the share of the budget used before this iteration (ypea's progress()). A power is not
        // guaranteed to match Python's in the last digit: with exponent 3, 8 of 17,718 measured values
        // differed (Python on Windows was the side that was not correctly rounded), and then a run can
        // drift. 60 seeded runs of 20,000 evaluations at the defaults were all identical.
        const frac = 1 - Math.min(ev.nfe / ctx.budget, 1);
        const step = frac ** s.modulation_index * (s.step_size - s.final_step_size) + s.final_step_size;
        const X = new Float64Array(parents.length * d);
        for (let k = 0; k < X.length; k++) X[k] = pop.X[parents[Math.floor(k / d)] * d + (k % d)] + step * rng.standardNormal();
        merged = concat(pop, ev.evaluate(X));
      }
      pop = take(merged, argsort(ev, merged).subarray(0, s.pop_size), d);
    };
  },
};
