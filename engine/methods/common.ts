// What every method shares: its declaration, its context, and the helpers that mirror the
// helpers of ypea's Algorithm base class (algorithm.py). Each method is written from its ypea
// source with the same draws in the same order and the same order of arithmetic, because a
// seeded Python run must follow the app.

import type { Heuristic } from "../construction.ts";
import type { Evaluator, Population } from "../evaluator.ts";
import { npSum } from "../numpy.ts";
import { penalized } from "../pareto.ts";
import type { Rng } from "../rng.ts";

/**
 * Another solver inside a setting: the local search of a memetic run (`local_search`), or one stage of a
 * Sequence (`stages`). A stage may also have its share of the budget and its iteration limit.
 */
export interface SolverValue {
  method: string;
  settings: Settings;
  /** A stage's fraction of the run's budget (ypea's `shares`, one per stage, summing to 1). */
  share?: number;
  /** A stage's iteration limit (ypea's max_iter of the stage's algorithm). */
  max_iter?: number;
}
export type SettingValue = number | string | boolean | null | SolverValue | SolverValue[];
export type Settings = { [key: string]: SettingValue };

/** One setting of a method. Forms, checks and documentation are built from these. */
export type ParamSpec =
  | { kind: "number"; default: number | null; min: number; max: number; integer?: boolean; nullable?: boolean; help: string }
  | { kind: "choice"; default: string; options: string[]; help: string }
  | { kind: "boolean"; default: boolean; help: string }
  /** A data item of the project, or 1 / it, as the text "1 / distance" (construction.ts, resolveHeuristic). Null for none. */
  | { kind: "heuristic"; default: null; help: string }
  /** The stages of a Sequence: solvers run one after another. */
  | { kind: "stages"; default: SolverValue[]; help: string };

export type VariableKind = "real" | "integer" | "binary" | "ordering";

export interface Context {
  rng: Rng;
  evaluator: Evaluator;
  /** Number of codes per solution. */
  dim: number;
  /** The method's settings: its defaults with the project's values on top, already checked. */
  settings: Settings;
  /**
   * ypea's max_nfe of this solver: the run's budget, or in a stage of a Sequence (and in the local search
   * of a memetic run) the stage's own allowance. Null for a stage that has none.
   */
  maxNfe: number | null;
  /** ypea's _nfe0: the evaluations already used when this solver started, 0 for a run and the count at its start for a stage or a local search. */
  nfe0: number;
  /** ypea's max_iter: the iteration limit of a stage, or null for none. A run of a solver alone has none. */
  maxIter: number | null;
  /** ypea's self.iter: the iteration under way, counted by the driver before each call of iterate() (0 in start()). */
  iter: number;
  /** ypea's request_stop(): the run, or the stage, ends after this iteration. */
  stop: (reason: string) => void;
  /**
   * Set by the method in start(): what it keeps as ypea's self.pop, read once after the run for
   * the explorer of the population. It only reads, so it changes no draw and no result.
   */
  population?: () => Population;
  /**
   * ypea's x0: the codes of k starting solutions, k rows of `dim` one after another (the project's baseline,
   * or what the stage before handed on in a Sequence), or undefined for a random start.
   */
  x0?: Float64Array;
  /** The table of the setting "heuristic" of the solvers that build solutions (construction.ts), or undefined without one. */
  heuristic?: Heuristic;
  /** The reason given to stop(), or null while the solver goes on. */
  stopped: string | null;
  /**
   * The context of another solver inside this run, a stage of a Sequence or the local search of a memetic run:
   * the method `id` with its settings checked, the same generator and problem, `evaluator` for its evaluations,
   * and no limits until the caller sets them.
   */
  child: (id: string, settings: Settings, evaluator: Evaluator) => Context;
  /** The method this context runs. */
  method: Method;
  /** Set by a Sequence in start(): its stages as they ran (ypea's Result.extra["stages"]). */
  stages?: () => StageLog[];
}

/** One stage of a Sequence as it ran: where it started and ended in evaluations and iterations, and why it ended. */
export interface StageLog {
  stage: number;
  method: string;
  startNfe: number;
  startIteration: number;
  endNfe?: number;
  endIteration?: number;
  stopReason?: string | null;
}

