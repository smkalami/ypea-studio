// Step by step construction of discrete solutions, from ypea/construction.py (Construction, its
// parts and pick), for the ant colony solvers and GRASP. The draws are ypea's: part by part in the
// order of the variables, and within a part step by step, one draw for each ant at once.
//
// Each variable is a part with a table of weights, one entry per choice an ant can make:
// - Permutation and Selection: item j right after item i, (n + 1) x n with a start row
//   ("successor"), n x n for a closed tour, or item at position, k x n ("position").
// - Integer and Binary: components x values. One step picks a value for every component.
// - BinarySelection: n. Each step adds an unused item, k times.
// - Partition and BinaryPartition: n x k. One step picks a group for every item.
// Every choice is a flat index into its part's table (used), so the trails of every type are
// updated the same way.

import type { DataTable } from "./project.ts";
import { npMean } from "./numpy.ts";
import type { Rng } from "./rng.ts";
import type { Variable } from "./variables.ts";

export interface ConstructionOptions {
  /** How an ordering or a selection is built: the item after the item placed last, or the item at each position. */
  pheromone: "successor" | "position";
  /** Closed tours for "successor": the first item is drawn at random. */
  tour: boolean;
  /** The order in which "position" fills the positions. */
  order: "random" | "fixed";
}

/** Entries in one table of whole numbers (ypea's MAX_TABLE). */
const MAX_TABLE = 1e7;

/** Refuses variables that have no discrete choices, as ypea's Construction does. */
export function checkConstruction(variables: { name: string; type: string }[], solver: string): void {
  for (const v of variables) {
    if (v.type === "real" || v.type.startsWith("fixed_")) {
      throw new Error(`${solver} builds discrete solutions and does not support the decimal numbers of "${v.name}"`);
    }
  }
}

/**
 * ypea's pick() for one row of `w` from `off`, C wide: a choice with probability proportional
 * to the weight among the allowed choices (`allowed` from `aoff`), or the largest weight when
 * `greedy` (ties broken with the same r). Infinite weights share the choice among themselves,
 * and a row whose allowed weights are all zero chooses uniformly among the allowed choices.
 * With `rcl` (GRASP's alpha) the choice is uniform among the allowed choices whose weight is
 * at least w_max - alpha (w_max - w_min). `buf` is scratch space of C entries.
 */
function pick(w: Float64Array, off: number, C: number, allowed: Uint8Array, aoff: number, r: number, greedy: boolean, rcl: number | null, buf: Float64Array): number {
  // ypea treats the whole table at once, row by row it is the same
  let inf = false;
  for (let j = 0; j < C; j++) {
    let x = allowed[aoff + j] ? w[off + j] : 0;
    if (Number.isNaN(x) || x === -Infinity) x = 0;
    else if (x === Infinity) inf = true;
    else if (x < 0) x = 0;
    buf[j] = x;
  }
  if (inf) for (let j = 0; j < C; j++) buf[j] = buf[j] === Infinity ? 1 : 0;
  let top = -Infinity;
  for (let j = 0; j < C; j++) if (buf[j] > top) top = buf[j];
  for (let j = 0; j < C; j++) buf[j] = top > 0 ? buf[j] / top : allowed[aoff + j] ? 1 : 0;
  if (rcl !== null) {
    // the restricted candidate list, all equally likely
    let hi = -Infinity, lo = Infinity;
    for (let j = 0; j < C; j++) if (allowed[aoff + j]) {
      if (buf[j] > hi) hi = buf[j];
      if (buf[j] < lo) lo = buf[j];
    }
    const bar = hi - rcl * (hi - lo);
    for (let j = 0; j < C; j++) buf[j] = allowed[aoff + j] && buf[j] >= bar ? 1 : 0;
  }
  if (greedy) {
    let max = -Infinity, count = 0;
    for (let j = 0; j < C; j++) if (buf[j] > max) max = buf[j];
    for (let j = 0; j < C; j++) if (buf[j] >= max) count++;
    let kth = Math.min(Math.floor(r * count), count - 1);
    for (let j = 0; j < C; j++) if (buf[j] >= max && kth-- === 0) return j;
  }
  // the cumulative sum in index order, as np.cumsum adds
  let total = 0;
  for (let j = 0; j < C; j++) total += buf[j];
  const bar = r * total;
  let sum = 0, choice = 0;
  for (let j = 0; j < C; j++) {
    sum += buf[j];
    if (sum <= bar) choice++;
  }
  choice = Math.min(choice, C - 1);
  if (buf[choice] <= 0) {
    // rounding at the end of the row: the last positive weight
    choice = C - 1;
    for (let j = C - 1; j >= 0; j--) if (buf[j] > 0) {
      choice = j;
      break;
    }
  }
  return choice;
}

