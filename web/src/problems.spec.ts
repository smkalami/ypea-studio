// Every type of the problem library has its icon and sentence, and its project opens with the suggested solver.

import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSizes } from "../../engine/generators.ts";
import { parseProject } from "../../engine/project.ts";
import { generatedProject, PROBLEM_TYPES } from "./problems.ts";
import { sameSetup, suggest } from "./suggest.ts";

test("the library holds its ten types, in the order of the gallery", () => {
  assert.deepEqual(PROBLEM_TYPES.map((p) => p.generator.name), [
    "Traveling Salesman", "Vehicle Routing", "Knapsack", "Assignment", "Graph Coloring",
    "Curve Fitting", "Bin Packing", "Facility Location", "Portfolio", "Job Shop Scheduling",
  ]);
});

for (const p of PROBLEM_TYPES) {
  test(`${p.generator.name}: an icon, one short sentence, and a project that starts as the suggestion`, () => {
    assert.ok(p.icon && p.line.length <= 60, p.line);
    const project = parseProject(generatedProject(p.generator, defaultSizes(p.generator), 1));
    assert.ok(sameSetup(project.run, suggest(project.variables)));
  });
}
