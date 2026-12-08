// Stored results: the runs of each experiment, and the guard against results that an older
// build stored. Run from web/ with `npm test`.

import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import { parseProject } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { DETACHED, deleteProject, deleteResult, deleteRun, LARGE_POPULATION, loadAllRuns, loadResult, loadResults, loadRuns, moveRuns, pinRun, readResult, RESULT_VERSION, runOfOldPage, RUNS_KEPT, saveProject, saveResult } from "./storage.ts";

const project = parseProject(benchmark);
const result = runProject(project);

test("each experiment keeps its own result, and all of them go with the project", async () => {
  const { id } = await saveProject(project);
  const other = await saveProject(project);
  await saveResult({ projectId: id, finished: 1, project, result });
  await saveResult({ projectId: id, experiment: "e2", finished: 2, project, result, curve: [1, 2] });
  await saveResult({ projectId: id, experiment: "e3", finished: 3, project, result });
  await saveResult({ projectId: other.id, experiment: "e2", finished: 9, project, result });

  assert.equal((await loadResult(id))!.finished, 1);
  const second = (await loadResult(id, "e2"))!;
  assert.deepEqual([second.finished, second.experiment, second.projectId, second.v, second.curve], [2, "e2", id, RESULT_VERSION, [1, 2]]);
  assert.deepEqual((await loadResults(id)).map((r) => [r.experiment, r.finished, r.projectId]), [["", 1, id], ["e2", 2, id], ["e3", 3, id]]);
  assert.equal(await loadResult(id, "e4"), undefined);

  // a new run is the newest of its own experiment only
  await saveResult({ projectId: id, experiment: "e2", finished: 5, project, result });
  assert.deepEqual((await loadResults(id)).map((r) => r.finished), [1, 5, 3]);
  await deleteResult(id, "e3");
  await deleteResult(id, "");
  assert.deepEqual((await loadResults(id)).map((r) => r.experiment), ["e2"]);

  await deleteProject(id);
  assert.deepEqual(await loadResults(id), []);
  assert.deepEqual((await loadResults(other.id)).map((r) => r.finished), [9]);
  await deleteProject(other.id);
});

test("a result that an older build stored counts as no result yet", async () => {
  const good = { v: RESULT_VERSION, projectId: "p", experiment: "", finished: 1, project, result };
  assert.deepEqual(readResult(good, "p", ""), good);
  assert.deepEqual(readResult(structuredClone(good), "p", ""), good);

  const { v, ...unversioned } = good;
  assert.equal(readResult(unversioned, "p", ""), undefined);
  assert.equal(readResult({ ...good, v: 1 }, "p", ""), undefined);
  assert.equal(readResult({ ...good, v: RESULT_VERSION + 1 }, "p", ""), undefined);
  // the right version with parts missing, as a damaged record would be
  const without = (change: (r: any) => void) => {
    const copy: any = structuredClone(good);
    change(copy);
    return readResult(copy, "p", "");
  };
  assert.equal(without((r) => delete r.result), undefined);
  assert.equal(without((r) => delete r.result.best), undefined);
  assert.equal(without((r) => (r.result.best.solution = [1])), undefined);
  assert.equal(without((r) => delete r.result.best.constraints), undefined);
  // the list of every constraint, on or off, came later: a result without it is still shown, from the older list
  assert.ok(Array.isArray(good.result.best.checks));
  assert.notEqual(without((r) => delete r.result.best.checks), undefined);
  assert.equal(without((r) => delete r.result.history), undefined);
  assert.equal(without((r) => delete r.result.evaluations), undefined);
  assert.equal(without((r) => delete r.result.seed), undefined);
  // what the chart, the report and the Python script read: a record without it is not shown, so nothing can fail on it later
  assert.equal(without((r) => delete r.result.trace), undefined);
  assert.equal(without((r) => delete r.result.trace.violation), undefined);
  assert.equal(without((r) => delete r.result.scales), undefined);
  assert.equal(without((r) => delete r.result.settings), undefined);
  assert.equal(without((r) => delete r.result.seed.runIndex), undefined);
  assert.equal(without((r) => delete r.result.versions.ypeaTested), undefined);
  assert.equal(without((r) => delete r.project), undefined);
  assert.equal(without((r) => (r.curve = "line")), undefined);
  // the named results of details, or its error (owner decision 55): a damaged one hides the record
  assert.notEqual(without((r) => (r.details = { details: [{ name: "Cost", value: 1 }, { name: "Path", value: [1, null] }] })), undefined);
  assert.notEqual(without((r) => (r.details = { error: "A position is out of range.", field: "details", line: 3 })), undefined);
  // a pair (t, y) of two lists of one length (owner decision 69)
  assert.notEqual(without((r) => (r.details = { details: [{ name: "Response against time (s)", value: [[0, 0.5], [1, null]] }] })), undefined);
  const pairs = [[[1]], [[1], [2], [3]], [[1, 2], [3]], [[1], ["a"]], [[1], 2]].map((value) => ({ details: [{ name: "a", value }] }));
  for (const damaged of [[], { details: [{ name: 1, value: 1 }] }, { details: [{ name: "a", value: "b" }] }, ...pairs, { error: 5 }, { error: "x", line: "3" }]) {
    assert.equal(without((r) => (r.details = damaged)), undefined, JSON.stringify(damaged));
  }
  for (const nothing of [undefined, null, 5, "text", []]) assert.equal(readResult(nothing, "p", ""), undefined);
});

