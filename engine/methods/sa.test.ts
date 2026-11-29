import assert from "node:assert/strict";
import { test } from "node:test";
import { sa } from "./sa.ts";
import { assertSameTrace, readTrace, runTrace } from "./parity.ts";

const RUNS = [
  "sa_sphere",
  "sa_rosenbrock",
  "sa_sphere_classic",
  "sa_sphere_max",
  "sa_rosenbrock_flat",
  "sa_sphere_pool",
  "sa_rosenbrock_pool",
  "sa_sphere_classic_pool",
  "sa_sphere_max_pool",
  "sa_rosenbrock_flat_pool",
];

for (const name of RUNS) test(`${name} follows ypea's SA bit for bit`, () => assertSameTrace(name, sa));

test("SA with default settings converges on the sphere", () => {
  const trace = readTrace("sa_sphere");
  const project = trace.project as { run: { settings: object; budget: number } };
  project.run.settings = {};
  project.run.budget = 20000;
  // measured here with seeds 1 to 8: between 0.18 and 0.32, because the default final temperature is 1
  assert.ok(runTrace(trace, sa).best.objective < 2);
});
