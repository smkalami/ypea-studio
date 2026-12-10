"""Writes the parity cases next to this file. Run it with the project's Python:

    .venv/Scripts/python spec/parity/make_cases.py      (Windows)
    .venv/bin/python spec/parity/make_cases.py          (elsewhere)

The project's .venv holds the pinned ypea release (the version is YPEA_TESTED in
engine/run.ts), and that is what the
cases come from. To try a ypea working copy instead, set the YPEA_REPO environment variable
to its folder. Cases made that way are marked "(working copy)" and must not be committed.

- rng.json: the reference generator alone.
- numpy.json: how NumPy adds numbers, for engine/numpy.ts.
- variables.json: ypea's own decoders.
- encode.json: ypea's own encoders.
- operators.json: ypea's native operators (ypea.operators), called one at a time.
- neighborhoods.json: ypea's neighborhoods (ypea.neighborhoods), the moves of the local search
  methods: one variable at a time, and whole problems on codes.
- traces/*.json: seeded runs of the real ypea methods with ypea.StudioRng. The runs are
  listed in methods/*.json, one file per method, so a method's cases live with the method.
  Each run is a whole project. Its objective and constraints run as real Python, the way an
  exported script would run them. A run with constraints lists its scales, which the app
  would otherwise take from a random sample: one for every constraint, in the order of the
  project, and null for a constraint that is off.

With arguments, only the named files are written: the traces of a method file, for example
"make_cases.py de" for methods/de.json, or one of the files above, for example
"make_cases.py encode".
"""

import json
import os
import sys
import warnings
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from studio_rng import StudioRng, derive_seed  # noqa: E402


def write(name, data):
    (HERE / name).write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8", newline="\n")
    print("wrote", name)


def write_lines(name, data):
    """Like write, for cases that are long lists of numbers: every case is one line."""
    parts = [f" {json.dumps(key)}: [\n" + ",\n".join("  " + json.dumps(case) for case in cases) + "\n ]" for key, cases in data.items()]
    (HERE / name).write_text("{\n" + ",\n".join(parts) + "\n}\n", encoding="utf-8", newline="\n")
    print("wrote", name)


def rng_cases():
    rng = StudioRng(12345)
    p = [0.1, 0.2, 0.3, 0.4]
    # one stream, in this order, so the position after each kind of draw is tested too
    draws = [
        ["random", [], rng.random(5).tolist()],
        ["uniform", [-1, 1], rng.uniform(-1, 1, 3).tolist()],
        ["integers", [0, 7], rng.integers(7, size=5).tolist()],
        ["integers", [1, 3], rng.integers(1, 3, size=5).tolist()],
        ["standardNormal", [], rng.standard_normal(40).tolist()],
        ["standardCauchy", [], rng.standard_cauchy(40).tolist()],
        ["geometric", [0.3], rng.geometric(0.3, 40).tolist()],
        ["choice", [p], rng.choice(4, size=5, p=p).tolist()],
        ["permutation", [8], [rng.permutation(8).tolist()]],
        ["random", [], rng.random((2, 3)).ravel().tolist()],
    ]
    write("rng.json", {
        "seed": 12345,
        "draws": [{"method": m, "args": a, "values": v} for m, a, v in draws],
        "derivedSeeds": {"base": 1, "seeds": [derive_seed(1, i) for i in range(4)]},
    })


def load_ypea():
    """The pinned ypea installed in this Python, or the working copy named by YPEA_REPO."""
    if os.environ.get("YPEA_REPO"):
        sys.path.insert(0, str(Path(os.environ["YPEA_REPO"]) / "src"))
    import ypea
    return ypea


def plain(value):
    """A decoded value as JSON: nested lists, and for ordered groups a list of groups."""
    if isinstance(value, list):
        return [plain(g) for g in value]
    return np.asarray(value).tolist()


def numpy_cases():
    rng = StudioRng(77)
    cases = []
    for n in [1, 2, 7, 8, 9, 15, 16, 17, 64, 127, 128, 129, 130, 255, 256, 257, 300, 1000, 4097]:
        a = (rng.random(n) - 0.5) * 10.0 ** rng.integers(-4, 5, size=n)
        cases.append({"values": a.tolist(), "sum": float(np.sum(a)), "mean": float(np.mean(a))})
    write("numpy.json", {"numpy": np.__version__, "cases": cases})


