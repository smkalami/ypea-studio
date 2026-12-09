// The storage module against an in-memory IndexedDB (the fake-indexeddb package).
// Run from web/ with `npm test`. See protocol.spec.ts for why the name ends in .spec.ts.

import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import benchmark from "../../examples/benchmark.json" with { type: "json" };
import tsp from "../../examples/tsp.json" with { type: "json" };
import { parseProject } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import {
  bundleProjects, ChangedElsewhere, copyProject, deleteProject, deleteRun, holdEditing, listProjects, loadAllRuns, loadProject, loadResult, OPEN_ELSEWHERE, pinRun, projectsFromFile, projectWithResults, readProjectFile,
  recoverable, restoreRun, RUNS_KEPT, saveProject, saveResult, unlessEdited,
} from "./storage.ts";

const project = parseProject(benchmark);

test("projects are stored, listed newest first, changed in place and deleted", async () => {
  assert.deepEqual(await listProjects(), []);
  const first = await saveProject(project);
  await new Promise((r) => setTimeout(r, 5));
  const second = await saveProject(parseProject(tsp));
  assert.notEqual(first.id, second.id);
  assert.deepEqual((await listProjects()).map((p) => p.project.name), ["Traveling salesman", "Benchmark functions"]);

  // a rename keeps the id, and moves the project to the top
  await new Promise((r) => setTimeout(r, 5));
  await saveProject({ ...project, name: "Renamed" }, first.id);
  const listed = await listProjects();
  assert.deepEqual(listed.map((p) => p.project.name), ["Renamed", "Traveling salesman"]);
  assert.equal(listed[0].id, first.id);
  assert.deepEqual(listed[0].project, { ...project, name: "Renamed" });

  await deleteProject(first.id);
  await deleteProject(second.id);
  assert.deepEqual(await listProjects(), []);
});

test("a result is stored with its snapshot, replaced by the next run, and deleted with its project", async () => {
  const { id } = await saveProject(project);
  assert.equal(await loadResult(id), undefined);

  const result = runProject(project);
  await saveResult({ projectId: id, finished: 1, project, result });
  // a later change to the project does not change the snapshot
  await saveProject({ ...project, name: "Changed later" }, id);
  const loaded = (await loadResult(id))!;
  assert.equal(loaded.project.name, "Benchmark functions");
  assert.deepEqual(loaded.result, result);
  assert.deepEqual(loaded.result.seed, { base: 1, runIndex: 0, run: result.seed.run });
  assert.equal(loaded.result.method, "pso");
  assert.ok(loaded.result.versions.app);

  await saveResult({ projectId: id, finished: 2, project, result });
  assert.equal((await loadResult(id))!.finished, 2);

  // another project's result is untouched by a delete
  const other = await saveProject(project);
  await saveResult({ projectId: other.id, finished: 3, project, result });
  await deleteProject(id);
  assert.equal(await loadResult(id), undefined);
  assert.equal((await loadResult(other.id))!.finished, 3);
  await deleteProject(other.id);
});

test("the file of all projects reads back as the same projects", () => {
  const all = [project, parseProject(tsp)];
  assert.deepEqual(projectsFromFile(JSON.stringify(bundleProjects(all))), all);
  assert.deepEqual(projectsFromFile(JSON.stringify(bundleProjects([]))), []);
});

test("a single project file reads as one project", () => {
  assert.deepEqual(projectsFromFile(JSON.stringify(benchmark)), [project]);
});

test("a bad file gives a message for the user", () => {
  assert.throws(() => projectsFromFile("not json"), /not valid JSON/);
  assert.throws(() => projectsFromFile("null"), /Project file: "format" must be/);
  assert.throws(() => projectsFromFile(JSON.stringify({ ...benchmark, run: { ...benchmark.run, budget: 0 } })), /run\.budget/);
  // one bad project refuses the whole file of projects
  assert.throws(() => projectsFromFile(JSON.stringify(bundleProjects([project, { ...project, version: 99 }]))), /version 99 is not supported/);
  assert.throws(() => projectsFromFile(JSON.stringify({ format: "ypea-studio-projects", version: 2, projects: [] })), /damaged or comes from a newer version/);
});

test("a save over a record that another tab stored since is refused, and nothing is overwritten (H1)", async () => {
  const first = await saveProject(project);
  // this tab saves over what it read, and its next save goes over what it wrote
  const mine = await saveProject({ ...project, name: "Mine" }, first.id, [], first.updated);
  assert.ok(mine.updated > first.updated, "every save has a later time, also within one millisecond");
  // another tab saves after reading the same record
  const theirs = await saveProject({ ...project, name: "Theirs" }, first.id, [], mine.updated);
  await assert.rejects(saveProject({ ...project, name: "Mine again" }, first.id, [], mine.updated), (error) => error instanceof ChangedElsewhere && !error.deleted && /changed in another tab\. Reload to see it\./.test(error.message));
  assert.equal((await listProjects()).find((p) => p.id === first.id)!.project.name, "Theirs");
  // a rename from a list read before that save is refused too, and Duplicate copies what is stored now
  await assert.rejects(saveProject({ ...project, name: "Renamed" }, first.id, [], first.updated), ChangedElsewhere);
  const copy = await copyProject(first.id);
  assert.equal(copy.project.name, "Theirs copy");
  // a project deleted in another tab is not brought back by a save
  await deleteProject(first.id);
  await assert.rejects(saveProject(project, first.id, [], theirs.updated), (error) => error instanceof ChangedElsewhere && error.deleted);
  assert.equal((await listProjects()).some((p) => p.id === first.id), false);
  // a tab that shows the project read only reads it again from here (decision 73)
  assert.equal((await loadProject(copy.id))!.project.name, "Theirs copy");
  assert.equal(await loadProject(first.id), undefined);
  await deleteProject(copy.id);
});

