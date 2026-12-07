// The gallery of benchmark functions (owner decisions 44 and F57, F58).
//
// Single objective: every classic function of the pinned ypea (ypea.benchmarks.classic,
// REGISTRY), with ypea's bounds, optimum and definition, written in Studio's language
// (spec/language.md). The id is ypea's name. Each one is a problem of n decimal numbers in a box
// with a known minimum for every n. benchmarks.spec.ts runs each objective with the engine at
// its stated optimum and, where the pinned Python is installed, against ypea itself. ypea's
// quartic_noisy is left out: it draws a random number in the objective, which Studio's
// language cannot do.
//
// Multiple objectives: ypea's ZDT, DTLZ and WFG functions, shown with their true Pareto front
// (fronts.json, written by web/scripts/make_benchmark_data.py), each of which opens as a project.
//
// CEC 2017 and CEC 2022: every function of ypea's two suites, computed by the engine (engine/cec.ts) with the
// official data, which is fetched when a function is opened (cec-data.ts). No browser code.

import { cecOptimum, cecStructure, cecTitle, type Suite } from "../../engine/cec.ts";
import { buildProblem, FORMAT, FORMAT_VERSION, type Project } from "../../engine/project.ts";
import MICHALEWICZ_X from "./michalewicz.json" with { type: "json" };
import { suggest } from "./suggest.ts";

export type Tag = "unimodal" | "multimodal" | "separable" | "non-separable" | "ill-conditioned";
export const TAGS: Tag[] = ["unimodal", "multimodal", "separable", "non-separable", "ill-conditioned"];

export interface Benchmark {
  /** ypea's name, as in `ypea.benchmarks.problem(name, dim)`. */
  id: string;
  name: string;
  /** The formula in the TeX subset of tex.ts. It says what `source` and `functions` compute. A `\quad` breaks the
   * line: a line that starts with +, − or · goes on with the line above, and one that does not start with f defines a helper. */
  formula: string;
  tags: Tag[];
  lb: number;
  ub: number;
  /** Helper functions, for objectives that are clearer in a few lines. */
  functions?: string;
  /** The objective: one expression of the vector `x`. */
  source: string;
  /** Where the minimum is, in words. */
  where: string;
  /** The minimum value and the point where it is, for n variables. */
  optimum: (n: number) => { value: number; x: number[] };
  /** The largest number of variables, when it is below MAX_DIMENSION. */
  maxDimension?: number;
  /** The picture shows the logarithm of the value, because its range is huge. */
  log?: boolean;
  /** False where ypea refuses a shift and a rotation, because the optimum holds only inside the box (Michalewicz). */
  transformable?: false;
}

export const DIMENSION = 10;
export const MIN_DIMENSION = 2;
export const MAX_DIMENSION = 100;

const all = (value: number) => (n: number) => Array<number>(n).fill(value);
const at = (x: number, value = 0) => (n: number) => ({ value, x: all(x)(n) });
const zero = at(0);

// ypea's constants: SCHWEFEL_X and STYBLINSKI_TANG_X in ypea/benchmarks/classic.py
const SCHWEFEL_X = 420.9687463599821;
const STYBLINSKI_X = -2.903534027771177;
const STYBLINSKI_F = 0.5 * (STYBLINSKI_X ** 4 - 16 * STYBLINSKI_X ** 2 + 5 * STYBLINSKI_X);
const michalewicz = (x: number[]) => -x.reduce((total, v, k) => total + Math.sin(v) * Math.sin(((k + 1) * v * v) / Math.PI) ** 20, 0);