/** ypea's _greedy(): which ants take the best choice at this step, drawn only when 0 < q0 < 1. */
function greedyOf(rng: Rng, m: number, q0: number): Uint8Array | null {
  if (q0 >= 1) return new Uint8Array(m).fill(1);
  if (!(q0 > 0)) return null;
  return Uint8Array.from(rng.fill(new Float64Array(m)), (u) => (u < q0 ? 1 : 0));
}

/** ypea's _ranks_to_codes(): codes whose stable sort starts with `order`, then the other items in index order. */
function ranksToCodes(order: ArrayLike<number>, n: number, out: Float64Array, offset: number): void {
  const listed = new Uint8Array(n);
  for (let t = 0; t < order.length; t++) {
    out[offset + order[t]] = (t + 0.5) / n;
    listed[order[t]] = 1;
  }
  for (let i = 0, next = order.length; i < n; i++) if (!listed[i]) out[offset + i] = (next++ + 0.5) / n;
}

/** The stable sort order of `size` codes from `offset`. */
function sortOrder(X: Float64Array, offset: number, size: number): Int32Array {
  return Int32Array.from({ length: size }, (_, i) => i).sort((i, j) => X[offset + i] - X[offset + j] || i - j);
}

/** Reports the table indices that m ants chose at one step: m rows of `width` entries. */
type OnStep = (idx: Int32Array, width: number) => void;

interface Part {
  variable: Variable;
  /** Where the part's codes start. */
  offset: number;
  /** The shape of the weight table. */
  rows: number;
  cols: number;
  /** The shape of a heuristic that the user gives. */
  userShape: number[];
  /** Choices one ant makes, and the mean number of options per choice. */
  steps: number;
  choices: number;
  /** Closed or open tours count every pair in both directions. */
  mirror: boolean;
  heuristic(h: Float64Array): Float64Array;
  build(w: Float64Array, m: number, rng: Rng, q0: number, onStep: OnStep, rcl: number | null, X: Float64Array, dim: number): void;
  /** The table indices of the choices that build row i of X, in ypea's order. */
  used(X: Float64Array, i: number, dim: number): number[];
}

