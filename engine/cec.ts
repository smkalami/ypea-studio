// The CEC 2017 and CEC 2022 suites of single objective benchmark functions, ported from ypea's
// benchmarks/_cec_common.py, cec2017.py and cec2022.py (themselves ports of the official C code,
// quirks included), with NumPy's order of operations: np.sum along a row adds in pairs (npSum),
// np.prod multiplies in order, and `**` follows npPow. The rotation (`y @ M.T`, BLAS in NumPy) is
// a plain loop here, and exp, cos, sin and pow can differ in the last digit, so values agree with
// ypea to the last digits, not bit for bit (engine/cec.test.ts measures and bounds it).
//
// A function reads the official data of its dimension, which is too large to keep in a project
// file. It is loaded once per thread by `loadCec`, from the files that web/scripts/make_cec_data.py
// writes, and a project names the function only (Objective.builtin in project.ts).

import { CEC_SUPPORTED } from "./cec_supported.ts";
import { npPow, npSum } from "./numpy.ts";

export type Suite = "cec2017" | "cec2022";
export const SUITES: Suite[] = ["cec2017", "cec2022"];

const INF = 1.0e99; // the C code uses this finite value, not infinity
const E = 2.718281828459045;
const PI = Math.PI;

type Vec = Float64Array;
type Basic = (z: Vec) => number;

// basic functions of the transformed point z

const bentCigar: Basic = (z) => {
  const t = new Float64Array(z.length - 1);
  for (let i = 1; i < z.length; i++) t[i - 1] = 1e6 * (z[i] * z[i]);
  return z[0] * z[0] + npSum(t);
};

const discus: Basic = (z) => {
  const t = new Float64Array(z.length - 1);
  for (let i = 1; i < z.length; i++) t[i - 1] = z[i] * z[i];
  return 1e6 * (z[0] * z[0]) + npSum(t);
};

const ellips: Basic = (z) => {
  const k = z.length, t = new Float64Array(k);
  for (let i = 0; i < k; i++) t[i] = Math.pow(10.0, (6.0 * i) / (k - 1)) * (z[i] * z[i]);
  return npSum(t);
};

const sumDiffPow: Basic = (z) => npSum(z.map((v, i) => Math.pow(Math.abs(v), i + 1)));

const zakharov: Basic = (z) => {
  const s1 = npSum(z.map((v) => v * v));
  const s2 = npSum(z.map((v, i) => 0.5 * (i + 1) * v));
  return s1 + s2 * s2 + npPow(s2, 4);
};

function levy(z: Vec, c: number): number {
  const k = z.length, w = z.map((v) => 1.0 + (v - c) / 4.0);
  const a = Math.sin(PI * w[0]);
  const last = w[k - 1] - 1, b = Math.sin(2 * PI * w[k - 1]);
  const term3 = last * last * (1 + b * b);
  const t = new Float64Array(k - 1);
  for (let i = 0; i < k - 1; i++) {
    const s = Math.sin(PI * w[i] + 1), v = w[i] - 1;
    t[i] = v * v * (1 + 10 * (s * s));
  }
  return a * a + npSum(t) + term3;
}

const rosenbrock: Basic = (z) => {
  const k = z.length, y = z.map((v) => v + 1.0), t = new Float64Array(k - 1);
  for (let i = 0; i < k - 1; i++) {
    const a = y[i] * y[i] - y[i + 1], b = y[i] - 1.0;
    t[i] = 100.0 * (a * a) + b * b;
  }
  return npSum(t);
};

const schafferF7: Basic = (y) => {
  const k = y.length, t = new Float64Array(k - 1);
  for (let i = 0; i < k - 1; i++) {
    const s = Math.sqrt(y[i] * y[i] + y[i + 1] * y[i + 1]);
    const u = Math.sin(50.0 * Math.pow(s, 0.2)), r = Math.sqrt(s);
    t[i] = r + r * u * u;
  }
  const f = npSum(t);
  return (f * f) / (k - 1) / (k - 1);
};

