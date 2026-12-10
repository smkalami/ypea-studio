// The rules of the figures: ticks at round values, when the value axis is logarithmic, where
// labels go, the order of the colors, true lengths in the legend of routes, and a saved
// picture that depends on nothing.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { summarize } from "../../engine/compare.ts";
import { parseProject, type Project } from "../../engine/project.ts";
import { defaultSizes, GENERATORS } from "../../engine/generators.ts";
import { runProject, testCandidate } from "../../engine/run.ts";
import { CONFLICT_LIMIT, EDGE_LIMIT, experimentFigures, historyFigure, LABEL_LIMIT, routeSeries, runsFigure, solutionFigure } from "./build.ts";
import { type Figure, figureCss, figureSvg, PAINTS, SERIES_COLORS, seriesStyle, type Shape, stack } from "./figure.ts";
import { type Box, crosses, everyNth, LabelPlacer, type Mark, type Segment, textWidth } from "./labels.ts";
import { binsFor, logTicks, logViewOf, maxNTicks, minorText, minus, powerText, PT, scalarLabels, tickText, useLog, viewOf } from "./scale.ts";

const example = (name: string) => JSON.parse(readFileSync(new URL(`../../examples/${name}.json`, import.meta.url), "utf8"));
const figureOf = (project: Project, solution: Record<string, unknown>): Figure => {
  const drawn = solutionFigure(project, solution);
  assert.ok(drawn && "figure" in drawn);
  return drawn.figure;
};
const texts = (figure: Figure) => figure.shapes.flatMap((shape) => (shape.kind === "text" ? [shape] : []));
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const matplotlib = JSON.parse(readFileSync(new URL("../../spec/figures/ticks.json", import.meta.url), "utf8"));
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));

test("axes as matplotlib lays them out: the view with its margin, the ticks and their labels, as matplotlib itself wrote them", () => {
  // spec/figures/ticks.json is written by spec/figures/make_ticks.py with the pinned matplotlib
  for (const { data, view } of matplotlib.view) {
    const [low, high] = viewOf(data[0], data[1]);
    assert.ok(near(low, view[0]) && near(high, view[1]), `the view of ${data}: ${low}, ${high} against ${view}`);
  }
  for (const want of matplotlib.ticks) {
    const ticks = maxNTicks(want.view[0], want.view[1], want.bins), { labels, offset } = scalarLabels(ticks, want.view[0], want.view[1]);
    assert.equal(ticks.length, want.ticks.length, JSON.stringify(want));
    ticks.forEach((t, i) => assert.ok(Math.abs(t - want.ticks[i]) <= 1e-9 * Math.max(1, Math.abs(want.ticks[i])), JSON.stringify(want)));
    assert.deepEqual(labels, want.labels, JSON.stringify(want));
    assert.equal(offset, want.offset, JSON.stringify(want));
  }
  for (const { points, x, y } of matplotlib.bins) {
    assert.equal(binsFor(points * PT, "x"), Math.min(9, Math.max(1, x)));
    assert.equal(binsFor(points * PT, "y"), Math.min(9, Math.max(1, y)));
  }
  for (const want of matplotlib.log) {
    const [lo, hi] = logViewOf(want.data[0], want.data[1]), { major, minor } = logTicks(lo, hi, Math.min(9, Math.max(2, Math.floor(want.points / 20))));
    assert.ok(Math.abs(10 ** lo / want.view[0] - 1) < 1e-9 && Math.abs(10 ** hi / want.view[1] - 1) < 1e-9, JSON.stringify(want));
    for (const [mine, theirs] of [[major, want.major], [minor, want.minor]]) {
      assert.equal(mine.length, theirs.length, JSON.stringify(want));
      mine.forEach((e: number, i: number) => assert.ok(Math.abs(e - Math.log10(theirs[i])) < 1e-9, JSON.stringify(want)));
    }
  }
  // Studio asks for three ticks where matplotlib would take two, so that an axis has three labels
  assert.ok(maxNTicks(0.95, 1.05, 1, 3).length >= 3);
});

test("tick text: matplotlib's minus, powers of ten with a raised exponent, and minor ticks as a multiple of one", () => {
  assert.equal(minus("-2.5"), "−2.5");
  assert.equal(powerText(3), "10³");
  assert.equal(powerText(-12), "10⁻¹²");
  assert.equal(minorText(Math.log10(500)), "5×10²");
  // the scale bar of a map keeps its plain number
  assert.equal(tickText(20000, 5000), "20,000");
});

test("a logarithmic value axis: only for positive values that span more than three powers of ten", () => {
  // the benchmark example: from thousands down to 1e-12
  assert.equal(useLog([2551.3, 91.2, 0.004, 3.97e-12]), true);
  assert.equal(useLog([665.01, 547.15]), false);
  // exactly 1,000 times is not more than 1,000 times
  assert.equal(useLog([1, 1000]), false);
  assert.equal(useLog([1, 1000.1]), true);
  // a zero or a negative value cannot be on a logarithmic axis, so the axis stays linear
  assert.equal(useLog([5000, 0.001, 0]), false);
  assert.equal(useLog([5000, 0.001, -2]), false);
  assert.equal(useLog([5000, Number.NaN]), false);
  // the rule reads the values only: a maximized objective that grows through many powers of ten gets it too
  assert.equal(useLog([0.01, 3, 80000]), true);
});

