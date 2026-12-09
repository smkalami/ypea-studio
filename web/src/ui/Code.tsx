// A field for code. It is a plain text field at first, and becomes the code editor when the
// editor's script has loaded. When that script does not load, the plain field stays and works.

import { type CSSProperties, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CodeMode, Editor, Names } from "../editor/editor.ts";
import type { Issue } from "../protocol.ts";
import { SNIPPET_GROUPS, SNIPPETS, type Snippet } from "../snippets.ts";
import { PickerDialog } from "./Dialog.tsx";
import { ReadOnly, type Tie } from "./fields.tsx";
import { Icon, type IconName } from "./Icon.tsx";

type Loaded = typeof import("../editor/editor.ts");
let loaded: Loaded | undefined;
let loading: Promise<Loaded> | undefined;
/** The editor's script, fetched once. After a failure the next code field tries again. */
const load = () => (loading ??= import("../editor/editor.ts").then((module) => (loaded = module), (error) => {
  loading = undefined;
  throw error;
}));

/** Code that is shown and not edited, with the colors of the editor. It is plain text until the editor's script has loaded. */
export function Sample({ code }: { code: string }) {
  const [module, setModule] = useState(loaded);
  useEffect(() => {
    if (!module) load().then(setModule, () => undefined);
  }, [module]);
  return <pre className="sample">{module ? module.highlight(code).map((piece, n) => (piece.className ? <span key={n} className={piece.className}>{piece.text}</span> : piece.text)) : code}</pre>;
}

interface CodeProps {
  /** From the Field around it: the id, the hint and the problems. The label has the id `${tie.id}-label`. */
  tie: Tie;
  value: string;
  onChange: (value: string) => void;
  mode: CodeMode;
  /** The names of the project that the text may use, for completion. */
  names: Names;
  /** The problems of this text. One that names a line marks that line in the editor. */
  issues?: Issue[];
  /** The least number of lines the field shows. */
  rows?: number;
  onFocus?: () => void;
  /**
   * Offers "Insert Snippet": the snippet's call goes in at the cursor, or with `snippetFunction` the function itself. This is called
   * in place of `onChange` for that one change, so that the page can add the function to the project in the same change.
   */
  onSnippet?: (value: string, snippet: Snippet) => void;
  snippetFunction?: boolean;
}

const GROUP_ICONS: Record<string, IconName> = {
  "Distances and Routes": "route", "Assignments and Schedules": "chart-gantt", "Penalties and Constraints": "scale",
  "Statistics and Fitting": "chart-spline", "Packing and Selection": "backpack", "General Helpers": "wrench",
};
const SNIPPET_CHOICES = SNIPPET_GROUPS.map((group) => ({
  title: group,
  choices: SNIPPETS.filter((s) => s.group === group).map((s) => ({
    value: s.id, icon: GROUP_ICONS[group], title: s.title, text: s.text, words: `${s.id} ${s.code}`,
    preview: <><Sample code={s.code} /><span className="card-text">Use it as <code>{s.call}</code></span></>,
  })),
}));

