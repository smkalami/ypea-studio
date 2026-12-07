"""Writes cec.json next to this file: values of the CEC 2017 and CEC 2022 functions from the pinned ypea.

    .venv/Scripts/python spec/parity/make_cec_cases.py      (.venv/bin/python outside Windows)

engine/cec.test.ts evaluates the same points with Studio's port and compares.

- "functions": for every function at every dimension that ypea supports, its value at six
  points, each computed alone (a batch of one row, as an exported script evaluates it).
- "basic": every basic function of _cec_common at every size the suites call it with (alone, or
  as a segment of a hybrid), with no shift and no rotation, so that a difference there is the
  basic function's own.

The points are made from formulas that both sides compute with the same exact steps (see POINTS
in engine/cec.test.ts): x_opt is the location of the optimum that ypea gives.

The script also prints how far ypea's value of a point alone is from its value inside a batch
(the matrix product takes another path through BLAS), relative to the largest value of the function.
"""

import importlib
import json
from pathlib import Path

import numpy as np

cec = importlib.import_module("ypea.benchmarks._cec_common")
SUITES = {name: importlib.import_module(f"ypea.benchmarks.{name}") for name in ("cec2017", "cec2022")}
problem_of = {"cec2017": "cec2017_problem", "cec2022": "cec2022_problem"}


def points(x_opt):
    d = len(x_opt)
    i = np.arange(d)
    return [
        x_opt,
        x_opt + 1e-3 * ((i * 7) % 5 - 2),
        np.full(d, -100.0),
        np.full(d, 100.0),
        -100 + 200 * (((i * 37 + 11) % 101) / 100),
        -100 + 200 * (((i * 53 + 29) % 97) / 96),
    ]


def number(v):
    v = float(v)
    return v if np.isfinite(v) else repr(v)  # "inf", "-inf" or "nan", which JSON cannot hold as numbers


def calls():
    """Every basic function with every size it is called with: alone at each dimension, and in each segment of a hybrid."""
    out = set()

    def visit(spec, d):
        if spec[0] == "basic":
            out.add((spec[1], d))
        elif spec[0] == "hybrid":
            out.update(zip(spec[2], cec.hybrid_sizes(spec[1], d)))
        else:
            for sub, *_ in spec[3]:
                visit(sub, d)

    for suite, module in SUITES.items():
        for f, spec in module.TABLE.items():
            for d in module.DIMS:
                if cec.supported(suite, module.TABLE, f, d, module.DIMS, module._undefined):
                    visit(spec, d)
    return sorted(out)


def main():
    out = {"functions": {}, "basic": {}}
    worst = {suite: 0.0 for suite in SUITES}
    for suite, module in SUITES.items():
        for f in module.TABLE:
            for d in module.DIMS:
                if not cec.supported(suite, module.TABLE, f, d, module.DIMS, module._undefined):
                    continue
                problem = getattr(module, problem_of[suite])(f, d)
                fn = problem.objective.function
                ps = points(np.asarray(problem.info["x_opt"], dtype=float))
                with np.errstate(all="ignore"):
                    alone = [fn(p[None, :])[0] for p in ps]
                    batch = fn(np.stack(ps))
                a, b = np.array(alone), np.array(batch)
                ok = np.isfinite(a) & np.isfinite(b)
                gap = np.max(np.abs(a - b)[ok] / np.max(np.abs(a[ok]))) if ok.any() else 0.0
                worst[suite] = max(worst[suite], gap)
                out["functions"][f"{suite}/{f}/{d}"] = [number(v) for v in alone]

    for suite, gap in worst.items():
        print(f"{suite}: a point alone and in a batch differ by up to {gap:.2e} of the largest value")
    for name, k in calls():
        zeros, eye = np.zeros(k), np.eye(k)
        ps = points(np.zeros(k))[2:]
        with np.errstate(all="ignore"):
            values = [cec.basic(name, p[None, :], zeros, eye, 0, 0)[0] for p in ps]
        out["basic"][f"{name}/{k}"] = [number(v) for v in values]

    path = Path(__file__).with_name("cec.json")
    path.write_text(json.dumps(out, indent=0) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(out['functions'])} functions, {len(out['basic'])} basic cases")


if __name__ == "__main__":
    main()