export const BENCHMARKS: Benchmark[] = [
  {
    id: "sphere", name: "Sphere", formula: "f(x) = \\sum_{i=1}^{n} x_i^2", tags: ["unimodal", "separable"], lb: -100, ub: 100,
    source: "sum(x * x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "ellipsoid", name: "High Conditioned Elliptic", formula: "f(x) = \\sum_{i=1}^{n} 10^{6(i-1)/(n-1)} x_i^2",
    tags: ["unimodal", "separable", "ill-conditioned"], lb: -100, ub: 100, log: true,
    source: "sum(10.0 ** (6 * ops.arange(len(x)) / (len(x) - 1)) * x * x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "sum_squares", name: "Sum of Squares", formula: "f(x) = \\sum_{i=1}^{n} i x_i^2", tags: ["unimodal", "separable"], lb: -10, ub: 10,
    source: "sum((ops.arange(len(x)) + 1) * x * x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "schwefel_1_2", name: "Schwefel 1.2", formula: "f(x) = \\sum_{i=1}^{n} (\\sum_{j=1}^{i} x_j)^2", tags: ["unimodal", "non-separable"], lb: -100, ub: 100,
    functions: "def schwefel_1_2(x):\n    c = ops.cumsum(x)\n    return sum(c * c)\n",
    source: "schwefel_1_2(x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "schwefel_2_21", name: "Schwefel 2.21", formula: "f(x) = \\max_i |x_i|", tags: ["unimodal", "non-separable"], lb: -100, ub: 100,
    source: "max(abs(x))", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "schwefel_2_22", name: "Schwefel 2.22", formula: "f(x) = \\sum_{i=1}^{n} |x_i| + \\prod_{i=1}^{n} |x_i|", tags: ["unimodal", "non-separable"], lb: -10, ub: 10,
    source: "sum(abs(x)) + ops.prod(abs(x))", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "schwefel_2_26", name: "Schwefel 2.26", formula: "f(x) = \\sum_{i=1}^{n} (c - x_i \\sin \\sqrt{|x_i|}), \\quad c = 418.9829",
    tags: ["multimodal", "separable"], lb: -500, ub: 500,
    // ypea's c is SCHWEFEL_X sin(sqrt(SCHWEFEL_X)). Outside the box, which a shift or a rotation reaches, ypea reflects
    // the point back and adds a penalty, as the modified Schwefel function of CEC 2017 does.
    functions:
      `def schwefel_2_26(x):\n    c = ${SCHWEFEL_X} * ops.sin(ops.sqrt(${SCHWEFEL_X}))\n    a = abs(x)\n    out = a > 500\n` +
      "    y = ops.where(out, ops.sign(x) * (500 - a % 500), x)\n" +
      "    g = y * ops.sin(ops.sqrt(abs(y))) - ops.where(out, (a - 500) * (a - 500) / (10000 * len(x)), 0.0)\n    return sum(c - g)\n",
    source: "schwefel_2_26(x)", where: `x = (${SCHWEFEL_X}, ...)`, optimum: at(SCHWEFEL_X),
  },
  {
    id: "rosenbrock", name: "Rosenbrock", formula: "f(x) = \\sum_{i=1}^{n-1} [100 (x_{i+1} - x_i^2)^2 \\quad + (x_i - 1)^2]",
    tags: ["unimodal", "non-separable", "ill-conditioned"], lb: -30, ub: 30, log: true,
    functions: "def rosenbrock(x):\n    a = x[1:] - x[:-1] * x[:-1]\n    b = x[:-1] - 1\n    return sum(100 * a * a + b * b)\n",
    source: "rosenbrock(x)", where: "x = (1, ..., 1)", optimum: at(1),
  },
  {
    id: "rastrigin", name: "Rastrigin", formula: "f(x) = \\sum_{i=1}^{n} [x_i^2 \\quad + 10 (1 - \\cos 2 \\pi x_i)]", tags: ["multimodal", "separable"], lb: -5.12, ub: 5.12,
    source: "sum(x * x + 10 * (1 - ops.cos(2 * ops.pi * x)))", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "ackley", name: "Ackley",
    formula: "f(x) = 20 + e \\quad - 20 \\exp(-0.2 \\sqrt{\\frac{1}{n} \\sum_{i=1}^{n} x_i^2}) \\quad - \\exp(\\frac{1}{n} \\sum_{i=1}^{n} \\cos 2 \\pi x_i)",
    tags: ["multimodal", "non-separable"], lb: -32.768, ub: 32.768,
    source: "20 + ops.e - 20 * ops.exp(-0.2 * ops.sqrt(ops.mean(x * x))) - ops.exp(ops.mean(ops.cos(2 * ops.pi * x)))",
    where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "griewank", name: "Griewank", formula: "f(x) = \\frac{1}{4000} \\sum_{i=1}^{n} x_i^2 \\quad - \\prod_{i=1}^{n} \\cos \\frac{x_i}{\\sqrt{i}} + 1",
    tags: ["multimodal", "non-separable"], lb: -600, ub: 600,
    source: "sum(x * x) / 4000 - ops.prod(ops.cos(x / ops.sqrt(ops.arange(len(x)) + 1))) + 1", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "levy", name: "Levy",
    formula: "f(x) = \\sin^2(\\pi w_1) \\quad + \\sum_{i=1}^{n-1} (w_i - 1)^2 \\quad \\cdot [1 + 10 \\sin^2(\\pi w_i + 1)] \\quad + (w_n - 1)^2 [1 + \\sin^2(2 \\pi w_n)], \\quad w_i = 1 + \\frac{x_i - 1}{4}",
    tags: ["multimodal", "non-separable"], lb: -10, ub: 10,
    functions:
      "def levy(x):\n    w = 1 + (x - 1) / 4\n    a = ops.sin(ops.pi * w[0])\n    v = w[:-1] - 1\n    s = ops.sin(ops.pi * w[:-1] + 1)\n" +
      "    b = w[-1] - 1\n    c = ops.sin(2 * ops.pi * w[-1])\n    return a * a + sum(v * v * (1 + 10 * s * s)) + b * b * (1 + c * c)\n",
    source: "levy(x)", where: "x = (1, ..., 1)", optimum: at(1),
  },
  {
    id: "zakharov", name: "Zakharov", formula: "f(x) = \\sum_{i=1}^{n} x_i^2 + s^2 + s^4, \\quad s = \\sum_{i=1}^{n} 0.5 i x_i",
    tags: ["unimodal", "non-separable"], lb: -5, ub: 10, log: true,
    functions: "def zakharov(x):\n    s = sum(0.5 * (ops.arange(len(x)) + 1) * x)\n    return sum(x * x) + s * s + s * s * s * s\n",
    source: "zakharov(x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "step", name: "Step", formula: "f(x) = \\sum_{i=1}^{n} \\lfloor x_i + 0.5 \\rfloor^2", tags: ["unimodal", "separable"], lb: -100, ub: 100,
    source: "sum(ops.floor(x + 0.5) * ops.floor(x + 0.5))", where: "every x in [−0.5, 0.5)ⁿ", optimum: zero,
  },
  {
    id: "quartic", name: "Quartic", formula: "f(x) = \\sum_{i=1}^{n} i x_i^4", tags: ["unimodal", "separable"], lb: -1.28, ub: 1.28,
    source: "sum((ops.arange(len(x)) + 1) * x * x * x * x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "alpine1", name: "Alpine 1", formula: "f(x) = \\sum_{i=1}^{n} |x_i \\sin x_i + 0.1 x_i|", tags: ["multimodal", "separable"], lb: -10, ub: 10,
    source: "sum(abs(x * ops.sin(x) + 0.1 * x))", where: "x = (0, ..., 0), and wherever each xᵢ is 0 or has sin(xᵢ) = −0.1", optimum: zero,
  },
  {
    id: "styblinski_tang", name: "Styblinski-Tang", formula: "f(x) = \\frac{1}{2} \\sum_{i=1}^{n} (x_i^4 - 16 x_i^2 + 5 x_i)", tags: ["multimodal", "separable"], lb: -5, ub: 5,
    source: "0.5 * sum(x * x * x * x - 16 * x * x + 5 * x)",
    where: `x = (${STYBLINSKI_X}, ...)`, optimum: (n) => ({ value: STYBLINSKI_F * n, x: all(STYBLINSKI_X)(n) }),
  },
  {
    id: "dixon_price", name: "Dixon-Price", formula: "f(x) = (x_1 - 1)^2 \\quad + \\sum_{i=2}^{n} i (2 x_i^2 - x_{i-1})^2", tags: ["unimodal", "non-separable"], lb: -10, ub: 10, log: true,
    functions: "def dixon_price(x):\n    i = ops.arange(len(x)) + 1\n    d = 2 * x[1:] * x[1:] - x[:-1]\n    return (x[0] - 1) * (x[0] - 1) + sum(i[1:] * d * d)\n",
    source: "dixon_price(x)", where: "xᵢ = 2^(−(2ⁱ − 2) / 2ⁱ)",
    optimum: (n) => ({ value: 0, x: Array.from({ length: n }, (_, k) => 2 ** -((2 ** (k + 1) - 2) / 2 ** (k + 1))) }),
  },
  {
    id: "michalewicz", name: "Michalewicz", formula: "f(x) = -\\sum_{i=1}^{n} \\sin x_i \\sin^{20} \\frac{i x_i^2}{\\pi}", tags: ["multimodal", "separable"],
    lb: 0, ub: Math.PI, maxDimension: MICHALEWICZ_X.length, transformable: false,
    functions: "def michalewicz(x):\n    s = ops.sin((ops.arange(len(x)) + 1) * x * x / ops.pi)\n    return -sum(ops.sin(x) * s ** 20)\n",
    source: "michalewicz(x)", where: "the point that ypea's michalewicz_optimum gives",
    optimum: (n) => {
      const x = MICHALEWICZ_X.slice(0, n);
      return { value: michalewicz(x), x };
    },
  },
  {
    id: "salomon", name: "Salomon", formula: "f(x) = 1 - \\cos(2 \\pi r) + 0.1 r, \\quad r = \\sqrt{\\sum_{i=1}^{n} x_i^2}", tags: ["multimodal", "non-separable"], lb: -100, ub: 100,
    functions: "def salomon(x):\n    r = ops.sqrt(sum(x * x))\n    return 1 - ops.cos(2 * ops.pi * r) + 0.1 * r\n",
    source: "salomon(x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "weierstrass", name: "Weierstrass",
    formula: "f(x) = \\sum_{i=1}^{n} \\sum_{k=0}^{20} a^k \\quad \\cdot [\\cos(2 \\pi b^k (x_i + 0.5)) \\quad - \\cos(\\pi b^k)], \\quad a = 0.5, b = 3",
    tags: ["multimodal", "separable"], lb: -0.5, ub: 0.5,
    functions:
      "def weierstrass(x):\n    total = 0.0\n    a = 1.0\n    b = 1.0\n    for k in range(21):\n" +
      "        total += sum(a * ops.cos(2 * ops.pi * b * (x + 0.5)) - a * ops.cos(2 * ops.pi * b * 0.5))\n        a *= 0.5\n        b *= 3\n    return total\n",
    source: "weierstrass(x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "happy_cat", name: "Happy Cat", formula: "f(x) = |S - n|^{1/4} + \\frac{0.5 S + T}{n} + 0.5, \\quad S = \\sum_{i=1}^{n} x_i^2, T = \\sum_{i=1}^{n} x_i",
    tags: ["multimodal", "non-separable"], lb: -100, ub: 100,
    functions: "def happy_cat(x):\n    n = len(x)\n    s = sum(x * x)\n    t = sum(x)\n    return ops.sqrt(ops.sqrt(abs(s - n))) + (0.5 * s + t) / n + 0.5\n",
    source: "happy_cat(x)", where: "x = (−1, ..., −1)", optimum: at(-1),
  },
  {
    id: "hgbat", name: "HGBat", formula: "f(x) = |S^2 - T^2|^{1/2} \\quad + \\frac{0.5 S + T}{n} + 0.5, \\quad S = \\sum_{i=1}^{n} x_i^2, T = \\sum_{i=1}^{n} x_i",
    tags: ["multimodal", "non-separable"], lb: -100, ub: 100,
    functions: "def hgbat(x):\n    n = len(x)\n    s = sum(x * x)\n    t = sum(x)\n    return ops.sqrt(abs(s * s - t * t)) + (0.5 * s + t) / n + 0.5\n",
    source: "hgbat(x)", where: "x = (−1, ..., −1)", optimum: at(-1),
  },
  {
    id: "expanded_schaffer_f6", name: "Expanded Schaffer F6",
    formula: "f(x) = \\sum_{i=1}^{n} (0.5 + \\frac{\\sin^2 \\sqrt{r_i} - 0.5}{(1 + 0.001 r_i)^2}), \\quad r_i = x_i^2 + x_{i+1}^2, x_{n+1} = x_1",
    tags: ["multimodal", "non-separable"], lb: -100, ub: 100,
    functions:
      "def expanded_schaffer_f6(x):\n    y = ops.roll(x, -1)\n    r = x * x + y * y\n    s = ops.sin(ops.sqrt(r))\n    q = 1 + 0.001 * r\n" +
      "    return sum(0.5 + (s * s - 0.5) / (q * q))\n",
    source: "expanded_schaffer_f6(x)", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "bent_cigar", name: "Bent Cigar", formula: "f(x) = x_1^2 + 10^6 \\sum_{i=2}^{n} x_i^2", tags: ["unimodal", "separable", "ill-conditioned"], lb: -100, ub: 100, log: true,
    source: "x[0] * x[0] + 1e6 * sum(x[1:] * x[1:])", where: "x = (0, ..., 0)", optimum: zero,
  },
  {
    id: "discus", name: "Discus", formula: "f(x) = 10^6 x_1^2 + \\sum_{i=2}^{n} x_i^2", tags: ["unimodal", "separable", "ill-conditioned"], lb: -100, ub: 100, log: true,
    source: "1e6 * x[0] * x[0] + sum(x[1:] * x[1:])", where: "x = (0, ..., 0)", optimum: zero,
  },
];