test("labels: two points that nearly coincide get two labels that keep apart", () => {
  const marks: Mark[] = [{ x: 200, y: 150, r: 3 }, { x: 205, y: 151, r: 3 }];
  const placer = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, [], marks);
  const first = placer.place("2", [marks[0]])!, second = placer.place("14", [marks[1]])!;
  assert.ok(first && second);
  assert.equal(overlap(first.box, second.box), false);
  // a gap between them, so that they cannot read as "214"
  const gap = Math.max(second.box.x - (first.box.x + first.box.w), first.box.x - (second.box.x + second.box.w));
  assert.ok(gap >= 4 || first.box.y + first.box.h <= second.box.y || second.box.y + second.box.h <= first.box.y, `gap ${gap}`);
  // and neither covers the mark of the other point
  for (const [label, other] of [[first, marks[1]], [second, marks[0]]] as const) assert.equal(overlap(label.box, { x: other.x - 3, y: other.y - 3, w: 6, h: 6 }), false);
});

test("labels: a label stays off a line where a free place exists, and says so when none does", () => {
  // a line runs through the point toward the upper right, where a label would go first
  const mark: Mark = { x: 100, y: 100, r: 3 }, line: Segment = [60, 140, 180, 20];
  const label = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, [line], [mark]).place("13", [mark])!;
  assert.equal(label.crossings, 0);
  assert.equal(crosses(line, label.box), false);
  assert.equal(label.leader, undefined, "the nearest distance was enough");
  // without the line the first place is the upper right
  const free = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, [], [mark]).place("13", [mark])!;
  assert.ok(free.box.x > mark.x && free.box.y + free.box.h < mark.y);
  // a point in a corner: the label goes where the figure is, never outside
  const corner: Mark = { x: 437, y: 3, r: 3 };
  const inside = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, [], [corner]).place("27", [corner])!;
  assert.ok(inside.box.x >= 0 && inside.box.x + inside.box.w <= 440 && inside.box.y >= 0);
  // lines all around: the label takes the place with the fewest crossings, and reports them
  const star: Segment[] = Array.from({ length: 24 }, (_, k) => [100, 100, 100 + 200 * Math.cos((k * Math.PI) / 12), 100 + 200 * Math.sin((k * Math.PI) / 12)]);
  const crowded = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, star, [mark]).place("13", [mark])!;
  assert.ok(crowded.crossings >= 1);
  // no room at all: no label, and the caller is told
  assert.equal(new LabelPlacer({ x: 0, y: 0, w: 10, h: 10 }, [], []).place("123456", [{ x: 5, y: 5, r: 3 }]), undefined);
  // a label that had to move away has a leader from its mark
  const blocked = new LabelPlacer({ x: 0, y: 0, w: 440, h: 300 }, [], [mark], [{ x: 78, y: 80, w: 44, h: 40 }]).place("13", [mark])!;
  assert.ok(blocked.leader && Math.hypot(blocked.leader[0] - mark.x, blocked.leader[1] - mark.y) <= 3.01);
});

/** Points on a jittered grid, from a fixed rule, so that a test draws the same ones every time. */
const scatter = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 20 + ((i * 97) % 400) + ((i * 31) % 7), y: 20 + ((i * 59) % 260) + ((i * 17) % 5) }));

test("labels: many points give no overlap, nothing outside, the same result every time, and few changes after a small move", () => {
  const points = scatter(100), bounds = { x: 2, y: 2, w: 436, h: 296 };
  const run = (moved?: number) => {
    const marks: Mark[] = points.map((p, i) => ({ x: p.x + (i === moved ? 2 : 0), y: p.y, r: 3 }));
    const segments: Segment[] = marks.map((m, i) => [m.x, m.y, marks[(i + 1) % marks.length].x, marks[(i + 1) % marks.length].y]);
    const placer = new LabelPlacer(bounds, segments, marks);
    return marks.map((mark, i) => placer.place(String(i), [mark]));
  };
  const labels = run(), placed = labels.flatMap((label) => label ?? []);
  assert.ok(placed.length >= 60, `${placed.length} of 100 labels found a place`);
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i].box;
    assert.ok(a.x >= bounds.x && a.y >= bounds.y && a.x + a.w <= bounds.x + bounds.w && a.y + a.h <= bounds.y + bounds.h);
    for (let j = 0; j < i; j++) assert.equal(overlap(a, placed[j].box), false, `labels ${placed[i].text} and ${placed[j].text}`);
    for (const p of points) assert.equal(overlap(a, { x: p.x - 3, y: p.y - 3, w: 6, h: 6 }) && String(points.indexOf(p)) !== placed[i].text, false);
  }
  assert.deepEqual(run(), labels, "no randomness");
  // One point moves by 2: its own label follows it, and only a few of the other 99 change. A label
  // before it in the order can change too, when the moved mark or one of its two lines is beside it.
  const after = run(50);
  const changed = after.filter((label, i) => JSON.stringify(label?.box) !== JSON.stringify(labels[i]?.box)).length;
  assert.ok(changed <= 3, `${changed} labels moved`);
});

