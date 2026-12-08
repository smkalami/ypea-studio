// The Test part: a candidate typed by hand, taken from the baseline or drawn at random, and
// what the problem says about it. Also the two comparison values of a project: the baseline
// (a solution that the user already has) and the reference solution.

import { Fragment, useState } from "react";
import { type DetailsOutcome, objectiveName, objectivesOf, type PlainSolution, type Project } from "../../engine/project.ts";
import type { Inspection } from "../../engine/run.ts";
import { MAX_CODES, nest, type VariableSpec } from "../../engine/variables.ts";
import { breach, type ConstraintSeen, isNotFinite, NOT_FINITE, ruleWords } from "../../export/report.ts";
import { count, resizedReference, show, withUnit } from "./draft.ts";
import { DetailsView, Drawing } from "./Drawing.tsx";
import type { HelpReply, HelpRequest, Issue } from "./protocol.ts";
import { Alert, Checkbox } from "./ui/controls.tsx";
import { Field, Num, Problems } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Slices } from "./Slices.tsx";

/** The candidate as typed: one text for each variable, by its name. */
export type Texts = Record<string, string>;
/** What the last test found, with the candidate it was about. */
export type Outcome = { solution: PlainSolution; inspection: Inspection; curve?: number[]; details?: DetailsOutcome } | { failure: string };

type Layout = "number" | "list" | "rows" | "groups" | "tensor";
function layoutOf(v: VariableSpec): Layout {
  if (v.type === "partition") return "groups";
  if (v.type === "binary_partition") return "rows";
  if (!("shape" in v) || !Array.isArray(v.shape)) return "list";
  // a shape that the check refuses is typed as a list, so that nothing is made for a huge size
  const sound = v.shape.every((n) => Number.isInteger(n) && n >= 1) && v.shape.reduce((a, b) => a * b, 1) <= MAX_CODES;
  return (["number", "list", "rows"] as const)[v.shape.length] ?? (sound ? "tensor" : "list");
}
/** A variable of 3 or more axes: its shape and its values typed so far, in NumPy's order. Values not typed yet are 0. */
function tensorOf(v: VariableSpec, text: string): { shape: number[]; values: number[] } {
  const shape = (v as { shape: number[] }).shape, size = shape.reduce((a, b) => a * b, 1), typed = numbers(text);
  return { shape, values: Array.from({ length: size }, (_, k) => typed[k] ?? 0) };
}

const numbers = (text: string) => text.split(/[\s,]+/).filter(Boolean).map(Number);
/** For a list of yes or no values that is short enough for check boxes: its length. Otherwise 0. */
function checkSize(v: VariableSpec): number {
  const size = v.type === "binary" && Array.isArray(v.shape) && v.shape.length === 1 ? v.shape[0] : v.type === "binary_selection" ? v.n : 0;
  return Number.isInteger(size) && size > 0 && size <= 60 ? size : 0;
}
// a last empty line is not a group, but an empty line between others is an empty group
const lines = (text: string) => text.replace(/\n+$/, "").split("\n");

/** The typed candidate as a solution. Text that is not a number becomes NaN, which the engine refuses by name. */
export function parseCandidate(project: Project, texts: Texts): PlainSolution {
  return Object.fromEntries(project.variables.map((v) => {
    const text = texts[v.name] ?? "", layout = layoutOf(v);
    // check boxes that were never touched are zeros
    const boxes = checkSize(v), listed = numbers(text);
    const list = boxes ? Array.from({ length: Math.max(boxes, listed.length) }, (_, i) => listed[i] ?? 0) : listed;
    const value = layout === "number" ? (text.trim() === "" ? NaN : Number(text))
      : layout === "list" ? list
      : layout === "tensor" ? (({ shape, values }) => nest(values, shape))(tensorOf(v, text))
      : lines(text).map(numbers);
    return [v.name, value];
  }));
}

/** A solution as the texts of the form. */
export function candidateTexts(solution: PlainSolution): Texts {
  const text = (value: unknown): string =>
    Array.isArray(value) ? (value.some(Array.isArray) || value.length === 0 ? value.map(text).join("\n") : value.join(", ")) : String(value ?? "");
  return Object.fromEntries(Object.entries(solution).map(([name, value]) => [name, text(value)]));
}

