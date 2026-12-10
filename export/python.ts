// The Python script exporter. It turns a project definition and one result of that project
// into a single Python file that repeats the run with the ypea package: the same solver,
// settings, budget and seed. The mapping follows spec/parity/make_cases.py, which the parity
// cases of the engine are made with.
//
// Everything in a project file and in a stored result is untrusted. The rules here:
// - Names, labels, descriptions and units are written only through `comment` (one line of a
//   comment) or `str` (an escaped string literal). Numbers go through `num`, identifiers
//   through `ident`. Nothing is written with a bare String(x).
// - The code fields (functions, objective, constraint sides) are code by design. They are
//   written as code only after parseProject and buildProblem have accepted the project.
// - A constraint that was off in the app is not given to ypea. Its text is written as a comment.
// - The generated code itself calls only print, len, range, abs and float, which no data
//   table, column, variable or function of a project can be named after. Its own names move
//   out of the way of the project's names (`free` below).

import { cecName, cecTitle } from "../engine/cec.ts";
import { type ConstructionOptions, heuristicData, resolveHeuristic } from "../engine/construction.ts";
import { METHODS, oldSettings, renameSettings, resolveSettings, searchSpace, type Method, type SettingValue, type SolverValue } from "../engine/methods/index.ts";
import { isSolverValue } from "../engine/methods/sequence.ts";
import { buildProblem, detailsHasPair, objectiveName, objectivesOf, parseProject, penaltyOf, type Project } from "../engine/project.ts";
import { deriveSeed } from "../engine/rng.ts";
import { type FrontResult, type RunResult, sampleScales, type SingleResult } from "../engine/run.ts";
import { SPREAD_NOISE } from "./data.ts";
import { OPS_PY } from "./ops_py.ts";

/** What the exporter reads from a result of `runProject`. A stored result has all of it. */
export type ExportedRun = Pick<SingleResult | FrontResult, "method" | "settings" | "seed" | "scales" | "versions" | "evaluations"> & {
  best?: { objective?: number | null };
  /** A run with several objectives: its front. */
  front?: { objectives?: unknown[] };
  baseline?: { objective?: number | null };
  reference?: { objective?: number | null };
};

const WIDTH = 100;

const fail = (message: string): never => {
  throw new Error(`Python export: ${message}`);
};

const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** A finite number as a Python literal. JavaScript prints the shortest text that reads back to the same float, and so does Python. */
function num(x: unknown): string {
  if (!isNumber(x)) return fail(`expected a number, got ${typeof x}`);
  return Object.is(x, -0) ? "-0.0" : String(x);
}

function ident(x: unknown): string {
  if (typeof x !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(x)) return fail("expected a name made of letters, digits and underscores");
  return x;
}

/** Half of a surrogate pair on its own cannot be written to a file or printed. */
const wellFormed = (text: string) => text.replace(/\p{Cs}/gu, "\uFFFD");

