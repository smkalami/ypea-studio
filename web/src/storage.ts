// Projects and results in the browser (IndexedDB), in two stores, and the
// project files that go to and from disk.

import { checkComparable } from "../../engine/compare.ts";
import { type DetailsOutcome, keptSpace, keptSpaceProject, parseProject, type Project, renamedProject, renamedSetup } from "../../engine/project.ts";
import type { Member, RunResult } from "../../engine/run.ts";
import { parseResultFile, RESULT_FORMAT, RESULT_FORMAT_VERSION, type ResultFile } from "../../export/data.ts";
import { readComparison, runsOf, type StoredComparison } from "./compare.ts";

export interface StoredProject {
  id: string;
  /** Time of the last change, in milliseconds since 1970. */
  updated: number;
  /**
   * The project as the user left it. It is saved while it is being edited, so it may not pass
   * `parseProject` yet. Read it with care, and check it before it runs.
   */
  project: Project;
  /**
   * The ids of the experiments that still are the solver the app suggested (empty text for the
   * first one). The app keeps them up to date with the variables until the user changes one by
   * hand. Kept beside the project, not in it, so a project file does not carry it.
   */
  suggested?: string[];
}

/**
 * The version of stored results. It moves whenever the shape of a result changes, and a stored
 * result with another version, or with none, counts as "no result yet".
 */
export const RESULT_VERSION = 2;

/**
 * How many runs each solver keeps. A new run drops the oldest run of its own solver that is not
 * pinned beyond this number. Runs whose solver was deleted are never dropped by it. The owner has
 * not decided how the limit is counted (decision 43).
 */
export const RUNS_KEPT = 10;

/**
 * A population of more codes than this (members times codes per member) is kept only while its
 * run is the newest. 50,000 codes are about 1 MB as stored (measured on eil51 with 1,000 members),
 * and a population of 100 members on the largest example is about 120 kB.
 */
export const LARGE_POPULATION = 50_000;
const large = (run: StoredResult) => (run.population?.length ?? 0) * (run.population?.[0]?.codes.length ?? 0) > LARGE_POPULATION;

/**
 * The named results of details as stored or read from a file, checked as untrusted input. A file
 * cannot hold a number that is not finite, so such a number is null there.
 */
const isDetails = (d: any): boolean => typeof d === "object" && d !== null && !Array.isArray(d) && (
  (typeof d.error === "string" && (d.field === undefined || typeof d.field === "string") && (d.line === undefined || Number.isInteger(d.line))) ||
  (Array.isArray(d.details) && d.details.every((r: any) => typeof r?.name === "string" &&
    (r.value === null || typeof r.value === "number" || (Array.isArray(r.value) && r.value.every((v: unknown) => v === null || typeof v === "number"))))));

/** One run: a result with the definition that produced it, so later edits never change what it refers to. */
export interface StoredResult {
  v: typeof RESULT_VERSION;
  projectId: string;
  /** The id of the solver that made it. Empty for the project's first solver, its `run`, and DETACHED once its solver was deleted. */
  experiment: string;
  finished: number;
  /** The project as it was when the run started, with the experiment's setup as its `run`. */
  project: Project;
  /** Carries the method, settings, seed and versions. */
  result: RunResult;
  /** For a project that draws a fitted line: the line of the best solution. */
  curve?: number[];
  /** For a project with the function details: its named results for the best solution, or its error. */
  details?: DetailsOutcome;
  /** The key of the run in this browser. Absent until it is stored. */
  id?: string;
  /** The run's number, unique in its project, from 1, in the order the runs finished. Absent until it is stored. */
  number?: number;
  /** The number the run had inside its own solver, before runs were numbered by project (database version 3). For old addresses only. */
  old?: number;
  /** A pinned run is never dropped to make room for a new one. */
  pinned?: boolean;
  /** What the solver kept at the end of the run. Only in this browser, never in a file. */
  population?: Member[];
}

