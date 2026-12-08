// Try It (owner decision 55): an expression is evaluated for one candidate and its value is shown
// as a number, a table or a chart, or its error with the line. It sits under Functions, the
// objective and the constraints. The expression runs in the helper worker, like every text of a
// project, and nothing of it is stored in the project: it is a scratch tool.

import { type KeyboardEvent, type MouseEvent, useMemo, useState } from "react";
import { objectiveName, objectivesOf, type PlainSolution, type Project, TRY_FIELD, type TryOutcome } from "../../engine/project.ts";
import { type FrontResult, isFrontResult } from "../../engine/run.ts";
import { runFrontFigure, seriesFigure } from "../../export/figures/build.ts";
import { count, show } from "./draft.ts";
import { Figure, whereOf } from "./Drawing.tsx";
import { nearestMark, stepMark } from "./front-view.ts";
import { namesOf } from "./Problem.tsx";
import { forDraw, type HelpReply, type HelpRequest } from "./protocol.ts";
import type { StoredResult } from "./storage.ts";
import { Code } from "./ui/Code.tsx";
import { Alert, Disclosure, Select } from "./ui/controls.tsx";
import { Field } from "./ui/fields.tsx";
import { Grid, MAX_COLUMNS } from "./Slices.tsx";
import { Icon } from "./ui/Icon.tsx";

interface Props {
  project: Project;
  help: (request: HelpRequest) => Promise<HelpReply>;
  /** The kept runs: the best solution of each one that has one is a candidate, and so is each solution of a front. */
  runs?: StoredResult[];
  runLabel: (stored: StoredResult) => string;
}

type Answer = { expression: string; solution?: PlainSolution; outcome: TryOutcome };

const failure = (reply: HelpReply, otherwise: string): TryOutcome => ({ error: reply.type === "error" ? reply.message.replace(/^Project file: /, "") : otherwise });

