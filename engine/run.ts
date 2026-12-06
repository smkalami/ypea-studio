// One seeded run of a project, and the test of a single candidate. This file is the
// engine's interface for the command line runner and for the web app's worker.

import { measure, scaleOf, type Op } from "./constraints.ts";
import { type ConstructionOptions, resolveHeuristic } from "./construction.ts";
import { Evaluator, type Population } from "./evaluator.ts";
import { ranks, type Context } from "./methods/common.ts";
import { METHODS, resolveSettings } from "./methods/index.ts";
import { buildProblem, type PlainSolution, type Problem, type Project, type Solution } from "./project.ts";
import { deriveSeed, philox, Rng } from "./rng.ts";

export const APP_VERSION = "0.1.0";
/** The ypea release that exports are tested with. Rerun the parity cases against a new release before moving it. */
export const YPEA_TESTED = "1.0.0";

const CHECKPOINTS = 100;
/** Number of random candidates that the constraint scales are taken from. */
const SCALE_SAMPLE = 100;

/**
 * One constraint of the project as it stood for one candidate. The rule is in constraints.ts.
 * In a result that was stored as JSON, a number that was not finite is null.
 */
export interface ConstraintCheck {
  name: string;
  op: Op;
  unit?: string;
  /** For "==": the fixed amount the two sides may differ by. 0 otherwise. */
  tolerance: number;
  /** For "==": the fraction of the size of the right side they may differ by on top of that. 0 otherwise. */
  relativeTolerance: number;
  /** False when the constraint was off: it was not checked and took no part in the result. */
  applied: boolean;
  /** Both sides in the constraint's own unit. A constraint that was off has them too, to show what it would have been. */
  left: number;
  right: number;
  // The four below are there only when the constraint was applied, so that a constraint that
  // was off never carries anything that reads as a verdict.
  /** Whether the constraint holds. */
  satisfied?: boolean;
  /**
   * The amount beyond what is allowed: positive when the constraint is broken, zero or negative
   * when it holds. For "==" it is counted after the tolerances, so it is smaller than the
   * difference between the sides.
   */
  excess?: number;
  /** The plain difference between the two sides, left minus right, with no tolerance taken off. */
  difference?: number;
  /** The size of `difference` as a percentage of the size of the limit (the right side). Absent when the limit is 0 or the value is not finite. */
  differencePercent?: number;
}

/** A candidate as the user reads it: the objective and both sides of every constraint, in their own units. */
export interface Inspection {
  objective: number;
  /** True when every constraint that is on holds. */
  feasible: boolean;
  /** The constraints that were applied, in the shape that older readers know. `checks` says more. */
  constraints: { name: string; op: Op; left: number; right: number; unit?: string; tolerance: number; satisfied: boolean }[];
  /** Every constraint of the project, in the project's order, on or off. A result stored before this list existed has only `constraints`. */
  checks: ConstraintCheck[];
}

/** The state of a run after an iteration, for the live preview. */
export interface Progress {
  evaluations: { used: number; budget: number };
  best: { objective: number; violation: number; solution: PlainSolution };
}

export interface RunOptions {
  /** Which run of the experiment this is. Run seeds derive from the base seed and this index. */
  runIndex?: number;
  /** Called after the first population and after every iteration. The caller limits how often it redraws. */
  onProgress?: (progress: Progress) => void;
  /**
   * The constraint scales of an earlier run, to repeat it exactly: one for every constraint of the
   * project, in its order. The entry of a constraint that is off is not read. Without them, they
   * are taken from a random sample.
   */
  scales?: (number | null)[];
  /** Adds `population` to the result: what the method keeps at the end of the run. */
  population?: boolean;
}

/** One member of the population that a method keeps at the end of a run, as the method saw it. */
export interface Member {
  /** ypea's rank: 0 for the best, and tied members share the lowest rank. */
  rank: number;
  /** The codes in [0, 1] that the method works on. */
  codes: number[];
  /** The codes decoded, by variable. */
  solution: PlainSolution;
  objective: number;
  /** The total scaled violation: 0 when every constraint that is on holds. Infinite for a member the budget left unevaluated. */
  violation: number;
  /** Both sides of every constraint of the project, left then right, for a member that was evaluated: the breach in each constraint's own unit. Absent in runs stored before it was kept. */
  sides?: number[];
}

