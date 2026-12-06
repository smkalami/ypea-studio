// The upgrade of the browser's database from version 1, which kept one result per experiment,
// to version 2, where each of them is the first run of its experiment, and on to version 3, where
// runs are numbered across the project. migration-v2.spec.ts starts from version 2. Run from web/ with `npm test`.

import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import { parseProject } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { loadResults, loadRuns, RESULT_VERSION, saveResult } from "./storage.ts";

const project = parseProject(benchmark);
const result = runProject(project);

test("every result of version 1 becomes a run of its solver, numbered in the project, and the comparison stays", async () => {
  // a database as version 1 left it: keys "p" and "p/e2" for results, "p/*comparison" for the comparison
  await new Promise<void>((resolve) => {
    const request = indexedDB.open("ypea-studio", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("projects", { keyPath: "id" });
      const results = request.result.createObjectStore("results", { keyPath: "projectId" });
      results.put({ v: RESULT_VERSION, projectId: "p", experiment: "", finished: 1, project, result });
      results.put({ v: RESULT_VERSION, projectId: "p/e2", experiment: "e2", finished: 2, project, result, curve: [1] });
      results.put({ v: 1, projectId: "p/*comparison", finished: 3, versions: {}, project, experiments: [] });
    };
    request.onsuccess = () => (request.result.close(), resolve());
  });

  // version 2 made each the first run of its solver; version 3 numbers them across the project in the order they finished
  assert.deepEqual((await loadResults("p")).map((r) => [r.experiment, r.finished, r.number, r.old, r.id]), [["", 1, 1, 1, "p//000001"], ["e2", 2, 2, 1, "p/e2/000002"]]);
  assert.deepEqual((await loadRuns("p", "e2"))[0].curve, [1]);
  // the comparison was not taken for a run: it is still where its reader looks
  assert.equal((await loadRuns("p", "*comparison")).length, 0);
  const kept = await new Promise<any>((resolve) => {
    const request = indexedDB.open("ypea-studio");
    request.onsuccess = () => {
      const get = request.result.transaction("results").objectStore("results").get("p/*comparison");
      get.onsuccess = () => (request.result.close(), resolve(get.result));
    };
  });
  assert.equal(kept?.finished, 3);
  // the next run takes the next number of the project
  assert.equal((await saveResult({ projectId: "p", finished: 4, project, result })).number, 3);
});