export const GRID = 96;
export const LEVELS = 9;

/**
 * The landscape at n = 2, for the picture of a card: the objective at the (GRID + 1)² corners
 * of a grid over the box, computed by the engine from the project's own text, row by row from
 * the top (x₂ at its upper bound). `scaled` is each value from 0 (the lowest) to 1 (the
 * highest), on a logarithmic scale for a function with `log`.
 */
export function landscape(benchmark: Benchmark): { values: number[]; scaled: number[] } {
  const problem = buildProblem(benchmarkProject(benchmark, 2));
  const side = GRID + 1, span = benchmark.ub - benchmark.lb;
  const values: number[] = [];
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const x = [benchmark.lb + (col / GRID) * span, benchmark.ub - (row / GRID) * span];
      values.push(problem.objective(problem.fromPlain({ x })));
    }
  }
  const low = Math.min(...values), high = Math.max(...values), range = high - low || 1;
  // shortcut: a fixed floor of 1e-6 of the range for the logarithm, enough for the five functions marked `log`
  const scale = benchmark.log ? (v: number) => Math.log10((v - low) / range + 1e-6) / 6 + 1 : (v: number) => (v - low) / range;
  return { values, scaled: values.map((v) => Math.min(1, Math.max(0, scale(v)))) };
}

/** ypea's shift and rotation for the seeds and sizes it offers, from transforms.json (web/scripts/make_benchmark_data.py). */
export interface Transforms {
  seeds: number[];
  rotationDimensions: number[];
  /** by box ("lb,ub") and seed: the optimum after the shift, for 100 variables. The first n are those for n. */
  shift: Record<string, Record<string, number[]>>;
  /** by seed and size: the rotation matrix. */
  rotation: Record<string, Record<string, number[][]>>;
  /** the optimum of the base function for 100 variables, where it is not one number (Dixon-Price) */
  center: Record<string, number[]>;
}
export const loadTransforms = async (): Promise<Transforms> => (await import("./transforms.json")).default;
// the choices of the gallery, which the generator also writes into transforms.json; a test checks that the two agree
export const TRANSFORM_SEEDS = [0, 1, 2];
export const ROTATION_DIMENSIONS = [2, 5, 10, 20, 30, 50];

