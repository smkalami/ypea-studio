// The helper worker's side of the protocol: the check of a project, the test of a candidate,
// and the time limit. Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import assignment from "../../examples/assignment.json" with { type: "json" };
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import knapsack from "../../examples/knapsack.json" with { type: "json" };
import linefit from "../../examples/linefit.json" with { type: "json" };
import pid from "../../examples/pid.json" with { type: "json" };
import tsp from "../../examples/tsp.json" with { type: "json" };
import vrp from "../../examples/vrp.json" with { type: "json" };
import { ask, checkProject, forDraw, handleHelp, handleRun, type HelpRequest, locate, type RunMessage, tooLong, type WorkerLike } from "./protocol.ts";

test("every worked example passes the check", () => {
  for (const example of [benchmark, linefit, knapsack, tsp, assignment]) {
    assert.deepEqual(handleHelp({ type: "check", project: example }), { type: "checked", issues: [] });
  }
});

test("a language problem names its field, line and column, and every field shows its own", () => {
  const project: any = structuredClone(knapsack);
  project.objective.source = "sum(value * take";
  project.constraints.push({ name: "Count", left: "sum(take)", op: ">=", right: "few" });
  project.constraints[0].left = "sum(weight *\n   nothing)";
  const issues = checkProject(project);
  assert.deepEqual(issues.map((i) => [i.where, i.line]), [["objective", 1], ["constraint.0.left", 2], ["constraint.1.right", 1]]);
  assert.ok(issues.every((i) => i.column! >= 1 && !/^In /.test(i.message)));
  assert.match(issues[2].message, /few/);
  // the project given to the check is not changed by it
  assert.equal(project.objective.source, "sum(value * take");

  // a problem in the functions is one problem, with its line
  const withFunctions: any = structuredClone(knapsack);
  withFunctions.functions = "def total(a):\n    return sum(a)\n\ndef broken(a):\n    try:\n        return 1\n";
  const [only, ...rest] = checkProject(withFunctions);
  assert.deepEqual([only.where, only.line, rest.length], ["functions", 5, 0]);

  // a problem in the function that the objective is written as names the Objective, at its line in that function (S6.2),
  // and a problem in another function is counted at its line in Functions, which does not show the objective's function
  const onObjective: any = structuredClone(knapsack);
  onObjective.functions = "def objective(take):\n    total = 0\n    try:\n        return 1\n";
  onObjective.objective.source = "objective(take)";
  assert.deepEqual(checkProject(onObjective).map((i) => [i.where, i.line]), [["objective", 3]]);
  onObjective.functions = "def objective(take):\n    return sum(take)\n\ndef helper(a):\n    try:\n        return 1\n";
  assert.deepEqual(checkProject(onObjective).map((i) => [i.where, i.line]), [["functions", 2]]);

  // the expression of the drawing is code too
  const fit: any = structuredClone(linefit);
  fit.view.expression = "offset + gain";
  assert.deepEqual(checkProject(fit).map((i) => i.where), ["view"]);
});

test("a drawing or a stored solution that no longer fits does not hide the expressions that lost the same name", () => {
  // a variable is removed: the baseline and the known solution still hold it, and the objective and the drawing still use it
  const fit: any = structuredClone(linefit);
  fit.variables.pop();
  const found = checkProject(fit);
  assert.deepEqual(found.map((i) => i.where), ["baseline", "reference", "objective", "view"]);
  assert.match(found[0].message, /^"baseline\.solution": it must give a value for every variable/);
  assert.match(found[2].message, /^The name "gain" is not known\./);
  assert.ok(found.every((i) => !i.message.startsWith("Project file")));
  // a column is removed: the drawing names it, and the constraint that uses it shows its own problem too
  const sack: any = structuredClone(knapsack);
  sack.data[0].columns.shift();
  assert.deepEqual(checkProject(sack).map((i) => [i.where, i.message.slice(0, 31)]), [
    ["view", '"view.size" must be the name of'],
    ["constraint.0.left", 'The name "weight" is not known.'],
  ]);
  // the project given to the check keeps its drawing and its stored solutions
  assert.ok(fit.baseline && fit.reference && fit.view && sack.view);
  // any other problem of the file is still the only one that is said
  const broken: any = structuredClone(linefit);
  broken.variables.pop();
  broken.version = 9;
  assert.deepEqual(checkProject(broken).map((i) => i.where), ["overview"]);
});

