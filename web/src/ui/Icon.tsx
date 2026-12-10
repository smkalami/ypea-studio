// The one icon wrapper. Every icon is an outline file in ../icons on the grid of Lucide, drawn
// with the color of the text around it. The files of Lucide are kept as downloaded. The types of
// variable (type-*) and the solvers (solver-*) are adapted from Lucide or drawn for this app in
// the same style: 24 by 24, a stroke of 2, round ends and joins.

const files = import.meta.glob<string>("../icons/*.svg", { query: "?raw", import: "default", eager: true });
/** The drawing inside each file, by the name of the file. */
const BODY: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, svg]) => [path.slice(path.lastIndexOf("/") + 1, -4), svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "")]),
);

export type IconName =
  | "arrow-down" | "arrow-up" | "blocks" | "book-open" | "check" | "chevron-down" | "chevron-left" | "chevron-right" | "circle-check" | "circle-exclamation-point" | "copy"
  | "download" | "github" | "info" | "loader-circle" | "menu" | "monitor" | "moon" | "pencil" | "pin" | "play" | "plus" | "square" | "sun" | "trash"
  | "triangle-exclamation-point" | "upload" | "x" | "undo-2" | "redo-2" | "rotate-ccw-clock"
  | "chart-column" | "file-text" | "flask-conical" | "list-checks" | "route" | "scale" | "search" | "sliders-horizontal" | "square-function"
  | "table" | "target" | "variable" | "list" | "layout-grid" | "wrench"
  // the products of the ecosystem page, neutral marks instead of the trademarks of Python and MATLAB
  | "app-window" | "package" | "square-sigma"
  // the types of the problem library
  | "truck" | "backpack" | "users" | "palette" | "chart-spline" | "boxes" | "factory" | "chart-pie" | "chart-gantt"
  | "network" | "server" | "chess-queen" | "waypoints" | "ship"
  // one for each type of variable and for each solver, by its id
  | "type-binary" | "type-binary_partition" | "type-binary_selection" | "type-fixed_column_sum" | "type-fixed_row_sum" | "type-fixed_sum"
  | "type-integer" | "type-partition" | "type-permutation" | "type-real" | "type-selection"
  | "solver-cmaes" | "solver-de" | "solver-ga" | "solver-hill_climbing" | "solver-ica" | "solver-ils" | "solver-jade" | "solver-lshade"
  | "solver-nelder_mead" | "solver-pso" | "solver-random" | "solver-sa" | "solver-shade" | "solver-tabu" | "solver-vns"
  | "solver-tlbo" | "solver-acor" | "solver-bbo" | "solver-fa" | "solver-hs" | "solver-iwo"
  | "solver-abc" | "solver-ba" | "solver-ca" | "solver-grasp" | "solver-ipop_cmaes"
  | "solver-as" | "solver-acs" | "solver-mmas" | "solver-sequence" | "solver-nsga2"
  | "solver-nsga3" | "solver-spea2" | "solver-moead" | "solver-mopso";

/** A decorative icon. The control it sits in carries the name. */
export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg
      className={`icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: BODY[name] ?? "" }}
    />
  );
}
