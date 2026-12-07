// The descriptive summary of several experiments, each run several times with the same budget.
// It describes and never judges: there is no winner and no order of merit here, and the
// experiments stay in the order they were given. The optional statistical tests of owner decision
// 53 are in export/stats.ts, which says how their best solver is picked from these same runs.
//
// Quartiles. Linear interpolation between the sorted values (NumPy's default, type 7 of Hyndman
// and Fan): the quantile p of n sorted values is at position (n - 1) * p, counted from 0, and a
// position between two values is the weighted mean of the two. A script that calls
// numpy.percentile gets the same numbers. With one value, all three quartiles are that value.
//
// The rule for numbers. Only the runs that are feasible at the end with a finite objective value
// are summarized (`counted`), and the count of those runs out of all runs belongs next to every
// number. A feasible run whose objective is NaN or infinite found no result (owner decision 6), so
// it is counted apart (`notFinite`) and left out. An experiment with no counted run gets no numbers.
//
// The same rule for the curve. The best value in the history of a run may belong to a candidate
// that breaks a constraint, early in the run. Such a value is not a result. So:
//   1. Only the counted runs take part, the same runs as in the table.
//   2. A run takes part with its best value from the first evaluation at which its best candidate
//      is feasible. This is read from the trace of improvements: the first entry with a violation
//      of zero. Feasible beats infeasible, so from there on the best candidate stays feasible.
//   3. Before that point the run counts as worse than every value (plus infinity when minimizing,
//      minus infinity when maximizing). It is still one of the runs, so the median does not jump
//      when a late run joins.
//   4. A quartile that is not a finite number is left out (null). The median therefore starts
//      where more than half of the feasible runs have a feasible candidate.
// The curve at the last checkpoint equals the numbers of the table, and each line only improves.

import { derivedRefPoint, type FrontIndicators, frontIndicators, indicatorBasis } from "./indicators.ts";
import { objectivesOf, type Project } from "./project.ts";
import { deriveSeed } from "./rng.ts";

/** How many times an experiment is run for a comparison, unless the user chooses otherwise. */
export const DEFAULT_RUNS = 10;

/** The parts of a run result that the summary reads. A result of `runProject` fits, also after it was stored as JSON. */
export interface ComparableRun {
  best: { objective: number | null; feasible: boolean };
  evaluations: { used: number; budget: number };
  history: { nfe: number[]; best: (number | null)[] };
  trace: { nfe: number[]; violation: (number | null)[] };
  seed: { base: number; runIndex: number; run: number };
  method: string;
  settings: Record<string, unknown>;
  /** The objective value of the project's reference solution, as the run computed it, when the project has one. Kept since 2026-12-06. */
  reference?: { objective: number | null };
  /**
   * Several objectives (kept since 2026-12-07): the final front's values and violations, and the hypervolume and IGD
   * of the front at each checkpoint of `history.nfe`, measured against the project's own basis (null where it gives
   * none). Such a run has no best objective value: its `best.objective` is null, and `best.feasible` says whether
   * its front holds a feasible solution.
   */
  front?: {
    objectives: number[][]; violations: number[]; hypervolume: (number | null)[]; igd: (number | null)[]; size: number[];
    /** The indicators of the final front that the run measured against the project's basis, kept so that they are not computed again. */
    indicators?: FrontIndicators | null;
  };
}

/** A run that the numbers count: feasible at the end, with a finite objective value. A stored run may hold null. */
export const counted = (run: Pick<ComparableRun, "best">): boolean => run.best.feasible && Number.isFinite(run.best.objective);

/** One experiment: the definition it ran (with the experiment as its `run`) and the results of its runs. */
export interface ExperimentRuns {
  name: string;
  project: Project;
  results: ComparableRun[];
}

export interface ExperimentSummary {
  name: string;
  /** The id of the solver. */
  method: string;
  runs: number;
  feasibleRuns: number;
  /** The feasible runs whose objective value is not a finite number. They are not counted in the numbers or the curve. */
  notFinite: number;
  /** The final values of the counted runs, in ascending order. */
  values: number[];
  /** The budget of every run, and the fewest and the most evaluations a run used. */
  evaluations: { budget: number; usedMin: number; usedMax: number };
  /** Over the counted runs only. Absent when no run is counted. */
  objective?: { median: number; q1: number; q3: number; best: number };
  /**
   * For the chart, at each checkpoint: how many runs have a feasible best candidate by then, and
   * the median and quartiles of the best value so far. Null where the value is not defined.
   */
  curve: { nfe: number[]; feasibleRuns: number[]; median: (number | null)[]; q1: (number | null)[]; q3: (number | null)[] };
}

