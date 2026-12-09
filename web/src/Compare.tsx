// Experiments (owner decision 54): the form that starts one (which solvers, how many runs each,
// one budget for all, and Random Search as a reference), and the descriptive summary of a kept one.
// In the code and the project file an experiment is still a comparison, and a solver an experiment.
// The summary describes the runs and never judges them: the solvers stay in the order of the
// project, and nothing is marked. The statistical tests (owner decision 53) are in a fold that is
// closed until the reader opens it.

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { checkComparable, DEFAULT_RUNS } from "../../engine/compare.ts";
import type { Project } from "../../engine/project.ts";
import type { SingleResult as RunResult } from "../../engine/run.ts";
import { comparisonCsv, describe, type DescribedComparison, describeFronts, type DescribedFronts, frontComparisonCsv, frontRunsCsv, gapToReference, refPointWords, runsCsv, SPREAD_NOISE } from "../../export/data.ts";
import { experimentFigures, runsFigure } from "../../export/figures/build.ts";
import { settingName } from "../../export/setting-names.ts";
import { METHOD_WORDS, P_VALUE_WORDS, TEST_NAME, testsOf } from "../../export/stats.ts";
import { dateText } from "../../export/report-html.ts";
import { comparisonChanged, formChoice, MAX_RUNS, type Plan, planComparison, plannedWords, REFERENCE, runsOf, type StoredComparison } from "./compare.ts";
import { count, experimentsOf, show } from "./draft.ts";
import { Figure } from "./Drawing.tsx";
import { solverName } from "./Experiment.tsx";
import type { HelpReply, HelpRequest, Issue } from "./protocol.ts";
import { Alert, Checkbox, Disclosure, Ways } from "./ui/controls.tsx";
import type { IconName } from "./ui/Icon.tsx";
import { CheckField, Field, Num, Problems } from "./ui/fields.tsx";
import { useCommands } from "./ui/commands.ts";
import { Icon } from "./ui/Icon.tsx";
import { SOLVER_SHORT } from "./names.ts";
import { Rows } from "./Problem.tsx";
import { chartSvg, comparisonSvg, fileName, frontsSvg, pngOf, saveFile } from "./share.ts";

/** What the form holds. It is kept while the user looks at other parts of the project. */
export interface CompareForm {
  /** The ids of the experiments that are left out. A new experiment is in until it is taken out. */
  left: string[];
  runs: unknown;
  /** The budget of every run, when the chosen experiments do not agree on one. Nothing until the user sets it. */
  budget?: unknown;
  reference: boolean;
}
export const COMPARE_FORM: CompareForm = { left: [], runs: DEFAULT_RUNS, reference: false };

const isCount = (v: unknown, max = Infinity): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max;
const number = (v: unknown) => (typeof v === "number" ? count(v) : String(v));
const problem = (message: string): Issue[] => [{ where: "", message }];

