// A project while it is being edited, and the small rules of the screens: experiments,
// which solvers suit which variables, comparisons and number formats. No browser code.

import { METHODS } from "../../engine/methods/index.ts";
import type { VariableKind } from "../../engine/methods/common.ts";
import { FORMAT, FORMAT_VERSION, type Project, type RunSetup } from "../../engine/project.ts";
import { testCandidate } from "../../engine/run.ts";
import type { VariableSpec } from "../../engine/variables.ts";
import { SOLVER_SHORT } from "./names.ts";
import { isObject } from "./util.ts";

/** The solver setup that stands in where a stored project has none. A blank project and a new experiment start from the suggestion (suggest.ts). */
export const DEFAULT_SETUP: RunSetup = { method: "pso", settings: {}, budget: 20000, seed: 1 };

/**
 * A blank project. It has no variables yet, so it cannot run until the user adds one. Its
 * experiment holds the solver suggested for decimal numbers, which the first variable also is.
 */
export function blankProject(): Project {
  return {
    format: FORMAT, version: FORMAT_VERSION, name: "Untitled project",
    variables: [], objective: { sense: "min", source: "" }, run: { ...DEFAULT_SETUP, method: "cmaes" },
  };
}

const objects = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? v.filter(isObject) : []);

/**
 * A stored project in a shape the forms can show. A project that the app itself stored comes
 * back unchanged. Anything else keeps what can be kept, and the check then says what is wrong.
 */
export function tidy(raw: unknown): Project {
  const p = isObject(raw) ? raw : {};
  const setup = (r: unknown) => ({ ...(isObject(r) ? r : DEFAULT_SETUP), settings: isObject(r) && isObject(r.settings) ? r.settings : {} });
  const safe =
    isObject(raw) && typeof p.name === "string" && Array.isArray(p.variables) && p.variables.every(isObject) &&
    (p.data === undefined || (Array.isArray(p.data) && p.data.every((t) => isObject(t) && (t.kind === "matrix"
      ? Array.isArray(t.values) && t.values.every(Array.isArray)
      : t.kind === "vector" ? Array.isArray(t.values)
      : t.kind === "tensor" ? Array.isArray(t.values) && Array.isArray(t.shape)
      : t.kind === "number" ? true
      : Array.isArray(t.columns) && t.columns.every((c: unknown) => isObject(c) && Array.isArray(c.values)))))) &&
    ((isObject(p.objective) && typeof p.objective.source === "string") !== (Array.isArray(p.objectives) && p.objectives.every((o) => isObject(o) && typeof o.source === "string"))) &&
    (p.constraints === undefined || (Array.isArray(p.constraints) && p.constraints.every(isObject))) &&
    isObject(p.run) && isObject(p.run.settings) &&
    (p.experiments === undefined || (Array.isArray(p.experiments) && p.experiments.every((e) => isObject(e) && isObject(e.settings) && typeof e.id === "string"))) &&
    (p.view === undefined || isObject(p.view)) && (p.baseline === undefined || isObject(p.baseline)) && (p.reference === undefined || isObject(p.reference));
  if (safe) return raw as Project;
  return {
    ...p,
    name: typeof p.name === "string" ? p.name : "Unnamed project",
    variables: objects(p.variables),
    // a vector and a number keep their own shape: the check names what is wrong with them
    data: objects(p.data).map((t) => (t.kind === "matrix"
      ? { ...t, values: Array.isArray(t.values) ? t.values.filter(Array.isArray) : [] }
      : t.kind === "vector" ? { ...t, values: Array.isArray(t.values) ? t.values : [] }
      // a tensor keeps its shape and values as they are, so that nothing is lost: the check names what is wrong
      : t.kind === "tensor" ? { ...t, shape: Array.isArray(t.shape) ? t.shape : [], values: Array.isArray(t.values) ? t.values : [] }
      : t.kind === "number" ? t
      : { ...t, columns: objects(t.columns).map((c) => ({ ...c, values: Array.isArray(c.values) ? c.values : [] })) })),
    // several objectives stay several, each with a text, and the check names what else is wrong
    ...(Array.isArray(p.objectives)
      ? { objective: undefined, objectives: objects(p.objectives).map((o) => ({ sense: "min", ...o, source: typeof o.source === "string" ? o.source : "" })) }
      : { objective: { sense: "min", ...(isObject(p.objective) ? p.objective : {}), source: typeof p.objective?.source === "string" ? p.objective.source : "" } }),
    constraints: objects(p.constraints),
    run: setup(p.run),
    experiments: objects(p.experiments).filter((e) => typeof e.id === "string").map(setup),
    view: isObject(p.view) ? p.view : undefined,
    baseline: isObject(p.baseline) ? p.baseline : undefined,
    reference: isObject(p.reference) ? p.reference : undefined,
  } as unknown as Project;
}

