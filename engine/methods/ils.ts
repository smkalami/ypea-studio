// Iterated Local Search, from ypea/algorithms/ils.py. One iteration perturbs the current
// local optimum, runs a local search from the result, and keeps the new local optimum or not.

import type { Population } from "../evaluator.ts";
import type { Method } from "./common.ts";
import { ALL_KINDS, descentParams, localParams, LocalSearch } from "./local_search.ts";

export const ils: Method = {
  id: "ils",
  name: "Iterated Local Search",
  ypea: "ILS",
  memetic: false,
  renamed: { strategy: ["improvement"] },
  suits: ALL_KINDS,
  params: {
    strength: { kind: "number", default: 3, min: 1, max: 1e6, integer: true, help: "Random moves in one perturbation." },
    perturbation: {
      kind: "choice", default: "random", options: ["random", "double_bridge"],
      help: "With random, moves of any kind, each on different elements. With double_bridge, every ordering of at least 4 items is cut into four parts A B C D and joined as A C B D, and the other variables get random moves.",
    },
    acceptance: {
      kind: "choice", default: "restart", options: ["restart", "better", "random_walk", "lsmc"],
      help: "When the new local optimum is kept. With better, only when it is better. With restart, the same, and the search starts again from a random solution after restart_after iterations without a new best. With random_walk, always. With lsmc, also a worse one with a probability that falls with how much worse it is.",
    },
    restart_after: { kind: "number", default: 100, min: 1, max: 1e9, integer: true, help: "Iterations without a new best solution before a restart." },
    temperature: { kind: "number", default: 0.01, min: 1e-12, max: 1e6, help: "For lsmc: a result worse by this fraction of the current value is kept with probability 1 / e." },
    ...descentParams,
    ...localParams(0.1, "First step of decimal numbers, as a fraction of each range."),
  },
  start(ctx) {
    const { rng, evaluator: ev } = ctx;
    const { strength, perturbation, acceptance, restart_after, temperature } = ctx.settings as { strength: number; perturbation: string; acceptance: string; restart_after: number; temperature: number };
    const variables = ev.problem.variables, sign = ev.problem.sign;
    const bridged = (n: number | false) => perturbation === "double_bridge" && n !== false && n >= 4;
    const sizeOf = (i: number) => (variables[i].spec.type === "permutation" ? variables[i].codeSize : false);
    if (perturbation === "double_bridge" && !variables.some((_, i) => bridged(sizeOf(i)))) {
      throw new Error(`${ils.name}: "double_bridge" needs an ordering of at least 4 items`);
    }
    const search = new LocalSearch(ctx), nb = search.nb;
    let stall = 0;
    let pop = search.descend(search.first());
    ctx.population = () => pop;

    const perturb = (code: Float64Array): Float64Array => {
      let rest = strength;
      if (perturbation === "double_bridge") {
        code = code.slice();
        let offset = 0;
        variables.forEach((v, index) => {
          const n = v.codeSize;
          if (bridged(sizeOf(index))) {
            const order = Array.from(v.decode(code, offset) as Int32Array);
            // three cut points from 1 to n - 1
            const [i, j, k] = Array.from(rng.permutation(n - 1).subarray(0, 3), (cut) => cut + 1).sort((a, b) => a - b);
            [...order.slice(0, i), ...order.slice(j, k), ...order.slice(i, j), ...order.slice(k)].forEach((item, rank) => (code[offset + item] = (rank + 0.5) / n));
          }
          offset += n;
        });
        if (variables.every((v) => v.spec.type === "permutation")) rest = 0;
      }
      return rest ? nb.randomMoves(code, rest, rng, true) : code;
    };

    const accept = (trial: Population): boolean => {
      if (search.better(trial, 0, pop) || acceptance === "random_walk") return true;
      if (acceptance !== "lsmc" || !(Number.isFinite(trial.V[0]) && trial.V[0] <= 0 && pop.V[0] <= 0)) return false;
      const current = sign * pop.F[0], next = sign * trial.F[0];
      if (!(Number.isFinite(current) && Number.isFinite(next))) return false;
      const worse = (next - current) / Math.max(Math.abs(current), 1e-12);
      // Math.exp can differ from NumPy's exp in the last digit, so a draw within one unit in
      // the last place of the probability can decide differently
      return rng.random() < Math.exp(-worse / temperature);
    };

    return () => {
      // the best before this iteration, because the evaluations below update it
      const bestF = ev.bestF, bestV = ev.bestV;
      const lost = search.lost(pop);
      // a non-finite solution says nothing about its neighbors: start elsewhere
      const trial = search.descend(lost ? search.random() : search.evaluate([perturb(pop.X)]));
      if (lost || accept(trial)) pop = trial;
      stall = ev.better(ev.bestF, ev.bestV, bestF, bestV) ? 0 : stall + 1;
      if (acceptance === "restart" && stall >= restart_after && !ev.done) {
        stall = 0;
        pop = search.descend(search.random());
      }
    };
  },
};
