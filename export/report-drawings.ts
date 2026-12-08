// The drawings of the report: the solution drawn as the project's view asks, the best value
// during a run, and the charts of a comparison. The figures themselves are built and written by
// export/figures/, the same code that draws them in the app and in a saved picture. This file
// only sets each one on the page of the report, with its words twice: as the title of the
// picture, for a screen reader, and under it as a caption. The report draws in the light colors,
// on a light ground, whatever the theme of the screen, as a saved picture does.

import type { Comparison } from "../engine/compare.ts";
import type { DetailsOutcome, PlainSolution, Project } from "../engine/project.ts";
import type { FrontResult, SingleResult as RunResult } from "../engine/run.ts";
import { detailFigure, experimentFigures, frontRunFigures, historyFigure, solutionFigure } from "./figures/build.ts";
import { type Figure, figureSvg, type Words } from "./figures/figure.ts";
import { html, Markup, show } from "./report-html.ts";

/** A caption as markup: plain words, and names from the project as code. */
const captionOf = (words: Words): Markup[] => words.map((part) => (typeof part === "string" ? html`${part}` : html`<code>${part.code}</code>`));

/** A picture with its words: the title inside the picture and the caption under it. */
function figure(drawn: Figure, id: string, lead?: Markup): Markup {
  // figureSvg escapes every text of the figure, so its result is markup that is already safe
  return html`<figure><div class="figure-box">${new Markup(figureSvg(drawn, "report", id))}</div><figcaption>${lead}${captionOf(drawn.caption)}</figcaption></figure>`;
}

/**
 * The solution drawn as the project's view asks. A sentence instead of a picture when the
 * project has a view that this report cannot draw, or when the stored data do not fit the view.
 */
export function problemDrawing(project: Project, solution: PlainSolution, id: string, curve?: number[]): Markup | undefined {
  const drawn = solutionFigure(project, solution, curve);
  if (!drawn) return undefined;
  if ("figure" in drawn) return figure(drawn.figure, id);
  if ("words" in drawn) return html`<p class="note">${drawn.words}</p>`;
  if ("unknown" in drawn) return html`<p class="note">The project has a drawing of the kind "${drawn.unknown}", which this report cannot draw. The solution is in the table above.</p>`;
  return html`<p class="note">The drawing of the solution could not be made, because the stored data do not fit the view of the project.</p>`;
}

/** The charts of a run with several objectives: its front, and the hypervolume and IGD during the run. */
export function frontCharts(project: Project, result: FrontResult, id: string): Markup {
  return html`${frontRunFigures(project, result).map((drawn, n) => figure(drawn, `${id}-${n}`))}`;
}

/** The chart of the history of a run. */
export function historyChart(result: RunResult, unit: string | undefined, id: string): Markup {
  const drawn = historyFigure(result, unit);
  return drawn ? figure(drawn, id) : html`<p class="note">The run recorded too few values to draw its history.</p>`;
}

/**
 * The charts of an experiment, as the app draws them: the median of the best value so far of
 * every solver on one chart, the box plot of the final values with the mean, the mean with one
 * standard deviation, and the empirical cumulative distribution. `log` is the app's switch.
 */
export function comparisonCharts(comparison: Parameters<typeof experimentFigures>[0], id: string, options: { series?: number[]; log?: boolean; what?: string } = {}): Markup {
  const charts = experimentFigures(comparison, options);
  if (!charts) return html`<p class="note">No solver has a counted run, so there is no chart.</p>`;
  return html`<div class="figures">${[charts.overlay, charts.box, charts.means, charts.ecdf].map((drawn, n) => drawn && figure(drawn, `${id}-${n}`))}</div>`;
}

/**
 * The named results that the function details gives for the solution (owner decision 55): the
 * numbers as a table and each list or pair (t, y) as a chart, or the error that stopped details, with its line in
 * the functions of the definition below.
 */
export function detailsPart(outcome: DetailsOutcome, id: string): Markup {
  if ("error" in outcome) {
    const where = outcome.line === undefined ? "" : `In ${outcome.field && outcome.field !== "functions" ? `the function ${outcome.field}` : "the functions"}, line ${outcome.line} of the functions: `;
    return html`<h3>Details</h3>
<p class="note warning"><strong>Details could not be computed.</strong> ${where}${outcome.error}</p>`;
  }
  const numbers = outcome.details.filter((d) => !Array.isArray(d.value)), lists = outcome.details.filter((d) => Array.isArray(d.value));
  return html`<h3>Details</h3>
<p>The named results that the function <code>details</code> gives for this solution.</p>
${numbers.length > 0 && html`<table>
<thead><tr><th scope="col">Result</th><th scope="col" class="num">Value</th></tr></thead>
<tbody>${numbers.map((d) => html`<tr><th scope="row">${d.name}</th><td class="num">${Number.isFinite(d.value) ? show(d.value) : "not a finite number"}</td></tr>`)}</tbody>
</table>`}
${lists.length > 0 && html`<div class="figures">${lists.map((d, k) => {
    const drawn = detailFigure(d.name, d.value as unknown[]);
    return drawn ? figure(drawn, `${id}-${k}`) : html`<p class="note">${d.name}: fewer than two of its values are finite numbers, so there is no chart.</p>`;
  })}</div>`}`;
}
