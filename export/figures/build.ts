// The figures of the app, each built from data alone: the solution drawn as the project's view
// asks (a route, several routes, a fitted line, a selection), the best value during a run, and
// the charts of a comparison. Each comes with a caption that says what is shown and how to read
// it, and with words that carry the same for someone who cannot see it. Nothing is told by
// color alone: routes carry their number, lines of another meaning are dashed, chosen items are
// filled and checked, and every figure with more than one kind of mark has a legend.

import { type Comparison, feasibleAt } from "../../engine/compare.ts";
import { buildCurve, isPair, objectiveName, objectivesOf, type PlainSolution, type Project } from "../../engine/project.ts";
import { METHODS } from "../../engine/methods/index.ts";
import type { FrontResult, SingleResult as RunResult } from "../../engine/run.ts";
import { count, show } from "../report-html.ts";
import { type Figure, type Paint, pathOf, SERIES_COLORS, seriesStyle, type Shape, type Words } from "./figure.ts";
import { crosses, everyNth, LabelPlacer, type Mark, type Placed, type Segment, textWidth } from "./labels.ts";
import { binsFor, FONT_PT, logTicks, logViewOf, maxNTicks, minorText, powerText, PT, scalarLabels, tickText, useLog, viewOf } from "./scale.ts";

const W = 440, LINE = 18;
/** More points than this are not all labeled: every k-th is, so that at most this many labels are drawn. */
export const LABEL_LIMIT = 40;

