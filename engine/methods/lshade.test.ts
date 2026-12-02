import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { lshade } from "./lshade.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/lshade.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`L-SHADE follows ypea's LSHADE bit for bit: ${name}`, () => assertSameTrace(name, lshade));

test("L-SHADE with default settings converges on the sphere", () => {
  METHODS.lshade = lshade;
  const project = structuredClone(runs[0].project);
  project.run = { method: "lshade", settings: {}, budget: 20000, seed: 1 };
  const result = runProject(parseProject(project));
  assert.ok(result.best.objective < 1e-5, `best objective ${result.best.objective}`);
});

test("L-SHADE refuses a first population below the last one", () => {
  METHODS.lshade = lshade;
  const project = structuredClone(runs[0].project);
  project.run = { method: "lshade", settings: { pop_size: 5, min_pop_size: 6 }, budget: 100, seed: 1 };
  assert.throws(() => runProject(parseProject(project)), /"pop_size" must be at least "min_pop_size"/);
});
