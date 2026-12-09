// Projects and results in the browser (IndexedDB), in two stores, and the
// project files that go to and from disk.

import { checkComparable } from "../../engine/compare.ts";
import { type DetailsOutcome, keptSpace, keptSpaceProject, parseProject, type Project, renamedProject, renamedSetup } from "../../engine/project.ts";
import type { Member, RunResult } from "../../engine/run.ts";
import { parseResultFile, RESULT_FORMAT, RESULT_FORMAT_VERSION, type ResultFile } from "../../export/data.ts";
import { readComparison, runsOf, type StoredComparison } from "./compare.ts";
import { isObject } from "./util.ts";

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
 * pinned beyond this number, so a pinned run counts toward it and is never dropped. Runs whose solver
 * was deleted are never dropped by it, and a file that is opened keeps every run it carries. The owner
 * has not decided how the limit is counted (decision 43).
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
const isList = (a: unknown): a is unknown[] => Array.isArray(a) && a.every((v) => v === null || typeof v === "number");
const isDetails = (d: any): boolean => typeof d === "object" && d !== null && !Array.isArray(d) && (
  (typeof d.error === "string" && (d.field === undefined || typeof d.field === "string") && (d.line === undefined || Number.isInteger(d.line))) ||
  (Array.isArray(d.details) && d.details.every((r: any) => typeof r?.name === "string" &&
    // a pair (t, y) is two lists of one length
    (r.value === null || typeof r.value === "number" || isList(r.value) ||
      (Array.isArray(r.value) && r.value.length === 2 && isList(r.value[0]) && isList(r.value[1]) && r.value[0].length === r.value[1].length)))));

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
  /** A pinned run is never dropped to make room for a new one. It counts toward RUNS_KEPT. */
  pinned?: boolean;
  /** What the solver kept at the end of the run. Only in this browser, never in a file. */
  population?: Member[];
}

