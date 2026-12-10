"""The shared cases of the limited Python syntax (spec/language.md).

Each case is an expression (and sometimes function definitions) with named inputs.
make_cases.py evaluates every case in real Python and writes the answers to cases.json.
The translator's tests must give the same answers. Add cases freely, but never write an
expected value by hand: run make_cases.py.

Inputs: F(...) is a list or table of floats, I(...) of whole numbers, G(...) the groups of a
partition. A plain number is a single float or whole number.
"""


def F(value):
    return {"kind": "float", "value": value}


def I(value):  # noqa: E743
    return {"kind": "int", "value": value}


def G(value):
    return {"kind": "groups", "value": value}


ENVS = {
    # a number whose square differs in the last digit between Python's power function and q * q
    "square": {"q": F(-0.40513530011104176), "qs": F([-0.40513530011104176, 1.5])},
    "basic": {
        "x": F([1.5, -2.0, 3.25, 0.5]),
        "y": F([2.0, 4.0, -1.0, 8.0]),
        "n": I([3, 0, 2, 1]),
        "b": I([1, 0, 1, 1]),
        "s": F(2.5),
        "k": I(3),
        "z": F(0.0),
        "t": F([[1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.5], [-1.0, 0.5, 2.0, 9.0]]),
        "m": I([[4, 1, 7, 2], [3, 9, 5, 8], [6, 0, 2, 1], [7, 7, 3, 4]]),
        "g": G([[0, 2], [], [1, 3]]),
    },
    # the line fit example, with awkward decimals so that the order of additions shows
    "fit": {
        "voltage": F([0.5, 0.86, 1.23, 1.59, 1.95, 2.32, 2.68, 3.05, 3.41, 3.77, 4.14, 4.5]),
        "pressure": F([14.38, 22.92, 33.06, 42.04, 50.71, 59.64, 69.56, 78.01, 86.9, 95.31, 104.99, 114.24]),
        "offset": F(1.7),
        "gain": F(24.3),
    },
    "long": {
        # 20 values with very different sizes: index-order and pairwise sums differ here
        "w": F([0.1, 1e8, -1e8, 0.2, 3.3e-5, 7.7, -2.2e3, 1e-9, 4.4, 5.5e5,
                -5.5e5, 0.3, 9.9e-3, 1.1, 2.2, -3.3, 6.6e7, -6.6e7, 0.7, 0.07]),
        "route": I([3, 0, 4, 1, 2]),
        "distance": F([[0.0, 2.5, 9.1, 4.2, 7.7], [2.5, 0.0, 3.3, 8.8, 1.9], [9.1, 3.3, 0.0, 6.4, 5.2],
                       [4.2, 8.8, 6.4, 0.0, 2.1], [7.7, 1.9, 5.2, 2.1, 0.0]]),
        "take": I([1, 0, 1, 1, 0]),
        "weight": F([3.5, 7.25, 4.0, 2.75, 9.5]),
        # single numbers that the tests bind as data, as a "number" of a project's data
        "rate": F(0.1),
        "nil": F(0.0),
        # one column of a table: NumPy adds a single column in pairs, and the built-in sum in index order
        "column": F([[0.11], [0.425], [1.5167], [3.3575], [5.942], [9.2683], [13.3357], [18.1438], [23.6922], [29.981],
                     [37.01], [44.7792], [53.2885], [62.5379], [72.5273], [83.2569], [94.7265], [106.9361], [119.8858], [133.5755]]),
        "nine": F([[0.1], [1e8], [-1e8], [0.2], [3.3e-5], [7.7], [-2.2e3], [1e-9], [4.4]]),
    },
}

# (name, environment, expression, options). Options: functions="...", approx=True, error=True, and
# refused=True for a value that Python gives and Studio refuses while the code runs (spec/language.md,
# section 2: a whole number of 2^53 or more). Python's value is kept in cases.json as text, for the record.
CASES = [
    # numbers and operators
    ("add", "basic", "s + k", {}),
    ("precedence", "basic", "2 + 3 * 4 - 6 / 4", {}),
    ("unary minus and power", "basic", "-s ** 2", {}),
    ("power is right associative", "basic", "2 ** 3 ** 2", {}),
    ("power two is exact", "basic", "x ** 2", {}),
    ("power two of a list is exact", "square", "qs ** 2", {}),
    ("power two of a single number may differ in the last digit", "square", "q ** 2", {"approx": True}),
    ("a product is always exact", "square", "q * q", {}),
    ("power three", "basic", "x ** 3", {"approx": True}),
    ("power half", "basic", "y[1] ** 0.5", {"approx": True}),
    ("true division of whole numbers", "basic", "k / 2", {}),
    ("floor division", "basic", "7 // 2", {}),
    ("floor division negative", "basic", "-7 // 2", {}),
    ("floor division floats", "basic", "x // 0.4", {}),
    ("floor division negative floats", "basic", "(-s) // 0.7", {}),
    ("remainder", "basic", "7 % 3", {}),
    ("remainder negative left", "basic", "-7 % 3", {}),
    ("remainder negative right", "basic", "7 % -3", {}),
    ("remainder floats", "basic", "x % 1.1", {}),
    ("remainder list by negative", "basic", "x % -0.7", {}),
    ("division by zero from data", "basic", "s / z", {}),
    ("negative division by zero from data", "basic", "-s / z", {}),
    ("zero over zero from data", "basic", "z / z", {}),
    ("list division by zero", "basic", "x / (y - y)", {}),
    ("exponent literal", "basic", "1e-3 * s + 2.5E2", {}),
    ("parentheses", "basic", "((s + 1) * (k - 1)) / (s - 0.5)", {}),
    # truth values
    ("comparison", "basic", "s > 2", {}),
    ("chained comparison true", "basic", "1 < s < 3", {}),
    ("chained comparison false", "basic", "1 < s < 2", {}),
    ("chained three", "basic", "0 <= k <= 3 != 4", {}),
    ("not", "basic", "not s > 2", {}),
    ("and or", "basic", "s > 2 and k == 3 or z > 0", {}),
    ("or short circuit", "basic", "k == 3 or 1 / z > 0", {}),
    ("truth value in arithmetic", "basic", "(s > 2) + (k < 0) + True", {}),
    ("equal and not equal", "basic", "(k == 3) + (k != 3) * 10", {}),
    ("list comparison", "basic", "x > 1", {}),
    ("count with sum", "basic", "sum(x > 1)", {}),
    ("list equality", "basic", "n == b", {}),
    ("chained comparison on a list", "basic", "0 < x < 2", {"error": True}),
    ("and on lists", "basic", "(x > 0) and (y > 0)", {"error": True}),
    # lists and tables
    ("list plus number", "basic", "x + 1", {}),
    ("number minus list", "basic", "10 - x", {}),
    ("list times list", "basic", "x * y", {}),
    ("float list times whole list", "basic", "x * n", {}),
    ("whole list division", "basic", "n / 2", {}),
    ("whole list floor division", "basic", "n // 2", {}),
    ("negate list", "basic", "-x", {}),
    ("lists of different length", "basic", "x + x[0:3]", {"error": True}),
    ("table plus number", "basic", "t + 1", {}),
    ("table times table", "basic", "t * t", {}),
    ("table plus list by columns", "basic", "t + x", {}),
    ("table plus list of wrong length", "basic", "t + x[0:3]", {"error": True}),
    ("table of different shape", "basic", "t + m", {"error": True}),
    # indexing
    ("element", "basic", "x[2]", {}),
    ("negative position", "basic", "x[-1]", {}),
    ("position from a variable", "basic", "x[k]", {}),
    ("position out of range", "basic", "x[4]", {"error": True}),
    ("negative position out of range", "basic", "x[-5]", {"error": True}),
    ("position not whole", "basic", "x[s]", {"error": True}),
    ("slice", "basic", "x[1:3]", {}),
    ("slice open start", "basic", "x[:2]", {}),
    ("slice open end", "basic", "x[2:]", {}),
    ("slice clamps", "basic", "x[2:99]", {}),
    ("slice negative", "basic", "x[-3:-1]", {}),
    ("empty slice sum", "basic", "sum(x[3:1])", {}),
    ("gather", "basic", "x[n]", {}),
    ("gather out of range", "basic", "x[n + 1]", {"error": True}),
    ("gather with floats", "basic", "x[y]", {"error": True}),
    ("gather with range", "basic", "x[range(1, 3)]", {}),
    ("table row", "basic", "t[1]", {}),
    ("table element", "basic", "t[2, 1]", {}),
    ("table element negative", "basic", "t[-1, -1]", {}),
    ("table element out of range", "basic", "t[3, 0]", {"error": True}),
    ("paired positions", "basic", "m[n, b]", {}),
    ("paired with range", "basic", "m[range(4), n]", {}),
    ("paired with one number", "basic", "m[n, 2]", {}),
    ("paired of different length", "basic", "m[n, b[0:3]]", {"error": True}),
    ("paired out of range", "basic", "m[n, n + 2]", {"error": True}),
    ("group", "basic", "g[2]", {}),
    ("empty group", "basic", "len(g[1])", {}),
    ("gather with a group", "basic", "x[g[0]]", {}),
    # built-ins
    ("sum in index order", "long", "sum(w)", {}),
    ("sum of expression", "long", "sum(w * w - w)", {}),
    ("sum of table", "basic", "sum(t)", {}),
    ("min max of list", "basic", "min(x) + 10 * max(x)", {}),
    ("min of numbers", "basic", "min(s, k, 2.75)", {}),
    ("max of numbers", "basic", "max(s, k)", {}),
    ("abs", "basic", "abs(x) + abs(-s)", {}),
    ("len", "basic", "len(x) + 10 * len(t) + 100 * len(g)", {}),
    ("sum of range", "basic", "sum(range(5)) + sum(range(2, 10, 3))", {}),
    ("min of table", "basic", "min(t)", {"error": True}),
    # ops
    ("ops constants", "basic", "ops.pi + ops.e", {}),
    ("ops inf", "basic", "min(s, ops.inf) + (ops.inf > 1e300)", {}),
    ("ops array", "basic", "ops.array([1, s, k]) * 2", {}),
    ("ops zeros ones arange", "basic", "ops.zeros(3) + ops.ones(3) * 2 + ops.arange(3)", {}),
    ("ops sum in pairs", "long", "ops.sum(w)", {}),
    ("ops mean", "long", "ops.mean(w)", {}),
    ("ops sum of expression", "long", "ops.sum(w * w - w)", {}),
    ("ops sum table", "basic", "ops.sum(t)", {}),
    ("ops sum axis 0", "basic", "ops.sum(t, axis=0)", {}),
    ("ops sum axis 1", "basic", "ops.sum(t, axis=1)", {}),
    ("ops mean axis 0", "basic", "ops.mean(t, axis=0)", {}),
    ("ops mean axis 1", "basic", "ops.mean(t, axis=1)", {}),
    ("ops prod", "basic", "ops.prod(x) + ops.prod(n + 1)", {}),
    ("ops min max", "basic", "ops.min(x) + ops.max(t)", {}),
    ("ops min max axis", "basic", "ops.min(t, axis=0) + ops.max(t, axis=0)", {}),
    ("ops max axis 1", "basic", "ops.max(t, axis=1)", {}),
    ("ops argmin argmax", "basic", "ops.argmin(x) * 10 + ops.argmax(x)", {}),
    ("ops argmax first of ties", "basic", "ops.argmax(b)", {}),
    ("ops argsort stable", "basic", "ops.argsort(b)", {}),
    ("ops sort", "basic", "ops.sort(x)", {}),
    ("ops cumsum", "long", "ops.cumsum(w)", {}),
    ("ops roll back", "long", "ops.roll(route, -1)", {}),
    ("ops roll forward", "long", "ops.roll(route, 2)", {}),
    ("ops sqrt", "basic", "ops.sqrt(y + 1.5)", {}),
    ("ops sqrt of negative", "basic", "ops.sqrt(x)", {}),
    ("ops abs floor ceil", "basic", "ops.abs(x) + ops.floor(x) * 10 + ops.ceil(x) * 100", {}),
    ("ops round half even", "basic", "ops.round(ops.array([0.5, 1.5, 2.5, -0.5, -1.5, 2.4999, 2.5001]))", {}),
    ("ops sign", "basic", "ops.sign(x - 0.5)", {}),
    ("ops minimum maximum", "basic", "ops.minimum(x, y) + 10 * ops.maximum(x, 1)", {}),
    ("ops clip", "basic", "ops.clip(x, 0, 2)", {}),
    ("ops where", "basic", "ops.where(x > 1, x, -y)", {}),
    ("ops where numbers", "basic", "ops.where(x > 1, 1, 0)", {}),
    ("ops exp log", "basic", "ops.exp(x / 4) + ops.log(y + 2)", {"approx": True}),
    ("ops sin cos tan", "basic", "ops.sin(x) + ops.cos(x) * ops.tan(s / 4)", {"approx": True}),
    ("ops dot lists", "basic", "ops.dot(x, y)", {"approx": True}),
    ("ops dot table list", "basic", "ops.dot(t, x)", {"approx": True}),
    ("ops dot wrong length", "basic", "ops.dot(x, y[0:3])", {"error": True}),
    ("ops argmin of table", "basic", "ops.argmin(t)", {"error": True}),
    # the worked examples
    ("line fit objective", "fit", "sum((pressure - (offset + gain * voltage)) ** 2)", {}),
    ("knapsack value", "long", "sum(weight * take)", {}),
    ("route cost", "long", "sum(distance[route, ops.roll(route, -1)])", {}),
    ("assignment cost", "long", "sum(distance[range(5), route])", {}),
    ("a data number times a data list", "long", "sum(rate * weight)", {}),
    ("division by a data number that is zero", "long", "rate / nil", {}),
    ("zero data number over itself", "long", "nil / nil", {}),
    ("sum of a comprehension of a data number", "long", "sum(rate * i for i in range(10))", {}),
    ("a data number in a function", "long", "f(weight)", {"functions": (
        "def f(a):\n"
        "    return sum(a) * rate - nil\n"
    )}),
    # functions
    ("function call", "fit", "squared_error(offset, gain)", {"functions": (
        "def squared_error(offset, gain):\n"
        "    return sum((pressure - (offset + gain * voltage)) ** 2)\n"
    )}),
    ("loop over range", "long", "route_cost(route)", {"functions": (
        "def route_cost(r):\n"
        "    total = 0\n"
        "    for i in range(len(r)):\n"
        "        total += distance[r[i], r[(i + 1) % len(r)]]\n"
        "    return total\n"
    )}),
    ("loop over a list with if", "basic", "positive_part(x)", {"functions": (
        "def positive_part(a):\n"
        "    total = 0.0\n"
        "    count = 0\n"
        "    for v in a:\n"
        "        if v > 1:\n"
        "            total += v\n"
        "            count += 1\n"
        "        elif v > 0:\n"
        "            total -= v / 2\n"
        "        else:\n"
        "            total *= 2\n"
        "    return total / (count + 1)\n"
    )}),
    ("loop over groups", "basic", "spread(g, x)", {"functions": (
        "def spread(groups, values):\n"
        "    worst = 0\n"
        "    for group in groups:\n"
        "        if len(group) > 0:\n"
        "            load = sum(values[group])\n"
        "            if load > worst:\n"
        "                worst = load\n"
        "    return worst\n"
    )}),
    ("loop over table rows", "basic", "row_peaks(t)", {"functions": (
        "def row_peaks(table):\n"
        "    total = 0\n"
        "    for row in table:\n"
        "        total += max(row) - min(row)\n"
        "    return total\n"
    )}),
    ("loop over a literal list", "basic", "poly(s)", {"functions": (
        "def poly(v):\n"
        "    result = 0\n"
        "    for c in [3, -2, 0.5]:\n"
        "        result = result * v + c\n"
        "    return result\n"
    )}),
    ("function calls an earlier function", "basic", "outer(x)", {"functions": (
        "def half(v):\n"
        "    return v / 2\n"
        "\n"
        "def outer(a):\n"
        "    b = half(a) + half(1)\n"
        "    return sum(b)\n"
    )}),
    ("early return", "basic", "first_big(x, 3)", {"functions": (
        "def first_big(a, limit):\n"
        "    for i in range(len(a)):\n"
        "        if a[i] > limit:\n"
        "            return i\n"
        "    return -1\n"
    )}),
    ("comments and blank lines", "basic", "f(s)", {"functions": (
        "# a helper\n"
        "def f(v):  # one argument\n"
        "\n"
        "    w = v * 2  # doubled\n"
        "    return w + 1\n"
    )}),
    ("range with step and negative step", "basic", "steps(10)", {"functions": (
        "def steps(n):\n"
        "    total = 0\n"
        "    for i in range(1, n, 3):\n"
        "        total += i\n"
        "    for i in range(n, 0, -4):\n"
        "        total += i * 100\n"
        "    return total\n"
    )}),
    ("index error inside a function", "basic", "bad(x)", {"error": True, "functions": (
        "def bad(a):\n"
        "    total = 0\n"
        "    for i in range(len(a) + 1):\n"
        "        total += a[i]\n"
        "    return total\n"
    )}),
    ("list as an if condition", "basic", "bad(x)", {"error": True, "functions": (
        "def bad(a):\n"
        "    if a > 0:\n"
        "        return 1\n"
        "    return 0\n"
    )}),
]