def variable_cases():
    """Every variable type as a project file writes it, decoded by ypea's own decoders."""
    ypea = load_ypea()
    specs = [
        ({"type": "real", "shape": [], "lb": -1, "ub": 3}, lambda: ypea.Real("v", lb=-1, ub=3)),
        ({"type": "real", "shape": [3], "lb": [0, -5, 2], "ub": [1, 5, 2]}, lambda: ypea.Real("v", lb=[0, -5, 2], ub=[1, 5, 2])),
        ({"type": "real", "shape": [2, 3], "lb": -10, "ub": 10}, lambda: ypea.Real("v", shape=(2, 3), lb=-10, ub=10)),
        ({"type": "integer", "shape": [4], "lb": -2, "ub": 5}, lambda: ypea.Integer("v", shape=4, lb=-2, ub=5)),
        ({"type": "integer", "shape": [], "lb": 7, "ub": 7}, lambda: ypea.Integer("v", lb=7, ub=7)),
        ({"type": "binary", "shape": [6]}, lambda: ypea.Binary("v", shape=6)),
        ({"type": "permutation", "n": 7}, lambda: ypea.Permutation("v", 7)),
        ({"type": "selection", "n": 7, "k": 3}, lambda: ypea.Selection("v", 7, 3)),
        ({"type": "binary_selection", "n": 7, "k": 3}, lambda: ypea.BinarySelection("v", 7, 3)),
        ({"type": "partition", "n": 6, "k": 3}, lambda: ypea.Partition("v", 6, 3)),
        ({"type": "partition", "n": 4, "k": 1}, lambda: ypea.Partition("v", 4, 1)),
        ({"type": "binary_partition", "n": 6, "k": 3}, lambda: ypea.BinaryPartition("v", 6, 3)),
        ({"type": "fixed_sum", "shape": [5], "target": 10}, lambda: ypea.FixedSum("v", 5, 10)),
        ({"type": "fixed_sum", "shape": [3, 4], "target": 1}, lambda: ypea.FixedSum("v", (3, 4), 1)),
        ({"type": "fixed_row_sum", "shape": [3, 4], "target": [1, 2, 3]}, lambda: ypea.FixedSum("v", (3, 4), [1, 2, 3], axis=1)),
        ({"type": "fixed_column_sum", "shape": [3, 4], "target": 5}, lambda: ypea.FixedSum("v", (3, 4), 5, axis=0)),
        # any number of axes, as ypea's Real, Integer, Binary and FixedSum take them, with the codes in NumPy's order
        ({"type": "real", "shape": [2, 3, 4], "lb": [-k for k in range(24)], "ub": 10},
         lambda: ypea.Real("v", shape=(2, 3, 4), lb=-np.arange(24.0).reshape(2, 3, 4), ub=10)),
        ({"type": "integer", "shape": [3, 1, 2, 2], "lb": -1, "ub": 4}, lambda: ypea.Integer("v", shape=(3, 1, 2, 2), lb=-1, ub=4)),
        ({"type": "binary", "shape": [2, 2, 3]}, lambda: ypea.Binary("v", shape=(2, 2, 3))),
        ({"type": "fixed_sum", "shape": [2, 3, 4], "target": 6}, lambda: ypea.FixedSum("v", (2, 3, 4), 6)),
        # whole numbers beyond 32 bits, which ypea holds as int64, up to a span of 2^53 - 1
        ({"type": "integer", "shape": [4], "lb": [0, -5_000_000_000, 2_147_483_000, -2**52], "ub": [5_000_000_000, 4_000_000_000, 2_147_484_000, 2**52 - 2]},
         lambda: ypea.Integer("v", shape=4, lb=[0, -5_000_000_000, 2_147_483_000, -2**52], ub=[5_000_000_000, 4_000_000_000, 2_147_484_000, 2**52 - 2])),
    ]
    rng = StudioRng(2026)

    cases = []
    for spec, make in specs:
        var = make()
        d = var.code_size
        codes = np.vstack([
            rng.random((4, d)),
            np.round(rng.random((3, d)), 1),  # coarse codes, so sorting meets ties
            np.zeros((1, d)), np.ones((1, d)), np.full((1, d), 0.5),
        ])
        decoded = var.decode(codes)
        cases.append({
            "variable": {"name": "v", **spec},
            "codes": codes.tolist(),
            "decoded": [plain(decoded[i]) for i in range(len(codes))],
        })
    write("variables.json", {"cases": cases})


def to_ypea_variable(ypea, v):
    t, name = v["type"], v["name"]
    shape = tuple(v["shape"]) if v.get("shape") else None
    # a project file holds bounds of each element as one flat list in NumPy's order, as the exported script nests them
    bound = lambda b: np.reshape(b, shape) if isinstance(b, list) else b  # noqa: E731
    if t == "real":
        return ypea.Real(name, shape=shape, lb=bound(v["lb"]), ub=bound(v["ub"]))
    if t == "integer":
        return ypea.Integer(name, shape=shape, lb=bound(v["lb"]), ub=bound(v["ub"]))
    if t == "binary":
        return ypea.Binary(name, shape=shape)
    if t == "permutation":
        return ypea.Permutation(name, v["n"])
    if t in ("selection", "binary_selection", "partition", "binary_partition"):
        cls = {"selection": ypea.Selection, "binary_selection": ypea.BinarySelection,
               "partition": ypea.Partition, "binary_partition": ypea.BinaryPartition}[t]
        return cls(name, v["n"], v["k"])
    axis = {"fixed_sum": None, "fixed_row_sum": 1, "fixed_column_sum": 0}[t]
    return ypea.FixedSum(name, tuple(v["shape"]), v["target"], axis=axis)


