// MOPSO follows ypea's MOPSO bit for bit when its mutation probability needs no real power: with mutation_decay 5
// the exponent 5 / mutation_decay is 1, and with 0 mutation is off (its draws still happen). Other values raise
// 1 - t to a real power, which can differ from Python's in the last digit, and the run is bounded.

import assert from "node:assert/strict";
import { test } from "node:test";
import { hypercubes, mopso } from "./mopso.ts";
import { assertCloseFront, assertSameFront } from "./parity.ts";

for (const [name, what] of [
  ["mopso_zdt1_exact", "on ZDT1"],
  ["mopso_zdt1_small_repository", "with a small repository and grid, no mutation, a limit on the front and a budget that cuts a batch"],
  ["mopso_bnh_constrained", "with constraints and an objective to maximize"],
  ["mopso_three", "with three objectives"],
  ["mopso_x0", "from the baseline"],
]) test(`MOPSO ${what} follows ypea's MOPSO bit for bit`, () => assertSameFront(name, mopso));

// Measured on Node 26 against ypea 1.0.0 over 20 more seeded runs at the default settings (ZDT1 with 30
// variables, and a problem of three objectives): every run had the same entries and removals, and a value differed
// by at most 2.5e-18 of its objective's largest magnitude (1.3e-16 relative to itself, at a value close to 0).
test("MOPSO with its default settings follows ypea's front entry by entry, its values within a relative 1e-15", (t) => {
  t.diagnostic(`largest relative difference ${assertCloseFront("mopso_zdt1_defaults", mopso, 1e-15)}`);
});

test("The hypercubes are numbered in the lexicographic order of their cells", () => {
  // two objectives, two divisions: cells (0, 1), (1, 0), (0, 1) and (1, 1) for the last, at the top of both ranges
  const { index, counts } = hypercubes([0, 1, 1, 0, 0.2, 0.9, 1, 1], 4, 2, 2);
  assert.deepEqual([...index], [0, 1, 0, 2]);
  assert.deepEqual(counts, [2, 1, 1]);
});
