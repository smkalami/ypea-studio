// The front viewer: the pair of objectives, the projection of the 3-D view and how it turns, and
// the figures of every stored front. Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { front3dFigure, frontFigure, HOME_VIEW, projection, runFrontFigure } from "../../export/figures/build.ts";
import { figureSvg } from "../../export/figures/figure.ts";
import { textWidth } from "../../export/figures/labels.ts";
import type { Front } from "./benchmarks.ts";
import { choosePair, dragView, keyView, modesOf, nearestMark, stepMark } from "./front-view.ts";

const fronts: Record<string, Front> = JSON.parse(readFileSync(new URL("./fronts.json", import.meta.url), "utf8"));
const close = (a: number, b: number) => Math.abs(a - b) < 1e-12;

test("the pair: f1 against f2 first, and choosing what the other axis shows swaps the two", () => {
  assert.deepEqual(choosePair([0, 1], 0, 2), [2, 1]);
  assert.deepEqual(choosePair([0, 1], 1, 2), [0, 2]);
  assert.deepEqual(choosePair([0, 1], 0, 1), [1, 0]);
  assert.deepEqual(choosePair([2, 0], 1, 2), [0, 2]);
  assert.deepEqual(choosePair([0, 1], 1, 1), [0, 1]);
  // never the same objective on both axes, whatever is chosen
  for (const x of [0, 1, 2, 3]) for (const y of [0, 1, 2, 3]) if (x !== y) for (const axis of [0, 1] as const) for (const v of [0, 1, 2, 3]) {
    const [a, b] = choosePair([x, y], axis, v);
    assert.notEqual(a, b);
  }
  assert.deepEqual(modesOf(2), ["2-D"]);
  assert.deepEqual(modesOf(3), ["2-D", "3-D"]);
  assert.deepEqual(modesOf(4), ["2-D"]);
});

test("the projection: matplotlib's default view, orthographic, and the vertical axis stays upright", () => {
  const { at, toward } = projection(HOME_VIEW);
  // azimuth -60, elevation 30: f1 runs to the right and down, f2 to the right and away, f3 straight up
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(at);
  assert.ok(x.x > 0 && x.y < 0 && x.depth > 0);
  assert.ok(y.x > 0 && y.depth < 0);
  assert.ok(close(z.x, 0) && close(z.y, Math.cos(Math.PI / 6)));
  assert.ok(close(Math.hypot(...toward), 1));
  // orthographic: a step along an axis moves the same on the screen wherever it starts
  const a = at([0.2, -0.3, 0.1]), b = at([0.7, -0.3, 0.1]), c = at([-0.4, 0.4, -0.5]), d = at([0.1, 0.4, -0.5]);
  assert.ok(close(b.x - a.x, d.x - c.x) && close(b.y - a.y, d.y - c.y));
  // from straight above, f3 has no length on the screen
  const top = projection({ azim: -60, elev: 90 }).at([0, 0, 1]);
  assert.ok(close(top.x, 0) && close(top.y, 0) && close(top.depth, 1));
});

test("turning: keys step by 5 degrees, Home goes back, a drag turns half a degree a pixel, and the angles stay in range", () => {
  assert.deepEqual(keyView(HOME_VIEW, "ArrowLeft"), { azim: -55, elev: 30 });
  assert.deepEqual(keyView(HOME_VIEW, "ArrowRight"), { azim: -65, elev: 30 });
  assert.deepEqual(keyView(HOME_VIEW, "ArrowUp"), { azim: -60, elev: 35 });
  assert.deepEqual(keyView(HOME_VIEW, "ArrowDown"), { azim: -60, elev: 25 });
  assert.deepEqual(keyView({ azim: 120, elev: -40 }, "Home"), HOME_VIEW);
  // Escape and Tab are left to the dialog
  assert.equal(keyView(HOME_VIEW, "Escape"), undefined);
  assert.equal(keyView(HOME_VIEW, "Tab"), undefined);
  assert.deepEqual(dragView(HOME_VIEW, 40, -20), { azim: -80, elev: 20 });
  assert.deepEqual(dragView(HOME_VIEW, 0, 1000), { azim: -60, elev: 90 });
  assert.deepEqual(dragView({ azim: 170, elev: 0 }, -40, 0), { azim: -170, elev: 0 });
});