def encode_cases():
    """Values of every type, encoded by ypea's own encoders."""
    ypea = load_ypea()
    specs = [
        {"type": "real", "shape": [], "lb": -1, "ub": 3},
        {"type": "real", "shape": [3], "lb": [0, -5, 2], "ub": [1, 5, 2]},
        {"type": "real", "shape": [2, 3], "lb": -10, "ub": 10},
        {"type": "integer", "shape": [4], "lb": -2, "ub": 5},
        {"type": "integer", "shape": [4], "lb": [0, 0, -4, 3], "ub": [0, 1, 40, 9]},
        {"type": "integer", "shape": [], "lb": 7, "ub": 7},
        {"type": "binary", "shape": [6]},
        {"type": "binary", "shape": []},
        {"type": "permutation", "n": 7},
        {"type": "permutation", "n": 1},
        {"type": "selection", "n": 7, "k": 3},
        {"type": "selection", "n": 5, "k": 1},
        {"type": "selection", "n": 4, "k": 4},
        {"type": "binary_selection", "n": 7, "k": 3},
        {"type": "binary_selection", "n": 5, "k": 1},
        {"type": "binary_selection", "n": 4, "k": 4},
        # ordered groups: k = 1, one item, and more groups than items, so some are empty
        {"type": "partition", "n": 6, "k": 3},
        {"type": "partition", "n": 4, "k": 1},
        {"type": "partition", "n": 1, "k": 1},
        {"type": "partition", "n": 2, "k": 4},
        {"type": "binary_partition", "n": 6, "k": 3},
        {"type": "binary_partition", "n": 4, "k": 1},
        {"type": "binary_partition", "n": 1, "k": 1},
        {"type": "binary_partition", "n": 2, "k": 4},
        # fixed sums come last, so that the cases above keep their values
        {"type": "fixed_sum", "shape": [5], "target": 10},
        {"type": "fixed_sum", "shape": [3, 4], "target": 1},
        {"type": "fixed_row_sum", "shape": [3, 4], "target": [1, 2, 3]},
        {"type": "fixed_column_sum", "shape": [3, 4], "target": 5},
        # any number of axes, after the others for the same reason
        {"type": "real", "shape": [2, 3, 2], "lb": [-k for k in range(12)], "ub": 4},
        {"type": "integer", "shape": [2, 1, 3], "lb": [0, -1, 2, 3, 0, 1], "ub": 6},
        {"type": "binary", "shape": [2, 2, 2, 1]},
        {"type": "fixed_sum", "shape": [2, 2, 3], "target": 3},
    ]
    rng = StudioRng(2027)
    cases = []
    for spec in specs:
        var = to_ypea_variable(ypea, {"name": "v", **spec})
        d = var.code_size
        # the values of random codes, of coarse codes (ties), and of both ends of every range
        values = var.decode(np.vstack([rng.random((5, d)), np.round(rng.random((3, d)), 1), np.zeros((1, d)), np.ones((1, d))]))
        cases.append({"variable": {"name": "v", **spec}, "values": plain(values), "encoded": var.encode(values).tolist()})
    write("encode.json", {"cases": cases})


