// One open project: a sidebar with the project as a tree, down to its items (owner decision 44),
// and a main area that shows the page of the selected node. Above it, always in view, is the
// run bar: the Run button, what it will run, and the progress of a run. A solver shows its setup
// with its live preview and a list of its runs. Runs are a branch of their own (owner decision 54),
// and each run, each experiment (a kept comparison) and each item of a list has a page of its own.
//
// Edits are saved as the user works, also while the project cannot run yet. Every change is
// checked in a helper worker, and runs happen in a run worker: the text of a project becomes
// code, and that code never runs on the page.

import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { withDistances } from "../../engine/distance.ts";
import { objectiveName, objectivesOf, type Project } from "../../engine/project.ts";
import { checkObjectives, isFrontResult, type Progress } from "../../engine/run.ts";
import { METHODS } from "../../engine/methods/index.ts";
import { CandidatePanel, candidateTexts, type Outcome, type Texts } from "./Candidate.tsx";
import { comparableRun, COMPARISON_VERSION, jobsOf, keptWords, type Plan, plannedWords, poolSize, type StoredComparison } from "./compare.ts";
import { COMPARE_FORM, ComparePanel, ComparisonPage, NewestRunsChart } from "./Compare.tsx";
import {
  copyName, count, problemOf, shortOf, EXPERIMENT, type Experiment, experimentPage, experimentsOf, FIRST, groupOf, newExperimentId, partOf, plural, projectFor, renameDefaults,
  setupName, show, tidy, withExperiment, withoutExperiment, withUnit,
} from "./draft.ts";
import { Drawing } from "./Drawing.tsx";
import { ExperimentForm, LatestRun, OUTCOME_AFTER, runOutcome, runStatus, runValue, setupChanges, setupOfExperiment, setupOfRun, solverName, typesOf } from "./Experiment.tsx";
import { Runs } from "./Runs.tsx";
import { TryIt } from "./TryIt.tsx";
import { type History, record as recordStep, redo, startHistory, undo } from "./history.ts";
import { ConstraintsPanel, DataPanel, FunctionsPanel, ObjectivePanel, OverviewPanel, Rows, StaleStored, TYPE_NAMES, VariablesPanel, ViewPanel } from "./Problem.tsx";
import { difference, OUTCOME_WORDS, outcomeOf } from "../../export/report.ts";
import { ask, type HelpRequest, type Issue, type RunMessage, type RunRequest, runJobs, TIME_LIMIT_MS, tooLong } from "./protocol.ts";
import { download, downloadFolder } from "./share.ts";
import { dateText } from "../../export/report-html.ts";
import { resultFiles, ResultDownloads, SharePanel } from "./Share.tsx";
import { type BarKind, barStatus } from "./status.ts";
import { follow, suggestFor, suggestionSentence } from "./suggest.ts";
import {
  ChangedElsewhere, deleteComparison, deleteResult, DETACHED, type Editing, holdEditing, keepUnsaved, type KeptComparison, loadAllRuns, loadComparisons, loadProject, loadRuns, movedRun, moveRuns,
  onStoredElsewhere, OPEN_ELSEWHERE, readUnsaved, RESULT_VERSION, restoreComparison, restoreRun, runOfOldPage, saveComparison, saveProject, saveResult, type StoredProject, type StoredResult,
  tellResults, type Unsaved,
} from "./storage.ts";
import "./styles/tree.css";
import { Alert, Disclosure, Loading } from "./ui/controls.tsx";
import { runWhenReady, useCommands } from "./ui/commands.ts";
import { ConfirmDialog, NameDialog } from "./ui/Dialog.tsx";
import { CheckField, Locked } from "./ui/fields.tsx";
import { Icon, type IconName } from "./ui/Icon.tsx";
import { messageOf } from "./util.ts";

/** The reason that the menu bar gives for an edit it does not offer while another tab edits the project. */
const OFF = "Open for editing in another tab";
const nextSeed = (seed: number) => (Number.isInteger(seed) ? (seed + 1) % 2 ** 32 : 1);
/** How the status line looks for each thing it can say: the color of its glyph, and the glyph. */
const TONES: Record<BarKind, { state?: string; icon?: IconName }> = {
  ready: {}, cancelled: {}, running: { state: "running", icon: "loader-circle" },
  done: { state: "success", icon: "circle-check" }, infeasible: { state: "warning", icon: "triangle-exclamation-point" },
  stale: { state: "warning", icon: "triangle-exclamation-point" },
  error: { state: "error", icon: "circle-exclamation-point" }, blocked: { state: "error", icon: "circle-exclamation-point" },
  // the next step of a blank project is not a fault, so it has no color of a problem
  step: { icon: "info" },
};

/** One request to a fresh helper worker, ended after its answer or at the time limit. */
const help = (request: HelpRequest) => ask(new Worker(new URL("./helper.ts", import.meta.url), { type: "module" }), request);

/** A fresh run worker. One does one run at a time, and a comparison uses several. */
const runWorker = () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });

/** The nodes of the tree that are not lists, with their names and icons, in the order of the tree. */
const NAMES: Record<string, string> = {
  overview: "Overview", variables: "Variables", data: "Data", functions: "Functions", objective: "Objective", constraints: "Constraints",
  view: "Solution Visualization", candidate: "Test a Candidate", solvers: "Solvers", runs: "Runs", comparisons: "Experiments", share: "Export and Share",
};
const ICONS: Record<string, IconName> = {
  overview: "file-text", variables: "variable", data: "table", functions: "square-function", objective: "target", constraints: "scale",
  view: "route", candidate: "flask-conical", solvers: "list-checks", runs: "rotate-ccw-clock", comparisons: "chart-column", share: "download",
};
/** Keys of earlier versions, kept so that their addresses and bookmarks still open. */
const OLD_KEYS: Record<string, string> = { results: "solvers", compare: "comparisons" };
const PANELS = {
  overview: OverviewPanel, data: DataPanel, variables: VariablesPanel, objective: ObjectivePanel,
  constraints: ConstraintsPanel, functions: FunctionsPanel, view: ViewPanel,
};
/** The list that an item page belongs to ("variable.2" is item 2 of "variables"), with the item's place. */
const LISTS: Record<string, keyof typeof PANELS> = { variable: "variables", data: "data", constraint: "constraints" };
function itemOf(key: string): { panel: keyof typeof PANELS; index: number } | undefined {
  const [head, index, ...rest] = key.split(".");
  return head in LISTS && rest.length === 0 && /^\d+$/.test(index ?? "") ? { panel: LISTS[head], index: Number(index) } : undefined;
}
/** True when a key names a page that this project has. An experiment or a run is checked on its page, because they load later. */
function isPart(key: string, project: Project): boolean {
  if (key in NAMES) return true;
  const item = itemOf(key);
  if (item) return item.index < ({ variables: project.variables, data: project.data ?? [], constraints: project.constraints ?? [] } as Record<string, unknown[]>)[item.panel].length;
  const page = experimentPage(key);
  // the page of a run in an address of an earlier version is turned into the run's own page once the runs are read
  if (page) return page.run === undefined ? experimentsOf(project).some((e) => e.id === page.id) : Number.isInteger(page.run) && page.run > 0;
  return /^(comparison|run)\.\d+$/.test(key);
}

/** The key of "Add Solver" in the tree: an action, not a page. */
const ADD_SOLVER = "solvers.add";