const PROJECTS = "projects";
// Version 1 kept one result per experiment in RESULTS, under the project's id for the first
// experiment and "<project id>/<experiment id>" for the others. It now holds only comparisons.
const RESULTS = "results";
const keyOf = (projectId: string, experiment: string) => (experiment ? `${projectId}/${experiment}` : projectId);
// The highest run number and comparison number a project has used, so that a number is never given twice, also
// after the newest run or comparison was deleted. In RESULTS under "<project id>/*last", in the range of the
// project's records (so it goes with the project) and outside the range of its comparisons.
const lastKey = (projectId: string) => `${projectId}/*last`;
interface Last { projectId: string; run?: number; comparison?: number }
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
  // a failed open is forgotten, so that "Try again" opens again
  const fail = (reject: (error: unknown) => void, error: unknown) => ((opened = undefined), reject(error));
  return (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("ypea-studio", 3);
    request.onupgradeneeded = (event) => upgrade(request.transaction!, event.oldVersion);
    request.onsuccess = () => {
      // another tab of a newer build asks to upgrade: this one lets go, and opens again on its next use
      request.result.onversionchange = () => (request.result.close(), (opened = undefined));
      resolve(request.result);
    };
    request.onerror = () => fail(reject, request.error);
    request.onblocked = () => fail(reject, new Error("Another tab of YPEA Studio holds an older version of the stored projects. Close it, then reload this page."));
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

/** One project as it is stored now, or undefined when it is gone. */
export async function loadProject(id: string): Promise<StoredProject | undefined> {
  const record = await transact<StoredProject | undefined>([PROJECTS], "readonly", (tx) => tx.objectStore(PROJECTS).get(id));
  return record && { ...record, project: renamedProject(record.project) };
}

// Not crypto.randomUUID, which is missing when a page is served over plain http.
const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join("-");

/** The refusal of a save: since this tab read the project, another tab saved it again, or deleted it. */
export class ChangedElsewhere extends Error {
  readonly deleted: boolean;
  constructor(deleted: boolean) {
    super(deleted ? "This project was deleted in another tab." : "This project was changed in another tab. Reload to see it.");
    this.deleted = deleted;
  }
}

// Tabs of the app tell each other what they stored, so that a tab with an older copy says so at once (H1).
// One channel for each tab: a channel never hears its own messages, and other channels of the same tab would.
// `results`: the runs or experiments of the project changed. `release`: the tab that edits the project is asked to let another take over.
type Stored = { id: string; deleted?: boolean; results?: boolean; release?: boolean };
let channel: BroadcastChannel | undefined;
const tabs = () => (channel ??= typeof document === "undefined" || typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("ypea-studio"));
const tell = (message: Stored) => tabs()?.postMessage(message);
/** Calls `listener` whenever another tab of this browser stores or deletes a project, changes its results, or asks to edit it. Gives back the way to stop. */
export function onStoredElsewhere(listener: (message: Stored) => void): () => void {
  const hear = (event: MessageEvent<Stored>) => listener(event.data);
  tabs()?.addEventListener("message", hear);
  return () => tabs()?.removeEventListener("message", hear);
}
/** Tells the other tabs that the runs or experiments of a project changed, so that a tab that shows it read only reads them again. */
export const tellResults = (id: string) => tell({ id, results: true });

// Editing a project is one tab's at a time (decision 73): the tab that holds the project's lock edits it, and the others show it read
// only. Without Web Locks every tab edits, and a save over another tab's save is still refused (ChangedElsewhere).
const lockName = (id: string) => `ypea-studio/edit/${id}`;
const webLocks = (): LockManager | undefined => (typeof navigator === "undefined" ? undefined : navigator.locks);
/** The words of a tab that shows a project read only, and of a start page that cannot rename or delete it. */
export const OPEN_ELSEWHERE = "This project is open for editing in another tab.";
export interface Editing {
  /** Asks the tab that edits the project to let go, and waits for its lock. Again while waiting does nothing. */
  takeOver(): void;
  /** Lets another tab edit: the lock goes, and `onEditing(false)` is told. */
  letGo(): void;
  /** The project is left: the lock goes, or a request still waiting is dropped. */
  stop(): void;
}
/**
 * Takes the lock of editing a project for as long as it is open, if no other tab holds it. `onEditing` is told true when this
 * tab edits the project and false when another tab does. A miss is tried once more after `retry` ms, because the lock of this
 * tab's own page before a reload may not be free yet.
 */
export function holdEditing(id: string, onEditing: (editing: boolean) => void, retry = 300): Editing {
  const locks = webLocks();
  if (!locks) {
    onEditing(true);
    return { takeOver() {}, letGo() {}, stop() {} };
  }
  let release: (() => void) | undefined, stopped = false, waiting = false, timer: ReturnType<typeof setTimeout> | undefined;
  const ask = (wait: boolean, again: boolean) => void locks.request(lockName(id), wait ? {} : { ifAvailable: true }, (lock) => {
    waiting = false;
    if (stopped) return;
    if (!lock) {
      if (again) timer = setTimeout(() => ask(false, false), retry);
      else onEditing(false);
      return;
    }
    onEditing(true);
    return new Promise<void>((resolve) => (release = resolve));
  });
  ask(false, retry > 0);
  return {
    takeOver() {
      if (waiting || release || stopped) return;
      waiting = true;
      tell({ id, release: true });
      ask(true, false);
    },
    letGo() {
      if (!release) return;
      release();
      release = undefined;
      onEditing(false);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      release?.();
      release = undefined;
    },
  };
}
/** Does `work` while no tab edits the project: for Rename and Delete on the start page. Refused with OPEN_ELSEWHERE otherwise. */
export async function unlessEdited<T>(id: string, work: () => Promise<T>): Promise<T> {
  const locks = webLocks();
  if (!locks) return work();
  // Nothing is thrown inside the lock's callback: Firefox reports such an error as uncaught, although the caller catches it.
  const outcome: { value: T } | { error: unknown } | undefined = await locks.request(lockName(id), { ifAvailable: true }, (lock) =>
    lock ? work().then((value) => ({ value }), (error: unknown) => ({ error })) : undefined);
  if (!outcome) throw new Error(`${OPEN_ELSEWHERE} Close it there, then try again.`);
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

/**
 * Stores a project, new or changed, and returns its record. With `expected`, the time of the change that this tab last read
 * or wrote, the save is refused with ChangedElsewhere when the stored record is another one: newer, from another tab, or gone.
 * The check and the write are one transaction. `updated` is the time to store, later than the stored one.
 */
export async function saveProject(project: Project, id: string = newId(), suggested: string[] = [], expected?: number, updated?: number): Promise<StoredProject> {
  let record: StoredProject | undefined, refused: ChangedElsewhere | undefined;
  const tx = (await database()).transaction([PROJECTS], "readwrite"), store = tx.objectStore(PROJECTS);
  store.get(id).onsuccess = (event) => {
    const stored = (event.target as IDBRequest<StoredProject | undefined>).result;
    if (expected !== undefined && stored?.updated !== expected) {
      refused = new ChangedElsewhere(stored === undefined);
      return tx.abort();
    }
    // never the same time twice, so that two saves within one millisecond stay apart
    const time = Math.max(updated ?? Date.now(), (Number(stored?.updated) || 0) + 1);
    store.put((record = { id, updated: time, project, ...(suggested.length ? { suggested } : {}) }));
  };
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(refused ?? tx.error ?? new Error("The browser refused to store the data."));
  });
  tell({ id });
  return record!;
}

