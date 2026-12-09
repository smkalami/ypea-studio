// The code editor: CodeMirror with Python colors, line numbers, automatic indentation, matching
// brackets and completion of the names a text may use. Nothing here is in the main script.
// ui/Code.tsx loads this file when the first code field is shown, and shows a plain field
// until then. The colors are in styles/components.css, from the tokens.

import { autocompletion, closeBrackets, closeBracketsKeymap, closeCompletion, completionStatus, type Completion, type CompletionContext, completionKeymap, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { localCompletionSource, python, pythonLanguage } from "@codemirror/lang-python";
import { bracketMatching, indentOnInput, indentUnit, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { Compartment, EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { BUILTINS, OPS } from "../../../engine/lang/check.ts";
import "../styles/editor.css";

/**
 * What a code field holds. "line" is one expression on one line (a side of a constraint),
 * "lines" is one expression that may go over several lines (the objective), and "program" is
 * the function definitions, where Tab indents.
 */
export type CodeMode = "line" | "lines" | "program";

/** The names of the project that the text may use. */
export interface Names {
  variables: string[];
  data: string[];
  functions: string[];
}

export interface EditorOptions {
  parent: HTMLElement;
  value: string;
  mode: CodeMode;
  /** The attributes of the element that takes the focus: its id and what ties it to its label, hint and problems. */
  attributes: Record<string, string>;
  /** Read at each completion, so that it always gives the project as it is now. */
  names: () => Names;
  onChange: (value: string) => void;
  /** No change by key, paste or command, while the text can still be read, selected and copied (decision 73). */
  readOnly?: boolean;
}

export interface Editor {
  /** Shows a value that came from outside: an undo of the project, a rename, a preset. It is not reported back. */
  set(value: string): void;
  attributes(attributes: Record<string, string>): void;
  /** Marks the lines that a problem names. Lines count from 1, and a line the text does not have is left out. */
  problems(lines: number[]): void;
  focus(selection?: { anchor: number; head: number }): void;
  /** Puts text in place of the selection, as one change and one step of Undo. A `block` (function definitions) goes on lines of its own, with a blank line around it. */
  insert(text: string, block?: boolean): void;
  readOnly(on: boolean): void;
  destroy(): void;
}

const words = (list: string[], type: string, detail?: string): Completion[] => list.map((label) => ({ label, type, detail }));
// the language itself gives both lists, so a name it does not know is never offered
const OPS_OPTIONS = [...OPS].map(([label, entry]): Completion => ({ label, type: entry.value === undefined ? "function" : "constant" }));
// np.<name> offers only the names that NumPy means the same way
const NP_OPTIONS = OPS_OPTIONS.filter((option) => !OPS.get(option.label)!.notNp);
const FIXED = [...words([...BUILTINS.keys()], "function"), ...words(["ops", "np"], "namespace"), ...words(["and", "or", "not", "True", "False", "if", "else", "for", "in"], "keyword")];
const STATEMENTS = words(["def", "return", "elif", "while", "break", "continue", "pass"], "keyword");

function completions(mode: CodeMode, names: () => Names) {
  return (context: CompletionContext): CompletionResult | null => {
    if (syntaxTree(context.state).resolveInner(context.pos, -1).name === "Comment") return null;
    const member = context.matchBefore(/\b(?:ops|np)\.\w*$/);
    if (member) return { from: member.from + member.text.indexOf(".") + 1, options: member.text.startsWith("np") ? NP_OPTIONS : OPS_OPTIONS, validFor: /^\w*$/ };
    // no other name has members, and a number is not the start of a name
    if (context.matchBefore(/\.\w*$/) || context.matchBefore(/\b\d\w*$/)) return null;
    const word = context.matchBefore(/\w+$/);
    if (!word && !context.explicit) return null;
    const { variables, data, functions } = names();
    // A function cannot see the variables. Its own names and the functions before it come from the text itself.
    const own = mode === "program"
      ? [...words(data, "variable", "data"), ...STATEMENTS]
      : [...words(variables, "variable", "variable"), ...words(data, "variable", "data"), ...words(functions, "function", "function")];
    return { from: word ? word.from : context.pos, options: [...own, ...FIXED], validFor: /^\w*$/ };
  };
}

const setProblems = StateEffect.define<number[]>();
const problemLine = Decoration.line({ class: "cm-problem-line" });
/** The marked lines. They move with the text until the next check of the project says where the problems are. */
const problemLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setProblems)) continue;
      const lines = [...new Set(effect.value)].filter((n) => Number.isInteger(n) && n >= 1 && n <= tr.state.doc.lines).sort((a, b) => a - b);
      return Decoration.set(lines.map((n) => problemLine.range(tr.state.doc.line(n).from)));
    }
    return marks.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Code that is only shown, cut into pieces with the classes that color them in the editor. */
