// SHADE (Success History based Adaptive DE), from ypea/algorithms/adaptive_de.py: the class
// SHADE on the shared core of adaptive_de.ts.

import { roundHalfEven } from "../operators.ts";
import { adaptiveDE, historyMemory } from "./adaptive_de.ts";
import type { Method } from "./common.ts";

export const shade: Method = {
  id: "shade",
  name: "Success History based Adaptive Differential Evolution",
  ypea: "SHADE",
  suits: ["real"],
  params: {
    pop_size: { kind: "number", default: 100, min: 4, max: 1e6, integer: true, help: "Number of candidates per iteration." },
    memory_size: { kind: "number", default: 100, min: 1, max: 1e6, integer: true, help: "Number of memory slots H." },
    archive_rate: { kind: "number", default: 1, min: 0, max: 10, help: "The archive holds at most this many times the population size." },
    p_best_max: { kind: "number", default: 0.2, min: 1e-9, max: 1, help: "Upper limit of the fraction of best members that guide a trial vector." },
  },
  start(ctx) {
    const { pop_size, memory_size, archive_rate, p_best_max } = ctx.settings as Record<string, number>;
    return adaptiveDE(ctx, {
      size: pop_size,
      strict: false,
      ...historyMemory(ctx, memory_size, false),
      pRate: (n) => ctx.rng.uniform(2 / n, Math.max(2 / n, p_best_max)),
      // Python's round(): halves go to the even neighbor
      archiveSize: (n) => roundHalfEven(archive_rate * n),
    });
  },
};
