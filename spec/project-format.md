# The project file

A project is one JSON file. It holds the whole definition of a problem: data, variables, objective, constraints, comparison values and run settings. The engine checks every field when it reads a file (`parseProject` in `engine/project.ts`), because a shared file is untrusted input. The worked examples in `examples/` are the reference files.

This is version 1 of the format. Parts marked **provisional** may still change before the public 1.0, and any change after that goes through a migration.

## Top level

| Field | Required | Meaning |
| --- | --- | --- |
| `format` | yes | Always `"ypea-studio-project"` |
| `version` | yes | `1` |
| `name` | yes | Shown in the project list |
| `description` | no | One or two sentences |
| `data` | no | Data tables (below) |
| `variables` | yes | At least one variable (below) |
| `functions` | no | Function definitions in limited Python syntax, shared by the objective and the constraints. One named `details` gives named results of a solution (`spec/language.md`, section 10) |
| `objective` | one of the two | `sense` (`"min"` or `"max"`), `source` (an expression that gives one number, see `spec/language.md`), optional `unit`, optional `builtin` (a function of a CEC suite, below) |
| `objectives` | one of the two | For several objectives, instead of `objective`: a list of 2 to 20, each with `name` (unique, not empty), `sense`, `source` and optional `unit` (below) |
| `constraints` | no | Each has `name`, `left`, `op` (`"<="`, `">="` or `"=="`), `right`, optional `unit`, for `==` an optional `tolerance` and `relative_tolerance`, and an optional `enabled` (below) |
| `constraint_handling` | no | How constrained solutions are compared: `"feasibility"` (the default when absent) or `"penalty"` (below) |
| `penalty` | no | With `"constraint_handling": "penalty"` only: the penalty coefficient, a number that is not negative. 1e6 when absent |
| `baseline` | no | The solution in use today: `label` and `solution` |
| `reference` | no | A known answer: optional `label`, and `objective` (a known optimum value), `solution`, or both. With several objectives, `front` instead of `objective` (below) |
| `ref_point` | no | With several objectives only: the reference point of the hypervolume, one number per objective, in the objectives' own units |
| `view` | no | How a solution is drawn (below) |
| `run` | yes | The first experiment: `method`, `settings`, `budget` (evaluations) and `seed` (0 to 4294967295), with an optional `name` |
| `experiments` | no | More experiments (below) |

A `solution` gives one value for every variable, keyed by its name. Each value must be a valid value of its variable (within bounds, a real permutation, and so on), and a file with an invalid one is refused.

Every name that an expression can use (data tables, data columns, variables) must be unique, start with a letter or underscore, and contain only letters, digits and underscores.

Units are labels only. Nothing is converted.

### A function of a CEC suite

