// Import of the standard instance files of routing problems: TSPLIB (`.tsp`, with its `.opt.tour`)
// and CVRPLIB (`.vrp`). A file from another site is untrusted input, so every size
// and number is checked, anything this reader does not know is refused by name, and the project it
// builds still goes through `parseProject` in the app.
//
// Distances follow TSPLIB's rules (G. Reinelt, TSPLIB 95, section 2). A rule that needs only
// + - * / and sqrt (EUC_2D, CEIL_2D, ATT) is written in Studio's language as the function `leg`, so
// the user reads the rule and the exported script computes the same whole numbers. GEO needs acos,
// which the language does not have, so its distances are computed here into a matrix, as ypea's
// `tsplib_distances` computes them. An EXPLICIT file gives its matrix. No browser code.

import type { DataTable } from "./project.ts";
import type { Generated } from "./generators.ts";
import { MAX_DATA_VALUES } from "./project.ts";

/** The limits of an imported file. A matrix of n nodes holds n * n values, and a project holds at most MAX_DATA_VALUES. */
export const IMPORT_LIMITS = { bytes: 5_000_000, nodes: 10_000, matrixNodes: Math.floor(Math.sqrt(MAX_DATA_VALUES)) - 1 };

/**
 * The optimal tour lengths of TSPLIB's symmetric instances, as its page "Optimal solutions for
 * symmetric TSPs" (http://comopt.ifi.uni-heidelberg.de/software/TSPLIB95/tsp/TSP-BEST.html) gives
 * them, read on 2026-12-07. dsj1000 is left out, because the page gives two values for it.
 */
export const TSPLIB_OPTIMA: Record<string, number> = {
  a280: 2579, ali535: 202339, att48: 10628, att532: 27686, bayg29: 1610, bays29: 2020, berlin52: 7542, bier127: 118282, brazil58: 25395,
  brd14051: 469385, brg180: 1950, burma14: 3323, ch130: 6110, ch150: 6528, d198: 15780, d493: 35002, d657: 48912, d1291: 50801,
  d1655: 62128, d2103: 80450, d15112: 1573084, d18512: 645238, dantzig42: 699, eil51: 426, eil76: 538, eil101: 629, fl417: 11861,
  fl1400: 20127, fl1577: 22249, fl3795: 28772, fnl4461: 182566, fri26: 937, gil262: 2378, gr17: 2085, gr21: 2707, gr24: 1272,
  gr48: 5046, gr96: 55209, gr120: 6942, gr137: 69853, gr202: 40160, gr229: 134602, gr431: 171414, gr666: 294358, hk48: 11461,
  kroA100: 21282, kroB100: 22141, kroC100: 20749, kroD100: 21294, kroE100: 22068, kroA150: 26524, kroB150: 26130, kroA200: 29368,
  kroB200: 29437, lin105: 14379, lin318: 42029, linhp318: 41345, nrw1379: 56638, p654: 34643, pa561: 2763, pcb442: 50778,
  pcb1173: 56892, pcb3038: 137694, pla7397: 23260728, pla33810: 66048945, pla85900: 142382641, pr76: 108159, pr107: 44303,
  pr124: 59030, pr136: 96772, pr144: 58537, pr152: 73682, pr226: 80369, pr264: 49135, pr299: 48191, pr439: 107217, pr1002: 259045,
  pr2392: 378032, rat99: 1211, rat195: 2323, rat575: 6773, rat783: 8806, rd100: 7910, rd400: 15281, rl1304: 252948, rl1323: 270199,
  rl1889: 316536, rl5915: 565530, rl5934: 556045, rl11849: 923288, si175: 21407, si535: 48450, si1032: 92650, st70: 675,
  swiss42: 1273, ts225: 126643, tsp225: 3916, u159: 42080, u574: 36905, u724: 41910, u1060: 224094, u1432: 152970, u1817: 57201,
  u2152: 64253, u2319: 234256, ulysses16: 6859, ulysses22: 7013, usa13509: 19982859, vm1084: 239297, vm1748: 336556,
};

