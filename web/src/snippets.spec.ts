import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { defNames } from "./names.ts";
import { SNIPPET_GROUPS, SNIPPETS } from "./snippets.ts";

// engine/lang/lang.test.ts runs every case of cases.json against real Python's answer. This test
// makes sure that the snippets are among those cases exactly as the picker inserts them.
const cases: { name: string; expression: string; functions?: string; error?: string }[] =
  JSON.parse(readFileSync(new URL("../../spec/language/cases.json", import.meta.url), "utf8")).cases;

test("every snippet is a case answered by real Python, with the same text", () => {
  for (const s of SNIPPETS) {
    const c = cases.find((c) => c.name === `snippet ${s.id}`);
    assert.ok(c, `${s.id} has no case: run spec/language/make_cases.py`);
    assert.equal(c.functions, s.code, `${s.id}: the code differs from its case`);
    assert.equal(c.expression, s.call, `${s.id}: the call differs from its case`);
    assert.equal(c.error, undefined, `${s.id} raises in Python`);
  }
  assert.equal(cases.filter((c) => c.name.startsWith("snippet ")).length, SNIPPETS.length, "a case of a snippet that is gone");
});

test("each snippet defines one function named by its id, in a known group", () => {
  assert.equal(new Set(SNIPPETS.map((s) => s.id)).size, SNIPPETS.length);
  for (const s of SNIPPETS) {
    assert.deepEqual(defNames(s.code), [s.id]);
    assert.ok(SNIPPET_GROUPS.includes(s.group), `${s.id}: unknown group ${s.group}`);
    assert.ok(!s.call.includes("\n"), `${s.id}: a call fits on one line`);
  }
  for (const g of SNIPPET_GROUPS) assert.ok(SNIPPETS.some((s) => s.group === g), `${g} is empty`);
});
