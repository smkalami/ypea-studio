// The panels that define the problem: overview, data, variables, objective, constraints,
// functions and the drawing. Each one edits its part of the project and shows the problems
// of that part next to the field they belong to.

import { useRef, useState, type ReactNode } from "react";
import { cecBoundsWarning, type Constraint, type DataTable, MAX_AXES, MAX_DATA_VALUES, type Objective, objectiveName, objectivesOf, type Project, type View } from "../../engine/project.ts";
import { MAX_CODES, type VariableSpec } from "../../engine/variables.ts";
import { cecName, cecTitle } from "../../engine/cec.ts";
import { CEC_SUITES, cecDefinition } from "./benchmarks.ts";
import type { Texts } from "./Candidate.tsx";
import { tableFromCsv, tableToCsv, tensorFromCsv } from "./csv.ts";
import { saveFile } from "./share.ts";
import { readShape, reshaped, type Tensor } from "./tensor.ts";
import { Slices } from "./Slices.tsx";
import { DataGrid } from "./DataGrid.tsx";
import { ruleWords } from "../../export/report.ts";
import { type Positions, positionsProblem } from "../../engine/distance.ts";
import { count, gridSize, plainlyZero, plural, resizedReference, show, toleranceChoice } from "./draft.ts";
import { columnsOf, CONSTRAINT_PRESETS, EXAMPLE_FUNCTION, helpersNote, OBJECTIVE_PRESETS, optionsFor, type Preset, presetConstraint, withHelpers } from "./presets.ts";
import { blocks, CALL, defNames, helpersOf, isName, joinFunctions, type NameKind, renamedTexts, renameUses, usesOf, writtenOn } from "./names.ts";
import type { Issue } from "./protocol.ts";
import type { CodeMode, Names } from "./editor/editor.ts";
import { Code, Sample } from "./ui/Code.tsx";
import type { Snippet } from "./snippets.ts";
import { LanguageGuide } from "./LanguageGuide.tsx";
import { Alert, Disclosure, IconButton, Select, Ways } from "./ui/controls.tsx";
import { ConfirmDialog, PickerDialog } from "./ui/Dialog.tsx";
import { CheckField, Field, FileButton, issuesAt, Num, parseNumber, Pick, Problems } from "./ui/fields.tsx";
import { Icon, type IconName } from "./ui/Icon.tsx";
import { useCommands } from "./ui/commands.ts";
import { Grip, moved, useReorder } from "./ui/Reorder.tsx";
import { messageOf } from "./util.ts";

export interface PanelProps {
  project: Project;
  /** Stores a changed project. `note` says what was removed or replaced, and is then shown with Undo. */
  set: (project: Project, note?: string, now?: boolean) => void;
  /** The candidate that is being typed, by the name of each variable. It counts as a use of a variable. */
  texts: Texts;
  setTexts: (texts: Texts) => void;
  /** Every problem of the project. */
  issues: Issue[];
  /** Shows another entry of the sidebar. */
  go: (key: string) => void;
  /** On the page of one item of a list (a variable, a table, a constraint): its place. Without it the page is the list of the group. */
  index?: number;
}

/** One row of a list page. The whole row opens its item, and the button of its first cell is the way in by keyboard. */
export interface Row {
  key: string;
  name: ReactNode;
  /** The words of the button, for a screen reader: "Open <name>". */
  label: string;
  cells: ReactNode[];
  open: () => void;
  /** Buttons at the end of the row, which act without opening it. */
  actions?: ReactNode;
}

/**
 * A table whose rows open their items (owner feedback F33). With `onMove` each row also has a grip
 * to drag it and Move up and Move down buttons, which are the keyboard path (F26). The focus follows a moved row.
 */