const SECTIONS = new Set(["NODE_COORD_SECTION", "EDGE_WEIGHT_SECTION", "DISPLAY_DATA_SECTION", "DEMAND_SECTION", "DEPOT_SECTION", "TOUR_SECTION"]);
const KNOWN_SECTIONS = new Set([...SECTIONS, "FIXED_EDGES_SECTION", "EDGE_DATA_SECTION"]);
const KINDS = ["EUC_2D", "CEIL_2D", "ATT", "GEO", "EXPLICIT"];
const FORMATS = ["FULL_MATRIX", "UPPER_ROW", "LOWER_ROW", "UPPER_DIAG_ROW", "LOWER_DIAG_ROW", "UPPER_COL", "LOWER_COL", "UPPER_DIAG_COL", "LOWER_DIAG_COL"];
// a plain decimal number: Number() alone would also take "", "0x1F" and "Infinity"
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d{1,3})?$/;

const refuse = (file: string, why: string): never => {
  throw new Error(`${file}: ${why}`);
};

interface Parsed {
  file: string;
  spec: Record<string, string>;
  sections: Record<string, number[]>;
}

/** The keywords and the number sections of a TSPLIB or CVRPLIB file. */
function parse(file: string, text: string): Parsed {
  if (text.length > IMPORT_LIMITS.bytes) refuse(file, `the file is larger than ${IMPORT_LIMITS.bytes.toLocaleString("en-US")} characters.`);
  const spec: Record<string, string> = {}, sections: Record<string, number[]> = {};
  let current: number[] | undefined, line = 0;
  for (const raw of text.split(/\r?\n/)) {
    line++;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const head = trimmed.split(":", 1)[0].trim().toUpperCase();
    if (head === "EOF") break;
    if (KNOWN_SECTIONS.has(head)) {
      if (!SECTIONS.has(head)) refuse(file, `the section ${head} is not supported.`);
      if (sections[head]) refuse(file, `the section ${head} appears twice.`);
      current = sections[head] = [];
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    if (current && NUMBER.test(tokens[0])) {
      for (const t of tokens) {
        const v = Number(t);
        if (!NUMBER.test(t) || !Number.isFinite(v)) refuse(file, `line ${line} holds "${t.slice(0, 20)}", which is not a number.`);
        current.push(v);
      }
      continue;
    }
    const colon = trimmed.indexOf(":");
    if (colon < 0) refuse(file, `line ${line} is neither a keyword nor a line of numbers.`);
    current = undefined;
    if (spec[head] !== undefined) refuse(file, `the keyword ${head} appears twice.`);
    spec[head] = trimmed.slice(colon + 1).trim();
  }
  return { file, spec, sections };
}

/** A whole number from min to max, or a refusal that names the keyword. */
function whole(p: Parsed, key: string, min: number, max: number): number {
  const text = p.spec[key];
  if (text === undefined) refuse(p.file, `the keyword ${key} is missing.`);
  const v = Number(text);
  if (!/^\d+$/.test(text) || v < min || v > max) refuse(p.file, `${key} must be a whole number from ${min} to ${max.toLocaleString("en-US")}, not "${text.slice(0, 20)}".`);
  return v;
}

/** Rows of `width` numbers whose first entry is the node from 1 to n, each node once, given back in node order without the node. */
function byNode(p: Parsed, section: string, n: number, width: number): number[][] {
  const v = p.sections[section];
  if (!v) refuse(p.file, `the section ${section} is missing.`);
  if (v.length !== n * (width + 1)) refuse(p.file, `${section} must have ${n} lines of ${width + 1} numbers.`);
  const rows: number[][] = new Array(n);
  for (let k = 0; k < n; k++) {
    const id = v[k * (width + 1)];
    if (!Number.isInteger(id) || id < 1 || id > n) refuse(p.file, `${section} names node ${id}, and the nodes are 1 to ${n}.`);
    if (rows[id - 1]) refuse(p.file, `${section} gives node ${id} twice.`);
    rows[id - 1] = v.slice(k * (width + 1) + 1, (k + 1) * (width + 1));
  }
  return rows;
}

/** The full matrix of an EXPLICIT file, in one of TSPLIB's formats. Every value must be a number that is not negative. */
function explicitMatrix(p: Parsed, n: number): number[][] {
  const v = p.sections.EDGE_WEIGHT_SECTION;
  if (!v) refuse(p.file, "the section EDGE_WEIGHT_SECTION is missing.");
  let format = (p.spec.EDGE_WEIGHT_FORMAT ?? "").toUpperCase();
  if (!FORMATS.includes(format)) refuse(p.file, `the edge weight format "${format.slice(0, 30)}" is not supported. Use one of ${FORMATS.join(", ")}.`);
  if (v.some((x) => x < 0)) refuse(p.file, "a distance is negative.");
  const d = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  if (format === "FULL_MATRIX") {
    if (v.length !== n * n) refuse(p.file, `FULL_MATRIX needs ${n * n} numbers, and the file gives ${v.length}.`);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i][j] = v[i * n + j];
    return d;
  }
  // a symmetric matrix by columns reads like the mirrored format by rows
  format = { UPPER_COL: "LOWER_ROW", LOWER_COL: "UPPER_ROW", UPPER_DIAG_COL: "LOWER_DIAG_ROW", LOWER_DIAG_COL: "UPPER_DIAG_ROW" }[format] ?? format;
  const upper = format.startsWith("UPPER"), diag = format.includes("DIAG");
  const cells: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    for (let j = upper ? (diag ? i : i + 1) : 0; upper ? j < n : j < (diag ? i + 1 : i); j++) cells.push([i, j]);
  }
  if (v.length !== cells.length) refuse(p.file, `${format} for ${n} nodes needs ${cells.length} numbers, and the file gives ${v.length}.`);
  cells.forEach(([i, j], k) => (d[i][j] = d[j][i] = v[k]));
  return d;
}

