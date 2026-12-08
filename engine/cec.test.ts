// The CEC 2017 and CEC 2022 functions against the values that the pinned ypea gives
// (spec/parity/cec.json, written by spec/parity/make_cec_cases.py).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { basic, cecDimensions, cecFunction, cecFunctions, cecOptimum, loadCec, SUITES } from "./cec.ts";
import { cecBoundsWarning } from "./project.ts";

const CASES = JSON.parse(readFileSync(new URL("../spec/parity/cec.json", import.meta.url), "utf8")) as {
  functions: Record<string, (number | string)[]>;
  basic: Record<string, (number | string)[]>;
};
const read = (file: string) => Uint8Array.from(readFileSync(new URL(`../web/src/cec/${file}`, import.meta.url))).buffer;
const value = (v: number | string) => (typeof v === "number" ? v : v === "inf" ? Infinity : v === "-inf" ? -Infinity : NaN);

/** The six points of make_cec_cases.py, with the same steps. */
function points(xOpt: Float64Array): Float64Array[] {
  const d = xOpt.length, at = (f: (i: number) => number) => Float64Array.from({ length: d }, (_, i) => f(i));
  return [
    xOpt,
    at((i) => xOpt[i] + 1e-3 * (((i * 7) % 5) - 2)),
    at(() => -100),
    at(() => 100),
    at((i) => -100 + 200 * (((i * 37 + 11) % 101) / 100)),
    at((i) => -100 + 200 * (((i * 53 + 29) % 97) / 96)),
  ];
}

/**
 * The largest difference from ypea, relative to the largest value of the function at the six points
 * (owner decision 60: relative to the size of the objective). The two must agree where a value is not finite.
 */
function gap(mine: number[], theirs: number[]): number {
  const size = Math.max(...theirs.filter(Number.isFinite).map(Math.abs));
  let worst = 0;
  mine.forEach((m, i) => {
    const t = theirs[i];
    if (!Number.isFinite(t)) return assert.equal(m, t);
    worst = Math.max(worst, Math.abs(m - t) / size);
  });
  return worst;
}

// The largest measured difference, per function, relative to the size of the function's values.
const measured: Record<string, number> = {}, near: Record<string, number> = {};
/**
 * What the test allows: 2e-15 (owner decision 60), and more for the functions that magnify the last
 * digit of the rotation, measured on 2026-12-07 with ypea 1.1.0 and NumPy 2.5 (largest at any
 * dimension in brackets). ypea's rotation is a matrix product in BLAS, whose order of additions
 * Studio cannot repeat, and every basic function alone agrees within 2e-15 (the test above).
 * - CEC 2017 F2 (1.4e-14): |z_i| ** i, powers up to the dimension.
 * - CEC 2017 F9 and CEC 2022 F5 (2.0e-14 and 9.5e-15): Levy, the sine of large arguments.
 * - CEC 2017 F10 (2.3e-15): Schwefel, the sine of a square root of large arguments.
 * ypea's own value of a point alone and inside a batch differ by up to 2.7e-14 in the same way.
 */
const BOUND = 2e-15;
const BOUNDS: Record<string, number> = { "cec2017 F2": 3e-14, "cec2017 F9": 4e-14, "cec2022 F5": 2e-14, "cec2017 F10": 5e-15 };

test("a function without its data says so", () => {
  // first, before the tests below load every file
  assert.throws(() => cecFunction("cec2022", 3, 20)(new Float64Array(20)), /The data of CEC 2022 F3 with 20 variables is not loaded/);
});

test("every supported function and dimension has its case, and no other", () => {
  const ours = SUITES.flatMap((s) => cecFunctions(s).flatMap((f) => cecDimensions(s, f).map((d) => `${s}/${f}/${d}`)));
  assert.deepEqual(ours.sort(), Object.keys(CASES.functions).sort());
});

