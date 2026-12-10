// Comparison of solutions with several objectives, from ypea's comparison.py (Comparator.dominates,
// nondominated_sort and crowding_distance) and the archive of evaluation.py (_update_archive).
// Objective values are flat: row i of m objectives is F[i * m] to F[i * m + m - 1].

/**
 * Does row i of (F1, V1) dominate row j of (F2, V2)? ypea's Comparator.dominates, with the objectives turned into
 * minimization by `signs`. With `penalty` null, constrained domination (ypea's rule "feasibility", Deb et al. 2002):
 * the smaller violation wins, and equal violations are decided by Pareto dominance of the objectives. With a
 * penalty (ypea's rule "penalty"): Pareto dominance of the penalized objectives f + penalty * v, NaN counting as
 * infinity, and equal penalized objectives are decided by the smaller violation.
 */
export function dominates(signs: number[], F1: ArrayLike<number>, V1: ArrayLike<number>, i: number, F2: ArrayLike<number>, V2: ArrayLike<number>, j: number, penalty: number | null = null): boolean {
  const m = signs.length;
  if (penalty !== null) {
    let le = true, lt = false, eq = true;
    for (let k = 0; k < m; k++) {
      const a = penalized(signs[k] * F1[i * m + k], V1[i], penalty), b = penalized(signs[k] * F2[j * m + k], V2[j], penalty);
      le &&= a <= b;
      lt ||= a < b;
      eq &&= a === b;
    }
    return (le && lt) || (eq && V1[i] < V2[j]);
  }
  if (V1[i] < V2[j]) return true;
  if (!(V1[i] === V2[j])) return false;
  let le = true, lt = false;
  for (let k = 0; k < m; k++) {
    const a = signs[k] * F1[i * m + k], b = signs[k] * F2[j * m + k];
    le &&= a <= b;
    lt ||= a < b;
  }
  return le && lt;
}

/** ypea's penalized key: an objective value already "smaller is better" plus penalty times the violation, with NaN as infinity. */
export function penalized(f: number, v: number, penalty: number): number {
  const p = f + penalty * v;
  return Number.isNaN(p) ? Infinity : p;
}

/**
 * ypea's Comparator.better on keys: is solution 1 strictly better than solution 2? `f1` and `f2` are objective values
 * already "smaller is better". With `penalty` null the rule "feasibility" (the violation first, then the value), with a
 * penalty the rule "penalty" (the penalized value first, then the violation).
 */
export function betterKeys(f1: number, v1: number, f2: number, v2: number, penalty: number | null): boolean {
  if (penalty === null) return v1 < v2 || (v1 === v2 && f1 < f2);
  const p1 = penalized(f1, v1, penalty), p2 = penalized(f2, v2, penalty);
  return p1 < p2 || (p1 === p2 && v1 < v2);
}

/** Are row i of F1 and row j of F2 equal in every objective? */
function equal(m: number, F1: ArrayLike<number>, i: number, F2: ArrayLike<number>, j: number): boolean {
  for (let k = 0; k < m; k++) if (!(F1[i * m + k] === F2[j * m + k])) return false;
  return true;
}

/**
 * ypea's nondominated_sort (fast non-dominated sorting): the front of each of n rows, 0 for the rows that no
 * other row dominates, 1 for those dominated only by rows of front 0, and so on, by `dominates` with `penalty`.
 */
export function nondominatedSort(signs: number[], F: ArrayLike<number>, V: ArrayLike<number>, n: number, penalty: number | null = null): Int32Array {
  const dom = new Uint8Array(n * n), count = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (dominates(signs, F, V, i, F, V, j, penalty)) {
        dom[i * n + j] = 1;
        count[j]++;
      }
    }
  }
  const ranks = new Int32Array(n).fill(-1);
  let front: number[] = [];
  for (let j = 0; j < n; j++) if (count[j] === 0) front.push(j);
  for (let r = 0; front.length; r++) {
    for (const i of front) {
      ranks[i] = r;
      count[i] = -1;
    }
    for (const i of front) for (let j = 0; j < n; j++) count[j] -= dom[i * n + j];
    front = [];
    for (let j = 0; j < n; j++) if (count[j] === 0) front.push(j);
  }
  return ranks;
}

