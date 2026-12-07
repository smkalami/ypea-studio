// The setting `space` of GA, SA and the solvers of several objectives: ypea's resolve_space for "auto" (the default
// from ypea 1.1.0), and runs stored under an earlier release, which keep "encoded" where they relied on that default.

import assert from "node:assert/strict";
import { test } from "node:test";
import { METHODS, searchSpace, withResolvedSpace } from "./methods/index.ts";
import { keptSpace } from "./project.ts";

test("space auto works on the values exactly when every variable is an ordering, selection or partition type", () => {
  const ordered = ["permutation", "partition", "binary_selection"];
  assert.equal(searchSpace(METHODS.ga, {}, ordered), "native");
  assert.equal(searchSpace(METHODS.sa, { space: "auto" }, ["selection", "binary_partition"]), "native");
  assert.equal(searchSpace(METHODS.ga, {}, ["permutation", "real"]), "encoded");
  assert.equal(searchSpace(METHODS.ga, {}, []), "encoded");
  assert.equal(searchSpace(METHODS.ga, { space: "encoded" }, ordered), "encoded");
  assert.equal(searchSpace(METHODS.ga, { space: "native" }, ["real"]), "native");
  // a changed setting of SBX or polynomial mutation is written as an operator object on the codes, and ypea then chooses the codes
  assert.equal(searchSpace(METHODS.nsga2, {}, ordered), "native");
  assert.equal(searchSpace(METHODS.nsga2, { crossover_eta: 20 }, ordered), "native");
  assert.equal(searchSpace(METHODS.nsga2, { mutation_eta: 5 }, ordered), "encoded");
  assert.equal(searchSpace(METHODS.moead, { crossover_prob: 0.9 }, ordered), "encoded");
});

test("a run stored before ypea 1.1.0 keeps space encoded where it relied on the old default", () => {
  const types = ["permutation"];
  const sa = { method: "sa", settings: { pop_size: 5 } };
  assert.deepEqual(keptSpace(sa, types, "1.0.1").settings, { pop_size: 5, space: "encoded" });
  assert.deepEqual(keptSpace(sa, types, "0.4.0").settings, { pop_size: 5, space: "encoded" });
  // not before the setting existed, not from 1.1.0 on, not where auto gives the codes anyway, and never over a given value
  for (const version of ["0.3.2", "1.1.0", "2.0.0", undefined]) assert.equal(keptSpace(sa, types, version), sa);
  assert.deepEqual(keptSpace(sa, ["permutation", "real"], "1.0.1").settings, { pop_size: 5 });
  assert.deepEqual(keptSpace({ method: "ga", settings: { space: "native" } }, types, "1.0.1").settings, { space: "native" });
  assert.deepEqual(keptSpace({ method: "pso", settings: {} }, types, "1.0.1").settings, {});
  // the solvers inside a setting
  const nested = { method: "sequence", settings: { stages: [{ method: "ga", settings: {}, share: 0.5 }, { method: "hill_climbing", settings: { local_search: { method: "sa", settings: {} } }, share: 0.5 }] } };
  assert.deepEqual(keptSpace(nested, types, "1.0.0").settings.stages, [
    { method: "ga", settings: { space: "encoded" }, share: 0.5 },
    { method: "hill_climbing", settings: { local_search: { method: "sa", settings: { space: "encoded" } } }, share: 0.5 },
  ]);
});

test("two setups compared by the space they resolve to differ only when they search different spaces", () => {
  const same = (a: object, b: object, types: string[], method = METHODS.ga) =>
    withResolvedSpace(method, a, types).space === withResolvedSpace(method, b, types).space;
  assert.ok(same({ space: "encoded" }, { space: "auto" }, ["binary"]));
  assert.ok(same({ space: "encoded" }, {}, ["real", "permutation"]));
  assert.ok(same({ space: "native" }, {}, ["permutation"]));
  assert.ok(!same({ space: "encoded" }, { space: "auto" }, ["permutation"]));
  assert.ok(!same({ space: "encoded" }, { space: "native" }, ["binary"]));
  assert.ok(!same({ space: "encoded" }, {}, ["permutation"], METHODS.nsga2));
  assert.ok(same({ space: "encoded" }, { mutation_eta: 5 }, ["permutation"], METHODS.nsga2));
  // a solver without the setting is left as it is
  assert.deepEqual(withResolvedSpace(METHODS.pso, { w: 1 }, ["permutation"]), { w: 1 });
});