const numbers = (value: unknown): number[] | undefined => (Array.isArray(value) && value.every((v) => typeof v === "number" && Number.isFinite(v)) ? value : undefined);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const c2 = (v: number) => Math.round(v * 100) / 100;
// a stored result is not trusted, so a "number" may be anything
const short = (value: number) => (typeof value === "number" ? show(Number(value.toPrecision(3))) : show(value));
const unitOf = (unit?: string) => (unit ? ` (${unit})` : "");
const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
const evaluations = (n: number) => plural(n, "evaluation");
/** A text cut to a width, so that a long name from a project cannot leave the figure. */
function fit(text: string, width: number, bold = false): string {
  if (textWidth(text, 12, bold) <= width) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}...`, 12, bold) > width) cut = cut.slice(0, -1);
  return `${cut}...`;
}

// ---------------------------------------------------------------- axes

// Sizes as matplotlib's defaults give them, in points times PT (owner decision 56): the padding of
// tight_layout, the tick marks and their gap to the labels, the spines, the lines and the marks.
const PAD = 1.08 * FONT_PT * PT, TICK = 3.5 * PT, SPINE = 0.8 * PT, LW = 1.5 * PT, MS = 6;
// the box of a line of text at 12 units in DejaVu Sans, as matplotlib measures it ("lp"): above and below the baseline
const ASC = 9.1, DESC = 2.5;
/** The height of a chart with a value axis, and of a chart with one row for each solver: the script's figure sizes (5.1 by 3.4 inches, and 1.2 + 0.6 inches a row) at PT units a point. */
export const CHART_H = Math.round(3.4 * 72 * PT);
const rowsHeight = (rows: number) => Math.round((1.2 + 0.6 * rows) * 72 * PT);

/**
 * One axis: its view (`low` and `high`) and ticks in the space it is drawn in (the values, or their
 * logarithms), the labeled ticks as text, the ticks without a label (`minor`), the text of an
 * offset or a power of ten that the labels share (`offset`), and for a log axis the powers of ten
 * from one labeled tick to the next (`every`, when only powers are labeled).
 */
interface Scale { low: number; high: number; ticks: number[]; labels: string[]; f: (v: number) => number; minor?: number[]; offset?: string; every?: number }
/** An axis that is laid out once its length is known, as matplotlib's locators are. */
type Axis = Scale | ((length: number, dir: "x" | "y") => Scale);

/**
 * An axis of values as matplotlib draws it: the data with a margin of 5 percent (or the view that is
 * given), MaxNLocator's ticks and ScalarFormatter's labels, or a logarithmic axis with a label at
 * powers of ten. A log axis with fewer than three powers in view also labels some of its minor
 * ticks (2 and 5 times a power, then all), so that it has three labels: matplotlib does much the same.
 */
function auto(values: number[], options: { log?: boolean; view?: [number, number] } = {}): Axis {
  const low = Math.min(...values), high = Math.max(...values);
  return (length, dir) => {
    const bins = binsFor(length, dir);
    if (!options.log) {
      const [vmin, vmax] = options.view ?? viewOf(low, high);
      const ticks = maxNTicks(vmin, vmax, bins, 3), { labels, offset } = scalarLabels(ticks, vmin, vmax);
      return { low: vmin, high: vmax, ticks, labels, offset, f: (v) => v };
    }
    const [lo, hi] = logViewOf(low, high), { major, minor, stride } = logTicks(lo, hi, Math.max(2, bins));
    let labeled = major, rest = minor;
    for (const subs of [[2, 5], [2, 3, 4, 5, 6, 7, 8, 9]]) {
      if (labeled.length >= 3) break;
      const add = minor.filter((e) => subs.some((s) => Math.abs(e - Math.floor(e + 1e-9) - Math.log10(s)) < 1e-9));
      labeled = [...major, ...add].sort((a, b) => a - b);
      rest = minor.filter((e) => !add.includes(e));
    }
    if (labeled.length < 3) {
      // a view within less than a power of ten: round values as on a linear axis, placed on the log axis, as matplotlib falls back to its AutoLocator
      const values = maxNTicks(10 ** lo, 10 ** hi, bins, 3).filter((v) => v > 0), { labels } = scalarLabels(values, 10 ** lo, 10 ** hi);
      return { low: lo, high: hi, ticks: values.map(Math.log10), labels, minor: minor.filter((e) => !values.some((v) => Math.abs(Math.log10(v) - e) < 1e-9)), f: Math.log10 };
    }
    const labels = labeled.map((e) => (major.includes(e) ? powerText(Math.round(e)) : minorText(e)));
    return { low: lo, high: hi, ticks: labeled, labels, minor: rest, f: Math.log10, ...(labeled === major && { every: stride }) };
  };
}
const valueAxis = (values: number[]) => auto(values, { log: useLog(values) });
const resolve = (axis: Axis, length: number, dir: "x" | "y") => (typeof axis === "function" ? axis(length, dir) : axis);

/**
 * The frame of a chart between `top` and `bottom`, as matplotlib draws an axes with tight_layout:
 * a box of four spines, tick marks outside, tick labels in the color of text, light grid lines at
 * the ticks (`grid`), and the titles of the axes. The left edge follows the widest tick label of
 * the value axis, so no label is ever cut there, and a label that would touch its neighbor along
 * the bottom is skipped.
 */
function frame(xAxis: Axis, yAxis: Axis, xTitle: string, yTitle: string, top: number, bottom: number, options: { xLabels?: boolean; left?: number; grid?: "" | "x" | "y" | "xy" } = {}) {
  const { xLabels = true, grid = "y" } = options;
  let y = resolve(yAxis, bottom - top, "y");
  // the power of ten or offset of the value axis stands above its top
  if (y.offset) y = resolve(yAxis, bottom - (top += ASC + DESC + 2), "y");
  const left = options.left ?? leftOf(y, !!yTitle);
  let right = W - PAD, x = resolve(xAxis, right - left, "x");
  // the last label along the bottom may stand out past the frame: tight_layout makes room for it
  const lastAt = (s: Scale) => left + ((s.ticks.at(-1)! - s.low) / (s.high - s.low)) * (right - left);
  if (xLabels && x.ticks.length) {
    const over = lastAt(x) + textWidth(x.labels.at(-1)!) / 2 - (W - PAD);
    if (over > 0) x = resolve(xAxis, (right -= over) - left, "x");
  }
  const px = (v: number) => left + ((x.f(v) - x.low) / (x.high - x.low)) * (right - left);
  const py = (v: number) => bottom - ((y.f(v) - y.low) / (y.high - y.low)) * (bottom - top);
  const xAt = (t: number) => left + ((t - x.low) / (x.high - x.low)) * (right - left), yAt = (t: number) => bottom - ((t - y.low) / (y.high - y.low)) * (bottom - top);
  const xs = x.ticks.map(xAt), ys = y.ticks.map(yAt);
  // every k-th label along the bottom, with the smallest k at which neighbors keep a gap
  let every = 1;
  const widths = x.labels.map((t) => textWidth(t));
  while (every < xs.length && xs.some((at, i) => i % every === 0 && i + every < xs.length && xs[i + every] - at < (widths[i] + widths[i + every]) / 2 + 8)) every++;
  const mark = (x1: number, y1: number, x2: number, y2: number, minor = false): Shape => ({ kind: "line", x1, y1, x2, y2, stroke: "ink", width: minor ? 0.6 * PT : SPINE });
  const titleAt = bottom + 2 * TICK + ASC + DESC + 4 * PT + ASC;
  const shapes: Shape[] = [
    ...(grid.includes("y") ? ys.map((at): Shape => ({ kind: "line", x1: left, x2: right, y1: at, y2: at, stroke: "grid", width: SPINE })) : []),
    ...(grid.includes("x") ? xs.map((at): Shape => ({ kind: "line", x1: at, x2: at, y1: top, y2: bottom, stroke: "grid", width: SPINE })) : []),
    { kind: "rect", x: left, y: top, w: right - left, h: bottom - top, stroke: "ink", width: SPINE },
    ...(y.minor ?? []).map((t) => mark(left - 2 * PT, yAt(t), left, yAt(t), true)),
    ...(x.minor ?? []).map((t) => mark(xAt(t), bottom, xAt(t), bottom + 2 * PT, true)),
    ...ys.flatMap((at, i): Shape[] => [
      mark(left - TICK, at, left, at),
      { kind: "text", x: left - 2 * TICK, y: at + 4.4, text: y.labels[i], anchor: "end", fill: "ink", tick: "y" },
    ]),
    ...xs.flatMap((at, i): Shape[] => [
      mark(at, bottom, at, bottom + TICK),
      ...(xLabels && i % every === 0 ? [{ kind: "text", x: at, y: bottom + 2 * TICK + ASC, text: x.labels[i], anchor: "middle", fill: "ink", tick: "x" } as Shape] : []),
    ]),
    ...(y.offset ? [{ kind: "text", x: left, y: top - DESC - 2, text: y.offset, fill: "ink" } as Shape] : []),
    ...(xLabels && x.offset ? [{ kind: "text", x: right, y: titleAt, text: x.offset, anchor: "end", fill: "ink" } as Shape] : []),
    ...(xLabels && xTitle ? [{ kind: "text", x: (left + right) / 2, y: titleAt, text: fit(xTitle, right - left - (x.offset ? 2 * textWidth(x.offset) + 16 : 0)), anchor: "middle", fill: "ink" } as Shape] : []),
    ...(yTitle ? [{ kind: "text", x: PAD + ASC, y: (top + bottom) / 2, text: fit(yTitle, bottom - top + 16), anchor: "middle", fill: "ink", turned: true } as Shape] : []),
  ];
  return { shapes, px, py, left, right, top, x, y };
}
/** Where the plot starts: the padding, the title of the value axis and its gap, the widest tick label, its gap and the tick. */
const leftOf = (y: Scale, titled = true) => PAD + (titled ? ASC + DESC + 4 * PT : 0) + Math.max(0, ...y.labels.map((t) => textWidth(t))) + 2 * TICK;
/** Where the plot ends at the bottom, above the tick labels, the title of the axis and the padding. */
const bottomOf = (height: number) => height - PAD - (2 * TICK + ASC + DESC + 4 * PT + ASC + DESC);

// ---------------------------------------------------------------- legends

interface Entry { text: string; width: number; swatch: (x: number, y: number) => Shape[]; series?: number }
const lineEntry = (text: string, stroke: Paint, width: number, dash?: string, series?: number): Entry => ({
  text, width: 40, series, swatch: (x, y) => [{ kind: "line", x1: x, x2: x + 40, y1: y, y2: y, stroke, width, dash, cap: dash ? undefined : "round", series }],
});
const dotAt = (cx: number, cy: number): Shape => ({ kind: "circle", cx, cy, r: 3, fill: "ink", stroke: "surface", width: 1.5 });
const squareAt = (cx: number, cy: number, size: number): Shape => ({ kind: "rect", x: cx - size / 2, y: cy - size / 2, w: size, h: size, fill: "surface", stroke: "ink", width: 2 });
const hollowAt = (cx: number, cy: number, r: number): Shape => ({ kind: "circle", cx, cy, r, fill: "surface", stroke: "ink", width: 1.5 });
const checkAt = (cx: number, cy: number): Shape => ({ kind: "path", d: `M${cx - 4},${cy} l3,4 l6,-8`, stroke: "ink", width: 2, cap: "round" });

/** The key of a figure, under it: each row of entries flows from the left and wraps, and each list starts a new row. */
function legend(top: number, rows: Entry[][]): { shapes: Shape[]; bottom: number } {
  const shapes: Shape[] = [];
  let y = top;
  for (const row of rows) {
    let x = 24;
    for (const entry of row) {
      const wide = entry.width + 8 + textWidth(entry.text) + 18;
      if (x > 24 && x + wide - 18 > W - 12) {
        x = 24;
        y += LINE;
      }
      shapes.push(...entry.swatch(x, y + 9), { kind: "text", x: x + entry.width + 8, y: y + 13, text: fit(entry.text, W - 20 - x - entry.width), series: entry.series });
      x += wide;
    }
    y += LINE;
  }
  return { shapes, bottom: y + 6 };
}

/** matplotlib's dashed line ("--") at the width of a line of a chart. */
const DASHED = `${c2(3.7 * LW)} ${c2(1.6 * LW)}`;
/** An entry of a legend inside a chart: a short line as the handle, with a mark at its middle when the series has one. */
const handleEntry = (text: string, stroke: Paint, dash?: string, series?: number, mark?: number): Entry => ({
  text, width: 24, series,
  swatch: (x, y) => [{ kind: "line", x1: x, x2: x + 24, y1: y, y2: y, stroke, width: LW, dash, series }, ...(mark !== undefined ? [markAt(mark, x + 12, y)] : [])],
});

/**
 * The legend of a chart, inside its axes as matplotlib's `ax.legend()` puts it: at the "best" of
 * nine places, the first in matplotlib's order that no line of the chart crosses, or else the one
 * that fewest lines cross. A light frame with round corners on the color of the page, the handle of
 * each entry before its words, in matplotlib's spacing.
 */
function legendInside(plot: { left: number; right: number; top: number; py: (v: number) => number }, bottom: number, entries: Entry[], lines: number[][][]): Shape[] {
  const em = 12, pad = 0.4 * em, row = ASC + DESC, gap = 0.5 * em, handle = 2 * em, space = 0.8 * em, edge = 0.5 * em;
  // a legend wider than the axes is cut to their width, where matplotlib would let it run out of the axes
  const texts = entries.map((e) => fit(e.text, plot.right - plot.left - 2 * edge - handle - space - 2 * pad));
  const w = 2 * pad + handle + space + Math.max(...texts.map((t) => textWidth(t))), h = 2 * pad + entries.length * row + (entries.length - 1) * gap;
  const xs = { left: plot.left + edge, center: (plot.left + plot.right - w) / 2, right: plot.right - edge - w };
  const ys = { upper: plot.top + edge, center: (plot.top + bottom - h) / 2, lower: bottom - edge - h };
  // upper right, upper left, lower left, lower right, right, center left, center right, lower center, upper center, center
  const places: [keyof typeof xs, keyof typeof ys][] = [["right", "upper"], ["left", "upper"], ["left", "lower"], ["right", "lower"], ["right", "center"], ["left", "center"], ["right", "center"], ["center", "lower"], ["center", "upper"], ["center", "center"]];
  let best: { x: number; y: number; bad: number } | undefined;
  for (const [hx, vy] of places) {
    const box = { x: xs[hx], y: ys[vy], w, h };
    // matplotlib's badness: the data points inside the box, plus the lines that cross it
    const inside = lines.reduce((n, points) => n + points.filter(([px, py]) => px >= box.x && px <= box.x + w && py >= box.y && py <= box.y + h).length, 0);
    const bad = inside + lines.filter((points) => points.some((p, k) => k > 0 && crosses([points[k - 1][0], points[k - 1][1], p[0], p[1]], box)) || (points.length === 1 && crosses([points[0][0], points[0][1], points[0][0], points[0][1]], box))).length;
    if (!best || bad < best.bad) best = { x: box.x, y: box.y, bad };
    if (bad === 0) break;
  }
  const { x, y } = best!;
  return [
    { kind: "rect", x, y, w, h, rx: 0.2 * em, fill: "surface", stroke: "grid", width: PT },
    ...entries.flatMap((entry, i): Shape[] => {
      const top = y + pad + i * (row + gap);
      return [...entry.swatch(x + pad, top + row / 2), { kind: "text", x: x + pad + handle + space, y: top + ASC, text: texts[i], fill: "ink", series: entry.series }];
    }),
  ];
}

// ---------------------------------------------------------------- maps: one route, several routes

const MAP = 300, MARGIN = 30;

/** Points on a map: one scale for both directions, so that distances look as they are. */
function mapScale(xs: number[], ys: number[], rows: number[]) {
  const allX = rows.map((r) => xs[r]), allY = rows.map((r) => ys[r]);
  const minX = Math.min(...allX), minY = Math.min(...allY);
  const spanX = Math.max(...allX) - minX || 1, spanY = Math.max(...allY) - minY || 1;
  const k = Math.min((W - 2 * MARGIN) / spanX, (MAP - 2 * MARGIN) / spanY);
  return {
    k,
    px: (r: number) => MARGIN + (W - 2 * MARGIN - spanX * k) / 2 + (xs[r] - minX) * k,
    py: (r: number) => MAP - MARGIN - (MAP - 2 * MARGIN - spanY * k) / 2 - (ys[r] - minY) * k,
  };
}

/** The bar under a map that says how long a round distance is, with the unit when both directions share one. */
function scaleBar(k: number, unit: string, y: number): { shapes: Shape[]; text: string } {
  const raw = 90 / k, power = 10 ** Math.floor(Math.log10(raw)), value = [5, 2, 1].find((m) => m * power <= raw)! * power;
  const text = `${tickText(value, value)}${unit}`, x = 24, end = x + value * k;
  return {
    text,
    shapes: [
      { kind: "path", d: `M${x},${y - 4} V${y + 4} M${x},${y} H${Math.round(end * 100) / 100} M${Math.round(end * 100) / 100},${y - 4} V${y + 4}`, stroke: "muted" },
      { kind: "text", x: end + 8, y: y + 4, text },
    ],
  };
}

const labelShapes = (label: Placed, extra: Partial<Shape> = {}): Shape[] => [
  ...(label.leader ? [{ kind: "line", x1: label.leader[0], y1: label.leader[1], x2: label.leader[2], y2: label.leader[3], stroke: "muted" } as Shape] : []),
  { kind: "text", x: label.x, y: label.y, text: label.text, halo: true, fill: "ink", ...extra } as Shape,
];

/** What a view says about a table of distances: the table, or nothing when it is not there or does not cover the rows. */
function distances(project: Project, name: string | undefined, rows: number) {
  const table = (project.data ?? []).find((t) => t.kind === "matrix" && t.name === name);
  if (!table || table.kind !== "matrix" || table.values.length < rows || table.values.some((row) => !numbers(row) || row.length < rows)) return undefined;
  return { values: table.values, unit: table.unit ? ` ${table.unit}` : "" };
}
/** The length of a closed tour as the table gives it, leg by leg, as words: four digits, with the unit of the table, or named as a length when the table has none. */
function lengthOf(table: { values: number[][]; unit: string }, nodes: number[]): string {
  const length = show(Number(nodes.reduce((sum, node, n) => sum + table.values[node][nodes[(n + 1) % nodes.length]], 0).toPrecision(4)));
  return table.unit ? `${length}${table.unit}` : `length ${length}`;
}

/** The words about labels that were not drawn, for a caption. Empty when every point has its label. */
function labelNote(total: number, step: number, missing: number, what: string): string {
  return (step > 1 ? ` Only every ${ordinal(step)} ${what} is numbered, because ${count(total)} numbers would not fit.` : "") +
    (missing > 0 ? ` ${plural(missing, "number is", "numbers are")} left out where no free place was found. The solution table has them all.` : "");
}
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

type AnyView = {
  kind: string; variable?: string; x?: string; y?: string; depot?: number; distance?: string; demand?: string; expression?: string; size?: string;
  time?: string; machine?: string; capacity?: string; adjacency?: string; cost?: string; customer_x?: string; customer_y?: string;
};

/**
 * The series of route g (S5.4). Routes take the colors of the palette around the color wheel, so that two routes in a row never
 * share a hue: blue, ochre, green, purple, brown, steel blue, then the neutral ink. The palette keeps its own order for the
 * solvers. After the seventh route the colors start again with dashes (owner decision 25).
 */
const ROUTE_COLORS = [0, 1, 4, 5, 3, 2, 6];
export const routeSeries = (g: number) => ROUTE_COLORS[g % ROUTE_COLORS.length] + ROUTE_COLORS.length * Math.floor(g / ROUTE_COLORS.length);

/**
 * What a view gives: the figure, or the reason there is none. `words` is a view with too many
 * items to draw, told in words. `misfit` is data that do not fit the view. `unknown` is a kind
 * of view that this code does not know.
 */
export type Drawn = { figure: Figure } | { words: string } | { misfit: true } | { unknown: string } | undefined;
const MISFIT = { misfit: true } as const;

/**
 * The solution drawn as the project's view asks. Undefined when the project has no view.
 */
export function solutionFigure(project: Project, solution: PlainSolution, curve?: number[]): Drawn {
  // a file may hold a kind of view that is newer than this code
  const view = project.view as AnyView | undefined;
  if (!view) return undefined;
  const column = (name?: string) => (project.data ?? []).flatMap((t) => (t.kind === "columns" ? t.columns : [])).find((col) => col.name === name);
  const cx = column(view.x), cy = column(view.y), xs = numbers(cx?.values), ys = numbers(cy?.values);
  const mapUnit = cx?.unit && cx.unit === cy?.unit ? ` ${cx.unit}` : "";

  if (view.kind === "route") {
    const order = numbers(solution[view.variable!]);
    if (!xs || !ys || !order || order.length === 0 || order.some((i) => xs[i] === undefined || ys[i] === undefined)) return MISFIT;
    const { px, py, k } = mapScale(xs, ys, xs.map((_, i) => i));
    const marks: Mark[] = order.map((i) => ({ x: px(i), y: py(i), r: i === order[0] ? 6 : 3 }));
    const segments: Segment[] = order.map((i, n) => [px(i), py(i), px(order[(n + 1) % order.length]), py(order[(n + 1) % order.length])]);
    const placer = new LabelPlacer({ x: 2, y: 2, w: W - 4, h: MAP - 4 }, segments, marks);
    // every k-th point of the trip when there are too many, taken in the order of the data so that labels stay where they are from one solution to the next
    const step = everyNth(order.length, LABEL_LIMIT), at = new Map(order.map((i, n) => [i, n]));
    const wanted = [...order].sort((a, b) => a - b).filter((i) => at.get(i)! % step === 0);
    const labels = wanted.flatMap((i) => placer.place(String(i), [marks[at.get(i)!]]) ?? []);
    const table = distances(project, view.distance, xs.length);
    const length = table ? `, ${lengthOf(table, order)}` : "";
    const bar = scaleBar(k, mapUnit, MAP + 8);
    const key = legend(MAP + 22, [[
      lineEntry(`Round trip, ${plural(order.length, "point")}${length}`, "accent", 2),
      { text: "Start", width: 12, swatch: (x, y) => [squareAt(x + 6, y, 10)] },
      { text: "Point, with its number", width: 8, swatch: (x, y) => [dotAt(x + 4, y)] },
    ]]);
    const words = `Round trip through ${plural(order.length, "point")}${length}, in this order: ${order.join(", ")}, and back to ${order[0]}.`;
    return {
      figure: {
        width: W, height: key.bottom, title: "Drawing of the route", words,
        caption: [
          `Round trip through ${plural(order.length, "point")}, placed by `, { code: view.x! }, " and ", { code: view.y! }, ` on one scale for both directions (the bar is ${bar.text} long). The square is where the trip starts, at point ${order[0]}. The numbers are the positions of the points, and the order of the trip is in the solution table.`,
          ...(table ? [" The length is read from the data table ", { code: view.distance! }, "."] : []),
          labelNote(order.length, step, wanted.length - labels.length, "point of the trip"),
        ],
        shapes: [
          { kind: "path", d: `${pathOf(order.map((i) => [px(i), py(i)]))} Z`, stroke: "accent", width: 2, cap: "round" },
          ...order.slice(1).map((i) => dotAt(px(i), py(i))),
          squareAt(px(order[0]), py(order[0]), 10),
          ...labels.flatMap((label) => labelShapes(label)),
          ...bar.shapes, ...key.shapes,
        ],
      },
    };
  }

  if (view.kind === "routes") {
    const value = solution[view.variable!], depot = view.depot!;
    const groups = Array.isArray(value) && value.every((g) => numbers(g)) ? (value as number[][]) : undefined;
    // the items skip the row of the depot: item i is row i before it, and row i + 1 from it on
    const row = (item: number) => item + (item >= depot ? 1 : 0);
    if (!xs || !ys || !groups || xs[depot] === undefined || ys[depot] === undefined || groups.flat().some((i) => xs[row(i)] === undefined || ys[row(i)] === undefined)) return MISFIT;
    const { px, py, k } = mapScale(xs, ys, [depot, ...groups.flat().map(row)]);
    // With a table of distances the legend gives the length that the table gives, which is the one an objective built on it uses.
    // Without one it gives no length: a straight-line length could disagree with the result.
    const table = distances(project, view.distance, xs.length);
    // The load of a route is the sum of the demand of its stops (S5.2), from a column with one value for each item or one for each row.
    const demandColumn = column(view.demand), demand = numbers(demandColumn?.values);
    const demandOf = demand?.length === xs.length ? (item: number) => demand[row(item)] : demand?.length === groups.flat().length ? (item: number) => demand[item] : undefined;
    const loadOf = (stops: number[]) => {
      const load = show(Number(stops.reduce((sum, item) => sum + demandOf!(item), 0).toPrecision(6)));
      return demandColumn?.unit ? `${load} ${demandColumn.unit}` : `load ${load}`;
    };
    const used = groups.flatMap((stops, g) => {
      if (stops.length === 0) return [];
      const nodes = [depot, ...stops.map(row)];
      return [{ g, series: routeSeries(g), stops, rows: stops.map(row), nodes, text: `Route ${g}: ${plural(stops.length, "stop")}${table ? `, ${lengthOf(table, nodes)}` : ""}${demandOf ? `, ${loadOf(stops)}` : ""}` }];
    });
    const empty = groups.length - used.length, items = used.flatMap((r) => r.stops).sort((a, b) => a - b);
    const depotMark: Mark = { x: px(depot), y: py(depot), r: 7 };
    const stopMark = new Map(items.map((i): [number, Mark] => [i, { x: px(row(i)), y: py(row(i)), r: 3 }]));
    const segmentsOf = (nodes: number[]): Segment[] => nodes.map((node, n) => [px(node), py(node), px(nodes[(n + 1) % nodes.length]), py(nodes[(n + 1) % nodes.length])]);
    const placer = new LabelPlacer({ x: 2, y: 2, w: W - 4, h: MAP - 4 }, used.flatMap((r) => segmentsOf(r.nodes)), [depotMark, ...stopMark.values()]);
    const step = everyNth(items.length, LABEL_LIMIT), wanted = items.filter((i) => i % step === 0);
    // A stop is numbered by its row in the data (S5.2), the row that places it and that the table of distances uses.
    // With the depot in row 0 that is the usual numbering: the depot is 0 and the customers are 1 to n.
    const stopLabels = wanted.flatMap((i) => placer.place(String(row(i)), [stopMark.get(i)!]) ?? []);
    const depotLabel = placer.place("Depot", [depotMark], true);
    // The name of a route stands beside its line, so that a route is never told by its color alone: at the middle of one of
    // its longest legs, and first of those between two stops, because near the depot the routes run close to each other.
    const routeLabels = used.map((r) => {
      const long = (legs: Segment[]) => legs.sort((a, b) => Math.hypot(b[2] - b[0], b[3] - b[1]) - Math.hypot(a[2] - a[0], a[3] - a[1]));
      const all = segmentsOf(r.nodes), legs = [...long(all.slice(1, -1)), ...long([all[0], ...(all.length > 1 ? [all.at(-1)!] : [])])].slice(0, 5);
      return placer.place(`Route ${r.g}`, legs.map(([x1, y1, x2, y2]) => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, r: 2 })), true);
    });
    const unlabeled = routeLabels.filter((label) => !label).length;
    const bar = scaleBar(k, mapUnit, MAP + 8);
    const key = legend(MAP + 22, [
      [{ text: `Depot, row ${depot}`, width: 14, swatch: (x, y) => [squareAt(x + 7, y, 12)] }, { text: "Stop, with its row in the data", width: 8, swatch: (x, y) => [dotAt(x + 4, y)] }],
      ...used.map((r) => [lineEntry(r.text, seriesStyle(r.series).paint, 2, seriesStyle(r.series).dash, r.series)]),
    ]);
    const words = `${plural(used.length, "route")} from the depot and back. ${used.map((r) => `${r.text}, in this order: ${r.rows.join(", ")}.`).join(" ")}`;
    return {
      figure: {
        width: W, height: key.bottom, title: "Drawing of the routes", words,
        caption: [
          "Each line is one route: it leaves the depot (the square), visits its stops in order and returns. A route has its own color and, beside its line, its name in bold. The list under the map gives the stops of each route",
          ...(table ? [" and its length, read from the data table ", { code: view.distance! }] : []),
          ...(demandOf ? [`${table ? "," : ""} and its load, the sum of `, { code: view.demand! }, " over its stops"] : []),
          ". The numbers at the dots are the rows of ", { code: view.x! }, " and ", { code: view.y! }, ", which place the stops on one scale for both directions",
          ` (the bar is ${bar.text} long). The depot is row ${depot}, so item i of `, { code: view.variable! },
          depot === 0 ? " is row i + 1." : ` is row i below row ${depot} and row i + 1 from it on.`,
          empty > 0 ? ` ${count(empty)} of ${plural(groups.length, "group")} ${empty === 1 ? "is" : "are"} empty and ${empty === 1 ? "is" : "are"} not drawn.` : "",
          labelNote(items.length, step, wanted.length - stopLabels.length, "item"),
          unlabeled > 0 ? ` ${plural(unlabeled, "route has", "routes have")} no name on the map, because no free place was found. The list under the map names every route.` : "",
        ],
        shapes: [
          // Under each line a wider line in the color of the page, so that where two routes cross or leave the depot side by side, each reads as its own line.
          ...used.flatMap((r): Shape[] => {
            const d = `${pathOf(r.nodes.map((node) => [px(node), py(node)]))} Z`, style = seriesStyle(r.series);
            return [{ kind: "path", d, stroke: "surface", width: 5, cap: "round" }, { kind: "path", d, stroke: style.paint, width: 2, dash: style.dash, cap: "round", series: r.series }];
          }),
          ...items.map((i) => dotAt(px(row(i)), py(row(i)))),
          squareAt(depotMark.x, depotMark.y, 12),
          ...stopLabels.flatMap((label) => labelShapes(label)),
          ...(depotLabel ? labelShapes(depotLabel, { bold: true }) : []),
          ...routeLabels.flatMap((label, n) => (label ? labelShapes(label, { bold: true, series: used[n].series }) : [])),
          ...bar.shapes, ...key.shapes,
        ],
      },
    };
  }

  if (view.kind === "line") {
    if (!xs || !ys || xs.length === 0 || xs.length !== ys.length) return MISFIT;
    let line = curve;
    if (!line) {
      try {
        line = buildCurve(project)?.(solution);
      } catch {
        // the expression of the view cannot be computed: the data are drawn without the line
      }
    }
    if (!Array.isArray(line) || line.length !== xs.length) line = undefined;
    const fitted = line ? xs.map((x, i) => ({ x, y: ys[i], on: line[i] })).filter((p) => finite(p.on)).sort((a, b) => a.x - b.x) : [];
    const has = fitted.length > 1, yUnit = cy?.unit ? ` ${cy.unit}` : "";
    const xAxis = auto(xs), yAxis = auto([...ys, ...fitted.map((p) => p.on)]);
    const xTitle = `${view.x}${unitOf(cx?.unit)}`, yTitle = `${view.y}${unitOf(cy?.unit)}`;
    // With a line, a second panel under the first shows what the first cannot: how far each point is from the line.
    const residuals = fitted.map((p) => p.y - p.on), rAxis = auto([0, ...residuals]);
    // both panels start at the same place, so that a point and its residual are one above the other
    const mainBottom = has ? 204 : 254;
    const left = Math.max(leftOf(resolve(yAxis, mainBottom - 14, "y")), ...(has ? [leftOf(resolve(rAxis, 96, "y"))] : []));
    const main = frame(xAxis, yAxis, xTitle, yTitle, 14, mainBottom, { xLabels: !has, left });
    const lower = has ? frame(xAxis, rAxis, xTitle, `Residual${unitOf(cy?.unit)}`, 226, 322, { left }) : undefined;
    const key = legend(has ? 364 : 296, [[
      { text: "Data", width: 10, swatch: (x, y) => [hollowAt(x + 5, y, 4)] },
      ...(has ? [lineEntry("Fitted line", "accent", 2)] : []),
    ]]);
    const gap = has ? Math.max(...residuals.map(Math.abs)) : undefined;
    const words =
      `${plural(xs.length, "data point")} of ${view.y}${unitOf(cy?.unit)} against ${view.x}${unitOf(cx?.unit)}` +
      (gap !== undefined ? `, with the fitted line. The line is at most ${short(gap)}${yUnit} away from a point. The residuals (data minus line) lie between ${short(Math.min(...residuals))} and ${short(Math.max(...residuals))}${yUnit}.` : ".");
    return {
      figure: {
        width: W, height: key.bottom, title: "Data and fitted line", words,
        caption: [
          words, " Circles are the data",
          ...(has ? [", and the line is ", { code: view.expression! }, `. The lower panel shows each residual, the data value minus the line${cy?.unit ? `, in ${cy.unit}` : ""}, on a scale of its own`] : []),
          ".",
        ],
        shapes: [
          ...main.shapes,
          ...(has ? [{ kind: "path", d: pathOf(fitted.map((p) => [main.px(p.x), main.py(p.on)])), stroke: "accent", width: 2, cap: "round" } as Shape] : []),
          ...xs.map((x, i) => hollowAt(main.px(x), main.py(ys[i]), 4)),
          ...(lower ? [
            ...lower.shapes,
            { kind: "line", x1: lower.left, x2: lower.right, y1: lower.py(0), y2: lower.py(0), stroke: "accent", width: 2 } as Shape,
            ...fitted.flatMap((p): Shape[] => [
              { kind: "line", x1: lower.px(p.x), x2: lower.px(p.x), y1: lower.py(0), y2: lower.py(p.y - p.on), stroke: "muted" },
              hollowAt(lower.px(p.x), lower.py(p.y - p.on), 3),
            ]),
          ] : []),
          ...key.shapes,
        ],
      },
    };
  }

  if (view.kind === "selection") {
    const taken = numbers(solution[view.variable!]);
    if (!taken || taken.length === 0) return MISFIT;
    const sizeColumn = column(view.size), sizes = numbers(sizeColumn?.values);
    const chosen = taken.flatMap((t, i) => (t === 1 ? [i] : []));
    const words = `${count(chosen.length)} of ${plural(taken.length, "item")} are chosen: ${chosen.length ? `positions ${chosen.join(", ")}` : "none"}.`;
    // shortcut: one row of items. Past 80 items the bars are too thin to read, so only the words are shown.
    if (taken.length > 80) return { words };
    const sized = sizes?.length === taken.length ? sizes : undefined, n = taken.length;
    // the positions along the bottom: every one, or every 2nd, 5th, 10th when the numbers would touch
    const top = 30, bottom = sized ? 200 : 70;
    // bars stand on zero, so the axis starts there, as matplotlib's bars do
    const yScale: Axis = sized ? auto([0, ...sized], { view: [0, viewOf(0, Math.max(...sized, 0))[1]] }) : { low: 0, high: 1, ticks: [], labels: [], f: (v) => v };
    const xScale = (every: number): Scale => {
      const ticks = Array.from({ length: n }, (_, i) => i).filter((i) => i % every === 0);
      return { low: -0.5, high: n - 0.5, ticks, labels: ticks.map(String), f: (v) => v };
    };
    const probe = frame(xScale(1), yScale, "", "", top, bottom), cell = (probe.right - probe.left) / n;
    const every = [1, 2, 5, 10, 20, 50].find((e) => e * cell >= textWidth(String(n - 1)) + 6)!;
    const plot = frame(xScale(every), yScale, `Item of ${view.variable}, by its position`, sized ? `${view.size}${unitOf(sizeColumn?.unit)}` : "", top, bottom);
    const wide = Math.max(2, Math.min(28, cell * 0.72));
    const key = legend(bottom + 44, [[
      { text: "Chosen", width: 14, swatch: (x, y) => [{ kind: "rect", x, y: y - 6, w: 12, h: 12, rx: 2, fill: "accent", stroke: "accent" }] },
      { text: "Not chosen", width: 14, swatch: (x, y) => [{ kind: "rect", x, y: y - 6, w: 12, h: 12, rx: 2, fill: "surface", stroke: "axis" }] },
    ]]);
    return {
      figure: {
        width: W, height: key.bottom, title: "Chosen items", words,
        caption: [
          words, ` A filled bar${cell >= 10 ? " with a check mark above it" : ""} is a chosen item, and an empty bar is one that is left out.`,
          ...(sized ? [" The height of a bar is its ", { code: view.size! }, `${unitOf(sizeColumn?.unit)}.`] : []),
        ],
        shapes: [
          ...plot.shapes,
          ...taken.flatMap((t, i): Shape[] => {
            const x = plot.px(i), y = sized ? Math.min(plot.py(Math.max(sized[i], 0)), bottom - 3) : top + 12;
            return [
              { kind: "rect", x: x - wide / 2, y, w: wide, h: bottom - y, rx: 2, fill: t === 1 ? "accent" : "surface", stroke: t === 1 ? "accent" : "axis" },
              // a check mark above every chosen item, so that the fill is not the only sign
              ...(t === 1 && cell >= 10 ? [checkAt(x - 1, y - 9)] : []),
            ];
          }),
          ...key.shapes,
        ],
      },
    };
  }

  if (view.kind === "gantt") return ganttFigure(project, view, solution);
  if (view.kind === "bins") return binsFigure(project, view, solution, column);
  if (view.kind === "graph") return graphFigure(project, view, solution, column);
  if (view.kind === "weights") return weightsFigure(view, solution);
  if (view.kind === "assignment") return assignmentFigure(project, view, solution);
  if (view.kind === "facility") return facilityFigure(project, view, solution, column);
  return { unknown: String(view.kind) };
}

// ---------------------------------------------------------------- the drawings of the problem library

type ColumnOf = (name?: string) => { name: string; unit?: string; values: number[] } | undefined;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** A matrix of the data with rows of equal length and finite numbers, or nothing. */
function matrixOf(project: Project, name?: string) {
  const t = (project.data ?? []).find((t) => t.kind === "matrix" && t.name === name);
  if (!t || t.kind !== "matrix" || t.values.length === 0 || !t.values.every((row) => numbers(row) && row.length === t.values[0].length)) return undefined;
  return { values: t.values, unit: t.unit };
}
/** A rectangle filled with a light tint of its color and edged in the color itself, as matplotlib draws a bar with an alpha and an edge color. Dark text reads on it in both themes. */
const tinted = (x: number, y: number, w: number, h: number, paint: Paint, series?: number): Shape =>
  ({ kind: "path", d: `${pathOf([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])} Z`, fill: paint, opacity: 0.3, stroke: paint, width: PT, series });
/** Positions 0 to n - 1 along an axis, each one unit wide, with a label at every `every`-th. `reverse` puts 0 at the top of a vertical axis. */
const positions = (n: number, every: number, reverse = false, name: (i: number) => string = String): Scale => {
  const ticks = range(n).filter((i) => i % every === 0);
  return { low: reverse ? n - 0.5 : -0.5, high: reverse ? -0.5 : n - 0.5, ticks, labels: ticks.map(name), f: (v) => v };
};
/** The smallest step of labels along an axis of n positions, `cell` wide each, at which the widest label keeps a gap. */
const everyFor = (cell: number, widest: string) => [1, 2, 5, 10, 20, 50, 100].find((e) => e * cell >= textWidth(widest) + 6) ?? 100;
/** Where the legend under a chart starts: under the labels and the title of its bottom axis, at a whole unit, so that the figure has a whole height as the others have. */
const underAxis = (bottom: number) => Math.round(bottom + 2 * TICK + ASC + DESC + 4 * PT + ASC + DESC + 10);
const sumOf = (values: number[]) => values.reduce((a, b) => a + b, 0);
const swatch = (paint: Paint): Entry["swatch"] => (x, y) => [tinted(x, y - 5, 16, 10, paint)];

/**
 * A job shop schedule as a Gantt chart. The order of operations is decoded as the job shop of the
 * problem library does it: operation o belongs to job o // machines, and each time a job appears
 * its next operation starts as early as its job and its machine allow (a semi-active schedule).
 */
function ganttFigure(project: Project, view: AnyView, solution: PlainSolution): Drawn {
  const order = numbers(solution[view.variable!]), time = matrixOf(project, view.time), machine = matrixOf(project, view.machine);
  if (!order || !time || !machine) return MISFIT;
  const J = time.values.length, M = time.values[0].length;
  if (machine.values.length !== J || machine.values[0].length !== M || order.length !== J * M) return MISFIT;
  const step = new Array<number>(J).fill(0), jobReady = new Array<number>(J).fill(0), machineReady = new Array<number>(M).fill(0);
  const ops: { j: number; m: number; start: number; end: number }[] = [];
  for (const o of order) {
    const j = Math.floor(o / M);
    if (!(j >= 0 && j < J) || step[j] >= M) return MISFIT;
    const k = step[j]++, m = machine.values[j][k];
    if (!Number.isInteger(m) || m < 0 || m >= M) return MISFIT;
    const start = Math.max(jobReady[j], machineReady[m]), end = start + time.values[j][k];
    jobReady[j] = machineReady[m] = end;
    ops.push({ j, m, start, end });
  }
  const makespan = Math.max(...jobReady), suffix = time.unit ? ` ${time.unit}` : "";
  // a row for each machine, lower as there are more of them, so that twenty machines still fit a page
  const rowH = M <= 8 ? 28 : M <= 14 ? 22 : 18, top = PAD, bottom = top + M * rowH;
  const plot = frame(auto([0, makespan], { view: [0, viewOf(0, makespan)[1]] }), positions(M, 1, true), `Time${unitOf(time.unit)}`, "Machine", top, bottom, { grid: "x" });
  let unlabeled = 0;
  const bars = ops.flatMap(({ j, m, start, end }): Shape[] => {
    const x = plot.px(start), w = plot.px(end) - x, y = plot.py(m), text = String(j);
    const fits = w >= textWidth(text) + 4;
    if (!fits) unlabeled++;
    return [tinted(x, y - rowH * 0.4, w, rowH * 0.8, seriesStyle(j).paint, j % SERIES_COLORS), ...(fits ? [{ kind: "text", x: x + w / 2, y: y + 4.4, text, anchor: "middle", fill: "ink" } as Shape] : [])];
  });
  const end = plot.px(makespan);
  // Past 14 jobs the colors repeat twice over, so the legend names what a bar is rather than every job: the number in the bar tells the jobs apart.
  const many = J > 14;
  const key = legend(underAxis(bottom), [
    ...(many ? [[{ text: unlabeled === ops.length ? "Operation, in the color of its job" : "Operation, with the number of its job", width: 16, swatch: swatch("series-1") }]] : [range(J).map((j): Entry => ({ text: `Job ${j}`, width: 16, series: j % SERIES_COLORS, swatch: swatch(seriesStyle(j).paint) }))]),
    [lineEntry(`Makespan, ${show(makespan)}${suffix}`, "ink", LW, DASHED)],
  ]);
  const byMachine = range(M).map((m) => `Machine ${m}: jobs ${ops.filter((op) => op.m === m).sort((a, b) => a.start - b.start).map((op) => op.j).join(", ")}.`);
  const words = `Schedule of ${plural(J, "job")} on ${plural(M, "machine")}, ending after ${show(makespan)}${suffix}. ${byMachine.join(" ")}`;
  return {
    figure: {
      width: W, height: key.bottom, title: "Schedule of the jobs", words,
      caption: [
        `Schedule of ${plural(J, "job")} on ${plural(M, "machine")}, ending after ${show(makespan)}${suffix}. Each row is a machine and each bar one operation, from its start to its end, in the color of its job${unlabeled === ops.length ? "" : " and with the job's number in it where it fits"}. `,
        "The operations are taken in the order of ", { code: view.variable! }, ": operation o belongs to job o // machines, and each starts as early as its job and its machine allow. The times are read from ",
        { code: view.time! }, " and the machines from ", { code: view.machine! }, ". The dashed line is the makespan, when the last job ends.",
        many && unlabeled < ops.length ? ` The ${count(J)} jobs share ${SERIES_COLORS} colors, so the number in a bar is what names its job.` : "",
        unlabeled === ops.length
          ? ` Every bar is too short for its job's number${many ? `, and the ${count(J)} jobs share ${SERIES_COLORS} colors, so the picture shows how busy each machine is but cannot tell the jobs apart` : ""}. The text of the drawing lists the jobs of every machine in order.`
          : unlabeled ? ` ${unlabeled === 1 ? "1 bar is too short for its number" : `${count(unlabeled)} bars are too short for their numbers`}. The text of the drawing lists the jobs of every machine in order.` : "",
      ],
      shapes: [
        ...plot.shapes, ...bars,
        { kind: "line", x1: end, x2: end, y1: top, y2: bottom, stroke: "ink", width: LW, dash: DASHED },
        ...key.shapes,
      ],
    },
  };
}

