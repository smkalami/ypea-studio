// Cultural Algorithm, from ypea/algorithms/ca.py.

import type { Population } from "../evaluator.ts";
import { argsort, concat, type Method, popSize, initialPopulation, take } from "./common.ts";

export const ca: Method = {
  id: "ca",
  name: "Cultural Algorithm",
  ypea: "CA",
  renamed: { selection: ["survival", { true: "best", false: "offspring" }] },
  suits: ["real"],
  params: {
    pop_size: { ...popSize, help: "Number of individuals. Each iteration evaluates this number of offspring." },
    accept_rate: { kind: "number", default: 0.2, min: 1e-9, max: 1, help: "Share of the population, from the best, that updates the culture. At least two are accepted." },
    influence_type: {
      kind: "number", default: 4, min: 1, max: 4, integer: true,
      help: "How the culture moves an individual. 1: by the size of the normative interval. 2: toward the best solution by a fixed step. 3: toward the best solution by the size of the interval. 4: back into the interval from outside, and by beta times the size inside.",
    },
    alpha: { kind: "number", default: 0.9, min: 0, max: 100, help: "Scale of every influence step." },
    beta: { kind: "number", default: 0.2, min: 0, max: 100, help: "Scale of the step inside the normative interval, with influence type 4." },
    survival: { kind: "choice", default: "best", options: ["best", "offspring"], help: "best: the best of parents and offspring survive. offspring: every individual is replaced by its offspring." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const { pop_size: n, accept_rate, influence_type: t, alpha, beta } = ctx.settings as Record<string, number>;
    const best = ctx.settings.survival === "best";
    // halves round up, and at least two, or the normative intervals have zero width
    const accepted = Math.min(Math.max(2, Math.floor(accept_rate * n + 0.5)), n);
    const sorted = (p: Population) => take(p, argsort(ev, p), d);
    let pop = sorted(initialPopulation(ctx, n));
    ctx.population = () => pop;

    // the belief space: the situational solution, and per component an interval with the scores of its ends
    let situational = take(pop, [0], d);
    const xmin = new Float64Array(d).fill(Infinity), xmax = new Float64Array(d).fill(-Infinity);
    const worst = ev.problem.sign * Infinity;
    const LF = new Float64Array(d).fill(worst), LV = new Float64Array(d).fill(Infinity);
    const UF = new Float64Array(d).fill(worst), UV = new Float64Array(d).fill(Infinity);
    // each accepted row sees the ends that the rows before it set
    const adjust = () => {
      for (let i = 0; i < Math.min(accepted, pop.n); i++) {
        const f = pop.F[i], v = pop.V[i];
        if (ev.better(f, v, situational.F[0], situational.V[0])) situational = take(pop, [i], d);
        for (let c = 0; c < d; c++) {
          const x = pop.X[i * d + c];
          if (x < xmin[c] || ev.better(f, v, LF[c], LV[c])) [xmin[c], LF[c], LV[c]] = [x, f, v];
          if (x > xmax[c] || ev.better(f, v, UF[c], UV[c])) [xmax[c], UF[c], UV[c]] = [x, f, v];
        }
      }
    };
    adjust();

    return () => {
      const X = pop.X, s = situational.X, Y = new Float64Array(n * d);
      for (let k = 0; k < Y.length; k++) {
        const c = k % d, x = X[k];
        let dx = alpha * (t === 2 ? 0.1 : xmax[c] - xmin[c]) * rng.standardNormal();
        // toward the situational value, the step keeps its random sign when x equals it
        if (t === 2 || t === 3) dx = x < s[c] ? Math.abs(dx) : x > s[c] ? -Math.abs(dx) : dx;
        else if (t === 4) dx = x < xmin[c] ? Math.abs(dx) : x > xmax[c] ? -Math.abs(dx) : beta * dx;
        Y[k] = x + dx;
      }
      const offspring = ev.evaluate(Y);
      const merged = best ? concat(pop, offspring) : offspring;
      pop = take(merged, argsort(ev, merged).subarray(0, n), d);
      adjust();
    };
  },
};
