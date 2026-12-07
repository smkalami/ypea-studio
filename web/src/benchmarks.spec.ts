// Every benchmark of the gallery is run by the engine: its project passes the check, its text
// compiles, and the objective at the stated optimum gives the stated minimum. The landscape of
// its picture never goes below that minimum, which catches a wrong point or a wrong sign.
// Where the pinned ypea is installed (.venv), each function is also compared
// with ypea's own: the same bounds, optimum and minimum, and the same values at random points.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cecDimensions, cecFunctions, cecOptimum, loadCec } from "../../engine/cec.ts";
import { buildProblem, parseProject } from "../../engine/project.ts";
import { checkProject, handleHelp, handleRun, type RunMessage } from "./protocol.ts";
import { BENCHMARKS, benchmarkProject, CEC_SUITES, cecProject, cannotTransform, DIMENSION, landscape, MAX_DIMENSION, MULTI_BENCHMARKS, ROTATION_DIMENSIONS, TAGS, TRANSFORM_SEEDS, type Transforms } from "./benchmarks.ts";
import { lines, tex } from "./tex.ts";

const sizes = (b: (typeof BENCHMARKS)[number]) => [2, 3, 5, DIMENSION, 30, b.maxDimension ?? MAX_DIMENSION];

test("the single objective functions are ypea's classic ones, each once, with its tags", () => {
  assert.equal(BENCHMARKS.length, 26);
  assert.equal(new Set(BENCHMARKS.map((b) => b.id)).size, BENCHMARKS.length);
  assert.equal(new Set(BENCHMARKS.map((b) => b.name)).size, BENCHMARKS.length);
  for (const b of BENCHMARKS) {
    assert.ok(b.tags.includes("unimodal") !== b.tags.includes("multimodal"), `${b.id}: unimodal or multimodal`);
    assert.ok(b.tags.includes("separable") !== b.tags.includes("non-separable"), `${b.id}: separable or not`);
    assert.ok(b.tags.every((t) => TAGS.includes(t)));
  }
});

test("every formula is in the TeX subset", () => {
  for (const b of [...BENCHMARKS, ...MULTI_BENCHMARKS]) assert.doesNotThrow(() => lines(b.formula), b.id);
  assert.equal(lines("a = 1, \\quad b = 2").length, 2);
  assert.throws(() => tex("\\unknown x"));
  assert.throws(() => tex("{x"));
});

for (const benchmark of BENCHMARKS) {
  test(`${benchmark.name}: the engine gives the known minimum at the known optimum`, () => {
    for (const n of sizes(benchmark)) {
      const project = parseProject(JSON.parse(JSON.stringify(benchmarkProject(benchmark, n))));
      assert.equal(project.run.method, "cmaes", "the solver of decision 21 for decimal numbers");
      const problem = buildProblem(project);
      const value = problem.objective(problem.fromPlain(project.reference!.solution!));
      const expected = project.reference!.objective!;
      assert.ok(Math.abs(value - expected) <= 1e-9, `n = ${n}: f(x*) = ${value}, stated ${expected}`);
    }
  });

  test(`${benchmark.name}: no point of the picture is below the minimum`, () => {
    const { values, scaled } = landscape(benchmark);
    const least = benchmark.optimum(2).value;
    for (const v of values) assert.ok(Number.isFinite(v) && v >= least - 1e-9, `${v} is below ${least}`);
    assert.ok(scaled.every((s) => s >= 0 && s <= 1));
    assert.ok(scaled.some((s) => s < 0.1) && scaled.some((s) => s > 0.9), "the picture spans its colors");
  });
}

test("the multiple objective functions are ypea's 22, each with its front", () => {
  const fronts = JSON.parse(readFileSync(new URL("./fronts.json", import.meta.url), "utf8"));
  assert.deepEqual(MULTI_BENCHMARKS.map((b) => b.id).sort(), Object.keys(fronts).sort());
  assert.equal(MULTI_BENCHMARKS.length, 22);
  for (const [id, front] of Object.entries<any>(fronts)) {
    assert.ok(front.points.length >= 10, id);
    assert.ok(front.points.every((p: number[]) => p.length === front.objectives && p.every(Number.isFinite)), id);
  }
});