/** The items of each group stacked as one bar, with the capacity as a dashed line. */
/** The bins of first fit: each item of the order in turn goes into the first bin with room, as the bin packing projects pack. */
function firstFit(order: readonly number[], sizes: readonly number[], capacity: number): number[][] {
  const bins: number[][] = [], load: number[] = [];
  for (const i of order) {
    let b = 0;
    while (b < load.length && load[b] + sizes[i] > capacity) b++;
    if (b === load.length) (bins.push([]), load.push(0));
    bins[b].push(i);
    load[b] += sizes[i];
  }
  return bins;
}

function binsFigure(project: Project, view: AnyView, solution: PlainSolution, column: ColumnOf): Drawn {
  const value = solution[view.variable!], sizeColumn = column(view.size), sizes = numbers(sizeColumn?.values);
  const type = project.variables.find((v) => v.name === view.variable)?.type;
  const held = (project.data ?? []).find((t) => t.kind === "number" && t.name === view.capacity);
  const capacity = held?.kind === "number" && finite(held.value) ? held.value : undefined;
  // ordered groups give the items of each group, groups without an order (binary_partition) a row of 0 or 1 for each group,
  // over the items, and an order (permutation) the items packed in turn into the first bin with room (first fit)
  const rows = Array.isArray(value) && value.every((g) => numbers(g)) ? (value as number[][]) : undefined;
  const groups = type === "binary_partition" ? rows?.map((row) => range(row.length).filter((i) => row[i] === 1))
    : type === "permutation" ? (numbers(value) && sizes && capacity !== undefined && (value as number[]).length === sizes.length ? firstFit(value as number[], sizes, capacity) : undefined)
    : rows;
  if (!groups || !sizes || groups.flat().some((i) => sizes[i] === undefined)) return MISFIT;
  const used = groups.flatMap((items, g) => (items.length ? [{ g, items, fill: sumOf(items.map((i) => sizes[i])) }] : []));
  if (used.length === 0) return MISFIT;
  const n = used.length, unit = sizeColumn?.unit ?? (held?.kind === "number" ? held.unit : undefined), suffix = unit ? ` ${unit}` : "";
  const over = capacity === undefined ? [] : used.filter((b) => b.fill > capacity + 1e-9);
  const high = Math.max(capacity ?? 0, ...used.map((b) => b.fill)), top = PAD, bottom = 240;
  const yAxis = auto([0, high], { view: [0, viewOf(0, high)[1]] });
  const xTitle = `Group of ${view.variable}, by its number`, yTitle = `Total ${view.size}${unitOf(unit)}`;
  const probe = frame(positions(n, 1), yAxis, xTitle, yTitle, top, bottom), cell = (probe.right - probe.left) / n;
  const plot = frame(positions(n, everyFor(cell, String(used.at(-1)!.g)), false, (i) => String(used[i].g)), yAxis, xTitle, yTitle, top, bottom);
  const wide = Math.max(1.5, Math.min(36, cell * 0.75)), pad = Math.min(2, (cell - wide) / 2);
  // Below 6 units a cell has no room for an outline beside its neighbors: the bar that crosses the capacity line shows it alone.
  const outlined = cell >= 6;
  // Every item is numbered or none is: numbers on a few items only would read as if those items were special.
  const numbered = used.every((b) => b.items.every((item) => plot.py(0) - plot.py(sizes[item]) >= 13 && wide >= textWidth(String(item)) + 4));
  const shapes: Shape[] = [...plot.shapes];
  used.forEach((b, i) => {
    let below = 0;
    const x = plot.px(i) - wide / 2;
    for (const item of b.items) {
      const y0 = plot.py(below), y1 = plot.py(below + sizes[item]), text = String(item);
      shapes.push(tinted(x, y1, wide, y0 - y1, "accent"));
      if (numbered) shapes.push({ kind: "text", x: x + wide / 2, y: (y0 + y1) / 2 + 4.4, text, anchor: "middle", fill: "ink" });
      below += sizes[item];
    }
    // a group over the capacity has a dashed outline, so that it is not told by a color
    if (over.includes(b) && outlined) shapes.push({ kind: "rect", x: x - pad, y: plot.py(b.fill) - pad, w: wide + 2 * pad, h: bottom - plot.py(b.fill) + pad, stroke: "ink", width: LW, dash: DASHED });
  });
  if (capacity !== undefined) shapes.push({ kind: "line", x1: plot.left, x2: plot.right, y1: plot.py(capacity), y2: plot.py(capacity), stroke: "ink", width: LW, dash: DASHED });
  const key = legend(underAxis(bottom), [[
    { text: numbered ? "Item, with its number" : "Item", width: 16, swatch: swatch("accent") },
    ...(capacity !== undefined ? [lineEntry(`Capacity, ${show(capacity)}${suffix}`, "ink", LW, DASHED)] : []),
    ...(over.length && outlined ? [{ text: "Group over the capacity", width: 16, swatch: (x: number, y: number) => [{ kind: "rect", x, y: y - 6, w: 16, h: 12, stroke: "ink", width: LW, dash: DASHED } as Shape] }] : []),
  ]]);
  const empty = groups.length - n, items = groups.flat().length;
  const words = `${plural(items, "item")} in ${count(n)} of ${plural(groups.length, "group")}${capacity !== undefined ? `, each with a capacity of ${show(capacity)}${suffix}` : ""}. ` +
    used.map((b) => `Group ${b.g}: ${b.items.length === 1 ? "item" : "items"} ${b.items.join(", ")}, total ${show(b.fill)}${suffix}.`).join(" ") +
    (over.length ? ` ${plural(over.length, "group is", "groups are")} over the capacity: ${over.map((b) => b.g).join(", ")}.` : "");
  return {
    figure: {
      width: W, height: key.bottom, title: "Items in each group", words,
      caption: [
        `${plural(items, "item")} in ${count(n)} of ${plural(groups.length, "group")}. `, ...(type === "permutation" ? ["The items of ", { code: view.variable! }, " are packed in turn into the first group with room for them (first fit), and each bar is one group"] : ["Each bar is one group of ", { code: view.variable! }, " that holds items"]), ", with its items stacked from the bottom in their order. The height of an item is its ",
        { code: view.size! }, `${unitOf(unit)}${numbered ? ", and the number in it is its position" : ""}.`,
        ...(capacity !== undefined ? [" The dashed line is the capacity, ", { code: view.capacity! }, !over.length ? ", and no group goes over it." : outlined ? `, and a dashed outline marks each of the ${count(over.length)} ${over.length === 1 ? "group" : "groups"} that go over it.` : `. ${plural(over.length, "group goes", "groups go")} over it, each a bar that crosses the line, too narrow for an outline.`] : []),
        empty ? ` ${plural(empty, "group is", "groups are")} empty and not drawn.` : "",
        numbered ? "" : " Some items are too small for their numbers, so no item is numbered. The text of the drawing lists the items of every group.",
      ],
      shapes: [...shapes, ...key.shapes],
    },
  };
}

