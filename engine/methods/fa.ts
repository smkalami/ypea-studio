// Firefly Algorithm, from ypea/algorithms/fa.py.

import type { Population } from "../evaluator.ts";
import { npSum } from "../numpy.ts";
import { argsort, concat, type Method, popSize, initialPopulation, ranks, take } from "./common.ts";

export const fa: Method = {
  id: "fa",
  name: "Firefly Algorithm",
  ypea: "FA",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, help: "Number of fireflies." },
    gamma: { kind: "number", default: 1, min: 0, max: 1e6, help: "Light absorption coefficient. 0 makes the attraction the same at every distance." },
    beta_base: { kind: "number", default: 2, min: 1e-9, max: 100, help: "Attractiveness at distance zero." },
    alpha: { kind: "number", default: 0.2, min: 1e-9, max: 100, help: "Randomization coefficient at the start." },
    alpha_damp: { kind: "number", default: 0.99, min: 1e-9, max: 10, help: "The randomization coefficient is multiplied by this after every iteration." },
    delta: { kind: "number", default: 0.05, min: 1e-9, max: 100, help: "Scale of the random step, in code units." },
    m: { kind: "number", default: 2, min: 1, max: 100, help: "Exponent of the distance in the attractiveness." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const s = ctx.settings as Record<string, number>;
    const n = s.pop_size, sqrtD = Math.sqrt(d);
    const sorted = (p: Population) => take(p, argsort(ev, p), d);
    let pop = initialPopulation(ctx, n);
    ctx.population = () => pop;
    let alpha = s.alpha;
    const diff = new Float64Array(d), sq = new Float64Array(d);
    return () => {
      pop = sorted(pop);
      const old = pop.X, rank = ranks(ev, pop), X = old.slice();
      const step = alpha * s.delta;
      // firefly j (in order from the brightest) attracts every dimmer firefly i
      for (let j = 0; j < n; j++) {
        const rows: number[] = [];
        for (let i = 0; i < n; i++) if (rank[i] > rank[j]) rows.push(i);
        if (!rows.length) continue;
        // each row's attraction, from its distance before this firefly moves it
        const pull = rows.map((i) => {
          for (let c = 0; c < d; c++) {
            diff[c] = old[j * d + c] - X[i * d + c];
            sq[c] = diff[c] * diff[c];
          }
          const r = Math.sqrt(npSum(sq)) / sqrtD;
          // NumPy squares for a power of 2. Math.exp, and Math.pow for another power, can differ
          // from NumPy in the last digit, and the difference then moves the fireflies.
          return s.beta_base * Math.exp(-s.gamma * (s.m === 2 ? r * r : r ** s.m));
        });
        // draw order: a uniform for every component of every row, then the random steps
        const u = rng.fill(new Float64Array(rows.length * d));
        rows.forEach((i, q) => {
          for (let c = 0; c < d; c++) {
            const k = i * d + c;
            X[k] = X[k] + (pull[q] * u[q * d + c] * (old[j * d + c] - X[k]) + step * rng.uniform(-1, 1));
          }
        });
      }
      // the brightest fireflies (no brighter neighbor) make a random walk
      for (let i = 0; i < n; i++) {
        if (rank[i] !== 0) continue;
        for (let c = 0; c < d; c++) X[i * d + c] = X[i * d + c] + step * rng.uniform(-1, 1);
      }
      const all = concat(pop, ev.evaluate(X));
      pop = take(all, argsort(ev, all).subarray(0, n), d);
      alpha *= s.alpha_damp;
    };
  },
};