// ---------------------------------------------------------------- against ypea itself

const root = fileURLToPath(new URL("../../", import.meta.url));
const python = [".venv/Scripts/python.exe", ".venv/bin/python"].map((p) => root + p).find(existsSync);
const YPEA = String.raw`
import importlib, json, sys
import numpy as np
classic = importlib.import_module("ypea.benchmarks.classic")
out = {}
for case in json.load(sys.stdin):
    b = classic.REGISTRY[case["id"]]
    d = case["n"]
    out[case["id"] + "/" + str(d)] = {
        "lb": float(b.lb), "ub": float(b.ub), "x": b.optimum_x(d).tolist(), "f": b.optimum_f(d),
        "values": [float(b.fn(np.array(p))) for p in case["points"]],
    }
json.dump(out, sys.stdout)
`;

test("each function agrees with ypea: bounds, optimum, minimum and values", (t) => {
  if (!python) return t.skip("the pinned ypea is not installed in .venv");
  // points from a fixed sequence, so the test is the same every time
  let seed = 12345;
  const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const cases = BENCHMARKS.flatMap((b) => sizes(b).map((n) => ({ id: b.id, n, points: Array.from({ length: 5 }, () => Array.from({ length: n }, () => b.lb + next() * (b.ub - b.lb))) })));
  const run = spawnSync(python, ["-I", "-c", YPEA], { input: JSON.stringify(cases), encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26 });
  assert.equal(run.status, 0, run.stderr);
  const ypea = JSON.parse(run.stdout);
  for (const { id, n, points } of cases) {
    const b = BENCHMARKS.find((e) => e.id === id)!, theirs = ypea[`${id}/${n}`], ours = b.optimum(n), where = `${id}, n = ${n}`;
    assert.deepEqual([b.lb, b.ub], [theirs.lb, theirs.ub], `${where}: bounds`);
    assert.ok(ours.x.every((v, k) => Math.abs(v - theirs.x[k]) <= 1e-12), `${where}: optimum point`);
    assert.ok(Math.abs(ours.value - theirs.f) <= 1e-9, `${where}: minimum ${ours.value}, ypea ${theirs.f}`);
    const problem = buildProblem(benchmarkProject(b, n));
    points.forEach((p, k) => {
      const value = problem.objective(problem.fromPlain({ x: p })), other = theirs.values[k];
      assert.ok(Math.abs(value - other) <= 1e-9 * Math.max(1, Math.abs(other)), `${where}: f = ${value}, ypea ${other}`);
    });
  }
});

// ---------------------------------------------------------------- shift and rotation (owner decision 57)

const transforms = JSON.parse(readFileSync(new URL("./transforms.json", import.meta.url), "utf8")) as Transforms;

test("the shipped shifts and rotations are the seeds and sizes that the gallery offers", () => {
  assert.deepEqual(transforms.seeds, TRANSFORM_SEEDS);
  assert.deepEqual(transforms.rotationDimensions, ROTATION_DIMENSIONS);
  for (const b of BENCHMARKS.filter((e) => e.transformable !== false)) {
    for (const seed of TRANSFORM_SEEDS) assert.equal(transforms.shift[`${b.lb},${b.ub}`][seed].length, MAX_DIMENSION, b.id);
  }
});

for (const benchmark of BENCHMARKS) {
  test(`${benchmark.name}: shifted and rotated, the engine gives the known minimum at the shifted optimum`, () => {
    const t = { shift: true, rotate: true, seed: 1 };
    if (benchmark.transformable === false) return assert.match(cannotTransform(benchmark, DIMENSION, t)!, /cannot be shifted/);
    for (const n of ROTATION_DIMENSIONS) {
      const project = parseProject(JSON.parse(JSON.stringify(benchmarkProject(benchmark, n, { ...t, data: transforms }))));
      const problem = buildProblem(project);
      const value = problem.objective(problem.fromPlain(project.reference!.solution!));
      assert.ok(Math.abs(value - project.reference!.objective!) <= 1e-9, `n = ${n}: f(x*) = ${value}, stated ${project.reference!.objective}`);
    }
  });
}

