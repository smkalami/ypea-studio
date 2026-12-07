// The gallery of benchmark functions. Single objective: one compact card for each, with a small picture of its
// landscape in two variables, its name and one line, which opens the function as a new project with the number
// of variables chosen in the toolbar. Multiple objectives: one card for each, with its true Pareto front, which
// cannot open as a project yet, and "View Front" opens the front in a dialog (FrontView.tsx). CEC 2017 and CEC 2022: one card for
// each function, with a small drawing of how it is made (its data is fetched when it opens, and a picture of its landscape would
// need the data of every card at once). Engineering design: one card for each of ypea's constrained design problems, with a small drawing,
// which opens it as a new project. The formula and the rest sit in a closed Formula on each card. One toolbar line holds the
// search and the filters, and each kind shows its first cards until "Show All" or a search asks for more.

import { createElement, type ReactNode, useEffect, useState } from "react";
import { cecDimensions, cecFunctions, cecOptimum, cecStructure, cecTitle, loadCec, type Suite } from "../../engine/cec.ts";
import type { Project } from "../../engine/project.ts";
import {
  type Benchmark, BENCHMARKS, benchmarkProject, cannotTransform, CEC_SUITES, cecDefinition, cecProject, DIMENSION, type Front, GRID, landscape, LEVELS, loadFronts, loadTransforms, MAX_DIMENSION, ROTATION_DIMENSIONS,
  MIN_DIMENSION, MULTI_BENCHMARKS, MULTI_SOURCES, type MultiBenchmark, multiBenchmarkProject, type Tag, TAGS, type Transform, TRANSFORM_SEEDS,
} from "./benchmarks.ts";
import { type Engineering, ENGINEERING } from "./engineering.ts";
import { lines, type MathNode } from "./tex.ts";
import { Checkbox, Disclosure, Select, Ways } from "./ui/controls.tsx";
import { Field, Num } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";
import { FrontDialog } from "./FrontView.tsx";

const element = (node: MathNode, key?: number): ReactNode =>
  "text" in node ? createElement(node.tag, { key, stretchy: node.stretchy === false ? "false" : undefined }, node.text) : createElement(node.tag, { key }, ...node.children.map(element));
/** The first symbol of a line, which tells what the line is. */
const lead = (node: MathNode): string => ("text" in node ? node.text : node.children.length ? lead(node.children[0]) : "");
/** A formula as MathML, from the TeX subset of tex.ts, in its lines. A line that starts with +, − or · goes on with the one
 * above and is indented. A line that does not define f defines a helper (g, w, S), and steps back in a muted color. */
function Formula({ source }: { source: string }) {
  let helper = false;
  return (
    <>
      {lines(source).map((line, k) => {
        const more = k > 0 && ["+", "−", "·"].includes(lead(line));
        if (!more) helper = lead(line) !== "f";
        return createElement("math", { key: k, className: [helper && "formula-helper", more && "formula-more"].filter(Boolean).join(" ") || undefined }, element(line));
      })}
    </>
  );
}

// the classes of the color map, lowest first, written out so that a search finds each one
const MAP = ["map-1", "map-2", "map-3", "map-4", "map-5", "map-6", "map-7", "map-8", "map-9"];
/** A band of the color map, 0 to LEVELS - 1, for a value from 0 to 1. */
const band = (s: number) => Math.min(LEVELS - 1, Math.floor(s * LEVELS));