test("too many points: every k-th is labeled, the caption says which, and a route of 100 points is drawn fast", () => {
  assert.deepEqual([everyNth(40, 40), everyNth(41, 40), everyNth(100, 40), everyNth(1000, 40)], [1, 2, 3, 25]);
  const points = scatter(100), tsp = example("tsp");
  const project = parseProject({
    ...tsp,
    data: [{ name: "cities", kind: "columns", columns: [{ name: "x", unit: "km", values: points.map((p) => p.x) }, { name: "y", unit: "km", values: points.map((p) => p.y) }] }],
    variables: [{ name: "route", type: "permutation", n: 100 }], baseline: undefined,
    objective: { sense: "min", source: "sum(x[route])" },
  });
  const order = points.map((_, i) => (i * 37) % 100);
  const figure = figureOf(project, { route: order });
  const numbers = texts(figure).filter((t) => /^\d+$/.test(t.text) && t.halo);
  assert.ok(numbers.length <= Math.ceil(100 / 3) && numbers.length >= 15, `${numbers.length} numbers`);
  assert.ok(numbers.length <= LABEL_LIMIT);
  const caption = figure.caption.map((part) => (typeof part === "string" ? part : part.code)).join("");
  assert.match(caption, /Only every 3rd point of the trip is numbered, because 100 numbers would not fit\./);
  // the live preview draws the figure again at every improvement, so it must be quick
  const start = performance.now();
  for (let n = 0; n < 20; n++) figureSvg(figureOf(project, { route: order }), "screen");
  const each = (performance.now() - start) / 20;
  assert.ok(each < 50, `a route of 100 points took ${each.toFixed(1)} ms`);
});

test("colors of series: seven solid colors in a fixed order, and dashes only after them", () => {
  const first = Array.from({ length: SERIES_COLORS }, (_, n) => seriesStyle(n));
  assert.deepEqual(first.map((s) => s.paint), ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7"]);
  assert.ok(first.every((s) => s.dash === undefined));
  assert.equal(new Set(first.map((s) => PAINTS[s.paint][1])).size, SERIES_COLORS);
  const second = Array.from({ length: SERIES_COLORS }, (_, n) => seriesStyle(SERIES_COLORS + n));
  assert.deepEqual(second.map((s) => s.paint), first.map((s) => s.paint));
  assert.ok(second.every((s) => s.dash === second[0].dash && s.dash !== undefined));
  assert.notEqual(seriesStyle(2 * SERIES_COLORS).dash, second[0].dash);
  // 28 series are all different in color or in dashes
  assert.equal(new Set(Array.from({ length: 28 }, (_, n) => JSON.stringify(seriesStyle(n)))).size, 28);
  // every color of a line or a mark stands 3 to 1 or more against the page (the formula of WCAG)
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const paint of ["ink", "muted", "axis", "accent", ...first.map((s) => s.paint)] as const) {
    const ratio = 1.05 / (lum(PAINTS[paint][1]) + 0.05);
    assert.ok(ratio >= 3, `${paint} ${PAINTS[paint][1]}: ${ratio.toFixed(2)} to 1`);
  }
  // the classes of the screen: one fill and one stroke for each role, each from its token
  assert.equal(figureCss().split("\n").filter(Boolean).length, 2 * Object.keys(PAINTS).length);
  assert.ok(figureCss().includes(".fig-stroke-series-1 { stroke: var(--series-1); }"));
});

test("routes: every route has its color, its name on the map and its legend entry, with the length that the table gives", () => {
  const json = example("vrp"), project = parseProject(structuredClone(json)), result = runProject(project);
  assert.equal((project.view as { distance?: string }).distance, "distance");
  const figure = figureOf(project, result.best.solution);
  const routes = (result.best.solution.routes as number[][]).flatMap((stops, g) => (stops.length ? [g] : []));
  for (const g of routes) {
    const mine = figure.shapes.filter((shape) => "series" in shape && shape.series === routeSeries(g));
    // the line on the map, the line in the legend, the name beside the line, and the words of the legend
    assert.deepEqual(mine.map((shape) => shape.kind).sort(), ["line", "path", "text", "text"], `route ${g}`);
    assert.ok(mine.some((shape) => shape.kind === "text" && shape.text === `Route ${g}` && shape.bold));
    const stroke = mine.flatMap((shape) => (shape.kind === "path" || shape.kind === "line" ? [shape.stroke] : []));
    assert.deepEqual(stroke, [seriesStyle(routeSeries(g)).paint, seriesStyle(routeSeries(g)).paint]);
  }
  // the lengths of the legend are the ones of the objective: together they are the result
  const lengths = [...figure.words.matchAll(/Route \d+: \d+ stops?, ([\d.]+) km, \d+ kg, in this order/g)].map((m) => Number(m[1]));
  assert.equal(lengths.length, routes.length);
  assert.ok(Math.abs(lengths.reduce((sum, v) => sum + v, 0) - result.best.objective) < 0.05 * routes.length, `${lengths} against ${result.best.objective}`);
  assert.match(figure.caption.map((part) => (typeof part === "string" ? part : part.code)).join(""), /and its length, read from the data table distance, and its load, the sum of demand over its stops\. The numbers at the dots are the rows of x and y, .* The depot is row 0, so item i of routes is row i \+ 1\./);
  // the load of each route is the sum of the demand of its stops, in kg, and the loads add up to all the demand (S5.2)
  const loads = [...figure.words.matchAll(/, (\d+) kg, in this order/g)].map((m) => Number(m[1]));
  const demand = json.data[1].columns[0].values as number[];
  assert.deepEqual(loads, routes.map((g) => (result.best.solution.routes as number[][])[g].reduce((sum, i) => sum + demand[i], 0)));
  // a stop is named by its row in the data: with the depot in row 0, item i is row i + 1
  const first = (result.best.solution.routes as number[][])[routes[0]];
  assert.ok(figure.words.includes(`in this order: ${first.map((i) => i + 1).join(", ")}.`), figure.words);
  // two routes in a row never share a color, and the first seven take seven colors
  const paints = [0, 1, 2, 3, 4, 5, 6].map((g) => seriesStyle(routeSeries(g)).paint);
  assert.equal(new Set(paints).size, 7);
  // the depot is named, and no two texts of the map overlap by the estimate of their widths
  assert.ok(texts(figure).some((t) => t.text === "Depot" && t.bold));
  const boxes = texts(figure).map((t) => ({ t, box: { x: t.x, y: t.y - 11, w: textWidth(t.text, 12, t.bold), h: 14 } }));
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) assert.equal(overlap(boxes[i].box, boxes[j].box), false, `"${boxes[i].t.text}" and "${boxes[j].t.text}"`);

  // without a table of distances and a demand: the number of stops only, and no length or load anywhere
  const plain = structuredClone(json);
  delete plain.view.distance;
  delete plain.view.demand;
  const bare = figureOf(parseProject(plain), result.best.solution);
  assert.match(bare.words, /^4 routes from the depot and back\. Route 0: \d+ stops?, in this order: /);
  assert.equal(texts(bare).some((t) => /Route \d+: .* km/.test(t.text)), false);
  assert.doesNotMatch(bare.caption.map((part) => (typeof part === "string" ? part : part.code)).join(""), /length/);

  // nine routes: the eighth and the ninth start the colors again, with dashes
  const many = structuredClone(json);
  many.variables[0].k = 9;
  many.baseline.solution.routes = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10], [11], [12, 13], [14]];
  const nine = figureOf(parseProject(many), many.baseline.solution);
  const dashes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((g) => (nine.shapes.find((shape) => shape.kind === "path" && shape.series === routeSeries(g)) as Extract<Shape, { kind: "path" }>).dash);
  assert.deepEqual(dashes.slice(0, 7), Array(7).fill(undefined));
  assert.ok(dashes[7] && dashes[8]);
  // an empty group is not drawn, and the caption counts it
  many.baseline.solution.routes = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], [], [], [], [], [], [], [], []];
  assert.match(figureOf(parseProject(many), many.baseline.solution).caption.join(""), /8 of 9 groups are empty and are not drawn\./);
});