const PROJECTS = "projects";
// Version 1 kept one result per experiment in RESULTS, under the project's id for the first
// experiment and "<project id>/<experiment id>" for the others. It now holds only comparisons.
const RESULTS = "results";
const keyOf = (projectId: string, experiment: string) => (experiment ? `${projectId}/${experiment}` : projectId);
/** Every key of a project's records other than the first experiment's. */
const others = (projectId: string) => IDBKeyRange.bound(`${projectId}/`, `${projectId}/\uffff`);
// Every run of every solver, keyed "<project id>/<solver id>/<number>" with the number in six
// digits, so that the runs of a solver, and of a project, are one range of keys. The number is
// unique in the project (version 3 on). Project ids never hold "/".
const RUNS = "runs";
const runKey = (projectId: string, experiment: string, number: number) => `${projectId}/${experiment}/${String(number).padStart(6, "0")}`;
const runsOfExperiment = (projectId: string, experiment: string) => IDBKeyRange.bound(`${projectId}/${experiment}/`, `${projectId}/${experiment}/\uffff`);

/** The solver id of a run whose solver was deleted and whose runs were kept. No solver id can be "~". */
export const DETACHED = "~";

/**
 * Version 2 to 3: the runs of each project are numbered once across the project, in the order they finished,
 * and each keeps its number inside its solver as `old`. Read all, clear, then put, so no key is overwritten or visited twice.
 */
function numberByProject(runs: IDBObjectStore) {
  runs.getAll().onsuccess = (event) => {
    const all = (event.target as IDBRequest<any[]>).result;
    runs.clear();
    const byProject = new Map<string, any[]>();
    for (const record of all) {
      const key = String(record.id), projectId = key.slice(0, key.indexOf("/"));
      byProject.set(projectId, [...(byProject.get(projectId) ?? []), record]);
    }
    for (const [projectId, records] of byProject) {
      records.sort((a, b) => (Number(a.finished) || 0) - (Number(b.finished) || 0) || (String(a.id) < String(b.id) ? -1 : 1));
      records.forEach((record, k) => {
        const key = String(record.id), experiment = key.slice(projectId.length + 1, key.lastIndexOf("/"));
        runs.put({ ...record, number: k + 1, old: record.number, id: runKey(projectId, experiment, k + 1) });
      });
    }
  };
}

/** Version 1 to 2: each stored result becomes the first run of its experiment. Comparisons stay. Then version 3. */
function upgrade(tx: IDBTransaction, oldVersion: number) {
  const db = tx.db;
  if (oldVersion < 1) {
    db.createObjectStore(PROJECTS, { keyPath: "id" });
    db.createObjectStore(RESULTS, { keyPath: "projectId" });
  }
  if (oldVersion < 2) {
    const runs = db.createObjectStore(RUNS, { keyPath: "id" });
    tx.objectStore(RESULTS).openCursor().onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
      // the step to version 3 starts when this one has put every run
      if (!cursor) return numberByProject(runs);
      const record = cursor.value, key = String(cursor.key), experiment = typeof record?.experiment === "string" ? record.experiment : "";
      if (!key.endsWith(`/${COMPARISON}`)) {
        const projectId = experiment ? key.slice(0, -experiment.length - 1) : key;
        runs.put({ ...record, projectId, experiment, number: 1, id: runKey(projectId, experiment, 1) });
        cursor.delete();
      }
      cursor.continue();
    };
  } else if (oldVersion < 3) numberByProject(tx.objectStore(RUNS));
}

let opened: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  return (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("ypea-studio", 3);
    request.onupgradeneeded = (event) => upgrade(request.transaction!, event.oldVersion);
    request.onsuccess = () => {
      // another tab of a newer build asks to upgrade: this one lets go, and opens again on its next use
      request.result.onversionchange = () => (request.result.close(), (opened = undefined));
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Another tab of YPEA Studio holds an older version of the stored projects. Close it, then reload this page."));
  }));
}