# Text the translator must refuse when a project is translated, each with the line of the
# problem. These are not run in Python (several are valid Python). `where` is "functions" or
# "expression".
REJECTS = [
    ("import", "functions", "import os\n", 1),
    ("from import", "functions", "from os import path\n", 1),
    ("class", "functions", "class A:\n    x = 1\n", 1),
    ("lambda", "expression", "(lambda v: v)(1)", 1),
    ("string", "expression", "len('abc')", 1),
    ("dictionary", "expression", "{1: 2}", 1),
    ("attribute of a value", "expression", "x.shape", 1),
    ("method call", "expression", "x.sum()", 1),
    ("dunder attribute", "expression", "x.__class__", 1),
    ("unknown ops name", "expression", "ops.linalg(x)", 1),
    ("ops used as a value", "expression", "ops", 1),
    ("unknown name", "expression", "x + undefined_thing", 1),
    ("javascript global", "expression", "globalThis", 1),
    ("javascript constructor", "expression", "constructor", 1),
    ("python builtin outside the six", "expression", "eval(1)", 1),
    ("print", "expression", "print(1)", 1),
    ("function sees no variables", "functions", "def f():\n    return x[0]\n", 2),
    ("call before definition", "functions", "def f(a):\n    return h(a)\n\ndef h(a):\n    return a\n", 2),
    ("recursion", "functions", "def f(a):\n    return f(a - 1)\n", 2),
    ("missing return", "functions", "def f(a):\n    if a > 0:\n        return 1\n", 1),
    ("element assignment", "functions", "def f(a):\n    a[0] = 1\n    return a\n", 2),
    ("default parameter", "functions", "def f(a, b=1):\n    return a + b\n", 1),
    ("keyword argument", "expression", "min(s, key=k)", 1),
    ("tab indentation", "functions", "def f(a):\n\treturn a\n", 2),
    ("bad indentation", "functions", "def f(a):\n    b = 1\n      return b\n", 3),
    ("statement at top level", "functions", "y2 = 3\n", 1),
    ("assignment to a data name", "functions", "def f(a):\n    x = 1\n    return a\n", 2),
    ("function named like a builtin", "functions", "def sum(a):\n    return 0\n", 1),
    ("two functions with one name", "functions", "def f(a):\n    return a\n\ndef f(b):\n    return b\n", 4),
    ("wrong number of arguments", "expression", "abs(s, k)", 1),
    ("unbalanced parenthesis", "expression", "(s + 1", 1),
    ("two expressions", "expression", "s; k", 1),
    ("list literal as a value", "expression", "[1, 2] * 2", 1),
    ("slice with step", "expression", "x[::2]", 1),
    ("statement in an expression", "expression", "s = 3", 1),
    ("bitwise operator", "expression", "k & 1", 1),
    ("matrix multiply operator", "expression", "t @ x", 1),
    ("walrus", "expression", "(q := 3)", 1),
    ("star arguments", "expression", "min(*x)", 1),
    ("semicolon injection", "expression", "s); fetch('x'", 1),
    ("backtick", "expression", "`s`", 1),
    ("javascript comment", "expression", "s // 2 /* hidden */", 1),
]

