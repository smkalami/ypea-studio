// Test helpers shared by the method tests: compare a Studio run with the ypea trace of the
// same seeded run, stored in spec/parity/traces/ by spec/parity/make_cases.py.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseProject } from "../project.ts";
import { runProject } from "../run.ts";
import type { Method } from "./common.ts";
import { METHODS } from "./index.ts";

export interface Trace {
  ypea: string;
  project: unknown;
  /** The constraint scales the ypea run used. */
  scales: number[];
  nfe: number;
  traceNfe: number[];
  /** Objective values of the improvements. One that was not finite is the worst value, stored as the text "inf" or "-inf". */
  traceF: (number | "inf" | "-inf")[];
  /** Violations of the improvements. An infinite one is stored as the text "inf". */
  traceV: (number | "inf")[];
  bestCodes: number[];
  /** Under the rule "penalty" only: ypea's best_feasible (null when no solution was feasible) and its trace. */
  bestFeasibleCodes?: number[] | null;
  feasibleTraceNfe?: number[];
  feasibleTraceF?: (number | "inf" | "-inf")[];
}

export function readTrace(name: string): Trace {
  return JSON.parse(readFileSync(new URL(`../../spec/parity/traces/${name}.json`, import.meta.url), "utf8"));
}

/** Runs the trace's project with `method`, which need not be in the registry yet. */
export function runTrace(trace: Trace, method: Method) {
  METHODS[method.id] = method;
  return runProject(parseProject(structuredClone(trace.project)), { scales: trace.scales });
}

/**
 * Level 3 parity, exact form: the same evaluations find the same improvements with the same
 * values, bit for bit, and the run ends on the same best position.
 */
export function assertSameTrace(name: string, method: Method): void {
  const trace = readTrace(name), result = runTrace(trace, method);
  assert.equal(result.evaluations.used, trace.nfe, "evaluations used");
  const number = (v: number | "inf" | "-inf") => (v === "inf" ? Infinity : v === "-inf" ? -Infinity : v);
  const violation = (i: number) => number(trace.traceV[i]);
  const first = result.trace.nfe.findIndex((n, i) =>
    n !== trace.traceNfe[i] || result.trace.objective[i] !== number(trace.traceF[i]) || result.trace.violation[i] !== violation(i));
  assert.equal(first, -1, first < 0 ? "" :
    `${name}: improvement ${first} differs. Studio found ${result.trace.objective[first]} (violation ${result.trace.violation[first]}) at evaluation ${result.trace.nfe[first]}, ` +
    `ypea found ${trace.traceF[first]} (violation ${trace.traceV[first]}) at evaluation ${trace.traceNfe[first]} (${trace.traceNfe.length} improvements in all)`);
  assert.equal(result.trace.nfe.length, trace.traceNfe.length, "number of improvements");
  assert.deepEqual(result.best.codes, trace.bestCodes, "best position");
  if (trace.bestFeasibleCodes === undefined) return;
  if (!("bestFeasible" in result) || result.bestFeasible === undefined) throw new Error(`${name}: the run kept no best feasible solution`);
  assert.deepEqual(result.bestFeasible?.codes ?? null, trace.bestFeasibleCodes, "best feasible position");
  assert.deepEqual(result.feasibleTrace!.nfe, trace.feasibleTraceNfe, "evaluations of the best feasible improvements");
  assert.deepEqual(result.feasibleTrace!.objective, trace.feasibleTraceF!.map(number), "values of the best feasible improvements");
}

/** A ypea trace of a run with several objectives: the front's exact log and the final front. */
export interface FrontTrace extends Omit<Trace, "traceF" | "bestCodes"> {
  traceF: (number | "inf" | "-inf")[][];
  traceRemoved: number[];
  frontCodes: number[][];
  frontF: (number | "inf" | "-inf")[][];
}

const number = (v: number | "inf" | "-inf") => (v === "inf" ? Infinity : v === "-inf" ? -Infinity : v);

/**
 * Level 3 parity with several objectives, exact form: every solution entered the front at the same evaluation with
 * the same values and violation, left it at the same evaluation, and the final front is the same, row by row.
 */
export function assertSameFront(name: string, method: Method): void {
  const trace = readTrace(name) as unknown as FrontTrace, result = runTrace(trace as unknown as Trace, method);
  if (!("front" in result)) throw new Error(`${name}: the run gave no front`);
  assert.equal(result.evaluations.used, trace.nfe, "evaluations used");
  const t = result.trace;
  const first = t.nfe.findIndex((n, i) =>
    n !== trace.traceNfe[i] || t.violation[i] !== number(trace.traceV[i] as number | "inf") || t.removed[i] !== trace.traceRemoved[i]
    || t.objectives[i].some((f, k) => f !== number(trace.traceF[i][k])));
  assert.equal(first, -1, first < 0 ? "" :
    `${name}: entry ${first} of the front's trace differs. Studio: ${t.objectives[first]} at ${t.nfe[first]}, left at ${t.removed[first]}; ` +
    `ypea: ${trace.traceF[first]} at ${trace.traceNfe[first]}, left at ${trace.traceRemoved[first]} (${trace.traceNfe.length} entries in all)`);
  assert.equal(t.nfe.length, trace.traceNfe.length, "number of entries");
  assert.deepEqual(result.front.codes, trace.frontCodes, "the final front's codes");
  assert.deepEqual(result.front.objectives, trace.frontF.map((r) => r.map(number)), "the final front's values");
}

/**
 * Level 3 parity with several objectives, close form (owner decision 60): the same solutions entered and left the
 * front at the same evaluations, and every value agrees within `bound` relative. Returns the largest relative
 * difference found, so that a test can report it.
 */
export function assertCloseFront(name: string, method: Method, bound: number): number {
  const trace = readTrace(name) as unknown as FrontTrace, result = runTrace(trace as unknown as Trace, method);
  if (!("front" in result)) throw new Error(`${name}: the run gave no front`);
  assert.equal(result.evaluations.used, trace.nfe, "evaluations used");
  assert.deepEqual(result.trace.nfe, trace.traceNfe, `${name}: the evaluations at which solutions entered the front`);
  assert.deepEqual(result.trace.removed, trace.traceRemoved, `${name}: the evaluations at which they left it`);
  // relative to the largest magnitude of each objective in the run (owner decision 60), so that a value near 0 is not held to more
  const scale = result.trace.objectives[0]?.map((_, k) => Math.max(...result.trace.objectives.map((row, i) => Math.max(Math.abs(row[k]), Math.abs(number(trace.traceF[i][k]))))));
  let worst = 0;
  result.trace.objectives.forEach((row, i) => row.forEach((f, k) => {
    const g = number(trace.traceF[i][k]), d = f === g ? 0 : Math.abs(f - g) / scale[k];
    worst = Math.max(worst, d);
    assert.ok(d <= bound, `${name}: entry ${i}, objective ${k}: ypea ${g}, Studio ${f}, relative difference ${d}`);
  }));
  return worst;
}
