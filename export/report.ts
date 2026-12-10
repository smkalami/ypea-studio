// The report: one HTML document that holds a result, the definition that produced it, and
// optionally the descriptive summary of several experiments. It is one self-contained file with
// one style block: no script, no font file, no image file and no address of any kind, so it
// opens the same way from a disk, from an email and on paper.
//
// Text safety is the job of report-html.ts: every value is escaped where it is placed, and text
// from the project is never put into an attribute. The page also carries a content security
// policy that forbids scripts and every request, as a second lock behind the escaping.

import { gap, measure, type Op } from "../engine/constraints.ts";
import { METHODS } from "../engine/methods/index.ts";
import { cecBoundsWarning, type DataTable, detailsOf, objectiveName, objectivesOf, penaltyOf, type PlainSolution, type Project } from "../engine/project.ts";
import { type FrontResult, isFrontResult, type RunResult as AnyResult, type SingleResult as RunResult } from "../engine/run.ts";
import { type DescribedComparison, type DescribedFronts, gapToReference, refPointWords, SPREAD_NOISE } from "./data.ts";
import { comparisonCharts, detailsPart, frontCharts, historyChart, problemDrawing } from "./report-drawings.ts";
import { count, dateText, html, type Markup, show, withUnit } from "./report-html.ts";
import { settingName } from "./setting-names.ts";
import { METHOD_WORDS, P_VALUE_WORDS, TEST_NAME, testsOf } from "./stats.ts";

export interface ReportInput {
  /** The definition that the run used, with the experiment as its `run`. */
  project: Project;
  /** The run: of one objective, or of several with its front. */
  result: AnyResult;
  /** When the run finished: milliseconds since 1970, a date, or text that `Date` reads. Shown in local time. */
  finished?: number | string | Date;
  /** The name of the experiment. Without it, the name in the project's `run` is used. */
  experiment?: string;
  /** For a project that draws a fitted line: the line of the best solution. Computed here when absent. */
  curve?: number[];
  /** The descriptive summary of several experiments on this project, with the spread of each when it is known. */
  comparison?: DescribedComparison;
  /** How the charts of the experiment are drawn: the series of each solver (its color, line and mark), and a logarithmic value axis. */
  charts?: { series?: number[]; log?: boolean };
}

/** How many rows and columns of a data table, and how many values of a long list, the report shows. */
const DATA_ROWS = 50, DATA_COLUMNS = 8, LIST_VALUES = 60, LIST_LINES = 30;

// One column for everything (owner feedback F41): text, notes, tables and the grid of figures all take the width of main.
// The few values the report needs from the design tokens of the app, copied here because the
// report must be one file that depends on nothing. Light and dark on a screen, light on paper.
// The block holds no text from a project. A drawing carries its own colors, the light ones, so
// the block has no rule for the inside of a drawing, and the ground under one is always light.
export const STYLE = html`
:root { color-scheme: light; --ink: #0f172a; --ink-2: #334155; --ink-3: #475569; --line: #e2e8f0; --control-border: #64748b; --surface: #ffffff; --surface-2: #f8fafc; --accent: #3b6fd1; --accent-ink: #2f5fbf; --success-ink: #15803d; --danger-ink: #b91c1c; --warning-soft: #fffbeb; --warning-line: #fde68a; }
@media screen and (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --ink: #f8fafc; --ink-2: #cbd5e1; --ink-3: #a3b1c6; --line: #243044; --control-border: #64748b; --surface: #0b1220; --surface-2: #111a2e; --accent: #7da0e6; --accent-ink: #8aaae8; --success-ink: #4ade80; --danger-ink: #f87171; --warning-soft: #2a2410; --warning-line: #78350f; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface); color: var(--ink-2); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 1.125rem; line-height: 1.75rem; }
main { max-inline-size: 60rem; margin-inline: auto; padding: 34px 22px 50px; }
h1, h2, h3 { color: var(--ink); font-weight: 600; }
h1 { margin: 0; font-size: 1.75rem; line-height: 2.25rem; }
h2 { margin: 34px 0 14px; padding-block-start: 22px; border-block-start: 1px solid var(--line); font-size: 1.375rem; line-height: 2rem; }
h3 { margin: 22px 0 8px; font-size: 1.25rem; line-height: 1.75rem; }
p { margin: 0 0 8px; overflow-wrap: anywhere; }
.lead { margin-block-start: 8px; white-space: pre-line; }
.meta, figcaption, caption, footer { color: var(--ink-3); font-size: 0.9375rem; line-height: 1.375rem; }
.outcome { color: var(--ink); font-size: 1.25rem; line-height: 1.75rem; font-weight: 600; }
.note { margin-block: 14px; padding: 14px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; color: var(--ink); }
.note.warning { background: var(--warning-soft); border-color: var(--warning-line); }
.facts { display: grid; grid-template-columns: minmax(0, max-content) minmax(0, 1fr); gap: 4px 22px; margin: 0 0 14px; }
.facts dt { color: var(--ink-3); }
.facts dd { margin: 0; color: var(--ink); overflow-wrap: anywhere; }
.facts .value { font-size: 1.375rem; line-height: 2rem; font-weight: 600; }
table { inline-size: 100%; margin-block-end: 14px; border-collapse: collapse; }
th, td { padding: 8px 14px; border-block-end: 1px solid var(--line); text-align: start; vertical-align: top; overflow-wrap: break-word; font-variant-numeric: tabular-nums; }
th:first-child, td:first-child { padding-inline-start: 0; }
th:last-child, td:last-child { padding-inline-end: 0; }
thead th { color: var(--ink-3); font-size: 0.9375rem; line-height: 1.375rem; font-weight: 500; }
tbody th { color: var(--ink); font-weight: 500; }
.num { text-align: end; white-space: nowrap; }
caption { caption-side: top; padding-block-end: 4px; text-align: start; }
.holds, .broken { font-weight: 600; }
.holds { color: var(--success-ink); }
.broken { color: var(--danger-ink); }
code, pre { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 1rem; font-variant-ligatures: none; }
pre { margin: 0 0 14px; padding: 14px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.lines { margin: 0; padding: 0; list-style: none; }
.figures { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 27.5rem), 1fr)); gap: 22px; margin-block: 14px; }
figure { min-inline-size: 0; margin: 0; }
.figure-box { overflow-x: auto; background: #ffffff; border: 1px solid var(--line); border-radius: 10px; }
svg { display: block; inline-size: 100%; min-inline-size: 27.5rem; block-size: auto; }
figcaption { margin-block-start: 4px; }
footer { margin-block-start: 34px; padding-block-start: 14px; border-block-start: 1px solid var(--line); }
@media screen and (max-width: 650px) {
  main { padding-inline: 16px; }
  table { display: block; overflow-x: auto; }
  .facts { grid-template-columns: minmax(0, 1fr); }
  .facts dd { margin-block-end: 8px; }
  th, td { padding-inline: 4px; }
}
@page { margin: 16mm; }
@media print {
  main { max-inline-size: none; padding: 0; }
  h1, h2, h3, caption { break-after: avoid; }
  figure, tr, .note, .outcome { break-inside: avoid; }
  thead { display: table-header-group; }
  .definition { break-before: page; }
  .figure-box { overflow: visible; }
  svg { min-inline-size: 0; }
}
`;