# ---- added with the translator (engine/lang) ----
# What real Python and NumPy do at the edges: kinds of numbers, signed zeros, NaN, empty lists.
CASES += [
    # literals
    ("literal with a leading or trailing dot", "basic", "1. + .5 + 1.e1", {}),
    # truth values: NumPy adds two of its own as "or", Python adds two of its own as numbers
    ("numpy truth values add as or", "basic", "(s > 2) + (k > 2)", {}),
    ("python truth values add as numbers", "basic", "True + True + (1 < 2)", {}),
    ("truth list plus truth list is or", "basic", "(x > 0) + (y > 0)", {}),
    ("truth list times truth list", "basic", "(x > 0) * (y > 0)", {}),
    ("truth list times number", "basic", "(x > 0) * 2.5", {}),
    ("truth list plus whole number", "basic", "(x > 1) + 1", {}),
    ("truth minus truth", "basic", "(s > 2) - (k > 2)", {"error": True}),
    ("negate a truth list", "basic", "-(x > 1)", {"error": True}),
    ("negate a python truth value", "basic", "-True + (not s)", {}),
    ("truth division", "basic", "(s > 2) / (k > 2)", {}),
    ("truth floor division", "basic", "(x > 1) // (y > 1)", {}),
    ("sum of a truth table", "basic", "sum(t > 2)", {}),
    ("abs of truth values", "basic", "abs(True) + abs(s > 2)", {}),
    ("truth equals number", "basic", "(True == 1) + (s > 2) * 3 + ((s > 2) == 1)", {}),
    # whole numbers
    ("whole list floor division by zero", "basic", "n // (b - b)", {}),
    ("whole list remainder by zero", "basic", "n % (b - 1)", {}),
    ("whole number floor division and remainder by zero", "basic", "k // (k - 3) + k % (k - 3)", {}),
    ("whole product has no negative zero", "basic", "ops.array([(k - 3) * -2, -(k - 3), 0 * -1])", {}),
    ("whole list product has no negative zero", "basic", "(n * -1) * 1.0", {}),
    ("negative zero from division of whole numbers", "basic", "ops.array([0 / -s, (k - 3) / -1])", {}),
    ("negate a decimal zero", "basic", "-z", {}),
    ("whole powers are exact", "basic", "k ** 3 + 2 ** k + 7 ** 2", {}),
    ("whole list power", "basic", "n ** 2 + n ** n", {}),
    ("whole number to a negative power", "basic", "k ** -1", {"error": True}),
    ("python whole number to a negative power", "basic", "2 ** -2", {}),
    ("whole list to a negative power", "basic", "n ** (b - 2)", {"error": True}),
    ("zero to the power zero", "basic", "(k - 3) ** (k - 3) + z ** z", {}),
    # whole numbers are exact below 2^53 (9007199254740992), and refused from there on (spec, section 2)
    ("whole power just below 2^53", "basic", "3 ** 33 - k ** 32", {}),
    ("whole sum and product just below 2^53", "basic", "(2 ** 52 - 1) * 2 + 1 - (2 ** 52 + (2 ** 52 - 1))", {}),
    ("whole sums of large numbers", "basic", "sum([2 ** 51 for i in range(3)]) - ops.sum(n * 2 ** 50) + sum(n * 2 ** 50)", {}),
    ("whole power of 2^53", "basic", "2 ** 53", {"refused": True}),
    ("whole power remainder", "basic", "3 ** 40 % 7", {"refused": True}),
    ("whole power with an exponent from a variable", "basic", "k ** 34", {"refused": True}),
    ("whole power far beyond float64", "basic", "2 ** 2000 // 2 ** 1999", {"refused": True}),
    ("whole sum reaching 2^53", "basic", "2 ** 52 + 2 ** 52", {"refused": True}),
    ("whole difference reaching -2^53", "basic", "-(2 ** 52) - 2 ** 52", {"refused": True}),
    ("whole product past 2^53", "basic", "k * (2 ** 52 - 1)", {"refused": True}),
    ("whole list product past 2^53", "basic", "n * (2 ** 52 - 1)", {"refused": True}),
    ("built-in sum of whole numbers past 2^53", "basic", "sum([2 ** 52 for i in range(2)])", {"refused": True}),
    ("built-in sum of a whole list past 2^53", "basic", "sum(n * 2 ** 51)", {"refused": True}),
    # stricter than Python: the sum ends at 2^52, but a step on the way reached 2^53
    ("built-in sum that passes 2^53 on the way", "basic", "sum((1 - 2 * (i == 2)) * 2 ** 52 for i in range(3))", {"refused": True}),
    ("ops sum of whole numbers past 2^53", "basic", "ops.sum(n * 2 ** 51)", {"refused": True}),
    ("ops prod of whole numbers past 2^53", "basic", "ops.prod(n + 2 ** 20)", {"refused": True}),
    # cumsum, dot, and sums and products along an axis of whole numbers (decision 73)
    ("whole running sums just below 2^53", "basic", "ops.cumsum(n * 2 ** 50)", {}),
    ("whole running sum past 2^53", "basic", "ops.cumsum(n * 2 ** 51)", {"refused": True}),
    ("whole dot products just below 2^53", "basic", "ops.dot(n * 2 ** 48, n) - ops.dot(m * 2 ** 46, n)", {}),
    ("whole dot product past 2^53", "basic", "ops.dot(n * 2 ** 51, n)", {"refused": True}),
    # stricter than Python: the products add up to 2^52, but their sizes add up to 2^53
    ("whole dot product whose sizes reach 2^53", "basic", "ops.dot(n * 2 ** 51, n - 2)", {"refused": True}),
    ("whole dot product of a table past 2^53", "basic", "ops.dot(m * 2 ** 50, n)", {"refused": True}),
    ("whole sums along an axis just below 2^53", "basic", "ops.sum(m * 2 ** 48, axis=0) - ops.sum(m * 2 ** 48, axis=1) + sum(m * 2 ** 48)", {}),
    ("whole sum down the columns past 2^53", "basic", "ops.sum(m * 2 ** 51, axis=0)", {"refused": True}),
    ("whole sum along the rows past 2^53", "basic", "ops.sum(m * 2 ** 50, axis=1)", {"refused": True}),
    ("built-in sum of a whole table past 2^53", "basic", "sum(m * 2 ** 51)", {"refused": True}),
    ("whole products along an axis just below 2^53", "basic", "ops.prod(m * 2 ** 10, axis=1) - ops.prod(m * 2 ** 10, axis=0)", {}),
    ("whole product down the columns past 2^53", "basic", "ops.prod(m * 2 ** 30, axis=0)", {"refused": True}),
    ("whole product beyond float64", "basic", "ops.prod(ops.arange(300) + 2 ** 40)", {"refused": True}),
    ("whole product beyond float64 times zero", "basic", "ops.prod((ops.arange(300) + 2 ** 40) * (ops.arange(300) < 299))", {"refused": True}),
    # decimal numbers of that size are not checked
    ("decimal running sums past 2^53", "basic", "ops.cumsum(x * 2.0 ** 60)", {}),
    ("decimal dot products past 2^53", "basic", "ops.dot(t * 2.0 ** 60, x) + ops.dot(x * 2.0 ** 60, y) + ops.dot(n * 2 ** 51, x)", {}),
    ("decimal sums and products along an axis past 2^53", "basic", "ops.sum(t * 2.0 ** 60, axis=0) + sum(t * 2.0 ** 60) + ops.prod(t * 2.0 ** 20, axis=0)", {}),
    # a name that is whole on one path and decimal on another counts as decimal, and is not checked (spec, section 2)
    ("number that may be whole past 2^53", "basic", "max(s, 0) * 4503599627370496 * 4", {}),
    # sizes known when translating (written numbers, lengths, loop names) skip the check only when they prove the answer small
    ("written whole numbers whose product reaches 2^53", "basic", "67108864 * 134217728", {"refused": True}),
    ("written whole numbers whose product stays below 2^53", "basic", "67108864 * 134217727 + len(x) * 3", {}),
    ("loop name times a large written number", "basic", "f(3)", {"refused": True, "functions": (
        "def f(m):\n"
        "    t = 0\n"
        "    for i in range(m):\n"
        "        t = i * 4503599627370496\n"
        "    return t\n")}),
    ("loop name given a large value in the loop", "basic", "f()", {"refused": True, "functions": (
        "def f():\n"
        "    t = 0\n"
        "    for i in range(3):\n"
        "        i = i * 4503599627370495\n"
        "        t = i + i\n"
        "    return t\n")}),
    ("whole number true division", "basic", "n / b", {}),
    # decimal numbers
    ("float floor division by zero", "basic", "x // z", {}),
    ("float remainder by zero", "basic", "x % z", {}),
    ("floor division by infinity", "basic", "x // ops.inf", {}),
    ("remainder by infinity", "basic", "x % ops.inf", {}),
    ("remainder by minus infinity", "basic", "x % -ops.inf", {}),
    ("infinity floor divided", "basic", "ops.inf // x + ops.inf % x", {}),
    ("negative zero remainder", "basic", "(z * -1) % y", {}),
    ("negative zero floor division", "basic", "(z * -1) // y", {}),
    ("floor division of lists", "basic", "y // x + y % x", {}),
    ("power two written as a decimal", "basic", "x ** 2.0", {}),
    ("power of one and of minus one", "basic", "ops.array([1, -1, 1]) ** ops.array([ops.inf, ops.inf, z / z])", {}),
    ("power with a list of exponents", "basic", "y ** n", {"approx": True}),
    ("power of a whole base to a half", "basic", "k ** 0.5", {"approx": True}),
    ("negative base to a half", "basic", "(-s) ** 0.5", {}),
    ("zero to a negative power", "basic", "z ** -1", {}),
    # and, or, not
    ("and or return an operand", "basic", "(s and k) + (z and k) + (z or s) + (k or s)", {}),
    ("not of numbers", "basic", "(not z) + (not s) + (not z / z)", {}),
    ("nan counts as true", "basic", "ops.array([z / z and 5, z / z or 7])", {}),
    ("longer chain", "basic", "0 < x[0] < y[0] < 10 > k", {}),
    # min and max
    ("min max with nan second", "basic", "min(s, z / z) + max(s, z / z)", {}),
    ("min with nan first", "basic", "min(z / z, s)", {}),
    ("builtin min skips a later nan", "basic", "min(ops.array([1, z / z, 0.5])) + max(ops.array([1, z / z, 3]))", {}),
    ("builtin min of signed zeros", "basic", "ops.array([min(z, -z), min(-z, z), max(z, -z), max(-z, z)])", {}),
    ("ops min max of signed zeros", "basic", "ops.array([ops.min(ops.array([z, -z])), ops.min(ops.array([-z, z])), ops.max(ops.array([z, -z])), ops.max(ops.array([-z, z]))])", {}),
    ("ops min with nan", "basic", "ops.array([ops.min(ops.array([1, z / z, 0.5])), ops.max(ops.array([z / z, 1]))])", {}),
    ("ops minimum with nan and zeros", "basic", "ops.minimum(ops.array([z, -z, z / z, 1]), ops.array([-z, z, 1, z / z]))", {}),
    ("ops maximum with nan and zeros", "basic", "ops.maximum(ops.array([z, -z, z / z, 1]), ops.array([-z, z, 1, z / z]))", {}),
    ("ops minimum of whole numbers", "basic", "ops.minimum(n, 1.5) + ops.maximum(n, b)", {}),
    ("min of an empty list", "basic", "min(x[3:1])", {"error": True}),
    ("ops max of an empty list", "basic", "ops.max(x[3:1])", {"error": True}),
    ("ops argmin of an empty list", "basic", "ops.argmin(x[3:1])", {"error": True}),
    ("min of a single number", "basic", "min(s)", {"error": True}),
    ("min max of a range", "basic", "min(range(3, 7)) + max(range(3, 7))", {}),
    ("ops min max along rows and columns", "basic", "ops.min(t, axis=1) + ops.max(m, axis=1)[0:3]", {}),
    # sums and products
    ("sums of negative zeros", "basic", "ops.array([sum(ops.array([-z, -z])), ops.sum(ops.array([-z, -z])), ops.sum(ops.zeros(9) * -1), ops.mean(ops.array([-z])), ops.prod(ops.array([-z]))])", {}),
    ("cumsum keeps negative zero", "basic", "ops.cumsum(ops.array([-z, -z, 1]))", {}),
    ("ops sum of one column adds in pairs", "long", "ops.sum(column, axis=0)", {}),
    ("ops mean of one column adds in pairs", "long", "ops.mean(column, axis=0)", {}),
    ("np sum of one column adds in pairs", "long", "np.sum(column, axis=0) - np.mean(column, axis=0)", {}),
    ("built-in sum of one column adds in index order", "long", "sum(column)", {}),
    ("one column of negative zeros sums to zero", "long", "ops.sum(abs(column) * -nil, axis=0) + ops.mean(abs(column) * -nil, axis=0)", {}),
    ("one column of nine rows", "long", "ops.sum(nine, axis=0) - sum(nine)", {}),
    ("axis sums of negative zeros", "basic", "ops.sum(abs(t) * -z, axis=0) + ops.sum(abs(t) * -z, axis=1)[0]", {}),
    ("ops sum of a long list", "basic", "ops.sum(ops.arange(300) * 0.1)", {}),
    ("builtin sum of a long list", "basic", "sum(ops.arange(300) * 0.1)", {}),
    ("ops mean of a long list", "basic", "ops.mean(ops.arange(1000) / 7)", {}),
    ("ops sum of a table expression", "basic", "ops.sum(t * t - t / 3)", {}),
    ("ops mean of a table", "basic", "ops.mean(t / 3)", {}),
    ("ops prod of a table", "basic", "ops.prod(t / 3)", {}),
    ("ops prod along rows and columns", "basic", "ops.prod(t / 3, axis=0) + ops.prod(t / 3, axis=1)[0]", {}),
    ("ops prod of whole numbers has no negative zero", "basic", "ops.array([ops.prod(n * -1), ops.prod(m * -1, axis=1)[2]])", {}),
    ("ops reductions of truth values", "basic", "ops.sum(x > 1) + ops.mean(x > 1) + ops.prod(n + 1 > 0) + ops.sum(t > 2, axis=1)", {}),
    ("ops reductions of an empty list", "basic", "ops.array([ops.sum(x[3:1]), ops.mean(x[3:1]), ops.prod(x[3:1])])", {}),
    ("line fit with ops", "fit", "ops.sum((pressure - (offset + gain * voltage)) ** 2) + ops.mean(pressure * voltage)", {}),
    ("builtin sum of a table times a list", "basic", "sum(t * x / 3)", {}),
    # other ops
    ("ops sign of zeros and nan", "basic", "ops.sign(ops.array([-z, z, z / z, -3, ops.inf]))", {}),
    ("ops round at the edges", "basic", "ops.round(ops.array([-0.2, -0.5, 0.5, 1e300, -2.5, z / z, -ops.inf, -z, 0.49999999999999994, 4503599627370497.0, 2.5, 3.5]))", {}),
    ("ops rounding of whole numbers", "basic", "ops.round(n) + ops.floor(n) + ops.ceil(k) + ops.sign(n - 1) + ops.abs(n - 2)", {}),
    ("ops ceil near zero", "basic", "ops.ceil(ops.array([-0.5, -z, 0.5]))", {}),
    ("ops floor near zero", "basic", "ops.floor(ops.array([-0.5, -z, 0.5]))", {}),
    ("ops clip with crossed bounds", "basic", "ops.clip(x, 2, 0)", {}),
    ("ops clip with a nan bound", "basic", "ops.clip(x, z / z, 1) + ops.clip(z / z, 0, 1)", {}),
    ("ops clip with lists", "basic", "ops.clip(x, n, n + 1)", {}),
    ("ops clip of zeros", "basic", "ops.clip(ops.array([-z, z]), ops.array([z, -z]), 1)", {}),
    ("ops clip of whole numbers", "basic", "ops.clip(n, 1, 2) + ops.clip(k, 0, 2.5)", {}),
    ("ops where nan is true", "basic", "ops.where(ops.array([z, z / z, -z, 2]), 1, 0)", {}),
    ("ops where single numbers", "basic", "ops.where(s > 2, 1.5, 2) + ops.where(z, x, y)", {}),
    ("ops where on a table", "basic", "ops.where(t > 2, t, x)", {}),
    ("ops argmin argmax with nan", "basic", "ops.argmin(ops.array([1, z / z, 0, z / z])) * 10 + ops.argmax(ops.array([1, z / z, 5]))", {}),
    ("ops argsort with nan and zeros", "basic", "ops.argsort(ops.array([2, z / z, 1, -z, z, z / z, -ops.inf]))", {}),
    ("ops sort with nan and zeros", "basic", "ops.sort(ops.array([2, z / z, 1, z, -z, z / z, -ops.inf]))", {}),
    ("ops roll by more than the length", "basic", "ops.roll(x, -9) + ops.roll(x, 2.7) + ops.roll(x, 0)", {}),
    ("ops roll of an empty list", "basic", "len(ops.roll(x[3:1], 2))", {}),
    ("ops roll of an expression", "basic", "sum(x[ops.roll(n + 0, 1)] * ops.roll(x * 2, -1))", {}),
    ("ops zeros with a negative length", "basic", "ops.zeros(-1)", {"error": True}),
    ("ops arange with a negative length", "basic", "len(ops.arange(-2))", {}),
    ("ops zeros with a decimal length", "basic", "len(ops.zeros(2.9)) + len(ops.ones(True))", {}),
    ("ops array of nothing", "basic", "len(ops.array([]))", {}),
    ("ops dot of whole numbers", "basic", "ops.dot(n, b) + ops.dot(m, n)[1]", {"approx": True}),
    # whole inputs give whole results, as in NumPy
    ("whole minimum and maximum as positions", "basic", "x[ops.minimum(k, 2)] + x[ops.maximum(k - 5, 0)]", {}),
    ("whole clip and where as positions", "basic", "x[ops.clip(k, 0, 3)] + x[ops.where(s > 2, 1, 0)]", {}),
    ("whole dot as a position", "basic", "x[ops.dot(b, b) - 1] + x[ops.dot(m, b)[0] % 4]", {}),
    ("whole minimum floor divided by zero", "basic", "ops.minimum(n, 2) // 0 + ops.maximum(k, 1) % 0", {}),
    ("whole where floor divided by zero", "basic", "ops.where(n > 1, n, 0) // 0 + ops.clip(n, 0, 1) // 0", {}),
    ("whole maximum past 2^53", "basic", "ops.maximum(n, 2 ** 52) * 4", {"refused": True}),
    ("whole where past 2^53", "basic", "ops.where(n > 1, 2 ** 52, n) * 4", {"refused": True}),
    ("mixed minimum stays decimal", "basic", "ops.minimum(n, 2.0) // 0", {}),
    ("whole maximum as a position out of range", "basic", "x[ops.maximum(k, 4)]", {"error": True}),
    ("whole dot as a position out of range", "basic", "x[ops.dot(n, n)]", {"error": True}),
    ("ops cumsum of truth values", "basic", "ops.cumsum(x > 0)", {}),
    # positions
    ("decimal position even when whole", "basic", "x[k / 1]", {"error": True}),
    ("whole positions from floor division", "basic", "x[len(x) // 2] + x[k // 1] + x[-0]", {}),
    ("gather with negative positions", "basic", "x[n - 4]", {}),
    ("gather with a negative position out of range", "basic", "x[n - 5]", {"error": True}),
    ("gather nothing", "basic", "len(x[range(0)])", {}),
    ("gather with a range that is too long", "basic", "x[range(5)]", {"error": True}),
    ("gather of an expression", "basic", "(x * 2 + y)[n]", {}),
    ("row then element", "basic", "t[1][2] + t[-1][-1]", {}),
    ("gather then element", "basic", "x[n][0]", {}),
    ("slice with whole variable ends", "basic", "x[k - 2:k]", {}),
    ("slice of a slice", "basic", "x[1:][1:]", {}),
    ("slice with far negative ends", "basic", "len(x[-99:-98]) + len(x[-99:]) * 10", {}),
    ("slice with a decimal end", "basic", "x[1.0:2]", {"error": True}),
    ("table row out of range", "basic", "t[3]", {"error": True}),
    ("group out of range", "basic", "g[3]", {"error": True}),
    ("negative group", "basic", "g[-1]", {}),
    ("two positions on a list", "basic", "x[n, 0]", {"error": True}),
    ("position on a single number", "basic", "s[0]", {"error": True}),
    ("paired with a range and a number", "basic", "t[range(3), 1]", {}),
    ("paired with negative positions", "basic", "m[n - 4, -1]", {}),
    ("paired inside a larger expression", "basic", "sum(t[range(3), b[0:3]] * x[0:3]) - ops.sum(m[n, n] / 7)", {}),
    # ranges
    ("len of ranges", "basic", "len(range(2, 10, 3)) + len(range(5, 0)) + len(range(10, 0, -3))", {}),
    ("range with a zero step", "basic", "sum(range(1, 5, 0))", {"error": True}),
    ("range with a decimal argument", "basic", "sum(range(s))", {"error": True}),
    ("range in arithmetic", "basic", "range(3) + 1", {"error": True}),
    ("range from whole variables", "basic", "sum(range(k, k * 4, k - 1))", {}),
    # functions
    ("accumulate from a whole zero", "basic", "acc(x) + acc(x[3:1]) + acc(n)", {"functions": (
        "def acc(a):\n"
        "    total = 0\n"
        "    for v in a:\n"
        "        total += v\n"
        "    return total\n"
    )}),
    ("nested loops over a table", "basic", "squares(t) + squares(m)", {"functions": (
        "def squares(table):\n"
        "    s = 0.0\n"
        "    for row in table:\n"
        "        for v in row:\n"
        "            s += v * v\n"
        "    return s\n"
    )}),
    ("loop over a literal list of lists", "basic", "both(x, y)", {"functions": (
        "def both(a, b):\n"
        "    s = 0\n"
        "    for part in [a, b, a * b]:\n"
        "        s += sum(part)\n"
        "    return s\n"
    )}),
    ("a name changes its kind", "basic", "twice(x)", {"functions": (
        "def twice(a):\n"
        "    a = sum(a)\n"
        "    a = a * 2\n"
        "    return a\n"
    )}),
    ("changing the loop variable does not change the loop", "basic", "f(k + 2)", {"functions": (
        "def f(count):\n"
        "    total = 0\n"
        "    for i in range(count):\n"
        "        i = i * 2\n"
        "        total += i\n"
        "    return total\n"
    )}),
    ("a function returns a list or a table", "basic", "sum(scale(x, 2)) + ops.sum(scale(t, x))", {"functions": (
        "def scale(a, factor):\n"
        "    return a * factor\n"
    )}),
    ("a number as a condition", "basic", "f(z) * 100 + f(s) * 10 + f(z / z)", {"functions": (
        "def f(a):\n"
        "    if a:\n"
        "        return 1\n"
        "    return 2\n"
    )}),
    ("return from nested loops", "basic", "find(t, 6.5) + 100 * find(t, 99)", {"functions": (
        "def find(table, limit):\n"
        "    count = 0\n"
        "    for row in table:\n"
        "        for v in row:\n"
        "            if v > limit:\n"
        "                return count\n"
        "            count += 1\n"
        "    return -1\n"
    )}),
    ("group loads", "basic", "worst(g, x) - best(g, x)", {"functions": (
        "def load(group, values):\n"
        "    return sum(values[group])\n"
        "\n"
        "def worst(groups, values):\n"
        "    out = -ops.inf\n"
        "    for i in range(len(groups)):\n"
        "        out = max(out, load(groups[i], values))\n"
        "    return out\n"
        "\n"
        "def best(groups, values):\n"
        "    out = ops.inf\n"
        "    for group in groups:\n"
        "        out = min(out, load(group, values))\n"
        "    return out\n"
    )}),
    ("if elif else with different kinds of numbers", "basic", "pick(k) + pick(s) + pick(z)", {"functions": (
        "def pick(v):\n"
        "    if v > 2.7:\n"
        "        out = 1\n"
        "    elif v > 1:\n"
        "        out = v / 2\n"
        "    else:\n"
        "        out = v > 0\n"
        "    return out * 4\n"
    )}),
    ("a loop that runs zero times", "basic", "count(0) + count(-3)", {"functions": (
        "def count(limit):\n"
        "    total = 5\n"
        "    for i in range(limit):\n"
        "        total += 1\n"
        "    for i in range(3, limit):\n"
        "        total += 1\n"
        "    return total\n"
    )}),
    ("a loop keeps the list it started with", "basic", "f(x) + f(n)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for v in a:\n"
        "        a = a * 2\n"
        "        total += v\n"
        "    return total + a[0]\n"
    )}),
    ("a loop variable with the name of its list", "basic", "f(x) + f(g[2])", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for a in a:\n"
        "        total += a\n"
        "    return total\n"
    )}),
    ("a loop over groups keeps the groups it started with", "basic", "f(g)", {"functions": (
        "def f(parts):\n"
        "    total = 0\n"
        "    for part in parts:\n"
        "        parts = part\n"
        "        total += len(part) + len(parts)\n"
        "    return total\n"
    )}),
    ("truth values of mixed python and numpy numbers multiply", "basic", "f(s) + f(z)", {"functions": (
        "def f(c):\n"
        "    if c > 0:\n"
        "        v = 5\n"
        "    else:\n"
        "        v = c\n"
        "    return (v > 1) * (v > 2) + (v >= 0) * 3\n"
    )}),
]

