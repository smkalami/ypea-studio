// What the guide to the language says (spec/language.md, in the words of a user). The texts are
// data, apart from the page that shows them, so that a test can translate every example: an
// example that the language refuses would be worse than no guide. No browser code.

export interface GuideSection {
  title: string;
  /** Short statements, each one a line of its own. */
  points: string[];
  /** Function definitions that show the points at work. */
  code?: string;
  /** An expression that calls the example, for the test. It is not shown. */
  call?: string;
}

/** The names of `ops` by what they do. A test keeps this list equal to the language's own table. */
export const OPS_GROUPS: { title: string; names: string[]; note?: string }[] = [
  { title: "Constants", names: ["pi", "e", "inf"] },
  { title: "Making lists", names: ["array", "zeros", "ones", "arange"], note: "ops.array([a, b, c]), ops.zeros(n), ops.ones(n), ops.arange(n)" },
  { title: "Totals", names: ["sum", "mean", "prod", "min", "max"], note: "On a table, axis=0 goes down the columns and axis=1 along the rows." },
  { title: "Positions and order", names: ["argmin", "argmax", "argsort", "sort", "cumsum", "roll"], note: "Lists only. ops.roll(a, -1) moves every element one place toward the start." },
  { title: "Element by element", names: ["sqrt", "abs", "floor", "ceil", "round", "sign", "minimum", "maximum", "clip", "where", "exp", "log", "sin", "cos", "tan"], note: "ops.where(condition, a, b) picks from a or b for each element." },
  { title: "Products", names: ["dot"], note: "Two lists, or a table and a list." },
];

export const BUILTIN_NAMES = ["sum", "min", "max", "abs", "len", "range"];

