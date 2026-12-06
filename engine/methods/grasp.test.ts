import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { grasp } from "./grasp.ts";
import { assertSameTrace, readTrace, runTrace, type Trace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/grasp.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`GRASP follows ypea's GRASP bit for bit: ${name}`, () => assertSameTrace(name, grasp));

test("GRASP refuses decimal numbers and fixed sums, as ypea's construction does", () => {
  for (const name of ["tabu_route_real", "tabu_fixed_sums"]) {
    const project = { ...(readTrace(name).project as object), run: { method: "grasp", settings: {}, budget: 100, seed: 1 } };
    assert.throws(() => runTrace({ project } as Trace, grasp), /builds discrete solutions/);
  }
});
