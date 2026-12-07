// Try It (owner decision 55): an expression is evaluated for one candidate and its value is shown
// as a number, a table or a chart, or its error with the line. It sits under Functions, the
// objective and the constraints. The expression runs in the helper worker, like every text of a
// project, and nothing of it is stored in the project: it is a scratch tool.

import { useMemo, useState } from "react";
import { type PlainSolution, type Project, TRY_FIELD, type TryOutcome } from "../../engine/project.ts";
import { isFrontResult } from "../../engine/run.ts";
import { seriesFigure } from "../../export/figures/build.ts";
import { count, show } from "./draft.ts";
import { Figure, whereOf } from "./Drawing.tsx";
import { namesOf } from "./Problem.tsx";
import { forDraw, type HelpReply, type HelpRequest } from "./protocol.ts";
import type { StoredResult } from "./storage.ts";
import { Code } from "./ui/Code.tsx";
import { Alert, Disclosure, Select } from "./ui/controls.tsx";
import { Field } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";

/** The rows and columns of a value that are drawn as a table at most, so that a large value cannot stall the page. */
const MAX_ROWS = 200, MAX_COLUMNS = 20;

interface Props {
  project: Project;
  help: (request: HelpRequest) => Promise<HelpReply>;
  /** The kept runs: the best solution of each one that has one is a candidate. */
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

  const best = (runs ?? []).filter((r): r is StoredResult & { number: number } => r.number !== undefined && !isFrontResult(r.result));
  const options = [
    ...(project.baseline ? [{ value: "baseline", label: `Baseline: ${project.baseline.label || "unnamed"}` }] : []),
    ...(project.reference?.solution ? [{ value: "reference", label: `Reference solution: ${project.reference.label || "unnamed"}` }] : []),
    { value: "random", label: "Random candidate" },
    ...best.map((r) => ({ value: `run.${r.number}`, label: `Best of ${runLabel(r)}` })),
  ];
  const chosen = options.some((o) => o.value === picked) ? picked : options[0].value;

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
          {(tie) => <Select {...tie} value={chosen} options={options} onChange={setPicked} />}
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
      {/* one short sentence for a screen reader, not the whole table or chart */}
      <p className="visually-hidden" aria-live="polite">{answer && !busy ? said(answer.outcome) : ""}</p>
      {answer && <Value project={project} answer={answer} />}
    </section>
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

/** A value as the house table: the position of each row first, numbers on the right. Large values show their first rows and columns, and say so. */
function Grid({ rows, head, first }: { rows: (number | string)[][]; head: string[]; first: string }) {
  const columns = Math.max(0, ...rows.map((r) => r.length));
  const cut = rows.length > MAX_ROWS || columns > MAX_COLUMNS;
  if (rows.length === 0) return <p className="empty">The value is an empty list.</p>;
  return (
    <>
      <div className={`table-box${head.length === 1 ? " details-table" : ""}`} tabIndex={0} role="group" aria-label="The value of the expression">
        <table className="table">
          <thead><tr><th scope="col" className="num">{first}</th>{head.map((h) => <th key={h} scope="col" className={first === "Group" ? undefined : "num"}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((row, i) => (
              <tr key={i}>
                <th scope="row" className="num">{i}</th>
                {row.slice(0, MAX_COLUMNS).map((v, j) => <td key={j} className={typeof v === "number" ? "num" : undefined}>{typeof v === "number" ? show(v) : <code>{v}</code>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cut && <p className="hint">Shown: the first {count(Math.min(rows.length, MAX_ROWS))} of {count(rows.length)} rows and {count(Math.min(columns, MAX_COLUMNS))} of {count(columns)} columns.</p>}
    </>
  );
}
