// The page of one run: the run in full, and the population that its solver kept at the end of
// the run, member by member. Runs stay in this browser only.

import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Inspection, Member } from "../../engine/run.ts";
import type { PlainSolution } from "../../engine/project.ts";
import { ConstraintTable } from "./Candidate.tsx";
import { checksOf, count, type Experiment, show, withUnit } from "./draft.ts";
import { Result, solverName } from "./Experiment.tsx";
import { breach } from "../../export/report.ts";
import type { HelpReply, HelpRequest } from "./protocol.ts";
import { deleteRun, pinRun, RUNS_KEPT, type StoredResult } from "./storage.ts";
import { Alert, Disclosure } from "./ui/controls.tsx";
import { Icon } from "./ui/Icon.tsx";
import { messageOf } from "./util.ts";

type Help = (request: HelpRequest) => Promise<HelpReply>;

interface RunsProps {
  /** The run that this page is about. */
  run: StoredResult;
  /** Its name, for the heading: "Run 7 · GA 1". */
  heading: string;
  /** True when the problem or the solver is no longer what the run used. */
  changed: boolean;
  /** Its solver as it is now, while the project still has it. */
  setup?: Experiment;
  /** The run of the same solver before this one, for the settings that changed since. */
  previous?: StoredResult;
  /** Absent while a run is going on, or when the solver is gone. */
  onRerun?: () => void;
  /** Tests a solution of a front under Test a Candidate. */
  onCandidate?: (solution: PlainSolution) => void;
  help: Help;
  /** The downloads of a run. */
  downloads: (run: StoredResult) => ReactNode;
  /** Told after the run was deleted, with its record as it was stored, so that Undo can put it back. Absent, Pin and Delete are not offered: another tab edits the project (decision 73). */
  onDeleted?: (record: unknown) => void;
  /** Told after the run was pinned or unpinned, because the tree marks the pinned runs. */
  onPinned?: () => void;
}

/** The page of one run: the run in full, with Pin and Delete, and its population. Other runs are reached from the tree and from the page of their solver. */
export function Runs({ run, heading: title, changed, setup, previous, onRerun, onCandidate, help, downloads, onDeleted, onPinned }: RunsProps) {
  const [failure, setFailure] = useState("");
  const act = (work: () => Promise<void>) => () => work().catch((error) => setFailure(`The run could not be changed. ${messageOf(error)}`));
  const pin = act(async () => {
    await pinRun(run, !run.pinned);
    onPinned?.();
  });
  const remove = act(async () => {
    onDeleted?.(await deleteRun(run.id!));
  });

  const picker = (
    <div className="run-picker">
      {run.id && onDeleted && (
        <div className="row actions">
          <button type="button" className="btn btn-quiet btn-compact" onClick={pin}><Icon name="pin" />{run.pinned ? "Unpin" : "Pin"}</button>
          <button type="button" className="btn btn-quiet btn-compact" onClick={remove}><Icon name="trash" />Delete this run</button>
          <p className="hint">Each solver keeps its last {RUNS_KEPT} runs, in this browser only. A pinned run is never dropped, and it counts toward the {RUNS_KEPT}.</p>
        </div>
      )}
      {failure && <Alert kind="danger" role="alert"><strong>Problem:</strong> {failure}</Alert>}
    </div>
  );
  /** Moves a part of the page into view, below the run bar, and gives its heading the focus. */
  const reach = (id: string) => () => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  };
  return (
    <>
      {/* local links: the population starts far below a long result */}
      <nav className="row actions" aria-label="On this page">
        <span className="hint">On this page:</span>
        <button type="button" className="btn btn-quiet btn-compact" onClick={reach("result-heading")}>Result</button>
        <button type="button" className="btn btn-quiet btn-compact" onClick={reach("population-heading")}>Population</button>
      </nav>
      <Result stored={run} heading={title} changed={changed} setup={setup} previous={previous} onRerun={onRerun} onCandidate={onCandidate} picker={picker}>{downloads(run)}</Result>
      <Population key={run.id ?? "unsaved"} run={run} help={help} />
    </>
  );
}

