// The one short line of each example's card on the start page, keyed by the example's id (examples.ts), in plain
// words: what it decides. The owner found the full descriptions too much for a first look (2026-12-06). The full
// description stays the project's own and is on its Overview once opened. A plain module, so that a test can read it.

export const CARD_LINES: Record<string, string> = {
  linefit: "Fit a line to sensor readings",
  knapsack: "Pack the most valuable items under a weight limit",
  tsp: "The shortest round trip through 30 cities",
  vrp: "Routes for 4 vans and 15 customers",
  assignment: "Give 8 workers one task each at the lowest cost",
  dispatch: "Share 1263 MW among 6 power units at least cost",
  eil51: "The shortest tour of 51 cities, best known 426",
  coloring: "Color a 6 by 6 chessboard with 7 colors",
  pid: "Tune the three gains of a PID controller",
  inventory: "Reorder rules for a warehouse and four shops",
  antenna: "Switch antenna elements for the lowest side lobe",
  vrptw: "Routes for 25 customers with time windows",
};
