// ypea's Sequence: solvers one after another as one run, against the seeded ypea runs of
// spec/parity/methods/sequence.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { assertSameFront, assertSameTrace, readTrace, runTrace } from "./parity.ts";
import { sequence } from "./sequence.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/sequence.json", import.meta.url), "utf8"));

// a Sequence of solvers of several objectives gives a front, compared entry by entry
for (const { name, project } of runs) {
  test(`Sequence follows ypea's Sequence bit for bit: ${name}`, () => (project.objectives ? assertSameFront(name, sequence) : assertSameTrace(name, sequence)));
}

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
  // ypea's validate: all stages of one objective, or all of several
  assert.throws(() => run({ stages: [{ method: "de", settings: {} }, { method: "nsga2", settings: {} }] }), /all solve problems of one objective/);
  // ypea's initial_population refuses more starting solutions than the population holds
  assert.throws(() => run({ stages: [{ method: "ga", settings: { pop_size: 20 } }, { method: "iwo", settings: { pop_size: 20 } }] }), /more than the 10/);
});

test("A Sequence of solvers of several objectives hands on the best rows by front, and records its stages", () => {
  const result = runTrace(readTrace("sequence_nsga2_random_zdt1"), sequence);
  assert.deepEqual(result.stages!.map((s) => [s.method, s.startNfe, s.endNfe]), [["nsga2", 0, 1200], ["random", 1200, 2000]]);
  // stages of one objective on a project of several are refused before the run
  const base = structuredClone(readTrace("sequence_nsga2_random_zdt1").project) as { run: object };
  const run = (settings: object) => runProject(parseProject({ ...base, run: { ...base.run, settings } }));
  assert.throws(() => run({ stages: [{ method: "de", settings: {} }] }), /solves problems with one objective/);
  assert.throws(() => run({ stages: [{ method: "random", settings: { local_search: { method: "hill_climbing", settings: {} } } }] }), /local search needs a problem of one objective/);
});