/**
 * ypea's crowding_distance, within each front of `ranks` (all rows form one front when it is null), on the raw
 * objective values. For each objective in turn the front is sorted by it (stable), its two ends get an infinite
 * distance, and every other row adds the gap between its neighbors divided by the range. A front of one or two
 * rows gets infinite distances, and an objective with no range adds nothing.
 */
export function crowdingDistance(m: number, F: ArrayLike<number>, n: number, ranks: ArrayLike<number> | null = null): Float64Array {
  const d = new Float64Array(n);
  const groups: number[][] = [];
  if (ranks === null) groups.push(Array.from({ length: n }, (_, i) => i));
  else {
    // np.unique: the fronts in increasing order, each with its rows in index order
    const byRank = new Map<number, number[]>();
    for (let i = 0; i < n; i++) (byRank.get(ranks[i]) ?? byRank.set(ranks[i], []).get(ranks[i])!).push(i);
    for (const r of [...byRank.keys()].sort((a, b) => a - b)) groups.push(byRank.get(r)!);
  }
  for (const idx of groups) {
    const len = idx.length;
    if (len <= 2) {
      for (const i of idx) d[i] = Infinity;
      continue;
    }
    const dist = new Float64Array(len), v = new Float64Array(len);
    for (let k = 0; k < m; k++) {
      const o = Int32Array.from({ length: len }, (_, t) => t).sort((a, b) => F[idx[a] * m + k] - F[idx[b] * m + k] || a - b);
      for (let t = 0; t < len; t++) v[t] = F[idx[o[t]] * m + k];
      const span = v[len - 1] - v[0];
      if (!(span > 0)) continue;
      if (Number.isFinite(span)) for (let t = 1; t < len - 1; t++) dist[o[t]] += (v[t + 1] - v[t - 1]) / span;
      dist[o[0]] = dist[o[len - 1]] = Infinity;
    }
    idx.forEach((i, t) => (d[i] = dist[t]));
  }
  return d;
}

/**
 * The archive of non-dominated solutions of a run with several objectives, as ypea's Evaluator keeps it, with
 * its exact trace: every solution that entered, at which evaluation, and at which it left (-1 while it stays).
 */
export class Archive {
  X: Float64Array = new Float64Array(0);
  F: Float64Array = new Float64Array(0);
  V: Float64Array = new Float64Array(0);
  n = 0;
  /** The trace entry of each member. */
  private ids: number[] = [];
  traceNfe: number[] = [];
  /** The objective values of each entry, m per entry. */
  traceF: number[] = [];
  traceV: number[] = [];
  traceRemoved: number[] = [];

  readonly signs: number[];
  readonly dim: number;
  /** ypea's max_archive: the largest size of the archive, or null for no limit. */
  maxArchive: number | null;

  constructor(signs: number[], dim: number, maxArchive: number | null = null) {
    this.signs = signs;
    this.dim = dim;
    this.maxArchive = maxArchive;
  }

