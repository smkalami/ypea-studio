// The classic ant colony solvers for discrete variables, from ypea/algorithms/aco.py: Ant System,
// Ant Colony System and MAX-MIN Ant System on the shared base AntColony. Each iteration the ants
// build solutions step by step (engine/construction.ts), choosing with probability proportional
// to tau^alpha eta^beta, where tau is the pheromone trail and eta the heuristic.
//
// A deposit is 1 / f while every value so far is positive and there are no constraints, and
// otherwise 1 / (1 + rank) among the colony and the best so far. A power whose exponent is not
// 0, 0.5, 1 or 2 (beta of Ant System is 5) goes through `**`, which can differ from NumPy's in
// the last digit (measured on 800,000 values). Without a heuristic every eta is
// 1 and the power is exact.

import { Construction, type ConstructionOptions } from "../construction.ts";
import type { Population } from "../evaluator.ts";
import { argsort, type Context, concat, type Method, type ParamSpec, ranks, take } from "./common.ts";
import { constructionParams, heuristicParam } from "./grasp.ts";

/** x ** b as NumPy computes an array to a scalar power, with its exact cases. */
function power(x: number, b: number): number {
  if (b === 1) return x;
  if (b === 2) return x * x;
  if (b === 0) return 1;
  if (b === 0.5) return Math.sqrt(x);
  return x ** b;
}

const num = (value: number, min: number, max: number, help: string, extra: Partial<Extract<ParamSpec, { kind: "number" }>> = {}): ParamSpec =>
  ({ kind: "number", default: value, min, max, help, ...extra });

/** The settings of ypea's AntColony, with each solver's defaults. */
function colonyParams(beta: number, rho: number, popSize: number | null): Record<string, ParamSpec> {
  return {
    pop_size: num(popSize as number, 1, 1e6, popSize === null
      ? "Number of ants. Empty: the number of choices one ant makes (the cities of a tour, for example)."
      : "Number of ants.", { integer: true, nullable: true }),
    alpha: num(1, 0, 100, "Weight of the pheromone trail in a choice."),
    beta: num(beta, 0, 100, "Weight of the heuristic in a choice."),
    rho: num(rho, 1e-9, 1, "Evaporation rate of the trails."),
    heuristic: heuristicParam("Larger is better, so give a distance or a cost as 1 / it."),
    ...constructionParams,
    tau0: num(null as unknown as number, 1e-12, 1e12, "The first trail. Empty: from the greedy solution, by the rule of each solver.", { nullable: true }),
  };
}

/** The state and helpers of ypea's AntColony. `startTrail` turns the quality of the start into the first trail. */
class Colony {
  readonly cons: Construction;
  readonly eta: Float64Array[];
  tau: Float64Array[] = [];
  readonly m: number;
  ranked: boolean;
  ref: number;
  t0: number;
  pop: Population;
  private readonly ctx: Context;
  private readonly alpha: number;

  constructor(ctx: Context, name: string, startTrail: (q: number, colony: Colony) => number) {
    this.ctx = ctx;
    const s = ctx.settings, ev = ctx.evaluator;
    this.alpha = s.alpha as number;
    this.cons = new Construction(ev.problem.variables, s as unknown as ConstructionOptions, name);
    this.eta = this.cons.heuristic(ctx.heuristic).map((e) => e.map((x) => power(x, s.beta as number)));
    this.m = (s.pop_size as number | null) || this.cons.steps;
    // the greedy solution, then x0
    let start = ev.evaluate(this.cons.build(this.eta, 1, ctx.rng, 1));
    const seed = ctx.x0 ? ev.evaluate(ctx.x0.slice()) : undefined;
    if (seed) start = concat(start, seed);
    let any = false;
    for (let i = 0; i < start.n; i++) {
      if (this.valid(start, i) && ev.problem.sign * start.F[i] <= 0) any = true;
      if (Number.isFinite(start.V[i]) && !Number.isFinite(start.F[i])) any = true;
    }
    this.ranked = ev.constrained || any;
    this.ref = Math.max(...this.quality(start));
    if (!(this.ref > 0)) [this.ranked, this.ref] = [true, 1];
    this.t0 = s.tau0 === null ? startTrail(this.ref, this) : (s.tau0 as number);
    this.tau = this.eta.map((e) => new Float64Array(e.length).fill(this.t0));
    if (seed) this.deposit(seed, this.quality(seed));
    this.pop = start;
  }

  private valid(pop: Population, i: number): boolean {
    return Number.isFinite(pop.V[i]) && Number.isFinite(pop.F[i]);
  }

