// The snippets of "Insert Snippet": ready functions in Studio's language (spec/language.md) that
// a user inserts and adapts. Each takes everything it uses as arguments, so it translates in any
// project, and `call` shows how to use it. The texts are data, with no browser code:
// spec/language/cases.py reads them, real Python answers each call, and the translator's tests
// must give the same values. A snippet the language refuses would be worse than none.

export interface Snippet {
  id: string;
  group: string;
  title: string;
  /** One line: what it does, and what its arguments are. */
  text: string;
  /** One function definition, inserted as it is in Functions. */
  code: string;
  /** A call of it, inserted in an expression. Its names are those of the test inputs in spec/language/cases.py. */
  call: string;
}

export const SNIPPET_GROUPS = [
  "Distances and Routes",
  "Assignments and Schedules",
  "Penalties and Constraints",
  "Statistics and Fitting",
  "Packing and Selection",
  "General Helpers",
];

const def = (lines: string[]) => `${lines.join("\n")}\n`;

export const SNIPPETS: Snippet[] = [
  // Distances and routes
  {
    id: "tour_length", group: "Distances and Routes", title: "Tour Length",
    text: "The length of a closed tour that returns to its start. route is an ordering, d a table of distances.",
    code: def([
      "def tour_length(route, d):",
      "    total = d[route[-1], route[0]]",
      "    for i in range(len(route) - 1):",
      "        total += d[route[i], route[i + 1]]",
      "    return total",
    ]),
    call: "tour_length(route, distance)",
  },
  {
    id: "path_length", group: "Distances and Routes", title: "Path Length",
    text: "The length of an open path from its first stop to its last. route is an ordering, d a table of distances.",
    code: def([
      "def path_length(route, d):",
      "    total = 0",
      "    for i in range(len(route) - 1):",
      "        total += d[route[i], route[i + 1]]",
      "    return total",
    ]),
    call: "path_length(route, distance)",
  },
  {
    id: "point_distance", group: "Distances and Routes", title: "Distance Between Two Points",
    text: "The straight-line distance between points i and j. xs and ys hold the x and y positions.",
    code: def([
      "def point_distance(xs, ys, i, j):",
      "    dx = xs[i] - xs[j]",
      "    dy = ys[i] - ys[j]",
      "    return ops.sqrt(dx * dx + dy * dy)",
    ]),
    call: "point_distance(px, py, 0, 3)",
  },
  {
    id: "tour_length_xy", group: "Distances and Routes", title: "Tour Length From Positions",
    text: "The length of a closed tour, measured straight from the positions xs and ys. route is an ordering.",
    code: def([
      "def tour_length_xy(route, xs, ys):",
      "    x = xs[route]",
      "    y = ys[route]",
      "    dx = x - ops.roll(x, -1)",
      "    dy = y - ops.roll(y, -1)",
      "    return sum(ops.sqrt(dx * dx + dy * dy))",
    ]),
    call: "tour_length_xy(route, px, py)",
  },
  {
    id: "routes_length", group: "Distances and Routes", title: "Length of Vehicle Routes",
    text: "The total length of routes that each start and end at a depot. groups is an ordered partition, d has the depot in row 0 and item i in row i + 1.",
    code: def([
      "def routes_length(groups, d):",
      "    total = 0",
      "    for g in groups:",
      "        if len(g) == 0:",
      "            continue",
      "        total += d[0, g[0] + 1] + d[g[-1] + 1, 0]",
      "        for i in range(len(g) - 1):",
      "            total += d[g[i] + 1, g[i + 1] + 1]",
      "    return total",
    ]),
    call: "routes_length(groups, distance)",
  },
  {
    id: "route_overload", group: "Distances and Routes", title: "Overload of Vehicle Routes",
    text: "How much the routes carry above the capacity of a vehicle, added over the routes. groups is a partition, q the demand of each item, cap the capacity.",
    code: def([
      "def route_overload(groups, q, cap):",
      "    total = 0",
      "    for g in groups:",
      "        load = sum(q[g])",
      "        total += max(0, load - cap)",
      "    return total",
    ]),
    call: "route_overload(groups, demand, capacity)",
  },

  // Assignments and schedules
  {
    id: "assignment_cost", group: "Assignments and Schedules", title: "Assignment Cost",
    text: "The total cost of giving each item i to the worker assign[i]. c is a table with one row per item and one column per worker.",
    code: def([
      "def assignment_cost(assign, c):",
      "    total = 0",
      "    for i in range(len(assign)):",
      "        total += c[i, assign[i]]",
      "    return total",
    ]),
    call: "assignment_cost(assign, cost)",
  },
  {
    id: "machine_loads", group: "Assignments and Schedules", title: "Load of Each Machine",
    text: "A list with the total time t of the jobs on each machine. assign gives the machine of each job, machines is their number.",
    code: def([
      "def machine_loads(assign, t, machines):",
      "    load = ops.zeros(machines)",
      "    for i in range(len(assign)):",
      "        load[assign[i]] += t[i]",
      "    return load",
    ]),
    call: "sum(machine_loads(assign, duration, 3))",
  },
  {
    id: "makespan", group: "Assignments and Schedules", title: "Makespan of Parallel Machines",
    text: "The time at which the busiest machine finishes. t is the time of each job, assign gives its machine, machines is their number.",
    code: def([
      "def makespan(assign, t, machines):",
      "    load = ops.zeros(machines)",
      "    for i in range(len(assign)):",
      "        load[assign[i]] += t[i]",
      "    return ops.max(load)",
    ]),
    call: "makespan(assign, duration, 3)",
  },
  {
    id: "completion_times", group: "Assignments and Schedules", title: "Completion Times of a Sequence",
    text: "A list with the time at which each job finishes when the jobs, with times t, run one after another in the given order.",
    code: def([
      "def completion_times(order, t):",
      "    done = ops.zeros(len(order))",
      "    time = 0",
      "    for job in order:",
      "        time += t[job]",
      "        done[job] = time",
      "    return done",
    ]),
    call: "sum(completion_times(route, duration))",
  },
  {
    id: "total_tardiness", group: "Assignments and Schedules", title: "Total Tardiness",
    text: "How late the jobs finish after their deadlines, added up, when they run one after another in the given order. t is the time of each job.",
    code: def([
      "def total_tardiness(order, t, deadline):",
      "    time = 0",
      "    late = 0",
      "    for job in order:",
      "        time += t[job]",
      "        late += max(0, time - deadline[job])",
      "    return late",
    ]),
    call: "total_tardiness(route, duration, due)",
  },
  {
    id: "weighted_completion", group: "Assignments and Schedules", title: "Weighted Completion Time",
    text: "The sum of each job's finishing time times its weight w, when the jobs run one after another in the given order. t is the time of each job.",
    code: def([
      "def weighted_completion(order, t, w):",
      "    time = 0",
      "    total = 0",
      "    for job in order:",
      "        time += t[job]",
      "        total += w[job] * time",
      "    return total",
    ]),
    call: "weighted_completion(route, duration, weight)",
  },
  {
    id: "color_conflicts", group: "Assignments and Schedules", title: "Coloring Conflicts",
    text: "The number of edges whose two ends have the same color. pairs is a table of whole numbers with one row per edge.",
    code: def([
      "def color_conflicts(colors, pairs):",
      "    count = 0",
      "    for edge in pairs:",
      "        if colors[edge[0]] == colors[edge[1]]:",
      "            count += 1",
      "    return count",
    ]),
    call: "color_conflicts(colors, edges)",
  },
  {
    id: "count_distinct", group: "Assignments and Schedules", title: "Number of Different Values",
    text: "How many different values a list of whole numbers from 0 to k - 1 holds, for example the colors or machines in use.",
    code: def([
      "def count_distinct(values, k):",
      "    seen = ops.zeros(k)",
      "    for v in values:",
      "        seen[v] = 1",
      "    return sum(seen)",
    ]),
    call: "count_distinct(colors, 3)",
  },

  // Penalties and constraints
  {
    id: "above_limit", group: "Penalties and Constraints", title: "Excess Over a Limit",
    text: "How far a number goes above a limit, and 0 when it stays below.",
    code: def([
      "def above_limit(value, limit):",
      "    return max(0, value - limit)",
    ]),
    call: "above_limit(sum(weight * take), capacity)",
  },
  {
    id: "shortfall", group: "Penalties and Constraints", title: "Shortfall Below a Minimum",
    text: "How far a number falls below a minimum, and 0 when it reaches it.",
    code: def([
      "def shortfall(value, minimum):",
      "    return max(0, minimum - value)",
    ]),
    call: "shortfall(sum(value * take), 30)",
  },
  {
    id: "outside_range", group: "Penalties and Constraints", title: "Distance Outside a Range",
    text: "How far a number lies outside the range from low to high, and 0 inside it.",
    code: def([
      "def outside_range(value, low, high):",
      "    if value < low:",
      "        return low - value",
      "    if value > high:",
      "        return value - high",
      "    return 0",
    ]),
    call: "outside_range(sum(x), 0, 2)",
  },
  {
    id: "total_excess", group: "Penalties and Constraints", title: "Total Excess of a List",
    text: "How far the elements of a list go above a limit, added up. The limit is a number or a list of the same length.",
    code: def([
      "def total_excess(a, limit):",
      "    return sum(ops.maximum(a - limit, 0))",
    ]),
    call: "total_excess(x, 1)",
  },
  {
    id: "squared_excess", group: "Penalties and Constraints", title: "Squared Excess of a List",
    text: "The squares of the excess of each element over a limit, added up. Large breaches weigh more than small ones.",
    code: def([
      "def squared_excess(a, limit):",
      "    e = ops.maximum(a - limit, 0)",
      "    return sum(e * e)",
    ]),
    call: "squared_excess(x, 1)",
  },
  {
    id: "repeats", group: "Penalties and Constraints", title: "Number of Repeats",
    text: "How many elements of a list of whole numbers from 0 to k - 1 repeat a value that came before. 0 means all are different.",
    code: def([
      "def repeats(values, k):",
      "    count = ops.zeros(k)",
      "    for v in values:",
      "        count[v] += 1",
      "    return sum(ops.maximum(count - 1, 0))",
    ]),
    call: "repeats(assign, 3)",
  },
  {
    id: "budget_gap", group: "Penalties and Constraints", title: "Gap From a Total",
    text: "How far the sum of a list is from a required total, in either direction.",
    code: def([
      "def budget_gap(a, total):",
      "    return abs(sum(a) - total)",
    ]),
    call: "budget_gap(share, 1)",
  },

  // Statistics and fitting
  {
    id: "sse", group: "Statistics and Fitting", title: "Sum of Squared Errors",
    text: "The squares of the differences between a model's values and the measured ones, added up.",
    code: def([
      "def sse(model, measured):",
      "    d = model - measured",
      "    return sum(d * d)",
    ]),
    call: "sse(px, py)",
  },
  {
    id: "rmse", group: "Statistics and Fitting", title: "Root Mean Square Error",
    text: "The square root of the mean squared difference between a model's values and the measured ones.",
    code: def([
      "def rmse(model, measured):",
      "    d = model - measured",
      "    return ops.sqrt(ops.mean(d * d))",
    ]),
    call: "rmse(px, py)",
  },
  {
    id: "mae", group: "Statistics and Fitting", title: "Mean Absolute Error",
    text: "The mean size of the differences between a model's values and the measured ones.",
    code: def([
      "def mae(model, measured):",
      "    return ops.mean(ops.abs(model - measured))",
    ]),
    call: "mae(px, py)",
  },
  {
    id: "line_sse", group: "Statistics and Fitting", title: "Error of a Straight Line",
    text: "The sum of squared errors of the line p[0] + p[1] * xd through the measured points xd and yd.",
    code: def([
      "def line_sse(p, xd, yd):",
      "    d = p[0] + p[1] * xd - yd",
      "    return sum(d * d)",
    ]),
    call: "line_sse(p, xd, yd)",
  },
  {
    id: "polynomial", group: "Statistics and Fitting", title: "Polynomial Values",
    text: "A list with coef[0] + coef[1] * xs + coef[2] * xs * xs and so on, for each element of xs. coef holds the coefficients.",
    code: def([
      "def polynomial(coef, xs):",
      "    y = xs * 0 + coef[len(coef) - 1]",
      "    for k in range(len(coef) - 2, -1, -1):",
      "        y = y * xs + coef[k]",
      "    return y",
    ]),
    call: "sum(polynomial(c, xd))",
  },
  {
    id: "variance", group: "Statistics and Fitting", title: "Variance",
    text: "The mean squared distance of the elements of a list from their mean.",
    code: def([
      "def variance(a):",
      "    d = a - ops.mean(a)",
      "    return ops.mean(d * d)",
    ]),
    call: "variance(yd)",
  },
  {
    id: "max_relative_error", group: "Statistics and Fitting", title: "Largest Relative Error",
    text: "The largest difference between a model's value and the measured one, as a fraction of the measured value.",
    code: def([
      "def max_relative_error(model, measured):",
      "    return ops.max(ops.abs(model - measured) / ops.abs(measured))",
    ]),
    call: "max_relative_error(px + 1, py)",
  },

  // Packing and selection
  {
    id: "total_value", group: "Packing and Selection", title: "Total Value of the Chosen Items",
    text: "The value v of the items that take marks with 1. take is a list of yes or no values.",
    code: def([
      "def total_value(take, v):",
      "    return sum(v * take)",
    ]),
    call: "total_value(take, value)",
  },
  {
    id: "knapsack_overweight", group: "Packing and Selection", title: "Overweight of a Knapsack",
    text: "How far the total weight of the chosen items goes above the capacity cap. w is the weight of each item, and take is a list of yes or no values.",
    code: def([
      "def knapsack_overweight(take, w, cap):",
      "    return max(0, sum(w * take) - cap)",
    ]),
    call: "knapsack_overweight(take, weight, capacity)",
  },
  {
    id: "bin_overflow", group: "Packing and Selection", title: "Overflow of Bins",
    text: "How far the bins are filled above their capacity cap, added over the bins. assign gives the bin of each item, bins is their number.",
    code: def([
      "def bin_overflow(assign, w, bins, cap):",
      "    load = ops.zeros(bins)",
      "    for i in range(len(assign)):",
      "        load[assign[i]] += w[i]",
      "    return sum(ops.maximum(load - cap, 0))",
    ]),
    call: "bin_overflow(assign, weight, 3, capacity)",
  },
  {
    id: "bins_used", group: "Packing and Selection", title: "Number of Bins in Use",
    text: "How many bins hold at least one item. assign gives the bin of each item, bins is their number.",
    code: def([
      "def bins_used(assign, bins):",
      "    used = ops.zeros(bins)",
      "    for b in assign:",
      "        used[b] = 1",
      "    return sum(used)",
    ]),
    call: "bins_used(assign, 4)",
  },
  {
    id: "facility_cost", group: "Packing and Selection", title: "Facility Location Cost",
    text: "The fixed cost of the open facilities plus each customer's distance to the nearest open one. is_open is a list of yes or no values, f is the fixed cost of each facility, dc has one row per customer and one column per facility.",
    code: def([
      "def facility_cost(is_open, f, dc):",
      "    if sum(is_open) == 0:",
      "        return ops.inf",
      "    total = sum(f * is_open)",
      "    for row in dc:",
      "        total += min(row[j] for j in range(len(is_open)) if is_open[j] == 1)",
      "    return total",
    ]),
    call: "facility_cost(is_open, fixed, cost)",
  },
  {
    id: "portfolio_return", group: "Packing and Selection", title: "Expected Return of a Portfolio",
    text: "The expected return of the shares in share, given the expected return r of each asset.",
    code: def([
      "def portfolio_return(share, r):",
      "    return ops.dot(share, r)",
    ]),
    call: "portfolio_return(share, mu)",
  },
  {
    id: "portfolio_variance", group: "Packing and Selection", title: "Variance of a Portfolio",
    text: "The variance of the return of the shares in share, given the covariance table s of the assets.",
    code: def([
      "def portfolio_variance(share, s):",
      "    return ops.dot(share, ops.dot(s, share))",
    ]),
    call: "portfolio_variance(share, cov)",
  },

  // General helpers
  {
    id: "normalized", group: "General Helpers", title: "Scale a List to 0 to 1",
    text: "The list moved and scaled so that its smallest element is 0 and its largest is 1.",
    code: def([
      "def normalized(a):",
      "    low = ops.min(a)",
      "    return (a - low) / (ops.max(a) - low)",
    ]),
    call: "sum(normalized(x))",
  },
  {
    id: "keys_to_order", group: "General Helpers", title: "Order From Random Keys",
    text: "An ordering from a list of decimal numbers: the position of the smallest first. Turns decimal variables into a route.",
    code: def([
      "def keys_to_order(keys):",
      "    return ops.argsort(keys)",
    ]),
    call: "keys_to_order(x)",
  },
  {
    id: "count_above", group: "General Helpers", title: "Count Above a Limit",
    text: "How many elements of a list are greater than a limit.",
    code: def([
      "def count_above(a, limit):",
      "    return sum(a > limit)",
    ]),
    call: "count_above(x, 0.5)",
  },
  {
    id: "weighted_sum", group: "General Helpers", title: "Weighted Sum of Two Goals",
    text: "One number from two goals: w times the first plus 1 - w times the second, with w from 0 to 1.",
    code: def([
      "def weighted_sum(first, second, w):",
      "    return w * first + (1 - w) * second",
    ]),
    call: "weighted_sum(sum(x), sum(px), 0.25)",
  },
];
