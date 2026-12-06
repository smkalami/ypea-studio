// Teaching-Learning-Based Optimization, from ypea/algorithms/tlbo.py.

import { axisSum } from "../numpy.ts";
import { argsort, copyRow, type Method, popSize, initialPopulation } from "./common.ts";

export const tlbo: Method = {
  id: "tlbo",
  name: "Teaching-Learning-Based Optimization",
  ypea: "TLBO",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, min: 2, help: "Number of learners in the class. Each iteration evaluates twice this number." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const n = ctx.settings.pop_size as number;
    const pop = initialPopulation(ctx, n);
    ctx.population = () => pop;
    // a new solution replaces its learner only when it is strictly better
    const accept = (Y: Float64Array) => {
      const next = ev.evaluate(Y);
      for (let i = 0; i < n; i++) if (ev.better(next.F[i], next.V[i], pop.F[i], pop.V[i])) copyRow(pop, i, next, i, d);
    };
    return () => {
      // teacher phase: draws of the teaching factors (1 or 2), then a uniform per component
      let X = pop.X;
      const t = argsort(ev, pop)[0] * d;
      const mean = axisSum(X, n, d).map((s) => s / n);
      const tf = Float64Array.from({ length: n }, () => rng.integers(1, 3));
      const Y = new Float64Array(n * d);
      for (let k = 0; k < Y.length; k++) Y[k] = X[k] + rng.random() * (X[t + (k % d)] - tf[Math.floor(k / d)] * mean[k % d]);
      accept(Y);

      // learner phase, on the class after the teacher phase: a partner j other than i for each learner
      X = pop.X;
      const j = Int32Array.from({ length: n }, (_, i) => {
        const r = rng.integers(0, n - 1);
        return r >= i ? r + 1 : r;
      });
      const toward = Uint8Array.from({ length: n }, (_, i) => (ev.better(pop.F[i], pop.V[i], pop.F[j[i]], pop.V[j[i]]) ? 0 : 1));
      const Z = new Float64Array(n * d);
      for (let k = 0; k < Z.length; k++) {
        const i = Math.floor(k / d), c = k % d, xj = X[j[i] * d + c];
        Z[k] = X[k] + rng.random() * (toward[i] ? xj - X[k] : X[k] - xj);
      }
      accept(Z);
    };
  },
};
