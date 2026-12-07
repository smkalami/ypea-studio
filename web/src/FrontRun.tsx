// The page of a run with several objectives: its front as a chart against the true front when that is known,
// the quality indicators, the history of the hypervolume and IGD, and the solutions of the front in a table,
// each of which can be tested as a candidate.

import { type ReactNode, useMemo, useState } from "react";
import { frontIndicators, indicatorBasis } from "../../engine/indicators.ts";
import { objectiveName, objectivesOf, type PlainSolution } from "../../engine/project.ts";
import type { FrontResult } from "../../engine/run.ts";
import { front3dFigure, indicatorFigure, runFrontFigure } from "../../export/figures/build.ts";
import { count, show } from "./draft.ts";
import { Figure } from "./Drawing.tsx";
import type { StoredResult } from "./storage.ts";
import { Alert, Select } from "./ui/controls.tsx";
import { Field } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";

/** The rows of the front shown before "Show All". */
const ROWS = 50;
const time = (ms: number) => (ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);
/** A value of an indicator, or a dash in words when it was not measured. */
const measured = (value: number | null | undefined) => (value === null || value === undefined ? "Not measured" : show(value));

interface Props {
  stored: StoredResult & { result: FrontResult };
  heading: string;
  picker?: ReactNode;
  /** The note on a result of an earlier definition. */
  earlier?: ReactNode;
  onRerun?: () => void;
  /** Tests a solution of the front under Test a Candidate. */
  onCandidate?: (solution: PlainSolution) => void;
  rerunWords: ReactNode;
  children?: ReactNode;
}