def operator_cases():
    """ypea's native operators, each called alone on a fresh generator. "next" is the draw
    that follows the call, so the number of draws an operator uses is tested too."""
    ypea = load_ypea()
    from ypea import operators as ops

    src = StudioRng(31)
    seed = 1000

    # the crossovers of two orderings, at every pair of cut points
    orderings = []
    for m in (1, 2, 5, 7):
        for _ in range(2):
            p1, p2 = src.permutation(m), src.permutation(m)
            for name in ("order_crossover", "pmx", "cycle_crossover"):
                orderings.append({"name": name, "p1": p1.tolist(), "p2": p2.tolist(), "children": [
                    [i, j, getattr(ops, name)(p1, p2, i, j).tolist()] for i in range(m + 1) for j in range(i, m + 1)]})

    # the moves of one ordering, at every pair of distinct positions
    moves = []
    x = src.permutation(6)
    for name in ("swap", "inversion", "insertion", "scramble"):
        for i in range(6):
            for j in range(6):
                if i != j:
                    seed += 1
                    rng = StudioRng(seed)
                    moves.append({"name": name, "x": x.tolist(), "i": i, "j": j, "seed": seed,
                                  "result": getattr(ops, name)(x, i, j, rng).tolist(), "next": rng.random()})

    arrays = []
    for name in ("uniform_crossover", "one_point_crossover"):
        for shape in ((5, 6), (4, 2), (3, 1)):
            x1, x2 = src.integers(100, size=shape), src.integers(100, size=shape)
            seed += 1
            rng = StudioRng(seed)
            y1, y2 = getattr(ops, name)(x1, x2, rng)
            arrays.append({"name": name, "x1": x1.tolist(), "x2": x2.tolist(), "seed": seed,
                           "result": [y1.tolist(), y2.tolist()], "next": rng.random()})

    # the default operators of every type, with the edges of each: one element, equal bounds,
    # k = 1, k = n, and a step size that lands on a half (0.1 * 25)
    specs = [
        ({"type": "real", "shape": [], "lb": -1, "ub": 3}, {}),
        ({"type": "real", "shape": [3], "lb": [0, -5, 2], "ub": [1, 5, 2]}, {"alpha": 0.3, "rate": 0.5, "sigma": 0.4}),
        ({"type": "real", "shape": [2, 3], "lb": -10, "ub": 10}, {"rate": 0, "sigma": 0.2}),
        ({"type": "integer", "shape": [2, 2], "lb": -2, "ub": 5}, {}),
        ({"type": "integer", "shape": [5], "lb": -3, "ub": 22}, {"rate": 0.6, "sigma": 0.1}),
        ({"type": "integer", "shape": [4], "lb": [0, 0, -4, 3], "ub": [0, 1, 40, 9]}, {"rate": 1, "sigma": 0.3}),
        ({"type": "integer", "shape": [], "lb": 7, "ub": 7}, {}),
        ({"type": "binary", "shape": [6]}, {}),
        ({"type": "binary", "shape": []}, {"rate": 1}),
        ({"type": "permutation", "n": 7}, {}),
        ({"type": "permutation", "n": 2}, {}),
        ({"type": "permutation", "n": 1}, {}),
        ({"type": "selection", "n": 7, "k": 3}, {}),
        ({"type": "selection", "n": 5, "k": 1}, {}),
        ({"type": "selection", "n": 4, "k": 4}, {}),
        ({"type": "selection", "n": 1, "k": 1}, {}),
        ({"type": "binary_selection", "n": 7, "k": 3}, {}),
        ({"type": "binary_selection", "n": 5, "k": 1}, {}),
        ({"type": "binary_selection", "n": 4, "k": 4}, {}),
        ({"type": "partition", "n": 6, "k": 3}, {}),
        ({"type": "partition", "n": 5, "k": 1}, {}),
        ({"type": "partition", "n": 1, "k": 1}, {}),
        ({"type": "partition", "n": 1, "k": 2}, {}),
        ({"type": "partition", "n": 2, "k": 4}, {}),
        ({"type": "binary_partition", "n": 6, "k": 3}, {}),
        ({"type": "binary_partition", "n": 5, "k": 1}, {}),
        ({"type": "binary_partition", "n": 1, "k": 1}, {}),
        ({"type": "binary_partition", "n": 2, "k": 4}, {}),
    ]
    defaults = []
    for spec, params in specs:
        var = to_ypea_variable(ypea, {"name": "v", **spec})
        op = ops.default_operators(var, **params)
        x1, x2 = var.decode(src.random((8, var.code_size))), var.decode(src.random((8, var.code_size)))
        for method in ("crossover", "mutate"):
            seed += 1
            rng = StudioRng(seed)
            result = op.crossover(x1, x2, rng) if method == "crossover" else (op.mutate(x1, rng),)
            defaults.append({"variable": {"name": "v", **spec}, "params": params, "method": method, "seed": seed,
                             "x1": plain(x1), "x2": plain(x2), "result": [plain(y) for y in result], "next": rng.random()})
    write("operators.json", {"orderings": orderings, "moves": moves, "arrays": arrays, "defaults": defaults})


