// The registry of methods. A method is added here when its parity test passes.

import { heuristicData } from "../construction.ts";
import type { Method, Settings } from "./common.ts";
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
import { pso } from "./pso.ts";
import { random } from "./random.ts";
import { sa } from "./sa.ts";
import { shade } from "./shade.ts";
import { tabu } from "./tabu.ts";
import { tlbo } from "./tlbo.ts";
import { vns } from "./vns.ts";

export type { Method, ParamSpec, Settings, SettingValue } from "./common.ts";

export const METHODS: Record<string, Method> = Object.fromEntries([random, pso, de, jade, shade, lshade, ga, sa, cmaes, nelderMead, ica, tlbo, acor, bbo, fa, hs, iwo, hillClimbing, tabu, vns, ils, abc, ba, ca, grasp, ipopCmaes, antSystem, antColonySystem, maxMinAntSystem].map((m) => [m.id, m]));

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
    const spec = Object.hasOwn(method.params, key) ? method.params[key] : undefined;
    if (!spec) throw new Error(`${method.name} has no setting "${key}"`);
    const bad = (expected: string): never => {
      throw new Error(`${method.name}: "${key}" must be ${expected}`);
    };
    if (spec.kind === "boolean") {
      if (typeof value !== "boolean") bad("true or false");
    } else if (spec.kind === "choice") {
      if (typeof value !== "string" || !spec.options.includes(value)) bad(`one of ${spec.options.join(", ")}`);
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