export function TryIt({ project, help, runs, runLabel }: Props) {
  const [expression, setExpression] = useState("");
  const [picked, setPicked] = useState("baseline");
  /** The random candidate: drawn at the first Evaluate and kept, so that several expressions can be tried on it, until Draw Another. */
  const [drawn, setDrawn] = useState<PlainSolution>();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer>();
  /** The position of the solution picked on a front, in the order of the front (by its first objective, owner decision 69). */
  const [member, setMember] = useState(0);

  const best = (runs ?? []).filter((r): r is StoredResult & { number: number } => r.number !== undefined && !isFrontResult(r.result));
  const fronts = (runs ?? []).filter((r): r is StoredResult & { number: number; result: FrontResult } => r.number !== undefined && isFrontResult(r.result));
  const options = [
    ...(project.baseline ? [{ value: "baseline", label: `Baseline: ${project.baseline.label || "unnamed"}` }] : []),
    ...(project.reference?.solution ? [{ value: "reference", label: `Reference solution: ${project.reference.label || "unnamed"}` }] : []),
    { value: "random", label: "Random candidate" },
    ...best.map((r) => ({ value: `run.${r.number}`, label: `Best of ${runLabel(r)}` })),
    ...fronts.map((r) => ({ value: `front.${r.number}`, label: `Front of ${runLabel(r)}` })),
  ];
  const chosen = options.some((o) => o.value === picked) ? picked : options[0].value;
  const front = fronts.find((r) => `front.${r.number}` === chosen);
  const at = Math.min(member, Math.max(0, (front?.result.front.solutions.length ?? 1) - 1));

  const evaluate = async (redraw = false) => {
    const text = expression;
    if (text.trim() === "" || busy) return;
    // the stored comparison values are left out, as in the candidate test, so that one that no longer fits does not block this
    const { baseline, reference, ...rest } = project;
    setBusy(true);
    let solution: PlainSolution | undefined;
    if (chosen === "random") {
      solution = redraw ? undefined : drawn;
      if (!solution) {
        // the seed comes from the browser, and the draw itself from the seeded generator of the engine
        const reply = await help({ type: "random", project: forDraw(rest), seed: crypto.getRandomValues(new Uint32Array(1))[0] });
        if (reply.type !== "candidate") {
          setBusy(false);
          return setAnswer({ expression: text, outcome: failure(reply, "No candidate was drawn.") });
        }
        solution = reply.solution;
        setDrawn(solution);
      }
    } else if (front) {
      solution = front.result.front.solutions[at] as PlainSolution | undefined;
    } else {
      const run = best.find((r) => `run.${r.number}` === chosen)?.result;
      solution = chosen === "baseline" ? baseline?.solution : chosen === "reference" ? reference?.solution : run && !isFrontResult(run) ? run.best.solution : undefined;
    }
    if (!solution) {
      setBusy(false);
      return setAnswer({ expression: text, outcome: { error: "This candidate is no longer there. Pick another one." } });
    }
    const reply = await help({ type: "try", project: rest, solution, expression: text });
    setBusy(false);
    setAnswer({ expression: text, solution, outcome: reply.type === "tried" ? reply.outcome : failure(reply, "The evaluation gave no answer.") });
  };

  const outcome = answer?.outcome;
  // an error in the expression itself is shown at the field, with its line, while the text is the one that was evaluated
  const own = outcome && "error" in outcome && outcome.field === TRY_FIELD && answer!.expression === expression
    ? [{ where: "try", message: outcome.error, line: outcome.line, column: outcome.column }] : [];

  return (
    <section aria-labelledby="try-heading">
      <h4 id="try-heading">Try It</h4>
      <p className="hint">Evaluate an expression for one candidate to see what it gives, for example a function that you are writing. Nothing here is saved in the project.</p>
      <Field label="Expression to try" issues={own} className="wide" hint="Any expression that the objective could hold, also one that gives a list or a table.">
        {(tie) => <Code tie={tie} value={expression} onChange={setExpression} mode="line" names={namesOf(project)} issues={own} />}
      </Field>
      <div className="row">
        <Field label="Candidate">
          {(tie) => <Select {...tie} value={chosen} options={options} onChange={(value) => (setPicked(value), setMember(0))} />}
        </Field>
        <button type="button" className="btn btn-secondary beside-field" aria-busy={busy || undefined} disabled={expression.trim() === ""} onClick={() => void evaluate()}>
          {busy && <Icon name="loader-circle" />}Evaluate
        </button>
        {chosen === "random" && drawn && (
          <button type="button" className="btn btn-quiet beside-field" disabled={expression.trim() === ""} onClick={() => void evaluate(true)}>
            <Icon name="solver-random" />Draw Another
          </button>
        )}
      </div>
      {front && <FrontPicker stored={front} at={at} onPick={setMember} />}
      {/* one short sentence for a screen reader, not the whole table or chart */}
      <p className="visually-hidden" aria-live="polite">{answer && !busy ? said(answer.outcome) : ""}</p>
      {answer && <Value project={project} answer={answer} />}
    </section>
  );
}

/**
 * The choice of one solution of a front (owner decision 69): a select in the order of the front, with the objective
 * values of each, and the front as a chart. A click on the chart picks the nearest mark, and the left and right arrow
 * keys, Home and End step along the front while the chart has the focus. The chart draws the feasible solutions only,
 * as the run's page does, so a solution that breaks a constraint is picked in the select alone.
 */
