// Bees Algorithm, from ypea/algorithms/ba.py.

import type { Population } from "../evaluator.ts";
import { argsort, copyRow, type Method, popSize, initialPopulation, randomPopulation, selectionProbs, take } from "./common.ts";

/** Halves round up (Python's round() would round them to even). */
const round = (x: number) => Math.floor(x + 0.5);
const ratio = (value: number, help: string) => ({ kind: "number" as const, default: value, min: 1e-9, max: 1, help });

export const ba: Method = {
  id: "ba",
  name: "Bees Algorithm",
  ypea: "BA",
  renamed: { type: ["variant"] },
  suits: ["real"],
  params: {
    pop_size: { ...popSize, help: "Number of scout bees, which is also the number of sites." },
    variant: {
      kind: "choice", default: "standard", options: ["standard", "probabilistic"],
      help: "standard: the best sites get recruited bees and the others are replaced by new scouts. probabilistic: every site gets bees by its rank, and is abandoned with a probability that falls with its rank.",
    },
    selected_site_ratio: ratio(0.5, "Selected sites as a share of the scout bees (standard variant)."),
    selected_site_bee_ratio: ratio(0.1, "Bees for each selected site as a share of the scout bees (standard variant)."),
    elite_site_ratio: ratio(0.4, "Elite sites as a share of the selected sites (standard variant)."),
    elite_site_bee_ratio: { kind: "number", default: 2, min: 1e-9, max: 100, help: "Bees for each elite site, as a multiple of the bees for a selected site (standard variant)." },
    recruited_bee_ratio: ratio(0.1, "Base number of recruited bees as a share of the scout bees (probabilistic variant)."),
    dance_radius: { kind: "number", default: 0.1, min: 0, max: 10, help: "Size of the neighborhood around a site at the start, in code units." },
    dance_radius_damp: { kind: "number", default: 0.99, min: 1e-9, max: 10, help: "The radius is multiplied by this after every iteration." },
    neighborhood: {
      kind: "choice", default: "patch", options: ["patch", "component"],
      help: "How a recruited bee leaves its site (standard variant). patch: every component moves within the radius. component: one random component moves, which works better with many components.",
    },
  },
  start(ctx) {
    const { rng, evaluator: ev, dim: d } = ctx;
    const s = ctx.settings as Record<string, number>;
    const n = s.pop_size;
    const selected = round(s.selected_site_ratio * n);
    const selectedBees = Math.max(1, round(s.selected_site_bee_ratio * n));
    const elite = round(s.elite_site_ratio * selected);
    const eliteBees = round(s.elite_site_bee_ratio * selectedBees);
    const recruitedBees = Math.max(1, round(s.recruited_bee_ratio * n));
    const sorted = (p: Population) => take(p, argsort(ev, p), d);
    let pop = sorted(initialPopulation(ctx, n));
    ctx.population = () => pop;
    let r = s.dance_radius;

    /** Sends counts[i] bees to site i, and moves each site to its best bee when that is strictly better. */
    const recruit = (counts: number[], patch: boolean) => {
      const parents = counts.flatMap((c, i) => Array<number>(c).fill(i));
      if (!parents.length) return;
      const m = parents.length, X = take(pop, parents, d).X;
      if (patch) for (let k = 0; k < X.length; k++) X[k] = X[k] + r * rng.uniform(-1, 1);
      else {
        // draw order: all the components, then all the steps
        const j = parents.map(() => rng.integers(0, d));
        for (let q = 0; q < m; q++) X[q * d + j[q]] += r * rng.uniform(-1, 1);
      }
      const bees = ev.evaluate(X), best = new Map<number, number>();
      for (const q of argsort(ev, bees)) if (!best.has(parents[q])) best.set(parents[q], q);
      for (const [site, q] of best) if (ev.better(bees.F[q], bees.V[q], pop.F[site], pop.V[site])) copyRow(pop, site, bees, q, d);
    };

    return () => {
      let scouts: number[];
      if (ctx.settings.variant === "standard") {
        recruit(Array.from({ length: selected }, (_, i) => (i < elite ? eliteBees : selectedBees)), ctx.settings.neighborhood === "patch");
        scouts = Array.from({ length: n - selected }, (_, i) => selected + i);
      } else {
        const score = selectionProbs(ev, pop).map((p) => pop.n * p);
        const keep = Array.from(score, (x) => rng.random() >= (x < 0.9 ? 0.6 : x < 0.95 ? 0.2 : x < 1.15 ? 0.05 : 0));
        recruit(keep.map((k, i) => (k ? Math.ceil(score[i] * recruitedBees) : 0)), false);
        scouts = keep.flatMap((k, i) => (k ? [] : [i]));
      }
      if (scouts.length) {
        const fresh = randomPopulation(ctx, scouts.length);
        scouts.forEach((site, q) => copyRow(pop, site, fresh, q, d));
      }
      pop = sorted(pop);
      r *= s.dance_radius_damp;
    };
  },
};
