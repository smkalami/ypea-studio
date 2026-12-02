// Neighborhoods: the local moves of each variable type, for the local search solvers, from
// ypea's neighborhoods.py. A neighborhood counts the moves of one value, lists them, draws
// random ones, builds the neighbor of a move, and gives a move the attributes that Tabu Search
// remembers. ProblemNeighborhood joins the neighborhoods of all variables and works on codes.
//
// The draws follow ypea: a batch of moves draws each kind of random number for the whole batch
// before the next kind.

import { insertion, inversion, own, swap } from "./operators.ts";
import type { Rng } from "./rng.ts";
import type { Value, Variable } from "./variables.ts";

/** One move: the numbers that say what changes, for example two positions. */
export type Move = number[];
/** Up to two attributes of a move. A place without one holds -1. */
export type Attributes = [number, number];

export interface Neighborhood {
  /** The kinds of moves. The first is the basic move. */
  readonly kinds: string[];
  /** How many moves of a kind the value has. Infinity when they cannot be listed. */
  count(x: Value, kind: string): number;
  /** How many random moves one pass draws when the moves cannot be listed. */
  sampleCount(x: Value, kind: string): number;
  /** Every move of a kind, in ypea's order. Only for a kind that can be listed. */
  moves(x: Value, kind: string): Move[];
  /** `size` random moves of a kind. None when the value has no move of that kind. */
  sample(x: Value, kind: string, size: number, rng: Rng): Move[];
  /** The neighbor that a move gives. The value itself is not changed. */
  apply(x: Value, kind: string, move: Move): Value;
  /** What a made move makes tabu, and what makes a move tabu. */
  attributes(x: Value, kind: string, move: Move): { made: Attributes; checked: Attributes };
  /** The elements a move changes (positions, components or items), or null for all of them. */
  touched(x: Value, kind: string, move: Move): number[] | null;
}

type Core = Omit<Neighborhood, "sampleCount"> & { sampleCount?: Neighborhood["sampleCount"] };

const at = (value: number | number[], i: number) => (typeof value === "number" ? value : value[i]);
const clip = (x: number, low: number, high: number) => (x < low ? low : x > high ? high : x);
const draws = (size: number, draw: () => number): number[] => Array.from({ length: size }, draw);
/** Where each group starts when the groups stand one after another. */
const starts = (sizes: number[]): number[] => {
  let total = 0;
  return sizes.map((size) => (total += size) - size);
};
const one = (made: number, checked: number): { made: Attributes; checked: Attributes } => ({ made: [made, -1], checked: [checked, -1] });

/** All pairs i < j of 0..n-1, row after row. */
function pairs(n: number): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([i, j]);
  return out;
}

/** `size` random pairs of distinct positions in 0..n-1, as [i, j] with i < j. */
function two(rng: Rng, n: number, size: number): Move[] {
  const first = draws(size, () => rng.integers(0, n));
  return first.map((i) => {
    const j = (i + 1 + rng.integers(0, n - 1)) % n;
    return [Math.min(i, j), Math.max(i, j)];
  });
}

/** Swap two positions, move one item to another position, or reverse the part between two positions. */
function permutationMoves(n: number, edges: boolean): Core {
  return {
    kinds: ["swap", "insertion", "inversion"],
    count: (_, kind) => (n < 2 ? 0 : kind === "insertion" ? (n - 1) * (n - 1) : (n * (n - 1)) / 2),
    moves(_, kind) {
      if (kind !== "insertion") return pairs(n);
      const out: Move[] = [];
      // moving item i - 1 to i is the same as moving item i to i - 1
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i && j !== i - 1) out.push([i, j]);
      return out;
    },
    sample(_, kind, size, rng) {
      if (kind !== "insertion") return two(rng, n, size);
      const first = draws(size, () => rng.integers(0, n));
      return first.map((i) => [i, (i + 1 + rng.integers(0, n - 1)) % n]);
    },
    apply: (x, kind, [i, j]) => (kind === "swap" ? swap : kind === "inversion" ? inversion : insertion)(x as Int32Array, i, j),
    attributes(x, kind, [i, j]) {
      const row = x as Int32Array, a = row[i], b = row[j];
      if (kind === "insertion") {
        // moving to the next position is also a swap with the neighbor, so both items count
        const next = Math.abs(i - j) === 1;
        return { made: [a * n + i, next ? b * n + j : -1], checked: [a * n + j, next ? b * n + i : -1] };
      }
      if (kind === "inversion" && edges) {
        // the two edges that the reversal removes, and the two it creates
        const edge = (u: number, v: number) => n * n + Math.min(u, v) * n + Math.max(u, v);
        const before = row[(i - 1 + n) % n], after = row[(j + 1) % n];
        return { made: [edge(before, a), edge(b, after)], checked: [edge(before, b), edge(a, after)] };
      }
      return { made: [a * n + i, b * n + j], checked: [a * n + j, b * n + i] };
    },
    touched: (_, __, [i, j]) => [i, j],
  };
}

