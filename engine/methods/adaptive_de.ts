// The core that JADE, SHADE and L-SHADE share, from ypea/algorithms/adaptive_de.py: the classes
// _AdaptiveDE (the strategy DE/current-to-pbest/1/bin with an archive) and _HistoryDE (the
// success history memory of SHADE and L-SHADE). Each solver supplies what differs: how F and CR
// are drawn, how the memory learns, and how the sizes of the population and the archive change.

import type { Population } from "../evaluator.ts";
import { npSum } from "../numpy.ts";
import { argsort, type Context, copyRow, initialPopulation } from "./common.ts";

export interface Variant {
  /** The population size at the start. */
  size: number;
  /** JADE: a trial vector replaces its parent only when it is strictly better. */
  strict: boolean;
  /** F and CR for n trial vectors. */
  sample(n: number): { F: Float64Array; CR: Float64Array };
  /** The pbest rate of one trial vector. It is called once for every row, in order. */
  pRate(n: number): number;
  /** Learns from the F and CR of the successful trial vectors, with their weights. */
  update(sF: Float64Array, sCR: Float64Array, w: Float64Array): void;
  /** The most members the archive may hold with a population of n. */
  archiveSize(n: number): number;
  /** L-SHADE: the population after selection, when it shrinks. */
  resize?(pop: Population): Population;
}

/** F ~ Cauchy(loc, 0.1) for n rows, drawn again while F <= 0, round after round, and cut at 1. */
export function cauchyF(ctx: Context, n: number, loc: (i: number) => number): Float64Array {
  const F = new Float64Array(n);
  drawUntilGood(n, F, (i) => loc(i) + 0.1 * ctx.rng.standardCauchy(), (i) => F[i] <= 0);
  return F.map((f) => Math.min(f, 1));
}

/** CR ~ N(loc, 0.1) for n rows, clipped to [0, 1]. */
export function normalCR(ctx: Context, n: number, loc: (i: number) => number): Float64Array {
  return Float64Array.from({ length: n }, (_, i) => Math.min(Math.max(loc(i) + 0.1 * ctx.rng.standardNormal(), 0), 1));
}

/** Draws out[i] for every row, then again for those that `bad` rejects, round after round. */
function drawUntilGood(n: number, out: { [i: number]: number }, draw: (i: number) => number, bad: (i: number) => boolean): void {
  let todo = Array.from({ length: n }, (_, i) => i);
  while (todo.length) {
    for (const i of todo) out[i] = draw(i);
    todo = todo.filter(bad);
  }
}

/**
 * The memories M_F and M_CR of H slots. Every slot starts at 0.5. With `lshade`, CR learns by
 * the weighted Lehmer mean, and a slot can take the terminal value (NaN), which gives CR = 0.
 */
export function historyMemory(ctx: Context, H: number, lshade: boolean): Pick<Variant, "sample" | "update"> {
  const mF = new Float64Array(H).fill(0.5), mCR = new Float64Array(H).fill(0.5);
  let k = 0;
  return {
    sample(n) {
      // draw order: slots, CR, F, each for all rows
      const slot = Int32Array.from({ length: n }, () => ctx.rng.integers(0, H));
      // a row of a terminal slot draws its normal too
      const CR = normalCR(ctx, n, (i) => (Number.isNaN(mCR[slot[i]]) ? 0 : mCR[slot[i]]));
      slot.forEach((r, i) => { if (Number.isNaN(mCR[r])) CR[i] = 0; });
      return { F: cauchyF(ctx, n, (i) => mF[slot[i]]), CR };
    },
    update(sF, sCR, w) {
      mF[k] = npSum(w.map((x, q) => x * (sF[q] * sF[q]))) / npSum(w.map((x, q) => x * sF[q]));
      const total = npSum(w.map((x, q) => x * sCR[q]));
      if (!lshade) mCR[k] = total;
      else if (Number.isNaN(mCR[k]) || sCR.every((cr) => cr === 0)) mCR[k] = NaN;
      // zero when every success with CR > 0 has weight 0: the slot keeps its value
      else if (total > 0) mCR[k] = npSum(w.map((x, q) => x * (sCR[q] * sCR[q]))) / total;
      k = (k + 1) % H;
    },
  };
}

