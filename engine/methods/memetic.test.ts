// ypea's local_search setting (a memetic run): every population solver that ypea lets take one,
// against the seeded ypea run of spec/parity/methods/memetic.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/memetic.json", import.meta.url), "utf8"));
// CMA-ES and IPOP-CMA-ES use exp and eigh, so they agree with ypea only through their first iteration (owner decision 10)
const CLOSE = new Set(["memetic_cmaes_sphere", "memetic_ipop_cmaes_sphere"]);

for (const { name, project } of runs) {
  if (CLOSE.has(name)) continue;
  test(`A memetic run follows ypea's local_search bit for bit: ${name}`, () => assertSameTrace(name, METHODS[project.run.method]));
}

for (const name of CLOSE) {
  test(`A memetic run follows ypea through the first iteration: ${name}`, () => {
    const trace = readTrace(name), result = runTrace(trace, METHODS[(trace.project as any).run.method]);
    const head = (nfe: number[], f: (number | string)[]) => nfe.map((e, i) => [e, f[i]]).filter(([e]) => (e as number) <= 8);
    assert.deepEqual(head(result.trace.nfe, result.trace.objective), head(trace.traceNfe, trace.traceF));
  });
}

test("Every solver that ypea lets take a local search has a memetic parity run", () => {
  const covered = new Set(runs.map((r: any) => r.project.run.method));
  const memetic = Object.values(METHODS).filter((m) => m.memetic !== false).map((m) => m.id);
  assert.deepEqual(memetic.filter((id) => !covered.has(id)), []);
});

test("A local search is refused where ypea refuses it, and nesting is refused", () => {
  const base = structuredClone(runs[0].project);
  const run = (method: string, settings: object) => runProject(parseProject({ ...structuredClone(base), run: { ...base.run, method, settings } }));
  assert.throws(() => run("hill_climbing", { local_search: { method: "tabu", settings: {} } }), /takes no local search/);
  assert.throws(() => run("de", { local_search: { method: "sequence", settings: {} } }), /cannot be a local search/);
  assert.throws(() => run("de", { local_search: { method: "pso", settings: { local_search: null } } }), /local search of its own/);
  assert.throws(() => run("de", { local_search_prob: 2 }), /from 0 to 1/);
  // off: the same run as without the setting
  assert.deepEqual(run("de", { local_search: null }).trace, run("de", {}).trace);
});
