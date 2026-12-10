// One seeded run of a project, and the test of a single candidate. This file is the
// engine's interface for the command line runner and for the web app's worker.

import { measure, scaleOf, type Op } from "./constraints.ts";
import { type ConstructionOptions, resolveHeuristic } from "./construction.ts";
import { Evaluator, type Population } from "./evaluator.ts";
import { derivedRefPoint, type FrontIndicators, frontIndicators, hypervolume as hypervolumeOf, igd as igdOf, indicatorBasis, type IndicatorBasis } from "./indicators.ts";
import { type Context, type Method, ranks, type Settings, type SolverValue, type StageLog } from "./methods/common.ts";
import { isSolverValue, memetic } from "./methods/sequence.ts";
import { METHODS, objectiveKind, resolveSettings } from "./methods/index.ts";
import { frontMask, nondominatedSort } from "./pareto.ts";
import { buildProblem, objectivesOf, type PlainSolution, type Problem, type Project, type Solution } from "./project.ts";
import { deriveSeed, philox, Rng } from "./rng.ts";

export const APP_VERSION = "0.4.0";
/** The ypea release that exports are tested with. Rerun the parity cases against a new release before moving it. */
export const YPEA_TESTED = "1.1.0";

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
  /** The objective value, or with several objectives the first. */
  objective: number;
  /** Several objectives: the value of each, in the project's order. */
  objectives?: number[];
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
  /** One objective: the best so far. */
  best?: { objective: number; violation: number; solution: PlainSolution };
  /** Several objectives: the size of the front so far. */
  front?: { size: number };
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
  /** The objective value, or with several objectives the first. */
  objective: number;
  /** Several objectives: the value of each. */
  objectives?: number[];
  /** The total scaled violation: 0 when every constraint that is on holds. Infinite for a member the budget left unevaluated. */
  violation: number;
  /** Both sides of every constraint of the project, left then right, for a member that was evaluated: the breach in each constraint's own unit. Absent in runs stored before it was kept. */
  sides?: number[];
}