/**
 * The mark of a node of color c: the color and the shape of the series c (both repeat after seven),
 * filled for the first seven colors, hollow for the next seven and with a dot in the middle after
 * that, so that no two of twenty-one colors look the same.
 */
function nodeMark(c: number, x: number, y: number, size: number): Shape[] {
  const mark = markAt(c % SERIES_COLORS, x, y, size), tier = Math.floor(c / SERIES_COLORS) % 3;
  if (tier === 1) return [{ ...mark, fill: "surface", width: 1.5 * PT } as Shape];
  return tier === 2 ? [mark, { kind: "circle", cx: x, cy: y, r: (size * PT) / 6, fill: "surface" }] : [mark];
}

/**
 * More edges than this are not drawn: only the edges in conflict are, so that a dense graph stays a
 * picture and not a gray disk. More conflicts than CONFLICT_LIMIT are not drawn either: the legend counts them.
 */
export const EDGE_LIMIT = 1000, CONFLICT_LIMIT = 200;

/** A graph whose nodes carry their color, on a circle or where two columns place them, with the edges whose ends share a color in bold. */
function graphFigure(project: Project, view: AnyView, solution: PlainSolution, column: ColumnOf): Drawn {
  const color = numbers(solution[view.variable!]), adjacency = matrixOf(project, view.adjacency);
  if (!color || !adjacency || adjacency.values.length !== color.length || adjacency.values[0].length !== color.length || color.some((c) => !Number.isInteger(c) || c < 0)) return MISFIT;
  const n = color.length, xs = numbers(column(view.x)?.values), ys = numbers(column(view.y)?.values);
  const placed = view.x !== undefined;
  if (placed && (!xs || !ys || xs.length !== n || ys.length !== n)) return MISFIT;
  // Without positions the nodes stand on a circle in their order, the first at the top and the rest clockwise: a layout that depends on nothing but n.
  const H = placed ? MAP : 400, R = H / 2 - 34, angle = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const map = placed ? mapScale(xs!, ys!, range(n)) : undefined;
  const px = (i: number) => (map ? map.px(i) : W / 2 + R * Math.cos(angle(i))), py = (i: number) => (map ? map.py(i) : H / 2 + R * Math.sin(angle(i)));
  const edges: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (adjacency.values[i][j] !== 0 || adjacency.values[j][i] !== 0) edges.push([i, j]);
  const conflicts = edges.filter(([i, j]) => color[i] === color[j]);
  const plain = edges.length <= EDGE_LIMIT, drawnConflicts = conflicts.length <= CONFLICT_LIMIT ? conflicts : [];
  const pathOfEdges = (list: [number, number][]) => list.map(([i, j]) => `M${c2(px(i))},${c2(py(i))} L${c2(px(j))},${c2(py(j))}`).join(" ");
  // nodes smaller as there are more, and lines thinner past 200 edges, so that the conflicts stand out of a dense graph
  const size = n <= 40 ? 9 : n <= 100 ? 6 : 4, thin = edges.length > 200 ? 0.5 * PT : PT;
  const step = everyNth(n, LABEL_LIMIT), wanted = range(n).filter((i) => i % step === 0);
  let labels: Shape[] = [], missing = 0;
  if (map) {
    const marks = range(n).map((i): Mark => ({ x: px(i), y: py(i), r: (size * PT) / 2 + 1 }));
    const placer = new LabelPlacer({ x: 2, y: 2, w: W - 4, h: H - 4 }, (plain ? edges : drawnConflicts).map(([i, j]): Segment => [px(i), py(i), px(j), py(j)]), marks);
    const placedLabels = wanted.flatMap((i) => placer.place(String(i), [marks[i]]) ?? []);
    missing = wanted.length - placedLabels.length;
    labels = placedLabels.flatMap((label) => labelShapes(label));
  } else {
    // on the circle each number stands just outside its node, along the line from the center
    labels = wanted.map((i): Shape => {
      const a = angle(i), cos = Math.cos(a), r = R + 6 + (size * PT) / 2;
      return { kind: "text", x: W / 2 + r * cos, y: H / 2 + r * Math.sin(a) + 4.4, text: String(i), anchor: cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle", fill: "ink" };
    });
  }
  const used = [...new Set(color)].sort((a, b) => a - b);
  const key = legend(H + 8, [
    used.map((c): Entry => ({ text: `Color ${c}: ${plural(color.filter((v) => v === c).length, "node")}`, width: 14, series: c % SERIES_COLORS, swatch: (x, y) => nodeMark(c, x + 7, y, 9) })),
    [
      ...(plain && edges.length > conflicts.length ? [lineEntry(`Edge: ${count(edges.length - conflicts.length)} with two colors`, "axis", thin)] : []),
      lineEntry(drawnConflicts.length < conflicts.length ? `Conflict: ${plural(conflicts.length, "edge")}, too many to draw` : `Conflict: ${plural(conflicts.length, "edge")} with one color at both ends`, "ink", 2.5 * PT, DASHED),
    ],
  ]);
  const words = `A graph of ${plural(n, "node")} and ${plural(edges.length, "edge")}, colored with ${plural(used.length, "color")}. ` +
    `${conflicts.length ? `${plural(conflicts.length, "edge joins", "edges join")} two nodes of one color: ${conflicts.map(([i, j]) => `${i} and ${j}`).join(", ")}.` : "No edge joins two nodes of one color."} ` +
    used.map((c) => `Color ${c}: ${plural(color.filter((v) => v === c).length, "node")}, ${range(n).filter((i) => color[i] === c).join(", ")}.`).join(" ");
  return {
    figure: {
      width: W, height: key.bottom, title: "Colored graph", words,
      caption: [
        `A graph of ${plural(n, "node")} and ${plural(edges.length, "edge")}, read from `, { code: view.adjacency! }, ". Each node carries its color from ", { code: view.variable! },
        ", and its shape as well, so that a color is never told by its hue alone. An edge between two nodes of one color is a conflict, drawn bold and dashed.",
        ...(map ? [" The nodes are placed by ", { code: view.x! }, " and ", { code: view.y! }, "."] : [" The nodes stand on a circle in their order, node 0 at the top and the others clockwise."]),
        used.at(-1)! >= SERIES_COLORS ? " After seven colors the shapes repeat: hollow for colors 7 to 13, and with a dot in the middle from color 14." : "",
        plain ? "" : ` The graph has more than ${count(EDGE_LIMIT)} edges, so only the edges in conflict are drawn.`,
        drawnConflicts.length < conflicts.length ? ` ${plain ? "The" : "Of those, the"} ${count(conflicts.length)} edges in conflict are more than ${count(CONFLICT_LIMIT)}, so they are counted in the legend and listed in the text of the drawing, but not drawn.` : "",
        labelNote(n, step, missing, "node"),
      ],
      shapes: [
        ...(plain && edges.length ? [{ kind: "path", d: pathOfEdges(edges.filter(([i, j]) => color[i] !== color[j])), stroke: "axis", width: thin } as Shape] : []),
        ...(drawnConflicts.length ? [{ kind: "path", d: pathOfEdges(drawnConflicts), stroke: "ink", width: 2.5 * PT, dash: DASHED } as Shape] : []),
        ...range(n).flatMap((i) => nodeMark(color[i], px(i), py(i), size)),
        ...labels, ...key.shapes,
      ],
    },
  };
}

/** The share of every item in the sum of a list, as bars, with the equal share as a dashed line. */
function weightsFigure(view: AnyView, solution: PlainSolution): Drawn {
  const w = numbers(solution[view.variable!]);
  const total = w ? sumOf(w) : 0;
  if (!w || w.length === 0 || !(total > 0) || w.some((v) => v < -1e-12 * total)) return MISFIT;
  const n = w.length, share = w.map((v) => (100 * v) / total), equal = 100 / n, top = PAD, bottom = 230;
  // room above the highest bar for its value, as matplotlib's bar_label needs a margin
  const high = Math.max(...share, equal), yAxis = auto([0, high], { view: [0, viewOf(0, high * 1.1)[1]] });
  const xTitle = `Item of ${view.variable}, by its position`, yTitle = "Share of the total (%)";
  const probe = frame(positions(n, 1), yAxis, xTitle, yTitle, top, bottom), cell = (probe.right - probe.left) / n;
  const plot = frame(positions(n, everyFor(cell, String(n - 1))), yAxis, xTitle, yTitle, top, bottom);
  const wide = Math.max(1, Math.min(28, cell * 0.72));
  const pct = (v: number) => `${show(Number(v.toPrecision(3)))}%`;
  // The value stands above a bar from the largest share down, where it touches neither a label already placed nor a taller bar beside it.
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  const values = range(n).filter((i) => share[i] >= 1).sort((a, b) => share[b] - share[a] || a - b).flatMap((i): Shape[] => {
    const text = pct(share[i]), tw = textWidth(text), box = { x: plot.px(i) - tw / 2 - 1, y: plot.py(share[i]) - 4 - ASC, w: tw + 2, h: ASC + DESC };
    const clash = box.y < top || box.x < plot.left || box.x + box.w > plot.right || boxes.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h) ||
      range(n).some((k) => k !== i && Math.abs(plot.px(k) - plot.px(i)) < box.w / 2 + wide / 2 && plot.py(share[k]) < box.y + box.h);
    if (clash) return [];
    boxes.push(box);
    return [{ kind: "text", x: plot.px(i), y: box.y + ASC, text, anchor: "middle", fill: "ink" }];
  });
  const key = legend(underAxis(bottom), [[
    { text: "Share of one item", width: 14, swatch: (x, y) => [{ kind: "rect", x, y: y - 6, w: 12, h: 12, fill: "accent", stroke: "accent" }] },
    lineEntry(`Equal share, ${pct(equal)}`, "ink", LW, DASHED),
  ]]);
  const big = range(n).filter((i) => share[i] >= 1), small = n - big.length, rest = sumOf(range(n).filter((i) => share[i] < 1).map((i) => share[i]));
  const words = `Shares of the ${plural(n, "item")} of ${view.variable} in their total of ${show(total)}. ` +
    (big.length ? `${plural(big.length, "item holds", "items hold")} at least 1%: ${big.map((i) => `${i} (${pct(share[i])})`).join(", ")}.` : "No item holds 1% or more.") +
    (small ? ` ${plural(small, "item holds", "items hold")} less than 1%, together ${pct(rest)}.` : "");
  return {
    figure: {
      width: W, height: key.bottom, title: "Share of each item", words,
      caption: [
        words, " Each bar is the value of one item of ", { code: view.variable! }, " as a percentage of their sum, and the dashed line is the share each would have if all were equal.",
        values.length < big.length ? ` ${plural(big.length - values.length, "share of 1% or more has", "shares of 1% or more have")} no number above the bar, where it would touch another number, a taller bar or the frame. The text of the drawing gives every one.` : "",
      ],
      shapes: [
        ...plot.shapes,
        ...range(n).map((i): Shape => ({ kind: "rect", x: plot.px(i) - wide / 2, y: plot.py(share[i]), w: wide, h: bottom - plot.py(share[i]), fill: "accent", stroke: "accent", width: 0.5 })),
        { kind: "line", x1: plot.left, x2: plot.right, y1: plot.py(equal), y2: plot.py(equal), stroke: "ink", width: LW, dash: DASHED },
        ...values, ...key.shapes,
      ],
    },
  };
}

