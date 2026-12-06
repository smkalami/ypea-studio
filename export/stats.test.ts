// The statistical tests against SciPy's own answers (spec/stats/cases.json, written by
// spec/stats/make_cases.py). U must be equal. The p-value may differ from SciPy's by 1e-12 of
// its size, because the two add the same counts and the normal tail in another order.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { normalSf, rankSum, testsOf } from "./stats.ts";

const { cases } = JSON.parse(readFileSync(new URL("../spec/stats/cases.json", import.meta.url), "utf8"));
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.abs(b);

for (const c of cases) {
  test(`rank-sum test as SciPy gives it: ${c.name}`, () => {
    const got = rankSum(c.x, c.y);
    assert.equal(got.u, c.u);
    assert.equal(got.method, c.method);
    if (c.p === null) assert.ok(Number.isNaN(got.p), `p is ${got.p}, SciPy gives NaN`);
    else assert.ok(close(got.p, c.p), `p is ${got.p}, SciPy gives ${c.p}`);
  });
}

test("the normal tail agrees with known values", () => {
  // scipy.stats.norm.sf at 0, 1, 1.96, 3 and 8
  for (const [z, sf] of [[0, 0.5], [1, 0.15865525393145707], [1.96, 0.024997895148220435], [3, 0.0013498980316300933], [8, 6.22096057427174e-16]]) {
    assert.ok(close(normalSf(z), sf), `${z}: ${normalSf(z)} against ${sf}`);
  }
});

test("each solver is tested against the one with the best median, and a solver with no counted run is not tested", () => {
  const experiments = [
    { values: [5, 6, 7], objective: { median: 6 } },
    { values: [1, 2, 3, 4], objective: { median: 2.5 } },
    { values: [] },
  ];
  const min = testsOf({ sense: "min", experiments });
  assert.equal(min.best, 1);
  assert.deepEqual(min.tests.map((t) => t?.u), [12, undefined, undefined]);
  const max = testsOf({ sense: "max", experiments });
  assert.equal(max.best, 0);
  assert.deepEqual(max.tests.map((t) => t?.u), [undefined, 0, undefined]);
  assert.equal(testsOf({ sense: "min", experiments: [{ values: [] }] }).best, undefined);
});