const YPEA_TRANSFORMED = String.raw`
import importlib, json, sys
import numpy as np
problems = importlib.import_module("ypea.benchmarks.problems")
out = {}
for case in json.load(sys.stdin):
    p = problems.problem(case["id"], case["n"], shift=case["shift"], rotate=case["rotate"], seed=case["seed"])
    o = p.objective
    out[case["key"]] = {
        "shift": None if o.x_opt is None else o.x_opt.tolist(), "R": None if o.R is None else o.R.tolist(),
        "values": np.asarray(o(type("S", (), {"x": np.array(case["points"])}))).tolist(),
    }
json.dump(out, sys.stdout)
`;

test("shifted and rotated functions agree with ypea's problem(name, n, shift, rotate, seed): the same data, and values within 1e-9", (t) => {
  if (!python) return t.skip("the pinned ypea is not installed in .venv");
  let seed = 54321;
  const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ids = ["sphere", "rosenbrock", "schwefel_2_26", "dixon_price", "ackley"];
  const cases = ids.flatMap((id) => [[true, false, 0, 30], [false, true, 2, 5], [true, true, 1, 10]].map(([shift, rotate, s, n]) => {
    const b = BENCHMARKS.find((e) => e.id === id)!;
    return { key: `${id}/${shift}/${rotate}/${s}/${n}`, id, n, shift, rotate, seed: s, points: Array.from({ length: 5 }, () => Array.from({ length: n as number }, () => b.lb + next() * (b.ub - b.lb))) };
  }));
  const run = spawnSync(python, ["-I", "-c", YPEA_TRANSFORMED], { input: JSON.stringify(cases), encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26 });
  assert.equal(run.status, 0, run.stderr);
  const ypea = JSON.parse(run.stdout);
  for (const c of cases) {
    const b = BENCHMARKS.find((e) => e.id === c.id)!, theirs = ypea[c.key];
    const project = benchmarkProject(b, c.n as number, { shift: c.shift as boolean, rotate: c.rotate as boolean, seed: c.seed as number, data: transforms });
    const table = (name: string) => project.data?.find((d) => d.name === name) as { values: unknown } | undefined;
    if (c.shift) assert.deepEqual(table("shift")!.values, theirs.shift, `${c.key}: shift`);
    if (c.rotate) assert.deepEqual(table("rotation")!.values, theirs.R, `${c.key}: rotation`);
    const problem = buildProblem(project);
    c.points.forEach((p, k) => {
      const value = problem.objective(problem.fromPlain({ x: p })), other = theirs.values[k];
      assert.ok(Math.abs(value - other) <= 1e-9 * Math.max(1, Math.abs(other)), `${c.key}: f = ${value}, ypea ${other}`);
    });
  }
});

test("each ZDT, DTLZ and WFG card opens as a project of several objectives that passes the check, with its true front as the reference", async () => {
  const { MULTI_SOURCES, multiBenchmarkProject } = await import("./benchmarks.ts");
  const fronts = JSON.parse(readFileSync(new URL("./fronts.json", import.meta.url), "utf8"));
  const { testCandidate } = await import("../../engine/run.ts");
  const opened = MULTI_BENCHMARKS.filter((b) => MULTI_SOURCES[b.id]);
  assert.deepEqual(opened.map((b) => b.id), ["zdt1", "zdt2", "zdt3", "zdt4", "zdt5", "zdt6", "dtlz1", "dtlz2", "dtlz3", "dtlz4", "dtlz5", "dtlz6", "dtlz7", "wfg1", "wfg2", "wfg3", "wfg4", "wfg5", "wfg6", "wfg7", "wfg8", "wfg9"]);
  for (const b of opened) {
    const project = parseProject(structuredClone(multiBenchmarkProject(b, fronts[b.id])));
    assert.equal(project.objectives!.length, fronts[b.id].objectives, b.id);
    assert.equal(project.reference!.front!.length, fronts[b.id].points.length, b.id);
    assert.equal(project.run.method, "nsga2");
    const n = (project.variables[0] as { shape: number[] }).shape[0];
    const seen = testCandidate(project, { x: Array.from({ length: n }, (_, i) => (b.id === "zdt5" ? 1 : b.suite === "WFG" ? 0.7 * (i + 1) : 0.5)) });
    assert.equal(seen.objectives!.length, project.objectives!.length);
    assert.ok(seen.objectives!.every(Number.isFinite), b.id);
  }
});

