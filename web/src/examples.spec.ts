// The cards of the applications show names and descriptions from a short list, without the
// project files. The list must say what the files say, and every file must have its import.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../../engine/project.ts";
import { APPLICATIONS } from "../../examples/applications.ts";
import { CARD_LINES } from "./card-lines.ts";

test("the list of applications is the names and descriptions of their project files, and each has its import", () => {
  const source = readFileSync(new URL("./examples.ts", import.meta.url), "utf8");
  assert.equal(APPLICATIONS.length, 7);
  for (const { id, name, description } of APPLICATIONS) {
    const project = parseProject(JSON.parse(readFileSync(new URL(`../../examples/${id}.json`, import.meta.url), "utf8")));
    assert.deepEqual({ name, description }, { name: project.name, description: project.description }, id);
    assert.ok(source.includes(`  ${id}: () => import("../../examples/${id}.json"),`), `examples.ts has no import for ${id}`);
  }
  assert.equal(new Set(APPLICATIONS.map((a) => a.name)).size, 7);
  // the old address #/example/eil51 still opens the traveling salesman, which became cities51
  assert.ok(source.includes(`{ eil51: "cities51" }`) && APPLICATIONS.some((a) => a.id === "cities51"), "the alias eil51 names an application");
});

test("every example card has one short line, and no other line is kept", () => {
  const cards = ["linefit", "knapsack", "tsp", "vrp", "assignment", ...APPLICATIONS.map((a) => a.id)];
  assert.deepEqual(Object.keys(CARD_LINES).sort(), cards.sort());
  for (const [id, line] of Object.entries(CARD_LINES)) {
    assert.ok(line.length <= 60, `${id}: ${line.length} characters`);
    assert.doesNotMatch(line, /synthetic|\.$/, id);
  }
});