/**
 * Change one component by plus or minus 1 (step), or set it to another value (reset). Yes or no
 * values have the reset alone, which flips one of them.
 */
function integerMoves(size: number, lb: number | number[], ub: number | number[], kinds: string[]): Core {
  const low = (c: number) => at(lb, c), high = (c: number) => at(ub, c), width = (c: number) => high(c) - low(c) + 1;
  const all = Array.from({ length: size }, (_, c) => c);
  const free = all.filter((c) => width(c) > 1), widest = all.reduce((most, c) => Math.max(most, width(c)), 0);
  return {
    kinds,
    count(x, kind) {
      const row = x as Int32Array;
      if (kind === "reset") return all.reduce((sum, c) => sum + width(c) - 1, 0);
      return all.filter((c) => row[c] > low(c)).length + all.filter((c) => row[c] < high(c)).length;
    },
    moves(x, kind) {
      const row = x as Int32Array;
      if (kind === "reset") return all.flatMap((c) => Array.from({ length: width(c) - 1 }, (_, k) => [c, low(c) + ((row[c] - low(c) + 1 + k) % width(c))]));
      return [...all.filter((c) => row[c] > low(c)).map((c) => [c, row[c] - 1]), ...all.filter((c) => row[c] < high(c)).map((c) => [c, row[c] + 1])];
    },
    sample(x, kind, size, rng) {
      const row = x as Int32Array, picked = draws(size, () => free[rng.integers(0, free.length)]);
      if (kind === "reset") return picked.map((c) => [c, low(c) + ((row[c] - low(c) + 1 + rng.integers(0, width(c) - 1)) % width(c))]);
      return picked.map((c) => {
        const s = rng.random() < 0.5 ? -1 : 1;
        return [c, row[c] + (row[c] + s > high(c) ? -1 : row[c] + s < low(c) ? 1 : s)];
      });
    },
    apply(x, _, [c, v]) {
      const y = (x as Int32Array).slice();
      y[c] = v;
      return y;
    },
    attributes: (x, _, [c, v]) => one(c * widest + (x as Int32Array)[c] - low(c), c * widest + v - low(c)),
    touched: (_, __, [c]) => [c],
  };
}

/**
 * Move one component by plus or minus the step times its range (coordinate), or add Gaussian
 * noise of that size to every component (gaussian). The step is read when a move is applied,
 * because a descent halves it.
 */
function realMoves(size: number, lb: number | number[], ub: number | number[], kinds: string[], step: () => number): Core {
  const low = (c: number) => at(lb, c), high = (c: number) => at(ub, c);
  const all = Array.from({ length: size }, (_, c) => c);
  return {
    kinds,
    count(x, kind) {
      const row = x as Float64Array;
      if (kind === "gaussian") return Infinity;
      return all.filter((c) => row[c] > low(c)).length + all.filter((c) => row[c] < high(c)).length;
    },
    // as many as the coordinate moves
    sampleCount: () => 2 * size,
    moves(x) {
      const row = x as Float64Array;
      return [...all.filter((c) => row[c] > low(c)).map((c) => [c, -1]), ...all.filter((c) => row[c] < high(c)).map((c) => [c, 1])];
    },
    sample(x, kind, count, rng) {
      const row = x as Float64Array;
      if (kind === "gaussian") return Array.from({ length: count }, () => draws(size, () => rng.standardNormal()));
      const picked = draws(count, () => rng.integers(0, size));
      return picked.map((c) => {
        const s = rng.random() < 0.5 ? -1 : 1;
        return [c, row[c] >= high(c) ? -1 : row[c] <= low(c) ? 1 : s];
      });
    },
    apply(x, kind, move) {
      const y = (x as Float64Array).slice();
      if (kind === "gaussian") return y.map((value, c) => clip(value + step() * (high(c) - low(c)) * move[c], low(c), high(c)));
      const [c, s] = move;
      y[c] = clip(y[c] + s * step() * (high(c) - low(c)), low(c), high(c));
      return y;
    },
    attributes: (_, kind, [c, s]) => (kind === "gaussian" ? one(-1, -1) : one(2 * c + (s > 0 ? 0 : 1), 2 * c + (s > 0 ? 1 : 0))),
    touched: (_, kind, [c]) => (kind === "gaussian" ? null : [c]),
  };
}

