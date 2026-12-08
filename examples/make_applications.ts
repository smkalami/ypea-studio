// Writes the application examples, which carry published test data (except the traveling salesman, whose
// cities come from Studio's generator): node examples/make_applications.ts
// Each one is an application example of the ypea documentation, with the same objective, written
// in the language of the app. The numbers are held here, with their sources.
//
// The solver, its settings and the budget of each example were chosen from a comparison of the
// solvers over 20 runs each. A change here needs the same comparison again.

import { readFileSync, writeFileSync } from "node:fs";
import { parseProject } from "../engine/project.ts";
import { testCandidate } from "../engine/run.ts";
import { GENERATORS } from "../engine/generators.ts";

const here = (path: string) => new URL(path, import.meta.url);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const header ={ format: "ypea-studio-project", version: 1 };

const listed: { id: string; name: string; description: string }[] = [];
function save(name: string, project: { name: string; description: string }) {
  parseProject(structuredClone(project));
  listed.push({ id: name, name: project.name, description: project.description });
  writeFileSync(here(`${name}.json`), JSON.stringify(project, null, 2) + "\n");
  console.log("wrote", name);
}

// 1. Economic dispatch, 6 units
// Data: Z.-L. Gaing, IEEE Trans. Power Systems 18(3), 2003, 1187 to 1195, with the loss constant
// B00 = 0.0056 of the author's 2004 closure. As reprinted in open sources and checked against
// published solutions.
{
  const pMin = [100, 50, 80, 50, 50, 50], pMax = [500, 200, 300, 150, 200, 120];
  const previous = [440, 170, 200, 150, 190, 110], rampUp = [80, 50, 65, 50, 50, 50], rampDown = [120, 90, 100, 90, 90, 90];
  const zones = [[210, 240, 350, 380], [90, 110, 140, 160], [150, 170, 210, 240], [80, 90, 110, 120], [90, 110, 140, 150], [75, 85, 100, 105]];
  const column = (name: string, unit: string | undefined, values: number[]) => ({ name, unit, values });
  save("dispatch", {
    ...header,
    name: "Economic dispatch",
    description:
      "Share a demand of 1263 MW among 6 generating units at the lowest fuel cost, with transmission losses and prohibited operating zones. " +
      "The test system of Gaing (2003), from the application examples of the ypea documentation.",
    data: [
      {
        name: "units", kind: "columns",
        columns: [
          column("cost_a", "$/h", [240, 200, 220, 200, 220, 190]),
          column("cost_b", "$/MWh", [7.0, 10.0, 8.5, 11.0, 10.5, 12.0]),
          column("cost_c", "$/MW^2h", [0.0070, 0.0095, 0.0090, 0.0090, 0.0080, 0.0075]),
          column("zone_a_low", "MW", zones.map((z) => z[0])),
          column("zone_a_high", "MW", zones.map((z) => z[1])),
          column("zone_b_low", "MW", zones.map((z) => z[2])),
          column("zone_b_high", "MW", zones.map((z) => z[3])),
          // Kron's loss formula, per unit on a 100 MVA base
          column("loss_b0", undefined, [-0.3908e-3, -0.1297e-3, 0.7047e-3, 0.0591e-3, 0.2161e-3, -0.6635e-3]),
        ],
      },
      {
        name: "loss_b", kind: "matrix",
        values: [
          [0.0017, 0.0012, 0.0007, -0.0001, -0.0005, -0.0002],
          [0.0012, 0.0014, 0.0009, 0.0001, -0.0006, -0.0001],
          [0.0007, 0.0009, 0.0031, 0.0000, -0.0010, -0.0006],
          [-0.0001, 0.0001, 0.0000, 0.0024, -0.0006, -0.0008],
          [-0.0005, -0.0006, -0.0010, -0.0006, 0.0129, -0.0002],
          [-0.0002, -0.0001, -0.0006, -0.0008, -0.0002, 0.0150],
        ],
      },
    ],
    // the ramp rates narrow the limits for this hour
    variables: [{
      name: "power", type: "real", shape: [6], unit: "MW",
      lb: pMin.map((low, i) => Math.max(low, previous[i] - rampDown[i])),
      ub: pMax.map((high, i) => Math.min(high, previous[i] + rampUp[i])),
    }],
    functions: [
      "def losses(power):",
      "    p = power / 100",
      "    return 100 * (sum(p * ops.sum(loss_b * p, axis=1)) + sum(loss_b0 * p) + 0.0056)",
      "",
      "def depth_in_zone(power):",
      "    in_a = ops.minimum(power - zone_a_low, zone_a_high - power)",
      "    in_b = ops.minimum(power - zone_b_low, zone_b_high - power)",
      "    return max(ops.maximum(in_a, in_b))",
      "",
      "def details(power):",
      "    return {",
      "        \"Fuel cost ($/h)\": sum(cost_a + cost_b * power + cost_c * power ** 2),",
      "        \"Generation (MW)\": sum(power),",
      "        \"Losses (MW)\": losses(power),",
      "        \"Output of each unit (MW)\": power,",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", unit: "$/h", source: "sum(cost_a + cost_b * power + cost_c * power ** 2)" },
    constraints: [
      { name: "Power balance", left: "sum(power)", op: "==", right: "1263 + losses(power)", unit: "MW", tolerance: 0.000101 },
      { name: "Deepest point inside a prohibited zone", left: "depth_in_zone(power)", op: "<=", right: "0", unit: "MW" },
    ],
    reference: { label: "Best known cost", objective: 15449.9 },
    run: { name: "Quick run", method: "lshade", settings: {}, budget: 30000, seed: 1 },
  });
}

// 2. Traveling salesman, 51 cities
// ypea's application example solves TSPLIB's eil51. TSPLIB states no license for its files, so
// Studio ships none of them (owner, 2026-12-07): the cities come from Studio's own seeded
// generator, and the original can be imported through File > Open.
{
  // ILS with the double bridge was compared again on these cities over 20 runs, and stays the best: median 545.29, the best of the local searches and the ant colonies
  const seed = 51;
  const { name: _, description: __, ...made } = GENERATORS.find((g) => g.id === "tsp")!.make({ cities: 51 }, seed);
  save("cities51", {
    ...header,
    name: "Traveling salesman, 51 cities",
    description:
      "Find the shortest round trip through 51 cities with whole-number coordinates on a 100 by 100 km square, " +
      `drawn by the Traveling Salesman generator of YPEA Studio with seed ${seed}. ` +
      "The application example of the ypea documentation solves the TSPLIB instance eil51 instead, which you can import from TSPLIB through File > Open.",
    ...made,
    run: { name: "Quick run", method: "ils", settings: { perturbation: "double_bridge" }, budget: 100000, seed: 1 },
  });
}

// 3. Graph coloring, queen6_6 with 7 colors
// The 6 by 6 queen graph of the DIMACS coloring benchmarks: the vertices are the squares of a
// chessboard, and two squares are neighbors when a queen on one attacks the other. It needs 7
// colors (the DIMACS graph coloring instances, M. Trick, and OEIS A088202). The graph has 290
// edges. The text below finds the pairs from the positions of the squares. The table adjacent
// holds the same pairs for the drawing only, which puts the squares on a circle in their order.
{
  const n = 6, colors = 7;
  const attacks = (a: number, b: number) => {
    const [ra, ca, rb, cb] = [Math.floor(a / n), a % n, Math.floor(b / n), b % n];
    return a !== b && (ra === rb || ca === cb || Math.abs(ra - rb) === Math.abs(ca - cb));
  };
  const adjacent = Array.from({ length: n * n }, (_, a) => Array.from({ length: n * n }, (_, b) => (attacks(a, b) ? 1 : 0)));
  if (adjacent.flat().reduce((s, v) => s + v, 0) !== 2 * 290) throw new Error("queen6_6 must have 290 edges");
  save("coloring", {
    ...header,
    name: "Graph coloring",
    description:
      "Give each square of a 6 by 6 chessboard one of 7 colors, with as few pairs of squares of one color on the same row, column or diagonal as possible. A coloring with none exists. Square r * 6 + c is row r, column c. " +
      "The queen graph queen6_6 of the DIMACS benchmarks, from the application examples of the ypea documentation. Row i of the table adjacent marks the squares that square i attacks, for the drawing.",
    data: [{ name: "adjacent", kind: "matrix", values: adjacent }],
    variables: [{ name: "color", type: "integer", shape: [n * n], lb: 0, ub: colors - 1 }],
    functions: [
      "def conflicts(color):",
      "    n = 6",
      "    column = ops.arange(n * n) % n",
      "    total = 0",
      "    for k in range(1, n):",
      "        # the square k places to the right, k rows below, and k places along each diagonal",
      "        total += ops.sum((color[k:] == color[:-k]) * (column[k:] >= k))",
      "        total += ops.sum(color[k * n:] == color[:-k * n])",
      "        total += ops.sum((color[k * (n + 1):] == color[:-k * (n + 1)]) * (column[k * (n + 1):] >= k))",
      "        total += ops.sum((color[k * (n - 1):] == color[:-k * (n - 1)]) * (column[k * (n - 1):] < n - k))",
      "    return total",
      "",
      "def details(color):",
      "    squares = ops.array([sum(color == c) for c in range(7)])",
      "    return {",
      "        \"Pairs in conflict\": conflicts(color),",
      "        \"Colors used\": sum((squares > 0) * 1),",
      "        \"Squares of each color\": squares,",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", unit: "pairs", source: "conflicts(color)" },
    reference: { label: "A valid coloring", objective: 0 },
    view: { kind: "graph", variable: "color", adjacency: "adjacent" },
    // Tabu Search with a short tabu time, as in ypea's example
    run: { name: "Quick run", method: "tabu", settings: { tenure_min: 2, tenure_max: 10 }, budget: 100000, seed: 1 },
  });
}

// 4. PID tuning
// The plant is three equal first order lags, 1 / (s + 1)^3. The simulation is the one of ypea's
// example, step for step: 2002 Euler steps of 0.01 s (the times 0 to 20.01 s), with the derivative taken on the output.
{
  // Ziegler and Nichols: ultimate gain 8 and period 2 pi / sqrt(3) for this plant
  const period = (2 * Math.PI) / Math.sqrt(3);
  const gain = (name: string, unit?: string) => ({ name, type: "real", shape: [], lb: 0, ub: 20, ...(unit && { unit }) });
  save("pid", {
    ...header,
    name: "PID tuning",
    description:
      "Tune the three gains of a PID controller for a step of the set point: the smallest ITAE, with at most 5 percent overshoot and a control signal within 10. " +
      "From the application examples of the ypea documentation.",
    variables: [gain("kp"), gain("ki", "1/s"), gain("kd", "s")],
    functions: [
      "def simulate(kp, ki, kd, what):",
      "    # what: 0 gives the ITAE, 1 the largest output, 2 the largest size of the control signal",
      "    dt = 0.01",
      "    x1 = 0.0",
      "    x2 = 0.0",
      "    x3 = 0.0",
      "    integral = 0.0",
      "    itae = 0.0",
      "    largest_output = 0.0",
      "    largest_control = 0.0",
      "    for k in range(2002):",
      "        error = 1.0 - x3",
      "        # the derivative acts on the output, so the step of the set point gives no kick",
      "        u = kp * error + ki * integral - kd * (x2 - x3)",
      "        itae += k * dt * abs(error)",
      "        largest_output = max(largest_output, x3)",
      "        largest_control = max(largest_control, abs(u))",
      "        integral += error * dt",
      "        next1 = x1 + dt * (u - x1)",
      "        next2 = x2 + dt * (x1 - x2)",
      "        x3 = x3 + dt * (x2 - x3)",
      "        x1 = next1",
      "        x2 = next2",
      "    if what == 0:",
      "        return itae * dt",
      "    if what == 1:",
      "        return largest_output",
      "    return largest_control",
      "",
      "def details(kp, ki, kd):",
      "    # the simulation of simulate, with the output kept at every step",
      "    dt = 0.01",
      "    x1 = 0.0",
      "    x2 = 0.0",
      "    x3 = 0.0",
      "    integral = 0.0",
      "    output = ops.zeros(2002)",
      "    rise = 20.02",
      "    settle = 0.0",
      "    for k in range(2002):",
      "        error = 1.0 - x3",
      "        u = kp * error + ki * integral - kd * (x2 - x3)",
      "        output[k] = x3",
      "        if x3 >= 0.9 and k * dt < rise:",
      "            rise = k * dt",
      "        if abs(error) > 0.02:",
      "            settle = (k + 1) * dt",
      "        integral += error * dt",
      "        next1 = x1 + dt * (u - x1)",
      "        next2 = x2 + dt * (x1 - x2)",
      "        x3 = x3 + dt * (x2 - x3)",
      "        x1 = next1",
      "        x2 = next2",
      "    return {",
      "        \"Overshoot (%)\": max(max(output) - 1, 0) * 100,",
      "        \"Rise time to 90% (s)\": rise,",
      "        \"Settling time to within 2% (s)\": settle,",
      "        \"ITAE\": simulate(kp, ki, kd, 0),",
      "        \"Step response against time (s)\": (ops.arange(2002) * dt, output),",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", source: "simulate(kp, ki, kd, 0)" },
    constraints: [
      { name: "Overshoot", left: "simulate(kp, ki, kd, 1) - 1", op: "<=", right: "0.05" },
      { name: "Largest control signal", left: "simulate(kp, ki, kd, 2)", op: "<=", right: "10" },
    ],
    baseline: { label: "Ziegler and Nichols rule", solution: { kp: 4.8, ki: 4.8 / (period / 2), kd: (4.8 * period) / 8 } },
    run: { name: "Quick run", method: "lshade", settings: {}, budget: 3000, seed: 1 },
  });
}

// 5. Inventory control
// A warehouse and four shops, each with a reorder point s and an order size Q. The demand is
// random in ypea's example, drawn once with a fixed seed. make_demand.py draws it again with
// NumPy and stores it in data/demand.csv, which is read here. Every list of the text holds 240
// values: the 60 demand scenarios of shop 0, then those of shop 1, and so on.
{
  const demand = readFileSync(here("data/demand.csv"), "utf8").trim().split("\n").map((row) => row.split(",").map(Number));
  const project = {
    ...header,
    name: "Inventory control",
    description:
      "Set the reorder point s and the order size q of a warehouse (position 0) and its four shops, for the lowest mean cost per day of holding stock, " +
      "ordering and lost sales over 60 scenarios of random demand. From the application examples of the ypea documentation.",
    data: [{ name: "demand", kind: "matrix", unit: "units", values: demand }],
    variables: [
      { name: "s", type: "integer", shape: [5], lb: 0, ub: [400, 80, 80, 80, 80], unit: "units" },
      { name: "q", type: "integer", shape: [5], lb: 1, ub: [400, 100, 100, 100, 100], unit: "units" },
    ],
    functions: [
      "def per_scenario(a):",
      "    # the four shops of each scenario, added up",
      "    return a[:60] + a[60:120] + a[120:180] + a[180:]",
      "",
      "def policy_cost(s, q):",
      "    place = ops.arange(240)",
      "    shop = place // 60",
      "    scenario = place % 60",
      "    low = s[shop + 1]",
      "    high = low + q[shop + 1]",
      "    low_w = s[0]",
      "    high_w = s[0] + q[0]",
      "    # stock on hand at the start: the level that an order fills up to",
      "    warehouse = ops.zeros(60) + high_w",
      "    shops = high",
      "    # stock on the way: to the shops for 2 days, to the warehouse for 5 days",
      "    coming1 = ops.zeros(240)",
      "    coming2 = ops.zeros(240)",
      "    w1 = ops.zeros(60)",
      "    w2 = ops.zeros(60)",
      "    w3 = ops.zeros(60)",
      "    w4 = ops.zeros(60)",
      "    w5 = ops.zeros(60)",
      "    cost_w = ops.zeros(60)",
      "    cost = ops.zeros(240)",
      "    for day in range(130):",
      "        # deliveries arrive",
      "        warehouse = warehouse + w1",
      "        shops = shops + coming1",
      "        # customers buy what is on the shelf, the rest is lost",
      "        sold = ops.minimum(shops, demand[day])",
      "        lost = demand[day] - sold",
      "        shops = shops - sold",
      "        # a shop orders up to its level when its stock on hand and on the way is at or below s",
      "        position = shops + coming2",
      "        wanted = ops.where(position <= low, high - position, 0.0)",
      "        # a warehouse that is short shares its stock in proportion to the orders",
      "        share = ops.minimum(1.0, warehouse / ops.maximum(per_scenario(wanted), 1.0))",
      "        shipped = ops.floor(wanted * share[scenario])",
      "        warehouse = warehouse - per_scenario(shipped)",
      "        coming1 = coming2",
      "        coming2 = shipped",
      "        # the warehouse orders from the supplier in the same way",
      "        position_w = warehouse + (w2 + w3 + w4 + w5)",
      "        ordered = ops.where(position_w <= low_w, high_w - position_w, 0.0)",
      "        w1 = w2",
      "        w2 = w3",
      "        w3 = w4",
      "        w4 = w5",
      "        w5 = ordered",
      "        # the first 30 days are a warm-up without costs",
      "        if day >= 30:",
      "            cost_w = cost_w + warehouse + 100.0 * (ordered > 0)",
      "            cost = cost + shops + 20.0 * (shipped > 0) + 20.0 * lost",
      "    total = sum(cost_w) / 60 / 100",
      "    for k in range(4):",
      "        total += sum(cost[60 * k:60 * k + 60]) / 60 / 100",
      "    return total",
      "",
      "def details(s, q):",
      "    return {",
      "        \"Mean cost per day\": policy_cost(s, q),",
      "        \"Reorder point of each location (units)\": s,",
      "        \"Level that an order fills up to, of each location (units)\": s + q,",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", unit: "per day", source: "policy_cost(s, q)" },
    baseline: { label: "Each location tuned alone", solution: { s: [105, 9, 13, 17, 21], q: [53, 11, 14, 14, 17] } },
    reference: { label: "Best known value", objective: 130.47 },
    run: { name: "Quick run", method: "shade", settings: {}, budget: 5000, seed: 1 },
  };
  save("inventory", project);
}

// 6. Antenna array
// A linear array of 100 elements, half a wavelength apart and symmetric about its center, so
// there are 50 pairs. Pair n (0 at the center) adds 2 cos(pi (n + 0.5) u) to the pattern at
// u = sin(angle from broadside). The table holds this for 2001 values of u from 0 to 1, with a row for each of the
// 49 free pairs, and the column edge_pattern holds the pair at the edge, which is always on.
{
  const points = 2001, pairs = 50, step = 1 / (points - 1);
  const u = range(points).map((k) => (k === points - 1 ? 1 : k * step));
  const pairPattern = (n: number) => u.map((v) => 2 * Math.cos(Math.PI * (v * (n + 0.5))));
  const free = range(pairs - 1).map(pairPattern), edge = pairPattern(pairs - 1);
  const project = {
    ...header,
    name: "Antenna array",
    description:
      "Switch pairs of elements of a symmetric antenna array of 100 elements on or off, for the lowest side lobe against the main beam. " +
      "The value is a ratio: 0.1 is -20 dB, and the best published -21.33 dB is 0.0858. From the application examples of the ypea documentation.",
    data: [
      { name: "pattern", kind: "matrix", values: free },
      { name: "directions", kind: "columns", columns: [{ name: "u", values: u }, { name: "edge_pattern", values: edge }] },
    ],
    variables: [{ name: "on", type: "binary", shape: [pairs - 1] }],
    functions: [
      "def side_lobe_ratio(on):",
      "    # the size of the pattern in every direction, the main beam first",
      "    af = edge_pattern",
      "    for pair in range(49):",
      "        if on[pair] == 1:",
      "            af = af + pattern[pair]",
      "    af = abs(af)",
      "    # the main beam ends at the first null: the first point where the pattern rises again",
      "    first_null = ops.argmax(af[1:] > af[:-1])",
      "    return max(af[first_null + 1:]) / af[0]",
      "",
      "def details(on):",
      "    af = edge_pattern",
      "    for pair in range(49):",
      "        if on[pair] == 1:",
      "            af = af + pattern[pair]",
      "    af = abs(af)",
      "    return {",
      "        \"Side lobe level (dB)\": 20 * ops.log(side_lobe_ratio(on)) / ops.log(10),",
      "        \"Elements on\": 2 * (sum(on) + 1),",
      "        \"Pattern against the main beam, from u = 0 to 1 in steps of 0.0005\": af / af[0],",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", source: "side_lobe_ratio(on)" },
    baseline: { label: "All 100 elements on (-13.26 dB)", solution: { on: range(pairs - 1).map(() => 1) } },
    reference: { label: "Best published value, -21.33 dB (Goudos and Sahalos 2016)", objective: 10 ** (-21.33 / 20) },
    view: { kind: "selection", variable: "on" },
    run: { name: "Quick run", method: "ils", settings: {}, budget: 20000, seed: 1 },
  };
  save("antenna", project);
}

// 7. Vehicle routing with time windows, Solomon C101 with 25 customers
// Data: M. M. Solomon, "Algorithms for the vehicle routing and scheduling problems with time
// window constraints," Operations Research 35(2), 1987, 254 to 265. The 25 customer instance is
// the first 25 customers of C101.
{
  // the depot (row 0) and 25 customers: number, x, y, demand, ready time, due date, service time
  const C101 = `
      0  40  50   0    0  1236   0
      1  45  68  10  912   967  90
      2  45  70  30  825   870  90
      3  42  66  10   65   146  90
      4  42  68  10  727   782  90
      5  42  65  10   15    67  90
      6  40  69  20  621   702  90
      7  40  66  20  170   225  90
      8  38  68  20  255   324  90
      9  38  70  10  534   605  90
     10  35  66  10  357   410  90
     11  35  69  10  448   505  90
     12  25  85  20  652   721  90
     13  22  75  30   30    92  90
     14  22  85  10  567   620  90
     15  20  80  40  384   429  90
     16  20  85  40  475   528  90
     17  18  75  20   99   148  90
     18  15  75  20  179   254  90
     19  15  80  10  278   345  90
     20  30  50  10   10    73  90
     21  30  52  20  914   965  90
     22  28  52  20  812   883  90
     23  28  55  10  732   777  90
     24  25  50  10   65   144  90
     25  25  52  40  169   224  90`;
  const rows = C101.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number)), n = rows.length - 1;
  const column = (k: number) => rows.map((row) => row[k]);
  const x = column(1), y = column(2);
  // the straight-line distance in full precision. Math.hypot may differ from it in the last digit.
  const distance = rows.map((_, i) => rows.map((_, j) => Math.sqrt((x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2)));
  const project = {
    ...header,
    name: "Routing with time windows",
    description:
      "Put 25 customers in one order, which is cut in the best way into routes of vehicles that carry at most 200 units and keep every time window. Customer i is row i + 1 of the tables. " +
      "The first 25 customers of Solomon's instance C101, from the application examples of the ypea documentation.",
    data: [
      {
        name: "nodes", kind: "columns",
        columns: [
          { name: "x", values: x }, { name: "y", values: y }, { name: "demand", unit: "units", values: column(3) },
          { name: "ready", values: column(4) }, { name: "due", values: column(5) }, { name: "service", values: column(6) },
        ],
      },
      { name: "distance", kind: "matrix", values: distance },
    ],
    variables: [{ name: "order", type: "permutation", n }],
    functions: [
      "def total_distance(order):",
      "    n = len(order)",
      "    place = ops.arange(n + 1)",
      "    # best[j]: the shortest distance that serves the first j customers of the order",
      "    best = ops.where(place == 0, 0.0, ops.inf)",
      "    for i in range(n):",
      "        # a route that starts with customer i of the order, and grows while it is allowed",
      "        load = 0.0",
      "        time = 0.0",
      "        length = 0.0",
      "        previous = 0",
      "        allowed = True",
      "        for j in range(i, n):",
      "            if allowed:",
      "                customer = order[j] + 1",
      "                load += demand[customer]",
      "                start = max(time + distance[previous, customer], ready[customer])",
      "                if load > 200 or start > due[customer]:",
      "                    # more customers only make the route later and fuller",
      "                    allowed = False",
      "                else:",
      "                    time = start + service[customer]",
      "                    length += distance[previous, customer]",
      "                    previous = customer",
      "                    if time + distance[customer, 0] > due[0]:",
      "                        # back at the depot too late",
      "                        allowed = False",
      "                    else:",
      "                        total = best[i] + length + distance[customer, 0]",
      "                        if total < best[j + 1]:",
      "                            best = ops.where(place == j + 1, total, best)",
      "    return best[n]",
      "",
      "def details(order):",
      "    # the cut of total_distance, which also counts the vehicles",
      "    n = len(order)",
      "    place = ops.arange(n + 1)",
      "    best = ops.where(place == 0, 0.0, ops.inf)",
      "    vehicles = ops.zeros(n + 1)",
      "    for i in range(n):",
      "        load = 0.0",
      "        time = 0.0",
      "        length = 0.0",
      "        previous = 0",
      "        allowed = True",
      "        for j in range(i, n):",
      "            if allowed:",
      "                customer = order[j] + 1",
      "                load += demand[customer]",
      "                start = max(time + distance[previous, customer], ready[customer])",
      "                if load > 200 or start > due[customer]:",
      "                    allowed = False",
      "                else:",
      "                    time = start + service[customer]",
      "                    length += distance[previous, customer]",
      "                    previous = customer",
      "                    if time + distance[customer, 0] > due[0]:",
      "                        allowed = False",
      "                    else:",
      "                        total = best[i] + length + distance[customer, 0]",
      "                        if total < best[j + 1]:",
      "                            best = ops.where(place == j + 1, total, best)",
      "                            vehicles = ops.where(place == j + 1, vehicles[i] + 1, vehicles)",
      "    return {",
      "        \"Total distance\": best[n],",
      "        \"Vehicles\": vehicles[n],",
      "        \"Shortest distance that serves the first customers of the order\": best,",
      "    }",
      "",
    ].join("\n"),
    objective: { sense: "min", source: "total_distance(order)" },
    // the routes behind the best known value, 191.81 with 3 vehicles, one after another
    reference: {
      label: "Best known plan, with 3 vehicles",
      solution: { order: [13, 17, 18, 19, 15, 16, 14, 12, 5, 3, 7, 8, 10, 11, 9, 6, 4, 2, 1, 20, 24, 25, 23, 22, 21].map((c) => c - 1) },
    },
    run: { name: "Quick run", method: "sa", settings: { space: "native", selection: "chain", initial_temp: 10, final_temp: 0.01, mutation_step_size: 0.3, mutation_step_size_damp: 1 }, budget: 100000, seed: 1 },
  };
  // the nearest-neighbor order from every first customer, cut by the same rule: the best of them is the plan in use today
  const value = (order: number[]) => testCandidate(parseProject(structuredClone(project)), { order }).objective;
  const nearest = range(n).map((first) => {
    const order = [first];
    while (order.length < n) {
      const from = order[order.length - 1] + 1;
      const rest = range(n).filter((c) => !order.includes(c));
      order.push(rest.reduce((best, c) => (distance[from][c + 1] < distance[from][best + 1] ? c : best)));
    }
    return order;
  });
  const order = nearest.reduce((best, o) => (value(o) < value(best) ? o : best));
  save("vrptw", { ...project, baseline: { label: "Best nearest-neighbor order", solution: { order } } });
}

// The names and descriptions, for the cards of the start page. The app shows them without
// loading the projects, which it fetches one by one when a card is used.
writeFileSync(here("applications.ts"), "// Written by make_applications.ts. Do not edit it: a test compares it with the project files.\n" +
  `export const APPLICATIONS = ${JSON.stringify(listed, null, 2)};\n`);