# Attempts to reach JavaScript, text that could exhaust the translator, forms of Python numbers
# outside the spec, and valid Python that the translator refuses on purpose because the answer
# would not be what the spec promises.
REJECTS += [
    ("prototype name", "expression", "__proto__", 1),
    ("ops constructor", "expression", "ops.constructor(1)", 1),
    ("ops prototype", "expression", "ops.__proto__", 1),
    ("ops toString", "expression", "ops.toString()", 1),
    ("ops hasOwnProperty", "expression", "ops.hasOwnProperty(1)", 1),
    ("constructor of a value", "expression", "x.constructor.constructor(1)", 1),
    ("name starting with two underscores", "functions", "def __init__(a):\n    return a\n", 1),
    ("local name starting with two underscores", "functions", "def f(a):\n    __proto__ = a\n    return a\n", 2),
    ("parameter starting with two underscores", "functions", "def f(__proto__):\n    return 1\n", 1),
    ("unicode lookalike of a name", "expression", "\uff58 + 1", 1),
    ("unicode digit", "expression", "\u0661 + 1", 1),
    ("cyrillic lookalike of a name", "expression", "\u0445 + 1", 1),
    ("unicode escape in a name", "expression", "\\u0078 + 1", 1),
    ("non-breaking space", "expression", "s +\u00a0k", 1),
    ("zero width space", "expression", "s\u200b + k", 1),
    ("line separator", "expression", "s\u2028+ k", 1),
    ("null character", "expression", "s\x00", 1),
    ("form feed", "expression", "s +\x0c k", 1),
    ("backslash continuation", "expression", "s + \\\n k", 1),
    ("hex literal", "expression", "0x10", 1),
    ("binary literal", "expression", "0b11", 1),
    ("underscore in a number", "expression", "1_000", 1),
    ("number with leading zeros", "expression", "0777", 1),
    ("number too large for a float", "expression", "1e999", 1),
    ("whole number too large to be exact", "expression", "9007199254740993", 1),
    ("imaginary number", "expression", "1j", 1),
    ("number glued to a word", "expression", "1or 2", 1),
    ("attribute of a number", "expression", "1 .real", 1),
    ("deeply nested parentheses", "expression", "(" * 300 + "s" + ")" * 300, 1),
    ("deeply nested brackets", "expression", "x" + "[n" * 300 + "]" * 300, 1),
    ("very long chain", "expression", "s" + " + s" * 600, 1),
    ("deep chain of minus signs", "expression", "-" * 300 + "s", 1),
    ("deep chain of powers", "expression", "2 ** " * 300 + "2", 1),
    ("one-line if", "functions", "def f(a):\n    if a > 0: return 1\n    return 0\n", 2),
    ("one-line def", "functions", "def f(a): return a\n", 1),
    ("nested def", "functions", "def f(a):\n    def g(b):\n        return b\n    return g(a)\n", 2),
    ("return without a value", "functions", "def f(a):\n    return\n", 2),
    ("for else", "functions", "def f(a):\n    for v in a:\n        a = v\n    else:\n        a = 1\n    return a\n", 4),
    ("name set only inside a loop", "functions", "def f(a):\n    for v in a:\n        last = v\n    return last\n", 4),
    ("name set only in one branch", "functions", "def f(a):\n    if a > 0:\n        b = 1\n    return b\n", 4),
    ("local named like a function", "functions", "def f(a):\n    return a\n\ndef h(a):\n    f = a\n    return f\n", 5),
    ("function named ops", "functions", "def ops(a):\n    return a\n", 1),
    ("function named like a name of the exported script", "functions", "def np(a):\n    return a\n", 1),
    ("loop variable named like a builtin", "functions", "def f(a):\n    for len in a:\n        a = 1\n    return a\n", 2),
    ("two parameters with one name", "functions", "def f(a, a):\n    return a\n", 1),
    ("percent assignment", "functions", "def f(a):\n    a %= 2\n    return a\n", 2),
    ("decorator", "functions", "@staticmethod\ndef f(a):\n    return a\n", 1),
    ("type hint", "functions", "def f(a: float):\n    return a\n", 1),
    ("line that does nothing", "functions", "def f(a):\n    a + 1\n    return a\n", 2),
    ("docstring", "functions", 'def f(a):\n    """Returns a."""\n    return a\n', 2),
    ("code after the functions", "functions", "def f(a):\n    return a\n\nf(1)\n", 4),
    ("call of a value", "expression", "x(1)", 1),
    ("function used as a value", "expression", "sum + 1", 1),
    ("ops function used as a value", "expression", "ops.sum", 1),
    ("ops constant called", "expression", "ops.pi()", 1),
    ("axis on a builtin", "expression", "sum(t, axis=0)", 1),
    ("axis that is not written as 0 or 1", "expression", "ops.sum(t, axis=k)", 1),
    ("axis out of range", "expression", "ops.sum(t, axis=2)", 1),
    ("axis on a function without it", "expression", "ops.sqrt(t, axis=0)", 1),
    ("in operator", "expression", "s in x", 1),
    ("is operator", "expression", "s is k", 1),
    ("None", "expression", "None", 1),
    ("double quotes", "expression", 'len("abc")', 1),
    ("empty expression", "expression", "", 1),
    ("only a comment", "expression", "# nothing", 1),
    ("two lines", "expression", "s\nk", 2),
    ("tuple", "expression", "(s, k)", 1),
    ("empty parentheses", "expression", "()", 1),
    ("comma after a position", "expression", "x[1,]", 1),
    ("three positions", "expression", "t[0, 0, 0]", 1),
    ("exclamation mark", "expression", "!s", 1),
    ("dollar sign", "expression", "$s", 1),
    ("question mark", "expression", "s ? 1 : 2", 1),
    ("not after an operator", "expression", "1 + not s", 1),
    ("list as an ops argument", "expression", "ops.sum([s, k])", 1),
    # valid Python, refused because Python's answer is not what the spec promises
    ("truth value as a position", "expression", "x[s > 2]", 1),
    ("mask as positions", "expression", "x[x > 1]", 1),
    ("square root of truth values", "expression", "ops.sqrt(x > 1)", 1),
    ("axis on a list", "expression", "ops.sum(x, axis=0)", 1),
    ("slice of a table", "expression", "t[0:2]", 1),
    ("rows of a table by a list", "expression", "t[n]", 1),
    ("ops array of a list", "expression", "ops.array(x)", 1),
    ("and with a list on the right", "expression", "s > 2 and x", 1),
    ("ops function on a range", "expression", "ops.sum(range(3))", 1),
    ("position on a range", "expression", "range(5)[2]", 1),
    ("not of a list", "expression", "not x[0:1]", 1),
]

