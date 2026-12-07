// The indicators against ypea's indicators.py and its experiment rule, bit for bit (spec/parity/indicators.json,
// written by make_cases.py indicators).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { frontIndicators, gd, gdPlus, hypervolume, igd, igdPlus, indicatorBasis, spacing } from "./indicators.ts";

const cases = JSON.parse(readFileSync(new URL("../spec/parity/indicators.json", import.meta.url), "utf8"));
const number = (v: number | string) => (v === "inf" ? Infinity : v === "-inf" ? -Infinity : (v as number));

test("GD, IGD, GD+, IGD+, the hypervolume and spacing match ypea's bit for bit", () => {
  for (const s of cases.sets) {
    const where = `${s.points.length} points of ${s.ref.length} objectives`;
    assert.equal(hypervolume(s.points, s.ref), s.hypervolume, `hypervolume, ${where}`);
    assert.equal(gd(s.points, s.front), s.gd, `GD, ${where}`);
    assert.equal(igd(s.points, s.front), s.igd, `IGD, ${where}`);
    assert.equal(gdPlus(s.points, s.front), s.gd_plus, `GD+, ${where}`);
    assert.equal(igdPlus(s.points, s.front), s.igd_plus, `IGD+, ${where}`);
    if (s.spacing !== null) assert.equal(spacing(s.points), s.spacing, `spacing, ${where}`);
  }
});

test("a run's IGD and normalized hypervolume follow ypea's experiment rule bit for bit", () => {
  for (const r of cases.runs) {
    const signs = r.senses.map((s: string) => (s === "min" ? 1 : -1));
    const basis = indicatorBasis(signs, r.front ?? undefined, r.ref_point ?? undefined)!;
    const out = frontIndicators(basis, r.values.map((row: (number | string)[]) => row.map(number)), r.violations);
    assert.equal(out.igd, r.igd, `IGD with ${r.senses}`);
    assert.equal(out.hypervolume, r.hypervolume, `hypervolume with ${r.senses}`);
  }
});

test("the hypervolume is refused above 3 objectives, where ypea samples with NumPy's generator", () => {
  assert.throws(() => hypervolume([[0, 0, 0, 0]], [1, 1, 1, 1]), /up to 3 objectives/);
  assert.equal(indicatorBasis([1, 1]), null);
});