function inspect(problem: Problem, solution: Solution): Inspection {
  const objective = problem.objective(solution);
  const objectives = problem.nObj > 1 ? Array.from(problem.objectives(solution, new Float64Array(problem.nObj))) : undefined;
  const sides = problem.sides(solution, new Float64Array(2 * problem.constraints.length), true);
  const checks = problem.constraints.map(({ name, op, unit, tolerance, relativeTolerance, enabled }, i): ConstraintCheck => {
    const left = sides[2 * i], right = sides[2 * i + 1], said = { name, op, unit, tolerance, relativeTolerance, applied: enabled, left, right };
    if (!enabled) return said;
    const measured = measure(op, left, right, tolerance, relativeTolerance);
    return { ...said, satisfied: measured.excess <= 0, ...measured };
  });
  const constraints = checks.filter((c) => c.applied)
    .map(({ name, op, unit, tolerance, left, right, satisfied }) => ({ name, op, unit, tolerance, left, right, satisfied: satisfied! }));
  return { objective, ...(objectives ? { objectives } : {}), feasible: constraints.every((c) => c.satisfied), constraints, checks };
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

/**
 * The context of one solver of a run: the run's generator and `evaluator`, the solver's checked settings, the table
 * of its heuristic, and with `local_search` in its settings the memetic step after every evaluation. No limits yet:
 * the caller sets them. The same function makes the stages of a Sequence and the local search of a memetic run.
 */
function contextOf(project: Project, rng: Rng, evaluator: Evaluator, method: Method, settings: Settings): Context {
  const problem = evaluator.problem;
  const ctx: Context = {
    rng, evaluator, dim: problem.dim, method, settings, maxNfe: null, nfe0: 0, maxIter: null, iter: 0, stopped: null,
    stop: (reason) => void (ctx.stopped = reason),
    // ypea's new_stage: a stage or a local search counts its progress from the evaluations used when it is made
    child: (id, given, ev) => Object.assign(contextOf(project, rng, ev, METHODS[id], resolveSettings(METHODS[id], given)), { nfe0: ev.nfe }),
  };
  if (method.params.heuristic?.kind === "heuristic") {
    ctx.heuristic = resolveHeuristic(settings.heuristic, project.data, problem.variables, settings as unknown as ConstructionOptions);
  }
  if (isSolverValue(settings.local_search)) ctx.evaluator = memetic(ctx, evaluator);
  return ctx;
}

/**
 * Refuses a solver that does not solve the project's number of objectives, as ypea's Algorithm._check does. A
 * Sequence is checked by its stages (`settings`). A local search needs one objective: ypea compares its solutions
 * by one objective value, so it refuses one on a problem of several, also inside a stage.
 */
export function checkObjectives(method: Method, nObj: number, settings: Settings = {}): void {
  const kind = objectiveKind(method, settings);
  if (kind === "none") throw new Error(`${method.name}: the stages must all solve problems of one objective, or all problems of several objectives.`);
  if (nObj > 1 && kind === "single") {
    throw new Error(`${method.name} solves problems with one objective, and this project has ${nObj}. Choose a solver for multiple objectives, such as NSGA-II.`);
  }
  if (nObj === 1 && kind === "multi") throw new Error(`${method.name} solves problems with several objectives, and this project has one.`);
  const searches = [settings, ...(Array.isArray(settings.stages) ? (settings.stages as SolverValue[]).map((s) => s.settings) : [])];
  if (nObj > 1 && searches.some((s) => isSolverValue(s.local_search))) throw new Error(`A local search needs a problem of one objective, and this project has ${nObj}.`);
}

export function runProject(project: Project, options: RunOptions = {}): RunResult {
  const { runIndex = 0, onProgress } = options;
  const method = Object.hasOwn(METHODS, project.run.method) ? METHODS[project.run.method] : undefined;
  if (!method) throw new Error(`Unknown method "${project.run.method}". Available: ${Object.keys(METHODS).join(", ")}`);
  const settings = resolveSettings(method, project.run.settings);
  const problem = buildProblem(project);
  checkObjectives(method, problem.nObj, settings);
  const { budget } = project.run;
  const seed = deriveSeed(project.run.seed, runIndex);
  const started = performance.now();
  const evaluator = new Evaluator(problem, budget, options.scales ?? sampleScales(problem, project.run.seed, runIndex));
  // one for every constraint of the project, in its order, and null for a constraint that was off
  const { scales } = evaluator;

  const report = () => {
    if (!onProgress) return;
    if (evaluator.archive) return onProgress({ evaluations: { used: evaluator.nfe, budget }, front: { size: evaluator.archive.n } });
    onProgress({
      evaluations: { used: evaluator.nfe, budget },
      best: { objective: evaluator.bestF, violation: evaluator.bestV, solution: problem.named(problem.decode(evaluator.bestX!, 0)) },
    });
  };

  const ctx = contextOf(project, new Rng(seed), evaluator, method, settings);
  ctx.maxNfe = budget;
  if (evaluator.archive) evaluator.archive.maxArchive = (settings.max_archive as number | null | undefined) ?? null;
  if (settings.x0 === "baseline") {
    if (!project.baseline) throw new Error("This solver starts from the baseline, and the project has no baseline. Store one under Test a Candidate, or turn the start from the baseline off.");
    // the codes of ypea's Problem.encode, the same on both sides for every type of variable
    ctx.x0 = problem.encode(problem.fromPlain(project.baseline.solution));
  }
  const iterate = method.start(ctx);
  report();
  // ypea's loop: no iteration limit, since a run always has its budget
  while (!evaluator.done && ctx.stopped === null) {
    ctx.iter++;
    const before = evaluator.nfe;
    iterate();
    report();
    if (ctx.stopped !== null) break;
    // settings that create no new solutions would loop forever (ypea stops the same way)
    if (evaluator.nfe === before) break;
  }

  // one fixed grid of checkpoints, so runs can be summarized point by point
  const count = Math.min(CHECKPOINTS, budget);
  const nfe = Array.from({ length: count }, (_, k) => Math.ceil(((k + 1) * budget) / count));
  const made: Made = {
    method: method.id,
    settings,
    seed: { base: project.run.seed, runIndex, run: seed },
    scales,
    versions: { app: APP_VERSION, ypeaTested: YPEA_TESTED },
    timeMs: 0,
    ...(options.population && ctx.population ? { population: membersOf(problem, evaluator, ctx.population()) } : {}),
  };
  const result = evaluator.archive
    // a Sequence: where each stage began and ended, for the run's page and the marks on its chart
    ? { ...frontResult(project, problem, evaluator, nfe), ...made, ...(ctx.stages ? { stages: ctx.stages() } : {}) }
    : singleResult(project, problem, evaluator, nfe, made, ctx);
  result.timeMs = performance.now() - started;
  return result;
}

/** What produced a result, kept with it. */
interface Made {
  method: string;
  settings: Settings;
  seed: { base: number; runIndex: number; run: number };
  /** One for every constraint of the project, in its order, and null for a constraint that was off. */
  scales: (number | null)[];
  versions: { app: string; ypeaTested: string };
  timeMs: number;
  /** What the method kept at the end of the run, when it was asked for. */
  population?: Member[];
  /** A Sequence: its stages as they ran. */
  stages?: StageLog[];
}

/** The result of a run with one objective: the best solution and its trace. */
function singleResult(project: Project, problem: Problem, evaluator: Evaluator, nfe: number[], made: Made, ctx: Context) {
  const bestSolution = problem.decode(evaluator.bestX!, 0);
  const best = inspect(problem, bestSolution);
  const shown = (x: Float64Array, objective: number, violation: number, seen: Inspection) => ({
    objective, violation, feasible: seen.feasible, constraints: seen.constraints, checks: seen.checks, solution: problem.named(problem.decode(x, 0)), codes: Array.from(x),
  });
  // under the rule "penalty" the best may break a constraint: ypea's best_feasible, the best feasible solution by its
  // objective alone, with its own history and trace, and null when no solution was feasible
  const penalty = problem.penalty !== null && {
    bestFeasible: evaluator.feasibleX ? shown(evaluator.feasibleX, evaluator.feasibleF, 0, inspect(problem, problem.decode(evaluator.feasibleX, 0))) : null,
    feasibleTrace: { nfe: evaluator.feasibleTraceNfe, objective: evaluator.feasibleTraceF },
  };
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
    // under the rule "penalty" the words are of the best feasible solution, which the numbers of a run report then
    status: penalty && !best.feasible && penalty.bestFeasible
      ? (Number.isFinite(evaluator.feasibleF) ? "Best feasible solution found" : "No finite objective value was found")
      : !best.feasible ? "No feasible solution found" : Number.isFinite(evaluator.bestF) ? "Best feasible solution found" : "No finite objective value was found",
    best: shown(evaluator.bestX!, evaluator.bestF, evaluator.bestV, best),
    baseline: compare(project.baseline),
    reference: compare(project.reference),
    evaluations: { used: evaluator.nfe, budget: project.run.budget },
    history: { nfe, best: evaluator.bestAt(nfe), ...(penalty ? { bestFeasible: valuesAt(penalty.feasibleTrace.nfe, penalty.feasibleTrace.objective, nfe) } : {}) },
    // every improvement of the best solution, with the evaluation that found it
    trace: { nfe: evaluator.traceNfe, objective: evaluator.traceF, violation: evaluator.traceV },
    // the rule "penalty" only: the best feasible solution and every improvement of it (absent under the rule "feasibility", where it is the best)
    ...(penalty || {}),
    // what produced this result
    ...made,
    // a Sequence: where each stage began and ended, for the run's page and the marks on its chart
    ...(ctx.stages ? { stages: ctx.stages() } : {}),
  };
}