def neighborhood_cases():
    """ypea's neighborhoods: the moves of every variable type, one variable at a time, and the
    joined neighborhood of whole problems on codes. "next" is the draw that follows a call, so
    the number of draws is tested too. A count without a limit is the text "inf"."""
    ypea = load_ypea()
    from ypea.neighborhoods import ProblemNeighborhood, neighborhood

    src = StudioRng(41)
    seed = 5000

    def count(c):
        return int(c) if np.isfinite(c) else "inf"

    # every type, with the edges of each: one item, equal bounds, k = 1, k = n, groups of one
    # element. Each gets four values: of random codes, of coarse codes, and of both ends.
    specs = [
        ({"type": "permutation", "n": 6}, {}),
        ({"type": "permutation", "n": 6}, {"inversion_attribute": "positions"}),
        ({"type": "permutation", "n": 2}, {}),
        ({"type": "permutation", "n": 1}, {}),
        ({"type": "integer", "shape": [4], "lb": [0, 0, -4, 3], "ub": [0, 1, 4, 9]}, {}),
        ({"type": "integer", "shape": [2, 2], "lb": -2, "ub": 5}, {}),
        ({"type": "integer", "shape": [], "lb": 7, "ub": 7}, {}),
        ({"type": "binary", "shape": [5]}, {}),
        ({"type": "binary", "shape": []}, {}),
        ({"type": "real", "shape": [3], "lb": [0, -5, 2], "ub": [1, 5, 2]}, {}),
        ({"type": "real", "shape": [2, 2], "lb": -10, "ub": 10}, {"step": 0.3}),
        ({"type": "real", "shape": [], "lb": -1, "ub": 3}, {"step": 0.0125}),
        ({"type": "selection", "n": 7, "k": 3}, {}),
        ({"type": "selection", "n": 5, "k": 1}, {}),
        ({"type": "selection", "n": 4, "k": 4}, {}),
        ({"type": "selection", "n": 1, "k": 1}, {}),
        ({"type": "binary_selection", "n": 7, "k": 3}, {}),
        ({"type": "binary_selection", "n": 5, "k": 1}, {}),
        ({"type": "binary_selection", "n": 4, "k": 4}, {}),
        ({"type": "partition", "n": 6, "k": 3}, {}),
        ({"type": "partition", "n": 5, "k": 1}, {}),
        ({"type": "partition", "n": 1, "k": 1}, {}),
        ({"type": "partition", "n": 1, "k": 2}, {}),
        ({"type": "partition", "n": 2, "k": 4}, {}),
        ({"type": "binary_partition", "n": 6, "k": 3}, {}),
        ({"type": "binary_partition", "n": 5, "k": 1}, {}),
        ({"type": "binary_partition", "n": 2, "k": 4}, {}),
        ({"type": "fixed_sum", "shape": [5], "target": 10}, {}),
        ({"type": "fixed_sum", "shape": [2, 3], "target": 1}, {}),
        ({"type": "fixed_sum", "shape": [1], "target": 2}, {}),
        ({"type": "fixed_row_sum", "shape": [3, 4], "target": [1, 2, 3]}, {}),
        ({"type": "fixed_row_sum", "shape": [3, 1], "target": 1}, {}),
        ({"type": "fixed_column_sum", "shape": [3, 4], "target": 5}, {}),
    ]
    variables = []
    for spec, options in specs:
        var = to_ypea_variable(ypea, {"name": "v", **spec})
        nb = neighborhood(var, **options)
        d = var.code_size
        for code in np.vstack([src.random((1, d)), np.round(src.random((1, d)), 1), np.zeros((1, d)), np.ones((1, d))]):
            x = var.decode(code[None, :])[0]
            kinds = []
            for kind in nb.kinds:
                c = nb.count(x, kind)
                moves = nb.moves(x, kind) if np.isfinite(c) and c else np.zeros((0, 2))
                seed += 1
                rng = StudioRng(seed)
                sample = nb.sample(x, kind, 6, rng)
                entry = {"kind": kind, "count": count(c), "sampleCount": count(nb.sample_count(x, kind)),
                         "moves": moves[:, 1:].tolist(), "seed": seed, "sample": sample[:, 1:].tolist(), "next": rng.random()}
                # what every listed and every drawn move gives. A place without an attribute or
                # an element holds -1, and "touched" is null when a move changes everything.
                both = [m for m in (moves, sample) if len(m)]
                if both:
                    both = np.concatenate(both)
                    made, checked = nb.attributes(x, kind, both)
                    touched = nb.touched(x, kind, both)
                    entry |= {"neighbors": [plain(y) for y in nb.apply(x, kind, both)], "made": made.tolist(),
                              "checked": checked.tolist(), "touched": None if touched is None else touched.tolist()}
                kinds.append(entry)
            variables.append({"variable": {"name": "v", **spec}, "options": options, "code": code.tolist(), "kinds": kinds})

    # whole problems: (variables, options, candidate list sizes). A size of 1000 lists every
    # move when they can be listed, and the small sizes draw moves, some of them twice.
    p5 = {"name": "p", "type": "permutation", "n": 5}
    mixes = [
        ([{"name": "p", "type": "permutation", "n": 4}, {"name": "x", "type": "real", "shape": [2], "lb": -2, "ub": 2},
          {"name": "n", "type": "integer", "shape": [2], "lb": [0, -1], "ub": [3, 1]}, {"name": "b", "type": "binary", "shape": [2]},
          {"name": "s", "type": "selection", "n": 4, "k": 2}, {"name": "m", "type": "binary_selection", "n": 4, "k": 2},
          {"name": "g", "type": "partition", "n": 4, "k": 2}, {"name": "t", "type": "binary_partition", "n": 3, "k": 2},
          {"name": "w", "type": "fixed_sum", "shape": [3], "target": 1}], {}, (12, 1)),
        ([p5, {"name": "n", "type": "integer", "shape": [2], "lb": 0, "ub": 3}, {"name": "b", "type": "binary", "shape": [2]}], {}, (1000, 5, 1)),
        ([{"name": "x", "type": "real", "shape": [3], "lb": -2, "ub": 2}, {"name": "s", "type": "selection", "n": 5, "k": 2}],
         {"step": 0.05}, (1000, 5, 1)),
        ([{"name": "x", "type": "real", "shape": [2], "lb": [0, -1], "ub": [1, 1]}], {"real_moves": "gaussian"}, (1000, 3)),
        ([{"name": "x", "type": "real", "shape": [2], "lb": 0, "ub": 1}, {"name": "p", "type": "permutation", "n": 4}],
         {"real_moves": "gaussian", "inversion_attribute": "positions"}, (1000, 5)),
        ([{"name": "p", "type": "permutation", "n": 7}], {}, (1000, 5, 1)),
        ([{"name": "b", "type": "binary", "shape": [4]}], {}, (1000, 3)),
        ([{"name": "g", "type": "partition", "n": 5, "k": 3}, {"name": "t", "type": "binary_partition", "n": 4, "k": 2}], {}, (1000, 5)),
        ([{"name": "w", "type": "fixed_row_sum", "shape": [2, 3], "target": [1, 2]}], {}, (1000, 4)),
        # nothing to move, and so few elements that distinct moves run out
        ([{"name": "p", "type": "permutation", "n": 1}], {}, (1000, 1)),
        ([{"name": "b", "type": "binary", "shape": [2]}], {}, (1000, 1)),
    ]
    problems = []
    for specs, options, sizes in mixes:
        vs = [to_ypea_variable(ypea, v) for v in specs]
        nb = ProblemNeighborhood(ypea.Problem(vs, lambda sol: 0.0), **options)
        code = src.random(sum(v.code_size for v in vs))
        values = nb.values(code)
        levels = [None, *range(nb.levels + 1)]  # one level past the last, which has no moves
        entry = {"variables": specs, "options": options, "code": code.tolist(), "levels": nb.levels, "hasReal": nb.has_real,
                 "counts": [{"level": level, "count": count(nb.count(values, level)), "passSize": count(nb.pass_size(values, level))}
                            for level in levels],
                 "candidates": [], "randomMoves": []}
        for level in levels:
            for size in sizes:
                for shuffle in (False, True):
                    seed += 1
                    rng = StudioRng(seed)
                    moves, codes = nb.candidates(code, values, size, rng, level, shuffle)
                    made, checked = nb.attributes(values, moves)
                    entry["candidates"].append({
                        "level": level, "size": size, "shuffle": shuffle, "seed": seed,
                        "moves": [[v, kind, m[1:].tolist()] for v, kind, m in moves], "codes": codes.tolist(),
                        "made": made.tolist(), "checked": checked.tolist(), "next": rng.random()})
        # ypea's random_moves: k moves one after another, as VNS shakes and ILS perturbs
        for k in (1, 3, 6):
            for distinct in (True, False):
                for level in (None, 0):
                    seed += 1
                    rng = StudioRng(seed)
                    moved = nb.random_moves(code, k, rng, distinct, level)
                    entry["randomMoves"].append({"k": k, "distinct": distinct, "level": level, "seed": seed,
                                                 "code": moved.tolist(), "next": rng.random()})
        problems.append(entry)
    write_lines("neighborhoods.json", {"variables": variables, "problems": problems})