test("one tab edits a project: a second one reads it, takes over when the first lets go, and the start page cannot rename it meanwhile (decision 73)", async () => {
  assert.ok(navigator.locks, "Web Locks are in Node");
  const seen: string[] = [];
  const wait = () => new Promise((r) => setTimeout(r, 20));
  const a = holdEditing("p", (on) => seen.push(`a ${on}`), 0);
  await wait();
  const b = holdEditing("p", (on) => seen.push(`b ${on}`), 0);
  await wait();
  assert.deepEqual(seen, ["a true", "b false"]);
  // another project is free, and Rename or Delete of this one is refused while a tab edits it
  assert.equal(await unlessEdited("q", async () => "done"), "done");
  await assert.rejects(unlessEdited("p", async () => "done"), new RegExp(`^Error: ${OPEN_ELSEWHERE}`));
  // Edit Here: b waits for the lock, a second press asks nothing more, and a lets go
  b.takeOver();
  b.takeOver();
  await wait();
  assert.deepEqual(seen, ["a true", "b false"]);
  a.letGo();
  await wait();
  assert.deepEqual(seen, ["a true", "b false", "a false", "b true"]);
  // a miss is tried again once: the lock of a page before its reload goes a moment later
  const c = holdEditing("p", (on) => seen.push(`c ${on}`), 30);
  b.stop();
  await wait();
  await wait();
  assert.deepEqual(seen.slice(4), ["c true"]);
  c.stop();
  a.stop();
  await wait();
  assert.equal(await unlessEdited("p", async () => "free"), "free");
});

test("the state a tab kept when its page was hidden is taken up only over a record that tab read or wrote (M1)", () => {
  const record = { id: "p", updated: 20, project };
  const kept = JSON.stringify({ stamps: [10, 20], project: { ...project, name: "Unsaved" }, following: ["", 3] });
  assert.equal(recoverable(kept, record)!.project.name, "Unsaved");
  assert.deepEqual(recoverable(kept, record)!.following, [""]);
  // another tab stored the project since: its save wins
  assert.equal(recoverable(kept, { ...record, updated: 30 }), undefined);
  assert.equal(recoverable(null, record), undefined);
  assert.equal(recoverable("{", record), undefined);
  assert.equal(recoverable(JSON.stringify({ stamps: [20], project: null, following: [] }), record), undefined);
});

test("a deleted run comes back with Undo as it was, pinned, and run numbers are never given twice (M3, L4)", async () => {
  const { id } = await saveProject(project);
  const result = runProject(project);
  for (let k = 1; k <= 3; k++) await saveResult({ projectId: id, finished: k, project, result });
  const [newest] = await loadAllRuns(id);
  await pinRun(newest, true);
  const before = await loadAllRuns(id);
  const record = await deleteRun(before[0].id!);
  assert.deepEqual((await loadAllRuns(id)).map((r) => r.number), [2, 1]);
  // the next run takes 4, not the 3 of the deleted run
  const next = await saveResult({ projectId: id, finished: 4, project, result });
  assert.equal(next.number, 4);
  await restoreRun(record);
  const after = await loadAllRuns(id);
  assert.deepEqual(after.map((r) => r.number), [4, 3, 2, 1]);
  assert.deepEqual(after[1], before[0]);
  assert.equal(after[1].pinned, true);
  await deleteProject(id);
});

test("pins go into a project with results and come back, and a file keeps every run it carries (M4)", async () => {
  const { id } = await saveProject(project);
  const result = runProject(project);
  for (let k = 1; k <= RUNS_KEPT + 2; k++) await saveResult({ projectId: id, finished: k, project, result }, false);
  const runs = await loadAllRuns(id);
  assert.equal(runs.length, RUNS_KEPT + 2, "saved without trimming");
  await pinRun(runs.at(-1)!, true);
  const all = (await loadAllRuns(id)).reverse();
  const { file, leftOut } = projectWithResults(project, all);
  assert.equal(leftOut, 0);
  const [read] = readProjectFile(JSON.stringify(file));
  assert.deepEqual(read.results.map((r) => r.pinned === true), all.map((r) => r.pinned === true));
  assert.equal(read.results.filter((r) => r.pinned).length, 1);
  // a pin that is not true or false refuses the file
  assert.throws(() => readProjectFile(JSON.stringify({ ...file, results: [{ ...file.results[0], pinned: "yes" }] })), /cannot be read/);
  // the runs of the file are stored as they are, all of them
  const opened = await saveProject(read.project);
  for (const r of read.results) await saveResult({ ...r, projectId: opened.id }, false);
  const back = await loadAllRuns(opened.id);
  assert.equal(back.length, RUNS_KEPT + 2);
  assert.equal(back.at(-1)!.pinned, true);
  // a new run made here keeps the limit, and never drops the pinned one
  await saveResult({ projectId: opened.id, finished: 99, project, result });
  const trimmed = await loadAllRuns(opened.id);
  assert.equal(trimmed.length, RUNS_KEPT);
  assert.equal(trimmed.at(-1)!.pinned, true);
  await deleteProject(id);
  await deleteProject(opened.id);
});