/** Which column each row is given to, as a grid of rows by columns with the chosen pairs filled, and the cost of each pair where it fits. */
function assignmentFigure(project: Project, view: AnyView, solution: PlainSolution): Drawn {
  const task = numbers(solution[view.variable!]);
  if (!task || task.length === 0 || task.some((t) => !Number.isInteger(t) || t < 0 || t >= task.length)) return MISFIT;
  const n = task.length, cost = view.cost === undefined ? undefined : matrixOf(project, view.cost);
  if (view.cost !== undefined && (!cost || cost.values.length !== n || cost.values[0].length !== n)) return MISFIT;
  // room above the plot for half of the label of row 0
  const suffix = cost?.unit ? ` ${cost.unit}` : "", top = PAD + 6;
  const xTitle = `Column: the value in ${view.variable}`, yTitle = "Row: the position";
  const probe = frame(positions(n, 1), positions(n, 1, true), xTitle, yTitle, top, top + 300);
  // square cells: the plot is as tall as it is wide
  const side = probe.right - probe.left, cell = side / n, bottom = top + side;
  const every = everyFor(cell, String(n - 1));
  const plot = frame(positions(n, every), positions(n, every, true), xTitle, yTitle, top, bottom, { grid: "" });
  // the corner of cell i: the plot's own scales, which keep a cell square unless a label at the right made the plot narrower
  const at = (i: number) => plot.px(i - 0.5), atY = (i: number) => plot.py(i - 0.5), cw = (plot.right - plot.left) / n;
  const paid = cost ? range(n).map((i) => cost.values[i][task[i]]) : undefined;
  const text = (v: number) => show(Number(v.toPrecision(4)));
  const widest = cost ? Math.max(...cost.values.flat().map((v) => textWidth(text(v)))) : Infinity;
  const numbered = cost !== undefined && cell >= widest + 4 && cell >= 15;
  const lines = cell >= 6 ? range(n - 1).map((i) => `M${c2(at(i + 1))},${c2(top)} V${c2(bottom)} M${c2(plot.left)},${c2(atY(i + 1))} H${c2(plot.right)}`).join(" ") : "";
  const dot = Math.max(3, Math.min(cell, cw));
  const total = paid ? ` The total cost is ${show(sumOf(paid))}${suffix}.` : "";
  const key = legend(underAxis(bottom), [[
    { text: paid ? `Chosen pair, ${show(sumOf(paid))}${suffix} in all` : "Chosen pair", width: 14, swatch: (x, y) => [{ kind: "rect", x, y: y - 6, w: 12, h: 12, fill: "accent", stroke: "accent" }] },
    ...(numbered ? [{ text: `Number: the cost of the pair, from ${view.cost}`, width: 14, swatch: (x: number, y: number) => [{ kind: "rect", x, y: y - 6, w: 12, h: 12, fill: "surface", stroke: "axis" } as Shape] }] : []),
  ]]);
  const words = `Each of ${plural(n, "row")} is given one column: ${range(n).map((i) => `${i} to ${task[i]}${paid ? ` (${text(paid[i])}${suffix})` : ""}`).join(", ")}.${total}`;
  return {
    figure: {
      width: W, height: key.bottom, title: "Assignment of rows to columns", words,
      caption: [
        `A grid of ${count(n)} rows by ${count(n)} columns. Row i is position i of `, { code: view.variable! }, ", and its filled cell is the column that position holds, so every row and every column has one filled cell.",
        ...(numbered ? [" The number in a cell is its cost from ", { code: view.cost! }, ", in bold where the pair is chosen."] : cost ? [" The cells are too small for their costs, which the text of the drawing gives for the chosen pairs."] : []),
        total,
      ],
      shapes: [
        ...(lines ? [{ kind: "path", d: lines, stroke: "grid", width: SPINE } as Shape] : []),
        ...range(n).map((i): Shape => ({ kind: "rect", x: plot.px(task[i]) - dot / 2, y: plot.py(i) - dot / 2, w: dot, h: dot, fill: "accent" })),
        ...(numbered ? range(n).flatMap((i) => range(n).map((j): Shape => ({ kind: "text", x: plot.px(j), y: plot.py(i) + 4.4, text: text(cost!.values[i][j]), anchor: "middle", fill: task[i] === j ? "surface" : "muted", bold: task[i] === j }))) : []),
        ...plot.shapes, ...key.shapes,
      ],
    },
  };
}

/** Open and closed sites on a map, with a line from every customer to its nearest open site. */
function facilityFigure(project: Project, view: AnyView, solution: PlainSolution, column: ColumnOf): Drawn {
  const open = numbers(solution[view.variable!]), siteX = column(view.x), sx = numbers(siteX?.values), sy = numbers(column(view.y)?.values);
  const cx = numbers(column(view.customer_x)?.values), cy = numbers(column(view.customer_y)?.values);
  if (!open || !sx || !sy || !cx || !cy || sx.length !== open.length || sy.length !== open.length || cx.length !== cy.length || cx.length === 0) return MISFIT;
  const m = open.length, nC = cx.length, table = view.distance === undefined ? undefined : matrixOf(project, view.distance);
  if (view.distance !== undefined && (!table || table.values.length !== nC || table.values[0].length !== m)) return MISFIT;
  // the distance that decides which open site is nearest: the table's when there is one, as the objective reads it, else a straight line
  const d = (j: number, i: number) => (table ? table.values[j][i] : Math.hypot(cx[j] - sx[i], cy[j] - sy[i]));
  const opened = range(m).filter((i) => open[i] === 1);
  const serve = range(nC).map((j) => (opened.length ? opened.reduce((best, i) => (d(j, i) < d(j, best) ? i : best)) : -1));
  const { px, py, k } = mapScale([...sx, ...cx], [...sy, ...cy], range(m + nC));
  const unit = siteX?.unit && siteX.unit === column(view.customer_x)?.unit && siteX.unit === column(view.y)?.unit ? ` ${siteX.unit}` : "";
  const links: Segment[] = range(nC).filter((j) => serve[j] >= 0).map((j) => [px(m + j), py(m + j), px(serve[j]), py(serve[j])]);
  const siteMarks = range(m).map((i): Mark => ({ x: px(i), y: py(i), r: 7 })), customerMarks = range(nC).map((j): Mark => ({ x: px(m + j), y: py(m + j), r: 3 }));
  const placer = new LabelPlacer({ x: 2, y: 2, w: W - 4, h: MAP - 4 }, links, [...siteMarks, ...customerMarks]);
  // every open site has its number, and the closed ones every k-th, so that at most LABEL_LIMIT numbers are drawn
  const closed = range(m).filter((i) => open[i] !== 1), step = everyNth(closed.length, Math.max(1, LABEL_LIMIT - opened.length));
  const wanted = [...opened, ...closed.filter((_, n) => n % step === 0)];
  const labels = wanted.flatMap((i) => placer.place(String(i), [siteMarks[i]]) ?? []);
  const bar = scaleBar(k, unit, MAP + 8);
  const openSquare = (x: number, y: number): Shape => ({ kind: "rect", x: x - 6, y: y - 6, w: 12, h: 12, fill: "accent", stroke: "surface", width: 1.5 });
  const closedSquare = (x: number, y: number): Shape => ({ kind: "rect", x: x - 5, y: y - 5, w: 10, h: 10, fill: "surface", stroke: "axis", width: 1.5 });
  const key = legend(MAP + 22, [[
    { text: `Open site (${count(opened.length)})`, width: 14, swatch: (x, y) => [openSquare(x + 7, y)] },
    { text: `Closed site (${count(m - opened.length)})`, width: 14, swatch: (x, y) => [closedSquare(x + 7, y)] },
    { text: `Customer (${count(nC)})`, width: 8, swatch: (x, y) => [dotAt(x + 4, y)] },
    lineEntry("To its nearest open site", "axis", PT),
  ]]);
  const words = `${count(opened.length)} of ${plural(m, "site")} ${opened.length === 1 ? "is" : "are"} open${opened.length ? `: ${opened.join(", ")}` : ""}, for ${plural(nC, "customer")}. ` +
    opened.map((i) => `Site ${i} serves ${plural(serve.filter((s) => s === i).length, "customer")}.`).join(" ");
  return {
    figure: {
      width: W, height: key.bottom, title: "Open sites and their customers", words,
      caption: [
        words, " A filled square is an open site and a hollow one a closed site, each with its number. A dot is a customer, and its line goes to the open site nearest to it",
        ...(table ? [" in the data table ", { code: view.distance! }] : [" in a straight line"]), ". The sites are placed by ", { code: view.x! }, " and ", { code: view.y! }, ", the customers by ",
        { code: view.customer_x! }, " and ", { code: view.customer_y! }, `, on one scale for both directions (the bar is ${bar.text} long).`,
        opened.length ? "" : " No site is open, so no customer is served.",
        step > 1 ? ` Every open site is numbered, and only every ${ordinal(step)} closed site, because ${count(m)} numbers would not fit.` : "",
        wanted.length > labels.length ? ` ${plural(wanted.length - labels.length, "number is", "numbers are")} left out where no free place was found.` : "",
      ],
      shapes: [
        ...(links.length ? [{ kind: "path", d: links.map(([x1, y1, x2, y2]) => `M${c2(x1)},${c2(y1)} L${c2(x2)},${c2(y2)}`).join(" "), stroke: "axis", width: PT } as Shape] : []),
        ...customerMarks.map((p) => dotAt(p.x, p.y)),
        ...range(m).map((i) => (open[i] === 1 ? openSquare(px(i), py(i)) : closedSquare(px(i), py(i)))),
        ...labels.flatMap((label) => labelShapes(label, open[Number(label.text)] === 1 ? { bold: true } : {})),
        ...bar.shapes, ...key.shapes,
      ],
    },
  };
}

// ---------------------------------------------------------------- the best value during a run

/**
 * The best value at the checkpoints of a run, against evaluations, as a line that moves in
 * steps: the best value holds until the next improvement. Where the best candidate so far
 * breaks a constraint, its value is not a result, so that part is dashed and gray and the
 * legend and the caption say so. `at` marks one checkpoint, for a reader who steps through
 * them. Undefined when the run recorded too few values.
 */