const time = (ms: unknown) => (typeof ms !== "number" ? "not recorded" : ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);
const solverName = (id: string) => (Object.hasOwn(METHODS, id) ? METHODS[id].name : id);
const OP_WORDS: Record<string, string> = { "<=": "at most", ">=": "at least", "==": "equal to" };

const TYPE_WORDS: Record<string, string> = {
  real: "Decimal numbers within limits",
  integer: "Whole numbers within limits",
  binary: "Yes or no values (0 or 1)",
  permutation: "An ordering of n items",
  selection: "k items picked out of n, in order",
  binary_selection: "Exactly k of n switched on (0 or 1)",
  partition: "Ordered groups (n items in k groups)",
  binary_partition: "Groups without order (n items in k groups), as a table of 0 and 1",
  fixed_sum: "Shares of a fixed total",
  fixed_row_sum: "A table in which every row adds up to a fixed total",
  fixed_column_sum: "A table in which every column adds up to a fixed total",
};

/**
 * The percent change of a result against a comparison value. Only when it means something:
 * the comparison value is not zero and both values have the same sign.
 */
function percentChange(value: number, comparison: number): number | undefined {
  if (!Number.isFinite(value) || !Number.isFinite(comparison) || comparison === 0 || Math.sign(value) !== Math.sign(comparison)) return undefined;
  return ((value - comparison) / Math.abs(comparison)) * 100;
}

/**
 * How a run ended, from its best candidate: "found" only when it keeps every constraint and its objective is a finite
 * number. A feasible best that is not finite means that no feasible candidate gave a finite value, because the solver
 * counts NaN and infinity as the worst (owner decision 6). Read from the stored best, so runs stored earlier say it too.
 */
export type Outcome = "found" | "infeasible" | "not finite";
export function outcomeOf(best: { feasible?: unknown; objective?: unknown }): Outcome {
  return best.feasible !== true ? "infeasible" : typeof best.objective === "number" && Number.isFinite(best.objective) ? "found" : "not finite";
}
/**
 * The solution whose value and outcome a run reports: its best, or under the rule "penalty", where the best may break
 * a constraint, its best feasible solution when it has one. Under the rule "feasibility" the two are the same.
 */
export function reportedBest<B extends { feasible?: unknown }>(result: { best: B; bestFeasible?: B | null }): B {
  return result.best.feasible !== true && result.bestFeasible ? result.bestFeasible : result.best;
}
/** The rule "penalty" in words, for a project that uses it (penaltyOf), as a sentence. */
export const penaltyRuleWords = (penalty: number): string =>
  `Constraints are handled by a penalty: solutions are compared by the objective plus ${show(penalty)} times the total scaled violation (to minimize), then by the violation. The best solution can therefore break a constraint, and the best feasible solution is reported beside it.`;
/** The status of a run in words. The engine gives the same. */
export const OUTCOME_WORDS: Record<Outcome, string> = {
  found: "Best feasible solution found", infeasible: "No feasible solution found", "not finite": "No finite objective value was found",
};
/** Said beside a value that is NaN or infinite. */
export const NOT_FINITE = "Not a finite number: the solver counts this candidate as the worst.";
export const isNotFinite = (v: unknown) => typeof v === "number" && !Number.isFinite(v);

/** How the result stands against a comparison value: the difference in objective units, and a percent change where it means something. The app shows the same words. */
export function difference(value: unknown, other: { objective: unknown; difference: unknown; feasible?: boolean }, sense: "min" | "max", feasible: boolean, unit?: string): string {
  const d = other.difference, o = other.objective;
  if (typeof value !== "number" || typeof o !== "number" || typeof d !== "number") return "Not available";
  // NaN and infinity have no distance to anything: -Infinity against 10.74 must not read as "the two values agree"
  if (!Number.isFinite(value) || !Number.isFinite(o) || !Number.isFinite(d)) return "Not comparable: a value is not a finite number";
  // a gap far below the precision of the numbers is rounding, not a better or worse result
  if (Math.abs(d) <= 1e-9 * Math.max(Math.abs(value), Math.abs(o))) return "None: the two values agree";
  const percent = percentChange(value, o);
  // "better" and "worse" are said only of two feasible solutions: a value that breaks a constraint is not a result
  const verdict = !feasible || other.feasible === false ? "" : `, which is ${(d < 0) === (sense === "min") ? "better" : "worse"}`;
  return `${withUnit(d, unit)}${percent === undefined ? "" : ` (${show(Number(Math.abs(percent).toPrecision(3)))}% ${d < 0 ? "lower" : "higher"})`}${verdict}`;
}

/** What `breach` and `ruleWords` read of a constraint. An entry of a result fits, also one stored before the tolerances and the switch existed. */
export interface ConstraintSeen {
  op: string;
  unit?: string;
  tolerance?: unknown;
  relativeTolerance?: unknown;
  /** False when the constraint was off. */
  applied?: unknown;
  left?: unknown;
  right?: unknown;
  satisfied?: unknown;
}

const amount = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);

/**
 * The rule that judges a constraint, in words: "Exact", or what the two sides of an "equal to"
 * constraint may differ by, with both tolerance values as they are stored. The app shows the same words.
 */
export function ruleWords(c: ConstraintSeen): string {
  const fixed = amount(c.tolerance), relative = amount(c.relativeTolerance);
  if (c.op !== "==" || (fixed === 0 && relative === 0)) return "Exact";
  const parts = [fixed > 0 && withUnit(fixed, c.unit), relative > 0 && `${show(Number((relative * 100).toPrecision(12)))}% of the size of the right side`].filter(Boolean);
  const idle = relative > 0 && c.right === 0 ? ". The right side is 0 here, so the relative tolerance adds nothing" : "";
  return `The two sides may differ by ${parts.join(" plus ")} (tolerance ${fixed}, relative tolerance ${relative})${idle}`;
}

