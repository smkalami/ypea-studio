// Sequence, and the memetic step of the setting local_search, from ypea/algorithms/sequence.py
// (the function improve and the class Sequence) and the method evaluate of ypea/algorithm.py.
// Both run another solver inside a run, on its generator and its evaluations, so they keep ypea's
// order of draws and evaluations exactly.

import type { Evaluator, Population } from "../evaluator.ts";
import { roundHalfEven } from "../operators.ts";
import { nondominatedSort } from "../pareto.ts";
import { argsort, type Context, iterLimit, type Method, type SolverValue, type StageLog, take } from "./common.ts";
import { ALL_KINDS } from "./local_search.ts";

export const isSolverValue = (v: unknown): v is SolverValue =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as SolverValue).method === "string" && typeof (v as SolverValue).settings === "object";

/** ypea's _Watch: the evaluations go to `ev`, and the best row seen is kept. */
function watched(ev: Evaluator): Evaluator & { best: Population | null } {
  const watch = Object.create(ev) as Evaluator & { best: Population | null };
  watch.best = null;
  watch.evaluate = (X) => {
    const pop = ev.evaluate(X), i = argsort(ev, pop)[0];
    if (watch.best === null || ev.better(pop.F[i], pop.V[i], watch.best.F[0], watch.best.V[0])) watch.best = take(pop, [i], ev.problem.dim);
    return pop;
  };
  // ypea's _Watch has its own attribute best, so a local search's self.best is the best of the local search, not of the run
  Object.defineProperties(watch, {
    bestX: { get: () => watch.best?.X ?? null },
    bestF: { get: () => watch.best?.F[0] ?? NaN },
    bestV: { get: () => watch.best?.V[0] ?? Infinity },
  });
  return watch;
}

/**
 * The evaluator of a memetic run (ypea's Algorithm.evaluate with local_search): after every evaluation each new
 * row is improved, with probability local_search_prob, by a short run of the local search started from it, of at
 * most local_search_nfe evaluations inside the run's budget. A better solution replaces the row (Lamarckian).
 */
export function memetic(ctx: Context, base: Evaluator): Evaluator {
  const { settings } = ctx, given = settings.local_search as SolverValue;
  const prob = (settings.local_search_prob ?? 0.1) as number, allowance = (settings.local_search_nfe ?? 100) as number;
  const { dim } = base.problem;

  // ypea's improve(parent, pop)
  const improve = (pop: Population) => {
    const draws = ctx.rng.fill(new Float64Array(pop.n));
    let copied = false;
    for (let i = 0; i < pop.n; i++) {
      if (!(draws[i] < prob)) continue;
      if (base.done || !Number.isFinite(pop.V[i])) break;
      const budget = base.budget;
      base.budget = Math.min(budget, base.nfe + allowance);
      const watch = watched(base), st = ctx.child(given.method, given.settings, watch);
      st.x0 = pop.X.slice(i * dim, (i + 1) * dim);
      st.maxNfe = base.budget - base.nfe;
      try {
        const iterate = st.method.start(st);
        while (!base.done && st.stopped === null && (st.maxIter === null || st.iter < st.maxIter)) {
          st.iter++;
          const before = base.nfe;
          iterate();
          if (base.nfe === before) break;
        }
      } finally {
        base.budget = budget;
        // the local search's allowance ended, not the run's budget
        if (base.done && base.nfe < budget) base.done = false;
      }
      const best = watch.best;
      if (best && base.better(best.F[0], best.V[0], pop.F[i], pop.V[i])) {
        // the caller's own array stays as it was, as in ypea, where the population holds a clipped copy
        if (!copied) [pop.X, copied] = [pop.X.slice(), true];
        pop.X.set(best.X, i * dim);
        pop.F[i] = best.F[0];
        pop.V[i] = best.V[0];
      }
    }
  };

  const wrapped = Object.create(base) as Evaluator;
  wrapped.evaluate = (X) => {
    const pop = base.evaluate(X);
    if (prob > 0) improve(pop);
    return pop;
  };
  return wrapped;
}

/** The end of each stage's share in evaluations (ypea's cumulative sum of `shares` times max_nfe, rounded as Python rounds), or null without shares. */
function endsOf(stages: SolverValue[], budget: number): number[] | null {
  let sum = 0;
  return stages.every((s) => s.share !== undefined) ? stages.map((s) => roundHalfEven((sum += s.share!) * budget)) : null;
}

