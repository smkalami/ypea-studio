import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { antColonySystem, antSystem, maxMinAntSystem } from "./aco.ts";
import { assertSameTrace, readTrace, runTrace, type Trace } from "./parity.ts";

const runsOf = (id: string): { name: string }[] => JSON.parse(readFileSync(new URL(`../../spec/parity/methods/${id}.json`, import.meta.url), "utf8")).runs;

for (const method of [antSystem, antColonySystem, maxMinAntSystem]) {
  for (const { name } of runsOf(method.id)) test(`${method.name} follows ypea's ${method.ypea} bit for bit: ${name}`, () => assertSameTrace(name, method));
}

const route = () => structuredClone(readTrace("acs_route").project) as { run: { settings: Record<string, unknown> } };
const withSettings = (settings: Record<string, unknown>, method = "acs") => ({ project: { ...route(), run: { ...route().run, method, settings } } }) as unknown as Trace;

test("The ant colony solvers refuse decimal numbers, as ypea's construction does", () => {
  const project = { ...(readTrace("tabu_route_real").project as object), run: { method: "acs", settings: {}, budget: 100, seed: 1 } };
  assert.throws(() => runTrace({ project } as Trace, antColonySystem), /builds discrete solutions/);
});

test("A heuristic must name data that fits a variable", () => {
  assert.throws(() => runTrace(withSettings({ heuristic: "1 / nothing" }), antColonySystem), /not a matrix, a vector or a column/);
  assert.throws(() => runTrace(withSettings({ heuristic: "2 / distance" }), antColonySystem), /must be the name of a data item/);
  // the start row of "successor" is the construction's own, so the user gives n x n
  assert.doesNotThrow(() => runTrace(withSettings({ heuristic: "distance" }), antColonySystem));
});

test("Ant System takes elitist or rank, not both", () => {
  assert.throws(() => runTrace(withSettings({ elitist: 2, rank: 3 }, "as"), antSystem), /not both/);
});