/** A shift, a rotation or both, as in ypea's `problem(name, n, shift, rotate, seed)`. */
export interface Transform {
  shift: boolean;
  rotate: boolean;
  seed: number;
}

/** Why a benchmark cannot be shifted or rotated at n variables, or undefined when it can. */
export function cannotTransform(benchmark: Benchmark, n: number, t: Transform): string | undefined {
  if (!t.shift && !t.rotate) return undefined;
  if (benchmark.transformable === false) return "cannot be shifted or rotated: its optimum holds only inside the box";
  if (t.rotate && !ROTATION_DIMENSIONS.includes(n)) return `rotated for ${ROTATION_DIMENSIONS.slice(0, -1).join(", ")} or ${ROTATION_DIMENSIONS.at(-1)} variables only`;
  return undefined;
}

/**
 * A new project for one benchmark with n variables, with the solver that the app suggests for it. With a shift or a
 * rotation, the project holds ypea's numbers as data and its objective is ypea's: f(z) with z = center + R (x − shift),
 * where center is the optimum of the base function, R the rotation (or none) and shift the optimum in x (or center).
 */
export function benchmarkProject(benchmark: Benchmark, n: number, t?: Transform & { data: Transforms }): Project {
  const variables = [{ name: "x", type: "real" as const, shape: [n], lb: benchmark.lb, ub: benchmark.ub }];
  const { method, settings, budget } = suggest(variables);
  const { value, x } = benchmark.optimum(n);
  const changed = t && (t.shift || t.rotate);
  if (changed && cannotTransform(benchmark, n, t)) throw new Error(`${benchmark.name} ${cannotTransform(benchmark, n, t)}`);
  const project: Project = {
    format: FORMAT, version: FORMAT_VERSION,
    name: `${benchmark.name} (${n} variables)`,
    description: `The ${benchmark.name} function of ypea's benchmarks ("${benchmark.id}"), with each xᵢ from ${benchmark.lb} to ${benchmark.ub}. Its minimum is ${value} at ${benchmark.where}.`,
    variables,
    ...(benchmark.functions ? { functions: benchmark.functions } : {}),
    objective: { sense: "min", source: benchmark.source },
    reference: { label: "Known optimum", objective: value, solution: { x } },
    run: { method, settings: { ...settings }, budget, seed: 1 },
  };
  if (!changed) return project;

  // the optimum of the base function: one number, or ypea's own values (Dixon-Price, whose formula has a power)
  const vector = Object.hasOwn(t.data.center, benchmark.id) ? t.data.center[benchmark.id].slice(0, n) : undefined;
  const center = vector ?? x;
  const nonzero = center.some((v) => v !== 0);
  const shift = t.shift ? t.data.shift[`${benchmark.lb},${benchmark.ub}`][t.seed].slice(0, n) : undefined;
  const data: NonNullable<Project["data"]> = [];
  if (nonzero) data.push(vector ? { name: "center", kind: "vector", values: vector } : { name: "center", kind: "number", value: center[0] });
  if (shift) data.push({ name: "shift", kind: "vector", values: shift });
  if (t.rotate) data.push({ name: "rotation", kind: "matrix", values: t.data.rotation[t.seed][n] });
  // ypea: y = x - x_opt, then y @ R.T, then z_opt + y; a zero optimum is left out, as adding 0 changes nothing
  const y = shift ? "x - shift" : nonzero ? "x - center" : "x";
  const turned = t.rotate ? `rotate(${y})` : `(${y})`;
  const z = nonzero ? `center + ${turned}` : turned.replace(/^\((.*)\)$/, "$1");
  // the base function by its id, as a function of its own when the gallery writes it as one expression
  const base = benchmark.functions ? "" : `def ${benchmark.id}(x):\n    return ${benchmark.source}\n`;
  // R (x - shift) row by row with the built-in sum, which adds in index order on both sides (ypea's @ uses BLAS)
  const rotate = t.rotate ? "def rotate(y):\n    return ops.array([sum(rotation[i] * y) for i in range(len(y))])\n" : "";
  const what = [t.shift && "shifted", t.rotate && "rotated"].filter(Boolean).join(" and ");
  const call = `problem("${benchmark.id}", ${n}, ${t.shift ? "shift=True, " : ""}${t.rotate ? "rotate=True, " : ""}seed=${t.seed})`;
  return {
    ...project,
    name: `${benchmark.name} (${n} variables, ${what}, seed ${t.seed})`,
    description:
      `The ${benchmark.name} function of ypea's benchmarks, ${what} as ypea's ${call} does, with each xᵢ from ${benchmark.lb} to ${benchmark.ub}. ` +
      `The objective is f(z) with z = ${nonzero ? "center + " : ""}${t.rotate ? "rotation · " : ""}${shift ? "(x − shift)" : nonzero ? "(x − center)" : "x"}, using ypea's numbers as data. ` +
      `Its minimum is ${value} at ${shift ? "x = shift" : benchmark.where}.`,
    data,
    functions: [rotate, base, benchmark.functions ?? ""].filter(Boolean).join("\n"),
    objective: { sense: "min", source: `${benchmark.id}(${z})` },
    reference: { label: "Known optimum", objective: value, solution: { x: shift ?? center } },
  };
}

export interface MultiBenchmark {
  /** ypea's name, a key of `ypea.benchmarks.multi.REGISTRY` and of fronts.json. */
  id: string;
  name: string;
  suite: "ZDT" | "DTLZ" | "WFG";
  /** The objectives, in the TeX subset of tex.ts. */
  formula: string;
  /** The box of the variables, in words. */
  box: string;
}

