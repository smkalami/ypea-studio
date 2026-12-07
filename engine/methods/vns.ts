// Variable Neighborhood Search, from ypea/algorithms/vns.py. One iteration shakes the current
// solution with k random moves and improves the result with a local search.

import type { Method } from "./common.ts";
import { ALL_KINDS, descentParams, localParams, LocalSearch } from "./local_search.ts";

export const vns: Method = {
  id: "vns",
  name: "Variable Neighborhood Search",
  ypea: "VNS",
  memetic: false,
  renamed: { strategy: ["improvement"] },
  suits: ALL_KINDS,
  params: {
    variant: {
      kind: "choice", default: "basic", options: ["basic", "general", "reduced"],
      help: "The local search after shaking. With basic, it tries all kinds of moves together. With general, it tries the kinds one after another and goes back to the first after every improvement. With reduced, there is none.",
    },
    k_max: { kind: "number", default: 5, min: 1, max: 1e6, integer: true, help: "Most random moves in one shaking. After a result that is not better, one more move is made, and after this many the count starts again at 1." },
    shaking: {
      kind: "choice", default: "distinct", options: ["distinct", "random"],
      help: "With distinct, the moves of one shaking change different elements. With random, they may change the same element again.",
    },
    ...descentParams,
    ...localParams(0.1, "First step of decimal numbers, as a fraction of each range."),
  },
  start(ctx) {
    const { rng } = ctx;
    const { variant, k_max, shaking } = ctx.settings as { variant: string; k_max: number; shaking: string };
    const search = new LocalSearch(ctx), nb = search.nb;
    const levels = variant === "basic" ? [null] : Array.from({ length: nb.levels }, (_, level) => level);
    const improved = (pop: ReturnType<LocalSearch["random"]>) => (variant === "reduced" ? pop : search.descend(pop, levels));
    let k = 1;
    let pop = improved(search.first());
    ctx.population = () => pop;

    return () => {
      // a non-finite solution says nothing about its neighbors: start elsewhere. Shaking uses the basic move of each variable.
      const trial = improved(search.lost(pop) ? search.random() : search.evaluate([nb.randomMoves(pop.X, k, rng, shaking === "distinct", 0)]));
      if (search.better(trial, 0, pop)) [pop, k] = [trial, 1];
      else k = k < k_max ? k + 1 : 1;
    };
  },
};
