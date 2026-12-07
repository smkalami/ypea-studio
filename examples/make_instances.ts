// Writes the known instances of the problem library (owner decision 52): node examples/make_instances.ts
// Each one is read from an unchanged source file in examples/instances/sources/, as fetched from
// its official page on the date in its record, and written as a project without a solver
// (examples/instances/<id>.json) that the New Problem gallery opens. The records, with the source,
// the citation, the license and the best known value with where it is published, go to
// examples/instances/index.ts, which the gallery and the documentation show.
//
// Only sources whose terms allow copying are used: OR-Library is under the MIT license
// (examples/instances/NOTICE.md). The two graphs of Mycielski are built from their definition, so
// no file is copied for them. TSPLIB, CVRPLIB and the DIMACS coloring files state no license, so
// they are not shipped: the app imports them from a file the user downloads (engine/tsplib.ts).

import { readFileSync, writeFileSync } from "node:fs";
import { defaultSizes, type Generated, GENERATORS } from "../engine/generators.ts";
import { type DataTable, parseProject } from "../engine/project.ts";
import { testCandidate } from "../engine/run.ts";
import type { InstanceRecord } from "./instances/record.ts";

const here = (path: string) => new URL(path, import.meta.url);
const tokens = (file: string) => readFileSync(here(`instances/sources/${file}`), "utf8").trim().split(/\s+/);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const header = { format: "ypea-studio-project" as const, version: 1 };
const FETCHED = "2026-12-07";
const ORLIB = "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/";
const MIT = { license: "MIT (OR-Library, J. E. Beasley)", licenseUrl: `${ORLIB}legal.html` };

/** The functions of a type's generated project, so that an instance reads like the projects of its type. */
const functionsOf = (type: string) => {
  const g = GENERATORS.find((x) => x.id === type)!;
  return g.make(defaultSizes(g), 1).functions as string;
};

const records: InstanceRecord[] = [];
function save(record: Omit<InstanceRecord, "fetched">, project: Generated) {
  const checked = parseProject({ ...structuredClone(project), run: { method: "ga", settings: {}, budget: 100, seed: 1 } });
  // the best known value is the reference, and a baseline or a reference solution must give the value the record says
  if (checked.reference?.objective !== record.best.value) throw new Error(`${record.id}: the reference is not the best known value`);
  if (checked.baseline) testCandidate(checked, checked.baseline.solution);
  records.push({ ...record, fetched: FETCHED });
  writeFileSync(here(`instances/${record.id}.json`), JSON.stringify(project, null, 2) + "\n");
  console.log("wrote", record.id);
}

/** First fit decreasing of `size` into bins of `capacity`: the items of each bin. */
function firstFitDecreasing(size: readonly number[], capacity: number): number[][] {
  const load: number[] = [], bins: number[][] = [];
  for (const i of range(size.length).sort((a, b) => size[b] - size[a] || a - b)) {
    let b = load.findIndex((l) => l + size[i] <= capacity);
    if (b < 0) (b = load.length, load.push(0), bins.push([]));
    load[b] += size[i];
    bins[b].push(i);
  }
  return bins;
}

// ------------------------------------------------------------------ assignment: assign100
{
  const t = tokens("assign100.txt").map(Number), n = t[0];
  const cost = range(n).map((i) => t.slice(1 + i * n, 1 + (i + 1) * n));
  if (t.length !== 1 + n * n) throw new Error("assign100: unexpected length");
  const opt = Number(tokens("assignopt.txt")[tokens("assignopt.txt").indexOf("assign100") + 1]);
  save(
    {
      id: "assign100", type: "assignment", name: "assign100", size: "100 workers and tasks", source: "OR-Library", url: `${ORLIB}assigninfo.html`,
      citation: 'J. E. Beasley, "Linear programming on Cray supercomputers", Journal of the Operational Research Society 41 (1990), 133-139.',
      ...MIT, best: { value: opt, words: "Optimal", source: "OR-Library, file assignopt", url: `${ORLIB}assigninfo.html` },
    },
    {
      ...header,
      name: "Assignment, assign100 (OR-Library)",
      description:
        `Give each of ${n} workers one task, and each task to one worker, with the lowest total cost. Row i of the cost table is worker i. ` +
        `The instance assign100 of OR-Library (Beasley, 1990), whose optimal cost is ${opt}. Data from OR-Library, J. E. Beasley, under the MIT license.`,
      data: [{ name: "cost", kind: "matrix", values: cost }],
      variables: [{ name: "task", type: "permutation", n }],
      functions: [
        "def details(task):",
        "    paid = cost[range(len(task)), task]",
        "    return {",
        "        \"Total cost\": sum(paid),",
        "        \"Largest cost of one worker\": max(paid),",
        "        \"Cost of each worker\": paid,",
        "    }",
        "",
      ].join("\n"),
      objective: { sense: "min", source: "sum(cost[range(len(task)), task])" },
      reference: { label: "Optimal cost given by OR-Library", objective: opt },
      view: { kind: "assignment", variable: "task", cost: "cost" },
    },
  );
}

