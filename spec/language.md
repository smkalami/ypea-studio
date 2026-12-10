# The limited Python syntax

Objectives, constraints and helper functions in a project are written in a small subset of Python. The app translates them to JavaScript (`engine/lang/`). A script exported from the app runs the same text unchanged in real Python with NumPy. This file is the contract between the two: the translator must give the value that real Python gives.

Real Python is the judge. `spec/language/cases.py` lists expressions with their inputs, `spec/language/make_cases.py` evaluates them in real Python and stores the answers in `spec/language/cases.json`, and the translator's tests compare against that file. Whole projects are compared too: `spec/parity/methods/constrained.json` runs objectives, functions and constraints through real Python inside ypea and through the translator inside the engine, and the runs must match. The `ops` functions are defined in Python by `spec/language/ops.py`, which an exported script will carry.

## 1. Where code appears and what it can see

| Field of the project file | Form | Names it can use |
| --- | --- | --- |
| `functions` | Zero or more `def` statements | Its own parameters and local names, data names, functions defined **earlier** in the text, the built-ins, `ops` |
| `objective.source` | One expression | Variable names, data names, the functions, the built-ins, `ops` |
| `constraints[].left` and `.right` | One expression each | The same as the objective |

- A function cannot see the variables. It gets them as arguments. This matches the exported script, where the functions are module-level code and the variables arrive in a solution object.
- A function can call only functions defined before it, so there is no recursion.
- One function name has a meaning of its own: `details`. See section 10.
- Every other name is rejected when the project is translated, with the line and column. This is the security rule: generated JavaScript can never reach the page, storage or the network.

## 2. Values

| Value | Comes from | In JavaScript | In Python |
| --- | --- | --- | --- |
| Number | Literals, scalar variables, arithmetic | `number` | `float`, `int`, or a NumPy scalar |
| Truth value | Comparisons, `True`, `False`, `not`, `and`, `or` | `boolean` | `bool` |
| List (1-D) | Variables, data columns, slices, `ops` | Typed array | 1-D NumPy array |
| Table (2-D) | Matrix data, table variables | Typed array with rows and columns | 2-D NumPy array |
| Tensor (3 or more axes) | Tensor data, and `real`, `integer` and `binary` variables of 3 or more axes | One typed array, its sizes written into the code | NumPy array of that shape |
| Groups | A `partition` variable | Array of integer lists | Python list of 1-D integer arrays |
| Range | `range(...)` | Loop bounds | `range` |

All numbers are 64-bit floats in the app. Whole numbers are exact below 2^53 (9,007,199,254,740,992), which is far beyond any position or count in a project. Python's whole numbers keep every digit, and NumPy's wrap around past 2^63, so the app cannot follow both: a whole number that reaches 2^53 in size through `+`, `-`, `*`, `**`, `sum`, `ops.sum`, `ops.prod`, `ops.cumsum` or `ops.dot`, with or without `axis=`, stops the run with an error that names its line (section 8). A product that overflows to infinity stops too. The cases marked `refused` in `cases.py` show where, with Python's answer beside them.

A truth value used in arithmetic counts as 1 or 0, with one exception that comes from NumPy: adding two truth values that both came from comparisons of data or variables gives "or" (1 or 0, never 2), and subtracting or negating them is an error. Use `sum(...)` to count.

There are no strings, dictionaries, tuples or sets, with one exception: the dictionary that `details` returns, with the pairs `(t, y)` that it may hold (section 10).

## 3. Statements (inside `def` only)

- `name = expression`, and `name += expression` with `-=`, `*=` and `/=`. The four short forms work on single numbers only, because NumPy would change a list in place and with it every name that holds the same list.
- Several names at once: `a, b = b, a + b`. There must be as many values on the right as names on the left, each written out. Every value is computed before anything is assigned, as in Python. Taking a list or the result of a call apart (`a, b = pair`) is not supported.
- An element: `a[i] = value`, `t[i, j] = value`, and the short forms `a[i] += value`. One element at a time, and the value must be a single number. See "Changing a list" below.
- A name set only inside a loop or inside one branch of an `if` cannot be used after it.
- `if`, `elif`, `else`. The condition must be a single number or truth value. A list as a condition is an error, as in NumPy.
- `for name in range(...)`, `for name in <list>`, `for name in <table>` (row by row), `for name in <groups>`, `for name in [a, b, c]`, and `for name in [<comprehension>]`.
- `while condition:`. The condition must be a single number or truth value.
- `break` and `continue` inside a loop, and `pass`.
- `return expression`. Every path through a function must end in a `return`. A `while True:` loop without a `break` counts as an end.

