// Results as data: one JSON file that can be read back, and CSV tables for a spreadsheet.
//
// The JSON file ("ypea-studio-result", version 1) is one object:
//   format      "ypea-studio-result"
//   version     1
//   versions    { app, ypeaTested }: the app version, and the ypea release its exports were tested with
//   finished    when the run finished, as ISO 8601 text in UTC (absent when not known)
//   experiment  the name of the experiment (absent when not known)
//   project     the project definition as it was when the run started, with the experiment as
//               its `run` (the project format of spec/project-format.md)
//   result      what the engine returned for the run: status, best (objective, violation, feasible,
//               constraints, checks, solution, codes), baseline, reference, evaluations, history,
//               trace, method, settings, seed (base, runIndex, run), scales, versions, timeMs
// Constraints in a result. `best.checks` lists every constraint of the project, in its order: the
// name, the operator, the unit, `tolerance` and `relativeTolerance`, `applied` (false when the
// constraint was off in this run), and both sides in the constraint's own unit. A constraint that
// was applied also has `satisfied`, `excess` (how far past what is allowed, counted after the
// tolerances), `difference` (left minus right) and `differencePercent` (the size of the difference
// as a percentage of the size of the right side, absent when that is 0). `best.constraints` is the
// older list: only the constraints that were applied, without the newer fields. `scales` has one
// entry for every constraint, null for one that was off. A file written before these fields
// existed has `best.constraints` and `scales` only, and every constraint in it was applied.
//   comparison  the descriptive summary of several experiments (absent when there is none). Each
//               experiment may have `spread`: the mean, the sample standard deviation and the
//               worst of the final values of its feasible runs (`describe` below)
// JSON has no way to write a number that is not finite. Such a number (an objective that could
// not be computed, for example) is written as null, and a reader must take null as "no number".
//
// The CSV tables use a comma between cells, CRLF between lines, and double quotes around a cell
// that holds a comma, a double quote or a line break (RFC 4180). They are plain UTF-8 text with
// no byte order mark. A number that is not finite is an empty cell.
//
// Spreadsheet formulas. A spreadsheet reads a cell that starts with "=", "+", "-" or "@" as a
// formula, and names and units come from a project file that a stranger may have shared. So a
// text cell that starts with one of these characters, or with a tab or a carriage return, gets
// an apostrophe in front, which a spreadsheet shows as plain text. Numbers are exempt, negative
// ones too. The two are told apart by their type in the program and never by how they look: a
// cell made from a number value is a number, and a cell made from text is text, also when that
// text looks like a number (a unit written as "-5" becomes "'-5").

import { type Comparison, counted, type ExperimentRuns, type ExperimentSummary, feasibleAt, summarize } from "../engine/compare.ts";
import { parseProject, type Project } from "../engine/project.ts";
import type { RunResult } from "../engine/run.ts";

export const RESULT_FORMAT = "ypea-studio-result";
export const RESULT_FORMAT_VERSION = 1;

export interface ResultFile {
  format: typeof RESULT_FORMAT;
  version: number;
  versions: { app: string; ypeaTested: string };
  finished?: string;
  experiment?: string;
  project: Project;
  /** After reading back, a number that was not finite is null. */
  result: RunResult;
  comparison?: Comparison;
}

export interface ResultExport {
  /** The definition that the run used, with the experiment as its `run`. */
  project: Project;
  result: RunResult;
  /** When the run finished: milliseconds since 1970, a date, or text that `Date` reads. */
  finished?: number | string | Date;
  /** The name of the experiment. */
  experiment?: string;
  comparison?: Comparison;
}

/** The result, the definition that produced it and the versions, as the text of one JSON file. */
export function resultJson(input: ResultExport): string {
  const finished = input.finished === undefined ? undefined : new Date(input.finished);
  const file: ResultFile = {
    format: RESULT_FORMAT,
    version: RESULT_FORMAT_VERSION,
    versions: input.result.versions,
    finished: finished && !Number.isNaN(finished.getTime()) ? finished.toISOString() : undefined,
    experiment: input.experiment,
    project: input.project,
    result: input.result,
    comparison: input.comparison,
  };
  return JSON.stringify(file);
}

