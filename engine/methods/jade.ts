// JADE (adaptive DE with an optional external archive), from ypea/algorithms/adaptive_de.py:
// the class JADE on the shared core of adaptive_de.ts.

import { npMean, npSum } from "../numpy.ts";
import { adaptiveDE, cauchyF, normalCR } from "./adaptive_de.ts";
import type { Method } from "./common.ts";

export const jade: Method = {
  id: "jade",
  name: "Adaptive Differential Evolution with Optional External Archive",
  ypea: "JADE",
  suits: ["real"],
  params: {
    pop_size: { kind: "number", default: 100, min: 4, max: 1e6, integer: true, help: "Number of candidates per iteration." },
    p_best_rate: { kind: "number", default: 0.05, min: 1e-9, max: 1, help: "Fraction of best members that guide a trial vector." },
    c: { kind: "number", default: 0.1, min: 0, max: 1, help: "Learning rate of the means that F and CR are drawn around." },
    archive: { kind: "boolean", default: true, help: "Keep the archive of replaced parents, at most as many as the population." },
  },
  start(ctx) {
    const { pop_size, p_best_rate, c } = ctx.settings as Record<string, number>;
    let muF = 0.5, muCR = 0.5;
    return adaptiveDE(ctx, {
      size: pop_size,
      // the parent stays on a tie
      strict: true,
      // draw order: F with its repeats, then CR
      sample: (n) => ({ F: cauchyF(ctx, n, () => muF), CR: normalCR(ctx, n, () => muCR) }),
      pRate: () => p_best_rate,
      update(sF, sCR) {
        muCR = (1 - c) * muCR + c * npMean(sCR);
        // the Lehmer mean of F
        muF = (1 - c) * muF + (c * npSum(sF.map((f) => f * f))) / npSum(sF);
      },
      archiveSize: (n) => (ctx.settings.archive ? n : 0),
    });
  },
};