export function Code({ tie, value, onChange, mode, names, issues = [], rows = 1, onFocus, onSnippet, snippetFunction }: CodeProps) {
  const [module, setModule] = useState(loaded);
  const readOnly = useContext(ReadOnly);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor>(undefined);
  /** The plain field had the focus when the editor arrived: the place of its caret, to carry over. */
  const carried = useRef<{ anchor: number; head: number }>(undefined);
  /** Values that the editor reported and that have not come back as `value` yet. */
  const sent = useRef<string[]>([]);
  const latest = useRef({ value, names, onChange, onSnippet });
  latest.current = { value, names, onChange, onSnippet };
  const [choosing, setChoosing] = useState(false);
  /** The snippet picked in the dialog, inserted when the dialog has closed and given the focus back. */
  const picked = useRef<Snippet>(undefined);
  /** The snippet whose insertion the editor is reporting. */
  const inserting = useRef<Snippet>(undefined);
  const describedBy = [tie["aria-describedby"], module && mode === "program" ? `${tie.id}-keys` : ""].filter(Boolean).join(" ");
  const attributes = () => ({
    id: tie.id, "aria-labelledby": `${tie.id}-label`,
    ...(describedBy ? { "aria-describedby": describedBy } : {}), ...(tie["aria-invalid"] ? { "aria-invalid": "true" } : {}),
    ...(readOnly ? { "aria-readonly": "true" } : {}),
  });

  useEffect(() => {
    if (module) return;
    let here = true;
    load().then((next) => {
      if (!here) return;
      const plain = document.getElementById(tie.id) as HTMLTextAreaElement | HTMLInputElement | null;
      if (plain && plain === document.activeElement) carried.current = { anchor: plain.selectionStart ?? 0, head: plain.selectionEnd ?? 0 };
      // at once, so that no key can fall between reading the caret of the plain field and the editor taking its place
      flushSync(() => setModule(next));
    }, () => {});
    return () => { here = false; };
  }, [module, tie.id]);

  useLayoutEffect(() => {
    if (!module) return;
    const made = module.mount({
      parent: host.current!, value: latest.current.value, mode, attributes: attributes(), names: () => latest.current.names, readOnly,
      onChange(next) {
        sent.current.push(next);
        const snippet = inserting.current;
        inserting.current = undefined;
        if (snippet && latest.current.onSnippet) latest.current.onSnippet(next, snippet);
        else latest.current.onChange(next);
      },
    });
    editor.current = made;
    if (carried.current) made.focus(carried.current);
    carried.current = undefined;
    // a label names the editor but cannot give it the focus by itself, as it does for a plain field
    const label = document.getElementById(`${tie.id}-label`), toEditor = () => made.focus();
    label?.addEventListener("click", toEditor);
    return () => {
      label?.removeEventListener("click", toEditor);
      editor.current = undefined;
      made.destroy();
    };
  }, [module, mode, tie.id]);

  // A value that the editor itself reported is already in it. Any other value came from outside
  // (an undo of the project, a rename, a preset) and replaces the text.
  useEffect(() => {
    const at = sent.current.indexOf(value);
    if (at >= 0) sent.current.splice(0, at + 1);
    else {
      sent.current = [];
      editor.current?.set(value);
    }
  }, [value, module]);
  useEffect(() => {
    editor.current?.readOnly(readOnly);
    editor.current?.attributes(attributes());
  }, [describedBy, tie["aria-invalid"], module, readOnly]);
  const lines = issues.flatMap((issue) => (issue.line ? [issue.line] : [])).join(",");
  // after the value, so that the lines are those of the text as it now is
  useEffect(() => editor.current?.problems(lines ? lines.split(",").map(Number) : []), [lines, value, module]);

  if (!module) {
    const plain = { ...tie, spellCheck: false, autoComplete: "off", value, onFocus, readOnly };
    return mode === "line"
      ? <input {...plain} type="text" className="input code" onChange={(event) => onChange(event.target.value)} />
      : <textarea {...plain} className="textarea code" rows={rows} onChange={(event) => onChange(event.target.value)} />;
  }
  return (
    <>
      <div ref={host} className="code-editor" style={{ "--rows": rows } as CSSProperties} onFocus={onFocus} />
      {mode === "program" && <p className="hint" id={`${tie.id}-keys`}>Tab indents a line here. To leave the editor with the keyboard, press Escape and then Tab.</p>}
      {onSnippet && !readOnly && (
        <p><button type="button" className="btn btn-quiet btn-compact" onClick={() => setChoosing(true)}><Icon name="square-function" />Insert Snippet</button></p>
      )}
      {choosing && (
        <PickerDialog
          heading="Insert Snippet" groups={SNIPPET_CHOICES} search="Search the snippets by word"
          intro={<p className="hint">{snippetFunction
            ? "The function goes in at the cursor. Change its names and its arguments to fit your project."
            : "Its call goes in at the cursor, and the function is added to Functions. Change the names in the call to those of your project."}</p>}
          onPick={(id) => (picked.current = SNIPPETS.find((s) => s.id === id))}
          onClose={() => {
            setChoosing(false);
            const snippet = picked.current;
            picked.current = undefined;
            if (!snippet || !editor.current) return;
            inserting.current = snippet;
            editor.current.insert(snippetFunction ? snippet.code : snippet.call, snippetFunction);
            // nothing changed, for example a line field that refused the text: the next change is typed
            inserting.current = undefined;
          }}
        />
      )}
    </>
  );
}
