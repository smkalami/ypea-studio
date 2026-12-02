// The worked examples, in the two groups of the start page. The starter examples carry synthetic
// data, the line fit first, and are part of the app. The applications are application examples
// of the ypea documentation, with the same data and the same objective. Some of them are large,
// so each is fetched when its card is used, and the cards read their names and descriptions from
// a short list (examples/applications.ts, compared with the project files by examples.spec.ts).

import { parseProject, type Project } from "../../engine/project.ts";
import { APPLICATIONS } from "../../examples/applications.ts";
import assignment from "../../examples/assignment.json";
import benchmark from "../../examples/benchmark.json";
import knapsack from "../../examples/knapsack.json";
import linefit from "../../examples/linefit.json";
import tsp from "../../examples/tsp.json";
import vrp from "../../examples/vrp.json";

export interface Example {
  name: string;
  description?: string;
  /** The project, checked. An application is fetched here, and a failure to fetch rejects. */
  load: () => Promise<Project>;
}

// one import for each file, so that the build makes one file of each
const FILES: Record<string, () => Promise<{ default: unknown }>> = {
  dispatch: () => import("../../examples/dispatch.json"),
  eil51: () => import("../../examples/eil51.json"),
  coloring: () => import("../../examples/coloring.json"),
  pid: () => import("../../examples/pid.json"),
  inventory: () => import("../../examples/inventory.json"),
  antenna: () => import("../../examples/antenna.json"),
  vrptw: () => import("../../examples/vrptw.json"),
};

const starters = [linefit, knapsack, tsp, vrp, assignment, benchmark].map(parseProject);

export const EXAMPLE_GROUPS: { title: string; text: string; examples: Example[] }[] = [
  {
    title: "Try an example",
    text: "Each example becomes a project of your own. Open one and press Run.",
    examples: starters.map((project) => ({ name: project.name, description: project.description, load: async () => project })),
  },
  {
    title: "Try an application",
    text: "Application examples of the ypea documentation, with the same data. Some of them run for up to a minute.",
    examples: APPLICATIONS.map(({ id, name, description }) => ({ name, description, load: async () => parseProject((await FILES[id]()).default) })),
  },
];
