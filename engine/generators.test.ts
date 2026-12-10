import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { APPLICATIONS } from "../examples/applications.ts";
import { defaultSizes, GENERATORS } from "./generators.ts";
import { detailsHasPair, detailsOf, isPair, parseProject, TRY_FIELD, tryExpression, type Project } from "./project.ts";
import { randomCandidate, testCandidate } from "./run.ts";

const tsp = GENERATORS.find((g) => g.id === "tsp")!;

const RUN = { method: "random", settings: {}, budget: 100, seed: 1 };
const asProject = (made: object) => parseProject(structuredClone({ ...made, run: RUN }));

for (const g of GENERATORS) {
  test(`${g.name}: the same sizes and seed give the same project, another seed another`, () => {
    const size = defaultSizes(g);
    assert.deepEqual(g.make(size, 7), g.make(size, 7));
    // n-queens has no random data, so its seed changes nothing but the words
    if (g.id !== "nqueens") assert.notDeepEqual(g.make(size, 7).data, g.make(size, 8).data);
  });

  test(`${g.name}: the project passes the check at the smallest, default and largest sizes, and its baseline and reference hold`, () => {
    const sizes = [Object.fromEntries(g.sizes.map((f) => [f.key, f.min])), defaultSizes(g)];
    // the largest of every size at once could be refused as a whole (a fleet too small), so the largest are tried one at a time
    for (const f of g.sizes) sizes.push({ ...defaultSizes(g), [f.key]: f.max });
    for (const size of sizes) for (const encoding of g.encodings?.map((e) => e.value) ?? [undefined]) {
      let made;
      try {
        made = g.make(size, 1, encoding);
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
  const hub = GENERATORS.find((g) => g.id === "hub_location")!;
  assert.throws(() => hub.make({ nodes: 5, hubs: 6 }, 1), /must not be larger than the number of nodes/);
});

test("n-queens: the explicit board has no pair on a diagonal for every size of the dialog", () => {
  const g = GENERATORS.find((x) => x.id === "nqueens")!;
  for (let n = g.sizes[0].min; n <= g.sizes[0].max; n++) {
    const project = asProject(g.make({ queens: n }, 1));
    assert.equal(testCandidate(project, project.reference!.solution!).objective, 0, `${n} queens`);
  }
});

test("generalized assignment and transportation keep the rules of their kind", () => {
  const get = (id: string) => GENERATORS.find((g) => g.id === id)!;
  const table = (made: { data?: unknown[] }, name: string) => (made.data as { name: string; values: number[] & number[][] }[]).find((t) => t.name === name)!.values;
  // GAP, type D: each cost is 111 minus its resource, give or take 10, and each capacity at least 80 percent of the machine's share
  const gap = get("gap").make({ jobs: 30, machines: 6 }, 3), resource = table(gap, "resource"), cost = table(gap, "cost"), capacity = table(gap, "capacity");
  resource.forEach((row: number[], i: number) => row.forEach((r, j) => assert.ok(r >= 1 && r <= 100 && Math.abs(cost[i][j] - (111 - r)) <= 10)));
  capacity.forEach((c: number, i: number) => assert.ok(c >= Math.floor((0.8 * resource[i].reduce((a: number, b: number) => a + b, 0)) / 6)));
  // transportation: more supply than demand, and the baseline ships every source's supply
  const shipping = get("transportation").make({ sources: 5, destinations: 8 }, 3), supply = table(shipping, "supply"), demand = table(shipping, "demand");
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  assert.ok(sum(supply) > 1.15 * sum(demand));
  (shipping.baseline!.solution.x as number[][]).forEach((row, i) => assert.equal(sum(row), supply[i]));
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
    ...GENERATORS.flatMap((g) => (g.encodings?.map((e) => e.value) ?? [undefined]).map((e) => [`${g.id} ${e ?? ""}`, asProject(g.make(defaultSizes(g), 3, e))] as [string, Project])),
    ...readdirSync(new URL("../examples/instances/", import.meta.url)).filter((f) => f.endsWith(".json")).map((f) => [f, asProject(read(`../examples/instances/${f}`))] as [string, Project]),
  ];
  for (const [id, project] of projects) {
    // a solution that the project states, else a random one
    const solution = project.reference?.solution ?? project.baseline?.solution ?? randomCandidate(project, 5);
    const outcome = detailsOf(project, solution);
    assert.ok(outcome && "details" in outcome, `${id}: ${JSON.stringify(outcome)}`);
    assert.ok(outcome.details.length >= 2, id);
    for (const { name, value } of outcome.details) {
      assert.ok([value].flat(2).every(Number.isFinite), `${id}, ${name}: ${value}`);
      // a pair (t, y) has two lists of one length, and its first rises so that the chart reads from left to right
      const lists = isPair(value) ? value : [value].filter(Array.isArray);
      assert.ok(lists.every((list) => list.length >= 2 && list.length === lists[0].length), `${id}, ${name}`);
      if (isPair(value)) assert.ok(value[0].every((t, i) => i === 0 || t > value[0][i - 1]), `${id}, ${name}`);
    }
  }
});

test("an error in details is given with its function and line, and never thrown", () => {
  const made = tsp.make({ cities: 6 }, 1);
  const project = asProject({ ...made, functions: "def details(route):\n    return {\"Far\": route[len(route)]}\n" });
  assert.deepEqual(detailsOf(project, project.baseline!.solution), { error: "A position is out of range. Positions start at 0, and the last one is the length minus 1.", field: "details", line: 2 });
  assert.equal(detailsOf(asProject({ ...made, functions: undefined }), project.baseline!.solution), undefined);
});

test("detailsHasPair says whether details gives a pair (t, y), and is false when it cannot tell", () => {
  const made = tsp.make({ cities: 6 }, 1);
  const pair = "def details(route):\n    return {\"Legs\": (route * 1, route * 2), \"First\": route[0]}\n";
  assert.equal(detailsHasPair(asProject({ ...made, functions: pair })), true);
  assert.equal(detailsHasPair(asProject({ ...made, functions: "def details(route):\n    return {\"First\": route[0], \"All\": route}\n" })), false);
  assert.equal(detailsHasPair(asProject({ ...made, functions: undefined })), false);
  // text that the translator refuses: false, not an error
  assert.equal(detailsHasPair({ ...asProject({ ...made, functions: pair }), functions: "def details(route):\n    return {\"Legs\": (route, 1)}\n" }), false);
});

test("tryExpression gives a value of any shape, or the error with its field, line and column, and never throws", () => {
  const made = tsp.make({ cities: 6 }, 1);
  const project = asProject({ ...made, functions: "def twice(r):\n    return r * 2\n\ndef far(r):\n    return r[len(r)]\n" });
  const route = project.baseline!.solution;
  const first = (route.route as number[])[0];
  assert.deepEqual(tryExpression(project, route, "route[0] + 1"), { value: first + 1, shape: "number" });
  assert.deepEqual(tryExpression(project, route, "twice(route)"), { value: (route.route as number[]).map((c) => c * 2), shape: "list" });
  assert.equal((tryExpression(project, route, "distance") as { shape: string }).shape, "table");
  // an error of the language in the expression, with its line and column
  assert.deepEqual(tryExpression(project, route, "route +"), { ...tryExpression(project, route, "route +"), field: TRY_FIELD, line: 1 });
  assert.ok("column" in tryExpression(project, route, "route +"));
  // a run error inside a function names the function and its line in the whole text
  assert.deepEqual(tryExpression(project, route, "far(route)"), { error: "A position is out of range. Positions start at 0, and the last one is the length minus 1.", field: "far", line: 5 });
  // a candidate that does not fit the variables
  assert.match((tryExpression(project, { route: [0, 1] }, "route[0]") as { error: string }).error, /^This candidate does not fit the variables as they are now: /);
});