/**
 * The state of an open project that was not stored yet when its page was hidden or closed (M1). A write to IndexedDB that
 * starts then may be cut off by a reload, so the tab also keeps the state in localStorage, which is written at once.
 * `stamps` are the times of the stored record that the tab read or was writing: the state is taken up again only over one
 * of those, never over a save of another tab.
 */
export interface Unsaved {
  stamps: number[];
  project: Project;
  following: string[];
}
const unsavedKey = (id: string) => `ypea-studio-unsaved/${id}`;
/** The unsaved state kept for this record, when the record is still one that its tab read or wrote. */
export function recoverable(text: string | null, record: StoredProject): Unsaved | undefined {
  try {
    const kept = JSON.parse(text ?? "null");
    return isObject(kept) && Array.isArray(kept.stamps) && kept.stamps.includes(record.updated) && isObject(kept.project) && Array.isArray(kept.following)
      ? { stamps: kept.stamps, project: kept.project as Project, following: kept.following.filter((id: unknown) => typeof id === "string") }
      : undefined;
  } catch {
    return undefined;
  }
}
/** Reads the unsaved state kept for a record (see Unsaved). Storage that is blocked or full keeps nothing. */
export function readUnsaved(record: StoredProject): Unsaved | undefined {
  try {
    return recoverable(localStorage.getItem(unsavedKey(record.id)), record);
  } catch {
    return undefined;
  }
}
/** Keeps the unsaved state of a project, or forgets it. A state too large for localStorage is not kept (its write to IndexedDB still starts). */
export function keepUnsaved(id: string, kept?: Unsaved): void {
  try {
    if (kept) localStorage.setItem(unsavedKey(id), JSON.stringify(kept));
    else localStorage.removeItem(unsavedKey(id));
  } catch {
    // shortcut: a project larger than the quota of localStorage (about 5 million characters) is not kept, upgrade if large projects lose edits
  }
}

/** Stores a copy of the project as it is stored now, not as an older list knew it, under a new id. */
export async function copyProject(id: string): Promise<StoredProject> {
  let record: StoredProject | undefined;
  await transact([PROJECTS], "readwrite", (tx) => {
    const store = tx.objectStore(PROJECTS);
    store.get(id).onsuccess = (event) => {
      const stored = (event.target as IDBRequest<StoredProject | undefined>).result;
      if (!stored) return tx.abort();
      const project = renamedProject(stored.project);
      store.put((record = { id: newId(), updated: Date.now(), project: { ...project, name: `${project.name} copy` }, ...(stored.suggested?.length ? { suggested: stored.suggested } : {}) }));
    };
  }).catch((error) => {
    throw record ? error : new ChangedElsewhere(true);
  });
  tell({ id: record!.id });
  return record!;
}

/** Deletes a project with its runs and its comparison. */
export async function deleteProject(id: string): Promise<void> {
  await transact([PROJECTS, RESULTS, RUNS], "readwrite", (tx) => {
    tx.objectStore(PROJECTS).delete(id);
    tx.objectStore(RESULTS).delete(id);
    tx.objectStore(RESULTS).delete(others(id));
    tx.objectStore(RUNS).delete(others(id));
  });
  tell({ id, deleted: true });
}

/**
 * A stored record as a result this build can show, or undefined. A browser may hold results
 * that an older build stored in another shape.
 */