export const GUIDE: GuideSection[] = [
  {
    title: "Where code goes and what it can use",
    points: [
      "The objective and each side of a constraint take one expression. The objective and the left side of a constraint can be a function written as Python code instead.",
      "An expression can use the variables, the data, your functions, the built-in functions and ops.",
      "As in NumPy, np.sum(a) is another way to write ops.sum(a). np.array, np.sort, np.argsort, np.argmin and np.argmax are refused, because NumPy's own work differently: use the ops ones.",
      "A function gets the variables as its arguments. It can use the data and the functions defined above it.",
      "Positions start at 0. A comment starts with #.",
    ],
    code: "def total_weight(take):\n    # weight is a data column\n    return sum(weight * take)\n",
    call: "total_weight(take)",
  },
  {
    title: "Numbers, lists and tables",
    points: [
      "Arithmetic works on single numbers and, element by element, on whole lists and tables: + - * / // % **.",
      "a[i] is one element, a[-1] the last one, a[i:j] a slice, and a[positions] picks several at once.",
      "t[i] is a row of a table and t[i, j] one element.",
      "Comparisons give truth values, which count as 1 and 0: sum(a > 0) counts the positive elements.",
      "Whole numbers are exact up to 2**53. A whole number that reaches 2**53 in size stops with an error, because Python would keep every digit and NumPy would wrap around.",
    ],
    code: "def parts(a, t):\n    first = a[0]\n    last = a[-1]\n    middle = a[1:3]\n    smallest_first = a[ops.argsort(a)]\n    return first + last + sum(middle) + smallest_first[0] + t[1, 2] + sum(t[0])\n",
    call: "parts(x, t)",
  },
  {
    title: "Tensors: data of three or more axes",
    points: [
      "A tensor holds a value for every combination of its positions, such as a cost for each worker, task and shift. cost[w, t, s] is one value, with one position for each axis.",
      "Fewer positions take a part: cost[w] is a table and cost[w, t] a list, which work like any table and list.",
      "len(cost) is the size of the first axis, and cost.shape[k] the size of axis k. ops.sum, ops.mean, ops.prod, ops.min and ops.max take the whole tensor.",
      "Anything else, such as cost * 2 or a loop over cost, works on a part, not on the whole tensor.",
      "A variable of three or more axes, such as a plan x[p, t, s], is read the same way. A function takes its parts, as in plan_cost(x[p], p), never the whole variable.",
    ],
    code: "def assigned_cost(task, shift):\n    # cost is a tensor of workers by tasks by shifts\n    total = 0.0\n    for w in range(len(cost)):\n        total += cost[w, task[w], shift[w]]\n    return total + ops.min(cost[0]) * cost.shape[2]\n",
    call: "assigned_cost(take, take)",
  },
  {
    title: "Conditions",
    points: [
      "if, elif and else, with and, or, not, and chains such as 0 <= v < 10.",
      "In one line: a if condition else b.",
      "For a whole list at once, use ops.where(condition, a, b).",
    ],
    code: "def penalty(load, limit):\n    if load <= limit:\n        return 0\n    elif load <= 2 * limit:\n        return load - limit\n    else:\n        return 10 * (load - limit)\n\n\ndef sign_of(v):\n    return 1 if v > 0 else -1\n",
    call: "penalty(x[0], 2) + sign_of(x[1])",
  },
  {
    title: "Loops",
    points: [
      "for goes through range(...), a list, the rows of a table, the groups of a partition, or [a, b, c].",
      "while repeats as long as its condition holds. A while loop that makes more than 10 million rounds stops with an error.",
      "break leaves the loop, continue starts the next round, and pass does nothing.",
    ],
    code: "def tour_length(route):\n    total = 0\n    for i in range(len(route) - 1):\n        total += distance[route[i], route[i + 1]]\n    return total\n\n\ndef first_above(a, limit):\n    i = 0\n    while i < len(a):\n        if a[i] > limit:\n            break\n        i += 1\n    return i\n",
    call: "tour_length(route) + first_above(x, 1)",
  },
  {
    title: "Comprehensions",
    points: [
      "Inside sum(...), min(...) and max(...): sum(v * v for v in a if v > 0).",
      "sum(...) of decimal numbers that are written out, such as sum(0.1 for i in range(10)), is refused, because Python's answer depends on its version. Use ops.sum(ops.array([...])).",
      "As a new list: ops.array([v * 2 for v in a]).",
      "In a loop: for v in [q * 2 for q in a].",
      "Anywhere else a comprehension is refused. Wrap it in ops.array([...]) to keep its values as a list.",
    ],
    code: "def squares(a):\n    return ops.array([v * v for v in a])\n\n\ndef count_positive(a):\n    return sum(1 for v in a if v > 0)\n",
    call: "sum(squares(x)) + count_positive(x)",
  },
  {
    title: "Names and changing a list",
    points: [
      "name = value, and += -= *= /= on single numbers. Several at once: a, b = b, a.",
      "a[i] = value and t[i, j] = value change one element, also with += and the like.",
      "Only a list that the function made itself can be changed, for example one from ops.zeros(n) or from arithmetic. A variable, data or an argument cannot: make a copy first with mine = a * 1.",
      "A list keeps its kind: a decimal number cannot go into a list of whole numbers such as ops.arange(n).",
    ],
    code: "def reversed_part(route, i, j):\n    p = route * 1\n    while i < j:\n        p[i], p[j] = p[j], p[i]\n        i += 1\n        j -= 1\n    return p\n\n\ndef counts(values, kinds):\n    c = ops.zeros(kinds)\n    for v in values:\n        c[v] += 1\n    return c\n",
    call: "sum(reversed_part(route, 1, 3)) + sum(counts(take, 2))",
  },
  {
    title: "Named results of a solution: details",
    points: [
      "A function named details, written in Functions, gives results to show beside a solution. Studio calls it once for the best solution of a run, for a tested candidate and in the report, never during the search.",
      "Its parameters are names of variables. It returns a dictionary written right after return: a name in quotes, a colon, and a number, a list of numbers, or a pair (t, y) of two lists of one length.",
      "Numbers are shown in a table, each list as a chart against its positions, and each pair as a chart of y against t. In a name such as \"Distance against stop\", the part after \" against \" labels the axis across. The exported script prints them.",
      "Every return gives the same names in the same order. Truth values are not taken: write (a > 1) * 1.",
      "Code cannot call details, and this is the only place for text in quotes, a dictionary and a pair.",
    ],
    code: "def details(route):\n    legs = distance[route, ops.roll(route, -1)]\n    return {\n        \"Tour length\": sum(legs),\n        \"Longest leg\": max(legs),\n        \"Length of each leg\": legs,\n        \"Distance against stop\": (ops.arange(len(legs)), ops.cumsum(legs)),\n    }\n",
  },
  {
    title: "What is not supported",
    points: [
      "import, class, lambda, try, and text in quotes (except the names of the results of details).",
      "Dictionaries (except the one that details returns), tuples (except its pairs), sets, and methods such as a.append(v) or a.sum(). Use the ops functions instead.",
      "Default values and names for arguments, and a function that calls itself or one defined below it.",
      "Assigning a slice or a whole row (a[i:j] = v, t[i] = row), and taking a list apart (a, b = pair).",
      "Every refusal comes with a message that names the line and says what to write instead.",
    ],
  },
];
