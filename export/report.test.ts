import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { summarize } from "../engine/compare.ts";
import { METHODS } from "../engine/methods/index.ts";
import { detailsOf, parseProject, type Project } from "../engine/project.ts";
import { deriveSeed } from "../engine/rng.ts";
import { runProject } from "../engine/run.ts";
import { historyFigure } from "./figures/build.ts";
import { describe, gapToReference } from "./data.ts";
import { testsOf } from "./stats.ts";
import { dateText, escapeHtml, html, show } from "./report-html.ts";
import { detailsPart } from "./report-drawings.ts";
import { breach, difference, experimentReportHtml, NOT_FINITE, OUTCOME_WORDS, outcomeOf, reportHtml, ruleWords } from "./report.ts";
const linefit = JSON.parse(readFileSync(new URL("../examples/linefit.json", import.meta.url), "utf8"));

const examples = new URL("../examples/", import.meta.url);
const names = readdirSync(examples).filter((f) => f.endsWith(".json"));
const example = (file: string) => parseProject(JSON.parse(readFileSync(new URL(file, examples), "utf8")));
const quick = (project: Project, budget = 400): Project => ({ ...project, run: { ...project.run, budget } });
const runs = (name: string, project: Project, count = 3) => ({ name, project, results: Array.from({ length: count }, (_, runIndex) => runProject(project, { runIndex })) });
const withSolver = (project: Project, method: string): Project => ({ ...project, run: { method, settings: {}, budget: project.run.budget, seed: project.run.seed } });