// ------------------------------------------------------------------ bin packing: u120_00 and t60_00
for (const [file, id, words] of [["binpack1.txt", "u120_00", "uniform"], ["binpack5.txt", "t60_00", "triplets"]] as const) {
  const t = tokens(file);
  // the first problem of the file: its name, then the capacity, the number of items and the best known number of bins
  const [name, capacityText, countText, bestText] = t.slice(1, 5), capacity = Number(capacityText), n = Number(countText), best = Number(bestText);
  if (name !== id) throw new Error(`${file}: the first problem is ${name}`);
  const size = t.slice(5, 5 + n).map(Number);
  const plan = firstFitDecreasing(size, capacity), k = plan.length + Math.ceil(plan.length / 4);
  const bins = [...plan, ...range(k - plan.length).map(() => [])];
  const proven = id === "u120_00" ? "This is also the fewest bins possible, as OR-Library says for every u120 problem except u120_08 and u120_19." : "The triplets were built so that the optimum is n / 3 bins, three items in each.";
  save(
    {
      id, type: "bin_packing", name: id, size: `${n} items, bins of ${capacity}`, source: "OR-Library", url: `${ORLIB}binpackinfo.html`,
      citation: 'E. Falkenauer, "A hybrid grouping genetic algorithm for bin packing", Journal of Heuristics 2 (1996), 5-30. Instances contributed to OR-Library by E. Falkenauer.',
      ...MIT, best: { value: best, words: "Optimal", source: `OR-Library, file ${file.slice(0, -4)}`, url: `${ORLIB}binpackinfo.html` },
    },
    {
      ...header,
      name: `Bin packing, ${id} (OR-Library)`,
      description:
        `Pack ${n} items into as few bins of size ${capacity} as possible. The ${words} instance ${id} of Falkenauer (1996), from OR-Library, whose best known solution uses ${best} bins. ` +
        `${proven} Each group of the variable is one bin, and ${k} bins are available, a quarter more than first fit decreasing uses. ` +
        "Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "items", kind: "columns", columns: [{ name: "size", values: size }] },
        { name: "capacity", kind: "number", value: capacity },
      ],
      variables: [{ name: "bins", type: "partition", n, k }],
      functions: functionsOf("bin_packing"),
      objective: { sense: "min", unit: "bins", source: "used(bins)" },
      constraints: [{ name: "Overflow", left: "overflow(bins)", op: "<=", right: "0" }],
      baseline: { label: "First fit decreasing", solution: { bins } },
      reference: { label: "Best known number of bins given by OR-Library", objective: best },
      view: { kind: "bins", variable: "bins", size: "size", capacity: "capacity" },
    },
  );
}

