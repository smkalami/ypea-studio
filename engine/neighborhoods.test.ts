import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { neighborhood, ProblemNeighborhood } from "./neighborhoods.ts";
import { own } from "./operators.ts";
import { Rng } from "./rng.ts";
import { makeVariable, toPlain } from "./variables.ts";

// The cases come from ypea's own neighborhoods (spec/parity/make_cases.py).
const { variables, problems } = JSON.parse(readFileSync(new URL("../spec/parity/neighborhoods.json", import.meta.url), "utf8"));
const count = (c: number | "inf") => (c === "inf" ? Infinity : c);
const label = (x: unknown) => JSON.stringify(x).replace('"name":"v",', "");

test("the cases cover every type of variable", () => {
  assert.deepEqual([...new Set(variables.map((c: any) => c.variable.type))].sort(), [
    "binary", "binary_partition", "binary_selection", "fixed_column_sum", "fixed_row_sum", "fixed_sum", "integer", "partition", "permutation", "real", "selection",
  ]);
});

test("the moves of every type match ypea: counts, lists, draws, neighbors, attributes and touched elements", () => {
  for (const { variable, options, code, kinds } of variables) {
    const v = makeVariable(variable);
    const nb = neighborhood(v, { step: () => options.step ?? 0.1, inversionAttribute: options.inversion_attribute });
    const x = own(v.decode(Float64Array.from(code), 0));
    assert.deepEqual(nb.kinds, kinds.map((k: any) => k.kind), label(variable));
    for (const k of kinds) {
      const where = `${k.kind} of ${label(variable)} at ${label(toPlain(v, x))}`;
      assert.equal(nb.count(x, k.kind), count(k.count), `count: ${where}`);
      assert.equal(nb.sampleCount(x, k.kind), count(k.sampleCount), `sample count: ${where}`);
      const moves = Number.isFinite(count(k.count)) ? nb.moves(x, k.kind) : [];
      assert.deepEqual(moves, k.moves, `moves: ${where}`);
      const rng = new Rng(k.seed), sample = nb.sample(x, k.kind, 6, rng);
      assert.deepEqual(sample, k.sample, `sample: ${where}`);
      assert.equal(rng.random(), k.next, `the sample uses the same number of draws: ${where}`);
      const before = label(toPlain(v, x));
      [...moves, ...sample].forEach((move, i) => {
        assert.deepEqual(toPlain(v, nb.apply(x, k.kind, move)), k.neighbors[i], `neighbor of move ${move}: ${where}`);
        assert.deepEqual(nb.attributes(x, k.kind, move), { made: k.made[i], checked: k.checked[i] }, `attributes of move ${move}: ${where}`);
        // ypea fills the places without an element with -1
        const touched = k.touched === null ? null : k.touched[i].filter((e: number) => e >= 0);
        assert.deepEqual(nb.touched(x, k.kind, move), touched, `touched by move ${move}: ${where}`);
      });
      assert.equal(label(toPlain(v, x)), before, `a move must not change the value: ${where}`);
    }
  }
});

for (const p of problems) {
  const name = p.variables.map((v: any) => v.type).join(", ") + (Object.keys(p.options).length ? ` ${JSON.stringify(p.options)}` : "");
  test(`the neighborhood of a problem matches ypea on codes: ${name}`, () => {
    const nb = new ProblemNeighborhood(p.variables.map(makeVariable), { realMoves: p.options.real_moves, step: p.options.step, inversionAttribute: p.options.inversion_attribute });
    const code = Float64Array.from(p.code), values = nb.values(code);
    assert.equal(nb.levels, p.levels);
    assert.equal(nb.hasReal, p.hasReal);
    for (const c of p.counts) {
      assert.equal(nb.count(values, c.level), count(c.count), `count at level ${c.level}`);
      assert.equal(nb.passSize(values, c.level), count(c.passSize), `pass size at level ${c.level}`);
    }
    for (const c of p.candidates) {
      const where = `level ${c.level}, size ${c.size}, shuffle ${c.shuffle}`;
      const rng = new Rng(c.seed), { moves, codes } = nb.candidates(code, values, c.size, rng, c.level, c.shuffle);
      assert.deepEqual(moves.map((m) => [m.variable, m.kind, m.move]), c.moves, `moves: ${where}`);
      assert.deepEqual(codes.map((row) => Array.from(row)), c.codes, `codes: ${where}`);
      const attributes = moves.map((m) => nb.attributes(values, m));
      assert.deepEqual([attributes.map((a) => a.made), attributes.map((a) => a.checked)], [c.made, c.checked], `attributes: ${where}`);
      assert.equal(rng.random(), c.next, `the same number of draws: ${where}`);
    }
    for (const r of p.randomMoves) {
      const where = `${r.k} random moves, distinct ${r.distinct}, level ${r.level}`;
      const rng = new Rng(r.seed);
      assert.deepEqual(Array.from(nb.randomMoves(code, r.k, rng, r.distinct, r.level)), r.code, where);
      assert.equal(rng.random(), r.next, `the same number of draws: ${where}`);
    }
    assert.deepEqual(Array.from(code), p.code, "the codes of the solution are not changed");
  });
}

test("a variable of the largest size has a neighborhood", () => {
  for (const spec of [
    { name: "v", type: "integer", shape: [100000], lb: 0, ub: 9 },
    { name: "v", type: "fixed_row_sum", shape: [50000, 2], target: 1 },
    { name: "v", type: "partition", n: 50000, k: 50001 },
  ]) {
    const v = makeVariable(spec), nb = new ProblemNeighborhood([v]), rng = new Rng(1);
    const code = rng.fill(new Float64Array(v.codeSize));
    const { codes } = nb.candidates(code, nb.values(code), 3, rng);
    assert.ok(codes.length > 0 && codes.length <= 3, spec.type);
  }
});
