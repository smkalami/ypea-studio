// The problem library on the start page: the ten generators of the engine, each with its icon and
// one sentence on what it decides, and the project a generator gives with the solver the app
// suggests for its variables (suggest.ts). No browser code.

import { type Generator, GENERATORS } from "../../engine/generators.ts";
import type { Project } from "../../engine/project.ts";
import { suggest } from "./suggest.ts";
import type { IconName } from "./ui/Icon.tsx";

export interface ProblemType {
  generator: Generator;
  icon: IconName;
  /** What it decides, in one sentence. */
  line: string;
}

const ABOUT: Record<string, Omit<ProblemType, "generator">> = {
  tsp: { icon: "route", line: "The order in which to visit cities on one round trip." },
  vrp: { icon: "truck", line: "Which customers each vehicle serves, and in what order." },
  knapsack: { icon: "backpack", line: "Which items to carry within a weight limit." },
  assignment: { icon: "users", line: "Which task each worker gets, one each." },
  coloring: { icon: "palette", line: "A color for each node, unlike its neighbors." },
  curve_fit: { icon: "chart-spline", line: "The parameters of a model that fits readings." },
  bin_packing: { icon: "boxes", line: "Which bin each item goes into, using few bins." },
  facility_location: { icon: "factory", line: "Which sites to open to serve customers." },
  portfolio: { icon: "chart-pie", line: "How to split a budget over assets for low risk." },
  job_shop: { icon: "chart-gantt", line: "The order of operations on machines, to finish early." },
};

export const PROBLEM_TYPES: ProblemType[] = GENERATORS.map((generator) => ({ generator, ...ABOUT[generator.id] }));

/** The project of a generator, with the suggested solver as its first experiment. Throws a message for the user when the sizes are refused. */
export function generatedProject(generator: Generator, size: Record<string, number>, seed: number): Project {
  const made = generator.make(size, seed);
  const { method, settings, budget } = suggest(made.variables);
  return { ...made, run: { method, settings: { ...settings }, budget, seed: 1 } };
}