/** Permutation and Selection (ypea's _Sequence). */
function sequencePart(variable: Variable, offset: number, options: ConstructionOptions): Part {
  const spec = variable.spec as { type: string; n: number; k?: number };
  const n = spec.n, k = spec.type === "permutation" ? n : spec.k!;
  const position = options.pheromone === "position";
  const tour = options.tour && !position, closed = tour && k === n;
  const rows = position ? k : tour ? n : n + 1;
  return {
    variable, offset, rows, cols: n, userShape: position ? [k, n] : [n, n], steps: k, choices: n - (k - 1) / 2, mirror: tour,
    heuristic: (h) => {
      if (rows === h.length / n) return h;
      const out = new Float64Array(rows * n).fill(1);
      out.set(h);
      return out;
    },
    build(w, m, rng, q0, onStep, rcl, X, dim) {
      const free = new Uint8Array(m * n).fill(1), seq = new Int32Array(m * k), idx = new Int32Array(m), buf = new Float64Array(n);
      if (position) {
        let pos: Int32Array;
        if (options.order === "random") {
          // ypea: np.argsort(rng.random((m, k)), axis=1)
          const u = rng.fill(new Float64Array(m * k));
          pos = new Int32Array(m * k);
          for (let a = 0; a < m; a++) pos.set(sortOrder(u, a * k, k), a * k);
        } else pos = Int32Array.from({ length: m * k }, (_, i) => i % k);
        for (let s = 0; s < k; s++) {
          const r = rng.fill(new Float64Array(m)), g = greedyOf(rng, m, q0);
          for (let a = 0; a < m; a++) {
            const p = pos[a * k + s], c = pick(w, p * n, n, free, a * n, r[a], g ? g[a] === 1 : false, rcl, buf);
            seq[a * k + p] = c;
            free[a * n + c] = 0;
            idx[a] = p * n + c;
          }
          onStep(idx, 1);
        }
      } else {
        const cur = new Int32Array(m).fill(n);
        let start = 0;
        if (tour) {
          for (let a = 0; a < m; a++) {
            cur[a] = rng.integers(0, n);
            seq[a * k] = cur[a];
            free[a * n + cur[a]] = 0;
          }
          start = 1;
        }
        const chosen = new Int32Array(m);
        for (let s = start; s < k; s++) {
          const r = rng.fill(new Float64Array(m)), g = greedyOf(rng, m, q0);
          // every ant picks before the step is reported: ACS changes the weights then
          for (let a = 0; a < m; a++) {
            chosen[a] = pick(w, cur[a] * n, n, free, a * n, r[a], g ? g[a] === 1 : false, rcl, buf);
            idx[a] = cur[a] * n + chosen[a];
          }
          onStep(idx, 1);
          for (let a = 0; a < m; a++) {
            seq[a * k + s] = chosen[a];
            free[a * n + chosen[a]] = 0;
            cur[a] = chosen[a];
          }
        }
        if (closed) {
          for (let a = 0; a < m; a++) idx[a] = cur[a] * n + seq[a * k];
          onStep(idx, 1);
        }
      }
      for (let a = 0; a < m; a++) ranksToCodes(seq.subarray(a * k, (a + 1) * k), n, X, a * dim + offset);
    },
    used(X, i, dim) {
      const seq = sortOrder(X, i * dim + offset, n).subarray(0, k), out: number[] = [];
      if (position) for (let s = 0; s < k; s++) out.push(s * n + seq[s]);
      else if (closed) for (let s = 0; s < k; s++) out.push(seq[s] * n + seq[(s + 1) % k]);
      else if (tour) for (let s = 0; s + 1 < k; s++) out.push(seq[s] * n + seq[s + 1]);
      else for (let s = 0; s < k; s++) out.push((s === 0 ? n : seq[s - 1]) * n + seq[s]);
      return out;
    },
  };
}

/** Integer and Binary (ypea's _Values). */
function valuesPart(variable: Variable, offset: number): Part {
  const spec = variable.spec as { type: string; lb?: number | number[]; ub?: number | number[] };
  const d = variable.codeSize, at = (v: number | number[], i: number) => (typeof v === "number" ? v : v[i]);
  const width = Float64Array.from({ length: d }, (_, c) => (spec.type === "binary" ? 2 : at(spec.ub!, c) - at(spec.lb!, c) + 1));
  const top = Math.max(...width);
  if (d * top > MAX_TABLE) throw new Error(`variable "${variable.spec.name}": too many whole number values for a table of choices (${d} components x ${top} values)`);
  const allowed = Uint8Array.from({ length: d * top }, (_, i) => (i % top < width[Math.floor(i / top)] ? 1 : 0));
  return {
    variable, offset, rows: d, cols: top, userShape: [...variable.shape, top], steps: d, choices: npMean(width), mirror: false,
    heuristic: (h) => h,
    build(w, m, rng, q0, onStep, rcl, X, dim) {
      const r = rng.fill(new Float64Array(m * d)), g = greedyOf(rng, m * d, q0), idx = new Int32Array(m * d), buf = new Float64Array(top);
      for (let a = 0; a < m; a++) for (let c = 0; c < d; c++) {
        const i = a * d + c, v = pick(w, c * top, top, allowed, c * top, r[i], g ? g[i] === 1 : false, rcl, buf);
        idx[i] = c * top + v;
        X[a * dim + offset + c] = (v + 0.5) / width[c];
      }
      onStep(idx, d);
    },
    used: (X, i, dim) => Array.from(width, (wd, c) => c * top + Math.min(Math.floor(X[i * dim + offset + c] * wd), wd - 1)),
  };
}