/** Replace a selected item with an unused one, or swap two positions. */
function selectionMoves(n: number, k: number): Core {
  // the unused items, in index order
  const unused = (row: Int32Array) => Array.from({ length: n }, (_, item) => item).filter((item) => !row.includes(item));
  return {
    kinds: ["replace", "swap"],
    count: (_, kind) => (kind === "replace" ? k * (n - k) : (k * (k - 1)) / 2),
    moves(x, kind) {
      if (kind === "swap") return pairs(k);
      const free = unused(x as Int32Array);
      return Array.from({ length: k }, (_, p) => free.map((item) => [p, item])).flat();
    },
    sample(x, kind, size, rng) {
      if (kind === "swap") return two(rng, k, size);
      const free = unused(x as Int32Array), position = draws(size, () => rng.integers(0, k));
      return position.map((p) => [p, free[rng.integers(0, free.length)]]);
    },
    apply: (x, kind, [a, b]) => {
      if (kind === "swap") return swap(x as Int32Array, a, b);
      const y = (x as Int32Array).slice();
      y[a] = b;
      return y;
    },
    attributes(x, kind, [a, b]) {
      const row = x as Int32Array;
      if (kind === "replace") return one(row[a], b);
      return { made: [n + row[a] * k + a, n + row[b] * k + b], checked: [n + row[a] * k + b, n + row[b] * k + a] };
    },
    touched: (_, kind, [a, b]) => (kind === "replace" ? [a] : [a, b]),
  };
}

/** Swap a one and a zero. */
function binarySelectionMoves(n: number, k: number): Core {
  const where = (row: Int32Array, value: number) => Array.from(row.keys()).filter((i) => row[i] === value);
  return {
    kinds: ["swap"],
    count: () => k * (n - k),
    moves(x) {
      const zeros = where(x as Int32Array, 0);
      return where(x as Int32Array, 1).flatMap((i) => zeros.map((j) => [i, j]));
    },
    sample(x, _, size, rng) {
      const ones = where(x as Int32Array, 1), zeros = where(x as Int32Array, 0);
      const from = draws(size, () => ones[rng.integers(0, ones.length)]);
      return from.map((i) => [i, zeros[rng.integers(0, zeros.length)]]);
    },
    apply(x, _, [i, j]) {
      const y = (x as Int32Array).slice();
      y[i] = 0;
      y[j] = 1;
      return y;
    },
    attributes: (_, __, [i, j]) => one(i, j),
    touched: (_, __, [i, j]) => [i, j],
  };
}

/**
 * Ordered groups, as a list of groups or as a table of 0 and 1: move an item to another group,
 * or swap two items of different groups. Items keep their order inside a group, and a moved
 * item goes to the end of its new group.
 */