**Changing a list.** NumPy changes the memory of a list, for every name that shares it. A function that changed its argument would change the solver's own solution or the project's data. So only a list or table that the code made itself can be changed: one from `ops.zeros`, `ops.ones`, `ops.arange`, `ops.array`, from arithmetic, or from any other operation that gives a new list. A variable, data, an argument, a slice or row of one, and a value that may be one of these on some path are refused when the project is translated. `mine = a * 1` makes a copy that can be changed. Inside these limits the sharing is NumPy's: a second name for the list, a slice (`a[i:j]`) and a row of a table (`t[i]`, `for row in t`) see the change, and a change through them changes the list.

A list keeps its kind. NumPy would cut a decimal number to fit a list of whole numbers, and turn any number into a truth value for a list of truth values, without saying so. Both are refused when the project is translated. A whole number or a truth value can go into a list of decimal numbers.

Not supported, and rejected with a clear message and the line number: `class`, `import`, `lambda`, default and keyword parameters, `*args`, decorators, `global`, assignment to a slice or to several elements at once (`a[i:j] = v`, `a[idx] = v`, `t[i] = row`), strings and dictionaries (outside the return of `details`), tuples (other than a pair `(t, y)` in that return), sets, attribute access other than `ops.<name>`, `np.<name>` and `name.shape[k]` of data, method calls (so no `a.append(v)`), `else` after a loop, and `try`.

Indentation uses spaces. A tab in indentation is rejected.

## 4. Expressions

**Literals.** Whole and decimal numbers, with an optional exponent (`3`, `0.5`, `1e-3`). `True` and `False`.

**Operators**, with Python's precedence and associativity:

| Operator | Rule |
| --- | --- |
| `+ - *` | Exact, element by element on lists and tables |
| `/` | True division, always a float |
| `//` | Floor division as Python does it for floats (toward minus infinity) |
| `%` | Remainder with the sign of the divisor, as in Python |
| `**` | Right associative. `-x ** 2` is `-(x ** 2)`. A power of exactly `2` of a list or table is `x * x` on both sides and is exact. Every other power may differ from Python in the last digit, and that includes `** 2` of a single number: Python then calls the C library's power function, which on Windows differs from `x * x` for about 1 value in 2000. Write `x * x` when a single number must match exactly. |
| unary `-`, `+` | |
| `< <= > >= == !=` | Chained comparisons (`a < b < c`) work for single numbers as in Python. On lists they compare element by element and give a list of truth values, and a chain on lists is an error, as in NumPy. |
| `not`, `and`, `or` | Single truth values or numbers only. `and` and `or` evaluate the right side only when needed and give one of their two operands, as in Python (`2 and 3` is 3). |

**Shapes.** Arithmetic and comparisons work between two numbers, a number and a list or table, two lists of the same length, two tables of the same shape, and a table with a list whose length is the number of columns (the list applies to every row). Anything else is an error in the app. NumPy accepts one more case, a list of length 1 with a longer list, which the app refuses.

**Whole and decimal numbers.** The app tracks which values are whole (positions, counts, whole-number variables) and which are decimal (real variables, all data, the result of `/`). Only a whole number can be a position. Python refuses `x[2.0]`, and so does the app, when the project is translated. A name that holds a whole number on one path and a decimal on another is treated as decimal. A result of `ops.dot`, `ops.minimum`, `ops.maximum`, `ops.clip` or `ops.where` is whole when the values it picks or multiplies are all whole, as in NumPy, and decimal otherwise. Arithmetic on a value that may be decimal is not checked against 2^53, because a decimal number may be that large: on the path where it holds a whole number of 2^53 or more, it loses digits where Python keeps them.

**Division by zero** gives infinity or NaN where NumPy gives them (any operand that came from a variable or from data). The candidate then counts as the worst. With plain Python numbers on both sides, such as `1 / (len(a) - len(a))`, Python raises an error and stops the script, where the app gives infinity. This difference is known and accepted.

**Indexing.** Positions start at 0.

| Form | Meaning |
| --- | --- |
| `a[i]` | One element. A negative `i` counts from the end. |
| `a[i:j]`, `a[i:]`, `a[:j]` | A slice. Out-of-range ends are clamped, as in Python. No step. |
| `a[idx]` | Gather: `idx` is a list of whole numbers, and the result has its length. |
| `t[i]` | Row `i` of a table. |
| `t[i, j]` | One element of a table. |
| `t[rows, cols]` | Paired positions: element `k` of the result is `t[rows[k], cols[k]]`. One of the two may be a single number. |
| `g[i]` | Group `i` of a partition. |
| `c[i, j, k]` | One element of a tensor: one position for each axis. |
| `c[i]`, `c[i, j]` | A part of a tensor with fewer positions: a table when two axes are left, a list when one is left. It shares the tensor's memory, as in NumPy. |
| `d.shape[k]` | The size of data `d` along axis `k`, a whole number written out (negative counts from the end). |