export function FrontRun({ stored, heading, picker, earlier, onRerun, onCandidate, rerunWords, children }: Props) {
  const { result, project } = stored, { front, indicators, history } = result;
  const objectives = objectivesOf(project), m = objectives.length;
  const names = objectives.map((o, k) => objectiveName(o, k)), units = objectives.map((o) => o.unit);
  const signs = objectives.map((o) => (o.sense === "min" ? 1 : -1));
  const [pair, setPair] = useState<[number, number]>([0, 1]);
  const [everyRow, setEveryRow] = useState(false);
  // the reference point of the hypervolume: the run's own, or one typed here, in the objectives' units
  // without a true front or the project's point, the run derived one from its own front (owner, 2026-12-07)
  const derived = result.derivedRefPoint;
  const basis = useMemo(() => indicatorBasis(signs, project.reference?.front, project.ref_point ?? derived), [project, derived]);
  const [typed, setTyped] = useState("");
  const point = typed.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  const pointOk = point.length === m && point.every(Number.isFinite);
  const shown = useMemo(() => {
    if (typed.trim() === "") return indicators;
    if (!pointOk) return indicators;
    return frontIndicators(indicatorBasis(signs, project.reference?.front, point)!, front.objectives, front.violations);
  }, [typed, indicators, front, project]);
  const refInUnits = basis && basis.refPoint.map((x, k) => signs[k] * x);
  const feasibleRows = front.objectives.filter((_, i) => front.feasible[i]);
  const figure = useMemo(() => runFrontFigure(names, feasibleRows, project.reference?.front, pair, units), [front, pair, project]);
  const figure3d = useMemo(() => m === 3 && feasibleRows.length > 0
    ? front3dFigure(project.name, { objectives: 3, front: "", points: feasibleRows }, undefined, { title: "The front of this run in 3-D", subject: "The front of this run", names })
    : undefined, [front, project]);
  const hvChart = useMemo(() => indicatorFigure(history.nfe, history.hypervolume, "Hypervolume"), [history]);
  const igdChart = useMemo(() => indicatorFigure(history.nfe, history.igd, "IGD"), [history]);
  const found = front.feasible.some(Boolean);
  const options = names.map((name, k) => ({ value: String(k), label: name }));

  return (
    <section aria-labelledby="result-heading" className="result">
      <h3 id="result-heading" tabIndex={-1}>{heading}</h3>
      {picker}
      {earlier}
      <p className={found ? "outcome feasible" : "outcome"}><Icon name={found ? "circle-check" : "triangle-exclamation-point"} />{result.status}.</p>
      {!found && <Alert kind="warning">No solution of the front meets the constraints. The table shows the solutions that break them least.</Alert>}
      <dl className="facts">
        <dt>Objectives</dt>
        <dd>{objectives.map((o, k) => `${o.sense === "min" ? "minimize" : "maximize"} ${names[k]}${o.unit ? ` (${o.unit})` : ""}`).join(", ")}</dd>
        <dt>Evaluations</dt>
        <dd>{count(result.evaluations.used)} of {count(result.evaluations.budget)}</dd>
        <dt>Time</dt>
        <dd>{time(result.timeMs)}</dd>
      </dl>

      <h4>Front</h4>
      {m > 2 && (
        <div className="row">
          <Field label="Horizontal axis" className="narrow">
            {(tie) => <Select {...tie} value={String(pair[0])} options={options} onChange={(v) => setPair([Number(v), pair[1]])} />}
          </Field>
          <Field label="Vertical axis" className="narrow">
            {(tie) => <Select {...tie} value={String(pair[1])} options={options} onChange={(v) => setPair([pair[0], Number(v)])} />}
          </Field>
        </div>
      )}
      <div className="figures">
        <Figure figure={figure} label="The front of this run" />
        {figure3d && <Figure figure={figure3d} label="The front of this run in 3-D" />}
      </div>

      <h4>Quality Indicators</h4>
      <p className="lead">
        Measured as ypea measures them: only feasible solutions count, and every objective is minimized.
        {project.reference?.front ? " GD and IGD are distances to the true front, in the objectives' own units." : " The true front is not known, so GD and IGD are not measured."}
        {m > 3 && " No hypervolume: Studio computes it exactly for 2 and 3 objectives only, and ypea estimates it above that from random samples that the app cannot repeat."}
      </p>
      <dl className="facts">
        <dt>Solutions measured</dt>
        <dd>{count(shown?.points ?? feasibleRows.length)}</dd>
        <dt>Hypervolume</dt>
        <dd>{shown ? <>{measured(shown.hypervolume)}{derived && typed.trim() === "" && shown.hypervolume !== null && <span className="hint"> (against a derived reference point)</span>}</> : "Type a reference point to measure it"}</dd>
        <dt>Spacing</dt>
        <dd>{shown ? measured(shown.spacing) : "Not measured"}</dd>
        {shown?.gd !== null && shown?.gd !== undefined && (
          <>
            <dt>GD</dt><dd>{show(shown.gd)}</dd>
            <dt>IGD</dt><dd>{show(shown.igd)}</dd>
            <dt>GD+</dt><dd>{show(shown.gdPlus)}</dd>
            <dt>IGD+</dt><dd>{show(shown.igdPlus)}</dd>
          </>
        )}
      </dl>
      {m <= 3 && (
        <Field
          label="Reference point of the hypervolume" optional
          hint={<>One value per objective, separated by commas, in the objectives' own units.{refInUnits ? <> Empty uses ({refInUnits.map(show).join(", ")}){project.ref_point ? ", the project's reference point" : derived ? ", derived from this run's front: the worst value of each objective plus 10% of its range" : ": the worst point of the true front plus a tenth of its range in each objective"}.</> : ""} The hypervolume is of the objectives scaled by the range of the true front, when it is known.</>}
          issues={typed.trim() !== "" && !pointOk ? [{ where: "", message: `Give ${m} numbers, separated by commas.` }] : []}
        >
          {(tie) => <input {...tie} type="text" className="input" value={typed} onChange={(event) => setTyped(event.target.value)} />}
        </Field>
      )}
      {(hvChart || igdChart) && (
        <div className="figures">
          {hvChart && <Figure figure={hvChart} label="Hypervolume against evaluations" />}
          {igdChart && <Figure figure={igdChart} label="IGD against evaluations" />}
        </div>
      )}

      <h4>Solutions of the Front</h4>
      <p className="lead">{count(front.objectives.length)} solutions that no other solution of the run dominates, sorted by {names[0]}.{onCandidate && " Test one to see its constraints and its drawing."}</p>
      <div className="table-box" tabIndex={0} role="group" aria-label="The solutions of the front, one per row">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Solution</th>
              {names.map((name, k) => <th key={k} scope="col" className="num">{name}{units[k] ? ` (${units[k]})` : ""}</th>)}
              <th scope="col">Feasible</th>
              <th scope="col">Values</th>
              {onCandidate && <th scope="col"><span className="visually-hidden">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {(everyRow ? front.objectives : front.objectives.slice(0, ROWS)).map((row, i) => {
              const values = project.variables.map((v) => `${v.name} = ${show(front.solutions[i][v.name])}`).join("; ");
              return (
                <tr key={i}>
                  <th scope="row">{i}</th>
                  {row.map((value, k) => <td key={k} className="num">{show(value)}</td>)}
                  <td>{front.feasible[i] ? "Yes" : "No"}</td>
                  <td className="code">{values.length > 60 ? `${values.slice(0, 60)}...` : values}</td>
                  {onCandidate && (
                    <td>
                      <button type="button" className="btn btn-quiet btn-compact" aria-label={`Test solution ${i} as a candidate`} onClick={() => onCandidate(front.solutions[i] as PlainSolution)}>
                        Test<Icon name="chevron-right" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!everyRow && front.objectives.length > ROWS && (
        <p><button type="button" className="btn btn-quiet btn-compact" onClick={() => setEveryRow(true)}>Show All {count(front.objectives.length)} Solutions</button></p>
      )}

      <div className="inset row">
        <p>{rerunWords}</p>
        {onRerun && <button type="button" className="btn btn-secondary" onClick={onRerun}>Run again with a new seed</button>}
      </div>
      {children}
    </section>
  );
}