/** `numbers` names the columns of `head` that hold numbers: they and their headings are aligned at the end. */
export function Rows({ label, head, numbers = [], rows, onMove }: { label: string; head: string[]; numbers?: string[]; rows: Row[]; onMove?: (from: number, to: number) => void }) {
  const reorder = useReorder((from, to) => onMove?.(from, to));
  const step = (from: number, to: number, way: "up" | "down") => {
    onMove!(from, to);
    setTimeout(() => {
      const row = document.querySelectorAll(".panel table.rows tbody tr")[to];
      (row?.querySelector<HTMLElement>(`[data-move="${way}"]:enabled`) ?? row?.querySelector<HTMLElement>("[data-move]:enabled"))?.focus();
    });
  };
  const moves = onMove && rows.length > 1;
  const actions = moves || rows.some((row) => row.actions);
  return (
    <div className="table-box" role="group" aria-label={label}>
      <table className="table rows">
        <thead>
          <tr>
            {moves && <th scope="col" className="tight"><span className="visually-hidden">Order</span></th>}
            {head.map((h, n) => <th key={n} scope="col" className={numbers.includes(h) ? "num" : undefined}>{h}</th>)}
            {actions && <th scope="col"><span className="visually-hidden">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key} className="row-link" {...(moves ? reorder.item(i) : {})} onClick={(event) => !(event.target as Element).closest("button, a, input, .grip") && row.open()}>
              {moves && <td className="tight"><Grip {...reorder.grip(i)} /></td>}
              <th scope="row"><button type="button" className="btn btn-plain" aria-label={row.label} onClick={row.open}>{row.name}</button></th>
              {row.cells.map((cell, n) => <td key={n} className={numbers.includes(head[n + 1]) ? "num" : undefined}>{cell}</td>)}
              {actions && (
                <td className="row-actions">
                  {moves && (["up", "down"] as const).map((way) => {
                    const to = way === "up" ? i - 1 : i + 1;
                    return (
                      <button
                        key={way} type="button" className="btn btn-quiet btn-icon btn-compact" aria-label={`Move ${row.label.replace(/^Open /, "")} ${way}`} data-tip={`Move ${way}`}
                        data-move={way} disabled={to < 0 || to >= rows.length} onClick={() => step(i, to, way)}
                      >
                        <Icon name={`arrow-${way}`} />
                      </button>
                    );
                  })}
                  {row.actions}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const replaceAt = <T,>(items: T[], index: number, item: T) => items.map((old, i) => (i === index ? item : old));
const removeAt = <T,>(items: T[], index: number) => items.filter((_, i) => i !== index);
/** An optional text of the project: an empty field removes it. */
const optional = (text: string) => (text === "" ? undefined : text);

function Text(props: { label: string; value: string | undefined; onChange: (value: string) => void; issues?: Issue[]; hint?: ReactNode; code?: boolean; className?: string; onFocus?: () => void; required?: boolean; optional?: boolean }) {
  return (
    <Field label={props.label} required={props.required} optional={props.optional} issues={props.issues} hint={props.hint} className={props.className}>
      {(tie) => (
        <input {...tie} type="text" autoComplete="off" spellCheck={!props.code} className={props.code ? "input code" : "input"} value={props.value ?? ""} onChange={(event) => props.onChange(event.target.value)} onFocus={props.onFocus} />
      )}
    </Field>
  );
}

/** The names that the code of a project may use, for completion: its variables, the columns and matrices of its data, and its functions. */
export const namesOf = (project: Project): Names => ({
  variables: (project.variables ?? []).map((v) => v.name),
  data: (project.data ?? []).flatMap((t) => (t.kind === "columns" ? (t.columns ?? []).map((c) => c.name) : [t.name])),
  functions: defNames(project.functions),
});

/** A field for code of the project, in the code editor. */
function CodeText(props: { label: string; value: string | undefined; onChange: (value: string) => void; project: Project; mode: CodeMode; rows?: number; issues?: Issue[]; hint?: ReactNode; className?: string; onFocus?: () => void; onSnippet?: (value: string, snippet: Snippet) => void; snippetFunction?: boolean }) {
  return (
    <Field label={props.label} issues={props.issues} hint={props.hint} className={props.className}>
      {(tie) => <Code tie={tie} value={props.value ?? ""} onChange={props.onChange} mode={props.mode} rows={props.rows} names={namesOf(props.project)} issues={props.issues} onFocus={props.onFocus} onSnippet={props.onSnippet} snippetFunction={props.snippetFunction} />}
    </Field>
  );
}

/** The functions with a snippet's function added before `at` (at the end when not given), unless a function of its name is there already. */
function withSnippet(functions: string, snippet: Snippet, at = functions.length): string {
  if (defNames(functions).includes(snippet.id)) return functions;
  const before = functions.slice(0, at).trimEnd(), after = functions.slice(at);
  return `${before ? `${before}\n\n` : ""}${snippet.code}${after.trim() ? `\n${after}` : ""}`;
}

const WAYS = [{ value: "expression", label: "Expression" }, { value: "code", label: "Python code" }];

/**
 * A value of the problem that is written as one expression or, when that is not enough, as a
 * Python function, with a switch between the two. The project file is the same for both: the
 * function is one of the project's functions, and the expression is then the call of it. So a
 * value is shown as code when it is the call of a function whose name starts with `base`.
 */
function useWritten(o: {
  what: string; base: string; label: string; source: string; project: Project; issues: Issue[]; rows?: number; hint?: ReactNode; className?: string;
  /** One change for the expression and the functions: two would each start from the same project. */
  write: (source: string, functions?: string, now?: boolean) => void;
}) {
  const [shown, setShown] = useState<string>();
  /** Where the function is in the functions while its code is shown, so that typing which changes or clears its first line keeps the code on screen. */
  const span = useRef<{ start: number; length: number }>(undefined);
  const functions = o.project.functions ?? "";
  const call = o.source.match(CALL);
  const found = call ? blocks(functions).find((b) => b.name === call[1]) : undefined;
  const kept = !found && shown === "code" && span.current && span.current.start + span.current.length <= functions.length
    ? { name: "", start: span.current.start, text: functions.slice(span.current.start, span.current.start + span.current.length) } : undefined;
  const block = found ?? kept;
  span.current = block && { start: block.start, length: block.text.length };
  const way = block && (shown ?? (block.name.startsWith(o.base) ? "code" : "expression")) === "code" ? "code" : "expression";
  const pick = (next: string) => {
    if (next === way) return;
    if (next === "code") {
      // a function that is there already is shown as it is
      if (block) return setShown("code");
      let name = o.base;
      for (let n = 2; defNames(functions).includes(name); n++) name = `${o.base}_${n}`;
      // a variable of 3 or more axes is never an argument (spec/language.md, section 4): the code passes its parts instead
      const params = o.project.variables.filter((v) => !("shape" in v && Array.isArray(v.shape) && v.shape.length > 2)).map((v) => v.name).filter(isName).join(", ");
      const value = o.source.trim() === "" ? "0" : o.source.includes("\n") ? `(${o.source.trim()})` : o.source.trim();
      // checked at once, so that a problem of the expression does not stay under the code
      o.write(`${name}(${params})`, `${functions.trimEnd() ? `${functions.trimEnd()}\n\n` : ""}def ${name}(${params}):\n    return ${value}\n`, true);
      return setShown("code");
    }
    // the function is no longer there under its name: the expression starts empty rather than as a call of a function that is not known
    if (!found) {
      o.write("", undefined, true);
      return setShown("expression");
    }
    // Back to an expression: a function that only returns one takes its place again. Any other stays, and the expression is its call.
    const body = block!.text.trim().split("\n").slice(1).filter((line) => line.trim() !== "");
    const head = block!.text.match(/^def[^(]*\(([^)]*)\)/);
    const only = body.length === 1 ? body[0].match(/^\s+return\s+(.+)$/) : null;
    if (only && head && head[1].replace(/\s/g, "") === call![2].replace(/\s/g, "")) {
      o.write(only[1], functions.slice(0, block!.start) + functions.slice(block!.start + block!.text.length), true);
    }
    setShown("expression");
  };
  const choice = <Ways legend={`How ${o.what} is written`} value={way} options={WAYS} onChange={pick} />;
  const field = way === "code" ? (
    <CodeText
      label={`Python code of ${o.what}`} mode="program" rows={8} project={o.project} className="wide"
      value={block!.text.trimEnd()} issues={o.issues}
      hint={<>A function that returns one number. It gets the variables as its arguments, and it can use the data, the earlier functions, and sum, min, max, abs, len, range and ops. It is one of the functions of the project.</>}
      onChange={(text) => {
        const rest = functions.slice(block!.start + block!.text.length), piece = text.trimEnd() + (rest ? "\n\n" : "\n");
        span.current = { start: block!.start, length: piece.length };
        o.write(o.source, functions.slice(0, block!.start) + piece + rest);
      }}
      // the call went in at the cursor, and the snippet's function goes before this one, so that this one can call it
      onSnippet={(text, snippet) => {
        const rest = functions.slice(block!.start + block!.text.length), piece = text.trimEnd() + (rest ? "\n\n" : "\n");
        const prefix = functions.slice(0, block!.start);
        const head = defNames(functions).includes(snippet.id) ? prefix : `${withSnippet(prefix, snippet)}\n`;
        span.current = { start: head.length, length: piece.length };
        o.write(o.source, head + piece + rest);
      }}
    />
  ) : (
    <CodeText
      label={o.label} mode={o.rows ? "lines" : "line"} rows={o.rows} project={o.project} value={o.source} issues={o.issues} className={o.className} hint={o.hint}
      onChange={(source) => o.write(source)} onSnippet={(source, snippet) => o.write(source, withSnippet(functions, snippet))}
    />
  );
  return { way, choice, field };
}

/** After a removal on a page the button that had the focus is gone, so the heading of the page gets it. */
const refocus = () => setTimeout(() => document.querySelector<HTMLElement>("#panel-heading")?.focus());

/**
 * Removing something that has a name. When nothing uses the name it goes at once. When
 * something does, a dialog names each place first, and nothing in those places is changed:
 * after the removal they show their problem, which is the honest state.
 */
function useRemoval(project: Project, texts: Texts) {
  const [asking, setAsking] = useState<{ what: string; found: { name: string; place: string }[]; apply: () => void }>();
  const remove = (what: string, names: [string, NameKind][], apply: () => void) => {
    const found = names.flatMap(([name, kind]) => usesOf(project, name, kind, texts).map((use) => ({ name, place: use.place })));
    if (found.length === 0) apply();
    else setAsking({ what, found, apply });
  };
  const dialog = asking && (
    <ConfirmDialog
      heading={`Remove ${asking.what}?`} action="Remove anyway"
      body="Other parts of the project use it. Nothing in them is changed, so each will show a problem until you change it. Undo brings it back."
      onDone={(confirmed) => {
        setAsking(undefined);
        if (confirmed) asking.apply();
      }}
    >
      <ul className="uses">
        {asking.found.map((use, n) => <li key={n}>{use.place} uses <code>{use.name}</code>.</li>)}
      </ul>
    </ConfirmDialog>
  );
  return [remove, dialog] as const;
}

/**
 * A new name for something that expressions use. The old name is the one the field had when
 * it took the focus, not the one before the last key. While other parts still use the old
 * name, a line under the field offers to carry the new name there.
 */
function useRenames({ project, set, texts, setTexts }: PanelProps, claimed: string[]) {
  const [was, setWas] = useState<Record<string, string>>({});
  const pending = (key: string, now: string, kind: NameKind) =>
    was[key] !== undefined && was[key] !== now && !claimed.includes(was[key]) ? usesOf(project, was[key], kind, texts).length : 0;
  return {
    was,
    /** Every field starts again from the name it has now. */
    reset: (fields: [key: string, now: string][]) => setWas(Object.fromEntries(fields)),
    /** Fields take the focus: the name of each is its old name from here on, unless its offer is still open. */
    focus(fields: [key: string, now: string][], kind: NameKind) {
      const next = { ...was };
      for (const [key, now] of fields) if (pending(key, now, kind) === 0) next[key] = now;
      setWas(next);
    },
    /** Names moved to other places, after a removal: nothing is on offer any more. */
    forget: () => setWas({}),
    /** The line under the field, when there is something to offer. */
    offer(key: string, now: string, kind: NameKind): ReactNode {
      const places = pending(key, now, kind), old = was[key];
      // a name that cannot be used, or that something else has, is not carried anywhere
      if (places === 0 || !isName(now) || claimed.filter((name) => name === now).length !== 1) return undefined;
      return (
        <>
          {places === 1 ? "1 place still uses" : `${places} places still use`} the old name <code>{old}</code>.{" "}
          <button
            type="button" className="btn btn-quiet btn-compact"
            onClick={(event) => {
              const field = event.currentTarget.closest(".field")?.querySelector<HTMLElement>("input, textarea, .cm-content");
              // stored while the button has the focus, so that the carried name is a step of its own and not part of the typing
              set(renameUses(project, old, now, kind));
              if (kind === "variable") setTexts(renamedTexts(texts, old, now));
              setWas({ ...was, [key]: now });
              // the button goes away with the offer, so the field gets the focus
              field?.focus();
            }}
          >
            Rename there too
          </button>
        </>
      );
    },
  };
}

/** The kind of a constraint, for the heading of its page. */
const OP_HEADING: Record<string, string> = { "<=": "at most", ">=": "at least", "==": "equal to" };

/** One table, variable or constraint on its own page: a bordered group with its Remove button on the first line. The list page orders the items. */
function Item({ heading, removeLabel, onRemove, compact, children }: { heading: string; removeLabel: string; onRemove: () => void; compact?: boolean; children: ReactNode }) {
  // A compact item is one row of fields that ends with its Remove button, without a line for its title.
  if (compact) {
    return (
      <fieldset className="item compact">
        <legend className="visually-hidden">{heading}</legend>
        {children}
        <span className="item-remove"><IconButton icon="trash" label={removeLabel} tip="Remove" onClick={onRemove} /></span>
      </fieldset>
    );
  }
  return (
    <fieldset className="item">
      <legend className="visually-hidden">{heading}</legend>
      <div className="item-head">
        <span className="item-title" aria-hidden="true">{heading}</span>
        <button type="button" className="btn btn-quiet btn-compact" data-remove aria-label={removeLabel} onClick={onRemove}><Icon name="trash" />Remove</button>
      </div>
      {children}
    </fieldset>
  );
}

/** The heading of a page of the tree: its icon and its name. Every page has one, and the workspace gives it the focus when it opens a page from a button that goes away. */
function Heading({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <h3 id="panel-heading" tabIndex={-1}><Icon name={icon} />{children}</h3>;
}


export function OverviewPanel({ project, set, issues }: PanelProps) {
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="file-text">Overview</Heading>
      <Problems issues={issues.filter((i) => i.where === "overview")} />
      <Text label="Project name" value={project.name} onChange={(name) => set({ ...project, name })} className="wide" />
      <Field label="Description" className="wide">
        {(tie) => <textarea {...tie} className="textarea" rows={2} value={project.description ?? ""} onChange={(event) => set({ ...project, description: optional(event.target.value) })} />}
      </Field>
    </section>
  );
}

// Data

export function DataPanel(props: PanelProps) {
  const { project, set, issues, texts, go, index } = props;
  const [failure, setFailure] = useState("");
  const tables = project.data ?? [];
  const [remove, removal] = useRemoval(project, texts);
  const renames = useRenames(props, tables.flatMap((t) => [t.name, ...(t.kind === "columns" ? t.columns.map((c) => c.name) : [])]));
  /** The names that the project has: of its variables, functions, tables and columns, without those of table `skip`. */
  const taken = (skip?: number) => new Set([...project.variables.map((v) => v.name), ...defNames(project.functions), ...tables.flatMap((t, i) => (i === skip ? [] : [t.name, ...(t.kind === "columns" ? t.columns.map((c) => c.name) : [])]))]);
  /**
   * The names of a table read from a file, each changed to one the project does not have yet (customers_2), so that an import never
   * leaves a name used twice (S5.1). The words say what was renamed.
   */
  const freed = (read: DataTable, used: Set<string>): [DataTable, string] => {
    const renamed: string[] = [];
    const free = (name: string) => {
      let next = name;
      for (let k = 2; used.has(next); k++) next = `${name}_${k}`;
      used.add(next);
      if (next !== name) renamed.push(`${name} as ${next}`);
      return next;
    };
    const table = read.kind === "columns" ? { ...read, name: free(read.name), columns: read.columns.map((c) => ({ ...c, name: free(c.name) })) } : { ...read, name: free(read.name) };
    return [table, renamed.length ? ` The project already had these names, so it took ${renamed.join(", ")}.` : ""];
  };
  const add = async (file: File, read: (text: string, name: string) => DataTable) => {
    setFailure("");
    try {
      const [table, words] = freed(read(await file.text(), file.name), taken());
      set({ ...project, data: [...tables, table] }, `${file.name} was imported as ${table.name}.${words}`);
      go(`data.${tables.length}`);
    } catch (error) {
      setFailure(`${file.name} was not imported. ${messageOf(error)}`);
    }
  };
  /** New values for table `t` from a file, under its own name: a table keeps the unit of a column that has the same name, a matrix keeps its unit. */
  const replace = async (t: number, file: File) => {
    const table = tables[t], room = MAX_DATA_VALUES - total + values(table);
    try {
      const text = await file.text();
      let next: DataTable;
      if (table.kind === "tensor") {
        // the file gives the shape too: the tensor keeps its name and its unit
        const read = tensorFromCsv(text, file.name, room) as Tensor;
        next = { ...table, shape: read.shape, values: read.values };
      } else if (table.kind === "vector") {
        const read = tableFromCsv(text, file.name, !/^\s*[-+.\d]/.test(text));
        if ((read.kind === "matrix" ? read.values[0]?.length : read.kind === "columns" ? read.columns.length : 0) !== 1) throw new Error("A vector takes a file of one column.");
        next = { ...table, values: read.kind === "matrix" ? read.values.map((row) => row[0]) : read.kind === "columns" ? read.columns[0].values : [] };
      } else if (table.kind === "columns") {
        const read = tableFromCsv(text, file.name, true) as DataTable & { kind: "columns" };
        const units = new Map(table.columns.map((c) => [c.name, c.unit]));
        const [named] = freed({ ...read, name: table.name }, new Set([...taken(t)].filter((name) => name !== table.name)));
        next = { ...table, columns: (named as typeof read).columns.map((c) => ({ ...c, ...(units.get(c.name) ? { unit: units.get(c.name) } : {}) })) };
      } else {
        const read = tableFromCsv(text, file.name, false) as DataTable & { kind: "matrix" };
        next = { ...table, values: read.values } as DataTable;
      }
      if (values(next) > room) throw new Error(`It has ${count(values(next))} values, more than the ${count(room)} that the data still has room for.`);
      change(t, next, `The values of ${table.name} were replaced from ${file.name}.`);
      setFailure("");
    } catch (error) {
      setFailure(`${file.name} was not imported. ${messageOf(error)}`);
    }
  };
  const change = (index: number, table: DataTable, note?: string) => set({ ...project, data: replaceAt(tables, index, table) }, note);
  /** Makes new names from `base`, none of which the project has yet: base_0, base_1 and so on. */
  const namer = (base: string) => {
    const used = taken();
    return () => {
      let k = 0;
      while (used.has(`${base}_${k}`)) k++;
      used.add(`${base}_${k}`);
      return `${base}_${k}`;
    };
  };
  const values = (table: DataTable) => (table.kind === "matrix" ? table.values.length * (table.values[0]?.length ?? 0)
    : table.kind === "vector" || table.kind === "tensor" ? table.values.length : table.kind === "number" ? 1 : table.columns.length * (table.columns[0]?.values.length ?? 0));
  const total = tables.reduce((sum, table) => sum + values(table), 0);
  /** A new table of one cell, whose page then opens with the focus in its grid. */
  const start = (kind: DataTable["kind"]) => {
    const table: DataTable = kind === "matrix" ? { name: namer("matrix")(), kind, values: [[0]] }
      : kind === "vector" ? { name: namer("vector")(), kind, values: [0] }
      : kind === "number" ? { name: namer("number")(), kind, value: 0 }
      // a small tensor of three axes, whose shape its page then changes
      : kind === "tensor" ? { name: namer("tensor")(), kind, shape: [2, 2, 2], values: new Array(8).fill(0) }
      : { name: namer("table")(), kind, columns: [{ name: namer("column")(), values: [0] }] };
    set({ ...project, data: [...tables, table] });
    go(`data.${tables.length}`);
    // the grid of a new table takes the focus. A number has no grid, so its page heading keeps it.
    if (kind !== "number") setTimeout(() => document.getElementById(`grid-${tables.length}`)?.focus());
  };
  // the words of the grid's own caption, so a table says its size one way everywhere
  const size = (table: DataTable) => (table.kind === "matrix" ? gridSize(table.values.length, table.values[0]?.length ?? 0)
    : table.kind === "vector" ? plural(table.values.length, "value")
    : table.kind === "number" ? show(table.value)
    : table.kind === "tensor" ? `${table.shape.map(count).join(" by ")} values`
    : gridSize(table.columns[0]?.values.length ?? 0, table.columns.length));
  const kindOf = (table: DataTable) => (table.kind === "matrix" ? ((table as { from?: Positions }).from ? "Distance matrix" : "Matrix") : table.kind === "vector" ? "Vector" : table.kind === "number" ? "Number" : table.kind === "tensor" ? "Tensor" : "Columns");
  /** The heading of a table's page: what it is and its size, not its place in the list (S2.2). */
  const sizeOf = (table: DataTable) => (table.kind === "columns" ? `Table with ${plural(table.columns.length, "column")}`
    : table.kind === "matrix" ? `${kindOf(table)} of ${count(table.values.length)} by ${count(table.values[0]?.length ?? 0)}`
    : table.kind === "vector" ? `Vector of ${plural(table.values.length, "value")}`
    : table.kind === "tensor" ? `Tensor of ${plural(table.shape.length, "axis", "axes")}, ${table.shape.map(count).join(" by ")} values` : kindOf(table));

  if (index === undefined) {
    return (
      <section aria-labelledby="panel-heading">
        <Heading icon="table">Data</Heading>
        <p className="lead">Numbers the problem uses. An expression uses a column, a vector or a number by its name, a matrix by the name of its table, and a tensor with one position for each axis, as in <code>cost[i, j, k]</code>.</p>
        <Problems issues={issues.filter((i) => i.where === "data")} />
        {tables.length === 0 ? <p className="empty">No data yet. A problem that needs no data, such as a formula of its variables, works without.</p> : (
          <Rows
            label="The tables, one per row" head={["Name", "Kind", "Size", "Unit"]}
            onMove={(from, to) => (renames.forget(), set({ ...project, data: moved(tables, from, to) }, `The table ${tables[from].name} was moved.`))}
            rows={tables.map((table, t) => ({
              key: String(t), name: <code>{table.name}</code>, label: `Open ${table.name}`, open: () => go(`data.${t}`),
              cells: [
                kindOf(table),
                size(table),
                table.kind === "columns" ? table.columns.map((c) => c.unit).filter(Boolean).join(", ") : table.unit ?? "",
              ],
            }))}
          />
        )}
        <div className="row actions">
          <button type="button" className="btn btn-secondary" onClick={() => start("columns")}><Icon name="plus" />New Table</button>
          <button type="button" className="btn btn-secondary" onClick={() => start("matrix")}><Icon name="plus" />New Matrix</button>
          <button type="button" className="btn btn-secondary" onClick={() => start("vector")}><Icon name="plus" />Add Vector</button>
          <button type="button" className="btn btn-secondary" onClick={() => start("number")}><Icon name="plus" />Add Number</button>
          <button type="button" className="btn btn-secondary" onClick={() => start("tensor")}><Icon name="plus" />Add Tensor</button>
        </div>
        <div className="row">
          <FileButton id="csv-table" accept=".csv,text/csv,text/plain" label="Import a table" hint="A CSV file of numbers. Its first row holds the names of the columns." onFile={(file) => add(file, (text, name) => tableFromCsv(text, name, true))} />
          <FileButton id="csv-matrix" accept=".csv,text/csv,text/plain" label="Import a matrix" hint="A CSV file of numbers only, without a header row." onFile={(file) => add(file, (text, name) => tableFromCsv(text, name, false))} />
          <FileButton
            id="csv-tensor" accept=".csv,text/csv,text/plain" label="Import a tensor" hint={TENSOR_CSV}
            onFile={(file) => add(file, (text, name) => tensorFromCsv(text, name, MAX_DATA_VALUES - total))}
          />
        </div>
        {failure && <Alert kind="danger" role="alert">{failure}</Alert>}
      </section>
    );
  }

  const t = index, table = tables[t];
  const own = issues.filter((i) => i.where === `data.${t}`);
  const from = table.kind === "matrix" ? (table as { from?: Positions }).from : undefined;
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="table">{table.kind === "vector" ? "Vector" : table.kind === "number" ? "Number" : table.kind === "tensor" ? "Tensor" : "Table"} <code>{table.name}</code></Heading>
      {removal}
      <Item
        heading={sizeOf(table)} removeLabel={`Remove table ${table.name}`}
        onRemove={() => remove(`the table ${table.name}`, [table.name, ...(table.kind === "columns" ? table.columns.map((c) => c.name) : [])].map((name) => [name, "data"]), () => {
          set({ ...project, data: removeAt(tables, t) }, `The table ${table.name} was removed.`);
          renames.forget();
          go("data");
        })}
      >
        <div className="row">
          <Text
            required label={table.kind === "vector" ? "Vector name" : table.kind === "number" ? "Number name" : table.kind === "tensor" ? "Tensor name" : "Table name"} code value={table.name} issues={own} hint={renames.offer(`data.${t}`, table.name, "data")}
            onFocus={() => renames.focus([[`data.${t}`, table.name]], "data")} onChange={(name) => change(t, { ...table, name })}
          />
          {table.kind === "number" && (
            <Field label="Value" required issues={own.filter((i) => /"value"/.test(i.message))} className="narrow">
              {(tie) => <Num {...tie} value={table.value} onChange={(value) => change(t, { ...table, value: value as number })} />}
            </Field>
          )}
          {table.kind !== "columns" && <Text label="Unit" optional value={table.unit} className="narrow" onChange={(unit) => change(t, { ...table, unit: optional(unit) })} />}
        </div>
        {table.kind === "columns" && table.columns.map((column, c) => (
          <div className="row" key={c}>
            <Text
              required label={`Name of column ${c}`} code value={column.name} issues={issuesAt(issues, `data.${t}.column.${c}`)}
              hint={renames.offer(`data.${t}.column.${c}`, column.name, "data")} onFocus={() => renames.focus([[`data.${t}.column.${c}`, column.name]], "data")}
              onChange={(name) => change(t, { ...table, columns: replaceAt(table.columns, c, { ...column, name }) })}
            />
            <Text
              label={`Unit of column ${c}`} value={column.unit} className="narrow"
              onChange={(unit) => change(t, { ...table, columns: replaceAt(table.columns, c, { ...column, unit: optional(unit) }) })}
            />
            {/* shown also when it cannot be used, with the reason: a table needs at least one column */}
            <button
              type="button" className="btn btn-quiet btn-compact beside-field" aria-label={`Remove column ${column.name}`}
              aria-disabled={table.columns.length === 1 ? true : undefined}
              data-tip={table.columns.length === 1 ? "A table needs at least one column. Remove the table instead." : undefined}
              onClick={() => table.columns.length > 1 && remove(`the column ${column.name}`, [[column.name, "data"]], () => {
                change(t, { ...table, columns: removeAt(table.columns, c) }, `The column ${column.name} was removed.`);
                renames.forget();
                refocus();
              })}
            >
              <Icon name="trash" />Remove column
            </button>
          </div>
        ))}
        {table.kind === "matrix" && <MatrixSource project={project} table={table} from={from} room={MAX_DATA_VALUES - total + values(table)} change={(next, note) => change(t, next, note)} />}
        {table.kind === "vector" && (
          // a vector is shown as a table of one column under its own name, and only its rows change
          <>
            <DataGrid
              table={{ name: table.name, kind: "columns", columns: [{ name: table.name, unit: table.unit, values: table.values }] }} id={`grid-${t}`} oneColumn
              room={MAX_DATA_VALUES - total + values(table)} fresh={namer("column")} onChange={(next, note) => next.kind === "columns" && change(t, { ...table, values: next.columns[0].values }, note)}
            />
          </>
        )}
        {table.kind === "tensor" && <TensorEditor key={t} table={table} id={`grid-${t}`} room={MAX_DATA_VALUES - total + values(table)} change={(next, note) => change(t, next, note)} />}
        {(table.kind === "columns" || table.kind === "matrix") && !from && <DataGrid table={table} id={`grid-${t}`} room={MAX_DATA_VALUES - total + values(table)} fresh={namer("column")} onChange={(next, note) => change(t, next, note)} />}
        {/* the way to load a changed file again without a second table (S5.1). A matrix computed from positions has no values of its own. */}
        {table.kind !== "number" && !from && (
          <FileButton
            id={`csv-replace-${t}`} accept=".csv,text/csv,text/plain" label="Replace Values from CSV" onFile={(file) => replace(t, file)}
            hint={table.kind === "tensor" ? `${TENSOR_CSV} The tensor keeps its name and unit, and takes the file's shape.`
              : table.kind === "vector" ? "A CSV file of one column of numbers, with or without a name in its first row."
              : table.kind === "columns" ? "A CSV file of numbers whose first row holds the names of the columns. The table keeps its name, and a column keeps its unit when the file has its name."
              : "A CSV file of numbers only, without a header row. The matrix keeps its name and its unit."}
          />
        )}
        {failure && <Alert kind="danger" role="alert">{failure}</Alert>}
      </Item>
    </section>
  );
}

const VALUES = [{ value: "typed", label: "Typed, pasted or imported" }, { value: "positions", label: "Distances between positions" }];

const TENSOR_CSV = "A CSV file with a row for each value: its positions from 0, then the value.";

/**
 * A tensor: its shape, and the table of its last two axes at the positions chosen on the axes before them, edited in
 * the data grid. A new shape is applied only by its button, because a shape typed halfway would drop values. It keeps
 * every value whose positions still fit, as one step that Undo takes back.
 */
const soundTensor = (t: Tensor) => Array.isArray(t.shape) && t.shape.length > 0 && t.shape.every((n) => Number.isInteger(n) && n > 0) &&
  Array.isArray(t.values) && t.values.length === t.shape.reduce((a, b) => a * b, 1);

function TensorEditor({ table, id, room, change }: { table: Tensor; id: string; room: number; change: (next: DataTable, note?: string) => void }) {
  const [typed, setTyped] = useState<string>();
  const [refused, setRefused] = useState("");
  const shape = table.shape.join(", ");
  // a file can hold a shape and values that do not agree: then the values are taken in their order, and the check says what is wrong
  const sound = soundTensor(table);
  const apply = () => {
    try {
      const next = readShape(typed ?? shape, MAX_AXES, room);
      setRefused("");
      setTyped(undefined);
      if (!sound) change({ ...table, shape: next, values: Array.from({ length: next.reduce((a, b) => a * b, 1) }, (_, k) => (Number.isFinite(table.values[k]) ? table.values[k] : 0)) });
      else if (next.join() !== table.shape.join()) change(reshaped(table, next), `The shape of ${table.name} changed from ${table.shape.join(" by ")} to ${next.join(" by ")}.`);
    } catch (error) {
      setRefused(messageOf(error));
    }
  };
  return (
    <>
      <div className="row">
        <Field label="Shape" required hint={`The size of each axis, separated by commas, at most ${MAX_AXES} axes. A new shape keeps every value whose positions still fit, and new values are 0.`} issues={refused ? [{ where: "", message: refused }] : []}>
          {(tie) => (
            <input
              {...tie} type="text" className="input code" autoComplete="off" spellCheck={false} value={typed ?? shape}
              onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), apply())}
            />
          )}
        </Field>
        <button type="button" className="btn btn-secondary beside-field" onClick={apply}>Change Shape</button>
      </div>
      {sound && <Slices name={table.name} shape={table.shape} values={table.values} unit={table.unit} id={id} room={room} onChange={(values, note) => change({ ...table, values }, note)} />}
      <div className="row actions">
        <button type="button" className="btn btn-quiet btn-compact" onClick={() => saveFile(`${table.name}.csv`, tableToCsv(table), "text/csv")}>
          <Icon name="download" />Download as CSV
        </button>
      </div>
    </>
  );
}