export interface Comparison {
  sense: "min" | "max";
  /** The unit label of the objective. */
  unit?: string;
  /** Evaluations allowed in every run of every experiment. */
  budget: number;
  experiments: ExperimentSummary[];
}

/** The run indices and the seeds of an experiment that is run `runs` times from one base seed. */
export function runSeeds(baseSeed: number, runs: number = DEFAULT_RUNS): { runIndex: number; seed: number }[] {
  return Array.from({ length: runs }, (_, runIndex) => ({ runIndex, seed: deriveSeed(baseSeed, runIndex) }));
}

/**
 * The number of evaluations from which the best candidate of a run is feasible, or Infinity
 * for a run that is not feasible at the end.
 */
export function feasibleFrom(run: ComparableRun): number {
  if (!run.best.feasible) return Infinity;
  const k = run.trace.violation.findIndex((v) => v === 0);
  // a feasible run whose trace does not say when it became feasible counts from its last checkpoint only
  return k >= 0 ? run.trace.nfe[k] : (run.history.nfe.at(-1) ?? Infinity);
}

/** For each checkpoint of a run: whether its best candidate so far is feasible. */
export function feasibleAt(run: ComparableRun): boolean[] {
  const from = feasibleFrom(run);
  return run.history.nfe.map((n) => n >= from);
}

/** The quantile p of values sorted in ascending order, by linear interpolation. The values may be infinite. */
export function quantile(sorted: number[], p: number): number {
  const h = (sorted.length - 1) * p, low = Math.floor(h), part = h - low;
  // without this, infinity times zero would give NaN
  if (part === 0) return sorted[low];
  const a = sorted[low], b = sorted[low + 1];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b ? a : Number.isFinite(a) ? b : Number.isFinite(b) ? a : NaN;
  return a + (b - a) * part;
}

const ascending = (values: number[]) => [...values].sort((a, b) => a - b);

/** A value as text in which the order of keys and empty optional parts do not matter. */
function canonical(value: unknown): string {
  const tidy = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(tidy);
    if (typeof v !== "object" || v === null) return v;
    const entries = Object.keys(v).sort().map((key) => [key, tidy((v as Record<string, unknown>)[key])] as const);
    return Object.fromEntries(entries.filter(([, x]) => x !== undefined && x !== "" && !(Array.isArray(x) && x.length === 0)));
  };
  return JSON.stringify(tidy(value));
}

/** The problem a project defines, without its names and without its experiments. */
function definitionOf(project: Project): string {
  const { name, description, run, experiments, ...rest } = project;
  return canonical(rest);
}

/**
 * Why these runs cannot be compared, one sentence for each reason. An empty list means that they
 * can: one problem definition, one budget, and in each experiment one setup with distinct runs.
 */
export function checkComparable(experiments: ExperimentRuns[]): string[] {
  const problems: string[] = [];
  if (experiments.length === 0) return ["There is no experiment to summarize."];
  const first = experiments[0];
  const budget = first.project.run.budget, definition = definitionOf(first.project);
  const grid = first.results[0]?.history.nfe;
  for (const e of experiments) {
    const say = (text: string) => problems.push(`Experiment "${e.name}": ${text}`);
    if (e.results.length === 0) say("it has no runs.");
    if (definitionOf(e.project) !== definition) say(`its problem definition is not the one of "${first.name}".`);
    if (e.project.run.budget !== budget) say(`its budget is ${e.project.run.budget} evaluations, and "${first.name}" has ${budget}.`);
    const settings = e.results[0] && canonical(e.results[0].settings);
    const seen = new Set<number>();
    for (const r of e.results) {
      const run = `run ${r.seed.runIndex}`;
      if (r.evaluations.budget !== e.project.run.budget) say(`${run} had a budget of ${r.evaluations.budget} evaluations, not ${e.project.run.budget}.`);
      if (r.method !== e.project.run.method) say(`${run} used the solver "${r.method}", not "${e.project.run.method}".`);
      if (canonical(r.settings) !== settings) say(`${run} used other settings than the first run.`);
      if (r.seed.base !== e.project.run.seed) say(`${run} started from the base seed ${r.seed.base}, not ${e.project.run.seed}.`);
      else if (r.seed.run !== deriveSeed(r.seed.base, r.seed.runIndex)) say(`the seed of ${run} does not follow from the base seed.`);
      if (seen.has(r.seed.runIndex)) say(`${run} is there twice.`);
      seen.add(r.seed.runIndex);
      if (canonical(r.history.nfe) !== canonical(grid)) say(`${run} recorded its history at other evaluation counts.`);
    }
  }
  return problems;
}