export function historyFigure(result: RunResult, unit: string | undefined, at?: number): Figure | undefined {
  const feasible = feasibleAt(result);
  const points = result.history.nfe.map((n, i) => ({ n, v: result.history.best[i] as number, ok: feasible[i] })).filter((p) => finite(p.v) && typeof p.n === "number");
  if (points.length < 2) return undefined;
  const values = points.map((p) => p.v), log = useLog(values), suffix = unit ? ` ${unit}` : "";
  const bottom = bottomOf(CHART_H);
  const plot = frame(auto(points.map((p) => p.n)), valueAxis(values), "Evaluations", `Best value${unitOf(unit)}${log ? ", log scale" : ""}`, PAD, bottom, { grid: "xy" });
  // A step is a result only when the candidates at both of its ends are feasible.
  // consecutive steps of one kind are one line, so that the dashes run on evenly
  const solid = (k: number) => k > 0 && points[k].ok && points[k - 1].ok;
  const xy = (p: { n: number; v: number }) => [Math.round(plot.px(p.n) * 100) / 100, Math.round(plot.py(p.v) * 100) / 100];
  const steps = (wanted: boolean) => points.flatMap((p, k) => (k > 0 && solid(k) === wanted ? [`${k > 1 && solid(k - 1) === wanted ? "" : `M${xy(points[k - 1]).join(",")} `}H${xy(p)[0]} V${xy(p)[1]}`] : [])).join(" ");
  const results = steps(true), others = steps(false);
  const first = points[0], last = points.at(-1)!, since = points.find((p) => p.ok);
  const honest = !since
    ? " No candidate was feasible during this run. The whole line is dashed: its values belong to candidates that break a constraint, and they are not results."
    : since !== first
      ? ` Before ${evaluations(since.n)} the best candidate broke a constraint. That part of the line is dashed, and its values are not results.`
      : "";
  const words = `The best value went from ${show(first.v)}${suffix} after ${evaluations(first.n)} to ${show(last.v)}${suffix} after ${count(last.n)}.${honest}`;
  const probes = points.map((p) => ({ x: xy(p)[0], y: xy(p)[1], text: `After ${evaluations(p.n)}: ${show(p.v)}${suffix}${p.ok ? "" : ", from a candidate that breaks a constraint"}` }));
  const key = others ? legendInside(plot, bottom, [
    ...(results ? [handleEntry("Best value so far", "accent")] : []),
    handleEntry("Not a result: breaks a constraint", "muted", DASHED),
  ], [probes.map((p) => [p.x, p.y])]) : [];
  const marked = at === undefined ? undefined : probes[at];
  // a Sequence: a dashed line where each stage after the first began, with its number and solver at the top
  const stageName = (id: string) => (Object.hasOwn(METHODS, id) ? METHODS[id].name : id);
  const stageX = (nfe: number) => Math.round(plot.px(nfe) * 100) / 100;
  const stages = (result.stages ?? []).filter((s) => s.stage > 0 && stageX(s.startNfe) > plot.left && stageX(s.startNfe) < plot.right);
  const stageMarks = stages.flatMap((s): Shape[] => {
    const x = stageX(s.startNfe);
    return [
      { kind: "line", x1: x, x2: x, y1: plot.top, y2: bottom, stroke: "axis", dash: DASHED },
      // on the right of its line, or on the left where it would run past the frame
      ((text: string) => (x + 3 + textWidth(text) > plot.right
        ? { kind: "text", x: x - 3, y: plot.top + ASC + 2, text, anchor: "end", fill: "ink", halo: true }
        : { kind: "text", x: x + 3, y: plot.top + ASC + 2, text, fill: "ink", halo: true }) as Shape)(`Stage ${s.stage}: ${stageName(s.method)}`),
    ];
  });
  const stageWords = stages.length ? ` The dashed vertical lines mark where stages began: ${stages.map((s) => `stage ${s.stage} (${stageName(s.method)}) after ${evaluations(s.startNfe)}`).join(", ")}.` : "";
  return {
    width: W, height: CHART_H, title: "Best value against evaluations", words: words + stageWords, probes,
    caption: [
      words + stageWords, " The line moves in steps, because the best value stays as it is until a better candidate is found.",
      logWords(plot.y),
    ],
    shapes: [
      ...plot.shapes,
      ...(results ? [{ kind: "path", d: results, stroke: "accent", width: LW } as Shape] : []),
      ...(others ? [{ kind: "path", d: others, stroke: "muted", width: LW, dash: DASHED } as Shape] : []),
      ...stageMarks,
      ...(marked ? [{ kind: "line", x1: marked.x, x2: marked.x, y1: plot.top, y2: bottom, stroke: "axis", dash: "2 3" } as Shape, hollowAt(marked.x, marked.y, 4)] : []),
      ...key,
    ],
  };
}

// ---------------------------------------------------------------- the charts of an experiment

/**
 * The marks that tell the solvers apart besides their color (owner decision 25): a shape for each,
 * drawn along its line and in the legend, in the order of the exported script (`o s ^ D v h *`).
 * Each is matplotlib's marker of that name at `size` points (6 by default), filled and edged in the
 * solver's color as matplotlib draws it, with an edge of 1 point.
 */