/**
 * Where the values of a matrix come from: typed into the grid, or computed as the straight-line
 * distance between every two rows of two columns of positions (owner feedback F27). Computed values
 * are kept in the project file, so a run sees the same numbers as from a typed matrix, but they are
 * not shown: the workspace works them out again whenever the positions change.
 */
function MatrixSource({ project, table, from, room, change }: { project: Project; table: DataTable & { kind: "matrix" }; from?: Positions; room: number; change: (next: DataTable, note?: string) => void }) {
  const columns = columnsOf(project).map((c) => c.name);
  const [refused, setRefused] = useState("");
  const { from: _, ...typed } = table as DataTable & { from?: Positions };
  const problem = from && positionsProblem(project, from);
  const rows = from && !problem ? columnsOf(project).find((c) => c.name === from.x)!.values.length : 0;
  const link = (next: Positions) => {
    const length = columnsOf(project).find((c) => c.name === next.x)?.values.length ?? 0;
    // the values are worked out by the workspace with every change. Too many rows would not fit in the data.
    if (length * length > room) return setRefused(`${count(length)} positions give ${count(length * length)} distances, more than the ${count(room)} values that the data still has room for.`);
    setRefused("");
    change({ ...typed, from: next } as unknown as DataTable, from ? undefined : `The values of ${table.name} are now computed from positions.`);
  };
  return (
    <>
      <Field label="Values" hint={from ? undefined : "A distance matrix can be computed from two columns of positions instead of being typed."}>
        {(tie) => (
          <Select
            {...tie} value={from ? "positions" : "typed"} options={VALUES}
            onChange={(way) => (way === "typed" ? change(typed as DataTable) : link({ x: columns[0] ?? "", y: columns[1] ?? columns[0] ?? "" }))}
          />
        )}
      </Field>
      {refused && <Alert kind="danger" role="alert">{refused}</Alert>}
      {from && (
        <>
          <div className="row">
            <Pick label="Column with the x position" value={from.x} options={columns} onChange={(x) => link({ ...from, x })} />
            <Pick label="Column with the y position" value={from.y} options={columns} onChange={(y) => link({ ...from, y })} />
          </div>
          {problem
            ? <Problems issues={[{ where: "", message: `${problem} The matrix keeps the values it had.` }]} />
            : <p className="hint">{count(rows)} by {count(rows)} values: the straight-line distance between every two rows, <code>sqrt(dx * dx + dy * dy)</code>, worked out again whenever the positions change. Row i and column j stand for row i and row j of the positions.</p>}
        </>
      )}
    </>
  );
}

