// Random Search, from ypea/algorithms/random_search.py. The reference method of comparisons, for one objective
// or several. With several, the run keeps the front (ypea's archive), limited by max_archive.

import type { Population } from "../evaluator.ts";
import { initialPopulation, type Method, popSize, randomPopulation } from "./common.ts";

export const random: Method = {
  id: "random",
  name: "Random Search",
  ypea: "RandomSearch",
  objectives: "both",
  suits: ["real", "integer", "binary", "ordering"],
  params: {
    pop_size: popSize,
    max_archive: { kind: "number", default: null, min: 1, max: 1e6, integer: true, nullable: true, help: "With several objectives, the largest size of the front. Empty keeps every non-dominated solution. When there are more, the most crowded are dropped." },
  },
  start(ctx) {
    let pop: Population;
    const step = () => void (pop = randomPopulation(ctx, ctx.settings.pop_size as number));
    // ypea's initialize() starts from x0, and every iteration after it is random
    pop = initialPopulation(ctx, ctx.settings.pop_size as number);
    ctx.population = () => pop;
    return step;
  },
};