const MARKS = ["circle", "square", "triangle", "diamond", "down", "hexagon", "star"] as const;
function markAt(n: number, x: number, y: number, size = MS): Shape {
  const { paint } = seriesStyle(n), kind = MARKS[n % MARKS.length], h = (size * PT) / 2;
  const base = { stroke: paint, width: PT, fill: paint, series: n, mark: kind };
  if (kind === "circle") return { kind: "circle", cx: x, cy: y, r: h, ...base };
  const polygon = (points: number[][]) => ({ kind: "path" as const, d: `${pathOf(points)} Z`, ...base });
  const around = (count: number, radius: number, inner?: number) => Array.from({ length: inner ? 2 * count : count }, (_, i) => {
    const r = inner && i % 2 ? inner : radius, a = -Math.PI / 2 + (Math.PI * 2 * i) / (inner ? 2 * count : count);
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
  if (kind === "square") return polygon([[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]);
  if (kind === "triangle") return polygon([[x, y - h], [x + h, y + h], [x - h, y + h]]);
  if (kind === "down") return polygon([[x, y + h], [x - h, y - h], [x + h, y - h]]);
  if (kind === "diamond") return polygon(around(4, h * Math.SQRT2));
  if (kind === "hexagon") return polygon(around(6, h));
  return polygon(around(5, h, h * 0.381966));
}

/** True when a value axis can be logarithmic: every value is a positive finite number. */
export const canLog = (values: number[]) => values.length > 0 && values.every((v) => v > 0 && Number.isFinite(v));
/** The value axis as asked: logarithmic when `log` says so and it can be, linear when `log` is false, and by the usual rule when it is not given. */
const askedAxis = (values: number[], log: boolean | undefined, view?: [number, number]): Axis =>
  auto(values, { log: log === undefined ? useLog(values) : log && canLog(values), view });
const logWords = (y: Scale) => (y.f === Math.log10 ? ` The value axis is logarithmic${y.every ? `: each labeled mark is ${count(10 ** y.every)} times the one below it` : ""}.` : "");
const isLog = (y: Scale) => y.f === Math.log10;

/** One line of a figure of several solvers: its name, its series (color, dash and mark), and its points. */
export interface SolverLine { name: string; series: number; nfe: number[]; values: (number | null)[]; note?: string }
const nameOf = (l: SolverLine) => `${l.name}${l.note ? ` (${l.note})` : ""}`;

/**
 * Where the marks of line `s` of `lines` go: every `step`-th point, with step the fifth of the
 * points, starting a little later for each line so that the marks of two lines do not sit on each
 * other. The exported script gives matplotlib the same rule (`markevery=(start, step)`).
 */
const markEvery = (points: number, s: number, lines: number) => {
  const step = Math.max(1, Math.floor(points / 5)), start = Math.floor(((s + 1) * step) / (lines + 1));
  return Array.from({ length: points }, (_, k) => k).filter((k) => k >= start && (k - start) % step === 0);
};

/**
 * Several lines on one chart, one color, dash and mark for each solver, with a legend inside the
 * axes that names each. `steps` draws each line as steps (the best value holds until the next improvement).
 */
function linesFigure(lines: SolverLine[], unit: string | undefined, log: boolean | undefined, steps: boolean, title: string, yName: string) {
  const all = lines.flatMap((l) => l.values).filter(finite);
  if (all.length === 0) return undefined;
  const nfe = lines.flatMap((l) => l.nfe.filter((_, k) => finite(l.values[k])));
  const yAxis = askedAxis(all, log), bottom = bottomOf(CHART_H);
  const probe = resolve(yAxis, bottom - PAD, "y");
  const plot = frame(auto(nfe), yAxis, "Evaluations", `${yName}${unitOf(unit)}${isLog(probe) ? ", log scale" : ""}`, PAD, bottom, { grid: "xy" });
  const shapes: Shape[] = [...plot.shapes], drawn: number[][][] = [];
  lines.forEach((l, s) => {
    const points = l.nfe.flatMap((x, k) => (finite(l.values[k]) && (!isLog(plot.y) || (l.values[k] as number) > 0) ? [[plot.px(x), plot.py(l.values[k] as number)]] : []));
    if (points.length === 0) return;
    const d = steps ? points.map(([x, y], k) => (k === 0 ? `M${c2(x)},${c2(y)}` : `H${c2(x)} V${c2(y)}`)).join(" ") : pathOf(points);
    const style = seriesStyle(l.series);
    shapes.push({ kind: "path", d, stroke: style.paint, width: LW, dash: style.dash, series: l.series });
    for (const at of markEvery(points.length, s, lines.length)) shapes.push(markAt(l.series, points[at][0], points[at][1]));
    drawn.push(steps ? points.flatMap(([x, y], k) => (k === 0 ? [[x, y]] : [[x, points[k - 1][1]], [x, y]])) : points);
  });
  shapes.push(...legendInside(plot, bottom, lines.map((l) => handleEntry(nameOf(l), seriesStyle(l.series).paint, seriesStyle(l.series).dash, l.series, l.series)), drawn));
  return { width: W, height: CHART_H, title, shapes, logWords: logWords(plot.y) };
}

/** The two charts of an experiment, the same in the app, the report and a saved picture. */
export interface ExperimentCharts {
  /** The median of the best value so far of each solver, all on one chart. */
  overlay?: Figure;
  /** The final values of the counted runs of each solver, as a box plot with the mean. */
  box?: Figure;
  /** The mean of the final values with one standard deviation on each side. */
  means?: Figure;
  /** The empirical cumulative distribution of the final values. */
  ecdf?: Figure;
  /** True when a logarithmic value axis is possible: every value is positive. */
  canLog: boolean;
}

/**
 * The charts of an experiment: one chart with the median of the best value so far of every
 * solver, a box plot of the final values, their mean with one standard deviation, and their
 * empirical cumulative distribution, each as the exported script draws it with matplotlib. Each
 * solver keeps one color, dash and mark (its `series`, by default its place in the experiment),
 * and its name is in the legend or beside its row, so color is never the only sign. `log` asks for
 * a logarithmic value axis. Undefined when no solver has a counted run.
 */
export function experimentFigures(comparison: Comparison & { experiments: { spread?: { mean: number; sd?: number } }[] }, options: { series?: number[]; log?: boolean; what?: string } = {}): ExperimentCharts | undefined {
  const unit = comparison.unit, suffix = unit ? ` ${unit}` : "";
  // `what`: an indicator of a front (several objectives), named in the titles instead of the objective
  const what = options.what && (/^[A-Z][a-z]/.test(options.what) ? options.what.toLowerCase() : options.what); // "hypervolume" in a sentence, "IGD" as it is
  const series = (n: number) => options.series?.[n] ?? n;
  const shown = comparison.experiments.map((e, n) => ({ e, n })).filter(({ e }) => e.values.length > 0);
  if (shown.length === 0) return undefined;
  // a line names its counted runs only when some runs were not counted, as the script's legend does
  const counted = (e: (typeof shown)[number]["e"]) => (e.values.length < e.runs ? `${e.values.length} of ${e.runs} runs counted` : undefined);
  const lines: SolverLine[] = shown.map(({ e, n }) => ({ name: e.name, series: series(n), nfe: e.curve.nfe, values: e.curve.median, note: counted(e) }));
  const values = [...shown.flatMap(({ e }) => [...e.curve.median, ...e.values])].filter(finite);
  const left = comparison.experiments.length - shown.length;
  const leftWords = left > 0 ? ` ${plural(left, "solver has", "solvers have")} no counted run and ${left === 1 ? "is" : "are"} not drawn.` : "";
  const drawn = linesFigure(lines, unit, options.log, false, what ? `Median of the ${what} during the runs` : "Median of the best value during the runs", what ? `Median ${options.what}` : "Median best value");
  const overlayWords = `${shown.map(({ e }) => {
    const start = e.curve.median.findIndex(finite), end = e.curve.median.length - 1;
    return start < 0 ? `${e.name}: the median is not a finite number.` : `${e.name}: the median went from ${show(e.curve.median[start])}${suffix} after ${evaluations(e.curve.nfe[start])} to ${show(e.curve.median[end])}${suffix} after ${count(e.curve.nfe[end])}.`;
  }).join(" ")}${leftWords}`;
  const overlay: Figure | undefined = drawn && {
    width: drawn.width, height: drawn.height, title: drawn.title, shapes: drawn.shapes, words: overlayWords,
    caption: what ? [
      `Each line is the median of the ${what} of the front found so far, over every run of one solver. `,
      "A line starts where more than half of the runs of its solver have a value. ",
      "Each solver has its own color, line and mark, and the legend names it.", drawn.logWords, leftWords,
    ] : [
      "Each line is the median of the best value so far over the counted runs of one solver (feasible at the end, with a finite value). ",
      "A run counts from the evaluation at which it first had a feasible candidate, so a line starts where more than half of its runs have one. ",
      "Each solver has its own color, line and mark, and the legend names it.", drawn.logWords, leftWords,
    ],
  };

  // The box plot and the mean chart: one row for each solver with a counted run, the first at the
  // top, at the script's positions (the first solver at S, the last at 1).
  const S = shown.length, height = rowsHeight(S), bottom = bottomOf(height);
  const finals = shown.flatMap(({ e }) => e.values).filter(finite);
  const log = options.log && canLog(values) ? true : options.log === false ? false : undefined;
  const rowAt = (i: number) => S - i;
  /** The rows as the axis at the left: the names are its tick labels, tagged as their solver. */
  const rowsPlot = (xAxis: Axis, title: string, [low, high]: [number, number]) => {
    const names = shown.map(({ e }) => fit(e.name, W * 0.4));
    const yScale: Scale = { low, high, ticks: shown.map((_, i) => rowAt(i)), labels: names, f: (v) => v };
    const plot = frame(xAxis, yScale, title, "", PAD, bottom, { grid: "x" });
    let i = 0;
    for (const shape of plot.shapes) if (shape.kind === "text" && shape.tick === "y") Object.assign(shape, { series: series(shown[i++]?.n ?? 0) });
    return { plot, shapes: plot.shapes, y: (i: number) => plot.py(rowAt(i)) };
  };
  const meanOf = (e: (typeof shown)[number]["e"]) => (e as { spread?: { mean: number; sd?: number } }).spread ?? { mean: e.values.reduce((a, b) => a + b, 0) / e.values.length };
  const diamond = (x: number, y: number): Shape => {
    const r = (MS * PT * Math.SQRT2) / 2;
    return { kind: "path", d: `${pathOf([[x, y - r], [x + r, y], [x, y + r], [x - r, y]])} Z`, fill: "surface", stroke: "ink", width: PT };
  };
  const boxAxis = askedAxis(finals.length ? finals : [0], log);
  const xTitle = `${what ? `Final ${what}` : "Final value"}${unitOf(unit)}${isLog(resolve(boxAxis, W, "x")) ? ", log scale" : ""}`;

  // The box plot, with its rows from half a row below the last to half a row above the first, as
  // matplotlib's boxplot sets them: boxes half a row high, caps half as wide, the dots of the runs 0.35 of a row below.
  const boxPlot = rowsPlot(boxAxis, xTitle, [0.5, S + 0.5]), shapes = boxPlot.shapes;
  const rows = (v: number) => Math.abs(boxPlot.plot.py(0) - boxPlot.plot.py(v));
  const boxWords: string[] = [], drawnBoxes: number[][][] = [];
  shown.forEach(({ e, n }, i) => {
    const y = boxPlot.y(i), k = series(n), { paint } = seriesStyle(k), o = e.objective!, x = boxPlot.plot.px;
    const lo = e.values[0], hi = e.values.at(-1)!, mean = meanOf(e).mean, half = rows(0.25), cap = rows(0.125), below = y + rows(0.35);
    shapes.push(
      { kind: "line", x1: x(lo), x2: x(o.q1), y1: y, y2: y, stroke: paint, width: PT, series: k },
      { kind: "line", x1: x(o.q3), x2: x(hi), y1: y, y2: y, stroke: paint, width: PT, series: k },
      { kind: "line", x1: x(lo), x2: x(lo), y1: y - cap, y2: y + cap, stroke: paint, width: PT, series: k },
      { kind: "line", x1: x(hi), x2: x(hi), y1: y - cap, y2: y + cap, stroke: paint, width: PT, series: k },
      { kind: "rect", x: x(o.q1), y: y - half, w: Math.max(1, x(o.q3) - x(o.q1)), h: 2 * half, stroke: paint, width: PT, series: k },
      { kind: "line", x1: x(o.median), x2: x(o.median), y1: y - half, y2: y + half, stroke: paint, width: 2.5 * PT, series: k },
      diamond(x(mean), y),
    );
    // every run as a dot under its box
    for (const v of e.values) shapes.push({ kind: "circle", cx: x(v), cy: below, r: 1.25 * PT, fill: paint, stroke: paint, width: PT, series: k });
    drawnBoxes.push([[x(lo), y - half], [x(hi), y - half], [x(hi), below], [x(lo), below], [x(lo), y - half]]);
    boxWords.push(`${e.name}: ${plural(e.values.length, "counted run")}, lowest ${show(lo)}, first quartile ${show(o.q1)}, median ${show(o.median)}, mean ${show(mean)}, third quartile ${show(o.q3)}, highest ${show(hi)}${suffix}.`);
  });
  shapes.push(...legendInside(boxPlot.plot, bottom, [
    { text: "Median", width: 24, swatch: (x, y) => [{ kind: "line", x1: x, x2: x + 24, y1: y, y2: y, stroke: "ink", width: 2.5 * PT }] },
    { text: "Mean", width: 24, swatch: (x, y) => [diamond(x + 12, y)] },
    { text: "One run", width: 24, swatch: (x, y) => [{ kind: "circle", cx: x + 12, cy: y, r: 1.25 * PT, fill: "ink", stroke: "ink", width: PT }] },
  ], drawnBoxes));
  const box: Figure = {
    width: W, height, title: what ? `Final ${what} of the counted runs` : "Final values of the counted runs", words: `${boxWords.join(" ")}${leftWords}`, shapes,
    caption: [
      "One row for each solver. The box holds the middle half of the final values of its counted runs, from the first to the third quartile, the thick line in it is the median, the diamond is the mean, and the whiskers reach the lowest and the highest value. Each dot under a box is one run.",
      logWords(boxPlot.plot.x), leftWords,
    ],
  };

  // the mean with one standard deviation on each side, as matplotlib's errorbar draws it
  const spans = shown.flatMap(({ e }) => {
    const { mean, sd } = meanOf(e);
    return sd !== undefined && sd > 0 ? [mean - sd, mean + sd] : [mean];
  });
  const meanAxis = askedAxis(log ? spans.filter((v) => v > 0) : spans, log);
  const meanPlot = rowsPlot(meanAxis, `Mean ± one standard deviation${unitOf(unit)}${isLog(resolve(meanAxis, W, "x")) ? ", log scale" : ""}`, viewOf(1, S));
  const meanShapes = meanPlot.shapes, meanWords: string[] = [];
  shown.forEach(({ e, n }, i) => {
    const y = meanPlot.y(i), k = series(n), { paint } = seriesStyle(k), x = meanPlot.plot.px, { mean, sd } = meanOf(e), cap = 5 * PT;
    if (sd !== undefined && sd > 0) {
      // a bar that would reach below zero on a log axis stops at the edge of the plot
      const low = isLog(meanPlot.plot.x) && mean - sd <= 0 ? meanPlot.plot.left : x(mean - sd), high = x(mean + sd);
      meanShapes.push(
        { kind: "line", x1: low, x2: high, y1: y, y2: y, stroke: paint, width: LW, series: k },
        { kind: "line", x1: low, x2: low, y1: y - cap, y2: y + cap, stroke: paint, width: PT, series: k },
        { kind: "line", x1: high, x2: high, y1: y - cap, y2: y + cap, stroke: paint, width: PT, series: k },
      );
    }
    meanShapes.push(markAt(k, x(mean), y, 7));
    meanWords.push(`${e.name}: mean ${show(mean)}${suffix}${sd === undefined ? ", one run" : `, standard deviation ${show(sd)}`}.`);
  });
  const means: Figure = {
    width: W, height, title: what ? `Mean and standard deviation of the final ${what}` : "Mean and standard deviation of the final values", words: `${meanWords.join(" ")}${leftWords}`, shapes: meanShapes,
    caption: [
      "One row for each solver: the mark is the mean of the final values of its counted runs, and the bar reaches one sample standard deviation on each side. A solver with one run, or with no spread, has no bar.",
      logWords(meanPlot.plot.x), leftWords,
    ],
  };

  // the empirical cumulative distribution: for each value, the share of all runs of a solver that ended at or below it
  const ecdfLines: SolverLine[] = shown.map(({ e, n }) => ({ name: e.name, series: series(n), nfe: [...e.values], values: e.values.map((_, j) => (j + 1) / e.runs), note: counted(e) }));
  const ecdfBottom = bottomOf(CHART_H);
  const ecdfPlot = frame(askedAxis(finals.length ? finals : [0], log), auto([0, 1], { view: [0, 1.02] }), xTitle, "Share of runs at or below", PAD, ecdfBottom, { grid: "xy" });
  const ecdfShapes: Shape[] = [...ecdfPlot.shapes], ecdfDrawn: number[][][] = [];
  ecdfLines.forEach((l) => {
    const style = seriesStyle(l.series), px = ecdfPlot.px, py = ecdfPlot.py;
    const d = [`M${c2(px(l.nfe[0]))},${c2(py(0))}`, ...l.nfe.map((v, j) => `V${c2(py(l.values[j] as number))} ${j + 1 < l.nfe.length ? `H${c2(px(l.nfe[j + 1]))}` : ""}`)].join(" ").trim();
    ecdfShapes.push({ kind: "path", d, stroke: style.paint, width: LW, dash: style.dash, series: l.series });
    // a mark at every run, as the script's markevery does
    l.nfe.forEach((v, j) => ecdfShapes.push(markAt(l.series, px(v), py(l.values[j] as number))));
    ecdfDrawn.push([[px(l.nfe[0]), py(0)], ...l.nfe.flatMap((v, j) => [[px(v), py(l.values[j] as number)], ...(j + 1 < l.nfe.length ? [[px(l.nfe[j + 1]), py(l.values[j] as number)]] : [])])]);
  });
  ecdfShapes.push(...legendInside(ecdfPlot, ecdfBottom, ecdfLines.map((l) => handleEntry(nameOf(l), seriesStyle(l.series).paint, seriesStyle(l.series).dash, l.series, l.series)), ecdfDrawn));
  const ecdf: Figure = {
    width: W, height: CHART_H, title: what ? `Empirical cumulative distribution of the final ${what}` : "Empirical cumulative distribution of the final values", shapes: ecdfShapes,
    words: shown.map(({ e }) => `${e.name}: ${e.values.length} of ${e.runs} runs counted, from ${show(e.values[0])} to ${show(e.values.at(-1)!)}${suffix}.`).join(" ") + leftWords,
    caption: [
      `Each line rises by one run at the final value of that run, so its height at a value is the share of all runs of the solver that ended at or below it. ${comparison.sense === "min" ? "When minimizing, a line further up and to the left is better." : "When maximizing, a line further down and to the right is better."} Runs that are not counted never appear, so such a line stops below 1.`,
      logWords(ecdfPlot.x), leftWords,
    ],
  };
  return { overlay, box, means, ecdf, canLog: canLog(values) };
}

/**
 * The newest run of each solver on one chart (the Solvers page): the best value so far as steps,
 * drawn from the evaluation at which the run first had a feasible candidate. Each solver has its
 * own color, dash and mark. Undefined when no run has a feasible value to draw.
 */
export function runsFigure(runs: { name: string; series: number; result: RunResult }[], unit: string | undefined, log?: boolean): (Figure & { canLog: boolean }) | undefined {
  const lines: SolverLine[] = runs.map(({ name, series, result }) => {
    const ok = feasibleAt(result);
    return { name, series, nfe: result.history.nfe, values: result.history.best.map((v, k) => (ok[k] && finite(v) ? v : null)) };
  });
  const drawn = linesFigure(lines.filter((l) => l.values.some(finite)), unit, log, true, "Best value of the newest run of each solver", "Best value");
  if (!drawn) return undefined;
  const missing = lines.filter((l) => !l.values.some(finite)).map((l) => l.name);
  const words = lines.filter((l) => l.values.some(finite)).map((l) => {
    const last = l.values.findLast(finite)!;
    return `${l.name}: ${show(last)}${unit ? ` ${unit}` : ""} after ${count(l.nfe.at(-1)!)} evaluations.`;
  }).join(" ") + (missing.length ? ` No feasible value to draw: ${missing.join(", ")}.` : "");
  return {
    width: drawn.width, height: drawn.height, title: drawn.title, shapes: drawn.shapes, words, canLog: canLog(lines.flatMap((l) => l.values).filter(finite)),
    caption: [
      "Each line is the best value so far of the newest run of one solver, from the evaluation at which that run first had a feasible candidate. ",
      "One run of each says little: an experiment runs each solver many times. Each solver has its own color, line and mark, and the legend names it.",
      drawn.logWords,
    ],
  };
}

// ---------------------------------------------------------------- the true Pareto front of a benchmark

/** A true Pareto front: its number of objectives, its shape in ypea's words, and its points. */
export interface FrontData { objectives: number; front: string; points: number[][] }
/** The name of objective j on an axis, counted from 1 as the formulas count them. */
const fName = (j: number) => `f${j + 1}`;

/** The pieces of a front of two objectives drawn as a line, in screen points sorted by x: a step much longer than the usual one is a gap of the front (ZDT3). */
function linePieces(points: number[][]): number[][][] {
  const order = points.map((_, k) => k).sort((a, b) => points[a][0] - points[b][0]);
  const steps = order.slice(1).map((k, n) => Math.hypot(points[k][0] - points[order[n]][0], points[k][1] - points[order[n]][1]));
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  const pieces: number[][][] = [[points[order[0]]]];
  order.slice(1).forEach((k, n) => (steps[n] > 4 * usual ? pieces.push([points[k]]) : pieces.at(-1)!.push(points[k])));
  return pieces;
}
// one series and no legend, so the marks carry no series tag: there is nothing to tell apart
const dot = (cx: number, cy: number, opacity?: number): Shape => ({ kind: "circle", cx, cy, r: 2.4 * PT, fill: "series-1", opacity });
const rangeWords = (front: FrontData, j: number) => {
  const values = front.points.map((p) => p[j]);
  return `${fName(j)} from ${short(Math.min(...values))} to ${short(Math.max(...values))}`;
};

/**
 * Objective `x` against objective `y` of a true Pareto front, as matplotlib draws it: a line where
 * the front of two objectives is connected, with a gap wherever it has one, and points otherwise
 * (a discrete front, or two of the objectives of a larger front, where the points of a surface fall
 * over one another).
 */
export function frontFigure(name: string, front: FrontData, [x, y]: [number, number] = [0, 1]): Figure {
  const bottom = bottomOf(CHART_H);
  const plot = frame(auto(front.points.map((p) => p[x])), auto(front.points.map((p) => p[y])), fName(x), fName(y), PAD, bottom, { grid: "xy" });
  const points = front.points.map((p) => [plot.px(p[x]), plot.py(p[y])]);
  const line = front.objectives === 2 && front.front !== "discrete" && points.length > 2;
  const shapes: Shape[] = [...plot.shapes];
  if (line) {
    for (const piece of linePieces(points)) shapes.push(piece.length > 1 ? { kind: "path", d: pathOf(piece), stroke: "series-1", width: LW, cap: "round" } : dot(piece[0][0], piece[0][1]));
  } else for (const [px, py] of points) shapes.push(dot(px, py));
  const pair = front.objectives > 2 ? ` This shows ${fName(x)} against ${fName(y)} of a front of ${front.objectives} objectives.` : "";
  const words = `The true Pareto front of ${name}: ${plural(front.points.length, "point")} of a ${front.front} front, ${rangeWords(front, x)} and ${rangeWords(front, y)}.${pair}`;
  return {
    width: W, height: CHART_H, title: `True Pareto front of ${name}`, words, shapes,
    caption: [words, line ? " Drawn as a line, with a gap where the front has one." : " Each mark is one point of the front.", " Every objective is minimized."],
  };
}

/** The angles of a 3-D view in degrees: azimuth about the vertical axis and elevation above the floor. */
export interface View3d { azim: number; elev: number }
/** matplotlib's default view of a 3-D axes. */
export const HOME_VIEW: View3d = { azim: -60, elev: 30 };

/**
 * The orthographic projection of a view: for a point of the box, where it lands across (`x`, to the
 * right) and up (`y`) the screen, and how near it is to the viewer (`depth`, larger is nearer). The
 * viewer looks at the origin from the direction of the angles, with the third axis up, as matplotlib does.
 */
export function projection({ azim, elev }: View3d) {
  const a = (azim * Math.PI) / 180, e = (elev * Math.PI) / 180;
  const toward = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  const right = [-Math.sin(a), Math.cos(a), 0];
  const up = [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)];
  const dot = (u: number[], p: number[]) => u[0] * p[0] + u[1] * p[1] + u[2] * p[2];
  return { toward, at: (p: number[]) => ({ x: dot(right, p), y: dot(up, p), depth: dot(toward, p) }) };
}

// the box keeps one size as it turns, and fits the figure with room for its labels in every view
const W3 = 440, H3 = 420, BOX = [1, 1, 0.75], UNIT3 = 185;

/**
 * A true Pareto front of three objectives in 3-D, seen from `view`, as matplotlib's 3-D scatter draws
 * it: the three panes at the back of the box with grid lines at the ticks, an axis with ticks and its
 * title on an outer edge for each objective, and the points shaded by depth (matplotlib's
 * `depthshade`), so that farther points are fainter and nearer ones are drawn over them.
 */
export function front3dFigure(name: string, front: FrontData, view: View3d = HOME_VIEW, about?: { title: string; subject: string; names: string[] }): Figure {
  const axisName = (j: number) => about?.names[j] ?? fName(j);
  const { toward, at } = projection(view), cx = W3 / 2, cy = H3 / 2;
  const axes = [0, 1, 2].map((j) => {
    const values = front.points.map((p) => p[j]), [low, high] = viewOf(Math.min(...values), Math.max(...values));
    const ticks = maxNTicks(low, high, 4, 3), { labels, offset } = scalarLabels(ticks, low, high);
    return { low, high, ticks, labels, title: `${axisName(j)}${offset ? ` (${offset})` : ""}` };
  });
  /** A place in the box, each coordinate from -1/2 to 1/2 of its side, on the screen. */
  const box = (q: number[]) => q.map((v, j) => v * BOX[j]);
  const screen = (q: number[]) => { const p = at(box(q)); return [cx + UNIT3 * p.x, cy - UNIT3 * p.y]; };
  const share = (j: number, v: number) => (v - axes[j].low) / (axes[j].high - axes[j].low) - 0.5;
  const shapes: Shape[] = [];
  // a corner of the box where coordinate j is `v` and the other two are given in order
  const corner = (j: number, v: number, a: number, b: number) => { const q = [0, 0, 0], [m, n] = [0, 1, 2].filter((k) => k !== j); q[j] = v; q[m] = a; q[n] = b; return q; };
  // the pane of each axis on the far side, with the grid lines of the two other axes across it
  for (let j = 0; j < 3; j++) {
    const back = toward[j] > 0 ? -0.5 : 0.5, [m, n] = [0, 1, 2].filter((k) => k !== j);
    const pane = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, b]) => screen(corner(j, back, a, b)));
    shapes.push({ kind: "path", d: `${pathOf(pane)} Z`, fill: "grid", opacity: 0.45, stroke: "grid", width: SPINE });
    for (const t of axes[m].ticks) { const a = share(m, t), [p, q] = [screen(corner(j, back, a, -0.5)), screen(corner(j, back, a, 0.5))]; shapes.push({ kind: "line", x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: "grid", width: SPINE }); }
    for (const t of axes[n].ticks) { const b = share(n, t), [p, q] = [screen(corner(j, back, -0.5, b)), screen(corner(j, back, 0.5, b))]; shapes.push({ kind: "line", x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: "grid", width: SPINE }); }
  }
  // the edge of each axis: the first two along the front of the floor, the third on the vertical edge farthest to the left
  const edgeOf = (j: number): number[][] => {
    const along = (q: number[]) => [-0.5, 0.5].map((v) => { const r = [...q]; r[j] = v; return r; });
    if (j < 2) {
      const other = 1 - j, floor = toward[2] >= 0 ? -0.5 : 0.5, q = [0, 0, floor];
      q[other] = toward[other] >= 0 ? 0.5 : -0.5;
      return along(q);
    }
    const edges = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, b]) => along([a, b, 0]));
    return edges.reduce((best, e) => (screen(e[0])[0] < screen(best[0])[0] ? e : best));
  };
  for (let j = 0; j < 3; j++) {
    const [p, q] = edgeOf(j).map(screen), mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    // ticks and labels point away from the middle of the box on the screen
    const len = Math.hypot(mid[0] - cx, mid[1] - cy) || 1, out = [(mid[0] - cx) / len, (mid[1] - cy) / len];
    const anchor = out[0] > 0.35 ? "start" : out[0] < -0.35 ? "end" : "middle";
    const lift = out[1] > 0.35 ? ASC : out[1] < -0.35 ? 0 : ASC / 2;
    shapes.push({ kind: "line", x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: "ink", width: SPINE });
    const at = axes[j].ticks.map((t) => { const base = edgeOf(j)[0].slice(); base[j] = share(j, t); return screen(base); });
    for (const [x, y] of at) shapes.push({ kind: "line", x1: x, y1: y, x2: x + out[0] * TICK * 1.5, y2: y + out[1] * TICK * 1.5, stroke: "ink", width: SPINE });
    // every k-th label, with the smallest k at which neighbors keep apart; an axis seen nearly end-on keeps no labels and no title
    const labels = at.map(([x, y], k) => ({ x: x + out[0] * 14, y: y + out[1] * 14 + lift - 1, text: axes[j].labels[k] }));
    const apart = (a: (typeof labels)[number], b: (typeof labels)[number]) => Math.abs(a.x - b.x) >= (textWidth(a.text) + textWidth(b.text)) / 2 + 4 || Math.abs(a.y - b.y) >= ASC + DESC + 2;
    let every = 1;
    while (every < labels.length && labels.some((a, k) => k % every === 0 && k + every < labels.length && !apart(a, labels[k + every]))) every++;
    const kept = labels.filter((_, k) => k % every === 0);
    if (kept.length < 2) continue;
    for (const label of kept) shapes.push({ kind: "text", ...label, anchor, fill: "ink" });
    // the title beyond the widest tick label, in the direction the labels go
    const room = 14 + Math.abs(out[0]) * (Math.max(...axes[j].labels.map((t) => textWidth(t))) + textWidth(axes[j].title) / 2) + Math.abs(out[1]) * ASC + 12;
    shapes.push({ kind: "text", x: mid[0] + out[0] * room, y: mid[1] + out[1] * room + lift, text: axes[j].title, anchor: "middle", fill: "ink" });
  }
  // farther points first, so that nearer ones cover them; alpha from 0.3 at the back to 1 at the front, as matplotlib shades them
  const placed = front.points.map((p) => { const q = box([0, 1, 2].map((j) => share(j, p[j]))), s = at(q); return { x: cx + UNIT3 * s.x, y: cy - UNIT3 * s.y, depth: s.depth }; });
  const near = Math.max(...placed.map((p) => p.depth)), far = Math.min(...placed.map((p) => p.depth));
  for (const p of placed.sort((a, b) => a.depth - b.depth)) {
    shapes.push(dot(p.x, p.y, 0.3 + 0.7 * ((p.depth - far) / (near - far || 1))));
  }
  const angles = `Seen from azimuth ${Math.round(view.azim)}° and elevation ${Math.round(view.elev)}°.`;
  const ranges = [0, 1, 2].map((j) => rangeWords(front, j).replace(/^f\d+/, axisName(j))).join(", ");
  const words = about
    ? `${about.subject} in three dimensions: ${plural(front.points.length, "point")}, ${ranges}. ${angles}`
    : `The true Pareto front of ${name} in three dimensions: ${plural(front.points.length, "point")} of a ${front.front} front, ${ranges}. ${angles}`;
  return {
    width: W3, height: H3, title: about?.title ?? `True Pareto front of ${name} in 3-D`, words, shapes,
    caption: [words, ` Farther points are fainter, as matplotlib shades a 3-D scatter.${about ? "" : " Every objective is minimized."}`],
  };
}