/** Runs `work` in one transaction. A write resolves only when the transaction has completed. */
async function transact<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const tx = (await database()).transaction(stores, mode);
  return new Promise((resolve, reject) => {
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result as T);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser refused to store the data."));
  });
}

/** All projects, most recently changed first. Reads no results. */
export async function listProjects(): Promise<StoredProject[]> {
  const all = await transact<StoredProject[]>([PROJECTS], "readonly", (tx) => tx.objectStore(PROJECTS).getAll());
  // a project stored before the pin moved to ypea 1.0.0 is read with the settings' new names
  return all.map((record) => ({ ...record, project: renamedProject(record.project) })).sort((a, b) => b.updated - a.updated);
}

// Not crypto.randomUUID, which is missing when a page is served over plain http.
const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join("-");

/** Stores a project, new or changed, and returns its record. */
export async function saveProject(project: Project, id: string = newId(), suggested: string[] = []): Promise<StoredProject> {
  const record: StoredProject = { id, updated: Date.now(), project, ...(suggested.length ? { suggested } : {}) };
  await transact([PROJECTS], "readwrite", (tx) => void tx.objectStore(PROJECTS).put(record));
  return record;
}

/** Deletes a project with its runs and its comparison. */
export function deleteProject(id: string): Promise<void> {
  return transact([PROJECTS, RESULTS, RUNS], "readwrite", (tx) => {
    tx.objectStore(PROJECTS).delete(id);
    tx.objectStore(RESULTS).delete(id);
    tx.objectStore(RESULTS).delete(others(id));
    tx.objectStore(RUNS).delete(others(id));
  });
}

/**
 * A stored record as a result this build can show, or undefined. A browser may hold results
 * that an older build stored in another shape.
 */
export function readResult(record: any, projectId: string, experiment: string): StoredResult | undefined {
  const r = record?.result, p = record?.project;
  const isObject = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
  const ok =
    record?.v === RESULT_VERSION && isObject(r) && typeof r.status === "string" && typeof r.method === "string" &&
    // a run of one objective has its best solution, and a run of several its front
    ((isObject(r.best) && typeof r.best.objective === "number" && typeof r.best.feasible === "boolean" &&
      Array.isArray(r.best.constraints) && isObject(r.best.solution) && Array.isArray(r.history?.best)) ||
      (isObject(r.front) && Array.isArray(r.front.objectives) && Array.isArray(r.front.solutions) && Array.isArray(r.front.feasible))) &&
    typeof r.evaluations?.used === "number" && typeof r.evaluations.budget === "number" &&
    Array.isArray(r.history?.nfe) && typeof r.seed?.base === "number" &&
    typeof r.timeMs === "number" && isObject(r.versions) &&
    // what the chart, the report and the Python script read
    Array.isArray(r.trace?.nfe) && Array.isArray(r.trace.violation) && isObject(r.settings) && Array.isArray(r.scales) &&
    typeof r.seed.runIndex === "number" && typeof r.seed.run === "number" && typeof r.versions.app === "string" && typeof r.versions.ypeaTested === "string" &&
    isObject(p) && (isObject(p.objective) || Array.isArray(p.objectives)) && Array.isArray(p.variables) && isObject(p.run) &&
    (record.curve === undefined || Array.isArray(record.curve)) && (record.details === undefined || isDetails(record.details));
  // a run stored before the pin moved to ypea 1.0.0 is read with the settings' new names, in its snapshot too, and
  // one stored before 1.1.0 keeps the search space of that time (keptSpace)
  const version = r?.versions?.ypeaTested, types = ok ? p.variables.map((v: any) => v?.type) : [];
  return ok ? { ...record, projectId, experiment, project: keptSpaceProject(renamedProject(p), version), result: keptSpace(renamedSetup(r), types, version) } : undefined;
}