/**
 * How a constraint is broken, for display: the difference between its two sides in its own
 * unit, and that difference as a percentage of the limit (the right side), which is left out
 * when the limit is 0. "Over by 3 kg (6% of the limit)" for "at most", "Short by" for "at
 * least", "Apart by" for "equal to". "None" when the constraint holds. A constraint that was
 * off was not checked, and the words say that. The app shows the same words.
 */
export function breach(c: ConstraintSeen): string {
  if (c.applied === false) return "Not checked: the constraint was off";
  const { left, right } = c, numbers = typeof left === "number" && typeof right === "number";
  const op = c.op as Op, fixed = amount(c.tolerance), relative = amount(c.relativeTolerance);
  // the verdict of the result when it is there, so that the words never disagree with it
  const holds = typeof c.satisfied === "boolean" ? c.satisfied : numbers && gap(op, left, right, fixed, relative) <= 0;
  if (holds) return "None";
  if (!numbers || !Number.isFinite(left - right)) return "Not available: a side is not a number";
  const { difference, differencePercent } = measure(op, left, right, fixed, relative);
  const word = op === "<=" ? "Over" : op === ">=" ? "Short" : "Apart";
  return `${word} by ${withUnit(Math.abs(difference), c.unit)}${differencePercent === undefined ? "" : ` (${show(Number(differencePercent.toPrecision(3)))}% of the limit)`}`;
}

/** A value of a variable or of a setting: a number, a list cut after its first values, or rows and groups on lines of their own. */
function valueOf(value: unknown): Markup {
  const list = (v: unknown[]) => (v.length > LIST_VALUES ? `${v.slice(0, LIST_VALUES).map(show).join(", ")}, and ${count(v.length - LIST_VALUES)} more` : v.map(show).join(", "));
  if (!Array.isArray(value)) return html`${show(value)}`;
  if (!value.some(Array.isArray)) return html`${list(value)}`;
  return html`<ul class="lines">${value.slice(0, LIST_LINES).map((row, i) => html`<li>${i}: ${Array.isArray(row) ? (row.length ? list(row) : "empty") : show(row)}</li>`)}${value.length > LIST_LINES && html`<li>and ${count(value.length - LIST_LINES)} more lines</li>`}</ul>`;
}

/** The shape of a variable of 3 or more axes, whose value the report lists as it lists a tensor of data. */
const tensorShape = (v: Project["variables"][number]) => ("shape" in v && v.shape.length > 2 ? v.shape : undefined);

function dataTable(t: DataTable): Markup {
  if (t.kind === "number") return html`<p>Number <code>${t.name}</code>: ${show(t.value)}${t.unit && ` ${t.unit}`}.</p>`;
  if (t.kind === "vector") {
    const shown = Math.min(t.values.length, DATA_ROWS);
    return html`<table>
<caption><code>${t.name}</code>: a vector of ${count(t.values.length)} ${t.values.length === 1 ? "value" : "values"}${t.unit && `, in ${t.unit}`}. ${shown < t.values.length ? `The first ${shown} are shown.` : "All of it is shown."}</caption>
<thead><tr><th scope="col" class="num">Position</th><th scope="col" class="num"><code>${t.name}</code></th></tr></thead>
<tbody>${t.values.slice(0, shown).map((v, i) => html`<tr><th scope="row" class="num">${i}</th><td class="num">${show(v)}</td></tr>`)}</tbody>
</table>`;
  }
  if (t.kind === "tensor") {
    // one row for each value, with the position on every axis, as the tensor's CSV file has it
    const shown = Math.min(t.values.length, DATA_ROWS);
    const at = (k: number) => t.shape.map((_, a) => Math.floor(k / t.shape.slice(a + 1).reduce((p, n) => p * n, 1)) % t.shape[a]);
    return html`<table>
<caption><code>${t.name}</code>: a tensor of ${t.shape.map(count).join(" by ")} values${t.unit && `, in ${t.unit}`}, one row for each value. ${shown < t.values.length ? `The first ${shown} of ${count(t.values.length)} are shown.` : "All of it is shown."}</caption>
<thead><tr>${t.shape.map((_, a) => html`<th scope="col" class="num">Axis ${a}</th>`)}<th scope="col" class="num"><code>${t.name}</code></th></tr></thead>
<tbody>${t.values.slice(0, shown).map((v, k) => html`<tr>${at(k).map((i) => html`<td class="num">${i}</td>`)}<td class="num">${show(v)}</td></tr>`)}</tbody>
</table>`;
  }
  if (t.kind === "columns") {
    const rows = t.columns[0]?.values.length ?? 0, columns = t.columns.slice(0, DATA_COLUMNS), shown = Math.min(rows, DATA_ROWS);
    return html`<table>
<caption><code>${t.name}</code>: ${count(rows)} ${rows === 1 ? "row" : "rows"} and ${count(t.columns.length)} ${t.columns.length === 1 ? "column" : "columns"}. ${shown < rows || columns.length < t.columns.length ? `The first ${shown} rows${columns.length < t.columns.length ? ` and ${columns.length} columns` : ""} are shown.` : "All of it is shown."}</caption>
<thead><tr><th scope="col" class="num">Row</th>${columns.map((col) => html`<th scope="col" class="num"><code>${col.name}</code>${col.unit && ` (${col.unit})`}</th>`)}</tr></thead>
<tbody>${Array.from({ length: shown }, (_, r) => html`<tr><th scope="row" class="num">${r}</th>${columns.map((col) => html`<td class="num">${show(col.values[r])}</td>`)}</tr>`)}</tbody>
</table>`;
  }
  const rows = t.values.length, width = t.values[0]?.length ?? 0, shownRows = Math.min(rows, DATA_ROWS), shownColumns = Math.min(width, DATA_COLUMNS);
  return html`<table>
<caption><code>${t.name}</code>: a table of ${count(rows)} rows by ${count(width)} columns${t.unit && `, in ${t.unit}`}. ${shownRows < rows || shownColumns < width ? `The first ${shownRows} rows and ${shownColumns} columns are shown.` : "All of it is shown."}</caption>
<thead><tr><th scope="col" class="num">Row</th>${Array.from({ length: shownColumns }, (_, col) => html`<th scope="col" class="num">${col}</th>`)}</tr></thead>
<tbody>${t.values.slice(0, shownRows).map((row, r) => html`<tr><th scope="row" class="num">${r}</th>${row.slice(0, shownColumns).map((v) => html`<td class="num">${show(v)}</td>`)}</tr>`)}</tbody>
</table>`;
}

