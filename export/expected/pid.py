# Exported from YPEA Studio 0.3.0. Tested with ypea 1.1.0, which needs Python 3.10 or newer.
# Install it with: pip install ypea==1.1.0
#
# PID tuning
# Tune the three gains of a PID controller for a step of the set point: the smallest ITAE, with at
# most 5 percent overshoot and a control signal within 10. From the application examples of the ypea
# documentation.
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
# In the app it gave the objective value 0.8051319753742472 after 3000 evaluations.

import json
import os
import sys

import numpy as np
import ypea


# The functions, as they are written in the app

def simulate(kp, ki, kd, what):
    # what: 0 gives the ITAE, 1 the largest output, 2 the largest size of the control signal
    dt = 0.01
    x1 = 0.0
    x2 = 0.0
    x3 = 0.0
    integral = 0.0
    itae = 0.0
    largest_output = 0.0
    largest_control = 0.0
    for k in range(2002):
        error = 1.0 - x3
        # the derivative acts on the output, so the step of the set point gives no kick
        u = kp * error + ki * integral - kd * (x2 - x3)
        itae += k * dt * abs(error)
        largest_output = max(largest_output, x3)
        largest_control = max(largest_control, abs(u))
        integral += error * dt
        next1 = x1 + dt * (u - x1)
        next2 = x2 + dt * (x1 - x2)
        x3 = x3 + dt * (x2 - x3)
        x1 = next1
        x2 = next2
    if what == 0:
        return itae * dt
    if what == 1:
        return largest_output
    return largest_control

def details(kp, ki, kd):
    # the simulation of simulate, with the output kept at every step
    dt = 0.01
    x1 = 0.0
    x2 = 0.0
    x3 = 0.0
    integral = 0.0
    output = ops.zeros(2002)
    rise = 20.02
    settle = 0.0
    for k in range(2002):
        error = 1.0 - x3
        u = kp * error + ki * integral - kd * (x2 - x3)
        output[k] = x3
        if x3 >= 0.9 and k * dt < rise:
            rise = k * dt
        if abs(error) > 0.02:
            settle = (k + 1) * dt
        integral += error * dt
        next1 = x1 + dt * (u - x1)
        next2 = x2 + dt * (x1 - x2)
        x3 = x3 + dt * (x2 - x3)
        x1 = next1
        x2 = next2
    return {
        "Overshoot (%)": max(max(output) - 1, 0) * 100,
        "Rise time to 90% (s)": rise,
        "Settling time to within 2% (s)": settle,
        "ITAE": simulate(kp, ki, kd, 0),
        "Step response against time (s)": (ops.arange(2002) * dt, output),
    }


# The problem

def objective(sol):
    # The value to minimize.
    kp = sol.kp
    ki = sol.ki
    kd = sol.kd
    return simulate(kp, ki, kd, 0)


# Every constraint: its name, its unit, its operator, the tolerance and the relative tolerance of
# an == constraint, and its scale. The app fixed the scales for this run. They only weigh the
# constraints against each other while the solver compares candidates that break them.
CONSTRAINTS = [
    ("Overshoot", "", "<=", 0, 0, 0.508012641597444),
    ("Largest control signal", "", "<=", 0, 0, 7.210517930613847),
]


def constraint_sides(sol):
    # The left side and the right side of every constraint, in the constraint's own unit.
    kp = sol.kp
    ki = sol.ki
    kd = sol.kd
    return [
        # Overshoot: left <= right
        (simulate(kp, ki, kd, 1) - 1, 0.05),
        # Largest control signal: left <= right
        (simulate(kp, ki, kd, 2), 10),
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
            ypea.Real("kp", lb=0, ub=20),
            ypea.Real("ki", lb=0, ub=20),  # 1/s
            ypea.Real("kd", lb=0, ub=20),  # s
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
        max_nfe=3000,  # the budget, in evaluations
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
    print("Objective:", f)
    print("Solution:")
    print("  kp =", best.kp)
    print("  ki =", best.ki, "1/s")
    print("  kd =", best.kd, "s")
    print("Constraints:")
    for line in lines:
        print(*line)
    # the named results of the best solution, from the function details as the app shows them
    print("Details:")
    for name, value in details(best.kp, best.ki, best.kd).items():
        if isinstance(value, tuple):
            value = np.stack(value)
        print("  " + name + ":", value)
    print("Evaluations:", result.nfe, "of", 3000)
    # the objective value of the baseline, as the app computed it
    print("Baseline (Ziegler and Nichols rule):", 5.535507486000666)
    print("  This run minus it:", f - 5.535507486000666)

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