/** Every readable run of a project, of every solver and of deleted ones, newest first. */
export async function loadAllRuns(projectId: string): Promise<StoredResult[]> {
  const all = await transact<any[]>([RUNS], "readonly", (tx) => tx.objectStore(RUNS).getAll(others(projectId)));
  return all.map((record) => readResult(record, projectId, String(record.id).slice(projectId.length + 1, String(record.id).lastIndexOf("/"))))
    .filter((r) => r !== undefined).sort((a, b) => b.number! - a.number!);
}

/** The run that an address of an earlier version names: run `old` of solver `experiment`, from before runs were numbered by project. */
export const runOfOldPage = (runs: StoredResult[], experiment: string, old: number) => runs.find((r) => r.experiment === experiment && r.old === old);

/** Every readable run of a solver, newest first. */
export async function loadRuns(projectId: string, experiment = ""): Promise<StoredResult[]> {
  const all = await transact<any[]>([RUNS], "readonly", (tx) => tx.objectStore(RUNS).getAll(runsOfExperiment(projectId, experiment)));
  return all.map((record) => readResult(record, projectId, experiment)).filter((r) => r !== undefined).reverse();
}

/** The newest run of an experiment. */
export async function loadResult(projectId: string, experiment = ""): Promise<StoredResult | undefined> {
  return (await loadRuns(projectId, experiment))[0];
}

/** The newest readable run of each experiment of a project, the first experiment first. */
export async function loadResults(projectId: string): Promise<StoredResult[]> {
  // the keys first, because every run carries its definition, which can be large
  const keys = await transact<IDBValidKey[]>([RUNS], "readonly", (tx) => tx.objectStore(RUNS).getAllKeys(others(projectId)));
  const newest = new Map<string, string>();
  for (const key of keys.map(String)) newest.set(key.slice(projectId.length + 1, key.lastIndexOf("/")), key);
  const read = await Promise.all([...newest].map(async ([experiment, key]) =>
    readResult(await transact([RUNS], "readonly", (tx) => tx.objectStore(RUNS).get(key)), projectId, experiment)));
  return read.filter((r) => r !== undefined);
}

/**
 * Stores a new run of a solver, with the next number of its project, and gives it back with its id. Then
 * the oldest runs of the same solver that are not pinned go, until it keeps RUNS_KEPT, the new one included.
 */
export async function saveResult(result: Omit<StoredResult, "v" | "experiment" | "id" | "number"> & { experiment?: string }): Promise<StoredResult> {
  const experiment = result.experiment ?? "";
  const tx = (await database()).transaction([RUNS], "readwrite"), store = tx.objectStore(RUNS);
  let saved: StoredResult | undefined, last = 0;
  // the highest number of the project, from the keys, which end in it
  store.getAllKeys(others(result.projectId)).onsuccess = (event) => {
    for (const key of (event.target as IDBRequest<IDBValidKey[]>).result.map(String)) last = Math.max(last, Number(key.slice(key.lastIndexOf("/") + 1)) || 0);
  };
  store.getAll(runsOfExperiment(result.projectId, experiment)).onsuccess = (event) => {
    const old = (event.target as IDBRequest<StoredResult[]>).result;
    const number = last + 1;
    saved = { ...result, v: RESULT_VERSION, experiment, number, id: runKey(result.projectId, experiment, number) };
    store.put(saved);
    let extra = old.length + 1 - RUNS_KEPT;
    for (const run of old) {
      if (extra > 0 && !run.pinned) (store.delete(run.id!), extra--);
      else if (large(run)) store.put({ ...run, population: undefined });
    }
  };
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(saved!);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser refused to store the data."));
  });
}

/** Pins a run, or unpins it. */
export function pinRun(run: StoredResult, pinned: boolean): Promise<void> {
  return transact([RUNS], "readwrite", (tx) => void tx.objectStore(RUNS).put({ ...run, pinned }));
}

export function deleteRun(id: string): Promise<void> {
  return transact([RUNS], "readwrite", (tx) => void tx.objectStore(RUNS).delete(id));
}