/** One sentence on what a solver keeps at the end of a run, for `n` members. */
function aboutMembers(method: string, n: number): string {
  const one = `${solverName(method)} keeps one current solution, not a population. This is that solution at the end of the run, and it may be worse than the best solution found.`;
  const said: Record<string, string> = {
    pso: `The ${n} particles at their positions at the end of the run, not their personal bests.`,
    cmaes: `CMA-ES keeps a distribution, not a population. These are the ${n} samples of its last generation.`,
    random: `Random Search keeps nothing from one step to the next. These are the ${n} candidates of its last step.`,
    lshade: `The population at the end of the run. L-SHADE shrinks it as the budget is used, so it ends with ${n} members.`,
    sa: `Simulated Annealing keeps ${n} current solutions, and each one moves on its own.`,
    nelder_mead: `Nelder-Mead keeps a simplex, not a population. These are its ${n} points at the end of the run.`,
    acor: `ACOR keeps an archive of the ${n} best solutions found so far, from best to worst.`,
    hs: `Harmony Search keeps a memory of the ${n} best harmonies found so far.`,
    ipop_cmaes: `IPOP-CMA-ES keeps a distribution, not a population. These are the ${n} samples of the last generation of its last restart.`,
    abc: `The ${n} food sources at the end of the run.`,
    ba: `The ${n} sites at the end of the run, from best to worst.`,
    as: `The ${n} ants of the last colony, not the best solution so far.`, acs: `The ${n} ants of the last colony, not the best solution so far.`,
    mmas: `The ${n} ants of the last colony, not the best solution so far.`,
    hill_climbing: one, tabu: one, vns: one, ils: one, grasp: one,
  };
  return said[method] ?? `The ${n} members of the population at the end of the run.`;
}

/** The rows of a population shown before "Show All". */
const ROWS = 10;

type SortKey = "member" | "rank" | "objective" | "violation";
const COLUMNS: [SortKey, string][] = [["member", "Member"], ["rank", "Rank"], ["objective", "Objective"], ["violation", "Breach"]];
const evaluated = (m: Member) => Number.isFinite(m.violation);
/**
 * How a member breaks the constraints, in each constraint's own unit (decision 20), as the result's table says it:
 * "None", or each broken constraint with its breach. A run stored before the sides were kept has only the solver's scaled total.
 */
