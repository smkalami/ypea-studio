import assert from "node:assert/strict";
import { test } from "node:test";
import { barStatus } from "./status.ts";

const fresh = { status: "Best feasible solution found", outcome: "found" as const, objective: "617 $", stale: false };

test("an experiment never shows the outcome of another one", () => {
  // A ran and finished, then B is shown: B has no result
  const b = barStatus({ id: "e2", name: "B", run: { state: "done", id: "" }, other: "A" });
  assert.equal(b.kind, "ready");
  assert.equal(b.text, 'Ready. No runs yet. The run of "A" has finished.');
  // back on A: its own outcome
  assert.equal(barStatus({ id: "", name: "A", run: { state: "done", id: "" }, result: fresh }).text, "Run finished. Best feasible solution found. Objective 617 $.");
  // a failure of A is said on B as A's
  assert.match(barStatus({ id: "e2", name: "B", run: { state: "error", id: "", message: "It broke." }, other: "A" }).text, /^Ready\. No runs yet\. The run of "A" failed\. It broke\.$/);
});

test("a problem of the project comes before a past success", () => {
  const s = barStatus({ id: "", name: "A", run: { state: "done", id: "" }, result: fresh, blocked: { part: "Objective", message: 'The name "missing" is not known.' } });
  assert.deepEqual(s, { kind: "blocked", text: 'Fix Objective to run. The name "missing" is not known.' });
  // but not before a run that is going on, which started from a definition that could run
  assert.equal(barStatus({ id: "", name: "A", run: { state: "running", id: "" }, blocked: { part: "Objective", message: "x" } }).kind, "running");
  // a blank project is guided to its next step, not told to fix something
  assert.deepEqual(barStatus({ id: "", name: "A", run: { state: "idle" }, blocked: { part: "Variables", message: "Add at least one variable.", step: "Add a variable" } }), { kind: "step", text: "Add a variable to run." });
});

test("completion and feasibility are said apart, and an earlier definition is named", () => {
  const none = { status: "No feasible solution found", outcome: "infeasible" as const, objective: "640 $", stale: false };
  assert.deepEqual(barStatus({ id: "", name: "A", run: { state: "done", id: "" }, result: none }), { kind: "infeasible", text: "Run finished. No feasible solution found. Objective 640 $." });
  // a run whose objective was never finite is no success, and is said in the color of an error (S10.1)
  const never = { status: "No finite objective value was found", outcome: "not finite" as const, objective: "Infinity kPa^2", stale: false };
  assert.deepEqual(barStatus({ id: "", name: "A", run: { state: "done", id: "" }, result: never }), { kind: "error", text: "Run finished. No finite objective value was found. Objective Infinity kPa^2." });
  assert.equal(barStatus({ id: "", name: "A", run: { state: "idle" }, result: fresh }).text, "Ready. Last run: Best feasible solution found.");
  assert.equal(barStatus({ id: "", name: "A", run: { state: "done", id: "" }, result: { ...fresh, stale: true } }).kind, "stale");
  assert.equal(barStatus({ id: "", name: "A", run: { state: "idle" } }).text, "Ready. No runs yet.");
});

test("a cancelled run says whether an earlier result is still there", () => {
  assert.equal(barStatus({ id: "", name: "A", run: { state: "cancelled", id: "" } }).text, "Run cancelled. Nothing was kept from it.");
  assert.equal(barStatus({ id: "", name: "A", run: { state: "cancelled", id: "" }, result: fresh }).text, "Run cancelled. Nothing was kept from it. The earlier result is kept.");
});
