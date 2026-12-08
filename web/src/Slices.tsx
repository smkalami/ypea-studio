// Values of any number of axes, one table at a time: a position field for each axis but the last
// two, and the table of the last two at those positions. The tensor page and Test a Candidate edit
// the table in the data grid, and a run's page shows it read-only in the house table. Also that
// house table itself, which Try It uses for its values.

import { useState } from "react";
import { DataGrid } from "./DataGrid.tsx";
import { count, show } from "./draft.ts";
import { clampLead, sliceOf, sliceSize, withSlice } from "./tensor.ts";
import { Field, Num } from "./ui/fields.tsx";

/** The rows and columns of a value that are drawn as a read-only table at most, so that a large value cannot stall the page. */
export const MAX_ROWS = 200, MAX_COLUMNS = 20;

interface Props {
  /** The name of the data or the variable, which also names the table shown, as in x[1, 0]. */
  name: string;
  shape: number[];
  /** Every value in NumPy's order (the last axis changes fastest). */
  values: number[];
  unit?: string;
  /** Unique on the page: the ids of the fields and the cells start with it. */
  id: string;
  /** How many values the data may still hold, for the tensor page. */
  room?: number;
  /** Set to edit: every value, with the table at the chosen positions changed. Without it the table is read-only. */
  onChange?: (values: number[], note?: string) => void;
}

export function Slices({ name, shape, values, unit, id, room = Number.POSITIVE_INFINITY, onChange }: Props) {
  const [chosen, setChosen] = useState<number[]>([]);
  // after an Undo, a smaller shape or another run, the chosen positions stay within the axes
  const lead = clampLead(shape, chosen), [rows, columns] = sliceSize(shape);
  const part = lead.length ? `${name}[${lead.join(", ")}]` : name, shaped = { shape, values }, table = sliceOf(shaped, lead);
  return (
    <>
      {lead.length > 0 && (
        <div className="row">
          {lead.map((p, k) => (
            <Field key={k} label={`Position on axis ${k}`} hint={`0 to ${count(shape[k] - 1)}`} className="narrow">
              {(tie) => <Num {...tie} value={p} onChange={(v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < shape[k] && setChosen(lead.map((q, j) => (j === k ? v : q)))} />}
            </Field>
          ))}
        </div>
      )}
      <p className="hint">
        {lead.length
          ? <>The grid shows <code>{part}</code>: axis {lead.length} down the rows and axis {lead.length + 1} across the columns. Choose the positions above to {onChange ? "edit" : "see"} another table.</>
          : shape.length === 2 ? "The grid shows axis 0 down the rows and axis 1 across the columns." : "The grid shows the one axis down its rows."}
      </p>
      {onChange ? (
        <DataGrid
          table={{ name: part, kind: "matrix", unit, values: table }} id={id} room={room} fresh={() => ""} fixed
          onChange={(next, note) => next.kind === "matrix" && next.values.length === rows && next.values[0]?.length === columns && onChange(withSlice(shaped, lead, next.values).values, note)}
        />
      ) : (
        <Grid rows={table} head={Array.from({ length: Math.min(columns, MAX_COLUMNS) }, (_, j) => String(j))} first="Row" label={`Values of ${part}${unit ? `, in ${unit}` : ""}`} compact={columns <= 8} />
      )}
    </>
  );
}

/** A value as the house table: the position of each row first, numbers on the right. Large values show their first rows and columns, and say so. */
export function Grid({ rows, head, first, label = "The value of the expression", compact = head.length === 1 }: { rows: (number | string)[][]; head: string[]; first: string; label?: string; compact?: boolean }) {
  const columns = Math.max(0, ...rows.map((r) => r.length));
  const cut = rows.length > MAX_ROWS || columns > MAX_COLUMNS;
  if (rows.length === 0) return <p className="empty">The value is an empty list.</p>;
  return (
    <>
      <div className={`table-box${compact ? " details-table" : ""}`} tabIndex={0} role="group" aria-label={label}>
        <table className="table">
          <thead><tr><th scope="col" className="num">{first}</th>{head.map((h) => <th key={h} scope="col" className={first === "Group" ? undefined : "num"}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((row, i) => (
              <tr key={i}>
                <th scope="row" className="num">{i}</th>
                {row.slice(0, MAX_COLUMNS).map((v, j) => <td key={j} className={typeof v === "number" ? "num" : undefined}>{typeof v === "number" ? show(v) : <code>{v}</code>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cut && <p className="hint">Shown: the first {count(Math.min(rows.length, MAX_ROWS))} of {count(rows.length)} rows and {count(Math.min(columns, MAX_COLUMNS))} of {count(columns)} columns.</p>}
    </>
  );
}