const ackley: Basic = (z) => {
  const k = z.length;
  const s1 = -0.2 * Math.sqrt(npSum(z.map((v) => v * v)) / k);
  const s2 = npSum(z.map((v) => Math.cos(2.0 * PI * v))) / k;
  return E - 20.0 * Math.exp(s1) - Math.exp(s2) + 20.0;
};

const WA = Float64Array.from({ length: 21 }, (_, j) => 0.5 ** j);
const WB = Float64Array.from({ length: 21 }, (_, j) => 3.0 ** j);
const W_OFFSET = npSum(WA.map((a, j) => a * Math.cos(2.0 * PI * WB[j] * 0.5)));

const weierstrass: Basic = (z) => {
  const k = z.length, s = new Float64Array(k), t = new Float64Array(21);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < 21; j++) t[j] = WA[j] * Math.cos(2.0 * PI * WB[j] * (z[i] + 0.5));
    s[i] = npSum(t);
  }
  return npSum(s) - k * W_OFFSET;
};

const griewank: Basic = (z) => {
  let p = 1;
  for (let i = 0; i < z.length; i++) {
    const c = Math.cos(z[i] / Math.sqrt(1.0 + i));
    p = i === 0 ? c : p * c;
  }
  return 1.0 + npSum(z.map((v) => v * v)) / 4000.0 - p;
};

const rastrigin: Basic = (z) => npSum(z.map((v) => v * v - 10.0 * Math.cos(2.0 * PI * v) + 10.0));

const schwefel: Basic = (z) => {
  const k = z.length;
  const f = z.map((v0) => {
    const v = v0 + 4.209687462275036e2, m = Math.abs(v) % 500;
    if (v > 500) {
      const q = (v - 500.0) / 100;
      return -(500.0 - m) * Math.sin(Math.sqrt(500.0 - m)) + (q * q) / k;
    }
    if (v < -500) {
      const q = (v + 500.0) / 100;
      return -(-500.0 + m) * Math.sin(Math.sqrt(500.0 - m)) + (q * q) / k;
    }
    return -v * Math.sin(Math.sqrt(Math.abs(v)));
  });
  return npSum(f) + 4.189828872724338e2 * k;
};

const KP = Float64Array.from({ length: 32 }, (_, j) => 2.0 ** (j + 1));

const katsuura: Basic = (z) => {
  const k = z.length, power = 10.0 / Math.pow(k, 1.2), t = new Float64Array(32);
  let f = 1;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < 32; j++) {
      const v = KP[j] * z[i];
      t[j] = Math.abs(v - Math.floor(v + 0.5)) / KP[j];
    }
    const term = npPow(1.0 + (i + 1) * npSum(t), power);
    f = i === 0 ? term : f * term;
  }
  const c = 10.0 / k / k;
  return f * c - c;
};

const grieRosen: Basic = (z) => {
  const k = z.length, y = z.map((v) => v + 1.0);
  return npSum(y.map((v, i) => {
    const a = v * v - y[(i + 1) % k], b = v - 1.0;
    const t = 100.0 * (a * a) + b * b;
    return (t * t) / 4000.0 - Math.cos(t) + 1.0;
  }));
};

const escaffer6: Basic = (z) => {
  const k = z.length;
  return npSum(z.map((v, i) => {
    const t = v * v + z[(i + 1) % k] * z[(i + 1) % k], s = Math.sin(Math.sqrt(t)), q = 1.0 + 0.001 * t;
    return 0.5 + (s * s - 0.5) / (q * q);
  }));
};

const happycat: Basic = (z) => {
  const k = z.length, y = z.map((v) => v - 1.0);
  const r2 = npSum(y.map((v) => v * v)), s = npSum(y);
  return npPow(Math.abs(r2 - k), 0.25) + (0.5 * r2 + s) / k + 0.5;
};

const hgbat: Basic = (z) => {
  const k = z.length, y = z.map((v) => v - 1.0);
  const r2 = npSum(y.map((v) => v * v)), s = npSum(y);
  return Math.sqrt(Math.abs(r2 * r2 - s * s)) + (0.5 * r2 + s) / k + 0.5;
};