/** BinarySelection (ypea's _Subset). */
function subsetPart(variable: Variable, offset: number): Part {
  const { n, k } = variable.spec as { n: number; k: number };
  return {
    variable, offset, rows: 1, cols: n, userShape: [n], steps: k, choices: n - (k - 1) / 2, mirror: false,
    heuristic: (h) => h,
    build(w, m, rng, q0, onStep, rcl, X, dim) {
      const free = new Uint8Array(m * n).fill(1), items = new Int32Array(m * k), idx = new Int32Array(m), buf = new Float64Array(n);
      for (let s = 0; s < k; s++) {
        const r = rng.fill(new Float64Array(m)), g = greedyOf(rng, m, q0);
        for (let a = 0; a < m; a++) {
          const c = pick(w, 0, n, free, a * n, r[a], g ? g[a] === 1 : false, rcl, buf);
          items[a * k + s] = c;
          free[a * n + c] = 0;
          idx[a] = c;
        }
        onStep(idx, 1);
      }
      for (let a = 0; a < m; a++) ranksToCodes(items.subarray(a * k, (a + 1) * k), n, X, a * dim + offset);
    },
    used: (X, i, dim) => Array.from(sortOrder(X, i * dim + offset, n).subarray(0, k)),
  };
}

/** Partition and BinaryPartition (ypea's _Groups). */
function groupsPart(variable: Variable, offset: number): Part {
  const { n, k } = variable.spec as { n: number; k: number };
  const all = new Uint8Array(k).fill(1);
  return {
    variable, offset, rows: n, cols: k, userShape: [n, k], steps: n, choices: k, mirror: false,
    heuristic: (h) => h,
    build(w, m, rng, q0, onStep, rcl, X, dim) {
      const r = rng.fill(new Float64Array(m * n)), g = greedyOf(rng, m * n, q0), idx = new Int32Array(m * n), buf = new Float64Array(k);
      for (let a = 0; a < m; a++) {
        const o = a * dim + offset;
        for (let i = 0; i < n; i++) {
          const t = a * n + i, group = pick(w, i * k, k, all, 0, r[t], g ? g[t] === 1 : false, rcl, buf);
          idx[t] = i * k + group;
          // items of group j sort between separators j and j + 1 (codes j / k), in index order
          X[o + i] = (group + 0.5) / k;
        }
        for (let j = 1; j < k; j++) X[o + n + j - 1] = j / k;
      }
      onStep(idx, n);
    },
    used(X, i, dim) {
      const order = sortOrder(X, i * dim + offset, n + k - 1), group = new Int32Array(n);
      let separators = 0;
      for (const item of order) {
        if (item >= n) separators++;
        else group[item] = separators;
      }
      return Array.from(group, (g, item) => item * k + g);
    },
  };
}

/** The parts of a problem and their tables (ypea's Construction). */
export class Construction {
  readonly parts: Part[];
  readonly steps: number;
  readonly choices: number;
  private readonly dim: number;

  constructor(variables: Variable[], options: ConstructionOptions, solver = "This solver") {
    checkConstruction(variables.map((v) => v.spec), solver);
    let offset = 0;
    this.parts = variables.map((v) => {
      const t = v.spec.type;
      const part = t === "integer" || t === "binary" ? valuesPart(v, offset)
        : t === "permutation" || t === "selection" ? sequencePart(v, offset, options)
        : t === "binary_selection" ? subsetPart(v, offset)
        : groupsPart(v, offset);
      offset += v.codeSize;
      return part;
    });
    this.dim = offset;
    this.steps = this.parts.reduce((s, p) => s + p.steps, 0);
    this.choices = this.parts.reduce((s, p) => s + p.steps * p.choices, 0) / this.steps;
  }

  /** One table per part: ones, or the heuristic of the variable at `heuristic.variable` (in its user shape). */
  heuristic(heuristic?: Heuristic): Float64Array[] {
    return this.parts.map((part, i) => {
      if (heuristic?.variable !== i) return new Float64Array(part.rows * part.cols).fill(1);
      const h = part.heuristic(heuristic.values);
      if (h.some((x) => Number.isNaN(x) || x < 0)) throw new Error(`The heuristic "${heuristic.source}" must not be negative.`);
      return h;
    });
  }

  /** Codes of m new solutions (ypea's build). onStep sees the part and the table indices chosen at each step, both directions for tours. */
  build(weights: Float64Array[], m: number, rng: Rng, q0 = 0, onStep?: (part: number, idx: Int32Array, width: number) => void, rcl: number | null = null): Float64Array {
    const X = new Float64Array(m * this.dim);
    this.parts.forEach((part, p) => {
      const hook: OnStep = (idx, width) => onStep?.(p, part.mirror ? mirrored(idx, width, part.cols) : idx, part.mirror ? 2 * width : width);
      part.build(weights[p], m, rng, q0, hook, rcl, X, this.dim);
    });
    return X;
  }

