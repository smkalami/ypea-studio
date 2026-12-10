// ypea's rule "penalty" (Problem(constraints="penalty", penalty=...)): solutions are compared by f + penalty * v
// first, then by the violation. Each comparison path has a seeded ypea run in spec/parity/methods/penalty.json: a
// sorting solver (GA), pairwise ones (DE, PSO), the local searches (SA, hill climbing, Tabu Search), a memetic run, a
// Sequence, and the solvers of several objectives. With one objective the best feasible solution (ypea's
// best_feasible) and its trace must match too.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { METHODS } from "./index.ts";
import { assertSameFront, assertSameTrace, readTrace, runTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/penalty.json", import.meta.url), "utf8"));

for (const { name, project } of runs) {
  const method = METHODS[project.run.method];
  test(`The rule "penalty" follows ypea bit for bit: ${name}`, () => (project.objectives ? assertSameFront(name, method) : assertSameTrace(name, method)));
}

test("Under the rule \"penalty\" the best may break a constraint while the best feasible solution does not", () => {
  const result = runTrace(readTrace("penalty_ga"), METHODS.ga);
  assert.ok(!("front" in result));
  assert.equal(result.best.feasible, false);
  assert.equal(result.bestFeasible!.feasible, true);
  // the status speaks of the best feasible solution, which the numbers of a run report
  assert.equal(result.status, "Best feasible solution found");
  assert.equal(result.history.bestFeasible!.at(-1), result.bestFeasible!.objective);
});
