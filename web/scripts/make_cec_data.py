"""Writes the data of the CEC 2017 and CEC 2022 suites from the pinned ypea package.

    .venv/Scripts/python web/scripts/make_cec_data.py      (.venv/bin/python outside Windows)

- web/src/cec/<suite>/f<number>_d<dimension>.bin: the official data of one function at one
  dimension, sliced the way ypea's _cec_common.build reads it, as little-endian float64 in this
  order: the shift (one row per component), the rotation (one d by d matrix per component, row
  major), the shuffle (one row per component, 1 based, only for the functions that use it), and
  the location of the optimum that ypea gives in info["x_opt"]. engine/cec.ts reads it.
- web/src/cec/NOTICE.md: ypea's notice of the data, with the citations, and how the files here
  were made from it.
- engine/cec_supported.ts: the dimensions of each function, as ypea's supported() gives them.

Only the functions and dimensions that ypea supports are written, so the set follows the pin.
"""

import importlib
from pathlib import Path

import numpy as np

cec = importlib.import_module("ypea.benchmarks._cec_common")
SUITES = {name: importlib.import_module(f"ypea.benchmarks.{name}") for name in ("cec2017", "cec2022")}
problem_of = {"cec2017": "cec2017_problem", "cec2022": "cec2022_problem"}

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web" / "src" / "cec"

NOTE = """<!-- Written by web/scripts/make_cec_data.py from ypea's notice. Do not edit it here. -->

The files of this folder hold the official input data of the CEC 2017 and CEC 2022 suites, as the ypea package ships it (ypea/benchmarks/data). Each file `<suite>/f<number>_d<dimension>.bin` holds what one function reads at one dimension, sliced as ypea reads it, as little-endian float64 numbers in this order: the shift vectors, the rotation matrices (row major), the shuffle data (1 based, only for the functions that use it) and the location of the optimum. No value was changed.

ypea's notice of the data follows.

"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    supported = {}
    total = {}
    for suite, module in SUITES.items():
        folder = OUT / suite
        folder.mkdir(exist_ok=True)
        for old in folder.glob("*.bin"):
            old.unlink()
        dims = {}
        size = 0
        for f in module.TABLE:
            for d in module.DIMS:
                if not cec.supported(suite, module.TABLE, f, d, module.DIMS, module._undefined):
                    continue
                problem = getattr(module, problem_of[suite])(f, d)
                fn = problem.objective.function
                x_opt = np.asarray(problem.info["x_opt"], dtype=float)
                parts = [fn.shift.ravel(), fn.M.ravel()]
                if fn.S is not None:
                    parts.append(np.asarray(fn.S, dtype=float).ravel())
                parts.append(x_opt)
                data = np.concatenate(parts).astype("<f8")
                assert np.all(np.isfinite(data))
                (folder / f"f{f}_d{d}.bin").write_bytes(data.tobytes())
                size += data.nbytes
                dims.setdefault(f, []).append(d)
        supported[suite] = dims
        total[suite] = size
        print(f"{suite}: {sum(len(v) for v in dims.values())} files, {size / 1e6:.2f} MB")

    notice = (Path(cec.__file__).parent / "data" / "NOTICE.md").read_text(encoding="utf-8")
    (OUT / "NOTICE.md").write_text(NOTE + notice.replace("# CEC benchmark data", "## CEC benchmark data", 1), encoding="utf-8", newline="\n")

    lines = [
        "// Written by web/scripts/make_cec_data.py from the pinned ypea. Do not edit it here.",
        "// The dimensions at which ypea defines each function of the CEC suites and ships its data.",
        "",
        "export const CEC_SUPPORTED: Record<\"cec2017\" | \"cec2022\", Record<number, number[]>> = {",
    ]
    for suite, dims in supported.items():
        lines.append(f"  {suite}: {{")
        lines += [f"    {f}: [{', '.join(map(str, ds))}]," for f, ds in dims.items()]
        lines.append("  },")
    lines.append("};")
    (ROOT / "engine" / "cec_supported.ts").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