function partitionMoves(n: number, k: number, table: boolean): Core {
  /** The group of every item. */
  const labels = (x: Value): Int32Array => {
    const lab = new Int32Array(n);
    if (table) for (let item = 0; item < n; item++) for (let g = 0; g < k; g++) if ((x as Int32Array)[g * n + item]) { lab[item] = g; break; }
    if (!table) (x as Int32Array[]).forEach((group, g) => group.forEach((item) => (lab[item] = g)));
    return lab;
  };
  const sizesOf = (lab: Int32Array) => {
    const sizes = new Array<number>(k).fill(0);
    lab.forEach((g) => sizes[g]++);
    return sizes;
  };
  return {
    kinds: ["move", "swap"],
    count(x, kind) {
      if (kind === "move") return n * (k - 1);
      return (n * n - sizesOf(labels(x)).reduce((sum, s) => sum + s * s, 0)) / 2;
    },
    moves(x, kind) {
      const lab = labels(x);
      if (kind === "swap") return pairs(n).filter(([i, j]) => lab[i] !== lab[j]);
      return Array.from({ length: n }, (_, i) => Array.from({ length: k - 1 }, (__, t) => [i, (lab[i] + 1 + t) % k])).flat();
    },
    sample(x, kind, size, rng) {
      const lab = labels(x);
      if (kind === "move") {
        const item = draws(size, () => rng.integers(0, n));
        return item.map((i) => [i, (lab[i] + 1 + rng.integers(0, k - 1)) % k]);
      }
      const sizes = sizesOf(lab);
      // i is picked among the items that have a partner, weighted by their number of partners
      const partners = Array.from(lab, (g) => n - sizes[g]);
      let total = 0;
      const running = partners.map((p) => (total += p));
      const first = draws(size, () => {
        const u = rng.random() * total, i = running.findIndex((c) => c > u);
        return i < 0 ? n - 1 : i;
      });
      // the items sorted by group, and where each group starts there
      const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => lab[i] - lab[j] || i - j);
      const start = starts(sizes);
      return first.map((i) => {
        // j is drawn among the items of the other groups: the group of i is skipped
        const u = rng.integers(0, partners[i]), j = order[u >= start[lab[i]] ? u + sizes[lab[i]] : u];
        return [Math.min(i, j), Math.max(i, j)];
      });
    },
    apply(x, kind, [a, b]) {
      const lab = labels(x);
      if (table) {
        const y = (x as Int32Array).slice(), put = (item: number, from: number, to: number) => {
          y[from * n + item] = 0;
          y[to * n + item] = 1;
        };
        if (kind === "move") put(a, lab[a], b);
        else {
          put(a, lab[a], lab[b]);
          put(b, lab[b], lab[a]);
        }
        return y;
      }
      const groups = (x as Int32Array[]).map((group) => Array.from(group));
      if (kind === "move") {
        groups[lab[a]].splice(groups[lab[a]].indexOf(a), 1);
        groups[b].push(a);
      } else {
        const at1 = groups[lab[a]].indexOf(a), at2 = groups[lab[b]].indexOf(b);
        groups[lab[a]][at1] = b;
        groups[lab[b]][at2] = a;
      }
      return groups.map((group) => Int32Array.from(group));
    },
    attributes(x, kind, [a, b]) {
      const lab = labels(x);
      if (kind === "move") return one(a * k + lab[a], a * k + b);
      return { made: [a * k + lab[a], b * k + lab[b]], checked: [a * k + lab[b], b * k + lab[a]] };
    },
    touched: (_, kind, [a, b]) => (kind === "move" ? [a] : [a, b]),
  };
}

/** Move a random part of one element to another element with the same fixed sum. */
function fixedSumMoves(size: number, group: (i: number) => number): Core {
  const all = Array.from({ length: size }, (_, i) => i), groups = all.map(group);
  const sizes = new Array<number>(groups.reduce((most, g) => Math.max(most, g), 0) + 1).fill(0);
  groups.forEach((g) => sizes[g]++);
  // the elements sorted by group, where each group starts there, and where each element stands
  const order = all.slice().sort((i, j) => groups[i] - groups[j] || i - j);
  const start = starts(sizes);
  const where = new Array<number>(size);
  order.forEach((i, position) => (where[i] = position));
  // the elements that have something to give and someone to give it to
  const sources = (row: Float64Array) => all.filter((i) => sizes[groups[i]] > 1 && row[i] > 0);
  return {
    kinds: ["transfer"],
    count: (x) => (sources(x as Float64Array).length ? Infinity : 0),
    // one for every ordered pair of elements with the same sum
    sampleCount: () => sizes.reduce((sum, s) => sum + s * (s - 1), 0),
    moves: () => [],
    sample(x, _, count, rng) {
      const from = sources(x as Float64Array), a = draws(count, () => from[rng.integers(0, from.length)]);
      const b = a.map((i) => {
        const u = start[groups[i]] + rng.integers(0, sizes[groups[i]] - 1);
        return order[u >= where[i] ? u + 1 : u];
      });
      return a.map((i, m) => [i, b[m], rng.random()]);
    },
    apply(x, _, [a, b, share]) {
      const y = (x as Float64Array).slice(), amount = share * y[a];
      y[a] -= amount;
      y[b] += amount;
      return y;
    },
    attributes: (_, __, [a, b]) => one(b * size + a, a * size + b),
    touched: (_, __, [a, b]) => [a, b],
  };
}

