// Share: every file a project can be taken away as. The project itself, with or without its
// stored results, and for the result of one experiment the report, the Python script, the
// result as data and the charts as pictures. A comparison adds its summary and its charts.
// The report, the script and the drawing of the solution are written by the helper worker,
// because each of them translates the text of the project.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Comparison } from "../../engine/compare.ts";
import { objectivesOf, type Project } from "../../engine/project.ts";
import { isFrontResult, type SingleResult } from "../../engine/run.ts";
import { frontCsv, frontHistoryCsv, historyCsv, resultJson, solutionCsv } from "../../export/data.ts";
import { frontRunFigures, historyFigure } from "../../export/figures/build.ts";
import { figureSvg, stack } from "../../export/figures/figure.ts";
import { dateText } from "../../export/report-html.ts";
import { comparisonChanged, sameProblem, type StoredComparison } from "./compare.ts";
import { comparisonFiles, seriesOf, summaryOf } from "./Compare.tsx";
import { setupChanges, setupOfExperiment, setupOfRun, typesOf } from "./Experiment.tsx";
import { definitionOf, type Experiment, experimentsOf, plural, projectFor } from "./draft.ts";
import type { HelpReply, HelpRequest } from "./protocol.ts";
import { download, downloadFolder, fileName, pngOf, saveFile } from "./share.ts";
import { DETACHED, loadRuns, projectWithResults, type StoredResult } from "./storage.ts";
import { Alert, Select } from "./ui/controls.tsx";
import { CheckField, Field } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";

type Help = (request: HelpRequest) => Promise<HelpReply>;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The text that the helper worker wrote, or its message as an error. */
async function written(help: Help, request: HelpRequest): Promise<string> {
  const reply = await help(request);
  if (reply.type === "text") return reply.text;
  throw new Error(reply.type === "error" ? reply.message : "The file could not be written.");
}

/** The files of one stored result. `comparison` goes into the report and the result file when it is given. */
export function resultFiles(help: Help, stored: StoredResult, name: string, comparison?: Comparison) {
  const base = fileName(stored.project.name, name), { project, result: run } = stored, unit = objectivesOf(project)[0]?.unit;
  // a run with several objectives has a front and no single best solution to draw
  const single = (): SingleResult => (isFrontResult(run) ? fail("A run with several objectives has no single solution to draw. The report and the charts show its front.") : run);
  const report = () => written(help, { type: "report", input: { project, result: run, finished: stored.finished, experiment: name, curve: stored.curve, comparison } });
  const drawing = async () => (await written(help, { type: "drawing", project, solution: single().best.solution, curve: stored.curve })) || fail("This result has no drawing that can be saved.");
  const history = () => {
    if (isFrontResult(run)) return figureSvg(stack(frontRunFigures(project, run).map((figure) => ({ heading: figure.title ?? "", figure })), "Charts of a run with several objectives"), "file", "history");
    const figure = historyFigure(run, unit);
    return figure ? figureSvg(figure, "file", "history") : fail("This run recorded too few values for a chart.");
  };
  return {
    python: async () => saveFile(`${base}.py`, await written(help, { type: "python", project, result: run }), "text/x-python"),
    report: async () => saveFile(`${base}-report.html`, await report(), "text/html"),
    async print() {
      // The tab is opened at once, while the click still counts as the user's, and the report is shown in it when it is ready.
      const tab = window.open("", "_blank") ?? fail("The browser did not open a new tab. Allow it for this site, or download the report and print that file.");
      try {
        // shortcut: the address of this report is never given back. It goes when the app is closed.
        tab.location.href = URL.createObjectURL(new Blob([await report()], { type: "text/html" }));
      } catch (error) {
        tab.close();
        throw error;
      }
    },
    json: () => saveFile(`${base}-result.json`, resultJson({ project, result: run, finished: stored.finished, experiment: name, comparison }), "application/json"),
    solution: () => (isFrontResult(run) ? saveFile(`${base}-front.csv`, frontCsv(project, run), "text/csv") : saveFile(`${base}-solution.csv`, solutionCsv(project, run), "text/csv")),
    history: () => saveFile(`${base}-history.csv`, isFrontResult(run) ? frontHistoryCsv(run) : historyCsv(run), "text/csv"),
    historySvg: () => saveFile(`${base}-history.svg`, history(), "image/svg+xml"),
    historyPng: async () => saveFile(`${base}-history.png`, await pngOf(history()), "image/png"),
    drawingSvg: async () => saveFile(`${base}-drawing.svg`, await drawing(), "image/svg+xml"),
    drawingPng: async () => saveFile(`${base}-drawing.png`, await pngOf(await drawing()), "image/png"),
  };
}

