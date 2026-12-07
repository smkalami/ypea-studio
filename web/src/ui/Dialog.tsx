// The dialogs of the app, on the modal dialog element of the browser: the page behind is
// inert, Tab stays inside, Escape closes, and the focus returns to the control that opened it.
// A click outside closes too, except in a dialog that asks for a confirmation (owner feedback F70).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Field } from "./fields.tsx";
import { Icon, type IconName } from "./Icon.tsx";

/**
 * A modal dialog that is open while it is rendered. `onClose` is called after it has closed, however that happened.
 * The heading stays in place and only the body scrolls. `closable` adds a Close button beside the heading, for a
 * dialog of choices that has no Cancel of its own at the end. `outside` false keeps it open on a click outside.
 */
export function Dialog({ heading, onClose, closable, outside = true, children }: { heading: string; onClose: () => void; closable?: boolean; outside?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  /** Whether the pointer went down outside the box, so that a selection dragged out of a field does not close it. */
  const downOutside = useRef(false);
  const isOutside = (event: { clientX: number; clientY: number }) => {
    const box = ref.current!.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.showModal();
    // The browser gives the focus back when the dialog closes. A dialog that is taken away while open does not close, so it is done here.
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref} className="dialog" aria-labelledby={id} onClose={onClose}
      onPointerDown={(event) => (downOutside.current = event.target === ref.current && isOutside(event))}
      onClick={(event) => outside && downOutside.current && event.target === ref.current && isOutside(event) && ref.current!.close()}
    >
      <div className="dialog-head">
        <h2 id={id}>{heading}</h2>
        {closable && <button type="button" className="btn btn-quiet btn-icon btn-compact" aria-label="Close" data-tip="Close" onClick={() => ref.current?.close()}><Icon name="x" /></button>}
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

/** One choice of a picker: an icon, a name in bold and a short description under it. */
export interface Choice {
  value: string;
  icon: IconName;
  title: string;
  text: ReactNode;
  /** A short mark beside the title, such as "Common first choice". */
  badge?: string;
  /** Shown under the text, such as the code of a snippet. A screen reader hears the text and not this. */
  preview?: ReactNode;
  /** More words that the search finds the choice by. */
  words?: string;
}

/**
 * A dialog to browse choices on cards, in groups that each have a title and a sentence. A click
 * on a card calls `onPick` and closes the dialog. `value` marks the current choice. With `search`,
 * the label of a search field that keeps the cards having every word typed.
 */
export function PickerDialog({ heading, groups, value, onPick, onClose, search, intro }: {
  heading: string; groups: { title?: string; text?: string; choices: Choice[] }[]; value?: string; onPick: (value: string) => void; onClose: () => void;
  search?: string; intro?: ReactNode;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  // after the dialog's own effect, which opens it and would give the focus to Close
  useEffect(() => searchField.current?.focus(), []);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups
    .map((group) => ({ ...group, choices: group.choices.filter((c) => words.every((w) => `${c.title} ${typeof c.text === "string" ? c.text : ""} ${c.words ?? ""}`.toLowerCase().includes(w))) }))
    .filter((group) => group.choices.length > 0);
  return (
    <Dialog heading={heading} onClose={onClose} closable>
      <form method="dialog" className="picker" onSubmit={(event) => event.preventDefault()}>
        {intro}
        {search && (
          <Field label={search}>
            {(tie) => <input {...tie} ref={searchField} type="search" className="input" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />}
          </Field>
        )}
        {shown.length === 0 && <p className="empty" role="status">Nothing matches the search.</p>}
        {shown.map((group, g) => (
          <section key={group.title ?? g} aria-label={group.title}>
            {group.title && <h3>{group.title}</h3>}
            {group.text && <p className="hint">{group.text}</p>}
            <ul className="cards choices">
              {group.choices.map((choice) => (
                <li key={choice.value} className={choice.value === value ? "card is-chosen" : "card"}>
                  {/* closed here, not by the form: a pick may take the dialog away before a submission of the form could close it */}
                  <button
                    type="button" className="card-link" aria-describedby={`${id}-${choice.value}`} aria-current={choice.value === value ? "true" : undefined}
                    onClick={(event) => {
                      const dialog = event.currentTarget.closest("dialog");
                      if (choice.value !== value) onPick(choice.value);
                      dialog?.close();
                    }}
                  >
                    <Icon name={choice.icon} /><span className="card-title">{choice.title}</span>{choice.badge && <span className="badge">{choice.badge}</span>}
                  </button>
                  <span className="card-text" id={`${id}-${choice.value}`}>{choice.text}</span>
                  {choice.preview}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </form>
    </Dialog>
  );
}

/** Asks before something is deleted. Cancel comes first, so it has the focus when the dialog opens. `children` come after the sentence, for a list. */
export function ConfirmDialog({ heading, body, action, onDone, children }: { heading: string; body: ReactNode; action: string; onDone: (confirmed: boolean) => void; children?: ReactNode }) {
  const confirmed = useRef(false);
  return (
    <Dialog heading={heading} onClose={() => onDone(confirmed.current)} outside={false}>
      <p>{body}</p>
      {children}
      <form method="dialog" className="dialog-actions">
        <button className="btn btn-quiet">Cancel</button>
        <button className="btn btn-danger" onClick={() => (confirmed.current = true)}>{action}</button>
      </form>
    </Dialog>
  );
}

/** Asks for a name. An empty name is refused next to the field, and the dialog stays open. */
export function NameDialog({ heading, label, initial, action, onDone }: { heading: string; label: string; initial: string; action: string; onDone: (name?: string) => void }) {
  const [text, setText] = useState(initial);
  const [refused, setRefused] = useState(false);
  const accepted = useRef(false);
  return (
    <Dialog heading={heading} onClose={() => onDone(accepted.current ? text.trim() : undefined)} outside={text === initial}>
      <form
        method="dialog"
        onSubmit={(event) => {
          accepted.current = text.trim() !== "";
          if (accepted.current) return;
          event.preventDefault();
          setRefused(true);
          event.currentTarget.querySelector("input")?.focus();
        }}
      >
        <Field label={label} issues={refused && text.trim() === "" ? [{ where: "", message: "Type a name." }] : []}>
          {(tie) => <input {...tie} type="text" className="input" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} />}
        </Field>
        <div className="dialog-actions">
          <button type="button" className="btn btn-quiet" onClick={(event) => event.currentTarget.closest("dialog")?.close()}>Cancel</button>
          <button className="btn btn-primary">{action}</button>
        </div>
      </form>
    </Dialog>
  );
}