test("a record of the first public build, which had no version, reads as no result", async () => {
  const { id } = await saveProject(project);
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("ypea-studio");
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise((resolve) => {
    const tx = db.transaction("runs", "readwrite");
    tx.objectStore("runs").put({ id: `${id}//000001`, number: 1, projectId: id, experiment: "", finished: 1, project, result: { status: "Best solution", best: { objective: 1 } } });
    tx.oncomplete = resolve;
  });
  db.close();
  assert.equal(await loadResult(id), undefined);
  assert.deepEqual(await loadResults(id), []);
  // the next run stores a result that reads back
  await saveResult({ projectId: id, finished: 2, project, result });
  assert.equal((await loadResult(id))!.finished, 2);
  await deleteProject(id);
});

test("an experiment keeps its last runs, numbered, and a pinned run is never dropped", async () => {
  const { id } = await saveProject(project);
  const first = await saveResult({ projectId: id, finished: 1, project, result });
  assert.equal(first.number, 1);
  await pinRun(first, true);
  for (let k = 2; k <= RUNS_KEPT + 2; k++) await saveResult({ projectId: id, finished: k, project, result });
  const runs = await loadRuns(id);
  assert.equal(runs.length, RUNS_KEPT);
  // newest first, the pinned first run kept, and the oldest unpinned runs gone
  assert.deepEqual(runs.map((r) => r.number), [RUNS_KEPT + 2, ...Array.from({ length: RUNS_KEPT - 2 }, (_, k) => RUNS_KEPT + 1 - k), 1]);
  assert.equal(runs.at(-1)!.pinned, true);
  // the tree reads the pinned runs from the list of every run
  assert.deepEqual((await loadAllRuns(id)).filter((r) => r.pinned).map((r) => [r.experiment, r.number]), [["", 1]]);
  assert.equal((await loadResult(id))!.number, RUNS_KEPT + 2);

  // deleting the newest run makes the one before it the newest
  await deleteRun(runs[0].id!);
  assert.equal((await loadResult(id))!.number, RUNS_KEPT + 1);
  // the next run never takes the number of the deleted one (L4): an address or a report that named it stays unique
  assert.equal((await saveResult({ projectId: id, finished: 99, project, result })).number, RUNS_KEPT + 3);

  // the runs move with their solver, beside the runs that the other id has: numbers are unique in the project, so none is lost
  await saveResult({ projectId: id, experiment: "e2", finished: 100, project, result });
  await moveRuns(id, "", "e2");
  assert.deepEqual(await loadRuns(id, ""), []);
  assert.equal((await loadRuns(id, "e2")).length, RUNS_KEPT + 1);
  assert.ok((await loadRuns(id, "e2")).every((r) => r.experiment === "e2" && r.id!.startsWith(`${id}/e2/`)));
  await deleteResult(id, "e2");
  assert.deepEqual(await loadResults(id), []);
  await deleteProject(id);
});