// Variables

type VariableType = VariableSpec["type"];
/** The 11 types of variable, each by what it holds. */
export const TYPE_LABELS: Record<VariableType, string> = {
  real: "Decimal numbers within limits",
  integer: "Whole numbers within limits",
  binary: "Yes or no values (0 or 1)",
  permutation: "An ordering of n items",
  selection: "k items picked out of n, in order",
  binary_selection: "Exactly k of n switched on (0 or 1)",
  partition: "Ordered groups (n items in k groups)",
  binary_partition: "Groups without order (n items in k groups), as a table of 0 and 1",
  fixed_sum: "Shares of a fixed total",
  fixed_row_sum: "A table in which every row adds up to a fixed total",
  fixed_column_sum: "A table in which every column adds up to a fixed total",
};
/** What a person decides with each type, with an example, as the description under its name. The last entry is the class of ypea. */
const TYPE_CHOICES: [VariableType, string, string, string][] = [
  ["real", "A number in a range", "A temperature between 20 and 90.", "Real"],
  ["integer", "A whole number", "How many machines to buy, from 0 to 10.", "Integer"],
  ["binary", "Yes or no for each item", "Whether each item goes in the knapsack.", "Binary"],
  ["permutation", "An order of items", "The order in which cities are visited.", "Permutation"],
  ["selection", "Which items to pick, as a list", "The 2 sites to open, out of 8.", "Selection"],
  ["binary_selection", "Which items to pick, as yes or no", "Exactly 3 of 8 projects, with 1 for each pick.", "BinarySelection"],
  ["partition", "Items in ordered groups", "The route of each vehicle, or the jobs of each machine.", "Partition"],
  ["binary_partition", "Items in groups without order", "The team of each person, as a table of 0 and 1.", "BinaryPartition"],
  ["fixed_sum", "Amounts that add up to a total", "Portfolio weights that add up to 1.", "FixedSum"],
  ["fixed_row_sum", "A table whose rows add up to a total", "How each factory splits its output.", "FixedSum, axis 1"],
  ["fixed_column_sum", "A table whose columns add up to a total", "How each demand is shared among suppliers.", "FixedSum, axis 0"],
];
/** The name of each type, for the main text of the type select. It follows the class of ypea, in words. */
export const TYPE_NAMES: Record<VariableType, string> = {
  real: "Real", integer: "Integer", binary: "Binary", permutation: "Permutation", selection: "Selection", binary_selection: "Binary Selection",
  partition: "Partition", binary_partition: "Binary Partition", fixed_sum: "Fixed Sum", fixed_row_sum: "Fixed Row Sum", fixed_column_sum: "Fixed Column Sum",
};
/** The types on cards, in three families, for the picker of a new variable and of a variable's type. */
const TYPE_GROUPS = [
  { title: "Numbers", types: ["real", "integer", "binary"] },
  { title: "Orders, selections and groups", types: ["permutation", "selection", "binary_selection", "partition", "binary_partition"] },
  { title: "Amounts with a fixed total", types: ["fixed_sum", "fixed_row_sum", "fixed_column_sum"] },
].map(({ title, types }) => ({
  title,
  choices: TYPE_CHOICES.filter(([type]) => types.includes(type)).map(([type, label, example]) => ({ value: type, icon: `type-${type}` as IconName, title: TYPE_NAMES[type], text: `${label}. ${example}` })),
}));

/** One sentence more for the two types of groups, which are easy to take for each other. */
const TYPE_HELP: Partial<Record<VariableType, string>> = {
  partition:
    "For the routes of several vehicles or the jobs on several machines. An ordering of all items is cut into groups by separators, and the order inside a group counts.",
  binary_partition: "Only the group of each item counts, not the order inside a group. Row j of the table marks the items of group j with 1.",
};
/** How many dimensions the value of each type may have: 0 is one number, 1 a list, 2 a table, and 3 stands for 3 to 8 axes, as ypea's classes take any shape. */
const DIMS: Partial<Record<VariableType, number[]>> = {
  real: [0, 1, 2, 3], integer: [0, 1, 2, 3], binary: [0, 1, 2, 3], fixed_sum: [1, 2, 3], fixed_row_sum: [2], fixed_column_sum: [2],
};
const DIM_LABELS = ["One number", "A list", "A table", "3 to 8 axes"];
const DEFAULT_SHAPES = [[], [3], [2, 3], [2, 3, 4]];
/** The entry of DIMS for a shape: 3 or more axes are one entry. */
const dimOf = (shape: unknown[]) => Math.min(shape.length, 3);

/**
 * The sizes of a variable of 3 or more axes, typed as "8 x 12 x 4". A shape that reads is applied at once, as the
 * sizes of a list or a table are: nothing is dropped, because a variable holds no values of its own.
 */
function AxesField({ shape, issues, onChange }: { shape: number[]; issues: Issue[]; onChange: (shape: number[]) => void }) {
  const [typed, setTyped] = useState<string>();
  const [refused, setRefused] = useState("");
  const take = (text: string) => {
    setTyped(text);
    try {
      const next = readShape(text, MAX_AXES, Number.POSITIVE_INFINITY);
      if (next.length < 3) throw new Error("Give 3 or more sizes. For one or two, choose a list or a table under Shape.");
      if (next.reduce((a, b) => a * b, 1) > MAX_CODES) throw new Error(`A variable holds at most ${count(MAX_CODES)} values, and this shape holds more.`);
      setRefused("");
      if (next.join() !== shape.join()) onChange(next);
    } catch (error) {
      setRefused(messageOf(error));
    }
  };
  return (
    <Field label="Sizes of the axes" hint={`For example 8 x 12 x 4, at most ${MAX_AXES} axes.`} issues={[...(refused ? [{ where: "", message: refused }] : []), ...issues]} className="narrow">
      {(tie) => (
        <input
          {...tie} type="text" className="input code" autoComplete="off" spellCheck={false} value={typed ?? shape.join(" x ")}
          onChange={(event) => take(event.target.value)} onBlur={() => !refused && setTyped(undefined)}
        />
      )}
    </Field>
  );
}

/** The variable as another type. It keeps the name and every field that the new type also has. */
function asType(old: Record<string, any>, type: VariableType): VariableSpec {
  const dims = DIMS[type];
  if (!dims) {
    const n = old.n ?? 5;
    return type === "permutation" ? { name: old.name, type, n } : { name: old.name, type: type as "selection", n, k: old.k ?? 2 };
  }
  const shape = Array.isArray(old.shape) && dims.includes(dimOf(old.shape)) ? old.shape : DEFAULT_SHAPES[dims[0]];
  const unit = old.unit ? { unit: old.unit } : {};
  if (type === "real" || type === "integer") return { name: old.name, type, shape, lb: old.lb ?? 0, ub: old.ub ?? (type === "real" ? 1 : 10), ...unit };
  if (type === "binary") return { name: old.name, type, shape, ...unit };
  return { name: old.name, type: type as "fixed_sum", shape, target: old.target ?? 1, ...unit };
}

/** The longest list whose limits are shown as a grid, one pair in each row. A longer list keeps the two text fields. */
const GRID_ROWS = 60;
const numbersIn = (line: string) => line.split(/[\t,;]\s*|\s+/).filter(Boolean).map(Number);

/**
 * The limits of a list, one row for each value with its lowest and highest value side by side,
 * so that a pair cannot be misaligned without it showing. Several values can be pasted at once:
 * one per line fills a column downward, and two per line fill both columns.
 */
