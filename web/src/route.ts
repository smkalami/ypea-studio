// The address of what is shown, kept after the "#" so that it works on any static host:
// "#/" is the start page, "#/project/<id>" a project, and "#/project/<id>/<page>" one page of its tree,
// such as "variables", "variable.2", "runs", "run/7" or "experiment.3". "#/example/<id>" opens a worked example as a new
// project. A solver is "solver/<its id>". The first solver's id is empty, so its address uses "~first", which no id can be
// (ids are letters, digits, "_" and "-"). A project lives in one browser, so its address opens only there.
//
// Inside the app, a kept experiment keeps the key of a comparison ("comparison.3", in "comparisons"), as the project file keeps
// its names, and a run's page is "run.7". Addresses of earlier versions still open: "comparisons", "comparison.3", "solver" and
// "solver/<id>/run/<n>", which names a run by its number inside its solver and is turned into its own page once the runs are read.

import { EXPERIMENT } from "./draft.ts";

export interface Route {
  /** The id of a worked example to open as a new project, for a link from the documentation. */
  example?: string;
  project?: string;
  /** The key of the selected page, as the workspace knows it. */
  part?: string;
}

const SOLVER = "solver";
/** The first setup in an address, in the place of its empty id. */
const FIRST_SETUP = "~first";

/** The route of a hash, or undefined when the hash is not an address of the app (the skip link's "#root", for example). */
export function parseRoute(hash: string): Route | undefined {
  if (hash === "" || hash === "#") return {};
  if (!hash.startsWith("#/")) return undefined;
  let pieces: string[];
  try {
    pieces = hash.slice(2).split("/").map(decodeURIComponent);
  } catch {
    return {};
  }
  const [kind, project, part, ...rest] = pieces;
  if (kind === "example" && project) return { example: project };
  if (kind !== "project" || !project) return {};
  if (part === SOLVER) return { project, part: EXPERIMENT + (rest[0] === FIRST_SETUP ? ["", ...rest.slice(1)] : rest).join("/") };
  if (part === "run" && rest.length === 1) return { project, part: `run.${rest[0]}` };
  if (part === "experiments") return { project, part: "comparisons" };
  if (part?.startsWith("experiment.")) return { project, part: `comparison.${part.slice("experiment.".length)}` };
  return part ? { project, part } : { project };
}

export function formatRoute({ example, project, part }: Route): string {
  if (example) return `#/example/${encodeURIComponent(example)}`;
  if (!project) return "#/";
  const tail = part === undefined ? "" : part.startsWith(EXPERIMENT)
    ? `/${SOLVER}/${part.slice(EXPERIMENT.length).split("/").map((piece, n) => (n === 0 && piece === "" ? FIRST_SETUP : encodeURIComponent(piece))).join("/")}`
    : /^run\.\d+$/.test(part) ? `/run/${part.slice(4)}`
    : part === "comparisons" ? "/experiments"
    : part.startsWith("comparison.") ? `/experiment.${encodeURIComponent(part.slice("comparison.".length))}`
    : `/${encodeURIComponent(part)}`;
  return `#/project/${encodeURIComponent(project)}${tail.replace(/\/$/, "")}`;
}