  /** The table indices of the choices that build row i of X, per part (both directions for tours). */
  used(X: Float64Array, i: number): number[][] {
    return this.parts.map((part) => {
      const idx = part.used(X, i, this.dim);
      return part.mirror ? [...idx, ...idx.map((e) => (e % part.cols) * part.cols + Math.floor(e / part.cols))] : idx;
    });
  }
}

/** Each row of `width` indices i * n + j, followed by the same pairs as j * n + i (ypea's mirrored). */
function mirrored(idx: Int32Array, width: number, n: number): Int32Array {
  const m = idx.length / width, out = new Int32Array(2 * idx.length);
  for (let a = 0; a < m; a++) for (let t = 0; t < width; t++) {
    const e = idx[a * width + t];
    out[a * 2 * width + t] = e;
    out[a * 2 * width + width + t] = (e % n) * n + Math.floor(e / n);
  }
  return out;
}

/** A heuristic for one variable, in the shape of the variable's table. */
export interface Heuristic {
  variable: number;
  values: Float64Array;
  /** As the user wrote it, for messages. */
  source: string;
}

/** The two forms of the setting "heuristic": a data name, or 1 / a data name. */
const HEURISTIC = /^(1 \/ )?([A-Za-z_][A-Za-z0-9_]*)$/;

/** The data name of the setting "heuristic", or undefined when it has none. */
export const heuristicData = (value: unknown): string | undefined => (typeof value === "string" ? HEURISTIC.exec(value)?.[2] : undefined);

/**
 * Every value that the setting "heuristic" can take in this project: each matrix, vector and column whose shape one
 * variable's table has under `options`, as 1 / it and as it is. Empty when the variables cannot be built.
 */
export function heuristicOptions(data: DataTable[] = [], variables: Variable[], options: ConstructionOptions): string[] {
  const names = data.flatMap((t) => (t.kind === "matrix" || t.kind === "vector" ? [t.name] : t.kind === "columns" ? t.columns.map((c) => c.name) : []));
  return names.filter((name) => {
    try {
      return resolveHeuristic(name, data, variables, options) !== undefined;
    } catch {
      return false;
    }
  }).flatMap((name) => [`1 / ${name}`, name]);
}

/**
 * The heuristic that the setting names: the data item, or its reciprocal, given to the first
 * variable whose table has the data's shape. Undefined when the setting is empty. Throws when
 * the text, the data or the shape does not fit.
 */
export function resolveHeuristic(value: unknown, data: DataTable[] = [], variables: Variable[], options: ConstructionOptions): Heuristic | undefined {
  if (value === null || value === undefined) return undefined;
  const match = typeof value === "string" ? HEURISTIC.exec(value) : null;
  if (!match) throw new Error(`"heuristic" must be the name of a data item, or 1 / that name, for example "1 / distance"`);
  const [, inverse, name] = match;
  let shape: number[] | undefined, flat: number[] | undefined;
  for (const t of data) {
    if ((t.kind === "matrix" || t.kind === "vector") && t.name === name) {
      shape = t.kind === "matrix" ? [t.values.length, t.values[0]?.length ?? 0] : [t.values.length];
      flat = t.values.flat();
    } else if (t.kind === "columns") {
      const c = t.columns.find((col) => col.name === name);
      if (c) [shape, flat] = [[c.values.length], c.values];
    }
  }
  if (!shape || !flat) throw new Error(`"heuristic" names "${name}", which is not a matrix, a vector or a column of the data`);
  const construction = new Construction(variables, options);
  const variable = construction.parts.findIndex((p) => p.userShape.length === shape!.length && p.userShape.every((s, i) => s === shape![i]));
  if (variable < 0) {
    const shapes = construction.parts.map((p) => `${p.userShape.join(" x ")} for "${p.variable.spec.name}"`).join(", ");
    throw new Error(`"heuristic": "${name}" has ${shape.join(" x ")} values, and no variable takes that many (${shapes})`);
  }
  // division as NumPy divides an array: 1 / 0 is infinity
  const values = Float64Array.from(flat, (x) => (inverse ? 1 / x : x));
  return { variable, values, source: value as string };
}
