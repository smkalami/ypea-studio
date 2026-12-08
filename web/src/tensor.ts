// A tensor of data, or a variable of 3 or more axes, edited or read one table at a time: the table of its last two axes at the positions
// chosen on the axes before them. The values are kept in NumPy's order (the last axis changes
// fastest), so a table is one run of values. Also the change of its shape, which keeps every value
// whose positions still fit.

import type { DataTable } from "../../engine/project.ts";

export type Tensor = Extract<DataTable, { kind: "tensor" }>;
/** Values in NumPy's order with their shape: a tensor of data, or the value of a variable of any number of axes. */
type Shaped = { shape: number[]; values: number[] };

const product = (sizes: number[]) => sizes.reduce((a, b) => a * b, 1);

/** The rows and columns of the table that the grid shows. A tensor of one axis shows as one column. */
export const sliceSize = (shape: number[]): [number, number] => (shape.length === 1 ? [shape[0], 1] : [shape.at(-2)!, shape.at(-1)!]);

/** How many axes are chosen by position: every axis but the last two. */
export const leadAxes = (shape: number[]) => Math.max(0, shape.length - 2);

/** The chosen positions, one for each axis but the last two, each within its axis (after an Undo or a change of shape). */
export const clampLead = (shape: number[], lead: number[]): number[] =>
  Array.from({ length: leadAxes(shape) }, (_, k) => Math.min(Math.max(0, lead[k] ?? 0), shape[k] - 1));

/** Where the table at `lead` starts in the values. */
const start = (shape: number[], lead: number[]) => {
  let at = 0;
  for (let k = 0; k < leadAxes(shape); k++) at = at * shape[k] + lead[k];
  return at * product(sliceSize(shape));
};

/** The table at `lead`, as rows. */
export function sliceOf(t: Shaped, lead: number[]): number[][] {
  const [rows, columns] = sliceSize(t.shape), from = start(t.shape, clampLead(t.shape, lead));
  return Array.from({ length: rows }, (_, r) => t.values.slice(from + r * columns, from + (r + 1) * columns));
}

/** The tensor with the table at `lead` replaced by `rows`, which must have the table's size. */
export function withSlice<T extends Shaped>(t: T, lead: number[], rows: number[][]): T {
  const [height, width] = sliceSize(t.shape);
  if (rows.length !== height || rows.some((row) => row.length !== width)) throw new Error(`A table of this tensor has ${height} rows and ${width} columns.`);
  const values = t.values.slice(), from = start(t.shape, clampLead(t.shape, lead));
  rows.forEach((row, r) => row.forEach((v, c) => (values[from + r * width + c] = v)));
  return { ...t, values };
}

/** The positions of value k, one for each axis. */
export function positionsOf(shape: number[], k: number): number[] {
  const at = new Array<number>(shape.length);
  for (let a = shape.length - 1; a >= 0; a--) {
    at[a] = k % shape[a];
    k = Math.floor(k / shape[a]);
  }
  return at;
}

/**
 * The tensor with a new shape. A value keeps its positions when they still fit: an axis that is
 * added gives it position 0, and an axis that is removed keeps only the values at its position 0.
 * Every other value is 0.
 */
export function reshaped(t: Tensor, shape: number[]): Tensor {
  const values = new Array<number>(product(shape)).fill(0);
  t.values.forEach((v, k) => {
    const old = positionsOf(t.shape, k);
    if (old.slice(shape.length).some((p) => p !== 0)) return;
    let at = 0;
    for (let a = 0; a < shape.length; a++) {
      const p = old[a] ?? 0;
      if (p >= shape[a]) return;
      at = at * shape[a] + p;
    }
    values[at] = v;
  });
  return { ...t, shape, values };
}

/** A shape typed as "3, 4, 2" or "3 by 4 by 2". Throws a message for the user. */
export function readShape(text: string, maxAxes: number, room: number): number[] {
  const parts = text.trim().split(/\s*(?:,|\bby\b|x|×)\s*/i).filter((part) => part !== "");
  if (parts.length === 0) throw new Error("Type the size of each axis, for example 3, 4, 2.");
  if (parts.length > maxAxes) throw new Error(`A tensor has at most ${maxAxes} axes.`);
  const shape = parts.map((part) => {
    if (!/^\d+$/.test(part) || Number(part) < 1) throw new Error(`"${part}" is not a size. Each size is a whole number of at least 1.`);
    return Number(part);
  });
  // step by step, so that a huge shape never becomes a huge number
  let size = 1;
  for (const n of shape) if ((size *= n) > room) throw new Error(`This shape holds more values than the ${room.toLocaleString("en-US")} that the data still has room for.`);
  return shape;
}
