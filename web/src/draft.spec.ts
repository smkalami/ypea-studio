// The rules of the screens that need no browser. Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import knapsack from "../../examples/knapsack.json" with { type: "json" };
import tsp from "../../examples/tsp.json" with { type: "json" };
import { METHODS } from "../../engine/methods/index.ts";
import { parseProject, type Project } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { checkProject } from "./protocol.ts";
import {
  blankProject, checksOf, DEFAULT_SETUP, definitionOf, experimentsOf, FIRST, KIND_OF, newExperimentId, percentChange, plainlyZero, projectFor,
  groupOf, partOf, problemOf, renameDefaults, setupName, tidy, toleranceChoice, unsuited, withExperiment, withoutExperiment,
} from "./draft.ts";

test("the tolerance list reads the two numbers of the project file", () => {
  assert.equal(toleranceChoice({}), "exact");
  assert.equal(toleranceChoice({ tolerance: 0, relative_tolerance: 0 }), "exact");
  assert.equal(toleranceChoice({ relative_tolerance: 0.001 }), "0.001");
  assert.equal(toleranceChoice({ tolerance: 0, relative_tolerance: 0.01 }), "0.01");
  assert.equal(toleranceChoice({ tolerance: 0.5 }), "fixed");
  // numbers that fit no entry of the list were typed by hand
  assert.equal(toleranceChoice({ relative_tolerance: 0.02 }), "both");
  assert.equal(toleranceChoice({ tolerance: 0.5, relative_tolerance: 0.01 }), "both");
  // text that is not a number yet is shown in its field, and is not taken for nothing
  assert.equal(toleranceChoice({ tolerance: "1." }), "fixed");

  for (const text of ["0", " 0.0 ", "-0", "0e3", ".0"]) assert.equal(plainlyZero(text), true, text);
  for (const text of ["", "  ", "0.5", "limit", "0 + 1", "sum(take) * 0"]) assert.equal(plainlyZero(text), false, text);
});

test("a result lists every constraint, on or off, and an older one lists those it has", () => {
  const sack = parseProject({ ...structuredClone(knapsack), constraints: [...knapsack.constraints, { name: "Few items", left: "sum(take)", op: "<=", right: "3", enabled: false }] });
  const best = runProject({ ...sack, run: { ...sack.run, budget: 200 } }).best;
  assert.deepEqual(checksOf(best).map((c) => [c.name, c.applied]), [["Total weight", true], ["Few items", false]]);
  const { checks, ...older } = best;
  assert.deepEqual(checksOf(older).map((c) => c.name), ["Total weight"]);
});

test("a blank project asks for a variable, and runs once it has one and an objective", () => {
  const blank = blankProject();
  // its experiment starts as the solver suggested for decimal numbers (suggest.spec.ts)
  assert.deepEqual(blank.run, { method: "cmaes", settings: {}, budget: 20000, seed: 1 });
  assert.deepEqual(checkProject(blank), [{ where: "variables", message: "Add at least one variable.", step: "Add a variable" }]);
  blank.variables.push({ name: "x", type: "real", shape: [], lb: 0, ub: 1 });
  assert.deepEqual(checkProject(blank), [{ where: "objective", message: "Write what to minimize or maximize, or use a preset.", step: "Write the objective" }]);
  blank.objective.source = "x";
  assert.deepEqual(checkProject(blank), []);
  // limits the wrong way round are said with the names of the fields, at the field of the lowest value
  blank.variables[0] = { name: "x", type: "real", shape: [], lb: 11, ub: 10 };
  assert.deepEqual(checkProject(blank), [{ where: "variable.0.lb", message: "Lowest value must be 10 or less." }]);
});

