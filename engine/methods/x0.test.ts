// A run that starts from the project's baseline (ypea's x0, settings.x0 = "baseline"). The
// runs of spec/parity/methods/x0.json give ypea the baseline as decoded values, which ypea
// encodes itself, so they check the encoding and the draws together.

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { cmaes } from "./cmaes.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";

const EXACT = [
  "pso_sphere_defaults", "random_sphere", "lshade_constrained", "route_ga", "ga_native_partition_mixed", "iwo_sphere_defaults",
  "hill_climbing_fixed_sums", "tabu_selection", "vns_binary_selection", "ils_integer", "nelder_mead_restart",
  "sa_native_binary_partition", "binary_integer_sa", "de_sphere_rand1bin", "jade_sphere", "shade_sphere_memory5",
  "bbo_sphere_defaults", "hs_sphere_defaults", "ica_sphere", "tlbo_sphere_defaults", "acor_sphere_defaults",
  "ca_sphere_defaults", "abc_sphere_defaults", "ba_sphere_defaults", "grasp_route",
  // FA with gamma = 0, where its attraction has no exp and the run is exact (owner decision 57)
  "fa_sphere_gamma0",
];

for (const name of EXACT) {
  test(`A start from the baseline follows ypea's x0 bit for bit: ${name}`, () => {
    const trace = readTrace(`x0_${name}`), project = trace.project as { run: { method: string } };
    assertSameTrace(`x0_${name}`, METHODS[project.run.method]);
  });
}

// The ant colony solvers evaluate the greedy solution first and the baseline second, as ypea does.
for (const name of ["as_route_heuristic", "acs_route_heuristic", "mmas_route_heuristic"]) {
  test(`A start from the baseline follows ypea's x0 bit for bit: ${name}`, () => {
    const project = readTrace(`x0_${name}`).project as { run: { method: string } };
    assertSameTrace(`x0_${name}`, METHODS[project.run.method]);
  });
}

test("A start from the baseline changes the run, and its first evaluation is the baseline", () => {
  for (const name of EXACT) {
    const trace = readTrace(`x0_${name}`), project = structuredClone(trace.project) as any;
    const started = runProject(parseProject(structuredClone(project)), { scales: trace.scales });
    delete project.run.settings.x0;
    const random = runProject(parseProject(project), { scales: trace.scales });
    assert.notDeepEqual(started.trace, random.trace, `${name}: the same run with and without the baseline`);
    // the first improvement is the first evaluation, and with x0 it is the baseline's objective
    assert.equal(started.trace.nfe[0], 1, name);
    // A fixed sum decodes from its codes one rounding step away from the typed value (variables.ts), as in ypea.
    const exact = !project.variables.some((v: { type: string }) => v.type.startsWith("fixed_"));
    const [f, base] = [started.trace.objective[0], started.baseline!.objective];
    assert.ok(exact ? f === base : Math.abs(f - base) <= 1e-12 * Math.abs(base), `${name}: ${f} against the baseline's ${base}`);
  }
});

// IPOP-CMA-ES from the baseline is in ipop_cmaes.test.ts, with its other runs.
test("CMA-ES from the baseline: ypea's evaluation count, its initial mean, and its first iteration bit for bit", () => {
  const trace = readTrace("x0_cmaes_sphere"), result = runTrace(trace, cmaes);
  assert.equal(result.evaluations.used, trace.nfe);
  const head = (nfe: number[], f: (number | string)[]) => nfe.map((e, i) => [e, f[i]]).filter(([e]) => (e as number) <= 1 + 10);
  assert.deepEqual(head(result.trace.nfe, result.trace.objective), head(trace.traceNfe, trace.traceF));
});

test("A start from the baseline without a baseline is refused with a message", () => {
  const project = structuredClone(readTrace("x0_pso_sphere_defaults").project) as any;
  delete project.baseline;
  assert.throws(() => runProject(parseProject(project)), /has no baseline/);
  project.run.settings.x0 = "reference";
  assert.throws(() => runProject(parseProject(project)), /"x0" must be "baseline"/);
});
