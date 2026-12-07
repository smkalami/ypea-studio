// Readable names of the solvers' settings, shown before the ypea key (owner's answer of 2026-12-06, audit item J2.4).
// The keys stay as they are in the engine, the project file, the exported script and the messages.
// A name for one solver only is keyed "<solver>.<key>", and wins over the plain key.

const NAMES: Record<string, string> = {
  // every solver: ypea's x0, the start from the project's baseline
  x0: "Starting solution",
  // every population solver: ypea's local_search, and Sequence's stages
  local_search: "Local search",
  local_search_prob: "Local search probability",
  local_search_nfe: "Evaluations per local search",
  stages: "Stages",
  pop_size: "Population size",
  "random.pop_size": "Candidates per step",
  "sa.pop_size": "Current solutions",
  "lshade.pop_size": "Initial population size",
  "cmaes.pop_size": "Samples per iteration (lambda)",
  // PSO
  w: "Initial inertia weight",
  w_damp: "Inertia damping",
  c1: "Personal acceleration coefficient",
  c2: "Global acceleration coefficient",
  w_final: "Final inertia weight",
  max_velocity: "Velocity limit",
  // DE and its adaptive forms
  base_vector: "Base vector",
  diff_vectors_count: "Difference vectors",
  crossover_method: "Crossover type",
  crossover_prob: "Crossover rate (CR)",
  "ga.crossover_prob": "Share made by crossover",
  beta_min: "Lowest scale factor (F)",
  beta_max: "Highest scale factor (F)",
  p_best_rate: "Share of best members (p)",
  c: "Adaptation rate (c)",
  archive: "Keep an archive",
  memory_size: "Memory size (H)",
  archive_rate: "Archive size factor",
  p_best_max: "Largest share of best members",
  min_pop_size: "Final population size",
  // GA and SA
  crossover_inflation: "Blend range (gamma)",
  mutation_prob: "Share made by mutation",
  mutation_rate: "Mutation rate",
  mutation_step_size: "Mutation step size",
  mutation_step_size_damp: "Step size damping",
  selection: "Parent selection",
  "sa.selection": "Choice among moves",
  selection_pressure: "Selection pressure",
  tournament_size: "Tournament size",
  space: "Work on",
  // NSGA-II, NSGA-III, SPEA2 and MOEA/D: ypea's SBX and polynomial mutation objects, one setting for each of their arguments
  ...Object.fromEntries(["nsga2", "nsga3", "spea2", "moead"].flatMap((id) => [
    [`${id}.crossover_eta`, "Crossover distribution index (eta)"], [`${id}.crossover_prob`, "Crossover rate"],
    [`${id}.mutation_eta`, "Mutation distribution index (eta)"], [`${id}.mutation_prob`, "Mutation rate per code"],
  ])),
  max_archive: "Largest front size",
  "nsga3.divisions": "Divisions (p)",
  "nsga3.divisions_inside": "Inside layer divisions",
  archive_size: "Archive size",
  "moead.pop_size": "Subproblems wanted",
  neighbors: "Neighborhood size (T)",
  decomposition: "Decomposition",
  theta: "Penalty factor (theta)",
  update: "Update",
  "mopso.pop_size": "Particles",
  "mopso.w": "Inertia weight",
  repository_size: "Repository size",
  "mopso.divisions": "Grid divisions",
  mutation_decay: "Mutation decay",
  max_sub_iter: "Steps per temperature",
  initial_temp: "Initial temperature",
  final_temp: "Final temperature",
  move_count: "Moves per solution",
  // CMA-ES and Nelder-Mead
  mu: "Parents (mu)",
  sigma0: "Initial step size (sigma)",
  reflection: "Reflection (rho)",
  expansion: "Expansion (chi)",
  contraction: "Contraction (gamma)",
  shrink: "Shrink (sigma)",
  initial_step: "Initial simplex size",
  restart_tol: "Restart size",
  // ICA
  empire_count: "Empires",
  assimilation_coeff: "Assimilation coefficient",
  revolution_prob: "Revolution probability",
  revolution_rate: "Revolution rate",
  revolution_step_size: "Revolution step size",
  revolution_step_size_damp: "Revolution step damping",
  zeta: "Colony weight (zeta)",
  competition: "Competition rule",
  // local search
  improvement: "Improvement",
  batch: "Neighbors per batch",
  step_min: "Smallest step",
  restart: "Restart at a local optimum",
  candidate_size: "Candidate size",
  real_moves: "Moves of decimal numbers",
  step: "First step",
  "tabu.step": "Step",
  tenure_min: "Shortest tabu tenure",
  tenure_max: "Longest tabu tenure",
  tabu_rule: "Tabu rule",
  inversion_attribute: "What a reversal makes tabu",
  aspiration: "Aspiration",
  variant: "Variant",
  k_max: "Largest shaking",
  shaking: "Shaking",
  strength: "Perturbation strength",
  perturbation: "Perturbation",
  acceptance: "Acceptance",
  restart_after: "Restart after",
  temperature: "Temperature (lsmc)",
  // ACOR, BBO, FA, HS and IWO (TLBO has only the population size)
  "tlbo.pop_size": "Class size",
  "acor.pop_size": "Archive size (k)",
  sample_count: "New solutions per iteration (m)",
  q: "Intensification (q)",
  "acor.zeta": "Deviation ratio (xi)",
  "bbo.pop_size": "Habitats",
  keep_rate: "Share kept (elitism)",
  "bbo.alpha": "Migration step (alpha)",
  "bbo.mutation_rate": "Mutation probability",
  "fa.pop_size": "Fireflies",
  gamma: "Light absorption (gamma)",
  beta_base: "Attraction at distance zero",
  "fa.alpha": "Randomization (alpha)",
  alpha_damp: "Randomization damping",
  delta: "Random step scale (delta)",
  m: "Distance exponent (m)",
  "hs.pop_size": "Harmony memory size (HMS)",
  new_count: "New harmonies per iteration",
  hmcr: "Memory consideration rate (HMCR)",
  par: "Pitch adjustment rate (PAR)",
  fret_width: "Initial bandwidth",
  fret_width_damp: "Bandwidth damping",
  "iwo.pop_size": "Largest population",
  initial_pop_size: "Initial population size",
  min_seed_count: "Fewest seeds",
  max_seed_count: "Most seeds",
  "iwo.step_size": "Initial dispersal",
  final_step_size: "Final dispersal",
  modulation_index: "Modulation index",
  fitness: "Seed count from",
  // ABC, BA, CA, GRASP and IPOP-CMA-ES
  "abc.pop_size": "Food sources (SN)",
  onlooker_count: "Onlooker bees",
  max_acceleration: "Largest factor (a)",
  trial_limit: "Abandonment limit",
  "abc.fitness": "Onlookers choose by",
  "ba.pop_size": "Scout bees",
  selected_site_ratio: "Selected site share",
  selected_site_bee_ratio: "Bees per selected site (share)",
  elite_site_ratio: "Elite site share",
  elite_site_bee_ratio: "Bees per elite site (multiple)",
  recruited_bee_ratio: "Recruited bees (share)",
  dance_radius: "Initial radius",
  dance_radius_damp: "Radius damping",
  neighborhood: "Recruit search",
  accept_rate: "Accepted share",
  influence_type: "Influence type",
  "ca.alpha": "Influence scale (alpha)",
  "ca.beta": "Step inside the interval (beta)",
  survival: "Survivors",
  "grasp.alpha": "Greediness (alpha)",
  pheromone: "Build orderings by",
  tour: "Closed tour",
  order: "Order of positions",
  "ipop_cmaes.pop_size": "First samples per iteration (lambda)",
  pop_size_factor: "Population growth",
  max_restarts: "Most restarts",
  tol_fun: "Value range tolerance",
  tol_hist_fun: "History range tolerance",
  tol_x: "Step tolerance",
  max_condition: "Largest condition number",
  // Ant System, Ant Colony System and MAX-MIN Ant System
  ...Object.fromEntries(["as", "acs", "mmas"].flatMap((id) => [
    [`${id}.pop_size`, "Ants"], [`${id}.alpha`, "Pheromone weight (alpha)"], [`${id}.beta`, "Heuristic weight (beta)"],
    [`${id}.restart_after`, "Reset after"],
  ])),
  heuristic: "Heuristic",
  rho: "Evaporation (rho)",
  tau0: "First trail (tau0)",
  elitist: "Elitist ants (e)",
  rank: "Ranked ants (w)",
  deposit_scale: "Deposit scale (Q)",
  xi: "Local evaporation (xi)",
  q0: "Best choice probability (q0)",
  p_best: "Convergence probability (p_best)",
  schedule: "Depositing ant",
};

