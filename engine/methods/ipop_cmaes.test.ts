// IPOP-CMA-ES follows ypea within a tolerance, like CMA-ES (owner decision 10): each of its runs
// is the CMA-ES of cmaes.ts. Its restarts compare values that are only close with fixed thresholds,
// so they are tested too. The runs ipop_sphere_s01 to s20 and ipop_rosenbrock_s01 to s20 have a budget
// of 4000 and max_restarts = 0, so each ends at the evaluation where its first restart would come (37 of
// them restart within the budget), and the evaluation count below pins it. Measured on Node 26 against
// ypea 0.11.0, every restart of these 40 runs came at the same evaluation as ypea's, also the later ones
// when the runs went on to 4000 evaluations. Where every value is equal, the restarts are exact.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ipopCmaes } from "./ipop_cmaes.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/ipop_cmaes.json", import.meta.url), "utf8"));
const lambdaOf = (project: any) => project.run.settings.pop_size ?? 4 + Math.floor(3 * Math.log(project.variables.reduce((s: number, v: any) => s + v.shape.reduce((a: number, b: number) => a * b, 1), 0)));

for (const { name } of [...runs, { name: "x0_ipop_sphere" }]) {
  test(`IPOP-CMA-ES ${name}: ypea's evaluation count, and its trace bit for bit through the first iteration`, () => {
    const trace = readTrace(name), result = runTrace(trace, ipopCmaes), lam = lambdaOf(trace.project);
    assert.equal(result.evaluations.used, trace.nfe, "evaluations used");
    const head = (nfe: number[], f: unknown[]) => nfe.map((e, i) => [e, f[i]]).filter(([e]) => (e as number) <= 1 + lam);
    assert.deepEqual(head(result.trace.nfe, result.trace.objective), head(trace.traceNfe, trace.traceF));
  });
}

// Every value is equal, so the restarts come after a fixed number of iterations, and max_restarts
// ends the run at the evaluation where the next restart would be. With pop_size_factor 1.5 the population
// grows from 7 to 10.5, which Python rounds to 10 (halves to even): Math.round would end at 1010, not 925.
for (const name of ["ipop_plateau_half", "ipop_plateau"]) {
  test(`IPOP-CMA-ES ${name}: the restarts and the stop follow ypea bit for bit`, () => assertSameTrace(name, ipopCmaes));
}

// The best value so far at fixed evaluation counts, as a relative difference from ypea's. Measured on
// Node 26 against ypea 0.11.0 over the 40 seeded runs: 2.7e-13 at 500 evaluations, 1.5e-11 at 1000 and
// 2.3e-8 at 2000 (and, without the stop, 4.2e-5 at 3000 and 1.2e-4 at 4000, after the first restarts).
// Each bound leaves a factor of a few hundred for other computers, as for CMA-ES. None is set beyond 2000.
const BOUNDS = [[500, 1e-10], [1000, 1e-8], [2000, 1e-5]];

test("IPOP-CMA-ES follows ypea's best value within a tight tolerance for the first 2000 evaluations", () => {
  const bestAt = (nfe: number[], f: number[], point: number) => {
    let k = -1;
    while (k + 1 < nfe.length && nfe[k + 1] <= point) k++;
    return f[k];
  };
  for (const { name } of [...runs, { name: "x0_ipop_sphere" }]) {
    const trace = readTrace(name), result = runTrace(trace, ipopCmaes);
    for (const [point, bound] of BOUNDS) {
      if (point > trace.nfe) continue;
      const a = bestAt(trace.traceNfe, trace.traceF as number[], point), b = bestAt(result.trace.nfe, result.trace.objective, point);
      const difference = a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
      assert.ok(difference <= bound, `${name} at ${point} evaluations: ypea ${a}, Studio ${b}, relative difference ${difference} is above ${bound}`);
    }
  }
});