/** name: the function of z, and the shrink rate applied before the rotation (_cec_common.BASIC). */
const BASIC: Record<string, [Basic, number]> = {
  bent_cigar: [bentCigar, 1.0],
  discus: [discus, 1.0],
  ellips: [ellips, 1.0],
  sum_diff_pow: [sumDiffPow, 1.0],
  zakharov: [zakharov, 1.0],
  levy17: [(z) => levy(z, 1.0), 1.0],
  levy22: [(z) => levy(z, 0.0), 1.0],
  rosenbrock: [rosenbrock, 2.048 / 100.0],
  ackley: [ackley, 1.0],
  weierstrass: [weierstrass, 0.5 / 100.0],
  griewank: [griewank, 600.0 / 100.0],
  rastrigin: [rastrigin, 5.12 / 100.0],
  // the C pre-loop of step_rastrigin_func edits a buffer that sr_func then overwrites, so it is plain Rastrigin
  step_rastrigin: [rastrigin, 5.12 / 100.0],
  schwefel: [schwefel, 1000.0 / 100.0],
  katsuura: [katsuura, 5.0 / 100.0],
  grie_rosen: [grieRosen, 5.0 / 100.0],
  escaffer6: [escaffer6, 1.0],
  happycat: [happycat, 5.0 / 100.0],
  hgbat: [hgbat, 5.0 / 100.0],
};

/** z = M y, one row of M after the other (NumPy's y @ M.T goes through BLAS). M is d by d, row major, from `at`. */
function rotate(y: Vec, M: Vec, at: number): Vec {
  const d = y.length, z = new Float64Array(d);
  for (let i = 0; i < d; i++) {
    let s = 0;
    for (let j = 0; j < d; j++) s += y[j] * M[at + i * d + j];
    z[i] = s;
  }
  return z;
}

/** Shift, shrink and rotate (sr_func): [z, y], y being the value before the rotation. */
function sr(x: Vec, o: Vec, M: Vec, at: number, rate: number, s: boolean, r: boolean): [Vec, Vec] {
  const y = s ? x.map((v, i) => (v - o[i]) * rate) : x.map((v) => v * rate);
  return [r ? rotate(y, M, at) : y, y];
}

/** Lunacek bi-Rastrigin. The sign flip reads the first k values of the shift, also inside a hybrid function. */
function biRastrigin(x: Vec, o: Vec, M: Vec, at: number, s: boolean, r: boolean): number {
  const k = x.length, mu0 = 2.5, d = 1.0;
  const sc = 1.0 - 1.0 / (2.0 * Math.pow(k + 20.0, 0.5) - 8.2);
  const mu1 = -Math.pow((mu0 * mu0 - d) / sc, 0.5);
  const z = x.map((v, i) => {
    const y = (s ? v - o[i] : v) * (10.0 / 100.0);
    return o[i] < 0.0 ? -(2 * y) : 2 * y;
  });
  const t = z.map((v) => v + mu0);
  const tmp1 = npSum(t.map((v) => (v - mu0) * (v - mu0)));
  const tmp2 = npSum(t.map((v) => (v - mu1) * (v - mu1))) * sc + d * k;
  const c = npSum((r ? rotate(z, M, at) : z).map((v) => Math.cos(2.0 * PI * v)));
  return Math.min(tmp1, tmp2) + 10.0 * (k - c);
}

/** One basic function of x, as _cec_common.basic. The rotation is the d by d matrix of M from `at`. */
export function basic(name: string, x: Vec, o: Vec, M: Vec, at: number, s: boolean, r: boolean): number {
  if (name === "bi_rastrigin") return biRastrigin(x, o, M, at, s, r);
  // the C code reads the buffer y (shifted, not rotated) instead of z, so the rotation has no effect
  if (name === "schaffer_f7") return schafferF7(sr(x, o, M, at, 1.0, s, r)[1]);
  const [f, rate] = BASIC[name];
  return f(sr(x, o, M, at, rate, s, r)[0]);
}

type Spec =
  | { kind: "basic"; name: string }
  | { kind: "hybrid"; gp: number[]; names: string[] }
  | { kind: "composition"; delta: number[]; bias: number[]; parts: { spec: Spec; mult?: number; div?: number; rotate: boolean }[] };