function breachOf(m: Member, constraints: NonNullable<StoredResult["project"]["constraints"]>): string {
  if (!m.sides) return m.violation === 0 ? "None" : "Not recorded";
  const broken = constraints.map((c, i) => ({ c, words: c.enabled === false ? "None" : breach({ op: c.op, unit: c.unit, tolerance: c.tolerance, relativeTolerance: c.relative_tolerance, left: m.sides![2 * i], right: m.sides![2 * i + 1] }) }))
    .filter(({ words }) => words !== "None");
  if (broken.length === 0) return "None";
  return broken.map(({ c, words }) => (constraints.length > 1 ? `${c.name}: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words)).join("; ");
}

/** The members of the run's population in a table that sorts, and one member in full, with previous and next. */
function Population({ run, help }: { run: StoredResult; help: Help }) {
  const members = run.population;
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "rank", up: true });
  const [at, setAt] = useState(0);
  const [everyRow, setEveryRow] = useState(false);
  const order = useMemo(() => {
    const all = Array.from({ length: members?.length ?? 0 }, (_, i) => i);
    if (!members) return all;
    const value = (i: number) => (sort.key === "member" ? i : sort.key === "rank" ? members[i].rank : sort.key === "objective" ? members[i].objective : members[i].violation);
    // Stable, so ties keep the order of the members. A member that was never evaluated, or a value that is not a number,
    // goes last in both directions: only the display, the stored ranks stay as they are.
    const last = (i: number) => !evaluated(members[i]) || Number.isNaN(value(i));
    return all.sort((a, b) => (last(a) || last(b) ? Number(last(a)) - Number(last(b)) : (sort.up ? value(a) - value(b) : value(b) - value(a)) || 0));
  }, [members, sort]);

  if (!members || members.length === 0) {
    return (
      <section aria-labelledby="population-heading" className="population">
        <h3 id="population-heading" tabIndex={-1}>Population at the end of the run</h3>
        <p className="empty">This run kept no population. A run stored by an earlier version of the app, or opened from a file, has only its result.</p>
      </section>
    );
  }
  const index = order[Math.min(at, order.length - 1)], member = members[index];
  const unit = run.project.objective?.unit;
  const step = (by: number) => setAt((k) => Math.min(Math.max(k + by, 0), order.length - 1));
  const keys = (event: KeyboardEvent) => {
    const moves: Record<string, () => void> = {
      ArrowUp: () => step(-1), ArrowLeft: () => step(-1), ArrowDown: () => step(1), ArrowRight: () => step(1),
      Home: () => setAt(0), End: () => setAt(order.length - 1),
    };
    // only from the table and the detail, never from a field
    if (!moves[event.key] || (event.target as HTMLElement).closest("input, textarea, select, [role=combobox]")) return;
    event.preventDefault();
    moves[event.key]();
  };
  const cut = members.some((m) => !evaluated(m));
  const constraints = run.project.constraints ?? [];
  // a project without constraints has no breach to show
  const columns = constraints.length ? COLUMNS : COLUMNS.filter(([key]) => key !== "violation");
  // A long population shows its first rows, and grows to the member shown when the keys move past them.
  const rows = everyRow ? order : order.slice(0, Math.max(ROWS, Math.min(at, order.length - 1) + 1));
  return (
    <section aria-labelledby="population-heading" className="population" onKeyDown={keys}>
      <h3 id="population-heading" tabIndex={-1}>Population at the end of run {run.number ?? ""}</h3>
      <p className="lead">
        {aboutMembers(run.result.method, members.length)}
        {/* one member has nothing to rank against, and its sentence already says that it may not be the best */}
        {members.length > 1 && <> The best solution of the run, shown above, is not always among them. Rank 0 is the best
          member: a smaller violation first, then a better objective, and members that tie share a rank.</>}
        {constraints.length > 0 && <> A breach is given in each constraint's own unit. The rank and the order of the Breach column follow the
          solver's total, in which each constraint is scaled.</>}
      </p>
      {cut && <p className="hint">A member marked "not evaluated" was never evaluated, because the budget ran out first.</p>}
      <div className="members">
        <div className="table-box members-list" tabIndex={0} role="group" aria-label="The members, one per row. Arrow keys move between them.">
          <table className="table">
            <thead>
              <tr>
                {columns.map(([key, label]) => (
                  <th key={key} scope="col" className={key === "member" || key === "violation" ? "" : "num"} aria-sort={sort.key === key ? (sort.up ? "ascending" : "descending") : undefined}>
                    <button type="button" className="btn btn-plain" onClick={() => (setSort({ key, up: sort.key === key ? !sort.up : true }), setAt(0))}>
                      {label}{sort.key === key && <Icon name={sort.up ? "arrow-up" : "arrow-down"} />}
                    </button>
                  </th>
                ))}
                <th scope="col">Feasible</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i, k) => {
                const m = members[i];
                return (
                  <tr key={i} className={i === index ? "row-link is-current" : "row-link"} onClick={() => setAt(k)}>
                    <th scope="row">
                      <button type="button" className="btn btn-plain" aria-current={i === index ? "true" : undefined} onClick={() => setAt(k)}>Member {i}</button>
                    </th>
                    <td className="num">{evaluated(m) ? m.rank : <><span aria-hidden="true">–</span><span className="visually-hidden">No rank</span></>}</td>
                    <td className="num">{evaluated(m) ? show(m.objectives ?? m.objective) : "Not evaluated"}</td>
                    {constraints.length > 0 && <td>{evaluated(m) ? breachOf(m, constraints) : ""}</td>}
                    <td>{evaluated(m) ? (m.violation === 0 ? "Yes" : "No") : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <MemberDetail run={run} member={member} index={index} unit={unit} help={help} place={`${Math.min(at, order.length - 1) + 1} of ${count(order.length)} in this order`}
          alone={order.length === 1}
          onPrevious={at > 0 ? () => step(-1) : undefined} onNext={at < order.length - 1 ? () => step(1) : undefined} />
      </div>
      {/* under the list, not inside its scrolled box, where it would be out of sight */}
      {rows.length < order.length && (
        <p><button type="button" className="btn btn-quiet btn-compact" onClick={() => setEveryRow(true)}>Show All {count(order.length)} Members</button></p>
      )}
    </section>
  );
}

interface DetailProps {
  run: StoredResult;
  member: Member;
  index: number;
  unit?: string;
  help: Help;
  place: string;
  /** True for a population of one member, which has nothing to step to. */
  alone: boolean;
  onPrevious?: () => void;
  onNext?: () => void;
}

/** One member: its codes, its values by variable, its objective, and every constraint with both sides, from the run's own definition. */
function MemberDetail({ run, member, index, unit, help, place, alone, onPrevious, onNext }: DetailProps) {
  const { project } = run;
  const [seen, setSeen] = useState<{ inspection?: Inspection; problem?: string }>({});
  const constrained = (project.constraints ?? []).length > 0;
  useEffect(() => {
    let live = true;
    setSeen({});
    // the constraints are worked out in the helper worker from the run's snapshot, never on the page
    if (constrained) {
      help({ type: "test", project, solution: member.solution }).then(
        (reply) => live && setSeen(reply.type === "tested" ? { inspection: reply.inspection } : { problem: reply.type === "error" ? reply.message : "The constraints could not be checked." }),
        (error) => live && setSeen({ problem: messageOf(error) }),
      );
    }
    return () => void (live = false);
  }, [project, member, constrained, help]);
  const ok = evaluated(member);
  return (
    <div className="member" role="group" aria-labelledby="member-heading">
      <div className="section-head">
        <h4 id="member-heading" aria-live="polite">Member {index}{!alone && <> <span className="hint">({place})</span></>}</h4>
        {!alone && (
          <div className="row actions">
            <button type="button" className="btn btn-quiet btn-compact" aria-disabled={onPrevious ? undefined : true} onClick={onPrevious}><Icon name="chevron-left" />Previous</button>
            <button type="button" className="btn btn-quiet btn-compact" aria-disabled={onNext ? undefined : true} onClick={onNext}>Next<Icon name="chevron-right" /></button>
          </div>
        )}
      </div>
      <dl className="facts">
        <dt>Rank</dt>
        <dd>{ok ? member.rank : "None, not evaluated"}</dd>
        <dt>Objective</dt>
        <dd className="value">{ok ? withUnit(member.objective, unit) : "Not evaluated"}</dd>
        <dt>Feasible</dt>
        <dd>{ok ? (member.violation === 0 ? "Yes" : "No") : "Not evaluated"}</dd>
      </dl>
      <div className="table-box" tabIndex={0} role="group" aria-label="The values of this member, one variable per row">
        <table className="table">
          <thead>
            <tr><th scope="col">Variable</th><th scope="col">Value</th><th scope="col">Unit</th></tr>
          </thead>
          <tbody>
            {project.variables.map((v) => (
              <tr key={v.name}>
                <th scope="row"><code>{v.name}</code></th>
                <td>{show(member.solution[v.name])}</td>
                <td>{("unit" in v && v.unit) || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* folded: the values above say the same to most readers */}
      <Disclosure summary={`Show the codes (${count(member.codes.length)} ${member.codes.length === 1 ? "value" : "values"} in [0, 1])`}>
        <p className="hint">The numbers that the solver works on, in the order of the variables. Decoding them gives the values above.</p>
        <p className="code member-codes">{member.codes.map((c) => show(c)).join(", ")}</p>
      </Disclosure>
      {constrained && (
        <>
          <h5>Constraints</h5>
          {seen.problem && <Alert kind="danger" role="alert"><strong>Problem:</strong> {seen.problem}</Alert>}
          {!seen.inspection && !seen.problem && <p className="hint">Checking the constraints.</p>}
          {seen.inspection && <ConstraintTable checks={checksOf(seen.inspection)} />}
        </>
      )}
    </div>
  );
}