test("a single route gives its length only with a table of distances", () => {
  const json = example("tsp"), route = json.baseline.solution.route;
  assert.match(figureOf(parseProject(structuredClone(json)), { route }).words, /^Round trip through 30 points, in this order: /);
  json.view.distance = "distance";
  const project = parseProject(json), figure = figureOf(project, { route });
  const length = Number(figure.words.match(/^Round trip through 30 points, ([\d.]+) km, in this order: /)![1]);
  assert.ok(Math.abs(length - runProject(project).baseline!.objective) < 0.05);
  // a table without a unit: the number is named as a length
  delete json.data[1].unit;
  assert.match(figureOf(parseProject(json), { route }).words, /^Round trip through 30 points, length [\d.]+, in this order: /);
});

test("every chart has at least three ticks on each axis, inside the figure and apart from each other", () => {
  const figures: [string, Figure][] = [];
  for (const name of ["benchmark", "linefit", "knapsack", "tsp", "vrp", "assignment"]) {
    const project = parseProject(example(name)), result = runProject({ ...project, run: { ...project.run, budget: 2000 } });
    figures.push([`${name} history`, historyFigure(result, project.objective.unit)!]);
    if (name === "linefit" || name === "knapsack") figures.push([`${name} drawing`, figureOf(project, result.best.solution)]);
  }
  const knapsack = parseProject(example("knapsack")), quick = { ...knapsack, run: { ...knapsack.run, budget: 600 } };
  const comparison = summarize([{ name: "Quick run", project: quick, results: [0, 1, 2].map((runIndex) => runProject(quick, { runIndex })) }]);
  const charts = experimentFigures(comparison)!;
  figures.push(["experiment lines", charts.overlay!], ["experiment ECDF", charts.ecdf!]);
  // the rows of the box plot and of the means are solvers, so only their value axis has ticks
  for (const [name, figure] of [["box plot", charts.box!], ["means", charts.means!]] as const) {
    assert.ok(texts(figure).filter((t) => t.tick === "x").length >= 3, name);
    assert.deepEqual(texts(figure).filter((t) => t.tick === "y").map((t) => t.text), ["Quick run"]);
  }
  figures.push(["solvers", runsFigure([{ name: "Quick run", series: 0, result: runProject(quick) }, { name: "Again", series: 1, result: runProject(quick, { runIndex: 1 }) }], "$")!]);
  for (const [name, figure] of figures) {
    for (const axis of ["x", "y"] as const) {
      const ticks = texts(figure).filter((t) => t.tick === axis);
      assert.ok(ticks.length >= 3, `${name}: ${ticks.length} ticks on the ${axis} axis`);
      for (const t of ticks) {
        const wide = textWidth(t.text), left = t.anchor === "end" ? t.x - wide : t.x - wide / 2;
        assert.ok(left >= 0 && left + wide <= figure.width, `${name}: the tick "${t.text}" is cut`);
      }
    }
    // neighbors along the bottom keep a gap (several panels each have their own row)
    const rows = Map.groupBy(texts(figure).filter((t) => t.tick === "x"), (t) => t.y);
    for (const row of rows.values()) for (let i = 1; i < row.length; i++) assert.ok(row[i].x - row[i - 1].x >= (textWidth(row[i].text) + textWidth(row[i - 1].text)) / 2 + 4, `${name}: "${row[i - 1].text}" and "${row[i].text}"`);
    assert.ok(texts(figure).some((t) => t.turned), `${name}: the value axis has a title`);
  }
  // the benchmark history falls through many powers of ten, and its axis says that it is logarithmic
  const benchmark = parseProject(example("benchmark")), history = historyFigure(runProject(benchmark), undefined)!;
  assert.ok(texts(history).some((t) => t.text === "Best value, log scale"));
  assert.deepEqual(texts(history).filter((t) => t.tick === "y").map((t) => t.text), ["10⁻¹²", "10⁻¹⁰", "10⁻⁸", "10⁻⁶", "10⁻⁴", "10⁻²", "10⁰", "10²"]);
  assert.deepEqual(texts(history).filter((t) => t.tick === "x").map((t) => t.text), ["0", "5000", "10000", "15000", "20000"]);
  assert.match(history.caption.join(""), /The value axis is logarithmic: each labeled mark is 100 times the one below it\./);
  // the same run stopped at 0.01: every power of ten has its label, as matplotlib writes it
  const ran = runProject(benchmark), stopped = { ...ran, history: { ...ran.history, best: ran.history.best.map((v) => Math.max(v as number, 0.01)) } };
  const plain = historyFigure(stopped, undefined)!;
  assert.ok(texts(plain).some((t) => t.text === "Best value, log scale"));
  assert.deepEqual(texts(plain).filter((t) => t.tick === "y").map((t) => t.text), ["10⁻²", "10⁻¹", "10⁰", "10¹", "10²"]);
  // a reader can step through the checkpoints: each has its place and its words, and one can be marked
  assert.equal(history.probes!.length, 100);
  assert.match(history.probes![99].text, /^After 20,000 evaluations: 3\.97294e-12$/);
  assert.equal(historyFigure(runProject(benchmark), undefined, 99)!.shapes.length, history.shapes.length + 2);
});