/** TSPLIB's GEO distance, as ypea's tsplib_distances computes it: degrees and minutes to radians with PI = 3.141592, and the result truncated. */
function geoMatrix(c: number[][]): number[][] {
  const rad = c.map((p) => p.map((x) => {
    const deg = Math.trunc(x);
    return (3.141592 * (deg + (5.0 * (x - deg)) / 3.0)) / 180.0;
  }));
  return rad.map(([lati, loni], i) => rad.map(([latj, lonj], j) => {
    if (i === j) return 0;
    const q1 = Math.cos(loni - lonj), q2 = Math.cos(lati - latj), q3 = Math.cos(lati + latj);
    const arg = Math.min(1, Math.max(-1, 0.5 * ((1.0 + q1) * q2 - (1.0 - q1) * q3)));
    return Math.trunc(6378.388 * Math.acos(arg) + 1.0);
  }));
}

/** The function `leg(a, b)` of a rule, in Studio's language, with the words that say the rule. */
function legOf(kind: string): { source: string; words: string } {
  const head = "def leg(a, b):\n";
  const delta = "    dx = x[a] - x[b]\n    dy = y[a] - y[b]\n";
  switch (kind) {
    case "EUC_2D":
      return {
        source: `${head}    # TSPLIB EUC_2D: the straight-line distance rounded to the nearest whole number, nint(d) = floor(d + 0.5)\n${delta}    return ops.floor(ops.sqrt(dx * dx + dy * dy) + 0.5)\n`,
        words: "TSPLIB's EUC_2D rule: the straight-line distance, rounded to the nearest whole number",
      };
    case "CEIL_2D":
      return { source: `${head}    # TSPLIB CEIL_2D: the straight-line distance rounded up\n${delta}    return ops.ceil(ops.sqrt(dx * dx + dy * dy))\n`, words: "TSPLIB's CEIL_2D rule: the straight-line distance, rounded up" };
    case "ATT":
      return {
        source: `${head}    # TSPLIB ATT (pseudo-Euclidean): r = sqrt(d * d / 10), rounded to the nearest whole number, and one more when that is below r\n${delta}    r = ops.sqrt((dx * dx + dy * dy) / 10)\n    t = ops.floor(r + 0.5)\n    return ops.where(t < r, t + 1, t)\n`,
        words: "TSPLIB's ATT rule (pseudo-Euclidean): sqrt((dx² + dy²) / 10), rounded to the nearest whole number and then up when below",
      };
    default:
      return { source: `${head}    return distance[a, b]\n`, words: kind === "GEO" ? "TSPLIB's GEO rule (distances on the Earth in km, truncated), computed when the file was imported" : "the matrix that the file gives" };
  }
}