`objective.builtin` names a function of the CEC 2017 or CEC 2022 suite, for example `{"suite": "cec2017", "function": 5}`, which the engine computes (`engine/cec.ts`, a port of ypea's `ypea.benchmarks` with the same order of operations) instead of `source`. `source` stays text and only says what is computed: the gallery writes the Python call, `ypea.benchmarks.cec2017_function(5, len(x))(x)`. The project must have exactly one variable, of type `real` with one dimension, whose length is a dimension at which ypea defines the function (`engine/cec_supported.ts`), and only the single `objective` can have `builtin`. The official data of the suite (shift vectors, rotation matrices and shuffle data) is not in the file: the app loads it when the function runs, from `web/src/cec/`, which holds the data of ypea's `ypea/benchmarks/data` with its notice. An exported script calls ypea's own `cec2017_function(f, d)` or `cec2022_function(f, d)`. The two agree to the last digits, not bit for bit, because ypea's rotation is a matrix product in BLAS: within 2e-15 of the size of the function's values for most functions and 2e-14 at most, as measured in `engine/cec.test.ts`.

### Several objectives

A project has `objective` for one objective, exactly as before, or `objectives` for two or more, never both. Each objective of the list is evaluated in its order, and the solver gets one row of values per candidate, as ypea's `Problem` with `n_obj` objectives and `sense` as a list. A candidate with any value that is not a finite number counts as the worst in every objective (the rule of one objective, applied to the row). Only a solver for multiple objectives (NSGA-II, NSGA-III, SPEA2, MOEA/D or MOPSO), Random Search, or a Sequence whose stages all solve several objectives runs such a project, and a solver for one objective refuses it, and the reverse. A local search needs one objective, so a project of several refuses one.

`reference.front` is a sample of the true Pareto front: a list of 1 to 10,000 points, each a list of one number per objective. GD, IGD, GD+ and IGD+ measure against it, and it gives the default reference point of the hypervolume. `reference.objective` is refused with several objectives. Without a front and without `ref_point`, there are no distances (GD, IGD, GD+ and IGD+), and the hypervolume is measured against a derived reference point: in each objective, the worst value of the feasible solutions with finite values plus 10% of their range (an objective with no range adds 10% of the size of its worst value, or 0.1 when that is 0). A run derives the point from its own front and keeps it with its result (`derivedRefPoint`), and an experiment derives one point from all its runs, so that they are measured alike. Without any feasible solution there is no hypervolume either.

The indicators follow ypea's experiment rule: every objective is turned into minimization; with a front, the objectives are scaled by the front's ideal and nadir points (an objective without range is not scaled) and the default reference point is 1.1 in every scaled objective; only feasible solutions with finite values count. The hypervolume is exact for 2 and 3 objectives and not given above 3, because ypea estimates it there with NumPy's own random generator.

## Data

Five kinds:

```json
{ "name": "items", "kind": "columns", "columns": [
    { "name": "weight", "unit": "kg", "values": [3, 7, 4] },
    { "name": "value", "unit": "$", "values": [40, 90, 55] } ] }

{ "name": "cost", "kind": "matrix", "unit": "$", "values": [[12, 30], [25, 14]] }
{ "name": "demand", "kind": "vector", "unit": "t", "values": [12, 30, 25] }
{ "name": "rate", "kind": "number", "unit": "1/year", "value": 0.05 }
{ "name": "cost", "kind": "tensor", "unit": "$", "shape": [2, 3, 2], "values": [4, 7, 5, 9, 6, 3, 8, 2, 7, 6, 3, 4] }
```

A vector is one named list of numbers, with at least one value. A number is one named constant. Both may have a `unit`. A vector is used by its name like a column (`demand[i]`, `len(demand)`, `sum(demand * x)`). A number is used by its name as a single decimal number (`rate * sum(x)`), so it cannot be a position or an argument of `range`. Every name of a table, column, vector, number and variable is different from all the others. A number counts as one data value toward the limit of 200,000.

A tensor is an array of 1 to 8 axes. `shape` gives the size of each axis, each a whole number of at least 1, and `values` holds every value in NumPy's order (row-major: the last axis changes fastest), so `cost[w, t, s]` is `values[(w * 3 + t) * 2 + s]` in the example. The count of `values` must be the product of `shape`, and that product counts toward the limit of 200,000. An expression uses it by its name with one position for each axis (`cost[w, t, s]`), or with fewer to take a table or a list (`cost[w]`), as `spec/language.md` (section 4) says. A tensor of one or two axes is used like a vector or a matrix. The app edits a tensor one table of its last two axes at a time, and reads and writes it as a CSV file with one row for each value: the positions of its axes, from 0, then the value. An exported script writes it as `np.array([...], dtype=float).reshape(2, 3, 2)`.

The tensor came without a new version of the format: it is a new kind, a file without one reads as before, and no field of an existing file changes its meaning. An engine from before it refuses a file that has one, with the message that names the kinds it knows.

Columns of one table have the same length, and an expression uses a column by its own name (`weight`). A matrix is used by the table name (`cost[i, j]`). A project may hold up to 200,000 data values.

A matrix may also say where its values come from: `"from": { "x": "x", "y": "y" }` names two columns of the project, the positions of the points, and the matrix then holds the straight-line distances between them, `sqrt(dx * dx + dy * dy)`. The app writes `values` again whenever the positions change, so `values` is always present and a reader that does not know `from` reads the matrix as it is.

## Variables

| `type` | Other fields | Decoded value | ypea type |
| --- | --- | --- | --- |
| `real` | `shape`, `lb`, `ub`, `unit` | Numbers within the bounds | `Real` |
| `integer` | `shape`, `lb`, `ub`, `unit` | Whole numbers within the bounds, both ends included | `Integer` |
| `binary` | `shape`, `unit` | 0 or 1 | `Binary` |
| `permutation` | `n` | An ordering of 0 to n - 1 | `Permutation` |
| `selection` | `n`, `k` | k different positions out of n, in order | `Selection` |
| `binary_selection` | `n`, `k` | n values of 0 or 1 with exactly k ones | `BinarySelection` |
| `partition` | `n`, `k` | k ordered groups (some may be empty) that share the positions 0 to n - 1. The app calls this type "Ordered groups". | `Partition` |
| `binary_partition` | `n`, `k` | A k by n table of 0 and 1, one row per group | `BinaryPartition` |
| `fixed_sum` | `shape`, `target`, `unit` | Non-negative numbers whose total is `target` | `FixedSum(axis=None)` |
| `fixed_row_sum` | `shape`, `target`, `unit` | A table in which every row adds up to `target` (one number, or one per row) | `FixedSum(axis=1)` |
| `fixed_column_sum` | `shape`, `target`, `unit` | A table in which every column adds up to `target` (one number, or one per column) | `FixedSum(axis=0)` |

`shape` is `[]` for one number, `[n]` for a list, `[rows, columns]` for a table, or up to 8 axes, such as `[8, 12, 4]`, as ypea's `Real`, `Integer`, `Binary` and `FixedSum` take any shape. `real`, `integer` and `binary` take 0 to 8 axes, `fixed_sum` 1 to 8, and the two row and column types need a table. Each size is a whole number of at least 1. `lb`, `ub` are one number or one per element, as one flat list in NumPy's order (row-major: the last axis changes fastest). One variable may use up to 100,000 values, the product of its shape, and all the variables of a project together decode to at most 200,000 values (a `binary_partition` decodes to `k` times `n`). The bounds of an `integer` are whole numbers of at most 2^53 - 1 in size, less than that apart, because the app holds whole numbers as 64-bit floats, which are exact only that far (ypea holds them as int64).

A variable of 3 or more axes is decoded in NumPy's order too: code k belongs to the element whose positions give k in that order, so `x[p, t, s]` of a variable of shape `[8, 12, 4]` is code `(p * 12 + t) * 4 + s` of the variable, as in ypea. A stored solution (the baseline, the reference solution, a run's best) holds its value as lists nested once for each axis, as NumPy's `tolist` gives them. An expression reads it as it reads a tensor of data (`spec/language.md`, section 4), and an exported script declares it as `Real("x", shape=(8, 12, 4), ...)`. Shapes of 3 or more axes came without a change of `version`: they only widen what a file may hold, so every earlier file reads as before. A reader that does not know them refuses such a file with a message about the shape, not with a wrong result.

