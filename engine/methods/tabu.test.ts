import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace } from "./parity.ts";
import { tabu } from "./tabu.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/tabu.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Tabu Search follows ypea's TabuSearch bit for bit: ${name}`, () => assertSameTrace(name, tabu));

test("Tabu Search refuses a shortest tenure above the longest", () => {
  METHODS.tabu = tabu;
  const project = structuredClone(runs[0].project);
  project.run.settings = { tenure_min: 9, tenure_max: 8 };
  assert.throws(() => runProject(parseProject(project)), /"tenure_min" must not exceed "tenure_max"/);
});