/** Deletes every run of a solver. */
export function deleteResult(projectId: string, experiment: string): Promise<void> {
  return transact([RUNS], "readwrite", (tx) => void tx.objectStore(RUNS).delete(runsOfExperiment(projectId, experiment)));
}

/**
 * Moves every run of one solver to another id, beside the runs that id has: to the solver that takes the place of the
 * first one, or to DETACHED when their solver is deleted and they are kept. Numbers are unique in the project, so no key meets another.
 */
export async function moveRuns(projectId: string, from: string, to: string): Promise<void> {
  const runs = await transact<StoredResult[]>([RUNS], "readonly", (tx) => tx.objectStore(RUNS).getAll(runsOfExperiment(projectId, from)));
  return transact([RUNS], "readwrite", (tx) => {
    const store = tx.objectStore(RUNS);
    store.delete(runsOfExperiment(projectId, from));
    for (const run of runs) store.put({ ...run, experiment: to, id: runKey(projectId, to, run.number!) });
  });
}

// The comparisons of a project, each kept as "Comparison 1", "Comparison 2" and so on (owner decision 44).
// Their keys are "<project id>/*comparison/<number>" in six digits, in the range of the project's
// results, so they go with the project, and no experiment id can be the same text. Earlier versions
// kept one comparison under "<project id>/*comparison", which reads as number 1.
const COMPARISON = "*comparison";
const comparisonKey = (projectId: string, number: number) => `${keyOf(projectId, COMPARISON)}/${String(number).padStart(6, "0")}`;

/** A kept comparison with its number in the project and its key in this browser. */
export type KeptComparison = StoredComparison & { number: number; key: string };

/** Every readable comparison of a project, oldest first. */
export async function loadComparisons(projectId: string): Promise<KeptComparison[]> {
  const first = keyOf(projectId, COMPARISON);
  const records = await transact<any[]>([RESULTS], "readonly", (tx) => tx.objectStore(RESULTS).getAll(IDBKeyRange.bound(first, `${first}/￿`)));
  return records.flatMap((record) => {
    const read = readComparison(record, projectId), key = String(record.projectId);
    return read ? [{ ...read, key, number: key === first ? 1 : Number(key.slice(first.length + 1)) }] : [];
  }).sort((a, b) => a.number - b.number);
}

/** The newest comparison of a project. */
export async function loadComparison(projectId: string): Promise<KeptComparison | undefined> {
  return (await loadComparisons(projectId)).at(-1);
}

/** Keeps a finished comparison under the next number, and gives it back with its number and key. */
export async function saveComparison(comparison: StoredComparison): Promise<KeptComparison> {
  const { number: _, key: __, ...plain } = comparison as Partial<KeptComparison> & StoredComparison;
  const number = ((await loadComparison(comparison.projectId))?.number ?? 0) + 1, key = comparisonKey(comparison.projectId, number);
  await transact([RESULTS], "readwrite", (tx) => void tx.objectStore(RESULTS).put({ ...plain, projectId: key }));
  return { ...plain, projectId: comparison.projectId, number, key };
}

export function deleteComparison(key: string): Promise<void> {
  return transact([RESULTS], "readwrite", (tx) => void tx.objectStore(RESULTS).delete(key));
}

const BUNDLE = "ypea-studio-projects";

/** The content of the "Download all projects" file. */
export function bundleProjects(projects: Project[]) {
  return { format: BUNDLE, version: 1, projects };
}

/** A project of a file, with the results and the comparison that the file carries for it. */
export interface FileProject {
  project: Project;
  results: Omit<StoredResult, "projectId">[];
  comparison?: Omit<StoredComparison, "projectId">;
}

const isoTime = (ms: number) => new Date(ms).toISOString();

/**
 * The content of a project file with results: the file of projects with one project, the
 * stored result of each experiment as a result file, and the comparison. A file cannot hold a
 * number that is not finite, so a result that would not read back is left out and counted.
 */
