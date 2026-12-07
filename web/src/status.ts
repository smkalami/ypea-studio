// What the status line of the run bar says about the experiment it shows. One rule, so that an
// experiment never shows the outcome of another one, and a past success never hides that the
// project cannot run now. No browser code.

export type BarKind = "ready" | "running" | "done" | "infeasible" | "cancelled" | "error" | "blocked" | "stale" | "step";

export interface BarInput {
  /** The experiment that the run bar shows. */
  id: string;
  name: string;
  /** The last run that was started while the project was open, of whatever experiment. */
  run: { state: "idle" } | { state: "running" | "done" | "cancelled"; id: string } | { state: "error"; id: string; message: string };
  /** The name of the experiment of that run, when it is another one than the bar shows. */
  other?: string;
  /**
   * The stored result of the shown experiment: its status in words, whether it is a result ("found"), breaks a constraint
   * or found no finite value, and its objective with its unit. `stale` when the project is no longer the definition it ran.
   */
  result?: { status: string; outcome: "found" | "infeasible" | "not finite"; objective: string; stale: boolean };
  /** The first problem that keeps the shown experiment from running, with the name of the part it is in. A `step` is the next step of an unfinished project, not a fault. */
  blocked?: { part: string; message: string; step?: string };
}

export function barStatus({ id, name, run, other, result, blocked }: BarInput): { kind: BarKind; text: string } {
  const own = run.state !== "idle" && run.id === id;
  if (own && run.state === "running") return { kind: "running", text: `Running "${name}".` };
  // what must be done before a run comes before anything a past run found
  // a blank project is not wrong: it says what to do next ("Add a variable to run.")
  if (blocked?.step) return { kind: "step", text: `${blocked.step} to run.` };
  if (blocked) return { kind: "blocked", text: `Fix ${blocked.part} to run. ${blocked.message}` };
  if (own && run.state === "error") return { kind: "error", text: run.message };
  const kept = result ? " The earlier result is kept." : "";
  if (own && run.state === "cancelled") return { kind: "cancelled", text: `Run cancelled. Nothing was kept from it.${kept}` };
  // a run of another experiment that ended while this one is shown is said, and never as this one's outcome
  const elsewhere = own || !other ? ""
    : run.state === "done" ? ` The run of "${other}" has finished.`
    : run.state === "error" ? ` The run of "${other}" failed. ${run.message}`
    : "";
  if (!result) return { kind: "ready", text: `Ready. No runs yet.${elsewhere}` };
  if (result.stale) return { kind: "stale", text: `Ready. The stored result is of an earlier definition.${elsewhere}` };
  const kind = result.outcome === "found" ? "done" : result.outcome === "infeasible" ? "infeasible" : "error";
  // the end of a run is announced with its objective, so that a screen reader hears the value too (S9.3)
  return own && run.state === "done" ? { kind, text: `Run finished. ${result.status}.${result.objective ? ` Objective ${result.objective}.` : ""}` } : { kind, text: `Ready. Last run: ${result.status}.${elsewhere}` };
}