test("a problem of the project file is placed on the part of the editor it belongs to", () => {
  const where = (example: object, change: (p: any) => void) => {
    const p: any = structuredClone(example);
    change(p);
    const issues = checkProject(p);
    assert.equal(issues.length, 1);
    assert.ok(!issues[0].message.startsWith("Project file"));
    return issues[0].where;
  };
  assert.equal(where(linefit, (p) => (p.variables[1].lb = "low")), "variable.1.lb");
  // limits the wrong way round are put at the field of the lowest value (actions J1.4)
  assert.equal(where(linefit, (p) => (p.variables[1].ub = -1)), "variable.1.lb");
  assert.equal(where(linefit, (p) => (p.variables[1].name = "voltage")), "variable.1.name");
  assert.equal(where(linefit, (p) => (p.variables[0].name = "sum")), "variable.0.name");
  assert.equal(where(linefit, (p) => (p.variables[0].name = "my offset")), "variable.0.name");
  assert.equal(where(linefit, (p) => (p.variables[1].name = "offset")), "variable.1.name");
  assert.equal(where(linefit, (p) => (p.data[0].columns[1].name = "voltage")), "data.0.column.1");
  assert.equal(where(linefit, (p) => (p.data[0].columns[1].name = "")), "data.0.column.1");
  assert.equal(where(linefit, (p) => (p.data[0].name = "class")), "data.0");
  assert.equal(where(linefit, (p) => p.data[0].columns[1].values.pop()), "data.0");
  assert.equal(where(linefit, (p) => (p.data[0].columns[1].values[0] = "x")), "data.0.column.1");
  assert.equal(where(linefit, (p) => (p.data[0].columns[0].unit = 1)), "data.0.column.0");
  assert.equal(where(linefit, (p) => (p.objective.unit = 5)), "objective");
  assert.equal(where(linefit, (p) => (p.baseline.solution.gain = 500)), "baseline");
  assert.equal(where(linefit, (p) => (p.reference = { objective: "0" })), "reference");
  assert.equal(where(linefit, (p) => (p.view.x = "offset")), "view");
  assert.equal(where(linefit, (p) => (p.run.budget = 1.5)), "experiment.");
  assert.equal(where(linefit, (p) => (p.experiments = [{ id: "e2", name: "More", method: "de", settings: {}, budget: 10, seed: "1" }])), "experiment.e2");
  assert.equal(where(knapsack, (p) => (p.constraints[0].tolerance = 1)), "constraint.0");
  assert.equal(where(knapsack, (p) => (p.variables[0].type = "magic")), "variable.0");
  assert.equal(where(knapsack, (p) => (p.version = 9)), "overview");
  assert.equal(locate("something new", null), "overview");
});

test("a candidate is tested and a random one is drawn, with messages for the user", () => {
  const tested = handleHelp({ type: "test", project: linefit, solution: { offset: 1, gain: 2 } });
  assert.ok(tested.type === "tested");
  assert.equal(tested.curve!.length, 12);
  assert.deepEqual([tested.curve![0], tested.curve![11]], [2, 10]);
  assert.ok(tested.inspection.objective > 1000 && tested.inspection.feasible);
  assert.deepEqual(structuredClone(tested), tested);

  const all = handleHelp({ type: "test", project: knapsack, solution: { take: new Array(20).fill(1) } });
  assert.ok(all.type === "tested" && !("curve" in all));
  assert.equal(all.inspection.constraints[0].satisfied, false);
  assert.deepEqual(handleHelp({ type: "test", project: knapsack, solution: { take: [1] } }), { type: "error", message: '"take" must be a list of 20 numbers' });
  assert.deepEqual(handleHelp({ type: "test", project: { format: "no" }, solution: {} }), { type: "error", message: 'Project file: "format" must be "ypea-studio-project"' });

  const drawn = handleHelp({ type: "random", project: tsp, seed: 5 });
  assert.ok(drawn.type === "candidate");
  assert.deepEqual(drawn, handleHelp({ type: "random", project: tsp, seed: 5 }));
  assert.equal(new Set(drawn.solution.route as number[]).size, 30);
});

test("a run of a line fit carries the fitted line with its progress and its result", () => {
  const collect = (project: unknown) => {
    const messages: RunMessage[] = [];
    handleRun({ type: "run", project }, (m) => messages.push(m), 0);
    return messages;
  };
  assert.ok(collect(linefit).every((m) => m.type !== "error" && m.curve?.length === 12));
  assert.ok(collect(benchmark).every((m) => !("curve" in m)));
});