/**
 * The descriptive summary of the experiments, in the order given. Throws when the runs cannot
 * be compared, with every reason that `checkComparable` gives.
 */
export function summarize(experiments: ExperimentRuns[]): Comparison {
  const problems = checkComparable(experiments);
  if (problems.length > 0) throw new Error(`These runs cannot be compared. ${problems.join(" ")}`);
  // experiments compare runs of one objective (several objectives come in a later version)
  const { run } = experiments[0].project, objective = objectivesOf(experiments[0].project)[0];
  const sign = objective.sense === "min" ? 1 : -1, worst = sign * Infinity;
  const finite = (v: number) => (Number.isFinite(v) ? v : null);

  return {
    sense: objective.sense,
    unit: objective.unit,
    budget: run.budget,
    experiments: experiments.map((e) => {
      const feasible = e.results.filter(counted);
      const used = e.results.map((r) => r.evaluations.used);
      const nfe = [...e.results[0].history.nfe];
      const starts = feasible.map(feasibleFrom);
      // a best value that is not a number counts as the worst value, as it does during a run
      const value = (v: number | null) => (typeof v === "number" && !Number.isNaN(v) ? v : worst);
      const points = nfe.map((n, k) => ascending(feasible.map((r, i) => (n >= starts[i] ? value(r.history.best[k]) : worst))));
      const at = (p: number) => points.map((sorted) => (sorted.length ? finite(quantile(sorted, p)) : null));
      const finals = ascending(feasible.map((r) => value(r.best.objective)));
      return {
        name: e.name,
        method: e.project.run.method,
        runs: e.results.length,
        feasibleRuns: e.results.filter((r) => r.best.feasible).length,
        notFinite: e.results.filter((r) => r.best.feasible && !counted(r)).length,
        values: finals,
        evaluations: { budget: run.budget, usedMin: Math.min(...used), usedMax: Math.max(...used) },
        ...(finals.length > 0 && {
          objective: { median: quantile(finals, 0.5), q1: quantile(finals, 0.25), q3: quantile(finals, 0.75), best: sign > 0 ? finals[0] : finals.at(-1)! },
        }),
        curve: { nfe, feasibleRuns: nfe.map((n) => starts.filter((s) => n >= s).length), median: at(0.5), q1: at(0.25), q3: at(0.75) },
      };
    }),
  };
}

/**
 * The indicators of an experiment of several objectives, each compared like the objective of one: hypervolume
 * (larger is better, for 2 and 3 objectives), IGD and GD+ (smaller is better, with a true front), spacing (smaller is
 * better) and the size of the front, which has no better direction. `sense` is the direction that is better, and
 * null for the size, which gets no statistical test.
 */
export const FRONT_INDICATORS = [
  { key: "hypervolume", name: "Hypervolume", sense: "max" },
  { key: "igd", name: "IGD", sense: "min" },
  { key: "gdPlus", name: "GD+", sense: "min" },
  { key: "spacing", name: "Spacing", sense: "min" },
  { key: "size", name: "Front size", sense: null },
] as const;
export type FrontIndicatorKey = (typeof FRONT_INDICATORS)[number]["key"];

export interface FrontComparison {
  /** The hypervolume's reference point in the objectives' own senses and units, and whether it was derived from the runs. */
  refPoint: number[] | null;
  derived: boolean;
  /** Whether a true front is known, so that IGD and GD+ are measured. */
  trueFront: boolean;
  objectives: number;
  /** One summary for each indicator that is measured, in the order of FRONT_INDICATORS. */
  indicators: { key: FrontIndicatorKey; name: string; sense: "min" | "max" | null; comparison: Comparison }[];
  /** The value of each indicator for each run, by experiment and run, null where it is not defined. */
  perRun: Record<FrontIndicatorKey, (number | null)[][]>;
}

/**
 * The summary of an experiment of several objectives. Every run is measured against one basis: the project's true
 * front or reference point, or else one reference point derived from the final fronts of all runs together, so the
 * runs stay comparable (owner, 2026-12-07). A run counts for an indicator only where it is defined: a front with a
 * feasible solution for every indicator but the size, and with two of them for spacing. The curves are of the
 * hypervolume (two objectives, and not with a derived point, which the runs did not know), of IGD, and of the size.
 */