/** The geometry of a parsed file: its rule, its node positions (when it has any) and its matrix (when the rule needs one). */
function geometry(p: Parsed, n: number) {
  const kind = (p.spec.EDGE_WEIGHT_TYPE ?? "").toUpperCase();
  if (!KINDS.includes(kind)) refuse(p.file, `the edge weight type "${kind.slice(0, 30) || "(none)"}" is not supported. Use one of ${KINDS.join(", ")}.`);
  const coordType = (p.spec.NODE_COORD_TYPE ?? "TWOD_COORDS").toUpperCase();
  if (coordType !== "TWOD_COORDS") refuse(p.file, `the node coordinate type ${coordType.slice(0, 30)} is not supported. Only two coordinates are.`);
  const matrixKind = kind === "GEO" || kind === "EXPLICIT";
  if (matrixKind && n > IMPORT_LIMITS.matrixNodes) refuse(p.file, `${kind} needs a distance matrix, and a matrix of more than ${IMPORT_LIMITS.matrixNodes} nodes is beyond the data limit of a project.`);
  const coords = kind !== "EXPLICIT" ? byNode(p, "NODE_COORD_SECTION", n, 2) : p.sections.DISPLAY_DATA_SECTION ? byNode(p, "DISPLAY_DATA_SECTION", n, 2) : undefined;
  const matrix = kind === "GEO" ? geoMatrix(coords!) : kind === "EXPLICIT" ? explicitMatrix(p, n) : undefined;
  return { kind, coords, matrix, ...legOf(kind) };
}

const nameOf = (p: Parsed) => (p.spec.NAME ?? p.file).replace(/\.(tsp|vrp|atsp)$/i, "").trim().slice(0, 60) || "imported";
const header = { format: "ypea-studio-project" as const, version: 1 };

/** A TSPLIB tour (TYPE: TOUR): the nodes from 1 to n, each once, ended by -1, given back from 0. */
export function parseTour(file: string, text: string, n: number): number[] {
  const p = parse(file, text);
  if ((p.spec.TYPE ?? "").toUpperCase() !== "TOUR") refuse(file, "this is not a tour file (TYPE: TOUR).");
  const v = p.sections.TOUR_SECTION;
  if (!v) refuse(file, "the section TOUR_SECTION is missing.");
  const end = v.indexOf(-1), tour = end < 0 ? v : v.slice(0, end);
  if (end >= 0 && v.slice(end + 1).length > 0) refuse(file, "the file holds more than one tour.");
  const seen = new Set<number>();
  for (const c of tour) {
    if (!Number.isInteger(c) || c < 1 || c > n || seen.has(c)) refuse(file, `the tour must visit each of the nodes 1 to ${n} once.`);
    seen.add(c);
  }
  if (tour.length !== n) refuse(file, `the tour visits ${tour.length} nodes, and the problem has ${n}.`);
  return tour.map((c) => c - 1);
}

