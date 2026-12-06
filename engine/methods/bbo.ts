// Biogeography-based Optimization, from ypea/algorithms/bbo.py.

import type { Population } from "../evaluator.ts";
import { argsort, concat, type Method, popSize, initialPopulation, take } from "./common.ts";

export const bbo: Method = {
  id: "bbo",
  name: "Biogeography-based Optimization",
  ypea: "BBO",
  renamed: { mutation_prob: ["mutation_rate"] },
  suits: ["real"],
  params: {
    pop_size: { ...popSize, help: "Number of habitats." },
    keep_rate: { kind: "number", default: 0.2, min: 0, max: 1, help: "Share of the best habitats kept from one iteration to the next." },
    alpha: { kind: "number", default: 1, min: 0, max: 10, help: "Migration step. 1 copies the feature, smaller values blend it with the current one." },
    mutation_rate: { kind: "number", default: 0.1, min: 0, max: 1, help: "Probability that a feature mutates." },
    mutation_step_size: { kind: "number", default: 0.05, min: 0, max: 10, help: "Standard deviation of the mutation step, in code units." },
    mutation_step_size_damp: { kind: "number", default: 0.99, min: 1e-9, max: 10, help: "The step size is multiplied by this after every iteration." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const s = ctx.settings as Record<string, number>;
    const n = s.pop_size;
    const sorted = (p: Population) => take(p, argsort(ev, p), d);
    let pop = sorted(initialPopulation(ctx, n));
    ctx.population = () => pop;
    // halves round up
    const keep = Math.floor(s.keep_rate * n + 0.5);
    // np.linspace(1, 0, n): i * step + 1, and the last one exactly 0 (one habitat alone gets 1)
    const step = -1 / (n - 1);
    const mu = Float64Array.from({ length: n }, (_, i) => (n === 1 ? 1 : i === n - 1 ? 0 : i * step + 1));
    const lam = mu.map((m) => 1 - m);
    // the roulette wheel of each habitat on the emigration rates of the others: a running total, scaled to end at 1
    const C = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let j = 0; j < n; j++) C[i * n + j] = c += i === j ? 0 : mu[j];
      const last = Math.max(C[i * n + n - 1], 1e-300);
      for (let j = 0; j < n; j++) C[i * n + j] /= last;
    }
    let sigma = s.mutation_step_size;
    return () => {
      const X = pop.X, Xnew = X.slice();
      if (n > 1) {
        // draw order: every migration flag, then every roulette draw, then the mutation flags and normals
        const migrate = Uint8Array.from({ length: n * d }, (_, k) => (rng.random() <= lam[Math.floor(k / d)] ? 1 : 0));
        for (let k = 0; k < n * d; k++) {
          const i = Math.floor(k / d), c = k % d, u = rng.random();
          // searchsorted(side="right"): the first place whose total is above u, kept below n
          let src = 0;
          while (src < n && C[i * n + src] <= u) src++;
          src = Math.min(src, n - 1);
          if (migrate[k]) Xnew[k] = X[k] + s.alpha * (X[src * d + c] - X[k]);
        }
      }
      const mutate = Uint8Array.from({ length: n * d }, () => (rng.random() <= s.mutation_rate ? 1 : 0));
      for (let k = 0; k < n * d; k++) Xnew[k] = Xnew[k] + (mutate[k] ? sigma : 0) * rng.standardNormal();
      const next = sorted(ev.evaluate(Xnew));
      // the best `keep` old habitats and the best new ones fill the population
      const rows = Int32Array.from({ length: n }, (_, r) => (r < keep ? r : n + r - keep));
      pop = sorted(take(concat(pop, next), rows, d));
      sigma *= s.mutation_step_size_damp;
    };
  },
};
