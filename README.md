# YPEA Studio

YPEA Studio, by Yarpiz, is a free browser app in which a researcher or practitioner describes an optimization problem visually, gets a usable answer from one quick run, and can then compare methods, share the project, or continue in Python with the [`ypea`](https://pypi.org/project/ypea/) package.

- **The app:** https://ypea.yarpiz.com/
- **The documentation:** https://ypea.yarpiz.com/docs/

Everything runs in your browser. Nothing you type, import or compute is sent anywhere, and your projects are kept in the storage of your browser.

## What it does

- A workspace for one problem: data from CSV files, variables, an objective, constraints, helper functions, a drawing of the solution, and a test of a candidate by hand before any run.
- Thirteen worked examples. Six starter examples: calibration line fit, 0/1 knapsack, traveling salesman, vehicle routing, assignment and benchmark functions. Seven application examples of the ypea documentation, with the same data except the traveling salesman: economic dispatch, a traveling salesman tour of 51 generated cities (ypea uses TSPLIB's eil51, which can be imported), graph coloring, PID tuning, inventory control, an antenna array and vehicle routing with time windows.
- Eleven kinds of variables, from decimal numbers to orderings and ordered groups.
- Twenty-nine solvers: Random Search, Particle Swarm Optimization, Differential Evolution, JADE, SHADE, L-SHADE, Genetic Algorithm, Simulated Annealing, CMA-ES, Nelder-Mead, the Imperialist Competitive Algorithm, Teaching-Learning-Based Optimization, Ant Colony Optimization for Continuous Domains, Biogeography-based Optimization, the Firefly Algorithm, Harmony Search, Invasive Weed Optimization, the Cultural Algorithm, Artificial Bee Colony, the Bees Algorithm, IPOP-CMA-ES, Hill Climbing, Tabu Search, Variable Neighborhood Search, Iterated Local Search, GRASP, and the ant colony solvers Ant System, Ant Colony System and MAX-MIN Ant System.
- Experiments: a project keeps several solver setups, each with its own result. A comparison runs them several times with the same budget and describes the runs side by side, without naming a winner.
- Results that can be repeated: every run is seeded and stores the definition that produced it.
- Files to take away: the project with or without results, an HTML report, a Python script that repeats the run with `ypea`, results as CSV and JSON, and charts as SVG and PNG.

The documentation teaches the basics of optimization, explains each part, lists the limits, says how to cite the app, and holds the roadmap.

## Run it from the command line

The engine needs only Node 24 or newer. There is nothing to install.

```
node engine/cli.ts examples/linefit.json
node engine/cli.ts examples/knapsack.json --full
node --test
```

The same project file gives the same result every time, because every run is seeded.

## Work on the app

The web app is in `web/` and has its own dependencies:

```
cd web
npm ci
npm run dev            # the app on a local address, with the documentation at /docs/
npm test               # unit tests
npm run typecheck      # also checks the engine's types
npm run build          # the static site in web/dist: the app and the documentation
npm run check:browser  # builds, then drives the installed Chrome at the root and under a subpath
```

## Layout

| Folder | Contents |
| --- | --- |
| `engine/` | The TypeScript engine: project file, translator for the limited Python syntax, generator, evaluator, constraints, twenty-nine methods, command line runner |
| `spec/` | The project file format, the language rules, the generator specification, and the cases that real Python and ypea answer |
| `examples/` | The thirteen worked examples as project files, the scripts that write them, and data of the starter examples as CSV |
| `export/` | The Python script exporter, the printable report, results as CSV and JSON, and the figures |
| `web/` | The app and its guide: React with Vite, the engine in a Web Worker, projects in browser storage |

## Data of the application examples

The seven application examples are those of the ypea documentation. `examples/make_applications.ts` holds their numbers and writes the project files.

- **Economic dispatch.** Data: Z.-L. Gaing, IEEE Trans. Power Systems 18(3), 2003, 1187 to 1195, with the loss constant B00 = 0.0056 of the author's 2004 closure. As reprinted in open sources and checked against published solutions.
- **Traveling salesman, 51 cities.** ypea's example solves the TSPLIB instance eil51. TSPLIB states no license for its files, so Studio's example has 51 cities from its own seeded generator instead. The original eil51 can be imported from TSPLIB through File > Open.
- **Graph coloring.** The queen graph queen6_6 of the DIMACS coloring benchmarks, which is built from the positions of the squares. Its chromatic number is from the DIMACS graph coloring instances (M. Trick) and OEIS A088202.
- **Routing with time windows.** Data: M. M. Solomon, "Algorithms for the vehicle routing and scheduling problems with time window constraints," Operations Research 35(2), 1987, 254 to 265. The instance is the first 25 customers of C101.
- **Antenna array.** The best published value is from Goudos and Sahalos (2016).
- **PID tuning and inventory control** use no outside data. The random demand of the inventory example is drawn by `examples/make_demand.py`, with the seed of ypea's example.

## Author

YPEA was created and is maintained by Mostapha Kalami Heris ([ORCID](https://orcid.org/0000-0002-2425-3796), [Yarpiz](https://yarpiz.com/author/mostapha-kalami-heris)). Follow him on [GitHub](https://github.com/smkalami), [LinkedIn](https://linkedin.com/in/smkalami), [X](https://x.com/smkalami).

## License

MIT. See `LICENSE`.
