// SPEA2 follows ypea's SPEA2 bit for bit wherever no real power is left. Its own arithmetic (distances, fitness,
// truncation) is exact, and with both distribution indexes at 0 so is every power of SBX and polynomial mutation.
// With the default indexes (eta 20) the powers can differ in the last digit, as in NSGA-II, and the run is bounded.

import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCloseFront, assertSameFront } from "./parity.ts";
import { spea2, truncate } from "./spea2.ts";

for (const [name, what] of [
  ["spea2_zdt1_eta0", "on ZDT1"],
  ["spea2_odd_archive_eta0", "with an odd population, a smaller archive, a limit on the front and a budget that cuts a batch"],
  ["spea2_bnh_constrained_eta0", "with constraints and an objective to maximize"],
  ["spea2_three_eta0", "with three objectives"],
  ["spea2_x0_eta0", "from the baseline"],
  ["spea2_route_native", "with native operators on an ordering"],
  ["spea2_route_auto", "with space \"auto\" on an ordering, which works on the values themselves"],
]) test(`SPEA2 ${what} follows ypea's SPEA2 bit for bit`, () => assertSameFront(name, spea2));

// Measured on Node 26 against ypea 1.0.0 over 20 more seeded runs at the default settings (ZDT1 with 30
// variables, and a problem of three objectives): every run had the same entries and removals, and a value differed
// by at most 3.4e-16 of its objective's largest magnitude (9.0e-14 relative to itself, at a value close to 0).
test("SPEA2 with its default settings follows ypea's front entry by entry, its values within a relative 1e-15", (t) => {
  t.diagnostic(`largest relative difference ${assertCloseFront("spea2_zdt1_defaults", spea2, 1e-15)}`);
});

test("SPEA2's truncation removes the row closest to another, ties by the next distance, and the first of equal rows", () => {
  // four points on a line at 0, 1, 1.5 and 3: 1 and 1.5 are the closest pair, and 1 has its second neighbor at
  // 1 while 1.5 has it at 1.5, so the point at 1 goes
  assert.deepEqual(truncate([0, 0, 1, 0, 1.5, 0, 3, 0], 4, 2, 3), [0, 2, 3]);
  // equal rows: the first is removed
  assert.deepEqual(truncate([0, 0, 2, 0, 2, 0], 3, 2, 2), [0, 2]);
});