export interface Method {
  id: string;
  name: string;
  /** The ypea class this method must match. */
  ypea: string;
  /** Kinds of variables the method suits. For others the app shows a note. */
  suits: VariableKind[];
  /** The method builds discrete solutions and refuses decimal numbers and fixed sums (checkConstruction), as GRASP does. */
  discrete?: true;
  /** ypea's class attribute `objectives`: "multi" for the solvers of several objectives only, "both" for either. One objective when absent. */
  objectives?: "multi" | "both";
  /** False where ypea's class attribute `memetic` is False: the single-solution methods and Sequence take no local_search. */
  memetic?: false;
  /** ypea's auto_pop_size: the method chooses its own population size, so a Sequence hands it the one best solution. */
  autoPopSize?: true;
  params: Record<string, ParamSpec>;
  /** ypea arguments that take two settings as one pair, for example tenure=(tenure_min, tenure_max). */
  pairs?: Record<string, [string, string]>;
  /**
   * ypea arguments that take an operator object built from settings: the argument, then the class (under ypea)
   * and each of its arguments with the setting it comes from, for example
   * crossover=ypea.operators.SBX(eta=crossover_eta, prob=crossover_prob).
   */
  objects?: Record<string, [string, Record<string, string>]>;
  /**
   * Settings that ypea 1.0.0 renamed, as its class attribute `renamed` of 1.0 (1.1.0 dropped it with the old names): the old name, then the new
   * name and, where the values changed too, the new value of each old one (keyed by the old value as
   * text). Old files and stored runs are read with the new names (renameSettings), and a script for an
   * earlier ypea release writes the old ones (oldSettings).
   */
  renamed?: Record<string, [string, Record<string, SettingValue>?]>;
  /** ypea's initialize(): evaluates the first population. Returns ypea's iterate(). */
  start(ctx: Context): () => void;
}

/** ypea's ORDERING_TYPES: the types for which the setting space "auto" chooses the native operators. */
const ORDERING_TYPES = ["permutation", "selection", "binary_selection", "partition", "binary_partition"];

/**
 * The search space of a run, ypea's resolve_space: the setting `space` when it is "encoded" or "native". With
 * "auto" (ypea's default from 1.1.0), "encoded" when a setting of an operator object differs from its default,
 * because a script then writes that object and ypea takes an operator on the codes as asking for the codes, and
 * otherwise "native" exactly when every variable is an ordering, selection or partition type. `settings` may
 * leave out settings at their defaults. `types` are the types of the project's variables, in any order.
 */
export function searchSpace(method: Method, settings: Settings, types: readonly string[]): "encoded" | "native" {
  const space = settings.space ?? method.params.space?.default;
  if (space === "encoded" || space === "native") return space;
  const changed = Object.values(method.objects ?? {}).some(([, args]) => Object.values(args).some((key) => settings[key] !== undefined && settings[key] !== method.params[key].default));
  return !changed && types.length > 0 && types.every((t) => ORDERING_TYPES.includes(t)) ? "native" : "encoded";
}

/**
 * `settings` with `space` set to the space it resolves to on variables of these types, for a method that has the
 * setting. Two setups compared this way differ in `space` only when they search different spaces, so "auto" and
 * "encoded" on decimal numbers are the same.
 */
export function withResolvedSpace(method: Method | undefined, settings: Settings, types: readonly string[]): Settings {
  return method?.params.space ? { ...settings, space: searchSpace(method, settings, types) } : settings;
}

export const popSize: Extract<ParamSpec, { kind: "number" }> = {
  kind: "number", default: 100, min: 1, max: 1e6, integer: true, help: "Number of candidates per iteration.",
};

/** ypea's random_population(): n rows of uniform codes, drawn row by row, then evaluated. */
export function randomPopulation(ctx: Context, n: number): Population {
  return ctx.evaluator.evaluate(ctx.rng.fill(new Float64Array(n * ctx.dim)));
}

/**
 * ypea's initial_population(): the x0 row first, then n - 1 random rows, so a start from x0
 * draws one row fewer. Without x0 it draws what randomPopulation draws. Restarts stay random.
 */
export function initialPopulation(ctx: Context, n: number): Population {
  if (!ctx.x0) return randomPopulation(ctx, n);
  const k = ctx.x0.length / ctx.dim;
  if (k > n) throw new Error(`x0 has ${k} solutions, more than the ${n} of the initial population`);
  const X = new Float64Array(n * ctx.dim);
  X.set(ctx.x0);
  ctx.rng.fill(X.subarray(k * ctx.dim));
  return ctx.evaluator.evaluate(X);
}

/** ypea's iter_limit: max_iter, or 100 when no limit at all is set (only a stage of a Sequence can have none). */
export function iterLimit(ctx: Context): number | null {
  return ctx.maxIter ?? (ctx.maxNfe === null ? 100 : null);
}

/**
 * ypea's progress(): the share of the run used before the current iteration, from 0 to 1, the largest of
 * (nfe - nfe0) / max_nfe and (iter - 1) / (iteration limit - 1). In a stage or a local search both count
 * from its own start, as in ypea 1.0.1.
 */
