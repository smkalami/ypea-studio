// ypea's Sequence: solvers one after another as one run, against the seeded ypea runs of
// spec/parity/methods/sequence.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";
import { sequence } from "./sequence.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/sequence.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Sequence follows ypea's Sequence bit for bit: ${name}`, () => assertSameTrace(name, sequence));

test("A Sequence records where each stage began and ended", () => {
  const result = runTrace(readTrace("sequence_de_nelder_mead_shares"), sequence);
  assert.deepEqual(result.stages!.map((s) => [s.method, s.startNfe, s.endNfe]), [["de", 0, 2101], ["nelder_mead", 2101, 3001]]);
  // without shares, a stage that is not the last runs ypea's default 100 iterations
  const plain = runTrace(readTrace("sequence_de_nelder_mead_default_iterations"), sequence);
  assert.equal(plain.stages![0].endIteration, 100);
});

test("A Sequence refuses stages that ypea refuses, and nesting", () => {
  const base = structuredClone(runs[0].project);
  const run = (settings: object) => runProject(parseProject({ ...structuredClone(base), run: { ...base.run, settings } }));
  assert.throws(() => run({ stages: [] }), /list of 1 to 20 solvers/);
  assert.throws(() => run({ stages: [{ method: "de", settings: {}, share: 0.5 }, { method: "ga", settings: {} }] }), /on every stage or on none/);
  assert.throws(() => run({ stages: [{ method: "de", settings: {}, share: 0.5 }, { method: "ga", settings: {}, share: 0.4 }] }), /add up to 1/);
  assert.throws(() => run({ stages: [{ method: "sequence", settings: {} }] }), /cannot be a stage/);
  assert.throws(() => run({ stages: [{ method: "de", settings: { nope: 1 } }] }), /has no setting "nope"/);
  assert.throws(() => run({ stages: [{ method: "de", settings: {} }], local_search: null }), /takes no local search/);
  // ypea's initial_population refuses more starting solutions than the population holds
  assert.throws(() => run({ stages: [{ method: "ga", settings: { pop_size: 20 } }, { method: "iwo", settings: { pop_size: 20 } }] }), /more than the 10/);
});