/** The readable name of a setting of a solver, or undefined when it has none. */
export const settingName = (solver: string, key: string): string | undefined =>
  NAMES[`${solver}.${key}`] ?? (Object.hasOwn(NAMES, key) ? NAMES[key] : undefined);

/** Reads the value of a setting, as it is set or at its default. */
type Value = (key: string) => unknown;
type Rule = (value: Value) => string | undefined;

const bestFirst: Rule = (v) => (v("improvement") === "best" ? "Not used with best improvement, which tries every neighbor at once." : undefined);
const reduced: Rule = (v) => (v("variant") === "reduced" ? "Not used by the reduced variant, which has no local search." : undefined);

/** The tables of the solvers that build solutions step by step (construction.py). */
const construction: Record<string, Rule> = {
  tour: (v) => (v("pheromone") !== "successor" ? "Used only when orderings are built by successor." : undefined),
  order: (v) => (v("pheromone") !== "position" ? "Used only when orderings are built by position." : undefined),
};
const withHeuristic: Record<string, Rule> = { beta: (v) => (v("heuristic") === null ? "No effect without a heuristic, where every choice looks the same." : undefined) };

/**
 * Settings that the solver ignores under another setting's current value, with the reason. Only rules that were
 * read in the pinned ypea's source are here (pso.py, ga.py, local_search.py, vns.py, ils.py, ba.py, ca.py, grasp.py, aco.py and construction.py of ypea 1.0.1).
 */
