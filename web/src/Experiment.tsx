// A solver: its setup form (algorithm, budget, seed and the algorithm's own settings), and
// the result panel of one of its runs (Runs.tsx shows it). In the project file a solver is an experiment.

import { Fragment, useId, useState, type ReactNode } from "react";
import { type ConstructionOptions, heuristicOptions } from "../../engine/construction.ts";
import { makeVariable } from "../../engine/variables.ts";
import { type Method, METHODS, type ParamSpec, type Settings, type SettingValue, searchSpace, SOLVER_IDS, withResolvedSpace, type SolverValue } from "../../engine/methods/index.ts";
import { cecBoundsWarning, objectivesOf, type PlainSolution, type Project } from "../../engine/project.ts";
import { type FrontResult, isFrontResult, type RunResult, type SingleResult } from "../../engine/run.ts";
import { FrontRun } from "./FrontRun.tsx";
import { dateText } from "../../export/report-html.ts";
import { difference, type Outcome, OUTCOME_WORDS, outcomeOf, reportedBest } from "../../export/report.ts";
import { ConstraintTable, OffNote, Value } from "./Candidate.tsx";
import { checksOf, count, type Experiment, KIND_OF, KIND_WORDS, SETTING_WORDS, show, unsuited, withUnit } from "./draft.ts";
import { DetailsView, Drawing, HistoryChart } from "./Drawing.tsx";
import type { Issue } from "./protocol.ts";
import { type StoredResult } from "./storage.ts";
import { DEFAULTS_SOURCE, SOLVER_PRESETS } from "./presets.ts";
import { Alert, Checkbox, Select } from "./ui/controls.tsx";
import { PickerDialog } from "./ui/Dialog.tsx";
import { CheckField, Field, Num, Problems } from "./ui/fields.tsx";
import { SOLVER_SHORT } from "./names.ts";
import { settingName, unusedSetting } from "../../export/setting-names.ts";
import { DOC_LINKS } from "./doc-links.ts";
import { Icon, type IconName } from "./ui/Icon.tsx";
import { Rows } from "./Problem.tsx";
import { Slices } from "./Slices.tsx";
import { moved } from "./ui/Reorder.tsx";

/** How many axes the value of a variable has: 0 for one number and for the types without a shape. */
const axesOf = (v: Project["variables"][number]) => ("shape" in v && Array.isArray(v.shape) ? v.shape.length : 0);

const methodOf = (id: string) => (Object.hasOwn(METHODS, id) ? METHODS[id] : undefined);
export const solverName = (id: string) => methodOf(id)?.name ?? id;
/** "a", "a and b", "a, b and c". */
const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** The solvers by family, as the literature names them (owner decisions 57 and 75), each with one sentence on how it searches. */
const FAMILIES: [string, string, [string, string][]][] = [
  ["Evolutionary", "A population is bred and selected, generation after generation.", [
    ["ga", "Parents are chosen, crossed and mutated. Works on every kind of value."],
    ["bbo", "Habitats share features: good ones give them away, poor ones take them in."],
    ["iwo", "Better weeds spread more seeds, which land closer as the run goes on."],
    ["ca", "A culture remembers the best solution and the ranges where good values lie, and steers every individual."],
  ]],
  ["Differential evolution", "New candidates are built from the differences between members of the population.", [
    ["de", "The plain form, with a fixed step and crossover rate. A good default for decimal numbers."],
    ["jade", "Adapts the step and the crossover rate during the run, with an archive of replaced candidates."],
    ["shade", "Adapts both from a memory of the values that succeeded."],
    ["lshade", "The same memory, with a population that shrinks as the budget is used."],
  ]],
  ["Swarm intelligence", "Simple members share what they find and move together.", [
    ["pso", "Candidates move toward their own best and the best of the swarm. Often quick on smooth problems."],
    ["fa", "Each firefly moves toward every brighter one, more strongly when it is close."],
    ["acor", "Samples around an archive of the best solutions, with a spread taken from the archive itself."],
    ["abc", "Employed and onlooker bees search near good food sources, and scouts replace sources that stop improving."],
    ["ba", "Recruited bees search around the best sites, and scouts look for new ones at random."],
    ["as", "Ants build solutions step by step and leave pheromone on the choices of good ones. For orderings, selections and whole numbers."],
    ["acs", "Ants mostly take the best choice and wear down the trails they use, so the colony keeps exploring."],
    ["mmas", "Only the best ant leaves pheromone, and every trail stays between a lower and an upper limit."],
  ]],
  ["Model-based", "A probability model of good solutions is learned and sampled.", [
    ["cmaes", "Learns the shape of the search from the best candidates. Strong on decimal numbers that depend on each other."],
    ["ipop_cmaes", "CMA-ES that starts again with a larger population when it stops making progress. For problems with many local optima."],
  ]],
  ["Inspired by people and music", "The search imitates how people compete, learn or improvise.", [
    ["ica", "Candidates are grouped into empires that compete and take each other's members."],
    ["tlbo", "Learners move toward the best of the class, then learn from one another. Has no settings of its own."],
    ["hs", "New harmonies take each value from the memory or at random, and sometimes shift it a little."],
  ]],
  ["Local search, one solution at a time", "A single candidate is changed step by step.", [
    ["sa", "Sometimes accepts a worse value early on, to leave a local optimum."],
    ["tabu", "Forbids recent moves for a while, so that the search does not turn back."],
    ["vns", "Changes the size of the move when the search stops improving."],
    ["ils", "Improves, then disturbs the solution and improves again."],
    ["grasp", "Builds a new solution step by step, guided by a heuristic, and improves it, again and again. Without a heuristic each build is random."],
  ]],
  ["Multiple objectives", "Several objectives at once: the result is a front of trade-offs, not one best value.", [
    ["nsga2", "Sorts the population into fronts and keeps the least crowded solutions of each. The usual first choice for two or three objectives."],
    ["nsga3", "NSGA-II with reference points that spread the front evenly. Made for three or more objectives."],
    ["spea2", "Scores each solution by how many others dominate it and how crowded it is, and keeps an archive of the best."],
    ["moead", "Splits the problem into many single-objective subproblems, one per weight vector, solved side by side."],
    ["mopso", "A particle swarm whose leaders come from a repository of non-dominated positions, preferring sparse regions."],
  ]],
  ["Reference methods", "Simple methods that every metaheuristic should beat. They are not metaheuristics themselves.", [
    ["random", "Uniform sampling. A reference to compare other solvers with, not a method of its own."],
    ["hill_climbing", "Accepts only improvements, and starts again from a random solution at a local optimum."],
    ["nelder_mead", "A simplex that reflects and shrinks. For a few decimal numbers."],
  ]],
  // not a solver of its own, so it is not counted with them
  ["Solvers in Turn", "Several solvers run one after another on one budget. Not a solver of its own.", [
    ["sequence", "Runs its stages in turn, each from the best solutions of the stage before: for example a broad search, then a local one."],
  ]],
];
/** The options of a select of an algorithm, short name first (decision 37), without the ids in `leave`. */
const algorithmOptions = (current: string, leave: string[] = []) => [
  ...(methodOf(current) ? [] : [{ value: current, label: `${current} (not known)` }]),
  ...SOLVER_ORDER.filter((id) => !leave.includes(id)).map((id) => METHODS[id]).map((m) => ({ value: m.id, label: SOLVER_SHORT[m.id]?.[0] ?? m.name, detail: SOLVER_SHORT[m.id]?.[1], icon: `solver-${m.id}` as IconName })),
];
/** The usual first choices, marked on their cards because the families no longer say it. */
const FIRST_CHOICES = new Set(["ga", "pso", "de", "cmaes"]);
/** Every solver in the order of the families, then any that no family lists. */
const SOLVER_ORDER = [...new Set([...FAMILIES.flatMap(([, , members]) => members.map(([id]) => id)), ...Object.keys(METHODS)])].filter((id) => methodOf(id));