/** True while the window is too narrow for a sidebar next to the main area. The sidebar is then a drawer. */
function useNarrow(): boolean {
  const query = "(max-width: 1179px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query), onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

/** What the undo history holds: the definition, and the ids of the experiments that still follow the suggested solver. */
interface Draft {
  project: Project;
  following: string[];
  /** The name of the edit that made this state, for Undo and Redo: "Right side of Total weight". */
  step?: string;
}
/** A kept run in short: what the tree and the Overview read of it. */
interface Kept {
  experiment: string;
  number: number;
  /** The definition of its snapshot without the setup: the problem alone. */
  problem: string;
  /** True for a result: feasible, with a finite objective. */
  found: boolean;
  objective: number;
  unit?: string;
}
/** A message in the status line of the run bar, with the step it offers: a step of the history, or the way back from a deletion of a run or an experiment. */
interface Notice {
  text: string;
  offer?: "undo" | "redo";
  restore?: () => void;
}
/** The words for an address that names a page this project does not have (L6). */
const NO_PAGE = "This address names a page that this project does not have, so another page is shown.";
/** A node of the tree: a page, and the nodes under it. */
interface Node {
  key: string;
  label: string;
  icon: IconName;
  count?: number | string;
  /** A run that is pinned shows the pin. */
  pinned?: boolean;
  /** A run whose solver or problem has changed since is marked, with these words for a screen reader and a tooltip. */
  earlier?: string;
  children?: Node[];
}
// the text of a code editor is typed too: its own undo works inside it, and its typing is one step of the history
const TYPED = "input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, .cm-content";
/** The heading of the page that is shown. Every page has one. */
/** The heading of the page shown: of its part, or of the result on a run's page. */
const heading = () => document.getElementById("panel-heading") ?? document.getElementById("result-heading");
/** The label of the control that an edit was made in: of its field, its own, or the words of its button. */
function labelOf(control: Element | null): string | undefined {
  if (!(control instanceof HTMLElement) || !control.closest(".panel")) return undefined;
  const by = control.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  const text = (control as HTMLInputElement).labels?.[0]?.textContent || control.getAttribute("aria-label") || by || (control.tagName === "BUTTON" ? control.textContent : "");
  return text?.replace(/\s*(\*|\(optional\))\s*$/, "").replace(/\s+/g, " ").trim().slice(0, 60) || undefined;
}
/** The problem of a project without variables, as the check says it (protocol.ts). */
const EMPTY: Issue = { where: "variables", message: "Add at least one variable.", step: "Add a variable" };

type RunState =
  | { state: "idle" }
  | { state: "running"; id: string; snapshot: Project; progress?: Progress; curve?: number[] }
  | { state: "done" | "cancelled"; id: string }
  | { state: "error"; id: string; message: string };

/** The history of a project as stored, or of what its tab kept over that record when its page was last hidden (M1). */
function draftOf(record: StoredProject, kept?: Unsaved): History<Draft> {
  const project = tidy(kept?.project ?? record.project), ids = new Set(experimentsOf(project).map((e) => e.id));
  return startHistory({ project, following: (kept?.following ?? (Array.isArray(record.suggested) ? record.suggested : [])).filter((id) => ids.has(id)) });
}
/** What this tab may do with the project (decision 73): "asking" until the lock answers, then "editing", or "reading" while another tab edits it. */
type Role = "asking" | "editing" | "reading";
/** A run or an experiment deleted since the project was opened, as it was stored, kept until the project is left (decision 73). */
type Deleted = { key: number; name: string } & ({ kind: "run"; run: StoredResult } | { kind: "experiment"; comparison: unknown });

/** `part` is the page that the address names, `arrival` changes when the browser brought a new address, and `onPart` writes the page that is shown into the address. */
export function Workspace({ record, part, arrival, onPart, onBack, onOpen }: { record: StoredProject; part?: string; arrival: number; onPart: (part: string, replace: boolean) => void; onBack: () => void; onOpen: (id: string) => void }) {
  // What this tab had not stored yet when its page was last hidden, over the stored record it came from (M1).
  const [recovered] = useState(() => readUnsaved(record));
  // The definition with its undo history. The history lasts while the project is open, and a reload starts a new one.
  const [history, setHistory] = useState<History<Draft>>(() => draftOf(record, recovered));
  const steps = useRef(history);
  const { project, following } = history.present;
  const opening = part === undefined ? undefined : OLD_KEYS[part] ?? part;
  const [notice, setNotice] = useState<Notice | undefined>(() => (opening !== undefined && !isPart(opening, tidy(record.project)) ? { text: NO_PAGE } : undefined));
  /** The place in the run bar where the page of the comparisons puts its own Run button. */
  const [slot, setSlot] = useState<HTMLSpanElement | null>(null);
  const [saving, setSaving] = useState<"saved" | "saving" | "failed">(recovered ? "saving" : "saved");
  /** Set when another tab saved or deleted this project since this tab read it: this tab then stores nothing more (H1). */
  const [conflict, setConflict] = useState<ChangedElsewhere>();
  // Only the tab that holds the project's lock edits it. The ref is read by saving, which must not wait for a render.
  const [role, setRole] = useState<Role>("asking");
  const roleNow = useRef<Role>("asking");
  const reading = role === "reading";
  /** Edit Here was pressed, and the other tab has not let go yet. */
  const [taking, setTaking] = useState(false);
  const editing = useRef<Editing>(undefined);
  /** Runs and experiments deleted since the project was opened, newest first. The ref is the list now, for an Undo made earlier. */
  const [bin, setBin] = useState<Deleted[]>([]);
  const binNow = useRef(bin), binCount = useRef(0);
  binNow.current = bin;
  const [issues, setIssues] = useState<Issue[]>();
  /** The project that `issues` were found in. After an edit they are a moment behind. */
  const [checked, setChecked] = useState<Project>();
  // a project opens on its Overview, which shows what it holds and its results (S1.5, S8.4)
  const [selected, setSelected] = useState<string>(() => (opening !== undefined && isPart(opening, tidy(record.project)) ? opening : "overview"));
  const now = useRef(selected);
  now.current = selected;
  const [current, setCurrent] = useState(FIRST);
  /** The newest run of each solver, by its id. */
  const [results, setResults] = useState<Record<string, StoredResult>>({});
  /** Every kept run of the project, newest first, also of solvers that are gone. Undefined until they are read. */
  const [all, setAll] = useState<StoredResult[]>();
  const [run, setRun] = useState<RunState>({ state: "idle" });
  const [texts, setTexts] = useState<Texts>(() => candidateTexts(tidy(record.project).baseline?.solution ?? {}));
  const [outcome, setOutcome] = useState<Outcome>();
  /** A short text for screen readers only: what the test of a candidate found. The panel shows the same on screen. */
  const [said, setSaid] = useState("");
  const [loadFailure, setLoadFailure] = useState("");
  const [removing, setRemoving] = useState<Experiment>();
  /** In the dialog that deletes a solver: its runs go too. Off, so that runs are never deleted without asking. */
  const [dropRuns, setDropRuns] = useState(false);
  /** Nodes of the tree that the user opened or closed. The others follow their default. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  /** The node of the tree that Tab reaches: the one the keyboard was on last, or else the page shown. */
  const [focusKey, setFocusKey] = useState<string>();
  // The comparisons: the kept ones, the one that runs, how the last try ended, and the form.
  const [comparisons, setComparisons] = useState<KeptComparison[]>([]);
  const [comparing, setComparing] = useState<{ done: number; total: number }>();
  const [compareEnded, setCompareEnded] = useState<{ failed: boolean; text: string }>();
  const [compareForm, setCompareForm] = useState(COMPARE_FORM);
  const stopComparing = useRef<() => void>(undefined);
  /** The experiment whose result the Share page shows. Nothing until the user chooses: then it is the one of the run bar. */
  const [shared, setShared] = useState<string>();
  const worker = useRef<Worker | null>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const narrow = useNarrow();
  const newest = comparisons.at(-1);

  // Saving. The latest project is written a moment after the last change, when the user leaves the project, and when the
  // page is hidden or closed. One write at a time, each with the time of the stored record that this tab last read or
  // wrote, so that a save of another tab is never overwritten (H1): the write is refused, and this tab says so and stops.
  const dirty = useRef(recovered !== undefined), first = useRef(true), urgent = useRef(false), checkNumber = useRef(0);
  const storedAt = useRef(record.updated), writing = useRef(new Set<number>()), queue = useRef(Promise.resolve()), refused = useRef(false);
  const flush = useCallback(() => (queue.current = queue.current.then(async () => {
    // a tab that does not edit the project stores nothing (decision 73)
    if (!dirty.current || roleNow.current !== "editing") return;
    if (refused.current) return setSaving("failed");
    dirty.current = false;
    const stamp = Math.max(Date.now(), storedAt.current + 1);
    writing.current.add(stamp);
    try {
      // the newest edit, also when it has not been drawn yet
      storedAt.current = (await saveProject(steps.current.present.project, record.id, steps.current.present.following, storedAt.current, stamp)).updated;
      if (!dirty.current) setSaving("saved");
    } catch (error) {
      dirty.current = true;
      if (error instanceof ChangedElsewhere) (refused.current = true, setConflict(error));
      setSaving("failed");
    } finally {
      writing.current.delete(stamp);
    }
  })), [record.id]);
  /** Stores a state of the history as the project that is open. Never in a tab that shows the project read only. */
  const commit = (next: History<Draft>) => {
    if (roleNow.current === "reading") return;
    steps.current = next;
    dirty.current = true;
    setSaving("saving");
    setHistory(next);
    setOutcome(undefined);
  };
  /**
   * One edit. Experiments that still follow the suggested solver get the suggestion for the
   * variables as they now are, a setup with the default name of its solver is named after its new
   * one, and a distance matrix is worked out again from its positions. `note` says what was removed
   * or replaced, and is shown with Undo.
   */
  const update = (next: Project, note?: string, atOnce?: boolean) => {
    if (roleNow.current === "reading") return;
    // a change of how a value is written is checked at once, so that a problem of the old text does not stay
    if (atOnce) urgent.current = true;
    const before = steps.current.present, followed = follow(before.project, next, before.following);
    // typing in one field is one step of the history
    const active = document.activeElement, field = active?.matches(TYPED) ? active.id || "field" : undefined;
    // the name of the step: what a removal says, or the field it was made in, with the item of the page ("Right side of Total weight")
    const label = labelOf(active), item = itemOf(now.current) || experimentPage(now.current) ? nameOf(now.current) : undefined;
    const step = note?.split(". ")[0].replace(/\.$/, "") ?? (label && (item && item !== label ? `${label} of ${item}` : label));
    commit(recordStep(steps.current, { project: withDistances(renameDefaults(before.project, followed.project)), following: followed.following, step }, field, Date.now()));
    const told = followed.changed.map((e) => (experimentsOf(before.project).find((old) => old.id === e.id)?.method === e.method
      ? `The suggested settings of "${e.name}" changed with the variables.`
      : `The suggested solver of "${e.name}" is now ${solverName(e.method)}.`));
    setNotice(note || told.length ? { text: [note, ...told].filter(Boolean).join(" "), offer: note ? "undo" : undefined } : undefined);
    if (note || told.length) setSaid("");
  };
  /** One step back or forward in the history. Runs and stored results are not in it, so they stay. */
  const travel = (way: "undo" | "redo") => {
    const next = way === "undo" ? undo(steps.current) : redo(steps.current);
    if (next === steps.current) return;
    // the step that was undone is the one that made the state before, and the step made again the one that makes the state after
    const step = (way === "undo" ? steps.current : next).present.step, named = step ? ` It was: ${step}.` : "";
    commit(next);
    setSaid("");
    setNotice(way === "undo" ? { text: `The last change was undone.${named}`, offer: "redo" } : { text: `The change was made again.${named}`, offer: "undo" });
  };
  // Ctrl+Z and Ctrl+Y are the menu bar's (Edit), which keeps them from a text field, a code editor and an open dialog.
  const [renaming, setRenaming] = useState(false);
  // A page that an edit, an undo or a removal took away cannot stay on screen: its group is shown instead.
  useEffect(() => {
    if (!isPart(selected, project)) select(experimentPage(selected) ? EXPERIMENT + FIRST : groupOf(selected), false);
  }, [project]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      void flush();
      const number = ++checkNumber.current;
      const reply = await help({ type: "check", project });
      if (number !== checkNumber.current) return; // a newer check is on its way
      setChecked(project);
      setIssues(
        reply.type === "checked" ? reply.issues
        : [{ where: reply.type === "error" && reply.message === tooLong(TIME_LIMIT_MS) ? "functions" : "overview", message: reply.type === "error" ? reply.message : "The check gave no answer." }],
      );
    }, first.current || urgent.current ? 0 : 400);
    first.current = urgent.current = false;
    return () => clearTimeout(timer);
  }, [project, flush]);

  /** Every kept run in short, worked out once when the runs are read: for the marks of the tree and the best kept run on the Overview. */
  const [kept, setKept] = useState<Kept[]>([]);
  /** Reads the stored runs again. */
  const readRuns = useCallback(() => loadAllRuns(record.id).then((runs) => {
    setAll(runs);
    // the newest run of each solver: the list is newest first
    setResults(Object.fromEntries([...runs].reverse().filter((r) => r.experiment !== DETACHED).map((r) => [r.experiment, r])));
    setKept(runs.map((r) => ({
      experiment: r.experiment, number: r.number!, problem: problemOf(r.project),
      // a run of several objectives has no one best value, so it is never the best kept run
      found: !isFrontResult(r.result) && outcomeOf(r.result.best) === "found", objective: isFrontResult(r.result) ? NaN : r.result.best.objective, unit: objectivesOf(r.project)[0]?.unit,
    })));
  }, (error) => (setAll([]), setLoadFailure(`The stored results could not be read. ${messageOf(error)}`))), [record.id]);
  /** Reads the stored runs again after this tab added, deleted, pinned or moved one, and tells a tab that shows the project read only. */
  const refreshRuns = useCallback(() => readRuns().then(() => tellResults(record.id)), [readRuns, record.id]);
  /**
   * Reads the stored project again: after another tab saved it, while this tab shows it read only, and when this tab takes over
   * its editing. A new history starts there. A tab that takes over also takes up what a closed tab kept over that record (M1).
   */
  const adopt = useCallback(async (takingOver = false) => {
    const stored = await loadProject(record.id).catch(() => undefined);
    if (!stored) return void (refused.current = true, setConflict(new ChangedElsewhere(true)));
    const kept = takingOver ? readUnsaved(stored) : undefined;
    steps.current = draftOf(stored, kept);
    setHistory(steps.current);
    storedAt.current = stored.updated;
    refused.current = false;
    dirty.current = kept !== undefined;
    setConflict(undefined);
    setSaving(kept ? "saving" : "saved");
    if (kept) keepUnsaved(record.id);
    // a tab that follows saves hears of runs and experiments on their own (tellResults). One that takes over reads them once.
    if (takingOver) await Promise.all([readRuns(), loadComparisons(record.id).then(setComparisons, () => {})]);
  }, [record.id, readRuns]);
  // Editing is one tab's at a time (decision 73). The first tab to open the project edits it, and the others show it read only
  // and follow its saves. Edit Here asks the editing tab to store what it has and let go, and then reads the project again.
  useEffect(() => {
    let first = true;
    const become = (next: Role) => {
      roleNow.current = next;
      setRole(next);
      setTaking(false);
      // the first answer: a state taken up after a reload is stored now. After a takeover: what a closed tab kept.
      if (next === "editing") void flush();
    };
    const held = holdEditing(record.id, (on) => {
      // after Edit Here this tab stays read only until it has read what the other tab stored, so that no edit falls in between
      if (on && !first) void adopt(true).then(() => {
        become("editing");
        // Edit Here goes with the notice, so its focus moves on to the page's heading once the notice is gone
        setTimeout(() => (document.activeElement === document.body || !document.activeElement?.isConnected) && heading()?.focus());
      });
      else if (on) become("editing");
      else {
        become("reading");
        // the history of this tab and its Undo are over: the other tab's saves replace them. A run or an experiment going on here
        // is cancelled, because this tab no longer stores anything and no longer offers Cancel.
        setNotice(undefined);
        if (worker.current) {
          worker.current.terminate();
          worker.current = null;
          setRun((now) => (now.state === "running" ? { state: "cancelled", id: now.id } : now));
        }
        if (stopComparing.current) {
          stopComparing.current();
          stopComparing.current = undefined;
          setComparing(undefined);
          setCompareEnded({ failed: false, text: "Experiment cancelled, because another tab now edits this project. Nothing was kept from it." });
        }
      }
      first = false;
    });
    editing.current = held;
    const stop = onStoredElsewhere((message) => {
      if (message.id !== record.id) return;
      if (message.release) return void (roleNow.current === "editing" && flush().then(() => held.letGo()));
      if (roleNow.current !== "editing") return void (message.results ? readRuns().then(() => loadComparisons(record.id)).then(setComparisons, () => {}) : adopt());
      if (message.results) return;
      // the safety net of 0.2.0 (H1): a save of this project by another tab, which should not happen while this tab holds the lock
      refused.current = true;
      setConflict(new ChangedElsewhere(message.deleted === true));
    });
    return () => {
      stop();
      held.stop();
    };
  }, [record.id, flush, adopt, readRuns]);
  useEffect(() => {
    // the state that was taken up again is stored from here on, and kept again only when the page is hidden before that
    keepUnsaved(record.id);
    const onHide = () => {
      void flush();
      // a write that starts now may be cut off by a reload, so the state is also kept at once, unless another tab's save refused it
      // a tab that shows the project read only keeps nothing, and leaves alone what the editing tab may keep
      if (roleNow.current === "reading") return;
      const unsaved = !refused.current && (dirty.current || writing.current.size > 0);
      keepUnsaved(record.id, unsaved ? { stamps: [storedAt.current, ...writing.current], project: steps.current.present.project, following: steps.current.present.following } : undefined);
    };
    // a page that comes back from the browser's cache goes on with its own state
    const onShow = () => keepUnsaved(record.id);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    void readRuns();
    // a comparison that cannot be read counts as none
    loadComparisons(record.id).then(setComparisons, () => {});
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      void flush();
      // leaving the project cancels its run and its comparison
      worker.current?.terminate();
      stopComparing.current?.();
    };
  }, [record.id, flush, readRuns]);

  // Under a long setup the preview starts below the window, so the page moves to it when a run
  // starts. Only while the run bar stays in view: the Run button keeps the focus, and the focus must stay on screen.
  const runningId = run.state === "running" ? run.id : undefined;
  /**
   * Brings a part that starts below the middle of the window up under the run bar, while the bar stays in view.
   * `fresh` is for a page just opened, which is on its way to its top: the part is measured from the top of the page.
   */
  const underBar = (selector: string, fresh = false) => {
    const target = document.querySelector(selector), bar = runbar.current;
    if (!target || !bar || getComputedStyle(bar).position !== "sticky") return;
    // from where the part is on the page, so that a movement still on its way does not count
    if (target.getBoundingClientRect().top + (fresh ? window.scrollY : 0) > window.innerHeight / 2) window.scrollTo(0, window.scrollY + target.getBoundingClientRect().top - (parseFloat(getComputedStyle(bar).top) || 0) - bar.offsetHeight);
  };
  useEffect(() => {
    if (runningId === undefined) return;
    // After the step of `select`: a run from another page shows the solver's page from its top first, and that must not be the last word.
    const timer = setTimeout(() => underBar(".output"));
    return () => clearTimeout(timer);
  }, [runningId]);
  // The height of the run bar is published to the styles, so that scrolling to a focused control stops below the bar.
  const runbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = runbar.current!, root = document.documentElement;
    const publish = () => root.style.setProperty("--runbar-h", getComputedStyle(bar).position === "sticky" ? `${bar.offsetHeight}px` : "0px");
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      root.style.removeProperty("--runbar-h");
    };
  }, []);

  const known = issues ?? [];
  // The address follows what is shown: a page that was chosen is a new entry of the browser's history, and anything else corrects the entry.
  const pushed = useRef(false);
  useEffect(() => {
    onPart(selected, !pushed.current);
    pushed.current = false;
  }, [selected]);
  // What is shown follows the address, after Back or a bookmark. An address that names nothing is corrected.
  // Only an address that the browser brought counts: one that the app wrote itself may be older than what is shown by now.
  useEffect(() => {
    const key = part === undefined ? undefined : OLD_KEYS[part] ?? part;
    if (key === selected) return;
    if (key !== undefined && isPart(key, project)) select(key, false);
    else {
      if (key !== undefined) setNotice({ text: NO_PAGE });
      onPart(selected, true);
    }
  }, [arrival]);
  const experiments = experimentsOf(project);
  const running = run.state === "running";
  // the run bar shows the experiment that runs, or else the one last selected
  const shown = experiments.find((e) => e.id === (running ? run.id : current)) ?? experiments[0];
  // the page that the main area shows: an item that is gone shows its group
  const page = isPart(selected, project) ? selected : groupOf(selected);
  const comparisonShown = page.startsWith("comparison.") ? comparisons.find((c) => `comparison.${c.number}` === page) : undefined;
  /** The run of a run's page, once the runs are read. */
  const runOf = (key: string) => (/^run\.\d+$/.test(key) ? all?.find((r) => `run.${r.number}` === key) : undefined);
  const runShown = runOf(page);

  /** The solver of a run, while the project still has it. Its own snapshot says what it was. */
  const solverOf = (stored: StoredResult) => experiments.find((e) => e.id === stored.experiment);
  /** What the solver of a run changed since: algorithm, settings and budget. Not its seed, which "Run again with a new seed" moves, and not its name. */
  const solverChanges = (stored: StoredResult, e: Experiment) => setupChanges({ ...setupOfRun(stored), seed: 0 }, { ...setupOfExperiment(e), seed: 0 }, typesOf(stored.project));
  const problemNow = problemOf(project);
  /** True when the problem or the solver of a run is no longer what the run used. */
  const stale = (stored: StoredResult, e: Experiment) => problemOf(stored.project) !== problemNow || solverChanges(stored, e).length > 0;
  /** What has changed since a run, in words for its mark: its solver went, its solver changed, or the problem changed. */
  const changeOf = (stored: StoredResult): string | undefined => {
    const solver = solverOf(stored);
    if (!solver) return "solver deleted";
    if (solverChanges(stored, solver).length > 0) return "solver changed since";
    return (kept.find((k) => k.number === stored.number)?.problem ?? problemOf(stored.project)) !== problemNow ? "problem changed since" : undefined;
  };
  /**
   * The name of a run: its number, its solver as it is named now (as it was named, once it is deleted), and the algorithm it used
   * when its solver now uses another or is gone ("Run 3 · PSO 1, as GA"). The tree leaves the algorithm out, so that a name stays
   * on one line: its mark says that the solver changed.
   */
  const runLabel = (stored: StoredResult, short = false) => {
    const solver = solverOf(stored), name = solver?.name || stored.project.run.name || solverName(stored.result.method);
    return `Run ${stored.number} · ${name}${short || solver?.method === stored.result.method ? "" : `, as ${shortOf(stored.result.method)}`}`;
  };
  /** The name that the files of a run carry: of its solver as the run knew it. */
  const nameOfRun = (stored: StoredResult) => stored.project.run.name || solverOf(stored)?.name || solverName(stored.result.method);
  // The tree. Groups are open, and the user may open or close any node. Runs are a branch of their own, newest first (owner decision 54).
  const off = (project.constraints ?? []).filter((c) => c?.enabled === false).length;
  const tree: Node[] = [
    { key: "overview", label: NAMES.overview, icon: ICONS.overview },
    {
      key: "variables", label: NAMES.variables, icon: ICONS.variables, count: project.variables.length,
      children: project.variables.map((v, i) => ({ key: `variable.${i}`, label: v.name || `Variable ${i}`, icon: `type-${v.type}` as IconName })),
    },
    { key: "data", label: NAMES.data, icon: ICONS.data, count: (project.data ?? []).length, children: (project.data ?? []).map((t, i) => ({ key: `data.${i}`, label: t.name || `Table ${i}`, icon: "table" })) },
    { key: "functions", label: NAMES.functions, icon: ICONS.functions },
    { key: "objective", label: project.objectives ? "Objectives" : NAMES.objective, icon: ICONS.objective, ...(project.objectives && { count: project.objectives.length }) },
    {
      key: "constraints", label: NAMES.constraints, icon: ICONS.constraints, count: off ? `${(project.constraints ?? []).length}, ${off} off` : (project.constraints ?? []).length,
      children: (project.constraints ?? []).map((c, i) => ({ key: `constraint.${i}`, label: c.name || `Constraint ${i}`, icon: "scale" })),
    },
    { key: "view", label: NAMES.view, icon: ICONS.view },
    { key: "candidate", label: NAMES.candidate, icon: ICONS.candidate },
    {
      key: "solvers", label: NAMES.solvers, icon: ICONS.solvers, count: experiments.length,
      children: experiments.map((e) => ({ key: EXPERIMENT + e.id, label: e.name || "Unnamed", icon: `solver-${e.method}` as IconName })),
    },
    {
      key: "runs", label: NAMES.runs, icon: ICONS.runs, count: all?.length ?? 0,
      children: (all ?? []).map((r) => ({ key: `run.${r.number}`, label: runLabel(r, true), icon: "rotate-ccw-clock" as IconName, pinned: r.pinned, earlier: changeOf(r) })),
    },
    { key: "comparisons", label: NAMES.comparisons, icon: ICONS.comparisons, count: comparisons.length, children: [...comparisons].reverse().map((c) => ({ key: `comparison.${c.number}`, label: `Experiment ${c.number}`, icon: "chart-column" as IconName })) },
    { key: "share", label: NAMES.share, icon: ICONS.share },
  ];
  /** The name of a page, for the title of the window and for messages. */
  const nameOf = (key: string): string | undefined => {
    const find = (nodes: Node[]): Node | undefined => nodes.map((n) => (n.key === key ? n : find(n.children ?? []))).find(Boolean);
    return find(tree)?.label;
  };
  // A problem marks its page and the group that holds it.
  const marked = new Set(known.flatMap((i) => [partOf(i.where), groupOf(partOf(i.where))]));
  /** True when the node holds the page that is shown, so that it opens to show it. */
  const holds = (key: string) => groupOf(selected) === key && selected !== key;

  // An opened project gives the focus to the heading of its page, so that the keyboard and a screen reader start there (S9.2).
  useEffect(() => {
    const timer = setTimeout(() => heading()?.focus({ preventScroll: true }));
    return () => clearTimeout(timer);
  }, [record.id]);
  useEffect(() => {
    document.title = `${nameOf(selected) ?? "Project"} · ${project.name} · YPEA Studio`;
    return () => void (document.title = "YPEA Studio");
  });

  /** `push` is false when the page comes from the address itself, which then needs no new entry in the browser's history. */
  const select = (key: string, push = true) => {
    pushed.current = push && key !== now.current;
    // a page that was chosen is shown in the tree: the nodes that hold it open
    setToggled((nodes) => Object.fromEntries(Object.entries(nodes).filter(([node]) => node !== groupOf(key))));
    // Another page starts at its top. What is already shown stays where it is: Run on the page of its own solver must not move the page.
    if (key !== now.current) setTimeout(() => window.scrollTo(0, 0));
    now.current = key;
    setSelected(key);
    // the run bar follows the solver of the page: of a solver's page, or of a run's page while its solver is still there
    // (a solver's page may be of a solver that this render does not hold yet: Add Solver selects it in the same step)
    const page = experimentPage(key), id = runOf(key)?.experiment;
    if (page) setCurrent(page.id);
    else if (id !== undefined && experiments.some((e) => e.id === id)) setCurrent(id);
    if (drawer.current?.open) drawer.current.close();
  };
  // An address of an earlier version names a run by its solver and its number there: once the runs are read, its own page is shown instead.
  useEffect(() => {
    const old = experimentPage(selected);
    if (!all || old?.run === undefined) return;
    const found = runOfOldPage(all, old.id, old.run);
    if (!found) setNotice({ text: NO_PAGE });
    select(found ? `run.${found.number}` : experiments.some((e) => e.id === old.id) ? EXPERIMENT + old.id : "runs", false);
  }, [all, selected]);
  // the solver of a run's page that was opened from an address, once the runs are read
  useEffect(() => {
    const id = runShown?.experiment;
    if (id !== undefined && experiments.some((e) => e.id === id)) setCurrent(id);
  }, [runShown]);
  /** Shows a page from a button that goes away with the page it was on, and gives the focus to the heading of the new page. */
  const go = (key: string) => {
    select(key);
    setTimeout(() => heading()?.focus({ preventScroll: true }));
  };
  /** Shows the page of a problem, with the focus in its first field that has one, or on its heading. */
  const showProblem = (where: string) => {
    select(partOf(where));
    setTimeout(() => {
      const bad = document.querySelector<HTMLElement>('.panel [aria-invalid="true"]');
      (bad?.querySelector<HTMLElement>(".cm-content") ?? bad ?? heading())?.focus();
    });
  };
  const start = (experiment: Experiment, base: Project = project) => {
    if (roleNow.current === "reading") return;
    // the status line belongs to the run from here on: a message about an earlier edit must not hide a refusal or the end of the run
    setNotice(undefined);
    // Problems found in an older state of the project do not refuse a run. The run worker
    // checks the project again, and its message is shown if it still cannot run.
    // A project without variables is refused at once, also before the first check has answered, so the
    // run worker never gives the file format's words for what is only the next step.
    const blocking = base.variables.length === 0 ? EMPTY : known.find((i) => !i.where.startsWith(EXPERIMENT) || i.where === EXPERIMENT + experiment.id);
    if ((base === checked || blocking === EMPTY) && blocking) {
      if (blocking === EMPTY && !issues?.length) setIssues([EMPTY]);
      // the status line already says what to fix. The page with the problem is shown, with the focus in its first field that has one
      showProblem(blocking.where);
      return;
    }
    // Problems of an older state say nothing about the definition that runs now, so they go until the check that is on its way answers.
    if (base !== checked) setIssues(undefined);
    // the snapshot: the definition this run starts from, with this experiment's setup as its run
    const snapshot = projectFor(base, experiment);
    const w = runWorker();
    worker.current = w;
    setRun({ state: "running", id: experiment.id, snapshot });
    // the experiment that runs comes into view, with its live preview
    select(EXPERIMENT + experiment.id);

    const end = (next: RunState) => {
      w.terminate();
      worker.current = null;
      setRun(next);
      setSaid(""); // the end of a run is said, also after a candidate was tested meanwhile
      setNotice(undefined); // and also after an edit during the run
    };
    w.onmessage = async ({ data }: MessageEvent<RunMessage>) => {
      if (data.type === "progress") return setRun({ state: "running", id: experiment.id, snapshot, progress: data.progress, curve: data.curve });
      if (data.type === "error") return end({ state: "error", id: experiment.id, message: data.message });
      const stored: StoredResult = {
        v: RESULT_VERSION, projectId: record.id, experiment: experiment.id, finished: Date.now(), project: snapshot, result: data.result, curve: data.curve, details: data.details, population: data.population,
      };
      // the stored run has its id and number, which pinning and deleting need. A run that could not be stored is still shown.
      try {
        const saved = await saveResult(stored);
        setResults((old) => ({ ...old, [experiment.id]: saved }));
        await refreshRuns();
        end({ state: "done", id: experiment.id });
        // the new run's page opens, where its result is shown in full, while its setup is still the page shown (audit J2.1)
        if (saved.number !== undefined && now.current === EXPERIMENT + experiment.id) {
          select(`run.${saved.number}`);
          // after the step of `select`, which shows the new page from its top: under a tall header the result comes up under the run bar
          setTimeout(() => setTimeout(() => {
            underBar(".result", true);
            // a run started with Ctrl+Enter in a field of the setup: the field went with the page, and the focus goes to the result
            if (document.activeElement === document.body) heading()?.focus({ preventScroll: true });
          }));
        }
      } catch (error) {
        setResults((old) => ({ ...old, [experiment.id]: stored }));
        end({ state: "error", id: experiment.id, message: `The run finished, but its result could not be saved: ${messageOf(error)}` });
      }
    };
    w.onerror = (event) => end({ state: "error", id: experiment.id, message: `The run could not start. ${event.message ?? ""}` });
    w.postMessage({ type: "run", project: snapshot } satisfies RunRequest);
  };
  const cancel = () => {
    if (run.state !== "running") return;
    worker.current?.terminate();
    worker.current = null;
    setNotice(undefined);
    setRun({ state: "cancelled", id: run.id });
  };
  // A comparison runs beside everything else: in workers of its own, from a snapshot of the
  // project, so the user can go on editing and can still press Run.
  const compare = (plan: Plan) => {
    if (roleNow.current === "reading") return;
    const blocking = plan.project.variables.length === 0 ? EMPTY : known.find((i) => !i.where.startsWith(EXPERIMENT));
    if ((project === checked || blocking === EMPTY) && blocking) return setCompareEnded({ failed: true, text: `This project cannot run yet. ${blocking.message}` });
    // a solver that does not fit the number of objectives would stop the whole experiment, so it is named first
    const nObj = objectivesOf(plan.project).length;
    const misfit = plan.experiments.find((e) => { try { checkObjectives(METHODS[e.setup.method], nObj); return false; } catch { return true; } });
    if (misfit) return setCompareEnded({ failed: true, text: `${misfit.name} cannot take part: its algorithm ${nObj > 1 ? "solves one objective, and this project has several" : "solves several objectives, and this project has one"}. Leave it out of the experiment.` });
    const jobs = jobsOf(plan), slots = plan.experiments.map(() => [] as ReturnType<typeof comparableRun>[]);
    let done = 0;
    const end = (ended: { failed: boolean; text: string }) => {
      stopComparing.current = undefined;
      setComparing(undefined);
      setCompareEnded(ended);
    };
    setCompareEnded(undefined);
    setComparing({ done: 0, total: jobs.length });
    stopComparing.current = runJobs(jobs.map((job) => job.request), poolSize(navigator.hardwareConcurrency, jobs.length), runWorker, {
      error: (message) => end({ failed: true, text: `The experiment stopped, and nothing was kept from it. ${message}` }),
      async result(index, result) {
        // each result goes to the place of its own run, whatever order the workers finish in
        slots[jobs[index].experiment][jobs[index].runIndex] = comparableRun(result);
        if (++done < jobs.length) return setComparing({ done, total: jobs.length });
        const stored: StoredComparison = {
          v: COMPARISON_VERSION, projectId: record.id, finished: Date.now(), versions: result.versions, project: plan.project,
          experiments: plan.experiments.map((e, n) => ({ ...e, results: slots[n] })),
        };
        try {
          const kept = await saveComparison(stored);
          tellResults(record.id);
          setComparisons((all) => [...all, kept]);
          end({ failed: false, text: `Experiment ${kept.number} finished.` });
          // the new experiment opens while its group is shown
          if (now.current === "comparisons") select(`comparison.${kept.number}`);
        } catch (error) {
          end({ failed: true, text: `The experiment finished, but it could not be saved: ${messageOf(error)}` });
        }
      },
    });
  };
  const cancelComparing = () => {
    stopComparing.current?.();
    stopComparing.current = undefined;
    setComparing(undefined);
    setCompareEnded({ failed: false, text: "Experiment cancelled. Nothing was kept from it." });
  };
  const rerun = (experiment: Experiment) => {
    // the new seed is written into the experiment, so the form and the result agree
    const next = { ...experiment, seed: nextSeed(experiment.seed) };
    const changed = withExperiment(project, next);
    update(changed);
    start(next, changed);
  };

  const addExperiment = (from?: Experiment, change?: Partial<Experiment>) => {
    if (roleNow.current === "reading") return;
    const id = newExperimentId(project), suggested = suggestFor(project), names = experiments.map((e) => e.name);
    // a copy is the user's own. An experiment that starts from nothing starts as the suggestion, and follows it until it is changed by hand
    const copy: Experiment = from
      ? { ...from, settings: { ...from.settings }, ...change, name: copyName(from, change?.method ?? from.method, names), id }
      : { method: suggested.method, settings: { ...suggested.settings }, budget: suggested.budget, seed: 1, id, name: setupName(suggested.method, names) };
    // an id can come back after an undo: the runs of the solver that had it before are kept, but no longer tied to this one
    void moveRuns(record.id, id, DETACHED).then(refreshRuns);
    moveBinned(id, DETACHED);
    setResults(({ [id]: gone, ...kept }) => kept);
    const changed = withExperiment(project, copy);
    commit(recordStep(steps.current, { project: changed, following: from ? following : [...following, id], step: from ? `Duplicate ${from.name}` : "Add Solver" }, undefined, Date.now()));
    setNotice(undefined);
    // what an ended run said belongs to the experiment that had this id, if one did
    if (!running) setRun({ state: "idle" });
    select(EXPERIMENT + id);
    return { copy, changed };
  };
  const removeExperiment = (experiment: Experiment, withRuns: boolean) => {
    if (roleNow.current === "reading") return;
    const next = withoutExperiment(project, experiment.id);
    const { [experiment.id]: gone, ...kept } = results;
    // its runs go only when the user said so. Kept, they belong to no solver, and their snapshots still name it.
    const removed = withRuns ? deleteResult(record.id, experiment.id) : moveRuns(record.id, experiment.id, DETACHED);
    moveBinned(experiment.id, DETACHED);
    if (experiment.id === FIRST && experiments[1]) moveBinned(experiments[1].id, FIRST);
    if (experiment.id === FIRST) {
      // the next experiment becomes the first one, and its runs move with it
      const promoted = experiments[1], moved = kept[promoted.id];
      delete kept[promoted.id];
      void removed.then(() => moveRuns(record.id, promoted.id, FIRST)).then(refreshRuns);
      if (moved) kept[FIRST] = { ...moved, experiment: FIRST, id: moved.id?.replace(`/${promoted.id}/`, `/${FIRST}/`) };
    } else void removed.then(refreshRuns);
    setResults(kept);
    setRun({ state: "idle" }); // no run is going on (Delete is locked then), and the ids of the others may have moved
    // The history starts again here: an undo would bring the experiment back without its result,
    // and after the first one was deleted it would show the result of another experiment under it.
    const promoted = experiment.id === FIRST ? experiments[1]?.id : undefined;
    const still = following.filter((id) => id !== experiment.id).map((id) => (id === promoted ? FIRST : id));
    commit(startHistory({ project: next, following: still }));
    setNotice(undefined);
    go("solvers");
  };

  // What the status line says belongs to the experiment of the run bar: its own run, its own result, and what keeps it from running.
  // The pages of the comparisons speak of a comparison, not of a solver: the bar then says what the form plans, or what the kept one ran.
  const comparisonPage = page === "comparisons" || page.startsWith("comparison.");
  /** True on the page of a solver, the one place of Run (F53). A run's page is not its solver's: it offers "Run again with a new seed" while its solver is unchanged. */
  const runnable = !reading && experimentPage(page) !== undefined && experimentPage(page)!.run === undefined;
  const blocker = known.find((i) => !i.where.startsWith(EXPERIMENT) || (!comparisonPage && i.where === EXPERIMENT + shown.id));
  const newestRun = results[shown.id];
  const blocked = blocker && (
    blocker.where === "baseline" || blocker.where === "reference"
      // a comparison value that was stored for other variables: named, with the way out
      ? { part: blocker.where === "baseline" ? (project.baseline ? `the baseline "${String(project.baseline.label)}"` : "the baseline") : "the reference solution", message: `It no longer fits the variables: store it again or remove it under Test a Candidate. ${blocker.message}` }
      : { part: nameOf(partOf(blocker.where)) ?? `"${shown.name}"`, message: blocker.message, step: blocker.step }
  );
  const bar = comparisonPage
    // no run of a solver is said here: only what keeps the project from running
    ? blocked ? barStatus({ id: "", name: "", run: { state: "idle" }, blocked }) : { kind: "ready" as const, text: "" }
    : barStatus({
      id: shown.id, name: shown.name, run,
      other: run.state !== "idle" && run.id !== shown.id ? experiments.find((e) => e.id === run.id)?.name : undefined,
      result: newestRun && {
        status: runStatus(newestRun.result), outcome: runOutcome(newestRun.result),
        objective: isFrontResult(newestRun.result) ? "" : withUnit(newestRun.result.best.objective, objectivesOf(newestRun.project)[0]?.unit), stale: stale(newestRun, shown),
      },
      blocked,
    });
  const removeStored = (where: string) => {
    if (where === "baseline") {
      const { baseline, ...rest } = project;
      update(rest as Project, "The baseline was removed.");
    } else if (project.reference) {
      const { solution, ...rest } = project.reference;
      update({ ...project, reference: rest }, "The reference solution was removed.");
    }
  };
  /**
   * Says that a run or an experiment was deleted, with Undo, which puts it back as it was (decision 72). It also stays under
   * Recently Deleted until the project is left (decision 73). Undo and Restore put it back the same way, and either one ends both.
   */
  const deleted = (entry: { name: string; run: StoredResult } | { name: string; comparison: unknown }) => {
    const key = ++binCount.current, kept: Deleted = "run" in entry ? { ...entry, key, kind: "run" } : { ...entry, key, kind: "experiment" };
    setBin((all) => [kept, ...all]);
    setNotice({ text: `${entry.name} was deleted.`, restore: () => bringBack(key) });
  };
  const bringBack = (key: number) => {
    const entry = binNow.current.find((e) => e.key === key);
    if (!entry) return;
    // the Restore button goes with its row, so the focus moves on to what is left of the list, or to the page's heading
    const fromBin = document.activeElement?.closest(".recently-deleted") != null;
    setBin((all) => all.filter((e) => e.key !== key));
    const restored = entry.kind === "run"
      ? restoreRun(entry.run).then(refreshRuns)
      : restoreComparison(entry.comparison).then(() => (tellResults(record.id), loadComparisons(record.id))).then(setComparisons);
    void restored.then(() => {
      setNotice({ text: `${entry.name} is back.` });
      if (fromBin && (document.activeElement === document.body || !document.activeElement?.isConnected)) (document.querySelector<HTMLElement>(".recently-deleted summary") ?? heading())?.focus();
    }, (error) => {
      setBin((all) => [entry, ...all.filter((e) => e.key !== key)]);
      setNotice({ text: `${entry.name} could not be put back. ${messageOf(error)}` });
    });
  };
  /** Deleted runs follow the moves of the runs of their solver, so that Restore puts each under the solver it belongs to now. */
  const moveBinned = (from: string, to: string) => setBin((all) => all.map((e) => (e.kind === "run" && e.run.experiment === from ? { ...e, run: movedRun(e.run, to) } : e)));
  /** Recently Deleted of the Runs page or the Experiments page, while it holds something and this tab edits the project. */
  const recentlyDeleted = (kind: Deleted["kind"]) => {
    const shown = bin.filter((e) => e.kind === kind);
    return !reading && shown.length > 0 && (
      <Disclosure summary={`Recently Deleted (${count(shown.length)})`} className="recently-deleted">
        <p className="hint">{kind === "run" ? "Runs" : "Experiments"} deleted since this project was opened in this tab. The list empties when you leave the project or close the page.</p>
        <div className="table-box" tabIndex={0} role="group" aria-label={`Recently deleted ${kind}s, newest first`}>
          <table className="table details-table">
            <thead><tr><th scope="col">{kind === "run" ? "Run" : "Experiment"}</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.key}>
                  <td>{e.name}</td>
                  <td className="row-actions"><button type="button" className="btn btn-quiet btn-compact" aria-label={`Restore ${e.name}`} onClick={() => bringBack(e.key)}><Icon name="undo-2" />Restore</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    );
  };
  const status = notice ? notice.text : said ? said : bar.text;
  const tone = said || notice ? {} : TONES[bar.kind];
  const say = (text: string) => (setNotice(undefined), setSaid(text));
  /** The page of a stored run: of its own number, or of its solver when the run could not be stored. */
  const pageOfRun = (stored: StoredResult) => (stored.number === undefined ? EXPERIMENT + stored.experiment : `run.${stored.number}`);
  /** The run that the page shows: the run of a run's page, or the newest run of the solver of the bar. */
  const onScreen = async (): Promise<StoredResult> => runShown ?? newestRun;
  // What the menu bar can do in an open project (owner decision 49). A string is the reason an item is off.
  const failed = (what: string) => (error: unknown) => setNotice({ text: `${what} could not be made. ${messageOf(error)}` });
  // an edit is not offered while another tab edits the project (decision 73)
  const edit = <T,>(command: T) => (reading ? OFF : command);
  useCommands({
    "file.download": () => download(project.name, project),
    "file.folder": () => void Promise.all(experiments.map((e) => loadRuns(record.id, e.id))).then((runs) => downloadFolder(project, runs.flat())).catch(failed("The folder")),
    // each names its step when it is known (S8.2)
    "edit.undo": edit(history.past.length ? { run: () => travel("undo"), label: history.present.step && `Undo: ${history.present.step}` } : "Nothing to undo"),
    "edit.redo": edit(history.future.length ? { run: () => travel("redo"), label: history.future[0].step && `Redo: ${history.future[0].step}` } : "Nothing to redo"),
    "edit.rename": edit(() => setRenaming(true)),
    "edit.duplicate": () => void saveProject({ ...project, name: `${project.name} copy` }, undefined, following).then((copy) => onOpen(copy.id)).catch(failed("The copy")),
    "project.variable": edit(() => (go("variables"), runWhenReady("variables.add"))),
    "project.data": () => go("data"),
    "project.constraint": edit(() => (go("constraints"), runWhenReady("constraints.add"))),
    "project.solver": edit(() => addExperiment()),
    "project.candidate": () => go("candidate"),
    // Run belongs to the page of a solver (F53), and Ctrl+Enter runs it
    "project.run": edit(!runnable ? "Open a solver first" : running ? "A run is going on" : () => (setSaid(""), start(shown))),
    "project.compare": edit(() => (go("comparisons"), runWhenReady("comparisons.run"))),
    // of the run on screen: a run's own page, or else the newest run of the solver of the bar
    "project.python": runShown || newestRun ? () => void onScreen().then((stored) => resultFiles(help, stored, nameOfRun(stored)).python()).catch(failed("The Python script")) : `Run "${shown.name}" first`,
    "project.report": runShown || newestRun ? () => void onScreen().then((stored) => resultFiles(help, stored, nameOfRun(stored)).print()).catch(failed("The report")) : `Run "${shown.name}" first`,
  });
  // The tree follows the WAI-ARIA tree pattern (S9.1): one Tab stop, and the arrow keys, Home, End and the first letters of a name move in it.
  const isOpen = (node: Node, depth: number) => (node.children ?? []).length > 0 && (toggled[node.key] ?? (depth === 0 || holds(node.key) || selected === node.key));
  /** The nodes that show, in their order, with the parent of each. "Add Solver" is the last item of an open Solvers. */
  const shownNodes: { key: string; label: string; parent?: string; open?: boolean }[] = [];
  const walk = (nodes: Node[], depth: number, parent?: string) => nodes.forEach((node) => {
    const open = isOpen(node, depth);
    shownNodes.push({ key: node.key, label: node.label, parent, open: (node.children ?? []).length > 0 ? open : undefined });
    if (open) walk(node.children!, depth + 1, node.key);
    if (open && node.key === "solvers" && !reading) shownNodes.push({ key: ADD_SOLVER, label: "Add Solver", parent: node.key });
  });
  walk(tree, 0);
  const focusable = [focusKey, selected, groupOf(selected)].find((key) => shownNodes.some((n) => n.key === key)) ?? shownNodes[0].key;
  const typed = useRef({ text: "", at: 0 });
  const moveTo = (key: string) => {
    setFocusKey(key);
    // the node may only show after this render, when its group was just opened
    setTimeout(() => document.querySelector<HTMLElement>(`.tree [data-key="${CSS.escape(key)}"]`)?.focus());
  };
  const activate = (key: string) => (key === ADD_SOLVER ? addExperiment() : select(key));
  const onTreeKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const at = shownNodes.findIndex((n) => n.key === (event.target as HTMLElement).dataset.key);
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const node = shownNodes[at];
    const toggle = (open: boolean) => setToggled({ ...toggled, [node.key]: open });
    const keys: Record<string, () => void> = {
      ArrowDown: () => at + 1 < shownNodes.length && moveTo(shownNodes[at + 1].key),
      ArrowUp: () => at > 0 && moveTo(shownNodes[at - 1].key),
      Home: () => moveTo(shownNodes[0].key),
      End: () => moveTo(shownNodes.at(-1)!.key),
      ArrowRight: () => (node.open === false ? toggle(true) : node.open && moveTo(shownNodes[at + 1].key)),
      ArrowLeft: () => (node.open ? toggle(false) : node.parent && moveTo(node.parent)),
      Enter: () => activate(node.key),
      " ": () => activate(node.key),
    };
    if (keys[event.key]) {
      event.preventDefault();
      keys[event.key]();
      return;
    }
    // type-ahead: the next node whose name starts with the letters typed within half a second
    if (event.key.length !== 1 || !/\S/.test(event.key)) return;
    const now = Date.now(), t = typed.current;
    t.text = now - t.at < 500 ? t.text + event.key.toLowerCase() : event.key.toLowerCase();
    t.at = now;
    // one letter, or the same letter again, steps to the next node with it. More letters search from the node itself.
    const same = [...t.text].every((c) => c === t.text[0]), wanted = same ? t.text[0] : t.text, from = at + (same ? 1 : 0);
    const order = [...shownNodes.slice(from), ...shownNodes.slice(0, from)];
    const found = order.find((n) => n.label.toLowerCase().startsWith(wanted));
    if (found) {
      event.preventDefault();
      moveTo(found.key);
    }
  };
  const treeItem = (key: string, level: number, content: ReactNode, extra: { open?: boolean; className?: string } = {}) => (
    <div
      role="treeitem" className={extra.className ?? "nav-item"} data-key={key} tabIndex={key === focusable ? 0 : -1} aria-level={level}
      aria-expanded={extra.open} aria-owns={extra.open ? `tree-group-${key}` : undefined} aria-current={selected === key ? "true" : undefined}
      onClick={() => activate(key)} onFocus={() => setFocusKey(key)}
    >
      {content}
    </div>
  );
  const branch = (node: Node, depth: number) => {
    const kids = node.children ?? [];
    const open = isOpen(node, depth);
    return (
      <li key={node.key} role="none">
        <div className="tree-row" role="none">
          {/* the pointer's way to open or close a group. The keyboard uses the arrow keys on the node itself. */}
          {kids.length > 0 ? (
            <span className="btn btn-quiet btn-icon tree-toggle" data-open={open} aria-hidden="true" onClick={() => setToggled({ ...toggled, [node.key]: !open })}>
              <Icon name="chevron-right" />
            </span>
          ) : <span className="tree-toggle" aria-hidden="true" />}
          {treeItem(node.key, depth + 1, (
            <>
              <Icon name={node.icon} />
              <span className="label">{node.label}</span>
              {node.count !== undefined && <span className="count">{node.count}</span>}
              {node.pinned && <span className="pinned" role="img" aria-label="pinned"><Icon name="pin" /></span>}
              {node.earlier && <span className="earlier" role="img" aria-label={node.earlier} data-tip={sentence(node.earlier)}><Icon name="triangle-exclamation-point" /></span>}
              {marked.has(node.key) && <span className="mark" role="img" aria-label="has a problem"><Icon name="circle-exclamation-point" /></span>}
            </>
          ), { open: kids.length > 0 ? open : undefined })}
        </div>
        {open && (
          <ul role="group" id={`tree-group-${node.key}`}>
            {kids.map((kid) => branch(kid, depth + 1))}
            {node.key === "solvers" && !reading && <li role="none">{treeItem(ADD_SOLVER, depth + 2, <><Icon name="plus" />Add Solver</>, { className: "nav-item new" })}</li>}
          </ul>
        )}
      </li>
    );
  };
  const sidebar = (
    <nav className="sidebar" aria-label="Project explorer">
      <p className="nav-group" id="tree-heading">Project Explorer</p>
      {/* A tree down to the items, as in an explorer of an IDE, with one Tab stop. */}
      <ul className="tree" role="tree" aria-labelledby="tree-heading" onKeyDown={onTreeKey}>{tree.map((node) => branch(node, 0))}</ul>
    </nav>
  );

  // What the main area shows.
  const item = itemOf(page);
  const panelKey = item ? item.panel : page in PANELS ? (page as keyof typeof PANELS) : undefined;
  const solverPage = experimentPage(page);
  const edited = solverPage && (experiments.find((e) => e.id === solverPage.id) ?? experiments[0]);
  const Part = panelKey && PANELS[panelKey];

  return (
    <div className="workspace">
      {createPortal(
        <div className="project-bar">
          {narrow && (
            <button type="button" className="btn btn-quiet btn-icon" aria-label="Show the project explorer" data-tip="Project explorer" onClick={() => drawer.current?.showModal()}>
              <Icon name="menu" />
            </button>
          )}
          <button type="button" className="btn btn-quiet btn-icon" aria-label="All projects" data-tip="All projects" onClick={async () => { await flush(); onBack(); }}><Icon name="chevron-left" /></button>
          <h2>{project.name}</h2>
          {reading ? (
            <span className="saving" data-state="read-only"><Icon name="info" /><span>Read only in this tab</span></span>
          ) : (
            <span className="saving" data-state={saving}>
              <Icon name={saving === "failed" ? "circle-exclamation-point" : saving === "saved" ? "check" : "loader-circle"} />
              <span>{conflict && saving !== "saved" ? "Not saved" : saving === "saved" ? "Saved in this browser" : saving === "saving" ? "Saving" : "Could not save. Download the project to keep it."}</span>
            </span>
          )}
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Download project" data-tip="Download project" onClick={() => download(project.name, project)}><Icon name="download" /></button>
        </div>,
        document.getElementById("bar-project")!,
      )}
      {renaming && (
        <NameDialog
          heading="Rename the project" label="Project name" initial={project.name} action="Rename"
          onDone={(name) => {
            setRenaming(false);
            if (name) update({ ...project, name });
          }}
        />
      )}
      {removing && (() => {
        const own = (all ?? []).filter((r) => r.experiment === removing.id).length;
        return (
          <ConfirmDialog
            heading="Delete this solver?" action="Delete"
            body={own === 0 ? <>"{removing.name}" will be deleted. This cannot be undone.</>
              : <>"{removing.name}" will be deleted. This cannot be undone. Its runs stay under Runs, each with the settings it used, unless you delete them too.</>}
            onDone={(confirmed) => {
              setRemoving(undefined);
              setDropRuns(false);
              if (confirmed) removeExperiment(removing, dropRuns);
            }}
          >
            {own > 0 && <CheckField label={own === 1 ? "Also delete its run" : `Also delete its ${plural(own, "run")}`} checked={dropRuns} onChange={setDropRuns} />}
          </ConfirmDialog>
        );
      })()}

      {narrow ? (
        // a click on the veil around the drawer closes it
        <dialog ref={drawer} className="drawer" aria-label="Project explorer" onClick={(event) => event.target === event.currentTarget && drawer.current?.close()}>
          <div className="drawer-body">
            <button type="button" className="btn btn-quiet btn-icon btn-compact" aria-label="Close" data-tip="Close" onClick={() => drawer.current?.close()}><Icon name="x" /></button>
            {sidebar}
          </div>
        </dialog>
      ) : sidebar}

      <div className="main" tabIndex={-1}>
        <div className="runbar" ref={runbar}>
          {/* Run belongs to the page of a solver, and runs that solver. The experiments put their own button here. Other pages have none. */}
          {runnable ? (
            // one button, so keyboard focus stays in place when a run starts or ends
            <button type="button" className={`btn run ${running ? "btn-secondary" : "btn-primary"}`} onClick={running ? cancel : () => (setSaid(""), start(shown))}>
              <Icon name={running ? "square" : "play"} />{running ? "Cancel" : "Run"}
            </button>
          ) : page === "comparisons" && !reading && <span ref={setSlot} />}
          <div className="run-info">
            {/* What the page speaks of: the plan of the form on Comparisons, what a kept comparison ran (from its own record), or else the solver of the page or of the last run */}
            <p className="setup">
              {page === "comparisons" ? <><strong>New experiment</strong>: {plannedWords(experiments, { ...compareForm, reference: compareForm.reference && !project.objectives })}</>
                : comparisonShown ? <><strong>Experiment {comparisonShown.number}</strong>: {keptWords(comparisonShown)}</>
                : !comparisonPage && <><strong>{shown.name}</strong>: {solverName(shown.method)}, {Number.isFinite(shown.budget) ? count(shown.budget) : String(shown.budget)} evaluations, seed {String(shown.seed)}</>}
            </p>
            {/* The line is kept when it is empty, so that a message does not move the page. */}
            <div className="run-status" data-state={tone.state}>
              {tone.icon && <Icon name={tone.icon} />}
              <p role="status" aria-live="polite" className={said && !notice ? "visually-hidden" : undefined}>{status}</p>
              {/* one button for both ways, so that the focus stays on it after it was used */}
              {reading ? null : notice?.restore ? <button type="button" className="btn btn-quiet btn-compact" onClick={notice.restore}>Undo</button>
                : notice?.offer && <button type="button" className="btn btn-quiet btn-compact" onClick={() => travel(notice.offer!)}>{notice.offer === "undo" ? "Undo" : "Redo"}</button>}
              {/* outside the live region: a screen reader should not read every update */}
              {!comparisonPage && run.state === "running" && run.progress && (
                <p className="progress">
                  <progress aria-label="Evaluations used" max={run.progress.evaluations.budget} value={run.progress.evaluations.used} />
                  <span>
                    {count(run.progress.evaluations.used)} of {count(run.progress.evaluations.budget)} evaluations.{" "}
                    {run.progress.best ? <>Best objective so far: {withUnit(run.progress.best.objective, objectivesOf(run.snapshot)[0]?.unit)}</> : <>Front so far: {count(run.progress.front?.size ?? 0)} solutions</>}
                  </span>
                </p>
              )}
              {issues === undefined && !status && <span className="hint">Checking the project.</span>}
              {/* the way to the field that the message is about, from any page */}
              {!notice && !said && blocker && blocker.where !== "baseline" && blocker.where !== "reference" && page !== partOf(blocker.where) && (
                <button type="button" className="btn btn-quiet btn-compact" onClick={() => showProblem(blocker.where)}>Go to {nameOf(partOf(blocker.where)) ?? "the Problem"}</button>
              )}
              {/* a stored value of an earlier shape is fixed in one step from here, or on the page that holds it */}
              {!reading && (blocker?.where === "baseline" || blocker?.where === "reference") && (
                <>
                  <button type="button" className="btn btn-quiet btn-compact" onClick={() => removeStored(blocker.where)}>{blocker.where === "baseline" ? "Remove Baseline" : "Remove Reference Solution"}</button>
                  {selected !== "candidate" && <button type="button" className="btn btn-quiet btn-compact" onClick={() => go("candidate")}>Open Test a Candidate</button>}
                </>
              )}
            </div>
          </div>
          {/* On to the newest run of the solver of the bar, from every page but that run and that solver. */}
          {!running && !comparisonPage && newestRun && selected !== pageOfRun(newestRun) && selected !== EXPERIMENT + shown.id && (
            <button type="button" className="btn btn-quiet" onClick={() => select(pageOfRun(newestRun))}>Show the result<Icon name="chevron-right" /></button>
          )}
          {/* a comparison shows here from every page, for as long as it runs */}
          {comparing && (
            <div className="comparing">
              <p className="progress">
                <progress aria-label="Runs of the experiment that are done" max={comparing.total} value={comparing.done} />
                <span>Experiment: {count(comparing.done)} of {count(comparing.total)} runs done</span>
              </p>
              {selected !== "comparisons" && <button type="button" className="btn btn-quiet" onClick={() => go("comparisons")}>Show the experiment<Icon name="chevron-right" /></button>}
            </div>
          )}
        </div>

        <div className="panel" data-page={page}>
          {loadFailure && <Alert kind="danger"><strong>Problem:</strong> {loadFailure} Reload the page to try again.</Alert>}
          {reading && (
            // another tab edits the project: this one follows its saves, and Edit Here moves the editing here
            <Alert kind="info" role="alert" className="read-only">
              <p>{OPEN_ELSEWHERE}</p>
              <p className="row actions">
                <button type="button" className="btn btn-secondary btn-compact" aria-disabled={taking || undefined} onClick={() => taking || (setTaking(true), editing.current?.takeOver())}>
                  {taking ? "Waiting for the Other Tab" : "Edit Here"}
                </button>
              </p>
            </Alert>
          )}
          {conflict && (
            // this tab's copy is older than the stored one: nothing is overwritten, and what this tab did not store yet can still be downloaded
            <Alert kind="warning" role="alert" className="changed-elsewhere">
              <p>{conflict.message}{saving !== "saved" && " Your changes in this tab are not saved: download them to keep them."}</p>
              <p className="row actions">
                <button type="button" className="btn btn-secondary btn-compact" onClick={() => location.reload()}>Reload</button>
                {saving !== "saved" && <button type="button" className="btn btn-quiet btn-compact" onClick={() => download(project.name, steps.current.present.project)}><Icon name="download" />Download Your Version</button>}
              </p>
            </Alert>
          )}
          {Part && <Locked on={reading}><Part key={page} project={project} set={update} issues={known} go={go} texts={texts} setTexts={setTexts} index={item?.index} /></Locked>}
          {/* Try It under the code of the problem (owner decision 55). It keeps its text while the user moves between these three pages, and is never stored. */}
          {(panelKey === "functions" || panelKey === "objective" || panelKey === "constraints") && <TryIt project={project} help={help} runs={all} runLabel={runLabel} />}
          {page === "overview" && <Locked on={reading}><StaleStored project={project} set={update} issues={known} go={go} /></Locked>}
          {page === "overview" && (
            <section aria-labelledby="parts-heading">
              <h4 id="parts-heading">Parts of the Project</h4>
              <Rows
                label="The parts of the project, one per row" head={["Part", "Holds"]}
                rows={tree.filter((node) => node.key !== "overview").map((node) => ({
                  key: node.key, label: `Open ${node.label}`, open: () => go(node.key),
                  name: <span className="part-name"><Icon name={node.icon} />{node.label}</span>,
                  cells: [holdsOf(node.key, project, experiments.length, all?.length ?? 0, comparisons.length)],
                }))}
              />
            </section>
          )}
          {page === "overview" && (
            // each solver's newest run against the baseline, so the project reads at a glance without opening each solver
            <section aria-labelledby="latest-heading">
              <h4 id="latest-heading">Latest Results</h4>
              {(() => {
                // the best of every kept run that is a result of the problem as it is now, whatever its setup (S8.4)
                const problem = problemOf(project), max = objectivesOf(project)[0]?.sense === "max";
                const best = kept.filter((r) => r.found && experiments.some((e) => e.id === r.experiment) && r.problem === problem)
                  .reduce<Kept | undefined>((a, r) => (!a || (max ? r.objective > a.objective : r.objective < a.objective) ? r : a), undefined);
                if (!best) return null;
                const stored = all?.find((r) => r.number === best.number), name = stored ? runLabel(stored) : `Run ${best.number}`;
                return (
                  <div className="inset row best-kept">
                    <p className="outcome feasible">
                      <Icon name="circle-check" />
                      <span><strong>Best kept run</strong> of the problem as it is now: {name}, {withUnit(best.objective, best.unit)}.</span>
                    </p>
                    <button type="button" className="btn btn-secondary" onClick={() => go(`run.${best.number}`)}>Open Run {best.number}<Icon name="chevron-right" /></button>
                  </div>
                );
              })()}
              {experiments.some((e) => results[e.id]) ? (
                <Rows
                  label="The newest run of each solver, one per row" head={["Solver", "Newest run", "Objective", "Against the baseline"]} numbers={["Objective"]}
                  rows={experiments.filter((e) => results[e.id]).map((e) => {
                    const stored = results[e.id], result = stored.result, best = isFrontResult(result) ? undefined : result.best;
                    const { unit, sense } = objectivesOf(stored.project)[0] ?? {};
                    return {
                      key: e.id, name: e.name || "Unnamed", label: `Open ${e.name || "Unnamed"}, ${stored.number ? `run ${stored.number}` : "its result"}`, open: () => go(pageOfRun(stored)),
                      cells: [
                        `${stored.number ? `Run ${stored.number}` : "Not stored"}${stale(stored, e) ? ` (${changeOf(stored) ?? "changed since"})` : ""}`,
                        runValue(stored),
                        best && !isFrontResult(result) && result.baseline ? difference(best.objective, result.baseline, sense!, best.feasible, unit) : best ? "No baseline" : "",
                      ],
                    };
                  })}
                />
              ) : <p className="empty">No runs yet. Open a solver and press Run.</p>}
            </section>
          )}
          {page === "candidate" && (
            <Locked on={reading}><CandidatePanel
              project={project} set={update} issues={known} texts={texts} outcome={outcome} help={help} say={say}
              setTexts={setTexts} setOutcome={(next) => (setOutcome(next), next === undefined && setSaid(""))}
            /></Locked>
          )}
          {page === "solvers" && (
            <section aria-labelledby="panel-heading">
              <h3 id="panel-heading" tabIndex={-1}><Icon name="list-checks" />Solvers</h3>
              <p className="lead">A solver is one algorithm with its settings, budget and seed. You can change it at any time: each run keeps the settings it used, under Runs.</p>
              <Rows
                label="The solvers with their newest runs, one per row" head={["Name", "Algorithm", "Runs", "Newest run", "Objective"]} numbers={["Runs", "Objective"]}
                rows={experiments.map((e) => {
                  const stored = results[e.id];
                  return {
                    key: e.id, name: e.name || "Unnamed", label: `Open ${e.name || "Unnamed"}`, open: () => go(EXPERIMENT + e.id),
                    cells: [
                      solverName(e.method), count((all ?? []).filter((r) => r.experiment === e.id).length),
                      stored ? `${stored.number ? `Run ${stored.number}` : "Not stored"}${stale(stored, e) ? ` (${changeOf(stored) ?? "changed since"})` : ""}` : "None yet",
                      stored ? runValue(stored) : "",
                    ],
                    // the run of this row, not the newest run of another (owner feedback F32)
                    actions: stored && <button type="button" className="btn btn-quiet btn-compact" aria-label={`Show the result of ${e.name}`} onClick={() => go(pageOfRun(stored))}>Show the result<Icon name="chevron-right" /></button>,
                  };
                })}
              />
              {!reading && <p><button type="button" className="btn btn-secondary" onClick={() => addExperiment()}><Icon name="plus" />Add Solver</button></p>}
              {(() => {
                // the series of a solver is its place in the list, as on the page of an experiment (decision 30)
                // runs of one objective only: a front has no best value to draw over evaluations
                const current = experiments.flatMap((e, series) => { const r = results[e.id]?.result; return r && !isFrontResult(r) && !stale(results[e.id], e) ? [{ name: e.name || "Unnamed", series, result: r }] : []; });
                if (objectivesOf(project).length > 1) return null;
                return <NewestRunsChart runs={current} unit={objectivesOf(project)[0]?.unit} left={experiments.length - current.length} />;
              })()}
            </section>
          )}
          {page === "runs" && (
            <section aria-labelledby="panel-heading">
              <h3 id="panel-heading" tabIndex={-1}><Icon name="rotate-ccw-clock" />Runs</h3>
              <p className="lead">Every kept run, newest first. Each run keeps the definition and the solver settings it used, also after its solver was changed or deleted.</p>
              {all?.length ? (
                <Rows
                  label="The kept runs, newest first, one per row" head={["Run", "Algorithm", "Finished", "Objective", "Since the run"]} numbers={["Objective"]}
                  rows={all.map((r) => ({
                    key: String(r.number), name: runLabel(r), label: `Open ${runLabel(r)}`, open: () => go(`run.${r.number}`),
                    cells: [
                      solverName(r.result.method), dateText(r.finished) ?? "",
                      runValue(r),
                      // in words, so that the change is told without the color of the mark
                      [sentence(changeOf(r) ?? "no change"), r.pinned ? "pinned" : ""].filter(Boolean).join(", "),
                    ],
                  }))}
                />
              ) : <p className="empty">{all ? "No runs yet. Open a solver and press Run." : "Reading the runs."}</p>}
              {recentlyDeleted("run")}
            </section>
          )}
          {page === "comparisons" && (
            <>
              <Locked on={reading}>
                <ComparePanel
                  project={project} form={compareForm} setForm={setCompareForm} running={comparing !== undefined} ended={compareEnded} kept={comparisons}
                  onStart={compare} onCancel={cancelComparing} onOpen={(number) => go(`comparison.${number}`)} slot={slot}
                />
              </Locked>
              {recentlyDeleted("experiment")}
            </>
          )}
          {page.startsWith("comparison.") && (comparisonShown ? (
            <ComparisonPage
              stored={comparisonShown} project={project} help={help} onShare={() => go("share")}
              onDelete={reading ? undefined : () => void deleteComparison(comparisonShown.key).then((stored) => {
                tellResults(record.id);
                setComparisons((all) => all.filter((c) => c !== comparisonShown));
                go("comparisons");
                deleted({ name: `Experiment ${comparisonShown.number}`, comparison: stored });
              }, (error) => setNotice({ text: `Experiment ${comparisonShown.number} could not be deleted. ${messageOf(error)}` }))}
            />
          ) : <p className="empty">This experiment is not kept in this browser.</p>)}
          {page === "share" && (
            <SharePanel project={project} results={results} comparison={newest} experimentId={shared ?? current} setExperimentId={setShared} help={help} onShow={(id) => go(results[id] ? pageOfRun(results[id]) : EXPERIMENT + id)} />
          )}
          {edited && solverPage.run === undefined && (
            <>
              <Locked on={reading}><ExperimentForm
                key={edited.id} project={project} experiment={edited} issues={known.filter((i) => i.where === EXPERIMENT + edited.id)}
                suggested={following.includes(edited.id) ? suggestionSentence(project) : undefined}
                onChange={(next) => update(withExperiment(project, next))}
                onDuplicate={() => addExperiment(edited)}
                onDelete={() => setRemoving(edited)}
                latest={results[edited.id]?.number !== undefined && (
                  <LatestRun stored={results[edited.id] as StoredResult & { number: number }} stale={stale(results[edited.id], edited)} setup={edited} onOpen={() => go(pageOfRun(results[edited.id]))} />
                )}
                locked={experiments.length === 1 ? "The only solver of a project cannot be deleted." : running ? "A solver cannot be deleted while a run is going on." : undefined}
              /></Locked>
              <div className="output">
                {run.state === "running" && run.id === edited.id ? (
                  <div className="live">
                    <h4>Best Solution So Far</h4>
                    {!run.progress && <Loading>Starting the run.</Loading>}
                    {run.progress?.best && <Drawing project={run.snapshot} solution={run.progress.best.solution} curve={run.curve} />}
                    {run.progress?.front && <p>The front holds {count(run.progress.front.size)} solutions so far.</p>}
                    {run.progress?.best && !run.snapshot.view && (
                      <p className="code solution-text">{Object.entries(run.progress.best.solution).map(([name, value]) => `${name} = ${show(value)}`).join("; ").slice(0, 400)}</p>
                    )}
                  </div>
                ) : !results[edited.id] && <p className="empty">"{edited.name}" has no result yet. Press Run to get one.</p>}
              </div>
              {/* the solver's own runs as links to their pages. They are listed under Runs, not under the solver (owner decision 54). */}
              {(all ?? []).some((r) => r.experiment === edited.id) && (
                <section aria-labelledby="own-runs-heading">
                  <h4 id="own-runs-heading">Runs of This Solver</h4>
                  <Rows
                    label={`The kept runs of ${edited.name}, newest first, one per row`} head={["Run", "Algorithm", "Finished", "Objective", "Since the run"]} numbers={["Objective"]}
                    rows={(all ?? []).filter((r) => r.experiment === edited.id).map((r) => ({
                      key: String(r.number), name: `Run ${r.number}`, label: `Open Run ${r.number}`, open: () => go(`run.${r.number}`),
                      cells: [
                        solverName(r.result.method), dateText(r.finished) ?? "",
                        runValue(r),
                        [sentence(changeOf(r) ?? "no change"), r.pinned ? "pinned" : ""].filter(Boolean).join(", "),
                      ],
                    }))}
                  />
                </section>
              )}
              {/* a run that could not be stored has no page, so it is shown in full under its solver */}
              {results[edited.id] && results[edited.id].number === undefined && !(run.state === "running" && run.id === edited.id) && (
                <Runs
                  run={results[edited.id]} heading={`Run of "${edited.name}" (not stored)`} help={help} changed={stale(results[edited.id], edited)} setup={edited}
                  onRerun={running || reading ? undefined : () => (setSaid(""), rerun(edited))} onDeleted={reading ? undefined : () => void refreshRuns()}
                  downloads={(stored) => <ResultDownloads help={help} stored={stored} name={edited.name} comparison={newest} onMore={() => (setShared(edited.id), go("share"))} />}
                />
              )}
            </>
          )}
          {/* an address of an earlier version, until the runs are read and its run is found */}
          {solverPage?.run !== undefined && <Loading>Reading the runs.</Loading>}
          {/^run\.\d+$/.test(page) && (runShown ? (() => {
            const solver = solverOf(runShown);
            return (
              // one Runs for each run: what it read must not stay from the run shown before
              <Runs
                key={runShown.number} run={runShown} heading={runLabel(runShown)} help={help} setup={solver}
                changed={solver ? stale(runShown, solver) : problemOf(runShown.project) !== problemNow}
                previous={runShown.experiment === DETACHED ? undefined : all!.slice(all!.indexOf(runShown) + 1).find((r) => r.experiment === runShown.experiment)}
                // again with the same algorithm and settings only: a solver that changed since would run something else
                onRerun={reading || running || !solver || solverChanges(runShown, solver).length > 0 ? undefined : () => (setSaid(""), rerun(solver))}
                onDeleted={reading ? undefined : (stored) => void refreshRuns().then(() => {
                  go(solver ? EXPERIMENT + solver.id : "runs");
                  deleted({ name: runLabel(runShown, true), run: stored as StoredResult });
                })}
                onPinned={() => void refreshRuns()}
                onCandidate={(solution) => (setTexts(candidateTexts(solution)), setOutcome(undefined), go("candidate"))}
                downloads={(stored) => <ResultDownloads help={help} stored={stored} name={nameOfRun(stored)} comparison={newest} onMore={() => (solver && setShared(solver.id), go("share"))} />}
              />
            );
          })() : all ? <p className="empty">This run is not kept in this browser.</p> : <Loading>Reading the run.</Loading>)}
        </div>
      </div>
    </div>
  );
}