/** ypea's Sequence: several solvers one after another as one run, on one budget. */
export const sequence: Method = {
  id: "sequence",
  name: "Sequence",
  ypea: "Sequence",
  memetic: false,
  autoPopSize: true,
  // what it really solves depends on its stages (objectiveKind in index.ts)
  objectives: "both",
  suits: ALL_KINDS,
  params: {
    stages: {
      kind: "stages",
      default: [{ method: "ga", settings: {}, share: 0.8 }, { method: "hill_climbing", settings: {}, share: 0.2 }],
      help: "The solvers, run one after another. Each starts from the best solutions of the one before.",
    },
  },
  start(ctx) {
    const ev = ctx.evaluator, runMax = ev.budget;
    const stages = ctx.settings.stages as SolverValue[], ends = endsOf(stages, runMax);
    const log: StageLog[] = [];
    let k = -1, st = ctx, iterate = () => {}, stageReason: string | null = null;
    const last = () => k === stages.length - 1;
    ctx.stages = () => log;
    ctx.population = () => st.population!();

    const stageDone = () => {
      const limit = iterLimit(st);
      stageReason = ev.done ? "max_nfe"
        : st.stopped !== null ? st.stopped
        : st.maxIter !== null && st.iter >= st.maxIter ? "max_iter"
        // the default 100 iterations of a stage without limits
        : !last() && ends === null && limit !== null && st.iter >= limit ? "max_iter" : null;
      return stageReason !== null;
    };

    // the best pop_size rows of the stage that ended, or the best one for a stage that takes one solution or chooses its
    // own size. With several objectives the rows go by their front (a stable sort of the non-dominated ranks).
    const handoff = (done: Context, nxt: Context): Float64Array | undefined => {
      const pop = done.population?.();
      if (!pop || pop.n === 0) return ev.bestX?.slice();
      const size = nxt.settings.pop_size, n = typeof size === "number" && !nxt.method.autoPopSize ? size : 1;
      const { nObj, signs, penalty } = ev.problem, dim = ctx.dim;
      if (nObj === 1) return take(pop, argsort(ev, pop).subarray(0, Math.min(n, pop.n)), dim).X;
      const rank = nondominatedSort(signs, pop.F, pop.V, pop.n, penalty);
      const order = Int32Array.from({ length: pop.n }, (_, i) => i).sort((a, b) => rank[a] - rank[b] || a - b).subarray(0, Math.min(n, pop.n));
      const X = new Float64Array(order.length * dim);
      order.forEach((i, k) => X.set(pop.X.subarray(i * dim, (i + 1) * dim), k * dim));
      return X;
    };

    // ypea's _next_stage: end the current stage, if any, and start the next ones until one runs
    const next = (x0: Float64Array | undefined) => {
      for (;;) {
        if (k >= 0) {
          Object.assign(log[k], { endIteration: ctx.iter, endNfe: ev.nfe, stopReason: stageReason });
          // the stage's share ended, not the run's budget
          if (ev.done && ev.nfe < runMax) ev.done = false;
          if (last() || ev.done) return ctx.stop(ev.done ? "max_nfe" : stageReason!);
        }
        // made before the handoff, which reads its size: neither draws a number
        const nxt = ctx.child(stages[k + 1].method, stages[k + 1].settings, ev);
        if (k >= 0) x0 = handoff(st, nxt);
        k++;
        st = nxt;
        st.maxIter = stages[k].max_iter ?? null;
        const end = last() ? runMax : Math.min(runMax, ...(ends ? [ends[k]] : []));
        ev.budget = end;
        // its budget, for schedules that must end with the stage
        if (ends !== null || last()) st.maxNfe = end - ev.nfe;
        log.push({ stage: k, method: st.method.id, startIteration: ctx.iter, startNfe: ev.nfe });
        st.x0 = x0;
        iterate = st.method.start(st);
        if (!stageDone()) return;
      }
    };
    next(ctx.x0);

    return () => {
      const before = ev.nfe;
      st.iter++;
      iterate();
      if (ev.nfe === before && st.stopped === null) st.stopped = "no_evaluations";
      if (stageDone()) next(undefined);
    };
  },
};
