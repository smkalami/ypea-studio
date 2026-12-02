// The cards of the applications show names and descriptions from a short list, without the
// project files. The list must say what the files say, and every file must have its import.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject } from "../../engine/project.ts";
import { APPLICATIONS } from "../../examples/applications.ts";

test("the list of applications is the names and descriptions of their project files, and each has its import", () => {
  const source = readFileSync(new URL("./examples.ts", import.meta.url), "utf8");
  assert.equal(APPLICATIONS.length, 7);
  for (const { id, name, description } of APPLICATIONS) {
    const project = parseProject(JSON.parse(readFileSync(new URL(`../../examples/${id}.json`, import.meta.url), "utf8")));
    assert.deepEqual({ name, description }, { name: project.name, description: project.description }, id);
    assert.ok(source.includes(`  ${id}: () => import("../../examples/${id}.json"),`), `examples.ts has no import for ${id}`);
  }
  assert.equal(new Set(APPLICATIONS.map((a) => a.name)).size, 7);
});
