# Exported from YPEA Studio 0.4.0. Tested with ypea 1.1.0, which needs Python 3.10 or newer.
# Install it with: pip install ypea==1.1.0
#
# Economic dispatch
# Share a demand of 1263 MW among 6 generating units at the lowest fuel cost, with transmission
# losses and prohibited operating zones. The test system of Gaing (2003), from the application
# examples of the ypea documentation.
#
# Running this file repeats the run of the app with the same solver, settings, budget and seed.
# How closely the Python run follows the app:
# - With CMA-ES (ypea.CMAES) the two runs agree within a small tolerance, which grows with the
#   length of the run: about 1e-11 of the best value after 1000 evaluations.
# - With IPOP-CMA-ES (ypea.IPOPCMAES) the same holds, since each of its runs is CMA-ES. Its
#   restarts came at the same evaluations as in the app in all 40 measured runs.
# - With FA (ypea.FA) the two runs agree to the last digits, not exactly: about 3e-14 of the
#   best value after 3000 evaluations, because its attraction uses exp.
# - With Ant System, ACS and MMAS (ypea.AntSystem, ypea.AntColonySystem and
#   ypea.MaxMinAntSystem) the two runs can drift in a late digit, because they raise numbers to
#   powers such as beta = 5.
# - With NSGA-II, NSGA-III, SPEA2 and MOEA/D (ypea.NSGAII, ypea.NSGAIII, ypea.SPEA2 and
#   ypea.MOEAD) the same solutions enter and leave the front at the same evaluations, and their
#   values agree to the last digits, not exactly, because SBX and polynomial mutation raise
#   numbers to the powers eta + 1 and 1 / (eta + 1). With both eta at 0 the two runs are the
#   same, number for number.
# - With MOPSO (ypea.MOPSO) the same holds, because its mutation probability is the power
#   (1 - t) ** (5 / mutation_decay). With mutation_decay 0 or 5 the two runs are the same.
# - With every other solver the two runs are the same, number for number.
# - Functions such as exp, log, sin, cos and tan, a power other than 2, and the square of a single
#   number can differ in the last digit between the two languages. A run that uses them can
#   then take a slightly different path. Write x * x for a square that must be exact.
#
# The solver of this run is ypea.LSHADE.
# In the app it gave the objective value 15454.88374470351 after 30000 evaluations.

import json
import os
import sys

import numpy as np
import ypea


# The data

# Table units
cost_a = np.array([240, 200, 220, 200, 220, 190], dtype=float)  # $/h
cost_b = np.array([7, 10, 8.5, 11, 10.5, 12], dtype=float)  # $/MWh
cost_c = np.array([0.007, 0.0095, 0.009, 0.009, 0.008, 0.0075], dtype=float)  # $/MW^2h
zone_a_low = np.array([210, 90, 150, 80, 90, 75], dtype=float)  # MW
zone_a_high = np.array([240, 110, 170, 90, 110, 85], dtype=float)  # MW
zone_b_low = np.array([350, 140, 210, 110, 140, 100], dtype=float)  # MW
zone_b_high = np.array([380, 160, 240, 120, 150, 105], dtype=float)  # MW
loss_b0 = np.array([
    -0.0003908, -0.0001297, 0.0007047, 0.0000591, 0.0002161, -0.0006635,
], dtype=float)

# Table loss_b
loss_b = np.array([
    [0.0017, 0.0012, 0.0007, -0.0001, -0.0005, -0.0002],
    [0.0012, 0.0014, 0.0009, 0.0001, -0.0006, -0.0001],
    [0.0007, 0.0009, 0.0031, 0, -0.001, -0.0006],
    [-0.0001, 0.0001, 0, 0.0024, -0.0006, -0.0008],
    [-0.0005, -0.0006, -0.001, -0.0006, 0.0129, -0.0002],
    [-0.0002, -0.0001, -0.0006, -0.0008, -0.0002, 0.015],
], dtype=float)


# The functions, as they are written in the app

def losses(power):
    p = power / 100
    return 100 * (sum(p * ops.sum(loss_b * p, axis=1)) + sum(loss_b0 * p) + 0.0056)