// computed once, when the gallery is first shown
const pictures = new Map<string, { fills: string[]; lines: string }>();
/** The filled bands, one path each, and the contour lines between them, by marching squares. */
function picture(benchmark: Benchmark) {
  let made = pictures.get(benchmark.id);
  if (made) return made;
  const { scaled } = landscape(benchmark), side = GRID + 1, v = (row: number, col: number) => scaled[row * side + col];
  const fills = Array.from({ length: LEVELS }, () => "");
  for (let row = 0; row < GRID; row++) {
    // one rectangle for each run of cells in the same band
    let start = 0;
    for (let col = 1; col <= GRID; col++) {
      const of = (c: number) => band((v(row, c) + v(row, c + 1) + v(row + 1, c) + v(row + 1, c + 1)) / 4);
      if (col === GRID || of(col) !== of(start)) {
        fills[of(start)] += `M${start} ${row}h${col - start}v1h${start - col}z`;
        start = col;
      }
    }
  }
  let lines = "";
  const point = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  for (let level = 1; level < LEVELS; level++) {
    const t = level / LEVELS;
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        // the four corners clockwise from the top left, and the places where the line crosses each edge
        const a = v(row, col), b = v(row, col + 1), c = v(row + 1, col + 1), d = v(row + 1, col);
        const cut = (p: number, q: number) => (t - p) / (q - p);
        const edges: string[] = [];
        if ((a < t) !== (b < t)) edges.push(point(col + cut(a, b), row));
        if ((b < t) !== (c < t)) edges.push(point(col + 1, row + cut(b, c)));
        if ((c < t) !== (d < t)) edges.push(point(col + 1 - cut(c, d), row + 1));
        if ((d < t) !== (a < t)) edges.push(point(col, row + 1 - cut(d, a)));
        for (let k = 0; k + 1 < edges.length; k += 2) lines += `M${edges[k]}L${edges[k + 1]}`;
      }
    }
  }
  made = { fills, lines };
  pictures.set(benchmark.id, made);
  return made;
}

/** The landscape at two variables in the colors of the map, with contour lines and a ring at the minimum. */
function Landscape({ benchmark }: { benchmark: Benchmark }) {
  const { lb, ub } = benchmark, [x, y] = benchmark.optimum(2).x, { fills, lines } = picture(benchmark);
  const at = (value: number) => ((value - lb) / (ub - lb)) * GRID;
  return (
    <svg viewBox={`0 0 ${GRID} ${GRID}`} aria-hidden="true" focusable="false">
      {fills.map((d, l) => d && <path key={l} className={MAP[l]} d={d} shapeRendering="crispEdges" />)}
      <path className="map-lines" d={lines} strokeWidth="0.25" />
      <circle className="map-mark" cx={at(x)} cy={GRID - at(y)} r="2.2" strokeWidth="0.6" />
    </svg>
  );
}

/** The color scale of every landscape, once for the gallery. */
const Scale = () => (
  <p className="gallery-scale">
    <span>Low</span>
    <svg viewBox={`0 0 ${LEVELS} 1`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {Array.from({ length: LEVELS }, (_, l) => <rect key={l} className={MAP[l]} x={l} width="1" height="1" />)}
    </svg>
    <span>High</span>
    <span className="visually-hidden">: the colors of the pictures, from the lowest value of the function to the highest.</span>
  </p>
);

const SIZE = 100, PAD = 12;
/** A true Pareto front: a curve for two objectives, and the points in an oblique view for three. */
function FrontPicture({ front }: { front: Front }) {
  const three = front.objectives === 3, labels = ["f₁", "f₂", "f₃"];
  const highs = labels.slice(0, front.objectives).map((_, j) => Math.max(...front.points.map((p) => p[j])) || 1);
  // a curve from the lowest to the highest values of each objective (ZDT3 goes below 0)
  const lows = three ? [0, 0, 0] : [0, 1].map((j) => Math.min(...front.points.map((p) => p[j])));
  const share = (p: number[], j: number) => (p[j] - lows[j]) / (highs[j] - lows[j] || 1);
  // oblique view: f₁ to the lower left, f₂ to the right and a little down, f₃ up. The two lower
  // axes are not mirror images, so that a front with f₁ = f₂ (DTLZ5, DTLZ6, WFG3) is not hidden behind the f₃ axis.
  const flat = (p: number[]) => (three ? [share(p, 1) * 0.95 - share(p, 0) * 0.55, share(p, 2) - share(p, 0) * 0.45 - share(p, 1) * 0.2] : [share(p, 0), share(p, 1)]);
  const corners = three ? [[0, 0, 0], [highs[0], 0, 0], [0, highs[1], 0], [0, 0, highs[2]]].map(flat) : [[0, 0], [1, 1]];
  const discrete = front.front === "discrete";
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const unit = (SIZE - 2 * PAD) / Math.max(x1 - x0, y1 - y0);
  const screen = (p: number[]) => [PAD + (p[0] - x0) * unit, SIZE - PAD - (p[1] - y0) * unit];
  const shown = front.points.map((p) => screen(flat(p)));
  let curve = "";
  if (!three && !discrete) {
    // a line between neighbors, and a gap where the front has one
    const order = shown.map((_, k) => k).sort((a, b) => shown[a][0] - shown[b][0]);
    const steps = order.slice(1).map((k, n) => Math.hypot(shown[k][0] - shown[order[n]][0], shown[k][1] - shown[order[n]][1]));
    const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
    order.forEach((k, n) => (curve += `${n > 0 && steps[n - 1] <= 4 * usual ? "L" : "M"}${shown[k][0].toFixed(1)} ${shown[k][1].toFixed(1)}`));
  }
  const origin = screen(three ? flat([0, 0, 0]) : [0, 0]);
  const tips = three ? [[highs[0], 0, 0], [0, highs[1], 0], [0, 0, highs[2]]].map((p) => screen(flat(p))) : [screen([1, 0]), screen([0, 1])];
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
      {tips.map((tip, j) => (
        <g key={j}>
          <line className="fig-stroke-axis" x1={origin[0]} y1={origin[1]} x2={tip[0]} y2={tip[1]} strokeWidth="0.4" />
          <text className="fig-fill-muted" x={tip[0] + (j === 0 && three ? -6 : 1.5)} y={tip[1] + (j === 2 || (!three && j === 1) ? -1.5 : 5)} fontSize="5">{labels[j]}</text>
        </g>
      ))}
      {three || curve === "" ? shown.map(([x, y], k) => <circle key={k} className="fig-fill-series-1" cx={x} cy={y} r="0.9" />) : <path className="fig-stroke-series-1" fill="none" d={curve} strokeWidth="1.2" strokeLinejoin="round" />}
    </svg>
  );
}

