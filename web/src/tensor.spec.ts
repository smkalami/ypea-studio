// A tensor edited one table at a time, its change of shape, and its CSV file. Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProject } from "../../engine/project.ts";
import { tableToCsv, tensorFromCsv } from "./csv.ts";
import { folderFiles } from "./share.ts";
import { tidy } from "./draft.ts";
import { renameUses, usesOf } from "./names.ts";
import { checkProject, locate } from "./protocol.ts";
import { clampLead, leadAxes, positionsOf, readShape, reshaped, sliceOf, sliceSize, type Tensor, withSlice } from "./tensor.ts";

/** c[w, t, s] = 100 w + 10 t + s, in NumPy's order. */
const cube = (): Tensor => ({
  name: "c", kind: "tensor", unit: "$", shape: [2, 3, 4],
  values: Array.from({ length: 24 }, (_, k) => 100 * Math.floor(k / 12) + 10 * (Math.floor(k / 4) % 3) + (k % 4)),
});

test("a table of a tensor is its last two axes at the chosen positions of the others", () => {
  const c = cube();
  assert.deepEqual(sliceSize(c.shape), [3, 4]);
  assert.equal(leadAxes(c.shape), 1);
  assert.deepEqual(sliceOf(c, [1]), [[100, 101, 102, 103], [110, 111, 112, 113], [120, 121, 122, 123]]);
  assert.deepEqual(sliceOf(c, [0])[2], [20, 21, 22, 23]);
  // four axes: two chosen
  const four: Tensor = { name: "d", kind: "tensor", shape: [2, 2, 2, 3], values: Array.from({ length: 24 }, (_, k) => k) };
  assert.deepEqual(sliceOf(four, [1, 0]), [[12, 13, 14], [15, 16, 17]]);
  // one and two axes show as one table
  assert.deepEqual(sliceOf({ name: "v", kind: "tensor", shape: [3], values: [1, 2, 3] }, []), [[1], [2], [3]]);
  assert.deepEqual(sliceOf({ name: "m", kind: "tensor", shape: [2, 2], values: [1, 2, 3, 4] }, []), [[1, 2], [3, 4]]);
  // positions out of the axes, after an Undo or a smaller shape, are brought back in
  assert.deepEqual(clampLead(four.shape, [5, -1]), [1, 0]);
  assert.deepEqual(clampLead([3], [2]), []);
});

test("a changed table goes back into its place, and nothing else changes", () => {
  const c = cube(), rows = sliceOf(c, [1]).map((row) => row.map((v) => -v));
  const next = withSlice(c, [1], rows);
  assert.deepEqual(next.values.slice(0, 12), c.values.slice(0, 12));
  assert.deepEqual(next.values.slice(12), c.values.slice(12).map((v) => -v));
  assert.deepEqual(c, cube(), "the old tensor is not changed, so Undo has it");
  assert.throws(() => withSlice(c, [0], [[1, 2]]), /3 rows and 4 columns/);
});

test("a new shape keeps every value whose positions still fit", () => {
  const c = cube();
  // smaller and larger axes: c[1, 2, 1] stays at its place, and new places are 0
  const next = reshaped(c, [3, 3, 2]);
  assert.deepEqual(next.shape, [3, 3, 2]);
  assert.equal(next.values[(1 * 3 + 2) * 2 + 1], 121);
  assert.deepEqual(sliceOf(next, [2]), [[0, 0], [0, 0], [0, 0]]);
  // an axis more: the old values sit at position 0 of it
  const more = reshaped(c, [2, 3, 4, 2]);
  assert.equal(more.values[((1 * 3 + 2) * 4 + 3) * 2 + 0], 123);
  assert.equal(more.values[((1 * 3 + 2) * 4 + 3) * 2 + 1], 0);
  // an axis less: only the values at position 0 of the last axis are kept
  assert.deepEqual(reshaped(c, [2, 3]).values, [0, 10, 20, 100, 110, 120]);
  // back and forth through a larger shape loses nothing
  assert.deepEqual(reshaped(reshaped(c, [4, 5, 6]), [2, 3, 4]).values, c.values);
});

