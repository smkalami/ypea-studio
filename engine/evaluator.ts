// Evaluation of codes for one run: clip, decode, call the objective, count, track the best.
// It follows ypea's Evaluator, so a seeded Python run takes the same path.

import { total, violation } from "./constraints.ts";
import { Archive, betterKeys } from "./pareto.ts";
import type { Problem } from "./project.ts";

/** n solutions as flat arrays: codes X (n * dim), objective values F (n * m with m objectives), total violations V. */
export interface Population {
  n: number;
  X: Float64Array;
  F: Float64Array;
  V: Float64Array;
}

export class Evaluator {
  nfe = 0;
  /** ypea's self.constrained: true when the problem has constraints that are on. */
  readonly constrained: boolean;
  /** One scale per constraint, fixed for the run (constraints.ts). Null for a constraint that is off. */
  readonly scales: (number | null)[];
  /** The positions of the constraints that are on. */
  private readonly applied: number[];
  private readonly sides: Float64Array;
  private readonly violations: Float64Array;
  /**
   * True once the budget is used up (ypea's stop_reason "max_nfe"). Set only in evaluate(), and cleared only by a
   * Sequence or a memetic local search when their own allowance ended before the run's.
   */
  done = false;
  bestX: Float64Array | null = null;
  bestF = NaN;
  bestV = Infinity;
  /** Every improvement of the best: the evaluation count and the objective value. */
  traceNfe: number[] = [];
  traceF: number[] = [];
  traceV: number[] = [];
  /**
   * One objective: the best feasible solution so far by objective value alone (ypea's best_feasible), and every
   * improvement of it. Under the rule "feasibility" it is the best once a feasible solution exists, and under the
   * rule "penalty" the best may break a constraint while this does not.
   */
  feasibleX: Float64Array | null = null;
  feasibleF = NaN;
  feasibleTraceNfe: number[] = [];
  feasibleTraceF: number[] = [];
  private readonly worst: number;
  readonly problem: Problem;
  /** Several objectives: every non-dominated solution found so far, with its trace (ypea's archive). Null with one objective. */
  readonly archive: Archive | null;
  /** ypea's evaluator.max_nfe: the run's budget, lowered for a while by a stage of a Sequence or a memetic local search. */
  budget: number;

  constructor(problem: Problem, budget: number, scales: (number | null)[] = problem.constraints.map(() => 1)) {
    const { constraints } = problem;
    this.applied = constraints.flatMap((c, i) => (c.enabled === false ? [] : [i]));
    if (scales.length !== constraints.length || this.applied.some((i) => !(typeof scales[i] === "number" && scales[i]! > 0))) {
      throw new Error("There must be one positive scale for every constraint that is on.");
    }
    this.problem = problem;
    this.budget = budget;
    this.scales = constraints.map((c, i) => (c.enabled === false ? null : scales[i]));
    this.constrained = this.applied.length > 0;
    this.sides = new Float64Array(2 * constraints.length);
    // only the constraints that are on, so that the sum adds the same numbers in the same order as ypea
    this.violations = new Float64Array(this.applied.length);
    this.worst = problem.sign * Infinity;
    this.archive = problem.nObj > 1 ? new Archive(problem.signs, problem.dim) : null;
  }

  /** ypea's Comparator.better under the project's rule (Deb's rule by default): is solution 1 strictly better than solution 2? */
  better(f1: number, v1: number, f2: number, v2: number): boolean {
    const { sign, penalty } = this.problem;
    return betterKeys(sign * f1, v1, sign * f2, v2, penalty);
  }

  /**
   * Evaluates n rows of X (clipped to [0, 1] in place). Rows past the budget are not
   * evaluated: they get the worst value and infinite violation, so they never win.
   */
  evaluate(X: Float64Array): Population {
    if (this.archive) return this.evaluateMany(X);
    const { dim } = this.problem;
    const n = X.length / dim;
    const F = new Float64Array(n).fill(this.worst);
    const V = new Float64Array(n).fill(Infinity);
    for (let k = 0; k < X.length; k++) X[k] = Math.min(Math.max(X[k], 0), 1);
    const m = Math.max(0, Math.min(n, this.budget - this.nfe));
    for (let i = 0; i < m; i++) {
      const solution = this.problem.decode(X, i * dim);
      const f = this.problem.objective(solution);
      // a non-finite objective counts as the worst value
      F[i] = Number.isFinite(f) ? f : this.worst;
      V[i] = this.constrained ? this.violationOf(solution) : 0;
      this.nfe++;
      if (this.bestX === null || this.better(F[i], V[i], this.bestF, this.bestV)) {
        this.bestX = X.slice(i * dim, (i + 1) * dim);
        this.bestF = F[i];
        this.bestV = V[i];
        this.traceNfe.push(this.nfe);
        this.traceF.push(F[i]);
        this.traceV.push(V[i]);
      }
      // ypea's _update_feasible: the first feasible solution, then each with a strictly better value alone
      if (V[i] <= 0 && (this.feasibleX === null || this.problem.sign * F[i] < this.problem.sign * this.feasibleF)) {
        this.feasibleX = X.slice(i * dim, (i + 1) * dim);
        this.feasibleF = F[i];
        this.feasibleTraceNfe.push(this.nfe);
        this.feasibleTraceF.push(F[i]);
      }
    }
    if (this.nfe >= this.budget) this.done = true;
    return { n, X, F, V };
  }

  /**
   * evaluate() with several objectives, as ypea's Evaluator does it: a row with any objective that is not finite
   * is the worst in every objective, and the evaluated rows enter the archive as one batch.
   */
  private evaluateMany(X: Float64Array): Population {
    const { dim, nObj: m, signs } = this.problem;
    const n = X.length / dim, F = new Float64Array(n * m), V = new Float64Array(n).fill(Infinity), row = new Float64Array(m);
    for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) F[i * m + k] = signs[k] * Infinity;
    for (let k = 0; k < X.length; k++) X[k] = Math.min(Math.max(X[k], 0), 1);
    const count = Math.max(0, Math.min(n, this.budget - this.nfe)), before = this.nfe;
    for (let i = 0; i < count; i++) {
      const solution = this.problem.decode(X, i * dim);
      this.problem.objectives(solution, row);
      if (row.every(Number.isFinite)) F.set(row, i * m);
      V[i] = this.constrained ? this.violationOf(solution) : 0;
      this.nfe++;
    }
    if (count) this.archive!.add(X, F, V, count, before);
    if (this.nfe >= this.budget) this.done = true;
    return { n, X, F, V };
  }

  /** The total scaled violation of a decoded solution: zero when every constraint that is on holds. */
  private violationOf(solution: ReturnType<Problem["decode"]>): number {
    const { constraints } = this.problem, sides = this.problem.sides(solution, this.sides);
    for (let k = 0; k < this.applied.length; k++) {
      const c = this.applied[k], { op, tolerance, relativeTolerance } = constraints[c];
      this.violations[k] = violation(op, sides[2 * c], sides[2 * c + 1], this.scales[c]!, tolerance, relativeTolerance);
    }
    return total(this.violations);
  }

  /** Best objective value found within each number of evaluations in `points` (ascending). */
  bestAt(points: number[]): (number | null)[] {
    let k = -1;
    return points.map((p) => {
      while (k + 1 < this.traceNfe.length && this.traceNfe[k + 1] <= p) k++;
      return k < 0 ? null : this.traceF[k];
    });
  }
}
