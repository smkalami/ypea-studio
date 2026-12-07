// Tabu Search with short-term memory, from ypea/algorithms/tabu.py. One iteration evaluates
// the candidate list and moves to its best neighbor that is not tabu, also when it is worse.

import { argsort, type Method, take } from "./common.ts";
import { ALL_KINDS, localParams, LocalSearch } from "./local_search.ts";

export const tabu: Method = {
  id: "tabu",
  name: "Tabu Search",
  ypea: "TabuSearch",
  memetic: false,
  suits: ALL_KINDS,
  params: {
    tenure_min: { kind: "number", default: 7, min: 1, max: 1e6, integer: true, help: "Fewest iterations a made move stays tabu. The number is drawn for every move, from this to tenure_max." },
    tenure_max: { kind: "number", default: 20, min: 1, max: 1e6, integer: true, help: "Most iterations a made move stays tabu. Not below tenure_min. Equal to it, the number is fixed." },
    tabu_rule: {
      kind: "choice", default: "either", options: ["either", "both"],
      help: "When a move with two parts is tabu, for example a swap of two items. With either, one tabu part is enough. With both, both parts must be tabu.",
    },
    inversion_attribute: {
      kind: "choice", default: "edges", options: ["edges", "positions"],
      help: "What the reversal of a part of an ordering makes tabu: the two removed links coming back (as for a route), or the two end items going back to their places.",
    },
    aspiration: { kind: "boolean", default: true, help: "Allow a tabu move that gives a solution better than the best so far." },
    ...localParams(0.01, "Step of decimal numbers, as a fraction of each range. It stays fixed."),
  },
  // ypea takes the two as one argument, tenure=(low, high)
  pairs: { tenure: ["tenure_min", "tenure_max"] },
  start(ctx) {
    const { rng, evaluator: ev, dim } = ctx;
    const { tenure_min: low, tenure_max: high } = ctx.settings as Record<string, number>;
    if (low > high) throw new Error(`${tabu.name}: "tenure_min" must not exceed "tenure_max"`);
    const either = ctx.settings.tabu_rule === "either";
    const search = new LocalSearch(ctx, ctx.settings.inversion_attribute as "edges" | "positions"), nb = search.nb;
    let pop = search.first();
    ctx.population = () => pop;
    /** For every attribute, the last iteration in which it is tabu. */
    const memory = new Map<number, number>();
    let iteration = 0;

    return () => {
      iteration++;
      const values = nb.values(pop.X);
      // a non-finite solution says nothing about its neighbors, and one without moves has none: start elsewhere
      const { moves, codes } = search.lost(pop) ? { moves: [], codes: [] } : nb.candidates(pop.X, values, ctx.settings.candidate_size as number, rng);
      if (!moves.length) {
        pop = search.random();
        return;
      }
      // the best before this iteration, because the evaluation below updates it
      const bestF = ev.bestF, bestV = ev.bestV;
      const trial = search.evaluate(codes);
      const attributes = moves.map((move) => nb.attributes(values, move));
      const until = attributes.map(({ checked }) => checked.map((a) => memory.get(a) ?? -1));
      const isTabu = attributes.map(({ checked }, i) => {
        const has = checked.map((a) => a >= 0), active = checked.map((_, q) => has[q] && until[i][q] >= iteration);
        const tabu = either ? active.includes(true) : has.includes(true) && active.every((on, q) => on || !has[q]);
        return tabu && !(ctx.settings.aspiration && ev.better(trial.F[i], trial.V[i], bestF, bestV));
      });
      const order = argsort(ev, trial);
      let pick = order.find((i) => !isTabu[i]);
      if (pick === undefined) {
        // all tabu: the one whose tabu status ends first, and the better one of equals
        const ends = attributes.map(({ checked }, i) => {
          const live = until[i].filter((u, q) => checked[q] >= 0 && (either || u >= iteration));
          return either ? Math.max(-1, ...live) : Math.min(Infinity, ...live);
        });
        pick = order.reduce((best, i) => (ends[i] < ends[best] ? i : best), order[0]);
      }
      pop = take(trial, [pick], dim);
      // the tenure is capped below the size of the neighborhood
      const tenure = Math.min(low === high ? low : low + rng.integers(0, high - low + 1), Math.max(nb.count(values) - 1, 1));
      for (const a of attributes[pick].made) if (a >= 0) memory.set(a, iteration + tenure);
    };
  },
};