/** ypea's initialize() and iterate() of _AdaptiveDE. */
export function adaptiveDE(ctx: Context, variant: Variant): () => void {
  const { rng, evaluator: ev, dim: d } = ctx;
  const sign = ev.problem.sign;
  let pop = initialPopulation(ctx, variant.size);
  ctx.population = () => pop;
  let archive: Float64Array[] = [];

  return () => {
    const X = pop.X, n = pop.n;
    const { F, CR } = variant.sample(n);

    // draw order: pbest rates, pbest picks, r1, r2, crossover, each for all rows.
    // Halves round up here.
    const top = Int32Array.from({ length: n }, () => Math.min(Math.max(Math.floor(variant.pRate(n) * n + 0.5), 2), n));
    const order = argsort(ev, pop);
    const pbest = top.map((t) => order[Math.trunc(rng.random() * t)]);
    const r1 = Int32Array.from({ length: n }, (_, i) => (i + 1 + rng.integers(0, n - 1)) % n);
    const poolSize = n + archive.length;
    const r2 = new Int32Array(n);
    drawUntilGood(n, r2, () => rng.integers(0, poolSize), (i) => r2[i] === i || r2[i] === r1[i]);

    const u = rng.fill(new Float64Array(n * d));
    const trial = new Float64Array(n * d);
    for (let i = 0, e = 0; i < n; i++) {
      const forced = rng.integers(0, d), f = F[i];
      const other = r2[i] < n ? X.subarray(r2[i] * d, (r2[i] + 1) * d) : archive[r2[i] - n];
      for (let j = 0; j < d; j++, e++) {
        const x = X[e];
        let v = x + f * (X[pbest[i] * d + j] - x) + f * (X[r1[i] * d + j] - other[j]);
        // outside [0, 1]: the midpoint between the parent and the violated bound
        if (v < 0) v = x / 2;
        if (v > 1) v = (x + 1) / 2;
        trial[e] = u[e] < CR[i] || j === forced ? v : x;
      }
    }
    const fresh = ev.evaluate(trial);

    // rows cut by the budget have infinite violation and never count
    const success: number[] = [];
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(fresh.V[i]) && ev.better(fresh.F[i], fresh.V[i], pop.F[i], pop.V[i])) success.push(i);
    }
    if (success.length) {
      for (const i of success) archive.push(X.slice(i * d, (i + 1) * d));
      const w = Float64Array.from(success, (i) => {
        const fo = sign * pop.F[i], fn = sign * fresh.F[i];
        const useF = pop.V[i] <= 0 && fresh.V[i] <= 0 && Number.isFinite(fo) && Number.isFinite(fn);
        return useF ? Math.abs(fo - fn) : Math.abs(pop.V[i] - fresh.V[i]);
      });
      // a finite trial that beat a non-finite parent made the largest improvement
      const leap = success.map((i) => pop.V[i] <= 0 && fresh.V[i] <= 0 && !Number.isFinite(sign * pop.F[i]) && Number.isFinite(sign * fresh.F[i]));
      let most = -Infinity;
      w.forEach((v, q) => { if (!leap[q] && Number.isFinite(v)) most = Math.max(most, v); });
      w.forEach((_, q) => { if (leap[q]) w[q] = most > 0 ? most : 1; });
      const total = npSum(w);
      const equal = !(Number.isFinite(total) && total > 0);
      for (let q = 0; q < w.length; q++) w[q] = equal ? 1 / w.length : w[q] / total;
      variant.update(Float64Array.from(success, (i) => F[i]), Float64Array.from(success, (i) => CR[i]), w);
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(fresh.V[i])) continue;
      const replace = variant.strict ? ev.better(fresh.F[i], fresh.V[i], pop.F[i], pop.V[i]) : !ev.better(pop.F[i], pop.V[i], fresh.F[i], fresh.V[i]);
      if (replace) copyRow(pop, i, fresh, i, d);
    }
    if (variant.resize) pop = variant.resize(pop);
    const archiveSize = variant.archiveSize(pop.n);
    if (archive.length > archiveSize) {
      const keep = rng.permutation(archive.length).subarray(0, archiveSize).sort();
      archive = Array.from(keep, (i) => archive[i]);
    }
  };
}
