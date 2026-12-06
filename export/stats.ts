// The optional statistical tests of an experiment (owner decision 53): the Wilcoxon rank-sum test
// of each solver against the best one, over the runs that the numbers count (feasible, with a
// finite objective value).
//
// The test is the one of scipy.stats.mannwhitneyu(x, y, use_continuity=True,
// alternative="two-sided", method="auto") in SciPy 1.18, so a reader can check every number:
//   - U is the statistic of x: the sum of the ranks of x in both samples (ties get their average
//     rank) less n1 (n1 + 1) / 2.
//   - Exact when there are no ties and one sample has at most 8 values: the p-value is twice the
//     chance that U, or its mirror n1 n2 - U, is at least as large as the larger of the two,
//     counted over every way to split the ranks, and at most 1.
//   - Otherwise the normal approximation with the tie correction and a continuity correction of
//     one half toward the mean.
// spec/stats/cases.json holds SciPy's own answers, and export/stats.test.ts checks these against them.
//
// The best solver is picked from the same runs that are then tested against it, by the median
// final value. That choice favors small p-values, and the tests are not corrected for being
// several. The page and the report say so.

/** One test of a solver against the best one. */
export interface RankSum {
  /** U of the solver's values against the best one's. */
  u: number;
  /** Two-sided. NaN when every value of both samples is the same, as in SciPy. */
  p: number;
  method: "exact" | "normal";
  n1: number;
  n2: number;
}

/** Ranks from 1 of the values, with the average rank for ties, and the size of each group of ties. */
function ranks(values: number[]): { rank: number[]; ties: number[] } {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const rank = new Array<number>(values.length), ties: number[] = [];
  for (let start = 0; start < order.length;) {
    let end = start;
    while (end + 1 < order.length && values[order[end + 1]] === values[order[start]]) end++;
    for (let k = start; k <= end; k++) rank[order[k]] = (start + end) / 2 + 1;
    ties.push(end - start + 1);
    start = end + 1;
  }
  return { rank, ties };
}

/** The upper tail of the standard normal distribution, to the last few digits: a series for small x and a continued fraction above. */
export function normalSf(z: number): number {
  if (Number.isNaN(z)) return NaN;
  if (z < 0) return 1 - normalSf(-z);
  const x = z / Math.SQRT2;
  if (x < 2) {
    // erf(x) = 2 / sqrt(pi) exp(-x^2) sum of x^(2n+1) 2^n / (1 3 5 ... (2n+1)): every term is positive
    let term = x, sum = x;
    for (let n = 1; term > sum * 1e-17; n++) {
      term *= (2 * x * x) / (2 * n + 1);
      sum += term;
    }
    return (1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * sum) / 2;
  }
  // erfc(x) = exp(-x^2) / sqrt(pi) / (x + (1/2) / (x + 1 / (x + (3/2) / (x + ...)))), by the modified Lentz method
  const tiny = 1e-300;
  let f = x, c = x, d = 0;
  for (let n = 1; n < 500; n++) {
    const a = n / 2;
    d = x + a * d;
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    c = x + a / c;
    if (Math.abs(c) < tiny) c = tiny;
    const step = c * d;
    f *= step;
    if (Math.abs(step - 1) < 1e-16) break;
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f / 2;
}

/** How many of the splits of 1..n1+n2 into n1 and n2 values give each U from 0 to n1 n2. */
function uCounts(n1: number, n2: number): number[] {
  // counts[m][u] for m values of the first sample against j of the second, one j after another
  let rows = Array.from({ length: n1 + 1 }, (_, m) => (m === 0 ? [1] : [1]));
  for (let j = 1; j <= n2; j++) {
    const next: number[][] = [[1]];
    for (let m = 1; m <= n1; m++) {
      // the largest value is the second sample's (U as before) or the first's (U grows by j)
      const a = rows[m], b = next[m - 1], out = new Array<number>(m * j + 1).fill(0);
      a.forEach((v, u) => (out[u] += v));
      b.forEach((v, u) => (out[u + j] += v));
      next.push(out);
    }
    rows = next;
  }
  return rows[n1];
}

/** The Wilcoxon rank-sum test of x against y, as scipy.stats.mannwhitneyu with its defaults. Both need at least one value. */
export function rankSum(x: number[], y: number[]): RankSum {
  const n1 = x.length, n2 = y.length, n = n1 + n2;
  const { rank, ties } = ranks([...x, ...y]);
  let r1 = 0;
  for (let i = 0; i < n1; i++) r1 += rank[i];
  const u = r1 - (n1 * (n1 + 1)) / 2;
  const tied = ties.some((t) => t > 1);
  if ((n1 <= 8 || n2 <= 8) && !tied) {
    const counts = uCounts(n1, n2), total = counts.reduce((a, b) => a + b, 0), high = Math.max(u, n1 * n2 - u);
    let tail = 0;
    for (let k = high; k < counts.length; k++) tail += counts[k];
    return { u, p: Math.min(1, (2 * tail) / total), method: "exact", n1, n2 };
  }
  const tieTerm = ties.reduce((a, t) => a + (t * t * t - t), 0);
  const s = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1))));
  const numerator = u - (n1 * n2) / 2;
  const z = (numerator - 0.5 * Math.sign(numerator)) / s;
  return { u, p: Math.min(1, 2 * normalSf(Math.abs(z))), method: "normal", n1, n2 };
}

/** The tests of an experiment: the best solver by its median, and each other solver against it. */
export interface Tests {
  /** The index of the best solver, the one every other is tested against. Absent when no solver has a counted run. */
  best?: number;
  /** One for each solver, in the order of the experiment. Absent for the best one and for a solver with no counted run. */
  tests: (RankSum | undefined)[];
}

/** Each solver against the best one, by the median of the counted final values (the first of equal medians). */
export function testsOf(comparison: { sense: "min" | "max"; experiments: { values: number[]; objective?: { median: number } }[] }): Tests {
  const sign = comparison.sense === "min" ? 1 : -1;
  let best: number | undefined;
  comparison.experiments.forEach((e, i) => {
    if (e.objective && e.values.length > 0 && (best === undefined || sign * e.objective.median < sign * comparison.experiments[best].objective!.median)) best = i;
  });
  return {
    best,
    tests: comparison.experiments.map((e, i) => (best === undefined || i === best || e.values.length === 0 ? undefined : rankSum(e.values, comparison.experiments[best].values))),
  };
}

/** What a p-value says and does not say, in the words of the page and of the report. */
export const P_VALUE_WORDS =
  "A p-value is the chance of a difference at least this large between the two sets of runs if both solvers gave values from the same distribution. " +
  "A small p-value says that the difference is unlikely to be luck of the seeds alone. It does not say how large or how useful the difference is, " +
  "and a large one does not show that the solvers are equal. The best solver was picked from these same runs, by its median, and the tests are " +
  "not corrected for being several, so the p-values come out smaller than they would for a solver chosen in advance.";

/** The test's name, and the method in words. */
export const TEST_NAME = "Wilcoxon rank-sum test (Mann-Whitney U), two-sided";
export const METHOD_WORDS: Record<RankSum["method"], string> = {
  exact: "Exact",
  normal: "Normal approximation with tie correction",
};
