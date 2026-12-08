# The Python script exporter

`python.ts` turns a project and one result of that project into a single Python file. Running the file with the `ypea` package repeats the run of the app: the same solver, settings, budget and seed.

```ts
import { exportPython } from "./python.ts";

const script: string = exportPython(project, result);
```

- `project` is the definition the result was produced from (its snapshot).
- `result` is what `runProject` returned, or a stored copy of it. The exporter reads `method`, `settings`, `seed`, `scales`, `versions` and `evaluations` from it, and the objective values of `best`, `baseline` and `reference` when they are there. The `run` of the project is not read. `scales` must hold a positive number for every constraint that was on and `null` for every constraint that was off, in the order of the project.

The exporter has no dependencies and uses no Node or browser API, so the app can call it directly.

## What a script holds

1. A header: the app version, the ypea version the export was tested with, the Python version ypea needs, the install command, and how closely the Python run follows the app.
2. The data as NumPy float arrays (a column, a matrix or a vector), and each number of the data as a NumPy float (`np.float64`, so that division by zero and `sum` behave as in the app), with units as comments.
3. The user's functions, unchanged apart from the line ends.
4. The objective and both sides of every constraint as the user wrote them, with the variables taken from the solution (`offset = sol.offset`).
5. For a project with constraints: the list of constraints with the tolerance, the relative tolerance and the scale of each, the rule in one function (`gap`, the rule of `engine/constraints.ts` in the same order of arithmetic), and what ypea calls, which returns `(f, g)` with one `g = gap / scale` for each constraint. The scales are those of the result.
6. The constraints that were off in the app, as comments with their text. ypea does not get them. When every constraint was off, ypea gets the objective alone, as for a project without constraints.
7. `main()`: a note when the installed ypea is not the release the script names, the variables as ypea variables, the problem (with `constraint_scaling=False` when there are constraints and the release is 0.7.0 or later, because the scales of the script are the app's and ypea must not scale again), the solver with every setting of the result (two settings that ypea takes as one pair, such as the tenure of Tabu Search, are written as that pair), `max_nfe` as the budget, the seed as `ypea.StudioRng(ypea.derive_seed(base_seed, run_index))`, and the lines that print the result: the status, the objective, every variable, both sides of every constraint that was on (computed again in Python), the names of the constraints that were off, the named results of the function `details` when the project has one (called with `best.<name>` for each of its parameters, and printed as Python prints each value), the evaluations used, and the baseline and reference values of the app. A broken constraint is printed with its breach, in the words of `breach` in `report.ts`: the difference between the two sides in the constraint's unit, and as a percentage of the limit unless the limit is 0. Python prints these two numbers with six and three significant digits in its own notation.
8. The `ops` functions (the text of `spec/language/ops.py` without its pointer to the language document), made inside a function so that they live only in `ops`. They come last, after the problem, and `ops` is made at the top level before the guard of `main()`, so the file also works when it is imported. The function takes `locals` from `builtins`, because a name of the data may hide it.

**Several objectives.** For a project with `objectives`, the objective function returns a list with one value per objective, the problem gets `n_obj` and `sense` as a list, and NSGA-II, NSGA-III, SPEA2 and MOEA/D get their SBX and polynomial mutation as `ypea.operators.SBX` and `ypea.operators.PolynomialMutation` objects (NSGA-III's two layers of reference points, `divisions` and `divisions_inside` in the app, are written as `divisions=(p, q)`) (left out when the run works on the values themselves, with `space="native"`, where ypea refuses them, or with `"auto"` on a problem of orderings alone, where ypea would take them as asking for the codes). `main()` prints the front (one row per solution, in ypea's order), the evaluations used, and the indicators with `ypea.indicators` by the rule of `engine/indicators.ts`: the true front and the reference point of the project when it has them, the hypervolume for up to 3 objectives. These four match the app bit for bit when both distribution indices are 0, and MOPSO when `mutation_decay` is 0 or 5. With other settings a power such as `u ** (1 / 21)` can differ in the last digit: the same solutions enter and leave the front, and the values agree to the last digits (the bounds are in `engine/methods/<id>.test.ts`). An experiment of several objectives is not exported yet.

With the environment variable `YPEA_STUDIO_JSON` set, a script prints one more line at the end: `result.to_dict()` of ypea as JSON, with every digit. The tests read that line.

## What the exporter guarantees

**The same run.** For every solver except CMA-ES, IPOP-CMA-ES and FA, the script finds the same improvements at the same evaluations and ends on the same solution as the app, bit for bit. For CMA-ES the best value so far agrees within the bounds of `engine/methods/cmaes.test.ts` (a relative 1e-10 at 500 evaluations, 1e-8 at 1000, 1e-6 at 2000). Beyond 2000 evaluations no bound is set, and the tests only report the difference. IPOP-CMA-ES runs CMA-ES again at each restart and agrees within the bounds of `engine/methods/ipop_cmaes.test.ts` (1e-10 at 500 evaluations, 1e-8 at 1000, 1e-5 at 2000). Its restarts came at the same evaluations as in ypea in 40 of 40 measured runs. For FA, whose attraction uses `exp`, it agrees within the bounds of `engine/methods/fa.test.ts` (a relative 2e-15 at 500 evaluations, 2e-14 at 1000, 3e-14 at 2000, 4e-14 at 3000) (`engine/methods/fa.test.ts`). A project that uses `ops.exp`, `ops.log`, `ops.sin`, `ops.cos`, `ops.tan`, `ops.dot`, a power other than 2, or `** 2` of a single number can differ in the last digit (`spec/language.md`, section 7), and the header of every script says so.

**No text of a project runs as code unless it is a code field.** A project file and a stored result may come from a stranger.

- Names, labels, descriptions and units are written only as a comment of one line, with every control character and line end replaced by a space, or as an escaped string literal.
- Numbers are written only when they are finite numbers, and names only when they are made of letters, digits and underscores.
- The solver class comes from the engine's list of solvers, and the settings pass the same checks as in a run.
- The code fields (functions, objective, constraint sides) are written as code, after `parseProject` and `buildProblem` have accepted the project. `exportPython` calls both and throws when either refuses.

**The six built-ins keep their meaning.** Nothing at the top level of a script is named `sum`, `min`, `max`, `abs`, `len` or `range`. The code that the exporter adds calls only `print`, `len`, `range`, `abs` and `float`, which no table, column, variable or function of a project can be named after. The script's own names (`objective`, `main`, `json` and so on) get an underscore added when the project already uses them.

## Tests

```
node --test "export/*.test.ts"
```

`python.test.ts` has two groups:

- Plain tests, which need only Node: the script of every file in `examples/` equals the stored one in `expected/`, hostile text ends up only in comments and string literals, invalid projects and results are refused, and every variable type and kind of setting is written correctly.
- Tests that run the scripts in real Python and compare them with the app: every example, every run in `spec/parity/methods/*.json` (tolerances and constraints that are off among them), and special cases (every variable type, a second run of an experiment, hostile text, clashing names, expressions with comments, broken constraints). They take about 25 seconds.

The second group needs the project's `.venv` folder with the pinned ypea (`YPEA_TESTED` in `engine/run.ts`). Create it once in the project folder:

```
python -m venv .venv
.venv/Scripts/python -m pip install ypea==1.1.0      (Windows)
.venv/bin/python -m pip install ypea==1.1.0          (elsewhere)
```

Without it, or with another ypea version in it, these tests are skipped and each one says why.

To run them with another Python that has the pinned ypea, for example the oldest version that ypea supports, name it in `YPEA_PYTHON`:

```
YPEA_PYTHON=<path of that python> node --test export/python.test.ts
```

## Stored files

Two kinds of file here are written by a command, not by hand:

- `ops_py.ts` is a copy of `spec/language/ops.py` as a TypeScript string, because the exporter cannot read files in a browser. A test fails when the two differ.
- `expected/<example>.py` is the script of each file in `examples/`. A test fails when an example has no stored script or when its script changes.

Write them again with:

```
UPDATE_EXPECTED=1 node --test "export/*.test.ts"
```

Then read the changes before keeping them: a changed script is what a user will download.