export function progress(ctx: Context): number {
  const parts: number[] = [];
  if (ctx.maxNfe !== null) parts.push((ctx.evaluator.nfe - ctx.nfe0) / ctx.maxNfe);
  const limit = iterLimit(ctx);
  if (limit !== null) parts.push((ctx.iter - 1) / Math.max(limit - 1, 1));
  return parts.length ? Math.min(Math.max(...parts), 1) : 0;
}

/**
 * ypea's argsort(): indices from best to worst by the project's rule, Deb's rule by default (the violation, then
 * the objective) or the rule "penalty" (the penalized objective, then the violation). Stable, so ties keep their order.
 */
export function argsort(ev: Evaluator, pop: Population): Int32Array {
  const { sign, penalty } = ev.problem, index = Int32Array.from({ length: pop.n }, (_, i) => i);
  if (penalty === null) return index.sort((i, j) => pop.V[i] - pop.V[j] || sign * pop.F[i] - sign * pop.F[j] || i - j);
  const p = penaltyKeys(ev, pop);
  return index.sort((i, j) => p[i] - p[j] || pop.V[i] - pop.V[j] || i - j);
}

/** The primary keys of ypea's rule "penalty": sign * f + penalty * v, NaN counting as infinity. */
function penaltyKeys(ev: Evaluator, pop: Population): Float64Array {
  const { sign, penalty } = ev.problem;
  return Float64Array.from({ length: pop.n }, (_, i) => penalized(sign * pop.F[i], pop.V[i], penalty!));
}

/** ypea's ranks(): 0 for the best solution, and solutions with equal keys share the lowest rank. */
export function ranks(ev: Evaluator, pop: Population): Float64Array {
  const order = argsort(ev, pop), out = new Float64Array(pop.n);
  // the keys of the rule: (violation, objective) or (penalized objective, violation)
  const p = ev.problem.penalty === null ? pop.F : penaltyKeys(ev, pop);
  let first = 0;
  order.forEach((i, k) => {
    const prev = order[k - 1];
    if (k > 0 && !(pop.V[i] === pop.V[prev] && p[i] === p[prev])) first = k;
    out[i] = first;
  });
  return out;
}

/**
 * ypea's selection_probs(): p proportional to exp(-pressure * r), with r the rank scaled to
 * [0, 1]. Math.exp can differ from NumPy's exp in the last digit, so a draw that lands
 * within one unit in the last place of a boundary can pick a different index.
 */
export function selectionProbs(ev: Evaluator, pop: Population, pressure = 1): Float64Array {
  const p = ranks(ev, pop).map((r) => Math.exp(-pressure * (r / Math.max(pop.n - 1, 1))));
  const total = npSum(p);
  return p.map((x) => x / total);
}

/** ypea's min_keys(): objective values turned into "smaller is better". */
export function minKeys(ev: Evaluator, pop: Population): Float64Array {
  return pop.F.map((f) => ev.problem.sign * f);
}

/** ypea's planned_iterations(): the expected number of iterations, from whichever limit binds first. */
export function plannedIterations(ctx: Context, evalsPerIteration: number): number {
  const limit = iterLimit(ctx), limits = limit === null ? [] : [limit];
  if (ctx.maxNfe !== null) limits.push(Math.ceil(ctx.maxNfe / Math.max(evalsPerIteration, 1)));
  return limits.length ? Math.max(Math.min(...limits), 1) : 100;
}

/** The rows `index` of a population, copied (ypea's pop[index]). */
export function take(pop: Population, index: ArrayLike<number>, dim: number): Population {
  const n = index.length, X = new Float64Array(n * dim), F = new Float64Array(n), V = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    X.set(pop.X.subarray(index[k] * dim, (index[k] + 1) * dim), k * dim);
    F[k] = pop.F[index[k]];
    V[k] = pop.V[index[k]];
  }
  return { n, X, F, V };
}

/** Populations joined in order (ypea's Population.concat). */
export function concat(...pops: Population[]): Population {
  const join = (key: "X" | "F" | "V") => {
    const out = new Float64Array(pops.reduce((s, p) => s + p[key].length, 0));
    let k = 0;
    for (const p of pops) {
      out.set(p[key], k);
      k += p[key].length;
    }
    return out;
  };
  return { n: pops.reduce((s, p) => s + p.n, 0), X: join("X"), F: join("F"), V: join("V") };
}

/** Copies row `from` of `source` over row `to` of `target` (one row of ypea's Population.replace). */
export function copyRow(target: Population, to: number, source: Population, from: number, dim: number): void {
  target.X.set(source.X.subarray(from * dim, (from + 1) * dim), to * dim);
  target.F[to] = source.F[from];
  target.V[to] = source.V[from];
}