test("details: once in the result of a run and in a test, never in progress, and an error in it stops neither (owner decision 55)", () => {
  const project: any = structuredClone(pid);
  project.run.budget = 60;
  const messages: RunMessage[] = [];
  handleRun({ type: "run", project }, (m) => messages.push(m), 0);
  const result = messages.at(-1)!;
  assert.ok(result.type === "result" && result.details && "details" in result.details);
  assert.deepEqual(result.details.details.map((d) => d.name), ["Overshoot (%)", "Rise time to 90% (s)", "Settling time to within 2% (s)", "ITAE", "Step response against time (s)"]);
  // the step response is a pair (t, y): time in seconds, one value every 0.01 s, and the output (owner decision 69)
  const [time, output] = result.details.details[4].value as [number[], number[]];
  assert.deepEqual([time.length, output.length, time[0], time[1], time.at(-1)], [2002, 2002, 0, 0.01, 20.01]);
  assert.ok(messages.slice(0, -1).every((m) => !("details" in m)));
  // a quiet run of an experiment carries none
  const quiet: RunMessage[] = [];
  handleRun({ type: "run", project, quiet: true }, (m) => quiet.push(m), 0);
  assert.ok(quiet.length === 1 && quiet[0].type === "result" && !("details" in quiet[0]));

  const tested = handleHelp({ type: "test", project, solution: pid.baseline.solution });
  assert.ok(tested.type === "tested" && tested.details && "details" in tested.details);
  assert.deepEqual(structuredClone(tested), tested);
  // a project without details carries nothing
  const plain = handleHelp({ type: "test", project: linefit, solution: { offset: 1, gain: 2 } });
  assert.ok(plain.type === "tested" && !("details" in plain));

  // an error while details runs: the run and the test still give their result, with the error and its line in place of the details
  const failing: any = structuredClone(project);
  failing.functions += "\ndef unused(a):\n    return a\n";
  failing.functions = failing.functions.replace("        output[k] = x3\n", "        output[k + 1] = x3\n");
  const ran: RunMessage[] = [];
  handleRun({ type: "run", project: failing }, (m) => ran.push(m), 0);
  const last = ran.at(-1)!;
  assert.ok(last.type === "result" && last.details && "error" in last.details);
  assert.match(last.details.error, /out of range/);
  assert.equal(last.details.field, "details");
  assert.equal(failing.functions.split("\n")[last.details.line! - 1].trim(), "output[k + 1] = x3");
  assert.deepEqual(checkProject(failing), []);

  // a problem in the text of details is a problem of the functions, at its line
  const wrong: any = structuredClone(project);
  wrong.functions = wrong.functions.replace("\"ITAE\": simulate(kp, ki, kd, 0)", "\"ITAE\": output > 1");
  const [issue] = checkProject(wrong);
  assert.equal(issue.where, "functions");
  assert.match(issue.message, /truth value/);
  const tried = handleHelp({ type: "test", project: wrong, solution: pid.baseline.solution });
  assert.ok(tried.type === "tested" && tried.details && "error" in tried.details && /truth value/.test(tried.details.error));
});