/** Words that start a cell, with a capital. */
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** The first few names of a list, and how many more: "a, b, c and 4 more". */
const some = (names: string[], shown = 4) => (names.length <= shown ? names.join(", ") : `${names.slice(0, shown).join(", ")} and ${count(names.length - shown)} more`);

/** What a part holds, in a few words, for the rows of the overview: the project at a glance. */
function holdsOf(key: string, project: Project, setups: number, runs: number, comparisons: number): ReactNode {
  const functions = (project.functions ?? "").match(/^def\s/gm)?.length ?? 0;
  const data = project.data ?? [];
  const kinds = ([["columns", "table"], ["matrix", "matrix", "matrices"], ["vector", "vector"], ["number", "number"], ["tensor", "tensor"]] as const)
    .map(([kind, one, many]) => [data.filter((t) => t.kind === kind).length, one, many] as const).filter(([n]) => n > 0);
  const source = project.objective?.source.trim() ?? "";
  const said: Record<string, ReactNode> = {
    // each variable by its name and its type
    variables: project.variables.length ? some(project.variables.map((v) => `${v.name} (${TYPE_NAMES[v.type] ?? v.type})`)) : "None yet. Add one first.",
    data: kinds.length ? kinds.map(([n, one, many]) => plural(n, one, many)).join(", ") : "None",
    functions: plural(functions, "function"),
    // the objective as it is written, cut when it is long
    objective: project.objectives ? some(project.objectives.map((o, k) => `${o.sense === "max" ? "maximize" : "minimize"} ${objectiveName(o, k)}`)) : <>{project.objective?.sense === "max" ? "Maximize" : "Minimize"}{source ? <> <code>{source.length > 80 ? `${source.slice(0, 80)}...` : source}</code></> : ", not written yet"}</>,
    constraints: plural((project.constraints ?? []).length, "constraint"),
    view: project.view ? "A drawing of the solution" : "None",
    candidate: project.baseline || project.reference ? "Optional. A baseline or reference is stored" : "Optional. Try values by hand before a run",
    solvers: plural(setups, "solver"),
    runs: plural(runs, "run"),
    comparisons: plural(comparisons, "experiment"),
    share: "Files of the project and its results",
  };
  return said[key] ?? "";
}