function variableRows(project: Project): Markup[] {
  return project.variables.map((v) => {
    const any = v as Record<string, any>;
    const size = "n" in v ? `n = ${any.n}${"k" in v ? `, k = ${any.k}` : ""}` : any.shape.length === 0 ? "One value" : `${any.shape.join(" by ")} values`;
    const limits = v.type === "real" || v.type === "integer" ? html`From ${valueOf(any.lb)} to ${valueOf(any.ub)}` : v.type.startsWith("fixed") ? html`Total ${valueOf(any.target)}` : "";
    return html`<tr><th scope="row"><code>${v.name}</code></th><td>${TYPE_WORDS[v.type] ?? v.type}</td><td>${size}</td><td>${limits}</td><td>${any.unit}</td></tr>`;
  });
}

function solutionText(label: string | undefined, solution: PlainSolution | undefined): Markup {
  return html`${label}${solution && html`<ul class="lines">${Object.entries(solution).map(([name, value]) => html`<li><code>${name}</code> = ${valueOf(value)}</li>`)}</ul>`}`;
}

/** A p-value in words: four significant digits, or below 1e-16 as such, or why there is none. */
const pText = (p: number) => (Number.isNaN(p) ? "Not defined: every value is the same" : p < 1e-16 ? "below 1e-16" : show(Number(p.toPrecision(4))));

/**
 * An indicator of a front, when the section is of one: its name, the sentence that says what it measures and which
 * direction is better, and whether it is tested (the size of a front has no better direction).
 */
interface IndicatorAbout { name: string; words: string; tested: boolean; id: string }

function comparisonSection(comparison: DescribedComparison, charts: ReportInput["charts"] = {}, about?: IndicatorAbout): Markup {
  const unit = comparison.unit, runs = comparison.experiments.map((e) => e.runs), same = runs.every((n) => n === runs[0]);
  // the unit is said once, in the heading of each column of values. The columns are those of the table in the app.
  const inUnit = (name: string) => (unit ? `${name} (${unit})` : name);
  const reference = comparison.reference;
  const head = ["Best", "Median", "Mean", "Standard deviation", "Worst", "First to third quartile", ...(reference !== undefined ? ["Gap to reference"] : [])];
  const notFinite = comparison.experiments.reduce((a, e) => a + e.notFinite, 0);
  const { best, tests } = about && !about.tested ? { best: undefined, tests: [] } : testsOf(comparison);
  const blank = about && !about.tested;
  if (about) return html`<section>
<h2>${about.name}</h2>
<p>${about.words}</p>
<table>
<caption>The values are over the runs for which ${about.name} is defined.</caption>
<thead><tr><th scope="col">Solver</th><th scope="col">Algorithm</th><th scope="col" class="num">Feasible runs</th><th scope="col" class="num">Counted runs</th>${head.map((name) => html`<th scope="col" class="num">${name}</th>`)}</tr></thead>
<tbody>${comparison.experiments.map((e) => html`<tr>
<th scope="row">${e.name}</th>
<td>${solverName(e.method)}</td>
<td class="num">${e.feasibleRuns} of ${e.runs}</td>
<td class="num">${e.values.length} of ${e.runs}</td>
${e.objective
    ? html`<td class="num">${blank ? "" : show(e.objective.best)}</td><td class="num">${show(e.objective.median)}</td>${e.spread
      ? html`<td class="num">${show(e.spread.mean)}</td><td class="num">${e.spread.sd === undefined ? "One run" : show(e.spread.sd)}</td><td class="num">${blank ? "" : show(e.spread.worst)}</td>`
      : html`<td colspan="3">Not recorded</td>`}<td class="num">${show(e.objective.q1)} to ${show(e.objective.q3)}</td>`
    : html`<td colspan="${head.length}">No numbers, because the indicator is defined for no run</td>`}
</tr>`)}</tbody>
</table>
<h3>Charts of ${about.name}</h3>
${comparisonCharts(comparison, `comparison-chart-${about.id}`, { ...charts, what: about.name })}
${best !== undefined && comparison.experiments.length > 1 && html`<h3>Statistical tests of ${about.name}</h3>
<p>Each solver is tested against ${comparison.experiments[best].name}, the solver with the best median, over the counted runs, with the ${TEST_NAME}.</p>
<table>
<thead><tr><th scope="col">Solver</th><th scope="col" class="num">Counted runs</th><th scope="col" class="num">U</th><th scope="col" class="num">p-value</th><th scope="col">Method</th></tr></thead>
<tbody>${comparison.experiments.map((e, i) => html`<tr><th scope="row">${e.name}</th><td class="num">${e.values.length}</td>${i === best
    ? html`<td colspan="3">The solver that the others are tested against</td>`
    : tests[i] ? html`<td class="num">${show(tests[i]!.u)}</td><td class="num">${pText(tests[i]!.p)}</td><td>${METHOD_WORDS[tests[i]!.method]}</td>` : html`<td colspan="3">No test: no counted run</td>`}</tr>`)}</tbody>
</table>
<p class="meta">${P_VALUE_WORDS}</p>`}
</section>`;
  return html`<section>
<h2>Experiment</h2>
<p>${same ? `Every solver was run ${count(runs[0])} ${runs[0] === 1 ? "time" : "times"}` : "The solvers were run several times"}, each run with its own seed and with the same budget of ${count(comparison.budget)} evaluations. The numbers describe these runs and name no winner: the conclusion is the reader's.</p>
<table>
<caption>The objective is ${comparison.sense === "min" ? "minimized" : "maximized"}${unit && `, in ${unit}`}. The values are over the counted runs only (feasible, with a finite objective value), so read them together with the count of feasible runs.</caption>
<thead><tr><th scope="col">Solver</th><th scope="col">Algorithm</th><th scope="col" class="num">Feasible runs</th><th scope="col" class="num">Evaluations used</th>${head.map((name) => html`<th scope="col" class="num">${inUnit(name)}</th>`)}</tr></thead>
<tbody>${comparison.experiments.map((e) => html`<tr>
<th scope="row">${e.name}</th>
<td>${solverName(e.method)}</td>
<td class="num">${e.feasibleRuns} of ${e.runs}</td>
<td class="num">${e.evaluations.usedMin === e.evaluations.usedMax ? count(e.evaluations.usedMax) : `${count(e.evaluations.usedMin)} to ${count(e.evaluations.usedMax)}`}</td>
${e.objective
    ? html`<td class="num">${show(e.objective.best)}</td><td class="num">${show(e.objective.median)}</td>${e.spread
      ? html`<td class="num">${show(e.spread.mean)}</td><td class="num">${e.spread.sd === undefined ? "One run" : show(e.spread.sd)}</td><td class="num">${show(e.spread.worst)}</td>`
      : html`<td colspan="3">Not recorded</td>`}<td class="num">${show(e.objective.q1)} to ${show(e.objective.q3)}</td>${reference !== undefined && html`<td class="num">${show(gapToReference(e.objective.median, reference, comparison.sense))}</td>`}`
    : html`<td colspan="${head.length}">No numbers, because no run was feasible with a finite value</td>`}
</tr>`)}</tbody>
</table>
${notFinite > 0 && html`<p class="note warning"><strong>Not counted:</strong> ${notFinite === 1 ? "one feasible run has" : `${notFinite} feasible runs have`} no finite objective value. ${notFinite === 1 ? "It found" : "They found"} no result and ${notFinite === 1 ? "is" : "are"} left out of the numbers and the charts.</p>`}
${reference !== undefined && html`<p class="meta">The gap to reference is the median less the reference value of ${withUnit(reference, unit)}${comparison.sense === "max" ? ", taken the other way for a maximized objective" : ""}: 0 when the median reaches the reference, and larger the further it falls short.</p>`}
<p class="meta">The standard deviation is that of a sample (divided by the number of runs less one), and a spread below ${SPREAD_NOISE} of the size of the mean is rounding and shown as 0. Quartiles are found by linear interpolation between the sorted values. With few counted runs they say little.</p>
<h3>Charts</h3>
<p>Four charts of the counted runs. The first follows the median of the best value so far of each solver during the runs. The box plot shows the spread of the final values with the median and the mean, the third the mean with one standard deviation on each side, and the last the empirical cumulative distribution of the final values. Each solver has its own color, line and mark, and is named in the legend or beside its row.</p>
${comparisonCharts(comparison, "comparison-chart", charts)}
${best !== undefined && comparison.experiments.length > 1 && html`<h3>Statistical tests</h3>
<p>Each solver is tested against ${comparison.experiments[best].name}, the solver with the best median, over the counted runs, with the ${TEST_NAME}. U is the statistic of the solver's values against those of ${comparison.experiments[best].name}.</p>
<table>
<thead><tr><th scope="col">Solver</th><th scope="col" class="num">Counted runs</th><th scope="col" class="num">U</th><th scope="col" class="num">p-value</th><th scope="col">Method</th></tr></thead>
<tbody>${comparison.experiments.map((e, i) => html`<tr><th scope="row">${e.name}</th><td class="num">${e.values.length}</td>${i === best
    ? html`<td colspan="3">The solver that the others are tested against</td>`
    : tests[i] ? html`<td class="num">${show(tests[i]!.u)}</td><td class="num">${pText(tests[i]!.p)}</td><td>${METHOD_WORDS[tests[i]!.method]}</td>` : html`<td colspan="3">No test: no counted run</td>`}</tr>`)}</tbody>
</table>
<p class="meta">${P_VALUE_WORDS}</p>`}
</section>`;
}