# ---- added with while, break, continue, pass, conditional expressions, assignment to several
# names, comprehensions and assignment to elements ----
CASES += [
    # loops
    ("while", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    i = 0\n"
        "    total = 0.0\n"
        "    while i < len(a):\n"
        "        total += a[i]\n"
        "        i += 1\n"
        "    return total\n"
    )}),
    ("while that never runs", "basic", "f(k)", {"functions": (
        "def f(c):\n"
        "    while c > 5:\n"
        "        c -= 1\n"
        "    return c\n"
    )}),
    ("while with break and continue", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    i = -1\n"
        "    total = 0\n"
        "    while True:\n"
        "        i += 1\n"
        "        if i >= len(a):\n"
        "            break\n"
        "        if a[i] < 0:\n"
        "            continue\n"
        "        total += a[i]\n"
        "    return total\n"
    )}),
    ("endless while that returns", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    i = 0\n"
        "    while True:\n"
        "        if a[i] > 3:\n"
        "            return i\n"
        "        i += 1\n"
    )}),
    ("break leaves only the inner loop", "basic", "f(x, y)", {"functions": (
        "def f(a, c):\n"
        "    count = 0\n"
        "    for v in a:\n"
        "        for u in c:\n"
        "            if u > v:\n"
        "                break\n"
        "            count += 1\n"
        "    return count\n"
    )}),
    ("pass", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    for v in a:\n"
        "        pass\n"
        "    if a[0] > 0:\n"
        "        pass\n"
        "    else:\n"
        "        return 0\n"
        "    return 1\n"
    )}),
    ("a name keeps the kind it had at a continue", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    v = 1\n"
        "    for q in a:\n"
        "        if q > 3:\n"
        "            v = 0.5\n"
        "            continue\n"
        "        v = v * 2\n"
        "    return -1 * v * 0\n"
    )}),
    ("a name keeps the kind it had at a break", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    v = 1\n"
        "    for q in a:\n"
        "        if q > 3:\n"
        "            v = 0.5\n"
        "            break\n"
        "    return -1 * v * 0\n"
    )}),
    ("a name set before a continue is known after the if", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for q in a:\n"
        "        if q < 0:\n"
        "            continue\n"
        "        else:\n"
        "            w = q * 2\n"
        "        total += w\n"
        "    return total\n"
    )}),
    ("the kind of a name in a while condition", "basic", "f(s)", {"functions": (
        "def f(c):\n"
        "    v = 8\n"
        "    while v > c:\n"
        "        v = v / 2\n"
        "    return -1 * v * 0\n"
    )}),
    # conditional expressions
    ("conditional expression", "basic", "1 if s > 2 else 0", {}),
    ("conditional expression computes only one side", "basic", "x[10] if k > 5 else x[0]", {}),
    ("conditional expression of two kinds of numbers", "basic", "-1 * (1 if s > 9 else 0.5) * 0", {}),
    ("conditional expression of lists", "basic", "(x if k > 2 else y) + 1", {}),
    ("conditional expressions in a chain", "basic", "1 if z else 2 if k > 5 else 3", {}),
    ("conditional expression with and", "basic", "(s if s > 1 and k > 1 else 0) + (not z if k else 5)", {}),
    # several names at once
    ("swap two names", "basic", "f(s, k)", {"functions": (
        "def f(a, c):\n"
        "    a, c = c, a\n"
        "    return a * 10 + c\n"
    )}),
    ("the right side is computed first", "basic", "f(k)", {"functions": (
        "def f(c):\n"
        "    a = 0\n"
        "    d = 1\n"
        "    for i in range(c * 3):\n"
        "        a, d = d, a + d\n"
        "    return a\n"
    )}),
    ("swap two lists", "basic", "f(x, y)", {"functions": (
        "def f(a, c):\n"
        "    a, c = c, a * 2\n"
        "    return a - c\n"
    )}),
    ("three names at once", "basic", "f(s)", {"functions": (
        "def f(a):\n"
        "    u, v, w2 = a, a * 2, a > 1\n"
        "    return u + v + w2\n"
    )}),
    # comprehensions
    ("comprehension in sum", "basic", "sum([v * 2 for v in x])", {}),
    ("comprehension without brackets", "basic", "sum(v * v for v in x if v > 0)", {}),
    ("sum of plain whole numbers stays a plain whole number", "basic", "sum([1 for v in x]) ** -1", {}),
    ("plain decimal numbers added by ops.sum", "basic", "ops.sum(ops.array([0.1 for i in range(10)])) + ops.sum(ops.array([1 / (i + 1) for i in range(20)]))", {}),
    ("plain decimal numbers added in a loop", "basic", "f(k)", {"functions": (
        "def f(c):\n"
        "    total = 0\n"
        "    for v in [0.1 for i in range(c + 7)]:\n"
        "        total += v\n"
        "    return total\n"
    )}),
    ("sum of whole numbers and values from a list", "basic", "sum(v if v > 0 else 0 for v in x)", {}),
    ("sum of comparisons counts them", "basic", "sum(v > 1 for v in x)", {}),
    ("sum of plain truth values", "basic", "sum(True for v in x) + sum(v > 1 for v in x)", {}),
    ("sum of nothing", "basic", "sum(v for v in x if v > 100)", {}),
    ("sum of whole numbers from a list", "basic", "sum(v * 2 for v in n) // 5", {}),
    ("comprehension with two conditions", "basic", "sum(v for v in x if v > 0 if v < 3)", {}),
    ("comprehension over a range", "basic", "sum(i * x[i] for i in range(len(x)))", {}),
    ("comprehension over a range with a step", "basic", "sum(i for i in range(10, 0, -3))", {}),
    ("comprehension over a written list", "basic", "sum(v * s for v in [1, 2, k])", {}),
    ("comprehension over the rows of a table", "basic", "max(sum(row) for row in t)", {}),
    ("comprehension over groups", "basic", "sum(len(q) * 10 + sum(q) for q in g)", {}),
    ("comprehension with positions from a list", "basic", "sum(x[i] for i in n if b[i])", {}),
    ("comprehension inside a comprehension", "basic", "sum(sum(u * v for u in y) for v in x)", {}),
    ("conditional expression in a comprehension", "basic", "sum(v if v > 0 else -v for v in x)", {}),
    ("the loop name of a comprehension hides a variable", "basic", "sum(x * 2 for x in x) + x[0]", {}),
    ("max of a comprehension", "basic", "max(abs(v) for v in x)", {}),
    ("min of a comprehension keeps the first of equal values", "basic", "min([v * 0 for v in x])", {}),
    ("min of an empty comprehension", "basic", "min([v for v in x if v > 100])", {"error": True}),
    ("max keeps a NaN that comes first", "basic", "max((v - 1.5) / (v - 1.5) for v in x)", {}),
    ("max skips a NaN that comes later", "basic", "max((v + 2) / (v + 2) for v in x)", {}),
    ("min of plain whole numbers", "basic", "min(i * i - 4 * i for i in range(k + 3)) ** -1", {}),
    ("comprehension as a list", "basic", "ops.array([v * 2 for v in x if v > 0])", {}),
    ("comprehension as a list over a range", "basic", "ops.array([i * i for i in range(k)]) / 2", {}),
    ("comprehension as a list of row sums", "basic", "ops.array([sum(row) for row in t])", {}),
    ("comprehension as an empty list", "basic", "ops.array([v for v in x if v > 100])", {}),
    ("comprehension of truth values as a list", "basic", "ops.array([v > 1 for v in x]) + 1", {}),
    ("index error inside a comprehension", "basic", "sum(x[i + 1] for i in range(len(x)))", {"error": True}),
    ("the loop name of a comprehension stays inside it", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    v = 10\n"
        "    total = sum(v for v in a)\n"
        "    return v + total\n"
    )}),
    ("for over a comprehension", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for v in [q * 2 for q in a if q > 0]:\n"
        "        total += v\n"
        "    return total\n"
    )}),
    ("for over a comprehension of plain whole numbers", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for v in [2 for q in a]:\n"
        "        total = total + v\n"
        "    return total ** -1\n"
    )}),
    # assignment to elements
    ("fill a new list", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    out = ops.zeros(len(a))\n"
        "    for i in range(len(a)):\n"
        "        out[i] = a[i] * 2\n"
        "    out[-1] = 3\n"
        "    return out\n"
    )}),
    ("count with += on an element", "basic", "f(n)", {"functions": (
        "def f(a):\n"
        "    c = ops.zeros(4)\n"
        "    for v in a:\n"
        "        c[v] += 1\n"
        "        c[0] *= 2\n"
        "        c[3] -= 0.5\n"
        "        c[1] /= 4\n"
        "    return c\n"
    )}),
    ("a list of whole numbers stays one", "basic", "f(x, k)", {"functions": (
        "def f(a, c):\n"
        "    p = ops.arange(c)\n"
        "    p[0] = 2\n"
        "    p[1] += 2\n"
        "    p[2] = True\n"
        "    return a[p] * (7 // p[0])\n"
    )}),
    ("truth values and whole numbers into a list of decimal numbers", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    c[0] = a[1] > a[2]\n"
        "    c[1] = True\n"
        "    c[2] = 7\n"
        "    return c\n"
    )}),
    ("a truth value into a list of truth values", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a > 0\n"
        "    c[0] = False\n"
        "    c[1] = a[0] > 0\n"
        "    return c + c\n"
    )}),
    ("two names for one list", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    d = c\n"
        "    d[0] = 7\n"
        "    return c\n"
    )}),
    ("a slice sees a later change", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    v = c[1:3]\n"
        "    c[1] = 9\n"
        "    return v\n"
    )}),
    ("a change through a slice", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    v = c[1:3]\n"
        "    v[0] = 5\n"
        "    return c\n"
    )}),
    ("the copy changes and the argument does not", "basic", "f(x)[0] + x[0]", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    c[0] = 100\n"
        "    return c\n"
    )}),
    ("an element of a table", "basic", "f(t)", {"functions": (
        "def f(a):\n"
        "    u = a * 1\n"
        "    u[0, 1] = 100\n"
        "    r = u[0]\n"
        "    u[0, 2] = -1\n"
        "    u[-1, -1] += 1\n"
        "    return r + u[2]\n"
    )}),
    ("a change through a row of a table", "basic", "f(t)", {"functions": (
        "def f(a):\n"
        "    u = a * 1\n"
        "    for row in u:\n"
        "        row[0] = 0\n"
        "    u[1][2] = 5\n"
        "    return u\n"
    )}),
    ("store past the end", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    out = ops.zeros(len(a))\n"
        "    out[len(a)] = 1\n"
        "    return out\n"
    )}),
    ("a list made by another function", "basic", "f(x)", {"functions": (
        "def make(c):\n"
        "    out = ops.zeros(c)\n"
        "    out[0] = 1\n"
        "    return out\n"
        "\n"
        "def f(a):\n"
        "    c = make(len(a))\n"
        "    c[1] = 2\n"
        "    return c + a\n"
    )}),
    ("swap two elements", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    p = ops.argsort(a)\n"
        "    p[0], p[-1] = p[-1], p[0]\n"
        "    return p\n"
    )}),
    ("elements and names at once", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    i = 0\n"
        "    c[i], i, c[i + 1] = c[i + 1], 2, c[i]\n"
        "    return c * 10 + i\n"
    )}),
    ("a list changed while it is gone through", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = a * 1\n"
        "    total = 0\n"
        "    for v in c:\n"
        "        c[3] = 100\n"
        "        total += v\n"
        "    return total\n"
    )}),
    ("reverse a route with while", "long", "f(route)", {"functions": (
        "def f(r):\n"
        "    p = r * 1\n"
        "    i = 1\n"
        "    j = len(p) - 2\n"
        "    while i < j:\n"
        "        p[i], p[j] = p[j], p[i]\n"
        "        i += 1\n"
        "        j -= 1\n"
        "    return sum(distance[p[q], p[q + 1]] for q in range(len(p) - 1))\n"
    )}),
]