// ------------------------------------------------------------------ facility location: cap71
{
  const t = tokens("cap71.txt").map(Number), [m, n] = t;
  // each site: its capacity (not used by the uncapacitated problem) and its fixed cost
  const opening = range(m).map((i) => t[2 + 2 * i + 1]);
  // each customer: its demand (not used), then the cost of serving all of it from each site
  const at = 2 + 2 * m, cost = range(n).map((j) => t.slice(at + j * (m + 1) + 1, at + (j + 1) * (m + 1)));
  if (t.length !== at + n * (m + 1)) throw new Error("cap71: unexpected length");
  const opt = Number(tokens("uncapopt.txt")[tokens("uncapopt.txt").indexOf("cap71") + 1]);
  save(
    {
      id: "cap71", type: "facility_location", name: "cap71", size: `${m} sites, ${n} customers`, source: "OR-Library", url: `${ORLIB}uncapinfo.html`,
      citation: 'J. E. Beasley, "Lagrangean heuristics for location problems", European Journal of Operational Research 65 (1993), 383-399.',
      ...MIT, best: { value: opt, words: "Optimal", source: "OR-Library, file uncapopt", url: `${ORLIB}uncapinfo.html` },
    },
    {
      ...header,
      name: "Facility location, cap71 (OR-Library)",
      description:
        `Choose which of ${m} candidate sites to open, so that the cost of opening them plus the cost of serving each of ${n} customers from its cheapest open site is as small as possible: ` +
        `the uncapacitated warehouse location problem cap71 of OR-Library (Beasley, 1993), whose optimal cost is ${opt}. Row j of the cost table is customer j, and column i the cost of serving all of its demand from site i. ` +
        "The file also gives capacities and demands, which this problem ignores, as OR-Library says. Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "sites", kind: "columns", columns: [{ name: "opening_cost", values: opening }] },
        { name: "cost", kind: "matrix", values: cost },
      ],
      variables: [{ name: "open", type: "binary", shape: [m] }],
      functions: [
        "def service_cost(open):",
        "    # each customer is served by its cheapest open site",
        "    total = 0",
        "    for j in range(len(cost)):",
        "        total += min(ops.where(open == 1, cost[j], ops.inf))",
        "    return total",
        "",
        "def details(open):",
        "    served = ops.array([min(ops.where(open == 1, cost[j], ops.inf)) for j in range(len(cost))])",
        "    return {",
        "        \"Opening cost\": sum(opening_cost * open),",
        "        \"Service cost\": sum(served),",
        "        \"Open sites\": sum(open),",
        "        \"Service cost of each customer\": served,",
        "    }",
        "",
      ].join("\n"),
      objective: { sense: "min", source: "sum(opening_cost * open) + service_cost(open)" },
      constraints: [{ name: "Open sites", left: "sum(open)", op: ">=", right: "1", unit: "sites" }],
      baseline: { label: "Every site open", solution: { open: new Array<number>(m).fill(1) } },
      reference: { label: "Optimal cost given by OR-Library", objective: opt },
      // cap71 gives costs and no positions, so it keeps the drawing of the chosen sites: a map would need places the data do not have
      view: { kind: "selection", variable: "open", size: "opening_cost" },
    },
  );
}

// ------------------------------------------------------------------ knapsack: mknap1, problem 7
{
  const t = tokens("mknap1.txt").map(Number), problem = 7;
  let at = 1;
  for (let k = 1; k < problem; k++) at += 3 + t[at] + t[at + 1] * t[at] + t[at + 1];
  const [n, m, opt] = t.slice(at, at + 3);
  const profit = t.slice(at + 3, at + 3 + n);
  const weight = range(m).map((i) => t.slice(at + 3 + n + i * n, at + 3 + n + (i + 1) * n));
  const limit = t.slice(at + 3 + n + m * n, at + 3 + n + m * n + m);
  save(
    {
      id: "mknap1-7", type: "knapsack", name: "mknap1, problem 7", size: `${n} items, ${m} limits`, source: "OR-Library", url: `${ORLIB}mknapinfo.html`,
      citation: 'C. C. Petersen, "Computational experience with variants of the Balas algorithm applied to the selection of R&D projects", Management Science 13(9) (1967), 736-750.',
      ...MIT, best: { value: opt, words: "Optimal", source: "OR-Library, file mknap1", url: `${ORLIB}mknapinfo.html` },
    },
    {
      ...header,
      name: "Knapsack, mknap1 problem 7 (OR-Library)",
      description:
        `Choose which of ${n} projects to fund so that their total profit is as large as possible, while each of ${m} resources stays within its limit: ` +
        `the multidimensional knapsack problem 7 of the file mknap1 of OR-Library, from Petersen (1967), whose optimal profit is ${opt}. ` +
        "Row i of the table weight is resource i, and column j what project j uses of it. Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "projects", kind: "columns", columns: [{ name: "profit", values: profit }] },
        { name: "weight", kind: "matrix", values: weight },
        { name: "limit", kind: "vector", values: limit },
      ],
      variables: [{ name: "take", type: "binary", shape: [n] }],
      functions: [
        "def details(take):",
        "    return {",
        "        \"Total profit\": sum(profit * take),",
        "        \"Projects funded\": sum(take),",
        "        \"Room left of each resource\": limit - ops.dot(weight, take),",
        "    }",
        "",
      ].join("\n"),
      objective: { sense: "max", source: "sum(profit * take)" },
      constraints: [{ name: "Most over a limit", left: "max(ops.dot(weight, take) - limit)", op: "<=", right: "0" }],
      baseline: { label: "Nothing funded", solution: { take: new Array<number>(n).fill(0) } },
      reference: { label: "Optimal profit given by OR-Library", objective: opt },
      view: { kind: "selection", variable: "take", size: "profit" },
    },
  );
}