const valid = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= MIN_DIMENSION && (n as number) <= MAX_DIMENSION;
type Kind = "all" | "single" | "multi";
const KINDS: [Kind, string][] = [["all", "All"], ["single", "Single Objective"], ["multi", "Multiple Objectives"]];
const TAG_NAMES: Record<Tag, string> ={ unimodal: "Unimodal", multimodal: "Multimodal", separable: "Separable", "non-separable": "Non-separable", "ill-conditioned": "Ill-conditioned" };

/** The bounds of a box in words, with π written as π. */
const box = (b: Benchmark) => (b.lb === 0 && b.ub === Math.PI ? "0 to π" : `${b.lb} to ${b.ub}`);

function SingleCard({ b, n, t, onOpen, onFail }: { b: Benchmark; n: unknown; t: Transform; onOpen: (project: Project) => void; onFail: () => void }) {
  const size = valid(n) && n <= (b.maxDimension ?? MAX_DIMENSION);
  const refused = size ? cannotTransform(b, n, t) : undefined;
  const fits = size && !refused;
  const minimum = size ? b.optimum(n).value : "f*";
  // ypea's shifts and rotations are fetched the first time they are needed (about 300 kB)
  const open = (n: number) => (t.shift || t.rotate ? loadTransforms().then((data) => onOpen(benchmarkProject(b, n, { ...t, data })), onFail) : onOpen(benchmarkProject(b, n)));
  return (
    <li className="card">
      <Landscape benchmark={b} />
      <button type="button" className="card-link" disabled={!fits} aria-describedby={`benchmark-${b.id}-text`} onClick={() => fits && open(n)}>
        <span className="card-title">{b.name}</span>
        <Icon name="chevron-right" />
      </button>
      {/* one muted line; a limit on the number of variables stays here, because it is why a card may not open */}
      <span className="card-text hint" id={`benchmark-${b.id}-text`}>
        {TAG_NAMES[b.tags[0]]} · minimum {minimum}{b.maxDimension && ` · up to ${b.maxDimension} variables`}{refused && b.transformable === false && ` · ${refused}`}
      </span>
      <Disclosure summary="Formula">
        <Formula source={b.formula} />
        <p className="card-text">
          {b.tags.map((t) => TAG_NAMES[t]).join(", ")}. Each xᵢ from {box(b)}. Minimum {minimum} at {b.where}.
          {b.log && " Colors on a log scale."}
        </p>
      </Disclosure>
    </li>
  );
}