const DTLZ_BOX = "Each xᵢ from 0 to 1. The first m − 1 variables set the place on the front, and the other k set g.";
const WFG_FORMULA = "f_m = x_M + 2 m h_m(x_1, \\ldots, x_{M-1}), \\quad m = 1, \\ldots, M";
const WFG_BOX = "Each xᵢ from 0 to 2i. 4 position and 20 distance variables, changed by the transformations of the problem.";
const wfg = (k: number, transformations: string): MultiBenchmark => ({ id: `wfg${k}`, name: `WFG${k}`, suite: "WFG", formula: WFG_FORMULA, box: `${WFG_BOX} ${transformations}` });

export const MULTI_BENCHMARKS: MultiBenchmark[] = [
  { id: "zdt1", name: "ZDT1", suite: "ZDT", formula: "f_1 = x_1, \\quad f_2 = g (1 - \\sqrt{f_1 / g}), \\quad g = 1 + \\frac{9}{n-1} \\sum_{i=2}^{n} x_i", box: "Each xᵢ from 0 to 1." },
  { id: "zdt2", name: "ZDT2", suite: "ZDT", formula: "f_1 = x_1, \\quad f_2 = g (1 - (f_1 / g)^2), \\quad g = 1 + \\frac{9}{n-1} \\sum_{i=2}^{n} x_i", box: "Each xᵢ from 0 to 1." },
  {
    id: "zdt3", name: "ZDT3", suite: "ZDT",
    formula: "f_1 = x_1, \\quad f_2 = g (1 - \\sqrt{f_1 / g} \\quad - \\frac{f_1}{g} \\sin(10 \\pi f_1)), \\quad g = 1 + \\frac{9}{n-1} \\sum_{i=2}^{n} x_i", box: "Each xᵢ from 0 to 1.",
  },
  {
    id: "zdt4", name: "ZDT4", suite: "ZDT",
    formula: "f_1 = x_1, \\quad f_2 = g (1 - \\sqrt{f_1 / g}), \\quad g = 1 + 10 (n - 1) \\quad + \\sum_{i=2}^{n} (x_i^2 - 10 \\cos 4 \\pi x_i)",
    box: "x₁ from 0 to 1, the others from −5 to 5.",
  },
  {
    id: "zdt5", name: "ZDT5", suite: "ZDT", formula: "f_1 = 1 + u_1, \\quad f_2 = \\frac{1}{f_1} \\sum_{i \\ge 2} v(u_i), \\quad v(u) = 2 + u \\text{if} u < 5, v(5) = 1",
    box: "80 bits: u₁ counts the ones in the first 30, and each next uᵢ the ones in a group of 5.",
  },
  {
    id: "zdt6", name: "ZDT6", suite: "ZDT",
    formula: "f_1 = 1 - e^{-4 x_1} \\sin^6(6 \\pi x_1), \\quad f_2 = g (1 - (f_1 / g)^2), \\quad g = 1 + 9 (\\frac{1}{n-1} \\sum_{i=2}^{n} x_i)^{1/4}",
    box: "Each xᵢ from 0 to 1.",
  },
  {
    id: "dtlz1", name: "DTLZ1", suite: "DTLZ",
    formula: "f_1 = \\frac{1}{2} (1 + g) x_1 \\cdots x_{m-1}, \\quad f_m = \\frac{1}{2} (1 + g) (1 - x_1), \\quad g = 100 [k + \\sum (x_i - 0.5)^2 \\quad - \\cos 20 \\pi (x_i - 0.5)]",
    box: DTLZ_BOX,
  },
  { id: "dtlz2", name: "DTLZ2", suite: "DTLZ", formula: "f_1 = (1 + g) \\cos \\theta_1 \\cdots \\cos \\theta_{m-1}, \\quad f_m = (1 + g) \\sin \\theta_1, \\quad \\theta_i = \\frac{\\pi}{2} x_i, g = \\sum (x_i - 0.5)^2", box: DTLZ_BOX },
  { id: "dtlz3", name: "DTLZ3", suite: "DTLZ", formula: "f_1 = (1 + g) \\cos \\theta_1 \\cdots \\cos \\theta_{m-1}, \\quad f_m = (1 + g) \\sin \\theta_1, \\quad g \\text{as in DTLZ1}", box: DTLZ_BOX },
  { id: "dtlz4", name: "DTLZ4", suite: "DTLZ", formula: "f_1 = (1 + g) \\cos \\theta_1 \\cdots \\cos \\theta_{m-1}, \\quad f_m = (1 + g) \\sin \\theta_1, \\quad \\theta_i = \\frac{\\pi}{2} x_i^{100}", box: DTLZ_BOX },
  { id: "dtlz5", name: "DTLZ5", suite: "DTLZ", formula: "f \\text{as in DTLZ2, with} \\quad \\theta_i = \\frac{\\pi (1 + 2 g x_i)}{4 (1 + g)} \\text{for} i \\ge 2", box: DTLZ_BOX },
  { id: "dtlz6", name: "DTLZ6", suite: "DTLZ", formula: "f \\text{as in DTLZ5, with} g = \\sum x_i^{0.1}", box: DTLZ_BOX },
  {
    id: "dtlz7", name: "DTLZ7", suite: "DTLZ",
    formula: "f_j = x_j \\text{for} j < m, \\quad f_m = (1 + g) (m \\quad - \\sum_{j=1}^{m-1} \\frac{f_j}{1 + g} (1 + \\sin 3 \\pi f_j)), \\quad g = 1 + \\frac{9}{k} \\sum x_i",
    box: DTLZ_BOX,
  },
  wfg(1, "Flat and polynomial bias."),
  wfg(2, "A nonseparable distance."),
  wfg(3, "A nonseparable distance."),
  wfg(4, "A multimodal shift."),
  wfg(5, "A deceptive shift."),
  wfg(6, "Nonseparable reductions."),
  wfg(7, "Position parameters biased by the distance parameters."),
  wfg(8, "Distance parameters biased by the earlier parameters."),
  wfg(9, "Deceptive and multimodal, with parameter dependent bias."),
];

export interface Front {
  objectives: number;
  variables: number;
  /** The shape of the front, in ypea's words. */
  front: string;
  points: number[][];
}

/** The true Pareto fronts, loaded when they are first needed, because the file is about 110 KB. */
export const loadFronts = async (): Promise<Record<string, Front>> => (await import("./fronts.json")).default; // Vite turns a JSON file into a script module, so a dynamic import must not ask for JSON