export function highlight(code: string): { text: string; className: string }[] {
  const out: { text: string; className: string }[] = [];
  let at = 0;
  highlightTree(pythonLanguage.parser.parse(code), classHighlighter, (from, to, className) => {
    if (from > at) out.push({ text: code.slice(at, from), className: "" });
    out.push({ text: code.slice(from, to), className });
    at = to;
  });
  if (at < code.length) out.push({ text: code.slice(at), className: "" });
  return out;
}

export function mount({ parent, value, mode, attributes, names, onChange, readOnly = false }: EditorOptions): Editor {
  let shown = attributes, locked = readOnly;
  const lock = new Compartment();
  const extensions: Extension[] = [
    lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), history(), bracketMatching(), closeBrackets(), indentOnInput(),
    // the language refuses a tab in indentation
    indentUnit.of("    "),
    EditorView.lineWrapping,
    python(),
    syntaxHighlighting(classHighlighter),
    // only the names of the language and of the project: Python's own, such as print, would be refused
    autocompletion({ override: mode === "program" ? [completions(mode, names), localCompletionSource] : [completions(mode, names)], icons: false }),
    problemLines,
    // Tab indents only where code has blocks. Everywhere else it moves on to the next field.
    keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...(mode === "program" ? [indentWithTab] : []), ...defaultKeymap]),
    // a field that holds one line takes no second one, by key or by paste. A text that already has more keeps them.
    ...(mode === "line" ? [EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > Math.max(1, tr.startState.doc.lines) ? [] : tr))] : []),
    // Typed text that replaces a selection of several lines: left to the browser, Chrome keeps the last line
    // break and the text ends with an empty line. So the editor makes that one replacement itself.
    EditorView.domEventHandlers({
      beforeinput(event, view) {
        const { main } = view.state.selection, { doc } = view.state;
        if (event.inputType !== "insertText" || event.data === null || view.composing || doc.lineAt(main.from).number === doc.lineAt(main.to).number) return false;
        event.preventDefault();
        view.dispatch(view.state.replaceSelection(event.data), { userEvent: "input.type", scrollIntoView: true });
        return true;
      },
    }),        EditorView.contentAttributes.of(() => shown),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(update.state.doc.toString());
      // Completions are looked up 100 ms after typing, and a list that arrives after the focus has left would stay
      // open over the page (CodeMirror closes it on blur only when it is already shown). So it is closed then.
      if (!update.view.hasFocus && completionStatus(update.state) === "active" && completionStatus(update.startState) !== "active") setTimeout(() => update.view.hasFocus || closeCompletion(update.view));
    }),
  ];
  // a new state keeps whether the editor is read only
  const stateOf = (doc: string) => EditorState.create({ doc, extensions: [...extensions, lock.of(EditorState.readOnly.of(locked))] });
  const view = new EditorView({ parent, state: stateOf(value) });
  return {
    set(next) {
      if (next === view.state.doc.toString()) return;
      // A new state, so that the editor's own undo starts again: its older steps belong to a text that is gone,
      // and one of them could bring back what the undo of the project has already brought back.
      view.setState(stateOf(next));
    },
    attributes(next) {
      shown = next;
      // an empty transaction makes the editor read its attributes again
      view.dispatch({});
    },
    problems: (lines) => view.dispatch({ effects: setProblems.of(lines) }),
    focus(selection) {
      const end = view.state.doc.length;
      if (selection) view.dispatch({ selection: { anchor: Math.min(selection.anchor, end), head: Math.min(selection.head, end) } });
      view.focus();
    },
    insert(text, block) {
      const { from, to } = view.state.selection.main, { doc } = view.state;
      if (block) {
        const before = doc.sliceString(Math.max(0, from - 2), from), after = doc.sliceString(to, to + 1);
        text = (from === 0 || before === "\n\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n") + text + (to < doc.length && after !== "\n" ? "\n" : "");
      }
      view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
      view.focus();
    },
    readOnly(on) {
      if (on === locked) return;
      locked = on;
      view.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(on)) });
    },
    destroy: () => view.destroy(),
  };
}
