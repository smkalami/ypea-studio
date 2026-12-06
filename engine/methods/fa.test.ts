// The Firefly Algorithm follows ypea bit for bit only where no exp is left. Its attraction is
// beta_base * exp(-gamma * r ** m), and Math.exp differs from NumPy's exp in the last digit for
// about one argument in ten (measured on NumPy 2.5 and Node 26). That digit moves a firefly, so a
// run with gamma above 0 drifts from ypea's: about 3e-14 of the best value after 3000 evaluations
// in 40 measured runs. With gamma = 0 the attraction is beta_base, and the runs are identical.
// FA is registered like CMA-ES (owner decisions 10 and 57): the rest is bounded below.

import assert from "node:assert/strict";
import { test } from "node:test";
import { fa } from "./fa.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";

for (const [name, what] of [
  ["fa_sphere_gamma0", "with gamma = 0"],
  ["constrained_fa_gamma0", "with gamma = 0 and constraints"],
  ["route_fa_gamma0", "with gamma = 0 on an ordering"],
]) test(`FA ${what} follows ypea's FA bit for bit`, () => assertSameTrace(name, fa));

// With gamma above 0: ypea's evaluation count, and the improvements of the first population,
// which no exp has touched yet.
for (const name of ["fa_sphere_defaults", "fa_rosenbrock", "constrained_fa", "route_fa"]) {
  test(`FA ${name}: ypea's evaluation count, and its first population bit for bit`, () => {
    const trace = readTrace(name), result = runTrace(trace, fa);
    const n = (trace.project as { run: { settings: { pop_size?: number } } }).run.settings.pop_size ?? 100;
    assert.equal(result.evaluations.used, trace.nfe, "evaluations used");
    const head = (nfe: number[], f: unknown[]) => nfe.map((e, i) => [e, f[i]]).filter(([e]) => (e as number) <= n);
    assert.deepEqual(head(result.trace.nfe, result.trace.objective), head(trace.traceNfe, trace.traceF));
  });
}

// The best value so far at fixed evaluation counts, as a relative difference from ypea's, as for
// CMA-ES (decision 10). Measured on Node 26 against ypea 0.11.0: at most 1.2e-15 on these parity
// runs, and over 40 more seeded runs of the sphere and Rosenbrock with gamma = 1: 1.4e-15 at 500
// evaluations, 1.2e-14 at 1000, 2.0e-14 at 2000 and 3.2e-14 at 3000. Each bound is that larger
// figure, rounded up.
const BOUNDS = [[500, 2e-15], [1000, 2e-14], [2000, 3e-14], [3000, 4e-14]];

test("FA follows ypea's best value within a relative 2e-15 to 4e-14 through 3000 evaluations", () => {
  const bestAt = (nfe: number[], f: number[], point: number) => {
    let k = -1;
    while (k + 1 < nfe.length && nfe[k + 1] <= point) k++;
    return f[k];
  };
  for (const name of ["fa_sphere_defaults", "fa_rosenbrock", "constrained_fa", "route_fa"]) {
    const trace = readTrace(name), result = runTrace(trace, fa);
    for (const [point, bound] of BOUNDS) {
      if (point > trace.nfe) continue;
      const a = bestAt(trace.traceNfe, trace.traceF, point), b = bestAt(result.trace.nfe, result.trace.objective, point);
      const difference = a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
      assert.ok(difference <= bound, `${name} at ${point} evaluations: ypea ${a}, Studio ${b}, relative difference ${difference} is above ${bound}`);
    }
  }
});
