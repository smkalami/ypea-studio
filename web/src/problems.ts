// The problem library on the start page: the fifteen generators of the engine, each with its icon and
// one sentence on what it decides, and the project a generator gives with the solver the app
// suggests for its variables (suggest.ts). Each type also lists its known instances (examples/instances/),
// and a TSPLIB or CVRPLIB file becomes a project the same way. No browser code.

import { type Generated, type Generator, GENERATORS } from "../../engine/generators.ts";
import type { Project } from "../../engine/project.ts";
import { importStandard } from "../../engine/tsplib.ts";
import { INSTANCES } from "../../examples/instances/index.ts";
import type { InstanceRecord } from "../../examples/instances/record.ts";
import { suggestFor } from "./suggest.ts";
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
  qap: { icon: "network", line: "Which location each facility gets, for little traffic." },
  gap: { icon: "server", line: "Which machine each job runs on, within capacities." },
  nqueens: { icon: "chess-queen", line: "Queens on a board, none attacking another." },
  hub_location: { icon: "waypoints", line: "Which nodes become hubs, and the hub of each node." },
  transportation: { icon: "ship", line: "How much each source ships to each destination." },
};

export const PROBLEM_TYPES: ProblemType[] = GENERATORS.map((generator) => ({ generator, ...ABOUT[generator.id] }));

/** A project without a solver, with the suggested solver as its first experiment. */
export function withSolver(made: Generated): Project {
  const { method, settings, budget } = suggestFor(made);
  return { ...made, run: { method, settings: { ...settings }, budget, seed: 1 } };
}

/** The project of a generator. Throws a message for the user when the sizes are refused. */
export const generatedProject = (generator: Generator, size: Record<string, number>, seed: number, encoding?: string): Project => withSolver(generator.make(size, seed, encoding));

/** The known instances of a type, in the order of their list. */
export const instancesOf = (type: string): InstanceRecord[] => INSTANCES.filter((r) => r.type === type);

/** The project of a TSPLIB or CVRPLIB file, with at most one tour file. Throws a message for the user when a file is refused. */
export const importedProject = (files: { name: string; text: string }[]): Project => withSolver(importStandard(files));

/** The types whose files can be imported, with the words for the file. */
export const IMPORTS: Record<string, { label: string; accept: string; hint: string }> = {
  tsp: { label: "Import a TSPLIB File", accept: ".tsp,.tour", hint: "A .tsp file of TSPLIB (EUC_2D, CEIL_2D, ATT, GEO or EXPLICIT), with its .opt.tour if you have it." },
  vrp: { label: "Import a CVRPLIB File", accept: ".vrp", hint: "A .vrp file of CVRPLIB, with one depot at node 1." },
};
