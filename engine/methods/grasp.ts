// Greedy Randomized Adaptive Search Procedure, from ypea/algorithms/grasp.py. Each iteration
// builds one solution step by step (engine/construction.ts) and runs a local search from it.
// A step chooses at random among the choices whose heuristic value is near the best. Without a
// heuristic every choice is as good, and GRASP is a random restart local search, as ypea's
// docstring says for that case.

import { Construction, type ConstructionOptions } from "../construction.ts";
import type { Method, ParamSpec } from "./common.ts";
import { descentParams, localParams, LocalSearch } from "./local_search.ts";

const { improvement, batch } = descentParams;

/** The setting "heuristic" of the solvers that build solutions step by step. */
export const heuristicParam = (larger: string): ParamSpec => ({
  kind: "heuristic", default: null,
  help: `How good each choice looks before it is evaluated, from a matrix, a vector or a column of the data, as it is or as 1 / it (for example 1 / distance for a tour). ${larger} It goes to the first variable whose table has the data's shape. Empty: every choice looks the same.`,
});

/** The settings of the construction tables, shared with the ant colony solvers. */
export const constructionParams: Record<string, ParamSpec> = {
  pheromone: {
    kind: "choice", default: "successor", options: ["successor", "position"],
    help: "How an ordering or a selection is built. successor: the next item after the item placed last. position: an item for each position.",
  },
  tour: { kind: "boolean", default: false, help: "Build an ordering as a closed tour, from a random first item (successor only)." },
  order: { kind: "choice", default: "random", options: ["random", "fixed"], help: "The order in which the positions are filled (position only)." },
};

export const grasp: Method = {
  id: "grasp",
  name: "Greedy Randomized Adaptive Search Procedure",
  ypea: "GRASP",
  memetic: false,
  renamed: { strategy: ["improvement"] },
  suits: ["integer", "binary", "ordering"],
  discrete: true,
  params: {
    heuristic: heuristicParam("Larger is better."),
    alpha: {
      kind: "number", default: null, min: 0, max: 1, nullable: true,
      help: "Greediness of a step: 0 takes the best choice, 1 any choice. Empty draws a new alpha for each construction.",
    },
    ...constructionParams,
    improvement, batch,
    candidate_size: localParams(0.1, "").candidate_size,
  },
  start(ctx) {
    const { rng } = ctx;
    const cons = new Construction(ctx.evaluator.problem.variables, ctx.settings as unknown as ConstructionOptions, grasp.name);
    const greedy = cons.heuristic(ctx.heuristic);
    const search = new LocalSearch(ctx);
    const build = () => {
      const alpha = ctx.settings.alpha === null ? rng.random() : (ctx.settings.alpha as number);
      return search.evaluate([cons.build(greedy, 1, rng, 0, undefined, alpha)]);
    };
    // x0 is improved first, before the first construction
    let pop = search.descend(ctx.x0 ? search.first() : build());
    ctx.population = () => pop;
    return () => {
      pop = search.descend(build());
    };
  },
};