  get best(): Population {
    const ev = this.ctx.evaluator;
    return { n: 1, X: ev.bestX!, F: Float64Array.of(ev.bestF), V: Float64Array.of(ev.bestV) };
  }

  /** ypea's quality(): 1 / f, or 1 / (1 + rank) among the rows and the best so far, and 0 for a row that is not valid. */
  quality(pop: Population): Float64Array {
    const ev = this.ctx.evaluator, sign = ev.problem.sign;
    if (!this.ranked) {
      let change = ev.constrained;
      for (let i = 0; i < pop.n; i++) {
        if (this.valid(pop, i) && sign * pop.F[i] <= 0) change = true;
        if (Number.isFinite(pop.V[i]) && !Number.isFinite(pop.F[i])) change = true;
      }
      if (change) {
        this.ranked = true;
        // 1 / f units to rank units, where the reference is worth 1
        for (const t of this.tau) for (let j = 0; j < t.length; j++) t[j] /= this.ref;
        if (this.tau.length > 0 && this.ctx.settings.tau0 === null) this.t0 /= this.ref;
        this.ref = 1;
      }
    }
    const r = this.ranked ? ranks(ev, concat(pop, this.best)) : undefined;
    return Float64Array.from({ length: pop.n }, (_, i) => (!this.valid(pop, i) ? 0 : r ? 1 / (1 + r[i]) : 1 / (sign * pop.F[i])));
  }

  bestQuality(): number {
    return this.quality(this.best)[0];
  }

  weights(): Float64Array[] {
    return this.tau.map((t, p) => {
      const e = this.eta[p];
      return Float64Array.from(t, (x, j) => (this.alpha === 1 ? x * e[j] : power(x, this.alpha) * e[j]));
    });
  }

  /** ypea's deposit(): each row adds its amount on every choice it made, row by row. */
  deposit(pop: Population, amounts: ArrayLike<number>): void {
    for (let i = 0; i < pop.n; i++) {
      this.cons.used(pop.X, i).forEach((idx, p) => {
        for (const e of idx) this.tau[p][e] += amounts[i];
      });
    }
  }

  evaporate(rho: number): void {
    const keep = 1 - rho;
    for (const t of this.tau) for (let j = 0; j < t.length; j++) t[j] *= keep;
  }

  colony(q0 = 0, onStep?: (part: number, idx: Int32Array) => void): Population {
    return this.ctx.evaluator.evaluate(this.cons.build(this.weights(), this.m, this.ctx.rng, q0, onStep));
  }

  /** t[idx] = f(t[idx]) as NumPy assigns: every new value from the old ones, so a choice made twice is updated once. */
  static update(t: Float64Array, idx: ArrayLike<number>, f: (x: number) => number): void {
    const next = Array.from(idx, (e) => f(t[e]));
    for (let k = 0; k < idx.length; k++) t[idx[k]] = next[k];
  }
}

const base = {
  suits: ["integer", "binary", "ordering"] as Method["suits"],
  discrete: true as const,
};

export const antSystem: Method = {
  id: "as",
  name: "Ant System",
  ypea: "AntSystem",
  autoPopSize: true,
  ...base,
  params: {
    ...colonyParams(5, 0.5, null),
    elitist: num(null as unknown as number, 1, 1e6, "Elitist ants: the best solution so far deposits this many times more (EAS). Empty for none.", { integer: true, nullable: true }),
    rank: num(null as unknown as number, 2, 1e6, "Rank-based deposit (AS_rank): only the best rank - 1 ants deposit, weighted by their rank, and the best so far deposits rank times. Empty for none.", { integer: true, nullable: true }),
    deposit_scale: num(1, 1e-9, 1e9, "Q: every deposit is multiplied by this."),
  },
  start(ctx) {
    const s = ctx.settings, rho = s.rho as number, Q = s.deposit_scale as number;
    const elitist = s.elitist as number | null, rank = s.rank as number | null;
    if (elitist !== null && rank !== null) throw new Error(`Ant System: use "elitist" or "rank", not both`);
    const c = new Colony(ctx, antSystem.name, (q, col) => {
      const t = rank !== null ? 0.5 * rank * (rank - 1) * q / rho : elitist !== null ? (elitist + col.m) * q / rho : col.m * q;
      return Q * t;
    });
    ctx.population = () => c.pop;
    return () => {
      const pop = c.colony();
      const q = c.quality(pop).map((x) => Q * x), qb = Q * c.bestQuality();
      c.evaporate(rho);
      if (rank !== null) {
        const top = argsort(ctx.evaluator, pop).subarray(0, rank - 1);
        c.deposit(take(pop, top, ctx.dim), Array.from(top, (i, k) => (rank - 1 - k) * q[i]));
        c.deposit(c.best, [rank * qb]);
      } else {
        c.deposit(pop, q);
        if (elitist !== null) c.deposit(c.best, [elitist * qb]);
      }
      c.pop = pop;
    };
  },
};