A position that is out of range is an error on both sides. It stops the run with a message that names the field and the line. A position that is or may be a decimal number is refused when the project is translated.

**Tensors.** Data may have any number of axes from 1 to 8, and so may a `real`, `integer` or `binary` variable (a `fixed_sum` variable too). A tensor of one axis is a list and one of two axes is a table, as in NumPy. A tensor of 3 or more axes, data or a variable alike, is read only through these forms:

- positions, each a single whole number: one for each axis gives a number, and one or two fewer give a table or a list (the part of 3 or more axes that fewer positions would give is refused),
- `len(c)`, the size of its first axis, and `c.shape[k]` (for data only, see below),
- `ops.sum(c)`, `ops.mean(c)`, `ops.prod(c)`, `ops.min(c)` and `ops.max(c)` (and the same names under `np`), over all its values, without `axis=`.

Anything else is refused when the project is translated: the tensor by itself, arithmetic and comparisons with it, `sum`, `min`, `max` and `abs` of it, other `ops` functions, a slice, lists or ranges of positions, `for` over it, keeping it under another name, passing it to a function and returning it. A part taken with positions is an ordinary list or table, so everything above works on it. Data is never changed, and neither is a part of a tensor, unless it is copied first (`m = c[i] * 1`).

A function sees a variable only as an argument, and a whole tensor is never an argument. So a variable of 3 or more axes is used in a function through its parts: the objective `ops.sum(ops.array([plan(x[p], p) for p in range(len(x))]))` passes table `x[p]` to the function `plan`, which reads `m[t, s]`. For the same reason `details` cannot take such a variable as a parameter. A part of a variable is the solver's own memory, so it is never changed either, unless it is copied first.

`name.shape[k]` works on the name of data only (a column, a vector, a matrix or a tensor), because data is a NumPy array in every exported script, and a variable, an argument or a local name may not be. `k` is a whole number written out, within the axes of the data. The whole shape, a tuple in Python, is not offered.

**Conditional expressions.** `a if condition else b` gives `a` when the condition holds and `b` otherwise. Only the chosen side is computed. The condition must be a single number or truth value, and both sides must be the same kind of value (two numbers, two lists, or two tables).

**Comprehensions.** `expression for name in values`, with any number of `if condition` parts after it, and one `for`. The values are what a `for` statement accepts. The name lives only inside the comprehension. Each element must be a single number. In Python a comprehension gives a Python list, which behaves differently from a NumPy list (`* 2` repeats it, `+` joins two of them). So a comprehension is accepted only where the two cannot be told apart:

| Form | Meaning |
| --- | --- |
| `sum(v * v for v in a)`, `min(...)`, `max(...)` | With or without square brackets. Python's own `sum`, `min` and `max`: in index order, from the whole number 0, the first of equal values. |
| `ops.array([v * 2 for v in a if v > 0])` | A list of decimal numbers, as `ops.array([a, b, c])` gives. |
| `for v in [q * 2 for q in a]:` | The loop goes through the values. |

Anywhere else it is refused, with the advice to wrap it in `ops.array([...])`.

One more refusal: `sum` of a comprehension whose elements are, or may be, decimal numbers that do not come from a variable or from data, such as `sum(0.1 for i in range(10))`. Since Python 3.12 the built-in `sum` corrects for lost digits when it adds plain Python floats, so that sum is 1.0 there and 0.9999999999999999 in Python 3.11, and the correction is dropped when a NumPy value comes. `ops.sum(ops.array([...]))` and a loop with `total += v` give one answer everywhere. Values from variables and data are NumPy values, which `sum` adds in index order in every version.

**Calls.** Functions from `functions`, the built-ins, and `ops.<name>`, with positional arguments only (the one exception is `axis=` in `ops`).

## 5. Built-ins

These six keep their Python meaning. Nothing else from Python's built-ins is available.