/** The choice of a solver from all of them, by family. The select beside it stays for who knows the name. */
function SolverChooser({ project, value, onChoose }: { project: Project; value: string; onChoose: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-secondary beside-field" onClick={() => setOpen(true)}>Browse Algorithms</button>
      {open && (
        <PickerDialog
          heading="Choose an Algorithm" value={value} onPick={onChoose} onClose={() => setOpen(false)}
          groups={FAMILIES.map(([title, text, members]) => ({
            title, text,
            choices: members.filter(([id]) => methodOf(id)).map(([id, sentence]) => {
              const poor = unsuited(project, id), many = objectivesOf(project).length > 1, kind = METHODS[id].objectives;
              // a solver of the other kind is listed, and says why it does not run here
              const misfit = many && kind !== "multi" && kind !== "both" ? " Solves one objective only." : !many && kind === "multi" ? " Needs two or more objectives." : "";
              return {
                value: id, icon: `solver-${id}` as IconName, title: METHODS[id].name, badge: FIRST_CHOICES.has(id) ? "Common first choice" : undefined,
                text: <>{sentence} <code>{METHODS[id].ypea}</code>{poor.length > 0 && (METHODS[id].discrete && poor.includes("real")
                  ? <> Does not take decimal numbers.</>
                  : <> Not designed for {listed(poor.map((kind) => KIND_WORDS[kind]))}.</>)}{misfit}</>,
              };
            }),
          }))}
        />
      )}
    </>
  );
}

interface FormProps {
  project: Project;
  experiment: Experiment;
  issues: Issue[];
  onChange: (experiment: Experiment) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Why the solver cannot be deleted now, when it cannot: it is the only one, or a run is going on. */
  locked?: string;
  /** While the solver still is the one that the app suggested: the sentence that says why. */
  suggested?: string;
  /** The one-line summary of the newest run, with the way to its page. */
  latest?: ReactNode;
}

export function ExperimentForm({ project, experiment, issues, onChange, onDuplicate, onDelete, locked, suggested, latest }: FormProps) {
  const method = methodOf(experiment.method);
  const poor = unsuited(project, experiment.method);
  // Sequence is not a solver of its own: what it suits depends on its stages, so it is not offered here
  const many = objectivesOf(project).length > 1;
  const fitsCount = (kind?: "multi" | "both") => kind === "both" || (kind === "multi") === many;
  const suited = Object.values(METHODS).filter((m) => m.id !== "sequence" && fitsCount(m.objectives) && unsuited(project, m.id).length === 0).map((m) => m.name);
  // A problem names the field it is about, as "run.budget", "budget" or the name of a setting.
  const fields = ["method", "budget", "seed", "x0", ...Object.keys(method?.params ?? {})];
  const names = (issue: Issue, key: string) => new RegExp(`[".]${key}"`).test(issue.message) || (key === "method" && /^Unknown solver/.test(issue.message));
  const at = (key: string) => issues.filter((issue) => fields.find((field) => names(issue, field)) === key);
  return (
    <section aria-labelledby="panel-heading">
      <div className="section-head">
        <h3 id="panel-heading" tabIndex={-1}>Solver</h3>
        <div className="row actions">
          <button type="button" className="btn btn-quiet btn-compact" onClick={onDuplicate}><Icon name="copy" />Duplicate</button>
          {/* shown also when it cannot be used, with the reason, so that the row does not change when a run starts */}
          <button type="button" className="btn btn-quiet btn-compact" aria-disabled={locked ? true : undefined} data-tip={locked} onClick={() => !locked && onDelete()}><Icon name="trash" />Delete</button>
        </div>
      </div>
      {latest}
      <p className="lead">A solver is one algorithm with its settings, a budget and a seed. You can change it at any time: each run keeps the settings it used. Every run is kept in this browser, and a run you pin is listed first. Duplicate copies the solver without the runs.</p>
      <Problems issues={issues.filter((issue) => !fields.some((field) => names(issue, field)))} />
      <div className="row">
        <Field label="Name of the solver">
          {(tie) => <input {...tie} type="text" className="input" value={experiment.name} onChange={(event) => onChange({ ...experiment, name: event.target.value })} />}
        </Field>
        <Field label="Algorithm" issues={at("method")}>
          {(tie) => (
            // a new solver starts from its own defaults, because settings belong to one solver
            <Select {...tie} value={experiment.method} onChange={(id) => onChange({ ...experiment, method: id, settings: keptOf(experiment.settings, id) })} options={algorithmOptions(experiment.method)} />
          )}
        </Field>
        <SolverChooser project={project} value={experiment.method} onChoose={(id) => onChange({ ...experiment, method: id, settings: keptOf(experiment.settings, id) })} />
        <Field label="Budget (evaluations)" className="narrow" hint="How many candidates the solver may try." issues={at("budget")}>
          {(tie) => <Num {...tie} value={experiment.budget} onChange={(budget) => onChange({ ...experiment, budget: budget as number })} />}
        </Field>
        <Field label="Seed" className="narrow" hint="The same seed gives the same run again." issues={at("seed")}>
          {(tie) => <Num {...tie} value={experiment.seed} onChange={(seed) => onChange({ ...experiment, seed: seed as number })} />}
        </Field>
      </div>
      {/* plain words, not a callout: a suggestion is neither a warning nor a result */}
      {suggested && <p className="hint suggested">{suggested}</p>}
      {/* a solver that refuses these values says so among the problems above */}
      {method && poor.length > 0 && !(method.discrete && poor.includes("real")) && (
        // a calm note, not a warning: solvers designed for decimal numbers have done well on other kinds of values
        <Alert kind="neutral" role="note">
          <strong>Note:</strong> {method.name} was designed for {listed(method.suits.map((kind) => KIND_WORDS[kind]))}. This project
          has {listed(poor.map((kind) => KIND_WORDS[kind]))}, and the solver may still work well on them.{" "}
          {suited.length > 0
            ? <>Solvers designed for every kind of value in this project: {suited.join(", ")}.</>
            : <>No solver was designed for every kind of value in this project.</>}
        </Alert>
      )}
      <StartFrom project={project} settings={experiment.settings} issues={at("x0")} onChange={(settings) => onChange({ ...experiment, settings })} />
      {/* a preset and the defaults are about the algorithm, so the start from the baseline and the local search stay as they are */}
      {method?.id === "sequence" && <Stages project={project} settings={experiment.settings} issues={issues.filter((issue) => /stage|share/.test(issue.message))} onChange={(settings) => onChange({ ...experiment, settings })} />}
      {method && method.id !== "sequence" && (
        <>
          <SettingsTable project={project} method={method} settings={experiment.settings} at={at} onChange={(settings) => onChange({ ...experiment, settings: { ...settings, ...keptOf(experiment.settings, method.id) } })} />
          <LocalSearch project={project} methodId={method.id} settings={experiment.settings} issues={issues.filter((issue) => /local.search/.test(issue.message))} onChange={(settings) => onChange({ ...experiment, settings })} />
        </>
      )}
    </section>
  );
}

