// The 11 variable types: how each is written in a project file, checked, and decoded from
// codes in [0, 1]. Decoding and encoding follow ypea's variables.py, so both sides give the
// same values.

import { MAX_AXES } from "./lang/parse.ts";
import { npSum } from "./numpy.ts";

export type VariableSpec =
  | { name: string; type: "real" | "integer"; shape: number[]; lb: number | number[]; ub: number | number[]; unit?: string }
  | { name: string; type: "binary"; shape: number[]; unit?: string }
  | { name: string; type: "permutation"; n: number }
  | { name: string; type: "selection" | "binary_selection" | "partition" | "binary_partition"; n: number; k: number }
  | { name: string; type: "fixed_sum" | "fixed_row_sum" | "fixed_column_sum"; shape: number[]; target: number | number[]; unit?: string };

/** A decoded value. Arrays are flat in row-major order. A partition is a list of groups. */
export type Value = Float64Array | Int32Array | Int32Array[];

export interface Variable {
  spec: VariableSpec;
  /** How many codes the variable uses. */
  codeSize: number;
  /** Shape of the decoded value: [] for one number, [n], [rows, columns], or up to 8 axes for real, integer, binary and fixed_sum. A partition has [k] groups. */
  shape: number[];
  /** Decodes into a buffer the variable owns. The result is valid until the next call. */
  decode(codes: Float64Array, offset: number): Value;
  /** Writes codes that decode to `value`. For a fixed sum the value may come back one rounding step away. */
  encode?(value: Value, codes: Float64Array, offset: number): void;
}

/** Largest number of codes one variable may use. A shared project file is untrusted input. */
export const MAX_CODES = 100_000;
/** Largest number of decoded values of all the variables of a project together, as many as the data may hold. */
export const MAX_DECODED = 200_000;

/**
 * How many values a variable of a project file decodes to, read before the variable is checked, so that a project can
 * refuse a huge total before any buffer is made. A field that is not a whole number counts as 0 here, and makeVariable
 * refuses it. Past MAX_CODES the size counts as MAX_CODES + 1: makeVariable refuses such a variable by itself, with its
 * name, before it makes a buffer. Only a table of groups (k by n) is larger than its codes, so it counts in full.
 */
export function decodedSize(raw: any): number {
  const n = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0);
  if (raw?.type === "binary_partition") return n(raw.n) * n(raw.k);
  const size = raw?.type === "partition" ? n(raw.n) + n(raw.k) : Array.isArray(raw?.shape) ? raw.shape.reduce((s: number, axis: unknown) => s * n(axis), 1) : n(raw?.n);
  return Math.min(size, MAX_CODES + 1);
}

export const isFinite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** A whole number from `low` to `high`. */
export const isCount = (v: unknown, low: number, high = Infinity): v is number => Number.isInteger(v) && (v as number) >= low && (v as number) <= high;
const at = (value: number | number[], i: number) => (typeof value === "number" ? value : value[i]);