function BoundsGrid({ v, n, issues, change }: { v: Record<string, any>; n: number; issues: Issue[]; change: (next: object) => void }) {
  const [pasted, setPasted] = useState("");
  const at = (side: "lb" | "ub", i: number): unknown => (Array.isArray(v[side]) ? v[side][i] : v[side]);
  const column = (side: "lb" | "ub", from: number, values: unknown[]) => Array.from({ length: n }, (_, k) => (k >= from && k < from + values.length ? values[k - from] : at(side, k)));
  const paste = (event: React.ClipboardEvent, side: "lb" | "ub", i: number) => {
    const lines = event.clipboardData.getData("text").split(/\r?\n/).map(numbersIn).filter((line) => line.length > 0);
    const pairs = lines.length > 1 && lines.every((line) => line.length === 2);
    const values = pairs ? [] : lines.flat();
    // one number is typed text like any other, and text that is not numbers is left to the field
    if ((!pairs && values.length < 2) || !lines.flat().every(Number.isFinite)) return;
    event.preventDefault();
    const count = Math.min(pairs ? lines.length : values.length, n - i), rest = n - i - count;
    change(pairs ? { ...v, lb: column("lb", i, lines.map((line) => line[0])), ub: column("ub", i, lines.map((line) => line[1])) } : { ...v, [side]: column(side, i, values) });
    setPasted(
      `Pasted ${count} ${pairs ? "pairs" : count === 1 ? "value" : "values"} into ${v.name}[${i}]${count > 1 ? ` to ${v.name}[${i + count - 1}]` : ""}.` +
      (rest > 0 ? ` ${v.name}[${i + count}]${rest > 1 ? ` to ${v.name}[${n - 1}] were` : " was"} not changed.` : "") +
      ((pairs ? lines.length : values.length) > count ? ` ${(pairs ? lines.length : values.length) - count} more did not fit and were left out.` : ""),
    );
  };
  // said here by the place of the value, because the check of the project names only the variable
  const own: Issue[] = [];
  for (let i = 0; i < n; i++) {
    const lb = at("lb", i), ub = at("ub", i);
    if (typeof lb !== "number" || typeof ub !== "number") own.push({ where: "", message: `${v.name}[${i}] needs a number for its ${typeof lb !== "number" ? "lowest" : "highest"} value.` });
    else if (lb > ub) own.push({ where: "", message: `${v.name}[${i}]: the lowest value ${show(lb)} is above the highest value ${show(ub)}.` });
  }
  const unit = v.unit ? ` (${v.unit})` : "";
  return (
    <div className="bounds">
      <div className="table-box" tabIndex={0} role="group" aria-label={`The limits of ${v.name}, one value per row`}>
        <table className="table form">
          <thead>
            <tr>
              <th scope="col">Value</th>
              <th scope="col">Lowest value{unit}</th>
              <th scope="col">Highest value{unit}</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: n }, (_, i) => (
              <tr key={i}>
                <th scope="row"><code>{v.name}[{i}]</code></th>
                {(["lb", "ub"] as const).map((side) => (
                  <td key={side} className="value">
                    <Num
                      aria-label={`${side === "lb" ? "Lowest" : "Highest"} value of ${v.name}[${i}]`} value={at(side, i)}
                      aria-invalid={own.some((issue) => issue.message.startsWith(`${v.name}[${i}]`)) || undefined}
                      onPaste={(event) => paste(event, side, i)} onChange={(value) => (setPasted(""), change({ ...v, [side]: column(side, i, [value]) }))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint" aria-live="polite">{pasted || "Several values can be pasted at once: one per line fills a column downward from the field that has the focus, and two per line fill both columns."}</p>
      <Problems issues={[...own, ...issues]} />
    </div>
  );
}

/** A baseline or a reference solution that was stored for other variables: said where it shows, with the one step that fixes it and a way to the page that holds it. */
export function StaleStored({ project, set, issues, go }: { project: Project; set: PanelProps["set"]; issues: Issue[]; go: (key: string) => void }) {
  const stale = issues.filter((i) => i.where === "baseline" || i.where === "reference");
  return (
    <>
      {stale.map((issue) => {
        const baseline = issue.where === "baseline";
        const resized = baseline ? undefined : resizedReference(project);
        const remove = () => {
          if (baseline) {
            const { baseline: gone, ...rest } = project;
            set(rest as Project, "The baseline was removed.");
          } else {
            const { solution, ...rest } = project.reference!;
            set({ ...project, reference: rest }, "The reference solution was removed.");
          }
        };
        return (
          <Alert key={issue.where} kind="warning">
            <p>
              <strong>{baseline ? `The baseline "${String(project.baseline?.label)}"` : "The reference solution"} no longer fits the variables</strong>, so the
              project cannot run with it. {issue.message}
            </p>
            <p className="row actions">
              <button type="button" className="btn btn-secondary btn-compact" onClick={remove}><Icon name="trash" />{baseline ? "Remove Baseline" : "Remove Reference Solution"}</button>
              {resized && (
                <button
                  type="button" className="btn btn-secondary btn-compact"
                  onClick={() => set({ ...project, reference: resized.reference }, `The reference solution was resized.${resized.objectiveKept ? "" : " Its stated objective was removed, because the objective at the new size is not the same. Test a Candidate shows the new value."}`)}
                >
                  {resized.sizes.length === 1 ? `Resize Reference to ${count(resized.sizes[0])} Values` : "Resize Reference to the New Sizes"}
                </button>
              )}
              <button type="button" className="btn btn-quiet btn-compact" onClick={() => go("candidate")}>Open Test a Candidate<Icon name="chevron-right" /></button>
            </p>
          </Alert>
        );
      })}
    </>
  );
}
export function VariablesPanel(props: PanelProps) {
  const { project, set, issues, texts, go, index } = props;
  const variables = project.variables as (VariableSpec & Record<string, any>)[];
  const [remove, removal] = useRemoval(project, texts);
  const renames = useRenames(props, variables.map((v) => v.name));
  const change = (index: number, variable: object, note?: string) => set({ ...project, variables: replaceAt(variables, index, variable as VariableSpec) }, note);
  /** Said when the kind or the shape of a variable changes while a comparison value still holds a value of the earlier shape. */
  const reshaped = (name: string, next: Record<string, any>) => {
    // the sizes, when the new variable has a shape: "The reference solution has 30 values, and x now has 50" (S4.3)
    const values = (n: number) => `${count(n)} ${n === 1 ? "value" : "values"}`;
    const size = (value: unknown) => (Array.isArray(value) ? value.flat(Infinity).length : 1);
    const now = Array.isArray(next.shape) ? next.shape.reduce((a: number, b: number) => a * b, 1) : undefined;
    const stored = ([
      [project.baseline?.solution, `The baseline "${String(project.baseline?.label)}"`],
      [project.reference?.solution, "The reference solution"],
    ] as const).filter(([solution]) => solution && Object.hasOwn(solution, name))
      .map(([solution, what]) => (now === undefined || size(solution![name]) === now ? `${what} was stored for the earlier ${now === undefined ? "kind" : "shape"} of ${name}` : `${what} has ${values(size(solution![name]))}, and ${name} now has ${values(now)}`));
    return stored.length ? `${stored.join(". ")}. The note on this page removes it or opens Test a Candidate. Earlier results keep what they were compared with.` : undefined;
  };
  const [choosing, setChoosing] = useState(false);
  // on the list page only: an item page is left at once by the move to the list, which would close the picker
  useCommands(index === undefined ? { "variables.add": () => setChoosing(true) } : {});
  const [browsing, setBrowsing] = useState(false);
  const add = (type: VariableType) => {
    const names = new Set(variables.map((v) => v.name));
    let name = "x";
    for (let n = 2; names.has(name); n++) name = `x${n}`;
    set({ ...project, variables: [...variables, asType({ name }, type)] });
    go(`variable.${variables.length}`);
  };
  const adding = (
    <>
      <p><button type="button" className="btn btn-secondary" onClick={() => setChoosing(true)}><Icon name="plus" />Add Variable</button></p>
      {choosing && <PickerDialog heading="What are you deciding?" groups={TYPE_GROUPS} onPick={(type) => add(type as VariableType)} onClose={() => setChoosing(false)} />}
    </>
  );
  const sizeOf = (v: Record<string, any>) =>
    Array.isArray(v.shape) ? (v.shape.length === 0 ? "One number" : v.shape.join(" by ")) : v.type === "permutation" ? `n = ${show(v.n)}` : `n = ${show(v.n)}, k = ${show(v.k)}`;
  const limitsOf = (v: Record<string, any>) => (v.type === "real" || v.type === "integer" ? `${show(v.lb)} to ${show(v.ub)}` : String(v.type).startsWith("fixed") ? `Total ${show(v.target)}` : "");

  if (index === undefined) {
    return (
      <section aria-labelledby="panel-heading">
        <Heading icon="variable">Variables</Heading>
        <p className="lead">What the solver may change. An expression uses a variable by its name. Positions in a list start at 0.</p>
        <Problems issues={issues.filter((i) => i.where === "variables")} />
        <StaleStored project={project} set={set} issues={issues} go={go} />
        {variables.length === 0 ? <p className="empty">No variables yet. A project needs at least one to run.</p> : (
          <Rows
            label="The variables, one per row. Their order is the order of the solver's codes." head={["Name", "Type", "Size", "Limits", "Unit"]}
            onMove={(from, to) => (renames.forget(), set({ ...project, variables: moved(variables, from, to) }, `The variable ${variables[from].name} was moved.`))}
            rows={variables.map((v, i) => ({
              key: String(i), name: <code>{v.name}</code>, label: `Open ${v.name}`, open: () => go(`variable.${i}`),
              cells: [TYPE_NAMES[v.type] ?? String(v.type), sizeOf(v), limitsOf(v), v.unit ?? ""],
            }))}
          />
        )}
        {adding}
      </section>
    );
  }

  return (
    <section aria-labelledby="panel-heading">
      <Heading icon={variables[index].type in TYPE_LABELS ? `type-${variables[index].type}` as IconName : "variable"}>Variable <code>{variables[index].name}</code></Heading>
      {removal}
      {variables.map((v, i) => {
        if (i !== index) return null;
        const at = (key: string) => issues.filter((issue) => issue.where === `variable.${i}.${key}`);
        const dims = DIMS[v.type];
        const shape: unknown[] = Array.isArray(v.shape) ? v.shape : [];
        const list = "One number for all, or one per value, separated by commas.";
        const bounded = v.type === "real" || v.type === "integer";
        // a list that is short enough shows its limits in pairs, one row for each value
        const rows = bounded && shape.length === 1 && Number.isInteger(shape[0]) && (shape[0] as number) >= 1 && (shape[0] as number) <= GRID_ROWS ? (shape[0] as number) : 0;
        const each = rows > 0 && (Array.isArray(v.lb) || Array.isArray(v.ub));
        const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);
        return (
          <Item
            key={i} compact heading={`Variable ${i}`} removeLabel={`Remove variable ${v.name}`}
            onRemove={() => remove(`the variable ${v.name}`, [[v.name, "variable"]], () => {
              set({ ...project, variables: removeAt(variables, i) }, `The variable ${v.name} was removed.`);
              renames.forget();
              go("variables");
            })}
          >
            <Problems issues={issues.filter((issue) => issue.where === `variable.${i}`)} />
            <StaleStored project={project} set={set} issues={issues} go={go} />
            <div className="row">
              <Text
                required label="Name" code className="narrow" value={v.name} issues={at("name")} hint={renames.offer(`variable.${i}`, v.name, "variable")}
                onFocus={() => renames.focus([[`variable.${i}`, v.name]], "variable")} onChange={(name) => change(i, { ...v, name })}
              />
              <Field label="Type" issues={at("type")} hint={TYPE_HELP[v.type]}>
                {(tie) => (
                  <Select
                    {...tie} value={v.type} onChange={(type) => change(i, asType(v, type as VariableType), reshaped(v.name, asType(v, type as VariableType)))}
                    options={[
                      ...(v.type in TYPE_LABELS ? [] : [{ value: v.type, label: `${String(v.type)} (not known)` }]),
                      ...TYPE_CHOICES.map(([value, label, example]) => ({ value, label: TYPE_NAMES[value], description: `${label}. ${example}`, icon: `type-${value}` as IconName })),
                    ]}
                  />
                )}
              </Field>
              <button type="button" className="btn btn-quiet btn-compact beside-field" onClick={() => setBrowsing(true)}><Icon name="blocks" />Browse Types</button>
              {browsing && (
                <PickerDialog
                  heading={`Type of ${v.name}`} groups={TYPE_GROUPS} value={v.type} onClose={() => setBrowsing(false)}
                  onPick={(type) => change(i, asType(v, type as VariableType), reshaped(v.name, asType(v, type as VariableType)))}
                />
              )}
              {dims && (
                <>
                  <Field label="Shape" issues={at("shape")} className="narrow">
                    {(tie) => (
                      <Select
                        {...tie} value={String(dimOf(shape))} options={dims.map((d) => ({ value: String(d), label: DIM_LABELS[d] }))}
                        onChange={(d) => change(i, { ...v, shape: DEFAULT_SHAPES[Number(d)] }, reshaped(v.name, { shape: DEFAULT_SHAPES[Number(d)] }))}
                      />
                    )}
                  </Field>
                  {shape.length > 2 && (
                    <AxesField
                      key={`${i}.${v.name}`} shape={shape as number[]} issues={[]}
                      onChange={(next) => change(i, { ...v, shape: next }, reshaped(v.name, { shape: next }))}
                    />
                  )}
                  {shape.length <= 2 && shape.map((size, d) => (
                    <Field key={d} label={shape.length === 1 ? "Number of values" : d === 0 ? "Rows" : "Columns"} className="narrow">
                      {(tie) => <Num {...tie} value={size} onChange={(value) => change(i, { ...v, shape: replaceAt(shape, d, value) }, reshaped(v.name, { shape: replaceAt(shape, d, value) }))} />}
                    </Field>
                  ))}
                </>
              )}
              {rows > 0 && (
                <Field label="Limits" className="narrow">
                  {(tie) => (
                    <Select
                      {...tie} value={each ? "each" : "shared"} options={[{ value: "shared", label: "The same for every value" }, { value: "each", label: "One pair for each value" }]}
                      onChange={(mode) => (mode === "each"
                        ? change(i, { ...v, lb: Array.from({ length: rows }, () => first(v.lb)), ub: Array.from({ length: rows }, () => first(v.ub)) })
                        : change(i, { ...v, lb: first(v.lb), ub: first(v.ub) }, `The limits of ${v.name} are now those of ${v.name}[0] for every value.`))}
                    />
                  )}
                </Field>
              )}
              {bounded && !each && (
                <>
                  <Field label="Lowest value" issues={at("lb")} hint={shape.length ? list : undefined} className="narrow">
                    {(tie) => <Num {...tie} list value={v.lb} onChange={(lb) => change(i, { ...v, lb })} />}
                  </Field>
                  <Field label="Highest value" issues={at("ub")} className="narrow">
                    {(tie) => <Num {...tie} list value={v.ub} onChange={(ub) => change(i, { ...v, ub })} />}
                  </Field>
                </>
              )}
              {String(v.type).startsWith("fixed") && (
                <Field label="Total" issues={at("target")} hint={v.type === "fixed_sum" ? undefined : "One number for all, or one per row or column, separated by commas."} className="narrow">
                  {(tie) => <Num {...tie} list value={v.target} onChange={(target) => change(i, { ...v, target })} />}
                </Field>
              )}
              {!dims && (
                <Field label="Number of items (n)" issues={at("n")} className="narrow">
                  {(tie) => <Num {...tie} value={v.n} onChange={(n) => change(i, { ...v, n })} />}
                </Field>
              )}
              {!dims && v.type !== "permutation" && (
                <Field label={String(v.type).includes("partition") ? "Number of groups (k)" : "Number picked (k)"} issues={at("k")} className="narrow">
                  {(tie) => <Num {...tie} value={v.k} onChange={(k) => change(i, { ...v, k })} />}
                </Field>
              )}
              {dims && <Text label="Unit" optional value={v.unit} issues={at("unit")} className="narrow" onChange={(unit) => change(i, { ...v, unit: optional(unit) })} />}
            </div>
            {each && <BoundsGrid v={v} n={rows} issues={[...at("lb"), ...at("ub")]} change={(next) => change(i, next)} />}
          </Item>
        );
      })}
    </section>
  );
}

// Presets

/** A small form that asks for the names a preset needs, and hands them over. */
function PresetForm({ heading, presets, project, action, onUse }: { heading: string; presets: Preset[]; project: Project; action: string; onUse: (preset: Preset, names: Record<string, string>, functions: string | undefined, note: string) => void }) {
  const [id, setId] = useState(presets[0].id);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [done, setDone] = useState("");
  const preset = presets.find((p) => p.id === id) ?? presets[0];
  const typed = (need: Preset["needs"][number]) => need.from === "number" || need.from === "text";
  // every need starts on a name of its own: the second column for the second need that asks for a column
  const names = Object.fromEntries(preset.needs.map((need, n) => {
    const options = optionsFor(project, need.from), nth = preset.needs.slice(0, n).filter((other) => other.from === need.from).length;
    const kept = chosen[`${id}.${need.key}`];
    return [need.key, kept !== undefined && (typed(need) || options.includes(kept)) ? kept : options[nth] ?? options[0] ?? need.initial ?? ""];
  }));
  const use = () => {
    const missing = preset.needs.find((need) => !need.optional && names[need.key].trim() === "");
    const problem = missing
      ? `This preset needs: ${missing.label.toLowerCase()}. ${typed(missing) ? "Type a value." : "The project has none yet."}`
      : preset.refuse?.(names, project) ?? "";
    setFailure(problem);
    setDone("");
    if (problem) return;
    // helper functions are only added: a function of the same name that is already there stays as it is
    const helped = withHelpers(project.functions, preset.helpers?.(names) ?? []);
    const note = helpersNote(helped.added, helped.kept);
    onUse(preset, names, helped.functions, note);
    setDone(note);
  };
  return (
    <Disclosure summary={heading}>
      {presets.length > 1 && (
        <Field label="Preset">
          {(tie) => <Select {...tie} value={id} options={presets.map((p) => ({ value: p.id, label: p.label }))} onChange={(next) => (setId(next), setFailure(""), setDone(""))} />}
        </Field>
      )}
      <p className="hint">{preset.help}</p>
      <div className="row">
        {preset.needs.map((need) => {
          const pick = (value: string) => setChosen({ ...chosen, [`${id}.${need.key}`]: value });
          return need.from === "number"
            ? <Field key={need.key} label={need.label} hint={need.hint} className="narrow">{(tie) => <Num {...tie} value={parseNumber(names[need.key])} onChange={(value) => pick(value === undefined ? "" : String(value))} />}</Field>
            : need.from === "text"
              ? <Text key={need.key} label={need.label} hint={need.hint} value={names[need.key]} className="narrow" onChange={pick} />
              : <Pick key={need.key} label={need.label} value={names[need.key]} options={optionsFor(project, need.from)} onChange={pick} />;
        })}
      </div>
      {failure && <Alert kind="danger" role="alert">{failure}</Alert>}
      {/* what the preset did to the functions, which are another part of the project and not on this screen */}
      {done && <Alert kind="info">{done}</Alert>}
      <p><button type="button" className="btn btn-secondary" onClick={use}>{action}</button></p>
    </Disclosure>
  );
}

// Objective, constraints, functions

export function ObjectivePanel({ project, set, issues }: PanelProps) {
  const list = objectivesOf(project), multi = list.length > 1, builtin = list[0]?.builtin;
  /** The project with objective k changed, and the functions given with it (one change for both). */
  const withObjective = (k: number, next: Objective, functions = project.functions): Project =>
    multi ? { ...project, functions, objectives: list.map((o, i) => (i === k ? next : o)) as NamedObjective[] } : { ...project, functions, objective: next };
  const add = () => {
    const names = list.map((o, k) => objectiveName(o, k));
    let name = `f${list.length + 1}`;
    for (let n = list.length + 2; names.includes(name); n++) name = `f${n}`;
    const { objective, reference, ...rest } = project;
    // one value of a known optimum has no meaning for several objectives: a reference keeps its solution only
    const kept = reference && (({ objective: _, ...r }) => r)(reference);
    const first = { ...list[0], name: objectiveName(list[0], 0) };
    set({ ...rest, ...(kept && { reference: kept }), objectives: [...(multi ? list as NamedObjective[] : [first]), { name, sense: "min", source: "" }] },
      multi || reference?.objective === undefined ? undefined : "The known optimum value of the reference was removed, because it is one value for one objective.");
  };
  const remove = (k: number) => {
    const left = list.filter((_, i) => i !== k), name = objectiveName(list[k], k);
    if (left.length > 1) return set({ ...project, objectives: left as NamedObjective[] }, `The objective "${name}" was removed.`);
    // back to one objective, written as before: the front and the reference point belong to several
    const { objectives, ref_point, reference, ...rest } = project;
    const { name: _, ...only } = left[0];
    const kept = reference && (({ front: __, ...r }) => r)(reference);
    set({ ...rest, ...(kept && Object.keys(kept).length > 0 && { reference: kept }), objective: only }, `The objective "${name}" was removed.`);
  };
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="target">{multi ? "Objectives" : "Objective"}</Heading>
      {multi && <p className="lead">The solver looks for the solutions that no other solution beats in every objective: a front of trade-offs, not one best value.</p>}
      {list.map((o, k) => (
        <ObjectiveItem
          key={k} k={k} multi={multi} objective={o} project={project} issues={issues.filter((i) => i.where === (multi ? `objective.${k}` : "objective"))}
          write={(next, functions, now) => set(withObjective(k, next, functions), undefined, now)}
          onRemove={multi ? () => remove(k) : undefined}
        />
      ))}
      {/* a CEC function is one objective of its own, which no other objective joins */}
      {!builtin && <p><button type="button" className="btn btn-secondary" onClick={add}><Icon name="plus" />Add Objective</button></p>}
      {multi && <RefPointField project={project} set={set} />}
      {!builtin && <p><LanguageGuide /></p>}
      {/* The line is kept when it is empty, so that the check does not move the page. */}
      <p className="ok">{issues.length === 0 && <><Icon name="circle-check" />Checked: {multi ? `each objective gives one number` : "this gives one number"}.</>}</p>
      {!multi && !builtin && (
        <PresetForm
          heading="Write the expression from a preset" presets={OBJECTIVE_PRESETS} project={project} action="Write the expression"
          // one change for the expression and the functions: two would each start from the same project, and the first would be lost
          onUse={(preset, names, functions) => set(
            { ...project, functions, objective: { ...list[0], source: preset.write(names) } },
            list[0].source.trim() === "" ? undefined : "The expression of the objective was replaced by the preset.",
          )}
        />
      )}
    </section>
  );
}

type NamedObjective = Objective & { name: string };

/** One objective: with several, its name and a Remove button, then its goal, unit and its expression or Python code. */
function ObjectiveItem({ k, multi, objective, project, issues, write, onRemove }: {
  k: number; multi: boolean; objective: Objective; project: Project; issues: Issue[];
  write: (next: Objective, functions?: string, now?: boolean) => void; onRemove?: () => void;
}) {
  const name = objectiveName(objective, k);
  const change = (next: Partial<Objective>) => write({ ...objective, ...next });
  const written = useWritten({
    what: multi ? `the objective "${name}"` : "the objective", base: "objective", label: "Expression", source: objective.source, project, rows: 3, className: "wide",
    issues,
    hint: "One expression that gives one number. It can use the variables, the data, the functions, and sum, min, max, abs, len and ops. Start a name and the editor offers the ones that fit, and Ctrl+Space lists them all.",
    write: (source, functions = project.functions, now) => write({ ...objective, source }, optional(functions ?? ""), now),
  });
  const builtin = objective.builtin;
  const body = (
    <>
      <div className="row">
        {multi && <Text label="Name" required code value={objective.name} className="narrow" onChange={(value) => change({ name: value })} />}
        <Field label="Goal" className="narrow">
          {(tie) => <Select {...tie} value={objective.sense} options={[{ value: "min", label: "Minimize" }, { value: "max", label: "Maximize" }]} onChange={(sense) => change({ sense: sense as Objective["sense"] })} />}
        </Field>
        <Text label="Unit" optional value={objective.unit} className="narrow" onChange={(unit) => change({ unit: optional(unit) })} />
      </div>
      {builtin ? (
        // a CEC function is computed by the engine with the official data, not written in the language, so it is shown and not edited
        <>
          <p>
            {cecName(builtin.suite, builtin.function)}, {cecTitle(builtin.suite, builtin.function)}: {cecDefinition(builtin.suite, builtin.function)} Studio computes it
            with the official data of the suite. It is not written in Studio's language, so it cannot be edited here. An exported script calls ypea's own function:
          </p>
          <Sample code={objective.source} />
          <p className="hint">{CEC_SUITES.find((c) => c.id === builtin.suite)?.citation}</p>
          {cecBoundsWarning(project) && <Alert kind="warning">{cecBoundsWarning(project)}</Alert>}
        </>
      ) : <>
        {written.choice}
        {written.field}
      </>}
    </>
  );
  if (!multi) return body;
  return (
    <fieldset className="item">
      <legend className="visually-hidden">Objective {name}</legend>
      <div className="section-head">
        <p className="item-title" aria-hidden="true">Objective {k + 1}: <code>{name}</code></p>
        {onRemove && <button type="button" className="btn btn-quiet btn-compact" onClick={onRemove}><Icon name="trash" />Remove</button>}
      </div>
      {body}
    </fieldset>
  );
}

/** The reference point of the hypervolume, typed as numbers separated by commas. It is stored only when it is whole. */
function RefPointField({ project, set }: { project: Project; set: PanelProps["set"] }) {
  const m = objectivesOf(project).length;
  const [text, setText] = useState(project.ref_point?.join(", ") ?? "");
  const values = text.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  const ok = text.trim() === "" || (values.length === m && values.every(Number.isFinite));
  return (
    <Text
      label="Reference point of the hypervolume" optional value={text}
      hint={<>One value per objective, separated by commas, in the objectives' own units, worse than every solution that counts. Empty uses ypea's rule when the true front is known: its worst point plus a tenth of its range in each objective.</>}
      issues={ok ? [] : [{ where: "", message: `Give ${m} numbers, separated by commas, or leave it empty.` }]}
      onChange={(next) => {
        setText(next);
        const v = next.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
        if (next.trim() === "") {
          const { ref_point, ...rest } = project;
          if (ref_point) set(rest);
        } else if (v.length === m && v.every(Number.isFinite)) set({ ...project, ref_point: v });
      }}
    />
  );
}

const COMPARISONS = [{ value: "<=", label: "at most (<=)" }, { value: ">=", label: "at least (>=)" }, { value: "==", label: "equal to (==)" }];

/** How equal the two sides of an "equal to" constraint must be, as a list to pick from. The project file holds only the two numbers. */
const TOLERANCES = [
  { value: "exact", label: "Exact" },
  { value: "0.001", label: "Within 0.1% of the right side" },
  { value: "0.01", label: "Within 1% of the right side" },
  { value: "fixed", label: "Within a fixed amount" },
  { value: "both", label: "Both, typed by hand" },
];

/** The tolerance of an "equal to" constraint: the list, and the fields of the entries that take numbers. */
function Tolerance({ c, change }: { c: Constraint; change: (next: Constraint) => void }) {
  // "Fixed" and "both" are remembered here, so that an empty field does not send the list back to "exact" while a number is typed.
  const [picked, setPicked] = useState<string>();
  const choice = picked === "both" || (picked === "fixed" && toleranceChoice({ relative_tolerance: c.relative_tolerance }) === "exact") ? picked : toleranceChoice(c);
  const { tolerance, relative_tolerance, ...rest } = c;
  const pick = (next: string) => {
    setPicked(next === "fixed" || next === "both" ? next : undefined);
    const changed = next === "exact" ? rest : next === "fixed" ? { ...rest, tolerance } : next === "both" ? c : { ...rest, relative_tolerance: Number(next) };
    // "fixed" and "both" may change no number, and then there is nothing to store and nothing to undo
    if (JSON.stringify(changed) !== JSON.stringify(c)) change(changed);
  };
  const rule = ruleWords({ op: "==", unit: c.unit, tolerance, relativeTolerance: relative_tolerance });
  const idle = typeof relative_tolerance === "number" && relative_tolerance > 0 && plainlyZero(c.right);
  const hint =
    idle && !(typeof tolerance === "number" && tolerance > 0) ? <><strong>Note:</strong> the right side is 0, so a percentage of it allows no difference at all. Use a fixed amount instead.</>
    : idle ? <><strong>Note:</strong> the right side is 0, so the percentage of it adds nothing. Only the fixed amount counts.</>
    : choice === "exact" ? "The two sides must be equal to the last digit."
    : choice === "fixed" ? undefined
    : "A percentage of the right side adds nothing when the right side is 0.";
  return (
    <>
      <div className="row">
        <Field label="Tolerance" hint={hint}>
          {(tie) => <Select {...tie} value={choice} options={TOLERANCES} onChange={pick} />}
        </Field>
        {(choice === "fixed" || choice === "both") && (
          <Field label={`Fixed amount${c.unit ? ` (${c.unit})` : ""}`} className="narrow">
            {(tie) => <Num {...tie} value={tolerance} onChange={(value) => change({ ...c, tolerance: value as number | undefined })} />}
          </Field>
        )}
        {choice === "both" && (
          <Field label="Fraction" className="narrow" hint="Of the size of the right side. 0.01 is 1%.">
            {(tie) => <Num {...tie} value={relative_tolerance} onChange={(value) => change({ ...c, relative_tolerance: value as number | undefined })} />}
          </Field>
        )}
      </div>
      {choice !== "exact" && (
        <p className="hint">
          {rule === "Exact" ? "No number is typed yet, so the two sides must still be equal exactly." : `${rule}.`}
          {choice === "both" && <> The rule: <code>abs(left - right) &lt;= tolerance + relative_tolerance * abs(right)</code>.</>}
        </p>
      )}
    </>
  );
}

export function ConstraintsPanel({ project, set, issues, go, index }: PanelProps) {
  const constraints = project.constraints ?? [];
  // the new constraint opens on its own page, so what a preset added to Functions is said in the status line
  const add = (constraint: Constraint, functions = project.functions, note?: string) => {
    set({ ...project, functions, constraints: [...constraints, constraint] }, note || undefined);
    go(`constraint.${constraints.length}`);
  };
  useCommands(index === undefined ? { "constraints.add": () => add({ name: `Constraint ${constraints.length}`, left: "", op: "<=", right: "" }) } : {});
  if (index !== undefined) {
    return (
      <section aria-labelledby="panel-heading">
        <Heading icon="scale">Constraint: {constraints[index].name || `Constraint ${index}`}</Heading>
        <p><LanguageGuide /></p>
        <ConstraintItem key={index} c={constraints[index]} i={index} project={project} set={set} issues={issues} onRemoved={() => go("constraints")} />
      </section>
    );
  }
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="scale">Constraints</Heading>
      <p className="lead">Limits that a solution must keep: a left side, a comparison and a right side.</p>
      <Problems issues={issues.filter((i) => i.where === "constraints")} />
      {constraints.length === 0 ? <p className="empty">No constraints. Every candidate is allowed.</p> : (
        <Rows
          label="The constraints, one per row" head={["Name", "Rule", "Unit", "Enabled"]}
          onMove={(from, to) => set({ ...project, constraints: moved(constraints, from, to) }, `The constraint "${constraints[from].name}" was moved.`)}
          rows={constraints.map((c, i) => ({
            key: String(i), name: c.name || `Constraint ${i}`, label: `Open ${c.name || `Constraint ${i}`}`, open: () => go(`constraint.${i}`),
            cells: [<code key="rule">{c.left} {c.op} {c.right}</code>, c.unit ?? "", c.enabled === false ? "No" : "Yes"],
          }))}
        />
      )}
      <p><button type="button" className="btn btn-secondary" onClick={() => add({ name: `Constraint ${constraints.length}`, left: "", op: "<=", right: "" })}><Icon name="plus" />Add Constraint</button></p>
      {constraints.length > 0 && <Handling project={project} set={set} issues={issues} />}
      <PresetForm
        heading="Add a constraint from a preset" presets={CONSTRAINT_PRESETS} project={project} action="Add the constraint"
        onUse={(preset, names, functions, note) => add(presetConstraint(preset, names, project), functions, note)}
      />
    </section>
  );
}

/**
 * How solutions are compared when constraints are on, ypea's Problem(constraints=..., penalty=...). The rule
 * "feasibility" is the default and is written as no field at all, so that a project without the choice keeps its
 * definition, and runs made before stay current.
 */
function Handling({ project, set, issues }: Pick<PanelProps, "project" | "set" | "issues">) {
  const { constraint_handling: rule, penalty, ...rest } = project;
  const on = rule === "penalty";
  return (
    <div className="row">
      <Field label="Constraint handling" hint={on ? "Solutions are compared by the objective plus the penalty times the scaled violation, so the best may break a constraint. Each run also keeps its best feasible solution." : "A smaller total violation always wins, and the objective decides between equal violations."}>
        {(tie) => (
          <Select
            {...tie} value={on ? "penalty" : "feasibility"}
            options={[{ value: "feasibility", label: "Feasibility first" }, { value: "penalty", label: "Penalty" }]}
            onChange={(value) => set(value === "penalty" ? { ...rest, constraint_handling: "penalty" } : rest)}
          />
        )}
      </Field>
      {on && (
        <Field label="Penalty coefficient" className="narrow" issues={issuesAt(issues, "penalty")}>
          {(tie) => <Num {...tie} value={penalty ?? 1e6} onChange={(value) => set({ ...rest, constraint_handling: "penalty", ...(value === undefined || value === 1e6 ? {} : { penalty: value as number }) })} />}
        </Field>
      )}
    </div>
  );
}

function ConstraintItem({ c, i, project, set, issues, onRemoved }: { c: Constraint; i: number; onRemoved: () => void } & Pick<PanelProps, "project" | "set" | "issues">) {
  const constraints = project.constraints ?? [];
  const change = (index: number, constraint: Constraint) => set({ ...project, constraints: replaceAt(constraints, index, constraint) });
  const at = (side: string) => issues.filter((issue) => issue.where === `constraint.${i}.${side}`);
  const left = useWritten({
    what: `the left side of constraint ${i}`, base: "constraint", label: "Left side", source: c.left, project, issues: at("left"), className: "grow",
    write: (source, functions = project.functions, now) => set({ ...project, functions: optional(functions ?? ""), constraints: replaceAt(constraints, i, { ...c, left: source }) }, undefined, now),
  });
        return (
          <Item
            key={i} heading={`Constraint, ${OP_HEADING[c.op] ?? c.op}${c.enabled === false ? " (off, not checked)" : ""}`} removeLabel={`Remove constraint ${c.name}`}
            onRemove={() => (set({ ...project, constraints: removeAt(constraints, i) }, `The constraint "${c.name}" was removed.`), onRemoved())}
          >
            <Problems issues={issues.filter((issue) => issue.where === `constraint.${i}`)} />
            <div className="row">
              <Text label="Name" value={c.name} onChange={(name) => change(i, { ...c, name })} />
              <Text label="Unit" optional value={c.unit} className="narrow" onChange={(unit) => change(i, { ...c, unit: optional(unit) })} />
            </div>
            {left.choice}
            {left.way === "code" && left.field}
            <div className="row">
              {left.way !== "code" && left.field}
              <Field label="Comparison" className="narrow">
                {(tie) => (
                  <Select
                    {...tie} value={c.op} options={COMPARISONS}
                    onChange={(op) => {
                      // only "equal to" can have a tolerance, and the project is refused when another comparison keeps one
                      const { tolerance, relative_tolerance, ...rest } = c;
                      change(i, { ...rest, op: op as Constraint["op"] });
                    }}
                  />
                )}
              </Field>
              <CodeText
                label="Right side" mode="line" project={project} value={c.right} issues={at("right")} className="grow" onChange={(right) => change(i, { ...c, right })}
                onSnippet={(right, snippet) => set({ ...project, functions: withSnippet(project.functions ?? "", snippet), constraints: replaceAt(constraints, i, { ...c, right }) })}
              />
            </div>
            {/* the list starts again when a constraint is added or removed, because the places of the others change */}
            {c.op === "==" && <Tolerance key={constraints.length} c={c} change={(next) => change(i, next)} />}
            <CheckField
              label="Enabled" checked={c.enabled !== false}
              hint="Clear the box to turn the constraint off without removing it. Runs and the candidate test then skip it, and results say so."
              onChange={(on) => {
                // a constraint that is on has no field for it in the project file
                const { enabled, ...rest } = c;
                change(i, on ? rest : { ...rest, enabled: false });
              }}
            />
          </Item>
        );
}

export function FunctionsPanel(props: PanelProps) {
  const { project, set, issues, go } = props;
  const names = defNames(project.functions);
  // The functions that the objective and the constraints are written as are shown under the others, to be read, and are changed on their own pages (S6.1).
  // The project file does not change: they stay among its functions.
  const written = writtenOn(project), helpers = helpersOf(project.functions ?? "", written);
  // What the editor sent last. The stored text joins it with the written functions and may end in other blank lines, so the
  // editor keeps its own text while the two agree but for those: a text it did not send would replace its content and move the caret.
  const [typed, setTyped] = useState<string>();
  const shownText = !written.length ? project.functions ?? "" : typed !== undefined && typed.trimEnd() === helpers.text.trimEnd() ? typed : helpers.text;
  const own = issues.filter((i) => i.where === "functions");
  const store = (text: string) => set({ ...project, functions: joinFunctions(text, written) });
  // Renames are offered for the functions in the editor, by their place there. Every function of the project still claims its name.
  const shownNames = defNames(shownText);
  const renames = useRenames(props, names);
  // A function is renamed in the text itself, so each function has its own old name, by its place in the text.
  // That holds only while the text has as many functions as when it took the focus: after one was added or
  // deleted the places no longer say which function is which, and nothing is offered.
  const fields: [string, string][] = [...shownNames.map((name, n): [string, string] => [`function.${n}`, name]), ["function.count", String(shownNames.length)]];
  const same = renames.was["function.count"] === String(shownNames.length);
  const offers = same ? shownNames.map((name, n) => renames.offer(`function.${n}`, name, "function")).filter(Boolean) : [];
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="square-function">Functions</Heading>
      <p className="lead">
        Helper functions for logic that one expression cannot hold. They are written in a part of Python: names, <code>if</code>,{" "}
        <code>for</code> and <code>while</code> loops, comprehensions, and lists that the function builds and changes. A function gets the variables it needs as arguments, and positions start at 0.
        The objective, a constraint or a later function then calls it by its name, for example <code>excess(x, 10)</code> where <code>x</code> is a list.
      </p>
      <p><LanguageGuide /></p>
      <CodeText
        label="Function definitions" mode="program" rows={14} project={project} value={shownText} className="wide"
        issues={written.length ? own.map((i) => ({ ...i, line: i.line === undefined ? undefined : helpers.line(i.line) })) : own}
        hint={offers.length ? offers.map((offer, n) => <span key={n}>{offer} </span>) : undefined}
        onFocus={() => (same ? renames.focus(fields, "function") : renames.reset(fields))}
        onChange={(functions) => (written.length ? (setTyped(functions), store(functions)) : set({ ...project, functions: optional(functions) }))}
        snippetFunction onSnippet={(functions) => (written.length ? (setTyped(functions), store(functions)) : set({ ...project, functions: optional(functions) }))}
      />
      {/* only while there is nothing: a start that works, so that the part does not open as an empty box */}
      {shownText.trim() === "" && (
        <p><button type="button" className="btn btn-secondary" onClick={() => (written.length ? store(EXAMPLE_FUNCTION) : set({ ...project, functions: EXAMPLE_FUNCTION }))}><Icon name="plus" />Insert an example</button></p>
      )}
      {written.map((w) => (
        <section key={w.block.name}>
          <div className="item-head">
            <h4 className="item-title">Written on {w.owner}</h4>
            <button type="button" className="btn btn-quiet btn-compact" onClick={() => go(w.page)}>Open {w.owner}<Icon name="chevron-right" /></button>
          </div>
          <Sample code={w.block.text.trimEnd()} />
          <p className="hint">The Python code of {w.owner === "Objective" ? "the objective" : `the left side of ${w.owner.replace(/^Constraint/, "constraint")}`}. It is read only here: change it, or switch back to an expression, on its own page.</p>
        </section>
      ))}
    </section>
  );
}