const HINTS: Record<Layout, string> = {
  number: "One number.",
  list: "Numbers separated by commas.",
  rows: "One row per line, with the numbers of a row separated by commas.",
  groups: "One group per line, with the positions of a group separated by commas. An empty line is an empty group.",
  tensor: "Choose the positions of the first axes, then type the table of the last two in the grid. Values not typed are 0.",
};

function valuesHint(v: VariableSpec & Record<string, any>): string {
  const range = (v.type === "real" || v.type === "integer") && typeof v.lb === "number" && typeof v.ub === "number" ? ` From ${v.lb} to ${v.ub}.` : "";
  switch (v.type) {
    case "permutation": return `Every position from 0 to ${v.n - 1}, each once, separated by commas.`;
    case "selection": return `${v.k} different positions from 0 to ${v.n - 1}, separated by commas.`;
    case "binary_selection": return `${v.n} values of 0 or 1, with exactly ${v.k} ones.`;
    case "partition": return `${v.k} groups that share the positions 0 to ${v.n - 1}. ${HINTS.groups}`;
    case "binary_partition": return `${v.k} rows of ${v.n} values of 0 or 1, with one 1 in every column. ${HINTS.rows}`;
    default: return `${Array.isArray(v.shape) && v.shape.length ? `${v.shape.join(" by ")} values. ` : ""}${HINTS[layoutOf(v)]}${range}`;
  }
}

interface Props {
  project: Project;
  set: (project: Project, note?: string) => void;
  issues: Issue[];
  texts: Texts;
  setTexts: (texts: Texts) => void;
  outcome: Outcome | undefined;
  setOutcome: (outcome: Outcome | undefined) => void;
  /** Asks the helper worker, with the time limit. */
  help: (request: HelpRequest) => Promise<HelpReply>;
  /** Says a short status for screen readers. */
  say: (text: string) => void;
}

