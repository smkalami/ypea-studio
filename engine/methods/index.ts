// The registry of methods. A method is added here when its parity test passes.

import { heuristicData } from "../construction.ts";
import type { Method, Settings, SettingValue, SolverValue } from "./common.ts";
import { abc } from "./abc.ts";
import { antColonySystem, antSystem, maxMinAntSystem } from "./aco.ts";
import { acor } from "./acor.ts";
import { ba } from "./ba.ts";
import { bbo } from "./bbo.ts";
import { ca } from "./ca.ts";
import { cmaes } from "./cmaes.ts";
import { de } from "./de.ts";
import { fa } from "./fa.ts";
import { ga } from "./ga.ts";
import { grasp } from "./grasp.ts";
import { hillClimbing } from "./hill_climbing.ts";
import { hs } from "./hs.ts";
import { ica } from "./ica.ts";
import { ils } from "./ils.ts";
import { ipopCmaes } from "./ipop_cmaes.ts";
import { iwo } from "./iwo.ts";
import { jade } from "./jade.ts";
import { lshade } from "./lshade.ts";
import { nelderMead } from "./nelder_mead.ts";
import { moead } from "./moead.ts";
import { mopso } from "./mopso.ts";
import { nsga2 } from "./nsga2.ts";
import { nsga3 } from "./nsga3.ts";
import { spea2 } from "./spea2.ts";
import { pso } from "./pso.ts";
import { random } from "./random.ts";
import { sa } from "./sa.ts";
import { isSolverValue, sequence } from "./sequence.ts";
import { shade } from "./shade.ts";
import { tabu } from "./tabu.ts";
import { tlbo } from "./tlbo.ts";
import { vns } from "./vns.ts";

export type { Method, ParamSpec, Settings, SettingValue, SolverValue } from "./common.ts";
export { searchSpace, withResolvedSpace } from "./common.ts";

export const METHODS: Record<string, Method> = Object.fromEntries([random, pso, de, jade, shade, lshade, ga, sa, cmaes, nelderMead, ica, tlbo, acor, bbo, fa, hs, iwo, hillClimbing, tabu, vns, ils, abc, ba, ca, grasp, ipopCmaes, antSystem, antColonySystem, maxMinAntSystem, nsga2, nsga3, spea2, moead, mopso, sequence].map((m) => [m.id, m]));

/** The solvers, without Sequence, which runs solvers one after another and is not a solver of its own. */
export const SOLVER_IDS = Object.keys(METHODS).filter((id) => id !== "sequence");

/**
 * `settings` with the names and values of ypea 1.0.0, from those of an earlier release (the method's
 * `renamed`), in their order. Settings that are new already, and unknown methods, are left as they are.
 */
export function renameSettings(methodId: string, settings: Settings): Settings {
  const renamed = Object.hasOwn(METHODS, methodId) ? METHODS[methodId].renamed : undefined;
  if (!renamed) return settings;
  return Object.fromEntries(Object.entries(settings).map(([key, value]) => {
    const [to, values] = Object.hasOwn(renamed, key) ? renamed[key] : [key];
    return [to, values && Object.hasOwn(values, String(value)) ? values[String(value)] : value];
  }));
}

/** The reverse of renameSettings, for a script that names a ypea release before 1.0.0. */
export function oldSettings(methodId: string, settings: Settings): Settings {
  const renamed = Object.entries(METHODS[methodId]?.renamed ?? {});
  return Object.fromEntries(Object.entries(settings).map(([key, value]) => {
    const [old, [, values]] = renamed.find(([, [to]]) => to === key) ?? [key, []];
    const back = Object.entries(values ?? {}).find(([, v]) => v === value)?.[0];
    // the old values of a boolean setting are keyed as text
    return [old, back === undefined ? value : back === "true" ? true : back === "false" ? false : back];
  }));
}

/** The method's defaults with the project's settings on top, checked against the declared specs. Old names are taken, as ypea takes them. */
export function resolveSettings(method: Method, given: Settings): Settings {
  const out: Settings = {};
  for (const [key, spec] of Object.entries(method.params)) out[key] = spec.default;
  for (const [key, value] of Object.entries(renameSettings(method.id, given))) {
    // ypea's x0, which every method takes. Kept only when given, so a run without it records nothing new.
    if (key === "x0") {
      if (value !== "baseline") throw new Error(`${method.name}: "x0" must be "baseline", or left out for a random start`);
      out[key] = value;
      continue;
    }
    // ypea's local_search, local_search_prob and local_search_nfe, which every population solver takes. Kept only when given, as x0.
    if (key === "local_search" || key === "local_search_prob" || key === "local_search_nfe") {
      if (method.memetic === false) throw new Error(`${method.name} takes no local search ("${key}")`);
      out[key] = checkMemetic(method, key, value);
      continue;
    }
    const spec = Object.hasOwn(method.params, key) ? method.params[key] : undefined;
    if (!spec) throw new Error(`${method.name} has no setting "${key}"`);
    const bad = (expected: string): never => {
      throw new Error(`${method.name}: "${key}" must be ${expected}`);
    };
    if (spec.kind === "boolean") {
      if (typeof value !== "boolean") bad("true or false");
    } else if (spec.kind === "choice") {
      if (typeof value !== "string" || !spec.options.includes(value)) bad(`one of ${spec.options.join(", ")}`);
    } else if (spec.kind === "stages") {
      out[key] = checkStages(method, value);
      continue;
    } else if (spec.kind === "heuristic") {
      if (value !== null && heuristicData(value) === undefined) bad(`the name of a data item, or 1 / that name, for example "1 / distance", or empty`);
    } else if (!(value === null && spec.nullable)) {
      const ok = typeof value === "number" && value >= spec.min && value <= spec.max && (!spec.integer || Number.isInteger(value));
      if (!ok) bad(`${spec.integer ? "a whole number" : "a number"} from ${spec.min} to ${spec.max}${spec.nullable ? ", or empty" : ""}`);
    }
    out[key] = value;
  }
  return out;
}