function fail(message: string): never {
  throw new Error(message);
}

/** Does the work of a button, and keeps the message of work that failed, to show it next to the buttons. */
function useWork() {
  const [failure, setFailure] = useState("");
  const work = (what: string, job: () => unknown) => async () => {
    setFailure("");
    try {
      await job();
    } catch (error) {
      setFailure(`${what} could not be made. ${messageOf(error)}`);
    }
  };
  return { failure, work };
}

const Save = ({ label, onClick }: { label: ReactNode; onClick: () => void }) => (
  <button type="button" className="btn btn-secondary btn-compact" onClick={onClick}><Icon name="download" /><span>{label}</span></button>
);

/** The comparison, when it ran on the problem of this result. Another state of the project does not belong in the same report. */
// An experiment of several objectives has a report of its own, with every indicator, and stays out of the report of a run.
const fitting = (stored: StoredResult, comparison?: StoredComparison) => (comparison && !comparison.project.objectives && sameProblem(stored.project, comparison.project) ? summaryOf(comparison).comparison : undefined);

interface DownloadsProps {
  help: Help;
  stored: StoredResult;
  name: string;
  comparison?: StoredComparison;
  onMore: () => void;
}

/** Next to a result: the two files that are asked for most, and the way to all the others. */
export function ResultDownloads({ help, stored, name, comparison, onMore }: DownloadsProps) {
  const { failure, work } = useWork();
  const fits = useMemo(() => fitting(stored, comparison), [stored, comparison]);
  const files = resultFiles(help, stored, name, fits);
  return (
    <>
      <div className="row actions">
        <button type="button" className="btn btn-quiet btn-compact" onClick={work("The report", files.report)}><Icon name="download" />Download the report</button>
        <button type="button" className="btn btn-quiet btn-compact" onClick={work("The Python script", files.python)}><Icon name="download" />Download the Python script</button>
        <button type="button" className="btn btn-quiet btn-compact" onClick={onMore}>All downloads<Icon name="chevron-right" /></button>
      </div>
      {failure && <Alert kind="danger" role="alert"><strong>Problem:</strong> {failure}</Alert>}
    </>
  );
}

function Group({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <>
      <h4>{heading}</h4>
      {children}
    </>
  );
}

interface ShareProps {
  project: Project;
  results: Record<string, StoredResult>;
  /** The newest kept comparison, with its number. */
  comparison?: StoredComparison & { number?: number };
  /** The experiment whose result is shared, as last chosen. */
  experimentId: string;
  setExperimentId: (id: string) => void;
  help: Help;
  /** Shows an experiment, to edit it or to run it again. */
  onShow: (experimentId: string) => void;
}

/** Says whether what is about to be saved is of the project as it is now. A result or a comparison of an earlier definition is still offered, as what it is. */
function Freshness({ stale, what, children }: { stale: boolean; what: string; children?: ReactNode }) {
  return stale ? (
    <Alert kind="warning">
      <strong>Earlier definition:</strong> the project or a solver has changed since {what}. Its files hold it as it was stored, with the definition it ran, and not the project as it is now. {children}
    </Alert>
  ) : (
    <p className="ok"><Icon name="circle-check" />Current definition: nothing has changed since {what}.</p>
  );
}

