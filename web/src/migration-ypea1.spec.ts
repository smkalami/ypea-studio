// Projects, runs and comparisons that this browser stored before the pin moved to ypea 1.0.0 hold the
// settings' old names (wdamp, strategy, roulettewheel and the like). They are read with the new ones, and
// the record in the database stays as it was. A file of its own, because storage.ts keeps its connection open.
// Run from web/ with `npm test`.

import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import { oldSettings } from "../../engine/methods/index.ts";
import { parseProject, type Project } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { COMPARISON_VERSION } from "./compare.ts";
import { listProjects, loadComparisons, loadRuns, projectWithResults, readProjectFile, saveComparison, saveProject, saveResult, type StoredResult } from "./storage.ts";

const project = parseProject(structuredClone(benchmark));
const result = runProject({ ...project, run: { ...project.run, method: "pso", settings: { w_final: null } } });
// the project and the run as an earlier build stored them
const old: Project = {
  ...project,
  run: { ...project.run, method: "pso", settings: { wdamp: 0.95, w_final: null } },
  experiments: [{ id: "hc", name: "HC 1", method: "hill_climbing", settings: { strategy: "best" }, budget: 100, seed: 1 }],
};
const oldResult = { ...result, settings: oldSettings("pso", result.settings) };

test("a stored project, run and comparison with the old names are read with the new ones", async () => {
  assert.equal(oldResult.settings.wdamp, 0.99);
  const { id } = await saveProject(old);
  const [stored] = await listProjects();
  assert.deepEqual(stored.project.run.settings, { w_damp: 0.95, w_final: null });
  assert.deepEqual(stored.project.experiments![0].settings, { improvement: "best" });

  await saveResult({ projectId: id, finished: 1, project: old, result: oldResult });
  const [run] = await loadRuns(id);
  assert.equal(run.result.settings.w_damp, 0.99);
  assert.ok(!("wdamp" in run.result.settings));
  assert.deepEqual(run.project.run.settings, { w_damp: 0.95, w_final: null });

  await saveComparison({
    v: COMPARISON_VERSION, projectId: id, finished: 2, versions: result.versions, project: old,
    experiments: [{ name: "PSO 1", setup: old.run, results: [oldResult] }],
  });
  const [comparison] = await loadComparisons(id);
  assert.deepEqual(comparison.experiments[0].setup.settings, { w_damp: 0.95, w_final: null });
  assert.equal(comparison.experiments[0].results[0].settings.w_damp, 0.99);
  assert.deepEqual(comparison.project.experiments![0].settings, { improvement: "best" });
});

test("a file with a project, a run and a comparison of the old names opens with the new ones", () => {
  const run = { v: 2, projectId: "", experiment: "", finished: 1, project: old, result: oldResult } as unknown as StoredResult;
  const comparison = {
    v: COMPARISON_VERSION, projectId: "", finished: 2, versions: result.versions, project: old,
    experiments: [{ name: "PSO 1", setup: old.run, results: [oldResult] }],
  } as never;
  const { file, leftOut } = projectWithResults(old, [run], comparison);
  assert.equal(leftOut, 0);
  // the file keeps what was stored, the old names
  assert.equal((file.results[0].file.result.settings as Record<string, unknown>).wdamp, 0.99);
  const [opened] = readProjectFile(JSON.stringify(file));
  assert.deepEqual(opened.project.run.settings, { w_damp: 0.95, w_final: null });
  assert.equal(opened.results[0].result.settings.w_damp, 0.99);
  assert.deepEqual(opened.results[0].project.experiments![0].settings, { improvement: "best" });
  assert.deepEqual(opened.comparison!.experiments[0].setup.settings, { w_damp: 0.95, w_final: null });
  assert.equal(opened.comparison!.experiments[0].results[0].settings.w_damp, 0.99);
});