test("a saved picture stands on its own, the report writes its colors out, and the screen reads tokens", () => {
  const library = ["job_shop", "bin_packing", "coloring", "portfolio", "assignment", "facility_location"].map((id) => [id, () => generated(id)] as const);
  for (const [name, make] of [...["linefit", "knapsack", "tsp", "vrp"].map((name) => [name, () => parseProject(example(name))] as const), ...library]) {
    const project = make(), result = runProject({ ...project, run: { ...project.run, budget: 500 } });
    const figure = figureOf(project, result.best.solution);
    for (const drawn of [figure, historyFigure(result, project.objective.unit)!]) {
      const file = figureSvg(drawn, "file", "drawing");
      assert.match(file, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 440 \d+" width="440" height="\d+" role="img" aria-labelledby="drawing-title drawing-desc" font-size="12" font-family="'DejaVu Sans', [^"]+"><title id="drawing-title">[^<]+<\/title><desc id="drawing-desc">[^<]+<\/desc><rect width="440" height="\d+" fill="#ffffff"\/>/);
      // no style variable, no class, no style block, no reference to anything outside the file
      assert.doesNotMatch(file, /var\(|class=|<style|style=|currentColor|url\(|href|<script|<image|<use|@import|inherit/);
      assert.deepEqual([...new Set([...file.matchAll(/https?:[^"]*/g)].map((m) => m[0]))], ["http://www.w3.org/2000/svg"]);
      // every shape says its own fill and stroke, so nothing is left to the black of a browser
      for (const tag of file.match(/<(line|path|circle|rect|text)[^>]*>/g)!) assert.match(tag, / fill="(none|#[0-9a-f]{6})"/, tag);
      const colors = new Set([...file.matchAll(/(?:fill|stroke)="(#[0-9a-f]{6})"/g)].map((m) => m[1]));
      for (const color of colors) assert.ok(Object.values(PAINTS).some(([, light]) => light === color), `${color} is not a color of the palette`);
      // the report: the same shapes and colors, the words as the title, and no class
      const report = figureSvg(drawn, "report", "drawing-title");
      assert.doesNotMatch(report, /var\(|class=|style|href/);
      assert.equal(report.slice(report.indexOf("<rect")), file.slice(file.indexOf("<rect")).trimEnd());
      // the screen: colors by class only, and the words as the label
      const screen = figureSvg(drawn, "screen");
      assert.doesNotMatch(screen, /#[0-9a-f]{6}|<title|<desc|style=/);
      assert.ok(screen.startsWith(`<svg viewBox="0 0 440 ${drawn.height}" role="img" aria-label="`));
      for (const tag of screen.match(/<(line|path|circle|rect|text)[^>]*>/g)!) assert.match(tag, /class="fig-|fill="none"/, tag);
      for (const used of new Set([...screen.matchAll(/fig-(?:fill|stroke)-[a-z0-9-]+/g)].map((m) => m[0]))) assert.ok(figureCss().includes(`.${used} {`), used);
    }
  }
  // text from a project is escaped wherever it lands
  const hostile = parseProject({ ...example("linefit"), objective: { sense: "min", unit: `"><script>x</script>`, source: "sum((pressure - (offset + gain * voltage)) ** 2)" } });
  const chart = historyFigure(runProject({ ...hostile, run: { ...hostile.run, budget: 300 } }), hostile.objective.unit)!;
  for (const target of ["screen", "report", "file"] as const) assert.doesNotMatch(figureSvg(chart, target), /<script|""/);
  // several figures as one file: each lower than the one before, under its own line of words
  const sheet = stack([{ heading: "First", figure: chart }, { heading: "Second", note: "Nothing to draw." }, { heading: "Third", figure: chart }], "Two charts");
  assert.equal(sheet.height, 12 + (20 + chart.height + 12) + (20 + 20 + 12) + (20 + chart.height + 12));
  const stacked = figureSvg(sheet, "file");
  assert.equal(stacked.match(/<g transform="translate\(0 \d+\)">/g)!.length, 2);
  assert.equal(stacked.match(/<svg /g)!.length, 1);
});

// ---------------------------------------------------------------- the drawings of the problem library

const run = { method: "ga", settings: {}, budget: 100, seed: 1 };
const generated = (id: string, size?: Record<string, number>, encoding?: string) => {
  const g = GENERATORS.find((x) => x.id === id)!;
  return parseProject({ ...g.make(size ?? defaultSizes(g), 1, encoding), run });
};
const largest = (id: string) => Object.fromEntries(GENERATORS.find((x) => x.id === id)!.sizes.map((f) => [f.key, f.max]));
const instance = (id: string) => parseProject({ ...JSON.parse(readFileSync(new URL(`../../examples/instances/${id}.json`, import.meta.url), "utf8")), run });
const legendTexts = (figure: Figure) => texts(figure).map((t) => t.text);
const captionText = (figure: Figure) => figure.caption.map((part) => (typeof part === "string" ? part : part.code)).join("");

test("the drawings of the problem library: each type, each known instance and the coloring application has one, and it fits its data", () => {
  const kinds: Record<string, string> = { job_shop: "gantt", bin_packing: "bins", coloring: "graph", portfolio: "weights", assignment: "assignment", facility_location: "facility", qap: "assignment", nqueens: "assignment" };
  for (const [id, kind] of Object.entries(kinds)) {
    const project = generated(id);
    assert.equal(project.view?.kind, kind, id);
    const solution = project.baseline?.solution ?? project.reference!.solution!;
    const figure = figureOf(project, solution);
    // every figure has a legend under it, and words that say what it shows
    assert.ok(figure.words.length > 40 && figure.caption.length > 0, id);
    assert.ok(figure.height > 250 && figure.width === 440, id);
  }
  for (const [id, kind] of [["ft06", "gantt"], ["la01", "gantt"], ["t60_00", "bins"], ["u120_00", "bins"], ["myciel3", "graph"], ["myciel4", "graph"], ["port1", "weights"], ["assign100", "assignment"], ["cap71", "selection"]]) {
    assert.equal(instance(id).view?.kind, kind, id);
  }
  const queens = parseProject(example("coloring"));
  assert.deepEqual(queens.view, { kind: "graph", variable: "color", adjacency: "adjacent" });
  const board = figureOf(queens, { color: Array.from({ length: 36 }, (_, i) => i % 7) });
  assert.match(board.words, /^A graph of 36 nodes and 290 edges, colored with 7 colors\. /);
  // the conflicts the drawing counts are the objective of the application
  const conflicts = Number(board.words.match(/(\d+) edges? joins? two nodes of one color/)![1]);
  assert.equal(conflicts, testCandidate(queens, { color: Array.from({ length: 36 }, (_, i) => i % 7) }).objective);
});

test("Gantt chart: the schedule it draws ends at the makespan the objective gives, for the generator and for la01 (10 by 5)", () => {
  for (const project of [generated("job_shop"), instance("ft06"), instance("la01"), generated("job_shop", { jobs: 7, machines: 3 })]) {
    const order = project.baseline!.solution.order as number[];
    const figure = figureOf(project, { order });
    const makespan = Number(figure.words.match(/ending after ([\d.]+)/)![1]);
    assert.equal(makespan, testCandidate(project, { order }).objective, project.name);
    // a bar per operation, and every operation once on its machine's line of the words
    const time = (project.data!.find((t) => t.name === "time") as { values: number[][] }).values;
    assert.equal(figure.shapes.filter((s) => s.kind === "path" && s.opacity !== undefined && s.series !== undefined).length, time.length * time[0].length);
    assert.equal([...figure.words.matchAll(/Machine \d+: jobs ([\d, ]+)\./g)].reduce((n, m) => n + m[1].split(", ").length, 0), time.length * time[0].length);
    assert.ok(legendTexts(figure).some((t) => /^Makespan, [\d.]+/.test(t)));
  }
  // six jobs: one legend entry for each, and a number in every bar that is wide enough
  const six = figureOf(generated("job_shop"), generated("job_shop").baseline!.solution);
  assert.deepEqual(legendTexts(six).filter((t) => /^Job \d$/.test(t)), ["Job 0", "Job 1", "Job 2", "Job 3", "Job 4", "Job 5"]);
  // fifty jobs share the colors, so the legend names what a bar is, and the caption says the number names the job
  const big = generated("job_shop", largest("job_shop"));
  const many = figureOf(big, big.baseline!.solution);
  assert.ok(legendTexts(many).some((t) => t.startsWith("Operation, ")));
  // no bar is wide enough for its number, and the caption says the picture cannot tell the jobs apart
  assert.match(captionText(many), /Every bar is too short for its job's number, and the 50 jobs share 7 colors, so the picture shows how busy each machine is but cannot tell the jobs apart\./);
  assert.ok(legendTexts(many).includes("Operation, in the color of its job"));
  // twenty jobs on two machines: long bars, each with its number
  const wide = generated("job_shop", { jobs: 20, machines: 2 });
  assert.match(captionText(figureOf(wide, wide.baseline!.solution)), /share 7 colors, so the number in a bar is what names its job/);
  // an order that does not fit the tables is not drawn
  assert.deepEqual(solutionFigure(big, { order: [0, 1, 2] }), { misfit: true });
});

test("bins of an order: first fit packs it as the objective does, and never over the capacity", () => {
  for (const size of [{ items: 5 }, undefined, largest("bin_packing")]) {
    const project = generated("bin_packing", size);
    const n = (project.variables[0] as { n: number }).n;
    for (const order of [project.baseline!.solution.order as number[], Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => n - 1 - i)]) {
      const figure = figureOf(project, { order });
      const used = Number(figure.words.match(/items in (\d+) of (\d+)/)![1]);
      assert.equal(used, testCandidate(project, { order }).objective, `${n} items`);
      assert.equal(figure.shapes.filter((s) => s.kind === "rect" && s.dash).length, 0, "first fit keeps the capacity");
    }
  }
  assert.deepEqual(solutionFigure(generated("bin_packing"), { order: [0, 1, 2] }), { misfit: true });
});

test("bins: each group's total is the sum of its items, the groups in use are the objective, and a group over the capacity is outlined", () => {
  for (const project of [generated("bin_packing", undefined, "groups"), instance("t60_00"), instance("u120_00")]) {
    const bins = project.baseline!.solution.bins as number[][];
    const figure = figureOf(project, { bins });
    const used = Number(figure.words.match(/items in (\d+) of/)![1]);
    assert.equal(used, testCandidate(project, { bins }).objective, project.name);
    assert.ok(legendTexts(figure).some((t) => /^Capacity, \d+$/.test(t)));
    assert.equal(figure.shapes.filter((s) => s.kind === "rect" && s.dash).length, 0, "first fit decreasing keeps the capacity");
  }
  const project = generated("bin_packing", undefined, "groups");
  const size = (project.data![0] as { columns: { values: number[] }[] }).columns[0].values;
  const all = [Array.from({ length: size.length }, (_, i) => i), ...Array.from({ length: 21 }, () => [])];
  const over = figureOf(project, { bins: all });
  assert.match(over.words, new RegExp(`^40 items in 1 of 22 groups, each with a capacity of 150\\. Group 0: items 0, 1, [\\d, ]+, total ${size.reduce((a, b) => a + b, 0)}\\.`));
  assert.equal(over.shapes.filter((s) => s.kind === "rect" && s.dash).length, 2, "the outline of the group, and its swatch in the legend");
  assert.ok(legendTexts(over).includes("Group over the capacity"));
  // groups without an order give a row of 0 or 1 for each group
  const g = GENERATORS.find((x) => x.id === "bin_packing")!, raw = g.make({ items: 5 }, 1, "groups");
  const unordered = parseProject({ ...raw, baseline: undefined, variables: [{ ...raw.variables[0], type: "binary_partition" }], run });
  const k = (raw.variables[0] as { k: number }).k, table = Array.from({ length: k }, (_, j) => [0, 1, 2, 3, 4].map((i) => (i % k === j ? 1 : 0)));
  assert.match(figureOf(unordered, { bins: table }).words, /^5 items in \d+ of \d+ groups[^.]*\. Group 0: items 0, /);
  // every item is numbered or none is
  const few = generated("bin_packing", { items: 5 }, "groups");
  const numbers = texts(figureOf(few, few.baseline!.solution)).filter((t) => /^\d$/.test(t.text) && t.anchor === "middle" && !t.tick).length;
  assert.ok(numbers === 0 || numbers === 5, `${numbers} items numbered`);
  // the largest generator draws all its groups, a bar for each, too narrow for an outline when one goes over
  const big = generated("bin_packing", largest("bin_packing"), "groups");
  assert.ok("figure" in solutionFigure(big, big.baseline!.solution)!);
  const crowded = (big.baseline!.solution.bins as number[][]).map((g, i, all) => (i === 0 ? [...g, ...all[1]] : i === 1 ? [] : g));
  const narrow = figureOf(big, { bins: crowded });
  assert.equal(narrow.shapes.filter((s) => s.kind === "rect" && s.dash).length, 0);
  assert.match(captionText(narrow), /1 group goes over it, each a bar that crosses the line, too narrow for an outline\./);
});

test("colored graph: conflicts are the objective, every color has its own mark, and a dense graph draws only what can be read", () => {
  for (const project of [generated("coloring"), instance("myciel3"), instance("myciel4")]) {
    const n = (project.variables[0] as { shape: number[] }).shape[0];
    const color = Array.from({ length: n }, (_, i) => i % 3);
    const figure = figureOf(project, { color });
    const words = figure.words.match(/(\d+) edges? joins? two nodes of one color|No edge joins/)!;
    assert.equal(words[1] ? Number(words[1]) : 0, testCandidate(project, { color }).objective, project.name);
  }
  // twenty colors: the first seven filled, the next seven hollow, the rest with a dot, so no two look alike
  const big = generated("coloring", largest("coloring"));
  const n = 200, color = Array.from({ length: n }, (_, i) => i % 20);
  const figure = figureOf(big, { color });
  const marks = new Set(figure.shapes.filter((s) => (s.kind === "circle" || s.kind === "path") && "mark" in s && s.mark).map((s) => `${(s as { mark: string }).mark} ${(s as { series: number }).series} ${(s as { fill: string }).fill}`));
  assert.equal(marks.size, 14, "7 shapes in their colors, filled and hollow (the dotted ones are filled marks with a dot)");
  assert.equal(legendTexts(figure).filter((t) => /^Color \d+: \d+ nodes$/.test(t)).length, 20);
  // 18,917 edges: no plain edge is drawn, and the conflicts only up to their limit
  const segments = figure.shapes.filter((s) => s.kind === "path" && !("mark" in s && s.mark)).reduce((k, s) => k + ((s as { d: string }).d.match(/M/g) ?? []).length, 0);
  assert.ok(segments <= CONFLICT_LIMIT, `${segments} segments`);
  assert.match(captionText(figure), new RegExp(`more than ${EDGE_LIMIT.toLocaleString("en-US")} edges, so only the edges in conflict are drawn`));
  // at most LABEL_LIMIT numbers stand around the circle
  assert.ok(texts(figure).filter((t) => /^\d+$/.test(t.text) && !t.bold).length <= LABEL_LIMIT);
  // positions from two columns place the nodes, and a color that is not a whole number is not drawn
  const placed = { ...generated("coloring"), data: [...generated("coloring").data!, { name: "spots", kind: "columns" as const, columns: [{ name: "px", values: Array.from({ length: 30 }, (_, i) => i % 6) }, { name: "py", values: Array.from({ length: 30 }, (_, i) => Math.floor(i / 6)) }] }] };
  placed.view = { kind: "graph", variable: "color", adjacency: "adjacent", x: "px", y: "py" };
  assert.match(captionText(figureOf(parseProject(placed), { color: Array(30).fill(0) })), /The nodes are placed by px and py\./);
  assert.deepEqual(solutionFigure(generated("coloring"), { color: Array(30).fill(0.5) }), { misfit: true });
});

test("weights: the shares add up to 100%, the equal share is a dashed line, and no value touches another", () => {
  for (const project of [generated("portfolio"), instance("port1"), generated("portfolio", largest("portfolio"))]) {
    const n = (project.variables[0] as { shape: number[] }).shape[0];
    const weight = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 3 : i % 3 === 1 ? 1 : 0)).map((v, _, all) => v / all.reduce((a, b) => a + b, 0));
    const figure = figureOf(project, { weight });
    assert.ok(legendTexts(figure).some((t) => t.startsWith("Equal share, ")));
    const values = texts(figure).filter((t) => t.text.endsWith("%") && t.anchor === "middle");
    const boxes = values.map((t) => ({ x: t.x - textWidth(t.text) / 2, y: t.y - 9, w: textWidth(t.text), h: 12 }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.equal(overlap(a, b), false)));
  }
  const two = figureOf(generated("portfolio", { assets: 2 }), { weight: [0.25, 0.75] });
  assert.match(two.words, /2 items hold at least 1%: 0 \(25%\), 1 \(75%\)\./);
  assert.deepEqual(solutionFigure(generated("portfolio"), { weight: Array(10).fill(0) }), { misfit: true });
});

test("assignment: one filled cell in every row and column, its cost in bold, and the total is the objective", () => {
  for (const project of [generated("assignment"), instance("assign100"), generated("assignment", largest("assignment"))]) {
    const n = (project.variables[0] as { n: number }).n;
    const task = Array.from({ length: n }, (_, i) => (i * 7 + 3) % n);
    if (new Set(task).size !== n) task.sort((a, b) => a - b);
    const figure = figureOf(project, { task });
    const filled = figure.shapes.filter((s) => s.kind === "rect" && s.fill === "accent" && s.w < 100 && !s.stroke);
    assert.equal(filled.length, n);
    assert.equal(new Set(filled.map((s) => (s as { x: number }).x)).size, n, "one in every column");
    const total = figure.words.match(/The total cost is ([\d.]+)/);
    assert.equal(Number(total![1]), testCandidate(project, { task }).objective, project.name);
  }
  // eight workers: every cost is in its cell, the chosen ones in bold
  const eight = figureOf(generated("assignment"), generated("assignment").baseline!.solution);
  assert.equal(texts(eight).filter((t) => t.bold && !t.tick).length, 8);
  assert.equal(texts(eight).filter((t) => t.fill === "muted" && t.anchor === "middle" && !t.tick).length, 56);
});

test("facility map: open sites filled, closed ones hollow, each customer joined to the open site its row of the distance table makes nearest", () => {
  const project = generated("facility_location");
  const open = [0, 1, 0, 0, 1, 0, 0, 0, 0, 1];
  const figure = figureOf(project, { open });
  const distance = (project.data!.find((t) => t.name === "distance") as { values: number[][] }).values;
  const nearest = distance.map((row) => [1, 4, 9].reduce((best, i) => (row[i] < row[best] ? i : best)));
  for (const i of [1, 4, 9]) assert.ok(figure.words.includes(`Site ${i} serves ${nearest.filter((s) => s === i).length} customer`), `site ${i}`);
  assert.match(figure.words, /^3 of 10 sites are open: 1, 4, 9, for 40 customers\./);
  assert.equal(figure.shapes.filter((s) => s.kind === "rect" && s.fill === "accent").length, 3 + 1, "three open sites and the swatch");
  assert.deepEqual(legendTexts(figure).slice(-4), ["Open site (3)", "Closed site (7)", "Customer (40)", "To its nearest open site"]);
  // every open site has its number, in bold
  assert.deepEqual(texts(figure).filter((t) => t.bold).map((t) => t.text).sort(), ["1", "4", "9"]);
  // no site open: nothing joins the customers, and the caption says so
  assert.match(captionText(figureOf(project, { open: Array(10).fill(0) })), /No site is open, so no customer is served\./);
  const big = generated("facility_location", largest("facility_location"));
  assert.ok("figure" in solutionFigure(big, big.baseline!.solution)!);
});
