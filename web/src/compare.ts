// A comparison: several experiments, each run several times with one budget, and what is kept
// of it. The summary itself is the engine's (engine/compare.ts). This file plans the runs,
// puts their results in place whatever order they finish in, and guards what was stored.
// No browser code.

import { type ComparableRun, type ExperimentRuns, runSeeds } from "../../engine/compare.ts";
import { METHODS, withResolvedSpace } from "../../engine/methods/index.ts";
import { keptSpace, keptSpaceProject, type Project, renamedProject, renamedSetup, type RunSetup } from "../../engine/project.ts";
import { isFrontResult, type RunResult } from "../../engine/run.ts";
import { count, definitionOf, type Experiment, experimentsOf, plural } from "./draft.ts";
import type { RunRequest } from "./protocol.ts";
import { isObject } from "./util.ts";

/** The most runs of one experiment that the form accepts. */
export const MAX_RUNS = 100;
/** The solver that the reference uses, and the name it is shown under. */
export const REFERENCE = { method: "random", name: "Random Search (reference)" };

/** One experiment of a comparison: its setup, already with the budget of the comparison. */
export interface Compared {
  name: string;
  setup: RunSetup;
  /** True for the Random Search that the comparison added, which is no experiment of the project. */
  reference?: true;
}

export interface Plan {
  /** The definition every run starts from. Its own `run` is not used. */
  project: Project;
  runs: number;
  budget: number;
  experiments: Compared[];
}

/**
 * What a comparison will run: the chosen experiments in the order of the project, all with
 * one budget, and Random Search as a reference when asked for. The reference starts from the
 * base seed of the first chosen experiment.
 */
export function planComparison(project: Project, chosen: Experiment[], runs: number, budget: number, reference: boolean): Plan {
  const { experiments: _, ...definition } = project;
  // Random Search solves one objective, so a project of several gets no reference (the form says so)
  if (project.objectives) reference = false;
  const compared: Compared[] = chosen.map((e) => ({ name: e.name, setup: { method: e.method, settings: e.settings, budget, seed: e.seed } }));
  if (reference && chosen.length > 0) compared.push({ name: REFERENCE.name, setup: { method: REFERENCE.method, settings: {}, budget, seed: chosen[0].seed }, reference: true });
  return { project: definition, runs, budget, experiments: compared };
}

const isCount = (v: unknown, max = Infinity): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max;
/** What a comparison runs, in the words of the run bar: "2 setups and Random Search × 2 runs, 2,000 evaluations per run". */
const runsWords = (setups: number, reference: boolean, runs: number, budget: number) =>
  `${plural(setups, "solver")}${reference ? " and Random Search" : ""} × ${plural(runs, "run")}, ${count(budget)} evaluations per run`;

type Form = { left: string[]; runs: unknown; budget?: unknown; reference: boolean };

/**
 * What the form of the Comparisons page chooses: the setups that are not left out, and the one
 * budget, which is the setups' own when they agree, or else the one typed in the form. The form and
 * the run bar both read it, so that they always speak of the same comparison.
 */
export function formChoice(experiments: Experiment[], form: Form) {
  const chosen = experiments.filter((e) => !form.left.includes(e.id));
  const budgets = [...new Set(chosen.map((e) => e.budget))];
  // the field is always shown (S3.5), filled with the budget most of the chosen solvers have, the first of equal counts
  const common = budgets.reduce<unknown>((best, b) => (chosen.filter((e) => e.budget === b).length > chosen.filter((e) => e.budget === best).length ? b : best), budgets[0]);
  const budget = form.budget ?? common;
  return { chosen, budget, differ: budgets.length > 1, ready: chosen.length > 0 && isCount(form.runs, MAX_RUNS) && isCount(budget) };
}

/**
 * The comparison that the form of the Comparisons page would run, for the run bar and the form: the chosen
 * setups, the runs of each, the one budget and the evaluations in all, Random Search included when it is chosen.
 */
export function plannedWords(experiments: Experiment[], form: Form): string {
  const { chosen, budget, ready } = formChoice(experiments, form);
  if (!ready) return "Nothing planned yet. The form below says what is missing.";
  const runs = form.runs as number, total = (chosen.length + (form.reference ? 1 : 0)) * runs * (budget as number);
  return `${runsWords(chosen.length, form.reference, runs, budget as number)}, ${count(total)} evaluations planned`;
}