function FrontPicker({ stored, at, onPick }: { stored: StoredResult & { result: FrontResult }; at: number; onPick: (i: number) => void }) {
  const { result: { front }, project } = stored;
  const objectives = objectivesOf(project), names = objectives.map((o, k) => objectiveName(o, k)), units = objectives.map((o) => o.unit);
  const drawn = useMemo(() => front.objectives.flatMap((_, i) => (front.feasible[i] ? [i] : [])), [front]);
  const mark = drawn.indexOf(at);
  const figure = useMemo(
    () => runFrontFigure(names, drawn.map((i) => front.objectives[i]), project.reference?.front, [0, 1], units, mark < 0 ? undefined : mark),
    [stored, drawn, mark],
  );
  const words = (i: number) => `Solution ${i}: ${names.map((name, k) => `${name} = ${show(front.objectives[i][k])}${units[k] ? ` ${units[k]}` : ""}`).join(", ")}${front.feasible[i] ? "" : ", breaks a constraint"}`;
  const click = (event: MouseEvent<HTMLDivElement>) => {
    const svg = event.currentTarget.querySelector("svg");
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const k = nearestMark(figure.probes ?? [], ((event.clientX - box.left) / box.width) * figure.width, ((event.clientY - box.top) / box.height) * figure.height);
    if (k !== undefined) onPick(drawn[k]);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const k = stepMark(drawn.length, mark < 0 ? undefined : mark, event.key);
    if (k === undefined) return;
    event.preventDefault();
    onPick(drawn[k]);
  };
  return (
    <>
      {/* in a row, as the Candidate above, so that the select is as wide and the hint does not wrap at the select's width */}
      <div className="row">
        <Field label="Solution of the front" hint={`In the order of the front, by ${names[0]}, as on the page of the run. A click on the chart picks a solution too.`}>
          {(tie) => <Select {...tie} value={String(at)} options={front.objectives.map((_, i) => ({ value: String(i), label: words(i) }))} onChange={(v) => onPick(Number(v))} />}
        </Field>
      </div>
      {drawn.length > 0 && (
        <div className="chart-read">
          <Figure figure={figure} label="The front of the run. A click, or the left and right arrow keys, pick a solution." box={{ onClick: click, onKeyDown: key }} />
          <p className="hint" aria-live="polite">{mark < 0 ? "This solution breaks a constraint, so it is not on the chart. " : ""}{words(at)}.</p>
        </div>
      )}
    </>
  );
}

const said = (outcome: TryOutcome) =>
  "error" in outcome ? `The expression could not be evaluated. ${outcome.error}`
  : outcome.shape === "number" ? `Value: ${show(outcome.value)}.`
  : `The value is ${outcome.shape === "list" ? `a list of ${count((outcome.value as number[]).length)} numbers` : outcome.shape === "table" ? "a table" : "the groups of a partition"}.`;

/** The candidate that was used and what the expression gave for it. */
function Value({ project, answer }: { project: Project; answer: Answer }) {
  const { outcome, solution } = answer;
  const figure = useMemo(() => {
    if (!("value" in outcome) || outcome.shape !== "list") return undefined;
    const name = answer.expression.trim().length <= 40 ? answer.expression.trim() : "Value";
    return seriesFigure(name, outcome.value as number[], [" The expression of Try It gives this list for the candidate."]);
  }, [outcome, answer.expression]);
  const candidate = solution && <p className="code solution-text">{Object.entries(solution).map(([name, value]) => `${name} = ${show(value)}`).join("; ").slice(0, 400)}</p>;
  if ("error" in outcome) {
    if (outcome.field === TRY_FIELD) return candidate ?? null;
    return (
      <>
        {candidate}
        <Alert kind="danger"><strong>The expression could not be evaluated.</strong> {whereOf(project, outcome.field, outcome.line)}{outcome.error}</Alert>
      </>
    );
  }
  const { value, shape } = outcome;
  return (
    <>
      {candidate}
      {shape === "number" && <p><strong>Value:</strong> <code>{Number.isFinite(value) ? show(value) : `${show(value)} (not a finite number)`}</code></p>}
      {shape === "list" && (
        figure ? (
          <>
            <Figure figure={figure} label="The value of the expression" />
            <Disclosure summary={`Values (${count((value as number[]).length)})`}><Grid rows={(value as number[]).map((v) => [v])} head={["Value"]} first="Position" /></Disclosure>
          </>
        ) : <Grid rows={(value as number[]).map((v) => [v])} head={["Value"]} first="Position" />
      )}
      {shape === "table" && <Grid rows={value as number[][]} head={Array.from({ length: Math.min((value as number[][])[0]?.length ?? 0, MAX_COLUMNS) }, (_, j) => String(j))} first="Row" />}
      {shape === "groups" && <Grid rows={(value as number[][]).map((g) => [show(g)])} head={["Members"]} first="Group" />}
    </>
  );
}