function inspect(problem: Problem, solution: Solution): Inspection {
  const objective = problem.objective(solution);
  const sides = problem.sides(solution, new Float64Array(2 * problem.constraints.length), true);
  const checks = problem.constraints.map(({ name, op, unit, tolerance, relativeTolerance, enabled }, i): ConstraintCheck => {
    const left = sides[2 * i], right = sides[2 * i + 1], said = { name, op, unit, tolerance, relativeTolerance, applied: enabled, left, right };
    if (!enabled) return said;
    const measured = measure(op, left, right, tolerance, relativeTolerance);
    return { ...said, satisfied: measured.excess <= 0, ...measured };
  });
  const constraints = checks.filter((c) => c.applied)
    .map(({ name, op, unit, tolerance, left, right, satisfied }) => ({ name, op, unit, tolerance, left, right, satisfied: satisfied! }));
  return { objective, feasible: constraints.every((c) => c.satisfied), constraints, checks };
}

/**
 * The scale of every constraint, from both sides on a sample of random candidates. The sample
 * has its own generator stream, so it changes neither the run nor the evaluation count. A
 * constraint that is off takes no part in the sample and gets null.
 */
export function sampleScales(problem: Problem, baseSeed: number, runIndex: number): (number | null)[] {
  const count = problem.constraints.length;
  if (count === 0) return [];
  const rng = new Rng(philox(runIndex >>> 0, 0xfffffffe, baseSeed >>> 0)[0]);
  const codes = new Float64Array(problem.dim), sides = new Float64Array(2 * count);
  const lefts = problem.constraints.map(() => new Float64Array(SCALE_SAMPLE));
  const rights = problem.constraints.map(() => new Float64Array(SCALE_SAMPLE));
  for (let k = 0; k < SCALE_SAMPLE; k++) {
    problem.sides(problem.decode(rng.fill(codes), 0), sides);
    for (let c = 0; c < count; c++) {
      lefts[c][k] = sides[2 * c];
      rights[c][k] = sides[2 * c + 1];
    }
  }
  return problem.constraints.map((c, i) => (c.enabled ? scaleOf(c.op, lefts[i], rights[i], c.tolerance, c.relativeTolerance) : null));
}

