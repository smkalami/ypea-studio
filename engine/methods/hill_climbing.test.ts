import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { hillClimbing } from "./hill_climbing.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/hill_climbing.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Hill Climbing follows ypea's HillClimbing bit for bit: ${name}`, () => assertSameTrace(name, hillClimbing));

test("Hill Climbing without restarts stops at a local optimum, before the budget ends", () => {
  METHODS.hill_climbing = hillClimbing;
  const { project } = runs.find((r: any) => r.name === "hill_climbing_steps_no_restart");
  const result = runProject(parseProject(structuredClone(project)));
  assert.ok(result.evaluations.used < result.evaluations.budget, `${result.evaluations.used} evaluations`);
});

test("Hill Climbing refuses a smallest step above the step", () => {
  METHODS.hill_climbing = hillClimbing;
  const project = structuredClone(runs[0].project);
  project.run.settings = { step: 0.01, step_min: 0.1 };
  assert.throws(() => runProject(parseProject(project)), /"step_min" must not exceed "step"/);
});