// ------------------------------------------------------------------ job shop: ft06 and la01
for (const [id, best, citation] of [
  ["ft06", 55, 'H. Fisher and G. L. Thompson, "Probabilistic learning combinations of local job-shop scheduling rules", in J. F. Muth and G. L. Thompson (eds.), Industrial Scheduling, Prentice Hall, 1963, 225-251.'],
  ["la01", 666, 'S. Lawrence, "Resource constrained project scheduling: an experimental investigation of heuristic scheduling techniques (Supplement)", Carnegie-Mellon University, 1984.'],
] as const) {
  const lines = readFileSync(here("instances/sources/jobshop1.txt"), "utf8").split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `instance ${id}`);
  // after the name: a line of plus signs, the description, the sizes, then one line per job of machine and time pairs
  const sizeLine = lines.slice(start + 1).findIndex((l) => /^\s*\d+\s+\d+\s*$/.test(l)) + start + 1;
  const [J, M] = lines[sizeLine].trim().split(/\s+/).map(Number);
  const rows = lines.slice(sizeLine + 1, sizeLine + 1 + J).map((l) => l.trim().split(/\s+/).map(Number));
  if (rows.some((r) => r.length !== 2 * M)) throw new Error(`${id}: unexpected line`);
  const machine = rows.map((r) => range(M).map((k) => r[2 * k])), time = rows.map((r) => range(M).map((k) => r[2 * k + 1]));
  save(
    {
      id, type: "job_shop", name: id, size: `${J} jobs, ${M} machines`, source: "OR-Library", url: `${ORLIB}jobshopinfo.html`,
      citation: `${citation} Contributed to OR-Library by D. C. Mattfeld and R. J. M. Vaessens.`,
      ...MIT, best: { value: best, words: "Optimal", source: "JSPLIB (OR-Library's file gives no makespans)", url: "https://github.com/tamy0612/JSPLIB" },
    },
    {
      ...header,
      name: `Job shop, ${id} (OR-Library)`,
      description:
        `Schedule ${J} jobs on ${M} machines so that the last job ends as early as possible (the makespan). The instance ${id} from the file jobshop1 of OR-Library, ` +
        `whose optimal makespan is ${best}, as JSPLIB lists it. Row j of time and machine gives job j's operations in order, and machines are numbered from 0. ` +
        "The order of the operations is a permutation: operation o belongs to job o // machines, and each time a job appears its next operation starts as early as " +
        "its job and its machine allow. Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "time", kind: "matrix", values: time },
        { name: "machine", kind: "matrix", values: machine },
      ],
      variables: [{ name: "order", type: "permutation", n: J * M }],
      functions: functionsOf("job_shop"),
      objective: { sense: "min", source: "makespan(order)" },
      baseline: { label: "Operations step by step, job by job", solution: { order: range(M).flatMap((k) => range(J).map((j) => j * M + k)) } },
      reference: { label: "Optimal makespan listed by JSPLIB", objective: best },
      view: { kind: "gantt", variable: "order", time: "time", machine: "machine" },
    },
  );
}

