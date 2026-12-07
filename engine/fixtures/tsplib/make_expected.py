"""Answers for engine/tsplib.test.ts from the pinned ypea: .venv/Scripts/python engine/fixtures/tsplib/make_expected.py

For each small TSPLIB file here, the length of every tour (all orderings, in itertools order) on
the distance matrix that ypea's own reader builds. For small.vrp, the length of a few plans.
"""

import itertools
import json
from pathlib import Path

import numpy as np
from ypea.problems.io import _explicit_matrix, _parse_tsplib, tsplib_distances

here = Path(__file__).parent


def matrix(text):
    spec, sections = _parse_tsplib(text)
    n = int(spec["DIMENSION"])
    kind = spec["EDGE_WEIGHT_TYPE"].upper()
    if kind == "EXPLICIT":
        return _explicit_matrix(sections["EDGE_WEIGHT_SECTION"], n, spec["EDGE_WEIGHT_FORMAT"])
    rows = np.asarray(sections["NODE_COORD_SECTION"]).reshape(n, -1)
    # by node number, as TSPLIB defines the lines (ypea's reader takes them in file order; euc.tsp lists them out of order)
    rows = rows[np.argsort(rows[:, 0])]
    return tsplib_distances(rows[:, 1:], kind)


out = {}
for path in sorted(here.glob("*.tsp")):
    d = matrix(path.read_text())
    tours = list(itertools.permutations(range(len(d))))
    out[path.stem] = [float(d[list(t), list(np.roll(t, -1))].sum()) for t in tours]

d = matrix((here / "small.vrp").read_text())
plans = [[[0, 1], [2, 3]], [[3, 0], [1, 2]], [[0, 1, 2, 3], []], [[2], [3, 1, 0]]]
out["small.vrp"] = {"plans": plans, "lengths": [
    float(sum(d[0, g[0] + 1] + sum(d[np.array(g[:-1], dtype=int) + 1, np.array(g[1:], dtype=int) + 1]) + d[g[-1] + 1, 0] for g in plan if g)) for plan in plans]}

(here / "expected.json").write_text(json.dumps(out) + "\n")
print("wrote expected.json")