/** What each indicator of a front measures, and which direction is better. */
const INDICATOR_WORDS: Record<string, string> = {
  hypervolume: "The size of the region that the front dominates, up to the reference point. A larger value is better.",
  igd: "The mean distance from each point of the true front to the nearest solution of the run's front, in the objectives' own units. A smaller value is better.",
  gdPlus: "The mean distance from each solution of the run's front to the true front, counting only where the solution is worse. A smaller value is better.",
  spacing: "The spread of the distances between neighboring solutions of the front, 0 when they are evenly spaced. A smaller value is better.",
  size: "The number of solutions in the final front. Neither a larger nor a smaller front is better by itself, so it has no best or worst value and no test.",
};

/** The experiment of several objectives: what was measured and against what, then one section for each indicator. */
function frontsSections(fronts: DescribedFronts, charts: ReportInput["charts"] = {}): Markup {
  const runs = fronts.indicators[0]?.comparison.experiments[0]?.runs ?? 0;
  return html`<section>
<h2>Experiment</h2>
<p>Every solver was run ${count(runs)} ${runs === 1 ? "time" : "times"}, each run with its own seed and with the same budget of ${count(fronts.indicators[0]?.comparison.budget ?? 0)} evaluations. Each run is measured by the quality indicators of its final front, as ypea measures them: only feasible solutions with finite values count, and every objective is minimized. The numbers describe these runs and name no winner: the conclusion is the reader's.</p>
<p>${fronts.objectives > 3 ? "No hypervolume: Studio computes it exactly for 2 and 3 objectives only." : `The reference point of the hypervolume: ${refPointWords(fronts, show)}.`}${fronts.trueFront ? " IGD and GD+ are distances to the true front, in the objectives' own units." : " The true front is not known, so IGD and GD+ are not measured."}</p>
<p class="meta">The standard deviation is that of a sample (divided by the number of runs less one), and a spread below ${SPREAD_NOISE} of the size of the mean is rounding and shown as 0. Quartiles are found by linear interpolation between the sorted values. A run counts for an indicator only where it is defined: its front must hold a feasible solution, and two for spacing.</p>
</section>
${fronts.indicators.map((ind) => comparisonSection(ind.comparison, charts, { name: ind.name, words: INDICATOR_WORDS[ind.key], tested: ind.sense !== null, id: ind.key }))}`;
}