def indicator_cases():
    """ypea's indicators (indicators.py) on random point sets with ties, repeats and points beyond the reference
    point, and the experiment's rule (experiment/runner.py) with and without a true front, with a maximized objective."""
    ypea = load_ypea()
    from ypea import indicators
    from ypea.experiment.runner import front_indicators, indicator_setup

    rng = np.random.default_rng(2026)
    sets = []
    for m in (1, 2, 3):
        for n in (1, 2, 7, 40, 150):
            points = rng.random((n, m)).round(rng.choice([2, 15]))
            if n > 2:
                points[1] = points[0]  # a repeated point
            front = rng.random((30, m)).round(3)
            ref = np.full(m, 0.9)
            sets.append({"points": points.tolist(), "front": front.tolist(), "ref": ref.tolist(),
                         "hypervolume": indicators.hypervolume(points, ref), "gd": indicators.gd(points, front),
                         "igd": indicators.igd(points, front), "gd_plus": indicators.gd_plus(points, front),
                         "igd_plus": indicators.igd_plus(points, front),
                         "spacing": None if n < 2 else indicators.spacing(points)})
    runs = []
    for senses, front, ref in ((["min", "max"], True, None), (["min", "min", "max"], True, None),
                               (["max", "min"], False, [3.0, 2.5]), (["min", "min"], True, [1.5, 1.2])):
        m = len(senses)
        true_front = (rng.random((50, m)) * 2).tolist() if front else None
        info = {k: v for k, v in (("pareto_front", true_front), ("ref_point", ref)) if v is not None}
        problem = ypea.Problem([ypea.Real("x")], lambda s: [0.0] * m, sense=senses, info=info)
        values = (rng.random((60, m)) * 2).round(4)
        violations = np.where(rng.random(60) < 0.2, rng.random(60), 0.0)
        values[3, 0] = np.inf if senses[0] == "min" else -np.inf  # the worst value, left out
        out = front_indicators(indicator_setup(problem), values, violations)
        runs.append({"senses": senses, "front": true_front, "ref_point": ref, "values": [[v if np.isfinite(v) else "inf" if v > 0 else "-inf" for v in r] for r in values.tolist()],
                     "violations": violations.tolist(), "igd": out["igd"], "hypervolume": out["hypervolume"]})
    write("indicators.json", {"sets": sets, "runs": runs})


