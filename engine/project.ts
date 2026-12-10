// The project file: its shape, its validation, and the problem the engine runs.
// The format is described for people in spec/project-format.md.

import { cecDimensions, cecFunction, cecFunctions, cecName, isSuite, type Suite } from "./cec.ts";
import type { Op } from "./constraints.ts";
import { compile, dataInputs, type InputSpec, LanguageError, type Plain, RuntimeError } from "./lang/index.ts";
import { MAX_AXES } from "./lang/parse.ts";
import type { Settings } from "./methods/common.ts";
import { METHODS, renameSettings, searchSpace } from "./methods/index.ts";
import { decodedSize, fromPlain, isCount, isFinite, makeVariable, MAX_DECODED, toPlain, type Value, type Variable, type VariableSpec } from "./variables.ts";

export const FORMAT = "ypea-studio-project";
export const FORMAT_VERSION = 1;

/**
 * A table of named columns of equal length, one matrix, one vector (a list of numbers, used like a
 * column), one number, or one tensor (an array of any number of axes, its values in NumPy's
 * row-major order). Names are usable in expressions.
 */
export type DataTable =
  | { name: string; kind: "columns"; columns: { name: string; unit?: string; values: number[] }[] }
  | { name: string; kind: "matrix"; unit?: string; values: number[][] }
  | { name: string; kind: "vector"; unit?: string; values: number[] }
  | { name: string; kind: "number"; unit?: string; value: number }
  | { name: string; kind: "tensor"; unit?: string; shape: number[]; values: number[] };

export { MAX_AXES };

export interface Constraint {
  name: string;
  left: string;
  op: Op;
  right: string;
  unit?: string;
  /** For "==" only: a fixed amount, in the constraint's unit, that the two sides may differ by. 0 when absent. */
  tolerance?: number;
  /** For "==" only: a fraction of the size of the right side that the two sides may differ by, on top of `tolerance`. 0 when absent. */
  relative_tolerance?: number;
  /** False turns the constraint off: it stays in the project and is not checked. True when absent. */
  enabled?: boolean;
}

/** How a solution is drawn. The names are data columns and variables of the project. */
export type View =
  /**
   * A closed tour through points whose coordinates are two data columns. `distance` is a square
   * data table with the distance from every row to every row, which gives the length of the tour.
   */
  | { kind: "route"; variable: string; x: string; y: string; distance?: string }
  /**
   * One closed tour per group, each from the depot through its stops and back. The two columns
   * hold every node: the depot at row `depot`, and the items in the other rows, in their order.
   * `distance` is a square data table over the same rows, which gives the length of each tour. `demand` is a data column with
   * the demand of every item, or of every row, which gives the load of each tour.
   */
  | { kind: "routes"; variable: string; x: string; y: string; depot: number; distance?: string; demand?: string }
  /** The data points, and the curve that the expression gives over the x column. */
  | { kind: "line"; x: string; y: string; expression: string }
  /** Which items are chosen. `size` is a data column that sets the size of each item. */
  | { kind: "selection"; variable: string; size?: string }
  /**
   * A schedule of a job shop as a Gantt chart. `variable` is a permutation of jobs times machines
   * operations, operation o of job o // machines. `time` and `machine` are tables of jobs by
   * machines: the time of each job's k-th operation and the machine it runs on.
   */
  | { kind: "gantt"; variable: string; time: string; machine: string }
  /** The items in each group as a stacked bar. `size` is a data column with the size of every item, `capacity` a data number. */
  | { kind: "bins"; variable: string; size: string; capacity?: string }
  /**
   * A graph with a color for each node. `adjacency` is a square data table that marks the edges.
   * `x` and `y` are data columns that place the nodes. Without them the nodes stand on a circle.
   */
  | { kind: "graph"; variable: string; adjacency: string; x?: string; y?: string }
  /** The share of every item in the sum of a list of numbers, as bars. */
  | { kind: "weights"; variable: string }
  /** Which column each row is given to, as a grid. `cost` is a square data table with the cost of every pair. */
  | { kind: "assignment"; variable: string; cost?: string }
  /**
   * Open and closed sites on a map, with every customer joined to its nearest open site. `x` and
   * `y` place the sites, `customer_x` and `customer_y` the customers. `distance` is a data table
   * with a row for every customer and a column for every site, which says which open site is nearest.
   */
  | { kind: "facility"; variable: string; x: string; y: string; customer_x: string; customer_y: string; distance?: string };

/** The fields of a view that name data, so that a rename of the data carries to them. */
export const VIEW_DATA_KEYS = ["x", "y", "size", "distance", "demand", "time", "machine", "capacity", "adjacency", "cost", "customer_x", "customer_y"] as const;

/** A solver setup: the method, its settings, the budget in evaluations and the seed. */
export interface RunSetup {
  method: string;
  settings: Settings;
  budget: number;
  seed: number;
}

/** Values of the variables, keyed by name, in the shape `toPlain` gives. */
export type PlainSolution = Record<string, unknown>;