function hybridSizes(gp: number[], nx: number): number[] {
  const sizes = gp.slice(0, -1).map((g) => Math.ceil(g * nx)); // the float product, as in C
  return [...sizes, nx - sizes.reduce((a, b) => a + b, 0)];
}

function hybrid(spec: Extract<Spec, { kind: "hybrid" }>, x: Vec, o: Vec, M: Vec, at: number, S: Vec, sAt: number, r: boolean): number {
  const nx = x.length, z = sr(x, o, M, at, 1.0, true, r)[0];
  const y = Float64Array.from({ length: nx }, (_, i) => z[S[sAt + i] - 1]); // the shuffle data is 1 based
  let f = 0.0, g = 0;
  hybridSizes(spec.gp, nx).forEach((k, n) => {
    const name = spec.names[n];
    // C reads the first k values of the whole shuffled vector for Schaffer F7, not its own segment
    const fit = name === "schaffer_f7" ? schafferF7(y.subarray(0, k)) : basic(name, y.slice(g, g + k), o, M, at, false, false);
    f = f + fit;
    g += k;
  });
  return f;
}

/** The composition weights and value, as cf_cal. `shifts` holds one row of d values per component. */
function cfCal(x: Vec, shifts: Vec, delta: number[], bias: number[], fit: number[]): number {
  const nx = x.length, c = delta.length;
  const fits = fit.map((f, i) => f + bias[i]);
  const w = new Float64Array(c), diff = new Float64Array(nx);
  for (let i = 0; i < c; i++) {
    for (let j = 0; j < nx; j++) {
      const t = x[j] - shifts[i * nx + j];
      diff[j] = t * t;
    }
    const s = npSum(diff);
    w[i] = s !== 0 ? Math.sqrt(1.0 / s) * Math.exp(-s / 2.0 / nx / (delta[i] * delta[i])) : INF;
  }
  let wSum = npSum(w);
  if (Math.max(...w) === 0) {
    w.fill(1.0);
    wSum = c;
  }
  return npSum(w.map((v, i) => (v / wSum) * fits[i]));
}

/** The official data of one function at one dimension, as ypea slices it. */
export interface CecData {
  /** The shift, one row of d values per component. */
  shift: Vec;
  /** The rotation, one d by d matrix per component, row major. */
  M: Vec;
  /** The shuffle, one row of d values per component, 1 based, for the functions that use it. */
  S?: Vec;
  /** Where the optimum is, as ypea's info["x_opt"]. */
  xOpt: Vec;
}

function evaluate(spec: Spec, x: Vec, data: CecData, c: number, r: boolean): number {
  const d = x.length, o = data.shift.subarray(c * d, (c + 1) * d);
  if (spec.kind === "basic") return basic(spec.name, x, o, data.M, c * d * d, true, r);
  if (spec.kind === "hybrid") return hybrid(spec, x, o, data.M, c * d * d, data.S!, c * d, r);
  const fits = spec.parts.map((p, i) => {
    const fit = evaluate(p.spec, x, data, i, p.rotate);
    return p.mult === undefined ? fit : (p.mult * fit) / p.div!;
  });
  return cfCal(x, data.shift, spec.delta, spec.bias, fits);
}

// the suite tables of ypea's cec2017.py and cec2022.py
const b = (name: string): Spec => ({ kind: "basic", name });
const h = (gp: number[], ...names: string[]): Spec => ({ kind: "hybrid", gp, names });
type Part = Extract<Spec, { kind: "composition" }>["parts"][number];
const part = (spec: Spec, mult?: number, div?: number, rotate = true): Part => ({ spec, mult, div, rotate });
const plain = (name: string) => part(b(name));