| Call | Meaning |
| --- | --- |
| `sum(a)` | Adds the elements of a list **in index order**. This is what Python's `sum` does on a NumPy array, and it is exact on both sides. On a table it adds the rows and gives a list. |
| `min(a)`, `max(a)` | Smallest and largest element of a list. With two or more numbers, `min(a, b, ...)`. |
| `abs(x)` | Absolute value of a number, or of every element. |
| `len(a)` | Number of elements of a list, rows of a table, groups, or the size of the first axis of a tensor. |
| `range(n)`, `range(a, b)`, `range(a, b, step)` | Whole numbers, for `for` loops and as positions (`t[range(n), idx]`). |

## 6. The `ops` namespace

Array operations live in `ops`. Each name means what the NumPy function of the same name means, so a NumPy user can guess them, and `spec/language/ops.py` defines them exactly.

| Group | Names |
| --- | --- |
| Constants | `ops.pi`, `ops.e`, `ops.inf` |
| Making lists | `ops.array([a, b, c])`, `ops.zeros(n)`, `ops.ones(n)`, `ops.arange(n)` |
| Reductions (`axis=0` or `axis=1` on tables) | `ops.sum`, `ops.mean`, `ops.prod`, `ops.min`, `ops.max` |
| Positions (lists only) | `ops.argmin`, `ops.argmax`, `ops.argsort` (stable), `ops.sort`, `ops.cumsum`, `ops.roll(a, k)` |
| Element by element | `ops.sqrt`, `ops.abs`, `ops.floor`, `ops.ceil`, `ops.round` (halves go to the even neighbor), `ops.sign`, `ops.minimum(a, b)`, `ops.maximum(a, b)`, `ops.clip(a, low, high)`, `ops.where(condition, a, b)` |
| Element by element, last digit may differ | `ops.exp`, `ops.log`, `ops.sin`, `ops.cos`, `ops.tan` |
| Products | `ops.dot(a, b)` for two lists, or a table and a list. The last digit may differ. |

**`np` as another name.** `np.<name>` means `ops.<name>`, and an exported script runs it with real NumPy. It takes only the names whose NumPy function gives the same value of the same kind. Five are refused: `np.array` keeps whole numbers and truth values as they are, the default sort of `np.sort` and `np.argsort` does not keep equal values in order, and `np.argmin` and `np.argmax` give a NumPy whole number where the `ops` ones give a Python one (`(ops.argmin(a) + 1) ** -1` is 0.5, and with `np` it is an error). The length in `np.zeros`, `np.ones` and `np.arange` must be a whole number, because NumPy refuses a decimal length or gives decimals from `arange`. The shift in `np.roll` must be a whole number too, because NumPy documents it as one, although its recent releases drop the decimals as `ops.roll` does. Every other name of NumPy is refused, and so is `np` used as a value or as a name of the code.

`ops.sum` and `ops.mean` add the way NumPy adds (in pairs, see `engine/numpy.ts`, also with `axis=0` on a table of one column), so they are exact on both sides and can differ from the built-in `sum` in the last digit. `ops.roll(a, -1)` moves every element one place toward the start, so `a[ops.roll(idx, -1)]` is "the next one, wrapping around".

## 7. How closely the two sides match

- **Exact.** Everything built from `+ - * /`, `//`, `%`, `** 2`, comparisons, indexing, `sum`, `min`, `max`, `abs`, `len`, and every `ops` function outside the two "last digit may differ" groups.
- **Within a relative 1e-12.** `**` with a power other than 2, `** 2` of a single number, `ops.exp`, `ops.log`, `ops.sin`, `ops.cos`, `ops.tan`, `ops.dot`. A case that uses one of these is marked `approx` in `cases.py`.
- **Errors.** A case that raises `IndexError`, `ValueError` or `TypeError` in Python must be an error in the app. The kind is recorded, and the wording is the app's own.

## 8. Choices that are stricter than Python

Where Python gives a value but the meaning is doubtful or differs between Python and NumPy, the app refuses the text. `spec/language/cases.py` lists every such form under REJECTS. The main ones: a truth list as a position (`x[x > 1]`), slices and gathers on tables, `ops` functions on a `range`, the short assignment forms on lists, a comprehension kept as a value, a change to a list that the code did not make itself, a tensor used other than through its positions (section 4), one-line `if` and `def`, and number forms such as `0x10` and `1_000`.

Two checks are stricter than Python and happen only when the code runs. A whole number of 2^53 or more in size is an error (section 2). The built-in `sum` of a list of whole numbers checks every step, so it also stops when a step on the way reaches 2^53 and the end does not. `ops.sum`, `ops.dot`, the built-in `sum` of a table and sums with `axis=` add up the sizes of the numbers they add (or of the products, for `ops.dot`), and stop when that reaches 2^53, so they also stop on numbers of both signs whose sum stays smaller. A product of whole numbers that becomes infinite stops even when a later 0 would bring Python's answer back to 0. And a pair `(t, y)` of `details` whose two lists differ in length is an error, because the lengths of lists such as `x[0:k]` are known only then. Python would keep such a tuple, but `np.stack` and matplotlib's `plot` refuse it, and the exported script prints a pair through `np.stack`, so it stops there too.