def depth_in_zone(power):
    in_a = ops.minimum(power - zone_a_low, zone_a_high - power)
    in_b = ops.minimum(power - zone_b_low, zone_b_high - power)
    return max(ops.maximum(in_a, in_b))

def details(power):
    return {
        "Fuel cost ($/h)": sum(cost_a + cost_b * power + cost_c * power ** 2),
        "Generation (MW)": sum(power),
        "Losses (MW)": losses(power),
        "Output of each unit (MW)": power,
    }


# The problem

def objective(sol):
    # The value to minimize, in $/h.
    power = sol.power
    return sum(cost_a + cost_b * power + cost_c * power ** 2)


# Every constraint: its name, its unit, its operator, the tolerance and the relative tolerance of
# an == constraint, and its scale. The app fixed the scales for this run. They only weigh the
# constraints against each other while the solver compares candidates that break them.
CONSTRAINTS = [
    ("Power balance", "MW", "==", 0.000101, 0, 203.75146942762578),
    ("Deepest point inside a prohibited zone", "MW", "<=", 0, 0, 5.702566413063906),
]


def constraint_sides(sol):
    # The left side and the right side of every constraint, in the constraint's own unit.
    power = sol.power
    return [
        # Power balance: left == right, within 0.000101, in MW
        (sum(power), 1263 + losses(power)),
        # Deepest point inside a prohibited zone: left <= right, in MW
        (depth_in_zone(power), 0),
    ]


def gap(op, left, right, tolerance, relative_tolerance):
    # How far a constraint is from holding, in its own unit. It holds when this is 0 or less.
    if op == "<=":
        return left - right
    if op == ">=":
        return right - left
    # ==: the two sides may differ by a fixed amount plus a fraction of the size of the right side
    return abs(left - right) - (tolerance + relative_tolerance * abs(right))


def breach(op, left, right, unit):
    # How a broken constraint is described: the difference between its two sides in its own unit,
    # and as a percentage of the limit (the right side) unless the limit is 0.
    d = abs(left - right)
    if not d < float("inf"):
        return "a side is not a number"
    text = ("over by " if op == "<=" else "short by " if op == ">=" else "apart by ") + f"{d:.6g}"
    if unit:
        text = text + " " + unit
    percent = d / abs(right) * 100 if right != 0 else float("inf")
    if percent < float("inf"):
        text = text + f" ({percent:.3g}% of the limit)"
    return text


def evaluate(sol):
    # What ypea calls for every candidate. It returns the objective value and one number g for
    # every constraint: the gap divided by the scale. A constraint holds when its g is 0 or less.
    sides = constraint_sides(sol)
    g = []
    for i in range(len(CONSTRAINTS)):
        name, unit, op, tolerance, relative_tolerance, scale = CONSTRAINTS[i]
        left, right = float(sides[i][0]), float(sides[i][1])
        g.append(gap(op, left, right, tolerance, relative_tolerance) / scale)
    return objective(sol), g


# The run

