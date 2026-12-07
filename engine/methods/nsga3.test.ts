// NSGA-III follows ypea's NSGAIII. Its normalization solves a small linear system (np.linalg.solve) and its
// association multiplies matrices (fn @ u.T), which NumPy hands to LAPACK and BLAS. Studio does both in plain
// arithmetic, and the results feed only choices (which line a point joins, which point is kept), never a stored
// value. With both distribution indexes at 0 the runs below are the same, bit for bit.

import assert from "node:assert/strict";
import { test } from "node:test";
import { referencePoints, nsga3 } from "./nsga3.ts";
import { assertCloseFront, assertSameFront } from "./parity.ts";

for (const [name, what] of [
  ["nsga3_zdt1_eta0", "on ZDT1"],
  ["nsga3_odd_eta0", "with an odd population, a limit on the front and a budget that cuts a batch"],
  ["nsga3_bnh_constrained_eta0", "with constraints and an objective to maximize"],
  ["nsga3_three_eta0", "with three objectives and the automatic population"],
  ["nsga3_three_layers_eta0", "with two layers of reference points"],
  ["nsga3_x0_eta0", "from the baseline"],
  ["nsga3_route_native", "with native operators on an ordering"],
  ["nsga3_route_auto", "with space \"auto\" on an ordering, which works on the values themselves"],
  ["nsga3_six_eta0", "with six objectives, two default layers and a 6 by 6 solve"],
]) test(`NSGA-III ${what} follows ypea's NSGAIII bit for bit`, () => assertSameFront(name, nsga3));

// Measured on Node 26 against ypea 1.0.0 over 20 more seeded runs at the default settings (ZDT1 with 30
// variables, and a problem of three objectives): every run had the same entries and removals, and a value differed
// by at most 8.0e-17 of its objective's largest magnitude (5.6e-15 relative to itself, at a value close to 0).
test("NSGA-III with its default settings follows ypea's front entry by entry, its values within a relative 1e-15", (t) => {
  t.diagnostic(`largest relative difference ${assertCloseFront("nsga3_three_defaults", nsga3, 1e-15)}`);
});

test("The reference points are the Das and Dennis lattice, the inside layer shrunk toward the center", () => {
  assert.equal(referencePoints(3, [12]).length, 91);
  const two = referencePoints(3, [1, 1]);
  assert.deepEqual(two.slice(3).map((r) => r.map((x) => Math.round(x * 1e12) / 1e12)), [[1 / 6, 1 / 6, 2 / 3], [1 / 6, 2 / 3, 1 / 6], [2 / 3, 1 / 6, 1 / 6]].map((r) => r.map((x) => Math.round(x * 1e12) / 1e12)));
});
