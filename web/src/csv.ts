// Reads a CSV file of numbers into a data table: named columns from a file with a header
// row, or one matrix from a file without. Throws a message for the user. Also the cells that
// the data grid edits: a pasted block, a table written as CSV, and changes of its cells.

import { type DataTable, MAX_AXES, MAX_DATA_VALUES } from "../../engine/project.ts";
import { positionsOf } from "./tensor.ts";

export const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** A name that an expression can use, made from any text: "Sensor voltage (V)" becomes "Sensor_voltage_V". */
export function tidyName(text: string): string {
  const name = text.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "data";
  return /^\d/.test(name) ? `_${name}` : name;
}

/** The lines of the file as cells. Line numbers in messages count from 1, as a text editor shows them. */
export function readCsv(text: string, header: boolean): { names?: string[]; rows: number[][] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  while (lines.length > 0 && lines.at(-1)!.trim() === "") lines.pop();
  if (lines.length === 0) throw new Error("This file is empty.");
  // a comma, or the semicolon or tab that some spreadsheets write
  // shortcut: a separator inside a quoted cell still splits it. Numbers never hold one, so only
  // a quoted column name with a comma is read wrongly. Parse quotes properly if users report it.
  const separator = lines[0].includes(",") ? "," : lines[0].includes(";") ? ";" : lines[0].includes("\t") ? "\t" : ",";
  const cells = lines.map((line) => line.split(separator).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim()));

  let names: string[] | undefined;
  if (header) {
    names = cells[0].map(tidyName);
    if (cells[0].every((cell) => NUMBER.test(cell))) {
      throw new Error("The first line of this file holds numbers, not column names. Add a header row, or import the file as a matrix.");
    }
  }
  const body = cells.slice(header ? 1 : 0), first = header ? 2 : 1, width = cells[0].length;
  if (body.length === 0) throw new Error("This file has a header row but no rows of numbers.");
  const rows = body.map((row, r) => {
    const line = r + first;
    if (row.length === 1 && row[0] === "") throw new Error(`Line ${line} of the file is empty.`);
    if (row.length !== width) throw new Error(`Line ${line} of the file has ${row.length} values, but line 1 has ${width}.`);
    return row.map((cell, c) => {
      if (NUMBER.test(cell)) return Number(cell);
      const column = names ? `column "${names[c]}"` : `column ${c} (counting from 0)`;
      const hint = !header && line === 1 ? " If this line holds column names, import the file as a table with a header row." : "";
      throw new Error(`Line ${line} of the file, ${column}: ${cell === "" ? "the cell is empty" : `"${cell}" is not a number`}. Only numbers can be imported.${hint}`);
    });
  });
  return { names, rows };
}

/** A data table from a CSV file. The table takes its name from the file. */
export function tableFromCsv(text: string, fileName: string, header: boolean): DataTable {
  const { names, rows } = readCsv(text, header);
  const name = tidyName(fileName.replace(/\.[^.]*$/, ""));
  if (!names) return { name, kind: "matrix", values: rows };
  return { name, kind: "columns", columns: names.map((column, c) => ({ name: column, values: rows.map((row) => row[c]) })) };
}

/**
 * A tensor from a CSV file with one row for each value: its position on every axis, counted from 0, and the value last.
 * A first row of names is skipped. The size of each axis is its largest position plus one, and every position up to it
 * needs exactly one row. `room` is how many values the data still has room for. Throws a message for the user.
 */
export function tensorFromCsv(text: string, fileName: string, room = MAX_DATA_VALUES): DataTable {
  const top = text.replace(/^﻿/, "").split(/\r\n|\n|\r/, 1)[0];
  const header = top.split(/[,;\t]/).some((cell) => !NUMBER.test(cell.trim().replace(/^"(.*)"$/, "$1").trim()));
  const { rows } = readCsv(text, header), first = header ? 2 : 1, axes = rows[0].length - 1;
  if (axes < 1) throw new Error("A tensor file needs at least two columns: the position on each axis, then the value.");
  if (axes > MAX_AXES) throw new Error(`This file has ${axes + 1} columns, so ${axes} axes, and a tensor has at most ${MAX_AXES}.`);
  const shape = new Array<number>(axes).fill(0);
  rows.forEach((row, r) => row.slice(0, axes).forEach((p, a) => {
    if (!Number.isInteger(p) || p < 0) throw new Error(`Line ${r + first} of the file, column ${a}: ${p} is not a position. A position is a whole number from 0.`);
    shape[a] = Math.max(shape[a], p + 1);
  }));
  // step by step, so that a huge position never becomes a huge array
  let size = 1;
  for (const n of shape) if ((size *= n) > room) throw new Error(`Its largest positions give a tensor of more values than the ${room.toLocaleString("en-US")} that the data still has room for.`);
  const values = new Array<number>(size), seen = new Uint8Array(size);
  rows.forEach((row, r) => {
    let at = 0;
    for (let a = 0; a < axes; a++) at = at * shape[a] + row[a];
    if (seen[at]) throw new Error(`Line ${r + first} of the file gives positions ${row.slice(0, axes).join(", ")} a second time. Each position takes one row.`);
    seen[at] = 1;
    values[at] = row[axes];
  });
  const missing = seen.indexOf(0);
  if (missing >= 0) throw new Error(`The file has no row for positions ${positionsOf(shape, missing).join(", ")}. Every position up to the largest on each axis needs one row.`);
  return { name: tidyName(fileName.replace(/\.[^.]*$/, "")), kind: "tensor", shape, values };
}