const MEMETIC_KEYS = ["local_search", "local_search_prob", "local_search_nfe"];
/**
 * The settings that are not the algorithm's own, alone, to keep them when the algorithm or its settings are replaced:
 * the start from the baseline, and the local search where the algorithm `id` takes one.
 */
const keptOf = (settings: Settings, id: string): Settings =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => key === "x0" || (MEMETIC_KEYS.includes(key) && methodOf(id)?.memetic !== false && id !== "sequence")));

/**
 * ypea's local_search: each new solution is improved, with a probability, by a short run of another algorithm started
 * from it, and a better one takes its place. Off by default. Offered where ypea offers it: not on the solvers that move one
 * solution, nor on Sequence, whose stages take one each.
 */
function LocalSearch({ project, methodId, settings, issues, onChange }: { project: Project; methodId: string; settings: Settings; issues: Issue[]; onChange: (settings: Settings) => void }) {
  if (methodOf(methodId)?.memetic === false) return null;
  const given = settings.local_search, on = typeof given === "object" && given !== null && !Array.isArray(given);
  const own = on ? (given as SolverValue) : undefined, inner = own && methodOf(own.method);
  const rest = Object.fromEntries(Object.entries(settings).filter(([key]) => !MEMETIC_KEYS.includes(key)));
  const set = (key: string, value: SettingValue | undefined) => {
    const { [key]: old, ...others } = settings;
    onChange(value === undefined ? others : { ...others, [key]: value });
  };
  return (
    <>
      <h4>Local Search</h4>
      <CheckField
        label="Improve new solutions with a local search" checked={on} issues={on ? [] : issues}
        onChange={(checked) => onChange(checked ? { ...rest, local_search: { method: "hill_climbing", settings: { restart: false } } } : rest)}
        hint={<>Makes the run memetic, as <code>local_search</code> does in ypea: a new solution may be improved by a short run of another algorithm that starts from it, and a better result takes its place. Its evaluations count toward the budget.</>}
      />
      {own && (
        <>
          <Problems issues={issues} />
          <div className="row">
            <Field label="Algorithm of the local search">
              {(tie) => <Select {...tie} value={own.method} options={algorithmOptions(own.method, ["sequence"])} onChange={(id) => set("local_search", { method: id, settings: {} })} />}
            </Field>
            <Field label="Probability" className="narrow" hint={<>For each new solution. The default is 0.1. <code className="setting-key">local_search_prob</code></>}>
              {(tie) => <Num {...tie} value={settings.local_search_prob ?? 0.1} onChange={(value) => set("local_search_prob", value === undefined ? undefined : (value as number))} />}
            </Field>
            <Field label="Evaluations per local search" className="narrow" hint={<>At most. The default is 100. <code className="setting-key">local_search_nfe</code></>}>
              {(tie) => <Num {...tie} value={settings.local_search_nfe ?? 100} onChange={(value) => set("local_search_nfe", value === undefined ? undefined : (value as number))} />}
            </Field>
          </div>
          {inner && <SettingsTable project={project} method={inner} heading={`Settings of the Local Search (${SOLVER_SHORT[inner.id]?.[0] ?? inner.name})`} settings={own.settings} at={() => []} onChange={(next) => set("local_search", { method: own.method, settings: next })} />}
        </>
      )}
    </>
  );
}

/**
 * The stages of a Sequence, in order, with the grip and the Move buttons of every reorderable list. The stage that is
 * picked in the list is edited below it with the settings table of a solver.
 */