Positions start at 0 everywhere.

**Ordered groups (`partition`).** The n items and k - 1 separators are put in one ordering. The separators cut it into k groups, and the order of the items inside each group is kept. This is the usual way to write the routes of several vehicles (each group is the route of one vehicle) or the jobs on several machines. `examples/vrp.json` is a vehicle routing problem written this way. `binary_partition` splits the items in the same way but gives only the group of each item, without the order.

## Constraints

A constraint holds when `left op right` holds. Three optional fields change how it is judged:

| Field | Value | Meaning |
| --- | --- | --- |
| `tolerance` | A number that is not negative. `==` only. 0 when absent. | A fixed amount, in the constraint's own unit, that the two sides may differ by |
| `relative_tolerance` | A number that is not negative. `==` only. 0 when absent. | A fraction of the size of the right side that the two sides may differ by, on top of `tolerance`. 0.01 is 1%. |
| `enabled` | `true` or `false`. `true` when absent. | `false` turns the constraint off without deleting it |

**The rule for `==`.** The constraint holds when

```
abs(left - right) <= tolerance + relative_tolerance * abs(right)
```

This is the rule of NumPy's `isclose`, with `tolerance` as its `atol` and `relative_tolerance` as its `rtol`. The engine computes the right-hand side first (the product, then the sum) and then compares, and an exported script does the same, so both give the same answer for the same numbers (`engine/constraints.ts`).

- Without both fields a `==` constraint is exact, which real-valued variables can rarely meet.
- On a right side of 0 the relative tolerance adds nothing, because the product is 0. That is the rule, not an error. Give such a constraint a `tolerance`, or write it with a right side that is not 0.
- A `==` constraint with a side that is not a finite number never holds.
- `<=` and `>=` have no tolerance, and a file that gives them one is refused.

```json
{ "name": "Blend total", "left": "sum(share * amount)", "op": "==", "right": "500", "unit": "kg",
  "tolerance": 0.5, "relative_tolerance": 0.001 }
```