/** The project of a TSPLIB file, with the optimal tour of a `.opt.tour` file when one is given. */
function tspProject(p: Parsed, tour?: { file: string; text: string }): Generated {
  const n = whole(p, "DIMENSION", 3, IMPORT_LIMITS.nodes), name = nameOf(p);
  const g = geometry(p, n);
  const route = tour && parseTour(tour.file, tour.text, n);
  // own keys only: a file named constructor or __proto__ must not reach Object.prototype
  const optimum = Object.hasOwn(TSPLIB_OPTIMA, name) ? TSPLIB_OPTIMA[name] : undefined;
  const data: DataTable[] = [];
  if (g.coords) data.push({ name: "cities", kind: "columns", columns: [{ name: "x", values: g.coords.map((c) => c[0]) }, { name: "y", values: g.coords.map((c) => c[1]) }] });
  if (g.matrix) data.push({ name: "distance", kind: "matrix", values: g.matrix });
  return {
    ...header,
    name: `Traveling salesman, ${name}`,
    description:
      `Find the shortest round trip through the ${n} nodes of the TSPLIB instance ${name}${p.spec.COMMENT ? ` (${p.spec.COMMENT.slice(0, 200)})` : ""}, ` +
      `imported from the file ${p.file}. Node i of the file is position i - 1 here. Each leg follows ${g.words}, so the lengths are those of TSPLIB.` +
      (optimum !== undefined ? ` TSPLIB gives ${optimum} as the optimal length.` : ""),
    data,
    variables: [{ name: "route", type: "permutation", n }],
    functions: g.source,
    objective: { sense: "min", source: "sum(leg(route, ops.roll(route, -1)))" },
    ...((optimum !== undefined || route) && {
      reference: {
        label: route ? `Optimal tour from ${tour!.file}` : "Optimal length given by TSPLIB",
        ...(optimum !== undefined && { objective: optimum }),
        ...(route && { solution: { route } }),
      },
    }),
    ...(g.coords && { view: { kind: "route" as const, variable: "route", x: "x", y: "y", ...(g.matrix && { distance: "distance" }) } }),
  };
}

const VRP_FUNCTIONS = [
  "def route_length(g):",
  "    if len(g) == 0:",
  "        return 0",
  "    return leg(0, g[0] + 1) + sum(leg(g[:-1] + 1, g[1:] + 1)) + leg(g[-1] + 1, 0)",
  "",
  "def total_length(groups):",
  "    total = 0",
  "    for g in groups:",
  "        total += route_length(g)",
  "    return total",
  "",
  "def heaviest_load(groups):",
  "    worst = 0",
  "    for g in groups:",
  "        load = sum(demand[g])",
  "        if load > worst:",
  "            worst = load",
  "    return worst",
  "",
].join("\n");

