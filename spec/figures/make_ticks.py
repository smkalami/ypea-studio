# Cases for the axes of Studio's charts, answered by matplotlib itself: the view of an axis with
# its margins, the ticks of MaxNLocator and their labels from ScalarFormatter, the number of
# intervals asked for on an axis of a given length, and the ticks of a logarithmic axis.
# export/figures/scale.ts is a port of this code, and export/figures/figures.test.ts checks it
# against the file this writes. Run with the project's Python:
#   .venv/Scripts/python spec/figures/make_ticks.py
import json
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator

RANGES = [
    (0, 1), (3, 7), (-250, 990), (1e-9, 3e-9), (12345, 12346), (0, 2_000_000_000), (-0.004, 0.0031),
    (547.15, 665.01), (20, 2000), (0, 20000), (0.5, 4.5), (14.2, 113.6), (0.1, 0.3), (-1.33, 2.28),
    (547.15, 547.15), (0, 0), (1_000_000.1, 1_000_000.5), (-5e-7, 3e-6), (474, 617), (335, 585),
    (99.95, 100.05), (-3e8, -1e8), (1.5, 1.5000001), (0.0123, 0.0456), (-1, 1), (1e15, 3e15),
]
BINS = [3, 4, 5, 7, 9]


def main():
    """Writes ticks.json."""
    cases = {"view": [], "ticks": [], "bins": [], "log": []}
    for lo, hi in RANGES:
        fig, ax = plt.subplots()
        ax.plot([lo, hi], [lo, hi])
        cases["view"].append({"data": [lo, hi], "view": list(ax.get_xlim())})
        plt.close(fig)
        for n in BINS:
            fig, ax = plt.subplots()
            vmin, vmax = ax.plot([lo, hi], [lo, hi]) and ax.get_xlim()
            ax.xaxis.set_major_locator(MaxNLocator(nbins=n, steps=[1, 2, 2.5, 5, 10]))
            fig.canvas.draw()
            inside = [(t, label.get_text()) for t, label in zip(ax.get_xticks(), ax.get_xticklabels()) if vmin <= t <= vmax]
            cases["ticks"].append({"view": [vmin, vmax], "bins": n, "ticks": [t for t, _ in inside], "labels": [s for _, s in inside], "offset": ax.xaxis.get_offset_text().get_text()})
            plt.close(fig)

    for length in [40, 80, 150, 200, 240, 300, 360, 500]:
        fig = plt.figure(figsize=(length / 72, length / 72))
        ax = fig.add_axes([0, 0, 1, 1])
        cases["bins"].append({"points": length, "x": ax.xaxis.get_tick_space(), "y": ax.yaxis.get_tick_space()})
        plt.close(fig)

    for low, high in [(3.97e-12, 2551.3), (0.002, 900), (1e-40, 1e40), (0.5, 800), (350, 600), (1, 1000.1), (0.01, 3)]:
        for height in [96, 200, 240]:
            fig = plt.figure(figsize=(3, height / 72))
            ax = fig.add_axes([0, 0, 1, 1])
            ax.plot([1, 2], [low, high])
            ax.set_yscale("log")
            vmin, vmax = ax.get_ylim()
            major = [t for t in ax.yaxis.get_majorticklocs() if vmin <= t <= vmax]
            minor = [t for t in ax.yaxis.get_minorticklocs() if vmin <= t <= vmax]
            cases["log"].append({"data": [low, high], "points": height, "view": [vmin, vmax], "major": major, "minor": minor})
            plt.close(fig)

    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ticks.json"), "w", encoding="utf8") as f:
        json.dump({"matplotlib": matplotlib.__version__, **cases}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":  # importing this file must not rewrite anything
    main()