/** Reads a result file back, from its text or from parsed JSON. Throws a message for the user when it is not one. */
export function parseResultFile(input: unknown): ResultFile {
  const fail = (message: string): never => {
    throw new Error(`Result file: ${message}`);
  };
  let json = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch {
      fail("it is not JSON");
    }
  }
  const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(json) || json.format !== RESULT_FORMAT) return fail(`"format" must be "${RESULT_FORMAT}"`);
  if (json.version !== RESULT_FORMAT_VERSION) fail(`version ${json.version} is not supported (this app reads version ${RESULT_FORMAT_VERSION})`);
  parseProject(json.project);
  const r = json.result;
  const numbers = (v: unknown) => Array.isArray(v) && v.every((x) => x === null || typeof x === "number");
  const ok = isObject(r) && typeof r.status === "string" && isObject(r.best) && typeof r.best.feasible === "boolean" && isObject(r.best.solution) &&
    Array.isArray(r.best.constraints) && isObject(r.evaluations) && isObject(r.history) && numbers(r.history.nfe) && numbers(r.history.best) &&
    r.history.nfe.length === r.history.best.length && isObject(r.trace) && numbers(r.trace.nfe) && numbers(r.trace.violation) &&
    typeof r.method === "string" && isObject(r.settings) && isObject(r.seed) && isObject(r.versions);
  if (!ok) fail(`"result" is not the result of a run`);
  for (const key of ["finished", "experiment"]) if (json[key] !== undefined && typeof json[key] !== "string") fail(`"${key}" must be text`);
  if (json.comparison !== undefined && !(isObject(json.comparison) && Array.isArray(json.comparison.experiments))) fail(`"comparison" is not a summary of experiments`);
  return json as ResultFile;
}

/** A cell: a number value is written as a number, and text is guarded and quoted. Nothing, or a number that is not finite, is an empty cell. */
type Cell = number | string | null | undefined;

function cell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Rows of cells as CSV text. */
export function toCsv(rows: Cell[][]): string {
  return rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}

/**
 * The solution, one value per line: variable, position, value, unit. Positions start at 0. The
 * position is empty for a single number, "3" in a list, and "1 3" (row, then column, with a
 * space between) in a table. For groups it is the group, then the place within the group, and the
 * value is the item. A group with no items has no line.
 */
export function solutionCsv(project: Project, result: RunResult): string {
  const rows: Cell[][] = [["variable", "position", "value", "unit"]];
  for (const v of project.variables) {
    const unit = "unit" in v ? v.unit : undefined;
    const walk = (value: unknown, path: number[]) => {
      if (Array.isArray(value)) value.forEach((inner, i) => walk(inner, [...path, i]));
      else rows.push([v.name, path.length === 1 ? path[0] : path.join(" "), typeof value === "number" ? value : null, unit]);
    };
    walk(result.best.solution[v.name], []);
  }
  return toCsv(rows);
}

/**
 * The history of a run: evaluations, the best value by then, and whether that value belongs to
 * a feasible candidate ("yes" or "no"). A value with "no" is not a result.
 */
export function historyCsv(result: RunResult): string {
  const feasible = feasibleAt(result);
  return toCsv([
    ["evaluations", "best_value", "feasible"],
    ...result.history.nfe.map((n, k) => [n, result.history.best[k], feasible[k] ? "yes" : "no"]),
  ]);
}

/**
 * A standard deviation below this share of the size of the mean is taken as 0. Sums of equal
 * values in binary fractions leave a spread of about 1e-15 of the mean, which is rounding and
 * not a difference between runs. Its value is the owner's to change.
 */
export const SPREAD_NOISE = 1e-12;

/** The mean, the sample standard deviation (absent with one run) and the worst of the final values of the counted runs (feasible, with a finite value). */
export interface Spread { mean: number; sd?: number; worst: number }

