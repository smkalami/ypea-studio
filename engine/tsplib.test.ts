import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProject, type Project } from "./project.ts";
import { testCandidate } from "./run.ts";
import { IMPORT_LIMITS, importStandard, isStandardFile, parseTour } from "./tsplib.ts";

const here = new URL("fixtures/tsplib/", import.meta.url);
const text = (name: string) => readFileSync(new URL(name, here), "utf8");
// the answers of ypea's own reader, written by fixtures/tsplib/make_expected.py
const expected = JSON.parse(text("expected.json"));
const run = { method: "sa", settings: {}, budget: 100, seed: 1 };
const open = (...names: string[]): Project => parseProject({ ...importStandard(names.map((name) => ({ name, text: text(name) }))), run });

/** Every ordering of 0 to n - 1, in the order of Python's itertools.permutations. */
function* orderings(n: number, head: number[] = []): Generator<number[]> {
  if (head.length === n) yield head;
  for (let i = 0; i < n; i++) if (!head.includes(i)) yield* orderings(n, [...head, i]);
}

test("every tour of each small TSPLIB file has the length that ypea's reader gives", () => {
  const files = readdirSync(here).filter((f) => f.endsWith(".tsp"));
  assert.equal(files.length, 8);
  for (const file of files) {
    const project = open(file), n = (project.variables[0] as { n: number }).n;
    const lengths = [...orderings(n)].map((route) => testCandidate(project, { route }).objective);
    assert.deepEqual(lengths, expected[file.slice(0, -4)], file);
  }
});

test("EUC_2D rounds a half up, as TSPLIB's nint does, and not to even", () => {
  const project = open("euc.tsp");
  // nodes 1 and 2 are 0.5 apart: nint gives 1, rounding to even would give 0
  assert.match(project.functions!, /ops\.floor\(ops\.sqrt\(dx \* dx \+ dy \* dy\) \+ 0\.5\)/);
  assert.deepEqual(project.view, { kind: "route", variable: "route", x: "x", y: "y" });
});

test("a tour file becomes the reference solution, and a known TSPLIB name gives its optimum", () => {
  const project = open("euc.tsp", "euc.opt.tour");
  assert.deepEqual(project.reference, { label: "Optimal tour from euc.opt.tour", solution: { route: [0, 1, 2, 4, 3] } });
  const known = parseProject({ ...importStandard([{ name: "x.tsp", text: text("euc.tsp").replace("NAME : euc", "NAME : eil51.tsp") }]), run });
  assert.equal(known.name, "Traveling salesman, eil51");
  assert.deepEqual(known.reference, { label: "Optimal length given by TSPLIB", objective: 426 });
});

test("a file named after a property of every object gets no optimum and no reference", () => {
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const project = parseProject({ ...importStandard([{ name: "x.tsp", text: text("euc.tsp").replace("NAME : euc", `NAME : ${name}`) }]), run });
    assert.equal(project.reference, undefined, name);
    assert.doesNotMatch(project.description ?? "", /optimal length|function|native code/, name);
  }
});

test("GEO and EXPLICIT files carry their matrix, and the leg reads it", () => {
  for (const file of ["geo.tsp", "upper_row.tsp", "full.tsp"]) {
    const project = open(file);
    assert.ok(project.data!.some((t) => t.name === "distance" && t.kind === "matrix"), file);
    assert.match(project.functions!, /return distance\[a, b\]/, file);
  }
  // an EXPLICIT file without display data has nothing to draw
  assert.equal(open("upper_row.tsp").view, undefined);
  assert.equal(open("full.tsp").view?.kind, "route");
});

test("a CVRPLIB file gives routes from the depot, its capacity, its vehicles and its stated best value", () => {
  const project = open("small.vrp");
  assert.deepEqual(project.variables, [{ name: "routes", type: "partition", n: 4, k: 2 }]);
  assert.deepEqual(project.reference, { label: "Best value stated in the file", objective: 999 });
  const { plans, lengths } = expected["small.vrp"];
  assert.deepEqual(plans.map((routes: number[][]) => testCandidate(project, { routes }).objective), lengths);
  // demands 4, 5, 6 and 3 against a capacity of 10
  assert.deepEqual([[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[1, 2], [0, 3]], [[0, 1, 2, 3], []]].map((routes) => testCandidate(project, { routes }).feasible), [true, true, false, false]);
});

test("the files are told from a project file by their content", () => {
  assert.ok(isStandardFile(text("euc.tsp")) && isStandardFile(text("small.vrp")) && isStandardFile(text("euc.opt.tour")));
  assert.ok(!isStandardFile('{ "format": "ypea-studio-project", "name": "NAME: x" }'));
});