test("a large population is kept only while its run is the newest", async () => {
  const { id } = await saveProject(project);
  const member = { rank: 0, codes: Array<number>(100).fill(0.5), solution: {}, objective: 1, violation: 0 };
  const big = Array.from({ length: LARGE_POPULATION / 100 + 1 }, () => member), small = [member];
  await saveResult({ projectId: id, finished: 1, project, result, population: small });
  await saveResult({ projectId: id, finished: 2, project, result, population: big });
  assert.equal((await loadResult(id))!.population!.length, big.length);
  await saveResult({ projectId: id, finished: 3, project, result, population: small });
  assert.deepEqual((await loadRuns(id)).map((r) => r.population?.length), [1, undefined, 1]);
  await deleteProject(id);
});

test("runs are numbered across the project, and the runs of a deleted solver stay when they are kept", async () => {
  const { id } = await saveProject(project);
  const first = await saveResult({ projectId: id, finished: 1, project, result });
  const other = await saveResult({ projectId: id, experiment: "e2", finished: 2, project, result });
  const third = await saveResult({ projectId: id, finished: 3, project, result });
  // one number per run in the project, whatever its solver: "Run 2" is the run of e2
  assert.deepEqual([first.number, other.number, third.number], [1, 2, 3]);
  assert.deepEqual((await loadAllRuns(id)).map((r) => [r.number, r.experiment]), [[3, ""], [2, "e2"], [1, ""]]);
  // the limit counts the runs of each solver alone
  for (let k = 0; k < RUNS_KEPT; k++) await saveResult({ projectId: id, experiment: "e2", finished: 10 + k, project, result });
  assert.equal((await loadRuns(id, "e2")).length, RUNS_KEPT);
  assert.equal((await loadRuns(id, "")).length, 2);
  // a deleted solver whose runs are kept: they belong to no solver, and a new solver with the same id does not take them
  await moveRuns(id, "e2", DETACHED);
  assert.deepEqual(await loadRuns(id, "e2"), []);
  assert.equal((await loadRuns(id, DETACHED)).length, RUNS_KEPT);
  await moveRuns(id, "e3", DETACHED); // nothing to move, and the runs kept before stay
  assert.equal((await loadRuns(id, DETACHED)).length, RUNS_KEPT);
  // a new run of a solver never drops a detached run
  for (let k = 0; k < RUNS_KEPT; k++) await saveResult({ projectId: id, finished: 30 + k, project, result });
  assert.equal((await loadRuns(id, DETACHED)).length, RUNS_KEPT);
  assert.equal((await loadAllRuns(id)).length, 2 * RUNS_KEPT);
  // a run stored before runs were numbered by project carries its old number, which an old address still finds
  const runs = [{ ...first, experiment: "e2", old: 1 }, { ...first, experiment: "", old: 1, number: 9 }];
  assert.equal(runOfOldPage(runs, "", 1)!.number, 9);
  assert.equal(runOfOldPage(runs, "", 2), undefined);
  await deleteProject(id);
});

test("a run with several objectives is written as a result file and read back with its front", async () => {
  const { parseResultFile, resultJson } = await import("../../export/data.ts");
  const { isFrontResult } = await import("../../engine/run.ts");
  const { objective, reference, ...rest } = structuredClone(benchmark) as Record<string, any>;
  const project = parseProject({
    ...rest, objectives: [{ name: "f1", sense: "min", source: "sum(x * x)" }, { name: "f2", sense: "min", source: "sum((x - 1) * (x - 1))" }],
    run: { method: "nsga2", settings: {}, budget: 500, seed: 3 },
  });
  const { population, ...result } = runProject(project);
  assert.ok(isFrontResult(result));
  const back = parseResultFile(resultJson({ project, result }));
  assert.ok(isFrontResult(back.result));
  assert.deepEqual(back.result.front.objectives, result.front.objectives);
  // and kept in this browser, then read back as a run
  const stored = readResult({ v: RESULT_VERSION, result, project, finished: 1 }, "p", "");
  assert.ok(stored && isFrontResult(stored.result));
});