const TAGS = new Set("!doctype html head meta title style body main header section footer h1 h2 h3 p dl dt dd table caption thead tbody tr th td code pre ul li figure figcaption div svg g line text path circle rect strong".split(" "));
const ATTRIBUTES = new Set("lang charset name content http-equiv class id scope colspan viewBox role aria-labelledby aria-hidden x y x1 x2 y1 y2 cx cy r rx width height d transform text-anchor stroke-dasharray fill stroke stroke-width stroke-linecap stroke-linejoin fill-opacity paint-order font-size font-family font-weight data-series data-tick data-mark".split(" "));
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`;

/**
 * Checks that a page cannot run script or load anything, whatever text it was made from: every
 * tag is one the report writes, with attributes the report writes, and none of them can hold
 * an address or a handler. Returns the tags.
 */
function assertInert(page: string): string[] {
  assert.doesNotMatch(page, /<script/i);
  assert.equal(page.match(/<style/gi)?.length, 1, "one style block");
  assert.equal(page.match(/<\/style/gi)?.length, 1, "which is closed once");
  const style = page.slice(page.indexOf("<style>") + "<style>".length, page.indexOf("</style>"));
  assert.doesNotMatch(style, /url\(|@import|expression\(|<|http/i);
  const body = page.replace(style, "");
  const tags = body.match(/<[^>]*>/g) ?? [];
  // outside the tags there is no raw angle bracket at all
  assert.doesNotMatch(body.replace(/<[^>]*>/g, ""), /[<>]/);
  for (const tag of tags) {
    const inner = tag.slice(1, -1).replace(/^\//, "").replace(/\/$/, "");
    const name = inner.split(/\s/)[0];
    assert.ok(TAGS.has(name), `tag ${tag}`);
    const rest = inner.slice(name.length).replace(/\s([\w:-]+)="[^"]*"/g, (_, attribute) => {
      assert.ok(ATTRIBUTES.has(attribute), `attribute ${attribute} in ${tag}`);
      assert.doesNotMatch(attribute, /^on/i);
      return "";
    });
    assert.equal(rest.trim(), name === "!doctype" ? "html" : "", `nothing else in ${tag}`);
    // the policy tag is compared letter by letter below, and its "style-src" is not an address
    if (tag !== POLICY) assert.doesNotMatch(tag, /javascript:|https?:|\/\/|data:|\bsrc\b|\bhref\b|\bstyle=/i);
  }
  // the one policy of the page forbids scripts and every request
  assert.equal(tags.filter((tag) => tag === POLICY).length, 1);
  assert.equal(tags.filter((tag) => /http-equiv/i.test(tag)).length, 1);
  return tags;
}

for (const file of names) {
  test(`${file}: the report holds the result and what produced it`, () => {
    const project = quick(example(file)), result = runProject(project);
    const page = reportHtml({ project, result, finished: new Date(2026, 10, 26, 9, 5) });
    assertInert(page);
    // no address at all: the only "http" is the name of the policy attribute
    assert.equal(page.replace("http-equiv", "").includes("http"), false);
    assert.doesNotMatch(page, /undefined|NaN|\[object|no number/);
    assert.ok(page.startsWith("<!doctype html>"));
    const has = (text: string) => assert.ok(page.includes(escapeHtml(text)), `the report says: ${text}`);

    has(project.name);
    if (project.description) has(project.description);
    has("The run finished on November 26, 2026, 09:05.");
    has(`Made with YPEA Studio ${result.versions.app}, whose exports are tested with ypea ${result.versions.ypeaTested}.`);
    // the five things a result states
    has(`${result.status}.`);
    for (const v of project.variables) has(v.name);
    for (const c of result.best.constraints) has(c.name);
    assert.equal(page.includes("<h3>Constraints</h3>\n<table>\n<thead><tr><th scope=\"col\">Constraint</th><th scope=\"col\">Value</th>"), result.best.constraints.length > 0);
    assert.equal(page.includes("Baseline: "), result.baseline !== undefined);
    assert.equal(page.includes("Difference from the baseline"), result.baseline !== undefined);
    assert.equal(page.includes("Reference solution: "), result.reference !== undefined);
    assert.equal(page.includes("Difference from the reference solution"), result.reference !== undefined);
    assert.ok(page.includes("<dt>Evaluations</dt><dd>400 of 400</dd>"));
    assert.match(page, /<dt>Time<\/dt><dd>\d+(\.\d)? m?s<\/dd>/);
    // one run, with its seed
    has(`This is one run of a randomized solver (${METHODS[project.run.method].name}) with a recorded seed (base seed ${project.run.seed}).`);
    // the definition and the experiment
    has(project.objective.source);
    for (const c of project.constraints ?? []) has(`${c.left} ${c.op} ${c.right}`);
    if (project.functions) has(project.functions);
    for (const t of project.data ?? []) has(t.name);
    for (const key of Object.keys(result.settings)) has(key);
    has("400 evaluations");
    assert.ok(page.includes(`<dd>${deriveSeed(project.run.seed, 0)}</dd>`));
    // drawings: the history always, the drawing of the solution when the project has a view, and a chart for each list of details
    const details = detailsOf(project, result.best.solution), lists = details && "details" in details ? details.details.filter((d) => Array.isArray(d.value)).length : 0;
    if (details && "details" in details) for (const d of details.details) has(d.name);
    assert.equal(page.includes("<h3>Details</h3>"), details !== undefined);
    const pictures = page.match(/<svg /g)?.length ?? 0;
    assert.equal(pictures, (project.view ? 2 : 1) + lists);
    assert.equal(page.match(/<svg viewBox="0 0 440 [\d.]+" role="img" aria-labelledby="[\w-]+" font-size="12" font-family="[^"]+"><title id="[\w-]+">[^<]+<\/title><rect width="440" height="[\d.]+" fill="#ffffff"\/>/g)?.length, pictures, "every picture has its words");
    assert.equal(page.match(/<figcaption>/g)?.length, pictures);
    // the same input gives the same text
    assert.equal(reportHtml({ project, result, finished: new Date(2026, 10, 26, 9, 5) }), page);
  });
}

test("data tables show their size and up to 50 rows", () => {
  const project = quick(example("tsp.json")), page = reportHtml({ project, result: runProject(project) });
  const cities = project.data!.find((t) => t.kind === "columns")!, distance = project.data!.find((t) => t.kind === "matrix")!;
  const rows = (cities as any).columns[0].values.length;
  // 30 cities: every row is shown, and of the 30 by 30 table of distances the first 8 columns
  assert.equal(rows, 30);
  assert.ok(page.includes(`</code>: ${rows} rows and 2 columns. All of it is shown.`));
  assert.ok(page.includes(`a table of ${(distance as any).values.length} rows by ${(distance as any).values.length} columns`));
  assert.ok(page.includes(`The first ${rows} rows and 8 columns are shown.`));
  assert.ok(page.includes("The date of the run was not recorded."));
  // 70 rows: the first 50
  const long = parseProject({
    format: "ypea-studio-project", version: 1, name: "Long",
    data: [{ name: "t", kind: "columns", columns: [{ name: "a", values: Array.from({ length: 70 }, (_, i) => i) }] }],
    variables: [{ name: "x", type: "real", shape: [], lb: 0, ub: 1 }],
    objective: { sense: "min", source: "x * a[0]" },
    run: { method: "random", settings: {}, budget: 50, seed: 1 },
  });
  const longPage = reportHtml({ project: long, result: runProject(long) });
  assert.ok(longPage.includes("</code>: 70 rows and 1 column. The first 50 rows are shown."));
  assert.equal(longPage.match(/<tr><th scope="row" class="num">\d+<\/th><td class="num">/g)?.length, 50);
  assert.ok(page.length < 120_000, "not thousands of rows");
});

test("a vector and a number are listed with the data", () => {
  const project = parseProject({
    format: "ypea-studio-project", version: 1, name: "Vector and number",
    data: [{ name: "w", kind: "vector", unit: "kg", values: [1, 2, 3, 4, 5, 6, 7] }, { name: "rate", kind: "number", unit: "1/year", value: 0.25 }],
    variables: [{ name: "x", type: "real", shape: [7], lb: 0, ub: 1 }],
    objective: { sense: "min", source: "sum(w * x) * rate" },
    run: { method: "random", settings: {}, budget: 50, seed: 1 },
  });
  const page = reportHtml({ project, result: runProject(project) });
  assert.ok(page.includes("<code>w</code>: a vector of 7 values, in kg. All of it is shown."));
  assert.ok(page.includes("<p>Number <code>rate</code>: 0.25 1/year.</p>"));
});

test("a tensor is listed with the data, one row for each value with its positions", () => {
  const project = parseProject({
    format: "ypea-studio-project", version: 1, name: "Tensor",
    data: [{ name: "c", kind: "tensor", unit: "$", shape: [2, 3, 2], values: [0, 1, 10, 11, 20, 21, 100, 101, 110, 111, 120, 121] }],
    variables: [{ name: "x", type: "integer", shape: [3], lb: 0, ub: 1 }],
    objective: { sense: "min", source: "c[x[0], x[1], x[2]]" },
    run: { method: "random", settings: {}, budget: 50, seed: 1 },
  });
  const page = reportHtml({ project, result: runProject(project) });
  assert.ok(page.includes("<code>c</code>: a tensor of 2 by 3 by 2 values, in $, one row for each value. All of it is shown."));
  assert.ok(page.includes('<th scope="col" class="num">Axis 2</th>'));
  // the value at positions 1, 2, 1 is the last one
  assert.ok(page.includes('<tr><td class="num">1</td><td class="num">2</td><td class="num">1</td><td class="num">121</td></tr>'), page);
});

test("a variable of three axes is listed below the solution as a tensor is, one row for each value with its positions", () => {
  const project = parseProject({
    format: "ypea-studio-project", version: 1, name: "Variable of three axes",
    variables: [{ name: "x", type: "integer", shape: [2, 1, 2], lb: 0, ub: 9, unit: "units" }],
    objective: { sense: "min", source: "x[0, 0, 0] + 2 * x[1, 0, 1]" },
    run: { method: "random", settings: {}, budget: 20, seed: 1 },
  });
  const result = runProject(project), last = [result.best.solution.x].flat(Infinity).at(-1);
  const page = reportHtml({ project, result });
  assert.ok(page.includes("<td>2 by 1 by 2 values, listed below</td>"), page);
  assert.ok(page.includes("<code>x</code>: a tensor of 2 by 1 by 2 values, in units, one row for each value. All of it is shown."));
  assert.ok(page.includes(`<tr><td class="num">1</td><td class="num">0</td><td class="num">1</td><td class="num">${last}</td></tr>`), page);
});

test("the baseline and the reference are told apart, and a percent appears only when it means something", () => {
  const project = quick(example("linefit.json")), run = runProject(project);
  // hand-set values, so that the wording is checked and not the tuning of an example
  const page = (objective: number, baseline: number, reference: number, feasible = true, baselineFeasible = true) => {
    const result = {
      ...run,
      best: { ...run.best, objective, feasible },
      baseline: { label: "Current settings", objective: baseline, feasible: baselineFeasible, difference: objective - baseline },
      reference: { label: "Least-squares line", objective: reference, feasible: true, difference: objective - reference },
    };
    const text = reportHtml({ project, result });
    return text.slice(text.indexOf("<main>"));
  };
  const lower = page(10, 40, 10);
  assert.ok(lower.includes("<dt>Baseline: Current settings</dt><dd>40 kPa^2</dd>\n<dt>Difference from the baseline</dt><dd>-30 kPa^2 (75% lower), which is better</dd>"));
  assert.ok(lower.includes("<dt>Reference solution: Least-squares line</dt><dd>10 kPa^2</dd>\n<dt>Difference from the reference solution</dt><dd>None: the two values agree</dd>"));
  assert.ok(page(50, 40, 10).includes("<dd>10 kPa^2 (25% higher), which is worse</dd>"));
  // a comparison value of zero, and values of opposite signs: no percent
  const zero = page(2, 0, -4);
  assert.ok(zero.includes("<dd>2 kPa^2, which is worse</dd>"));
  assert.ok(zero.includes("<dd>6 kPa^2, which is worse</dd>"));
  assert.doesNotMatch(zero, /%/);
  // no verdict for a result that is not feasible, or against a baseline that breaks a constraint
  const broken = page(10, 40, 20, false);
  assert.ok(broken.includes("<dd>-30 kPa^2 (75% lower)</dd>"));
  assert.ok(broken.includes("<dd>-10 kPa^2 (50% lower)</dd>"));
  assert.doesNotMatch(broken, /which is (better|worse)/);
  const against = page(10, 40, 20, true, false);
  assert.ok(against.includes("<dd>40 kPa^2 (it breaks a constraint)</dd>"));
  assert.ok(against.includes("<dd>-30 kPa^2 (75% lower)</dd>"));
  assert.ok(against.includes("<dd>-10 kPa^2 (50% lower), which is better</dd>"));
});

test("a result that is not feasible says so, in words", () => {
  const knapsack = quick(example("knapsack.json"));
  const project: Project = { ...knapsack, constraints: [...knapsack.constraints!, { name: "Impossible", left: "sum(take)", op: "<=", right: "-1" }] };
  const result = runProject(project), page = reportHtml({ project, result });
  assertInert(page);
  assert.equal(result.best.feasible, false);
  assert.ok(page.includes(`<p class="outcome">No feasible solution found.</p>`));
  assert.ok(page.includes("<strong>Not feasible:</strong> the solution below is the candidate that breaks the constraints least."));
  assert.ok(page.includes("(not feasible)</dd>"));
  assert.ok(page.includes(`<td class="broken">No, broken</td>`));
  assert.doesNotMatch(page, /Best feasible solution found/);
  // the history of such a run holds no results, and the chart says it
  assert.ok(page.includes("No candidate was feasible during this run. The whole line is dashed"));
  // one line only, the dashed gray one, and the legend names it
  assert.equal(page.match(/<path fill="none" stroke="#2f5fbf"/g), null);
  assert.match(page, /<path fill="none" stroke="#475569" stroke-width="1.8" stroke-dasharray="6.66 2.88" d="M/);
  assert.ok(page.includes(">Not a result: breaks a constraint</text>"));
});

test("with a comparison: the table and the charts, with the count of feasible runs beside the numbers", () => {
  const knapsack = quick(example("knapsack.json"), 300);
  const impossible: Project = { ...knapsack, constraints: [...knapsack.constraints!, { name: "Impossible", left: "sum(take)", op: "<=", right: "-1" }] };
  const own = runs("Own solver", knapsack), comparison = describe([own, runs("Random search", withSolver(knapsack, "random"))]);
  const page = reportHtml({ project: knapsack, result: own.results[0], comparison });
  assertInert(page);
  assert.ok(page.includes("<h2>Experiment</h2>"));
  assert.ok(page.includes("Every solver was run 3 times, each run with its own seed and with the same budget of 300 evaluations."));
  for (const e of comparison.experiments) {
    assert.ok(page.includes(`<th scope="row">${e.name}</th>\n<td>${METHODS[e.method].name}</td>\n<td class="num">${e.feasibleRuns} of 3</td>\n<td class="num">300</td>`));
    // the columns of the table in the app: best, median, mean, standard deviation, worst, quartiles
    const s = e.spread!, o = e.objective!, sd = s.sd === undefined ? "One run" : show(s.sd);
    assert.ok(page.includes([o.best, o.median, s.mean].map((v) => `<td class="num">${show(v)}</td>`).join("") + `<td class="num">${sd}</td><td class="num">${show(s.worst)}</td><td class="num">${show(o.q1)} to ${show(o.q3)}</td>`), e.name);
    // the gap of the median to the reference, which the knapsack has
    assert.ok(page.includes(`<td class="num">${show(o.q1)} to ${show(o.q3)}</td><td class="num">${show(gapToReference(o.median, comparison.reference!, comparison.sense))}</td>`), e.name);
    assert.ok(page.includes(`${e.name}: the median went from`) && page.includes(`${e.name}: 3 counted runs, lowest`), e.name);
  }
  assert.ok(comparison.reference !== undefined && page.includes("Gap to reference ($)"));
  // the drawing, the history, then the four charts of the experiment
  assert.equal(page.match(/<svg /g)?.length, 6);
  // the tests are in their own part, with the test named and SciPy's rule for the p-value
  const at = page.indexOf("<h3>Statistical tests</h3>"), tests = testsOf(comparison);
  assert.ok(at > 0 && page.includes("Wilcoxon rank-sum test (Mann-Whitney U), two-sided"));
  comparison.experiments.forEach((e, i) => {
    if (i !== tests.best) assert.ok(page.includes(`<td class="num">${show(tests.tests[i]!.u)}</td><td class="num">${show(Number(tests.tests[i]!.p.toPrecision(4)))}</td><td>Exact</td>`), e.name);
  });
  // before that part, no verdict of any kind
  assert.doesNotMatch(page.slice(0, at).replace("and name no winner", ""), /winner|significan|p-value|p =|outperform|wins\b|ranked|rank\b/i);
  assert.equal(reportHtml({ project: knapsack, result: own.results[0] }).includes("<h2>Experiment</h2>"), false);

  const none = describe([runs("Never feasible", impossible)]);
  const empty = reportHtml({ project: impossible, result: runProject(impossible), comparison: none });
  assert.ok(empty.includes(`<td class="num">0 of 3</td>\n<td class="num">300</td>\n<td colspan="7">No numbers, because no run was feasible with a finite value</td>`));
  assert.ok(empty.includes("No solver has a counted run, so there is no chart."));
  assert.equal(empty.includes("<h3>Statistical tests</h3>"), false);
});

test("the history of a run is two lines: results, and values of candidates that break a constraint", () => {
  // a knapsack that must carry at least 15 items within 50 kg cannot be done, so no value of the run is a result
  const knapsack = example("knapsack.json");
  const never = runProject(quick({ ...knapsack, constraints: [...knapsack.constraints!, { name: "At least 15 items", left: "sum(take)", op: ">=", right: "15" }] }));
  // the two lines of a chart: the accent line of results, and the dashed gray line of the rest
  const lines = (figure: NonNullable<ReturnType<typeof historyFigure>>) => ["accent", "muted"].map((stroke) => figure.shapes.some((shape) => shape.kind === "path" && shape.stroke === stroke && shape.d.startsWith("M")));
  const dashed = historyFigure(never, "$")!;
  assert.equal(never.best.feasible, false);
  assert.deepEqual(lines(dashed), [false, true]);
  assert.match(dashed.words, /No candidate was feasible during this run\. The whole line is dashed/);
  // a run without constraints is all results, and its words end after the two values
  const free = historyFigure(runProject(quick(example("benchmark.json"))), undefined)!;
  assert.deepEqual(lines(free), [true, false]);
  assert.match(free.words, /^The best value went from \S+ after 4 evaluations to \S+ after 400\.$/);
  assert.equal(free.probes!.length, 100);
  // too few values is no chart
  assert.equal(historyFigure({ ...never, history: { nfe: [1], best: [2] } }, undefined), undefined);
});

test("better and worse are said only of two feasible solutions", () => {
  const other = { objective: 10, difference: -2, feasible: true };
  assert.equal(difference(8, other, "min", true, "km"), "-2 km (20% lower), which is better");
  assert.equal(difference(8, other, "max", true, "km"), "-2 km (20% lower), which is worse");
  assert.equal(difference(8, other, "min", false, "km"), "-2 km (20% lower)");
  assert.equal(difference(8, { ...other, feasible: false }, "min", true, "km"), "-2 km (20% lower)");
  assert.equal(difference(10, { ...other, difference: 0 }, "min", true), "None: the two values agree");
});

test("a value that is not finite is not comparable, and a run is a success only with a finite objective", () => {
  const not = "Not comparable: a value is not a finite number";
  // the case of the scenario walk: a baseline of -Infinity against 10.74 was called "the two values agree"
  assert.equal(difference(10.74, { objective: -Infinity, difference: Infinity }, "min", true), not);
  assert.equal(difference(Infinity, { objective: NaN, difference: NaN }, "min", true), not);
  assert.equal(difference(Infinity, { objective: 10, difference: Infinity }, "min", true), not);
  assert.equal(difference(10, { objective: null, difference: null }, "min", true), "Not available");
  assert.equal(outcomeOf({ feasible: true, objective: 617 }), "found");
  assert.equal(outcomeOf({ feasible: true, objective: Infinity }), "not finite");
  assert.equal(outcomeOf({ feasible: true, objective: NaN }), "not finite");
  assert.equal(outcomeOf({ feasible: false, objective: Infinity }), "infeasible");
  const project = parseProject({ ...linefit, objective: { ...linefit.objective, source: "ops.log(-1 - offset * offset)" } });
  const result = runProject(project);
  assert.equal(result.status, OUTCOME_WORDS["not finite"]);
  const page = reportHtml({ project, result });
  assert.ok(page.includes(`<p class="outcome">No finite objective value was found.</p>`));
  assert.ok(page.includes(NOT_FINITE));
  assert.doesNotMatch(page, /the two values agree/);
});

test("a breach is phrased in the unit, with a percentage of the limit unless the limit is zero", () => {
  const seen = (op: string, left: unknown, right: unknown, more: object = {}) => breach({ op, left, right, unit: "kg", ...more });
  assert.equal(seen("<=", 53, 50), "Over by 3 kg (6% of the limit)");
  assert.equal(seen(">=", 3, 5), "Short by 2 kg (40% of the limit)");
  assert.equal(seen("==", 4.5, 5), "Apart by 0.5 kg (10% of the limit)");
  assert.equal(seen("==", 5.5, 5), "Apart by 0.5 kg (10% of the limit)");
  assert.equal(seen(">=", -8, -5), "Short by 3 kg (60% of the limit)");
  assert.equal(breach({ op: "<=", left: 1234.5678, right: 1000 }), "Over by 234.568 (23.5% of the limit)");
  // no percentage of a limit of zero
  assert.equal(seen("<=", 3, 0), "Over by 3 kg");
  assert.equal(seen("==", -0.25, 0, { relativeTolerance: 0.5 }), "Apart by 0.25 kg");
  // the words give the difference between the sides, also when a tolerance covers a part of it
  assert.equal(seen("==", 5.5, 5, { tolerance: 0.25, relativeTolerance: 0.01 }), "Apart by 0.5 kg (10% of the limit)");
  // nothing to say when it holds
  for (const [op, left, right, more] of [["<=", 48, 50], [">=", 5, 5], ["==", 5, 5], ["==", 5.2, 5, { tolerance: 0.25 }], ["==", 5.2, 5, { relativeTolerance: 0.05 }], ["<=", -Infinity, 5]] as const) {
    assert.equal(seen(op, left, right, more), "None", `${left} ${op} ${right}`);
  }
  // a constraint that was off was not checked, whatever its sides are
  assert.equal(seen("<=", 53, 50, { applied: false }), "Not checked: the constraint was off");
  assert.equal(seen("<=", 48, 50, { applied: false, satisfied: true }), "Not checked: the constraint was off");
  // the verdict of the result is taken as it is, and a stored result without the newer fields is read by the rule
  assert.equal(seen("<=", 53, 50, { satisfied: false, applied: true, excess: 3, difference: 3, differencePercent: 6 }), "Over by 3 kg (6% of the limit)");
  assert.equal(seen("==", 5.2, 5, { tolerance: 0.25, satisfied: true }), "None");
  assert.equal(seen("==", 5.2, 5, { tolerance: 0.1, satisfied: false }), "Apart by 0.2 kg (4% of the limit)");
  // a side that is not a number: JSON stores it as null, and null must not count as 0
  for (const [left, right] of [[null, 50], [53, null], [NaN, 50], [Infinity, 50], ["53", 50], [undefined, undefined]]) {
    assert.equal(seen("<=", left, right, { satisfied: false }), "Not available: a side is not a number");
    assert.equal(seen("<=", left, right), "Not available: a side is not a number");
  }
  // a limit of infinity is a limit that holds
  assert.equal(seen("<=", 53, Infinity), "None");
  assert.equal(seen(">=", 53, Infinity), "Not available: a side is not a number");
});

test("the rule of a constraint is said in words, with both tolerance values", () => {
  assert.equal(ruleWords({ op: "<=" }), "Exact");
  assert.equal(ruleWords({ op: ">=", tolerance: 0, relativeTolerance: 0 }), "Exact");
  assert.equal(ruleWords({ op: "==" }), "Exact");
  assert.equal(ruleWords({ op: "==", tolerance: 0, relativeTolerance: 0 }), "Exact");
  assert.equal(ruleWords({ op: "==", tolerance: 0.05, unit: "kg" }), "The two sides may differ by 0.05 kg (tolerance 0.05, relative tolerance 0)");
  assert.equal(ruleWords({ op: "==", relativeTolerance: 0.001 }), "The two sides may differ by 0.1% of the size of the right side (tolerance 0, relative tolerance 0.001)");
  assert.equal(ruleWords({ op: "==", tolerance: 0.05, relativeTolerance: 0.01, unit: "kg" }), "The two sides may differ by 0.05 kg plus 1% of the size of the right side (tolerance 0.05, relative tolerance 0.01)");
  // the values are given as they are stored, not rounded
  assert.match(ruleWords({ op: "==", tolerance: 0.1 + 0.2, relativeTolerance: 1 / 3 }), /\(tolerance 0\.30000000000000004, relative tolerance 0\.3333333333333333\)$/);
  // for one solution: a relative tolerance on a right side of zero adds nothing, and the words say so
  assert.equal(ruleWords({ op: "==", relativeTolerance: 0.01, right: 0 }), "The two sides may differ by 1% of the size of the right side (tolerance 0, relative tolerance 0.01). The right side is 0 here, so the relative tolerance adds nothing");
  assert.doesNotMatch(ruleWords({ op: "==", relativeTolerance: 0.01, right: 4 }), /adds nothing/);
  // only "equal to" has tolerances, and a value that is not a number counts as none
  assert.equal(ruleWords({ op: "<=", tolerance: 0.5, relativeTolerance: 0.5 }), "Exact");
  assert.equal(ruleWords({ op: "==", tolerance: "<b>", relativeTolerance: null }), "Exact");
});

test("the report states the rule, whether each constraint was on, both sides and the breach", () => {
  const knapsack = quick(example("knapsack.json"));
  const project = parseProject(JSON.parse(JSON.stringify({ ...knapsack, constraints: [
    ...knapsack.constraints!,
    { name: "Seven items", left: "sum(take)", op: "==", right: "7", unit: "items", tolerance: 1, relative_tolerance: 0.01 },
    { name: "Even count", left: "sum(take) - 2 * ops.floor(sum(take) / 2)", op: "==", right: "0", relative_tolerance: 0.5 },
    { name: "Impossible", left: "sum(take)", op: "<=", right: "-1", unit: "items" },
    { name: "Switched off", left: "sum(take)", op: ">=", right: "40", unit: "items", enabled: false },
  ] })));
  const result = runProject(project), page = reportHtml({ project, result });
  assertInert(page);
  assert.doesNotMatch(page, /undefined|NaN|\[object|no number/);
  const [weight, seven, even, impossible, off] = result.best.checks;
  assert.deepEqual(result.best.checks.map((c) => [c.applied, c.satisfied]), [[true, true], [true, true], [true, true], [true, false], [false, undefined]]);
  // every constraint, on or off, with both sides, its rule, and the breach in the unit and as a percentage
  const row = (cells: string) => assert.ok(page.includes(cells), `the report has the row: ${cells}`);
  row(`<tr><th scope="row">Total weight</th><td>${weight.left} kg</td><td>at most 50 kg</td><td>Exact</td><td class="holds">Yes</td><td>None</td></tr>`);
  row(`<tr><th scope="row">Seven items</th><td>${seven.left} items</td><td>equal to 7 items</td><td>The two sides may differ by 1 items plus 1% of the size of the right side (tolerance 1, relative tolerance 0.01)</td><td class="holds">Yes</td><td>None</td></tr>`);
  row(`<tr><th scope="row">Even count</th><td>0</td><td>equal to 0</td><td>The two sides may differ by 50% of the size of the right side (tolerance 0, relative tolerance 0.5). The right side is 0 here, so the relative tolerance adds nothing</td><td class="holds">Yes</td><td>None</td></tr>`);
  row(`<tr><th scope="row">Impossible</th><td>${impossible.left} items</td><td>at most -1 items</td><td>Exact</td><td class="broken">No, broken</td><td>Over by ${impossible.left + 1} items (${Number(((impossible.left + 1) * 100).toPrecision(3))}% of the limit)</td></tr>`);
  row(`<tr><th scope="row">Switched off</th><td>${off.left} items</td><td>at least 40 items</td><td>Exact</td><td class="off">Off, not checked</td><td></td></tr>`);
  // the constraint that was off is named at the top of the result, and it carries no verdict anywhere
  assert.ok(page.includes(`<p class="note warning"><strong>Not checked:</strong> one constraint was turned off in this run (&quot;Switched off&quot;). The result does not say whether it holds.</p>`));
  assert.equal(page.match(/class="(holds|broken)"/g)?.length, 4);
  // the definition: the rule with both values, on or off, and a scale only for a constraint that was on
  row(`<tr><th scope="row">Seven items</th><td><code>sum(take) == 7</code></td><td>items</td><td>The two sides may differ by 1 items plus 1% of the size of the right side (tolerance 1, relative tolerance 0.01)</td><td>On</td><td>${Number(result.scales[1]!.toPrecision(6))}</td></tr>`);
  row(`<tr><th scope="row">Switched off</th><td><code>sum(take) &gt;= 40</code></td><td>items</td><td>Exact</td><td>Off, not checked</td><td>Not used</td></tr>`);
  assert.ok(page.includes("it holds when the two sides differ by no more than its tolerance plus its relative tolerance times the size of the right side."));
  assert.ok(page.includes("On a right side of 0 the relative tolerance adds nothing."));
  // two constraints off
  const two = parseProject(JSON.parse(JSON.stringify({ ...project, constraints: project.constraints!.map((k, i) => ({ ...k, enabled: i < 3 })) })));
  assert.ok(reportHtml({ project: two, result: runProject(two) }).includes(`<strong>Not checked:</strong> 2 constraints were turned off in this run (&quot;Impossible&quot;, &quot;Switched off&quot;). The result does not say whether they hold.`));
  // a project with every constraint on says nothing about constraints that were off
  assert.doesNotMatch(reportHtml({ project: knapsack, result: runProject(knapsack) }), /Not checked|turned off|class="off"/);
});

test("a result stored before the tolerances and the switch existed is still reported", () => {
  const knapsack = quick(example("knapsack.json"));
  const project: Project = { ...knapsack, constraints: [...knapsack.constraints!, { name: "Impossible", left: "sum(take)", op: "<=", right: "-1" }, { name: "About seven", left: "sum(take)", op: "==", right: "7", tolerance: 30 }] };
  const now = runProject(project);
  // the shape of an older result: the constraints as they were, no list of checks, and a scale for every constraint
  const old = JSON.parse(JSON.stringify(now));
  delete old.best.checks;
  assert.deepEqual(Object.keys(old.best.constraints[0]).sort(), ["left", "name", "op", "right", "satisfied", "tolerance", "unit"]);
  const page = reportHtml({ project, result: old });
  assertInert(page);
  assert.doesNotMatch(page, /undefined|NaN|\[object|no number|Not checked|Off, not checked/);
  // it says what the report of the same run says today
  assert.equal(page, reportHtml({ project, result: JSON.parse(JSON.stringify(now)) }));
  assert.ok(page.includes(`<td>Exact</td><td class="broken">No, broken</td><td>Over by ${now.best.constraints[1].left + 1} (`));
  assert.ok(page.includes(`<td>The two sides may differ by 30 (tolerance 30, relative tolerance 0)</td><td class="holds">Yes</td><td>None</td>`));
});

test("a view of an unknown kind is skipped with a sentence", () => {
  const project = quick(example("knapsack.json")), result = runProject(project);
  const newer = { ...project, view: { kind: "heat<map>", variable: "take" } } as unknown as Project;
  const page = reportHtml({ project: newer, result });
  assertInert(page);
  assert.ok(page.includes("The project has a drawing of the kind \"heat&lt;map&gt;\", which this report cannot draw."));
  assert.equal(page.match(/<svg /g)?.length, 1);
  // a view that no longer fits its data is skipped too
  const misfit = reportHtml({ project: { ...project, view: { kind: "route", variable: "take", x: "weight", y: "nothing" } } as unknown as Project, result });
  assert.ok(misfit.includes("The drawing of the solution could not be made"));
});

test("escaping: content and quoted attribute values", () => {
  assert.equal(escapeHtml(`<a href="x" onclick='y'>&`), "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;");
  assert.equal(escapeHtml("a\u0000b\u001Bc\td\ne"), "a�b�c\td\ne");
  const hostile = `"><script>alert(1)</script>`;
  assert.equal(html`<p class="${hostile}">${hostile}${[hostile, html`<b>${hostile}</b>`]}${undefined}${false}${null}${0}</p>`.text,
    `<p class="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;<b>&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;</b>0</p>`);
});