/** Checks a variable from a project file and builds its decoder. Throws a message for the user. */
export function makeVariable(raw: any): Variable {
  if (typeof raw?.name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(raw.name)) {
    throw new Error(`every variable needs a "name" made of letters, digits and underscores`);
  }
  const fail = (message: string): never => {
    throw new Error(`variable "${raw.name}": ${message}`);
  };
  /** The shape, with `low` to `high` axes. As ypea's Real, Integer, Binary and FixedSum, a shape may have any number of axes, up to MAX_AXES here. */
  const shape = (low: number, high: number): number[] => {
    const ok = Array.isArray(raw.shape) && raw.shape.length >= low && raw.shape.length <= high && raw.shape.every((n: unknown) => isCount(n, 1, MAX_CODES));
    const words = ["[]", "[n]", "[rows, columns]"].slice(low, high + 1);
    if (!ok) fail(`"shape" must be ${high > 2 ? `a list of ${low} to ${high} whole numbers, each at least 1` : words.join(" or ")}`);
    // step by step, so that a huge shape is refused before anything is made for it
    let size = 1;
    for (const n of raw.shape) if ((size *= n) > MAX_CODES) fail(`it is too large (the limit is ${MAX_CODES} values)`);
    return raw.shape;
  };
  const values = (key: string, size: number, integer = false) => {
    const v = raw[key];
    const good = (x: unknown) => isFinite(x) && (!integer || Number.isInteger(x));
    if (!(good(v) || (Array.isArray(v) && v.length === size && v.every(good)))) {
      fail(`"${key}" must be ${integer ? "a whole number" : "a number"} or a list of ${size}`);
    }
  };
  const count = (key: string, low: number) => {
    if (!isCount(raw[key], low, MAX_CODES)) fail(`"${key}" must be a whole number, at least ${low}`);
    return raw[key] as number;
  };
  const sized = (variable: Variable): Variable => {
    if (variable.codeSize > MAX_CODES) fail(`it is too large (${variable.codeSize} values, the limit is ${MAX_CODES})`);
    return variable;
  };

  switch (raw.type) {
    case "real":
    case "integer":
    case "binary": {
      const s = shape(0, MAX_AXES), size = s.reduce((a, b) => a * b, 1);
      const integer = raw.type !== "real";
      const lb = raw.type === "binary" ? 0 : raw.lb, ub = raw.type === "binary" ? 1 : raw.ub;
      if (raw.type !== "binary") {
        values("lb", size, integer);
        values("ub", size, integer);
        for (let i = 0; i < size; i++) {
          if (at(ub, i) < at(lb, i)) fail("upper bound is below lower bound");
          // ypea holds whole numbers as int64. Here they are float64, exact while the span ub - lb + 1 is below 2^53.
          if (integer && !(Number.isSafeInteger(at(lb, i)) && Number.isSafeInteger(at(ub, i)) && Number.isSafeInteger(at(ub, i) - at(lb, i) + 1))) {
            fail(`whole number bounds must be at most ${Number.MAX_SAFE_INTEGER} (2^53 - 1) in size, and less than that apart`);
          }
        }
      }
      // whole numbers in float64, so that bounds beyond the 32-bit range decode exactly, as with ypea's int64
      const out = raw.type === "binary" ? new Int32Array(size) : new Float64Array(size);
      return sized({
        spec: raw, codeSize: size, shape: s,
        decode(codes, offset) {
          for (let i = 0; i < size; i++) {
            const c = codes[offset + i], low = at(lb, i), high = at(ub, i);
            // the cap keeps code 1.0 at the upper bound
            out[i] = integer ? low + Math.min(Math.floor((high - low + 1) * c), high - low) : low + (high - low) * c;
          }
          return out;
        },
        encode(value, codes, offset) {
          const v = value as ArrayLike<number>;
          for (let i = 0; i < size; i++) {
            const low = at(lb, i), high = at(ub, i);
            if (integer) codes[offset + i] = (v[i] - low + 0.5) / (high - low + 1);
            else {
              const c = (v[i] - low) / (high > low ? high - low : 1);
              codes[offset + i] = c < 0 ? 0 : c > 1 ? 1 : c;
            }
          }
        },
      });
    }

    case "permutation":
    case "selection":
    case "binary_selection": {
      const n = count("n", 1), k = raw.type === "permutation" ? n : count("k", 1);
      if (k > n) fail(`"k" must be at most "n"`);
      const order = new Int32Array(n), mask = new Int32Array(n), listed = new Uint8Array(n);
      return sized({
        spec: raw, codeSize: n, shape: [raw.type === "selection" ? k : n],
        decode(codes, offset) {
          argsort(codes, offset, order);
          if (raw.type !== "binary_selection") return order.subarray(0, k);
          mask.fill(0);
          for (let i = 0; i < k; i++) mask[order[i]] = 1;
          return mask;
        },
        encode(value, codes, offset) {
          // the listed items get the smallest codes, in their order, and the others follow in index order
          let items = value as Int32Array;
          if (raw.type === "binary_selection") {
            // the ones in index order, then the zeros, as a stable sort of the mask gives them
            items = Int32Array.from({ length: n }, (_, i) => i).sort((i, j) => (value as Int32Array)[j] - (value as Int32Array)[i] || i - j).subarray(0, k);
          }
          listed.fill(0);
          items.forEach((item, t) => {
            codes[offset + item] = (t + 0.5) / n;
            listed[item] = 1;
          });
          let next = items.length;
          for (let i = 0; i < n; i++) if (!listed[i]) codes[offset + i] = (next++ + 0.5) / n;
        },
      });
    }

    case "partition":
    case "binary_partition": {
      // n items and k - 1 separators are sorted together, and the separators cut the order into k groups
      const n = count("n", 1), k = count("k", 1);
      const order = new Int32Array(n + k - 1), matrix = new Int32Array(raw.type === "partition" ? 0 : k * n);
      return sized({
        spec: raw, codeSize: n + k - 1, shape: raw.type === "partition" ? [k] : [k, n],
        decode(codes, offset) {
          argsort(codes, offset, order);
          const groups: Int32Array[] = [];
          let start = 0;
          for (let i = 0; i <= order.length; i++) {
            if (i === order.length || order[i] >= n) {
              groups.push(order.subarray(start, i));
              start = i + 1;
            }
          }
          if (raw.type === "partition") return groups;
          matrix.fill(0);
          groups.forEach((group, j) => group.forEach((item) => (matrix[j * n + item] = 1)));
          return matrix;
        },
        encode(value, codes, offset) {
          // The items of group 0, a separator, the items of group 1, and so on get rising codes.
          // The table of 0 and 1 holds no order inside a group, so its items go in index order.
          let next = 0;
          const put = (key: number) => (codes[offset + key] = (next++ + 0.5) / order.length);
          for (let j = 0; j < k; j++) {
            if (j) put(n + j - 1);
            if (raw.type === "partition") for (const item of (value as Int32Array[])[j]) put(item);
            else for (let i = 0; i < n; i++) if ((value as Int32Array)[j * n + i]) put(i);
          }
        },
      });
    }

    case "fixed_sum":
    case "fixed_row_sum":
    case "fixed_column_sum": {
      const s = raw.type === "fixed_sum" ? shape(1, MAX_AXES) : shape(2, 2), size = s.reduce((a, b) => a * b, 1);
      const columns = s[s.length - 1];
      // each element belongs to one group whose sum is fixed: everything, its row, or its column
      const groupCount = raw.type === "fixed_sum" ? 1 : raw.type === "fixed_row_sum" ? s[0] : s[1];
      const groupOf = (i: number) => (raw.type === "fixed_sum" ? 0 : raw.type === "fixed_row_sum" ? Math.floor(i / columns) : i % columns);
      values("target", groupCount);
      const out = new Float64Array(size), sums = new Float64Array(groupCount);
      return sized({
        spec: raw, codeSize: size, shape: s,
        decode(codes, offset) {
          // as NumPy adds: in pairs over everything or over a row, in index order down a column
          if (raw.type === "fixed_column_sum") {
            sums.fill(0);
            for (let i = 0; i < size; i++) sums[i % columns] += codes[offset + i];
          } else {
            const width = size / groupCount;
            for (let g = 0; g < groupCount; g++) sums[g] = npSum(codes, offset + g * width, offset + (g + 1) * width);
          }
          for (let i = 0; i < size; i++) {
            const g = groupOf(i), target = at(raw.target, g);
            // all zero codes would give 0 / 0, so the target is shared equally instead
            out[i] = sums[g] > 0 ? (target * codes[offset + i]) / sums[g] : target / (size / groupCount);
          }
          return out;
        },
        encode(value, codes, offset) {
          // every element as a share of the largest of its group, which decodes to the same shares
          const v = value as Float64Array;
          sums.fill(0);
          for (let i = 0; i < size; i++) sums[groupOf(i)] = Math.max(sums[groupOf(i)], Math.abs(v[i]));
          for (let i = 0; i < size; i++) codes[offset + i] = Math.abs(v[i]) / (sums[groupOf(i)] > 0 ? sums[groupOf(i)] : 1);
        },
      });
    }

    default:
      return fail(`type "${raw.type}" is not known`);
  }
}