test("the run is the first experiment, and the others follow", () => {
  let project = parseProject(structuredClone(benchmark));
  // the old name "Quick run" of the examples shows as a name after the solver (owner decision 44)
  assert.deepEqual(experimentsOf(project), [{ id: FIRST, name: "PSO 1", method: "pso", settings: { w: 1, w_final: null, max_velocity: null }, budget: 20000, seed: 1 }]);
  assert.equal(setupName("pso", ["PSO 1", "GA 1"]), "PSO 2");
  // a default name follows a change of solver, and a name of the user's own stays
  const changed = withExperiment(project, { ...experimentsOf(project)[0], method: "ga" });
  assert.equal(experimentsOf(renameDefaults(project, changed))[0].name, "GA 1");
  const own = withExperiment(project, { ...experimentsOf(project)[0], name: "Mine" });
  assert.equal(experimentsOf(renameDefaults(own, withExperiment(own, { ...experimentsOf(own)[0], method: "ga" })))[0].name, "Mine");
  // a problem belongs to the page of its item, and the item to its group
  assert.deepEqual([partOf("variable.2.lb"), partOf("constraint.0"), partOf("data.1.column.0"), partOf("variables"), groupOf("variable.2"), groupOf("experiment.e2/run/1")], ["variable.2", "constraint.0", "data.1", "variables", "variables", "solvers"]);
  // a rename of the first experiment is stored in the run
  project = withExperiment(project, { ...experimentsOf(project)[0], name: "PSO quick run" });
  assert.equal(project.run.name, "PSO quick run");
  const id = newExperimentId(project);
  project = withExperiment(project, { ...DEFAULT_SETUP, id, name: "DE 20k", method: "de", seed: 7 });
  project = withExperiment(project, { ...DEFAULT_SETUP, id: newExperimentId(project), name: "Third" });
  assert.deepEqual(experimentsOf(project).map((e) => [e.id, e.name, e.method]), [["", "PSO quick run", "pso"], ["e2", "DE 20k", "de"], ["e3", "Third", "pso"]]);
  assert.deepEqual(checkProject(project), []);
  parseProject(structuredClone(project));

  // what an experiment runs is the project with that setup as its run, and nothing of the others
  const second = projectFor(project, experimentsOf(project)[1]);
  assert.deepEqual(second.run, { method: "de", settings: {}, budget: 20000, seed: 7, name: "DE 20k" });
  assert.equal("experiments" in second, false);
  assert.equal(runProject(parseProject(second)).method, "de");

  // a change of one experiment leaves the others alone
  project = withExperiment(project, { ...experimentsOf(project)[1], budget: 500 });
  assert.deepEqual(experimentsOf(project).map((e) => e.budget), [20000, 500, 20000]);
  // without the first, the next one becomes the run
  const promoted = withoutExperiment(project, FIRST);
  assert.deepEqual(experimentsOf(promoted).map((e) => [e.id, e.name]), [["", "DE 20k"], ["e3", "Third"]]);
  assert.equal(promoted.run.budget, 500);
  assert.deepEqual(experimentsOf(withoutExperiment(project, "e2")).map((e) => e.name), ["PSO quick run", "Third"]);
  // the only experiment stays
  assert.equal(experimentsOf(withoutExperiment(parseProject(structuredClone(benchmark)), FIRST)).length, 1);
});

test("a problem in the settings of an experiment is found by the check, and names the experiment", () => {
  const project: any = structuredClone(benchmark);
  project.experiments = [{ id: "a", name: "A", method: "de", settings: { w: 1 }, budget: 10, seed: 1 }, { id: "b", name: "B", method: "magic", settings: {}, budget: 10, seed: 1 }];
  project.run.settings = { w: -1 };
  assert.deepEqual(checkProject(project).map((i) => [i.where, i.message]), [
    ["experiment.", 'Particle Swarm Optimization: "w" must be a number from 0 to 10'],
    ["experiment.a", 'Differential Evolution has no setting "w"'],
    ["experiment.b", 'Unknown solver "magic".'],
  ]);
  project.experiments[0].budget = 0;
  assert.deepEqual(checkProject(project).map((i) => i.where), ["experiment.a"]);
  project.run.seed = -1;
  assert.deepEqual(checkProject(project).map((i) => i.where), ["experiment."]);
});