test("every stored front draws: f1 to fm on the axes, its words inside the figure and apart, words from the data", () => {
  type Text = { x: number; y: number; text: string; anchor?: string; tick?: string };
  const texts = (figure: { shapes: { kind: string }[] }) => figure.shapes.filter((s) => s.kind === "text") as unknown as Text[];
  const boxOf = (t: Text) => { const wide = textWidth(t.text), left = t.anchor === "end" ? t.x - wide : t.anchor === "middle" ? t.x - wide / 2 : t.x; return { left, right: left + wide, top: t.y - 9.1, bottom: t.y + 2.5 }; };
  /** Every text inside the figure, and no two texts on each other, as the design check asks. */
  const tidy = (figure: { width: number; height: number; shapes: { kind: string }[] }, where: string) => {
    const boxes = texts(figure).map((t) => ({ t, ...boxOf(t) }));
    boxes.forEach((a, i) => {
      assert.ok(a.left >= 0 && a.right <= figure.width && a.top >= 0 && a.bottom <= figure.height, `${where}: "${a.t.text}" is cut`);
      for (const b of boxes.slice(0, i)) assert.ok(Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 0.5 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 0.5, `${where}: "${b.t.text}" and "${a.t.text}" overlap`);
    });
  };
  // every view of the 3-D box, also straight from above and below and along an axis, where an edge is seen end-on
  for (const id of ["dtlz1", "dtlz7", "wfg1"]) for (let azim = -180; azim < 180; azim += 15) for (let elev = -90; elev <= 90; elev += 15) tidy(front3dFigure(id, fronts[id], { azim, elev }), `${id} ${azim}, ${elev}`);
  const titles = (figure: { shapes: { kind: string }[] }) => texts(figure).filter((t) => /^f\d/.test(t.text)).map((t) => t.text).sort();
  for (const [id, front] of Object.entries(fronts)) {
    const flat = [frontFigure(id, front)];
    if (front.objectives === 3) flat.push(frontFigure(id, front, [2, 0]));
    for (const figure of flat) {
      tidy(figure, `${id} ${figure.title}`);
      for (const axis of ["x", "y"] as const) assert.ok(texts(figure).filter((t) => t.tick === axis).length >= 3, `${id}: ticks on ${axis}`);
    }
    assert.deepEqual(titles(flat[0]), ["f1", "f2"]);
    const all = [...flat];
    if (front.objectives === 3) {
      assert.deepEqual(titles(flat[1]), ["f1", "f3"]);
      const solid = front3dFigure(id, front);
      // the first view labels all three axes, each with at least three ticks
      assert.deepEqual(titles(solid), ["f1", "f2", "f3"]);
      assert.ok(texts(solid).filter((t) => /^[\d.−]+$/.test(t.text)).length >= 9, `${id}: ticks of the 3-D view`);
      all.push(solid);
    }
    for (const figure of all) {
      assert.match(figure.words, new RegExp(`^The true Pareto front of ${id}.*${front.points.length} points of a ${front.front} front`));
      // one series and no legend: nothing is tagged as a series, so the check of series has nothing to ask
      assert.doesNotMatch(figureSvg(figure, "file"), /NaN|Infinity|data-series/);
    }
  }
  // a connected front of two objectives is a line, ZDT3 breaks into its five pieces, and ZDT5 is points
  const paths = (id: string) => frontFigure(id, fronts[id]).shapes.filter((s) => s.kind === "path" && s.stroke === "series-1").length;
  assert.equal(paths("zdt1"), 1);
  assert.equal(paths("zdt3"), 5);
  assert.equal(paths("zdt5"), 0);
  // the 3-D view: one mark for each point, farther ones fainter and drawn first
  const shaded = front3dFigure("dtlz2", fronts.dtlz2).shapes.flatMap((s) => (s.kind === "circle" ? [s.opacity!] : []));
  assert.equal(shaded.length, fronts.dtlz2.points.length);
  assert.ok(shaded.every((o, k) => k === 0 || o >= shaded[k - 1]) && close(shaded[0], 0.3) && close(shaded.at(-1)!, 1));
});

test("a front of a thousand points draws a 3-D view quickly enough to turn", () => {
  const points = Array.from({ length: 1000 }, (_, k) => { const a = (k % 40) / 39 * Math.PI / 2, b = Math.floor(k / 40) / 24 * Math.PI / 2; return [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]; });
  const big = { objectives: 3, front: "concave", points };
  const start = performance.now();
  for (let k = 0; k < 20; k++) figureSvg(front3dFigure("big", big, { azim: -60 + k, elev: 30 }), "screen");
  assert.ok((performance.now() - start) / 20 < 16, "a frame takes longer than 16 ms");
});

test("Try It on a front: each solution of the chart is a mark that a click or a key picks, and the picked one is ringed (owner decision 69)", () => {
  const points = [[0, 3], [1, 1.5], [2, 1], [4, 0.5]];
  const figure = runFrontFigure(["f1", "f2"], points, undefined, [0, 1], [], 2);
  const probes = figure.probes!;
  assert.equal(probes.length, 4);
  assert.equal(probes[1].text, "f1 1, f2 1.5");
  // the ring of the picked mark, around its probe
  const ring = figure.shapes.find((s) => s.kind === "circle" && s.r === 8 && s.fill === undefined);
  assert.ok(ring && ring.kind === "circle" && ring.cx === probes[2].x && ring.cy === probes[2].y);
  assert.equal(runFrontFigure(["f1", "f2"], points).shapes.some((s) => s.kind === "circle" && s.r === 8), false);
  // a click picks the nearest mark in both directions, not only across
  assert.equal(nearestMark(probes, probes[3].x + 2, probes[3].y - 3), 3);
  assert.equal(nearestMark([{ x: 0, y: 0 }, { x: 1, y: 100 }], 1, 1), 0);
  assert.equal(nearestMark([], 1, 1), undefined);
  // the keys step along the front, in its order
  assert.deepEqual(["ArrowRight", "ArrowLeft", "Home", "End"].map((key) => stepMark(4, undefined, key)), [0, 3, 0, 3]);
  assert.deepEqual([stepMark(4, 1, "ArrowRight"), stepMark(4, 3, "ArrowRight"), stepMark(4, 0, "ArrowLeft"), stepMark(4, 1, "Enter"), stepMark(0, undefined, "Home")], [2, 3, 0, undefined, undefined]);
});