const HF05 = h([0.2, 0.2, 0.3, 0.3], "bent_cigar", "hgbat", "rastrigin", "rosenbrock");
const HF06 = h([0.2, 0.2, 0.3, 0.3], "escaffer6", "hgbat", "rosenbrock", "schwefel");
const HF07 = h([0.1, 0.2, 0.2, 0.2, 0.3], "katsuura", "ackley", "grie_rosen", "schwefel", "rastrigin");
const HF08 = h([0.2, 0.2, 0.2, 0.2, 0.2], "ellips", "ackley", "rastrigin", "hgbat", "discus");
const HF09 = h([0.2, 0.2, 0.2, 0.2, 0.2], "bent_cigar", "rastrigin", "grie_rosen", "weierstrass", "escaffer6");
const ELL = part(b("ellips"), 10000, 1e10), ACK = part(b("ackley"), 1000, 100), GRI = part(b("griewank"), 1000, 100);
const HAP = part(b("happycat"), 1000, 1e3), DIS = part(b("discus"), 10000, 1e10), ESC = part(b("escaffer6"), 10000, 2e7);
const RAS3 = part(b("rastrigin"), 10000, 1e3);
const c17 = (delta: number[], ...parts: Part[]): Spec => ({ kind: "composition", delta, bias: delta.map((_, i) => 100.0 * i), parts });

const TABLES: Record<Suite, Record<number, Spec>> = {
  cec2017: {
    1: b("bent_cigar"), 2: b("sum_diff_pow"), 3: b("zakharov"), 4: b("rosenbrock"), 5: b("rastrigin"),
    6: b("schaffer_f7"), 7: b("bi_rastrigin"), 8: b("step_rastrigin"), 9: b("levy17"), 10: b("schwefel"),
    11: h([0.2, 0.4, 0.4], "zakharov", "rosenbrock", "rastrigin"),
    12: h([0.3, 0.3, 0.4], "ellips", "schwefel", "bent_cigar"),
    13: h([0.3, 0.3, 0.4], "bent_cigar", "rosenbrock", "bi_rastrigin"),
    14: h([0.2, 0.2, 0.2, 0.4], "ellips", "ackley", "schaffer_f7", "rastrigin"),
    15: HF05, 16: HF06, 17: HF07, 18: HF08, 19: HF09,
    20: h([0.1, 0.1, 0.2, 0.2, 0.2, 0.2], "hgbat", "katsuura", "ackley", "rastrigin", "schwefel", "schaffer_f7"),
    21: c17([10, 20, 30], plain("rosenbrock"), ELL, plain("rastrigin")),
    22: c17([10, 20, 30], plain("rastrigin"), GRI, plain("schwefel")),
    23: c17([10, 20, 30, 40], plain("rosenbrock"), ACK, plain("schwefel"), plain("rastrigin")),
    24: c17([10, 20, 30, 40], ACK, ELL, GRI, plain("rastrigin")),
    25: c17([10, 20, 30, 40, 50], RAS3, HAP, ACK, DIS, plain("rosenbrock")),
    26: c17([10, 20, 20, 30, 40], ESC, plain("schwefel"), GRI, plain("rosenbrock"), RAS3),
    27: c17([10, 20, 30, 40, 50, 60], part(b("hgbat"), 10000, 1000), RAS3, part(b("schwefel"), 10000, 4e3), part(b("bent_cigar"), 10000, 1e30), ELL, ESC),
    28: c17([10, 20, 30, 40, 50, 60], ACK, GRI, DIS, plain("rosenbrock"), HAP, ESC),
    29: c17([10, 30, 50], part(HF05), part(HF06), part(HF07)),
    30: c17([10, 30, 50], part(HF05), part(HF08), part(HF09)),
  },
  cec2022: {
    1: b("zakharov"), 2: b("rosenbrock"), 3: b("schaffer_f7"), 4: b("step_rastrigin"), 5: b("levy22"),
    6: h([0.4, 0.4, 0.2], "bent_cigar", "hgbat", "rastrigin"),
    7: h([0.1, 0.2, 0.2, 0.2, 0.1, 0.2], "hgbat", "katsuura", "ackley", "rastrigin", "schwefel", "schaffer_f7"),
    8: h([0.3, 0.2, 0.2, 0.1, 0.2], "katsuura", "happycat", "grie_rosen", "schwefel", "ackley"),
    9: { kind: "composition", delta: [10, 20, 30, 40, 50], bias: [0, 200, 300, 100, 400], parts: [
      part(b("rosenbrock"), 10000, 1e4), ELL, part(b("bent_cigar"), 10000, 1e30), DIS, part(b("ellips"), 10000, 1e10, false)] },
    10: { kind: "composition", delta: [20, 10, 10], bias: [0, 200, 100], parts: [part(b("schwefel"), undefined, undefined, false), plain("rastrigin"), plain("hgbat")] },
    11: { kind: "composition", delta: [20, 20, 30, 30, 20], bias: [0, 200, 300, 400, 200], parts: [ESC, plain("schwefel"), GRI, plain("rosenbrock"), RAS3] },
    12: { kind: "composition", delta: [10, 20, 30, 40, 50, 60], bias: [0, 300, 500, 100, 400, 200], parts: [
      part(b("hgbat"), 10000, 1000), RAS3, part(b("schwefel"), 10000, 4e3), part(b("bent_cigar"), 10000, 1e30), ELL, ESC] },
  },
};