// ------------------------------------------------------------------ portfolio: port1 (Hang Seng)
{
  const t = tokens("port1.txt").map(Number), n = t[0];
  const mean = range(n).map((i) => t[1 + 2 * i]), std = range(n).map((i) => t[2 + 2 * i]);
  const covariance = range(n).map(() => new Array<number>(n).fill(0));
  const pairs = t.slice(1 + 2 * n);
  if (pairs.length !== (3 * n * (n + 1)) / 2) throw new Error("port1: unexpected length");
  for (let k = 0; k < pairs.length; k += 3) {
    const i = pairs[k] - 1, j = pairs[k + 1] - 1;
    covariance[i][j] = covariance[j][i] = pairs[k + 2] * std[i] * std[j];
  }
  // one point of the published efficient frontier, halfway along it: its return is the target, and its variance the best value
  const frontier = readFileSync(here("instances/sources/portef1.txt"), "utf8").trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number));
  const [target, variance] = frontier[999];
  save(
    {
      id: "port1", type: "portfolio", name: "port1 (Hang Seng)", size: `${n} assets`, source: "OR-Library", url: `${ORLIB}portinfo.html`,
      citation: 'T.-J. Chang, N. Meade, J. E. Beasley and Y. M. Sharaiha, "Heuristics for cardinality constrained portfolio optimisation", Computers and Operations Research 27 (2000), 1271-1302.',
      ...MIT, best: { value: variance, words: "On the efficient frontier", source: "OR-Library, file portef1, point 1000 of 2000", url: `${ORLIB}portinfo.html` },
    },
    {
      ...header,
      name: "Portfolio, port1 (OR-Library)",
      description:
        `Split a budget over the ${n} assets of the Hang Seng index, with no short sales, so that the variance of the weekly return is as small as possible ` +
        `while the expected weekly return is at least ${target}. The data port1 of Chang et al. (2000), from OR-Library: the covariance is the correlation of each pair times ` +
        `the two standard deviations. The target is point 1000 of the 2000 points of the efficient frontier that OR-Library publishes (file portef1), whose variance ${variance} is the best value. ` +
        "Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "assets", kind: "columns", columns: [{ name: "expected_return", values: mean }] },
        { name: "covariance", kind: "matrix", values: covariance },
        { name: "target_return", kind: "number", value: target },
      ],
      variables: [{ name: "weight", type: "fixed_sum", shape: [n], target: 1 }],
      functions: [
        "def details(weight):",
        "    return {",
        "        \"Variance of the weekly return\": ops.dot(weight, ops.dot(covariance, weight)),",
        "        \"Expected weekly return\": sum(expected_return * weight),",
        "        \"Assets with at least 1% of the budget\": sum((weight >= 0.01) * 1),",
        "        \"Share of each asset\": weight,",
        "    }",
        "",
      ].join("\n"),
      objective: { sense: "min", source: "ops.dot(weight, ops.dot(covariance, weight))" },
      constraints: [{ name: "Expected return", left: "sum(expected_return * weight)", op: ">=", right: "target_return" }],
      reference: { label: "Variance on the efficient frontier given by OR-Library", objective: variance },
      view: { kind: "weights", variable: "weight" },
    },
  );
}

// ------------------------------------------------------------------ vehicle routing: vrpnc1 (CMT1)
{
  const t = tokens("vrpnc1.txt").map(Number), [n, capacity] = t;
  const x = [t[4]], y = [t[5]], demand: number[] = [];
  for (let i = 0; i < n; i++) (x.push(t[6 + 3 * i]), y.push(t[7 + 3 * i]), demand.push(t[8 + 3 * i]));
  if (t.length !== 6 + 3 * n) throw new Error("vrpnc1: unexpected length");
  const vehicles = 5, best = 524.61;
  const distance = x.map((xi, i) => x.map((xj, j) => Math.sqrt((xi - xj) * (xi - xj) + (y[i] - y[j]) * (y[i] - y[j]))));
  save(
    {
      id: "vrpnc1", type: "vrp", name: "vrpnc1 (CMT1)", size: `${n} customers, capacity ${capacity}`, source: "OR-Library", url: `${ORLIB}vrpinfo.html`,
      citation: 'N. Christofides, A. Mingozzi and P. Toth, "The vehicle routing problem", in N. Christofides, A. Mingozzi, P. Toth and C. Sandi (eds.), Combinatorial Optimization, Wiley, 1979, 315-338.',
      ...MIT, best: { value: best, words: "Optimal", source: "CVRPLIB, set CMT (OR-Library gives no values)", url: "https://galgos.inf.puc-rio.br/cvrplib/index.php/en/cvrp/instances" },
    },
    {
      ...header,
      name: "Vehicle routing, vrpnc1 (OR-Library)",
      description:
        `Plan the routes of up to ${vehicles} vehicles that leave one depot, serve ${n} customers and return, with the shortest total distance, and no vehicle carrying more than ${capacity}. ` +
        `The problem vrpnc1 of Christofides, Mingozzi and Toth (1979), from OR-Library, also known as CMT1. Node 0 is the depot, and customer i is node i + 1. ` +
        `Distances are straight lines at full precision, as CVRPLIB's convention for the set says, and CVRPLIB lists ${best} (rounded to two decimals) as its proven optimum, with ${vehicles} routes. ` +
        "Data from OR-Library, J. E. Beasley, under the MIT license.",
      data: [
        { name: "nodes", kind: "columns", columns: [{ name: "x", values: x }, { name: "y", values: y }] },
        { name: "customers", kind: "columns", columns: [{ name: "demand", values: demand }] },
        { name: "distance", kind: "matrix", values: distance, from: { x: "x", y: "y" } } as DataTable,
        { name: "capacity", kind: "number", value: capacity },
      ],
      variables: [{ name: "routes", type: "partition", n, k: vehicles }],
      functions: functionsOf("vrp"),
      objective: { sense: "min", source: "total_length(routes)" },
      constraints: [{ name: "Heaviest load", left: "heaviest_load(routes)", op: "<=", right: "capacity" }],
      reference: { label: "Proven optimum listed by CVRPLIB", objective: best },
      view: { kind: "routes", variable: "routes", x: "x", y: "y", depot: 0, distance: "distance", demand: "demand" },
    },
  );
}