def data_scope(project):
    """The project's data by name, as an exported script defines it."""
    scope = {}
    for table in project.get("data", []):
        if table["kind"] in ("matrix", "vector"):
            scope[table["name"]] = np.array(table["values"], dtype=float)
        elif table["kind"] == "tensor":
            scope[table["name"]] = np.array(table["values"], dtype=float).reshape(table["shape"])
        elif table["kind"] == "number":
            scope[table["name"]] = float(table["value"])  # a Python float, as the exported script writes it
        else:
            for column in table["columns"]:
                scope[column["name"]] = np.array(column["values"], dtype=float)
    return scope


def python_objective(project, scales):
    """The project's objective as an exported script would define it for ypea: the user's text
    runs unchanged in real Python, with the data as NumPy arrays and `ops` from spec/language.
    With constraints that are on it returns (f, g), each g divided by its scale and satisfied
    when g <= 0."""
    import builtins

    sys.path.insert(0, str(HERE.parent / "language"))
    import ops

    scope = {"__builtins__": {n: getattr(builtins, n) for n in ("sum", "min", "max", "abs", "len", "range")}, "ops": ops}
    scope.update(data_scope(project))
    exec(project.get("functions", ""), scope)  # noqa: S102
    names = [v["name"] for v in project["variables"]]
    # one objective, or a list of several (a list, never a tuple, which would mean (f, g))
    many = "objectives" in project
    objectives = [compile(o["source"], "objective", "eval") for o in project.get("objectives", [project.get("objective")])]
    # one scale for every constraint of the project. A constraint that is off ("enabled": false)
    # has null there and is left out, so a project with none that is on returns f alone.
    constraints = [(c["op"], compile(c["left"], "left", "eval"), compile(c["right"], "right", "eval"),
                    c.get("tolerance", 0), c.get("relative_tolerance", 0), scale)
                   for c, scale in zip(project.get("constraints", []), scales, strict=True) if c.get("enabled", True)]

    def gap(op, left, right, tolerance, relative_tolerance):
        if op == "<=":
            return left - right
        if op == ">=":
            return right - left
        # the rule of engine/constraints.ts, in the same order of arithmetic
        return abs(left - right) - (tolerance + relative_tolerance * abs(right))

    def evaluate(sol):
        values = {name: getattr(sol, name) for name in names}
        f = [eval(o, scope, values) for o in objectives]  # noqa: S307
        f = f if many else f[0]
        if not constraints:
            return f
        g = [gap(op, eval(left, scope, values), eval(right, scope, values), tol, rel) / scale  # noqa: S307
             for op, left, right, tol, rel, scale in constraints]
        return f, g

    return evaluate