const HOSTILE = [
  `<script>alert(1)</script>`,
  `"onload="alert(1)`,
  `' onmouseover='alert(1)`,
  `</style><script>alert(2)</script>`,
  `</title></head><body onload=alert(3)>`,
  `<img src=x onerror=alert(4)>`,
  `<a href="javascript:alert(5)">link</a>`,
  `<svg onload=alert(6)><iframe src="https://example.invalid/x"></iframe>`,
  `]]><!--<link rel=stylesheet href=//example.invalid/a.css>-->`,
  `&lt;b&gt; \u0000 <base href="https://example.invalid/">`,
];

test("hostile text in a project cannot run script or load anything", () => {
  const knapsack = quick(example("knapsack.json"), 300);
  const [a, b, c, d, e, f, g, h, i, j] = HOSTILE;
  const project = parseProject(JSON.parse(JSON.stringify({
    ...knapsack,
    name: a,
    description: `${d}\n${e}`,
    data: knapsack.data!.map((t: any) => ({ ...t, columns: t.columns.map((col: any) => ({ ...col, unit: b })) })),
    variables: knapsack.variables.map((v) => ({ ...v, unit: c })),
    objective: { ...knapsack.objective, unit: f },
    constraints: knapsack.constraints!.map((k) => ({ ...k, name: g, unit: h })),
    reference: { label: i, objective: 100 },
    run: { ...knapsack.run, name: j },
  })));
  const own = runs(d, project), comparison = summarize([own, runs(g, withSolver(project, "random"))]);
  for (const page of [
    reportHtml({ project, result: own.results[0], comparison, finished: 0 }),
    reportHtml({ project, result: own.results[0], experiment: e, finished: `${a}` }),
  ]) {
    assertInert(page);
    // the text is all there, as text
    for (const text of [a, b, c, f, g, h, i]) assert.ok(page.includes(escapeHtml(text)), text);
    assert.ok(page.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  }
});

test("a hostile stored result cannot run script either", () => {
  const project = quick(example("knapsack.json"), 300);
  const result = JSON.parse(JSON.stringify(runProject(project)));
  const [a, b, c, d, e, f, g, h] = HOSTILE;
  result.status = a;
  result.method = d;
  result.settings = { [b]: e, [c]: f };
  result.seed = { base: g, runIndex: h, run: a };
  result.versions = { app: d, ypeaTested: e };
  result.best.constraints[0] = { ...result.best.constraints[0], name: f, unit: g, op: h, left: a, right: b };
  result.best.checks = [
    { name: f, unit: g, op: h, left: a, right: b, tolerance: c, relativeTolerance: d, applied: e, satisfied: f, excess: g, difference: h, differencePercent: a },
    { name: a, unit: b, op: "==", left: 1, right: 2, tolerance: 0.5, relativeTolerance: 0.5, applied: false },
    { name: c, unit: d, op: "<=", left: 3, right: 2, tolerance: 0, relativeTolerance: 0, applied: true, satisfied: false },
  ];
  result.best.objective = c;
  result.best.solution.take = [a, b, [c, d]];
  result.evaluations = { used: e, budget: f };
  result.history.nfe[3] = g;
  result.history.best[5] = h;
  result.timeMs = a;
  result.scales = [b];
  result.reference = { label: c, objective: d, difference: e, feasible: false };
  const comparison = JSON.parse(JSON.stringify(summarize([runs("A", project)])));
  comparison.unit = a;
  comparison.budget = b;
  Object.assign(comparison.experiments[0], { name: c, method: d, runs: e, feasibleRuns: f, evaluations: { budget: g, usedMin: h, usedMax: a }, objective: { median: b, q1: c, q3: d, best: e } });
  comparison.experiments[0].curve.nfe[2] = f;
  comparison.experiments[0].curve.median[4] = g;
  const page = reportHtml({ project, result, comparison });
  assertInert(page);
  assert.ok(page.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("one date format: the report and the app write a moment the same way", () => {
  assert.equal(dateText(new Date(2026, 10, 26, 9, 5)), "November 26, 2026, 09:05");
  assert.equal(dateText("not a date"), undefined);
  const project = quick(example("knapsack.json"));
  assert.ok(reportHtml({ project, result: runProject(project), finished: new Date(2026, 10, 26, 9, 5) }).includes("The run finished on November 26, 2026, 09:05."));
});

test("the report of an experiment: its numbers, charts and tests, what ran with every seed and readable setting names, and the definition", () => {
  const knapsack = quick(example("knapsack.json"), 300);
  const own = runs("GA 1", knapsack), random = runs("Random Search (reference)", withSolver(knapsack, "random"));
  const comparison = describe([own, random]);
  const ran = [own, random].map((e) => ({ name: e.name, method: e.results[0].method, settings: e.results[0].settings, seed: e.results[0].seed.base, seeds: e.results.map((r) => r.seed.run) }));
  const page = experimentReportHtml({ project: knapsack, comparison, ran, finished: 0, versions: own.results[0].versions, number: 4 });
  assertInert(page);
  assert.ok(page.includes("<title>0/1 knapsack: experiment 4 report</title>") && page.includes("Report of Experiment 4: 2 solvers, each run 3 times."));
  assert.ok(page.includes("<h2>Experiment</h2>") && page.includes("<h3>Statistical tests</h3>") && page.includes("<h2>What Ran</h2>"));
  assert.ok(page.includes(`<dt>Seeds of runs 0 to 2</dt><dd>${[0, 1, 2].map((k) => deriveSeed(knapsack.run.seed, k)).join(", ")}</dd>`));
  // a setting by its readable name, with ypea's key beside it
  assert.ok(page.includes("<th scope=\"row\">Population size <code>pop_size</code></th>"));
  // the definition, without the scales of one run, because each run has its own
  assert.ok(page.includes("<h2>Definition</h2>") && page.includes("<th scope=\"col\">In these runs</th>") && !page.includes("Scale in this run"));
  assert.equal(page.match(/<svg /g)?.length, 4);
});

test("the report of a run draws the solution when the project has a view", () => {
  const knapsack = quick(example("knapsack.json"), 300);
  assert.ok(knapsack.view);
  const page = reportHtml({ project: knapsack, result: runProject(knapsack) });
  assert.ok(page.includes("<title id=\"drawing-title\">") && page.includes("items are chosen"));
  const { view: _, ...plain } = knapsack;
  assert.equal(reportHtml({ project: plain, result: runProject(plain) }).includes("drawing-title"), false);
});

test("details: hostile names stay text, and a value that is not finite is said in words, in the table and in a chart", () => {
  const evil = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "</title><svg onload=alert(1)>", "&amp; ${x}"];
  const page = (detailsPart({ details: [
    { name: evil[0], value: NaN }, { name: evil[1], value: Infinity }, { name: evil[2], value: null as unknown as number },
    { name: evil[3], value: [1, NaN, 3, Infinity, null as unknown as number, 2] }, { name: "Too short", value: [1, NaN] },
  ] }, "d")).text;
  // the part inside a page of the report's own frame, so that the whole check applies
  const inPage = (part: string) => `<!doctype html><html lang="en"><head>${POLICY}<style>p{}</style></head><body>${part}</body></html>`;
  assertInert(inPage(page));
  for (const name of evil) assert.ok(page.includes(escapeHtml(name)), name);
  assert.equal(page.match(/not a finite number<\/td>/g)?.length, 3);
  assert.doesNotMatch(page, /NaN|Infinity|null|undefined|no number/);
  assert.equal(page.match(/<svg /g)?.length, 1);
  assert.ok(page.includes("3 values are not a finite number and not drawn."));
  assert.ok(page.includes("Too short: fewer than two of its values are finite numbers, so there is no chart."));
  const failed = detailsPart({ error: "<b>bad</b>", field: "details", line: 3 }, "d").text;
  assertInert(inPage(failed));
  assert.ok(failed.includes("&lt;b&gt;bad&lt;/b&gt;"));
});

test("details: a pair (t, y) is drawn as y against t, with the axes named from its name (owner decision 69)", () => {
  const page = detailsPart({ details: [
    { name: "Step response against time (s)", value: [[0, 0.5, 1, 1.5], [0, 0.8, 1.1, 1]] },
    { name: "Load", value: [[0, 1, 2], [3, NaN, 4]] },
  ] }, "d").text;
  assert.equal(page.match(/<svg /g)?.length, 2);
  for (const label of [">Time (s)<", ">Step response<", ">x<", ">Load<"]) assert.ok(page.includes(label), label);
  assert.ok(page.includes("Step response against time (s): 4 points, Time (s) from 0 to 1.5 and Step response from 0 to 1.1."));
  assert.ok(page.includes("1 point has a value that is not a finite number and is not drawn."));
});

test("a CEC function with bounds other than [-100, 100] is flagged in the definition of the report (owner decision 69)", () => {
  const cec = (lb: number) => parseProject({
    format: "ypea-studio-project", version: 1, name: "CEC with other bounds",
    variables: [{ name: "x", type: "real", shape: [2], lb, ub: 100 }],
    objective: { sense: "min", source: "ypea.benchmarks.cec2017_function(1, len(x))(x)", builtin: { suite: "cec2017", function: 1 } },
    run: { method: "random", settings: {}, budget: 50, seed: 1 },
  });
  // the result of a plain project of the same shape: the warning comes from the definition alone
  const plain = parseProject({ format: "ypea-studio-project", version: 1, name: "Plain", variables: [{ name: "x", type: "real", shape: [2], lb: -100, ub: 100 }], objective: { sense: "min", source: "sum(x * x)" }, run: { method: "random", settings: {}, budget: 50, seed: 1 } });
  const result = runProject(plain);
  assert.ok(reportHtml({ project: cec(-50), result }).includes("<strong>Not the official bounds:</strong> The bounds of x are -50 to 100 here, not the official -100 to 100 of CEC 2017 F1."));
  assert.equal(reportHtml({ project: cec(-100), result }).includes("Not the official bounds"), false);
});
