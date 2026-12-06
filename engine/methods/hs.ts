// Harmony Search, from ypea/algorithms/hs.py.

import type { Population } from "../evaluator.ts";
import { argsort, concat, type Method, popSize, initialPopulation, take } from "./common.ts";

export const hs: Method = {
  id: "hs",
  name: "Harmony Search",
  ypea: "HS",
  suits: ["real"],
  params: {
    pop_size: { ...popSize, default: 10, help: "Harmony memory size (HMS)." },
    new_count: { kind: "number", default: 20, min: 1, max: 1e6, integer: true, help: "New harmonies per iteration. 1 is the original algorithm." },
    hmcr: { kind: "number", default: 0.9, min: 0, max: 1, help: "Harmony memory consideration rate: the probability that a component is copied from the memory." },
    par: { kind: "number", default: 0.35, min: 0, max: 1, help: "Pitch adjustment rate: the probability that a copied component is moved." },
    fret_width: { kind: "number", default: 0.02, min: 0, max: 10, help: "Bandwidth of a pitch adjustment at the start, in code units." },
    fret_width_damp: { kind: "number", default: 0.99, min: 1e-9, max: 10, help: "The bandwidth is multiplied by this after every iteration. 1 keeps it fixed." },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const s = ctx.settings as Record<string, number>;
    const n = s.new_count, size = n * d;
    const best = (p: Population, k: number) => take(p, argsort(ev, p).subarray(0, k), d);
    let pop = best(initialPopulation(ctx, s.pop_size), s.pop_size);
    ctx.population = () => pop;
    let bandwidth = s.fret_width;
    return () => {
      // draw order: random values, memory flags, members, pitch flags, then one step per adjusted component
      const X = rng.fill(new Float64Array(size));
      const useMemory = Uint8Array.from({ length: size }, () => (rng.random() < s.hmcr ? 1 : 0));
      const members = Int32Array.from({ length: size }, () => rng.integers(0, pop.n));
      for (let k = 0; k < size; k++) if (useMemory[k]) X[k] = pop.X[members[k] * d + (k % d)];
      const adjust = Uint8Array.from({ length: size }, (_, k) => (rng.random() < s.par ? useMemory[k] : 0));
      for (let k = 0; k < size; k++) if (adjust[k]) X[k] = X[k] + bandwidth * rng.uniform(-1, 1);
      pop = best(concat(pop, ev.evaluate(X)), s.pop_size);
      bandwidth *= s.fret_width_damp;
    };
  },
};
