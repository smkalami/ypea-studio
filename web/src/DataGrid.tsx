// A data table as a simple spreadsheet: one cell is selected, typing replaces it, and a block
// copied from a spreadsheet or CSV text is pasted from it on. Only numbers are stored, because
// the project file holds numbers only. Large tables are paged: 50 rows and 20 columns are drawn
// at a time, and moving past the edge of the page turns it.

import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { MAX_DATA_VALUES } from "../../engine/project.ts";
import { type Grid, insertColumn, insertRow, NUMBER, readBlock, removeMatrixColumn, removeRow, sizeOf, tableToCsv, writeCells } from "./csv.ts";
import { count, gridSize, show } from "./draft.ts";
import { saveFile } from "./share.ts";
import { Alert } from "./ui/controls.tsx";
import { Icon } from "./ui/Icon.tsx";

const ROWS = 50, COLUMNS = 20;
const MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-ROWS, 0], PageDown: [ROWS, 0] };
const clamp = (n: number, high: number) => Math.max(0, Math.min(n, high));

interface Props {
  table: Grid;
  /** Unique on the page: the ids of the cells start with it. */
  id: string;
  /** How many values this table may hold, with the data of the other tables. */
  room: number;
  /** A new name for a column that a paste or "Add a column" makes. */
  fresh: () => string;
  /** Stores the changed table. `note` is shown with Undo. */
  onChange: (table: Grid, note?: string) => void;
  /** Set for a vector: the grid keeps its one column, and only rows are added or removed. */
  oneColumn?: boolean;
  /** Set for a table of a tensor: its size comes from the tensor's shape, so no row or column is added or removed here. */
  fixed?: boolean;
}