/** The last value of a trace of improvements within each number of evaluations in `points` (ascending), null before its first. */
function valuesAt(traceNfe: number[], values: number[], points: number[]): (number | null)[] {
  let k = -1;
  return points.map((p) => {
    while (k + 1 < traceNfe.length && traceNfe[k + 1] <= p) k++;
    return k < 0 ? null : values[k];
  });
}

/** The basis of a project's indicators: its true front and its reference point (ypea's experiment rule), or null with neither. */
export function basisOf(project: Project): IndicatorBasis | null {
  return indicatorBasis(objectivesOf(project).map((o) => (o.sense === "min" ? 1 : -1)), project.reference?.front, project.ref_point);
}

/** The exact log of a front: every solution that entered it, with its values, and the evaluation at which it left (-1 while it stays). */
export interface FrontTrace {
  nfe: number[];
  objectives: number[][];
  violation: number[];
  removed: number[];
}

/**
 * The indicators of the front at each number of evaluations in `nfe` (ypea's History.front_at), and its size.
 * The hypervolume and IGD are null where the basis does not give them.
 */
export function frontHistory(basis: IndicatorBasis | null, trace: FrontTrace, nfe: number[]) {
  const size: number[] = [], hypervolume: (number | null)[] = [], igd: (number | null)[] = [];
  for (const point of nfe) {
    const mask = frontMask(trace.nfe, trace.removed, point);
    const at = trace.objectives.filter((_, i) => mask[i]), violation = trace.violation.filter((_, i) => mask[i]);
    size.push(at.length);
    // only what the charts show: the other indicators are measured once, at the end. The hypervolume of three
    // objectives costs O(n²) for a front of n, too much at every checkpoint, so its history is of two objectives only.
    const F = basis ? at.map((r) => r.map((x, k) => basis.signs[k] * x)).filter((r, i) => violation[i] <= 0 && r.every(Number.isFinite)) : [];
    const normalize = (r: number[]) => r.map((x, k) => (x - basis!.ideal[k]) / basis!.scale[k]);
    hypervolume.push(basis && at.length && basis.signs.length <= 2 ? hypervolumeOf(F.map(normalize), normalize(basis.refPoint)) : null);
    igd.push(basis?.front && at.length ? igdOf(F, basis.front) : null);
  }
  return { size, hypervolume, igd };
}