export interface NeighborhoodOptions {
  /** The kind of move of decimal numbers. */
  realMoves?: "coordinate" | "gaussian";
  /** The step of decimal numbers, as a fraction of each range. */
  step?: () => number;
  /** What the reversal of a part of an ordering makes tabu. */
  inversionAttribute?: "edges" | "positions";
}

/** The neighborhood of a variable. Without `realMoves`, decimal numbers have both kinds of moves. */
export function neighborhood(variable: Variable, options: NeighborhoodOptions = {}): Neighborhood {
  const spec = variable.spec, size = variable.codeSize;
  const core = ((): Core => {
    switch (spec.type) {
      case "permutation":
        return permutationMoves(spec.n, options.inversionAttribute !== "positions");
      case "integer":
        return integerMoves(size, spec.lb, spec.ub, ["step", "reset"]);
      case "binary":
        return integerMoves(size, 0, 1, ["reset"]);
      case "real":
        return realMoves(size, spec.lb, spec.ub, options.realMoves ? [options.realMoves] : ["coordinate", "gaussian"], options.step ?? (() => 0.1));
      case "selection":
        return selectionMoves(spec.n, spec.k);
      case "binary_selection":
        return binarySelectionMoves(spec.n, spec.k);
      case "partition":
      case "binary_partition":
        return partitionMoves(spec.n, spec.k, spec.type === "binary_partition");
      default: {
        // the elements that share a sum: all of them, a row, or a column
        const columns = spec.shape[spec.shape.length - 1];
        return fixedSumMoves(size, spec.type === "fixed_sum" ? () => 0 : spec.type === "fixed_row_sum" ? (i) => Math.floor(i / columns) : (i) => i % columns);
      }
    }
  })();
  return {
    sampleCount: core.count,
    ...core,
    sample: (x, kind, count, rng) => (core.count(x, kind) && count ? core.sample(x, kind, count, rng) : []),
  };
}

/** A move of one variable of a problem. */
export interface PlacedMove {
  variable: number;
  kind: string;
  move: Move;
}

/** The moves of all variables of a problem, on one row of codes. */
export class ProblemNeighborhood {
  readonly parts: Neighborhood[];
  /** The step of decimal numbers, as a fraction of each range. A descent halves it. */
  step: number;
  readonly hasReal: boolean;
  /** The largest number of kinds that one variable has. */
  readonly levels: number;
  private readonly variables: Variable[];
  private readonly offsets: number[] = [];

  constructor(variables: Variable[], options: { realMoves?: "coordinate" | "gaussian"; step?: number; inversionAttribute?: "edges" | "positions" } = {}) {
    this.variables = variables;
    this.step = options.step ?? 0.1;
    let offset = 0;
    for (const v of variables) {
      this.offsets.push(offset);
      offset += v.codeSize;
    }
    this.parts = variables.map((v) => neighborhood(v, { realMoves: options.realMoves ?? "coordinate", step: () => this.step, inversionAttribute: options.inversionAttribute }));
    this.hasReal = variables.some((v) => v.spec.type === "real");
    this.levels = Math.max(...this.parts.map((p) => p.kinds.length));
  }

  /** The decoded value of each variable, as copies. */
  values(code: Float64Array): Value[] {
    return this.variables.map((v, i) => own(v.decode(code, this.offsets[i])));
  }

  /** The pairs of variable and kind of a level: all kinds, or the kind at that place in each variable's list. */
  private kinds(level: number | null): [number, string][] {
    if (level === null) return this.parts.flatMap((p, v) => p.kinds.map((kind): [number, string] => [v, kind]));
    return this.parts.flatMap((p, v): [number, string][] => (level < p.kinds.length ? [[v, p.kinds[level]]] : []));
  }

  count(values: Value[], level: number | null = null): number {
    return this.kinds(level).reduce((sum, [v, kind]) => sum + this.parts[v].count(values[v], kind), 0);
  }

  /** The number of moves in one pass: the count, with the kinds that cannot be listed counted by their sample. */
  passSize(values: Value[], level: number | null = null): number {
    return this.kinds(level).reduce((sum, [v, kind]) => {
      const count = this.parts[v].count(values[v], kind);
      return sum + (Number.isFinite(count) ? count : this.parts[v].sampleCount(values[v], kind));
    }, 0);
  }