/** What a kept comparison ran, from its stored record alone, so that a later change of a setup does not change it. */
export function keptWords(stored: Pick<StoredComparison, "experiments">): string {
  const own = stored.experiments.filter((e) => !e.reference), first = stored.experiments[0];
  const seeds = [...new Set(own.map((e) => e.setup.seed))];
  return `${runsWords(own.length, own.length < stored.experiments.length, first.results.length, first.setup.budget)}, ${seeds.length === 1 ? "base seed" : "base seeds"} ${seeds.join(", ")}`;
}

/** The definition with one compared experiment as its `run`. */
const projectOf = (project: Project, e: Compared): Project => ({ ...project, run: { ...e.setup, name: e.name } });

/**
 * One request for each run, and where its result belongs. Run indices are 0, 1, 2 and so on,
 * so run 0 is the quick run of the experiment. The first runs of all experiments come first.
 */
export function jobsOf(plan: Plan): { experiment: number; runIndex: number; request: RunRequest }[] {
  return runSeeds(0, plan.runs).flatMap(({ runIndex }) =>
    plan.experiments.map((e, experiment) => ({ experiment, runIndex, request: { type: "run" as const, project: projectOf(plan.project, e), runIndex, quiet: true } })));
}

/** How many workers run a comparison: one core is left to the page, and eight are plenty. */
export const poolSize = (cores: number | undefined, jobs: number) => Math.max(1, Math.min((cores || 2) - 1, 8, jobs));

/**
 * What a comparison keeps of one run: what the summary reads, and the seed. The trace of
 * improvements is cut after its first feasible entry, which is the only one the summary needs.
 */
export function comparableRun(r: RunResult): ComparableRun {
  if (isFrontResult(r)) {
    // several objectives: the final front's values and its indicators over the run, not its solutions or its trace
    return {
      best: { objective: null, feasible: r.front.feasible.some(Boolean) },
      evaluations: r.evaluations,
      history: { nfe: r.history.nfe, best: r.history.nfe.map(() => null) },
      trace: { nfe: [], violation: [] },
      seed: r.seed, method: r.method, settings: r.settings,
      front: { objectives: r.front.objectives, violations: r.front.violations, hypervolume: r.history.hypervolume, igd: r.history.igd, size: r.history.size, indicators: r.indicators },
    };
  }
  if (r.feasibleTrace) {
    // the rule "penalty": the best may break a constraint, so the numbers and the curve are of the best feasible
    // solution, which is feasible from its first entry on
    const found = r.bestFeasible;
    return {
      best: found ? { objective: found.objective, feasible: true } : { objective: r.best.objective, feasible: false },
      evaluations: r.evaluations,
      history: { nfe: r.history.nfe, best: r.history.bestFeasible ?? r.history.nfe.map(() => null) },
      trace: { nfe: r.feasibleTrace.nfe.slice(0, 1), violation: r.feasibleTrace.nfe.slice(0, 1).map(() => 0) },
      seed: r.seed, method: r.method, settings: r.settings,
      ...(r.reference ? { reference: { objective: r.reference.objective } } : {}),
    };
  }
  const first = r.trace.violation.findIndex((v) => v === 0), end = first < 0 ? 0 : first + 1;
  return {
    best: { objective: r.best.objective, feasible: r.best.feasible },
    evaluations: r.evaluations,
    history: r.history,
    trace: { nfe: Array.from(r.trace.nfe.slice(0, end)), violation: Array.from(r.trace.violation.slice(0, end)) },
    seed: r.seed, method: r.method, settings: r.settings,
    // the objective of the reference solution, for the gap of the median to it
    ...(r.reference ? { reference: { objective: r.reference.objective } } : {}),
  };
}

/** True when two snapshots hold the same problem, whatever their experiments are. */
export function sameProblem(a: Project, b: Project): boolean {
  const run: RunSetup = { method: "", settings: {}, budget: 1, seed: 0 };
  return definitionOf({ ...a, run }) === definitionOf({ ...b, run });
}

/** The version of stored comparisons. A stored one with another version counts as "no comparison yet". */
export const COMPARISON_VERSION = 1;

/** A finished comparison with the definition it ran, so later edits never change what it refers to. */
export interface StoredComparison {
  v: typeof COMPARISON_VERSION;
  projectId: string;
  finished: number;
  /** The app and the ypea release its exports are tested with, at the time of the runs. */
  versions: { app: string; ypeaTested: string };
  /** The project as it was when the comparison started. Its own `run` is not used. */
  project: Project;
  experiments: (Compared & { results: ComparableRun[] })[];
}