export function CandidatePanel({ project, set, issues, texts, setTexts, outcome, setOutcome, help, say }: Props) {
  const [busy, setBusy] = useState(false);
  const [baselineLabel, setBaselineLabel] = useState(project.baseline?.label ?? "Current solution");
  const goals = objectivesOf(project), unit = goals[0]?.unit;
  const blocked = issues.filter((i) => i.where !== "baseline" && i.where !== "reference" && !i.where.startsWith("experiment"));

  /** Tests a candidate and gives the solution when it is a valid one. */
  const test = async (candidate: Texts = texts): Promise<PlainSolution | undefined> => {
    const solution = parseCandidate(project, candidate);
    setBusy(true);
    // the comparison values are left out, so that a baseline that no longer fits does not block the test
    const { baseline, reference, ...rest } = project;
    const reply = await help({ type: "test", project: rest, solution });
    setBusy(false);
    if (reply.type === "tested") {
      setOutcome({ solution, inspection: reply.inspection, curve: reply.curve, details: reply.details });
      say(`Candidate tested. Objective ${withUnit(reply.inspection.objective, unit)}.${isNotFinite(reply.inspection.objective) ? ` ${NOT_FINITE}` : ""} ${reply.inspection.feasible ? verdict(reply.inspection.checks) : "A constraint is broken."}`);
      return solution;
    }
    const failure = reply.type === "error" ? reply.message.replace(/^Project file: /, "") : "The test gave no answer.";
    setOutcome({ failure });
    say(`The candidate could not be tested. ${failure}`);
    return undefined;
  };
  const fill = (solution: PlainSolution) => {
    const next = candidateTexts(solution);
    setTexts(next);
    void test(next);
  };
  const type = (name: string, text: string) => {
    setTexts({ ...texts, [name]: text });
    setOutcome(undefined);
  };
  /**
   * Draws a random candidate in the engine, from a new seed. Without a name every value is
   * replaced and tested. With one, only that variable takes its drawn value, and the others keep
   * what was typed: each variable is drawn from its own codes, so its value alone is a fair draw.
   */
  const random = async (name?: string) => {
    const { baseline, reference, ...rest } = project;
    const reply = await help({ type: "random", project: rest, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
    if (reply.type !== "candidate") return setOutcome({ failure: reply.type === "error" ? reply.message.replace(/^Project file: /, "") : "No candidate was drawn." });
    if (name === undefined) return fill(reply.solution);
    type(name, candidateTexts({ [name]: reply.solution[name] })[name]);
    say(`A random value of ${name} was drawn.`);
  };
  const draw = (name: string) => (
    <button type="button" className="btn btn-quiet btn-compact beside-field" aria-label={`Draw ${name} at random`} onClick={() => void random(name)}>
      <Icon name="solver-random" />Random
    </button>
  );
  const reference = project.reference, resized = resizedReference(project);
  const setReference = (next: NonNullable<Project["reference"]>, note?: string) => {
    const { reference: old, ...rest } = project;
    set(next.objective === undefined && next.solution === undefined ? rest : { ...rest, reference: next }, note);
  };

  return (
    <section aria-labelledby="panel-heading">
      <h3 id="panel-heading" tabIndex={-1}>Test a Candidate</h3>
      <p className="lead">
        Test one solution before any run. Its objective value and each constraint show whether the problem says what you mean.
        Type the values, draw all of them at random, or draw one variable with its Random button and type the others. Positions start at 0.
      </p>
      {blocked.length > 0 && <Alert kind="warning"><strong>Fix this first:</strong> {blocked[0].message}</Alert>}
      {project.variables.length === 0 && <p className="empty">The project has no variables yet. Add one under Variables, then test a candidate here.</p>}

      {(project.variables as (VariableSpec & Record<string, any>)[]).map((v) => {
        const layout = layoutOf(v), text = texts[v.name] ?? "";
        const size = checkSize(v);
        const label = `${v.name}${v.unit ? ` (${v.unit})` : ""}`;
        if (size > 0) {
          // yes or no values as check boxes, one for each position
          const values = numbers(text);
          const toggle = (i: number) => type(v.name, Array.from({ length: size }, (_, k) => ((k === i ? !values[k] : values[k] === 1) ? 1 : 0)).join(", "));
          return (
            <fieldset key={v.name} className="checks">
              <legend className="field-label"><code>{label}</code>: check the positions that are 1{v.type === "binary_selection" ? ` (exactly ${v.k})` : ""}</legend>
              <div className="check-list">
                {Array.from({ length: size }, (_, i) => (
                  <label key={i} className="check"><Checkbox checked={values[i] === 1} onChange={() => toggle(i)} />{i}</label>
                ))}
              </div>
              <div>{draw(v.name)}</div>
            </fieldset>
          );
        }
        if (layout === "tensor") {
          // one table of the last two axes at a time, as a tensor of data is edited
          const { shape, values } = tensorOf(v, text);
          return (
            <fieldset key={v.name} className="checks">
              <legend className="field-label"><code>{label}</code></legend>
              <p className="hint">{valuesHint(v)}</p>
              <Slices name={v.name} shape={shape} values={values} unit={v.unit} id={`candidate-${v.name}`} onChange={(next) => type(v.name, next.join(", "))} />
              <div>{draw(v.name)}</div>
            </fieldset>
          );
        }
        return (
          <div className="row" key={v.name}>
            <Field label={label} hint={valuesHint(v)} className={layout === "number" ? "" : "grow"}>
              {(tie) => layout === "rows" || layout === "groups"
                ? <textarea {...tie} className="textarea code" rows={Math.min(8, Math.max(2, Number(v.k ?? v.shape?.[0]) || 2))} spellCheck={false} value={text} onChange={(event) => type(v.name, event.target.value)} />
                : <input {...tie} type="text" className="input code" autoComplete="off" spellCheck={false} value={text} onChange={(event) => type(v.name, event.target.value)} />}
            </Field>
            {draw(v.name)}
          </div>
        );
      })}

      <div className="row actions">
        <button type="button" className="btn btn-secondary" aria-busy={busy || undefined} onClick={() => !busy && void test()}><Icon name="check" />Test This Candidate</button>
        {project.baseline && <button type="button" className="btn btn-quiet" onClick={() => fill(project.baseline!.solution)}>Fill From the Baseline</button>}
        <button type="button" className="btn btn-quiet" onClick={() => void random()}><Icon name="solver-random" />Fill With a Random Candidate</button>
        {busy && <span className="hint">Testing.</span>}
      </div>

      {outcome && "failure" in outcome && <Alert kind="danger" role="alert"><strong>Problem:</strong> {outcome.failure}</Alert>}
      {outcome && "inspection" in outcome && (
        <div className="inset tested">
          <h4>What the problem says about this candidate</h4>
          <dl className="facts">
            {goals.length > 1 ? goals.map((o, k) => (
              <Fragment key={k}>
                <dt>{objectiveName(o, k)} ({o.sense === "min" ? "to minimize" : "to maximize"})</dt>
                <dd className="value"><Value value={outcome.inspection.objectives?.[k]} unit={o.unit} /></dd>
              </Fragment>
            )) : (
              <>
                <dt>Objective ({goals[0]?.sense === "min" ? "to minimize" : "to maximize"})</dt>
                <dd className="value"><Value value={outcome.inspection.objective} unit={unit} /></dd>
              </>
            )}
            <dt>Constraints</dt>
            <dd>{verdict(outcome.inspection.checks)}</dd>
          </dl>
          <OffNote checks={outcome.inspection.checks} what="test" />
          <ConstraintTable checks={outcome.inspection.checks} />
          <Drawing project={project} solution={outcome.solution} curve={outcome.curve} />
          <DetailsView project={project} outcome={outcome.details} />
        </div>
      )}

      <h4>Comparison values</h4>
      <p className="lead">Every result is compared with these two values, when they are given. Both are stored from the candidate above.</p>
      <div className="pair">
        <fieldset className="item">
          <legend className="visually-hidden">Baseline</legend>
          <p className="item-title" aria-hidden="true">Baseline</p>
          <p>A baseline is a solution that you already have, such as the plan you use now.</p>
          <Problems issues={issues.filter((i) => i.where === "baseline")} />
          {issues.some((i) => i.where === "baseline") && (
            <p>The variables changed after this baseline was stored, so the project cannot run with it. Store a candidate of the new shape as the baseline, or remove it. Earlier results keep the baseline they were compared with.</p>
          )}
          {project.baseline && (
            <div className="stored">
              <p>Stored: <strong>{String(project.baseline.label)}</strong>, {Object.entries(project.baseline.solution ?? {}).map(([name, value]) => `${name} = ${show(value)}`).join(", ")}.</p>
              <button type="button" className="btn btn-quiet btn-compact" onClick={() => { const { baseline, ...rest } = project; set(rest, "The baseline was removed."); }}><Icon name="trash" />Remove the Baseline</button>
            </div>
          )}
          <Field label="Name of the baseline">
            {(tie) => <input {...tie} type="text" className="input" value={baselineLabel} onChange={(event) => setBaselineLabel(event.target.value)} />}
          </Field>
          <p>
            <button
              type="button" className="btn btn-secondary"
              onClick={async () => {
                const solution = await test();
                if (solution) set({ ...project, baseline: { label: baselineLabel, solution } });
              }}
            >
              Store This Candidate as the Baseline
            </button>
          </p>
        </fieldset>

        <fieldset className="item">
          <legend className="visually-hidden">Reference solution</legend>
          <p className="item-title" aria-hidden="true">Reference solution</p>
          <p>A reference solution is a solution or a value that is already known, such as the best value published for a problem.</p>
          <Problems issues={issues.filter((i) => i.where === "reference")} />
          {reference?.solution && issues.some((i) => i.where === "reference") && (
            <p>The variables changed after this solution was stored, so the project cannot run with it. Store a candidate of the new shape, or remove it. Earlier results keep the reference they were compared with.</p>
          )}
          {/* the same one step as on the page of the variable (S4.2) */}
          {issues.some((i) => i.where === "reference") && resized && (
            <p>
              <button
                type="button" className="btn btn-secondary btn-compact"
                onClick={() => set({ ...project, reference: resized.reference }, `The reference solution was resized.${resized.objectiveKept ? "" : " Its stated objective was removed, because the objective at the new size is not the same. Test a candidate to see the new value."}`)}
              >
                {resized.sizes.length === 1 ? `Resize Reference to ${count(resized.sizes[0])} Values` : "Resize Reference to the New Sizes"}
              </button>
            </p>
          )}
          {reference?.solution && (
            <div className="stored">
              <p>Stored solution: {Object.entries(reference.solution).map(([name, value]) => `${name} = ${show(value)}`).join(", ")}.</p>
              <button type="button" className="btn btn-quiet btn-compact" onClick={() => { const { solution, ...rest } = reference; setReference(rest, "The reference solution was removed."); }}><Icon name="trash" />Remove the Reference Solution</button>
            </div>
          )}
          <div className="row">
            <Field label={`Reference objective value${unit ? ` (${unit})` : ""}`}>
              {(tie) => <Num {...tie} value={reference?.objective} onChange={(objective) => setReference({ ...reference, objective: objective as number | undefined })} />}
            </Field>
            <Field label="Name of the reference" hint={reference ? undefined : "Give a reference value or store a reference solution first."}>
              {(tie) => <input {...tie} type="text" className="input" value={reference?.label ?? ""} onChange={(event) => reference && setReference({ ...reference, label: event.target.value || undefined })} disabled={!reference} />}
            </Field>
          </div>
          <p>
            <button
              type="button" className="btn btn-secondary"
              onClick={async () => {
                const solution = await test();
                if (solution) setReference({ ...reference, solution });
              }}
            >
              Store This Candidate as the Reference Solution
            </button>
          </p>
        </fieldset>
      </div>
    </section>
  );
}

/** A value with its unit, and the sentence that a NaN or an infinity needs. */
export function Value({ value, unit }: { value: unknown; unit?: string }) {
  return <>{withUnit(value, unit)}{isNotFinite(value) && <span className="hint not-finite">{NOT_FINITE}</span>}</>;
}

/** One constraint as a result or a test lists it. */
export type Check = ConstraintSeen & { name: string };

/** The constraints of a candidate in one sentence. Only a constraint that is on can hold or be broken. */
function verdict(checks: Check[]): string {
  const applied = checks.filter((c) => c.applied !== false), broken = applied.filter((c) => !c.satisfied).length;
  return checks.length === 0 ? "No constraints."
    : applied.length === 0 ? "None is checked: every constraint is off."
    : broken > 0 ? `${broken} of ${applied.length} broken.`
    : applied.length < checks.length ? "Every constraint that is on holds." : "Every constraint holds.";
}

/** Says which constraints were off, in the words of the report. */
export function OffNote({ checks, what }: { checks: Check[]; what: "run" | "test" }) {
  const off = checks.filter((c) => c.applied === false);
  if (off.length === 0) return null;
  return (
    <Alert kind="warning">
      <strong>Not checked:</strong> {off.length === 1 ? "one constraint was" : `${off.length} constraints were`} turned off in this {what} ({off.map((c) => `"${c.name}"`).join(", ")}).
      {" "}The {what === "run" ? "result" : "test"} does not say whether {off.length === 1 ? "it holds" : "they hold"}.
    </Alert>
  );
}

/** Each constraint with both sides in its own unit, whether it holds, and how far it is broken. The words are those of the report. */
export function ConstraintTable({ checks }: { checks: Check[] }) {
  if (checks.length === 0) return null;
  const words: Record<string, string> = { "<=": "at most", ">=": "at least", "==": "equal to" };
  return (
    <>
    <div className="table-box" tabIndex={0} role="group" aria-label="Constraints, each with its value and its limit">
    <table className="table constraints">
      <thead>
        <tr>
          <th scope="col">Constraint</th>
          <th scope="col">Value</th>
          <th scope="col">Limit</th>
          <th scope="col">Holds</th>
          <th scope="col">Breach</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((c, i) => (
          <tr key={i}>
            <th scope="row">{c.name}</th>
            <td>{withUnit(c.left, c.unit)}</td>
            <td>{words[c.op] ?? c.op} {withUnit(c.right, c.unit)}{c.op === "==" ? `. ${ruleWords(c)}` : ""}</td>
            {c.applied === false ? (
              // both sides are shown, and nothing that reads as a verdict
              <><td>Off, not checked</td><td></td></>
            ) : (
              <>
                <td className={c.satisfied ? "holds" : "broken"}><Icon name={c.satisfied ? "check" : "x"} />{c.satisfied ? "Yes" : "No, broken"}</td>
                <td>{breach(c)}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
    <p className="hint">A breach is the difference between the two sides in the constraint's own unit, and as a percentage of the limit unless the limit is 0.</p>
    </>
  );
}