test("try: an expression for one candidate gives a number, a list or a table, or its error with the line (owner decision 55)", () => {
  const tried = (project: unknown, solution: any, expression: string) => {
    const reply = handleHelp({ type: "try", project, solution, expression });
    assert.equal(reply.type, "tried");
    // the reply crosses to the page, so it must survive a copy
    assert.deepEqual(structuredClone(reply), reply);
    return (reply as Extract<typeof reply, { type: "tried" }>).outcome;
  };
  const line = linefit.baseline.solution;
  assert.deepEqual(tried(linefit, line, "offset + gain"), { value: 24, shape: "number" });
  // a comparison gives a truth value, which counts as 1 or 0
  assert.deepEqual(tried(linefit, line, "gain > 30"), { value: 0, shape: "number" });
  const fitted = tried(linefit, line, "offset + gain * voltage");
  assert.ok("value" in fitted && fitted.shape === "list");
  assert.deepEqual(fitted.value, linefit.data[0].columns![0].values.map((v: number) => 24 * v));
  const table = tried(assignment, { task: [0, 1, 2, 3, 4, 5, 6, 7] }, "cost");
  assert.ok("value" in table && table.shape === "table" && (table.value as number[][]).length === 8);
  // a partition is shown as its groups
  assert.deepEqual(tried(vrp, vrp.baseline.solution, "routes"), { value: vrp.baseline.solution.routes, shape: "groups" });

  // text outside the language: the error is in the expression, at its line and column
  assert.deepEqual(tried(linefit, line, "offset +\n"), { error: "Expected a value here, but found the end of the line.", field: "the expression to try", line: 1, column: 9 });
  assert.match((tried(linefit, line, "details(offset)") as { error: string }).error, /"details" is not known/);
  // an error while a function runs names the function and its line in the functions
  const withHelper: any = { ...structuredClone(linefit), functions: "def at(a):\n    return a[50]\n" };
  const failed = tried(withHelper, line, "at(voltage)");
  assert.ok("error" in failed && /out of range/.test(failed.error));
  assert.deepEqual([failed.field, failed.line], ["at", 2]);
  // an unfinished objective does not stop it, and a candidate of other variables is refused in words
  assert.deepEqual(tried({ ...structuredClone(linefit), objective: { sense: "min", source: "" } }, line, "gain"), { value: 24, shape: "number" });
  assert.match((tried(linefit, { offset: 0 }, "gain") as { error: string }).error, /^This candidate does not fit the variables as they are now: /);

  // the random candidate of Try It is drawn while the objective is unfinished and the functions are wrong, also with several objectives and a reference point
  const draw = (project: any) => handleHelp({ type: "random", project: forDraw(project), seed: 7 });
  const unfinished: any = { ...structuredClone(linefit), objective: { sense: "min", source: "" }, functions: "def f(:\n" };
  assert.deepEqual(draw(unfinished), handleHelp({ type: "random", project: linefit, seed: 7 }));
  const { objective, ...single }: any = structuredClone(benchmark);
  const several = { ...single, objectives: [{ name: "f1", sense: "min", source: "" }, { name: "f2", sense: "max", source: "sum(x)" }], ref_point: [1, 2], run: { ...single.run, method: "nsga2", settings: {} } };
  delete several.reference;
  assert.equal(draw(several).type, "candidate");
});

test("an answer in time is passed on, and the worker is ended", async () => {
  let ended = 0;
  const worker: WorkerLike = {
    onmessage: null, onerror: null, terminate: () => ended++,
    postMessage(request) {
      setTimeout(() => this.onmessage!({ data: handleHelp(request as any) }), 5);
    },
  };
  assert.deepEqual(await ask(worker, { type: "check", project: benchmark }, 1000), { type: "checked", issues: [] });
  assert.equal(ended, 1);

  const failing: WorkerLike = {
    onmessage: null, onerror: null, terminate: () => ended++,
    postMessage() {
      setTimeout(() => this.onerror!({ message: "It broke." }), 5);
    },
  };
  assert.deepEqual(await ask(failing, { type: "check", project: benchmark }, 1000), { type: "error", message: "The check could not run. It broke." });
  assert.equal(ended, 2);
});

test("the time limit counts from the moment the helper has loaded, so a slow load is not blamed on the code", async () => {
  let ended = 0;
  const slow: WorkerLike = {
    onmessage: null, onerror: null, terminate: () => void ended++,
    // the script takes 300 ms to load, then the check itself 100 ms: more than the limit of 200 ms in all, but within it after the load
    postMessage(request) {
      setTimeout(() => this.onmessage!({ data: { type: "started" } }), 300);
      setTimeout(() => this.onmessage!({ data: handleHelp(request as HelpRequest) }), 400);
    },
  };
  const reply = await ask(slow, { type: "check", project: benchmark }, 200);
  assert.equal(reply.type, "checked");
  assert.equal(ended, 1);
});

test("code that never ends is stopped at the time limit, by ending a real worker", async () => {
  // a real thread that takes the request, says so as the helper does, and loops so that nothing but terminate() can stop it
  const thread = new Worker(`const { parentPort } = require("node:worker_threads"); parentPort.on("message", () => { parentPort.postMessage({ type: "started" }); for (;;) {} });`, { eval: true });
  let exited = false;
  const gone = new Promise<void>((resolve) => thread.once("exit", () => resolve(void (exited = true))));
  await new Promise((resolve) => thread.once("online", resolve));
  const worker: WorkerLike = { onmessage: null, onerror: null, terminate: () => thread.terminate(), postMessage: (message) => thread.postMessage(message) };
  thread.on("message", (data) => worker.onmessage?.({ data }));
  const started = performance.now();
  const reply = await ask(worker, { type: "check", project: benchmark }, 200);
  const took = performance.now() - started;
  assert.deepEqual(reply, { type: "error", message: tooLong(200) });
  assert.match(tooLong(200), /stopped after 0.2 seconds/);
  assert.ok(took >= 190 && took < 2000, `${took} ms`);
  await gone;
  assert.ok(exited);
});