# Valid Python that the translator refuses on purpose (spec/language.md, section 8), and wrong
# uses of the new forms.
REJECTS += [
    ("comprehension as a value", "expression", "[v * 2 for v in x] * 2", 1),
    # since Python 3.12 the built-in sum corrects for lost digits when it adds plain floats
    ("sum of plain decimal numbers", "expression", "sum(0.1 for i in range(10))", 1),
    ("sum of plain decimal numbers from a division", "expression", "sum(1 / (i + 1) for i in range(20))", 1),
    ("sum of plain decimal numbers among values from a list", "expression", "sum(v if v > 0 else 0.5 for v in x)", 1),
    ("comprehension kept under a name", "functions", "def f(a):\n    c = [v for v in a]\n    return a\n", 2),
    ("comprehension without brackets in ops.array", "expression", "ops.array(v for v in x)", 1),
    ("comprehension in an ops function", "expression", "ops.sum([v for v in x])", 1),
    ("comprehension in len", "expression", "len([v for v in x])", 1),
    ("comprehension in parentheses", "expression", "sum((v for v in x))", 1),
    ("comprehension with two for parts", "expression", "sum(v * u for v in x for u in y)", 1),
    ("comprehension with two loop names", "expression", "sum(v for v, u in x)", 1),
    ("comprehension of lists", "expression", "sum([x for v in y])", 1),
    ("comprehension beside another argument", "expression", "max(v for v in x, 2)", 1),
    ("comprehension name like a builtin", "expression", "sum(len for len in x)", 1),
    ("comprehension name used outside it", "expression", "sum(v for v in x) + v", 1),
    ("conditional expression without else", "expression", "1 if s > 2", 1),
    ("conditional expression of a number and a list", "expression", "x if s > 2 else s", 1),
    ("break outside a loop", "functions", "def f(a):\n    if a > 0:\n        break\n    return a\n", 3),
    ("continue outside a loop", "functions", "def f(a):\n    continue\n    return a\n", 2),
    ("break in an expression", "expression", "break", 1),
    ("while else", "functions", "def f(a):\n    while a > 0:\n        a -= 1\n    else:\n        a = 1\n    return a\n", 4),
    ("while at top level", "functions", "while True:\n    pass\n", 1),
    ("missing return after a while with a break", "functions", "def f(a):\n    while True:\n        if a > 0:\n            break\n        return 1\n", 1),
    ("name set only inside a while", "functions", "def f(a):\n    while a > 0:\n        last = a\n        a -= 1\n    return last\n", 5),
    ("fewer values than names", "functions", "def f(a):\n    b, c = a\n    return b\n", 2),
    ("more values than names", "functions", "def f(a):\n    b, c = a, a, a\n    return b\n", 2),
    ("several names with +=", "functions", "def f(a):\n    b = 1\n    c = 2\n    b, c += 1, 2\n    return b\n", 4),
    ("name used on the right before it is set", "functions", "def f(a):\n    b, c = a, b\n    return c\n", 2),
    ("element of data assigned", "functions", "def f(a):\n    x[0] = 1\n    return a\n", 2),
    ("slice assigned", "functions", "def f(a):\n    c = a * 1\n    c[0:2] = 1\n    return c\n", 3),
    ("element of an unknown name assigned", "functions", "def f(a):\n    c[0] = 1\n    return a\n", 2),
    ("element of a parameter changed with +=", "functions", "def f(a):\n    a[0] += 1\n    return a\n", 2),
    ("call result assigned", "functions", "def f(a):\n    len(a) = 1\n    return a\n", 2),
]

# np.<name> is another spelling of ops.<name>, for the names whose NumPy
# function means the same. Here np is real NumPy, never the ops module.
CASES += [
    ("np constants", "basic", "ops.array([np.pi, np.e, -np.inf, np.pi - ops.pi])", {}),
    ("np zeros ones arange", "basic", "np.zeros(3) + np.ones(k) * 2 + np.arange(len(x) - 1)", {}),
    ("np arange of a whole number from a list", "basic", "np.arange(n[0]) // 2", {}),
    ("np reductions", "basic", "np.sum(x) + np.mean(y) * 2 + np.prod(x) - np.min(x) + np.max(y)", {}),
    ("np reductions along an axis", "basic", "np.sum(t, axis=1) - np.prod(t, axis=1) + np.min(t, axis=1) * np.max(t, axis=1) + np.mean(t, axis=1)", {}),
    ("np sum adds in pairs like ops sum", "long", "ops.array([np.sum(w) - ops.sum(w), np.mean(w) - ops.mean(w)])", {}),
    ("ops argmin is a python whole number", "basic", "(ops.argmin(x) + 1) ** -1", {}),
    ("np cumsum", "basic", "np.cumsum(x) + np.cumsum(n)", {}),
    ("np roll", "long", "sum(distance[route, np.roll(route, -1)]) + np.roll(route, 7)[0]", {}),
    ("np element by element", "basic", "np.sqrt(y[1]) + np.abs(x) + np.floor(x) + np.ceil(x) + np.round(x) + np.sign(x)", {}),
    ("np round half even", "basic", "np.round(ops.array([0.5, 1.5, 2.5, -0.5, -1.5]))", {}),
    ("np of whole numbers", "basic", "np.abs(n - 2) * 2 + np.sign(n - 1) + np.floor(n) // 2", {}),
    ("np minimum maximum clip where", "basic", "np.minimum(x, y) + np.maximum(x, 1) + np.clip(x, -1, 2) + np.where(x > 1, x, y)", {}),
    ("np exp log sin cos tan", "basic", "np.exp(x) + np.log(y[0]) + np.sin(x) + np.cos(x) + np.tan(x)", {"approx": True}),
    ("np dot", "basic", "np.dot(x, y) + np.dot(t, x)[1]", {"approx": True}),
    ("np zeros with a negative length", "basic", "np.zeros(k - 4)", {"error": True}),
    ("np zeros of a decimal number", "basic", "np.zeros(s)", {"error": True}),
    ("np ones of a truth value", "basic", "np.ones(s > 1)", {"error": True}),
    ("np and ops in one function", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    c = np.zeros(len(a))\n"
        "    for i in range(len(a)):\n"
        "        c[i] = np.abs(a[i]) + ops.sqrt(4)\n"
        "    return np.sum(c) + ops.sum(a) + np.max(np.cumsum(a)) + a[ops.argmin(a)]\n")}),
]

REJECTS += [
    # NumPy has these names, and they mean something else than in ops
    ("np array keeps whole numbers", "expression", "np.array([1, 2])", 1),
    ("np sort is not stable", "expression", "np.sort(x)", 1),
    ("np argsort is not stable", "expression", "np.argsort(x)", 1),
    ("np argmin gives a numpy whole number", "expression", "np.argmin(x)", 1),
    ("np argmax gives a numpy whole number", "expression", "np.argmax(x)", 1),
    ("np arange of a decimal number", "expression", "np.arange(s)", 1),
    ("np roll by a decimal number", "expression", "np.roll(x, 1.5)", 1),
    ("np roll by a truth value", "expression", "np.roll(x, s > 1)", 1),
    # shapes and arguments that NumPy takes and the app does not
    ("np zeros of a list", "expression", "np.zeros(n)", 1),
    ("np cumsum of a table", "expression", "np.cumsum(t)", 1),
    ("np roll of a table", "expression", "np.roll(t, 1)", 1),
    ("np dot of a number and a list", "expression", "np.dot(s, x)", 1),
    ("np where with one argument", "expression", "np.where(x > 1)", 1),
    ("np round to decimals", "expression", "np.round(x, 1)", 1),
    ("np sum with a positional axis", "expression", "np.sum(t, 0)", 1),
    ("np linspace", "expression", "np.linspace(0, 1, 5)", 1),
    ("np nan", "expression", "np.nan", 1),
    ("np float64", "expression", "np.float64(1)", 1),
    ("np random", "expression", "np.random", 1),
    ("np lib", "expression", "np.lib", 1),
    ("np dict", "expression", "np.__dict__", 1),
    ("np constructor", "expression", "np.constructor", 1),
    ("np proto", "expression", "np.__proto__", 1),
    ("np attribute chain", "expression", "np.linalg.norm(x)", 1),
    ("np function attribute", "expression", "np.sum.__globals__", 1),
    ("np inside ops", "expression", "ops.np.sum(x)", 1),
    ("numpy by its full name", "expression", "numpy.sum(x)", 1),
    # np itself
    ("np used as a value", "expression", "np", 1),
    ("np called", "expression", "np(x)", 1),
    ("np indexed", "expression", "np[0]", 1),
    ("np function without a call", "expression", "np.sum", 1),
    ("np constant called", "expression", "np.pi()", 1),
    ("import numpy as np", "functions", "import numpy as np\n", 1),
    ("np constant assigned", "functions", "def f(a):\n    np.pi = 3\n    return a\n", 2),
    ("np assigned", "functions", "def f(a):\n    np = a\n    return a\n", 2),
    ("np as a parameter", "functions", "def f(np):\n    return np\n", 1),
    ("np as a loop name", "functions", "def f(a):\n    for np in a:\n        pass\n    return a\n", 2),
    ("np as a comprehension name", "expression", "sum(np for np in x)", 1),
]

# ---- details: the named results of a solution (section 10 of spec/language.md) ----
# Studio calls details with the variables its parameters name. The expression is that call, and the
# option details=True makes the tests ask for it as Studio does. Python gives a dictionary.
CASES += [
    ("details gives named numbers and lists", "basic", "details(x, s)", {"details": True, "functions": (
        "def details(x, s):\n"
        "    return {\"Total\": sum(x), \"Scaled\": x * s, \"Count\": len(x), \"Mean (%)\": ops.mean(x) * 100}\n")}),
    ("details over several lines, with single quotes and a comment", "basic", "details(x, n)", {"details": True, "functions": (
        "def double(a):\n"
        "    return a * 2\n"
        "\n"
        "def details(x, n):\n"
        "    return {\n"
        "        'Doubled': double(x),  # a list\n"
        "        \"Positions\": ops.argsort(x),\n"
        "        'Whole sum': sum(n),\n"
        "    }\n")}),
    ("details with a loop and two returns", "basic", "details(x, k)", {"details": True, "functions": (
        "def details(x, k):\n"
        "    best = x[0]\n"
        "    for v in x:\n"
        "        if v > best:\n"
        "            best = v\n"
        "    if k > 2:\n"
        "        return {\"Largest\": best, \"Shifted\": x + k}\n"
        "    return {\"Largest\": -best, \"Shifted\": x - k}\n")}),
    ("details of a table and groups, reduced", "basic", "details(t, g)", {"details": True, "functions": (
        "def details(t, g):\n"
        "    return {\"Row sums\": ops.sum(t, axis=1), \"Size of group 0\": len(g[0]), \"First row\": t[0]}\n")}),
    ("details with a position out of range", "basic", "details(x, k)", {"details": True, "error": True, "functions": (
        "def details(x, k):\n"
        "    return {\"Far\": x[k + 5]}\n")}),
    # a pair (t, y): two lists of one length, drawn with the first across (owner decision 69)
    ("pair as a result", "basic", "details(x, y)", {"details": True, "functions": (
        "def details(x, y):\n"
        "    return {\"a\": (x, y)}\n")}),
    ("pairs beside a number and a list, over several lines", "basic", "details(x, n, s)", {"details": True, "functions": (
        "def details(x, n, s):\n"
        "    times = ops.arange(len(x)) * 0.5\n"
        "    return {\n"
        "        \"Total\": sum(x),\n"
        "        \"Response against time (s)\": (times, x * s),\n"
        "        'Whole numbers': (n, n * 2),\n"
        "        \"Scaled\": x * s,\n"
        "        \"Computed in the pair\": (ops.cumsum(x) / 2, ops.sort(x)),\n"
        "    }\n")}),
    ("pair in two returns", "basic", "details(x, k)", {"details": True, "functions": (
        "def details(x, k):\n"
        "    if k > 2:\n"
        "        return {\"Shifted\": (x, x + k)}\n"
        "    return {\"Shifted\": (x, x - k)}\n")}),
    ("pair of a slice and a row", "basic", "details(x, t)", {"details": True, "functions": (
        "def details(x, t):\n"
        "    return {\"Row against x\": (x[0:4], t[1])}\n")}),
    # the lengths are known only when the code runs (x[0:k]), so they are checked then, as np.stack checks them in Python
    ("pair of lists of different lengths", "basic", "details(x, k)", {"details": True, "error": True, "functions": (
        "def details(x, k):\n"
        "    return {\"a\": (x[0:k], x)}\n")}),
]