export function projectWithResults(project: Project, results: StoredResult[], comparison?: StoredComparison) {
  const entries = results.map((r) => ({
    project: 0, experiment: r.experiment, curve: r.curve, details: r.details,
    file: { format: RESULT_FORMAT, version: RESULT_FORMAT_VERSION, versions: r.result.versions, finished: isoTime(r.finished), project: r.project, result: r.result } satisfies ResultFile,
  }));
  const compared = comparison ? [{ project: 0, finished: isoTime(comparison.finished), versions: comparison.versions, definition: comparison.project, experiments: comparison.experiments }] : [];
  // each part is read back the way a file from a stranger is read, and what does not pass stays out
  const reads = (part: object) => {
    try {
      readProjectFile(JSON.stringify({ ...bundleProjects([project]), ...part }));
      return true;
    } catch {
      return false;
    }
  };
  const kept = entries.filter((entry) => reads({ results: [entry] })), keptCompared = compared.filter((entry) => reads({ comparisons: [entry] }));
  return {
    file: { ...bundleProjects([project]), results: kept, comparisons: keptCompared },
    leftOut: entries.length - kept.length + compared.length - keptCompared.length,
  };
}

/**
 * The projects in a file from disk, each with the results the file carries for it: one project
 * file, a file of all projects, or a project with results. Everything is checked as untrusted
 * input, and one bad part refuses the whole file. Throws a message for the user.
 */
export function readProjectFile(text: string): FileProject[] {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("This file is not a project file: it is not valid JSON.");
  }
  if (json?.format !== BUNDLE) return [{ project: parseProject(json), results: [] }];
  if (json.version !== 1 || !Array.isArray(json.projects)) throw new Error("This file of projects is damaged or comes from a newer version.");
  const all: FileProject[] = json.projects.map((p: unknown) => ({ project: parseProject(p), results: [] }));
  const damaged = (what: string): never => {
    throw new Error(`This file holds ${what} that cannot be read. It is damaged or comes from a newer version.`);
  };
  const owner = (entry: any, what: string): FileProject => all[Number.isInteger(entry?.project) ? entry.project : -1] ?? damaged(what);
  const time = (value: unknown, what: string): number => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : damaged(what));

  if (json.results !== undefined && !Array.isArray(json.results)) damaged("results");
  for (const entry of json.results ?? []) {
    const what = "a result", into = owner(entry, what), id = entry.experiment;
    const ids = ["", ...(into.project.experiments ?? []).map((e) => e.id)];
    // several results of one experiment are its runs, oldest first
    if (!ids.includes(id)) damaged(what);
    if (entry.curve !== undefined && !(Array.isArray(entry.curve) && entry.curve.every((v: unknown) => v === null || typeof v === "number"))) damaged(what);
    const file = parseResultFile(entry.file);
    // then the same guard as for a result that this browser stored
    const read = readResult({ v: RESULT_VERSION, finished: time(file.finished, what), project: file.project, result: file.result, curve: entry.curve, details: entry.details }, "", id) ?? damaged(what);
    const { projectId, ...result } = read;
    into.results.push(result);
  }

  if (json.comparisons !== undefined && !Array.isArray(json.comparisons)) damaged("experiments");
  for (const entry of json.comparisons ?? []) {
    const what = "an experiment", into = owner(entry, what);
    if (into.comparison) damaged(what);
    const read = readComparison({ v: 1, finished: time(entry.finished, what), versions: entry.versions, project: entry.definition, experiments: entry.experiments }, "") ?? damaged(what);
    // the definition with every setup is checked as a project file is, and the runs must be what they say they are
    for (const runs of runsOf(read)) parseProject(runs.project);
    const problems = checkComparable(runsOf(read));
    if (problems.length > 0) throw new Error(`This file holds an experiment that cannot be read. ${problems[0]}`);
    const { projectId, ...comparison } = read;
    into.comparison = comparison;
  }
  return all;
}

/** The projects in a file from disk, without what else the file carries. Throws a message for the user. */
export function projectsFromFile(text: string): Project[] {
  return readProjectFile(text).map((entry) => entry.project);
}
