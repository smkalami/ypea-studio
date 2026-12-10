// Random Search follows ypea's RandomSearch bit for bit, with one objective (memetic.test.ts, the comparisons) and
// with several, where it keeps a front, against the seeded ypea runs of spec/parity/methods/random.json.

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { assertSameFront, readTrace } from "./parity.ts";
import { random } from "./random.ts";

for (const [name, what] of [
  ["random_zdt1", "on ZDT1"],
  ["random_zdt1_archive", "with a limit on the front"],
  ["random_bnh_constrained", "with constraints and an objective to maximize"],
  ["random_three", "with three objectives"],
]) test(`Random Search ${what} follows ypea's RandomSearch bit for bit`, () => assertSameFront(name, random));

test("Random Search refuses a local search on a problem of several objectives, as ypea does", () => {
  const project = structuredClone(readTrace("random_zdt1").project) as { run: { settings: object } };
  project.run.settings = { pop_size: 20, local_search: { method: "random", settings: {} } };
  assert.throws(() => runProject(parseProject(project)), /local search needs a problem of one objective/);
});