REJECTS += [
    # a dictionary only as the return of details, written out
    ("dictionary returned by another function", "functions", "def f(a):\n    return {\"a\": a}\n", 2),
    ("dictionary kept in a name", "functions", "def details(x):\n    d = {\"a\": x}\n    return d\n", 2),
    ("details returns no dictionary", "functions", "def details(x):\n    return x\n", 2),
    ("details returns a dictionary on one path only", "functions", "def details(x):\n    if x[0] > 0:\n        return {\"a\": x}\n    return x\n", 4),
    ("dictionary indexed", "functions", "def details(x):\n    return {\"a\": x}[\"a\"]\n", 2),
    ("dictionary method", "functions", "def details(x):\n    return {\"a\": x}.get(\"a\")\n", 2),
    ("dictionary added to", "functions", "def details(x):\n    return {\"a\": x} + 1\n", 2),
    ("dictionary of dictionaries", "functions", "def details(x):\n    return {\"a\": {\"b\": x}}\n", 2),
    ("dictionary comprehension", "functions", "def details(x):\n    return {\"a\": v for v in x}\n", 2),
    ("set in details", "functions", "def details(x):\n    return {x}\n", 2),
    ("empty dictionary", "functions", "def details(x):\n    return {}\n", 2),
    # the names: text in quotes, plain, once each
    ("name of a result is a number", "functions", "def details(x):\n    return {1: x}\n", 2),
    ("name of a result is a name", "functions", "def details(x, k):\n    return {k: x}\n", 2),
    ("name of a result is an expression", "functions", "def details(x):\n    return {\"a\" + \"b\": x}\n", 2),
    ("name of a result twice", "functions", "def details(x):\n    return {\"a\": 1, \"a\": x}\n", 2),
    ("empty name of a result", "functions", "def details(x):\n    return {\" \": x}\n", 2),
    ("backslash in a name", "functions", "def details(x):\n    return {\"a\\n\": x}\n", 2),
    ("prefix before a quote", "functions", "def details(x):\n    return {f\"a\": x}\n", 2),
    ("triple quotes", "functions", "def details(x):\n    return {\"\"\"a\"\"\": x}\n", 2),
    ("two texts side by side", "functions", "def details(x):\n    return {\"a\" \"b\": x}\n", 2),
    ("text not closed", "functions", "def details(x):\n    return {\"a: x}\n", 2),
    ("letter outside ASCII in a name", "functions", "def details(x):\n    return {\"\u00e9t\u00e9\": x}\n", 2),
    ("text elsewhere in a function", "functions", "def f(a):\n    b = \"x\"\n    return a\n", 2),
    ("text as an argument", "functions", "def f(a):\n    return len(\"abc\")\n", 2),
    # the values: a number or a list of numbers
    ("text as a result", "functions", "def details(x):\n    return {\"a\": \"b\"}\n", 2),
    ("table as a result", "functions", "def details(t):\n    return {\"a\": t}\n", 2),
    ("groups as a result", "functions", "def details(g):\n    return {\"a\": g}\n", 2),
    ("range as a result", "functions", "def details(x):\n    return {\"a\": range(3)}\n", 2),
    ("truth list as a result", "functions", "def details(x):\n    return {\"a\": x > 1}\n", 2),
    ("truth value as a result", "functions", "def details(s):\n    return {\"a\": s > 1}\n", 2),
    # a pair (t, y) only as the whole value of a result of details, of two lists
    ("pair returned by another function", "functions", "def f(a):\n    return (a, a)\n", 2),
    ("pair kept in a name", "functions", "def details(x, y):\n    p = (x, y)\n    return {\"a\": p}\n", 2),
    ("pair in the objective", "expression", "(x, y)", 1),
    ("pair as an argument", "functions", "def f(p):\n    return 1\n\ndef details(x, y):\n    return {\"a\": f((x, y))}\n", 5),
    ("pair in a list", "functions", "def details(x, y):\n    return {\"a\": [(x, y)]}\n", 2),
    ("pair of three", "functions", "def details(x, y):\n    return {\"a\": (x, y, x)}\n", 2),
    ("pair of one", "functions", "def details(x):\n    return {\"a\": (x,)}\n", 2),
    ("pair in a pair", "functions", "def details(x, y):\n    return {\"a\": ((x, y), y)}\n", 2),
    ("pair in parentheses", "functions", "def details(x, y):\n    return {\"a\": ((x, y))}\n", 2),
    ("pair added to", "functions", "def details(x, y):\n    return {\"a\": (x, y) * 2}\n", 2),
    ("pair indexed", "functions", "def details(x, y):\n    return {\"a\": (x, y)[0]}\n", 2),
    ("pair in a conditional", "functions", "def details(x, y, k):\n    return {\"a\": (x, y) if k > 2 else (y, x)}\n", 2),
    ("pair as the second choice of a conditional", "functions", "def details(x, y, k):\n    return {\"a\": x if k > 2 else (y, x)}\n", 2),
    ("pair of numbers", "functions", "def details(s, k):\n    return {\"a\": (s, k)}\n", 2),
    ("pair of a number and a list", "functions", "def details(x, s):\n    return {\"a\": (x, s)}\n", 2),
    ("pair with a table", "functions", "def details(x, t):\n    return {\"a\": (x, t)}\n", 2),
    ("pair with truth values", "functions", "def details(x):\n    return {\"a\": (x, x > 1)}\n", 2),
    ("pair with a range", "functions", "def details(x):\n    return {\"a\": (range(4), x)}\n", 2),
    ("pair with groups", "functions", "def details(x, g):\n    return {\"a\": (x, g)}\n", 2),
    ("pair without parentheses", "functions", "def details(x, y):\n    return {\"a\": x, y}\n", 2),
    ("pair returned whole", "functions", "def details(x, y):\n    return (x, y)\n", 2),
    ("pair and a list at two returns", "functions", "def details(x, y, k):\n    if k > 2:\n        return {\"a\": (x, y)}\n    return {\"a\": y}\n", 4),
    ("returns with other names", "functions", "def details(x):\n    if x[0] > 0:\n        return {\"a\": 1}\n    return {\"b\": 1}\n", 4),
    ("returns with other kinds", "functions", "def details(x, s):\n    if s > 0:\n        return {\"a\": x}\n    return {\"a\": s}\n", 4),
    # details is called by Studio only, with variables
    ("details called by a function", "functions", "def details(x):\n    return {\"a\": x}\n\ndef f(x):\n    return details(x)\n", 5),
    ("parameter of details that is no variable", "functions", "def details(x, size):\n    return {\"a\": x}\n", 1),
]

# ---- the snippets of "Insert Snippet" (web/src/snippets.ts) ----
# Their texts are read from the app's own file, so that the code tested is the code inserted.
# Each runs its call in this environment.
ENVS["snippets"] = {
    "route": I([3, 0, 4, 1, 2]),
    "distance": F([[0.0, 2.5, 9.1, 4.2, 7.7], [2.5, 0.0, 3.3, 8.8, 1.9], [9.1, 3.3, 0.0, 6.4, 5.2],
                   [4.2, 8.8, 6.4, 0.0, 2.1], [7.7, 1.9, 5.2, 2.1, 0.0]]),
    "px": F([0.0, 3.0, 6.5, 2.0, 4.5]),
    "py": F([1.0, 4.0, 0.5, 5.5, 2.25]),
    "groups": G([[2, 0], [], [3, 1]]),
    "demand": F([2.0, 3.5, 1.25, 4.0]),
    "capacity": F(10.0),
    "assign": I([0, 2, 1, 0, 2]),
    "cost": F([[4.0, 2.5, 7.0], [3.25, 6.0, 1.5], [5.5, 2.0, 3.0], [1.0, 8.0, 4.5], [6.0, 3.5, 2.25]]),
    "duration": F([3.0, 2.5, 4.0, 1.5, 2.0]),
    "due": F([4.0, 6.0, 9.0, 3.0, 12.0]),
    "weight": F([3.5, 7.25, 4.0, 2.75, 9.5]),
    "value": F([10.0, 13.5, 7.25, 4.0, 11.0]),
    "take": I([1, 0, 1, 1, 0]),
    "colors": I([0, 1, 0, 2, 1]),
    "edges": I([[0, 1], [1, 2], [2, 3], [3, 4], [0, 4], [0, 2]]),
    "x": F([1.5, -2.0, 3.25, 0.5, -0.75]),
    "p": F([0.8, 2.1]),
    "c": F([1.0, -0.5, 0.25]),
    "xd": F([0.0, 0.5, 1.0, 1.5, 2.0, 2.5]),
    "yd": F([1.1, 1.9, 3.2, 3.9, 5.1, 6.0]),
    "is_open": I([1, 0, 1]),
    "fixed": F([5.0, 3.0, 4.5]),
    "share": F([0.2, 0.3, 0.1, 0.25, 0.15]),
    "mu": F([0.05, 0.08, 0.03, 0.06, 0.04]),
    "cov": F([[0.04, 0.006, 0.002, 0.01, 0.003], [0.006, 0.09, 0.004, 0.02, 0.005], [0.002, 0.004, 0.01, 0.001, 0.002],
              [0.01, 0.02, 0.001, 0.06, 0.004], [0.003, 0.005, 0.002, 0.004, 0.03]]),
}