This one holds when the total is within 0.5 + 0.001 * 500 = 1 kg of 500 kg.

**A constraint that is off** (`"enabled": false`) stays in the project with its text. Its text is still translated when a run or a candidate test is prepared, so a mistake in it is still reported. It is not checked in a run or when a candidate is tested: it adds nothing to the violation, it never makes a result infeasible, and it has no scale. A result, a report and an exported script name the constraints that were off, so that a result is not read as meeting a limit that was not applied.

**How constrained solutions are compared** (`constraint_handling`), as ypea's `Problem(constraints=..., penalty=...)`, with v the total scaled violation:

- `"feasibility"` (the default, and the meaning of a project without the field): the smaller v wins, and between equal violations the better objective value wins (Deb's rule). With several objectives this is constrained domination.
- `"penalty"`: solutions are compared by f + `penalty` * v first, with f turned into minimization and a value that is not a number counting as infinity, and then by v. With several objectives, Pareto dominance of the penalized objectives, with equal penalized objectives decided by v. The front of a run still keeps only what constrained domination keeps, as ypea's archive does.

Under `"penalty"` the best solution of a run may break a constraint. A run of one objective then also keeps `bestFeasible`, the best feasible solution by its objective value alone (null when no solution was feasible), with `feasibleTrace` (every improvement of it) and `history.bestFeasible` (its value at each checkpoint). Its status, its outcome in lists and the numbers of an experiment are of the best feasible solution, and its page and report show both. The app writes no field for `"feasibility"`, so that a project without the choice keeps its definition. An exported script passes `constraints="penalty", penalty=...` to `ypea.Problem`.

**In a result.** A run shows both sides of every constraint in its own unit. A broken constraint is described by the difference between its two sides in that unit, and by that difference as a percentage of the limit (the right side), which is left out when the limit is 0. A result lists every constraint of the project in `best.checks`, with a flag that says whether it was applied (`export/data.ts` describes the fields). Internally each violation is divided by a scale that is fixed once per run (`engine/constraints.ts`). The run records its scales, one for every constraint in the project's order, with `null` for a constraint that was off.

## View

A view tells the app how to draw a solution. Without one, a solution is shown as a table only. There are ten kinds:

```json
{ "kind": "route", "variable": "route", "x": "x", "y": "y" }
{ "kind": "routes", "variable": "routes", "x": "x", "y": "y", "depot": 0, "distance": "distance", "demand": "demand" }
{ "kind": "line", "x": "voltage", "y": "pressure", "expression": "offset + gain * voltage" }
{ "kind": "selection", "variable": "take", "size": "weight" }
{ "kind": "gantt", "variable": "order", "time": "time", "machine": "machine" }
{ "kind": "bins", "variable": "bins", "size": "size", "capacity": "capacity" }
{ "kind": "graph", "variable": "color", "adjacency": "adjacent" }
{ "kind": "weights", "variable": "weight" }
{ "kind": "assignment", "variable": "task", "cost": "cost" }
{ "kind": "facility", "variable": "open", "x": "site_x", "y": "site_y", "customer_x": "x", "customer_y": "y", "distance": "distance" }
```

- **`route`** draws a closed tour. `variable` is a `permutation`, and `x` and `y` are two data columns of the same length that hold the coordinates of every position. The optional `distance` is described below.
- **`routes`** draws several closed tours from one depot. `variable` is a `partition`, and every group that is not empty is one tour: from the depot through the items of the group, in their order, and back. `x` and `y` are two data columns of the same length that hold the coordinates of every node: the depot in row `depot`, and the items in the other rows, in their order. So item i is row i when i is below `depot`, and row i + 1 otherwise. With `"depot": 0`, item i is row i + 1. `depot` is a whole number from 0 to n, and the columns need at least n + 1 rows. Each tour has its own color, from a palette that people with color blindness can tell apart, and dashed lines are used only after the colors are used up. Its name stands beside its line, and a legend gives its number of stops. A stop is labeled with its row in the `x` and `y` columns, so with `"depot": 0` the depot is 0 and the items are 1 to n. The optional `demand` names a data column with one value for every item, in the order of the items, or one for every row of the `x` column, the depot included. With it the legend gives the load of each tour, the sum of the demand of its stops, in the unit of the column.
- **`distance`**, in a `route` or a `routes` view, is optional. It names a square `matrix` table with a row and a column for every row of the `x` column, in the same order (for `routes`, the depot included). With it the drawing gives the length of each tour as the table gives it, leg by leg, in the unit of the table. That is the length an objective built on the same table uses. Without it the drawing gives no length, because a length in straight lines between the points could disagree with the result.
- **`line`** draws the data points of two columns of the same length, and the curve that `expression` gives. The expression is written in the same language as the objective (`spec/language.md`), can use the same names, and must give a list with one value for each row of the `x` column (`buildCurve` in `engine/project.ts`).
- **`selection`** draws which items are chosen. `variable` is a list of `binary` values or a `binary_selection`. The optional `size` is a data column with one value for each item, which sets how large each item is drawn.
- **`gantt`** draws a job shop schedule. `variable` is a `permutation` of jobs times machines operations, and `time` and `machine` are two `matrix` tables of the same size, a row for each job and a column for each of its operations in order: how long the operation takes, and the machine it runs on, numbered from 0. Operation o belongs to job o // machines, and each time a job appears its next operation starts as early as its job and its machine allow (a semi-active schedule). Each machine is a row and each operation a bar in the color of its job, with the job's number where it fits. The makespan is a dashed line.
- **`bins`** draws the items of each group stacked as one bar. `variable` is a `partition`, a `binary_partition` or a `permutation`, and `size` is a data column with one value for every item. A `permutation` is packed by first fit: each item in its turn goes into the first group with room for it, and a new group opens when none has room. The `capacity` names a `number` of the data, drawn as a dashed line. It is optional, except with a `permutation`, and a group over it has a dashed outline. Empty groups are not drawn.
- **`graph`** draws a graph with a color for each node. `variable` is a list of `integer` values with one dimension, the color of each node, and `adjacency` names a square `matrix` table with a row and a column for every node: a value other than 0 joins the two nodes. An edge between two nodes of one color is a conflict, drawn bold and dashed. A color has its own color and its own shape, filled for colors 0 to 6, hollow for 7 to 13 and with a dot after that. The optional `x` and `y`, both or neither, are data columns with one value for every node that place the nodes. Without them the nodes stand on a circle in their order, node 0 at the top. Past 1,000 edges only the conflicts are drawn, and past 200 conflicts none: the legend counts them.
- **`weights`** draws the share of every value of a list in their sum, as bars in percent, with the equal share as a dashed line. `variable` is a `real` or `fixed_sum` variable with one dimension, whose values are not negative.
- **`assignment`** draws a grid of rows by columns. `variable` is a `permutation`, whose position i is row i and whose value is the column that row is given. The optional `cost` names a square `matrix` table with a row and a column for every position, whose values stand in the cells where they fit.
- **`facility`** draws sites and customers on a map. `variable` is a list of `binary` values, one for each site, 1 for an open site. `x` and `y` are data columns with one value for every site, and `customer_x` and `customer_y` two columns of the same length for the customers. Each customer is joined to its nearest open site. The optional `distance` names a `matrix` table with a row for every customer and a column for every site, which decides which site is nearest, as an objective built on it does. Without it the nearest site is the one in a straight line.

## Experiments

An experiment is a solver setup: a method, its settings, a budget and a seed. `run` is the first experiment, and it is the one that the command line runs. It may carry a `name`. A project may hold more of them in `experiments`:

```json
"experiments": [
  { "id": "de-20k", "name": "DE 20k", "method": "de", "settings": {}, "budget": 20000, "seed": 1 }
]
```

Each entry has an `id` (unique in the project, made of letters, digits, underscores and hyphens), a `name`, and the same four fields as `run`, checked in the same way. To run an experiment, run a copy of the project whose `run` is that entry.

**Names of settings.** `settings` uses the names of ypea's constructor arguments. ypea 1.0.0 renamed some of them, and a file written with the earlier names still opens: they are read as the new ones. These are PSO `wdamp` (now `w_damp`), `strategy` of Hill Climbing, VNS, ILS and GRASP (now `improvement`), GA `"selection": "roulettewheel"` (now `"roulette"`), BA `type` (now `variant`), BBO `mutation_prob` (now `mutation_rate`), CA `"selection": true` or `false` (now `"survival": "best"` or `"offspring"`) and IPOP-CMA-ES `incpopsize` (now `pop_size_factor`). The same holds for the runs and comparisons described next.

**The setting `space`.** From ypea 1.1.0 the setting `space` of GA, SA, NSGA-II, NSGA-III, SPEA2 and MOEA/D defaults to `"auto"`: the solver works on the values themselves when every variable is an ordering, a selection or a set of groups (and, for the last four, no setting of SBX or polynomial mutation differs from its default), and on the codes otherwise. Before, the default was `"encoded"`. A file without `space` follows the default of the engine that reads it, since a project file names no ypea release. A run or a comparison names its release in `versions.ypeaTested`, so one made with a release from 0.4.0 to before 1.1.0 is read with `"space": "encoded"` wherever it relied on the old default, in its own settings, in a local search and in the stages of a Sequence.

**The heuristic.** The solvers that build solutions step by step (GRASP, `as`, `acs` and `mmas`) take `"heuristic"` in `settings`: the name of a data item, or `1 / ` and that name, for example `"heuristic": "1 / distance"`. The item is a matrix, a vector or a column of `data`. Its values, or their reciprocals (1 / 0 is infinity), say how good each choice looks, larger being better, and must not be negative. They go to the first variable, in the order of `variables`, whose table has the item's shape: n x n for a `permutation` or `selection` of n items built by successor (the default `"pheromone": "successor"`), k x n for one built by position, n for a `binary_selection`, n x k for a `partition` or `binary_partition`, and the shape of the variable followed by the number of values for an `integer` or `binary` (components x values for one with one dimension). A name that is not in the data, or a shape that no variable takes, is refused before a run. `null`, or no `heuristic`, gives every choice the same value, as ypea's default `heuristic=None` does, so a file written before the setting existed reads as before. The exported script passes it as ypea's dictionary, for example `heuristic={"route": inverse(distance)}`, where `inverse` computes 1 / values with 1 / 0 as infinity.

**Starting from the baseline.** `"x0": "baseline"` in `settings` starts every run of the solver from the project's `baseline`, as ypea's `x0` does. Without it a run starts at random, and a file written before it existed reads as before. The baseline's values are turned into codes in [0, 1] as ypea's `Problem.encode` turns them, for every type of variable, and the codes take the place of the first random member of the first population: the solver draws one member fewer, so the rest of the run differs from a random start with the same seed. CMA-ES takes the codes as its initial mean and Nelder-Mead as the first corner of its first simplex. A restart is random, as in ypea. A run with `x0` and no `baseline` is refused. A real value, and a fixed sum, can come back from its codes one rounding step away from the value that was typed, in ypea as in the app, so the first candidate's objective can differ from the baseline's in the last digit. A run records `x0` with its other settings, and an exported script defines the baseline as `BASELINE` and passes `x0=BASELINE`. Results are not part of the project file. A file that carries them is described next.

**A local search (memetic run).** Every solver that ypea lets take one (all but `hill_climbing`, `tabu`, `vns`, `ils`, `grasp` and `sequence`) takes `"local_search"` in `settings`: `null` (off, the default), or another solver as `{"method": "hill_climbing", "settings": {"restart": false}}`. `"local_search_prob"` (0 to 1, default 0.1) is the chance that a new solution is improved, and `"local_search_nfe"` (a whole number, default 100) the most evaluations of one local search. As in ypea, one number is drawn for each new solution of every evaluation, the chosen ones are improved in order by a short run of the local search started from them, inside the run's budget, and a better solution takes the place of the one it started from. A local search cannot be a Sequence, nor have a local search of its own. The three settings are recorded only when given, so a file written before them reads as before. The exported script writes `local_search=ypea.HillClimbing(restart=False)` and the two numbers.

**A Sequence.** `"method": "sequence"` runs several solvers one after another as one run, as `ypea.Sequence` does. Its `settings` hold `"stages"`, a list of 1 to 20 solvers, each `{"method": ..., "settings": {...}}` with an optional `"share"` (a fraction of the budget: on every stage or on none, adding up to 1) and an optional `"max_iter"` (the stage's iteration limit). A stage may have a local search of its own, but not a Sequence or `x0`. `"x0": "baseline"` of the Sequence goes to its first stage. Each later stage starts from the best solutions of the stage before: as many as its `pop_size`, or the best one for a stage that keeps one solution or chooses its own size. A stage ends at its share, at its `max_iter`, where it stops by itself, or, without shares and when it is not the last, after ypea's default of 100 iterations. The last stage takes the rest of the budget. A run of a Sequence adds `stages` to its result: for each stage its number, `method`, `startNfe`, `startIteration`, `endNfe`, `endIteration` and `stopReason`. A Sequence is not a solver of its own and is not counted with them.

## A file of projects, with or without results

The app also writes and reads a second kind of file, which wraps project files:

```json
{ "format": "ypea-studio-projects", "version": 1,
  "projects": [ { "format": "ypea-studio-project", "...": "..." } ],
  "results": [ { "project": 0, "experiment": "", "curve": [14.2, 26.1], "file": { "format": "ypea-studio-result", "...": "..." } } ],
  "comparisons": [ { "project": 0, "finished": "2026-11-26T10:30:28.000Z", "versions": { "app": "0.1.0", "ypeaTested": "1.0.1" },
                     "definition": { "format": "ypea-studio-project", "...": "..." }, "experiments": [ "..." ] } ] }
```

- **`projects`** is a list of project files. "Download all projects" writes every project of the browser into it, without results.
- **`results`** and **`comparisons`** are optional. "Download the project with results" writes one project with both. A reader that does not know them still reads the projects.
- **A result** names its project by its position in `projects` and its experiment by its `id` (the empty text for `run`). `file` is a result file exactly as the app downloads one on its own (`export/data.ts`): the result, the project definition as it was when the run started, the versions and the finish time, which is required here. `curve` is optional: for a project that draws a fitted line, the line of the best solution, so that a reader does not have to compute it. `details` is optional too: for a project whose functions define `details` (`spec/language.md`, section 10), what it gave for the best solution, either `{"details": [{"name": "Overshoot (%)", "value": 1.3}, {"name": "Step response", "value": [0, 0.01]}]}` or `{"error": "...", "field": "details", "line": 12}`, where `line` counts the lines of the whole `functions` text. A number that is not finite is `null` there. `pinned` is optional, `true` or `false`, and says whether the user pinned that run. The app writes every run it keeps. A reader takes several results with the same experiment as its runs, oldest first, keeps all of them without dropping any, and numbers them after the runs it already keeps. A result carries no population: the population that a solver kept at the end of a run stays in the browser that ran it.
- **A comparison** names its project in the same way. `definition` is the project as it was when the comparison started (its own `run` is not used). Each entry of `experiments` has a `name`, a `setup` (`method`, `settings`, `budget`, `seed`, with the budget of the comparison), `"reference": true` when it is the Random Search that the comparison added, and `results`: one entry for each run, in any order, with `best` (`objective`, `feasible`), `evaluations` (`used`, `budget`), `history` (`nfe`, `best`), `trace` (`nfe`, `violation`, which may stop after the first entry with a violation of zero), `seed` (`base`, `runIndex`, `run`), `method` and `settings`. A project has at most one comparison.

Everything in such a file is untrusted and is checked when it is opened. Every project passes `parseProject`. Every result passes `parseResultFile` and the check that the app applies to a result it stored itself, and its experiment must exist in its project. For a comparison, the definition with every setup passes `parseProject`, and the runs pass `checkComparable` (`engine/compare.ts`): one budget, the stated solver and settings, distinct run indices, and seeds that follow from the base seed. One part that fails refuses the whole file. Results and comparisons go to the browser's store of results, never into the project.

**Runs in the browser.** On screen an experiment of this file is called a solver, and a comparison an experiment. The file keeps its names. The browser keeps the last runs of each solver (10 for now), each with a number that is unique in its project and never used again after a delete, the id of its solver, its finish time, its seed and the definition that produced it, and the population that the solver kept at the end of the run (for each member: its codes, its values by variable, its objective, its total scaled violation and its rank). A new run drops the oldest run that is not pinned beyond that number. A pinned run is never dropped, and it counts toward the 10. A population of more than 50,000 codes is kept only while its run is the newest. Runs are never sent to a server.

A number that is not finite cannot be written in JSON. The app leaves a result with such a best value out of the file and says so, because the file would not open again.

## Provisional parts

- **`run` in the examples.** The fixed method and budget of each worked example are chosen and checked at milestone 4. The values in the files today are placeholders.
- **Data columns are decimal numbers**, so a data column cannot be used as a position (`spec/language.md`, section 8).
- **Several permutations in one variable.** ypea has a `count` option for this. The format does not offer it.