/** A block copied from a spreadsheet (tab separated) or CSV text, as rows of numbers. Rows may differ in length. */
export function readBlock(text: string): number[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  while (lines.length > 0 && lines.at(-1)!.trim() === "") lines.pop();
  if (lines.length === 0) throw new Error("There is nothing to paste.");
  const separator = text.includes("\t") ? "\t" : text.includes(",") ? "," : text.includes(";") ? ";" : undefined;
  return lines.map((line, r) => (separator ? line.split(separator) : line.trim().split(/\s+/)).map((cell) => {
    cell = cell.trim().replace(/^"(.*)"$/, "$1").trim();
    if (NUMBER.test(cell)) return Number(cell);
    const where = lines.length > 1 ? `Line ${r + 1} of the pasted text` : "The pasted text";
    throw new Error(`${where} ${cell === "" ? "has an empty cell" : `holds "${cell}", which is not a number`}. Only numbers can be pasted, so nothing was changed.`);
  }));
}

/** The kinds of data that a grid shows: a table of columns, or a matrix. A vector is shown as a table of one column. */
export type Grid = Extract<DataTable, { kind: "columns" | "matrix" }>;

/** A table as CSV text: a header row of column names, or a matrix without one. tableFromCsv reads it back the same. A vector or a number is one column under its name. */
export function tableToCsv(table: DataTable): string {
  if (table.kind === "vector") return [table.name, ...table.values].join("\n") + "\n";
  if (table.kind === "number") return `${table.name}\n${table.value}\n`;
  if (table.kind === "tensor") {
    // one row for each value: its position on every axis, then the value, as tensorFromCsv reads it
    const head = [...table.shape.map((_, a) => `axis_${a}`), table.name].join(",");
    return [head, ...table.values.map((v, k) => `${positionsOf(table.shape, k).join(",")},${v}`)].join("\n") + "\n";
  }
  const rows = table.kind === "matrix" ? table.values : [table.columns.map((c) => c.name), ...gridOf(table)];
  return rows.map((row) => row.join(",")).join("\n") + "\n";
}

/** The number of rows and columns of a table. */
export const sizeOf = (table: Grid) => table.kind === "matrix"
  ? { rows: table.values.length, columns: table.values[0]?.length ?? 0 }
  : { rows: table.columns[0]?.values.length ?? 0, columns: table.columns.length };

/** The values of a table as rows. */
const gridOf = (table: Grid): number[][] => table.kind === "matrix" ? table.values
  : Array.from({ length: sizeOf(table).rows }, (_, r) => table.columns.map((c) => c.values[r]));

/**
 * The table with `block` written from row `row` and column `column` on. The table grows to hold
 * it, and every new cell outside the block is 0. A new column of a table of columns is named by
 * `name`. Columns and rows that do not change keep their lists, so the undo history stays small.
 */
export function writeCells<T extends Grid>(table: T, row: number, column: number, block: number[][], name: () => string): T {
  const size = sizeOf(table);
  const rows = Math.max(size.rows, row + block.length), columns = Math.max(size.columns, block.reduce((most, b) => Math.max(most, column + b.length), 0));
  const value = (old: number | undefined, r: number, c: number) => block[r - row]?.[c - column] ?? old ?? 0;
  if (table.kind === "matrix") {
    const values = Array.from({ length: rows }, (_, r) => {
      const old = table.values[r];
      if (old && old.length === columns && (r < row || r >= row + block.length)) return old;
      return Array.from({ length: columns }, (_, c) => value(old?.[c], r, c));
    });
    return { ...table, values } as T;
  }
  const list = Array.from({ length: columns }, (_, c) => {
    const old = table.columns[c] ?? { name: name(), values: [] };
    if (old.values.length === rows && (c < column || block.every((b) => c - column >= b.length))) return old;
    return { ...old, values: Array.from({ length: rows }, (_, r) => value(old.values[r], r, c)) };
  });
  return { ...table, columns: list } as T;
}

/** The table with a row of zeros put in at `at`. */
export function insertRow<T extends Grid>(table: T, at: number): T {
  const put = (values: number[], value: number) => [...values.slice(0, at), value, ...values.slice(at)];
  return (table.kind === "matrix"
    ? { ...table, values: [...table.values.slice(0, at), new Array(sizeOf(table).columns).fill(0), ...table.values.slice(at)] }
    : { ...table, columns: table.columns.map((c) => ({ ...c, values: put(c.values, 0) })) }) as T;
}

/** The table without row `at`. */
export function removeRow<T extends Grid>(table: T, at: number): T {
  return (table.kind === "matrix"
    ? { ...table, values: table.values.filter((_, r) => r !== at) }
    : { ...table, columns: table.columns.map((c) => ({ ...c, values: c.values.filter((_, r) => r !== at) })) }) as T;
}

/** The table with a column of zeros put in at `at`, named by `name` in a table of columns. */
export function insertColumn<T extends Grid>(table: T, at: number, name: () => string): T {
  if (table.kind === "matrix") return { ...table, values: table.values.map((row) => [...row.slice(0, at), 0, ...row.slice(at)]) } as T;
  const column = { name: name(), values: new Array(sizeOf(table).rows).fill(0) };
  return { ...table, columns: [...table.columns.slice(0, at), column, ...table.columns.slice(at)] } as T;
}

/** A matrix without column `at`. A column of a table of columns has a name, and is removed by the panel. */
export function removeMatrixColumn(table: Extract<DataTable, { kind: "matrix" }>, at: number): Grid {
  return { ...table, values: table.values.map((row) => row.filter((_, c) => c !== at)) };
}
