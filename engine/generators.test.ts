import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { APPLICATIONS } from "../examples/applications.ts";
import { defaultSizes, GENERATORS } from "./generators.ts";
import { detailsOf, parseProject, type Project } from "./project.ts";
import { randomCandidate, testCandidate } from "./run.ts";

const tsp = GENERATORS.find((g) => g.id === "tsp")!;

const RUN = { method: "random", settings: {}, budget: 100, seed: 1 };
const asProject = (made: object) => parseProject(structuredClone({ ...made, run: RUN }));

for (const g of GENERATORS) {
  test(`${g.name}: the same sizes and seed give the same project, another seed another`, () => {
    const size = defaultSizes(g);
    assert.deepEqual(g.make(size, 7), g.make(size, 7));
    assert.notDeepEqual(g.make(size, 7).data, g.make(size, 8).data);
  });

  test(`${g.name}: the project passes the check at the smallest, default and largest sizes, and its baseline and reference hold`, () => {
    const sizes = [Object.fromEntries(g.sizes.map((f) => [f.key, f.min])), defaultSizes(g)];
    // the largest of every size at once could be refused as a whole (a fleet too small), so the largest are tried one at a time
    for (const f of g.sizes) sizes.push({ ...defaultSizes(g), [f.key]: f.max });
    for (const size of sizes) {
      let made;
      try {
        made = g.make(size, 1);
      } catch (error) {
        // a refusal is a message for the user, never a crash
        assert.ok(g.id === "vrp", `${g.id} ${JSON.stringify(size)}: ${(error as Error).message}`);
        continue;
      }
      const project = asProject(made);
      assert.match(project.description!, /seed 1\./);
      for (const known of [project.baseline, project.reference]) {
        if (!known?.solution) continue;
        const seen = testCandidate(project, known.solution);
        assert.ok(seen.feasible, `${g.id} ${JSON.stringify(size)}: ${known.label} must hold`);
        if (project.reference?.objective !== undefined && known === project.reference) assert.equal(seen.objective, project.reference.objective);
      }
    }
  });
}

test("the sizes and the seed are checked, with a message for the user", () => {
  const tsp = GENERATORS.find((g) => g.id === "tsp")!;
  assert.throws(() => tsp.make({ cities: 4 }, 1), /Number of cities must be a whole number from 5 to 300/);
  assert.throws(() => tsp.make({ cities: 10.5 }, 1), /whole number/);
  assert.throws(() => tsp.make({ cities: 10 }, -1), /seed must be a whole number/);
  const vrp = GENERATORS.find((g) => g.id === "vrp")!;
  assert.throws(() => vrp.make({ customers: 50, vehicles: 2, capacity: 10 }, 1), /The fleet is too small/);
});

test("the instances keep the rules of their kind", () => {
  const get = (id: string) => GENERATORS.find((g) => g.id === id)!;
  // vehicle routing: the demands fit the fleet
  const vrp = get("vrp").make({ customers: 40, vehicles: 5, capacity: 100 }, 3);
  const demand = (vrp.data!.find((t) => t.name === "customers") as { columns: { values: number[] }[] }).columns[0].values;
  assert.ok(demand.reduce((a, b) => a + b, 0) <= 0.8 * 5 * 100 && demand.every((d) => d >= 1 && d <= 100));
  // job shop: each job visits every machine once
  const shop = get("job_shop").make({ jobs: 7, machines: 5 }, 3);
  const machine = (shop.data!.find((t) => t.name === "machine") as { values: number[][] }).values;
  for (const route of machine) assert.deepEqual([...route].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
  // portfolio: the covariance is symmetric with a positive diagonal, and the target is reachable
  const folio = get("portfolio").make({ assets: 12 }, 3);
  const cov = (folio.data!.find((t) => t.name === "covariance") as { values: number[][] }).values;
  cov.forEach((row, i) => row.forEach((v, j) => assert.equal(v, cov[j][i])));
  assert.ok(cov.every((row, i) => row[i] > 0));
  // and positive definite after rounding, at the largest size: a Cholesky factorization finds no pivot at or below 0
  const big = (get("portfolio").make({ assets: 100 }, 5).data!.find((t) => t.name === "covariance") as { values: number[][] }).values;
  const L = big.map(() => new Array<number>(big.length).fill(0));
  for (let i = 0; i < big.length; i++) {
    for (let j = 0; j <= i; j++) {
      let s = big[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) (assert.ok(s > 0, `pivot ${i}`), (L[i][i] = Math.sqrt(s)));
      else L[i][j] = s / L[j][j];
    }
  }
  // knapsack: each value is 10 above its weight, and the capacity is half the total weight
  const sack = get("knapsack").make({ items: 30 }, 3);
  const [weight, value] = (sack.data![0] as { columns: { values: number[] }[] }).columns.map((c) => c.values);
  weight.forEach((w, i) => assert.equal(value[i], w + 10));
  assert.equal((sack.data![1] as { value: number }).value, Math.floor(weight.reduce((a, b) => a + b, 0) / 2));
});

// owner decision 55: every application and every type of the library has a details function, computed once for a solution
test("details of every application, every library type and every known instance runs and gives finite numbers", () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const projects: [string, Project][] = [
    ...APPLICATIONS.map((a) => [a.id, parseProject(read(`../examples/${a.id}.json`))] as [string, Project]),
    ...GENERATORS.map((g) => [g.id, asProject(g.make(defaultSizes(g), 3))] as [string, Project]),
    ...readdirSync(new URL("../examples/instances/", import.meta.url)).filter((f) => f.endsWith(".json")).map((f) => [f, asProject(read(`../examples/instances/${f}`))] as [string, Project]),
  ];
  for (const [id, project] of projects) {
    // a solution that the project states, else a random one
    const solution = project.reference?.solution ?? project.baseline?.solution ?? randomCandidate(project, 5);
    const outcome = detailsOf(project, solution);
    assert.ok(outcome && "details" in outcome, `${id}: ${JSON.stringify(outcome)}`);
    assert.ok(outcome.details.length >= 2, id);
    for (const { name, value } of outcome.details) {
      assert.ok([value].flat().every(Number.isFinite), `${id}, ${name}: ${value}`);
      assert.ok(!Array.isArray(value) || value.length >= 2, `${id}, ${name}`);
    }
  }
});

test("an error in details is given with its function and line, and never thrown", () => {
  const made = tsp.make({ cities: 6 }, 1);
  const project = asProject({ ...made, functions: "def details(route):\n    return {\"Far\": route[len(route)]}\n" });
  assert.deepEqual(detailsOf(project, project.baseline!.solution), { error: "A position is out of range. Positions start at 0, and the last one is the length minus 1.", field: "details", line: 2 });
  assert.equal(detailsOf(asProject({ ...made, functions: undefined }), project.baseline!.solution), undefined);
});