export function SharePanel({ project, results, comparison, experimentId, setExperimentId, help, onShow }: ShareProps) {
  const { failure, work } = useWork();
  const [include, setInclude] = useState(true);
  const [leftOut, setLeftOut] = useState(0);
  const withResult: Experiment[] = experimentsOf(project).filter((e) => results[e.id]);
  const experiment = withResult.find((e) => e.id === experimentId) ?? withResult[0];
  const stored = experiment && results[experiment.id];
  const { comparison: summary, fronts } = useMemo(() => summaryOf(comparison), [comparison]);
  const compared = useMemo(() => comparison && summary && comparisonFiles(help, comparison, summary, { series: seriesOf(comparison.experiments.map((e) => e.name), project) }, fronts), [help, comparison, summary, fronts, project]);
  const fits = useMemo(() => stored && fitting(stored, comparison), [stored, comparison]);
  const files = stored && resultFiles(help, stored, experiment.name, include ? fits : undefined);
  const front = stored !== undefined && isFrontResult(stored.result);
  // every run kept in this browser, of every solver, oldest first: the folder and the project with results hold them all
  const projectId = Object.values(results)[0]?.projectId ?? comparison?.projectId;
  const [runs, setRuns] = useState<StoredResult[]>([]);
  // the runs of deleted solvers stay in this browser, and the files below do not carry them
  const [detached, setDetached] = useState(0);
  useEffect(() => {
    if (!projectId) return void (setRuns([]), setDetached(0));
    let live = true;
    loadRuns(projectId, DETACHED).then((left) => live && setDetached(left.length), () => {});
    Promise.all(experimentsOf(project).map((e) => loadRuns(projectId, e.id)))
      // in the order they ran across the project, so that a file opened elsewhere numbers them in the same order
      .then((all) => live && setRuns(all.flat().sort((a, b) => (a.number ?? 0) - (b.number ?? 0))), () => {});
    return () => void (live = false);
  }, [projectId, project.experiments, results]);
  const kept = runs.length + (comparison ? 1 : 0);
  const holds = [plural(runs.length, "run"), comparison && "1 experiment"].filter(Boolean).join(", ");
  // as on the rest of the app: a run is of an earlier definition when the problem changed, or the algorithm, settings or budget of its solver. A new seed or name is not a change.
  const problemOf = (p: Project) => definitionOf({ ...p, run: undefined } as unknown as Project);
  const staleOf = (e: Experiment) => problemOf(results[e.id].project) !== problemOf(project) || setupChanges({ ...setupOfRun(results[e.id]), seed: 0 }, { ...setupOfExperiment(e), seed: 0 }, typesOf(results[e.id].project)).length > 0;
  const staleComparison = comparison !== undefined && comparisonChanged(comparison, project);
  return (
    <section aria-labelledby="panel-heading">
      <h3 id="panel-heading" tabIndex={-1}>Export and Share</h3>
      <p className="lead">Every file is made in this browser and saved to this computer. Nothing is sent anywhere.</p>
      {failure && <Alert kind="danger" role="alert"><strong>Problem:</strong> {failure}</Alert>}

      <Group heading="The project">
        <p className="lead">
          A project file holds the whole definition and every solver. With results, it also carries every run of its solvers kept in this browser and the
          newest experiment, each with the definition that produced it. A colleague opens the file with "Open a Project" and can run it again.
          As a folder, it is a zip file with the project file, each data table as CSV and every kept run as a result file. Studio does not open
          the zip file itself: open the project file inside it.
        </p>
        <div className="row actions">
          <Save label={<>Project (<code>.ypea.json</code>)</>} onClick={() => download(project.name, project)} />
          <Save label={<>Project as Folder (<code>.ypea.zip</code>, {plural(runs.length, "run")})</>} onClick={work("The folder", () => downloadFolder(project, runs))} />
          {kept > 0 && (
            <Save
              label={<>Project with Results (<code>.ypea.json</code>, {holds})</>}
              onClick={work("The project file", () => {
                const made = projectWithResults(project, runs, comparison);
                setLeftOut(made.leftOut);
                download(`${project.name} with results`, made.file);
              })}
            />
          )}
        </div>
        {detached > 0 && (
          <p className="hint">
            {detached === 1 ? "One run of a deleted solver is" : `${plural(detached, "run")} of deleted solvers are`} kept in this browser, under Runs, and
            these files do not carry {detached === 1 ? "it" : "them"}.
          </p>
        )}
        {leftOut > 0 && <Alert kind="warning"><strong>Note:</strong> {leftOut} of the {kept} stored results could not be put into the file and {leftOut === 1 ? "was" : "were"} left out.</Alert>}
      </Group>

      {!files ? (
        <p className="empty">No solver has a result yet. Press Run to get one. Its report, its Python script and its charts are then offered here.</p>
      ) : (
        <>
          <Group heading="The result of one solver">
            <Field label="Result to share" hint={`From the run that finished ${dateText(stored.finished)}.`}>
              {(tie) => <Select {...tie} value={experiment.id} options={withResult.map((e) => ({ value: e.id, label: `${e.name || "Unnamed"} (${staleOf(e) ? "earlier" : "current"} definition)` }))} onChange={setExperimentId} />}
            </Field>
            <Freshness stale={staleOf(experiment)} what={`the run of "${experiment.name}"`}>
              <button type="button" className="btn btn-quiet btn-compact" onClick={() => onShow(experiment.id)}>Return to the run</button>
            </Freshness>
          </Group>

          <Group heading="Report">
            <p className="lead">One page with the result, its drawings and the definition that produced it. It needs nothing but a browser, and it prints well.</p>
            {fits ? (
              <CheckField
                label="Include the experiment in the report and in the result file" checked={include} onChange={setInclude}
                hint={staleComparison ? "The experiment is of an earlier definition too." : undefined}
              />
            ) : comparison && (
              <p className="hint">
                {comparison.project.objectives
                  ? "The experiment has a report of its own, with every indicator, under The Experiment below."
                  : "The experiment ran on another state of the project than this result, so the report leaves it out."}
              </p>
            )}
            <div className="row actions">
              <Save label={<>Report (<code>.html</code>)</>} onClick={work("The report", files.report)} />
              <button type="button" className="btn btn-secondary btn-compact" onClick={work("The report", files.print)}>Open the report to print</button>
            </div>
            <p className="hint">The report opens in a new tab. Print it from there with the print command of the browser.</p>
          </Group>

          <Group heading="Python script">
            <p className="lead">
              One file that repeats this run with the <code>ypea</code> package: the same solver, settings, budget and seed. The Python run follows
              the app closely: number for number with most solvers, and within the last digits with CMA-ES, IPOP-CMA-ES, FA, or functions such as exp and log.
              The start of the script says exactly how.
            </p>
            <div className="row actions"><Save label={<>Python Script (<code>.py</code>)</>} onClick={work("The Python script", files.python)} /></div>
          </Group>

          <Group heading="Results as data">
            <div className="row actions">
              <Save label="Result (JSON)" onClick={work("The result file", files.json)} />
              <Save label={front ? "Front (CSV)" : "Solution (CSV)"} onClick={work("The solution file", files.solution)} />
              <Save label={front ? "Indicators during the run (CSV)" : "History of the run (CSV)"} onClick={work("The history file", files.history)} />
            </div>
          </Group>

          <Group heading="Charts as pictures">
            <div className="row actions">
              <Save label={front ? "Front and indicator charts (SVG)" : "History chart (SVG)"} onClick={work("The chart", files.historySvg)} />
              <Save label={front ? "Front and indicator charts (PNG)" : "History chart (PNG)"} onClick={work("The chart", files.historyPng)} />
              {stored.project.view && !front && <Save label="Solution visualization (SVG)" onClick={work("The solution visualization", files.drawingSvg)} />}
              {stored.project.view && !front && <Save label="Solution visualization (PNG)" onClick={work("The solution visualization", files.drawingPng)} />}
            </div>
            <p className="hint">Pictures are saved in the light theme, whatever theme the app has, so that they read well in a document.</p>
          </Group>
        </>
      )}

      {compared && (
        <Group heading={comparison?.number ? `Experiment ${comparison.number}, the Newest` : "The Experiment"}>
          <Freshness stale={staleComparison} what="the experiment" />
          <div className="row actions">
            <Save label="Report of This Experiment (HTML)" onClick={work("The report", compared.report)} />
            <Save label="Python Script" onClick={work("The Python script", compared.python)} />
            <Save label="Summary (CSV)" onClick={work("The summary file", compared.csv)} />
            <Save label="Runs (CSV)" onClick={work("The runs file", compared.runs)} />
            {compared.svg && <Save label="All Charts (SVG)" onClick={work("The charts", compared.svg)} />}
            {compared.png && <Save label="All Charts (PNG)" onClick={work("The charts", compared.png)} />}
          </div>
          <p className="hint">Each experiment has the same downloads on its own page.</p>
        </Group>
      )}
    </section>
  );
}
