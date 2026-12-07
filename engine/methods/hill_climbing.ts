// Hill Climbing with random restarts, from ypea/algorithms/local_search.py: the class
// HillClimbing. One iteration evaluates one batch of neighbors.

import { argsort, type Method, take } from "./common.ts";
import { ALL_KINDS, descentParams, localParams, LocalSearch } from "./local_search.ts";

export const hillClimbing: Method = {
  id: "hill_climbing",
  name: "Hill Climbing",
  ypea: "HillClimbing",
  memetic: false,
  renamed: { strategy: ["improvement"] },
  suits: ALL_KINDS,
  params: {
    ...descentParams,
    restart: { kind: "boolean", default: true, help: "Start again from a random solution where no neighbor is better. Without it the run stops there." },
    ...localParams(0.1, "First step of decimal numbers, as a fraction of each range."),
  },
  start(ctx) {
    const { evaluator: ev, dim } = ctx;
    const { improvement, batch, step_min, restart } = ctx.settings as { improvement: string; batch: number; step_min: number; restart: boolean };
    const search = new LocalSearch(ctx), nb = search.nb;
    let pop = search.first();
    ctx.population = () => pop;
    // the batches of the pass over the neighbors of the current solution, and the next of them
    let chunks: Generator<Float64Array[], undefined, void>, next: Float64Array[] | null;
    const advance = () => void (next = chunks.next().value ?? null);
    const scan = () => {
      chunks = search.chunks(pop, improvement, batch);
      advance();
    };
    scan();

    return () => {
      // a local optimum: a smaller step, a restart, or the end
      while (next === null) {
        if (search.canHalve(step_min)) nb.step /= 2;
        // ypea's request_stop("local_optimum"): the run, or the stage of a Sequence, ends here
        else if (!restart) return ctx.stop("local_optimum");
        else {
          search.resetStep();
          pop = search.random();
          return scan();
        }
        scan();
      }
      const trial = search.evaluate(next);
      const good = Array.from({ length: trial.n }, (_, i) => i).filter((i) => search.better(trial, i, pop));
      if (good.length) {
        pop = take(trial, [improvement === "best" ? argsort(ev, trial)[0] : good[0]], dim);
        scan();
      } else if (search.lost(pop) && restart) {
        // no information around a non-finite solution: the next iteration restarts
        next = null;
        nb.step = step_min;
      } else advance();
    };
  },
};
