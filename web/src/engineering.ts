// The engineering design problems of the pinned ypea (ypea.problems.engineering, owner decision 57),
// each written as a Studio project. The variables have ypea's types and bounds, split into named
// numbers with units where ypea keeps one vector `x`, in the same order, so a solver sees the same codes.
// Each constraint is written so that Studio's gap (left - right for <=, right - left for >=) is
// ypea's g, operation for operation: products keep ypea's grouping, a square is `v * v` (NumPy
// squares by multiplying), and a higher power stays `v ** p`, which agrees with NumPy's power far
// more often than repeated products do. engineering.spec.ts compares each project with ypea's own
// function. No browser code.

import { FORMAT, FORMAT_VERSION, type Project } from "../../engine/project.ts";
import { suggest } from "./suggest.ts";

export interface Engineering {
  /** ypea's function name in ypea.problems.engineering, with `_continuous` for the second form of the vessel. */
  id: string;
  name: string;
  /** One line on the card. */
  line: string;
  /** The source, as ypea's docstring gives it. */
  source: string;
  project: Project;
}

type Variable = Project["variables"][number];
type Constraint = NonNullable<Project["constraints"]>[number];
const real = (name: string, lb: number, ub: number, unit?: string): Variable => ({ name, type: "real", shape: [], lb, ub, ...(unit ? { unit } : {}) });
const number = (name: string, value: number, unit?: string) => ({ name, kind: "number" as const, value, ...(unit ? { unit } : {}) });
const le = (name: string, left: string, right: string, unit?: string): Constraint => ({ name, left, op: "<=", right, ...(unit ? { unit } : {}) });
const ge = (name: string, left: string, right: string, unit?: string): Constraint => ({ name, left, op: ">=", right, ...(unit ? { unit } : {}) });

function project(p: Omit<Project, "format" | "version" | "run">): Project {
  const { method, settings, budget } = suggest(p.variables);
  return { format: FORMAT, version: FORMAT_VERSION, ...p, run: { method, settings: { ...settings }, budget, seed: 1 } };
}

// a square of a single number as a product: ** 2 of one number is C's pow in real Python (spec/language.md)
const SQUARE = "def square(v):\n    return v * v\n";

const VESSEL_SOURCE = "Sandgren (1990), Kannan and Kramer (1994)";
const VESSEL_CITE =
  "E. Sandgren, Nonlinear integer and discrete programming in mechanical design optimization, Journal of Mechanical Design 112 (1990) 223 to 229. " +
  "B. K. Kannan and S. N. Kramer, An augmented Lagrange multiplier based method for mixed integer discrete continuous optimization, Journal of Mechanical Design 116 (1994) 405 to 411.";
// ypea's _vessel: the cost, and g3 as a volume of at least 1,296,000 cubic inches
const VESSEL_COST = "def cost(ts, th, r, l):\n    return 0.6224 * ts * r * l + 1.7781 * th * (r * r) + 3.1661 * (ts * ts) * l + 19.84 * (ts * ts) * r\n";
const vesselConstraints = (ts: string, th: string): Constraint[] => [
  le("Shell thickness", "0.0193 * R", ts, "in"),
  le("Head thickness", "0.00954 * R", th, "in"),
  ge("Volume", "ops.pi * (R * R) * L + 4 / 3 * ops.pi * R ** 3", "1296000", "in³"),
  le("Length", "L", "240", "in"),
];