// Experiments. The project's `run` is the first one, and its id on screen is empty.

export type Experiment = RunSetup & { id: string; name: string };
export const FIRST = "";
/** The name that earlier versions gave the first setup. It is shown as a name after the solver, as a missing name is (owner decision 44). */
const OLD_NAME = "Quick run";

const setupOf = ({ method, settings, budget, seed }: RunSetup): RunSetup => ({ method, settings, budget, seed });
export const shortOf = (method: string) => SOLVER_SHORT[method]?.[0] ?? method;

/** The default name of a setup: the short name of its solver and the next number that no other name has, "GA 1", "GA 2". */
export function setupName(method: string, taken: readonly string[]): string {
  for (let n = 1; ; n++) if (!taken.includes(`${shortOf(method)} ${n}`)) return `${shortOf(method)} ${n}`;
}

export function experimentsOf(project: Project): Experiment[] {
  const others = project.experiments ?? [], name = project.run.name;
  return [{ ...setupOf(project.run), id: FIRST, name: name === undefined || name === OLD_NAME ? setupName(project.run.method, others.map((e) => e.name)) : name }, ...others];
}

/** True when a name is the default one of its solver, so that it may follow a change of solver. */
const isDefaultName = (name: string, method: string) => new RegExp(`^${shortOf(method).replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")} \\d+$`).test(name);

/** The name of a copy of a setup: the next default name when the setup has a default name, or else its own name with "copy". */
export const copyName = (from: { name: string; method: string }, method: string, taken: readonly string[]) =>
  isDefaultName(from.name, from.method) ? setupName(method, taken) : `${from.name} copy`;

/** After an edit: a setup whose solver changed and whose name was the default of its old solver is named after its new solver. */
export function renameDefaults(before: Project, after: Project): Project {
  const was = new Map(experimentsOf(before).map((e) => [e.id, e]));
  let project = after;
  for (const e of experimentsOf(after)) {
    const old = was.get(e.id);
    if (!old || old.method === e.method || old.name !== e.name || !isDefaultName(e.name, old.method)) continue;
    project = withExperiment(project, { ...e, name: setupName(e.method, experimentsOf(project).filter((o) => o.id !== e.id).map((o) => o.name)) });
  }
  return project;
}

/** The project with one experiment changed, or added at the end when its id is new. */
export function withExperiment(project: Project, experiment: Experiment): Project {
  const { id, name, ...setup } = experiment;
  if (id === FIRST) return { ...project, run: { ...setupOf(setup), name } };
  const others = project.experiments ?? [];
  const entry = { id, name, ...setupOf(setup) };
  return { ...project, experiments: others.some((e) => e.id === id) ? others.map((e) => (e.id === id ? entry : e)) : [...others, entry] };
}

/** The project without one experiment. When the first one goes, the next takes its place as `run`. */
export function withoutExperiment(project: Project, id: string): Project {
  const others = project.experiments ?? [];
  if (id !== FIRST) return { ...project, experiments: others.filter((e) => e.id !== id) };
  const [next, ...rest] = others;
  return next ? { ...project, run: { ...setupOf(next), name: next.name }, experiments: rest } : project;
}

/** What one experiment runs: a copy of the project whose `run` is that experiment's setup. */
export function projectFor(project: Project, experiment: Experiment): Project {
  const { experiments, ...rest } = project;
  return { ...rest, run: { ...setupOf(experiment), name: experiment.name } };
}