// ------------------------------------------------------------------ graph coloring: the graphs of Mycielski
/** The Mycielski graph with `order` nodes in the chain K2, C5, the Grötzsch graph, ...: each step adds a copy u_i of every node v_i, joined to v_i's neighbors, and one node joined to every u_i. */
function mycielski(steps: number): number[][] {
  let a = [[0, 1], [1, 0]];
  for (let s = 0; s < steps; s++) {
    const n = a.length, b = range(2 * n + 1).map(() => new Array<number>(2 * n + 1).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) if (a[i][j]) (b[i][j] = 1, b[i][n + j] = b[n + j][i] = 1);
      b[n + i][2 * n] = b[2 * n][n + i] = 1;
    }
    a = b;
  }
  return a;
}
for (const [id, steps, colors, edges] of [["myciel3", 2, 4, 20], ["myciel4", 3, 5, 71]] as const) {
  const adjacent = mycielski(steps), n = adjacent.length;
  const count = adjacent.flat().reduce((s, v) => s + v, 0) / 2;
  if (count !== edges) throw new Error(`${id}: ${count} edges`);
  save(
    {
      id, type: "coloring", name: id, size: `${n} nodes, ${edges} edges, ${colors} colors`, source: "Mycielski's construction (DIMACS name)", url: "https://mat.tepper.cmu.edu/COLOR/instances.html",
      citation: 'J. Mycielski, "Sur le coloriage des graphes", Colloquium Mathematicum 3 (1955), 161-162. Named as in the DIMACS coloring instances of M. Trick.',
      license: "No file is copied: the graph is built from its mathematical definition.",
      best: { value: 0, words: `No conflict: the chromatic number is ${colors}`, source: "Mycielski (1955), and the DIMACS coloring instances page", url: "https://mat.tepper.cmu.edu/COLOR/instances.html" },
    },
    {
      ...header,
      name: `Graph coloring, ${id}`,
      description:
        `Give each of the ${n} nodes one of ${colors} colors, with as few edges between two nodes of the same color as possible. The graph has ${edges} edges and no triangle, ` +
        `yet it needs ${colors} colors: it is a Mycielski graph (Mycielski, 1955), the one that the DIMACS coloring instances call ${id}. ` +
        `So a coloring with ${colors} colors and no conflict exists. Studio builds the graph from its definition, so its nodes may be numbered differently from the DIMACS file. ` +
        "Row i of the table adjacent marks the neighbors of node i.",
      data: [{ name: "adjacent", kind: "matrix", values: adjacent }],
      variables: [{ name: "color", type: "integer", shape: [n], lb: 0, ub: colors - 1 }],
      functions: functionsOf("coloring"),
      objective: { sense: "min", unit: "edges", source: "conflicts(color)" },
      reference: { label: `No conflict, since the chromatic number is ${colors}`, objective: 0 },
      view: { kind: "graph", variable: "color", adjacency: "adjacent" },
    },
  );
}

writeFileSync(
  here("instances/index.ts"),
  "// Written by make_instances.ts. Do not edit it: a test compares it with the project files.\n" +
    'import type { InstanceRecord } from "./record.ts";\n\n' +
    `export const INSTANCES: InstanceRecord[] = ${JSON.stringify(records, null, 2)};\n`,
);
console.log("wrote index.ts");
