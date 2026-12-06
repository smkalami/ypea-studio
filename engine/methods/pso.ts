// Particle Swarm Optimization, from ypea/algorithms/pso.py.

import { copyRow, type Method, popSize, initialPopulation } from "./common.ts";

export const pso: Method = {
  id: "pso",
  name: "Particle Swarm Optimization",
  ypea: "PSO",
  renamed: { wdamp: ["w_damp"] },
  suits: ["real"],
  params: {
    pop_size: popSize,
    w: { kind: "number", default: 0.9, min: 0, max: 10, help: "Inertia weight at the start." },
    w_damp: { kind: "number", default: 0.99, min: 1e-9, max: 1, help: "The inertia weight is multiplied by this after every iteration. Used only when w_final is empty." },
    c1: { kind: "number", default: 2, min: 0, max: 10, help: "Personal acceleration coefficient." },
    c2: { kind: "number", default: 2, min: 0, max: 10, help: "Global acceleration coefficient." },
    w_final: { kind: "number", default: 0.4, min: 0, max: 10, nullable: true, help: "The inertia weight falls in a straight line from w to this value over the run, and w_damp is not used. Empty gives the damping by w_damp." },
    max_velocity: { kind: "number", default: 0.15, min: 1e-9, max: 10, nullable: true, help: "Each velocity component is kept within this limit, in code units (0.1 is 10% of a variable's range). Empty gives no limit." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim } = ctx;
    const { pop_size: n, w_damp, c1, c2 } = ctx.settings as Record<string, number>;
    const w0 = ctx.settings.w as number, wFinal = ctx.settings.w_final as number | null, vMax = ctx.settings.max_velocity as number | null;
    let w = w0;
    let pop = initialPopulation(ctx, n);
    ctx.population = () => pop;
    const velocity = new Float64Array(n * dim);
    const pbest = { n, X: pop.X.slice(), F: pop.F.slice(), V: pop.V.slice() };
    const r1 = new Float64Array(n * dim), r2 = new Float64Array(n * dim);
    return () => {
      // the share of the budget used before this iteration (ypea's progress())
      if (wFinal !== null) w = w0 + (wFinal - w0) * Math.min(ev.nfe / ctx.budget, 1);
      // draw order: all of r1, then all of r2
      rng.fill(r1);
      rng.fill(r2);
      const X = pop.X.slice(), g = ev.bestX!;
      for (let k = 0; k < X.length; k++) {
        const x = X[k];
        let v = w * velocity[k] + c1 * r1[k] * (pbest.X[k] - x) + c2 * r2[k] * (g[k % dim] - x);
        if (vMax !== null) v = Math.min(Math.max(v, -vMax), vMax);
        X[k] = x + v;
        if (X[k] < 0 || X[k] > 1) v = -v;
        velocity[k] = v;
      }
      pop = ev.evaluate(X);
      for (let i = 0; i < n; i++) {
        if (ev.better(pop.F[i], pop.V[i], pbest.F[i], pbest.V[i])) copyRow(pbest, i, pop, i, dim);
      }
      if (wFinal === null) w *= w_damp;
    };
  },
};
