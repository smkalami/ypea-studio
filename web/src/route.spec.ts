import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRoute, parseRoute } from "./route.ts";

test("an address names the start page, a project, or one part of a project", () => {
  for (const route of [{}, { example: "knapsack" }, { project: "a-b" }, { project: "a-b", part: "variables" }, { project: "a-b", part: "experiment." }, { project: "a-b", part: "experiment.e 2/x" }]) {
    assert.deepEqual(parseRoute(formatRoute(route)), route, formatRoute(route));
  }
  assert.equal(formatRoute({ project: "a", part: "experiment.e2" }), "#/project/a/solver/e2");
  // the first setup has an empty id, so its address names it, and its runs carry that name too (never "solver//run/1")
  assert.equal(formatRoute({ project: "a", part: "experiment." }), "#/project/a/solver/~first");
  // pages of the tree: an item, the runs, a run, the experiments and a kept experiment
  for (const part of ["variable.2", "runs", "run.7", "comparisons", "comparison.4"]) {
    assert.deepEqual(parseRoute(formatRoute({ project: "a", part })), { project: "a", part });
  }
  // the addresses say runs and experiments (owner decision 54); inside the app a kept experiment keeps the key of a comparison
  assert.equal(formatRoute({ project: "a", part: "runs" }), "#/project/a/runs");
  assert.equal(formatRoute({ project: "a", part: "run.7" }), "#/project/a/run/7");
  assert.equal(formatRoute({ project: "a", part: "comparisons" }), "#/project/a/experiments");
  assert.equal(formatRoute({ project: "a", part: "comparison.4" }), "#/project/a/experiment.4");
  assert.deepEqual(parseRoute("#/project/a/run/7"), { project: "a", part: "run.7" });
  assert.deepEqual(parseRoute("#/project/a/experiments"), { project: "a", part: "comparisons" });
  assert.deepEqual(parseRoute("#/project/a/experiment.4"), { project: "a", part: "comparison.4" });
  // the address of a kept experiment is never taken for a solver's page, whose key starts with "experiment."
  assert.notEqual(parseRoute("#/project/a/experiment.4")!.part, "experiment.4");
  // addresses of earlier versions still open the same pages: the first solver, a run by its number inside its solver, the comparisons
  assert.deepEqual(parseRoute("#/project/a/solver"), { project: "a", part: "experiment." });
  assert.deepEqual(parseRoute("#/project/a/solver//run/3"), { project: "a", part: "experiment./run/3" });
  assert.deepEqual(parseRoute("#/project/a/solver/~first/run/3"), { project: "a", part: "experiment./run/3" });
  assert.deepEqual(parseRoute("#/project/a/solver/e2/run/1"), { project: "a", part: "experiment.e2/run/1" });
  assert.deepEqual(parseRoute("#/project/a/comparisons"), { project: "a", part: "comparisons" });
  assert.deepEqual(parseRoute("#/project/a/comparison.4"), { project: "a", part: "comparison.4" });
  assert.deepEqual(parseRoute(""), {});
  assert.deepEqual(parseRoute("#/nothing/here"), {});
  assert.deepEqual(parseRoute("#/project/%E0%A4%A"), {});
  // an anchor of the page is not an address of the app
  assert.equal(parseRoute("#root"), undefined);
});