const UNUSED: Record<string, Record<string, Rule>> = {
  pso: { w_damp: (v) => (typeof v("w_final") === "number" ? "Not used while a final inertia weight is set." : undefined) },
  ga: {
    selection_pressure: (v) => (v("selection") !== "roulette" ? "Used only by roulette wheel selection." : undefined),
    tournament_size: (v) => (v("selection") !== "tournament" ? "Used only by tournament selection." : undefined),
  },
  hill_climbing: { batch: bestFirst },
  vns: { improvement: reduced, batch: (v) => reduced(v) ?? bestFirst(v), step_min: reduced },
  ils: {
    batch: bestFirst,
    restart_after: (v) => (v("acceptance") !== "restart" ? "Used only with restart acceptance." : undefined),
    temperature: (v) => (v("acceptance") !== "lsmc" ? "Used only with lsmc acceptance." : undefined),
  },
  ba: {
    ...Object.fromEntries(["selected_site_ratio", "selected_site_bee_ratio", "elite_site_ratio", "elite_site_bee_ratio", "neighborhood"]
      .map((key) => [key, ((v) => (v("variant") !== "standard" ? "Used only by the standard variant." : undefined)) as Rule])),
    recruited_bee_ratio: (v) => (v("variant") !== "probabilistic" ? "Used only by the probabilistic variant." : undefined),
  },
  ca: { beta: (v) => (v("influence_type") !== 4 ? "Used only by influence type 4." : undefined) },
  grasp: { batch: bestFirst, ...construction },
  as: { ...construction, ...withHeuristic },
  acs: { ...construction, ...withHeuristic },
  mmas: { ...construction, ...withHeuristic },
};

/** Why a setting is not used under the current values of the others, or undefined when it is used. */
export const unusedSetting = (solver: string, key: string, value: Value): string | undefined =>
  Object.hasOwn(UNUSED, solver) && Object.hasOwn(UNUSED[solver], key) ? UNUSED[solver][key](value) : undefined;