/** The parts of the definition that a run and an experiment share: data, variables, objective, constraints, functions and comparison values. */
function definitionParts(project: Project, scales?: unknown[]): Markup {
  const objectives = objectivesOf(project), objective = objectives[0], { sense, unit } = objective;
  const constraints = project.constraints ?? [];
  return html`<h3>Data</h3>
${(project.data ?? []).length === 0 ? html`<p>The project has no data tables.</p>` : (project.data ?? []).map(dataTable)}

<h3>Variables</h3>
<table>
<thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Size</th><th scope="col">Limits</th><th scope="col">Unit</th></tr></thead>
<tbody>${variableRows(project)}</tbody>
</table>

${objectives.length > 1 ? html`<h3>Objectives</h3>
${objectives.map((o, k) => html`<p>${o.sense === "min" ? "Minimize" : "Maximize"} ${o.name || `objective ${k}`}${o.unit && `, in ${o.unit}`}:</p>
<pre><code>${o.source}</code></pre>`)}` : html`<h3>Objective</h3>
<p>${sense === "min" ? "Minimize" : "Maximize"}${unit && `, in ${unit}`}:</p>
<pre><code>${objective.source}</code></pre>`}
${cecBoundsWarning(project) && html`<p class="note warning"><strong>Not the official bounds:</strong> ${cecBoundsWarning(project)}</p>`}

<h3>Constraints</h3>
${constraints.length === 0 ? html`<p>The project has no constraints.</p>` : html`<table>
<thead><tr><th scope="col">Constraint</th><th scope="col">As written</th><th scope="col">Unit</th><th scope="col">Rule</th><th scope="col">${scales ? "In this run" : "In these runs"}</th>${scales && html`<th scope="col">Scale in this run</th>`}</tr></thead>
<tbody>${constraints.map((k, i) => html`<tr><th scope="row">${k.name}</th><td><code>${k.left} ${k.op} ${k.right}</code></td><td>${k.unit}</td><td>${ruleWords({ op: k.op, unit: k.unit, tolerance: k.tolerance, relativeTolerance: k.relative_tolerance })}</td><td>${k.enabled === false ? "Off, not checked" : "On"}</td>${scales && html`<td>${k.enabled === false ? "Not used" : show(scales[i])}</td>`}</tr>`)}</tbody>
</table>
<p class="meta">The rule of an "equal to" constraint: it holds when the two sides differ by no more than its tolerance plus its relative tolerance times the size of the right side. Both are 0 unless the table says otherwise, and then the two sides must be equal exactly. On a right side of 0 the relative tolerance adds nothing. "At most" and "at least" constraints have no tolerance.</p>
<p class="meta">A scale only balances constraints against each other during the search. Whether a constraint holds is always judged in its own unit.${scales ? "" : " Each run takes its own scales from a sample of random candidates drawn from its seeds."}</p>`}
${constraints.length > 0 && penaltyOf(project) !== null && html`<p class="note">${penaltyRuleWords(penaltyOf(project)!)}</p>`}

<h3>Functions</h3>
${project.functions?.trim() ? html`<pre><code>${project.functions}</code></pre>` : html`<p>The project has no functions.</p>`}

${(project.baseline || project.reference) && html`<h3>Comparison values</h3>
<dl class="facts">
${project.baseline && html`<dt>Baseline</dt><dd>${solutionText(project.baseline.label, project.baseline.solution)}</dd>`}
${project.reference && html`<dt>Reference solution</dt><dd>${solutionText(project.reference.label, project.reference.solution)}${project.reference.objective !== undefined && html` Objective ${withUnit(project.reference.objective, unit)}`}</dd>`}
</dl>`}`;
}

/** The settings of a solver as a table: the readable name with ypea's key, and the value. */
function settingsTable(method: string, settings: Record<string, unknown>, caption: string): Markup {
  return html`<table>
<caption>${caption}</caption>
<thead><tr><th scope="col">Setting</th><th scope="col">Value</th></tr></thead>
<tbody>${Object.entries(settings).map(([key, value]) => html`<tr><th scope="row">${settingName(method, key) ?? key} <code>${key}</code></th><td>${value === null ? "chosen by the solver" : show(value)}</td></tr>`)}</tbody>
</table>`;
}

