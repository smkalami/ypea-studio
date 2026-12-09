// The form controls every panel uses: a labeled field with its hint and its problems, a
// number field, a choice among names of the project, and the file button.

import { createContext, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import type { Issue } from "../protocol.ts";
import { Checkbox, Select } from "./controls.tsx";
import { Icon } from "./Icon.tsx";
import { numberText, parseNumber } from "./number.ts";

/** True inside Locked: the code editors there are read only too. */
export const ReadOnly = createContext(false);
/**
 * Forms that are read only while `on`: every control inside is disabled, and a code editor is read only (decision 73).
 * The fieldset is always there, so that turning it on or off keeps what the fields hold.
 */
export function Locked({ on, children }: { on: boolean; children: ReactNode }) {
  return <ReadOnly.Provider value={on}><fieldset className="locked" disabled={on}>{children}</fieldset></ReadOnly.Provider>;
}

/** The problems of one part of the editor: its own, and those of the parts inside it. */
export const issuesAt = (issues: Issue[], where: string) => issues.filter((i) => i.where === where || i.where.startsWith(`${where}.`));

export function Problems({ id, issues }: { id?: string; issues: Issue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="problems" id={id}>
      {issues.map((issue, k) => (
        <li key={k}>
          <Icon name="circle-exclamation-point" />
          <span><strong>Problem{issue.line ? ` on line ${issue.line}${issue.column ? `, column ${issue.column}` : ""}` : ""}:</strong> {issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** What a control needs to be tied to its label, its hint and its problems. The label has the id `${id}-label`. */
export interface Tie {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
}

interface FieldProps {
  label: string;
  /** A field that cannot stay empty has a star, and one that may has the word. Fields with a value that is always there have neither. */
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  issues?: Issue[];
  className?: string;
  children: (tie: Tie) => ReactNode;
}

export function Field({ label, required, optional, hint, issues = [], className = "", children }: FieldProps) {
  const id = useId();
  const described = [hint ? `${id}-hint` : "", issues.length ? `${id}-problems` : ""].filter(Boolean).join(" ");
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id} id={`${id}-label`}>
        {label}
        {required && <span className="required" aria-hidden="true" data-tip="Required"> *</span>}
        {optional && <span className="optional"> (optional)</span>}
      </label>
      {children({ id, "aria-describedby": described || undefined, "aria-invalid": issues.length ? true : undefined, "aria-required": required || undefined })}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      <Problems id={`${id}-problems`} issues={issues} />
    </div>
  );
}

/** A check box with its label beside it, and the hint and the problems below. */
export function CheckField({ label, hint, issues = [], checked, onChange }: { label: string; hint?: ReactNode; issues?: Issue[]; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  const described = [hint ? `${id}-hint` : "", issues.length ? `${id}-problems` : ""].filter(Boolean).join(" ");
  return (
    <div className="field setting">
      <label className="check">
        <Checkbox id={id} checked={checked} aria-describedby={described || undefined} aria-invalid={issues.length ? true : undefined} onChange={(event) => onChange(event.target.checked)} />
        {label}
      </label>
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      <Problems id={`${id}-problems`} issues={issues} />
    </div>
  );
}

export { parseNumber };

const keyOf = (value: unknown) => JSON.stringify(value ?? null);

/**
 * A text field for a number. It keeps what is typed, such as "1." on the way to "1.5", with or
 * without thousands separators, and shows the grouped form (20,000) once the field is left.
 */
export function Num(props: { value: unknown; onChange: (value: unknown) => void; list?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "list">) {
  const { value, onChange, list, onBlur, ...rest } = props;
  const [text, setText] = useState(numberText(value, list));
  const [seen, setSeen] = useState(value);
  // The value changed, by typing here or from outside (a preset, another field). The text is
  // replaced only when it no longer says the same as the value. It is compared with the last
  // value seen, because some values, such as a list of one number, do not read back the same.
  if (keyOf(seen) !== keyOf(value)) {
    setSeen(value);
    if (keyOf(parseNumber(text, list)) !== keyOf(value)) setText(numberText(value, list));
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      className="input number"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseNumber(event.target.value, list));
      }}
      onBlur={(event) => {
        // only a number is rewritten: text that the check refuses stays as it was typed
        const read = parseNumber(text, list);
        if (typeof read === "number") setText(numberText(read, list));
        onBlur?.(event);
      }}
      {...rest}
    />
  );
}

/** A choice among names. A stored name that no longer exists stays visible, marked as missing. */
export function Pick(props: { label: string; value: string | undefined; options: string[]; onChange: (value: string) => void; none?: string; issues?: Issue[]; hint?: string }) {
  const { label, value, options, onChange, none, issues, hint } = props;
  const missing = value !== undefined && value !== "" && !options.includes(value);
  const all = [
    ...(none !== undefined || !value ? [{ value: "", label: none ?? "Choose" }] : []),
    ...(missing ? [{ value, label: `${value} (missing)` }] : []),
    ...options.map((option) => ({ value: option, label: option })),
  ];
  return (
    <Field label={label} issues={issues} hint={hint ?? (options.length === 0 && none === undefined ? "Nothing in this project fits here yet." : undefined)}>
      {(tie) => <Select {...tie} value={value ?? ""} options={all} onChange={onChange} />}
    </Field>
  );
}

/**
 * A button that opens the file chooser of the system. The file is used at once, so the name
 * shown under the button is the file that was chosen last. `hint` says what kind of file fits.
 * With `multiple`, several files can be chosen together, and `onFile` gets them all as well.
 */
export function FileButton(props: { label: string; accept: string; id?: string; hint?: string; multiple?: boolean; onFile: (file: File, all: File[]) => void }) {
  const ownId = useId(), id = props.id ?? ownId;
  const [name, setName] = useState("");
  return (
    <div className="file">
      <button type="button" className="btn btn-secondary" aria-describedby={props.hint ? `${id}-hint` : undefined} onClick={() => document.getElementById(id)?.click()}>
        <Icon name="upload" />
        {props.label}
      </button>
      <input
        id={id}
        type="file"
        accept={props.accept}
        multiple={props.multiple}
        hidden
        onChange={(event) => {
          const all = [...(event.target.files ?? [])];
          event.target.value = ""; // so the same file can be chosen again
          if (!all.length) return;
          setName(all.map((f) => f.name).join(", "));
          props.onFile(all[0], all);
        }}
      />
      {props.hint && <p className="hint" id={`${id}-hint`}>{props.hint}</p>}
      {name && <p className="file-name">Chosen: <span>{name}</span></p>}
    </div>
  );
}