  /**
   * ypea's _update_archive: adds a batch of `n` evaluated rows, the first evaluated after `nfe` evaluations,
   * with the result and trace of adding them one at a time. A row enters when no member and no earlier row
   * dominates or equals it, and removes the members it dominates. Then, with maxArchive, the most crowded member
   * is removed one at a time until the archive fits, stamped with the batch's last evaluation.
   */
  add(X: ArrayLike<number>, F: ArrayLike<number>, V: ArrayLike<number>, n: number, nfe: number): void {
    const { signs, dim } = this, m = signs.length;
    const blocks = (F1: ArrayLike<number>, V1: ArrayLike<number>, i: number, F2: ArrayLike<number>, V2: ArrayLike<number>, j: number) =>
      dominates(signs, F1, V1, i, F2, V2, j) || (equal(m, F1, i, F2, j) && V1[i] === V2[j]);
    const fresh: number[] = [];
    for (let j = 0; j < n; j++) {
      let blocked = false;
      for (let i = 0; i < j && !blocked; i++) blocked = blocks(F, V, i, F, V, j);
      for (let a = 0; a < this.n && !blocked; a++) blocked = blocks(this.F, this.V, a, F, V, j);
      if (!blocked) fresh.push(j);
    }
    if (!fresh.length) return;
    const firstId = this.traceNfe.length, nfeNew = fresh.map((j) => nfe + j + 1);
    for (const j of fresh) {
      for (let k = 0; k < m; k++) this.traceF.push(F[j * m + k]);
      this.traceV.push(V[j]);
      this.traceRemoved.push(-1);
    }
    this.traceNfe.push(...nfeNew);
    // an entrant removed by a later entrant: the evaluation of the first that dominates it
    const keepNew: number[] = [];
    fresh.forEach((j, t) => {
      let gone = 0;
      for (let s = t + 1; s < fresh.length && !gone; s++) if (dominates(signs, F, V, fresh[s], F, V, j)) gone = nfeNew[s];
      if (gone) this.traceRemoved[firstId + t] = gone;
      else keepNew.push(t);
    });
    // members removed by an entrant, kept or not
    const keepOld: number[] = [];
    for (let a = 0; a < this.n; a++) {
      let gone = 0;
      for (let t = 0; t < fresh.length && !gone; t++) if (dominates(signs, F, V, fresh[t], this.F, this.V, a)) gone = nfeNew[t];
      if (gone) this.traceRemoved[this.ids[a]] = gone;
      else keepOld.push(a);
    }
    let count = keepOld.length + keepNew.length;
    let X2 = new Float64Array(count * dim), F2 = new Float64Array(count * m), V2 = new Float64Array(count);
    let ids: number[] = [];
    let r = 0;
    for (const a of keepOld) {
      X2.set(this.X.subarray(a * dim, (a + 1) * dim), r * dim);
      F2.set(this.F.subarray(a * m, (a + 1) * m), r * m);
      V2[r++] = this.V[a];
      ids.push(this.ids[a]);
    }
    for (const t of keepNew) {
      const j = fresh[t];
      for (let k = 0; k < dim; k++) X2[r * dim + k] = X[j * dim + k];
      for (let k = 0; k < m; k++) F2[r * m + k] = F[j * m + k];
      V2[r++] = V[j];
      ids.push(firstId + t);
    }
    if (this.maxArchive !== null && count > this.maxArchive) {
      const keep = new Uint8Array(count).fill(1);
      for (let step = count - this.maxArchive; step > 0; step--) {
        const idx: number[] = [];
        for (let i = 0; i < count; i++) if (keep[i]) idx.push(i);
        const sub = new Float64Array(idx.length * m);
        idx.forEach((i, t) => sub.set(F2.subarray(i * m, (i + 1) * m), t * m));
        const cd = crowdingDistance(m, sub, idx.length);
        let best = 0;
        for (let t = 1; t < idx.length; t++) if (cd[t] < cd[best]) best = t;
        keep[idx[best]] = 0;
        this.traceRemoved[ids[idx[best]]] = nfe + n;
      }
      const rows = [...keep.keys()].filter((i) => keep[i]);
      const X3 = new Float64Array(rows.length * dim), F3 = new Float64Array(rows.length * m), V3 = new Float64Array(rows.length);
      rows.forEach((i, t) => {
        X3.set(X2.subarray(i * dim, (i + 1) * dim), t * dim);
        F3.set(F2.subarray(i * m, (i + 1) * m), t * m);
        V3[t] = V2[i];
      });
      [X2, F2, V2, ids, count] = [X3, F3, V3, rows.map((i) => ids[i]), rows.length];
    }
    this.X = X2;
    this.F = F2;
    this.V = V2;
    this.ids = ids;
    this.n = count;
  }

  /**
   * ypea's Result.front order: the members sorted by the first objective (as "smaller is better"), then the
   * second, and so on, stable.
   */
  order(): Int32Array {
    const { signs } = this, m = signs.length;
    return Int32Array.from({ length: this.n }, (_, i) => i).sort((a, b) => {
      for (let k = 0; k < m; k++) {
        const d = signs[k] * this.F[a * m + k] - signs[k] * this.F[b * m + k];
        if (d) return d;
      }
      return a - b;
    });
  }
}

/** ypea's History.front_mask: the trace entries that formed the front after `nfe` evaluations. */
export function frontMask(traceNfe: number[], traceRemoved: number[], nfe: number): boolean[] {
  return traceNfe.map((e, i) => e <= nfe && (traceRemoved[i] < 0 || traceRemoved[i] > nfe));
}