/** Another solver inside a setting, checked: a known solver that is not a Sequence, with settings that its own check takes. */
function checkSolver(where: string, value: unknown, allowed: (m: Method) => string | undefined): SolverValue {
  if (!isSolverValue(value) || Array.isArray(value.settings) || value.settings === null) throw new Error(`${where} must be a solver: {"method": ..., "settings": {...}}`);
  const method = Object.hasOwn(METHODS, value.method) ? METHODS[value.method] : undefined;
  if (!method) throw new Error(`${where}: unknown solver "${value.method}"`);
  const refused = allowed(method);
  if (refused) throw new Error(`${where}: ${refused}`);
  if (Object.hasOwn(value.settings, "x0")) throw new Error(`${where}: "x0" is not taken here`);
  // checked here, so that a wrong setting is said before a run
  resolveSettings(method, value.settings);
  return { method: value.method, settings: renameSettings(value.method, value.settings) };
}

function checkMemetic(method: Method, key: string, value: unknown): SettingValue {
  const where = `${method.name}: "${key}"`;
  if (key === "local_search_prob") {
    if (typeof value !== "number" || !(value >= 0 && value <= 1)) throw new Error(`${where} must be a number from 0 to 1`);
    return value;
  }
  if (key === "local_search_nfe") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1e9) throw new Error(`${where} must be a whole number from 1 to 1000000000`);
    return value;
  }
  if (value === null) return null;
  // nesting is not offered: a local search with a local search of its own, or a Sequence
  if (isSolverValue(value) && typeof value.settings === "object" && value.settings !== null && Object.hasOwn(value.settings, "local_search")) {
    throw new Error(`${where}: a local search cannot have a local search of its own`);
  }
  return checkSolver(where, value, (m) => (m.id === "sequence" ? "a Sequence cannot be a local search" : m.objectives === "multi" ? `${m.name} solves several objectives and cannot be a local search` : undefined));
}

/** The stages of a Sequence: at least one, no Sequence inside, and shares on every stage or on none, summing to 1. */
function checkStages(method: Method, value: unknown): SolverValue[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) throw new Error(`${method.name}: "stages" must be a list of 1 to 20 solvers`);
  const stages = value.map((stage, i) => {
    const where = `${method.name}: stage ${i}`;
    const checked = checkSolver(where, stage, (m) => (m.id === "sequence" ? "a Sequence cannot be a stage of a Sequence" : undefined));
    const { share, max_iter: maxIter } = stage as SolverValue;
    if (share !== undefined && !(typeof share === "number" && share >= 0 && share <= 1)) throw new Error(`${where}: "share" must be a number from 0 to 1`);
    if (maxIter !== undefined && !(typeof maxIter === "number" && Number.isInteger(maxIter) && maxIter >= 1 && maxIter <= 1e9)) throw new Error(`${where}: "max_iter" must be a whole number from 1 to 1000000000`);
    return { ...checked, ...(share !== undefined ? { share } : {}), ...(maxIter !== undefined ? { max_iter: maxIter } : {}) };
  });
  const shares = stages.filter((s) => s.share !== undefined);
  if (shares.length && shares.length < stages.length) throw new Error(`${method.name}: give "share" on every stage or on none`);
  // ypea's check: abs(sum(shares) - 1) < 1e-9, with Python's sum in order
  if (shares.length && !(Math.abs(shares.reduce((sum, s) => sum + s.share!, 0) - 1) < 1e-9)) throw new Error(`${method.name}: the shares of the stages must add up to 1`);
  // ypea's validate: the stages must all solve one objective or all several
  if (objectiveKind(method, { stages }) === "none") throw new Error(`${method.name}: the stages must all solve problems of one objective, or all problems of several objectives`);
  return stages;
}

/**
 * The problems a solver solves, ypea's attribute `objectives`: "single", "multi" or "both". A Sequence's comes from
 * its stages: "single" when they all solve one objective, "multi" when they all solve several, "both" when they all
 * solve either, and "none" when they mix. Without its stages, a Sequence counts as "both".
 */
export function objectiveKind(method: Method, settings?: Settings): "single" | "multi" | "both" | "none" {
  if (method.id !== "sequence" || !Array.isArray(settings?.stages)) return method.objectives ?? "single";
  const kinds = (settings.stages as SolverValue[]).map((s) => (Object.hasOwn(METHODS, s.method) ? METHODS[s.method].objectives ?? "single" : "single"));
  const single = kinds.every((k) => k !== "multi"), multi = kinds.every((k) => k !== "single");
  return single && multi ? "both" : single ? "single" : multi ? "multi" : "none";
}