/** The project of a CVRPLIB file. Node 1 must be the only depot. */
function vrpProject(p: Parsed): Generated {
  const n = whole(p, "DIMENSION", 3, IMPORT_LIMITS.nodes), name = nameOf(p);
  const capacity = whole(p, "CAPACITY", 1, 1e9);
  const g = geometry(p, n);
  const demand = byNode(p, "DEMAND_SECTION", n, 1).map((r) => r[0]);
  if (demand.some((d) => !Number.isInteger(d) || d < 0)) refuse(p.file, "every demand must be a whole number that is not negative.");
  // shortcut: one depot at node 1, as in the CVRPLIB sets; a depot elsewhere would need the nodes reordered
  const depots = p.sections.DEPOT_SECTION;
  if (!depots || depots.length !== 2 || depots[0] !== 1 || depots[1] !== -1) refuse(p.file, "only files with one depot, node 1, are supported (DEPOT_SECTION: 1, -1).");
  if (demand[0] !== 0) refuse(p.file, "the depot must have a demand of 0.");
  const customers = demand.slice(1), total = customers.reduce((s, d) => s + d, 0);
  if (customers.some((d) => d > capacity)) refuse(p.file, "a customer needs more than the capacity of a vehicle.");
  // the number of vehicles: the keyword VEHICLES, the "-k5" of CVRPLIB's names, the "No of trucks" of its comments, or the fewest that can carry the demand
  const comment = p.spec.COMMENT ?? "";
  const stated = p.spec.VEHICLES ?? /-k(\d+)$/.exec(name)?.[1] ?? /No of trucks:\s*(\d+)/i.exec(comment)?.[1];
  const fewest = Math.max(1, Math.ceil(total / capacity));
  const vehicles = stated !== undefined && /^\d+$/.test(stated) && Number(stated) >= fewest && Number(stated) <= 1000 ? Number(stated) : fewest;
  const best = /(?:Optimal|Best) value:\s*(\d+(?:\.\d+)?)/i.exec(comment)?.[1];
  const data: DataTable[] = [];
  if (g.coords) data.push({ name: "nodes", kind: "columns", columns: [{ name: "x", values: g.coords.map((c) => c[0]) }, { name: "y", values: g.coords.map((c) => c[1]) }] });
  data.push({ name: "customers", kind: "columns", columns: [{ name: "demand", values: customers }] });
  if (g.matrix) data.push({ name: "distance", kind: "matrix", values: g.matrix });
  data.push({ name: "capacity", kind: "number", value: capacity });
  return {
    ...header,
    name: `Vehicle routing, ${name}`,
    description:
      `Plan the routes of ${vehicles} vehicles that leave one depot, serve ${n - 1} customers and return, with the shortest total distance, and no vehicle ` +
      `carrying more than ${capacity}. The CVRPLIB instance ${name}${comment ? ` (${comment.slice(0, 200)})` : ""}, imported from the file ${p.file}. ` +
      `Node 0 is the depot (node 1 of the file), and customer i is node i + 1. Each leg follows ${g.words}, the convention of the sets that use this type. ` +
      `The number of vehicles is ${stated !== undefined && vehicles === Number(stated) ? "the one the file states" : "the fewest that can carry the total demand"}.`,
    data,
    variables: [{ name: "routes", type: "partition", n: n - 1, k: vehicles }],
    functions: g.source + "\n" + VRP_FUNCTIONS,
    objective: { sense: "min", source: "total_length(routes)" },
    constraints: [{ name: "Heaviest load", left: "heaviest_load(routes)", op: "<=", right: "capacity" }],
    ...(best !== undefined && { reference: { label: "Best value stated in the file", objective: Number(best) } }),
    ...(g.coords && { view: { kind: "routes" as const, variable: "routes", x: "x", y: "y", depot: 0, demand: "demand", ...(g.matrix && { distance: "distance" }) } }),
  };
}

/** Is this text a TSPLIB or CVRPLIB file? A project file starts with "{". */
export const isStandardFile = (text: string) => /^\s*(NAME|TYPE|COMMENT|DIMENSION)\s*:/im.test(text.slice(0, 2000)) && !text.trimStart().startsWith("{");

/**
 * The project of one TSPLIB or CVRPLIB file, with at most one `.opt.tour` file of the same TSP.
 * Throws an Error whose message is meant for the user.
 */
export function importStandard(files: { name: string; text: string }[]): Generated {
  const parsed = files.map((f) => ({ f, type: (/^\s*TYPE\s*:\s*(\S+)/im.exec(f.text.slice(0, 5000))?.[1] ?? "").toUpperCase() }));
  const tours = parsed.filter((x) => x.type === "TOUR"), problems = parsed.filter((x) => x.type !== "TOUR");
  if (problems.length !== 1) throw new Error(problems.length ? "Choose one problem file at a time, with at most one tour file." : "A tour file opens only together with its problem file.");
  if (tours.length > 1) throw new Error("Choose at most one tour file.");
  const { f, type } = problems[0];
  const p = parse(f.name, f.text);
  if (type === "TSP") return tspProject(p, tours[0] && { file: tours[0].f.name, text: tours[0].f.text });
  if (tours.length) throw new Error("A tour file goes only with a TSP file.");
  if (type === "CVRP") return vrpProject(p);
  return refuse(f.name, `the type "${type.slice(0, 30) || "(none)"}" is not supported. Studio reads TSP and CVRP files.`);
}