function MultiCard({ b, front, onView, onOpen }: { b: MultiBenchmark; front?: Front; onView: () => void; onOpen: (project: Project) => void }) {
  // every card with a front and a text in Studio's language opens as a project
  const opens = front !== undefined && Object.hasOwn(MULTI_SOURCES, b.id);
  return (
    <li className={opens ? "card" : "card is-static"}>
      {front ? <FrontPicture front={front} /> : <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false" />}
      {opens ? (
        <button type="button" className="card-link" aria-describedby={`front-${b.id}-text`} onClick={() => onOpen(multiBenchmarkProject(b, front))}>
          <span className="card-title">{b.name}</span>
          <Icon name="chevron-right" />
        </button>
      ) : (
        // not a link: the mark stands where a card that opens has its chevron
        <span className="card-head">
          <span className="card-title">{b.name}</span>
          <span className="badge">Not yet</span>
        </span>
      )}
      <span className="card-text hint" id={`front-${b.id}-text`}>{front ? `${front.objectives} objectives · ${front.front} front` : b.suite}</span>
      {front && <button type="button" className="btn btn-secondary btn-compact" aria-label={`View Front of ${b.name}`} onClick={onView}>View Front</button>}
      <Disclosure summary="Formula">
        <Formula source={b.formula} />
        <p className="card-text">
          {front && `${front.variables} variables. `}
          {b.box}
        </p>
      </Disclosure>
    </li>
  );
}

// A small drawing of each engineering design, in the colors of a figure, by the id of its problem
const PART = { className: "fig-stroke-series-1", strokeWidth: 2.5, fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SUPPORT = { className: "fig-stroke-muted", strokeWidth: 2, fill: "none", strokeLinecap: "round" } as const;
const vessel = <><rect {...PART} x="5" y="15" width="38" height="18" rx="9" /><path {...SUPPORT} d="M14 15v18M34 15v18" /></>;
const DESIGNS: Record<string, ReactNode> = {
  pressure_vessel: vessel,
  pressure_vessel_continuous: vessel,
  welded_beam: <><path {...SUPPORT} d="M8 6v36" /><rect {...PART} x="8" y="20" width="32" height="6" /><path {...PART} d="M8 16l5 4M38 8v8M35 13l3 3 3-3" /></>,
  spring: <><path {...SUPPORT} d="M10 5h28M10 43h28" /><path {...PART} d="M24 5v4l-10 3 20 5-20 5 20 5-20 5 20 5-10 3v4" /></>,
  speed_reducer: <><circle {...PART} cx="18" cy="22" r="11" /><circle {...PART} cx="35" cy="28" r="7" /><path {...SUPPORT} d="M18 22v20M35 28v14" /></>,
  three_bar_truss: <><path {...SUPPORT} d="M5 8h38" /><path {...PART} d="M8 8l16 26 16-26M24 8v26" /><path {...SUPPORT} d="M24 37v6M21 40l3 3 3-3" /></>,
  gear_train: <><circle {...PART} cx="13" cy="15" r="8" /><circle {...PART} cx="26" cy="15" r="5" /><circle {...PART} cx="26" cy="32" r="9" /><circle {...PART} cx="40" cy="32" r="5" /><path {...SUPPORT} d="M26 20v3" /></>,
};

function EngineeringCard({ e, onOpen }: { e: Engineering; onOpen: (project: Project) => void }) {
  return (
    <li className="card">
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">{DESIGNS[e.id]}</svg>
      <button type="button" className="card-link" aria-describedby={`engineering-${e.id}-text`} onClick={() => onOpen(structuredClone(e.project))}>
        <span className="card-title">{e.name}</span>
        <Icon name="chevron-right" />
      </button>
      <span className="card-text hint" id={`engineering-${e.id}-text`}>{e.line}</span>
      <Disclosure summary="Source">
        <p className="card-text">{e.project.description}</p>
      </Disclosure>
    </li>
  );
}

/** A small drawing of how a CEC function is made: one landscape, a hybrid's parts by their shares, or a composition's components. */
function CecPicture({ suite, f }: { suite: Suite; f: number }) {
  const s = cecStructure(suite, f);
  let drawing: ReactNode;
  if (s.kind === "basic") {
    drawing = [6, 12, 18].map((r) => <ellipse key={r} {...PART} strokeWidth={2} cx="24" cy="24" rx={r} ry={r * 0.6} transform="rotate(-30 24 24)" />);
  } else if (s.kind === "hybrid") {
    let x = 4;
    drawing = s.shares.map((share, i) => {
      const w = share * 40, rect = <rect key={i} {...(i % 2 ? SUPPORT : PART)} x={x} y="17" width={w} height="14" />;
      x += w;
      return rect;
    });
  } else {
    // the components on a ring, the first, which holds the global minimum, filled
    drawing = s.parts.map((_, i) => {
      const a = (2 * Math.PI * i) / s.parts.length - Math.PI / 2;
      return <circle key={i} {...PART} className={i ? PART.className : "fig-fill-series-1 fig-stroke-series-1"} cx={24 + 14 * Math.cos(a)} cy={24 + 14 * Math.sin(a)} r="5" />;
    });
  }
  return <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">{drawing}</svg>;
}

/** The dimensions in words: "10, 30, 50 or 100". */
const dimensions = (ds: number[]) => (ds.length < 2 ? ds.join("") : `${ds.slice(0, -1).join(", ")} or ${ds.at(-1)}`);

function CecCard({ suite, f, n, onOpen, onFail }: { suite: Suite; f: number; n: unknown; onOpen: (project: Project) => void; onFail: () => void }) {
  const dims = cecDimensions(suite, f), fits = typeof n === "number" && dims.includes(n), name = CEC_SUITES.find((c) => c.id === suite)!;
  // the official data of the function is fetched now, the first time it is needed (owner decision 67)
  const open = (d: number) =>
    import("./cec-data.ts")
      .then(({ readCec }) => loadCec({ objective: { builtin: { suite, function: f } }, variables: [{ shape: [d] }] }, readCec))
      .then((data) => onOpen(cecProject(suite, f, d, data!.xOpt)), onFail);
  const id = `${suite}-${f}`;
  return (
    <li className="card">
      <CecPicture suite={suite} f={f} />
      <button type="button" className="card-link" disabled={!fits} aria-describedby={`benchmark-${id}-text`} onClick={() => fits && open(n)}>
        {/* "Hybrid 3" for "Hybrid Function 3", so that the title fits the card */}
        <span className="card-title">F{f} {cecTitle(suite, f).replace(" Function", "")}</span>
        <Icon name="chevron-right" />
      </button>
      {/* the dimensions stay on the line, because they are why a card may not open */}
      <span className="card-text hint" id={`benchmark-${id}-text`}>{name.name} · minimum {cecOptimum(suite, f)} · {dimensions(dims)} variables</span>
      <Disclosure summary="Definition">
        <p className="card-text">{cecDefinition(suite, f)} Each xᵢ from −100 to 100.</p>
        <p className="card-text hint">{name.citation}</p>
      </Disclosure>
    </li>
  );
}

/** How many cards of each kind show before "Show All": a row or two on a wide screen. */
const FIRST_CARDS = 6;

export function Benchmarks({ onOpen }: { onOpen: (project: Project) => void }) {
  const [n, setN] = useState<unknown>(DIMENSION);
  const [t, setT] = useState<Transform>({ shift: false, rotate: false, seed: TRANSFORM_SEEDS[0] });
  const [transformsFailed, setTransformsFailed] = useState(false);
  const [tag, setTag] = useState<Tag | "all">("all");
  const [fronts, setFronts] = useState<Record<string, Front>>();
  const [frontsFailed, setFrontsFailed] = useState(false);
  const [viewing, setViewing] = useState<MultiBenchmark>();
  useEffect(() => {
    loadFronts().then(setFronts, () => setFrontsFailed(true));
  }, []);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  /** Every card of a kind, after "Show All" of that kind. */
  const [whole, setWhole] = useState({ single: false, multi: false, cec2017: false, cec2022: false });
  const [cecFailed, setCecFailed] = useState(false);
  const words = query.trim().toLowerCase();
  const finds = (...texts: string[]) => texts.some((text) => text.toLowerCase().includes(words));
  const shown = BENCHMARKS.filter((b) => (tag === "all" || b.tags.includes(tag)) && finds(b.name, b.id, ...b.tags.map((t) => TAG_NAMES[t])));
  const shownMulti = MULTI_BENCHMARKS.filter((b) => finds(b.name, b.suite));
  const shownEngineering = tag === "all" ? ENGINEERING.filter((e) => finds(e.name, e.id, e.source, "engineering design")) : [];
  // a search or a filter shows every card it finds; otherwise each kind shows its first cards, and the rest are not in the page (nor in the tab order)
  const single = whole.single || words || tag !== "all" ? shown : shown.slice(0, FIRST_CARDS);
  const multi = whole.multi || words ? shownMulti : shownMulti.slice(0, FIRST_CARDS);
  const more = (which: keyof typeof whole, total: number) => (
    <button type="button" className="btn btn-secondary btn-compact" onClick={() => setWhole({ ...whole, [which]: true })}>Show All {total} Functions</button>
  );
  // the headings stay when a kind is filtered out, because the sidebar leads to them
  const filtered = (
    <div className="row actions">
      <p className="hint">Not shown: the filter above shows {kind === "single" ? "single" : "multiple"} objectives only.</p>
      <button type="button" className="btn btn-secondary btn-compact" onClick={() => setKind("all")}>Show Both Kinds</button>
    </div>
  );
  return (
    <section className="gallery" aria-labelledby="benchmarks-heading">
      <h2 id="benchmarks-heading" tabIndex={-1}>Benchmark Functions</h2>
      <p>The classic test functions, the CEC 2017 and CEC 2022 suites and the engineering design problems of <code>ypea</code>, with its definitions. A card opens one as a new project.</p>
      {/* one toolbar line: the field hints went into the labels and the problem message, so the cards follow at once */}
      <div className="gallery-controls">
        <Field label="Search by name, property or suite" className="gallery-search">
          {(tie) => <input {...tie} type="search" className="input" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />}
        </Field>
        <Ways
          legend="Number of objectives" value={kind} onChange={(value) => setKind(value as Kind)}
          options={KINDS.map(([value, label]) => ({ value, label }))}
        />
        {kind !== "multi" && <>
          <Field label="Property">
            {(tie) => <Select {...tie} value={tag} onChange={(value) => setTag(value as Tag | "all")} options={(["all", ...TAGS] as const).map((value) => ({ value, label: value === "all" ? "All" : TAG_NAMES[value] }))} />}
          </Field>
          <Field
            label="Number of variables" className="narrow"
            issues={!valid(n) ? [{ where: "dimension", message: `Use a whole number from ${MIN_DIMENSION} to ${MAX_DIMENSION}.` }]
              : t.rotate && !ROTATION_DIMENSIONS.includes(n) ? [{ where: "dimension", message: `Rotate needs ${ROTATION_DIMENSIONS.slice(0, -1).join(", ")} or ${ROTATION_DIMENSIONS.at(-1)} variables.` }] : []}
          >
            {(tie) => <Num {...tie} value={n} onChange={setN} />}
          </Field>
          {/* as ypea's problem(name, n, shift, rotate, seed): the card opens the function moved and turned by ypea's numbers */}
          <label className="check"><Checkbox checked={t.shift} onChange={() => setT({ ...t, shift: !t.shift })} />Shift</label>
          <label className="check"><Checkbox checked={t.rotate} onChange={() => setT({ ...t, rotate: !t.rotate })} />Rotate</label>
          {(t.shift || t.rotate) && (
            <Field label="Seed" className="narrow">
              {(tie) => <Select {...tie} value={String(t.seed)} onChange={(value) => setT({ ...t, seed: Number(value) })} options={TRANSFORM_SEEDS.map((s) => ({ value: String(s), label: String(s) }))} />}
            </Field>
          )}
        </>}
      </div>

      <h3 id="benchmarks-single-heading" tabIndex={-1}>Single Objective</h3>
      {kind === "multi" ? filtered : <>
      <div className="row actions">
        <p className="hint" aria-live="polite">
          {single.length < shown.length ? `The first ${single.length}` : shown.length} of {BENCHMARKS.length} functions. Each picture shows two variables, with a ring at the minimum{(t.shift || t.rotate) && " before the shift and rotation"}.
          {transformsFailed && " The shifts and rotations could not be loaded. Check the connection and try again."}
        </p>
        <Scale />
      </div>
      <ul className="cards">{single.map((b) => <SingleCard key={b.id} b={b} n={n} t={t} onOpen={onOpen} onFail={() => setTransformsFailed(true)} />)}</ul>
      {single.length < shown.length && <div className="row actions">{more("single", shown.length)}</div>}
      </>}

      {CEC_SUITES.map(({ id, name }) => {
        // a CEC function has no property tags, so a property filter leaves them out, as it does the engineering problems
        const found = tag === "all" ? cecFunctions(id).filter((f) => finds(name, `F${f}`, `${name} F${f}`, cecTitle(id, f), id)) : [];
        const cards = whole[id] || words ? found : found.slice(0, FIRST_CARDS);
        return (
          <section key={id} aria-labelledby={`benchmarks-${id}-heading`}>
            <h3 id={`benchmarks-${id}-heading`} tabIndex={-1}>{name}</h3>
            {kind === "multi" ? filtered : <>
            <p className="hint" aria-live="polite">
              {cards.length < found.length ? `The first ${cards.length}` : found.length} of {cecFunctions(id).length} functions of the {name} competition, shifted and rotated with the official data, which loads when a function opens.
              {tag !== "all" && " The property filter applies to the classic functions only."}
              {cecFailed && " The data could not be loaded. Check the connection and try again."}
            </p>
            <ul className="cards">{cards.map((f) => <CecCard key={f} suite={id} f={f} n={n} onOpen={onOpen} onFail={() => setCecFailed(true)} />)}</ul>
            {cards.length < found.length && <div className="row actions">{more(id, found.length)}</div>}
            </>}
          </section>
        );
      })}

      <h3 id="benchmarks-multi-heading" tabIndex={-1}>Multiple Objectives</h3>
      {kind === "single" ? filtered : <>
      <p>ZDT, DTLZ and WFG, each with its true Pareto front. Each opens as a project, solved with NSGA-II and measured against the true front.</p>
      {frontsFailed && <p className="hint">The pictures of the fronts could not be loaded.</p>}
      <p className="hint" aria-live="polite">{multi.length < shownMulti.length ? `The first ${multi.length}` : shownMulti.length} of {MULTI_BENCHMARKS.length} functions.</p>
      <ul className="cards">{multi.map((b) => <MultiCard key={b.id} b={b} front={fronts?.[b.id]} onView={() => setViewing(b)} onOpen={onOpen} />)}</ul>
      {multi.length < shownMulti.length && <div className="row actions">{more("multi", shownMulti.length)}</div>}
      </>}
      {viewing && fronts?.[viewing.id] && <FrontDialog name={viewing.name} front={fronts[viewing.id]} onClose={() => setViewing(undefined)} />}

      <h3 id="benchmarks-engineering-heading" tabIndex={-1}>Engineering Design</h3>
      {kind === "multi" ? filtered : <>
      {/* seven cards, so all show; a property belongs to the functions above and leaves these out */}
      <p className="hint" aria-live="polite">
        {shownEngineering.length} of {ENGINEERING.length} engineering design problems of <code>ypea</code>, each with its best known solution as the reference.
        {tag !== "all" && " The property filter applies to the functions only."}
      </p>
      <ul className="cards">{shownEngineering.map((e) => <EngineeringCard key={e.id} e={e} onOpen={onOpen} />)}</ul>
      </>}
    </section>
  );
}