test("each basic function agrees with ypea's, with no shift and no rotation", () => {
  const zero = new Float64Array(100), eye = (k: number) => Float64Array.from({ length: k * k }, (_, i) => (i % (k + 1) === 0 ? 1 : 0));
  for (const [key, expected] of Object.entries(CASES.basic)) {
    const [name, size] = key.split("/"), k = Number(size);
    const mine = points(new Float64Array(k)).slice(2).map((p) => basic(name, p, zero, eye(k), 0, false, false));
    // within decision 60's level: they agree bit for bit on Node 26.4, but Math.pow and Math.sin may change
    // their last digit between versions of V8 (schaffer_f7 at 20 differed by 1.5e-15 on Node 26.13)
    const v = gap(mine, expected.map(value));
    assert.ok(v <= BOUND, `${key}: ${v.toExponential(2)} of the size of its values`);
  }
});

test("each function at each dimension agrees with ypea at six points", async () => {
  for (const suite of SUITES) {
    for (const f of cecFunctions(suite)) {
      for (const d of cecDimensions(suite, f)) {
        const project = { objective: { builtin: { suite, function: f } }, variables: [{ shape: [d] }] };
        const data = (await loadCec(project, read))!;
        const fn = cecFunction(suite, f, d);
        const mine = points(data.xOpt).map(fn), expected = CASES.functions[`${suite}/${f}/${d}`].map(value);
        const key = `${suite} F${f}`;
        measured[key] = Math.max(measured[key] ?? 0, gap(mine, expected));
        // the two points at and near the optimum, each against its own value (reported, within the bound above)
        near[key] = Math.max(near[key] ?? 0, ...[0, 1].map((i) => Math.abs(mine[i] - expected[i]) / Math.abs(expected[i])));
      }
    }
  }
  for (const [key, v] of Object.entries(measured)) assert.ok(v <= (BOUNDS[key] ?? BOUND), `${key}: ${v.toExponential(2)} of the size of its values`);
  // CEC_MEASURE=1 node --test engine/cec.test.ts prints the measurements
  if (process.env.CEC_MEASURE) console.log(Object.entries(measured).map(([k, v]) => `${k}: ${v.toExponential(1)}, near the optimum ${near[k].toExponential(1)}`).join("\n"));
});

test("the value at ypea's location of the optimum is the optimum, to the last digits", async () => {
  for (const suite of SUITES) {
    for (const f of cecFunctions(suite)) {
      for (const d of cecDimensions(suite, f)) {
        const data = (await loadCec({ objective: { builtin: { suite, function: f } }, variables: [{ shape: [d] }] }, read))!;
        const v = cecFunction(suite, f, d)(data.xOpt), best = cecOptimum(suite, f);
        assert.ok(Math.abs(v - best) <= 1e-9 * best, `${suite} F${f} with ${d}: ${v} for ${best}`);
      }
    }
  }
});

test("bounds other than the official [-100, 100] of a CEC function are said in words (owner decision 69)", () => {
  const project = (lb: number | number[], ub: number | number[]) => ({
    objective: { sense: "min" as const, source: "", builtin: { suite: "cec2017" as const, function: 3 } },
    variables: [{ name: "x", type: "real" as const, shape: [2], lb, ub }],
  });
  assert.equal(cecBoundsWarning(project(-100, 100)), undefined);
  assert.equal(cecBoundsWarning(project([-100, -100], [100, 100])), undefined);
  assert.match(cecBoundsWarning(project(-50, 50))!, /^The bounds of x are -50 to 50 here, not the official -100 to 100 of CEC 2017 F3\. Results with other bounds cannot be compared/);
  assert.match(cecBoundsWarning(project([-100, -10], 100))!, /are not the same for all its values here/);
  // a project without a CEC function has nothing to say
  assert.equal(cecBoundsWarning({ objective: { sense: "min", source: "sum(x)" }, variables: [{ name: "x", type: "real", shape: [2], lb: -5, ub: 5 }] }), undefined);
});