export function runProject(project: Project, options: RunOptions = {}) {
  const { runIndex = 0, onProgress } = options;
  const method = Object.hasOwn(METHODS, project.run.method) ? METHODS[project.run.method] : undefined;
  if (!method) throw new Error(`Unknown method "${project.run.method}". Available: ${Object.keys(METHODS).join(", ")}`);
  const settings = resolveSettings(method, project.run.settings);
  const problem = buildProblem(project);
  const { budget } = project.run;
  const seed = deriveSeed(project.run.seed, runIndex);
  const started = performance.now();
  const evaluator = new Evaluator(problem, budget, options.scales ?? sampleScales(problem, project.run.seed, runIndex));
  // one for every constraint of the project, in its order, and null for a constraint that was off
  const { scales } = evaluator;

  const report = () => {
    if (!onProgress) return;
    onProgress({
      evaluations: { used: evaluator.nfe, budget },
      best: { objective: evaluator.bestF, violation: evaluator.bestV, solution: problem.named(problem.decode(evaluator.bestX!, 0)) },
    });
  };

  const ctx: Context = { rng: new Rng(seed), evaluator, dim: problem.dim, settings, budget };
  if (settings.x0 === "baseline") {
    if (!project.baseline) throw new Error("This solver starts from the baseline, and the project has no baseline. Store one under Test a Candidate, or turn the start from the baseline off.");
    // the codes of ypea's Problem.encode, the same on both sides for every type of variable
    ctx.x0 = problem.encode(problem.fromPlain(project.baseline.solution));
  }
  if (method.params.heuristic?.kind === "heuristic") {
    ctx.heuristic = resolveHeuristic(settings.heuristic, project.data, problem.variables, settings as unknown as ConstructionOptions);
  }
  const iterate = method.start(ctx);
  report();
  while (!evaluator.done) {
    const before = evaluator.nfe;
    iterate();
    report();
    // settings that create no new solutions would loop forever (ypea stops the same way)
    if (evaluator.nfe === before) break;
  }

  // one fixed grid of checkpoints, so runs can be summarized point by point
  const count = Math.min(CHECKPOINTS, budget);
  const nfe = Array.from({ length: count }, (_, k) => Math.ceil(((k + 1) * budget) / count));
  const bestSolution = problem.decode(evaluator.bestX!, 0);
  const best = inspect(problem, bestSolution);
  // a baseline or reference solution, and how far the result is from it in objective units
  const compare = (other: { label?: string; solution?: PlainSolution; objective?: number } | undefined) => {
    if (!other) return undefined;
    const seen = other.solution ? inspect(problem, problem.fromPlain(other.solution)) : undefined;
    const objective = seen ? seen.objective : other.objective!;
    return { label: other.label, objective, feasible: seen?.feasible, difference: evaluator.bestF - objective };
  };
  return {
    // feasible means every constraint that is on holds in its own unit, which is what the user is shown.
    // A feasible best whose objective is not finite is no result: no feasible candidate gave a finite value (owner decision 6).
    status: !best.feasible ? "No feasible solution found" : Number.isFinite(evaluator.bestF) ? "Best feasible solution found" : "No finite objective value was found",
    best: {
      objective: evaluator.bestF,
      violation: evaluator.bestV,
      feasible: best.feasible,
      constraints: best.constraints,
      checks: best.checks,
      solution: problem.named(bestSolution),
      codes: Array.from(evaluator.bestX!),
    },
    baseline: compare(project.baseline),
    reference: compare(project.reference),
    evaluations: { used: evaluator.nfe, budget },
    history: { nfe, best: evaluator.bestAt(nfe) },
    // every improvement of the best solution, with the evaluation that found it
    trace: { nfe: evaluator.traceNfe, objective: evaluator.traceF, violation: evaluator.traceV },
    // what produced this result
    method: method.id,
    settings,
    seed: { base: project.run.seed, runIndex, run: seed },
    scales,
    versions: { app: APP_VERSION, ypeaTested: YPEA_TESTED },
    timeMs: performance.now() - started,
    ...(options.population && ctx.population ? { population: membersOf(problem, evaluator, ctx.population()) } : {}),
  };
}

/** The members of a population, read after the run. Nothing here draws a number or counts an evaluation. */
function membersOf(problem: Problem, evaluator: Evaluator, pop: Population): Member[] {
  const rank = ranks(evaluator, pop), { dim } = problem, count = problem.constraints.length;
  return Array.from({ length: pop.n }, (_, i) => ({
    rank: rank[i],
    codes: Array.from(pop.X.subarray(i * dim, (i + 1) * dim)),
    solution: problem.named(problem.decode(pop.X, i * dim)),
    objective: pop.F[i],
    violation: pop.V[i],
    // read again from the definition, outside the evaluator, so nothing is counted
    ...(Number.isFinite(pop.V[i]) && count > 0 ? { sides: Array.from(problem.sides(problem.decode(pop.X, i * dim), new Float64Array(2 * count), true)) } : {}),
  }));
}

export type RunResult = ReturnType<typeof runProject>;

/**
 * The Test step: the objective and every constraint of one candidate, in original units.
 * Throws a message for the user when the solution is not a valid value of the variables.
 */
export function testCandidate(project: Project, solution: PlainSolution): Inspection {
  const problem = buildProblem(project);
  return inspect(problem, problem.fromPlain(solution));
}

/** A random candidate to test, as a plain solution. */
export function randomCandidate(project: Project, seed: number): PlainSolution {
  const problem = buildProblem(project);
  return problem.named(problem.decode(new Rng(seed >>> 0).fill(new Float64Array(problem.dim)), 0));
}