  /**
   * Moves of the solution `code`: all of them when there are at most `size`, otherwise `size`
   * random ones without those that give a neighbor twice. Returns the moves and the codes of
   * their neighbors.
   */
  candidates(code: Float64Array, values: Value[], size: number, rng: Rng, level: number | null = null, shuffle = false): { moves: PlacedMove[]; codes: Float64Array[] } {
    const usable = this.kinds(level).filter(([v, kind]) => this.parts[v].count(values[v], kind));
    if (!usable.length) return { moves: [], codes: [] };
    const total = usable.reduce((sum, [v, kind]) => sum + this.parts[v].count(values[v], kind), 0);
    if (!Number.isFinite(total)) size = Math.min(size, this.passSize(values, level));
    let moves: PlacedMove[] = [];
    const add = (variable: number, kind: string, list: Move[]) => list.forEach((move) => moves.push({ variable, kind, move }));
    if (total <= size) {
      for (const [v, kind] of usable) add(v, kind, this.parts[v].moves(values[v], kind));
    } else {
      // draw order: a variable for every move, then for each variable a kind for each of its
      // moves, then the moves of each kind. Neither is drawn when there is no choice.
      const variables = [...new Set(usable.map(([v]) => v))];
      const pickedVariable = variables.length > 1 ? draws(size, () => variables[rng.integers(0, variables.length)]) : new Array<number>(size).fill(variables[0]);
      for (const v of variables) {
        const kinds = usable.filter(([w]) => w === v).map(([, kind]) => kind);
        const n = pickedVariable.filter((w) => w === v).length;
        const pickedKind = kinds.length > 1 ? draws(n, () => rng.integers(0, kinds.length)) : new Array<number>(n).fill(0);
        kinds.forEach((kind, i) => {
          const m = pickedKind.filter((p) => p === i).length;
          if (m) add(v, kind, this.parts[v].sample(values[v], kind, m, rng));
        });
      }
    }
    let codes = moves.map((m) => this.neighbor(code, values, m));
    if (total > size) {
      // repeated neighbors are dropped, and the first of each stays
      const seen = new Set<string>(), keep = codes.map((c) => {
        const key = c.join(",");
        return !seen.has(key) && !!seen.add(key);
      });
      moves = moves.filter((_, i) => keep[i]);
      codes = codes.filter((_, i) => keep[i]);
    }
    if (shuffle && moves.length > 1) {
      const order = Array.from(rng.permutation(moves.length));
      moves = order.map((i) => moves[i]);
      codes = order.map((i) => codes[i]);
    }
    return { moves, codes };
  }

  /** The codes of the neighbor of one move: the codes of its variable are written again from the new value. */
  private neighbor(code: Float64Array, values: Value[], { variable: v, kind, move }: PlacedMove): Float64Array {
    const out = code.slice();
    this.variables[v].encode!(this.parts[v].apply(values[v], kind, move), out, this.offsets[v]);
    return out;
  }

  /** The attributes of a move as keys that no other variable shares. */
  attributes(values: Value[], { variable: v, kind, move }: PlacedMove): { made: Attributes; checked: Attributes } {
    const { made, checked } = this.parts[v].attributes(values[v], kind, move);
    const key = (a: number) => (a >= 0 ? a * this.parts.length + v : -1);
    return { made: [key(made[0]), key(made[1])], checked: [key(checked[0]), key(checked[1])] };
  }

  /**
   * Applies `k` random moves one after another and returns the new codes. With `distinct`,
   * each move changes elements that the earlier moves left alone, when one of 10 random moves does.
   */
  randomMoves(code: Float64Array, k: number, rng: Rng, distinct = true, level: number | null = null): Float64Array {
    const used = new Set<string>();
    for (let step = 0; step < k; step++) {
      const values = this.values(code);
      const { moves, codes } = this.candidates(code, values, distinct ? 10 : 1, rng, level, true);
      if (!moves.length) return code;
      const keysOf = ({ variable: v, kind, move }: PlacedMove) => (this.parts[v].touched(values[v], kind, move) ?? []).map((element) => `${v}:${element}`);
      // the first move that leaves the earlier changes alone, or the first of all
      const found = distinct ? moves.findIndex((m) => !keysOf(m).some((key) => used.has(key))) : 0;
      const pick = Math.max(found, 0);
      for (const key of keysOf(moves[pick])) used.add(key);
      code = codes[pick];
    }
    return code;
  }
}