/** The stored runs in the form the engine summarizes. Check them with `checkComparable` first. */
export function runsOf(stored: Pick<StoredComparison, "project" | "experiments">): ExperimentRuns[] {
  return stored.experiments.map((e) => ({ name: e.name, project: projectOf(stored.project, e), results: e.results }));
}

const numbers = (v: unknown, nullable = false) => Array.isArray(v) && v.every((x) => typeof x === "number" || (nullable && x === null));

/**
 * A stored record as a comparison this build can show, or undefined. Only the shape is
 * checked here. Whether the runs can be compared is the question of `checkComparable`.
 */
export function readComparison(record: any, projectId: string): StoredComparison | undefined {
  const p = record?.project;
  const run = (r: any) =>
    isObject(r) && isObject(r.best) && typeof r.best.feasible === "boolean" && (r.best.objective === null || typeof r.best.objective === "number") &&
    typeof r.evaluations?.used === "number" && typeof r.evaluations.budget === "number" &&
    numbers(r.history?.nfe) && numbers(r.history.best, true) && r.history.nfe.length === r.history.best.length &&
    numbers(r.trace?.nfe) && numbers(r.trace.violation, true) &&
    typeof r.seed?.base === "number" && typeof r.seed.runIndex === "number" && typeof r.seed.run === "number" &&
    typeof r.method === "string" && isObject(r.settings) &&
    (r.front === undefined || (Array.isArray(r.front.objectives) && r.front.objectives.every((row: unknown) => numbers(row)) && numbers(r.front.violations) &&
      numbers(r.front.hypervolume, true) && numbers(r.front.igd, true) && numbers(r.front.size) &&
      (r.front.indicators == null || (typeof r.front.indicators === "object" && typeof r.front.indicators.points === "number" &&
        numbers(["hypervolume", "spacing", "gd", "igd", "gdPlus", "igdPlus"].map((k) => r.front.indicators[k] ?? null), true)))));
  const senses = (list: unknown) => Array.isArray(list) && list.length > 1 && list.every((o) => isObject(o) && (o.sense === "min" || o.sense === "max"));
  const ok =
    record?.v === COMPARISON_VERSION && typeof record.finished === "number" && Number.isFinite(record.finished) &&
    typeof record.versions?.app === "string" && typeof record.versions.ypeaTested === "string" &&
    isObject(p) && ((isObject(p.objective) && (p.objective.sense === "min" || p.objective.sense === "max")) || senses(p.objectives)) && Array.isArray(p.variables) &&
    Array.isArray(record.experiments) && record.experiments.length > 0 &&
    record.experiments.every((e: any) =>
      isObject(e) && typeof e.name === "string" && isObject(e.setup) && typeof e.setup.method === "string" && isObject(e.setup.settings) &&
      typeof e.setup.budget === "number" && typeof e.setup.seed === "number" && (e.reference === undefined || e.reference === true) &&
      Array.isArray(e.results) && e.results.length > 0 && e.results.every(run));
  if (!ok) return undefined;
  // one stored before the pin moved to ypea 1.0.0 is read with the settings' new names, and one stored before 1.1.0
  // keeps the search space of that time (keptSpace)
  const version = record.versions.ypeaTested, types = p.variables.map((v: any) => v?.type);
  const kept = (setup: any) => keptSpace(renamedSetup(setup), types, version);
  const experiments = record.experiments.map((e: any) => ({ ...e, setup: kept(e.setup), results: e.results.map(kept) }));
  return { ...record, projectId, project: keptSpaceProject(renamedProject(record.project), version), experiments };
}

/**
 * True when the project is no longer what a stored comparison ran: the problem has changed, or
 * one of the compared experiments is no longer among the experiments of the project with the
 * same solver, settings and seed. Names and budgets do not count, because a comparison has its
 * own budget, and neither do ids, which move when the first experiment is deleted.
 */
export function comparisonChanged(stored: StoredComparison, project: Project): boolean {
  // `space` by the space it resolves to on each definition's own variables (withResolvedSpace), as on a run's page
  const of = (p: Project, setup: RunSetup) =>
    definitionOf({ ...p, run: { ...setup, settings: withResolvedSpace(Object.hasOwn(METHODS, setup.method) ? METHODS[setup.method] : undefined, setup.settings, p.variables.map((v) => v.type)), budget: 1 } });
  const same = (setup: RunSetup) => of(stored.project, setup);
  const live = new Set(experimentsOf(project).map((e) => of(project, e)));
  return stored.experiments.some((e) => !e.reference && !live.has(same(e.setup)));
}