export const ENGINEERING: Engineering[] = [
  {
    id: "pressure_vessel", name: "Pressure Vessel", line: "2 whole and 2 decimal numbers · 4 constraints", source: VESSEL_SOURCE,
    project: project({
      name: "Pressure vessel",
      description:
        "The cheapest cylindrical vessel with hemispherical heads, in material, forming and welding: the shell and head thicknesses, " +
        "in whole multiples of 0.0625 inch, the inner radius R and the length L. ypea's pressure_vessel(mixed=True), the original problem. " +
        `Best known cost 6059.714335. ${VESSEL_CITE}`,
      data: [number("plate", 0.0625, "in")],
      variables: [{ name: "thickness", type: "integer", shape: [2], lb: 1, ub: 99, unit: "× 0.0625 in" }, real("R", 10, 200, "in"), real("L", 10, 200, "in")],
      functions: VESSEL_COST,
      objective: { sense: "min", source: "cost(plate * thickness[0], plate * thickness[1], R, L)", unit: "$" },
      constraints: vesselConstraints("plate * thickness[0]", "plate * thickness[1]"),
      reference: { label: `Best known, ${VESSEL_SOURCE}`, objective: 6059.714335048436, solution: { thickness: [13, 7], R: 42.09844559585492, L: 176.63659584243945 } },
    }),
  },
  {
    id: "pressure_vessel_continuous", name: "Continuous Vessel", line: "4 decimal numbers · 4 constraints", source: VESSEL_SOURCE,
    project: project({
      name: "Pressure vessel (continuous)",
      description:
        "The pressure vessel with thicknesses that may take any value: the shell thickness Ts, the head thickness Th, the inner radius R and the length L. " +
        `ypea's pressure_vessel(mixed=False). Best known cost 5885.332774. ${VESSEL_CITE}`,
      variables: [real("Ts", 0, 99, "in"), real("Th", 0, 99, "in"), real("R", 10, 200, "in"), real("L", 10, 200, "in")],
      functions: VESSEL_COST,
      objective: { sense: "min", source: "cost(Ts, Th, R, L)", unit: "$" },
      constraints: vesselConstraints("Ts", "Th"),
      reference: {
        label: `Best known, ${VESSEL_SOURCE}`, objective: 5885.332773616459,
        solution: { Ts: 0.7781686413751053, Th: 0.3846491626279018, R: 40.31961872409872, L: 200 },
      },
    }),
  },
  {
    id: "welded_beam", name: "Welded Beam", line: "4 decimal numbers · 7 constraints", source: "Coello (2000)",
    project: project({
      name: "Welded beam",
      description:
        "The cheapest beam welded to a support, with weld thickness h, weld length l, bar height t and bar thickness b, under limits on shear stress, " +
        "bending stress, end deflection and buckling load. ypea's welded_beam, the seven constraint version. Best known cost 1.724852. " +
        "C. A. C. Coello, Use of a self adaptive penalty approach for engineering optimization problems, Computers in Industry 41 (2000) 113 to 127.",
      data: [number("P", 6000, "lb"), number("L", 14, "in"), number("E", 30e6, "psi"), number("G", 12e6, "psi")],
      variables: [real("h", 0.1, 2, "in"), real("l", 0.1, 10, "in"), real("t", 0.1, 10, "in"), real("b", 0.1, 2, "in")],
      functions:
        "def shear_stress(h, l, t):\n    tau1 = P / (ops.sqrt(2) * h * l)\n    m = P * (L + l / 2)\n    a = (h + t) / 2\n    r = ops.sqrt(l * l / 4 + a * a)\n" +
        "    j = 2 * (ops.sqrt(2) * h * l * (l * l / 12 + a * a))\n    tau2 = m * r / j\n    return ops.sqrt(tau1 * tau1 + 2 * tau1 * tau2 * l / (2 * r) + tau2 * tau2)\n\n" +
        "def buckling_load(t, b):\n    return 4.013 * E * ops.sqrt(t * t * b ** 6 / 36) / (L * L) * (1 - t / (2 * L) * ops.sqrt(E / (4 * G)))\n",
      objective: { sense: "min", source: "1.10471 * (h * h) * l + 0.04811 * t * b * (14 + l)", unit: "$" },
      constraints: [
        le("Shear stress", "shear_stress(h, l, t)", "13600", "psi"),
        le("Bending stress", "6 * P * L / (b * (t * t))", "30000", "psi"),
        le("Weld within bar", "h", "b", "in"),
        le("Cost limit", "0.10471 * (h * h) + 0.04811 * t * b * (14 + l)", "5", "$"),
        ge("Smallest weld", "h", "0.125", "in"),
        le("Deflection", "4 * P * L ** 3 / (E * t ** 3 * b)", "0.25", "in"),
        ge("Buckling load", "buckling_load(t, b)", "P", "lb"),
      ],
      reference: {
        label: "Best known, Coello (2000)", objective: 1.7248523085975365,
        solution: { h: 0.20572963978607842, l: 3.4704886656280074, t: 9.036623910357712, b: 0.2057296397861004 },
      },
    }),
  },
  {
    id: "spring", name: "Spring", line: "3 decimal numbers · 4 constraints", source: "Belegundu (1982), Arora (1989)",
    project: project({
      name: "Tension/compression spring",
      description:
        "The lightest spring with wire diameter d, mean coil diameter D and N active coils, under limits on deflection, shear stress, surge frequency " +
        "and outer diameter. N is a decimal number, as in most papers. ypea's spring. Best known weight 0.012665233. " +
        "J. S. Arora, Introduction to Optimum Design, McGraw-Hill, 1989. A. D. Belegundu, A study of mathematical programming methods for structural optimization, PhD thesis, University of Iowa, 1982.",
      variables: [real("d", 0.05, 2, "in"), real("D", 0.25, 1.3, "in"), real("N", 2, 15, "coils")],
      objective: { sense: "min", source: "(N + 2) * D * (d * d)" },
      constraints: [
        ge("Deflection", "D ** 3 * N / (71785 * d ** 4)", "1"),
        le("Shear stress", "(4 * (D * D) - d * D) / (12566 * (D * d ** 3 - d ** 4)) + 1 / (5108 * (d * d))", "1"),
        ge("Surge frequency", "140.45 * d / (D * D * N)", "1"),
        le("Outer diameter", "(d + D) / 1.5", "1"),
      ],
      reference: {
        label: "Best known, Belegundu (1982), Arora (1989)", objective: 0.012665232788319424,
        solution: { d: 0.05168906090950479, D: 0.35671773563129294, N: 11.288965995978879 },
      },
    }),
  },
  {
    id: "speed_reducer", name: "Speed Reducer", line: "7 decimal numbers · 11 constraints", source: "Golinski (1973), Mezura-Montes and Coello (2005)",
    project: project({
      name: "Speed reducer",
      description:
        "The lightest gear box: face width x1, tooth module x2, number of pinion teeth x3 (a decimal number, as in most papers), shaft lengths x4 and x5 " +
        "between bearings, and shaft diameters x6 and x7, under limits on the stress of the teeth, the deflection and stress of the shafts, and the dimensions. " +
        "ypea's speed_reducer, with x5 from 7.3. Best known weight 2994.471066. " +
        "J. Golinski, An adaptive optimization system applied to machine synthesis, Mechanism and Machine Theory 8 (1973) 419 to 436. " +
        "E. Mezura-Montes and C. A. C. Coello, Useful infeasible solutions in engineering optimization with evolutionary algorithms, MICAI 2005, LNAI 3789, 652 to 662.",
      functions: SQUARE,
      variables: [real("x1", 2.6, 3.6), real("x2", 0.7, 0.8), real("x3", 17, 28), real("x4", 7.3, 8.3), real("x5", 7.3, 8.3), real("x6", 2.9, 3.9), real("x7", 5, 5.5)],
      objective: {
        sense: "min",
        source:
          "0.7854 * x1 * (x2 * x2) * (3.3333 * (x3 * x3) + 14.9334 * x3 - 43.0934) - 1.508 * x1 * (x6 * x6 + x7 * x7) + 7.4777 * (x6 ** 3 + x7 ** 3) " +
          "+ 0.7854 * (x4 * (x6 * x6) + x5 * (x7 * x7))",
      },
      constraints: [
        le("Bending stress of teeth", "27 / (x1 * (x2 * x2) * x3)", "1"),
        le("Surface stress of teeth", "397.5 / (x1 * (x2 * x2) * (x3 * x3))", "1"),
        le("Deflection of shaft 1", "1.93 * x4 ** 3 / (x2 * x3 * x6 ** 4)", "1"),
        le("Deflection of shaft 2", "1.93 * x5 ** 3 / (x2 * x3 * x7 ** 4)", "1"),
        le("Stress of shaft 1", "ops.sqrt(square(745 * x4 / (x2 * x3)) + 16.9e6) / (110 * x6 ** 3)", "1"),
        le("Stress of shaft 2", "ops.sqrt(square(745 * x5 / (x2 * x3)) + 157.5e6) / (85 * x7 ** 3)", "1"),
        le("Size of pinion", "x2 * x3 / 40", "1"),
        le("Width to module, lower", "5 * x2 / x1", "1"),
        le("Width to module, upper", "x1 / (12 * x2)", "1"),
        le("Shaft 1 length", "(1.5 * x6 + 1.9) / x4", "1"),
        le("Shaft 2 length", "(1.1 * x7 + 1.9) / x5", "1"),
      ],
      reference: {
        label: "Best known, Golinski (1973), Mezura-Montes and Coello (2005)", objective: 2994.4710661468202,
        solution: { x1: 3.500000000000001, x2: 0.7, x3: 17, x4: 7.3, x5: 7.7153199114782485, x6: 3.350214666096448, x7: 5.286654464980222 },
      },
    }),
  },
  {
    id: "three_bar_truss", name: "Three-Bar Truss", line: "2 decimal numbers · 3 constraints", source: "Nowacki (1973), Ray and Saini (2001)",
    project: project({
      name: "Three-bar truss",
      description:
        "The smallest volume of a symmetric truss with cross sections x1 for the two outer bars and x2 for the middle bar, under the stress limit of each bar. " +
        "ypea's three_bar_truss. Best known volume 263.8958434. " +
        "T. Ray and P. Saini, Engineering design optimization using a swarm with an intelligent information sharing among individuals, Engineering Optimization 33 (2001) 735 to 748.",
      data: [number("l", 100, "cm"), number("P", 2, "kN/cm²"), number("sigma", 2, "kN/cm²")],
      variables: [real("x1", 0, 1, "cm²"), real("x2", 0, 1, "cm²")],
      objective: { sense: "min", source: "(2 * ops.sqrt(2) * x1 + x2) * l", unit: "cm³" },
      constraints: [
        le("Stress of bar 1", "(ops.sqrt(2) * x1 + x2) / (ops.sqrt(2) * (x1 * x1) + 2 * x1 * x2) * P", "sigma", "kN/cm²"),
        le("Stress of bar 2", "x2 / (ops.sqrt(2) * (x1 * x1) + 2 * x1 * x2) * P", "sigma", "kN/cm²"),
        le("Stress of bar 3", "1 / (x1 + ops.sqrt(2) * x2) * P", "sigma", "kN/cm²"),
      ],
      reference: { label: "Best known, Nowacki (1973), Ray and Saini (2001)", objective: 263.89584337646846, solution: { x1: 0.7886751347347404, x2: 0.40824829006808844 } },
    }),
  },
  {
    id: "gear_train", name: "Gear Train", line: "4 whole numbers · bounds only", source: "Sandgren (1990)",
    project: project({
      name: "Gear train",
      description:
        "The numbers of teeth of four gears, Ta, Tb, Td and Tf, each from 12 to 60, that bring the gear ratio Ta Tb / (Td Tf) as close as possible to 1/6.931. " +
        "ypea's gear_train. The best known value 2.700857e-12, at (16, 19, 43, 49), is the global optimum. " +
        "E. Sandgren, Nonlinear integer and discrete programming in mechanical design optimization, Journal of Mechanical Design 112 (1990) 223 to 229.",
      variables: [{ name: "teeth", type: "integer", shape: [4], lb: 12, ub: 60, unit: "teeth" }],
      functions: SQUARE,
      objective: { sense: "min", source: "square(1 / 6.931 - teeth[0] * teeth[1] / (teeth[2] * teeth[3]))" },
      reference: { label: "Best known, Sandgren (1990)", objective: 2.7008571488865134e-12, solution: { teeth: [16, 19, 43, 49] } },
    }),
  },
];