function Stages({ project, settings, issues, onChange }: { project: Project; settings: Settings; issues: Issue[]; onChange: (settings: Settings) => void }) {
  const stages = Array.isArray(settings.stages) ? settings.stages : (METHODS.sequence.params.stages.default as SolverValue[]);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, stages.length - 1), stage = stages[at], method = methodOf(stage.method);
  const shared = stages.every((s) => s.share !== undefined);
  const put = (next: SolverValue[]) => onChange({ ...settings, stages: next });
  const change = (patch: Partial<SolverValue>) => {
    const next = { ...stage, ...patch };
    for (const key of ["share", "max_iter"] as const) if (next[key] === undefined) delete next[key];
    put(stages.map((s, i) => (i === at ? next : s)));
  };
  // shares turned on start equal, and the last takes what rounding leaves
  const evenly = (list: SolverValue[]) => list.map((s, i) => ({ ...s, share: i < list.length - 1 ? Number((1 / list.length).toFixed(4)) : Number((1 - Number((1 / list.length).toFixed(4)) * (list.length - 1)).toFixed(4)) }));
  const unshared = (list: SolverValue[]) => list.map(({ share, ...s }) => s);
  return (
    <>
      <h4>Stages</h4>
      <p className="hint">
        The stages run in this order, as one run on one budget. Each starts from the best solutions of the stage before: as many as its
        population, or the best one. A stage ends at its share of the budget, at its iteration limit, or where it stops by itself.
        Without shares, a stage that is not the last runs ypea's default of 100 iterations. <a href={DOC_LINKS.sequence} target="_blank" rel="noopener">How a sequence runs</a>
      </p>
      <Problems issues={issues} />
      <CheckField
        label="Split the budget by shares" checked={shared}
        hint={<>Each stage gets a fraction of the budget, and the fractions add up to 1, as <code>shares</code> does in ypea.</>}
        onChange={(checked) => put(checked ? evenly(stages) : unshared(stages))}
      />
      <Rows
        label="The stages, in the order they run" head={["Stage", "Algorithm", ...(shared ? ["Share"] : []), "Iteration limit"]} numbers={["Share", "Iteration limit"]}
        onMove={(from, to) => {
          put(moved(stages, from, to));
          setPicked(to);
        }}
        rows={stages.map((s, i) => ({
          key: `${i}-${s.method}`, name: <>Stage {i}{i === at && <span className="visually-hidden"> (open below)</span>}</>, label: `Open stage ${i}`, open: () => setPicked(i),
          cells: [<span className="row" key="m"><Icon name={`solver-${s.method}` as IconName} />{solverName(s.method)}</span>, ...(shared ? [show(s.share)] : []), s.max_iter === undefined ? "none" : count(s.max_iter)],
          actions: (
            <button
              type="button" className="btn btn-quiet btn-icon btn-compact" aria-label={`Remove stage ${i}`} data-tip={stages.length < 2 ? "A sequence needs one stage." : "Remove"}
              aria-disabled={stages.length < 2 ? true : undefined}
              onClick={() => {
                if (stages.length < 2) return;
                const next = stages.filter((_, k) => k !== i);
                put(shared ? evenly(next) : next);
                setPicked(Math.max(0, Math.min(at, next.length - 1)));
              }}
            >
              <Icon name="trash" />
            </button>
          ),
        }))}
      />
      <div className="row">
      <button
        type="button" className="btn btn-secondary"
        onClick={() => {
          const next = [...stages, { method: "hill_climbing", settings: {} }];
          put(shared ? evenly(next) : next);
          setPicked(next.length - 1);
        }}
      >
        <Icon name="plus" />Add Stage
      </button>
      </div>
      <h4>Stage {at}: {solverName(stage.method)}</h4>
      <div className="row">
        <Field label="Algorithm">
          {(tie) => <Select {...tie} value={stage.method} options={algorithmOptions(stage.method, ["sequence"])} onChange={(id) => change({ method: id, settings: keptOf(stage.settings, id) })} />}
        </Field>
        {shared && (
          <Field label="Share of the budget" className="narrow" hint={<>A fraction from 0 to 1. <code className="setting-key">shares</code></>}>
            {(tie) => <Num {...tie} value={stage.share} onChange={(value) => change({ share: value as number })} />}
          </Field>
        )}
        <Field label="Iteration limit" optional className="narrow" hint={<>Empty for none. <code className="setting-key">max_iter</code></>}>
          {(tie) => <Num {...tie} value={stage.max_iter} onChange={(value) => change({ max_iter: value as number | undefined })} />}
        </Field>
      </div>
      {method && (
        <>
          <SettingsTable project={project} method={method} heading={`Settings of Stage ${at} (${SOLVER_SHORT[method.id]?.[0] ?? method.name})`} settings={stage.settings} at={() => []} onChange={(next) => change({ settings: { ...next, ...keptOf(stage.settings, method.id) } })} />
          <LocalSearch project={project} methodId={method.id} settings={stage.settings} issues={[]} onChange={(next) => change({ settings: next })} />
        </>
      )}
    </>
  );
}

/**
 * Where a run starts: at random, or from the project's baseline (ypea's x0, which every solver takes). Offered only when
 * the project has a baseline. Without one it says why, and a start that is on stays shown so that it can be turned off.
 */
function StartFrom({ project, settings, issues, onChange }: { project: Project; settings: Experiment["settings"]; issues: Issue[]; onChange: (settings: Experiment["settings"]) => void }) {
  const on = settings.x0 === "baseline";
  if (!project.baseline && !on) {
    return <p className="hint">Start from the baseline: not offered, because the project has no baseline. Store one under Test a Candidate.</p>;
  }
  const { x0, ...rest } = settings;
  return (
    <CheckField
      label="Start from the baseline" checked={on} issues={issues}
      onChange={(checked) => onChange(checked ? { ...rest, x0: "baseline" } : rest)}
      hint={<>Each run puts {project.baseline ? <>the baseline "{project.baseline.label}"</> : "the baseline"} first in its first population, as <code>x0</code> does in ypea. The rest, and any restart, is random.</>}
    />
  );
}

/** The data that the setting "heuristic" can name: what fits a variable as the tables are built under the other settings. */
function dataFor(project: Project, value: (key: string) => unknown): string[] {
  try {
    const options = { pheromone: value("pheromone"), tour: value("tour"), order: value("order") } as ConstructionOptions;
    return heuristicOptions(project.data, project.variables.map(makeVariable), options);
  } catch {
    return [];
  }
}

/**
 * The settings of a solver as a table of name, value and description (owner feedback F25), with
 * its presets and a reset to the defaults. In plain view, not behind a fold: a fold was not found.
 */