export function newExperimentId(project: Project): string {
  const taken = new Set((project.experiments ?? []).map((e) => e.id));
  for (let n = taken.size + 2; ; n++) if (!taken.has(`e${n}`)) return `e${n}`;
}

/**
 * The definition as one text, to tell whether a project still is what a result ran. Names,
 * the description, the other experiments and empty optional parts do not count.
 */
export function definitionOf(project: Project): string {
  const { name, description, experiments, run, ...rest } = project;
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (!isObject(value)) return value;
    const entries = Object.keys(value).sort().map((key) => [key, sorted(value[key])] as const);
    return Object.fromEntries(entries.filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)));
  };
  return JSON.stringify(sorted({ ...rest, run: setupOf(run ?? DEFAULT_SETUP) }));
}

// Each text once per project object: a page asks for it on every redraw, also 20 times a second during a run.
const problems = new WeakMap<Project, string>();
/**
 * The definition of the problem alone, without the setup of a run, so that runs of different setups can be compared.
 * A project is never changed in place (an edit makes a new object), so the text of an object stays true.
 */
export function problemOf(project: Project): string {
  let text = problems.get(project);
  if (text === undefined) problems.set(project, (text = definitionOf({ ...project, run: undefined } as unknown as Project)));
  return text;
}

// Solvers and the kinds of variables they suit.

export const KIND_OF: Record<VariableSpec["type"], VariableKind> = {
  real: "real", fixed_sum: "real", fixed_row_sum: "real", fixed_column_sum: "real",
  integer: "integer",
  binary: "binary", binary_selection: "binary", binary_partition: "binary",
  permutation: "ordering", selection: "ordering", partition: "ordering",
};

export const KIND_WORDS: Record<VariableKind, string> = {
  real: "decimal numbers", integer: "whole numbers", binary: "yes or no values", ordering: "orderings and groups",
};

/** The kinds of variables in the project that the solver was not designed for. It may still do well on them. */
export function unsuited(project: Project, methodId: string): VariableKind[] {
  const method = Object.hasOwn(METHODS, methodId) ? METHODS[methodId] : undefined;
  if (!method) return [];
  const kinds = new Set((project.variables ?? []).map((v) => KIND_OF[v.type]).filter(Boolean));
  return [...kinds].filter((kind) => !method.suits.includes(kind));
}

/**
 * Words for the settings and the choices whose own names say little. The names of the project
 * file stay as they are. A setting that is not here is shown under its own name.
 */
export const SETTING_WORDS: Record<string, { label: string; hint: string; options: Record<string, string> }> = {
  space: {
    label: "Work on",
    hint: "Codes suit every kind of value. Working on the values themselves changes orderings, selections and yes or no values directly, which suits routes and assignments. Auto chooses the values when every variable is an ordering, a selection or a set of groups, and the codes otherwise.",
    options: { auto: "Auto, from the variables", encoded: "Codes between 0 and 1", native: "The values themselves" },
  },
};

// Comparisons and numbers.

/**
 * The percent change of a result against a comparison value. Only when it means something:
 * the comparison value is not zero and both values have the same sign.
 */
export function percentChange(value: number, comparison: number): number | undefined {
  if (!Number.isFinite(value) || !Number.isFinite(comparison) || comparison === 0 || Math.sign(value) !== Math.sign(comparison)) return undefined;
  return ((value - comparison) / Math.abs(comparison)) * 100;
}

// Constraints.

const none = (value: unknown) => value === undefined || value === 0;
/**
 * The entry of the tolerance list that the two numbers of an "equal to" constraint stand for:
 * "exact", "0.001" and "0.01" (a share of the right side), "fixed" (an amount alone), or "both"
 * for numbers that fit no other entry, which were typed by hand.
 */
export const toleranceChoice = (c: { tolerance?: unknown; relative_tolerance?: unknown }) =>
  !none(c.tolerance) ? (none(c.relative_tolerance) ? "fixed" : "both")
  : none(c.relative_tolerance) ? "exact"
  : c.relative_tolerance === 0.001 || c.relative_tolerance === 0.01 ? String(c.relative_tolerance) : "both";