export const antColonySystem: Method = {
  id: "acs",
  name: "Ant Colony System",
  ypea: "AntColonySystem",
  autoPopSize: true,
  ...base,
  params: {
    ...colonyParams(2, 0.1, 10),
    xi: num(0.1, 0, 1, "Local evaporation: after each step a trail that an ant used moves this far toward the first trail."),
    q0: num(0.9, 0, 1, "Probability that a step takes the best choice instead of drawing one."),
  },
  start(ctx) {
    const s = ctx.settings, rho = s.rho as number, xi = s.xi as number, alpha = s.alpha as number;
    const c = new Colony(ctx, antColonySystem.name, (q, col) => q / col.cons.steps);
    ctx.population = () => c.pop;
    return () => {
      const w = c.weights();
      const local = (p: number, idx: Int32Array) => {
        const t = c.tau[p], wi = w[p], e = c.eta[p];
        Colony.update(t, idx, (x) => (1 - xi) * x + xi * c.t0);
        for (const j of idx) wi[j] = power(t[j], alpha) * e[j];
      };
      const pop = ctx.evaluator.evaluate(c.cons.build(w, c.m, ctx.rng, s.q0 as number, xi > 0 ? local : undefined));
      c.quality(pop); // may switch to ranks
      const qb = c.bestQuality();
      c.cons.used(c.best.X, 0).forEach((idx, p) => Colony.update(c.tau[p], idx, (x) => (1 - rho) * x + rho * qb));
      c.pop = pop;
    };
  },
};

export const maxMinAntSystem: Method = {
  id: "mmas",
  name: "MAX-MIN Ant System",
  ypea: "MaxMinAntSystem",
  autoPopSize: true,
  ...base,
  params: {
    ...colonyParams(2, 0.02, null),
    p_best: num(0.05, 1e-9, 1 - 1e-9, "Probability that a converged colony builds the best solution. It sets the lower limit of the trails."),
    schedule: {
      kind: "choice", default: "iteration", options: ["iteration", "best", "mixed"],
      help: "Which solution deposits. iteration: the best of the colony. best: the best so far. mixed: the best of the colony first, then the best so far more and more often.",
    },
    restart_after: num(250, 1, 1e9, "Iterations without a better solution before the trails are reset to the upper limit. Empty: never.", { integer: true, nullable: true }),
  },
  start(ctx) {
    const s = ctx.settings, rho = s.rho as number, pBest = s.p_best as number, schedule = s.schedule as string;
    const restartAfter = s.restart_after as number | null, ev = ctx.evaluator;
    const c = new Colony(ctx, maxMinAntSystem.name, (q) => q / rho);
    ctx.population = () => c.pop;
    let iter = 0, stall = 0;
    const useBest = () => {
      if (schedule !== "mixed") return schedule === "best";
      const every = iter <= 25 ? 0 : iter <= 75 ? 5 : iter <= 125 ? 3 : iter <= 250 ? 2 : 1;
      return every > 0 && iter % every === 0;
    };
    const limits = (): [number, number] => {
      const tauMax = c.bestQuality() / rho, n = c.cons.steps, avg = c.cons.choices;
      const pn = pBest ** (1 / n);
      const tauMin = avg > 1 ? tauMax * (1 - pn) / ((avg - 1) * pn) : tauMax;
      return [Math.min(tauMin, tauMax), tauMax];
    };
    return () => {
      iter++;
      const beforeF = ev.bestF, beforeV = ev.bestV;
      const pop = c.colony(), q = c.quality(pop);
      c.evaporate(rho);
      if (useBest()) c.deposit(c.best, [c.bestQuality()]);
      else {
        const i = argsort(ev, pop)[0];
        c.deposit(take(pop, [i], ctx.dim), [q[i]]);
      }
      const [lo, hi] = limits();
      for (const t of c.tau) for (let j = 0; j < t.length; j++) t[j] = Math.min(Math.max(t[j], lo), hi);
      stall = ev.better(ev.bestF, ev.bestV, beforeF, beforeV) ? 0 : stall + 1;
      if (restartAfter !== null && stall >= restartAfter) {
        for (const t of c.tau) t.fill(hi);
        stall = 0;
      }
      c.pop = pop;
    };
  },
};