def main():
    # a name or a unit that the console cannot show must not stop the script
    try:
        sys.stdout.reconfigure(errors="replace")
    except AttributeError:  # an output without this setting, as in a notebook
        pass
    if ypea.__version__ != "1.1.0":
        print("Note: this script was tested with ypea 1.1.0, and ypea " + ypea.__version__,
              "is installed. The numbers can differ.", file=sys.stderr)

    problem = ypea.Problem(
        [
            ypea.Real("power", shape=(6,), lb=[320, 80, 100, 60, 100, 50], ub=[500, 200, 265, 150, 200, 120]),  # MW
        ],
        evaluate,
        sense="min",
        constraint_scaling=False,  # the scales above are the app's, so ypea must not scale again
    )
    solver = ypea.LSHADE(
        pop_size=None,
        min_pop_size=4,
        memory_size=6,
        archive_rate=2.6,
        p_best_rate=0.11,
        max_nfe=30000,  # the budget, in evaluations
    )
    base_seed = 1  # the seed of the experiment in the app
    run_index = 0  # which run of the experiment this is, counted from 0
    seed = ypea.StudioRng(ypea.derive_seed(base_seed, run_index))
    # as in the app, a candidate that divides by zero counts as the worst, without a warning
    with np.errstate(all="ignore"):
        result = solver.solve(problem, seed=seed)

    best = result.best.solution
    f = result.best.obj_value
    # both sides of every constraint for the best solution, computed again here
    sides = constraint_sides(best)
    feasible = True
    lines = []
    for i in range(len(CONSTRAINTS)):
        name, unit, op, tolerance, relative_tolerance, scale = CONSTRAINTS[i]
        left, right = float(sides[i][0]), float(sides[i][1])
        holds = gap(op, left, right, tolerance, relative_tolerance) <= 0
        feasible = feasible and holds
        mark = "(holds)" if holds else "(does not hold): " + breach(op, left, right, unit)
        lines.append(("  " + name + ":", left, op, right, unit, mark))
    print("Best feasible solution found" if feasible else "No feasible solution found")
    print("Objective:", f, "$/h")
    print("Solution:")
    print("  power =", best.power, "MW")
    print("Constraints:")
    for line in lines:
        print(*line)
    # the named results of the best solution, from the function details as the app shows them
    print("Details:")
    for name, value in details(best.power).items():
        print("  " + name + ":", value)
    print("Evaluations:", result.nfe, "of", 30000)
    # the objective value of the reference, as the app computed it
    print("Reference (Best known cost):", 15449.9, "$/h")
    print("  This run minus it:", f - 15449.9)

    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get
    # one more line, the whole result as JSON with every digit
    if os.environ.get("YPEA_STUDIO_JSON"):
        print(json.dumps(result.to_dict()))


# The ops functions of the app. Each one is the NumPy function of the same name. They are made
# inside a function and live only in ops, so that sum, min, max, abs, len and range keep their
# Python meaning in the rest of this file.
def make_ops():
    """The `ops` namespace of the limited Python syntax, defined in real Python.

    An exported script carries this module, and the Studio translator must give the same values.
    Every function is the NumPy function of the same name, restricted to what the app supports.
    """

    import numpy as np

    pi, e, inf = np.pi, np.e, np.inf

    def array(values):
        return np.array(values, dtype=float)

    def zeros(n):
        return np.zeros(int(n))

    def ones(n):
        return np.ones(int(n))

    def arange(n):
        return np.arange(int(n))

    # reductions: a list, or a table with axis=0 (down the columns) or axis=1 (along the rows)
    def sum(a, axis=None):  # noqa: A001
        return np.sum(a, axis=axis)

    def mean(a, axis=None):
        return np.mean(a, axis=axis)

    def prod(a, axis=None):
        return np.prod(a, axis=axis)

    def min(a, axis=None):  # noqa: A001
        return np.min(a, axis=axis)

    def max(a, axis=None):  # noqa: A001
        return np.max(a, axis=axis)

    # positions: lists only
    def _list(a):
        a = np.asarray(a)
        if a.ndim != 1:
            raise ValueError("this function needs a list")
        return a

    def argmin(a):
        return int(np.argmin(_list(a)))

    def argmax(a):
        return int(np.argmax(_list(a)))

    def argsort(a):
        return np.argsort(_list(a), kind="stable")

    def sort(a):
        return np.sort(_list(a), kind="stable")

    def cumsum(a):
        return np.cumsum(_list(a))

    def roll(a, k):
        return np.roll(_list(a), int(k))

    # element by element
    sqrt, floor, ceil, sign = np.sqrt, np.floor, np.ceil, np.sign
    abs = np.abs  # noqa: A001
    round = np.round  # noqa: A001
    minimum, maximum, clip, where = np.minimum, np.maximum, np.clip, np.where
    exp, log, sin, cos, tan = np.exp, np.log, np.sin, np.cos, np.tan

    def dot(a, b):
        a, b = np.asarray(a), np.asarray(b)
        if b.ndim != 1 or a.ndim not in (1, 2):
            raise ValueError("ops.dot needs two lists, or a table and a list")
        return np.dot(a, b)

    import builtins
    import types

    return types.SimpleNamespace(**builtins.locals())


ops = make_ops()


if __name__ == "__main__":
    main()
