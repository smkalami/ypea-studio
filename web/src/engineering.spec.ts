// Every engineering design problem of the gallery passes the project check, and the engine gives the
// best known value at the best known point. Where the pinned ypea is installed (.venv), the best
// known value and point are ypea's, and the objective and every g at that point are ypea's: bit for
// bit in a project without a power above 2, and within the language's relative 1e-12 in one with
// (** 3, 4 and 6 call C's pow in NumPy, which differs from JavaScript's for about 1 value in 3,000).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gap } from "../../engine/constraints.ts";
import { parseProject } from "../../engine/project.ts";
import { testCandidate } from "../../engine/run.ts";
import { ENGINEERING } from "./engineering.ts";

test("the engineering problems are ypea's six, the vessel in both forms, each once", () => {
  assert.deepEqual(ENGINEERING.map((e) => e.id), ["pressure_vessel", "pressure_vessel_continuous", "welded_beam", "spring", "speed_reducer", "three_bar_truss", "gear_train"]);
});

for (const e of ENGINEERING) {
  test(`${e.name}: the engine gives the best known value at the best known point`, () => {
    const project = parseProject(structuredClone(e.project));
    assert.equal(testCandidate(project, project.reference!.solution!).objective, project.reference!.objective);
  });
}

const root = fileURLToPath(new URL("../../", import.meta.url));
const python = [".venv/Scripts/python.exe", ".venv/bin/python"].map((p) => root + p).find(existsSync);
const YPEA = String.raw`
import json
import numpy as np
from ypea.problems import engineering as E
out = {}
for name, p in [("pressure_vessel", E.pressure_vessel()), ("pressure_vessel_continuous", E.pressure_vessel(mixed=False))] + [(n, getattr(E, n)()) for n in ("welded_beam", "spring", "speed_reducer", "three_bar_truss", "gear_train")]:
    x = p.info["x_opt"]
    x = x if isinstance(x, dict) else {p.vars[0].name: x}
    r = p.objective(type("S", (), {k: np.asarray(v)[None, ...] for k, v in x.items()}))
    f, g = r if isinstance(r, tuple) else (r, [[]])
    out[name] = {"optimum": p.optimum, "x": [float(v) for k in x for v in np.ravel(x[k])], "f": float(np.ravel(f)[0]), "g": [float(v) for v in np.ravel(g)]}
json.dump(out, __import__("sys").stdout)
`;

test("the best known value and point, and the objective and constraints there, are ypea's", (t) => {
  if (!python) return t.skip("the pinned ypea is not installed in .venv");
  const run = spawnSync(python, ["-I", "-c", YPEA], { encoding: "utf8", timeout: 120_000 });
  assert.equal(run.status, 0, run.stderr);
  const ypea = JSON.parse(run.stdout);
  for (const e of ENGINEERING) {
    const theirs = ypea[e.id], project = parseProject(structuredClone(e.project)), reference = project.reference!;
    assert.equal(reference.objective, theirs.optimum, `${e.id}: best known value`);
    assert.deepEqual(Object.values(reference.solution!).flat(), theirs.x, `${e.id}: best known point, in ypea's order`);
    const seen = testCandidate(project, reference.solution!), exact = !JSON.stringify(e.project).includes("**");
    const near = (a: number, b: number, size: number) => (exact ? a === b : Math.abs(a - b) <= 1e-12 * size);
    assert.ok(near(seen.objective, theirs.f, Math.abs(theirs.f)), `${e.id}: objective ${seen.objective}, ypea ${theirs.f}`);
    assert.equal(seen.checks.length, theirs.g.length);
    // a g near 0 is the difference of two large sides, so its last digit is measured against the sides
    seen.checks.forEach((c, i) => assert.ok(near(gap(c.op, c.left, c.right), theirs.g[i], Math.max(Math.abs(c.left), Math.abs(c.right))), `${e.id}: g of ${c.name}`));
  }
});