export function readResult(record: any, projectId: string, experiment: string): StoredResult | undefined {
  const r: any = record?.result, p: any = record?.project;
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
  return ok ? { ...record, projectId, experiment, project: keptSpaceProject(renamedProject(p as Project), version), result: keptSpace(renamedSetup(r as RunResult), types, version) } : undefined;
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
 * `trim` false keeps them all: for the runs of a file that is opened.
 */
export async function saveResult(result: Omit<StoredResult, "v" | "experiment" | "id" | "number"> & { experiment?: string }, trim = true): Promise<StoredResult> {
  const experiment = result.experiment ?? "";
  const tx = (await database()).transaction([RUNS, RESULTS], "readwrite"), store = tx.objectStore(RUNS), lasts = tx.objectStore(RESULTS);
  let saved: StoredResult | undefined, last = 0, kept: Last = { projectId: lastKey(result.projectId) };
  // the highest number the project used: of the runs it keeps, whose keys end in it, and of those it deleted
  lasts.get(kept.projectId).onsuccess = (event) => {
    kept = (event.target as IDBRequest<Last | undefined>).result ?? kept;
    last = Math.max(last, Number(kept.run) || 0);
  };
  store.getAllKeys(others(result.projectId)).onsuccess = (event) => {
    for (const key of (event.target as IDBRequest<IDBValidKey[]>).result.map(String)) last = Math.max(last, Number(key.slice(key.lastIndexOf("/") + 1)) || 0);
  };
  store.getAll(runsOfExperiment(result.projectId, experiment)).onsuccess = (event) => {
    const old = (event.target as IDBRequest<StoredResult[]>).result;
    const number = last + 1;
    saved = { ...result, v: RESULT_VERSION, experiment, number, id: runKey(result.projectId, experiment, number) };
    store.put(saved);
    lasts.put({ ...kept, run: number });
    let extra = trim ? old.length + 1 - RUNS_KEPT : 0;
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

/** Deletes a run, and gives back its record as it was stored, for Undo (restoreRun). */
export function deleteRun(id: string): Promise<unknown> {
  return transact([RUNS], "readwrite", (tx) => {
    const store = tx.objectStore(RUNS), read = store.get(id);
    store.delete(id);
    return read;
  });
}

/** Puts back a run that deleteRun gave: the same number, pin and result. Its number is never given to another run meanwhile. */
export function restoreRun(record: unknown): Promise<void> {
  return transact([RUNS], "readwrite", (tx) => void tx.objectStore(RUNS).put(record));
}

/** Deletes every run of a solver. */
export function deleteResult(projectId: string, experiment: string): Promise<void> {
  return transact([RUNS], "readwrite", (tx) => void tx.objectStore(RUNS).delete(runsOfExperiment(projectId, experiment)));
}

/**
 * Moves every run of one solver to another id, beside the runs that id has: to the solver that takes the place of the
 * first one, or to DETACHED when their solver is deleted and they are kept. Numbers are unique in the project, so no key meets another.
 */
/** A deleted run as moveRuns would have moved it, so that Restore puts it under the solver it belongs to now (decision 73). */
export const movedRun = (run: StoredResult, to: string): StoredResult => ({ ...run, experiment: to, id: runKey(run.projectId, to, run.number!) });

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

/**
 * Keeps a finished comparison under the next number, and gives it back with its number and key. The number is chosen
 * inside the transaction that writes it, after the highest one the project used, also by a comparison deleted since.
 */
export async function saveComparison(comparison: StoredComparison): Promise<KeptComparison> {
  const { number: _, key: __, ...plain } = comparison as Partial<KeptComparison> & StoredComparison;
  const first = keyOf(comparison.projectId, COMPARISON);
  let number = 0, key = "";
  await transact([RESULTS], "readwrite", (tx) => {
    const store = tx.objectStore(RESULTS);
    let kept: Last = { projectId: lastKey(comparison.projectId) }, last = 0;
    store.get(kept.projectId).onsuccess = (event) => {
      kept = (event.target as IDBRequest<Last | undefined>).result ?? kept;
      last = Number(kept.comparison) || 0;
    };
    store.getAllKeys(IDBKeyRange.bound(first, `${first}/\uffff`)).onsuccess = (event) => {
      for (const k of (event.target as IDBRequest<IDBValidKey[]>).result.map(String)) last = Math.max(last, k === first ? 1 : Number(k.slice(first.length + 1)) || 0);
      number = last + 1;
      key = comparisonKey(comparison.projectId, number);
      store.put({ ...plain, projectId: key });
      store.put({ ...kept, comparison: number });
    };
  });
  return { ...plain, projectId: comparison.projectId, number, key };
}

/** Deletes a kept comparison, and gives back its record as it was stored, for Undo (restoreComparison). */
export function deleteComparison(key: string): Promise<unknown> {
  return transact([RESULTS], "readwrite", (tx) => {
    const store = tx.objectStore(RESULTS), read = store.get(key);
    store.delete(key);
    return read;
  });
}

/** Puts back a comparison that deleteComparison gave, under its own number. */
export function restoreComparison(record: unknown): Promise<void> {
  return transact([RESULTS], "readwrite", (tx) => void tx.objectStore(RESULTS).put(record));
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
    project: 0, experiment: r.experiment, curve: r.curve, details: r.details, pinned: r.pinned || undefined,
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
    if (entry.pinned !== undefined && typeof entry.pinned !== "boolean") damaged(what);
    const file = parseResultFile(entry.file);
    // then the same guard as for a result that this browser stored
    const read = readResult({ v: RESULT_VERSION, finished: time(file.finished, what), project: file.project, result: file.result, curve: entry.curve, details: entry.details }, "", id) ?? damaged(what);
    const { projectId, ...result } = read;
    into.results.push(entry.pinned ? { ...result, pinned: true } : result);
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
