// MOEA/D follows ypea's MOEAD bit for bit wherever no real power is left: the weights, the neighborhoods and the
// three decompositions add and multiply in NumPy's order. With both distribution indexes at 0 every power of SBX
// and polynomial mutation is exact. With the default indexes (eta 20) the run is bounded, as for NSGA-II.

import assert from "node:assert/strict";
import { test } from "node:test";
import { dasDennis, moead } from "./moead.ts";
import { assertCloseFront, assertSameFront } from "./parity.ts";

for (const [name, what] of [
  ["moead_zdt1_eta0", "on ZDT1"],
  ["moead_zdt1_generational_eta0", "with generational updates, small neighborhoods, a limit on the front and a budget that cuts a batch"],
  ["moead_bnh_constrained_eta0", "with a weighted sum, constraints and an objective to maximize"],
  ["moead_three_pbi_eta0", "with the boundary intersection and three objectives"],
  ["moead_x0_eta0", "from the baseline"],
  ["moead_route_native", "with native operators on an ordering"],
  ["moead_route_auto", "with space \"auto\" on an ordering, which works on the values themselves"],
]) test(`MOEA/D ${what} follows ypea's MOEAD bit for bit`, () => assertSameFront(name, moead));

// Measured on Node 26 against ypea 1.0.0 over 20 more seeded runs at the default settings (ZDT1 with 30
// variables, and a problem of three objectives): every run had the same entries and removals, and a value differed
// by at most 2.0e-16 of its objective's largest magnitude (1.5e-13 relative to itself, at a value close to 0).
test("MOEA/D with its default settings follows ypea's front entry by entry, its values within a relative 1e-15", (t) => {
  t.diagnostic(`largest relative difference ${assertCloseFront("moead_zdt1_defaults", moead, 1e-15)}`);
});

test("The weights are the largest Das and Dennis lattice that fits, in ypea's order", () => {
  assert.equal(dasDennis(100, 3).length, 91);
  assert.equal(dasDennis(300, 3).length, 300);
  assert.deepEqual(dasDennis(4, 3), [[0, 0, 1], [0, 1, 0], [1, 0, 0]]);
  assert.deepEqual(dasDennis(3, 2), [[0, 1], [0.5, 0.5], [1, 0]]);
});