/**
 * Each ZDT and DTLZ function of ypea's benchmarks.multi in Studio's language, with NumPy's order of operations: its
 * objectives as expressions of the variable `x`, and the helper functions they call. DTLZ has 3 objectives, as ypea's
 * default. WFG follows below, with pieces of its own.
 */
const ZDT_G = "def g(x):\n    return 1 + 9 * ops.mean(x[1:])\n";
const DTLZ_SPHERE = "def g(x):\n    d = x[2:] - 0.5\n    return ops.sum(d * d)\n";
const DTLZ_RASTRIGIN = "def g(x):\n    d = x[2:] - 0.5\n    return 100 * (len(d) + ops.sum(d * d - ops.cos(20 * ops.pi * d)))\n";
/** The three objectives of the spherical DTLZ shape from two angles, (1 + g) times cos and sin as ypea's _shape builds them. */
const sphere = (theta0: string, theta1: string): string[] => [
  `(1 + g(x)) * (ops.cos(${theta0}) * ops.cos(${theta1}))`,
  `(1 + g(x)) * (ops.cos(${theta0}) * ops.sin(${theta1}))`,
  `(1 + g(x)) * ops.sin(${theta0})`,
];
const DTLZ5_THETA = "def theta(x):\n    return ops.pi / (4 * (1 + g(x))) * (1 + 2 * g(x) * x[1])\n";

/**
 * The pieces of WFG (Huband et al. 2006) as ypea's benchmarks.multi writes them, element by element in NumPy's order of
 * operations: the transformations, the reductions, the shapes of the front, and ypea's objectives x_M + 2 m h_m.
 * `m` is the number of objectives and `k` the number of position variables, the defaults of ypea (3 and 4).
 */
const WFG_PIECES = `def scaled(x):
    return x / (2 * (ops.arange(len(x)) + 1))

def s_linear(y):
    t = ops.abs(y - 0.35) / ops.abs(ops.floor(0.35 - y) + 0.35)
    return ops.where(t < 1e-12, 0.0, t)

def s_decept(y):
    t1 = ops.floor(y - 0.35 + 0.001) * (1 - 0.05 + (0.35 - 0.001) / 0.001) / (0.35 - 0.001)
    t2 = ops.floor(0.35 + 0.001 - y) * (1 - 0.05 + (1 - 0.35 - 0.001) / 0.001) / (1 - 0.35 - 0.001)
    return 1 + (ops.abs(y - 0.35) - 0.001) * (t1 + t2 + 1 / 0.001)

def s_multi(y, a, b, c):
    t = ops.abs(y - c) / (2 * (ops.floor(c - y) + c))
    return (1 + ops.cos((4 * a + 2) * ops.pi * (0.5 - t)) + 4 * b * (t * t)) / (b + 2)

def b_flat(y):
    out = 0.8 + ops.minimum(0, ops.floor(y - 0.75)) * 0.8 * (0.75 - y) / 0.75 - ops.minimum(0, ops.floor(0.85 - y)) * (1 - 0.8) * (y - 0.85) / (1 - 0.85)
    return ops.clip(out, 0, 1)

def b_param(y, u):
    return y ** (0.02 + (50.0 - 0.02) * (0.98 / 49.98 - (1 - 2 * u) * ops.abs(ops.floor(0.5 - u) + 0.98 / 49.98)))

def mean_after(y):
    n = len(y)
    out = ops.zeros(n - 1)
    s = 0.0
    for j in range(n - 1, 0, -1):
        s = s + y[j]
        out[j - 1] = s / (n - j)
    return out

def mean_before(y, start):
    n = len(y)
    out = ops.zeros(n - start)
    s = 0.0
    for j in range(n - 1):
        s = s + y[j]
        if j >= start - 1:
            out[j - start + 1] = s / (j + 1)
    return out

def r_nonsep(y, a):
    total = ops.sum(y)
    for k in range(1, a):
        total = total + ops.sum(ops.abs(y - ops.roll(y, -k)))
    ca = ops.ceil(a / 2)
    return total / (len(y) / a * ca * (1 + 2 * a - 2 * ca))

def mean_pairs(y):
    p = ops.zeros(len(y) // 2)
    for i in range(len(y) // 2):
        p[i] = r_nonsep(y[2 * i:2 * i + 2], 2)
    return ops.mean(p)

def reduced(y, m, k, nonsep):
    g = k // (m - 1)
    t = ops.zeros(m)
    for i in range(m - 1):
        t[i] = r_nonsep(y[i * g:(i + 1) * g], g) if nonsep else ops.mean(y[i * g:(i + 1) * g])
    t[m - 1] = r_nonsep(y[k:], len(y) - k) if nonsep else ops.mean(y[k:])
    return t

def place(t, degenerate):
    m = len(t)
    p = ops.zeros(m - 1)
    for i in range(m - 1):
        a = 0.0 if degenerate and i > 0 else 1.0
        p[i] = max(t[m - 1], a) * (t[i] - 0.5) + 0.5
    return p

def shape(a, b):
    m = len(a) + 1
    c = ops.ones(m)
    for i in range(1, m):
        c[i] = c[i - 1] * a[i - 1]
    h = ops.zeros(m)
    for j in range(m):
        h[j] = c[m - 1 - j] * (1.0 if j == 0 else b[m - 1 - j])
    return h

def objectives(t, h):
    m = len(t)
    f = ops.zeros(m)
    for j in range(m):
        f[j] = t[m - 1] + 2 * (j + 1) * h[j]
    return f

def concave(t):
    p = place(t, False)
    return objectives(t, shape(ops.sin(p * ops.pi / 2), ops.cos(p * ops.pi / 2)))
`;