/** Stable sort order of `out.length` codes: ties keep their index order. */
export function argsort(codes: Float64Array, offset: number, out: Int32Array): void {
  for (let i = 0; i < out.length; i++) out[i] = i;
  out.sort((i, j) => codes[offset + i] - codes[offset + j] || i - j);
}

/** Flat values in row-major order as nested lists of `shape`, as NumPy's tolist gives them. */
export function nest(flat: number[], shape: number[]): unknown {
  if (shape.length === 0) return flat[0];
  if (shape.length === 1) return flat;
  const step = flat.length / shape[0];
  return Array.from({ length: shape[0] }, (_, r) => nest(flat.slice(r * step, (r + 1) * step), shape.slice(1)));
}

/** A decoded value as plain JSON, shaped like the variable: a number, a list, rows, or lists nested once for each axis. */
export function toPlain(variable: Variable, value: Value): unknown {
  if (Array.isArray(value)) return value.map((group) => Array.from(group));
  return nest(Array.from(value as ArrayLike<number>), variable.shape);
}

/**
 * The reverse of toPlain, for a solution that a person typed or a file supplied: checks that
 * the value is a valid value of the variable and returns it in the engine's form. Throws a
 * message for the user.
 */
export function fromPlain(variable: Variable, plain: unknown): Value {
  const spec = variable.spec;
  const fail = (message: string): never => {
    throw new Error(`"${spec.name}" ${message}`);
  };
  const whole = (v: unknown, low: number, high: number): v is number => Number.isInteger(v) && (v as number) >= low && (v as number) <= high;

  if (spec.type === "partition") {
    const ok = Array.isArray(plain) && plain.length === spec.k && plain.every((g) => Array.isArray(g) && g.every((i) => whole(i, 0, spec.n - 1)));
    if (!ok) fail(`must be ${spec.k} groups of positions from 0 to ${spec.n - 1}`);
    const groups = plain as number[][], all = groups.flat();
    if (all.length !== spec.n || new Set(all).size !== spec.n) fail(`must place every position from 0 to ${spec.n - 1} in exactly one group`);
    return groups.map((g) => Int32Array.from(g));
  }

  // every other type is a number, a list, rows of numbers, or lists nested once for each axis, with the variable's shape
  const [rows, columns] = variable.shape;
  const fits = (value: unknown, shape: number[]): boolean =>
    shape.length === 0 ? !Array.isArray(value) : Array.isArray(value) && value.length === shape[0] && value.every((inner) => fits(inner, shape.slice(1)));
  if (!fits(plain, variable.shape)) {
    fail(variable.shape.length === 0 ? "must be one number" : variable.shape.length === 1 ? `must be a list of ${rows} numbers`
      : variable.shape.length === 2 ? `must be ${rows} rows of ${columns} numbers` : `must be ${variable.shape.join(" by ")} numbers, as lists nested once for each axis`);
  }
  const flat = [plain].flat(Infinity) as unknown[];
  if (!flat.every((v) => typeof v === "number" && Number.isFinite(v))) fail("must hold numbers only");
  const v = flat as number[], size = v.length;
  const at = (bound: number | number[], i: number) => (typeof bound === "number" ? bound : bound[i]);
  const distinct = () => new Set(v).size === size;
  // sums typed by hand are rounded, so a fixed sum may be off by a little
  const near = (sum: number, target: number) => Math.abs(sum - target) <= 1e-9 * Math.max(1, Math.abs(target));

  switch (spec.type) {
    case "real":
    case "integer":
      v.forEach((x, i) => {
        if (x < at(spec.lb, i) || x > at(spec.ub, i)) fail(`must be from ${at(spec.lb, i)} to ${at(spec.ub, i)}, got ${x}`);
        if (spec.type === "integer" && !Number.isInteger(x)) fail(`must be a whole number, got ${x}`);
      });
      return Float64Array.from(v);
    case "binary":
      if (!v.every((x) => x === 0 || x === 1)) fail("must be 0 or 1");
      return Int32Array.from(v);
    case "permutation":
    case "selection":
      if (!v.every((x) => whole(x, 0, spec.n - 1)) || !distinct()) fail(`must be ${size} different positions from 0 to ${spec.n - 1}`);
      return Int32Array.from(v);
    case "binary_selection":
      if (!v.every((x) => x === 0 || x === 1) || v.reduce<number>((a, b) => a + b, 0) !== spec.k) fail(`must be 0 or 1, with exactly ${spec.k} ones`);
      return Int32Array.from(v);
    case "binary_partition":
      for (let j = 0; j < columns; j++) {
        let ones = 0;
        for (let r = 0; r < rows; r++) ones += v[r * columns + j] === 1 ? 1 : v[r * columns + j] === 0 ? 0 : NaN;
        if (ones !== 1) fail("must be 0 or 1, with exactly one 1 in every column");
      }
      return Int32Array.from(v);
    case "fixed_sum":
    case "fixed_row_sum":
    case "fixed_column_sum": {
      if (!v.every((x) => x >= 0)) fail("must not hold negative numbers");
      const groups = spec.type === "fixed_sum" ? 1 : spec.type === "fixed_row_sum" ? rows : columns;
      const sums = new Array<number>(groups).fill(0);
      const width = variable.shape[variable.shape.length - 1];
      v.forEach((x, i) => (sums[spec.type === "fixed_sum" ? 0 : spec.type === "fixed_row_sum" ? Math.floor(i / width) : i % width] += x));
      sums.forEach((s, g) => {
        if (!near(s, at(spec.target, g))) fail(`must add up to ${at(spec.target, g)}, got ${s}`);
      });
      return Float64Array.from(v);
    }
  }
  return fail("has a type that is not known");
}