/** True for text that is plainly the number zero, such as "0" or "0.0". Nothing of the project is computed for this. */
export const plainlyZero = (text: string) => text.trim() !== "" && Number(text) === 0;
/** Every constraint of a result, on or off. A result stored before that list existed has only the ones that were applied. */
export const checksOf = <T,>(best: { checks?: unknown; constraints: T[] }): T[] => (Array.isArray(best.checks) ? best.checks : best.constraints);

/** A number with at most six significant digits, or a list of them in brackets. */
export function show(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(show).join(", ")}]`;
  return typeof value === "number" && !Number.isInteger(value) ? String(Number(value.toPrecision(6))) : String(value);
}

export const count = (n: number) => n.toLocaleString("en-US");
/** A count with its word, singular for 1: "1 row", "12 rows". One rule for every count on screen. */
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
/** The size of a table of rows and columns, in one format for the list of data and the grid: "1 row and 2 columns". */
export const gridSize = (rows: number, columns: number) => `${plural(rows, "row")} and ${plural(columns, "column")}`;
export const withUnit = (value: unknown, unit?: string) => `${show(value)}${unit ? ` ${unit}` : ""}`;

// The sidebar.

/** The start of the sidebar key of an experiment, followed by its id. */
export const EXPERIMENT = "experiment.";

/** The solver id, and the run number of the key of a run's page of an earlier version ("experiment.<id>/run/<number>"), or undefined for a key that is not about a solver. */
export function experimentPage(key: string): { id: string; run?: number } | undefined {
  if (!key.startsWith(EXPERIMENT)) return undefined;
  const [id, run] = key.slice(EXPERIMENT.length).split("/run/");
  return run === undefined ? { id } : { id, run: Number(run) };
}

/** The group of the tree that holds an item page ("variable.2" is in "variables"), or the key itself. */
export function groupOf(key: string): string {
  const head = key.split(".")[0];
  return head === "variable" ? "variables" : head === "constraint" ? "constraints" : head === "comparison" ? "comparisons" : head === "experiment" ? "solvers" : head === "run" ? "runs" : head;
}

/** The page of the tree that a problem belongs to: an item of a list ("variable.2"), or a part. */
export function partOf(where: string): string {
  if (where.startsWith(EXPERIMENT)) return where;
  if (where === "experiments") return EXPERIMENT + FIRST;
  if (where === "baseline" || where === "reference") return "candidate";
  const [head, index] = where.split(".");
  return index !== undefined && /^\d+$/.test(index) && (head === "variable" || head === "constraint" || head === "data") ? `${head}.${index}` : groupOf(head);
}

/**
 * A reference solution whose values of a list are all one number, as the optimum of a benchmark is, made again at the
 * sizes of the variables now. Undefined when there is nothing to resize this way, or when the result still does not fit.
 */
export function resizedReference(project: Project): { reference: NonNullable<Project["reference"]>; sizes: number[]; objectiveKept: boolean } | undefined {
  const solution = project.reference?.solution;
  if (!solution) return undefined;
  const next: Record<string, unknown> = { ...solution }, sizes: number[] = [];
  for (const v of project.variables as unknown as Record<string, any>[]) {
    const old = solution[v.name];
    const n = Array.isArray(v.shape) && v.shape.length === 1 ? v.shape[0] : undefined;
    if (!Array.isArray(old) || typeof n !== "number" || old.length === n || old.length === 0) continue;
    if (!old.every((value) => typeof value === "number" && Object.is(value, old[0]))) return undefined;
    next[v.name] = Array.from({ length: n }, () => old[0]);
    sizes.push(n);
  }
  if (sizes.length === 0) return undefined;
  try {
    const objective = testCandidate(project, next as never).objective;
    // the stated objective stays only when the point gives the same value at the new size
    const objectiveKept = project.reference!.objective === undefined || Object.is(objective, project.reference!.objective);
    const { objective: stated, ...rest } = project.reference!;
    return { reference: { ...(objectiveKept ? project.reference! : rest), solution: next as never }, sizes, objectiveKept };
  } catch {
    return undefined;
  }
}
