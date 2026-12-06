// The "New Problem" gallery of the start page: one card for each type of the problem library, with
// a small picture, its icon, its name and one sentence. A card asks for the sizes and a seed in a
// dialog, and then opens the generated project.

import { type ReactNode, useRef, useState } from "react";
import type { Project } from "../../engine/project.ts";
import { defaultSizes } from "../../engine/generators.ts";
import { generatedProject, PROBLEM_TYPES, type ProblemType } from "./problems.ts";
import { Alert } from "./ui/controls.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { Field, Num } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";

// A small picture of each type, in the colors of a figure, on a grid of 48
const LINE = { strokeWidth: 2, fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const S1 = { ...LINE, className: "fig-stroke-series-1" }, S2 = { ...LINE, className: "fig-stroke-series-2" }, MUTED = { ...LINE, className: "fig-stroke-muted" };
const dots = (points: number[][], className = "fig-fill-ink") => points.map(([x, y], k) => <circle key={k} className={className} cx={x} cy={y} r="2.5" />);
const PICTURES: Record<string, ReactNode> = {
  tsp: <><path {...S1} d="M8 12L22 6L40 14L36 34L20 42L6 30Z" />{dots([[8, 12], [22, 6], [40, 14], [36, 34], [20, 42], [6, 30]])}</>,
  vrp: <><path {...S1} d="M24 24L10 8L4 22Z" /><path {...S2} d="M24 24L40 10L44 30L30 42Z" />{dots([[10, 8], [4, 22], [40, 10], [44, 30], [30, 42]])}<rect className="fig-fill-ink" x="20" y="20" width="8" height="8" /></>,
  knapsack: <><path {...MUTED} d="M6 40h36" /><rect className="fig-fill-series-1" x="8" y="22" width="10" height="18" /><rect {...MUTED} x="20" y="28" width="8" height="12" /><rect className="fig-fill-series-1" x="30" y="14" width="10" height="26" /></>,
  assignment: <><path {...S1} d="M10 10L38 24M10 24L38 38M10 38L38 10" />{dots([[10, 10], [10, 24], [10, 38]])}{dots([[38, 10], [38, 24], [38, 38]], "fig-fill-series-2")}</>,
  coloring: <><path {...MUTED} d="M10 12L36 8L40 34L14 38ZM10 12L40 34" />{dots([[10, 12], [40, 34]], "fig-fill-series-1")}{dots([[36, 8]], "fig-fill-series-2")}{dots([[14, 38]], "fig-fill-series-3")}</>,
  curve_fit: <><path {...MUTED} d="M6 6v36h36" /><path {...S1} d="M8 10C14 26 22 32 42 34" />{dots([[10, 12], [14, 22], [20, 28], [28, 31], [38, 34]])}</>,
  bin_packing: <><path {...MUTED} d="M4 14v28h12V14M18 14v28h12V14M32 14v28h12V14" /><rect className="fig-fill-series-1" x="6" y="28" width="8" height="12" /><rect className="fig-fill-series-2" x="6" y="18" width="8" height="8" /><rect className="fig-fill-series-1" x="20" y="22" width="8" height="18" /><rect className="fig-fill-series-2" x="34" y="34" width="8" height="6" /></>,
  facility_location: <><path {...S1} d="M14 16L6 8M14 16L4 26M14 16L22 6M34 32L44 26M34 32L42 42M34 32L24 40" />{dots([[6, 8], [4, 26], [22, 6], [44, 26], [42, 42], [24, 40]])}<rect className="fig-fill-series-1" x="10" y="12" width="8" height="8" /><rect className="fig-fill-series-1" x="30" y="28" width="8" height="8" /></>,
  portfolio: <><path {...MUTED} d="M6 6v36h36" /><path {...S1} d="M14 40C14 24 22 14 42 10" />{dots([[22, 34], [28, 28], [32, 36], [36, 22]], "fig-fill-muted")}</>,
  job_shop: <><path {...MUTED} d="M6 6v36" /><rect className="fig-fill-series-1" x="8" y="10" width="14" height="6" /><rect className="fig-fill-series-2" x="24" y="10" width="10" height="6" /><rect className="fig-fill-series-2" x="8" y="21" width="10" height="6" /><rect className="fig-fill-series-1" x="22" y="21" width="16" height="6" /><rect className="fig-fill-series-3" x="12" y="32" width="12" height="6" /><rect className="fig-fill-series-1" x="26" y="32" width="14" height="6" /></>,
};

/** Asks for the sizes and the seed of one type, and gives its project. A refused size is said at its field and the dialog stays open. */
function GenerateDialog({ type, onDone }: { type: ProblemType; onDone: (project?: Project) => void }) {
  const { generator } = type;
  const [size, setSize] = useState<Record<string, unknown>>(defaultSizes(generator));
  const [seed, setSeed] = useState<unknown>(1);
  const [refusal, setRefusal] = useState("");
  const made = useRef<Project>(undefined);
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  const sizeIssue = (f: (typeof generator.sizes)[number]) => (whole(size[f.key], f.min, f.max) ? [] : [{ where: f.key, message: `Use a whole number from ${f.min.toLocaleString("en-US")} to ${f.max.toLocaleString("en-US")}.` }]);
  const seedIssue = whole(seed, 0, 4294967295) ? [] : [{ where: "seed", message: "Use a whole number from 0 to 4,294,967,295." }];
  return (
    <Dialog heading={`New ${generator.name} Problem`} onClose={() => onDone(made.current)}>
      <form
        method="dialog" className="generate"
        onSubmit={(event) => {
          setRefusal("");
          if (seedIssue.length || generator.sizes.some((f) => sizeIssue(f).length)) return event.preventDefault();
          try {
            made.current = generatedProject(generator, size as Record<string, number>, seed as number);
          } catch (error) {
            event.preventDefault();
            setRefusal((error as Error).message);
          }
        }}
      >
        <p>{type.line} The same sizes and seed always give the same instance.</p>
        {generator.sizes.map((f) => (
          <Field key={f.key} label={f.label} issues={sizeIssue(f)}>
            {(tie) => <Num {...tie} value={size[f.key]} onChange={(value) => setSize({ ...size, [f.key]: value })} />}
          </Field>
        ))}
        <Field label="Seed" issues={seedIssue}>
          {(tie) => <Num {...tie} value={seed} onChange={setSeed} />}
        </Field>
        {refusal && <Alert kind="danger" role="alert">{refusal}</Alert>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-quiet" onClick={(event) => event.currentTarget.closest("dialog")?.close()}>Cancel</button>
          <button className="btn btn-primary">Create Project</button>
        </div>
      </form>
    </Dialog>
  );
}

export function ProblemLibrary({ onOpen }: { onOpen: (project: Project) => void }) {
  const [asking, setAsking] = useState<ProblemType>();
  return (
    <section className="gallery problem-types" aria-labelledby="problems-heading">
      <h2 id="problems-heading" tabIndex={-1}>New Problem</h2>
      <p>Ten classic problem types. A card asks for a size and a seed, and builds a random instance as a new project, ready to run.</p>
      {/* the grid of the example cards, which mends a short last row */}
      <ul className="cards examples">
        {PROBLEM_TYPES.map((p) => (
          <li key={p.generator.id} className="card">
            <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">{PICTURES[p.generator.id]}</svg>
            {/* the name starts with the visible title and differs from the example of the same type, which has a card of its own */}
            <button type="button" className="card-link" aria-label={`${p.generator.name}, New Problem`} aria-describedby={`problem-${p.generator.id}-text`} onClick={() => setAsking(p)}>
              <Icon name={p.icon} />
              <span className="card-title">{p.generator.name}</span>
              <Icon name="chevron-right" />
            </button>
            <span className="card-text hint" id={`problem-${p.generator.id}-text`}>{p.line}</span>
          </li>
        ))}
      </ul>
      {asking && <GenerateDialog type={asking} onDone={(project) => (setAsking(undefined), project && onOpen(project))} />}
    </section>
  );
}