const CEC2022_BIAS = [0, 300, 400, 600, 800, 900, 1800, 2000, 2200, 2300, 2400, 2600, 2700];

/** The optimal value of a function, as ypea gives it: 100 f for CEC 2017, the table of the report for CEC 2022. */
export const cecOptimum = (suite: Suite, f: number): number => (suite === "cec2017" ? 100.0 * f : CEC2022_BIAS[f]);

/** The function numbers of a suite. */
export const cecFunctions = (suite: Suite): number[] => Object.keys(TABLES[suite]).map(Number);

/** The dimensions at which ypea defines function f and ships its data, from cec_supported.ts. */
export const cecDimensions = (suite: Suite, f: number): number[] => (Object.hasOwn(CEC_SUPPORTED[suite], f) ? CEC_SUPPORTED[suite][f] : []);

export const isSuite = (v: unknown): v is Suite => v === "cec2017" || v === "cec2022";

/** The file of the data of one function at one dimension, relative to web/src/cec/. */
export const cecFile = (suite: Suite, f: number, d: number): string => `${suite}/f${f}_d${d}.bin`;

const uses = (spec: Spec): boolean => spec.kind === "hybrid" || (spec.kind === "composition" && spec.parts.some((p) => p.spec.kind === "hybrid"));
const components = (spec: Spec) => (spec.kind === "composition" ? spec.parts.length : 1);

/** Reads a data file: little-endian float64 numbers, shift, rotation, shuffle and the optimum's location. */
export function parseCecData(suite: Suite, f: number, d: number, buffer: ArrayBuffer): CecData {
  const spec = TABLES[suite][f], c = components(spec), shuffle = uses(spec);
  const sizes = [c * d, c * d * d, shuffle ? c * d : 0, d];
  const total = sizes.reduce((a, v) => a + v, 0);
  if (buffer.byteLength !== total * 8) throw new Error(`The data file of ${cecName(suite, f)} with ${d} variables has the wrong size.`);
  const view = new DataView(buffer), all = Float64Array.from({ length: total }, (_, i) => view.getFloat64(i * 8, true));
  let at = 0;
  const take = (n: number) => all.subarray(at, (at += n));
  const [shift, M, S, xOpt] = sizes.map(take);
  return { shift, M, ...(shuffle ? { S } : {}), xOpt };
}

/** "CEC 2017 F5". */
export const cecName = (suite: Suite, f: number) => `CEC ${suite.slice(3)} F${f}`;

const loaded = new Map<string, CecData>();

/** The data of a function, once it is loaded. */
export const cecData = (suite: Suite, f: number, d: number): CecData | undefined => loaded.get(cecFile(suite, f, d));

/**
 * The function as one number of a point of d values. It finds its data on its first call, so a
 * project builds without the data and needs it only when it is evaluated.
 */
export function cecFunction(suite: Suite, f: number, d: number): (x: ArrayLike<number>) => number {
  const spec = TABLES[suite][f], bias = cecOptimum(suite, f);
  let data: CecData | undefined;
  return (x) => {
    data ??= cecData(suite, f, d);
    if (!data) throw new Error(`The data of ${cecName(suite, f)} with ${d} variables is not loaded.`);
    return evaluate(spec, Float64Array.from(x), data, 0, true) + bias;
  };
}

