import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { METHODS } from "./methods/index.ts";
import { parseProject } from "./project.ts";
import { runProject, testCandidate } from "./run.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

test("every method gives the population it keeps, and asking for it changes nothing else", () => {
  // a solver that builds discrete solutions only (GRASP) runs on the knapsack
  const real = parseProject(read("../examples/benchmark.json")), discrete = parseProject(read("../examples/knapsack.json"));
  // a solver for several objectives runs on two
  const multi = parseProject({ ...read("../examples/benchmark.json"), objective: undefined, reference: undefined, objectives: [{ name: "a", sense: "min", source: "x[0]" }, { name: "b", sense: "max", source: "-(x[1] * x[1])" }] });
  for (const id of Object.keys(METHODS)) {
    const base = METHODS[id].objectives === "multi" ? multi : METHODS[id].suits.includes("real") ? real : discrete;
    const project = { ...base, run: { ...base.run, method: id, settings: {}, budget: 600 } };
    const plain = runProject(project);
    const { population, timeMs, ...rest } = runProject(project, { population: true });
    assert.deepEqual({ ...rest, timeMs: 0 }, { ...plain, timeMs: 0 }, id);
    assert.ok(population && population.length > 0, id);
    if ("front" in plain) {
      for (const m of population) assert.equal(m.objectives!.length, 2, id);
      continue;
    }
    for (const m of population) {
      assert.equal(m.codes.length, plain.best.codes.length, id);
      assert.deepEqual(Object.keys(m.solution), Object.keys(plain.best.solution), id);
      assert.ok(m.rank >= 0 && m.rank < population.length, id);
    }
    // the best member of what the method keeps is never better than the best of the run
    const top = population.filter((m) => m.rank === 0)[0];
    assert.ok(project.objective!.sense === "min" ? top.objective >= plain.best.objective : top.objective <= plain.best.objective, id);
  }
});

test("each member's decoded values give back its objective and its feasibility", () => {
  for (const name of ["benchmark", "tsp", "knapsack", "dispatch"]) {
    const base = parseProject(read(`../examples/${name}.json`));
    for (const method of ["ga", "pso", "nelder_mead"]) {
      const project = { ...base, run: { ...base.run, method, settings: {}, budget: 2000 } };
      const { population } = runProject(project, { population: true });
      for (const m of population!) {
        if (!Number.isFinite(m.violation)) continue;
        const seen = testCandidate(project, m.solution);
        assert.equal(seen.objective, m.objective, `${name} ${method}`);
        assert.equal(seen.feasible, m.violation === 0, `${name} ${method}`);
      }
    }
  }
});