test("a shape is typed with commas or by", () => {
  assert.deepEqual(readShape("3, 4, 2", 8, 1000), [3, 4, 2]);
  assert.deepEqual(readShape(" 3 by 4 by 2 ", 8, 1000), [3, 4, 2]);
  assert.deepEqual(readShape("5", 8, 1000), [5]);
  assert.throws(() => readShape("", 8, 1000), /Type the size of each axis/);
  assert.throws(() => readShape("3, 0, 2", 8, 1000), /"0" is not a size/);
  assert.throws(() => readShape("3, 1.5", 8, 1000), /"1.5" is not a size/);
  assert.throws(() => readShape("1, 1, 1, 1, 1, 1, 1, 1, 1", 8, 1000), /at most 8 axes/);
  assert.throws(() => readShape("1000, 1000, 1000", 8, 200_000), /more values than the 200,000/);
});

test("a tensor is written as CSV with one row for each value, and read back the same", () => {
  const c = cube(), text = tableToCsv(c);
  const lines = text.trimEnd().split("\n");
  assert.equal(lines[0], "axis_0,axis_1,axis_2,c");
  assert.equal(lines[1], "0,0,0,0");
  assert.equal(lines.at(-1), "1,2,3,123");
  assert.equal(lines.length, 25);
  assert.deepEqual(tensorFromCsv(text, "c.csv"), { name: "c", kind: "tensor", shape: [2, 3, 4], values: c.values });
  assert.deepEqual(positionsOf([2, 3, 4], 23), [1, 2, 3]);
});

test("a CSV file of positions and values becomes a tensor, in any order of rows, with or without names", () => {
  const text = "1,1,4\n0,0,1\n1,0,3\n0,1,2\n";
  assert.deepEqual(tensorFromCsv(text, "My costs.csv"), { name: "My_costs", kind: "tensor", shape: [2, 2], values: [1, 2, 3, 4] });
  assert.deepEqual(tensorFromCsv("worker;task;shift;cost\n0;0;0;1.5\n0;0;1;2\n", "cost.csv"), { name: "cost", kind: "tensor", shape: [1, 1, 2], values: [1.5, 2] });
});

test("a CSV file of positions is refused with the first problem it has", () => {
  assert.throws(() => tensorFromCsv("0,0,1\n1,1,4\n", "t.csv"), /no row for positions 0, 1\. Every position/);
  assert.throws(() => tensorFromCsv("0,1\n0,2\n", "t.csv"), /Line 2 of the file gives positions 0 a second time/);
  assert.throws(() => tensorFromCsv("0,1\n-1,2\n", "t.csv"), /Line 2 of the file, column 0: -1 is not a position/);
  assert.throws(() => tensorFromCsv("a,v\n0.5,2\n", "t.csv"), /Line 2 of the file, column 0: 0.5 is not a position/);
  assert.throws(() => tensorFromCsv("1\n2\n", "t.csv"), /at least two columns/);
  assert.throws(() => tensorFromCsv("0,0,0,0,0,0,0,0,0,1\n", "t.csv"), /9 axes, and a tensor has at most 8/);
  // a huge position is refused before any array is made
  assert.throws(() => tensorFromCsv("999999999,1\n", "t.csv"), /more values than the 200,000/);
  assert.throws(() => tensorFromCsv("2,1\n", "t.csv", 2), /more values than the 2 /);
  assert.throws(() => tensorFromCsv("0,1\n1,x\n", "t.csv"), /Line 2 of the file, column 1 \(counting from 0\): "x" is not a number/);
});

