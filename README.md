# YPEA Studio

![YPEA: Yarpiz Evolutionary Algorithms](web/public/ypea-hero-1600x500.svg)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25031349.svg)](https://doi.org/10.5281/zenodo.25031349)

YPEA Studio, by Yarpiz, is a free browser app in which a researcher or practitioner describes an optimization problem visually, gets a usable answer from one quick run with any of 30+ metaheuristics, and can then compare methods, share the project, or continue in Python with the [`ypea`](https://pypi.org/project/ypea/) package.

- **The app:** https://ypea.yarpiz.com/
- **The documentation:** https://ypea.yarpiz.com/docs/

## The YPEA ecosystem

YPEA is a set of separate projects that share one design. Each has its own releases.

| Project | Links |
|---|---|
| YPEA for Python, the library | [GitHub](https://github.com/smkalami/ypea-python), [PyPI](https://pypi.org/project/ypea/), DOI [10.5281/zenodo.24744973](https://doi.org/10.5281/zenodo.24744973) |
| YPEA for MATLAB, the toolbox | [GitHub](https://github.com/smkalami/ypea), DOI [10.5281/zenodo.24840979](https://doi.org/10.5281/zenodo.24840979) |
| YPEA Studio, the browser app | [ypea.yarpiz.com](https://ypea.yarpiz.com/), [GitHub](https://github.com/smkalami/ypea-studio), DOI [10.5281/zenodo.25031349](https://doi.org/10.5281/zenodo.25031349) |
| Documentation for Python and MATLAB | [smkalami.github.io/ypea-docs](https://smkalami.github.io/ypea-docs/) |
| The paper on YPEA, a preprint | [PDF](https://zenodo.org/records/25450631/files/ypea-paper.pdf?download=1), DOI [10.5281/zenodo.25450630](https://doi.org/10.5281/zenodo.25450630) |

Each DOI covers all versions of its project.

Everything runs in your browser. Nothing you type, import or compute is sent anywhere, and your projects are kept in the storage of your browser.

## What it does

- A workspace for one problem, with a project explorer and a menu bar: data typed in a grid or imported from CSV files, variables, one objective or several, constraints, helper functions with snippets and a Try It box, a drawing of the solution, named details of a solution, and a test of a candidate by hand before any run.
- Twelve worked examples. Five starter examples: calibration line fit, 0/1 knapsack, traveling salesman, vehicle routing and assignment. Seven application examples of the ypea documentation, with the same data except the traveling salesman: economic dispatch, a traveling salesman tour of 51 generated cities (ypea uses TSPLIB's eil51, which can be imported), graph coloring, PID tuning, inventory control, an antenna array and vehicle routing with time windows.
- A problem library: generators for fifteen classic problem types, known instances from the literature, and the import of TSPLIB and CVRPLIB files.
- A gallery of every benchmark of `ypea`: 26 functions of one objective, with shift and rotation, 22 of several objectives (ZDT, DTLZ and WFG) with their true fronts, and seven engineering design problems.
- Eleven kinds of variables, from decimal numbers to orderings and ordered groups.
- Twenty-nine solvers: Random Search, Particle Swarm Optimization, Differential Evolution, JADE, SHADE, L-SHADE, Genetic Algorithm, Simulated Annealing, CMA-ES, Nelder-Mead, the Imperialist Competitive Algorithm, Teaching-Learning-Based Optimization, Ant Colony Optimization for Continuous Domains, Biogeography-based Optimization, the Firefly Algorithm, Harmony Search, Invasive Weed Optimization, the Cultural Algorithm, Artificial Bee Colony, the Bees Algorithm, IPOP-CMA-ES, Hill Climbing, Tabu Search, Variable Neighborhood Search, Iterated Local Search, GRASP, and the ant colony solvers Ant System, Ant Colony System and MAX-MIN Ant System. Sequence runs solvers in turn, and a local search can improve the new solutions of a population solver.
- Five solvers for several objectives: NSGA-II, NSGA-III, SPEA2, MOEA/D and MOPSO, with the front of each run and its quality indicators (hypervolume, spacing, GD, IGD, GD+ and IGD+).
- Solvers, runs and experiments: a project keeps several solvers, every run keeps the settings that made it, and an experiment runs the solvers many times with the same budget and describes the runs side by side with statistics and charts, with an optional Wilcoxon rank-sum test and without naming a winner.
- Results that can be repeated: every run is seeded and stores the definition that produced it.
- Files to take away: the project with or without results, the project as a folder, an HTML report, a Python script that repeats the run with `ypea`, results as CSV and JSON, and charts as SVG and PNG.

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
| `engine/` | The TypeScript engine: project file, translator for the limited Python syntax, generator, evaluator, constraints, quality indicators, thirty-five methods (twenty-nine for one objective, five for several, and Sequence), command line runner |
| `spec/` | The project file format, the language rules, the generator specification, and the cases that real Python and ypea answer |
| `examples/` | The twelve worked examples and the sphere benchmark as project files, the scripts that write them, and data of the starter examples as CSV |
| `export/` | The Python script exporter, the printable report, results as CSV and JSON, and the figures |
| `web/` | The app and its guide: React with Vite, the engine in a Web Worker, projects in browser storage |

## Data of the application examples

The seven application examples are those of the ypea documentation. `examples/make_applications.ts` holds their numbers and writes the project files.

- **Economic dispatch.** Data: Z.-L. Gaing, IEEE Trans. Power Systems 18(3), 2003, 1187 to 1195, with the loss constant B00 = 0.0056 of the author's 2004 closure. As reprinted in open sources and checked against published solutions.
- **Traveling salesman, 51 cities.** ypea's example solves the TSPLIB instance eil51. TSPLIB states no license for its files, so Studio's example has 51 cities from its own seeded generator instead. The original eil51 can be imported from TSPLIB through File, Open Project File.
- **Graph coloring.** The queen graph queen6_6 of the DIMACS coloring benchmarks, which is built from the positions of the squares. Its chromatic number is from the DIMACS graph coloring instances (M. Trick) and OEIS A088202.
- **Routing with time windows.** Data: M. M. Solomon, "Algorithms for the vehicle routing and scheduling problems with time window constraints," Operations Research 35(2), 1987, 254 to 265. The instance is the first 25 customers of C101.
- **Antenna array.** The best published value is from Goudos and Sahalos (2016).
- **PID tuning and inventory control** use no outside data. The random demand of the inventory example is drawn by `examples/make_demand.py`, with the seed of ypea's example.

## Cite

If YPEA Studio helps your research, please cite it (see `CITATION.cff`):

```
Mostapha Kalami Heris, YPEA Studio, version 0.4.0, 2026. https://doi.org/10.5281/zenodo.25031349
```

If your numbers come from an exported Python script, also cite the release of `ypea` that ran it.

The preprint on the YPEA library and toolbox:

```
Mostapha Kalami Heris, YPEA: Easy and Reliable Optimization with More Than 30 Metaheuristics in Python and MATLAB, 2026. Preprint. https://doi.org/10.5281/zenodo.25450630
```

[PDF](https://zenodo.org/records/25450631/files/ypea-paper.pdf?download=1). The DOI covers all versions.

## Author

YPEA was created and is maintained by Mostapha Kalami Heris ([ORCID](https://orcid.org/0000-0002-2425-3796), [Yarpiz](https://yarpiz.com/author/mostapha-kalami-heris)). Follow him on [GitHub](https://github.com/smkalami), [LinkedIn](https://linkedin.com/in/smkalami), [X](https://x.com/smkalami).

## License

MIT. See `LICENSE`.