// ---------------------------------------------------------------- the front of a run

/** A mark of the legend alone, without a line, for a series drawn as marks only. */
const markEntry = (text: string, series: number): Entry => ({ text, width: 24, series, swatch: (x, y) => [markAt(series, x + 12, y)] });
const axisTitle = (name: string, unit?: string) => `${name}${unit ? ` (${unit})` : ""}`;

/**
 * The front of a run, objective `x` against objective `y`: each solution of the front a mark, and the true front,
 * when it is known, as a line of its own color (with its gaps) for two objectives and as small marks for more.
 * The legend names both, so color is never the only sign. Each mark is a probe, and `at` rings the mark of points[at]
 * (Try It picks a solution of the front with them, owner decision 69).
 */
export function runFrontFigure(names: string[], points: number[][], truth: number[][] | undefined, [x, y]: [number, number] = [0, 1], units: (string | undefined)[] = [], at?: number): Figure {
  const all = [...points, ...(truth ?? [])];
  const bottom = bottomOf(CHART_H);
  const plot = frame(auto(all.map((p) => p[x])), auto(all.map((p) => p[y])), axisTitle(names[x], units[x]), axisTitle(names[y], units[y]), PAD, bottom, { grid: "xy" });
  const shapes: Shape[] = [...plot.shapes], drawn: number[][][] = [];
  // the marks of the run first and the true front over them, so that a run on the true front does not hide it
  const marks = points.map((p) => [plot.px(p[x]), plot.py(p[y])]);
  for (const [px, py] of marks) shapes.push(markAt(0, px, py, 4));
  drawn.push(...marks.map((m) => [m]));
  if (truth?.length) {
    const screen = truth.map((p) => [plot.px(p[x]), plot.py(p[y])]), style = seriesStyle(1);
    if (names.length === 2 && screen.length > 2) {
      for (const piece of linePieces(screen)) {
        shapes.push(piece.length > 1 ? { kind: "path", d: pathOf(piece), stroke: style.paint, width: LW, dash: DASHED, series: 1 } : markAt(1, piece[0][0], piece[0][1], 3));
        drawn.push(piece);
      }
    } else for (const [px, py] of screen) shapes.push(markAt(1, px, py, 3));
  }
  shapes.push(...legendInside(plot, bottom, [markEntry("Front of this run", 0), ...(truth?.length ? [names.length === 2 ? handleEntry("True front", seriesStyle(1).paint, DASHED, 1) : markEntry("True front", 1)] : [])], drawn));
  const range = (j: number) => {
    const values = points.map((p) => p[j]);
    return `${names[j]} from ${short(Math.min(...values))} to ${short(Math.max(...values))}`;
  };
  const words = points.length
    ? `The front of this run: ${plural(points.length, "solution")}, ${range(x)} and ${range(y)}.${truth?.length ? ` The true front is drawn with it, ${plural(truth.length, "point")}.` : ""}`
    : "This run found no feasible solution with finite values, so its front has nothing to draw.";
  const pair = names.length > 2 ? ` This shows ${names[x]} against ${names[y]} of ${names.length} objectives.` : "";
  const probes = points.map((p, k) => ({ x: marks[k][0], y: marks[k][1], text: `${names[x]} ${show(p[x])}, ${names[y]} ${show(p[y])}` }));
  if (at !== undefined && marks[at]) shapes.push({ kind: "circle", cx: marks[at][0], cy: marks[at][1], r: 8, stroke: "ink", width: 2 });
  return { width: W, height: CHART_H, title: `${names[x]} against ${names[y]}`, words: words + pair, probes, shapes, caption: [words + pair, " Each mark is one solution of the front."] };
}

/** The charts of a run with several objectives: its front against the true front (the first two objectives), and the hypervolume and IGD during the run. */
export function frontRunFigures(project: Project, result: FrontResult): Figure[] {
  const objectives = objectivesOf(project), names = objectives.map((o, k) => objectiveName(o, k)), { front, history } = result;
  const points = front.objectives.filter((_, i) => front.feasible[i]);
  return [
    runFrontFigure(names, points, project.reference?.front, [0, 1], objectives.map((o) => o.unit)),
    indicatorFigure(history.nfe, history.hypervolume, "Hypervolume"),
    indicatorFigure(history.nfe, history.igd, "IGD"),
  ].filter((f) => f !== undefined);
}

/** An indicator of the front against evaluations, as a line: the hypervolume or IGD at each checkpoint of a run. */
export function indicatorFigure(nfe: number[], values: (number | null)[], name: string): Figure | undefined {
  const points = nfe.flatMap((n, k) => (finite(values[k]) ? [{ n, v: values[k] as number }] : []));
  if (points.length < 2) return undefined;
  const bottom = bottomOf(CHART_H);
  const plot = frame(auto(points.map((p) => p.n)), auto(points.map((p) => p.v)), "Evaluations", name, PAD, bottom, { grid: "xy" });
  const xy = points.map((p) => [plot.px(p.n), plot.py(p.v)]);
  const first = points[0], last = points.at(-1)!;
  const words = `The ${name === "Hypervolume" ? "hypervolume" : name} of the front went from ${show(first.v)} after ${evaluations(first.n)} to ${show(last.v)} after ${count(last.n)}.`;
  return {
    width: W, height: CHART_H, title: `${name} against evaluations`, words,
    probes: points.map((p, k) => ({ x: xy[k][0], y: xy[k][1], text: `After ${evaluations(p.n)}: ${show(p.v)}` })),
    caption: [words, " Each point is the front as it stood after that many evaluations."],
    shapes: [...plot.shapes, { kind: "path", d: pathOf(xy), stroke: "accent", width: LW }],
  };
}

/**
 * A list that the function details gives, as a line against its positions from 0 (owner decision 55).
 * One series a chart, so no legend is needed. Undefined when fewer than two of its values are finite.
 * `source` ends the caption with where the list comes from: by default the function details.
 */
export function seriesFigure(name: string, values: readonly unknown[], source: Words = [" The function ", { code: "details" }, " gives this list for the solution."]): Figure | undefined {
  const points = values.flatMap((v, k) => (finite(v) ? [{ n: k, v }] : []));
  if (points.length < 2) return undefined;
  const bottom = bottomOf(CHART_H);
  const plot = frame(auto(points.map((p) => p.n)), auto(points.map((p) => p.v)), "Position", name, PAD, bottom, { grid: "xy" });
  const xy = points.map((p) => [plot.px(p.n), plot.py(p.v)]);
  const ys = points.map((p) => p.v), missing = values.length - points.length;
  const words = `${name}: ${plural(values.length, "value")} at positions 0 to ${count(values.length - 1)}, from ${show(Math.min(...ys))} to ${show(Math.max(...ys))}.` +
    ` The first is ${show(points[0].v)} and the last ${show(points.at(-1)!.v)}.${missing ? ` ${plural(missing, "value is", "values are")} not a finite number and not drawn.` : ""}`;
  return {
    width: W, height: CHART_H, title: name, words,
    probes: points.map((p, k) => ({ x: xy[k][0], y: xy[k][1], text: `Position ${count(p.n)}: ${show(p.v)}` })),
    caption: [words, ...source],
    shapes: [...plot.shapes, { kind: "path", d: pathOf(xy), stroke: "accent", width: LW }],
  };
}

/** The chart of a result of details that is a list or a pair (t, y). */
export const detailFigure = (name: string, value: readonly unknown[]): Figure | undefined => (isPair(value) ? pairFigure(name, value[0], value[1]) : seriesFigure(name, value));

/**
 * The axis labels of a pair (t, y) of details. Python's tuple has no names, so the name of the result gives them:
 * "Step response against time (s)" puts "Time (s)" across and "Step response" up. A name without " against " goes up,
 * and the axis across is labeled "x".
 */
export function pairLabels(name: string): { x: string; y: string } {
  const at = name.lastIndexOf(" against ");
  if (at <= 0 || at + 9 >= name.length) return { x: "x", y: name };
  const x = name.slice(at + 9);
  return { x: x[0].toUpperCase() + x.slice(1), y: name.slice(0, at) };
}

/**
 * A pair (t, y) that the function details gives, as a line of y against t (owner decision 69). The points are joined in
 * the order of the lists, as matplotlib's plot joins them. Undefined when fewer than two points have both values finite.
 */
export function pairFigure(name: string, t: readonly unknown[], y: readonly unknown[], source: Words = [" The function ", { code: "details" }, " gives this pair for the solution."]): Figure | undefined {
  const points = t.flatMap((u, k) => (finite(u) && finite(y[k]) ? [{ u, v: y[k] as number }] : []));
  if (points.length < 2) return undefined;
  const labels = pairLabels(name), bottom = bottomOf(CHART_H);
  const plot = frame(auto(points.map((p) => p.u)), auto(points.map((p) => p.v)), labels.x, labels.y, PAD, bottom, { grid: "xy" });
  const xy = points.map((p) => [plot.px(p.u), plot.py(p.v)]);
  const us = points.map((p) => p.u), vs = points.map((p) => p.v), missing = t.length - points.length;
  const words = `${name}: ${plural(t.length, "point")}, ${labels.x} from ${show(Math.min(...us))} to ${show(Math.max(...us))} and ${labels.y} from ${show(Math.min(...vs))} to ${show(Math.max(...vs))}.` +
    `${missing ? ` ${plural(missing, "point has", "points have")} a value that is not a finite number and ${missing === 1 ? "is" : "are"} not drawn.` : ""}`;
  return {
    width: W, height: CHART_H, title: name, words,
    probes: points.map((p, k) => ({ x: xy[k][0], y: xy[k][1], text: `${labels.x} ${show(p.u)}: ${show(p.v)}` })),
    caption: [words, ...source],
    shapes: [...plot.shapes, { kind: "path", d: pathOf(xy), stroke: "accent", width: LW }],
  };
}