def _snippets():
    import json
    import subprocess
    from pathlib import Path

    here = Path(__file__).resolve().parent
    script = "import('./web/src/snippets.ts').then((m) => process.stdout.write(JSON.stringify(m.SNIPPETS)))"
    out = subprocess.run(["node", "--input-type=module", "-e", script], cwd=here.parent.parent, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


CASES += [(f"snippet {s['id']}", "snippets", s["call"], {"functions": s["code"]}) for s in _snippets()]

# ---- tensors: data of three or more axes (section 4 of spec/language.md) ----
# c3 and c4 are data in the basic environment, so that the rejects see them. big has values of
# very different sizes, so that NumPy's sum in pairs shows if the app added in another order.
ENVS["basic"]["c3"] = F([[[k * 1.25 + j * 10.5 - i * 100.75 for k in range(4)] for j in range(3)] for i in range(2)])
ENVS["basic"]["c4"] = F([[[[0.5 * l - 3.25 * k + 7.0 * j + 20.0 * i for l in range(2)] for k in range(3)] for j in range(2)] for i in range(2)])
ENVS["tensor"] = {
    "big": F([[[((i * 37 + j * 11 + k * 7) % 19 - 9) * 10.0 ** ((i + j + k) % 7 - 3) + 0.1 * k for k in range(10)]
               for j in range(8)] for i in range(4)]),
    "x": F([1.5, -2.0, 3.25, 0.5, -0.75, 2.0, 1.0, -1.5, 0.25, 4.0]),
    "pick": I([3, 7, 9]),
}

CASES += [
    # one value: a position for each axis, negative ones counted from the end
    ("tensor element", "basic", "c3[1, 2, 3]", {}),
    ("tensor element from the end", "basic", "c3[-1, -2, -3]", {}),
    ("tensor element at computed positions", "basic", "c3[k - 2, n[0] - 1, k]", {}),
    ("tensor of four axes element", "basic", "c4[1, 0, 2, 1]", {}),
    ("tensor element of a variable's position", "tensor", "big[pick[0], pick[1], pick[2]]", {}),
    # fewer positions: a table or a list, as NumPy gives them
    ("tensor table part", "basic", "c3[1]", {}),
    ("tensor list part", "basic", "c3[0, 2]", {}),
    ("tensor of four axes table part", "basic", "c4[1, 0]", {}),
    ("tensor of four axes list part", "basic", "c4[0, 1, 2]", {}),
    ("tensor table part with a table", "basic", "c3[1] + t", {}),
    ("tensor list part times a list", "basic", "sum(c3[0, 1] * x)", {}),
    ("tensor table part summed down its columns", "basic", "ops.sum(c3[1], axis=0)", {}),
    ("tensor table part row", "basic", "c3[1][2]", {}),
    ("tensor list part in a comprehension", "basic", "sum(v * 2 for v in c3[1, 1])", {}),
    # sizes
    ("len of a tensor", "basic", "len(c3)", {}),
    ("len of a tensor part", "basic", "len(c4[0, 1]) + len(c4[0, 0, 2])", {}),
    ("shape of a tensor", "basic", "c3.shape[0] + c3.shape[1] * 10 + c3.shape[2] * 100 + c3.shape[-1] * 1000", {}),
    ("shape of a list and a table of data", "long", "distance.shape[1] * 100 + w.shape[0] + distance.shape[-2]", {}),
    ("shape is a plain whole number", "basic", "(c3.shape[0] - 3) ** -1", {}),
    ("shape as a range", "basic", "sum(c3[0, j, j] for j in range(c3.shape[1]))", {}),
    # the reductions of ops over all values
    ("ops.sum of a tensor", "basic", "ops.sum(c3)", {}),
    ("ops.mean of a tensor", "basic", "ops.mean(c4)", {}),
    ("ops.prod of a tensor", "basic", "ops.prod(c4[0, 1]) + ops.prod(c3)", {}),
    ("ops.min and ops.max of a tensor", "basic", "ops.min(c3) * 1000 + ops.max(c4)", {}),
    ("np.sum of a tensor", "basic", "np.sum(c3) + np.max(c4)", {}),
    ("ops.sum of a large tensor adds in pairs", "tensor", "ops.sum(big)", {}),
    ("ops.mean of a large tensor adds in pairs", "tensor", "ops.mean(big)", {}),
    ("ops.sum of a part of a large tensor", "tensor", "ops.sum(big[2]) + ops.sum(big[1, 3] * x)", {}),
    # in functions, which read data by its name
    ("tensor in a function", "basic", "f(1)", {"functions": "def f(i):\n    return c3[i, i, i] + len(c3)\n"}),
    ("tensor in loops", "basic", "total()", {"functions": (
        "def total():\n"
        "    s = 0.0\n"
        "    for i in range(len(c3)):\n"
        "        for j in range(c3.shape[1]):\n"
        "            s += c3[i, j, j]\n"
        "    return s\n"
    )}),
    ("tensor part copied and changed", "basic", "copy_part()", {"functions": (
        "def copy_part():\n"
        "    m = c3[0] * 1\n"
        "    m[0, 0] = 5\n"
        "    return ops.sum(m) + c3[0, 0, 0]\n"
    )}),
    ("tensor part passed to a function", "basic", "h(c3[1], 2)", {"functions": "def h(m, i):\n    return m[i, i] + len(m)\n"}),
    # positions out of range are errors on both sides
    ("tensor first position out of range", "basic", "c3[2, 0, 0]", {"error": True}),
    ("tensor middle position out of range", "basic", "c3[0, 3]", {"error": True}),
    ("tensor last position out of range from the end", "basic", "c3[0, 0, -5]", {"error": True}),
]

_CALL_F = '\n\ndef details(x):\n    return {"a": f()}\n'

REJECTS += [
    # a tensor is only read through its positions, len, .shape and five reductions of ops
    ("tensor by itself", "expression", "c3", 1),
    ("tensor in arithmetic", "expression", "(1 +\nc3 * 2)", 2),
    ("tensor in a comparison", "expression", "c3 > 1", 1),
    ("tensor mixed with a table", "expression", "c3 + t", 1),
    ("built-in sum of a tensor", "expression", "sum(c3)", 1),
    ("abs of a tensor", "expression", "abs(c3)", 1),
    ("min of a tensor", "expression", "min(c3)", 1),
    ("tensor in ops element by element", "expression", "ops.sqrt(c3)", 1),
    ("tensor in ops.dot", "expression", "ops.dot(c3, x)", 1),
    ("tensor in ops.where", "expression", "ops.where(x > 1, c3, 0)", 1),
    ("tensor with axis", "expression", "ops.sum(c3, axis=0)", 1),
    ("tensor as the second argument of a reduction", "expression", "ops.minimum(x, c3)", 1),
    ("tensor in a conditional expression", "expression", "c3 if s > 1 else c3", 1),
    # in functions: details calls f, so that f is translated (a function nobody calls is only checked by name)
    ("tensor in a loop", "functions", "def f():\n    s = 0\n    for m in c3:\n        s += 1\n    return s" + _CALL_F, 3),
    ("tensor kept in a name", "functions", "def f():\n    a = c3\n    return a[0, 0, 0]" + _CALL_F, 2),
    ("tensor as an argument", "functions", "def first(a):\n    return a[0, 0, 0]\n\ndef f():\n    return first(c3)" + _CALL_F, 5),
    ("tensor returned", "functions", "def f():\n    return c3" + _CALL_F, 2),
    ("tensor part of three axes", "expression", "c4[0]", 1),
    # positions: one single whole number for each axis at most
    ("too many positions on a tensor", "expression", "c3[0, 0, 0, 0]", 1),
    ("slice of a tensor", "expression", "c3[0:1]", 1),
    ("slice in a position of a tensor", "expression", "c3[0, 1:2, 0]", 1),
    ("list of positions on a tensor", "expression", "c3[n, 0, 0]", 1),
    ("range of positions on a tensor", "expression", "c3[0, range(2), 0]", 1),
    ("decimal position of a tensor", "expression", "c3[0, 0, s]", 1),
    ("written decimal position of a tensor", "expression", "c3[0, 1.0, 0]", 1),
    ("truth value position of a tensor", "expression", "c3[True, 0, 0]", 1),
    ("three positions on a table", "expression", "t[0, 0, 0]", 1),
    ("three positions on a list", "expression", "x[0, 0, 0]", 1),
    ("nine positions", "expression", "c4[0, 0, 0, 0, 0, 0, 0, 0, 0]", 1),
    # data is never changed
    ("assignment into a tensor", "functions", "def f():\n    c3[0, 0, 0] = 1\n    return 0\n", 2),
    ("assignment into a part of a tensor", "functions", "def f():\n    m = c3[0]\n    m[0, 0] = 1\n    return 0" + _CALL_F, 3),
    ("short assignment into a tensor", "functions", "def f():\n    c3[0, 0, 0] += 1\n    return 0\n", 2),
    # .shape: on the name of data, with one position written out
    ("shape by itself", "expression", "c3.shape", 1),
    ("shape called", "expression", "c3.shape()", 1),
    ("shape attribute chain", "expression", "c3.shape.x", 1),
    ("shape position then attribute", "expression", "c3.shape[0].real", 1),
    ("shape sliced", "expression", "c3.shape[0:2]", 1),
    ("shape at a computed position", "expression", "c3.shape[k]", 1),
    ("shape at a decimal position", "expression", "c3.shape[1.0]", 1),
    ("shape out of range", "expression", "c3.shape[3]", 1),
    ("shape out of range from the end", "expression", "c3.shape[-4]", 1),
    ("shape of a variable", "expression", "x.shape[0]", 1),
    ("shape of an argument", "functions", "def f(a):\n    return a.shape[0]\n", 2),
    ("shape assigned", "functions", "def f():\n    c3.shape[0] = 1\n    return 0\n", 2),
    ("size of a tensor", "expression", "c3.size", 1),
    ("transpose of a tensor", "expression", "c3.T", 1),
    ("class of a tensor", "expression", "c3.__class__", 1),
    ("shape of ops", "expression", "ops.shape[0]", 1),
]

# ---- variables of three or more axes (ypea's Real, Integer and Binary of any shape) ----
# A variable with 3 or more axes is read exactly as a tensor of data, through the same forms. x3 and
# n3 are variables (not in the DATA set of the tests), so the rejects see them as variables.
ENVS["basic"]["x3"] = F([[[0.5 * k - 1.25 * j + 3.75 * i + 0.1 for k in range(4)] for j in range(3)] for i in range(2)])
ENVS["basic"]["n3"] = I([[[(i + 2 * j + k) % 3 for k in range(2)] for j in range(3)] for i in range(2)])

CASES += [
    ("variable tensor element", "basic", "x3[1, 2, 3]", {}),
    ("variable tensor element from the end", "basic", "x3[-1, 0, -2]", {}),
    ("integer variable tensor element", "basic", "n3[1, 2, 1]", {}),
    ("integer variable tensor elements as positions of data", "basic", "c3[n3[0, 0, 1], n3[1, 1, 0], n3[0, 2, 1]]", {}),
    ("variable tensor table part", "basic", "x3[1]", {}),
    ("variable tensor list part", "basic", "x3[0, 2]", {}),
    ("integer variable tensor table part", "basic", "n3[1]", {}),
    ("variable tensor parts in arithmetic", "basic", "ops.sum(x3[0] * t) + ops.sum(c3[1] * x3[1])", {}),
    ("integer variable tensor parts in arithmetic", "basic", "n3[1] * 2 + n3[0]", {}),
    ("integer variable tensor list part in a comprehension", "basic", "sum(v * v for v in n3[1, 2])", {}),
    ("variable tensor weighted by every position", "basic", "sum(ops.sum(x3[i] * c3[i]) for i in range(len(x3)))", {}),
    ("len of a variable tensor", "basic", "len(x3) + len(n3[0]) * 10 + len(n3[0, 1]) * 100", {}),
    ("ops.sum of a variable tensor", "basic", "ops.sum(x3)", {}),
    ("ops.mean of a variable tensor", "basic", "ops.mean(x3)", {}),
    ("ops.prod of a variable tensor", "basic", "ops.prod(x3[0, 1]) + ops.prod(x3)", {}),
    ("ops.min and ops.max of a variable tensor", "basic", "ops.min(x3) * 1000 + ops.max(x3)", {}),
    ("ops.sum of an integer variable tensor", "basic", "ops.sum(n3)", {}),
    ("ops.mean of an integer variable tensor", "basic", "ops.mean(n3)", {}),
    ("ops.prod of an integer variable tensor", "basic", "ops.prod(n3[0, 1]) * 10 + ops.prod(n3)", {}),
    ("ops.min and ops.max of an integer variable tensor", "basic", "ops.min(n3) * 100 + ops.max(n3)", {}),
    ("np.sum of a variable tensor", "basic", "np.sum(x3) + np.max(n3)", {}),
    ("variable tensor part passed to a function", "basic", "weigh(x3[1], 2)", {"functions": (
        "def weigh(m, i):\n"
        "    s = 0.0\n"
        "    for j in range(len(m)):\n"
        "        s += m[j, i] * (j + 1)\n"
        "    return s\n"
    )}),
    ("variable tensor element out of range", "basic", "x3[2, 0, 0]", {"error": True}),
    ("integer variable tensor element out of range from the end", "basic", "n3[0, -4, 0]", {"error": True}),
]

REJECTS += [
    # the same forms as a tensor of data, and nothing more
    ("variable tensor by itself", "expression", "x3", 1),
    ("variable tensor in arithmetic", "expression", "x3 * 2", 1),
    ("variable tensor mixed with a tensor of data", "expression", "x3 + c3", 1),
    ("built-in sum of a variable tensor", "expression", "sum(n3)", 1),
    ("abs of a variable tensor", "expression", "abs(x3)", 1),
    ("variable tensor in ops element by element", "expression", "ops.abs(x3)", 1),
    ("variable tensor with axis", "expression", "ops.sum(n3, axis=0)", 1),
    ("variable tensor in a comparison", "expression", "n3 == 1", 1),
    ("shape of a variable tensor", "expression", "x3.shape[0]", 1),
    ("slice of a variable tensor", "expression", "x3[0, 0:2, 0]", 1),
    ("list of positions on a variable tensor", "expression", "x3[n, 0, 0]", 1),
    ("too many positions on a variable tensor", "expression", "x3[0, 0, 0, 0]", 1),
    # a function sees a variable only as an argument, and a whole tensor is never an argument: pass a part
    ("variable tensor as an argument", "expression", "f(x3)", 1, {"functions": "def f(a):\n    return a[0, 0, 0]\n"}),
    # a part shares the solver's own values, so it is never changed
    ("assignment into a part of a variable tensor", "functions", "def f(m):\n    m[0, 0] = 1\n    return 0\n", 2, {"expression": "f(x3[0])"}),
    ("short assignment into a part of a variable tensor", "functions", "def f(v):\n    v[0] += 1\n    return 0\n", 2, {"expression": "f(n3[0, 1])"}),
]

# Loops that the translator makes faster (decision 71): a range may prove a position in range, and then its check is
# left out. Each case here is one way that proof could be wrong, so Python's IndexError must stay where Python raises it.
CASES += [
    ("loop name changed before a position", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for i in range(4):\n"
        "        i = i + 1\n"
        "        total = total + a[i]\n"
        "    return total\n")}),
    ("loop name changed after a position", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for i in range(len(a)):\n"
        "        total = total + a[i]\n"
        "        i = 10\n"
        "    return total\n")}),
    ("list changed after a position in its own range", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    b = a\n"
        "    for i in range(len(b)):\n"
        "        total = total + b[i]\n"
        "        b = b[0:2]\n"
        "    return total\n")}),
    ("list changed before a position in its own range", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    b = a\n"
        "    for i in range(len(b)):\n"
        "        b = b[1:4]\n"
        "        total = total + b[i]\n"
        "    return total\n")}),
    ("list changed in a branch of its own range", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    b = a\n"
        "    for i in range(len(b)):\n"
        "        total = total + b[i]\n"
        "        if i == 1:\n"
        "            b = b[0:2]\n"
        "    return total\n")}),
    ("loop name moved on by a while loop", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for i in range(len(a)):\n"
        "        while i < 6:\n"
        "            total = total + a[i]\n"
        "            i = i + 2\n"
        "    return total\n")}),
    ("loop name moved on by a while loop that stays in range", "basic", "f(x)", {"functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for i in range(len(a)):\n"
        "        while i < 3:\n"
        "            total = total + a[i]\n"
        "            i = i + 2\n"
        "    return total\n")}),
    ("loop name taken over by an inner loop", "basic", "f(x)", {"error": True, "functions": (
        "def f(a):\n"
        "    total = 0\n"
        "    for i in range(2):\n"
        "        for i in range(len(a) + 1):\n"
        "            pass\n"
        "        total = total + a[i]\n"
        "    return total\n")}),
    ("loop over the length of a name that a comprehension takes over", "long", "f(w, distance)", {"error": True, "functions": (
        "def f(a, b):\n"
        "    total = 0\n"
        "    for i in range(len(a)):\n"
        "        total = total + sum(a[i] for a in b)\n"
        "    return total\n")}),
    ("range from a negative start", "long", "sum(w[i] for i in range(-1, 3)) + sum(w[i] for i in range(-2, 20))", {}),
    ("range up to the size of data", "long", "sum(w[i] for i in range(20)) + sum(w[i] for i in range(len(w))) + sum(distance[i, i] for i in range(5))", {}),
    ("range one past the size of data", "long", "sum(w[i] for i in range(21))", {"error": True}),
    ("range with a step one past the size of data", "long", "sum(w[i] for i in range(0, 21, 2))", {"error": True}),
    ("range down with a written step", "basic", "sum(x[i] * (i + 1) for i in range(3, -1, -1)) + sum(x[i] for i in range(3, -5, -2))", {}),
    ("range with a step of zero", "basic", "sum(x[i] for i in range(0, 4, 0))", {"error": True}),
    ("table column one past its size", "long", "sum(distance[0, j] for j in range(6))", {"error": True}),
    ("loops over every position of a tensor", "basic", "f()", {"functions": (
        "def f():\n"
        "    total = 0\n"
        "    for i in range(len(c3)):\n"
        "        for j in range(3):\n"
        "            for k in range(c3.shape[2]):\n"
        "                total = total + c3[i, j, k] * (i + 2 * j + 3 * k + 1)\n"
        "    return total\n")}),
    ("loop one past the first axis of a tensor", "basic", "f()", {"error": True, "functions": (
        "def f():\n"
        "    total = 0\n"
        "    for i in range(3):\n"
        "        total = total + c3[i, 0, 0]\n"
        "    return total\n")}),
    ("parts of a tensor used in place", "basic",
     "ops.sum(c3[1]) + ops.mean(c3[0, 2]) + sum(c3[1, 1]) + ops.prod(c3[0, 1]) + ops.min(c3[1]) + ops.sum(c3[1] * c3[0]) + ops.dot(c3[1, 0], c3[0, 2])", {}),
    ("parts of a tensor in a loop", "basic", "sum(ops.sum(c3[i]) - ops.mean(c3[i, 1]) for i in range(2))", {}),
    ("parts of a whole-number tensor", "basic", "ops.sum(n3[1]) + ops.prod(n3[0, 1] + 1) + sum(n3[1, 2])", {}),
    ("whole data reduced once", "long", "ops.sum(w) + ops.mean(w) * 2 + ops.prod(weight) - ops.sum(w) + ops.sum(distance) + ops.mean(distance)", {}),
    ("whole tensor data reduced once", "basic", "ops.sum(c3) + ops.mean(c3) + ops.prod(c3 [0, 0])", {}),
]
