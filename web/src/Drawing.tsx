// The drawings on screen: a solution drawn as the project's view asks, the chart of the best
// value against evaluations, and the charts of a comparison. The figures are built and written
// as SVG by export/figures/, the same code that draws them in the report and in a saved picture.
// This file only sets a figure on the page, with its caption, and adds what a page can do: the
// chart of a run gives its value at each checkpoint to the pointer and to the arrow keys.

import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import type { DetailsOutcome, PlainSolution, Project } from "../../engine/project.ts";
import type { SingleResult as RunResult } from "../../engine/run.ts";
import { detailFigure, historyFigure, solutionFigure } from "../../export/figures/build.ts";
import { type Figure as FigureData, figureSvg, type Words } from "../../export/figures/figure.ts";
import { show } from "./draft.ts";
import { helpersOf, linesOf, writtenOn } from "./names.ts";
import { Alert } from "./ui/controls.tsx";

const Caption = ({ words }: { words: Words }) => <>{words.map((part, n) => (typeof part === "string" ? part : <code key={n}>{part.code}</code>))}</>;

/**
 * A figure in its box, with its caption under it. The box keeps the natural width of the figure
 * and scrolls on its own in a narrow window, so it can take the focus. The markup comes from
 * figureSvg, which escapes every text of the figure.
 */
export function Figure({ figure, label = "Drawing", lead, box }: { figure: FigureData; label?: string; lead?: string; box?: object }) {
  const svg = useMemo(() => figureSvg(figure, "screen"), [figure]);
  return (
    <figure className="drawing">
      <div className="drawing-box" tabIndex={0} role="group" aria-label={label} {...box} dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption>{lead && <strong>{lead}. </strong>}<Caption words={figure.caption} /></figcaption>
    </figure>
  );
}

/** A solution drawn as the project's view asks. Nothing when the project has no view, or when the view no longer fits. */
export function Drawing({ project, solution, curve }: { project: Project; solution: PlainSolution; curve?: number[] }) {
  const drawn = useMemo(() => solutionFigure(project, solution, curve), [project, solution, curve]);
  if (!drawn) return null;
  if ("figure" in drawn) return <Figure figure={drawn.figure} />;
  // too many items to draw: the words alone
  return "words" in drawn ? <figure className="drawing"><figcaption>{drawn.words}</figcaption></figure> : null;
}

/**
 * The best value at the checkpoints of a run, against evaluations. Pointing at the chart shows
 * the value at the nearest checkpoint. So do the arrow keys while the chart has the focus: left
 * and right step through the checkpoints, Home and End go to the first and the last, and Escape
 * clears the mark. The value is written under the chart, in a line that is always there.
 */
export function HistoryChart({ result, unit }: { result: RunResult; unit?: string }) {
  const [at, setAt] = useState<number>();
  const figure = useMemo(() => historyFigure(result, unit, at), [result, unit, at]);
  const box = useRef<HTMLDivElement>(null), byKey = useRef(false);
  // In a narrow window the chart is wider than its box. The arrow keys read values here, so they no longer scroll the box:
  // the box follows the checkpoint that is read instead, and the whole chart can still be reached.
  useEffect(() => {
    const svg = box.current?.querySelector("svg"), probe = at === undefined ? undefined : figure?.probes?.[at];
    if (!box.current || !svg || !probe || !byKey.current) return;
    const x = (probe.x / figure!.width) * svg.getBoundingClientRect().width;
    box.current.scrollLeft = Math.max(0, x - box.current.clientWidth / 2);
  }, [at, figure]);
  // The picture under the pointer is written again at every checkpoint, and React does not see the pointer leave a picture
  // that is no longer on the page. The browser itself tells the box, so the box listens to it directly.
  const drawn = figure !== undefined;
  useEffect(() => {
    const element = box.current, clear = () => setAt(undefined);
    element?.addEventListener("pointerleave", clear);
    return () => element?.removeEventListener("pointerleave", clear);
  }, [drawn]);
  if (!figure) return null;
  const probes = figure.probes!, last = probes.length - 1;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const svg = event.currentTarget.querySelector("svg");
    if (!svg) return;
    const box = svg.getBoundingClientRect(), x = ((event.clientX - box.left) / box.width) * figure.width;
    byKey.current = false;
    setAt(probes.reduce((best, probe, n) => (Math.abs(probe.x - x) < Math.abs(probes[best].x - x) ? n : best), 0));
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowRight: Math.min(last, (at ?? -1) + 1), ArrowLeft: Math.max(0, (at ?? probes.length) - 1), Home: 0, End: last }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      byKey.current = true;
      setAt(next);
    } else if (event.key === "Escape") setAt(undefined);
  };
  return (
    <div className="chart-read">
      <Figure figure={figure} label="Chart of the best value. The left and right arrow keys read the value at each checkpoint." box={{ ref: box, onPointerMove: point, onKeyDown: key }} />
      <p className="hint" aria-live="polite">{at === undefined ? "Point at the chart, or focus it and press the left or right arrow key, to read a value." : `${probes[at].text}.`}</p>
    </div>
  );
}

/** Where an error of details is, in the words of the editor: the page of the line and the line on that page. */
export function whereOf(project: Project, field: string | undefined, line: number | undefined): string {
  if (line === undefined) return field && field !== "functions" ? `In the function ${field}: ` : "";
  const text = project.functions ?? "", written = writtenOn(project);
  const owner = written.find((w) => {
    const { first, count } = linesOf(text, w.block);
    return line >= first && line < first + count;
  });
  if (owner) return `In ${owner.owner}, line ${line - linesOf(text, owner.block).first + 1}: `;
  const shown = helpersOf(text, written).line(line);
  return shown === undefined ? "" : `In Functions, line ${shown}: `;
}

/**
 * The named results of a solution that the function details gives (owner decision 55): its numbers
 * as a table, and each list or pair (t, y) as a chart. When details stopped with an error, the error with its line
 * is shown in their place. Nothing when the project has no details.
 */
export function DetailsView({ project, outcome }: { project: Project; outcome?: DetailsOutcome }) {
  const charts = useMemo(() => (outcome && "details" in outcome ? outcome.details.flatMap((d) => (Array.isArray(d.value) ? [detailFigure(d.name, d.value)] : [])) : []), [outcome]);
  if (!outcome) return null;
  if ("error" in outcome) {
    return <Alert kind="danger"><strong>Details could not be computed.</strong> {whereOf(project, outcome.field, outcome.line)}{outcome.error}</Alert>;
  }
  // a number that was not finite is null in a file
  const numbers = outcome.details.filter((d) => !Array.isArray(d.value));
  const lists = outcome.details.filter((d) => Array.isArray(d.value));
  return (
    <>
      <h4>Details</h4>
      {numbers.length > 0 && (
        <div className="table-box details-table" tabIndex={0} role="group" aria-label="The named results that the function details gives, one per row">
          <table className="table">
            <thead><tr><th scope="col">Result</th><th scope="col" className="num">Value</th></tr></thead>
            <tbody>
              {numbers.map((d) => (
                <tr key={d.name}><th scope="row">{d.name}</th><td className="num">{Number.isFinite(d.value) ? show(d.value) : "not a finite number"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lists.length > 0 && (
        <div className="figures">
          {lists.map((d, k) => (charts[k]
            ? <Figure key={d.name} figure={charts[k]!} label={d.name} />
            : <p key={d.name} className="empty">{d.name}: fewer than two of its values are finite numbers, so there is no chart.</p>))}
        </div>
      )}
    </>
  );
}
