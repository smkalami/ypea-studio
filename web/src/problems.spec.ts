// Every type of the problem library has its icon and sentence, and its project opens with the suggested solver.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { defaultSizes } from "../../engine/generators.ts";
import { parseProject } from "../../engine/project.ts";
import { generatedProject, importedProject, instancesOf, PROBLEM_TYPES } from "./problems.ts";
import { sameSetup, suggestFor } from "./suggest.ts";

test("the library holds its fifteen types, in the order of the gallery", () => {
  assert.deepEqual(PROBLEM_TYPES.map((p) => p.generator.name), [
    "Traveling Salesman", "Vehicle Routing", "Knapsack", "Assignment", "Graph Coloring",
    "Curve Fitting", "Bin Packing", "Facility Location", "Portfolio", "Job Shop Scheduling",
    "Quadratic Assignment", "Generalized Assignment", "N-Queens", "Hub Location", "Transportation",
  ]);
});

for (const p of PROBLEM_TYPES) {
  test(`${p.generator.name}: an icon, one short sentence, and a project that starts as the suggestion`, () => {
    assert.ok(p.icon && p.line.length <= 60, p.line);
    const project = parseProject(generatedProject(p.generator, defaultSizes(p.generator), 1));
    assert.ok(sameSetup(project.run, suggestFor(project)));
  });
}

test("every known instance belongs to a type of the gallery", () => {
  const types = new Set(PROBLEM_TYPES.map((p) => p.generator.id));
  for (const p of PROBLEM_TYPES) for (const r of instancesOf(p.generator.id)) assert.ok(types.has(r.type), r.id);
  assert.equal(PROBLEM_TYPES.reduce((n, p) => n + instancesOf(p.generator.id).length, 0), 11);
});

test("an imported TSPLIB file opens with the suggested solver, and a refused file says why", () => {
  const text = readFileSync(new URL("../../engine/fixtures/tsplib/euc.tsp", import.meta.url), "utf8");
  const project = parseProject(importedProject([{ name: "euc.tsp", text }]));
  assert.ok(sameSetup(project.run, suggestFor(project)));
  assert.throws(() => importedProject([{ name: "bad.tsp", text: text.replace("EUC_2D", "GEOM") }]), /bad\.tsp: the edge weight type "GEOM" is not supported/);
});

// generalized assignment, hub location and transportation fit none of the drawings, so they have none
const UNDRAWN = new Set(["gap", "hub_location", "transportation"]);

test("every type of the library with a drawing and every known instance draws its solution, with a legend under the drawing", async () => {
  const { solutionFigure } = await import("../../export/figures/build.ts");
  const { randomCandidate } = await import("../../engine/run.ts");
  const { INSTANCES } = await import("../../examples/instances/index.ts");
  const projects = [
    ...PROBLEM_TYPES.filter((p) => !UNDRAWN.has(p.generator.id)).map((p) => parseProject(generatedProject(p.generator, defaultSizes(p.generator), 1))),
    ...INSTANCES.map((r) => parseProject({ ...JSON.parse(readFileSync(new URL(`../../examples/instances/${r.id}.json`, import.meta.url), "utf8")), run: { method: "ga", settings: {}, budget: 10, seed: 1 } })),
  ];
  for (const p of PROBLEM_TYPES) assert.equal(generatedProject(p.generator, defaultSizes(p.generator), 1).view === undefined, UNDRAWN.has(p.generator.id), p.generator.id);
  for (const project of projects) {
    assert.ok(project.view, project.name);
    const drawn = solutionFigure(project, project.baseline?.solution ?? randomCandidate(project, 1));
    assert.ok(drawn && "figure" in drawn, project.name);
    // the figure ends with its legend: text below the lowest part of the plot
    assert.ok(drawn.figure.shapes.some((s) => s.kind === "text" && s.y > drawn.figure.height - 30), project.name);
  }
});
