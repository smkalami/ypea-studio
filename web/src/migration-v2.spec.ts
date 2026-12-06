// The upgrade of the browser's database from version 2, where each solver numbered its own runs
// ("<project>/<solver>/<n>"), to version 3, where a run's number is unique in its project
// (owner decision 54). A file of its own, because storage.ts keeps its connection open. Run from web/ with `npm test`.

import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import { parseProject } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { loadAllRuns, RESULT_VERSION, runOfOldPage, saveResult } from "./storage.ts";

const project = parseProject(benchmark);
const result = runProject(project);

test("the runs of version 2 are numbered across their project in the order they finished, and keep their old numbers", async () => {
  // two solvers of project "p" with runs 1 and 2 each, a run of project "q", and a pinned run
  const run = (projectId: string, experiment: string, number: number, finished: number, more = {}) =>
    ({ v: RESULT_VERSION, id: `${projectId}/${experiment}/${String(number).padStart(6, "0")}`, projectId, experiment, number, finished, project, result, ...more });
  await new Promise<void>((resolve) => {
    const request = indexedDB.open("ypea-studio", 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("projects", { keyPath: "id" });
      db.createObjectStore("results", { keyPath: "projectId" });
      const runs = db.createObjectStore("runs", { keyPath: "id" });
      runs.put(run("p", "", 1, 10));
      runs.put(run("p", "", 2, 40, { pinned: true }));
      runs.put(run("p", "e2", 1, 20));
      runs.put(run("p", "e2", 2, 30));
      runs.put(run("q", "e2", 1, 5));
    };
    request.onsuccess = () => (request.result.close(), resolve());
  });

  const p = await loadAllRuns("p");
  assert.deepEqual(p.map((r) => [r.id, r.number, r.old, r.experiment, r.finished]), [
    ["p//000004", 4, 2, "", 40], ["p/e2/000003", 3, 2, "e2", 30], ["p/e2/000002", 2, 1, "e2", 20], ["p//000001", 1, 1, "", 10],
  ]);
  assert.equal(p[0].pinned, true);
  assert.deepEqual((await loadAllRuns("q")).map((r) => [r.id, r.number, r.old]), [["q/e2/000001", 1, 1]]);
  // an address of version 2, "solver/e2/run/2", finds its run
  assert.equal(runOfOldPage(p, "e2", 2)!.number, 3);
  // the next run takes the next number of the project
  assert.equal((await saveResult({ projectId: "p", experiment: "e2", finished: 50, project, result })).number, 5);
});
