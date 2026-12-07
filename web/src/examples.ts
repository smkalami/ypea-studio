// The worked examples, in the two groups of the start page. The starter examples carry synthetic
// data, the line fit first, and are part of the app. The applications are application examples
// of the ypea documentation, with the same objective and the same data, except the traveling salesman, whose cities Studio
// generates because TSPLIB states no license for eil51. Some of them are large,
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
  /** The name of its file, which a link can name: "#/example/knapsack". */
  id: string;
  name: string;
  description?: string;
  /** The project, checked. An application is fetched here, and a failure to fetch rejects. */
  load: () => Promise<Project>;
}

// one import for each file, so that the build makes one file of each
const FILES: Record<string, () => Promise<{ default: unknown }>> = {
  dispatch: () => import("../../examples/dispatch.json"),
  cities51: () => import("../../examples/cities51.json"),
  coloring: () => import("../../examples/coloring.json"),
  pid: () => import("../../examples/pid.json"),
  inventory: () => import("../../examples/inventory.json"),
  antenna: () => import("../../examples/antenna.json"),
  vrptw: () => import("../../examples/vrptw.json"),
};

const starters = Object.entries({ linefit, knapsack, tsp, vrp, assignment }).map(([id, file]) => ({ id, project: parseProject(file) }));
const asExample = ({ id, project }: { id: string; project: ReturnType<typeof parseProject> }): Example => ({ id, name: project.name, description: project.description, load: async () => project });

/** Examples that open only from a link (`#/example/<id>`), not from a card: the gallery of benchmark functions replaced this one on the start page. */
/** Earlier ids of examples, so that their old addresses still open them: eil51 became cities51 when its TSPLIB data went (2026-12-07). */
export const EXAMPLE_ALIASES: Record<string, string> = { eil51: "cities51" };

export const LINKED_EXAMPLES: Example[] = [asExample({ id: "benchmark", project: parseProject(benchmark) })];

export const EXAMPLE_GROUPS: { title: string; text: string; examples: Example[] }[] = [
  {
    title: "Try an Example",
    text: "Each example becomes a project of your own. Open one and press Run.",
    examples: starters.map(asExample),
  },
  {
    title: "Try an Application",
    text: "Application examples of the ypea documentation. Some of them run for up to a minute.",
    examples: APPLICATIONS.map(({ id, name, description }) => ({ id, name, description, load: async () => parseProject((await FILES[id]()).default) })),
  },
];
