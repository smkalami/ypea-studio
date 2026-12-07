"""Writes the two data files of the benchmark gallery from the pinned ypea package.

    .venv/Scripts/python web/scripts/make_benchmark_data.py      (.venv/bin/python outside Windows)

- web/src/michalewicz.json: the minimizer of each term of the Michalewicz function, for
  i = 1 to 100, as ypea's michalewicz_optimum gives it.
- web/src/fronts.json: for each multi-objective benchmark, its number of objectives and
  variables and a sample of its true Pareto front from ypea's pareto_front.
- web/src/transforms.json: the shift and the rotation of ypea's problem(name, dim, shift=True,
  rotate=True, seed=s), read from the objective that ypea builds, with every digit. ypea draws
  them with NumPy's generator and a QR decomposition, which Studio cannot repeat bit for bit, so
  they are shipped. The shift of a box is the first n values of the one for 100 variables (NumPy
  draws them in order). A rotation depends on n, so only the sizes in ROTATION_DIMENSIONS are shipped.
"""

import json
from pathlib import Path

import numpy as np
import importlib

# the package exports functions named classic and multi, so the modules are imported by their full names
classic = importlib.import_module("ypea.benchmarks.classic")
problems = importlib.import_module("ypea.benchmarks.problems")
multi = importlib.import_module("ypea.benchmarks.multi")

HERE = Path(__file__).resolve().parent.parent / "src"
MAX_DIMENSION = 100
# ypea's default seed and two more, and the sizes of the CEC suites up to 50: a rotation of 50 is 2,500 numbers
SEEDS = [0, 1, 2]
ROTATION_DIMENSIONS = [2, 5, 10, 20, 30, 50]

michalewicz = [float(v) for v in classic.michalewicz_optimum(MAX_DIMENSION)]
(HERE / "michalewicz.json").write_text(json.dumps(michalewicz) + "\n", encoding="utf-8")

fronts = {}
for name, b in multi.REGISTRY.items():
    m = b.n_obj or b.default_m
    # about 100 points for a curve and 105 (the Das and Dennis lattice with 14 steps) for a surface
    points = multi.pareto_front(name, 100 if m == 2 else 105, m)
    fronts[name] = {
        "objectives": m,
        "variables": int(b.default_dim(m)),
        "front": b.front,
        "points": np.asarray(points, dtype=float).tolist(),  # every digit, so that GD and IGD match ypea (owner, 2026-12-07)
    }
(HERE / "fronts.json").write_text(json.dumps(fronts, separators=(",", ":")) + "\n", encoding="utf-8")

transformable = [name for name, b in classic.REGISTRY.items() if b.transformable]
# the key of a box as JavaScript writes the two bounds: "-100,100", "-5.12,5.12"
box = lambda b: ",".join(repr(float(v)).removesuffix(".0") for v in (b.lb, b.ub))
transforms = {"seeds": SEEDS, "rotationDimensions": ROTATION_DIMENSIONS, "shift": {}, "rotation": {}, "center": {}}
for name in transformable:
    b = classic.REGISTRY[name]
    key = box(b)
    if key not in transforms["shift"]:
        transforms["shift"][key] = {str(s): problems.problem(name, MAX_DIMENSION, shift=True, seed=s).objective.x_opt.tolist() for s in SEEDS}
    # the optimum of the base function, where it is not the same number in every coordinate (Dixon-Price)
    z = b.optimum_x(MAX_DIMENSION)
    if np.any(z != z[0]):
        transforms["center"][name] = z.tolist()
for s in SEEDS:
    transforms["rotation"][str(s)] = {str(d): problems.problem("sphere", d, rotate=True, seed=s).objective.R.tolist() for d in ROTATION_DIMENSIONS}
(HERE / "transforms.json").write_text(json.dumps(transforms, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"michalewicz: {len(michalewicz)} coordinates, fronts: {len(fronts)} benchmarks, transforms: {len(transforms['shift'])} boxes, {len(SEEDS)} seeds")