/** The spread of the final values, with rounding noise shown as no spread (`SPREAD_NOISE`). Undefined when there is no value. */
export function spreadOf(values: number[], sense: "min" | "max"): Spread | undefined {
  if (values.length === 0) return undefined;
  const same = values.every((v) => v === values[0]);
  const mean = same ? values[0] : values.reduce((a, b) => a + b, 0) / values.length;
  const sd = values.length > 1 ? Math.sqrt(values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (values.length - 1)) : undefined;
  return { mean, sd: sd === undefined ? undefined : same || sd <= SPREAD_NOISE * Math.abs(mean) ? 0 : sd, worst: sense === "min" ? Math.max(...values) : Math.min(...values) };
}

/**
 * The summary of a comparison with the spread of each experiment, as the app, the report and the CSV file show it.
 * `reference` is the objective value of the project's reference solution, when the runs recorded a finite one.
 */
export type DescribedComparison = Omit<Comparison, "experiments"> & { experiments: (ExperimentSummary & { spread?: Spread })[]; reference?: number };

/** How far a median is from the reference value, in the direction that is worse: 0 when it reaches the reference, positive when it falls short. */
export const gapToReference = (median: number, reference: number, sense: "min" | "max") => (sense === "min" ? median - reference : reference - median);

/** The summary of the runs with the spread of each experiment. Throws as `summarize` does. */
export function describe(runs: ExperimentRuns[]): DescribedComparison {
  const comparison = summarize(runs);
  const reference = runs.flatMap((e) => e.results.map((r) => r.reference?.objective)).find((v): v is number => Number.isFinite(v));
  return {
    ...comparison,
    ...(reference !== undefined && { reference }),
    experiments: comparison.experiments.map((e, n) => ({
      ...e,
      // in the order of the runs, as the exported script adds them
      spread: spreadOf(runs[n].results.filter(counted).map((r) => r.best.objective as number), comparison.sense),
    })),
  };
}

/**
 * The descriptive summary, one experiment per line, in the order of the summary. The values are
 * over the counted runs only (feasible, with a finite value), and they are empty for an experiment
 * with none. The mean, the standard deviation and the worst value come next, empty in a summary
 * without them, then the count of counted runs, the reference value and the gap of the median to it.
 */
export function comparisonCsv(comparison: DescribedComparison): string {
  return toCsv([
    ["experiment", "solver", "runs", "feasible_runs", "budget", "evaluations_used_min", "evaluations_used_max", "median", "first_quartile", "third_quartile", "best", "unit", "mean", "standard_deviation", "worst", "counted_runs", "reference", "median_gap_to_reference"],
    ...comparison.experiments.map((e) => [
      e.name, e.method, e.runs, e.feasibleRuns, e.evaluations.budget, e.evaluations.usedMin, e.evaluations.usedMax,
      e.objective?.median, e.objective?.q1, e.objective?.q3, e.objective?.best, comparison.unit, e.spread?.mean, e.spread?.sd, e.spread?.worst,
      e.values.length, comparison.reference, e.objective && comparison.reference !== undefined ? gapToReference(e.objective.median, comparison.reference, comparison.sense) : undefined,
    ]),
  ]);
}

/**
 * Every run of an experiment, one per line, in the order of the experiment and then of the runs:
 * the solver, its algorithm, the run index, the base seed and the seed of the run, the final
 * objective value, whether the run ended feasible, whether the numbers count it (feasible with a
 * finite value), and the evaluations used. With it a reader can run any test of their own.
 */
export function runsCsv(runs: ExperimentRuns[], unit?: string): string {
  return toCsv([
    ["solver", "algorithm", "run_index", "base_seed", "seed", "objective", "unit", "feasible", "counted", "evaluations"],
    ...runs.flatMap((e) => e.results.map((r) => [
      e.name, r.method, r.seed.runIndex, r.seed.base, r.seed.run, r.best.objective, unit, r.best.feasible ? "yes" : "no", counted(r) ? "yes" : "no", r.evaluations.used,
    ])),
  ]);
}