export function DataGrid({ table, id, room, fresh, onChange, oneColumn, fixed }: Props) {
  const { rows, columns } = sizeOf(table);
  const [at, setAt] = useState({ r: 0, c: 0 });
  // after an Undo or a removal the table may be smaller than the selection
  const r = clamp(at.r, rows - 1), c = clamp(at.c, columns - 1);
  const [editing, setEditing] = useState<{ text: string; error?: string }>();
  const [failure, setFailure] = useState("");
  // set while the field of a cell is open, so that its blur after Enter or Escape does nothing more
  const open = useRef(false);
  const grid = useRef<HTMLTableElement>(null);
  // Firefox fires no copy or paste on an element that cannot be edited, so Ctrl+C and Ctrl+V on the grid
  // go through this hidden field: the browser copies its selected text, or pastes into it and the paste is read here.
  const catcher = useRef<HTMLTextAreaElement>(null);
  const viaCatcher = (text: string) => {
    const box = catcher.current!;
    box.value = text;
    box.focus({ preventScroll: true });
    box.select();
    // the key's own copy or paste comes first, then the focus goes back
    setTimeout(() => document.activeElement === box && grid.current?.focus({ preventScroll: true }));
  };
  const value = (row: number, column: number) => (table.kind === "matrix" ? table.values[row]?.[column] : table.columns[column]?.values[row]);
  const name = (column: number) => (table.kind === "matrix" ? `column ${column}` : table.columns[column].name);
  const top = Math.floor(r / ROWS) * ROWS, left = Math.floor(c / COLUMNS) * COLUMNS;
  const shownRows = Array.from({ length: Math.min(ROWS, rows - top) }, (_, k) => top + k);
  const shownColumns = Array.from({ length: Math.min(COLUMNS, columns - left) }, (_, k) => left + k);
  const cellId = (row: number, column: number) => `${id}-${row}-${column}`;

  // the selected cell stays in view while the keys move it
  useEffect(() => {
    if (document.activeElement === grid.current) document.getElementById(cellId(r, c))?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [r, c]);
  const go = (row: number, column: number) => {
    setAt({ r: clamp(row, rows - 1), c: clamp(column, columns - 1) });
    setFailure("");
  };
  /** Stores a change, unless it would pass the limit of the project's data. The grid has the focus first, so the change is a step of its own in the undo history. */
  const store = (next: Grid, note?: string, focus = true) => {
    const size = sizeOf(next);
    if (fixed && (size.rows !== rows || size.columns !== columns)) {
      setFailure(`This table of the tensor has ${gridSize(rows, columns)}, and this would make it larger. Paste a smaller block, or change the shape of the tensor first. Nothing was changed.`);
      return;
    }
    if (oneColumn && size.columns !== 1) {
      setFailure(`A vector has one column, and this would add more. Paste one column only. Nothing was changed.`);
      return;
    }
    if (size.rows * size.columns > room) {
      setFailure(`The data of a project holds at most ${count(MAX_DATA_VALUES)} values, and this would pass it. Nothing was changed.`);
      return;
    }
    if (focus) grid.current?.focus();
    onChange(next, note);
  };
  // inside a form that is read only (decision 73) the grid is moved in and copied from, never typed or pasted into
  const locked = () => grid.current?.closest("fieldset:disabled") != null;
  const edit = (text: string) => {
    if (rows === 0 || locked()) return;
    open.current = true;
    setEditing({ text });
    setFailure("");
  };
  /** Closes the field of the cell. A number is stored, and the selection moves by `move`. Other text stays open with its error, or is dropped when the field lost the focus. */
  const finish = (move: [number, number] | undefined, focus = true) => {
    if (!open.current || !editing) return;
    const text = editing.text.trim(), error = text === "" ? "A cell needs a number." : NUMBER.test(text) ? "" : `"${text}" is not a number.`;
    if (error && move) return setEditing({ ...editing, error: `${error} Type a number, or press Escape to keep ${show(value(r, c))}.` });
    open.current = false;
    setEditing(undefined);
    if (error) {
      setFailure(`${error} Row ${r}, ${name(c)} kept its value.`);
      return;
    }
    if (Number(text) !== value(r, c)) store(writeCells(table, r, c, [[Number(text)]], fresh), undefined, focus);
    else if (focus) grid.current?.focus();
    if (move) go(r + move[0], c + move[1]);
  };
  const cancel = () => {
    open.current = false;
    setEditing(undefined);
    grid.current?.focus();
  };

  const onGridKey = (event: KeyboardEvent<HTMLTableElement>) => {
    if (event.target !== grid.current) return;
    const key = event.key, ctrl = event.ctrlKey || event.metaKey;
    const letter = /^[a-z]$/i.test(key) ? key.toLowerCase() : event.code.replace(/^Key/, "").toLowerCase();
    const move = key === "Enter" ? [event.shiftKey ? -1 : 1, 0] : MOVES[key];
    if (move) go(r + move[0], c + move[1]);
    else if (key === "Home") go(ctrl ? 0 : r, 0);
    else if (key === "End") go(ctrl ? rows - 1 : r, columns - 1);
    else if (key === "F2") edit(String(value(r, c) ?? ""));
    else if (key === "Delete" || key === "Backspace") edit("");
    // typing replaces the cell
    else if (key.length === 1 && !ctrl && !event.altKey) edit(key);
    // the letter of the key, also on a layout without Latin letters, where the system's Ctrl+V still works
    else if (ctrl && !event.altKey && (letter === "v" || (letter === "c" && rows > 0))) return viaCatcher(letter === "c" ? String(value(r, c)) : "");
    else return;
    event.preventDefault();
  };
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (key === "Enter") finish([event.shiftKey ? -1 : 1, 0]);
    else if (key === "Tab") finish([0, event.shiftKey ? -1 : 1]);
    else if (key === "Escape") cancel();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onPaste = (event: ClipboardEvent) => {
    if (locked()) return;
    const text = event.clipboardData.getData("text");
    // one value pasted while a cell is being typed goes into its field
    if (event.target !== grid.current && event.target !== catcher.current && !/[\t\n\r]/.test(text.trim())) return;
    event.preventDefault();
    try {
      const block = readBlock(text), next = writeCells(table, r, c, block, fresh), size = sizeOf(next);
      open.current = false;
      setEditing(undefined);
      const values = block.reduce((sum, b) => sum + b.length, 0);
      const grew = size.rows !== rows || size.columns !== columns ? ` The table grew to ${gridSize(size.rows, size.columns)}, and its new cells outside the pasted block are 0.` : "";
      store(next, `${values === 1 ? "One value was" : `${count(values)} values were`} pasted into ${table.name} from row ${r}, ${name(c)}.${grew}`);
      setFailure("");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  };

  const pages = (what: "rows" | "columns") => {
    const [size, step, first] = what === "rows" ? [rows, ROWS, top] : [columns, COLUMNS, left];
    if (size <= step) return null;
    const turn = (to: number) => (what === "rows" ? go(to, c) : go(r, to));
    return (
      <>
        <button type="button" className="btn btn-quiet btn-compact" disabled={first === 0} onClick={() => turn(first - step)}><Icon name="chevron-left" />Previous {what}</button>
        <button type="button" className="btn btn-quiet btn-compact" disabled={first + step >= size} onClick={() => turn(first + step)}>Next {what}<Icon name="chevron-right" /></button>
      </>
    );
  };
  const last = (n: number) => n - 1;

  return (
    <div className="data-grid-box">
      <div className="table-box">
        <table
          ref={grid} role="grid" className="table data-grid" tabIndex={0} id={id}
          aria-label={`Values of ${table.name}`} aria-describedby={`${id}-keys`} aria-rowcount={rows + 1} aria-colcount={columns + 1}
          aria-activedescendant={rows > 0 && !editing ? cellId(r, c) : undefined}
          onKeyDown={onGridKey} onPaste={onPaste}
          onCopy={(event) => {
            if (event.target !== grid.current || rows === 0) return;
            event.clipboardData.setData("text/plain", String(value(r, c)));
            event.preventDefault();
          }}
        >
          <caption>
            {gridSize(rows, columns)}{table.kind === "matrix" && table.unit ? `, in ${table.unit}` : ""}.
            {rows > ROWS || columns > COLUMNS ? ` Rows ${top} to ${last(top + shownRows.length)} and columns ${left} to ${last(left + shownColumns.length)} are shown.` : ""} Positions start at 0.
          </caption>
          <thead>
            <tr aria-rowindex={1}>
              <th scope="col" className="num" aria-colindex={1}>{table.kind === "matrix" ? "Row" : "Position"}</th>
              {shownColumns.map((k) => (
                <th scope="col" className="num" key={k} aria-colindex={k + 2}>
                  {table.kind === "matrix" ? `Column ${k}` : <><code>{table.columns[k].name}</code>{table.columns[k].unit ? ` (${table.columns[k].unit})` : ""}</>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownRows.map((row) => (
              <tr key={row} aria-rowindex={row + 2}>
                <th scope="row" className="num" aria-colindex={1}>{row}</th>
                {shownColumns.map((k) => {
                  const here = row === r && k === c;
                  return (
                    <td
                      key={k} id={cellId(row, k)} role="gridcell" aria-colindex={k + 2} aria-selected={here}
                      className={`num${here ? " is-active" : ""}`}
                      onClick={() => !here && go(row, k)}
                      onDoubleClick={() => edit(String(value(row, k)))}
                    >
                      {here && editing ? (
                        <input
                          ref={(field) => {
                            // the caret goes to the end of what is there
                            if (!field || document.activeElement === field) return;
                            field.focus();
                            field.setSelectionRange(field.value.length, field.value.length);
                          }}
                          type="text" className="input code" size={1} autoComplete="off" spellCheck={false} inputMode="decimal"
                          aria-label={`Row ${row}, ${name(k)}`} aria-invalid={editing.error ? true : undefined} aria-describedby={editing.error ? `${id}-error` : undefined}
                          value={editing.text} onChange={(event) => setEditing({ text: event.target.value })}
                          onKeyDown={onFieldKey} onBlur={() => finish(undefined, false)}
                        />
                      ) : show(value(row, k))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <textarea ref={catcher} className="visually-hidden" tabIndex={-1} aria-hidden="true" onPaste={onPaste} />
      {rows === 0 && <p className="empty">No rows yet. Add a row, or paste cells while the grid has the focus.</p>}
      {(editing?.error || failure) && <Alert kind="danger" role="alert"><span id={`${id}-error`}>{editing?.error || failure}</span></Alert>}
      <p className="hint" id={`${id}-keys`}>
        Select a cell and type a number to replace it. Enter and Tab store it and move on, F2 edits the value, and Escape cancels.
        {" "}{fixed
          ? "Paste cells copied from a spreadsheet or CSV text: they fill the table from the selected cell on, within its size."
          : "Paste cells copied from a spreadsheet or CSV text: they fill the table from the selected cell on, and the table grows to hold them."}
      </p>
      {fixed ? (pages("rows") || pages("columns")) && <div className="row actions">{pages("rows")}{pages("columns")}</div> : <div className="row actions">
        <button type="button" className="btn btn-quiet btn-compact" onClick={() => { store(insertRow(table, r + 1)); setAt({ r: rows === 0 ? 0 : r + 1, c }); }}>
          <Icon name="plus" />Add a row{rows > 0 ? ` below row ${r}` : ""}
        </button>
        <button
          type="button" className="btn btn-quiet btn-compact" aria-disabled={rows <= 1 ? true : undefined}
          data-tip={rows <= 1 ? `A ${oneColumn ? "vector" : "table"} needs at least one row. Remove the ${oneColumn ? "vector" : "table"} instead.` : undefined}
          onClick={() => rows > 1 && store(removeRow(table, r), `Row ${r} of ${table.name} was removed.`)}
        >
          <Icon name="trash" />Remove row {r}
        </button>
        {!oneColumn && (
          <button type="button" className="btn btn-quiet btn-compact" onClick={() => { store(insertColumn(table, c + 1, fresh)); setAt({ r, c: c + 1 }); }}>
            <Icon name="plus" />Add a column after {name(c)}
          </button>
        )}
        {table.kind === "matrix" && (
          <button
            type="button" className="btn btn-quiet btn-compact" aria-disabled={columns <= 1 ? true : undefined}
            data-tip={columns <= 1 ? "A matrix needs at least one column. Remove the table instead." : undefined}
            onClick={() => columns > 1 && store(removeMatrixColumn(table, c), `Column ${c} of ${table.name} was removed.`)}
          >
            <Icon name="trash" />Remove column {c}
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-compact" onClick={() => saveFile(`${table.name}.csv`, tableToCsv(table), "text/csv")}>
          <Icon name="download" />Download as CSV
        </button>
        {pages("rows")}
        {pages("columns")}
      </div>}
    </div>
  );
}
