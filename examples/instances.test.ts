import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject, type Project } from "../engine/project.ts";
import { testCandidate } from "../engine/run.ts";
import { INSTANCES } from "./instances/index.ts";

const folder = new URL("instances/", import.meta.url);
const open = (id: string): Project => parseProject({ ...JSON.parse(readFileSync(new URL(`${id}.json`, folder), "utf8")), run: { method: "ga", settings: {}, budget: 100, seed: 1 } });
const column = (p: Project, name: string) => p.data!.flatMap((t) => (t.kind === "columns" ? t.columns : [])).find((c) => c.name === name)!.values;
const table = (p: Project, name: string) => (p.data!.find((t) => t.name === name) as { values: number[][] }).values;

test("every record has its project, with the best known value as the reference", () => {
  const files = readdirSync(folder).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(INSTANCES.map((r) => r.id).sort(), files);
  for (const r of INSTANCES) {
    const p = open(r.id);
    assert.equal(p.reference?.objective, r.best.value, r.id);
    assert.ok(r.source && r.url && r.citation && r.license && r.best.source && r.fetched, r.id);
    if (p.baseline) assert.ok(Number.isFinite(testCandidate(p, p.baseline.solution).objective), r.id);
  }
});

test("Studio's text gives cap71's optimal cost on the best set of sites", () => {
  const p = open("cap71"), opening = column(p, "opening_cost"), cost = table(p, "cost"), m = opening.length;
  // every set of open sites, with plain arithmetic, for the best one
  let best = Infinity, bestSet = 0;
  for (let set = 1; set < 1 << m; set++) {
    let total = 0;
    for (let i = 0; i < m; i++) if (set & (1 << i)) total += opening[i];
    for (const row of cost) total += Math.min(...row.filter((_, i) => set & (1 << i)));
    if (total < best) (best = total, bestSet = set);
  }
  const open_ = Array.from({ length: m }, (_, i) => (bestSet >> i) & 1);
  assert.equal(Math.round(testCandidate(p, { open: open_ }).objective * 1000) / 1000, p.reference!.objective);
});

test("the graphs of Mycielski can be colored without a conflict with their number of colors, and not with one fewer", () => {
  for (const [id, colors] of [["myciel3", 4], ["myciel4", 5]] as const) {
    const p = open(id), adjacent = table(p, "adjacent"), n = adjacent.length;
    const color = new Array<number>(n).fill(-1);
    const fits = (k: number, i = 0): boolean => {
      if (i === n) return true;
      for (let c = 0; c < k; c++) {
        if (adjacent[i].some((e, j) => e && color[j] === c)) continue;
        color[i] = c;
        if (fits(k, i + 1)) return true;
      }
      color[i] = -1;
      return false;
    };
    assert.equal(fits(colors - 1), false, id);
    assert.ok(fits(colors), id);
    assert.equal(testCandidate(p, { color }).objective, 0, id);
  }
});