def solver_kwargs(ypea, kwargs, project):
    """The keyword arguments of a solver, with another solver inside written as {"class": ..., "kwargs": {...}}:
    the local search of a memetic run, and the stages of a Sequence. The setting "heuristic" of the ant colony
    solvers and GRASP, for example {"route": "1 / distance"}, is computed from the project's data."""
    def make(value):
        if isinstance(value, dict) and "class" in value:
            # a class of ypea, or of one of its modules, for example "operators.SBX"
            cls = ypea
            for part in value["class"].split("."):
                cls = getattr(cls, part)
            return cls(**solver_kwargs(ypea, value.get("kwargs", {}), project))
        if isinstance(value, list) and value and all(isinstance(v, dict) and "class" in v for v in value):
            return [make(v) for v in value]
        return value
    out = {key: make(value) for key, value in kwargs.items()}
    if isinstance(out.get("heuristic"), dict):
        with np.errstate(divide="ignore"):
            out["heuristic"] = {name: eval(text, {"__builtins__": {}}, data_scope(project))  # noqa: S307
                                for name, text in out["heuristic"].items()}
    return out


def method_cases(only):
    """Runs every case in methods/*.json with the real ypea class and writes its trace."""
    ypea = load_ypea()
    label = ypea.__version__ + (" (working copy)" if os.environ.get("YPEA_REPO") else "")
    for path in sorted((HERE / "methods").glob("*.json")):
        if only and path.stem not in only:
            continue
        for run in json.loads(path.read_text(encoding="utf-8"))["runs"]:
            project = run["project"]
            scales = run.get("scales", [])
            senses = [o["sense"] for o in project.get("objectives", [project.get("objective")])]
            # the project's rule for comparing constrained solutions, given only when it is set
            rule = {"constraints": "penalty", "penalty": project.get("penalty", 1e6)} if project.get("constraint_handling") == "penalty" else {}
            problem = ypea.Problem([to_ypea_variable(ypea, v) for v in project["variables"]],
                                   python_objective(project, scales), sense=senses if len(senses) > 1 else senses[0],
                                   constraint_scaling=False, **rule)  # the scales of the run are Studio's
            kwargs = solver_kwargs(ypea, run["ypea"]["kwargs"], project)
            if project["run"]["settings"].get("x0") == "baseline":
                # the baseline as decoded values, which ypea encodes itself with Problem.encode
                kwargs["x0"] = project["baseline"]["solution"]
            algorithm = getattr(ypea, run["ypea"]["class"])(**kwargs, max_nfe=project["run"]["budget"])
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")  # division by zero gives inf or nan, as the language says
                result = algorithm.solve(problem, seed=ypea.StudioRng(ypea.derive_seed(project["run"]["seed"], 0)))
            h = result.history
            if result.front is not None:
                # several objectives: every entry of the front's exact trace, with the evaluation it left at, and the final front
                finite = lambda rows: [[v if np.isfinite(v) else "inf" if v > 0 else "-inf" for v in row] for row in rows]  # noqa: E731
                write(f"traces/{run['name']}.json", {
                    "ypea": label,
                    "project": project,
                    "scales": scales,
                    "nfe": result.nfe,
                    "traceNfe": h.trace_nfe.tolist(),
                    "traceF": finite(h.trace_obj_value.tolist()),
                    "traceV": [v if np.isfinite(v) else "inf" for v in h.trace_violation.tolist()],
                    "traceRemoved": h.trace_removed_nfe.tolist(),
                    "frontCodes": result.front.positions.tolist(),
                    "frontF": finite(result.front.obj_values.tolist()),
                })
                continue
            write(f"traces/{run['name']}.json", {
                "ypea": label,
                "project": project,
                "scales": scales,
                "nfe": result.nfe,
                "traceNfe": h.trace_nfe.tolist(),
                # a value that is not finite is stored as the worst value, which JSON holds only as text
                "traceF": [v if np.isfinite(v) else "inf" if v > 0 else "-inf" for v in h.trace_obj_value.tolist()],
                "traceV": [v if np.isfinite(v) else "inf" for v in h.trace_violation.tolist()],
                "bestCodes": result.best.position.tolist(),
                # under the rule "penalty": the best feasible solution (null when none was), and every improvement of it
                **({"bestFeasibleCodes": None if result.best_feasible is None else result.best_feasible.position.tolist(),
                    "feasibleTraceNfe": h.trace_feasible_nfe.tolist(),
                    "feasibleTraceF": [v if np.isfinite(v) else "inf" if v > 0 else "-inf" for v in h.trace_feasible_obj_value.tolist()]}
                   if rule else {}),
            })


def main():
    """Writes the files named on the command line, or all of them."""
    (HERE / "traces").mkdir(exist_ok=True)
    FILES = {"rng": rng_cases, "numpy": numpy_cases, "variables": variable_cases, "encode": encode_cases, "operators": operator_cases,
             "neighborhoods": neighborhood_cases, "indicators": indicator_cases}
    for name, make in FILES.items():
        if not sys.argv[1:] or name in sys.argv[1:]:
            make()
    methods = [name for name in sys.argv[1:] if name not in FILES]
    if methods or not sys.argv[1:]:
        method_cases(methods)


if __name__ == "__main__":  # importing this file must not rewrite anything
    main()