export function summarizeFronts(experiments: ExperimentRuns[]): FrontComparison {
  const problems = checkComparable(experiments);
  if (problems.length > 0) throw new Error(`These runs cannot be compared. ${problems.join(" ")}`);
  const project = experiments[0].project, objectives = objectivesOf(project), m = objectives.length;
  const signs = objectives.map((o) => (o.sense === "min" ? 1 : -1));
  const fronts = experiments.flatMap((e) => e.results.map((r) => r.front ?? { objectives: [], violations: [] }));
  const given = project.reference?.front || project.ref_point;
  const refPoint = project.ref_point ?? (given ? null : derivedRefPoint(signs, fronts));
  const basis = indicatorBasis(signs, project.reference?.front, refPoint ?? undefined);
  const perRun = Object.fromEntries(FRONT_INDICATORS.map(({ key }) => [key, experiments.map(() => [] as (number | null)[])])) as FrontComparison["perRun"];
  experiments.forEach((e, n) => e.results.forEach((r) => {
    const f = r.front ?? { objectives: [], violations: [] };
    // the run measured itself against the project's basis already, so only a point derived from all runs needs new work
    const at = basis && (r.front?.indicators && given ? r.front.indicators : frontIndicators(basis, f.objectives, f.violations));
    const defined = (v: number | null | undefined, least = 1) => (at && at.points >= least && typeof v === "number" && Number.isFinite(v) ? v : null);
    perRun.hypervolume[n].push(m <= 3 ? defined(at?.hypervolume) : null);
    perRun.igd[n].push(defined(at?.igd));
    perRun.gdPlus[n].push(defined(at?.gdPlus));
    perRun.spacing[n].push(defined(at?.spacing, 2));
    perRun.size[n].push(f.objectives.length);
  }));
  const measured = (key: FrontIndicatorKey) => key === "hypervolume" ? m <= 3 && basis !== null : key === "igd" || key === "gdPlus" ? Boolean(project.reference?.front) : true;
  const curveOf = (key: FrontIndicatorKey, r: ComparableRun): (number | null)[] | undefined =>
    key === "hypervolume" ? (refPoint && !project.ref_point ? undefined : r.front?.hypervolume) : key === "igd" ? r.front?.igd : key === "size" ? r.front?.size : undefined;
  const { budget } = project.run;
  return {
    // above 3 objectives there is no hypervolume, so no reference point to speak of (the basis still measures spacing)
    refPoint: basis && m <= 3 ? basis.refPoint.map((x, k) => signs[k] * x) : null,
    derived: m <= 3 && Boolean(refPoint && !project.ref_point),
    trueFront: Boolean(project.reference?.front),
    objectives: m,
    perRun,
    indicators: FRONT_INDICATORS.filter(({ key }) => measured(key)).map(({ key, name, sense }) => {
      const better = sense ?? "max";
      return {
        key, name, sense,
        comparison: {
          sense: better,
          budget,
          experiments: experiments.map((e, n) => {
            const values = perRun[key][n], finals = ascending(values.filter((v): v is number => v !== null));
            const used = e.results.map((r) => r.evaluations.used), nfe = [...e.results[0].history.nfe];
            // a curve only where every run recorded one; before its front has a feasible solution a run counts as the worst value
            const curves = e.results.map((r) => curveOf(key, r));
            const whole = curves.every((c) => c && c.length === nfe.length);
            const worst = better === "min" ? Infinity : -Infinity;
            const points = whole ? nfe.map((_, k) => ascending(curves.map((c) => (typeof c![k] === "number" ? c![k] as number : worst)))) : [];
            const at = (p: number) => points.map((sorted) => { const q = quantile(sorted, p); return Number.isFinite(q) ? q : null; });
            return {
              name: e.name,
              method: e.project.run.method,
              runs: e.results.length,
              feasibleRuns: e.results.filter((r) => r.best.feasible).length,
              // here: the runs for which the indicator is not defined
              notFinite: values.length - finals.length,
              values: finals,
              evaluations: { budget, usedMin: Math.min(...used), usedMax: Math.max(...used) },
              ...(finals.length > 0 && {
                objective: { median: quantile(finals, 0.5), q1: quantile(finals, 0.25), q3: quantile(finals, 0.75), best: better === "min" ? finals[0] : finals.at(-1)! },
              }),
              curve: whole
                ? { nfe, feasibleRuns: nfe.map((_, k) => curves.filter((c) => typeof c![k] === "number").length), median: at(0.5), q1: at(0.25), q3: at(0.75) }
                : { nfe: [], feasibleRuns: [], median: [], q1: [], q3: [] },
            };
          }),
        },
      };
    }),
  };
}