/** The summary of a stored comparison with the spread of each experiment, or why its runs cannot be summarized. */
export function summaryOf(stored: StoredComparison | undefined): { comparison?: DescribedComparison; fronts?: DescribedFronts; problem?: string } {
  if (!stored) return {};
  try {
    const runs = runsOf(stored), problems = checkComparable(runs);
    if (problems.length > 0) return { problem: problems.join(" ") };
    // several objectives: every indicator compared like an objective, the first of them in `comparison`
    if (stored.project.objectives) {
      const fronts = describeFronts(runs);
      return { comparison: fronts.indicators[0]?.comparison, fronts };
    }
    return { comparison: describe(runs) };
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
}

interface Props {
  project: Project;
  form: CompareForm;
  setForm: (form: CompareForm) => void;
  /** True while a comparison runs. Its progress is in the run bar, which stays in view. */
  running: boolean;
  /** How the last comparison ended, when it did not finish: it was cancelled, or it could not run. */
  ended?: { failed: boolean; text: string };
  /** The comparisons kept so far, each with its number. */
  kept: (StoredComparison & { number: number })[];
  onStart: (plan: Plan) => void;
  onCancel: () => void;
  /** Opens the page of a kept comparison. */
  onOpen: (number: number) => void;
  /** The place in the run bar for the button that runs the comparison. Until it is there, the button stays on the page. */
  slot?: HTMLElement | null;
}

/** The page of the group Comparisons: the form that starts a new one, and the kept ones as rows that open their pages. */
export function ComparePanel({ project, form, setForm, running, ended, kept, onStart, onCancel, onOpen, slot }: Props) {
  const experiments = experimentsOf(project);
  const { chosen, budget, differ, ready } = formChoice(experiments, form);
  useCommands({ "comparisons.run": running ? "An experiment is going on" : ready ? () => onStart(planComparison(project, chosen, form.runs as number, budget as number, form.reference)) : "Choose the solvers and the runs first" });
  return (
    <>
      <section aria-labelledby="panel-heading">
        <h3 id="panel-heading" tabIndex={-1}><Icon name="chart-column" />Experiments</h3>
        <p className="lead">
          One run of a randomized solver can be lucky or unlucky. An experiment runs each chosen solver several times, every run with its own seed
          and the same budget, and describes the runs side by side. Each experiment is kept in this browser.
        </p>
        <fieldset className="checks">
          <legend className="field-label">Solvers to run</legend>
          <div className="row actions">
            <button type="button" className="btn btn-quiet btn-compact" onClick={() => setForm({ ...form, left: [] })}>Select All</button>
            <button type="button" className="btn btn-quiet btn-compact" onClick={() => setForm({ ...form, left: experiments.map((e) => e.id) })}>Select None</button>
          </div>
          {/* one card per solver, with its icon: this algorithm with these settings (owner decision 54). The whole card toggles its check box. */}
          <ul className="cards choices" aria-label="The solvers">
            {experiments.map((e) => {
              const on = !form.left.includes(e.id);
              return (
                <li key={e.id} className={on ? "card is-chosen" : "card"}>
                  <label className="card-link">
                    <Checkbox
                      id={`compare-${e.id || "first"}`} aria-label={`${e.name || "Unnamed"} (${solverName(e.method)})`} checked={on}
                      onChange={(event) => setForm({ ...form, left: event.target.checked ? form.left.filter((id) => id !== e.id) : [...form.left, e.id] })}
                    />
                    <Icon name={`solver-${e.method}` as IconName} /><span className="card-title">{e.name || "Unnamed"}</span>
                  </label>
                  <span className="card-text">{solverName(e.method)}, {Number.isFinite(e.budget) ? count(e.budget) : String(e.budget)} evaluations</span>
                </li>
              );
            })}
          </ul>
          <p className="hint">One solver is enough: its runs are then compared with each other.</p>
          {chosen.length === 0 && <Problems issues={problem("Choose at least one solver.")} />}
        </fieldset>
        <div className="row">
          <Field
            label="Runs of each solver" className="narrow" hint={`From 1 to ${MAX_RUNS}. Run 0 has the seed of the solver's own run.`}
            issues={isCount(form.runs, MAX_RUNS) ? [] : problem(`The number of runs must be a whole number from 1 to ${MAX_RUNS}.`)}
          >
            {(tie) => <Num {...tie} value={form.runs} onChange={(runs) => setForm({ ...form, runs })} />}
          </Field>
          {/* always shown (S3.5): filled with the budget most of the chosen solvers have, and the solvers keep their own */}
          <Field
            label="Budget of every run (evaluations)" hint="The same for every solver. The solvers keep their own budgets."
            issues={chosen.length === 0 || isCount(budget) ? [] : problem("The budget must be a positive whole number of evaluations.")}
          >
            {(tie) => <Num {...tie} value={budget} onChange={(next) => setForm({ ...form, budget: next })} />}
          </Field>
        </div>
        {/* the usual numbers of runs, one click away. The field takes any other number. */}
        <div className="row actions">
          {[DEFAULT_RUNS, 20, 30].map((runs) => (
            <button key={runs} type="button" className="btn btn-quiet btn-compact" onClick={() => setForm({ ...form, runs })}>{runs} runs</button>
          ))}
          <p className="hint">Papers in this field usually report 20 to 30 runs.</p>
        </div>
        {differ && (
          <Alert kind="neutral" role="note">
            <strong>Note:</strong> the chosen solvers have different budgets ({chosen.map((e) => `${e.name}: ${number(e.budget)}`).join(", ")}).
            An experiment gives every run the same number of evaluations, so the budget above is used for all of them.
          </Alert>
        )}
        {project.objectives ? (
          <p className="hint">No Random Search reference: it solves one objective, and this project has several.</p>
        ) : (
          <CheckField
            label="Add Random Search as a reference" checked={form.reference} onChange={(reference) => setForm({ ...form, reference })}
            hint="Random Search tries random candidates with the same budget and the same number of runs. It needs no solver of its own."
          />
        )}
        {/* The one filled button of this page sits in the run bar, where Run is on the page of a solver. One button, so keyboard focus stays in place when a comparison starts or ends. */}
        {slot && createPortal(
          <button
            type="button" className={`btn run ${running ? "btn-secondary" : "btn-primary"}`} aria-disabled={!running && !ready ? true : undefined} data-tip={!running && !ready ? "Fix the problem below first." : undefined}
            onClick={running ? onCancel : () => ready && onStart(planComparison(project, chosen, form.runs as number, budget as number, form.reference))}
          >
            <Icon name={running ? "square" : "play"} />{running ? "Cancel Experiment" : "Run Experiment"}
          </button>,
          slot,
        )}
        {/* said to a screen reader when it changes. The progress in the run bar is not, so that not every run is read out. */}
        <div aria-live="polite">
          {running ? (
            <p className="hint">The experiment is running. You can keep working in this project. Leaving the project or closing the page stops it.</p>
          ) : ended ? (
            ended.failed ? <Alert kind="danger"><strong>Problem:</strong> {ended.text}</Alert> : <p className="hint">{ended.text}</p>
          ) : ready && (
            <p className="hint">The runs go on in the background: {plannedWords(experiments, { ...form, reference: form.reference && !project.objectives })}.</p>
          )}
        </div>
      </section>
      <section aria-labelledby="kept-heading">
        <h4 id="kept-heading">Kept Experiments</h4>
        {kept.length === 0 ? <p className="empty">No experiment yet.</p> : (
          <Rows
            label="The kept experiments, newest first" head={["Experiment", "Finished", "Solvers", "Runs of each", "Budget (evaluations)"]} numbers={["Runs of each", "Budget (evaluations)"]}
            rows={[...kept].reverse().map((c) => ({
              key: String(c.number), name: `Experiment ${c.number}`, label: `Open Experiment ${c.number}`, open: () => onOpen(c.number),
              cells: [dateText(c.finished) ?? "", c.experiments.map((e) => e.name).join(", "), count(c.experiments[0].results.length), count(c.experiments[0].setup.budget)],
            }))}
          />
        )}
      </section>
    </>
  );
}

/** The page of one kept experiment: its summary, its charts, its tests, what ran, its downloads and its Delete button (not offered without `onDelete`, while another tab edits the project). */
export function ComparisonPage({ stored, project, help, onShare, onDelete }: { stored: StoredComparison & { number: number }; project: Project; help: Help; onShare: () => void; onDelete?: () => void }) {
  return (
    <>
      <div className="section-head">
        <h3 id="panel-heading" tabIndex={-1}><Icon name="chart-column" />Experiment {stored.number}</h3>
        {onDelete && <button type="button" className="btn btn-quiet btn-compact" onClick={onDelete}><Icon name="trash" />Delete This Experiment</button>}
      </div>
      <Summary stored={stored} project={project} changed={comparisonChanged(stored, project)} help={help} onShare={onShare} />
    </>
  );
}

/** The solver's short name (NM), with its full name in a tooltip and for a screen reader. */
function SolverCell({ method }: { method: string }) {
  const full = solverName(method), short = SOLVER_SHORT[method]?.[0];
  return !short || short === full ? <td>{full}</td> : <td data-tip={full}>{short}<span className="visually-hidden"> ({full})</span></td>;
}

type Help = (request: HelpRequest) => Promise<HelpReply>;
async function written(help: Help, request: HelpRequest): Promise<string> {
  const reply = await help(request);
  if (reply.type === "text") return reply.text;
  throw new Error(reply.type === "error" ? reply.message : "The file could not be written.");
}

/**
 * The series of each solver of an experiment (decision 30: one color for each solver everywhere):
 * its place among the solvers of the project, found by name. Random Search and a solver that is
 * no longer in the project take the next places that no solver of the project has.
 */
export function seriesOf(names: string[], project: Project): number[] {
  const own = experimentsOf(project).map((e) => e.name);
  let next = own.length;
  return names.map((name) => (own.includes(name) ? own.indexOf(name) : next++));
}

/** What ran, for the report and the script of an experiment. */
const ranOf = (stored: StoredComparison) => stored.experiments.map((e) => ({
  name: e.name, method: e.setup.method, settings: e.results[0].settings, seed: e.setup.seed, seeds: e.results.map((r) => r.seed.run), ...(e.reference ? { reference: true } : {}),
}));

/**
 * The files of one kept experiment, made from its own stored record: the summary and the runs as
 * CSV, the charts as SVG and PNG, its report and its Python script. Their names carry its number.
 */
export function comparisonFiles(help: Help, stored: StoredComparison & { number?: number }, summary: DescribedComparison, charts: { series?: number[]; log?: boolean; what?: string } = {}, described?: DescribedFronts) {
  const base = `${fileName(stored.project.name)}-experiment${stored.number ? `-${stored.number}` : ""}`;
  const unit = stored.project.objective?.unit, first = stored.experiments[0];
  // several objectives: every file holds every indicator
  const fronts = stored.project.objectives ? (described ?? describeFronts(runsOf(stored))) : undefined;
  const sheet = fronts ? frontsSvg(fronts, { series: charts.series, log: charts.log }) : comparisonSvg(summary, charts);
  return {
    csv: () => saveFile(`${base}.csv`, fronts ? frontComparisonCsv(fronts) : comparisonCsv(summary), "text/csv"),
    runs: () => saveFile(`${base}-runs.csv`, fronts ? frontRunsCsv(runsOf(stored), fronts) : runsCsv(runsOf(stored), unit), "text/csv"),
    svg: sheet && (() => saveFile(`${base}-charts.svg`, sheet, "image/svg+xml")),
    png: sheet && (async () => saveFile(`${base}-charts.png`, await pngOf(sheet), "image/png")),
    report: async () => saveFile(`${base}-report.html`, await written(help, {
      type: "experiment-report",
      input: { project: stored.project, comparison: summary, ...(fronts && { fronts }), ran: ranOf(stored), finished: stored.finished, versions: stored.versions, number: stored.number, charts },
    }), "text/html"),
    python: async () => saveFile(`${base}.py`, await written(help, {
      type: "experiment-python", project: stored.project,
      experiment: { solvers: ranOf(stored), runs: first.results.length, budget: first.setup.budget, versions: stored.versions, number: stored.number },
    }), "text/x-python"),
  };
}

/** What each indicator of a front measures, in one sentence. */
const INDICATOR_WORDS: Record<string, string> = {
  hypervolume: "The hypervolume is the size of the region that the front dominates, up to the reference point.",
  igd: "IGD is the mean distance from each point of the true front to the nearest solution of the run's front.",
  gdPlus: "GD+ is the mean distance from each solution of the run's front to the true front, counting only where the solution is worse.",
  spacing: "Spacing is the spread of the distances between neighboring solutions of the front, 0 when they are evenly spaced.",
  size: "The front size is the number of solutions in the final front.",
};

const CHARTS = [
  { value: "overlay", label: "Convergence", note: "the median of the best value so far of each solver, against evaluations" },
  { value: "box", label: "Box Plot", note: "the spread of the final values: quartiles, median, mean and every run" },
  { value: "means", label: "Mean and Deviation", note: "the mean of the final values with one standard deviation on each side" },
  { value: "ecdf", label: "Distribution", note: "the share of runs that ended at or below each final value (the empirical cumulative distribution)" },
] as const;

function Summary({ stored, project, changed, help, onShare }: { stored: StoredComparison & { number: number }; project: Project; changed: boolean; help: Help; onShare: () => void }) {
  const { comparison: first, fronts, problem: unreadable } = useMemo(() => summaryOf(stored), [stored]);
  const series = useMemo(() => seriesOf(stored.experiments.map((e) => e.name), project), [stored, project]);
  // several objectives: the indicator in view, whose numbers fill the table, the tests and the charts
  const [key, setKey] = useState(fronts?.indicators[0]?.key);
  const indicator = fronts?.indicators.find((i) => i.key === key) ?? fronts?.indicators[0];
  const comparison = indicator?.comparison ?? first, what = indicator?.name;
  const prose = what && /^[A-Z][a-z]/.test(what) ? what.toLowerCase() : what; // "hypervolume" in a sentence, "IGD" as it is
  const [log, setLog] = useState(false);
  const [digits, setDigits] = useState(false);
  const [shown, setShown] = useState<(typeof CHARTS)[number]["value"]>("overlay");
  // the charts are the figures of the report and of the saved pictures
  const charts = useMemo(() => comparison && experimentFigures(comparison, { series, log, what }), [comparison, series, log, what]);
  const files = useMemo(() => comparison && comparisonFiles(help, stored, comparison, { series, log: log && charts?.canLog, what }, fronts), [help, stored, comparison, series, log, charts, what, fronts]);
  // the size of a front has no better direction, so it is not tested
  const tests = useMemo(() => comparison && (!indicator || indicator.sense) ? testsOf(comparison) : undefined, [comparison, indicator]);
  const [failure, setFailure] = useState("");
  const work = (what: string, job: () => unknown) => async () => {
    setFailure("");
    try {
      await job();
    } catch (error) {
      setFailure(`${what} could not be made. ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const runs = stored.experiments[0].results.length, unit = comparison?.unit;
  // the unit is said once, in the heading of each column of values (owner feedback F63)
  const inUnit = (name: string) => (unit ? `${name} (${unit})` : name);
  // six significant digits, or every digit the number has (S3.4)
  const value = (v: number) => (digits ? String(v) : show(v));
  const reference = comparison?.reference;
  const notFinite = comparison?.experiments.reduce((n, e) => n + e.notFinite, 0) ?? 0;
  const chart = charts?.[shown], about = CHARTS.find((c) => c.value === shown)!;
  return (
    <section aria-labelledby="comparison-heading" className="comparison">
      <h4 id="comparison-heading">Descriptive Statistics</h4>
      {changed && (
        <Alert kind="warning">
          <strong>Note:</strong> the project or one of these solvers has changed since this experiment. The numbers belong to the definition as it was then.
        </Alert>
      )}
      {unreadable && <Alert kind="danger"><strong>Problem:</strong> the stored runs cannot be summarized. {unreadable} Run the comparison again.</Alert>}
      {comparison && (
        <>
          {/* above the table and not its caption: a caption is as wide as the table, which scrolls in a narrow window */}
          {fronts && indicator ? (
            <>
              <Ways legend="Indicator" value={indicator.key} options={fronts.indicators.map((i) => ({ value: i.key, label: i.name }))} onChange={(v) => setKey(v as typeof key)} />
              <p id="comparison-words">
                Every solver was run {count(runs)} {runs === 1 ? "time" : "times"}, each run with its own seed and with {count(comparison.budget)} evaluations.
                Each run is measured by the indicators of its final front, all against one basis. {INDICATOR_WORDS[indicator.key]}{" "}
                {indicator.sense === null ? "Neither a larger nor a smaller front is better by itself, so its best and worst values and its tests are left out." : `A ${indicator.sense === "max" ? "larger" : "smaller"} value is better.`}{" "}
                The numbers are over the runs for which the indicator is defined, so read them together with the count of counted runs.
              </p>
              <p className="hint">
                {fronts.refPoint ? <>Reference point of the hypervolume: {refPointWords(fronts, show)}.</> : null}
                {fronts.objectives > 3 && " No hypervolume: Studio computes it exactly for 2 and 3 objectives only."}
                {!fronts.trueFront && " The true front is not known, so IGD and GD+ are not measured."}
                {fronts.derived && " The hypervolume of a run's own page uses a point derived from that run alone, so it can differ from this one."}
              </p>
            </>
          ) : (
            <p id="comparison-words">
              Every solver was run {count(runs)} {runs === 1 ? "time" : "times"}, each run with its own seed and with {count(comparison.budget)} evaluations.
              The objective is {comparison.sense === "min" ? "minimized" : "maximized"}{unit ? `, in ${unit}` : ""}. The median, the quartiles and the best
              value, the mean, the standard deviation and the worst value are over the counted runs only (feasible, with a finite objective value), so read
              them together with the count of feasible runs.
            </p>
          )}
          <CheckField label="More digits" checked={digits} onChange={setDigits} hint="Every digit of each value, instead of rounding to six digits." />
          <div className="table-box" tabIndex={0} role="group" aria-label="The summary, one solver per row">
            <table className="table" aria-describedby="comparison-words">
              <thead>
                <tr>
                  <th scope="col">Solver</th>
                  <th scope="col">Algorithm</th>
                  <th scope="col" className="num">Feasible runs</th>
                  {fronts && <th scope="col" className="num">Counted runs</th>}
                  <th scope="col" className="num">Evaluations used</th>
                  <th scope="col" className="num">{inUnit("Best")}</th>
                  <th scope="col" className="num">{inUnit("Median")}</th>
                  <th scope="col" className="num">{inUnit("Mean")}</th>
                  <th scope="col" className="num">{inUnit("Standard deviation")}</th>
                  <th scope="col" className="num">{inUnit("Worst")}</th>
                  <th scope="col" className="num">{inUnit("First to third quartile")}</th>
                  {reference !== undefined && <th scope="col" className="num">{inUnit("Gap to reference")}</th>}
                </tr>
              </thead>
              <tbody>
                {comparison.experiments.map((e, n) => (
                  <tr key={n}>
                    <th scope="row">{e.name}</th>
                    <SolverCell method={e.method} />
                    <td className="num">{e.feasibleRuns} of {e.runs}</td>
                    {fronts && <td className="num">{e.values.length} of {e.runs}</td>}
                    <td className="num">{e.evaluations.usedMin === e.evaluations.usedMax ? count(e.evaluations.usedMax) : `${count(e.evaluations.usedMin)} to ${count(e.evaluations.usedMax)}`}</td>
                    {e.objective && e.spread ? (
                      <>
                        <td className="num">{indicator && !indicator.sense ? "" : value(e.objective.best)}</td>
                        <td className="num">{value(e.objective.median)}</td>
                        <td className="num">{value(e.spread.mean)}</td>
                        <td className="num">{e.spread.sd === undefined ? "One run" : value(e.spread.sd)}</td>
                        <td className="num">{indicator && !indicator.sense ? "" : value(e.spread.worst)}</td>
                        <td className="num">{value(e.objective.q1)} to {value(e.objective.q3)}</td>
                        {reference !== undefined && <td className="num">{value(gapToReference(e.objective.median, reference, comparison.sense))}</td>}
                      </>
                    ) : <td colSpan={reference !== undefined ? 7 : 6}>No numbers, because no run was counted</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {reference !== undefined && (
            <p className="hint">
              The gap is how far the median is from the reference solution ({value(reference)}{unit ? ` ${unit}` : ""}), in the direction of
              {comparison.sense === "min" ? " minimizing: median less reference" : " maximizing: reference less median"}. A gap of 0 or less reaches the reference.
            </p>
          )}
          {notFinite > 0 && indicator && (
            <Alert kind="neutral" role="note">
              <strong>Note:</strong> {notFinite === 1 ? "one run has" : `${count(notFinite)} runs have`} no value of {prose}, because {indicator.key === "spacing" ? "its front has fewer than two feasible solutions" : "its front has no feasible solution"}.
              {notFinite === 1 ? " It is" : " They are"} left out of every number and chart of this indicator.
            </Alert>
          )}
          {notFinite > 0 && !indicator && (
            <Alert kind="neutral" role="note">
              <strong>Note:</strong> {notFinite === 1 ? "one run ended" : `${count(notFinite)} runs ended`} feasible with no finite objective value. They are counted
              as feasible runs but left out of every number and chart.
            </Alert>
          )}
          <p>These numbers only describe the runs, and the conclusion is the reader's.</p>
          <Disclosure summary="How these numbers are found">
            <p className="hint">
              The standard deviation is that of a sample (divided by the number of runs less one). A standard deviation below {SPREAD_NOISE} of the
              size of the mean is rounding, not a difference between runs, and is shown as 0. Quartiles are found by linear interpolation between the
              sorted values. With few counted runs they say little.
            </p>
          </Disclosure>
          {tests && tests.best !== undefined && comparison.experiments.length > 1 && (
            <Disclosure summary="Statistical Tests">
              <p>
                {TEST_NAME}, over the counted runs{prose ? ` of ${prose}` : ""}: each solver against {comparison.experiments[tests.best].name}, the solver with the best median.
              </p>
              <div className="table-box" tabIndex={0} role="group" aria-label="The tests, one solver per row">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Solver</th>
                      <th scope="col" className="num">Counted runs</th>
                      <th scope="col" className="num">U</th>
                      <th scope="col" className="num">p-value</th>
                      <th scope="col">Method</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.experiments.map((e, n) => {
                      const t = tests.tests[n];
                      return (
                        <tr key={n}>
                          <th scope="row">{e.name}</th>
                          <td className="num">{count(e.values.length)}</td>
                          {n === tests.best ? <td colSpan={3}>The solver every other is tested against</td>
                            : !t ? <td colSpan={3}>Not tested, because no run was counted</td>
                            : (
                              <>
                                <td className="num">{value(t.u)}</td>
                                <td className="num">{Number.isNaN(t.p) ? "None (all values equal)" : digits ? String(t.p) : t.p.toPrecision(3)}</td>
                                <td>{METHOD_WORDS[t.method]}</td>
                              </>
                            )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="hint">{P_VALUE_WORDS}</p>
            </Disclosure>
          )}
          <h4>Charts</h4>
          {charts?.box ? (
            <>
              <div className="row actions">
                <Ways legend="The chart in view" value={shown} options={CHARTS.map(({ value: v, label }) => ({ value: v, label }))} onChange={(v) => setShown(v as typeof shown)} />
                {charts.canLog
                  ? <CheckField label="Log scale" checked={log} onChange={setLog} hint="For the value axis, here and in the downloads." />
                  : <p className="hint">No log scale: some values are zero or negative.</p>}
              </div>
              <p className="hint">This chart shows {prose && shown === "overlay" ? `the median ${prose} of the front of each solver, against evaluations` : prose ? about.note.replace(/final values?/, `final ${prose}`) : about.note}. Each solver has its own color, line and mark in every chart.</p>
              {chart ? <Figure key={shown} figure={chart} label={chart.title} lead={about.label} /> : <p className="empty">No run recorded enough values for this chart.</p>}
              {chart && (
                <div className="row actions">
                  <button type="button" className="btn btn-quiet btn-compact" onClick={work("The chart", () => saveFile(`${fileName(stored.project.name)}-experiment-${stored.number}-${indicator ? `${indicator.key}-` : ""}${shown}.svg`, chartSvg(chart), "image/svg+xml"))}><Icon name="download" />This Chart (SVG)</button>
                  <button type="button" className="btn btn-quiet btn-compact" onClick={work("The chart", async () => saveFile(`${fileName(stored.project.name)}-experiment-${stored.number}-${shown}.png`, await pngOf(chartSvg(chart)), "image/png"))}><Icon name="download" />This Chart (PNG)</button>
                </div>
              )}
            </>
          ) : <p className="empty">No solver has a counted run, so there is no chart.</p>}
        </>
      )}
      <Disclosure summary="What ran: the solvers and the seeds">
        <div className="table-box" tabIndex={0} role="group" aria-label="The settings and the seeds of every solver">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Solver</th>
                <th scope="col">Algorithm and settings</th>
                <th scope="col" className="num">Base seed</th>
                <th scope="col">Seeds of runs 0 to {runs - 1}</th>
              </tr>
            </thead>
            <tbody>
              {stored.experiments.map((e, n) => (
                <tr key={n}>
                  <th scope="row">{e.name}</th>
                  <td>{solverName(e.setup.method)}{Object.entries(e.results[0].settings).map(([key, v]) => `, ${settingName(e.setup.method, key)} = ${v === null ? "chosen by the solver" : show(v)}`).join("")}</td>
                  <td className="num">{e.setup.seed}</td>
                  <td>{e.results.map((r) => r.seed.run).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {stored.experiments.some((e) => e.reference) && <p className="hint">{REFERENCE.name} was added by the experiment. It starts from the base seed of the first chosen solver.</p>}
      </Disclosure>
      <p className="hint">
        Finished {dateText(stored.finished)}. App version {stored.versions.app}, tested with ypea {stored.versions.ypeaTested}.
        The project definition that these runs used is stored with them.
      </p>
      {files && (
        <>
          <h4>Downloads of Experiment {stored.number}</h4>
          <div className="row actions">
            <button type="button" className="btn btn-secondary btn-compact" onClick={work("The report", files.report)}><Icon name="download" />Report of This Experiment (HTML)</button>
            <button type="button" className="btn btn-secondary btn-compact" onClick={work("The Python script", files.python)}><Icon name="download" />Python Script</button>
            <button type="button" className="btn btn-secondary btn-compact" onClick={work("The summary file", files.csv)}><Icon name="download" />Summary (CSV)</button>
            <button type="button" className="btn btn-secondary btn-compact" onClick={work("The runs file", files.runs)}><Icon name="download" />Runs (CSV)</button>
            {files.svg && <button type="button" className="btn btn-secondary btn-compact" onClick={work("The charts", files.svg)}><Icon name="download" />All Charts (SVG)</button>}
            {files.png && <button type="button" className="btn btn-secondary btn-compact" onClick={work("The charts", files.png)}><Icon name="download" />All Charts (PNG)</button>}
            <button type="button" className="btn btn-quiet btn-compact" onClick={onShare}>All Downloads<Icon name="chevron-right" /></button>
          </div>
          <p className="hint">
            The script repeats every run with ypea and prints the same numbers.{fronts ? " The charts of several objectives are drawn here only." : " With matplotlib installed it also saves these charts."}
            Pictures are drawn at 300 dots per inch, with the scale chosen above.
          </p>
          {failure && <Alert kind="danger" role="alert"><strong>Problem:</strong> {failure}</Alert>}
        </>
      )}
    </section>
  );
}

/**
 * The chart of the Solvers page (S7.2): the best value during the newest run of each solver, one
 * line for each, in the solver's own color. `runs` holds only runs of the current definition.
 */
export function NewestRunsChart({ runs, unit, left }: { runs: { name: string; series: number; result: RunResult }[]; unit?: string; left: number }) {
  const [log, setLog] = useState(false);
  const figure = useMemo(() => (runs.length ? runsFigure(runs, unit, log) : undefined), [runs, unit, log]);
  if (!figure) return null;
  return (
    <>
      <h4>Newest Runs</h4>
      {figure.canLog && <CheckField label="Log scale" checked={log} onChange={setLog} />}
      <Figure figure={figure} label={figure.title} />
      {left > 0 && <p className="hint">{left === 1 ? "One solver is" : `${count(left)} solvers are`} left out: no run yet, or the newest run is of an earlier definition.</p>}
    </>
  );
}