test("the definition changes with what a run uses, and with nothing else", () => {
  const project = parseProject(structuredClone(knapsack));
  const same = (change: (p: Project) => Project | void, expected: boolean) => {
    const copy = structuredClone(project);
    assert.equal(definitionOf(change(copy) ?? copy) === definitionOf(project), expected);
  };
  same((p) => void (p.name = "Other"), true);
  same((p) => void (p.description = "Other"), true);
  same((p) => void (p.run.name = "Other"), true);
  same((p) => withExperiment(p, { ...DEFAULT_SETUP, id: "e2", name: "More" }), true);
  same((p) => void (p.functions = ""), true);
  same((p) => ({ ...p, constraints: [...p.constraints!].map((c) => ({ unit: c.unit, right: c.right, op: c.op, left: c.left, name: c.name })) }), true);
  same((p) => void (p.run.seed = 2), false);
  same((p) => void (p.run.method = p.run.method === "pso" ? "ga" : "pso"), false);
  same((p) => void (p.constraints![0].right = "51"), false);
  same((p) => void (p.objective.source += " "), false);
  same((p) => void ((p.data![0] as any).columns[0].values[0] += 1), false);
});

test("every type of variable has a kind, and a solver warns about the kinds it does not suit", () => {
  assert.equal(Object.keys(KIND_OF).length, 11);
  assert.deepEqual([KIND_OF.fixed_row_sum, KIND_OF.integer, KIND_OF.binary_partition, KIND_OF.partition], ["real", "integer", "binary", "ordering"]);
  assert.deepEqual(unsuited(parseProject(structuredClone(knapsack)), "pso"), ["binary"]);
  assert.deepEqual(unsuited(parseProject(structuredClone(knapsack)), "ga"), []);
  assert.deepEqual(unsuited(parseProject(structuredClone(tsp)), "de"), ["ordering"]);
  assert.deepEqual(unsuited(parseProject(structuredClone(benchmark)), "pso"), []);
  assert.deepEqual(unsuited(parseProject(structuredClone(benchmark)), "magic"), []);
  // every solver runs on decimal numbers, except one that builds discrete solutions and says so before a run
  for (const method of Object.values(METHODS)) assert.ok(method.suits.includes("real") || method.discrete, method.id);
  // GRASP refuses decimal numbers, and the check says so before a run
  const real = { ...structuredClone(benchmark), run: { ...benchmark.run, method: "grasp", settings: {} } };
  assert.match(checkProject(real).map((issue) => issue.message).join(" "), /builds discrete solutions and does not support the decimal numbers/);
  assert.deepEqual(checkProject({ ...structuredClone(knapsack), run: { ...knapsack.run, method: "grasp", settings: {} } }), []);
});

test("a percent change is given only when it means something", () => {
  assert.equal(percentChange(50, 100), -50);
  assert.equal(percentChange(-150, -100), -50);
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(5, 0), undefined);
  assert.equal(percentChange(-5, 5), undefined);
  assert.equal(percentChange(0, 5), undefined);
  assert.equal(percentChange(NaN, 5), undefined);
  assert.equal(percentChange(5, Infinity), undefined);
});

test("a stored project comes back unchanged when it is sound, and repaired when it is not", () => {
  const project = parseProject(structuredClone(tsp));
  assert.equal(tidy(project), project);
  const blank = blankProject();
  assert.equal(tidy(blank), blank);
  for (const broken of [null, 7, [], {}, { variables: "x", data: [3, { kind: "columns" }, { kind: "matrix", values: 1 }], run: 5, experiments: [{}, { id: "a" }], constraints: [1] }]) {
    const repaired = tidy(broken);
    assert.ok(Array.isArray(repaired.variables) && typeof repaired.objective.source === "string" && typeof repaired.run.settings === "object");
    assert.ok(experimentsOf(repaired).every((e) => typeof e.id === "string" && typeof e.settings === "object"));
    assert.ok(repaired.data!.every((t) => (t.kind === "matrix" ? Array.isArray(t.values) : Array.isArray(t.columns))));
    // the check then says what is wrong, and does not throw
    assert.ok(checkProject(repaired).length > 0);
  }
});

