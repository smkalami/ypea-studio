// NSGA-II follows ypea's NSGAII bit for bit wherever no real power is left. SBX and polynomial mutation raise
// numbers to the powers eta + 1 and 1 / (eta + 1), and Math.pow differs from NumPy's pow in the last digit for
// about one number in 3,000 (measured on Node 26 against NumPy 2.5). With both distribution indexes at
// 0 every power is one of NumPy's exact shortcuts (npPow), and the runs are identical. The default settings are
// bounded below.

import { test } from "node:test";
import { nsga2 } from "./nsga2.ts";
import { assertCloseFront, assertSameFront } from "./parity.ts";

for (const [name, what] of [
  ["nsga2_zdt1_eta0", "on ZDT1"],
  ["nsga2_zdt1_odd_eta0", "with an odd population size"],
  ["nsga2_zdt1_archive_eta0", "with a limit on the archive"],
  ["nsga2_bnh_constrained_eta0", "with constraints and an objective to maximize"],
  ["nsga2_three_eta0", "with three objectives"],
  ["nsga2_x0_eta0", "from the baseline"],
  ["nsga2_route_native", "with native operators on an ordering"],
  ["nsga2_route_auto", "with space \"auto\" on an ordering, which works on the values themselves"],
  ["nsga2_route_auto_eta0", "with space \"auto\" on an ordering and its own SBX and mutation, which work on the codes"],
]) test(`NSGA-II ${what} follows ypea's NSGAII bit for bit`, () => assertSameFront(name, nsga2));

// With the default settings (eta = 20): the same solutions enter and leave the front at the same evaluations, and
// their values agree to the last digits. Measured on Node 26 against ypea 1.0.0: at most 5.4e-16 relative on these
// two parity runs, and over 20 more seeded runs of ZDT1 the final hypervolumes differ by at most 1.3e-16 relative.
// The bound is the larger figure, rounded up.
test("NSGA-II with its default settings follows ypea's front entry by entry, its values within a relative 1e-15", (t) => {
  for (const name of ["nsga2_zdt1_defaults", "nsga2_zdt1_pop100"]) t.diagnostic(`${name}: largest relative difference ${assertCloseFront(name, nsga2, 1e-15)}`);
});