export interface Project {
  format: typeof FORMAT;
  version: number;
  name: string;
  description?: string;
  data?: DataTable[];
  variables: VariableSpec[];
  /** Function definitions in limited Python syntax, shared by the objective and the constraints. */
  functions?: string;
  /** The one objective. A project with several has `objectives` instead (`objectivesOf` reads both). */
  objective?: Objective;
  /** Two or more objectives, solved together by a multi-objective solver. A project has this or `objective`, never both. */
  objectives?: (Objective & { name: string })[];
  constraints?: Constraint[];
  /**
   * How solutions are compared when constraints are on, ypea's Problem(constraints=...): "feasibility" (absent, the
   * default) puts a smaller total violation first, "penalty" compares f + penalty * violation first.
   */
  constraint_handling?: "feasibility" | "penalty";
  /** The penalty coefficient of the rule "penalty", ypea's Problem(penalty=...). 1e6 when absent. */
  penalty?: number;
  /** The solution in use today. */
  baseline?: { label: string; solution: PlainSolution };
  /**
   * A known answer: a known optimum value, or a known solution. With several objectives, `front` is a
   * sample of the true Pareto front, one row of objective values per point, which GD and IGD measure against.
   */
  reference?: { label?: string; objective?: number; solution?: PlainSolution; front?: number[][] };
  /** Several objectives: the reference point of the hypervolume, one value per objective, in the objectives' units. */
  ref_point?: number[];
  /** The drawing of a solution. Without one, a solution is shown as a table only. */
  view?: View;
  /** The project's first experiment, and the one the command line runs. */
  run: RunSetup & { name?: string };
  /** More experiments. To run one, run a copy of the project whose `run` is that experiment. */
  experiments?: (RunSetup & { id: string; name: string })[];
}

export interface Objective {
  sense: "min" | "max";
  unit?: string;
  /** An expression in the limited Python syntax (spec/language.md) that gives one number. */
  source: string;
  /** The objective's name. Every objective of `objectives` has one, and the single `objective` may. */
  name?: string;
  /**
   * A function of a CEC suite, computed by the engine (engine/cec.ts) instead of `source`, which then only says
   * what it is. Only the single `objective` can have one, in a project of one real variable with as many values
   * as a dimension of the function. Its official data is loaded apart from the project (loadCec).
   */
  builtin?: { suite: Suite; function: number };
}

/** The penalty coefficient of a project under the rule "penalty" (1e6 unless it gives one), or null under the rule "feasibility". */
export const penaltyOf = (project: Pick<Project, "constraint_handling" | "penalty">): number | null =>
  project.constraint_handling === "penalty" ? project.penalty ?? 1e6 : null;

/** Every objective of a project, in its order: the one `objective`, or the list `objectives`. */
export const objectivesOf = (project: Pick<Project, "objective" | "objectives">): Objective[] =>
  project.objectives ?? (project.objective ? [project.objective] : []);

/**
 * For a project whose objective is a function of a CEC suite with bounds other than the official [-100, 100]: the
 * words that say so (owner decision 69). The bounds stay editable, but results with other bounds cannot be compared
 * with the published results of the suite. Undefined for every other project.
 */
export function cecBoundsWarning(project: Pick<Project, "objective" | "objectives" | "variables">): string | undefined {
  const builtin = objectivesOf(project)[0]?.builtin, v = project.variables[0];
  if (!builtin || !v || !("lb" in v)) return undefined;
  const lb = [v.lb].flat(), ub = [v.ub].flat();
  if (lb.every((b) => b === -100) && ub.every((b) => b === 100)) return undefined;
  const same = lb.every((b) => b === lb[0]) && ub.every((b) => b === ub[0]);
  const these = same ? `${lb[0]} to ${ub[0]}` : "not the same for all its values";
  return `The bounds of ${v.name} are ${these} here, not the official -100 to 100 of ${cecName(builtin.suite, builtin.function)}. ` +
    "Results with other bounds cannot be compared with published results of the suite.";
}

/** The name of objective i, as the screen and the script show it: its own name, or f1, f2 and so on, counted from 1 as formulas count them. */
export const objectiveName = (o: Objective, i: number): string => o.name || `f${i + 1}`;

export type Solution = Record<string, Value>;