/** The suite, the function and the dimension of a project's built-in objective, read without checking the project. */
export function cecOf(project: unknown): { suite: Suite; f: number; d: number } | undefined {
  const p = project as { objective?: { builtin?: { suite?: unknown; function?: unknown } }; variables?: { shape?: unknown }[] } | null;
  const builtin = p?.objective?.builtin, shape = p?.variables?.[0]?.shape;
  if (!builtin || !isSuite(builtin.suite) || !Array.isArray(shape)) return undefined;
  const f = builtin.function, d = shape[0];
  return typeof f === "number" && cecDimensions(builtin.suite, f).includes(d) ? { suite: builtin.suite, f, d } : undefined;
}

/**
 * Loads the data that a project's built-in objective needs, once per thread. `read` gives the
 * bytes of a file of web/src/cec/: a fetch in the browser, a file read in Node.
 */
export async function loadCec(project: unknown, read: (file: string) => Promise<ArrayBuffer> | ArrayBuffer): Promise<CecData | undefined> {
  const found = cecOf(project);
  if (!found) return undefined;
  const { suite, f, d } = found, file = cecFile(suite, f, d);
  if (!loaded.has(file)) loaded.set(file, parseCecData(suite, f, d, await read(file)));
  return loaded.get(file);
}

/** The names of the basic functions, as the technical reports name them. */
const NAMES: Record<string, string> = {
  bent_cigar: "Bent Cigar", discus: "Discus", ellips: "High Conditioned Elliptic", sum_diff_pow: "Sum of Different Powers", zakharov: "Zakharov",
  levy17: "Levy", levy22: "Levy", rosenbrock: "Rosenbrock", ackley: "Ackley", weierstrass: "Weierstrass", griewank: "Griewank",
  rastrigin: "Rastrigin", step_rastrigin: "Non-Continuous Rastrigin", schwefel: "Schwefel", katsuura: "Katsuura",
  grie_rosen: "Expanded Griewank plus Rosenbrock", escaffer6: "Expanded Schaffer F6", happycat: "HappyCat", hgbat: "HGBat",
  bi_rastrigin: "Lunacek Bi-Rastrigin", schaffer_f7: "Schaffer F7",
};

/** How a function is made: one basic function, a hybrid (parts with their shares of the variables), or a composition of several. */
export type CecStructure =
  | { kind: "basic"; name: string }
  | { kind: "hybrid"; number: number; parts: string[]; shares: number[] }
  | { kind: "composition"; number: number; parts: string[] };

const numbered = (suite: Suite, f: number) => cecFunctions(suite).filter((g) => g <= f && TABLES[suite][g].kind === TABLES[suite][f].kind).length;

export function cecStructure(suite: Suite, f: number): CecStructure {
  const spec = TABLES[suite][f];
  const nameOf = (s: Spec): string => {
    if (s.kind === "basic") return NAMES[s.name];
    // a hybrid inside a composition is one of the suite's own hybrid functions
    const same = cecFunctions(suite).find((g) => TABLES[suite][g] === s);
    return same === undefined ? "Hybrid Function" : `Hybrid Function ${numbered(suite, same)}`;
  };
  if (spec.kind === "basic") return { kind: "basic", name: NAMES[spec.name] };
  if (spec.kind === "hybrid") return { kind: "hybrid", number: numbered(suite, f), parts: spec.names.map((n) => NAMES[n]), shares: spec.gp };
  return { kind: "composition", number: numbered(suite, f), parts: spec.parts.map((p) => nameOf(p.spec)) };
}

/** The name of a function: its basic function, or "Hybrid Function 3", "Composition Function 2". */
export function cecTitle(suite: Suite, f: number): string {
  const s = cecStructure(suite, f);
  return s.kind === "basic" ? s.name : `${s.kind === "hybrid" ? "Hybrid" : "Composition"} Function ${s.number}`;
}
