// NumPy's way of adding numbers, reproduced so that the engine gets the same last digit as ypea.
// Checked against NumPy 2.4 for lengths 1 to 20000 (spec/parity/numpy.json).
//
// - np.sum and np.mean of a 1-D array, and of each row with axis=-1, add in pairs: npSum.
// - np.sum with axis=0 adds row after row, in index order: a plain loop. With one column the
//   column is contiguous and NumPy adds in pairs again: axisSum.
// - Python's built-in sum() on an array adds in index order: a plain loop.

/** np.sum(a[start:end]) for a contiguous run of numbers. */
export function npSum(a: ArrayLike<number>, start = 0, end = a.length): number {
  // NumPy starts from zero, so a sum of negative zeros is +0
  return pairwise(a, start, end) + 0;
}

function pairwise(a: ArrayLike<number>, start: number, end: number): number {
  const n = end - start;
  if (n < 8) {
    let s = 0;
    for (let i = start; i < end; i++) s += a[i];
    return s;
  }
  if (n <= 128) {
    let r0 = a[start], r1 = a[start + 1], r2 = a[start + 2], r3 = a[start + 3];
    let r4 = a[start + 4], r5 = a[start + 5], r6 = a[start + 6], r7 = a[start + 7];
    let i = start + 8;
    for (const stop = end - (n % 8); i < stop; i += 8) {
      r0 += a[i], r1 += a[i + 1], r2 += a[i + 2], r3 += a[i + 3];
      r4 += a[i + 4], r5 += a[i + 5], r6 += a[i + 6], r7 += a[i + 7];
    }
    let s = ((r0 + r1) + (r2 + r3)) + ((r4 + r5) + (r6 + r7));
    for (; i < end; i++) s += a[i];
    return s;
  }
  let half = Math.floor(n / 2);
  half -= half % 8;
  return pairwise(a, start, start + half) + pairwise(a, start + half, end);
}

/**
 * a.sum(axis=0) of `rows` rows of `d` numbers (row-major from 0), also a.sum(axis=1) of one (m, rows, d)
 * block: row after row, but in pairs when d is 1 (measured on NumPy 2.5 for d from 1 to 7).
 */
export function axisSum(a: ArrayLike<number>, rows: number, d: number): Float64Array {
  const out = new Float64Array(d);
  if (d === 1) out[0] = npSum(a, 0, rows);
  else {
    for (let c = 0; c < d; c++) out[c] = a[c];
    for (let i = 1; i < rows; i++) for (let c = 0; c < d; c++) out[c] += a[i * d + c];
  }
  return out;
}

/** np.mean(a[start:end]). */
export function npMean(a: ArrayLike<number>, start = 0, end = a.length): number {
  return npSum(a, start, end) / (end - start);
}

/**
 * NumPy's array ** scalar: exponents -1, 0, 0.5, 1 and 2 take NumPy's shortcuts (a reciprocal, one, sqrt, a copy,
 * a square), which are exact, and every other exponent is Math.pow, which can differ from NumPy's pow in the last
 * digit (about one number in 3,000, measured on Node 26 against NumPy 2.5).
 */
export function npPow(x: number, p: number): number {
  return p === 2 ? x * x : p === 1 ? x : p === -1 ? 1 / x : p === 0.5 ? Math.sqrt(x) : p === 0 ? 1 : Math.pow(x, p);
}