export interface Problem {
  /** Total number of codes. */
  dim: number;
  /** 1 for min, -1 for max. With several objectives, the sign of the first. */
  sign: number;
  /** Number of objectives. */
  nObj: number;
  /** 1 for min and -1 for max, one per objective. */
  signs: number[];
  /** The penalty coefficient under ypea's rule "penalty", or null under the rule "feasibility" (the default). */
  penalty: number | null;
  /** With several objectives: the value of each objective, in `out`. */
  objectives(solution: Solution, out: Float64Array): Float64Array;
  variables: Variable[];
  /** Decodes one row of codes. The values are valid until the next call. */
  decode(codes: Float64Array, offset: number): Solution;
  objective(solution: Solution): number;
  /** Every constraint of the project, in its order. One with `enabled` false is not checked. */
  constraints: { name: string; op: Op; unit?: string; tolerance: number; relativeTolerance: number; enabled: boolean }[];
  /**
   * Both sides of the constraints, in the constraints' own units: left of constraint i at 2i, right
   * at 2i + 1. The places of a constraint that is off are left alone, unless `all` is true.
   */
  sides(solution: Solution, out: Float64Array, all?: boolean): Float64Array;
  /** A decoded solution as plain JSON, for results. */
  named(solution: Solution): PlainSolution;
  /** The reverse of `named`, for a solution that a person typed. Throws a message for the user when it is not valid. */
  fromPlain(plain: PlainSolution): Solution;
  /** The codes of a solution, as ypea's Problem.encode gives them: each variable's encode, in order. */
  encode(solution: Solution): Float64Array;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Largest number of data values in a project (about 2 MB as text). */
export const MAX_DATA_VALUES = 200_000;

// Names that mean something in the limited Python syntax, in real Python, or in the JavaScript
// the translator generates. A data table, data column or variable must not take one of them.
// Names that start with two underscores are refused too.
const RESERVED = new Set(`
  ops sum min max abs len range round int float bool pi e inf nan True False None
  and as assert async await break class continue def del elif else except finally for from global if import in is
  lambda nonlocal not or pass raise return try while with yield print np numpy ypea math data sol self
  arguments case catch const constructor debugger default delete do enum eval export extends function hasOwnProperty
  implements instanceof interface isPrototypeOf let new null package private propertyIsEnumerable protected prototype
  public static super switch this throw toLocaleString toString typeof undefined valueOf var void
  Infinity NaN Object Array Math Number String Function globalThis window document fetch
`.trim().split(/\s+/));

const fail = (message: string): never => {
  throw new Error(`Project file: ${message}`);
};
const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const optionalText = (owner: Record<string, any>, key: string, where: string) => {
  if (owner[key] !== undefined && !isText(owner[key])) fail(`${where} "${key}" must be text`);
};

/** Checks everything the engine relies on. A shared project file is untrusted input. */
export function parseProject(json: unknown): Project {
  if (!isObject(json) || json.format !== FORMAT) fail(`"format" must be "${FORMAT}"`);
  const p = json as Record<string, any>;
  if (p.version !== FORMAT_VERSION) fail(`version ${p.version} is not supported (this engine reads version ${FORMAT_VERSION})`);
  if (!isText(p.name)) fail(`"name" must be text`);
  optionalText(p, "description", "the project's");
  optionalText(p, "functions", "the project's");

  // every name that an expression can use must be unique
  const names = new Set<string>();
  const claim = (name: unknown, what: string) => {
    if (!isText(name) || !NAME.test(name)) fail(`every ${what} needs a "name" made of letters, digits and underscores`);
    if (RESERVED.has(name as string) || (name as string).startsWith("__")) fail(`the name "${name}" is reserved, please choose another`);
    if (names.has(name as string)) fail(`the name "${name}" is used twice`);
    names.add(name as string);
  };

  let dataValues = 0;
  /** Length of every data column, and the number of rows of every square table, for the drawing. */
  const columns = new Map<string, number>(), squares = new Map<string, number>(), matrices = new Map<string, [number, number]>(), scalars = new Set<string>();
  if (p.data !== undefined && !Array.isArray(p.data)) fail(`"data" must be a list`);
  for (const t of p.data ?? []) {
    if (!isObject(t)) fail(`every data table must be an object`);
    claim(t.name, "data table");
    if (t.kind === "columns") {
      if (!Array.isArray(t.columns) || t.columns.length === 0) fail(`table "${t.name}": "columns" must be a non-empty list`);
      for (const c of t.columns) {
        if (!isObject(c)) fail(`table "${t.name}": every column must be an object`);
        claim(c.name, "data column");
        optionalText(c, "unit", `column "${c.name}":`);
        if (!Array.isArray(c.values) || !c.values.every(isFinite)) fail(`column "${c.name}": "values" must be a list of numbers`);
        if (c.values.length !== t.columns[0].values.length) fail(`table "${t.name}": all columns must have the same length`);
        dataValues += c.values.length;
        columns.set(c.name, c.values.length);
      }
    } else if (t.kind === "matrix") {
      optionalText(t, "unit", `table "${t.name}":`);
      const rows = t.values;
      const ok = Array.isArray(rows) && rows.length > 0 &&
        rows.every((r: unknown) => Array.isArray(r) && r.length === rows[0].length && r.length > 0 && r.every(isFinite));
      if (!ok) fail(`table "${t.name}": "values" must be rows of numbers of equal length`);
      dataValues += rows.length * rows[0].length;
      if (rows.length === rows[0].length) squares.set(t.name, rows.length);
      matrices.set(t.name, [rows.length, rows[0].length]);
    } else if (t.kind === "vector") {
      optionalText(t, "unit", `vector "${t.name}":`);
      if (!Array.isArray(t.values) || t.values.length === 0 || !t.values.every(isFinite)) fail(`vector "${t.name}": "values" must be a non-empty list of numbers`);
      dataValues += t.values.length;
    } else if (t.kind === "number") {
      optionalText(t, "unit", `number "${t.name}":`);
      if (!isFinite(t.value)) fail(`number "${t.name}": "value" must be a number`);
      scalars.add(t.name);
      dataValues += 1;
    } else if (t.kind === "tensor") {
      optionalText(t, "unit", `tensor "${t.name}":`);
      const shape = t.shape;
      if (!Array.isArray(shape) || shape.length === 0 || shape.length > MAX_AXES || !shape.every((n: unknown) => isCount(n, 1))) {
        fail(`tensor "${t.name}": "shape" must be a list of 1 to ${MAX_AXES} whole numbers, each at least 1`);
      }
      // the product is checked step by step, so that a huge shape never becomes a huge number
      let size = 1;
      for (const n of shape) if ((size *= n) > MAX_DATA_VALUES) fail(`the data is too large (the limit is ${MAX_DATA_VALUES} values)`);
      if (!Array.isArray(t.values) || !t.values.every(isFinite)) fail(`tensor "${t.name}": "values" must be a list of numbers`);
      if (t.values.length !== size) fail(`tensor "${t.name}": its shape ${shape.join(" by ")} needs ${size} values, but "values" has ${t.values.length}`);
      dataValues += size;
    } else {
      fail(`table "${t.name}": "kind" must be "columns", "matrix", "vector", "number" or "tensor"`);
    }
    if (dataValues > MAX_DATA_VALUES) fail(`the data is too large (the limit is ${MAX_DATA_VALUES} values)`);
  }

  if (!Array.isArray(p.variables) || p.variables.length === 0) fail(`"variables" must be a non-empty list`);
  // every variable makes buffers of its decoded size, so a small file could ask for gigabytes: the total is checked first
  const decoded = p.variables.reduce((total: number, v: unknown) => total + decodedSize(v), 0);
  if (decoded > MAX_DECODED) fail(`"variables" are too large together (${decoded} values, the limit is ${MAX_DECODED})`);
  const variables: Variable[] = [];
  for (const v of p.variables) {
    try {
      variables.push(makeVariable(v));
    } catch (error) {
      fail((error as Error).message);
    }
    claim(v.name, "variable");
    optionalText(v, "unit", `variable "${v.name}":`);
  }

  if ((p.objective === undefined) === (p.objectives === undefined)) fail(`give "objective" for one objective, or "objectives" for several, and not both`);
  if (p.objectives !== undefined && !(Array.isArray(p.objectives) && p.objectives.length >= 2 && p.objectives.length <= 20)) {
    fail(`"objectives" must be a list of 2 to 20 objectives (one objective is written as "objective")`);
  }
  const objectiveNames = new Set<string>();
  (p.objectives ?? [p.objective]).forEach((o: unknown, i: number) => {
    const where = p.objectives ? `"objectives[${i}]` : `"objective`;
    if (!isObject(o) || (o.sense !== "min" && o.sense !== "max")) fail(`${where}.sense" must be "min" or "max"`);
    if (!isText((o as any).source)) fail(`${where}.source" must be text`);
    optionalText(o as any, "unit", `${where}"`);
    optionalText(o as any, "name", `${where}"`);
    const name = (o as any).name;
    if (p.objectives && !(isText(name) && name.trim() !== "")) fail(`${where}.name" must be text that is not empty`);
    if (p.objectives && objectiveNames.has(name)) fail(`the objective name "${name}" is used twice`);
    objectiveNames.add(name);
    const builtin = (o as any).builtin;
    if (builtin === undefined) return;
    if (p.objectives) fail(`${where}.builtin" is for a project of one objective`);
    if (!isObject(builtin) || !isSuite(builtin.suite) || !cecFunctions(builtin.suite).includes(builtin.function)) {
      fail(`"objective.builtin" must name a suite, "cec2017" or "cec2022", and one of its functions`);
    }
    const dims = cecDimensions(builtin.suite, builtin.function), v = p.variables[0];
    if (p.variables.length !== 1 || v.type !== "real" || v.shape?.length !== 1 || !dims.includes(v.shape[0])) {
      fail(`${cecName(builtin.suite, builtin.function)} needs one variable of decimal numbers, with ${dims.slice(0, -1).join(", ")} or ${dims.at(-1)} values`);
    }
  });
  const nObj = (p.objectives ?? [p.objective]).length;

  if (p.constraints !== undefined && !Array.isArray(p.constraints)) fail(`"constraints" must be a list`);
  for (const c of p.constraints ?? []) {
    if (!isObject(c) || !isText(c.name)) fail(`every constraint needs a "name"`);
    if (!isText(c.left) || !isText(c.right)) fail(`constraint "${c.name}": "left" and "right" must be text`);
    if (!["<=", ">=", "=="].includes(c.op)) fail(`constraint "${c.name}": "op" must be "<=", ">=" or "=="`);
    optionalText(c, "unit", `constraint "${c.name}":`);
    for (const key of ["tolerance", "relative_tolerance"]) {
      if (c[key] !== undefined && !(isFinite(c[key]) && c[key] >= 0 && c.op === "==")) {
        fail(`constraint "${c.name}": "${key}" must be a number that is not negative, and only "==" can have one`);
      }
    }
    if (c.enabled !== undefined && typeof c.enabled !== "boolean") fail(`constraint "${c.name}": "enabled" must be true or false`);
  }
  if (p.constraint_handling !== undefined && p.constraint_handling !== "feasibility" && p.constraint_handling !== "penalty") {
    fail(`"constraint_handling" must be "feasibility" or "penalty"`);
  }
  if (p.penalty !== undefined && !(isFinite(p.penalty) && p.penalty >= 0 && p.constraint_handling === "penalty")) {
    fail(`"penalty" must be a number that is not negative, and only "constraint_handling": "penalty" takes one`);
  }

  const checkSolution = (owner: unknown, what: string) => {
    if (!isObject(owner) || !isObject(owner.solution)) return fail(`"${what}.solution" must give a value for every variable`);
    try {
      solutionFromPlain(variables, owner.solution);
    } catch (error) {
      fail(`"${what}.solution": ${(error as Error).message}`);
    }
  };
  if (p.baseline !== undefined) {
    checkSolution(p.baseline, "baseline");
    if (!isText(p.baseline.label)) fail(`"baseline.label" must be text`);
  }
  if (p.reference !== undefined) {
    if (!isObject(p.reference)) fail(`"reference" must be an object`);
    optionalText(p.reference, "label", "the reference's");
    if (p.reference.objective !== undefined && !isFinite(p.reference.objective)) fail(`"reference.objective" must be a number`);
    if (p.reference.solution !== undefined) checkSolution(p.reference, "reference");
    if (p.reference.front !== undefined) {
      const f = p.reference.front;
      const ok = nObj > 1 && Array.isArray(f) && f.length > 0 && f.length <= 10_000 && f.every((r: unknown) => Array.isArray(r) && r.length === nObj && r.every(isFinite));
      if (!ok) fail(`"reference.front" must be a list of 1 to 10000 points, each a list of ${nObj} numbers, and only a project with several objectives has one`);
    }
    if (nObj > 1 && p.reference.objective !== undefined) fail(`"reference.objective" is one value, so a project with several objectives gives "reference.front" instead`);
    if (p.reference.objective === undefined && p.reference.solution === undefined && p.reference.front === undefined) fail(`"reference" needs an "objective", a "solution" or a "front"`);
  }
  if (p.ref_point !== undefined && !(nObj > 1 && Array.isArray(p.ref_point) && p.ref_point.length === nObj && p.ref_point.every(isFinite))) {
    fail(`"ref_point" must be a list of ${nObj} numbers, one per objective, and only a project with several objectives has one`);
  }

  if (p.view !== undefined) {
    const w = p.view;
    if (!isObject(w)) fail(`"view" must be an object`);
    const column = (key: string): number => {
      if (!isText(w[key]) || !columns.has(w[key])) fail(`"view.${key}" must be the name of a data column`);
      return columns.get(w[key])!;
    };
    const variable = (types: string[], what: string): Variable => {
      const found = variables.find((v) => v.spec.name === w.variable);
      if (!found || !types.includes(found.spec.type) || found.shape.length !== 1) fail(`"view.variable" must be the name of ${what}`);
      return found!;
    };
    // the table of distances is optional: square, with a row for every row of the coordinates
    const distance = () => {
      if (w.distance !== undefined && !(isText(w.distance) && squares.get(w.distance)! >= column("x"))) {
        fail(`"view.distance" must be the name of a square data table with a row and a column for every row of "${w.x}"`);
      }
    };
    if (w.kind === "route") {
      const n = variable(["permutation"], "a permutation variable").shape[0];
      if (column("x") !== column("y") || column("x") < n) fail(`"view.x" and "view.y" must have the same length, with a row for every position of "${w.variable}"`);
      distance();
    } else if (w.kind === "routes") {
      const n = (variable(["partition"], "a partition variable").spec as { n: number }).n;
      if (column("x") !== column("y") || column("x") < n + 1) fail(`"view.x" and "view.y" must have the same length, with a row for the depot and one for every item of "${w.variable}"`);
      if (!isCount(w.depot, 0) || w.depot > n) fail(`"view.depot" must be the row of the depot, a whole number from 0 to ${n}`);
      distance();
      // the demand is optional: one value for each item, or one for each row of the columns, the depot included
      if (w.demand !== undefined && ![n, column("x")].includes(column("demand"))) fail(`"view.demand" must have one value for every item of "${w.variable}", or one for every row of "${w.x}"`);
    } else if (w.kind === "line") {
      if (column("x") !== column("y")) fail(`"view.x" and "view.y" must have the same length`);
      if (!isText(w.expression)) fail(`"view.expression" must be text`);
    } else if (w.kind === "selection") {
      const n = variable(["binary", "binary_selection"], "a list of 0 or 1 values").shape[0];
      if (w.size !== undefined && column("size") !== n) fail(`"view.size" must have one value for every item of "${w.variable}"`);
    } else if (w.kind === "gantt") {
      const n = variable(["permutation"], "a permutation variable").shape[0];
      const time = matrices.get(w.time), machine = matrices.get(w.machine);
      if (!isText(w.time) || !time) fail(`"view.time" must be the name of a data table`);
      if (!isText(w.machine) || !machine) fail(`"view.machine" must be the name of a data table`);
      if (time![0] !== machine![0] || time![1] !== machine![1] || time![0] * time![1] !== n) {
        fail(`"view.time" and "view.machine" must have the same size, jobs by machines, with one entry for every position of "${w.variable}"`);
      }
    } else if (w.kind === "bins") {
      // a partition gives the items of each group, a binary_partition a table of groups by items, and a permutation an order packed by first fit
      const found = variables.find((v) => v.spec.name === w.variable && ["partition", "binary_partition", "permutation"].includes(v.spec.type));
      if (!found) fail(`"view.variable" must be the name of a partition, binary_partition or permutation variable`);
      if (found!.spec.type === "permutation" && w.capacity === undefined) fail(`"view.capacity" is needed to pack the order of "${w.variable}" into bins`);
      const n = (found!.spec as { n: number }).n;
      if (column("size") !== n) fail(`"view.size" must have one value for every item of "${w.variable}"`);
      if (w.capacity !== undefined && !(isText(w.capacity) && scalars.has(w.capacity))) fail(`"view.capacity" must be the name of a data number`);
    } else if (w.kind === "graph") {
      const n = variable(["integer"], "a list of whole numbers").shape[0];
      if (!isText(w.adjacency) || squares.get(w.adjacency) !== n) fail(`"view.adjacency" must be the name of a square data table with a row and a column for every node of "${w.variable}"`);
      // the positions are optional, both or neither
      if (w.x !== undefined || w.y !== undefined) {
        if (column("x") !== n || column("y") !== n) fail(`"view.x" and "view.y" must have one value for every node of "${w.variable}"`);
      }
    } else if (w.kind === "weights") {
      variable(["real", "fixed_sum"], "a list of decimal numbers");
    } else if (w.kind === "assignment") {
      const n = variable(["permutation"], "a permutation variable").shape[0];
      if (w.cost !== undefined && !(isText(w.cost) && squares.get(w.cost) === n)) fail(`"view.cost" must be the name of a square data table with a row and a column for every position of "${w.variable}"`);
    } else if (w.kind === "facility") {
      const m = variable(["binary"], "a list of 0 or 1 values").shape[0];
      if (column("x") !== m || column("y") !== m) fail(`"view.x" and "view.y" must have one value for every site of "${w.variable}"`);
      const n = column("customer_x");
      if (column("customer_y") !== n) fail(`"view.customer_x" and "view.customer_y" must have the same length`);
      const d = matrices.get(w.distance);
      if (w.distance !== undefined && !(isText(w.distance) && d && d[0] === n && d[1] === m)) {
        fail(`"view.distance" must be the name of a data table with a row for every customer and a column for every site of "${w.variable}"`);
      }
    } else {
      fail(`"view.kind" must be "route", "routes", "line", "selection", "gantt", "bins", "graph", "weights", "assignment" or "facility"`);
    }
  }

  // `run` and every entry of `experiments` are checked in the same way
  const isScalar = (v: unknown) => isFinite(v) || isText(v) || typeof v === "boolean" || v === null;
  // another solver inside a setting (a local search, a stage of a Sequence): its own settings are plain values,
  // and a stage's local search one level further. The solver's own check says the rest before a run.
  const isSolver = (v: unknown, depth: number): boolean =>
    isObject(v) && isText(v.method) && isObject(v.settings) && Object.entries(v.settings).every(([k, x]) => isScalar(x) || (depth > 0 && k === "local_search" && isSolver(x, depth - 1)))
    && Object.keys(v).every((k) => ["method", "settings", "share", "max_iter"].includes(k)) && (v.share === undefined || isFinite(v.share)) && (v.max_iter === undefined || isFinite(v.max_iter));
  const isSetting = ([k, v]: [string, unknown]) => isScalar(v)
    || (k === "local_search" && isSolver(v, 0))
    || (k === "stages" && Array.isArray(v) && v.length <= 20 && v.every((stage) => isSolver(stage, 1)));
  const checkSetup = (r: unknown, key: (field: string) => string): Record<string, any> => {
    if (!isObject(r) || !isText(r.method)) return fail(`${key("method")} must be text`);
    if (!isObject(r.settings) || !Object.entries(r.settings).every(isSetting)) fail(`${key("settings")} must hold numbers, text, true, false or null, and solvers only in "local_search" and "stages"`);
    if (!isCount(r.budget, 1)) fail(`${key("budget")} must be a positive whole number of evaluations`);
    if (!isCount(r.seed, 0) || r.seed > 0xffffffff) fail(`${key("seed")} must be a whole number from 0 to 4294967295`);
    // a file saved before the pin moved to ypea 1.0.0 has the settings' old names, read here as the new ones
    r.settings = renameSettings(r.method, r.settings);
    return r;
  };
  optionalText(checkSetup(p.run, (field) => `"run.${field}"`), "name", "the run's");
  if (p.experiments !== undefined && !Array.isArray(p.experiments)) fail(`"experiments" must be a list`);
  const ids = new Set<string>();
  for (const e of p.experiments ?? []) {
    if (!isObject(e) || !isText(e.id) || !/^[A-Za-z0-9_-]+$/.test(e.id)) fail(`every experiment needs an "id" made of letters, digits, underscores and hyphens`);
    if (ids.has(e.id)) fail(`the experiment id "${e.id}" is used twice`);
    ids.add(e.id);
    if (!isText(e.name)) fail(`experiment "${e.id}": "name" must be text`);
    checkSetup(e, (field) => `experiment "${e.id}": "${field}"`);
  }
  return p as Project;
}

/** A setup with the settings' names of ypea 1.0.0, for a project or a run stored before the pin moved there. */
// A stored record is only partly checked, so a setup without settings is left as it is.
export const renamedSetup = <T extends { method: string; settings: Settings }>(setup: T): T =>
  isObject(setup) && isText(setup.method) && isObject(setup.settings) ? { ...setup, settings: renameSettings(setup.method, setup.settings) } : setup;

/** A stored project with the settings' names of ypea 1.0.0 in its `run` and its experiments, without checking it again. */
export function renamedProject(project: Project): Project {
  return { ...project, run: renamedSetup(project.run), ...(Array.isArray(project.experiments) ? { experiments: project.experiments.map(renamedSetup) } : {}) };
}

/**
 * A setup that ran under a ypea release from 0.4.0 to before 1.1.0 (`ypeaTested`), with `space: "encoded"` written
 * out wherever it relied on the default of that time. From ypea 1.1.0 on, GA, SA and the solvers of several objectives
 * default to "auto", which works on the values themselves when every variable is an ordering, selection or partition
 * type, so a stored run without the setting would no longer say what it ran with. The solvers inside a setting (a
 * local search, the stages of a Sequence) are kept the same way. Before 0.4.0 the setting did not exist, and a newer
 * setup is left as it is. `types` are the types of the variables the setup ran on.
 */
export function keptSpace<T extends { method: string; settings: Settings }>(setup: T, types: readonly string[], ypeaTested: unknown): T {
  const [major, minor] = isText(ypeaTested) ? ypeaTested.split(".").map(Number) : [];
  if (!(major === 0 ? minor >= 4 : major === 1 && minor < 1) || !isObject(setup) || !isText(setup.method) || !isObject(setup.settings)) return setup;
  const keep = (method: string, settings: Settings): Settings => {
    const m = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
    if (!m) return settings;
    const out: Settings = { ...settings };
    if (m.params.space && settings.space === undefined && searchSpace(m, settings, types) === "native") out.space = "encoded";
    const inner = (v: unknown) => (isObject(v) && isText(v.method) && isObject(v.settings) ? { ...v, settings: keep(v.method, v.settings as Settings) } : v);
    if (isObject(settings.local_search)) out.local_search = inner(settings.local_search) as Settings[string];
    if (Array.isArray(settings.stages)) out.stages = settings.stages.map(inner) as Settings[string];
    return out;
  };
  return { ...setup, settings: keep(setup.method, setup.settings) };
}

/** A stored project, as a run under the release `ypeaTested` kept it, with `space` written out as in keptSpace. */
export function keptSpaceProject(project: Project, ypeaTested: unknown): Project {
  const types = Array.isArray(project.variables) ? project.variables.map((v) => v?.type) : [];
  const keep = <T extends { method: string; settings: Settings }>(setup: T) => keptSpace(setup, types, ypeaTested);
  return { ...project, run: keep(project.run), ...(Array.isArray(project.experiments) ? { experiments: project.experiments.map(keep) } : {}) };
}

/** A typed-in solution in the engine's form. Throws a message for the user when it is not valid. */
function solutionFromPlain(variables: Variable[], plain: PlainSolution): Solution {
  const keys = Object.keys(plain);
  if (keys.length !== variables.length || !variables.every((v) => Object.hasOwn(plain, v.spec.name))) {
    throw new Error("it must give a value for every variable, and for nothing else");
  }
  return Object.fromEntries(variables.map((v) => [v.spec.name, fromPlain(v, plain[v.spec.name])]));
}

/** The translator, with errors that say where in the project the problem is. */
function translate(source: Parameters<typeof compile>[0]) {
  try {
    return compile(source);
  } catch (error) {
    if (error instanceof LanguageError) error.message = `In ${error.field}, line ${error.line}, column ${error.column}: ${error.message}`;
    throw error;
  }
}

/** How the translator sees a variable: decimal or whole numbers, or the groups of a partition. */
function inputOf(v: Variable): InputSpec {
  const t = v.spec.type;
  const kind = t === "partition" ? "groups" : t === "real" || t.startsWith("fixed") ? "float" : "int";
  return { name: v.spec.name, kind, shape: v.shape };
}

/**
 * Builds what a run needs from a project. Translates the objective and the constraints, and
 * throws a LanguageError, with the field and the line, when their text is outside the language.
 * A constraint that is off is translated too, so a mistake in its text is still reported.
 */
export function buildProblem(project: Project): Problem {
  const variables = project.variables.map(makeVariable);
  const offsets: number[] = [];
  let dim = 0;
  for (const v of variables) {
    offsets.push(dim);
    dim += v.codeSize;
  }
  const solution: Solution = {};
  const constraints = project.constraints ?? [];
  const objectives = objectivesOf(project), nObj = objectives.length;
  const program = translate({
    functions: project.functions,
    data: dataInputs(project.data),
    variables: variables.map(inputOf),
    expressions: [
      // a built-in objective is not text of the language: "0" holds its place, and the engine computes it below
      ...objectives.map((o, i) => ({ label: nObj > 1 ? `the objective "${objectiveName(o, i)}"` : "the objective", source: o.builtin ? "0" : o.source })),
      ...constraints.flatMap((c) => [
        { label: `the left side of "${c.name}"`, source: c.left },
        { label: `the right side of "${c.name}"`, source: c.right },
      ]),
    ],
  });
  const numbers = program.expressions.map((e) => e.number);
  const fs = numbers.slice(0, nObj), sides = numbers.slice(nObj);
  const builtin = objectives[0].builtin;
  if (builtin) {
    const name = variables[0].spec.name, f = cecFunction(builtin.suite, builtin.function, variables[0].shape[0]);
    fs[0] = (s) => f(s[name] as Float64Array);
  }
  const [objective] = fs;
  const signs = objectives.map((o) => (o.sense === "min" ? 1 : -1));

  return {
    dim,
    sign: signs[0],
    nObj,
    signs,
    penalty: penaltyOf(project),
    objectives(s, out) {
      for (let j = 0; j < nObj; j++) out[j] = +fs[j](s);
      return out;
    },
    variables,
    decode(codes, offset) {
      variables.forEach((v, i) => (solution[v.spec.name] = v.decode(codes, offset + offsets[i])));
      return solution;
    },
    // "+" because a comparison gives true or false, which counts as 1 or 0
    objective: (s) => +objective(s),
    constraints: constraints.map((c) => ({
      name: c.name, op: c.op, unit: c.unit, tolerance: c.tolerance ?? 0, relativeTolerance: c.relative_tolerance ?? 0, enabled: c.enabled !== false,
    })),
    sides(s, out, all = false) {
      for (let i = 0; i < sides.length; i++) if (all || constraints[i >> 1].enabled !== false) out[i] = +sides[i](s);
      return out;
    },
    named: (s) => Object.fromEntries(variables.map((v) => [v.spec.name, toPlain(v, s[v.spec.name])])),
    fromPlain: (plain) => solutionFromPlain(variables, plain),
    encode(s) {
      const codes = new Float64Array(dim);
      variables.forEach((v, i) => v.encode!(s[v.spec.name], codes, offsets[i]));
      return codes;
    },
  };
}

/**
 * For a project whose view is a fitted line: a function that gives the curve of a solution, one
 * value for each row of the x column. Undefined for every other project. Throws a LanguageError
 * when the view's expression is outside the language or does not give such a list.
 */
export function buildCurve(project: Project): ((plain: PlainSolution) => number[]) | undefined {
  const view = project.view;
  if (view?.kind !== "line") return undefined;
  const variables = project.variables.map(makeVariable);
  const [curve] = translate({
    functions: project.functions,
    data: dataInputs(project.data),
    variables: variables.map(inputOf),
    expressions: [{ label: "the drawing", source: view.expression, any: true }],
  }).expressions;
  const length = project.data?.flatMap((t) => (t.kind === "columns" ? t.columns : [])).find((c) => c.name === view.x)?.values.length;
  const wrong = (): never => {
    throw new LanguageError(`In the drawing, line 1, column 1: This must give a list with one value for each row of "${view.x}".`, "the drawing", 1, 1);
  };
  if (curve.shape !== "list") wrong();
  return (plain) => {
    const y = curve.value(solutionFromPlain(variables, plain)) as number[];
    if (y.length !== length) wrong();
    return y;
  };
}

/**
 * The named results of one solution that the function `details` gives, in its order: a number for the table, a list for a
 * chart against its positions, and a pair [t, y] of two lists of one length for a chart of y against t (owner decision 69).
 */
export type Details = { name: string; value: DetailValue }[];
export type DetailValue = number | number[] | [number[], number[]];

/** Is this result of details a pair (t, y)? A list holds numbers (or null for a number that is not finite, in a file), a pair two lists. */
export const isPair = (value: unknown): value is [number[], number[]] => Array.isArray(value) && value.length === 2 && Array.isArray(value[0]) && Array.isArray(value[1]);

/**
 * What `details` gave for a solution, or why it gave nothing. `field` and `line` say where the
 * error is: the function, and the line in the whole text of the functions.
 */
export type DetailsOutcome = { details: Details } | { error: string; field?: string; line?: number };

/**
 * For a project whose functions define `details`: a function that gives the named results of a
 * solution. Undefined for every other project. Throws a LanguageError when the text of `details`
 * is outside the language (owner decision 55). It is computed once for a solution, never during a search.
 */
export function buildDetails(project: Project): ((plain: PlainSolution) => Details) | undefined {
  const variables = project.variables.map(makeVariable);
  const { details } = translate({ functions: project.functions, data: dataInputs(project.data), variables: variables.map(inputOf), expressions: [], details: true });
  if (!details) return undefined;
  return (plain) => {
    const values = details.value(solutionFromPlain(variables, plain));
    return details.keys.map((name, k) => ({ name, value: values[k] as DetailValue }));
  };
}

/** Whether a project's details gives a pair (t, y) as one of its results. False when it has no details or its text cannot be translated. */
export function detailsHasPair(project: Project): boolean {
  try {
    const variables = project.variables.map(makeVariable);
    return translate({ functions: project.functions, data: dataInputs(project.data), variables: variables.map(inputOf), expressions: [], details: true }).details?.shapes.includes("pair") ?? false;
  } catch {
    return false;
  }
}

/** An error of the translator or of a run, with the field and the line (and for text outside the language the column) where it is. */
function failureOf(error: unknown): { error: string; field?: string; line?: number; column?: number } {
  if (error instanceof RuntimeError) return { error: error.message, field: error.field, ...(error.line > 0 ? { line: error.line } : {}) };
  if (error instanceof LanguageError) return { error: error.message.replace(/^In .*?, line \d+, column \d+: /, ""), field: error.field, line: error.line, column: error.column };
  return { error: error instanceof Error ? error.message : String(error) };
}

/** The named results of a solution, or the error that stopped them. Undefined when the project has no `details`. Never throws. */
export function detailsOf(project: Project, plain: PlainSolution): DetailsOutcome | undefined {
  try {
    const made = buildDetails(project);
    return made && { details: made(plain) };
  } catch (error) {
    const { column: _, ...failure } = failureOf(error);
    return failure;
  }
}

/** The field name of the expression of Try It in its errors. */
export const TRY_FIELD = "the expression to try";

/**
 * What an expression gives for one solution, as Try It shows it (owner decision 55): a number, a
 * list, a table or the groups of a partition, or the error that stopped it. `field` is TRY_FIELD
 * for an error in the expression, with its line and column there. For an error inside a function,
 * it is the function's name and `line` is the line in the whole text of the functions. Never throws.
 */
export type TryOutcome =
  | { value: Plain; shape: "number" | "list" | "table" | "groups" }
  | { error: string; field?: string; line?: number; column?: number };

/**
 * Evaluates `source` as the objective's expression is evaluated: through the same translator and
 * checks, with the functions and the data of the project, but any shape is allowed. Only the
 * functions are translated with it, so an unfinished objective or constraint does not stop it.
 */
export function tryExpression(project: Project, plain: PlainSolution, source: string): TryOutcome {
  try {
    const variables = project.variables.map(makeVariable);
    const [made] = compile({
      functions: project.functions, data: dataInputs(project.data), variables: variables.map(inputOf),
      expressions: [{ label: TRY_FIELD, source, any: true }],
    }).expressions;
    let solution: Solution;
    try {
      solution = solutionFromPlain(variables, plain);
    } catch (error) {
      return { error: `This candidate does not fit the variables as they are now: ${(error as Error).message.replace(/\.$/, "")}.` };
    }
    return { value: made.value(solution), shape: made.shape as "number" | "list" | "table" | "groups" };
  } catch (error) {
    return failureOf(error);
  }
}
