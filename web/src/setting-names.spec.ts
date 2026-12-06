// Every setting of every solver has a readable name, and the rules for unused settings name real settings.

import assert from "node:assert/strict";
import { test } from "node:test";
import { METHODS } from "../../engine/methods/index.ts";
import { settingName, unusedSetting } from "../../export/setting-names.ts";

test("every setting of every solver has a readable name", () => {
  const missing = Object.values(METHODS).flatMap((m) => Object.keys(m.params).filter((key) => !settingName(m.id, key)?.trim()).map((key) => `${m.id}.${key}`));
  assert.deepEqual(missing, []);
});

test("a setting is unused only under the rules read in ypea", () => {
  const at = (solver: string, given: Record<string, unknown>) => (key: string) => (Object.hasOwn(given, key) ? given[key] : METHODS[solver].params[key].default);
  // at the defaults, w_final is set and the selection is the roulette wheel
  assert.match(unusedSetting("pso", "w_damp", at("pso", {}))!, /final inertia/);
  assert.match(unusedSetting("ga", "tournament_size", at("ga", {}))!, /tournament/);
  assert.equal(unusedSetting("de", "beta_min", at("de", {})), undefined);
  assert.equal(unusedSetting("pso", "w_damp", at("pso", { w_final: null })), undefined);
  assert.match(unusedSetting("ga", "selection_pressure", at("ga", { selection: "tournament" }))!, /roulette/);
  assert.equal(unusedSetting("ga", "tournament_size", at("ga", { selection: "tournament" })), undefined);
  assert.match(unusedSetting("hill_climbing", "batch", at("hill_climbing", { improvement: "best" }))!, /best improvement/);
  assert.match(unusedSetting("vns", "batch", at("vns", { variant: "reduced" }))!, /reduced/);
  assert.match(unusedSetting("ils", "temperature", at("ils", {}))!, /lsmc/);
  assert.equal(unusedSetting("ils", "temperature", at("ils", { acceptance: "lsmc" })), undefined);
});
