// A distance matrix computed from positions (owner feedback F27). A matrix table of the project
// may carry `from: { x, y }`, two data columns of the same length: its values are then the
// straight-line distance between every two rows. The values stay in the project file, so the engine,
// the exported script and every older reader see the same numbers as for a typed matrix.

import type { DataTable, Project } from "./project.ts";

/** Where a computed matrix takes its positions from: the names of two data columns. */
export interface Positions {
  x: string;
  y: string;
}

/** The distance from every row of the two columns to every row, as sqrt(dx * dx + dy * dy). */
export function distances(x: readonly number[], y: readonly number[]): number[][] {
  return x.map((xi, i) => x.map((xj, j) => {
    const dx = xi - xj, dy = y[i] - y[j];
    return Math.sqrt(dx * dx + dy * dy);
  }));
}

/** The values of a column by its name, or undefined when the project has no such column. */
const column = (project: Project, name: string) =>
  (project.data ?? []).flatMap((t) => (t.kind === "columns" ? t.columns : [])).find((c) => c.name === name)?.values;

/**
 * The project with the values of every computed matrix worked out again from its columns. A matrix
 * whose columns are missing, of different lengths or not numbers keeps the values it had, and the
 * app says why (`positionsProblem`). Returns the same project when nothing changed.
 */
export function withDistances(project: Project): Project {
  let changed = false;
  const data = (project.data ?? []).map((t): DataTable => {
    const from = (t as { from?: Positions }).from;
    if (t.kind !== "matrix" || !from || positionsProblem(project, from)) return t;
    const values = distances(column(project, from.x)!, column(project, from.y)!);
    if (values.length === t.values.length && values.every((row, i) => row.length === t.values[i]?.length && row.every((v, j) => Object.is(v, t.values[i][j])))) return t;
    changed = true;
    return { ...t, values };
  });
  return changed ? { ...project, data } : project;
}

/** Why a matrix cannot be computed from these columns, or undefined when it can. */
export function positionsProblem(project: Project, from: Positions): string | undefined {
  const x = column(project, from.x), y = column(project, from.y);
  if (!x || !y) return `The project has no column named ${!x ? from.x : from.y}.`;
  if (x.length !== y.length) return `The columns ${from.x} and ${from.y} have different lengths.`;
  if (x.length === 0) return "The columns have no rows.";
  if (![...x, ...y].every((v) => typeof v === "number" && Number.isFinite(v))) return "Every position must be a number.";
  return undefined;
}