/** Any text as a Python string literal. A JSON string is one: its escapes mean the same in Python. */
function str(x: unknown): string {
  if (typeof x !== "string") return fail("expected text");
  // escaped too: characters that some programs take for a line end
  return JSON.stringify(wellFormed(x)).replace(/[\u007f-\u009f\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

/** Any text as it may appear inside a comment: one line, with nothing that ends a line. */
export function comment(x: unknown): string {
  if (typeof x !== "string") return fail("expected text");
  return wellFormed(x).replace(/[\u0000- \u007f-\u009f\u2028\u2029]+/g, " ").trim();
}

/** A setting value as a Python literal. */
export function pythonLiteral(value: SettingValue): string {
  if (value === null) return "None";
  if (typeof value === "object") return fail("a solver inside a setting is written as a call of its class");
  if (typeof value === "boolean") return value ? "True" : "False";
  return typeof value === "string" ? str(value) : num(value);
}

/** A unit or note as a comment at the end of a line of code. */
const note = (text: string | undefined) => (text !== undefined && comment(text) ? `  # ${comment(text)}` : "");

/** Text as comment lines, wrapped at the width of the file. */
function commentLines(text: string): string[] {
  const lines: string[] = [];
  let line = "#";
  for (const word of comment(text).split(" ")) {
    if (line.length + 1 + word.length > WIDTH && line !== "#") {
      lines.push(line);
      line = "#";
    }
    line += " " + word;
  }
  return line === "#" ? lines : [...lines, line];
}

/** Items separated by commas, in as few lines as fit the width. */
function wrap(items: string[], indent: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const item of items) {
    if (line && indent.length + line.length + 1 + item.length + 1 > WIDTH) {
      lines.push(indent + line);
      line = "";
    }
    line += (line ? " " : "") + item + ",";
  }
  return line ? [...lines, indent + line] : lines;
}

/** A flat list of numbers as a Python list, nested once for each axis when `shape` has two or more (NumPy's order). */
function list(values: number[], shape: number[] = []): string {
  if (shape.length < 2) return `[${values.map(num).join(", ")}]`;
  const step = values.length / shape[0];
  return `[${Array.from({ length: shape[0] }, (_, r) => list(values.slice(r * step, (r + 1) * step), shape.slice(1))).join(", ")}]`;
}

const tuple = (shape: number[]) => `(${shape.map(num).join(", ")}${shape.length === 1 ? "," : ""})`;

/** A data column or matrix as a NumPy float array. A tensor gives its shape, and its values in NumPy's order are reshaped to it. */
function dataLines(name: string, values: number[] | number[][], unit: string | undefined, shape?: number[]): string[] {
  const head = `${ident(name)} = np.array([`, tail = `], dtype=float)${shape ? `.reshape(${shape.map(num).join(", ")})` : ""}${note(unit)}`;
  if (!Array.isArray(values[0])) {
    const one = head + (values as number[]).map(num).join(", ") + tail;
    return one.length <= WIDTH ? [one] : [head, ...wrap((values as number[]).map(num), "    "), tail];
  }
  const rows = (values as number[][]).flatMap((row) => {
    const one = `    ${list(row)},`;
    return one.length <= WIDTH ? [one] : ["    [", ...wrap(row.map(num), "        "), "    ],"];
  });
  return [head, ...rows, tail];
}

/** A variable of the project as a call of its ypea type. */
function variableCall(v: Project["variables"][number]): string {
  const name = str(ident(v.name));
  const bound = (b: number | number[], shape: number[]) => (Array.isArray(b) ? list(b, shape) : num(b));
  switch (v.type) {
    case "real":
    case "integer":
      return `ypea.${v.type === "real" ? "Real" : "Integer"}(${name}, ${v.shape.length ? `shape=${tuple(v.shape)}, ` : ""}lb=${bound(v.lb, v.shape)}, ub=${bound(v.ub, v.shape)})`;
    case "binary":
      return `ypea.Binary(${name}${v.shape.length ? `, shape=${tuple(v.shape)}` : ""})`;
    case "permutation":
      return `ypea.Permutation(${name}, n=${num(v.n)})`;
    case "selection":
    case "binary_selection":
    case "partition":
    case "binary_partition": {
      const cls = { selection: "Selection", binary_selection: "BinarySelection", partition: "Partition", binary_partition: "BinaryPartition" }[v.type];
      return `ypea.${cls}(${name}, n=${num(v.n)}, k=${num(v.k)})`;
    }
    case "fixed_sum":
    case "fixed_row_sum":
    case "fixed_column_sum": {
      const axis = { fixed_sum: "None", fixed_row_sum: "1", fixed_column_sum: "0" }[v.type];
      return `ypea.FixedSum(${name}, shape=${tuple(v.shape)}, target=${Array.isArray(v.target) ? list(v.target) : num(v.target)}, axis=${axis})`;
    }
    default:
      return fail("unknown variable type");
  }
}

/** A code field with the line ends of this file. Python reads all three kinds of line end alike, and so does the app. */
function code(text: string, where: string): string {
  if (text.includes("\0")) fail(`${where} contains a character that Python cannot read`);
  return wellFormed(text).replace(/\r\n?/g, "\n");
}

/**
 * One expression of the user as lines of code, between `before` and `after`. An expression
 * that has a comment or more than one line goes between parentheses on lines of its own, so
 * that nothing of this file shares a line with it.
 */
function expression(source: string, where: string, indent: string, before: string, after: string): string[] {
  const text = code(source, where).trim();
  if (!/[\n#]/.test(text)) return [`${indent}${before}${text}${after}`];
  return [`${indent}${before}(`, ...text.split("\n").map((line) => `${indent}    ${line}`.trimEnd()), `${indent})${after}`];
}

/**
 * The solver of a run or of an experiment: its ypea class, and the lines of its settings (checked like a run).
 * A solver that starts from the baseline gets x0, the script's name of the baseline, given to `lines`.
 * For a ypea release before 1.0.0 (`ypeaVersion`), the settings that 1.0.0 renamed keep their old names.
 */
interface Solver {
  method: Method;
  lines: (indent: string, baseline: string, inverse: string) => string[];
  x0: boolean;
  inverse: boolean;
}

function solverOf(project: Project, methodId: string, given: Record<string, unknown>, ypeaVersion?: unknown): Solver {
  const method = Object.hasOwn(METHODS, methodId) ? METHODS[methodId] : fail("the result names an unknown solver");
  // Checked like a run, then only the settings the result holds are written. A result stored by
  // an earlier version lacks the settings that were added since, and the ypea release it names
  // does not know them.
  const resolved = resolveSettings(method, given as Parameters<typeof resolveSettings>[1]);
  // Two settings that ypea takes as one pair are written as that pair, when the result holds either.
  const pairs = Object.entries(method.pairs ?? {}), objects = Object.entries(method.objects ?? {});
  const paired = [...pairs.flatMap(([, keys]) => keys), ...objects.flatMap(([, [, args]]) => Object.values(args))];
  // `given` may still have old names, which resolveSettings reads as the new ones
  const named = renameSettings(methodId, given as Parameters<typeof resolveSettings>[1]);
  let settings = Object.fromEntries(Object.entries(resolved).filter(([key]) => Object.hasOwn(named, key) && !paired.includes(key) && key !== "x0" && key !== "stages"));
  if (typeof ypeaVersion === "string" && Number(ypeaVersion.split(".")[0]) < 1) settings = oldSettings(methodId, settings);
  const x0 = resolved.x0 === "baseline";
  // another solver inside a setting: a memetic local search, or a stage of a Sequence, as one call of its class
  const inner = (value: SolverValue) => ({ value, solver: solverOf(project, value.method, value.settings, ypeaVersion) });
  const local = isSolverValue(resolved.local_search) ? inner(resolved.local_search) : undefined;
  const stages = Array.isArray(resolved.stages) ? resolved.stages.map(inner) : [];
  const call = ({ value, solver }: ReturnType<typeof inner>, inverse: string) => {
    const args = [...solver.lines("", "", inverse).map((line) => line.replace(/,$/, "")), ...(value.max_iter !== undefined ? [`max_iter=${num(value.max_iter)}`] : [])];
    return `ypea.${ident(solver.method.ypea)}(${args.join(", ")})`;
  };
  const lines = (indent: string, baseline: string, inverse: string) => [
    ...(stages.length ? [
      `${indent}stages=[`, ...stages.map((stage) => `${indent}    ${call(stage, inverse)},`), `${indent}],`,
      ...(stages.every(({ value }) => value.share !== undefined) ? [`${indent}shares=[${stages.map(({ value }) => num(value.share)).join(", ")}],`] : []),
    ] : []),
    // NSGA-III's two layers of reference points are one argument in ypea, divisions=(boundary, inside)
    ...Object.entries(settings).filter(([key]) => key !== "divisions_inside").map(([key, value]) => (key === "heuristic" && value !== null ? heuristicLine(project, resolved, indent, inverse)
      : key === "divisions" && isNumber(resolved.divisions_inside) ? `${indent}divisions=(${pythonLiteral(value)}, ${pythonLiteral(resolved.divisions_inside)}),`
      : key === "local_search" && local ? `${indent}local_search=${call(local, inverse)},` : `${indent}${ident(key)}=${pythonLiteral(value)},`)),
    ...(x0 ? [`${indent}x0=${baseline},  # starts from the baseline, which ypea encodes into codes as the app does`] : []),
    ...pairs.filter(([, keys]) => keys.some((key) => Object.hasOwn(given, key)))
      .map(([argument, keys]) => `${indent}${ident(argument)}=(${keys.map((key) => pythonLiteral(resolved[key])).join(", ")}),`),
    // an operator object, written with every one of its settings, on the codes only: ypea refuses one with space
    // "native", and with "auto" it would choose the codes, so it is left out where the run worked on the values
    ...objects.filter(() => searchSpace(method, resolved, project.variables.map((v) => v.type)) !== "native").map(([argument, [cls, args]]) =>
      `${indent}${ident(argument)}=ypea.${cls.split(".").map(ident).join(".")}(${Object.entries(args).map(([arg, key]) => `${ident(arg)}=${pythonLiteral(resolved[key])}`).join(", ")}),`),
  ];
  const inverse: boolean = (typeof resolved.heuristic === "string" && resolved.heuristic.startsWith("1 /")) || [local, ...stages].some((s) => s?.solver.inverse);
  return { method, lines, x0, inverse };
}

/**
 * The setting "heuristic" as ypea takes it: a dict of the variable it goes to and the data, as
 * it is or as 1 / it. The text was checked by resolveSettings, so its name is a data name.
 */
function heuristicLine(project: Project, settings: Record<string, unknown>, indent: string, inverse: string): string {
  const { variables } = buildProblem(project);
  const { variable, source } = resolveHeuristic(settings.heuristic, project.data, variables, settings as unknown as ConstructionOptions)!;
  const name = ident(variables[variable].spec.name);
  const data = heuristicData(source)!;
  return `${indent}heuristic={"${name}": ${data === source ? data : `${inverse}(${data})`}},`;
}

/** A value of a solution as a Python literal: a number, or a list of them, nested as the value is. */
function pythonValue(value: unknown): string {
  return Array.isArray(value) ? `[${value.map(pythonValue).join(", ")}]` : num(value);
}

/** One entry of a dict or a list, `head` then the value, on one line when it fits the width and wrapped otherwise. */
function valueLines(head: string, value: unknown, indent: string): string[] {
  const one = `${indent}${head}${pythonValue(value)},`;
  if (!Array.isArray(value) || one.length <= WIDTH) return [one];
  const inner = indent + "    ";
  const body = value.some(Array.isArray) ? value.flatMap((v) => valueLines("", v, inner)) : wrap(value.map(num), inner);
  return [`${indent}${head}[`, ...body, `${indent}],`];
}

/** The checks of a version text, the ypea release it names, and whether that release scales constraints itself. */
function versionsOf(versions: { app?: unknown; ypeaTested?: unknown } | undefined) {
  const version = (v: unknown) => (typeof v === "string" && /^[0-9A-Za-z][0-9A-Za-z.+-]{0,40}$/.test(v) ? v : fail("the result has no valid version"));
  const appVersion = version(versions?.app), ypeaVersion = version(versions?.ypeaTested);
  // ypea scales the constraints itself from 0.7.0 on. The app has scaled them already, so the
  // script turns that off. An earlier release does not know the argument.
  const [major, minor] = ypeaVersion.split(".").map(Number);
  // the Python version that the release needs: 3.10 from ypea 1.1.0 on, 3.12 before
  const python = major > 1 || (major === 1 && minor >= 1) ? "3.10" : "3.12";
  return { appVersion, ypeaVersion, ypeaScales: major > 0 || minor >= 7, python };
}

const whole = (x: unknown, high: number) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= high;

/**
 * The text of one self-contained Python script that repeats the run `result` of `project`
 * with ypea. `project` is the definition the result was produced from (its snapshot). The
 * solver, its settings, the budget, the seed and the constraint scales come from the result,
 * so the `run` of the project is not read.
 *
 * Throws when the project or the result is not valid, with a message for the user.
 */
export function exportPython(project: Project, result: ExportedRun): string {
  return writeScript(project, { result });
}

/** What the script of an experiment repeats: every solver as it ran, the runs of each, and one budget. */
export interface ExperimentSpec {
  /** Each solver: its name, algorithm, the settings it ran with, and its base seed. */
  solvers: { name: string; method: string; settings: Record<string, unknown>; seed: number }[];
  runs: number;
  budget: number;
  versions: { app: string; ypeaTested: string };
  /** The number of the experiment in its project, for the names of the saved charts. */
  number?: number;
}

/**
 * The text of one Python script that repeats an experiment with ypea: every solver, each run
 * `runs` times with the seed of run k derived from its base seed and k, as the app runs them.
 * It prints the final value of every run and the statistics of the app's table, and, when
 * matplotlib is installed, saves the four charts of the experiment as PNG files. `project` is
 * the definition every run used. The scales of the constraints are those the app takes for each
 * run from its seeds, computed here again.
 */
export function exportExperimentPython(project: Project, experiment: ExperimentSpec): string {
  return writeScript(project, { experiment });
}

function writeScript(project: Project, mode: { result: ExportedRun; experiment?: undefined } | { result?: undefined; experiment: ExperimentSpec }): string {
  // the checks that make the names safe to write as identifiers and the code fields safe to write as code
  parseProject(project);
  const problem = buildProblem(project);
  const { result, experiment } = mode;
  const objectives = objectivesOf(project), many = objectives.length > 1;

  const all = project.constraints ?? [];
  const off = all.filter((c) => c.enabled === false);
  const onScales = (scales: (number | null)[]) => scales.filter((_, i) => all[i].enabled !== false);
  let constraints: (Project["constraints"] & {})[number] extends infer C ? (C & { scale: number })[] : never;
  let budget: number, versions: { app?: unknown; ypeaTested?: unknown } | undefined;
  let method = METHODS.random, settingLines: (indent: string, baseline: string, inverse: string) => string[] = () => [];
  // whether a solver's heuristic is 1 / a data item, which the script computes with a function of its own
  let inverse = false;
  // whether a solver starts from the baseline, which the script then writes out as ypea's x0
  let startsFromBaseline = false;
  if (result) {
    let x0: boolean;
    ({ method, lines: settingLines, x0, inverse } = solverOf(project, result.method, result.settings, result.versions?.ypeaTested));
    startsFromBaseline = x0;
    const scales = result.scales;
    // a constraint that was off has null in the place of its scale
    if (!Array.isArray(scales) || scales.length !== all.length || !all.every((c, i) => (c.enabled === false ? scales[i] === null : isNumber(scales[i]) && scales[i]! > 0))) {
      fail("the result must hold one positive scale for every constraint that was on, and none for a constraint that was off");
    }
    // what ypea evaluates: the constraints that were on, each with its scale
    constraints = all.flatMap((c, i) => (c.enabled === false ? [] : [{ ...c, scale: scales[i]! }]));
    budget = result.evaluations?.budget;
    if (!whole(result.seed?.base, 0xffffffff) || !whole(result.seed?.runIndex, 0xffffffff)) fail("the result has no valid seed");
    versions = result.versions;
  } else {
    // each run has scales of its own, so they are listed by base seed and run below
    constraints = all.flatMap((c) => (c.enabled === false ? [] : [{ ...c, scale: 1 }]));
    budget = experiment.budget;
    versions = experiment.versions;
    if (!whole(experiment.runs, 1000) || experiment.runs < 1) fail("the experiment has no valid number of runs");
    if (!Array.isArray(experiment.solvers) || experiment.solvers.length === 0) fail("the experiment has no solver");
    for (const s of experiment.solvers) {
      const solver = solverOf(project, s.method, s.settings);
      startsFromBaseline = solver.x0 || startsFromBaseline;
      inverse = solver.inverse || inverse;
      if (!whole(s.seed, 0xffffffff)) fail("the experiment has no valid seed");
    }
  }
  if (!whole(budget, Number.MAX_SAFE_INTEGER) || budget < 1) fail("the result has no valid budget");
  const { appVersion, ypeaVersion, ypeaScales, python } = versionsOf(versions);
  // the rule "penalty" of the project, ypea's Problem(constraints="penalty", penalty=...), written only when it is set
  const penalty = penaltyOf(project);
  const ruleLines = (indent: string) => (penalty === null ? [] : [`${indent}constraints="penalty",  # compared by f + penalty * violation, then the violation`, `${indent}penalty=${num(penalty)},`]);

  const tables = project.data ?? [];
  const functions = code(project.functions ?? "", "the functions").replace(/^\n+/, "").trimEnd();
  const variables = project.variables.map((v) => ident(v.name));

  // The script's own names at the top level. One that a project already uses gets underscores added.
  const taken = new Set<string>([
    ...tables.flatMap((t) => [t.name, ...(t.kind === "columns" ? t.columns.map((c) => c.name) : [])]),
    ...variables,
    ...Array.from(functions.matchAll(/^def[ \t]+([A-Za-z_][A-Za-z0-9_]*)/gm), (m) => m[1]),
  ]);
  const free = (name: string) => {
    while (taken.has(name)) name += "_";
    return name;
  };
  const N = {
    json: free("json"), os: free("os"), sys: free("sys"), makeOps: free("make_ops"), objective: free("objective"),
    sides: free("constraint_sides"), gap: free("gap"), breach: free("breach"), evaluate: free("evaluate"), constraints: free("CONSTRAINTS"), main: free("main"),
    math: free("math"), evaluateWith: free("evaluate_with"), scales: free("SCALES"), solvers: free("SOLVERS"), runs: free("RUNS"), quantile: free("quantile"),
    feasible: free("is_feasible"), describe: free("describe"), charts: free("save_charts"), baseline: free("BASELINE"),
    inverse: free("inverse"), cec: free("CEC_FUNCTION"),
  };
  const importLine = (module: string, name: string) => (name === module ? `import ${module}` : `import ${module} as ${name}`);

  const out: string[] = [];
  const add = (...lines: string[]) => void out.push(...lines);
  const section = (title: string) => add("", "", `# ${title}`, "");

  // header
  // Python reads a comment in the first two lines as the encoding of the file when it looks
  // like "coding: name", so no text of the project may stand there. These two lines are fixed.
  add(
    `# Exported from YPEA Studio ${appVersion}. Tested with ypea ${ypeaVersion}, which needs Python ${python} or newer.`,
    `# Install it with: pip install ypea==${ypeaVersion}`,
    "#",
  );
  const before = out.length;
  if (comment(project.name)) add(...commentLines(project.name));
  if (project.description !== undefined && comment(project.description)) add(...commentLines(project.description));
  if (out.length > before) add("#");
  if (experiment && many) {
    add(
      "# Running this file repeats an experiment of the app: every solver below, each run the same number",
      "# of times with the same budget, run k of a solver with the seed derived from its base seed and k.",
      "# It prints the quality indicators of the final front of every run and the statistics that the app",
      "# shows for each indicator. The charts are drawn in the app.",
      "# How closely the Python runs follow the app:",
      "# - With NSGA-II, NSGA-III, SPEA2 and MOEA/D the same solutions enter and leave the front at the",
      "#   same evaluations, and their values agree to the last digits, not exactly, because SBX and",
      "#   polynomial mutation raise numbers to the powers eta + 1 and 1 / (eta + 1). With both eta at",
      "#   0 the runs are the same, number for number.",
      "# - With MOPSO the same holds, because its mutation probability is the power",
      "#   (1 - t) ** (5 / mutation_decay). With mutation_decay 0 or 5 the runs are the same.",
      "# - Functions such as exp, log, sin, cos and tan, a power other than 2, and the square of a single",
      "#   number can differ in the last digit between the two languages. A run that uses them can",
      "#   then take a slightly different path. Write x * x for a square that must be exact.",
    );
  } else if (experiment) {
    add(
      "# Running this file repeats an experiment of the app: every solver below, each run the same number",
      "# of times with the same budget, run k of a solver with the seed derived from its base seed and k.",
      "# It prints the final value of every run and the statistics that the app shows. When matplotlib is",
      "# installed (pip install matplotlib), it also saves the charts of the experiment as PNG files next to",
      "# this file. Without matplotlib it only prints.",
      "# How closely the Python runs follow the app:",
      "# - With CMA-ES (ypea.CMAES) the runs agree within a small tolerance, which grows with the",
      "#   length of a run: about 1e-11 of the best value after 1000 evaluations.",
      "# - With IPOP-CMA-ES (ypea.IPOPCMAES) the same holds, since each of its runs is CMA-ES. Its",
      "#   restarts came at the same evaluations as in the app in all 40 measured runs.",
      "# - With FA (ypea.FA) the runs agree to the last digits, not exactly: about 3e-14 of the best",
      "#   value after 3000 evaluations, because its attraction uses exp.",
      "# - With Ant System, ACS and MMAS (ypea.AntSystem, ypea.AntColonySystem and",
      "#   ypea.MaxMinAntSystem) the runs can drift in a late digit, because they raise numbers to",
      "#   powers such as beta = 5.",
      "# - With every other solver the runs are the same, number for number.",
      "# - Functions such as exp, log, sin, cos and tan, a power other than 2, and the square of a single",
      "#   number can differ in the last digit between the two languages. A run that uses them can",
      "#   then take a slightly different path. Write x * x for a square that must be exact.",
    );
  } else add(
    "# Running this file repeats the run of the app with the same solver, settings, budget and seed.",
    "# How closely the Python run follows the app:",
    "# - With CMA-ES (ypea.CMAES) the two runs agree within a small tolerance, which grows with the",
    "#   length of the run: about 1e-11 of the best value after 1000 evaluations.",
    "# - With IPOP-CMA-ES (ypea.IPOPCMAES) the same holds, since each of its runs is CMA-ES. Its",
    "#   restarts came at the same evaluations as in the app in all 40 measured runs.",
    "# - With FA (ypea.FA) the two runs agree to the last digits, not exactly: about 3e-14 of the",
    "#   best value after 3000 evaluations, because its attraction uses exp.",
    "# - With Ant System, ACS and MMAS (ypea.AntSystem, ypea.AntColonySystem and",
    "#   ypea.MaxMinAntSystem) the two runs can drift in a late digit, because they raise numbers to",
    "#   powers such as beta = 5.",
    "# - With NSGA-II, NSGA-III, SPEA2 and MOEA/D (ypea.NSGAII, ypea.NSGAIII, ypea.SPEA2 and",
    "#   ypea.MOEAD) the same solutions enter and leave the front at the same evaluations, and their",
    "#   values agree to the last digits, not exactly, because SBX and polynomial mutation raise",
    "#   numbers to the powers eta + 1 and 1 / (eta + 1). With both eta at 0 the two runs are the",
    "#   same, number for number.",
    "# - With MOPSO (ypea.MOPSO) the same holds, because its mutation probability is the power",
    "#   (1 - t) ** (5 / mutation_decay). With mutation_decay 0 or 5 the two runs are the same.",
    "# - With every other solver the two runs are the same, number for number.",
    "# - Functions such as exp, log, sin, cos and tan, a power other than 2, and the square of a single",
    "#   number can differ in the last digit between the two languages. A run that uses them can",
    "#   then take a slightly different path. Write x * x for a square that must be exact.",
    "#",
    `# The solver of this run is ypea.${ident(method.ypea)}.`,
  );
  // a CEC objective (engine/cec.ts): ypea's function in Python, Studio's port in the app, measured in engine/cec.test.ts
  const builtin = objectives[0].builtin;
  if (builtin) {
    const at = out.indexOf("#   then take a slightly different path. Write x * x for a square that must be exact.") + 1;
    out.splice(at, 0,
      `# - The objective is ${cecName(builtin.suite, builtin.function)}, which ypea computes with NumPy and the app with its own port of`,
      "#   the same code. The two values of a solution agree to the last digits, not exactly: within",
      "#   about 2e-15 of the size of the function's values, and 2e-14 at most (for the functions that",
      "#   raise to high powers or take the sine of large numbers), because ypea's rotation is a matrix",
      "#   product in BLAS. A run can then take a slightly different path.",
    );
  }
  if (result && isNumber(result.best?.objective) && whole(result.evaluations.used, Number.MAX_SAFE_INTEGER)) {
    add(`# In the app it gave the objective value ${num(result.best.objective)} after ${num(result.evaluations.used)} evaluations.`);
  }
  if (result && Array.isArray(result.front?.objectives) && whole(result.evaluations.used, Number.MAX_SAFE_INTEGER)) {
    add(`# In the app it found a front of ${num(result.front.objectives.length)} solutions after ${num(result.evaluations.used)} evaluations.`);
  }
  if (experiment) add("", importLine("json", N.json), importLine("math", N.math), importLine("os", N.os), importLine("sys", N.sys), "", "import numpy as np", "import ypea");
  else add("", importLine("json", N.json), importLine("os", N.os), importLine("sys", N.sys), "", "import numpy as np", "import ypea");

  // ops, at the end of the file before the guard of main (S6.3): the problem is what a reader looks for first. The functions of the
  // project only call ops when they run, so ops is made at the top level, also when the file is imported.
  const ops = [
    "", "",
    "# The ops functions of the app. Each one is the NumPy function of the same name. They are made",
    "# inside a function and live only in ops, so that sum, min, max, abs, len and range keep their",
    "# Python meaning in the rest of this file.",
    `def ${N.makeOps}():`,
    // the module's text, indented, with one empty line where a module has two. The script does not name the files of Studio's repository.
    ...OPS_PY.replace(" (spec/language.md)", "").trimEnd().replace(/\n{3,}/g, "\n\n").split("\n").map((line) => (line ? `    ${line}` : "")),
    "",
    // made after the data, whose names may hide a built-in such as locals: the built-in is taken from builtins
    "    import builtins",
    "    import types",
    "",
    "    return types.SimpleNamespace(**builtins.locals())",
    "", "",
    `ops = ${N.makeOps}()`,
  ];

  if (tables.length) {
    section("The data");
    tables.forEach((t, i) => {
      if (i) add("");
      if (t.kind === "number") {
        // a NumPy number, as data is in the app: division by zero gives infinity, not an error
        add(`# Number ${comment(t.name)}`, `${ident(t.name)} = np.float64(${num(t.value)})${note(t.unit)}`);
        return;
      }
      add(`# ${t.kind === "vector" ? "Vector" : t.kind === "tensor" ? `Tensor of ${t.shape.map(num).join(" by ")} values` : "Table"} ${comment(t.name)}`);
      if (t.kind === "columns") for (const c of t.columns) add(...dataLines(c.name, c.values, c.unit));
      else if (t.kind === "tensor") add(...dataLines(t.name, t.values, t.unit, t.shape));
      else add(...dataLines(t.name, t.values, t.unit));
    });
  }

  if (inverse) {
    add(
      "",
      "",
      `def ${N.inverse}(values):`,
      `    """1 / values for the heuristic of the solver, where 1 / 0 is infinity, as in the app."""`,
      `    with np.errstate(divide="ignore"):`,
      `        return 1 / values`,
    );
  }

  if (functions) {
    section("The functions, as they are written in the app");
    add(...functions.split("\n"));
  }

  section("The problem");
  const bind = variables.map((name) => `    ${name} = sol.${name}`);
  const senseOf = (o: { sense: string }) => (o.sense === "max" ? "max" : "min");
  const sense = senseOf(objectives[0]);
  if (many) {
    add(
      `def ${N.objective}(sol):`,
      "    # The values of the objectives, in this order, as a list (a tuple would mean values and constraints):",
      ...objectives.map((o, i) => `    # ${comment(objectiveName(o, i))}, to ${senseOf(o) === "max" ? "maximize" : "minimize"}${comment(o.unit ?? "") ? `, in ${comment(o.unit!)}` : ""}`),
      ...bind,
      "    return [",
      ...objectives.flatMap((o, i) => expression(o.source, `the objective "${objectiveName(o, i)}"`, "        ", "", ",")),
      "    ]",
    );
  } else {
    if (builtin) add(
      `# ${cecName(builtin.suite, builtin.function)}, ${cecTitle(builtin.suite, builtin.function)}: ypea's port of the official C code, with the official data.`,
      `${N.cec} = ypea.benchmarks.${builtin.suite}_function(${num(builtin.function)}, ${num(problem.variables[0].shape[0])})`,
      "", "",
    );
    add(
      `def ${N.objective}(sol):`,
      `    # The value to ${sense === "max" ? "maximize" : "minimize"}${comment(objectives[0].unit ?? "") ? `, in ${comment(objectives[0].unit!)}` : ""}.`,
      ...bind,
      ...(builtin ? [`    return float(${N.cec}(${variables[0]}))`] : expression(objectives[0].source, "the objective", "    ", "return ", "")),
    );
  }
  if (many && (result || experiment)) {
    // what the app measures the front against: the true front and the hypervolume's reference point, when the project has them
    const front = project.reference?.front, ref = project.ref_point;
    add(
      "", "",
      "# The names of the objectives and their senses, as the front is printed and measured.",
      `NAMES = [${objectives.map((o, i) => str(objectiveName(o, i))).join(", ")}]`,
      `SIGNS = np.array([${objectives.map((o) => (senseOf(o) === "max" ? "-1.0" : "1.0")).join(", ")}])  # 1 to minimize, -1 to maximize`,
    );
    if (front) add("", "", "# A sample of the true Pareto front, one row of objective values per point.", "TRUE_FRONT = np.array([", ...front.map((r) => `    [${r.map(num).join(", ")}],`), "])");
    if (ref) add("", "", "# The reference point of the hypervolume, one value per objective.", `REF_POINT = np.array([${ref.map(num).join(", ")}])`);
  }

  if (constraints.length) {
    const opOf = (c: { op: string }) => str(["<=", ">=", "=="].find((op) => op === c.op) ?? fail("unknown operator"));
    if (experiment) add(
      "", "",
      "# Every constraint: its name, its unit, its operator, and the tolerance and the relative tolerance",
      "# of an == constraint. Each run has its own scales, listed in SCALES under the main function.",
      `${N.constraints} = [`,
      ...constraints.map((c) => `    (${str(c.name)}, ${str(c.unit ?? "")}, ${opOf(c)}, ${num(c.tolerance ?? 0)}, ${num(c.relative_tolerance ?? 0)}),`),
      "]",
    );
    else add(
      "", "",
      "# Every constraint: its name, its unit, its operator, the tolerance and the relative tolerance of",
      "# an == constraint, and its scale. The app fixed the scales for this run. They only weigh the",
      "# constraints against each other while the solver compares candidates that break them.",
      `${N.constraints} = [`,
      ...constraints.map((c) => `    (${str(c.name)}, ${str(c.unit ?? "")}, ${opOf(c)}, ${num(c.tolerance ?? 0)}, ${num(c.relative_tolerance ?? 0)}, ${num(c.scale)}),`),
      "]",
    );
    add(
      "", "",
      `def ${N.sides}(sol):`,
      "    # The left side and the right side of every constraint, in the constraint's own unit.",
      ...bind,
      "    return [",
    );
    for (const c of constraints) {
      const unit = comment(c.unit ?? "");
      const allowed = [c.tolerance ? num(c.tolerance) : "", c.relative_tolerance ? `${num(c.relative_tolerance)} times the size of the right side` : ""].filter(Boolean);
      const within = c.op === "==" && allowed.length ? `, within ${allowed.join(" plus ")}` : "";
      add(`        # ${comment(c.name)}: left ${c.op} right${within}${unit ? `, in ${unit}` : ""}`);
      const left = expression(c.left, `the left side of "${c.name}"`, "            ", "", ",");
      const right = expression(c.right, `the right side of "${c.name}"`, "            ", "", ",");
      if (left.length === 1 && right.length === 1) add(`        (${left[0].trim()} ${right[0].trim().slice(0, -1)}),`);
      else add("        (", ...left, ...right, "        ),");
    }
    add(
      "    ]",
      "", "",
      `def ${N.gap}(op, left, right, tolerance, relative_tolerance):`,
      "    # How far a constraint is from holding, in its own unit. It holds when this is 0 or less.",
      `    if op == "<=":`,
      "        return left - right",
      `    if op == ">=":`,
      "        return right - left",
      "    # ==: the two sides may differ by a fixed amount plus a fraction of the size of the right side",
      "    return abs(left - right) - (tolerance + relative_tolerance * abs(right))",
      "", "",
      `def ${N.breach}(op, left, right, unit):`,
      "    # How a broken constraint is described: the difference between its two sides in its own unit,",
      "    # and as a percentage of the limit (the right side) unless the limit is 0.",
      "    d = abs(left - right)",
      `    if not d < float("inf"):`,
      `        return "a side is not a number"`,
      `    text = ("over by " if op == "<=" else "short by " if op == ">=" else "apart by ") + f"{d:.6g}"`,
      "    if unit:",
      `        text = text + " " + unit`,
      `    percent = d / abs(right) * 100 if right != 0 else float("inf")`,
      `    if percent < float("inf"):`,
      `        text = text + f" ({percent:.3g}% of the limit)"`,
      "    return text",
    );
    if (experiment) add(
      "", "",
      `def ${N.feasible}(sol):`,
      "    # True when every constraint holds for a solution, in its own unit, as the app judges it.",
      `    sides = ${N.sides}(sol)`,
      `    for i in range(len(${N.constraints})):`,
      `        name, unit, op, tolerance, relative_tolerance = ${N.constraints}[i]`,
      `        if not ${N.gap}(op, float(sides[i][0]), float(sides[i][1]), tolerance, relative_tolerance) <= 0:`,
      "            return False",
      "    return True",
      "", "",
      `def ${N.evaluateWith}(scales):`,
      "    # What ypea calls for every candidate of one run, with the scales of that run. It returns the",
      "    # objective value and one number g for every constraint: the gap divided by the scale.",
      `    def ${N.evaluate}(sol):`,
      `        sides = ${N.sides}(sol)`,
      "        g = []",
      `        for i in range(len(${N.constraints})):`,
      `            name, unit, op, tolerance, relative_tolerance = ${N.constraints}[i]`,
      "            left, right = float(sides[i][0]), float(sides[i][1])",
      `            g.append(${N.gap}(op, left, right, tolerance, relative_tolerance) / scales[i])`,
      `        return ${N.objective}(sol), g`,
      "",
      `    return ${N.evaluate}`,
    );
    else add(
      "", "",
      `def ${N.evaluate}(sol):`,
      "    # What ypea calls for every candidate. It returns the objective value and one number g for",
      "    # every constraint: the gap divided by the scale. A constraint holds when its g is 0 or less.",
      `    sides = ${N.sides}(sol)`,
      "    g = []",
      `    for i in range(len(${N.constraints})):`,
      `        name, unit, op, tolerance, relative_tolerance, scale = ${N.constraints}[i]`,
      "        left, right = float(sides[i][0]), float(sides[i][1])",
      `        g.append(${N.gap}(op, left, right, tolerance, relative_tolerance) / scale)`,
      `    return ${N.objective}(sol), g`,
    );
  }
  if (off.length) {
    add("", "", "# Turned off in the app, so this run does not check them. The result says nothing about them.");
    for (const c of off) {
      const unit = comment(c.unit ?? "");
      add(`#   ${comment(`${c.name}: ${c.left} ${c.op} ${c.right}`)}${unit ? `, in ${unit}` : ""}`);
    }
  }

  if (startsFromBaseline) {
    const baseline = project.baseline ?? fail("a solver starts from the baseline, and the project has none");
    section("The starting solution");
    add(
      ...commentLines(`The baseline of the project${comment(baseline.label) ? `, ${baseline.label}` : ""}, as decoded values. The solver starts from it (ypea's x0): ypea encodes it into codes in [0, 1], as the app does, and makes it the first member of the first population.`),
      `${N.baseline} = {`,
      ...project.variables.flatMap((v) => valueLines(`${str(ident(v.name))}: `, baseline.solution[v.name], "    ")),
      "}",
    );
  }

  section("The run");
  const objectiveUnit = comment(objectives[0].unit ?? "") ? `, ${str(objectives[0].unit)}` : "";
  if (experiment) {
    const { solvers, runs } = experiment;
    const sense0 = sense;
    const unitText = comment(objectives[0].unit ?? "") ? str(objectives[0].unit) : `""`;
    // the scales of every run, from the same sample of random candidates as in the app
    const keys = [...new Set(solvers.map((s) => s.seed))].flatMap((seed) => Array.from({ length: runs }, (_, k) => [seed, k]));
    const scaleLines = constraints.length
      ? [
        "",
        "# The scales of the constraints in each run, by base seed and run, as the app took them from a sample of random",
        "# candidates drawn from the seeds. They only weigh the constraints against each other during a search.",
        `${N.scales} = {`,
        ...keys.map(([seed, k]) => `    (${num(seed)}, ${num(k)}): [${onScales(sampleScales(problem, seed, k)).map(num).join(", ")}],`),
        "}",
      ]
      : [];
    add(
      `${N.runs} = ${num(runs)}  # runs of each solver`,
      "",
      "# Every solver: its name in the app, its base seed, and how to make it with its settings and the budget.",
      "# A new solver is made for each run.",
      `${N.solvers} = [`,
      ...solvers.flatMap((s) => {
        const { method: m, lines } = solverOf(project, s.method, s.settings, ypeaVersion);
        return [`    (${str(s.name)}, ${num(s.seed)}, lambda: ypea.${ident(m.ypea)}(`, ...lines("        ", N.baseline, N.inverse), `        max_nfe=${num(budget)},  # the budget, in evaluations`, "    )),"];
      }),
      "]",
      ...scaleLines,
      "", "",
      `def ${N.quantile}(values, p):`,
      "    # The quantile p of values sorted in ascending order, by linear interpolation (as numpy.percentile).",
      "    h = (len(values) - 1) * p",
      "    low = int(h)",
      "    part = h - low",
      "    if part == 0:",
      "        return values[low]",
      "    return values[low] + (values[low + 1] - values[low]) * part",
      "", "",
      `def ${N.describe}(finals, sense):`,
      "    # The numbers of the app's table, from the final values of the counted runs in the order of the runs.",
      "    values = finals[:]",
      "    values.sort()",
      "    n = len(values)",
      "    same = True",
      "    total = 0.0",
      "    for v in finals:",
      "        same = same and v == finals[0]",
      "        total = total + v",
      "    mean = finals[0] if same else total / n",
      "    sd = None",
      "    if n > 1:",
      "        squares = 0.0",
      "        for v in finals:",
      "            squares = squares + (v - mean) * (v - mean)",
      `        sd = ${N.math}.sqrt(squares / (n - 1))`,
      `        # a spread below ${num(SPREAD_NOISE)} of the size of the mean is rounding, and shown as 0`,
      `        if same or sd <= ${num(SPREAD_NOISE)} * abs(mean):`,
      "            sd = 0.0",
      "    return {",
      `        "best": values[0] if sense == "min" else values[n - 1],`,
      `        "median": ${N.quantile}(values, 0.5),`,
      `        "mean": mean,`,
      `        "standard_deviation": sd,`,
      `        "worst": values[n - 1] if sense == "min" else values[0],`,
      `        "first_quartile": ${N.quantile}(values, 0.25),`,
      `        "third_quartile": ${N.quantile}(values, 0.75),`,
      "    }",
      "", "",
      `def ${N.main}():`,
      "    # a name or a unit that the console cannot show must not stop the script",
      "    try:",
      `        ${N.sys}.stdout.reconfigure(errors="replace")`,
      "    except AttributeError:  # an output without this setting, as in a notebook",
      "        pass",
      `    if ypea.__version__ != ${str(ypeaVersion)}:`,
      `        print("Note: this script was tested with ypea ${ypeaVersion}, and ypea " + ypea.__version__,`,
      `              "is installed. The numbers can differ.", file=${N.sys}.stderr)`,
    );
    if (many) {
      const front = project.reference?.front, ref = project.ref_point, m = objectives.length;
      add(
        `    print("Experiment:", len(${N.solvers}), "solvers, each run", ${N.runs}, "times with", ${num(budget)}, "evaluations per run")`,
        "    summary = []",
        `    for name, base_seed, make_solver in ${N.solvers}:`,
        "        runs = []",
        `        for run_index in range(${N.runs}):`,
        "            problem = ypea.Problem(",
        "                [",
        ...project.variables.map((v) => `                    ${variableCall(v)},${note("unit" in v ? v.unit : undefined)}`),
        "                ],",
        `                ${constraints.length ? `${N.evaluateWith}(${N.scales}[(base_seed, run_index)])` : N.objective},`,
        `                sense=[${objectives.map((o) => str(senseOf(o))).join(", ")}],`,
        ...(constraints.length && ypeaScales ? ["                constraint_scaling=False,  # the scales are the app's, so ypea must not scale again"] : []),
        ...ruleLines("                "),
        "            )",
        "            seed = ypea.derive_seed(base_seed, run_index)",
        "            # as in the app, a candidate that divides by zero counts as the worst, without a warning",
        `            with np.errstate(all="ignore"):`,
        "                result = make_solver().solve(problem, seed=ypea.StudioRng(seed))",
        "            # the final front: only feasible solutions with finite values are measured, every objective minimized",
        "            F = SIGNS * result.front.obj_values",
        "            F = F[(result.front.violations <= 0) & np.all(np.isfinite(F), axis=1)]",
        `            runs.append({"run_index": run_index, "seed": seed, "evaluations": result.nfe, "feasible": len(F) > 0,`,
        `                         "front_size": len(result.front), "F": F})`,
        `        summary.append({"name": name, "runs": runs})`,
        "",
        "    # One basis for every run, so that the runs can be compared, as in the app.",
        ...(front ? [
          "    # The objectives are scaled by the range of the true front, from its best to its worst value.",
          "    true_front = SIGNS * TRUE_FRONT",
          "    ideal, nadir = true_front.min(axis=0), true_front.max(axis=0)",
          "    scale = np.where(nadir > ideal, nadir - ideal, 1.0)",
          `    ref = ${ref ? "SIGNS * REF_POINT" : "ideal + 1.1 * scale"}`,
        ] : ref ? [
          `    ideal, scale = np.zeros(${num(m)}), np.ones(${num(m)})`,
          "    ref = SIGNS * REF_POINT",
        ] : m > 3 ? [
          "    # no hypervolume above 3 objectives, so no reference point",
        ] : [
          "    # Neither a true front nor a reference point is known, so the reference point is derived from the",
          "    # final fronts of all runs together: the worst value of each objective plus 10% of its range (10% of",
          "    # the size of the worst value when the range is 0, or 0.1 when that is 0 too).",
          `    ideal, scale = np.zeros(${num(m)}), np.ones(${num(m)})`,
          `    every = [r["F"] for s in summary for r in s["runs"] if len(r["F"])]`,
          "    ref = None",
          "    if every:",
          "        every = np.vstack(every)",
          "        worst, least = every.max(axis=0), every.min(axis=0)",
          "        spread = worst - least",
          "        ref = worst + 0.1 * np.where(spread > 0, spread, np.where(np.abs(worst) > 0, np.abs(worst), 1.0))",
          `        print("Reference point of the hypervolume, derived from all runs:", *(SIGNS * ref))`,
        ]),
        "    # each indicator: whether a larger or a smaller value is better (None: neither), and its value for each run",
        "    indicators = [",
        ...(m <= 3 ? [`        ("hypervolume", "max", lambda F: ypea.indicators.hypervolume((F - ideal) / scale, (ref - ideal) / scale) if ref is not None and len(F) else None),`] : []),
        ...(front ? [
          `        ("igd", "min", lambda F: ypea.indicators.igd(F, true_front) if len(F) else None),`,
          `        ("gd_plus", "min", lambda F: ypea.indicators.gd_plus(F, true_front) if len(F) else None),`,
        ] : []),
        `        ("spacing", "min", lambda F: ypea.indicators.spacing(F) if len(F) > 1 else None),`,
        "    ]",
        ...(front || ref ? [] : []),
        "    for s in summary:",
        "        print()",
        `        print(s["name"] + ":")`,
        `        for r in s["runs"]:`,
        "            for key, better, measure in indicators:",
        "                value = measure(r[\"F\"])",
        "                r[key] = None if value is None else float(value)",
        `            print("  run", r["run_index"], "seed", r["seed"], ":", r["front_size"], "solutions in the front,",`,
        `                  *(key + " " + str(r[key]) for key, better, measure in indicators), "," if r["feasible"] else ", no feasible solution,", r["evaluations"], "evaluations")`,
        `        s["numbers"] = {}`,
        `        for key, better in [(key, better) for key, better, measure in indicators] + [("front_size", None)]:`,
        `            finals = [r[key] for r in s["runs"] if r[key] is not None]`,
        `            numbers = ${N.describe}(finals, better or "max") if finals else None`,
        "            if numbers and better is None:",
        "                # the size of a front has no better direction, so it has no best and no worst value",
        `                del numbers["best"], numbers["worst"]`,
        `            s["numbers"][key] = numbers`,
        `            print("  " + key + (" (larger is better)" if better == "max" else " (smaller is better)" if better == "min" else "") + ":",`,
        `                  "not defined for any run" if numbers is None else ", ".join(k.replace("_", " ") + " " + str(v) for k, v in numbers.items()))`,
        "",
        "    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get",
        "    # one more line, every run and the numbers as JSON with every digit",
        `    if ${N.os}.environ.get("YPEA_STUDIO_JSON"):`,
        `        print(${N.json}.dumps([{"name": s["name"], "numbers": s["numbers"], "runs": [{k: r[k] for k in r if k != "F"} for r in s["runs"]]} for s in summary]))`,
        `    print("The charts of an experiment of several objectives are drawn in the app.")`,
        ...ops,
        "", "",
        `if __name__ == "__main__":`,
        `    ${N.main}()`,
        "",
      );
      return out.join("\n");
    }
    add(
      `    sense = ${str(sense0)}`,
      `    unit = ${unitText}`,
      `    print("Experiment:", len(${N.solvers}), "solvers, each run", ${N.runs}, "times with", ${num(budget)}, "evaluations per run")`,
      "    summary = []",
      `    for name, base_seed, make_solver in ${N.solvers}:`,
      "        print()",
      `        print(name + ":")`,
      "        runs = []",
      "        finals = []",
      `        for run_index in range(${N.runs}):`,
      "            problem = ypea.Problem(",
      "                [",
      ...project.variables.map((v) => `                    ${variableCall(v)},${note("unit" in v ? v.unit : undefined)}`),
      "                ],",
      `                ${constraints.length ? `${N.evaluateWith}(${N.scales}[(base_seed, run_index)])` : N.objective},`,
      "                sense=sense,",
      ...(constraints.length && ypeaScales ? ["                constraint_scaling=False,  # the scales are the app's, so ypea must not scale again"] : []),
      ...ruleLines("                "),
      "            )",
      "            seed = ypea.derive_seed(base_seed, run_index)",
      "            # as in the app, a candidate that divides by zero counts as the worst, without a warning",
      `            with np.errstate(all="ignore"):`,
      "                result = make_solver().solve(problem, seed=ypea.StudioRng(seed))",
      "            f = float(result.best.obj_value)",
      `            feasible = ${constraints.length ? `${N.feasible}(result.best.solution)` : "True"}`,
      "            # the numbers count a run that ends feasible with a finite value",
      `            counted = feasible and abs(f) < float("inf")`,
      "            if counted:",
      "                finals.append(f)",
      "            h = result.history",
      "            runs.append({",
      `                "run_index": run_index, "seed": seed, "objective": f if abs(f) < float("inf") else None,`,
      `                "feasible": feasible, "counted": counted, "evaluations": result.nfe,`,
      `                "trace": (h.trace_nfe, h.trace_obj_value, h.trace_violation),`,
      "            })",
      `            state = "feasible" if counted else "feasible, with no finite value, not counted" if feasible else "not feasible"`,
      `            print("  run", run_index, "seed", seed, ":", f, unit, state, result.nfe, "evaluations")`,
      `        print("  Feasible runs:", len([r for r in runs if r["feasible"]]), "of", ${N.runs})`,
      "        numbers = None",
      "        if finals:",
      `            numbers = ${N.describe}(finals, sense)`,
      "            for key in numbers:",
      `                print("  " + key.replace("_", " ").capitalize() + ":", "one run" if numbers[key] is None else numbers[key])`,
      `        summary.append({"name": name, "runs": runs, "finals": finals, "numbers": numbers})`,
      "",
      "    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get",
      "    # one more line, every run and the numbers as JSON with every digit",
      `    if ${N.os}.environ.get("YPEA_STUDIO_JSON"):`,
      `        print(${N.json}.dumps([{"name": s["name"], "numbers": s["numbers"], "runs": [{k: r[k] for k in r if k != "trace"} for r in s["runs"]]} for s in summary]))`,
      `    ${N.charts}(summary, sense, unit)`,
      "", "",
      `def ${N.charts}(summary, sense, unit):`,
      "    # The charts of the app, drawn with matplotlib when it is installed: the median of the best value",
      "    # so far, the box plot of the final values with the mean, the mean with one standard deviation, and",
      "    # the empirical cumulative distribution. Each is saved as a PNG file next to this script.",
      "    try:",
      `        import matplotlib`,
      `        matplotlib.use("Agg")  # files only, also without a screen`,
      "        import matplotlib.pyplot as plt",
      "        from matplotlib.lines import Line2D",
      "    except ImportError:",
      `        print("matplotlib is not installed, so no chart was saved. Install it with: pip install matplotlib")`,
      "        return",
      "    # one color, mark and line for each solver: the colors of Okabe and Ito, as in the app",
      `    colors = ["#003f66", "#996800", "#2f6788", "#8d3c00", "#008f68", "#cc79a7", "#000000"]`,
      `    marks = ["o", "s", "^", "D", "v", "h", "*"]`,
      `    lines = ["-", "--", ":", "-."]`,
      `    budget = ${num(budget)}`,
      `    folder = ${N.os}.path.dirname(${N.os}.path.abspath(${N.sys}.argv[0])) if ${N.sys}.argv[0] not in ("", "-", "-c") else ${N.os}.getcwd()`,
      `    stem = ${str(`${(project.name || "experiment").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "experiment"}-experiment${experiment.number ? `-${experiment.number}` : ""}`)}`,
      "    shown = [s for s in summary if s[\"finals\"]]",
      "    if not shown:",
      `        print("No solver has a counted run, so there is no chart.")`,
      "        return",
      "    every = []",
      "    for s in shown:",
      "        every = every + s[\"finals\"]",
      "    low, high = every[0], every[0]",
      "    for v in every:",
      "        low = v if v < low else low",
      "        high = v if v > high else high",
      "    # a logarithmic value axis when every value is positive and they span more than three powers of ten",
      "    log = low > 0 and high / low > 1000",
      `    scale = ", log scale" if log else ""`,
      `    label = "Final value" + (" (" + unit + ")" if unit else "") + scale`,
      "",
      "    def style(i):",
      `        return {"color": colors[i % 7], "marker": marks[i % 7], "linestyle": lines[(i // 7) % 4]}`,
      "",
      "    def name(s):",
      "        # the counted runs are named only when some runs were not counted",
      "        counted = len(s[\"finals\"])",
      `        return s["name"] if counted == len(s["runs"]) else s["name"] + " (%d of %d runs counted)" % (counted, len(s["runs"]))`,
      "",
      "    def save(fig, name):",
      `        path = ${N.os}.path.join(folder, stem + "-" + name + ".png")`,
      "        fig.tight_layout()",
      "        fig.savefig(path, dpi=300)",
      "        plt.close(fig)",
      `        print("Saved", path)`,
      "",
      "    # 1. The median of the best value so far, over the counted runs, at 100 checkpoints",
      "    count = budget if budget < 100 else 100",
      "    checkpoints = [-(-(k + 1) * budget // count) for k in range(count)]",
      `    worst = float("inf") if sense == "min" else -float("inf")`,
      "    # the size of the app's charts: 440 by 294 of its units, at 1.2 units a point",
      "    fig, ax = plt.subplots(figsize=(5.1, 3.4))",
      "    for i in range(len(shown)):",
      "        s = shown[i]",
      "        medians = []",
      "        for at in checkpoints:",
      "            values = []",
      "            for r in s[\"runs\"]:",
      "                if not r[\"counted\"]:",
      "                    continue",
      "                nfe, f, violation = r[\"trace\"]",
      "                value = worst",
      "                for k in range(len(nfe)):",
      "                    # a run counts from its first feasible candidate, as in the app",
      "                    if nfe[k] <= at and violation[k] == 0:",
      "                        value = f[k]",
      "                values.append(value)",
      "            values.sort()",
      `            m = ${N.quantile}(values, 0.5)`,
      "            medians.append(m if abs(m) < float(\"inf\") else None)",
      "        xs = [checkpoints[k] for k in range(count) if medians[k] is not None]",
      "        ys = [m for m in medians if m is not None]",
      "        # a mark at every fifth of the points, a little later for each solver, so that marks do not meet",
      "        step = len(xs) // 5 or 1",
      `        ax.plot(xs, ys, markevery=((i + 1) * step // (len(shown) + 1), step), label=name(s), **style(summary.index(s)))`,
      `    ax.set_xlabel("Evaluations")`,
      `    ax.set_ylabel("Median best value" + (" (" + unit + ")" if unit else "") + scale)`,
      "    if log:",
      `        ax.set_yscale("log")`,
      "    ax.legend()",
      `    ax.grid(True, alpha=0.3)`,
      `    save(fig, "convergence")`,
      "",
      "    # 2. The box plot of the final values, with the mean as a diamond and every run as a dot",
      "    fig, ax = plt.subplots(figsize=(5.1, 1.2 + 0.6 * len(shown)))",
      "    rows = [len(shown) - i for i in range(len(shown))]  # the first solver at the top",
      "    # the whiskers reach the lowest and the highest value, as in the app",
      `    box = {"positions": rows, "widths": 0.5, "whis": (0, 100), "showmeans": True, "medianprops": {"linewidth": 2.5},`,
      `           "meanprops": {"marker": "D", "markerfacecolor": "white", "markeredgecolor": "black"}}`,
      "    try:",
      `        parts = ax.boxplot([s["finals"] for s in shown], orientation="horizontal", **box)`,
      "    except TypeError:  # matplotlib before 3.10",
      `        parts = ax.boxplot([s["finals"] for s in shown], vert=False, **box)`,
      "    for i in range(len(shown)):",
      `        k = summary.index(shown[i])`,
      `        for line in [parts["boxes"][i], parts["medians"][i]] + parts["whiskers"][2 * i:2 * i + 2] + parts["caps"][2 * i:2 * i + 2]:`,
      `            line.set_color(colors[k % 7])`,
      `        ax.plot(shown[i]["finals"], [rows[i] - 0.35] * len(shown[i]["finals"]), "o", markersize=2.5, color=colors[k % 7])`,
      `    ax.set_yticks(rows, [s["name"] for s in shown])`,
      "    ax.set_xlabel(label)",
      "    if log:",
      `        ax.set_xscale("log")`,
      `    ax.grid(True, axis="x", alpha=0.3)`,
      "    # the key of the marks, as in the app",
      `    ax.legend(handles=[Line2D([], [], color="black", linewidth=2.5, label="Median"),`,
      `                       Line2D([], [], marker="D", markerfacecolor="white", markeredgecolor="black", linestyle="none", label="Mean"),`,
      `                       Line2D([], [], marker="o", markersize=2.5, color="black", linestyle="none", label="One run")])`,
      `    save(fig, "box-plot")`,
      "",
      "    # 3. The mean with one sample standard deviation on each side",
      "    fig, ax = plt.subplots(figsize=(5.1, 1.2 + 0.6 * len(shown)))",
      "    for i in range(len(shown)):",
      "        k = summary.index(shown[i])",
      "        n = shown[i][\"numbers\"]",
      `        sd = n["standard_deviation"] or 0.0`,
      `        ax.errorbar([n["mean"]], [rows[i]], xerr=[sd], capsize=5, markersize=7, color=colors[k % 7], marker=marks[k % 7], linestyle="none")`,
      `    ax.set_yticks(rows, [s["name"] for s in shown])`,
      `    ax.set_xlabel("Mean ± one standard deviation" + (" (" + unit + ")" if unit else "") + scale)`,
      "    if log:",
      `        ax.set_xscale("log")`,
      `    ax.grid(True, axis="x", alpha=0.3)`,
      `    save(fig, "mean-and-deviation")`,
      "",
      "    # 4. The empirical cumulative distribution: the share of all runs of a solver that ended at or below a value",
      "    fig, ax = plt.subplots(figsize=(5.1, 3.4))",
      "    for s in shown:",
      "        values = s[\"finals\"][:]",
      "        values.sort()",
      "        shares = [(j + 1) / len(s[\"runs\"]) for j in range(len(values))]",
      "        # a mark at every run, and none at the start of the line",
      `        ax.step([values[0]] + values, [0.0] + shares, where="post", markevery=list(range(1, len(values) + 1)), label=name(s), **style(summary.index(s)))`,
      "    ax.set_xlabel(label)",
      `    ax.set_ylabel("Share of runs at or below")`,
      "    ax.set_ylim(0, 1.02)",
      "    if log:",
      `        ax.set_xscale("log")`,
      "    ax.legend()",
      `    ax.grid(True, alpha=0.3)`,
      `    save(fig, "ecdf")`,
      ...ops,
      "", "",
      `if __name__ == "__main__":`,
      `    ${N.main}()`,
      "",
    );
    return out.join("\n");
  }
  add(
    `def ${N.main}():`,
    "    # a name or a unit that the console cannot show must not stop the script",
    "    try:",
    `        ${N.sys}.stdout.reconfigure(errors="replace")`,
    "    except AttributeError:  # an output without this setting, as in a notebook",
    "        pass",
    `    if ypea.__version__ != ${str(ypeaVersion)}:`,
    `        print("Note: this script was tested with ypea ${ypeaVersion}, and ypea " + ypea.__version__,`,
    `              "is installed. The numbers can differ.", file=${N.sys}.stderr)`,
    "",
    "    problem = ypea.Problem(",
    "        [",
    ...project.variables.map((v) => `            ${variableCall(v)},${note("unit" in v ? v.unit : undefined)}`),
    "        ],",
    `        ${constraints.length ? N.evaluate : N.objective},`,
    `        sense=${many ? `[${objectives.map((o) => str(senseOf(o))).join(", ")}]` : str(sense)},`,
    ...(constraints.length && ypeaScales ? ["        constraint_scaling=False,  # the scales above are the app's, so ypea must not scale again"] : []),
    ...ruleLines("        "),
    "    )",
    `    solver = ypea.${ident(method.ypea)}(`,
    ...settingLines("        ", N.baseline, N.inverse),
    `        max_nfe=${num(budget)},  # the budget, in evaluations`,
    "    )",
    `    base_seed = ${num(result.seed.base)}  # the seed of the experiment in the app`,
    `    run_index = ${num(result.seed.runIndex)}  # which run of the experiment this is, counted from 0`,
    "    seed = ypea.StudioRng(ypea.derive_seed(base_seed, run_index))",
    "    # as in the app, a candidate that divides by zero counts as the worst, without a warning",
    `    with np.errstate(all="ignore"):`,
    "        result = solver.solve(problem, seed=seed)",
    "",
  );
  if (many) {
    const front = project.reference?.front, ref = project.ref_point;
    add(
      "    front = result.front",
      `    print(f"Front of {len(front)} solutions" if front.feasible.any() else "No feasible solution found")`,
      "    # every solution of the front, sorted by the first objective: its objective values and its violation",
      `    print("Front:", *NAMES, "violation", sep="  ")`,
      "    for values, violation in zip(front.obj_values, front.violations):",
      `        print(" ", *(f"{v:.6g}" for v in values), f"{violation:.3g}", sep="  ")`,
      `    print("Evaluations:", result.nfe, "of", ${num(budget)})`,
    );
    if (front || ref) add(
      "",
      "    # The indicators, as the app computes them: only feasible solutions with finite values count,",
      "    # every objective turned into minimization. The hypervolume is of the objectives normalized by",
      "    # the true front (from its best to its worst value in each objective), against the reference",
      `    # point${ref ? "" : " 1.1 in every normalized objective"}. The distances are in the objectives' own units.`,
      "    F = SIGNS * front.obj_values",
      "    F = F[(front.violations <= 0) & np.all(np.isfinite(F), axis=1)]",
      ...(front ? [
        "    true_front = SIGNS * TRUE_FRONT",
        "    ideal, nadir = true_front.min(axis=0), true_front.max(axis=0)",
        "    scale = np.where(nadir > ideal, nadir - ideal, 1.0)",
      ] : ["    ideal, scale = np.zeros(len(NAMES)), np.ones(len(NAMES))"]),
      `    ref = ${ref ? "SIGNS * REF_POINT" : "ideal + 1.1 * scale"}`,
    );
    else add(
      "",
      "    # The indicators, as the app computes them: only feasible solutions with finite values count,",
      "    # every objective turned into minimization. Neither a true front nor a reference point is known,",
      "    # so the reference point of the hypervolume is derived from this front: the worst value of each",
      "    # objective plus 10% of its range (10% of the size of the worst value when the range is 0, or 0.1",
      "    # when that is 0 too).",
      "    F = SIGNS * front.obj_values",
      "    F = F[(front.violations <= 0) & np.all(np.isfinite(F), axis=1)]",
      "    ideal, scale = np.zeros(len(NAMES)), np.ones(len(NAMES))",
      "    if len(F):",
      "        worst, least = F.max(axis=0), F.min(axis=0)",
      "        spread = worst - least",
      "        ref = worst + 0.1 * np.where(spread > 0, spread, np.where(np.abs(worst) > 0, np.abs(worst), 1.0))",
      `        print("Reference point of the hypervolume, derived from this front:", *(SIGNS * ref))`,
    );
    add(
      ...(objectives.length <= 3 ? [`    print("Hypervolume:", ypea.indicators.hypervolume((F - ideal) / scale, (ref - ideal) / scale) if len(F) else "not measured")`] : []),
      `    print("Spacing:", ypea.indicators.spacing(F) if len(F) > 1 else "not measured")`,
      ...(front ? [
        `    print("GD:", ypea.indicators.gd(F, true_front))`,
        `    print("IGD:", ypea.indicators.igd(F, true_front))`,
        `    print("GD+:", ypea.indicators.gd_plus(F, true_front))`,
        `    print("IGD+:", ypea.indicators.igd_plus(F, true_front))`,
      ] : []),
    );
    add(
      "",
      "    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get",
      "    # one more line, the whole result as JSON with every digit",
      `    if ${N.os}.environ.get("YPEA_STUDIO_JSON"):`,
      `        print(${N.json}.dumps(result.to_dict()))`,
      ...ops,
      "", "",
      `if __name__ == "__main__":`,
      `    ${N.main}()`,
      "",
    );
    return out.join("\n");
  }
  add(
    "    best = result.best.solution",
    "    f = result.best.obj_value",
  );
  if (constraints.length) {
    add(
      "    # both sides of every constraint for the best solution, computed again here",
      `    sides = ${N.sides}(best)`,
      "    feasible = True",
      "    lines = []",
      `    for i in range(len(${N.constraints})):`,
      `        name, unit, op, tolerance, relative_tolerance, scale = ${N.constraints}[i]`,
      "        left, right = float(sides[i][0]), float(sides[i][1])",
      `        holds = ${N.gap}(op, left, right, tolerance, relative_tolerance) <= 0`,
      "        feasible = feasible and holds",
      `        mark = "(holds)" if holds else "(does not hold): " + ${N.breach}(op, left, right, unit)`,
      `        lines.append(("  " + name + ":", left, op, right, unit, mark))`,
      ...(penalty === null ? [`    print("Best feasible solution found" if feasible else "No feasible solution found")`] : [
        "    # under the penalty the best may break a constraint, and ypea keeps the best feasible solution apart",
        `    print("Best feasible solution found" if feasible or result.best_feasible is not None else "No feasible solution found")`,
        "    if not feasible and result.best_feasible is not None:",
        `        print("  The best solution below breaks a constraint. The best feasible solution has the objective", result.best_feasible.obj_value)`,
        `        print("  and the values", result.best_feasible.solution)`,
      ]),
    );
  } else {
    add(`    print("Best feasible solution found")`);
  }
  add(
    `    print("Objective:", f${objectiveUnit})`,
    `    print("Solution:")`,
    ...project.variables.map((v) => `    print(${str(`  ${v.name} =`)}, best.${ident(v.name)}${"unit" in v && comment(v.unit ?? "") ? `, ${str(v.unit)}` : ""})`),
  );
  if (constraints.length) add(`    print("Constraints:")`, "    for line in lines:", "        print(*line)");
  if (off.length) add(`    print("Off in the app, so not checked:")`, ...off.map((c) => `    print(${str(`  ${c.name}`)})`));
  // the named results of the function details (owner decision 55), called as the app calls it: with the variables its parameters name
  const details = functions.match(/^def\s+details\s*\(([^)]*)\)/m)?.[1].split(",").map((p) => p.trim()).filter(Boolean);
  if (details && details.every((p) => project.variables.some((v) => v.name === p))) {
    add(
      "    # the named results of the best solution, from the function details as the app shows them",
      `    print("Details:")`,
      `    for name, value in details(${details.map((p) => `best.${ident(p)}`).join(", ")}).items():`,
      // a pair (t, y) prints as its two lists, one row each. np.stack refuses lists of two lengths, as the app does
      ...(detailsHasPair(project) ? ["        if isinstance(value, tuple):", "            value = np.stack(value)"] : []),
      `        print("  " + name + ":", value)`,
    );
  }
  add(`    print("Evaluations:", result.nfe, "of", ${num(budget)})`);
  for (const [what, value, label] of [["Baseline", result.baseline, project.baseline?.label], ["Reference", result.reference, project.reference?.label]] as const) {
    if (!value || !isNumber(value.objective)) continue;
    const title = label !== undefined && comment(label) ? `${what} (${wellFormed(label)}):` : `${what}:`;
    add(
      `    # the objective value of the ${what.toLowerCase()}, as the app computed it`,
      `    print(${str(title)}, ${num(value.objective)}${objectiveUnit})`,
      `    print("  This run minus it:", f - ${num(value.objective)})`,
    );
  }
  add(
    "",
    "    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get",
    "    # one more line, the whole result as JSON with every digit",
    `    if ${N.os}.environ.get("YPEA_STUDIO_JSON"):`,
    `        print(${N.json}.dumps(result.to_dict()))`,
    ...ops,
    "", "",
    `if __name__ == "__main__":`,
    `    ${N.main}()`,
    "",
  );
  return out.join("\n");
}