test("a tensor in the project: checked, located, kept by the repair, and renamed in code", () => {
  const project = {
    format: "ypea-studio-project", version: 1, name: "Shifts",
    data: [cube()],
    variables: [{ name: "task", type: "integer", shape: [2], lb: 0, ub: 2 }],
    functions: "def first(t):\n    return c[0, t[0], 0] * c.shape[0]\n",
    objective: { sense: "min", source: "c[1, task[1], 3] + first(task)" },
    run: { method: "random", settings: {}, budget: 20, seed: 1 },
  };
  assert.deepEqual(checkProject(project), []);
  parseProject(structuredClone(project));
  // a problem of the tensor opens its page
  const broken = { ...project, data: [{ ...cube(), values: [1] }] };
  const [issue] = checkProject(broken);
  assert.match(issue.message, /tensor "c": its shape 2 by 3 by 4 needs 24 values/);
  assert.equal(locate(issue.message, broken), "data.0");
  assert.equal(locate('Project file: vector "w": "values" must be a non-empty list of numbers', { data: [{ name: "w" }] }), "data.0");
  // the repair of a damaged file keeps a tensor as it is
  assert.deepEqual(tidy({ name: "p", variables: [], data: [cube()], objective: {}, run: {} }).data, [cube()]);
  // the folder of the project writes the tensor as its CSV of positions
  const data = folderFiles(parseProject(structuredClone(project)), []).find((f) => f.path.endsWith("/Data/c.csv"));
  assert.equal(data?.text, tableToCsv(cube()));
  // a rename of the tensor reaches the objective and the functions
  assert.deepEqual(usesOf(project as never, "c", "data").map((u) => u.where).sort(), ["functions", "objective"]);
  const renamed = renameUses(project as never, "c", "cost", "data");
  assert.equal(renamed.objective!.source, "cost[1, task[1], 3] + first(task)");
  assert.equal(renamed.functions, "def first(t):\n    return cost[0, t[0], 0] * cost.shape[0]\n");
  // data named shape is renamed where it is a name, never after a dot
  const named = { ...project, data: [cube(), { name: "shape", kind: "vector", values: [1, 2] }], objective: { ...project.objective, source: "c.shape[1] + shape[1] + first(task)" } };
  assert.equal(renameUses(named as never, "shape", "size", "data").objective!.source, "c.shape[1] + size[1] + first(task)");
});

test("a variable of three axes: checked, located at its shape, and its baseline read as nested lists", () => {
  const project = {
    format: "ypea-studio-project", version: 1, name: "Plan",
    data: [cube()],
    variables: [{ name: "x", type: "real", shape: [2, 3, 4], lb: 0, ub: 5 }],
    functions: "def part(m, i):\n    return ops.sum(m * c[i])\n",
    objective: { sense: "min", source: "part(x[0], 0) + part(x[1], 1) + x[1, 2, 3]" },
    baseline: { label: "Now", solution: { x: [[[1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]], [[2, 2, 2, 2], [2, 2, 2, 2], [2, 2, 2, 2]]] } },
    run: { method: "random", settings: {}, budget: 20, seed: 1 },
  };
  assert.deepEqual(checkProject(project), []);
  for (const shape of [[2, 0, 4], [2, 3, 4, 1, 1, 1, 1, 1, 1]]) {
    const broken = { ...project, variables: [{ ...project.variables[0], shape }] };
    const [issue] = checkProject(broken);
    assert.match(issue.message, /variable "x": "shape" must be a list of 0 to 8 whole numbers/);
    assert.equal(issue.where, "variable.0.shape");
  }
  const huge = { ...project, variables: [{ ...project.variables[0], shape: [100, 100, 100] }] };
  assert.match(checkProject(huge)[0].message, /it is too large \(the limit is 100000 values\)/);
  // a baseline of the earlier shape no longer fits, and says what it needs
  const stale = { ...project, variables: [{ ...project.variables[0], shape: [2, 4, 3] }] };
  assert.match(checkProject(stale).find((i) => i.where === "baseline")!.message, /must be 2 by 4 by 3 numbers/);
  // the whole variable is never an argument of a function: the check says to take a part
  const whole = { ...project, functions: "def all(m):\n    return m[0, 0, 0]\n", objective: { sense: "min", source: "all(x)" } };
  assert.match(checkProject(whole)[0].message, /Take a part of it with positions first/);
});
