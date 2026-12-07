// CMA-ES with restarts and increasing population size, from ypea/algorithms/ipop_cmaes.py. Each run
// is the CMA-ES of cmaes.ts, so it follows ypea within a tolerance, like CMA-ES (owner decision 10).
// The restart criteria compare values that are only close with fixed thresholds, so a restart can
// come one iteration apart from ypea's, and the runs then part (ipop_cmaes.test.ts says how often).

import { cmaesRun } from "./cmaes.ts";
import { type Method, minKeys } from "./common.ts";

/** Python's round(): halves go to the even neighbor. */
const pyRound = (x: number) => {
  const f = Math.floor(x), d = x - f;
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
};

/** Range of the values. Equal values (also a plateau of infinities) have range 0, and a range that is not finite is infinite. */
const span = (values: number[]) => {
  if (values.every((v) => v === values[0])) return 0;
  const s = Math.max(...values) - Math.min(...values);
  return Number.isFinite(s) ? s : Infinity;
};

const tolerance = (value: number, help: string) => ({ kind: "number" as const, default: value, min: 0, max: 1e6, help });

export const ipopCmaes: Method = {
  id: "ipop_cmaes",
  name: "CMA-ES with Restarts and Increasing Population Size",
  ypea: "IPOPCMAES",
  autoPopSize: true,
  renamed: { incpopsize: ["pop_size_factor"] },
  suits: ["real"],
  params: {
    pop_size: {
      kind: "number", default: null, min: 2, max: 1e6, integer: true, nullable: true,
      help: "Number of samples per iteration (lambda) of the first run. Empty gives 4 + floor(3 ln n), with n the number of codes. Half of it are parents.",
    },
    sigma0: { kind: "number", default: 0.5, min: 1e-9, max: 1e6, help: "Initial step size of every run, in code units (the search space is [0, 1] per code)." },
    pop_size_factor: { kind: "number", default: 2, min: 1.000001, max: 100, help: "The population size is multiplied by this at each restart." },
    max_restarts: {
      kind: "number", default: null, min: 0, max: 1e6, integer: true, nullable: true,
      help: "Most restarts. When a restart is due after the last of them, the run stops. Empty means no limit.",
    },
    tol_fun: tolerance(1e-12, "Restart when the best values of the recent iterations and all values of this one lie within this range. 0 turns it off."),
    tol_hist_fun: tolerance(1e-12, "Restart when the best values of the recent iterations lie within this range. 0 turns it off."),
    tol_x: {
      kind: "number", default: null, min: 0, max: 1e6, nullable: true,
      help: "Restart when the step in every coordinate is below this. Empty gives 1e-12 times sigma0.",
    },
    max_condition: { kind: "number", default: 1e14, min: 1.000001, max: 1e300, help: "Restart when the condition number of the covariance matrix exceeds this." },
  },
  start(ctx) {
    const { evaluator: ev, dim: n } = ctx;
    const s = ctx.settings as Record<string, number | null>;
    const sigma0 = s.sigma0 as number;
    let lam = s.pop_size ?? 4 + Math.floor(3 * Math.log(n));
    let restarts = 0;
    // the run, its iterations, and the best values of its recent feasible iterations
    let run = cmaesRun(ctx, lam, Math.floor(lam / 2), sigma0, ctx.x0), gen = 0, hist: number[] = [];
    ctx.population = () => run.pop;

    /** The name of the restart criterion that holds for the current run, or null. */
    const stopCriterion = (): string | null => {
      if (gen === 0) return null;
      const { pop, sigma, C, pc, mean, B, D } = run;
      const L = 10 + Math.ceil((30 * n) / lam), recent = hist.slice(-L);
      // both need a full history, so a flat objective cannot double lambda every iteration
      if (recent.length >= L && pop.V.every((v) => v <= 0)) {
        if (span([...recent, ...minKeys(ev, pop)]) < (s.tol_fun as number)) return "tol_fun";
      }
      if (recent.length >= L && span(recent) < (s.tol_hist_fun as number)) return "tol_hist_fun";
      const tolX = s.tol_x ?? 1e-12 * sigma0;
      if (Array.from({ length: n }, (_, j) => sigma * Math.max(Math.sqrt(C[j * n + j]), Math.abs(pc[j]))).every((x) => x < tolX)) return "tol_x";
      const i = gen % n;
      if (mean.every((m, j) => m === m + 0.1 * sigma * D[i] * B[j * n + i])) return "no_effect_axis";
      if (mean.some((m, j) => m === m + 0.2 * sigma * Math.sqrt(C[j * n + j]))) return "no_effect_coord";
      const ratio = Math.max(...D) / Math.min(...D);
      if (ratio * ratio > (s.max_condition as number)) return "condition_cov";
      return null;
    };

    return () => {
      if (stopCriterion()) {
        // ypea's request_stop("max_restarts")
        if (s.max_restarts !== null && restarts >= s.max_restarts) return ctx.stop("max_restarts");
        restarts++;
        // grow by at least one, so a factor close to 1 still changes the run
        lam = Math.max(lam + 1, pyRound(lam * (s.pop_size_factor as number)));
        // only the first run starts at x0
        [run, gen, hist] = [cmaesRun(ctx, lam, Math.floor(lam / 2), sigma0, undefined), 0, []];
      }
      run.step(++gen);
      const pop = run.pop;
      if (pop.V.every((v) => v <= 0)) hist.push(Math.min(...minKeys(ev, pop)));
      else hist = [];
    };
  },
};
