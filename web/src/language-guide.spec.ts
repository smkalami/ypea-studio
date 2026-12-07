import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTINS, OPS } from "../../engine/lang/check.ts";
import { compile } from "../../engine/lang/index.ts";
import { BUILTIN_NAMES, GUIDE, OPS_GROUPS } from "./language-guide.ts";

test("every example of the guide is code that the language takes and runs", () => {
  const n = 5;
  const distance = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Math.abs(i - j)));
  for (const section of GUIDE) {
    if (!section.code) continue;
    const program = compile({
      functions: section.code,
      data: [{ name: "weight", kind: "float", shape: [n], values: [3, 1, 4, 1, 5] }, { name: "distance", kind: "float", shape: [n, n], values: distance },
        // a tensor of 2 workers by 3 tasks by 2 shifts
        { name: "cost", kind: "float", shape: [2, 3, 2], values: [4, 7, 5, 9, 6, 3, 8, 2, 7, 6, 3, 4] }],
      variables: [{ name: "x", kind: "float", shape: [n] }, { name: "take", kind: "int", shape: [n] }, { name: "route", kind: "int", shape: [n] }, { name: "t", kind: "float", shape: [2, 3] }],
      expressions: section.call ? [{ label: section.title, source: section.call }] : [],
      // the example of details is called as Studio calls it, never from an expression
      details: !section.call,
    });
    const solution = { x: Float64Array.of(1.5, -2, 3, 0.5, 4), take: Int32Array.of(1, 0, 1, 1, 0), route: Int32Array.of(3, 0, 4, 1, 2), t: Float64Array.of(1, 2, 3, 4, 5, 6) };
    const value = section.call ? program.expressions[0].value(solution) : program.details!.value(solution).flatMap((v) => (typeof v === "number" ? [v] : Array.from(v as ArrayLike<number>)));
    assert.ok([value].flat().every(Number.isFinite), `${section.title} gave ${value}`);
  }
});

test("the guide lists exactly the names that the language has", () => {
  assert.deepEqual(OPS_GROUPS.flatMap((group) => group.names).sort(), [...OPS.keys()].sort());
  assert.deepEqual(BUILTIN_NAMES, [...BUILTINS.keys()]);
});
