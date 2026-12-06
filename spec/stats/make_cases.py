"""Writes cases.json next to this file: SciPy's answers for the statistical tests of an experiment.

    .venv/Scripts/python spec/stats/make_cases.py      (Windows)
    .venv/bin/python spec/stats/make_cases.py          (elsewhere)

It needs SciPy in the project's .venv (python -m pip install scipy). Each case is two samples
and what scipy.stats.mannwhitneyu(x, y, use_continuity=True, alternative="two-sided",
method="auto") gives for them: the statistic U of x and the p-value, with the method that
"auto" chose. export/stats.test.ts checks export/stats.ts against them. The samples are drawn
from a seeded NumPy generator, so the file is the same each time it is written.
"""

import json
import math
from pathlib import Path

import numpy as np
import scipy
from scipy.stats import mannwhitneyu

HERE = Path(__file__).resolve().parent


def method(x, y):
    """The method that "auto" chooses in SciPy 1.18 (_mwu_choose_method)."""
    tied = len(set(x) | set(y)) < len(x) + len(y)
    return "normal" if (len(x) > 8 and len(y) > 8) or tied else "exact"


def case(name, x, y):
    x = [float(v) for v in x]
    y = [float(v) for v in y]
    r = mannwhitneyu(x, y, use_continuity=True, alternative="two-sided", method="auto")
    p = float(r.pvalue)
    return {"name": name, "x": x, "y": y, "u": float(r.statistic), "p": None if math.isnan(p) else p, "method": method(x, y)}


def main():
    rng = np.random.default_rng(20261206)
    cases = [
        case("small, no ties, exact", [3.1, 4.7, 1.2, 9.9, 5.5], [2.2, 8.8, 7.1, 6.0]),
        case("one value against several, exact", [0.5], [0.1, 0.9, 0.3]),
        case("fully apart, exact", [1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16]),
        case("eight against thirty, no ties, exact", rng.normal(0, 1, 8), rng.normal(0.8, 1, 30)),
        case("small with ties, normal", [1, 2, 2, 3, 5], [2, 3, 3, 4, 6, 7]),
        case("thirty against thirty, no ties, normal", rng.normal(10, 2, 30), rng.normal(11, 2, 30)),
        case("unequal sizes, normal", rng.normal(0, 1, 12), rng.normal(0.3, 1, 25)),
        case("many ties, normal", rng.integers(0, 4, 20), rng.integers(1, 5, 15)),
        case("ten against ten, apart, normal", list(range(10)), list(range(10, 20))),
        case("identical samples", [2.5] * 6, [2.5] * 9),
        case("same values in both, no ties within, exact", [1, 2, 3], [1.5, 2.5, 3.5]),
        case("negative values with ties, normal", [-5, -3, -3, -1, 0, 2, 2, 7, 9], [-4, -3, 0, 0, 1, 3, 8, 8, 10, 12]),
    ]
    data = {"scipy": scipy.__version__, "call": 'mannwhitneyu(x, y, use_continuity=True, alternative="two-sided", method="auto")', "cases": cases}
    (HERE / "cases.json").write_text(json.dumps(data, indent=1) + "\n", encoding="utf8")
    print(f"{len(cases)} cases written with SciPy {scipy.__version__}")


if __name__ == "__main__":
    main()