Data columns and matrices count as decimal numbers, as a CSV reader would give them, so a data column cannot be a position. This is provisional: a project may later mark a column as whole numbers.

A `for` loop over a huge range is not stopped by the app. It runs until the user cancels the run. A `while` loop is stopped after 10 million rounds, with an error that names its line, because a condition that never becomes false is an easy mistake and would otherwise freeze the page. Python would go on forever.

## 9. Generated JavaScript

- The translator emits one JavaScript function per expression. User names never appear as JavaScript identifiers or property names without a prefix, and no generated code reads a property whose name comes from the user's text.
- Shapes are known when a project is translated (variables and data have fixed shapes), so the translator can check shapes early and choose loops over temporary arrays. Correctness comes first. A `for` over `range` with a step written as a number has a plain loop header. A position that the range proves in range is read without a check: the start is written as 0 or more, the step as a positive number, and the stop is a written number no larger than the axis, or `len` of the very name being read when the loop never gives that name a new value. Data sizes are written into the code as numbers, a part of a tensor is read in place, and `ops.sum`, `ops.mean` and `ops.prod` of whole data are computed once. The translation with all of this turned off gives the same values, which a test checks for every example and parity project.
- Before the code runs, a second lock checks it: only certain characters, and every word is a number (digits, an optional fraction and an optional exponent) or one of the generator's own names. Speed is guarded by a test (the target is 100,000 evaluations per second in one worker for the 50-city route objective).
- A runtime error carries the field (`objective`, a constraint's name, or a function's name) and the line.
- The names of the results of `details` never enter the generated code. The function returns an array of its values, and the names are kept apart, as data, in the order of the array.

## 10. The function `details`

A project may define one function named `details`. Studio calls it once for a solution, never during a search: for the best solution of a run, for a tested candidate, and in the report. It shows the named numbers as a table, each named list as a chart against its positions from 0, and each named pair `(t, y)` as a chart of `y` against `t`. The exported script of a run prints them, a pair as its two lists one under the other (`np.stack`).

```python
def details(kp, ki, kd):
    ...
    return {"Overshoot (%)": overshoot, "Rise time (s)": rise, "Step response against time (s)": (time, output)}
```

- Each parameter must be the name of a variable. Studio passes the value of that variable, and the exported script passes `best.<name>`.
- Every `return` of `details` is a dictionary written out after the `return`, over several lines if needed: names in quotes, single or double, each followed by `:` and its value. Every return gives the same names in the same order, each with the same kind of value (a number, a list or a pair).
- A value is a single number, a list of numbers, or a pair `(t, y)` of two lists of numbers. A table, the groups of a partition, a range and truth values are refused, also as a part of a pair. Turn truth values into numbers first, for example `(a > 1) * 1`, because Python would print them as True or False.
- A name is plain text of printable ASCII characters, at most 80 of them, not empty and used once. A backslash, a letter before the quote (`f"..."`), triple quotes and two texts side by side are refused.
- A pair is written in parentheses as the whole value of its name: `"Response against time (s)": (t, y)`. Its two lists must have the same length, which is checked when `details` runs (section 8). A pair of three or one, a pair inside a pair, a pair with anything around it (`(t, y) * 2`, `(t, y)[0]`, `(t, y) if c else (u, v)`), and a tuple anywhere else (kept in a name, returned by a function, passed to one, inside a list, in an expression field) are refused.
- The name of a pair labels the axes of its chart. Python's tuple has no names, so Studio reads them from the name of the result: the part after the last ` against ` labels the axis across (with its first letter made upper case) and the part before it the axis up. A name without ` against ` labels the axis up, and the axis across is labeled `x`. The points are joined in the order of the lists, as matplotlib's `plot` joins them.
- A dictionary anywhere else, text in quotes anywhere else, and a call of `details` from code are refused. So are a dictionary kept in a name, indexed or with a method, and a dictionary comprehension.
- An error while `details` runs is shown with its function and line in the place of the results. It never stops the run or the test.

The cases with `details=True` in `spec/language/cases.py` are answered by real Python as dictionaries, and the translator must give the same names and values. A pair is answered as `np.stack` gives it: its two lists, or a `ValueError` when their lengths differ.