function SettingsTable({ project, method, heading, settings, at, onChange }: { project: Project; method: NonNullable<ReturnType<typeof methodOf>>; heading?: string; settings: Experiment["settings"]; at: (key: string) => Issue[]; onChange: (settings: Experiment["settings"]) => void }) {
  const presets = SOLVER_PRESETS[method.id] ?? [];
  const valueOf = (given: Record<string, unknown>, key: string) => (Object.hasOwn(given, key) ? given[key] : method.params[key].default);
  const same = (given: Record<string, unknown>) => Object.keys(method.params).every((key) => valueOf(given, key) === valueOf(settings, key));
  const atDefaults = same({});
  const preset = presets.findIndex((p) => same(p.settings));
  const current = atDefaults ? "defaults" : preset >= 0 ? String(preset) : "own";
  // Settings in code units act on the codes, which is not plain for an ordering, a selection or a set of groups.
  // Working on the values themselves (GA and SA) gives those types moves of their own.
  const coded = project.variables.some((v) => KIND_OF[v.type] === "ordering") && !(Object.hasOwn(method.params, "space") && searchSpace(method, settings as Settings, project.variables.map((v) => v.type)) === "native");
  return (
    <>
      <h4>{heading ?? `Settings of ${method.name}`}</h4>
      <div className="row">
        {presets.length > 0 && (
          <Field label="Preset" hint={preset >= 0 ? presets[preset].source : atDefaults ? DEFAULTS_SOURCE[method.id] : "Your own values. Each changed setting says so in the table."}>
            {(tie) => (
              <Select
                {...tie} value={current}
                options={[{ value: "defaults", label: "Defaults" }, ...presets.map((p, i) => ({ value: String(i), label: p.label })), ...(current === "own" ? [{ value: "own", label: "Your own values" }] : [])]}
                onChange={(next) => next !== "own" && onChange(next === "defaults" ? {} : { ...presets[Number(next)].settings })}
              />
            )}
          </Field>
        )}
        {/* shown also when every setting is at its default, with the reason, so that the row does not change */}
        <button
          type="button" className={`btn btn-quiet btn-compact${presets.length > 0 ? " beside-field" : ""}`}
          aria-disabled={atDefaults ? true : undefined} data-tip={atDefaults ? "Every setting is at its default." : undefined} onClick={() => !atDefaults && onChange({})}
        >
          Reset to Defaults
        </button>
      </div>
      {presets.length === 0 && DEFAULTS_SOURCE[method.id] && <p className="hint">{DEFAULTS_SOURCE[method.id]}</p>}
      {coded && (
        <p className="hint">
          This project has orderings, selections or groups. Settings in code units, such as a step size, act on their codes in [0, 1], not on the values themselves. <a href={DOC_LINKS.codes} target="_blank" rel="noopener">How codes work</a>
        </p>
      )}
      <div className="table-box">
        <table className="table form settings">
          <thead><tr><th scope="col">Setting</th><th scope="col">Value</th><th scope="col">Description</th></tr></thead>
          <tbody>
            {Object.entries(method.params).map(([key, spec]) => (
              <SettingRow
                key={key} name={key} label={settingName(method.id, key) ?? key} ypea={objectArgument(method, key)} spec={spec} value={valueOf(settings, key)} issues={at(key)} data={dataFor(project, (key) => valueOf(settings, key))}
                unused={unusedSetting(method.id, key, (other) => valueOf(settings, other))}
                onSet={(value) => {
                  const { [key]: old, ...rest } = settings;
                  onChange(value === undefined ? rest : { ...rest, [key]: value });
                }}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * How ypea takes a setting that is an argument of an operator object (owner's answer of 2026-12-07): crossover_eta
 * of NSGA-II is written crossover=SBX(eta=...). Undefined for a setting that ypea takes by its own name.
 */
function objectArgument(method: Method, key: string): string | undefined {
  for (const [argument, [cls, args]] of Object.entries(method.objects ?? {})) {
    const arg = Object.keys(args).find((a) => args[a] === key);
    if (arg) return `${argument}=${cls.split(".").pop()}(${arg}=...)`;
  }
  return undefined;
}

/**
 * One setting: its readable name with the ypea key beside it, the control of its value, and its description with its
 * range and its default when it was changed. A setting that the solver ignores under the other values is shown
 * disabled with the reason, unless it has a problem, which must stay fixable.
 */
function SettingRow({ name, label, ypea, spec, value, issues, unused, data, onSet }: { name: string; label: string; ypea?: string; spec: ParamSpec; value: unknown; issues: Issue[]; unused?: string; data: string[]; onSet: (value: SettingValue | undefined) => void }) {
  const id = useId();
  // readable words where the own name of a setting says little. The project file keeps the names.
  const words = spec.kind === "choice" && Object.hasOwn(SETTING_WORDS, name) ? SETTING_WORDS[name] : undefined;
  const usual = spec.kind === "boolean" ? (spec.default ? "checked" : "not checked")
    : spec.kind === "choice" ? `"${words?.options[spec.default] ?? spec.default}"`
    : spec.kind === "heuristic" ? "none" : spec.default === null ? "empty" : show(spec.default);
  const range = spec.kind === "number" ? ` ${spec.integer ? "A whole number" : "A number"} from ${show(spec.min)} to ${show(spec.max)}${spec.nullable ? ", or empty to let the solver choose" : ""}.` : "";
  const off = unused !== undefined && issues.length === 0;
  const tie = { id, disabled: off, "aria-describedby": `${id}-hint${issues.length ? ` ${id}-problems` : ""}`, "aria-invalid": issues.length ? (true as const) : undefined };
  return (
    <tr className={off ? "is-unused" : undefined}>
      <th scope="row"><label htmlFor={id} id={`${id}-label`}>{words ? words.label : label}</label> <code className="setting-key">{name}{ypea && `, in ypea ${ypea}`}</code></th>
      <td className="value">
        {spec.kind === "boolean" ? <Checkbox {...tie} checked={value === true} onChange={(event) => onSet(event.target.checked)} />
          : spec.kind === "choice" ? <Select {...tie} value={String(value)} options={spec.options.map((option) => ({ value: option, label: words?.options[option] ?? option }))} onChange={(option) => onSet(option)} />
          // the project's data, as it is or as 1 / it, and a value that names data that is gone stays listed so that its problem shows
          : spec.kind === "heuristic" ? (
            <Select
              {...tie} value={typeof value === "string" ? value : ""}
              options={[{ value: "", label: "None" }, ...[...data, ...(typeof value === "string" && !data.includes(value) ? [value] : [])].map((option) => ({ value: option, label: option }))]}
              onChange={(option) => onSet(option === "" ? null : option)}
            />
          )
          // an empty field is "let the solver choose" where that is allowed, and otherwise text that the check refuses
          : spec.kind === "number" ? <Num {...tie} value={value} onChange={(next) => onSet(next === undefined ? (spec.nullable ? null : "") : (next as SettingValue))} />
          : null}
      </td>
      <td>
        {/* said in words, so that a changed setting is told without color */}
        <p className="hint" id={`${id}-hint`}>{off && <><strong>{unused}</strong> </>}{words?.hint ?? spec.help}{range}{value !== spec.default && <> <strong>Changed:</strong> the default is {usual}.</>}</p>
        <Problems id={`${id}-problems`} issues={issues} />
      </td>
    </tr>
  );
}

/** The note on a result whose project or setup has changed since it ran (audit J2.2). */
export const EARLIER = "This result is from an earlier version of the problem or the settings.";

/** How the outcome of a run looks: green only for a result, amber for one that breaks a constraint, red when no finite value was found. */
const LOOK: Record<Outcome, [string, IconName]> = {
  found: ["outcome feasible", "circle-check"], infeasible: ["outcome", "triangle-exclamation-point"], "not finite": ["outcome failed", "circle-exclamation-point"],
};
/** Said after the objective of a run in a list. */
export const OUTCOME_AFTER: Record<Outcome, string> = { found: "", infeasible: ", not feasible", "not finite": ", not finite" };

/** The outcome of a run: of its best solution, or with several objectives "found" when its front holds a feasible solution. */
export const runOutcome = (result: RunResult): Outcome => (isFrontResult(result) ? (result.front.feasible.some(Boolean) ? "found" : "infeasible") : outcomeOf(reportedBest(result)));
/** The status of a run in words: the engine's words for a front, or those of its outcome. */
export const runStatus = (result: RunResult): string => (isFrontResult(result) ? result.status : OUTCOME_WORDS[outcomeOf(reportedBest(result))]);
/** What a run found, in a list: its objective with its unit and outcome, or the size of its front. */
export const runValue = (stored: Pick<StoredResult, "result" | "project">): string => {
  const { result } = stored;
  if (isFrontResult(result)) return `Front of ${count(result.front.objectives.length)}${OUTCOME_AFTER[runOutcome(result)]}`;
  const best = reportedBest(result);
  return `${withUnit(best.objective, objectivesOf(stored.project)[0]?.unit)}${OUTCOME_AFTER[outcomeOf(best)]}`;
};

/** The setup of a stored run: its solver, every setting with the defaults filled in, its budget and its base seed. */
export interface Setup { method: string; settings: Record<string, unknown>; budget: unknown; seed: unknown }
/** The types of a project's variables, which decide what the setting `space` "auto" means. */
export const typesOf = (project: Pick<Project, "variables">): string[] => project.variables.map((v) => v.type);
// a setting added to a solver after a run was stored ran at its default, which keeps ypea's earlier behavior
export const setupOfRun = (stored: StoredResult): Setup => ({ method: stored.result.method, settings: { ...defaultsOf(stored.result.method), ...stored.result.settings }, budget: stored.result.evaluations.budget, seed: stored.result.seed.base });
const defaultsOf = (id: string) => Object.fromEntries(Object.entries(methodOf(id)?.params ?? {}).map(([key, spec]) => [key, spec.default]));
/** The setup of an experiment as a run would use it: the defaults of its solver, with its own settings over them. */
export function setupOfExperiment(e: Experiment): Setup {
  return { method: e.method, settings: { ...defaultsOf(e.method), ...e.settings }, budget: e.budget, seed: e.seed };
}
/** Another solver inside a setting in words: "Hill Climbing (restart False, step 0.05)", with a stage's share and limit. */
const solverWords = (v: SolverValue) => {
  const parts = [...Object.entries(v.settings ?? {}).map(([k, x]) => `${k} ${typeof x === "object" && x !== null ? "on" : show(x)}`),
    ...(v.share !== undefined ? [`share ${show(v.share)}`] : []), ...(v.max_iter !== undefined ? [`max_iter ${show(v.max_iter)}`] : [])];
  return `${solverName(v.method)}${parts.length ? ` (${parts.join(", ")})` : ""}`;
};
const valueWords = (value: unknown, key?: string) =>
  key === "x0" ? (value === "baseline" ? "the baseline" : "random")
  : key === "stages" && Array.isArray(value) ? value.map(solverWords).join(", then ")
  : key === "local_search" ? (value === null || value === undefined ? "none" : solverWords(value as SolverValue))
  : value === null ? "chosen by the solver" : show(value);

/** Why a stage of a Sequence ended, in words (ypea's stop reasons). */
const STAGE_ENDS: Record<string, string> = {
  max_nfe: "its share of the budget", max_iter: "its iteration limit", local_optimum: "a local optimum",
  no_evaluations: "no new solutions", max_restarts: "its limit of restarts",
};
/**
 * What differs in `now` from `then`, one entry each, as "Population size 20, was 100". The words of a run's page
 * (against the run before it) and of the note on a result of an earlier setup (the setup now, against the run).
 * `space` counts as changed only when it resolves to another space on variables of these `types`, the run's, so that
 * a run under the old default "encoded" is not marked when "auto" gives the codes too.
 */
export function setupChanges(then: Setup, now: Setup, types: readonly string[]): string[] {
  if (then.method !== now.method) return [`Algorithm ${solverName(now.method)}, was ${solverName(then.method)}`];
  const resolved = (s: Setup) => withResolvedSpace(methodOf(s.method), s.settings as Settings, types);
  const a = resolved(then), b = resolved(now);
  const keys = [...new Set([...Object.keys(then.settings), ...Object.keys(now.settings)])];
  return [
    ...keys.filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
      .map((key) => `${settingName(now.method, key) ?? key} ${valueWords(now.settings[key], key)}, was ${valueWords(then.settings[key], key)}`),
    ...(now.budget !== then.budget ? [`Budget ${show(now.budget)}, was ${show(then.budget)}`] : []),
    ...(now.seed !== then.seed ? [`Base seed ${show(now.seed)}, was ${show(then.seed)}`] : []),
  ];
}
/** The note on a result of an earlier definition, with what changed in the setup since, in the words of a run's page. */
export function Earlier({ stored, setup }: { stored: StoredResult; setup?: Experiment }) {
  const changes = setup ? setupChanges(setupOfRun(stored), setupOfExperiment(setup), typesOf(stored.project)) : [];
  return <Alert kind="warning">{EARLIER}{changes.length > 0 && <> Changed since this run: {changes.join("; ")}.</>}</Alert>;
}

/**
 * The newest run of a setup in one line, above the setup, with the way to the run's own page, where the result is
 * shown in full (owner's answer of 2026-12-06): its outcome, objective, difference from the baseline and evaluations.
 */
export function LatestRun({ stored, stale, setup, onOpen }: { stored: StoredResult & { number: number }; stale: boolean; setup: Experiment; onOpen: () => void }) {
  const result = stored.result, { evaluations } = result, { sense, unit } = objectivesOf(stored.project)[0];
  const outcome = runOutcome(result), single = isFrontResult(result) ? undefined : result;
  return (
    <>
      <div className="inset row latest-run">
        <p className={LOOK[outcome][0]}>
          <Icon name={LOOK[outcome][1]} />
          <span>
            <strong>Run {stored.number}</strong>, {dateText(stored.finished)}: {runValue(stored)},{" "}
            {count(evaluations.used)} evaluations.{single?.baseline && <> Against the baseline: {difference(reportedBest(single).objective, single.baseline, sense, reportedBest(single).feasible, unit)}.</>}
          </span>
        </p>
        <button type="button" className="btn btn-secondary" onClick={onOpen}>Open Run {stored.number}<Icon name="chevron-right" /></button>
      </div>
      {stale && <Earlier stored={stored} setup={setup} />}
    </>
  );
}

const time = (ms: number) => (ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);

interface ResultProps {
  stored: StoredResult;
  /** The name of the run, for the heading: "Run 7 · GA 1". */
  heading: string;
  /** True when the project is no longer the definition this result ran. */
  changed: boolean;
  /** The setup as it is now, for what changed since a result of an earlier definition. */
  setup?: Experiment;
  /** The run before this one, for the settings that changed since. */
  previous?: StoredResult;
  /** Absent while a run is going on. */
  onRerun?: () => void;
  /** The choice of the run, under the heading. */
  picker?: ReactNode;
  /** The downloads that are offered next to the result. */
  children?: ReactNode;
  /** Tests a solution of a front under Test a Candidate. */
  onCandidate?: (solution: PlainSolution) => void;
}

/** What one run is, said under every result: one run of a randomized solver with its seed. */
function rerunWords(result: RunResult) {
  return (
    <>
      This is one run of a randomized solver ({solverName(result.method)}) with a recorded seed (base
      seed {result.seed.base}{result.seed.runIndex ? `, run ${result.seed.runIndex}` : ""}). A run with another seed can give a different answer. Running again adds a new run and keeps this
      one. Pin a run to list it first.
    </>
  );
}

/** The result of a run: of one objective with its best solution, or of several with its front. */
export function Result(props: ResultProps) {
  const { stored } = props;
  if (!isFrontResult(stored.result)) return <SingleRun {...props} result={stored.result} />;
  return (
    <FrontRun
      stored={stored as StoredResult & { result: FrontResult }} heading={props.heading} picker={props.picker}
      earlier={props.changed && <Earlier stored={stored} setup={props.setup} />} onRerun={props.onRerun} onCandidate={props.onCandidate}
      rerunWords={rerunWords(stored.result)}
    >
      <RunSettings stored={stored} previous={props.previous} />
      {props.children}
    </FrontRun>
  );
}

/** The settings that produced a run, and what changed since the run before it. */
function RunSettings({ stored, previous }: { stored: StoredResult; previous?: StoredResult }) {
  const { result, project } = stored;
  const own = setupOfRun(stored), since = previous && previous.number !== undefined ? setupChanges(setupOfRun(previous), own, typesOf(project)) : [];
  return (
    <>
      <h4>Settings of This Run</h4>
      {/* what produced this run, also after its setup was changed (S1.3) */}
      <p>{since.length > 0 ? <>Changed since Run {previous!.number}: {since.join("; ")}.</> : previous?.number !== undefined ? <>The same settings as Run {previous.number}.</> : "The first run kept of this solver."}</p>
      <dl className="facts">
        {/* the solver as the run knew it: its name then, and the algorithm it really used (owner decision 54) */}
        {project.run.name && <><dt>Solver, as named then</dt><dd>{project.run.name}</dd></>}
        <dt>Algorithm</dt><dd>{solverName(own.method)}</dd>
        <dt>Budget (evaluations)</dt><dd>{count(result.evaluations.budget)}</dd>
        <dt>Base seed</dt><dd>{String(own.seed)}</dd>
        {/* the start first, beside the seed, since it is about the run and not about the algorithm */}
        {Object.entries(own.settings).sort(([a], [b]) => Number(b === "x0") - Number(a === "x0")).map(([key, value]) => (
          <Fragment key={key}><dt>{settingName(own.method, key) ?? key} <code className="setting-key">{key}</code></dt><dd>{valueWords(value, key)}</dd></Fragment>
        ))}
      </dl>
      <p className="hint">
        Finished {dateText(stored.finished)}. App version {result.versions.app}, tested with ypea {result.versions.ypeaTested}.
        The project definition that produced this result is stored with it.
      </p>
    </>
  );
}

function SingleRun({ stored, result, heading, changed, setup, previous, onRerun, picker, children }: ResultProps & { result: SingleResult }) {
  // everything here comes from the stored snapshot, not from the live project
  const { project } = stored;
  const { sense, unit } = objectivesOf(project)[0];
  const { best, baseline, reference } = result;
  const checks = checksOf(best), outcome = outcomeOf(reportedBest(result));
  // the rule "penalty": the best feasible solution, when the best breaks a constraint and another solution does not
  const other = !best.feasible && result.bestFeasible ? result.bestFeasible : undefined;
  return (
    <section aria-labelledby="result-heading" className="result">
      <h3 id="result-heading" tabIndex={-1}>{heading}</h3>
      {picker}
      {changed && <Earlier stored={stored} setup={setup} />}
      {/* from the stored best, not the stored words, so that a run stored before the third status says it too */}
      <p className={LOOK[outcome][0]}><Icon name={LOOK[outcome][1]} />{OUTCOME_WORDS[outcome]}.</p>
      {!best.feasible && (
        <Alert kind="warning">
          {result.bestFeasible !== undefined
            ? <>The solution below is the best by the penalized objective, and it breaks a constraint. It is not feasible.{other ? " The best feasible solution follows it." : " No solution of this run was feasible."}</>
            : "The solution below is the candidate that breaks the constraints least. It is not feasible."}
        </Alert>
      )}
      {outcome === "not finite" && (
        <Alert kind="danger">No feasible candidate gave a finite objective value, so the solution below is not a result. NaN and infinity count as the worst value. Test a candidate to see where the objective fails.</Alert>
      )}
      {/* the bounds that this run had, from its snapshot (owner decision 69) */}
      {cecBoundsWarning(project) && <Alert kind="warning">{cecBoundsWarning(project)}</Alert>}
      <OffNote checks={checks} what="run" />
      <dl className="facts">
        <dt>Objective ({sense === "min" ? "minimized" : "maximized"})</dt>
        <dd className="value"><Value value={best.objective} unit={unit} /></dd>
        {baseline && (
          <>
            <dt>Baseline: {baseline.label}</dt>
            <dd><Value value={baseline.objective} unit={unit} />{baseline.feasible === false ? " (it breaks a constraint)" : ""}</dd>
            <dt>Difference from the baseline</dt>
            {/* the words of the report: "better" and "worse" are said only of two feasible solutions */}
            <dd>{difference(best.objective, baseline, sense, best.feasible, unit)}</dd>
          </>
        )}
        {reference && (
          <>
            <dt>Reference solution: {reference.label ?? "reference"}</dt>
            <dd><Value value={reference.objective} unit={unit} />{reference.feasible === false ? " (it breaks a constraint)" : ""}</dd>
            <dt>Difference from the reference solution</dt>
            <dd>{difference(best.objective, reference, sense, best.feasible, unit)}</dd>
          </>
        )}
        <dt>Evaluations</dt>
        <dd>{count(result.evaluations.used)} of {count(result.evaluations.budget)}</dd>
        <dt>Time</dt>
        <dd>{time(result.timeMs)}</dd>
      </dl>

      {checks.length > 0 && (
        <>
          <h4>Constraints</h4>
          <ConstraintTable checks={checks} />
        </>
      )}

      <h4>Solution</h4>
      <div className="table-box" tabIndex={0} role="group" aria-label="The solution, one variable per row">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Variable</th>
              <th scope="col">Value</th>
              <th scope="col">Unit</th>
            </tr>
          </thead>
          <tbody>
            {project.variables.map((v) => (
              <tr key={v.name}>
                <th scope="row"><code>{v.name}</code></th>
                <td>{axesOf(v) > 2 ? `${(v as { shape: number[] }).shape.join(" by ")} values, shown below one table at a time` : show(best.solution[v.name])}</td>
                <td>{("unit" in v && v.unit) || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* a variable of 3 or more axes, read as a tensor of data is: a table of its last two axes at the chosen positions */}
      {project.variables.filter((v) => axesOf(v) > 2).map((v) => (
        <div key={v.name}>
          <h4>Values of <code>{v.name}</code></h4>
          <Slices name={v.name} shape={(v as { shape: number[] }).shape} values={[best.solution[v.name]].flat(Infinity) as number[]} unit={"unit" in v ? v.unit : undefined} id={`solution-${v.name}`} />
        </div>
      ))}
      {other && (
        <>
          <h4>Best Feasible Solution</h4>
          <dl className="facts">
            <dt>Objective ({sense === "min" ? "minimized" : "maximized"})</dt>
            <dd className="value"><Value value={other.objective} unit={unit} /></dd>
            {baseline && (
              <>
                <dt>Difference from the baseline</dt>
                <dd>{difference(other.objective, baseline, sense, true, unit)}</dd>
              </>
            )}
            {project.variables.map((v) => (
              <Fragment key={v.name}>
                <dt><code>{v.name}</code></dt>
                <dd>{axesOf(v) > 2 ? `${(v as { shape: number[] }).shape.join(" by ")} values` : show(other.solution[v.name])}{"unit" in v && v.unit ? ` ${v.unit}` : ""}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      )}
      <div className="figures">
        <Drawing project={project} solution={best.solution} curve={stored.curve} />
        <HistoryChart result={result} unit={unit} />
      </div>
      <DetailsView project={project} outcome={stored.details} />
      {result.stages && result.stages.length > 0 && (
        <>
          <h4>Stages of This Run</h4>
          <div className="table-box" tabIndex={0} role="group" aria-label="The stages of the sequence, in the order they ran">
            <table className="table">
              <thead><tr><th scope="col">Stage</th><th scope="col">Algorithm</th><th scope="col" className="num">First evaluation</th><th scope="col" className="num">Last evaluation</th><th scope="col">Ended at</th></tr></thead>
              <tbody>
                {result.stages.map((s) => (
                  <tr key={s.stage}>
                    <th scope="row">Stage {s.stage}</th>
                    <td>{solverName(s.method)}</td>
                    <td className="num">{count(s.startNfe + 1)}</td>
                    <td className="num">{s.endNfe === undefined ? "" : count(s.endNfe)}</td>
                    <td>{s.stopReason === "max_nfe" && s.stage === result.stages!.length - 1 ? "the end of the budget" : s.stopReason ? (STAGE_ENDS[s.stopReason] ?? s.stopReason) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="inset row">
        <p>{rerunWords(result)}</p>
        {onRerun && <button type="button" className="btn btn-secondary" onClick={onRerun}>Run again with a new seed</button>}
      </div>
      <RunSettings stored={stored} previous={previous} />
      {children}
    </section>
  );
}