/** The result of a run with several objectives: the front in ypea's order, its exact trace, its history and its indicators. */
function frontResult(project: Project, problem: Problem, evaluator: Evaluator, nfe: number[]) {
  const archive = evaluator.archive!, m = problem.nObj, { dim } = problem;
  const order = Array.from(archive.order());
  const objectives = order.map((i) => Array.from(archive.F.subarray(i * m, (i + 1) * m)));
  const violations = order.map((i) => archive.V[i]);
  const trace: FrontTrace = {
    nfe: archive.traceNfe,
    objectives: archive.traceNfe.map((_, e) => archive.traceF.slice(e * m, (e + 1) * m)),
    violation: archive.traceV,
    removed: archive.traceRemoved,
  };
  const feasible = violations.map((v) => v <= 0);
  // without a true front and a reference point, the hypervolume is measured against a point derived from this front
  const derived = basisOf(project) ? null : derivedRefPoint(problem.signs, [{ objectives, violations }]);
  const basis = basisOf(project) ?? (derived && indicatorBasis(problem.signs, undefined, derived));
  return {
    status: !feasible.some(Boolean) ? "No feasible solution found" : `Front of ${order.length} solutions`,
    front: {
      objectives,
      violations,
      feasible,
      codes: order.map((i) => Array.from(archive.X.subarray(i * dim, (i + 1) * dim))),
      solutions: order.map((i) => problem.named(problem.decode(archive.X, i * dim))),
    },
    indicators: (basis ? frontIndicators(basis, objectives, violations) : null) as FrontIndicators | null,
    /** The reference point derived from this front (derivedRefPoint), when the project gives none. Kept since 2026-12-07. */
    ...(derived ? { derivedRefPoint: derived } : {}),
    evaluations: { used: evaluator.nfe, budget: project.run.budget },
    history: { nfe, ...frontHistory(basis, trace, nfe) },
    trace,
  };
}

/** The members of a population, read after the run. Nothing here draws a number or counts an evaluation. */
function membersOf(problem: Problem, evaluator: Evaluator, pop: Population): Member[] {
  const { dim, nObj: m } = problem, count = problem.constraints.length;
  // with several objectives the rank is the member's front, 0 for the non-dominated ones
  const rank = m > 1 ? nondominatedSort(problem.signs, pop.F, pop.V, pop.n, problem.penalty) : ranks(evaluator, pop);
  return Array.from({ length: pop.n }, (_, i) => ({
    rank: rank[i],
    codes: Array.from(pop.X.subarray(i * dim, (i + 1) * dim)),
    solution: problem.named(problem.decode(pop.X, i * dim)),
    objective: pop.F[i * m],
    ...(m > 1 ? { objectives: Array.from(pop.F.subarray(i * m, (i + 1) * m)) } : {}),
    violation: pop.V[i],
    // read again from the definition, outside the evaluator, so nothing is counted
    ...(Number.isFinite(pop.V[i]) && count > 0 ? { sides: Array.from(problem.sides(problem.decode(pop.X, i * dim), new Float64Array(2 * count), true)) } : {}),
  }));
}

/** The result of a run with one objective. */
export type SingleResult = ReturnType<typeof singleResult>;
/** The result of a run with several objectives: a front, and no best solution. */
export type FrontResult = ReturnType<typeof frontResult> & Made;
export type RunResult = SingleResult | FrontResult;
/** Is this the result of a run with several objectives? */
export const isFrontResult = (r: RunResult): r is FrontResult => "front" in r;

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