/** WFG1 to WFG9 with ypea's defaults: the transformations of each before its shape. */
const WFG_PROBLEMS: Record<string, string> = {
  wfg1: `def wfg(x, m, k):
    y = scaled(x)
    n = len(y)
    z = ops.where(ops.arange(n) < k, y, b_flat(s_linear(y))) ** 0.02
    w = 2.0 * (ops.arange(n) + 1)
    g = k // (m - 1)
    t = ops.zeros(m)
    for i in range(m - 1):
        t[i] = ops.sum(z[i * g:(i + 1) * g] * w[i * g:(i + 1) * g]) / ops.sum(w[i * g:(i + 1) * g])
    t[m - 1] = ops.sum(z[k:] * w[k:]) / ops.sum(w[k:])
    p = place(t, False)
    h = shape(1 - ops.cos(p * ops.pi / 2), 1 - ops.sin(p * ops.pi / 2))
    h[m - 1] = 1 - p[0] - ops.cos(10 * ops.pi * p[0] + ops.pi / 2) / (10 * ops.pi)
    return objectives(t, h)
`,
  wfg2: `def wfg(x, m, k):
    y = scaled(x)
    z = ops.where(ops.arange(len(y)) < k, y, s_linear(y))
    t = reduced(z, m, k, False)
    t[m - 1] = mean_pairs(z[k:])
    p = place(t, False)
    h = shape(1 - ops.cos(p * ops.pi / 2), 1 - ops.sin(p * ops.pi / 2))
    c = ops.cos(5 * ops.pi * p[0])
    h[m - 1] = 1 - p[0] * (c * c)
    return objectives(t, h)
`,
  wfg3: `def wfg(x, m, k):
    y = scaled(x)
    z = ops.where(ops.arange(len(y)) < k, y, s_linear(y))
    t = reduced(z, m, k, False)
    t[m - 1] = mean_pairs(z[k:])
    p = place(t, True)
    return objectives(t, shape(p, 1 - p))
`,
  wfg4: `def wfg(x, m, k):
    return concave(reduced(s_multi(scaled(x), 30, 10, 0.35), m, k, False))
`,
  wfg5: `def wfg(x, m, k):
    return concave(reduced(s_decept(scaled(x)), m, k, False))
`,
  wfg6: `def wfg(x, m, k):
    y = scaled(x)
    return concave(reduced(ops.where(ops.arange(len(y)) < k, y, s_linear(y)), m, k, True))
`,
  wfg7: `def wfg(x, m, k):
    y = scaled(x)
    n = len(y)
    after = mean_after(y)
    u = ops.zeros(n)
    for i in range(n - 1):
        u[i] = after[i]
    return concave(reduced(ops.where(ops.arange(n) < k, b_param(y, u), s_linear(y)), m, k, False))
`,
  wfg8: `def wfg(x, m, k):
    y = scaled(x)
    n = len(y)
    u = ops.zeros(n)
    before = mean_before(y, k)
    for i in range(k, n):
        u[i] = before[i - k]
    return concave(reduced(ops.where(ops.arange(n) < k, y, s_linear(b_param(y, u))), m, k, False))
`,
  wfg9: `def wfg(x, m, k):
    y = scaled(x)
    n = len(y)
    after = mean_after(y)
    u = ops.zeros(n)
    for i in range(n - 1):
        u[i] = after[i]
    z = ops.where(ops.arange(n) < n - 1, b_param(y, u), y)
    return concave(reduced(ops.where(ops.arange(n) < k, s_decept(z), s_multi(z, 30, 95, 0.35)), m, k, True))
`,
};

export const MULTI_SOURCES: Record<string, { functions: string; objectives: string[]; lb?: number | number[]; binary?: boolean; wfg?: true }> = {
  ...Object.fromEntries(Object.entries(WFG_PROBLEMS).map(([id, text]) => [id, { functions: `${WFG_PIECES}\n${text}`, objectives: [0, 1, 2].map((j) => `wfg(x, 3, 4)[${j}]`), wfg: true }])),
  zdt1: { functions: ZDT_G, objectives: ["x[0]", "g(x) * (1 - ops.sqrt(x[0] / g(x)))"] },
  zdt2: { functions: `${ZDT_G}\ndef ratio(x):\n    return x[0] / g(x)\n`, objectives: ["x[0]", "g(x) * (1 - ratio(x) * ratio(x))"] },
  zdt3: { functions: ZDT_G, objectives: ["x[0]", "g(x) * (1 - ops.sqrt(x[0] / g(x)) - x[0] / g(x) * ops.sin(10 * ops.pi * x[0]))"] },
  zdt4: {
    functions: "def g(x):\n    y = x[1:]\n    return 1 + 10 * len(y) + ops.sum(y * y - 10 * ops.cos(4 * ops.pi * y))\n",
    objectives: ["x[0]", "g(x) * (1 - ops.sqrt(x[0] / g(x)))"], lb: -5,
  },
  zdt5: {
    functions: "def v(u):\n    return 2 + u if u < 5 else 1\n\ndef rest(x):\n    total = 0\n    for j in range((len(x) - 30) // 5):\n        total = total + v(ops.sum(x[30 + 5 * j:35 + 5 * j]))\n    return total\n",
    objectives: ["1 + ops.sum(x[:30])", "rest(x) / (1 + ops.sum(x[:30]))"], binary: true,
  },
  zdt6: {
    functions: "def f1(x):\n    return 1 - ops.exp(-4 * x[0]) * ops.sin(6 * ops.pi * x[0]) ** 6\n\ndef g(x):\n    return 1 + 9 * ops.mean(x[1:]) ** 0.25\n\ndef ratio(x):\n    return f1(x) / g(x)\n",
    objectives: ["f1(x)", "g(x) * (1 - ratio(x) * ratio(x))"],
  },
  dtlz1: { functions: DTLZ_RASTRIGIN, objectives: ["0.5 * (1 + g(x)) * (x[0] * x[1])", "0.5 * (1 + g(x)) * (x[0] * (1 - x[1]))", "0.5 * (1 + g(x)) * (1 - x[0])"] },
  dtlz2: { functions: DTLZ_SPHERE, objectives: sphere("x[0] * ops.pi / 2", "x[1] * ops.pi / 2") },
  dtlz3: { functions: DTLZ_RASTRIGIN, objectives: sphere("x[0] * ops.pi / 2", "x[1] * ops.pi / 2") },
  dtlz4: { functions: DTLZ_SPHERE, objectives: sphere("x[0] ** 100 * ops.pi / 2", "x[1] ** 100 * ops.pi / 2") },
  dtlz5: { functions: `${DTLZ_SPHERE}\n${DTLZ5_THETA}`, objectives: sphere("x[0] * ops.pi / 2", "theta(x)") },
  dtlz6: { functions: `def g(x):\n    return ops.sum(x[2:] ** 0.1)\n\n${DTLZ5_THETA}`, objectives: sphere("x[0] * ops.pi / 2", "theta(x)") },
  dtlz7: {
    functions: "def g(x):\n    return 1 + 9 * ops.mean(x[2:])\n\ndef h(x):\n    xp = x[:2]\n    return 3 - ops.sum(xp / (1 + g(x)) * (1 + ops.sin(3 * ops.pi * xp)))\n",
    objectives: ["x[0]", "x[1]", "(1 + g(x)) * h(x)"],
  },
};