test("every CEC card opens as a project that passes the check, runs in the run worker, and tests its reference at the optimum", async () => {
  const read = (file: string) => Uint8Array.from(readFileSync(new URL(`./cec/${file}`, import.meta.url))).buffer;
  for (const { id: suite } of CEC_SUITES) {
    for (const f of cecFunctions(suite)) {
      for (const d of cecDimensions(suite, f)) {
        const data = (await loadCec({ objective: { builtin: { suite, function: f } }, variables: [{ shape: [d] }] }, read))!;
        // through JSON, as a stored or downloaded project
        const project = parseProject(JSON.parse(JSON.stringify(cecProject(suite, f, d, data.xOpt))));
        assert.equal(project.run.method, "cmaes", "the solver of decision 21 for decimal numbers");
        assert.deepEqual(checkProject(project), [], `${suite} F${f} with ${d}`);
        const tested = handleHelp({ type: "test", project, solution: project.reference!.solution! });
        assert.equal(tested.type, "tested");
        const value = (tested as Extract<typeof tested, { type: "tested" }>).inspection.objective;
        assert.ok(Math.abs(value - cecOptimum(suite, f)) <= 1e-9 * cecOptimum(suite, f), `${suite} F${f} with ${d}: ${value}`);
      }
    }
    // one short run of each suite, as the run worker does it
    const messages: RunMessage[] = [];
    const data = (await loadCec({ objective: { builtin: { suite, function: 1 } }, variables: [{ shape: [10] }] }, read))!;
    handleRun({ type: "run", project: { ...cecProject(suite, 1, 10, data.xOpt), run: { method: "de", settings: {}, budget: 500, seed: 1 } }, quiet: true }, (m) => messages.push(m));
    const last = messages.at(-1)!;
    assert.equal(last.type, "result", JSON.stringify(last));
    assert.ok((last as Extract<RunMessage, { type: "result" }>).result.best.objective >= cecOptimum(suite, 1));
  }
});

test("a CEC project is refused with a variable of another size, with a second variable, or with several objectives", () => {
  const project = cecProject("cec2022", 1, 10, new Float64Array(10));
  assert.throws(() => parseProject({ ...project, variables: [{ ...project.variables[0], shape: [30] }] }), /CEC 2022 F1 needs one variable of decimal numbers, with 2, 10 or 20 values/);
  assert.throws(() => parseProject({ ...project, variables: [...project.variables, { name: "y", type: "real", shape: [1], lb: 0, ub: 1 }] }), /needs one variable/);
  assert.throws(() => parseProject({ ...project, objective: { ...project.objective!, builtin: { suite: "cec2022", function: 13 } } }), /must name a suite/);
  const { objective, reference, ...rest } = project;
  assert.throws(() => parseProject({ ...rest, objectives: [{ ...objective!, name: "a" }, { name: "b", sense: "min", source: "0" }] }), /is for a project of one objective/);
});

test("the CEC data ships with ypea's notice and both citations", () => {
  const notice = readFileSync(new URL("./cec/NOTICE.md", import.meta.url), "utf8");
  for (const { citation } of CEC_SUITES) assert.ok(notice.replace(/\s+/g, " ").includes(citation.replace(/"/g, "\"")), citation);
});
