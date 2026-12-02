import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import { jade } from "./jade.ts";
import { METHODS } from "./index.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/jade.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`JADE follows ypea's JADE bit for bit: ${name}`, () => assertSameTrace(name, jade));

test("JADE with default settings converges on the sphere", () => {
  METHODS.jade = jade;
  const project = structuredClone(runs[0].project);
  project.run = { method: "jade", settings: {}, budget: 20000, seed: 1 };
  const result = runProject(parseProject(project));
  assert.ok(result.best.objective < 1e-5, `best objective ${result.best.objective}`);
});