/** A ZDT, DTLZ or WFG function as a project of several objectives, with its sampled true front as the reference, solved by NSGA-II. */
export function multiBenchmarkProject(b: MultiBenchmark, front: Front): Project {
  const source = MULTI_SOURCES[b.id];
  if (!source) throw new Error(`${b.name} does not open as a project yet.`);
  const n = front.variables, m = front.objectives;
  const variable = source.binary
    ? { name: "x", type: "binary" as const, shape: [n] }
    : "wfg" in source
      // WFG: each x_i from 0 to 2 i, i counted from 1
      ? { name: "x", type: "real" as const, shape: [n], lb: 0, ub: Array.from({ length: n }, (_, i) => 2 * (i + 1)) }
      : { name: "x", type: "real" as const, shape: [n], lb: source.lb === undefined ? 0 : [0, ...Array(n - 1).fill(source.lb)], ub: source.lb === undefined ? 1 : [1, ...Array(n - 1).fill(5)] };
  return {
    format: FORMAT, version: FORMAT_VERSION,
    name: `${b.name} (${m} objectives, ${n} variables)`,
    description: `The ${b.name} function of ypea's benchmarks ("${b.id}", ${b.suite}), with ${m} objectives to minimize. ${b.box} Its true Pareto front is ${front.front}: the reference holds ${front.points.length} points of it, which GD and IGD measure against.`,
    variables: [variable],
    functions: source.functions,
    objectives: source.objectives.map((text, k) => ({ name: `f${k + 1}`, sense: "min" as const, source: text })),
    reference: { label: "True Pareto front", front: front.points },
    // a front of 200, a common size in papers, keeps a stored run small (WFG fronts reach thousands of solutions)
    run: { method: "nsga2", settings: { max_archive: 200 }, budget: 20000, seed: 1 },
  };
}

/** The CEC suites (engine/cec.ts), each with the citation of its technical report, as ypea's notice of the data gives it. */
export const CEC_SUITES: { id: Suite; name: string; citation: string }[] = [
  {
    id: "cec2017", name: "CEC 2017",
    citation: "N. H. Awad, M. Z. Ali, P. N. Suganthan, J. J. Liang and B. Y. Qu, \"Problem Definitions and Evaluation Criteria for the CEC 2017 Special Session and Competition on Single Objective Real-Parameter Numerical Optimization\", Technical Report, Nanyang Technological University, Singapore, 2016.",
  },
  {
    id: "cec2022", name: "CEC 2022",
    citation: "A. Kumar, K. V. Price, A. W. Mohamed, A. A. Hadi and P. N. Suganthan, \"Problem Definitions and Evaluation Criteria for the CEC 2022 Special Session and Competition on Single Objective Bound Constrained Numerical Optimization\", Technical Report, Nanyang Technological University, Singapore, 2021.",
  },
];

/** Where ypea, after the official C code, differs from the technical report, in the words of ypea's documentation. */
const CEC_NOTES: Record<string, string> = {
  "cec2017/2": "It was removed from the competition because it is numerically unstable, and ypea leaves it out of its default list.",
  "cec2017/6": "As in the official C code, the point is shifted but not rotated.",
  "cec2017/8": "As in the official C code, it is the plain shifted and rotated Rastrigin function.",
  "cec2017/9": "As in the official C code, its minimum is where the rotated point is all ones, not at the shift vector.",
  "cec2017/14": "As in the official C code, the Schaffer F7 part reads the first variables of the whole shuffled vector.",
  "cec2017/20": "As in the official C code, the Schaffer F7 part reads the first variables of the whole shuffled vector.",
  "cec2022/3": "As in the official C code, the point is shifted but not rotated (the report names it Expanded Schaffer F6).",
  "cec2022/4": "As in the official C code, it is the plain shifted and rotated Rastrigin function.",
  "cec2022/7": "As in the official C code, the Schaffer F7 part reads the first variables of the whole shuffled vector.",
  "cec2022/10": "As in the official C code, it has three components, not four.",
};

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** What a CEC function is, in two or three sentences, for its card and its project. */
export function cecDefinition(suite: Suite, f: number): string {
  const s = cecStructure(suite, f);
  const made = s.kind === "basic"
    ? `The shifted and rotated ${s.name} function.`
    : s.kind === "hybrid"
      ? `The variables are shifted, rotated, shuffled and split into parts, each with its own function: ${and(s.parts.map((p, i) => `${p} (${Math.round(s.shares[i] * 100)}%)`))}.`
      : `A weighted mix of ${s.parts.length} functions, each shifted and rotated to its own optimum: ${and(s.parts)}. The first holds the global minimum.`;
  return [made, CEC_NOTES[`${suite}/${f}`]].filter(Boolean).join(" ");
}

/**
 * A new project for a CEC function with d variables. The objective names the function, which the engine computes with
 * the official data (loaded apart from the project), and an exported script calls ypea's own. `xOpt` is where ypea puts
 * the optimum, read from the same data.
 */
export function cecProject(suite: Suite, f: number, d: number, xOpt: ArrayLike<number>): Project {
  const variables = [{ name: "x", type: "real" as const, shape: [d], lb: -100, ub: 100 }];
  const { method, settings, budget } = suggest(variables);
  const { name, citation } = CEC_SUITES.find((s) => s.id === suite)!, value = cecOptimum(suite, f);
  return {
    format: FORMAT, version: FORMAT_VERSION,
    name: `${name} F${f} ${cecTitle(suite, f)} (${d} variables)`,
    description:
      `Function F${f} of the ${name} suite, with each xᵢ from −100 to 100 and its minimum ${value}. ${cecDefinition(suite, f)} ` +
      `Studio computes it with its port of ypea's ${suite} and the official data, and an exported script calls ypea's own function. Please cite: ${citation}`,
    variables,
    objective: { sense: "min", source: `ypea.benchmarks.${suite}_function(${f}, len(x))(x)`, builtin: { suite, function: f } },
    reference: { label: "Known optimum", objective: value, solution: { x: Array.from(xOpt) } },
    run: { method, settings: { ...settings }, budget, seed: 1 },
  };
}
