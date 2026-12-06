// Random Search, from ypea/algorithms/random_search.py. The reference method of comparisons.

import type { Population } from "../evaluator.ts";
import { initialPopulation, type Method, popSize, randomPopulation } from "./common.ts";

export const random: Method = {
  id: "random",
  name: "Random Search",
  ypea: "RandomSearch",
  suits: ["real", "integer", "binary", "ordering"],
  params: { pop_size: popSize },
  start(ctx) {
    let pop: Population;
    const step = () => void (pop = randomPopulation(ctx, ctx.settings.pop_size as number));
    // ypea's initialize() starts from x0, and every iteration after it is random
    pop = initialPopulation(ctx, ctx.settings.pop_size as number);
    ctx.population = () => pop;
    return step;
  },
};
