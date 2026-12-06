import assert from "node:assert/strict";
import { test } from "node:test";
import { distances, positionsProblem, withDistances } from "./distance.ts";
import { parseProject, type Project } from "./project.ts";

const project = (values: number[][], x = [0, 3, 0], y = [0, 4, 1]): Project => ({
  format: "ypea-studio-project", version: 1, name: "p",
  data: [
    { name: "points", kind: "columns", columns: [{ name: "px", values: x }, { name: "py", values: y }] },
    { name: "d", kind: "matrix", values, from: { x: "px", y: "py" } } as Project["data"] extends (infer T)[] | undefined ? T : never,
  ],
  variables: [{ name: "t", type: "permutation", n: 3 }], objective: { sense: "min", source: "d[t[0]][t[1]]" },
  run: { method: "sa", settings: {}, budget: 10, seed: 1 },
});

test("distances between rows are straight lines, and a matrix with positions is filled from them", () => {
  assert.deepEqual(distances([0, 3], [0, 4]), [[0, 5], [5, 0]]);
  const filled = withDistances(project([[0]]));
  assert.deepEqual((filled.data![1] as { values: number[][] }).values, [[0, 5, 1], [5, 0, Math.sqrt(9 + 9)], [1, Math.sqrt(18), 0]]);
  // the engine reads the filled values as it reads a typed matrix, and keeps the field
  assert.deepEqual(parseProject(filled).data![1], filled.data![1]);
  // nothing to change gives the same project back
  assert.equal(withDistances(filled), filled);
});

test("a matrix whose positions cannot be read keeps its values", () => {
  const broken = project([[7]], [0, 1], [0]);
  assert.equal(positionsProblem(broken, { x: "px", y: "py" }), "The columns px and py have different lengths.");
  assert.equal(withDistances(broken), broken);
  assert.equal(positionsProblem(broken, { x: "px", y: "none" }), "The project has no column named none.");
});