/** The report as the text of one HTML document. */
export function reportHtml(input: ReportInput): string {
  const { project, result: run, comparison } = input;
  const name = project.name || "Untitled project";
  const experiment = input.experiment ?? project.run.name;
  const finished = dateText(input.finished);
  const page = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${name}: report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
<h1>${name}</h1>
${project.description && html`<p class="lead">${project.description}</p>`}
<p class="meta">Report of ${experiment ? `a run of the solver "${experiment}"` : "one run"}. ${finished ? `The run finished on ${finished}.` : "The date of the run was not recorded."} Made with YPEA Studio ${run.versions?.app}, whose exports are tested with ypea ${run.versions?.ypeaTested}.</p>
</header>

${isFrontResult(run) ? frontSection(project, run) : resultSection(input, run)}

${comparison && comparisonSection(comparison, input.charts)}

<section class="definition">
<h2>Definition</h2>
<p>This is the project as it was when the run started. Together with the solver at the end, it is everything needed to run the result again.</p>

${definitionParts(project, run.scales ?? [])}

<h3>Solver</h3>
<dl class="facts">
${experiment && html`<dt>Name</dt><dd>${experiment}</dd>`}
<dt>Algorithm</dt><dd>${solverName(run.method)} (<code>${run.method}</code>)</dd>
<dt>Budget</dt><dd>${count(run.evaluations.budget)} evaluations</dd>
<dt>Base seed</dt><dd>${run.seed.base}</dd>
<dt>Run</dt><dd>${run.seed.runIndex}</dd>
<dt>Seed of this run, derived from the two</dt><dd>${run.seed.run}</dd>
</dl>
${Object.keys(run.settings ?? {}).length > 0 && settingsTable(run.method, run.settings, "Every setting of the solver in this run, with the defaults that were not changed.")}
</section>

<footer>
<p>To get this result again, open the project file in YPEA Studio and run this solver with the same base seed. The same seed gives the same run in the same version of the app.</p>
</footer>
</main>
</body>
</html>
`;
  return page.text;
}

/** The rows of a front that the report lists. The result file and the CSV of the front hold every row. */
const FRONT_ROWS = 200;

/** The result of a run with several objectives: its front, its indicators, and its solutions. */
function frontSection(project: Project, result: FrontResult): Markup {
  const objectives = objectivesOf(project), names = objectives.map((o, k) => objectiveName(o, k)), m = objectives.length;
  const { front, indicators } = result, found = front.feasible.some(Boolean);
  const ref = project.ref_point ?? result.derivedRefPoint;
  const facts = indicators && [
    ["Solutions measured", count(indicators.points)],
    ["Hypervolume", indicators.hypervolume === null ? "Not measured" : show(indicators.hypervolume)],
    ["Spacing", indicators.spacing === null ? "Not measured" : show(indicators.spacing)],
    ...(indicators.gd === null ? [] : [["GD", show(indicators.gd)], ["IGD", show(indicators.igd!)], ["GD+", show(indicators.gdPlus!)], ["IGD+", show(indicators.igdPlus!)]]),
  ];
  return html`<section>
<h2>Result</h2>
<p class="outcome">${result.status}.</p>
${!found && html`<p class="note warning"><strong>Not feasible:</strong> no solution of the front meets the constraints. The table lists the solutions that break them least.</p>`}
<dl class="facts">
<dt>Objectives</dt><dd>${objectives.map((o, k) => `${o.sense === "min" ? "minimize" : "maximize"} ${names[k]}${o.unit ? ` (${o.unit})` : ""}`).join(", ")}</dd>
<dt>Evaluations</dt><dd>${count(result.evaluations.used)} of ${count(result.evaluations.budget)}</dd>
<dt>Time</dt><dd>${time(result.timeMs)}</dd>
</dl>
<p class="note">This is one run of a randomized solver (${solverName(result.method)}) with a recorded seed (base seed ${result.seed.base}${result.seed.runIndex ? `, run ${result.seed.runIndex}` : ""}). A run with another seed can give a different front.</p>

<h3>Quality Indicators</h3>
<p>Measured as ypea measures them: only feasible solutions count, and every objective is minimized.${project.reference?.front ? " GD and IGD are distances to the true front, in the objectives' own units." : " The true front is not known, so GD and IGD are not measured."}${m > 3 ? " No hypervolume: Studio computes it exactly for 2 and 3 objectives only." : ""}</p>
${facts ? html`<dl class="facts">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : html`<p class="note">No indicator was measured.</p>`}
${m <= 3 && ref && html`<p class="meta">The reference point of the hypervolume is (${ref.map(show).join(", ")})${project.ref_point ? ", the project's own" : ", derived from this run's front: the worst value of each objective plus 10% of its range"}.${project.reference?.front ? " The objectives are scaled by the range of the true front." : ""}</p>`}
${m <= 3 && !ref && project.reference?.front && html`<p class="meta">The reference point of the hypervolume is the worst point of the true front plus a tenth of its range in each objective, with the objectives scaled by that range.</p>`}

<h3>Drawings</h3>
<div class="figures">
${frontCharts(project, result, "front-title")}
</div>

<h3>Solutions of the Front</h3>
<p>${count(front.objectives.length)} solutions that no other solution of the run dominates, sorted by ${names[0]}.${front.objectives.length > FRONT_ROWS ? ` The first ${count(FRONT_ROWS)} are listed. The CSV of the front holds them all.` : ""}</p>
<table>
<thead><tr><th scope="col">Solution</th>${names.map((n, k) => html`<th scope="col" class="num">${n}${objectives[k].unit && ` (${objectives[k].unit})`}</th>`)}<th scope="col">Feasible</th><th scope="col">Values</th></tr></thead>
<tbody>${front.objectives.slice(0, FRONT_ROWS).map((row, i) => html`<tr><th scope="row">${i}</th>${row.map((v) => html`<td class="num">${show(v)}</td>`)}<td>${front.feasible[i] ? "Yes" : "No"}</td><td>${project.variables.map((v) => html`<code>${v.name}</code> = ${valueOf(front.solutions[i][v.name])} `)}</td></tr>`)}</tbody>
</table>
</section>`;
}

/** The result of a run with one objective: the best solution, its constraints and its drawings. */
function resultSection(input: ReportInput, result: RunResult): Markup {
  const { project } = input;
  const { best, baseline, reference, seed } = result;
  const { sense, unit } = objectivesOf(project)[0];
  const feasible = best.feasible === true;
  // the rule "penalty": the best feasible solution, when the best breaks a constraint and another solution does not
  const other = !feasible && result.bestFeasible ? result.bestFeasible : undefined;
  // every constraint of the run, on or off. A result stored before that list existed has only the applied ones.
  const checks: (ConstraintSeen & { name?: string })[] = Array.isArray(best.checks) ? best.checks : (best.constraints ?? []);
  const off = checks.filter((k) => k.applied === false);
  let drawing: Markup | undefined;
  try {
    drawing = problemDrawing(project, best.solution, "drawing-title", input.curve);
  } catch {
    drawing = html`<p class="note">The drawing of the solution could not be made from the stored data.</p>`;
  }
  // computed again from the stored definition and solution, as the drawing is: it never stops the report
  const details = detailsOf(project, best.solution);

  return html`<section>
<h2>Result</h2>
<p class="outcome">${OUTCOME_WORDS[outcomeOf(reportedBest(result))]}.</p>
${!feasible && html`<p class="note warning"><strong>Not feasible:</strong> ${result.bestFeasible !== undefined ? "the solution below is the best by the penalized objective, and it breaks a constraint" : "the solution below is the candidate that breaks the constraints least"}. It is not a solution of the problem.${other ? " The best feasible solution follows it." : ""}</p>`}
${outcomeOf(best) === "not finite" && html`<p class="note warning"><strong>No result:</strong> no feasible candidate gave a finite objective value. ${NOT_FINITE} The solution below is not a result.</p>`}
${off.length > 0 && html`<p class="note warning"><strong>Not checked:</strong> ${off.length === 1 ? "one constraint was" : `${off.length} constraints were`} turned off in this run (${off.map((k) => `"${k.name}"`).join(", ")}). The result does not say whether ${off.length === 1 ? "it holds" : "they hold"}.</p>`}
<dl class="facts">
<dt>Objective (${sense === "min" ? "minimized" : "maximized"})</dt><dd class="value">${withUnit(best.objective, unit)}${!feasible && " (not feasible)"}${isNotFinite(best.objective) && ` ${NOT_FINITE}`}</dd>
${baseline && html`<dt>Baseline: ${baseline.label}</dt><dd>${withUnit(baseline.objective, unit)}${baseline.feasible === false && " (it breaks a constraint)"}${isNotFinite(baseline.objective) && ` ${NOT_FINITE}`}</dd>
<dt>Difference from the baseline</dt><dd>${difference(best.objective, baseline, sense, feasible, unit)}</dd>`}
${reference && html`<dt>Reference solution: ${reference.label ?? "reference"}</dt><dd>${withUnit(reference.objective, unit)}${reference.feasible === false && " (it breaks a constraint)"}${isNotFinite(reference.objective) && ` ${NOT_FINITE}`}</dd>
<dt>Difference from the reference solution</dt><dd>${difference(best.objective, reference, sense, feasible, unit)}</dd>`}
<dt>Evaluations</dt><dd>${count(result.evaluations.used)} of ${count(result.evaluations.budget)}</dd>
<dt>Time</dt><dd>${time(result.timeMs)}</dd>
</dl>
${other && html`<h3>Best Feasible Solution</h3>
<dl class="facts">
<dt>Objective (${sense === "min" ? "minimized" : "maximized"})</dt><dd class="value">${withUnit(other.objective, unit)}${isNotFinite(other.objective) && ` ${NOT_FINITE}`}</dd>
${baseline && html`<dt>Difference from the baseline</dt><dd>${difference(other.objective, baseline, sense, true, unit)}</dd>`}
${project.variables.map((v) => html`<dt><code>${v.name}</code></dt><dd>${tensorShape(v) ? `${tensorShape(v)!.map(count).join(" by ")} values` : valueOf(other.solution[v.name])}${"unit" in v && v.unit && ` ${v.unit}`}</dd>`)}
</dl>`}
${result.bestFeasible === null && html`<p class="note">No solution of this run was feasible.</p>`}
<p class="note">This is one run of a randomized solver (${solverName(result.method)}) with a recorded seed (base seed ${seed.base}${seed.runIndex ? `, run ${seed.runIndex}` : ""}). A run with another seed can give a different answer.</p>

${checks.length > 0 && html`<h3>Constraints</h3>
<table>
<thead><tr><th scope="col">Constraint</th><th scope="col">Value</th><th scope="col">Limit</th><th scope="col">Rule</th><th scope="col">Holds</th><th scope="col">Breach</th></tr></thead>
<tbody>${checks.map((k) => html`<tr><th scope="row">${k.name}</th><td>${withUnit(k.left, k.unit)}</td><td>${OP_WORDS[k.op] ?? k.op} ${withUnit(k.right, k.unit)}</td><td>${ruleWords(k)}</td>${k.applied === false
    ? html`<td class="off">Off, not checked</td><td></td>`
    : html`<td class="${k.satisfied === true ? "holds" : "broken"}">${k.satisfied === true ? "Yes" : "No, broken"}</td><td>${breach(k)}</td>`}</tr>`)}</tbody>
</table>
<p class="meta">A breach is the difference between the two sides in the constraint's own unit, and as a percentage of the limit unless the limit is 0.</p>`}

<h3>Solution</h3>
<table>
<thead><tr><th scope="col">Variable</th><th scope="col">Value</th><th scope="col">Unit</th></tr></thead>
<tbody>${project.variables.map((v) => html`<tr><th scope="row"><code>${v.name}</code></th><td>${tensorShape(v) ? `${tensorShape(v)!.map(count).join(" by ")} values, listed below` : valueOf(best.solution[v.name])}</td><td>${"unit" in v && v.unit}</td></tr>`)}</tbody>
</table>
${project.variables.filter((v) => tensorShape(v)).map((v) => dataTable({ name: v.name, kind: "tensor", shape: tensorShape(v)!, values: [best.solution[v.name]].flat(Infinity) as number[], unit: "unit" in v ? v.unit : undefined }))}

<h3>Drawings</h3>
<div class="figures">
${drawing}
${historyChart(result, unit, "history-title")}
</div>
${details && detailsPart(details, "details-title")}
</section>`;
}

/** What an experiment report reads: the definition, the summary, and what ran. */
export interface ExperimentReportInput {
  /** The definition that every run used. Its own `run` is not read. */
  project: Project;
  comparison: DescribedComparison;
  /** Several objectives: every indicator compared, which the report shows instead of `comparison`. */
  fronts?: DescribedFronts;
  /** Each solver as it ran: its name, algorithm, settings, base seed and the seed of every run. */
  ran: { name: string; method: string; settings: Record<string, unknown>; seed: number; seeds: number[]; reference?: boolean }[];
  finished?: number | string | Date;
  versions: { app: string; ypeaTested: string };
  /** The number of the experiment in its project. */
  number?: number;
  charts?: ReportInput["charts"];
}

/** The report of an experiment as the text of one HTML document: its numbers, charts and tests, what ran, and the definition. */
export function experimentReportHtml(input: ExperimentReportInput): string {
  const { project, comparison, ran } = input;
  const name = project.name || "Untitled project", finished = dateText(input.finished);
  const title = input.number ? `Experiment ${input.number}` : "Experiment";
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${name}: ${title.toLowerCase()} report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
<h1>${name}</h1>
${project.description && html`<p class="lead">${project.description}</p>`}
<p class="meta">Report of ${title}: ${ran.length === 1 ? "one solver" : `${count(ran.length)} solvers`}, each run ${count(ran[0]?.seeds.length ?? 0)} ${ran[0]?.seeds.length === 1 ? "time" : "times"}. ${finished ? `It finished on ${finished}.` : "The date was not recorded."} Made with YPEA Studio ${input.versions.app}, whose exports are tested with ypea ${input.versions.ypeaTested}.</p>
</header>

${input.fronts ? frontsSections(input.fronts, input.charts) : comparisonSection(comparison, input.charts)}

<section>
<h2>What Ran</h2>
<p>Run k of a solver has the seed derived from its base seed and k, so every run can be repeated alone, in the app or with the experiment's Python script.</p>
${ran.map((e) => html`<h3>${e.name}</h3>
<dl class="facts">
<dt>Algorithm</dt><dd>${solverName(e.method)} (<code>${e.method}</code>)</dd>
<dt>Budget</dt><dd>${count(comparison.budget)} evaluations</dd>
<dt>Base seed</dt><dd>${e.seed}${e.reference ? ", the base seed of the first chosen solver: Random Search was added by the experiment as a reference" : ""}</dd>
<dt>Seeds of runs 0 to ${e.seeds.length - 1}</dt><dd>${e.seeds.join(", ")}</dd>
</dl>
${Object.keys(e.settings).length > 0 && settingsTable(e.method, e.settings, `Every setting of ${e.name}, with the defaults that were not changed.`)}`)}
</section>

<section class="definition">
<h2>Definition</h2>
<p>This is the project as it was when the experiment started. Every run used it.</p>
${definitionParts(project)}
</section>

<footer>
<p>To get these runs again, open the project file in YPEA Studio and run the same solvers with the same base seeds and budget, or run the experiment's Python script with ypea ${input.versions.ypeaTested}.</p>
</footer>
</main>
</body>
</html>
`.text;
}
