// L-SHADE (SHADE with linear population size reduction), from ypea/algorithms/adaptive_de.py:
// the class LSHADE on the shared core of adaptive_de.ts.

import { roundHalfEven } from "../operators.ts";
import { adaptiveDE, historyMemory } from "./adaptive_de.ts";
import { argsort, type Method, plannedIterations, take } from "./common.ts";

export const lshade: Method = {
  id: "lshade",
  name: "Success History based Adaptive Differential Evolution with Linear Population Size Reduction",
  ypea: "LSHADE",
  autoPopSize: true,
  suits: ["real"],
  params: {
    pop_size: { kind: "number", default: null, min: 4, max: 1e6, integer: true, nullable: true, help: "Number of candidates at the start. Empty gives 18 times the number of codes." },
    min_pop_size: { kind: "number", default: 4, min: 4, max: 1e6, integer: true, help: "Number of candidates at the end of the run." },
    memory_size: { kind: "number", default: 6, min: 1, max: 1e6, integer: true, help: "Number of memory slots H." },
    archive_rate: { kind: "number", default: 2.6, min: 0, max: 10, help: "The archive holds at most this many times the current population size." },
    p_best_rate: { kind: "number", default: 0.11, min: 1e-9, max: 1, help: "Fraction of best members that guide a trial vector." },
  },
  start(ctx) {
    const { evaluator: ev } = ctx;
    const { min_pop_size, memory_size, archive_rate, p_best_rate } = ctx.settings as Record<string, number>;
    const first = (ctx.settings.pop_size as number | null) ?? Math.max(18 * ctx.dim, min_pop_size);
    if (first < min_pop_size) throw new Error(`${lshade.name}: "pop_size" must be at least "min_pop_size"`);
    return adaptiveDE(ctx, {
      size: first,
      strict: false,
      ...historyMemory(ctx, memory_size, true),
      pRate: () => p_best_rate,
      // Python's round(): halves go to the even neighbor
      archiveSize: (n) => roundHalfEven(archive_rate * n),
      // the size falls in a straight line with the share of the budget used, and the worst members go
      resize(pop) {
        // ypea's planned_size(): (nfe - nfe0) / max_nfe, or without max_nfe (a stage of a Sequence) iter / planned_iterations
        const progress = ctx.maxNfe !== null ? (ev.nfe - ctx.nfe0) / ctx.maxNfe : ctx.iter / plannedIterations(ctx, first);
        const n = roundHalfEven(first + (min_pop_size - first) * Math.min(progress, 1));
        return n < pop.n ? take(pop, argsort(ev, pop).subarray(0, n), ctx.dim) : pop;
      },
    });
  },
};