test("a reference of one repeated value is resized to the new size of its variable, and keeps its stated objective only when the value agrees", async () => {
  const { resizedReference } = await import("./draft.ts");
  const base = { format: "ypea-studio-project", version: 1, name: "s", variables: [{ name: "x", type: "real", shape: [4], lb: -5, ub: 5 }], objective: { sense: "min", source: "sum(x * x)" }, constraints: [], data: [], run: { method: "pso", settings: {}, budget: 100, seed: 1 } };
  const kept = resizedReference({ ...base, reference: { objective: 0, solution: { x: [0, 0] } } } as never)!;
  assert.deepEqual([kept.reference.solution, kept.reference.objective, kept.sizes, kept.objectiveKept], [{ x: [0, 0, 0, 0] }, 0, [4], true]);
  const changed = resizedReference({ ...base, reference: { objective: 2, solution: { x: [1, 1] } } } as never)!;
  assert.deepEqual([changed.reference.solution, changed.reference.objective, changed.objectiveKept], [{ x: [1, 1, 1, 1] }, undefined, false]);
  // values that differ are not repeated
  assert.equal(resizedReference({ ...base, reference: { solution: { x: [0, 1] } } } as never), undefined);
});

test("a vector and a number are kept as they are, and are not repaired into columns", async () => {
  const { tidy } = await import("./draft.ts");
  const data = [{ name: "w", kind: "vector", values: [1, 2] }, { name: "r", kind: "number", value: 0.5 }];
  assert.deepEqual(tidy({ name: "p", variables: [], data, objective: {}, run: {} }).data, data);
});

test("a solver that starts from the baseline needs one, and says so on its own page", () => {
  const withStart = { ...structuredClone(knapsack), run: { ...knapsack.run, settings: { x0: "baseline" } } } as Record<string, unknown>;
  assert.ok(withStart.baseline, "the example has a baseline");
  assert.deepEqual(checkProject(withStart), []);
  delete withStart.baseline;
  assert.deepEqual(checkProject(withStart).map((i) => i.where), ["experiment."]);
  assert.match(checkProject(withStart)[0].message, /"x0"/);
  // a baseline that no longer fits has its own problem and fix, and the start adds nothing to it
  const stale = { ...structuredClone(knapsack), run: { ...knapsack.run, settings: { x0: "baseline" } }, baseline: { label: "Old", solution: { nothing: 1 } } };
  assert.deepEqual(checkProject(stale).map((i) => i.where), ["baseline"]);
});

test("the start from the baseline is kept through the project file, the list of solvers and a run's project", () => {
  const project = parseProject(structuredClone(knapsack));
  const [first] = experimentsOf(project);
  const second = { ...first, id: newExperimentId(project), name: "GA 2", settings: { ...first.settings, x0: "baseline" } };
  const saved = tidy(JSON.parse(JSON.stringify(withExperiment(project, second))));
  const back = experimentsOf(parseProject(saved)).find((e) => e.id === second.id)!;
  assert.equal(back.settings.x0, "baseline");
  assert.equal(projectFor(saved, back).run.settings.x0, "baseline");
  assert.equal(runProject(projectFor(saved, back)).settings.x0, "baseline");
});

test("the problem of a project is worked out once per project object, without its setup", () => {
  const p = parseProject(benchmark);
  const text = problemOf(p);
  assert.equal(problemOf(p), text);
  assert.equal(text, definitionOf({ ...p, run: undefined } as unknown as Project));
  // another setup is the same problem, and another objective is another one
  assert.equal(problemOf({ ...p, run: { ...p.run, budget: 7 } }), text);
  assert.notEqual(problemOf({ ...p, objective: { ...p.objective!, source: `${p.objective!.source} + 1` } }), text);
});