const tsp = text("euc.tsp");
const REJECTS: [string, string, RegExp][] = [
  ["a dimension that is not a whole number", tsp.replace("DIMENSION : 5", "DIMENSION : 5.5"), /DIMENSION must be a whole number/],
  ["a dimension of zero", tsp.replace("DIMENSION : 5", "DIMENSION : 0"), /DIMENSION must be a whole number/],
  ["a dimension above the limit", tsp.replace("DIMENSION : 5", `DIMENSION : ${IMPORT_LIMITS.nodes + 1}`), /DIMENSION must be a whole number/],
  ["no dimension", tsp.replace("DIMENSION : 5\n", ""), /DIMENSION is missing/],
  ["a hexadecimal number", tsp.replace("5 10 1e1", "5 0x1F 3"), /not a number/],
  ["infinity", tsp.replace("5 10 1e1", "5 Infinity 3"), /"Infinity", which is not a number/],
  ["a number too large for a double", tsp.replace("5 10 1e1", "5 1e999 3"), /not a number/],
  ["a missing coordinate", tsp.replace("5 10 1e1", "5 10"), /must have 5 lines of 3 numbers/],
  ["a node given twice", tsp.replace("5 10 1e1", "4 10 10"), /gives node 4 twice/],
  ["a node outside 1 to n", tsp.replace("5 10 1e1", "6 10 10"), /names node 6/],
  ["an unknown rule", tsp.replace("EUC_2D", "EUC_3D"), /edge weight type "EUC_3D" is not supported/],
  ["no rule", tsp.replace("EDGE_WEIGHT_TYPE : EUC_2D\n", ""), /edge weight type "\(none\)" is not supported/],
  ["three coordinates", tsp.replace("TYPE : TSP", "TYPE : TSP\nNODE_COORD_TYPE : THREED_COORDS"), /THREED_COORDS is not supported/],
  ["an asymmetric problem", tsp.replace("TYPE : TSP", "TYPE : ATSP"), /type "ATSP" is not supported/],
  ["a keyword given twice", tsp.replace("TYPE : TSP", "TYPE : TSP\nNAME : again"), /NAME appears twice/],
  ["a section given twice", tsp.replace("EOF", "NODE_COORD_SECTION\n1 0 0\nEOF"), /appears twice/],
  ["fixed edges", tsp.replace("EOF", "FIXED_EDGES_SECTION\n1 2\n-1\nEOF"), /FIXED_EDGES_SECTION is not supported/],
  ["a line of text in a section", tsp.replace("3 3 4.5", "three 3 4.5"), /neither a keyword nor a line of numbers/],
  ["too large a file", tsp + " ".repeat(IMPORT_LIMITS.bytes), /larger than/],
  ["a matrix with a number missing", text("upper_row.tsp").replace("6 2", "6"), /needs 6 numbers, and the file gives 5/],
  ["a matrix with a number too many", text("upper_row.tsp").replace("6 2", "6 2 1"), /needs 6 numbers, and the file gives 7/],
  ["a negative distance", text("upper_row.tsp").replace("6 2", "6 -2"), /negative/],
  ["an unknown matrix format", text("upper_row.tsp").replace("UPPER_ROW", "UPPER_TRIANGLE"), /format "UPPER_TRIANGLE" is not supported/],
  ["a GEO matrix beyond the data limit", text("geo.tsp").replace("DIMENSION: 4", `DIMENSION: ${IMPORT_LIMITS.matrixNodes + 1}`), /beyond the data limit/],
];

test("a malformed file is refused with a message that says why", () => {
  for (const [what, bad, message] of REJECTS) assert.throws(() => importStandard([{ name: "bad.tsp", text: bad }]), message, what);
});

const vrp = text("small.vrp");
const VRP_REJECTS: [string, string, RegExp][] = [
  ["no capacity", vrp.replace("CAPACITY : 10\n", ""), /CAPACITY is missing/],
  ["a depot that is not node 1", vrp.replace("DEPOT_SECTION\n1\n", "DEPOT_SECTION\n2\n"), /one depot, node 1/],
  ["two depots", vrp.replace("DEPOT_SECTION\n1\n", "DEPOT_SECTION\n1\n2\n"), /one depot, node 1/],
  ["a depot with a demand", vrp.replace("1 0\n2 4", "1 3\n2 4"), /demand of 0/],
  ["a negative demand", vrp.replace("2 4", "2 -4"), /not negative/],
  ["a demand above the capacity", vrp.replace("2 4", "2 11"), /more than the capacity/],
  ["no demands", vrp.replace(/DEMAND_SECTION[\s\S]*?DEPOT_SECTION/, "DEPOT_SECTION"), /DEMAND_SECTION is missing/],
];

test("a malformed CVRPLIB file is refused with a message that says why", () => {
  for (const [what, bad, message] of VRP_REJECTS) assert.throws(() => importStandard([{ name: "bad.vrp", text: bad }]), message, what);
});

test("a tour must visit every node once and stop at -1, and goes only with its TSP", () => {
  const tour = text("euc.opt.tour");
  assert.deepEqual(parseTour("t", tour, 5), [0, 1, 2, 4, 3]);
  assert.throws(() => parseTour("t", tour.replace("\n5\n", "\n2\n"), 5), /each of the nodes 1 to 5 once/);
  assert.throws(() => parseTour("t", tour.replace("\n5\n", "\n"), 5), /visits 4 nodes/);
  assert.throws(() => parseTour("t", tour, 6), /visits 5 nodes/);
  assert.throws(() => parseTour("t", tour.replace("-1", "-1\n1"), 5), /more than one tour/);
  assert.throws(() => parseTour("t", tsp, 5), /not a tour file/);
  assert.throws(() => importStandard([{ name: "t.tour", text: tour }]), /only together with its problem file/);
  assert.throws(() => importStandard([{ name: "a.vrp", text: vrp }, { name: "t.tour", text: tour }]), /only with a TSP file/);
  assert.throws(() => importStandard([{ name: "a.tsp", text: tsp }, { name: "b.tsp", text: tsp }]), /one problem file at a time/);
});
