# Writes data/demand.csv, the demand of the inventory control example: python examples/make_demand.py
# It needs NumPy. The demand is random (Poisson) and comes from NumPy's own generator with the
# seed of ypea's example, so that the example has the same demand. make_applications.ts reads the file.
#
# The file has one row for each of the 130 days and 240 columns: the 60 scenarios of shop 0,
# then those of shop 1, and so on.
from pathlib import Path

import numpy as np

MEAN_DEMAND = np.array([4.0, 6.0, 8.0, 10.0])  # customers per day at each shop
SCENARIOS, DAYS, SHOPS = 60, 130, 4

demand = np.random.default_rng(2026).poisson(MEAN_DEMAND, (SCENARIOS, DAYS, SHOPS))
rows = demand.transpose(1, 2, 0).reshape(DAYS, SHOPS * SCENARIOS)
text = "".join(",".join(str(v) for v in row) + "\n" for row in rows)
(Path(__file__).parent / "data" / "demand.csv").write_text(text, newline="\n")
print("wrote data/demand.csv:", rows.shape, "mean demand of each shop", demand.mean(axis=(0, 1)).round(2))