// The drawing

const DRAWINGS = [
  { value: "", label: "No visualization" }, { value: "route", label: "A route through points" },
  { value: "routes", label: "Several routes from one depot" },
  { value: "line", label: "A fitted line over data points" }, { value: "selection", label: "Which items are chosen" },
  { value: "gantt", label: "A schedule of jobs on machines" }, { value: "bins", label: "Items packed into groups" },
  { value: "graph", label: "A graph with a color for each node" }, { value: "weights", label: "The share of each item" },
  { value: "assignment", label: "Which column each row is given" }, { value: "facility", label: "Open sites and their customers on a map" },
];

export function ViewPanel({ project, set, issues }: PanelProps) {
  const view = project.view as (View & Record<string, any>) | undefined;
  const columns = columnsOf(project).map((c) => c.name);
  const orderings = project.variables.filter((v) => v.type === "permutation").map((v) => v.name);
  const choices = optionsFor(project, "yes-no-variable");
  const groups = optionsFor(project, "groups-variable");
  const matrices = optionsFor(project, "matrix");
  const dims = (v: Project["variables"][number]) => ("shape" in v && Array.isArray(v.shape) ? v.shape.length : 0);
  const wholes = project.variables.filter((v) => v.type === "integer" && dims(v) === 1).map((v) => v.name);
  const decimals = project.variables.filter((v) => (v.type === "real" || v.type === "fixed_sum") && dims(v) === 1).map((v) => v.name);
  const unordered = [...groups, ...project.variables.filter((v) => v.type === "binary_partition").map((v) => v.name)];
  const constants = (project.data ?? []).filter((t) => t.kind === "number").map((t) => t.name);
  // The table of distances is optional. With one, the drawing gives the length that the table gives.
  const distance = (rows: string) => (
    <Pick
      label="Table of distances" value={view?.distance} options={optionsFor(project, "matrix")} none="None, show no length"
      hint={`A square table with a row and a column for every ${rows}. The drawing then gives the length of each route from it.`}
      onChange={(table) => change({ distance: optional(table) })}
    />
  );
  const start = (kind: string): View | undefined =>
    kind === "route" ? { kind, variable: orderings[0] ?? "", x: columns[0] ?? "", y: columns[1] ?? columns[0] ?? "" }
    : kind === "routes" ? { kind, variable: groups[0] ?? "", x: columns[0] ?? "", y: columns[1] ?? columns[0] ?? "", depot: 0 }
    : kind === "line" ? { kind, x: columns[0] ?? "", y: columns[1] ?? columns[0] ?? "", expression: "" }
    : kind === "selection" ? { kind, variable: choices[0] ?? "" }
    : kind === "gantt" ? { kind, variable: orderings[0] ?? "", time: matrices[0] ?? "", machine: matrices[1] ?? matrices[0] ?? "" }
    : kind === "bins" ? { kind, variable: unordered[0] ?? "", size: columns[0] ?? "" }
    : kind === "graph" ? { kind, variable: wholes[0] ?? "", adjacency: matrices[0] ?? "" }
    : kind === "weights" ? { kind, variable: decimals[0] ?? "" }
    : kind === "assignment" ? { kind, variable: orderings[0] ?? "" }
    : kind === "facility" ? { kind, variable: choices[0] ?? "", x: columns[0] ?? "", y: columns[1] ?? columns[0] ?? "", customer_x: columns[2] ?? columns[0] ?? "", customer_y: columns[3] ?? columns[1] ?? columns[0] ?? "" }
    : undefined;
  const change = (next: object) => set({ ...project, view: { ...view, ...next } as View });
  return (
    <section aria-labelledby="panel-heading">
      <Heading icon="route">Solution Visualization</Heading>
      <p className="lead">A visualization shows a solution as a picture, while a run improves it and in its result. Without one, a solution is shown as a table.</p>
      <Field label="What to draw">
        {(tie) => <Select {...tie} value={view?.kind ?? ""} options={DRAWINGS} onChange={(kind) => set({ ...project, view: start(kind) }, kind === "" ? "The solution visualization was removed." : undefined)} />}
      </Field>
      <Problems issues={issues.filter((i) => i.where === "view" && !i.line)} />
      {view?.kind === "route" && (
        <div className="row">
          <Pick label="Ordering variable" value={view.variable} options={orderings} onChange={(variable) => change({ variable })} />
          <Pick label="Column with the x position" value={view.x} options={columns} onChange={(x) => change({ x })} />
          <Pick label="Column with the y position" value={view.y} options={columns} onChange={(y) => change({ y })} />
          {distance("row of the two columns")}
        </div>
      )}
      {view?.kind === "routes" && (
        <>
          <p className="hint">Every group is drawn as one route from the depot and back. The two columns hold the depot in one row and the items in the other rows, in their order.</p>
          <div className="row">
            <Pick label="Ordered groups variable" value={view.variable} options={groups} onChange={(variable) => change({ variable })} />
            <Pick label="Column with the x position" value={view.x} options={columns} onChange={(x) => change({ x })} />
            <Pick label="Column with the y position" value={view.y} options={columns} onChange={(y) => change({ y })} />
            <Field label="Row of the depot" className="narrow" hint="Rows start at 0.">
              {(tie) => <Num {...tie} value={view.depot} onChange={(depot) => change({ depot })} />}
            </Field>
            {distance("row of the two columns, the depot included")}
            <Pick
              label="Column with the demand" value={view.demand} options={columns} none="None, show no load"
              hint="One value for each item, or one for each row with the depot. The drawing then gives the load of each route, in the unit of the column."
              onChange={(demand) => change({ demand: optional(demand) })}
            />
          </div>
        </>
      )}
      {view?.kind === "line" && (
        <>
          <div className="row">
            <Pick label="Column along the bottom (x)" value={view.x} options={columns} onChange={(x) => change({ x })} />
            <Pick label="Column up the side (y)" value={view.y} options={columns} onChange={(y) => change({ y })} />
          </div>
          <CodeText
            label="Expression of the line" mode="line" project={project} className="wide" value={view.expression} issues={issues.filter((i) => i.where === "view" && i.line)}
            hint="It gives one value for each row of the x column, for example offset + gain * voltage."
            onChange={(expression) => change({ expression })}
          />
        </>
      )}
      {view?.kind === "selection" && (
        <div className="row">
          <Pick label="Yes or no variable" value={view.variable} options={choices} onChange={(variable) => change({ variable })} />
          <Pick label="Column for the size of each item" value={view.size} options={columns} none="All the same size" onChange={(size) => change({ size: optional(size) })} />
        </div>
      )}
      {view?.kind === "gantt" && (
        <>
          <p className="hint">Operation o of the ordering belongs to job o // machines, and each starts as early as its job and its machine allow. Both tables have a row for each job and a column for each of its operations, in order.</p>
          <div className="row">
            <Pick label="Ordering variable" value={view.variable} options={orderings} onChange={(variable) => change({ variable })} />
            <Pick label="Table of times" value={view.time} options={matrices} onChange={(time) => change({ time })} />
            <Pick label="Table of machines" value={view.machine} options={matrices} hint="The machine of each operation, numbered from 0." onChange={(machine) => change({ machine })} />
          </div>
        </>
      )}
      {view?.kind === "bins" && (
        <div className="row">
          <Pick label="Groups variable" value={view.variable} options={unordered} onChange={(variable) => change({ variable })} />
          <Pick label="Column with the size of each item" value={view.size} options={columns} onChange={(size) => change({ size })} />
          <Pick label="Capacity" value={view.capacity} options={constants} none="None, draw no line" hint="A number of the data. Each group is drawn against it." onChange={(capacity) => change({ capacity: optional(capacity) })} />
        </div>
      )}
      {view?.kind === "graph" && (
        <div className="row">
          <Pick label="Whole number variable" value={view.variable} options={wholes} hint="The color of each node." onChange={(variable) => change({ variable })} />
          <Pick label="Table of edges" value={view.adjacency} options={matrices} hint="A square table: a value other than 0 joins row i and column j." onChange={(adjacency) => change({ adjacency })} />
          {/* the positions are both given or both left out, so clearing one clears the other */}
          <Pick label="Column with the x position" value={view.x} options={columns} none="None, place the nodes on a circle" onChange={(x) => change(x ? { x, y: view.y ?? x } : { x: undefined, y: undefined })} />
          <Pick label="Column with the y position" value={view.y} options={columns} none="None, place the nodes on a circle" onChange={(y) => change(y ? { y, x: view.x ?? y } : { x: undefined, y: undefined })} />
        </div>
      )}
      {view?.kind === "weights" && (
        <div className="row">
          <Pick label="Decimal number variable" value={view.variable} options={decimals} hint="Each value is drawn as its share of the sum of all of them." onChange={(variable) => change({ variable })} />
        </div>
      )}
      {view?.kind === "assignment" && (
        <div className="row">
          <Pick label="Ordering variable" value={view.variable} options={orderings} hint="Position i is row i, and its value is the column it is given." onChange={(variable) => change({ variable })} />
          <Pick label="Table of costs" value={view.cost} options={matrices} none="None, show no cost" onChange={(cost) => change({ cost: optional(cost) })} />
        </div>
      )}
      {view?.kind === "facility" && (
        <div className="row">
          <Pick label="Yes or no variable" value={view.variable} options={choices} hint="1 opens a site." onChange={(variable) => change({ variable })} />
          <Pick label="Column with the x position of each site" value={view.x} options={columns} onChange={(x) => change({ x })} />
          <Pick label="Column with the y position of each site" value={view.y} options={columns} onChange={(y) => change({ y })} />
          <Pick label="Column with the x position of each customer" value={view.customer_x} options={columns} onChange={(customer_x) => change({ customer_x })} />
          <Pick label="Column with the y position of each customer" value={view.customer_y} options={columns} onChange={(customer_y) => change({ customer_y })} />
          <Pick
            label="Table of distances" value={view.distance} options={matrices} none="None, use straight lines"
            hint="A row for each customer and a column for each site. It decides which open site is nearest, as the objective does."
            onChange={(distance) => change({ distance: optional(distance) })}
          />
        </div>
      )}
    </section>
  );
}
