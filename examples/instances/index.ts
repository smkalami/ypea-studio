// Written by make_instances.ts. Do not edit it: a test compares it with the project files.
import type { InstanceRecord } from "./record.ts";

export const INSTANCES: InstanceRecord[] = [
  {
    "id": "assign100",
    "type": "assignment",
    "name": "assign100",
    "size": "100 workers and tasks",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/assigninfo.html",
    "citation": "J. E. Beasley, \"Linear programming on Cray supercomputers\", Journal of the Operational Research Society 41 (1990), 133-139.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 305,
      "words": "Optimal",
      "source": "OR-Library, file assignopt",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/assigninfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "u120_00",
    "type": "bin_packing",
    "name": "u120_00",
    "size": "120 items, bins of 150",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/binpackinfo.html",
    "citation": "E. Falkenauer, \"A hybrid grouping genetic algorithm for bin packing\", Journal of Heuristics 2 (1996), 5-30. Instances contributed to OR-Library by E. Falkenauer.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 48,
      "words": "Optimal",
      "source": "OR-Library, file binpack1",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/binpackinfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "t60_00",
    "type": "bin_packing",
    "name": "t60_00",
    "size": "60 items, bins of 100",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/binpackinfo.html",
    "citation": "E. Falkenauer, \"A hybrid grouping genetic algorithm for bin packing\", Journal of Heuristics 2 (1996), 5-30. Instances contributed to OR-Library by E. Falkenauer.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 20,
      "words": "Optimal",
      "source": "OR-Library, file binpack5",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/binpackinfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "cap71",
    "type": "facility_location",
    "name": "cap71",
    "size": "16 sites, 50 customers",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/uncapinfo.html",
    "citation": "J. E. Beasley, \"Lagrangean heuristics for location problems\", European Journal of Operational Research 65 (1993), 383-399.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 932615.75,
      "words": "Optimal",
      "source": "OR-Library, file uncapopt",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/uncapinfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "mknap1-7",
    "type": "knapsack",
    "name": "mknap1, problem 7",
    "size": "50 items, 5 limits",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/mknapinfo.html",
    "citation": "C. C. Petersen, \"Computational experience with variants of the Balas algorithm applied to the selection of R&D projects\", Management Science 13(9) (1967), 736-750.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 16537,
      "words": "Optimal",
      "source": "OR-Library, file mknap1",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/mknapinfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "ft06",
    "type": "job_shop",
    "name": "ft06",
    "size": "6 jobs, 6 machines",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/jobshopinfo.html",
    "citation": "H. Fisher and G. L. Thompson, \"Probabilistic learning combinations of local job-shop scheduling rules\", in J. F. Muth and G. L. Thompson (eds.), Industrial Scheduling, Prentice Hall, 1963, 225-251. Contributed to OR-Library by D. C. Mattfeld and R. J. M. Vaessens.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 55,
      "words": "Optimal",
      "source": "JSPLIB (OR-Library's file gives no makespans)",
      "url": "https://github.com/tamy0612/JSPLIB"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "la01",
    "type": "job_shop",
    "name": "la01",
    "size": "10 jobs, 5 machines",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/jobshopinfo.html",
    "citation": "S. Lawrence, \"Resource constrained project scheduling: an experimental investigation of heuristic scheduling techniques (Supplement)\", Carnegie-Mellon University, 1984. Contributed to OR-Library by D. C. Mattfeld and R. J. M. Vaessens.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 666,
      "words": "Optimal",
      "source": "JSPLIB (OR-Library's file gives no makespans)",
      "url": "https://github.com/tamy0612/JSPLIB"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "port1",
    "type": "portfolio",
    "name": "port1 (Hang Seng)",
    "size": "31 assets",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/portinfo.html",
    "citation": "T.-J. Chang, N. Meade, J. E. Beasley and Y. M. Sharaiha, \"Heuristics for cardinality constrained portfolio optimisation\", Computers and Operations Research 27 (2000), 1271-1302.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 0.0010585969,
      "words": "On the efficient frontier",
      "source": "OR-Library, file portef1, point 1000 of 2000",
      "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/portinfo.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "vrpnc1",
    "type": "vrp",
    "name": "vrpnc1 (CMT1)",
    "size": "50 customers, capacity 160",
    "source": "OR-Library",
    "url": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/vrpinfo.html",
    "citation": "N. Christofides, A. Mingozzi and P. Toth, \"The vehicle routing problem\", in N. Christofides, A. Mingozzi, P. Toth and C. Sandi (eds.), Combinatorial Optimization, Wiley, 1979, 315-338.",
    "license": "MIT (OR-Library, J. E. Beasley)",
    "licenseUrl": "http://people.brunel.ac.uk/~mastjjb/jeb/orlib/legal.html",
    "best": {
      "value": 524.61,
      "words": "Optimal",
      "source": "CVRPLIB, set CMT (OR-Library gives no values)",
      "url": "https://galgos.inf.puc-rio.br/cvrplib/index.php/en/cvrp/instances"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "myciel3",
    "type": "coloring",
    "name": "myciel3",
    "size": "11 nodes, 20 edges, 4 colors",
    "source": "Mycielski's construction (DIMACS name)",
    "url": "https://mat.tepper.cmu.edu/COLOR/instances.html",
    "citation": "J. Mycielski, \"Sur le coloriage des graphes\", Colloquium Mathematicum 3 (1955), 161-162. Named as in the DIMACS coloring instances of M. Trick.",
    "license": "No file is copied: the graph is built from its mathematical definition.",
    "best": {
      "value": 0,
      "words": "No conflict: the chromatic number is 4",
      "source": "Mycielski (1955), and the DIMACS coloring instances page",
      "url": "https://mat.tepper.cmu.edu/COLOR/instances.html"
    },
    "fetched": "2026-12-07"
  },
  {
    "id": "myciel4",
    "type": "coloring",
    "name": "myciel4",
    "size": "23 nodes, 71 edges, 5 colors",
    "source": "Mycielski's construction (DIMACS name)",
    "url": "https://mat.tepper.cmu.edu/COLOR/instances.html",
    "citation": "J. Mycielski, \"Sur le coloriage des graphes\", Colloquium Mathematicum 3 (1955), 161-162. Named as in the DIMACS coloring instances of M. Trick.",
    "license": "No file is copied: the graph is built from its mathematical definition.",
    "best": {
      "value": 0,
      "words": "No conflict: the chromatic number is 5",
      "source": "Mycielski (1955), and the DIMACS coloring instances page",
      "url": "https://mat.tepper.cmu.edu/COLOR/instances.html"
    },
    "fetched": "2026-12-07"
  }
];
