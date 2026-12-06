// What the solvers that move one solution through its neighborhood share, from ypea's
// algorithms/local_search.py: the class LocalSearch. Hill Climbing, Tabu Search, Variable
// Neighborhood Search and Iterated Local Search build on it.

import type { Population } from "../evaluator.ts";
import { ProblemNeighborhood } from "../neighborhoods.ts";
import { argsort, type Context, initialPopulation, type ParamSpec, randomPopulation, take, type VariableKind } from "./common.ts";

/** Every kind of variable has moves of its own. */
export const ALL_KINDS: VariableKind[] = ["real", "integer", "binary", "ordering"];

/** The settings of ypea's LocalSearch. `step` is the first step, and for Tabu Search the only one. */
export const localParams = (step: number, stepHelp: string): Record<string, ParamSpec> => ({
  candidate_size: { kind: "number", default: 1000, min: 1, max: 1e6, integer: true, help: "Most neighbors looked at from one solution. A larger neighborhood is sampled at random." },
  real_moves: {
    kind: "choice", default: "coordinate", options: ["coordinate", "gaussian"],
    help: "How decimal numbers move. With coordinate, one of them moves by plus or minus the step. With gaussian, all of them get random noise of that size.",
  },
  step: { kind: "number", default: step, min: 1e-12, max: 1, help: stepHelp },
});

/** The settings of the solvers that run a descent: Hill Climbing, Variable Neighborhood Search and Iterated Local Search. */
export const descentParams: Record<string, ParamSpec> = {
  improvement: {
    kind: "choice", default: "first", options: ["first", "best"],
    help: "Which better neighbor is taken. With first, neighbors are tried in random order and the first better one is taken. With best, all are tried and the best is taken.",
  },
  batch: { kind: "number", default: 10, min: 1, max: 1e6, integer: true, help: "Neighbors tried together with the first improvement." },
  step_min: { kind: "number", default: 1e-8, min: 1e-12, max: 1, help: "Smallest step of decimal numbers. Where no neighbor is better, the step is halved down to this. Not above the step." },
};

/** Rows of codes as one flat array, for the evaluator. */
const flat = (codes: Float64Array[], dim: number): Float64Array => {
  const X = new Float64Array(codes.length * dim);
  codes.forEach((row, i) => X.set(row, i * dim));
  return X;
};

export class LocalSearch {
  readonly nb: ProblemNeighborhood;
  private readonly ctx: Context;
  /** The step the settings give. A descent halves the step of the neighborhood and puts this one back. */
  private readonly step: number;
  private readonly candidateSize: number;

  constructor(ctx: Context, inversionAttribute?: "edges" | "positions") {
    const { candidate_size, real_moves, step, step_min } = ctx.settings;
    if (typeof step_min === "number" && step_min > (step as number)) throw new Error(`"step_min" must not exceed "step"`);
    this.ctx = ctx;
    this.step = step as number;
    this.candidateSize = candidate_size as number;
    this.nb = new ProblemNeighborhood(ctx.evaluator.problem.variables, { realMoves: real_moves as "coordinate" | "gaussian", step: this.step, inversionAttribute });
  }

  /** The first solution, evaluated: x0 when the run has one (ypea's initial_population(1)), else random. */
  first(): Population {
    return initialPopulation(this.ctx, 1);
  }

  /** One random solution, evaluated. */
  random(): Population {
    return randomPopulation(this.ctx, 1);
  }

  evaluate(codes: Float64Array[]): Population {
    return this.ctx.evaluator.evaluate(flat(codes, this.ctx.dim));
  }

  /** True when the solution has a non-finite objective value, which says nothing about its neighbors. */
  lost(pop: Population): boolean {
    return !Number.isFinite(pop.F[0]);
  }

  /** Is row i of `a` strictly better than the single solution `b`? */
  better(a: Population, i: number, b: Population): boolean {
    return this.ctx.evaluator.better(a.F[i], a.V[i], b.F[0], b.V[0]);
  }

  /** Puts back the step of the settings. */
  resetStep(): void {
    this.nb.step = this.step;
  }

  /** True while a local optimum can still halve the step of decimal numbers. */
  canHalve(stepMin: number): boolean {
    return this.nb.hasReal && this.nb.step / 2 >= stepMin;
  }

  /**
   * The neighbors of one pass, as batches of codes: the whole candidate list at once ("best"),
   * or `batch` at a time in random order ("first"). A neighborhood larger than the candidate
   * list is sampled batch by batch, so a pass that finds an improvement early draws only what
   * it evaluates. The draws of a batch happen when the batch is asked for.
   */
  *chunks(pop: Population, improvement: string, batch: number, level: number | null = null): Generator<Float64Array[], undefined, void> {
    const { rng } = this.ctx, code = pop.X, values = this.nb.values(code), size = this.nb.passSize(values, level);
    if (improvement === "best" || size <= this.candidateSize) {
      const { codes } = this.nb.candidates(code, values, this.candidateSize, rng, level, improvement === "first");
      const count = improvement === "best" ? Math.max(codes.length, 1) : batch;
      for (let start = 0; start < codes.length; start += count) yield codes.slice(start, start + count);
      return;
    }
    const limit = Math.min(this.candidateSize, size);
    for (let drawn = 0; drawn < limit;) {
      const n = Math.min(batch, limit - drawn);
      drawn += n;
      yield this.nb.candidates(code, values, n, rng, level).codes;
    }
  }

  /** One pass over the neighbors of `pop`: the first better one or the best one. Null at a local optimum. */
  improve(pop: Population, improvement: string, batch: number, level: number | null): Population | null {
    const { evaluator: ev, dim } = this.ctx;
    for (const codes of this.chunks(pop, improvement, batch, level)) {
      if (ev.done) return null;
      const trial = this.evaluate(codes);
      let i = argsort(ev, trial)[0];
      if (!this.better(trial, i, pop)) continue;
      if (improvement === "first") for (i = 0; !this.better(trial, i, pop);) i++;
      return take(trial, [i], dim);
    }
    return null;
  }

  /**
   * Local search from `pop` to a local optimum, or until the budget ends. With several levels
   * (kinds of moves), it goes back to the first level after each improvement. With decimal
   * numbers, a local optimum halves the step down to `stepMin`.
   */
  descend(pop: Population, levels: (number | null)[] = [null]): Population {
    const { evaluator: ev, settings } = this.ctx;
    for (;;) {
      let level = 0;
      while (level < levels.length && !ev.done) {
        const next = this.improve(pop, settings.improvement as string, settings.batch as number, levels[level]);
        if (next) [pop, level] = [next, 0];
        else level++;
      }
      if (ev.done || !this.canHalve(settings.step_min as number)) break;
      this.nb.step /= 2;
    }
    this.resetStep();
    return pop;
  }
}
