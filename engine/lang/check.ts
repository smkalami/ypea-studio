// The checker: resolves every name against the allowed set and refuses everything else
// (spec/language.md, section 1). It needs no shapes, so it also covers functions that nothing
// calls. Shapes and kinds of values are checked later, in generate.ts.

import { LanguageError, type Expr, type FuncDef, type Stmt } from "./parse.ts";

/** The six built-ins with their smallest and largest number of arguments. */
export const BUILTINS = new Map<string, { min: number; max: number }>([
  ["sum", { min: 1, max: 1 }],
  ["min", { min: 1, max: Infinity }],
  ["max", { min: 1, max: Infinity }],
  ["abs", { min: 1, max: 1 }],
  ["len", { min: 1, max: 1 }],
  ["range", { min: 1, max: 3 }],
]);

export interface OpsEntry {
  /** Set for a constant such as ops.pi. */
  value?: number;
  /** Number of arguments of a function. */
  args?: number;
  /** True when the function takes axis=0 or axis=1. */
  axis?: boolean;
  /** Set when NumPy's function of this name means something else, so np.<name> is refused: why. */
  notNp?: string;
}

const STABLE = (id: string) => `np.${id} does not keep equal values in their order unless it is told to, and ops.${id} does. Write ops.${id}(...).`;

const WHOLE = (id: string) => `np.${id} gives a NumPy whole number, which behaves differently from the Python one that ops.${id} gives (a negative power of it is an error). Write ops.${id}(...).`;

/** Everything in `ops`. A Map, so that ops.constructor and ops.__proto__ are simply unknown. */
export const OPS = new Map<string, OpsEntry>([
  ["pi", { value: Math.PI }], ["e", { value: Math.E }], ["inf", { value: Infinity }],
  ["array", { args: 1, notNp: "np.array keeps whole numbers and truth values as they are, and ops.array always makes decimal numbers. Write ops.array([...])." }], ["zeros", { args: 1 }], ["ones", { args: 1 }], ["arange", { args: 1 }],
  ["sum", { args: 1, axis: true }], ["mean", { args: 1, axis: true }], ["prod", { args: 1, axis: true }],
  ["min", { args: 1, axis: true }], ["max", { args: 1, axis: true }],
  ["argmin", { args: 1, notNp: WHOLE("argmin") }], ["argmax", { args: 1, notNp: WHOLE("argmax") }], ["argsort", { args: 1, notNp: STABLE("argsort") }], ["sort", { args: 1, notNp: STABLE("sort") }],
  ["cumsum", { args: 1 }], ["roll", { args: 2 }],
  ["sqrt", { args: 1 }], ["abs", { args: 1 }], ["floor", { args: 1 }], ["ceil", { args: 1 }], ["round", { args: 1 }],
  ["sign", { args: 1 }], ["minimum", { args: 2 }], ["maximum", { args: 2 }], ["clip", { args: 3 }], ["where", { args: 3 }],
  ["exp", { args: 1 }], ["log", { args: 1 }], ["sin", { args: 1 }], ["cos", { args: 1 }], ["tan", { args: 1 }],
  ["dot", { args: 2 }],
]);

// A function is module-level code in an exported script, so it must not hide a name that the
// script or Python itself uses there.
const RESERVED_FUNCTION_NAMES = new Set("np numpy ypea math data sol self print int float bool round pi e inf nan".split(" "));

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

class Checker {
  private field: string;
  private readonly data: ReadonlySet<string>;
  private readonly variables: ReadonlySet<string>;
  private readonly functions = new Map<string, { index: number; params: number }>();
  /** Index of the function being checked. Expressions come after all functions. */
  private current = 0;
  /** Names that surely have a value at this point of a function. Null in an expression field. */
  private scope: Set<string> | null = null;
  /** Every name the current function assigns somewhere. */
  private assigned = new Set<string>();
  /** The parameters of the current function. */
  private params = new Set<string>();
  /** The loop variables of the comprehensions around the expression being checked. */
  private readonly bound: string[] = [];
  /** How many `break` statements the loop being checked has seen. */
  private breaks = 0;

  constructor(field: string, data: ReadonlySet<string>, variables: ReadonlySet<string>) {
    this.field = field;
    this.data = data;
    this.variables = variables;
  }

  private fail(message: string, at: { line: number; col: number }): never {
    throw new LanguageError(message, this.field, at.line, at.col);
  }

  functionsField(defs: FuncDef[]): void {
    for (const def of defs) {
      this.newName(def.name, def, "function");
      if (RESERVED_FUNCTION_NAMES.has(def.name)) this.fail(`The name "${def.name}" is reserved. Please choose another name for the function.`, def);
      if (this.variables.has(def.name)) this.fail(`"${def.name}" is already the name of a variable. Please choose another name for the function.`, def);
      if (this.functions.has(def.name)) this.fail(`There are two functions named "${def.name}". Every function needs its own name.`, def);
      this.functions.set(def.name, { index: -1, params: def.params.length });
    }
    defs.forEach((def, index) => {
      this.functions.get(def.name)!.index = index;
      this.current = index;
      this.scope = new Set();
      this.assigned = new Set();
      for (const p of def.params) {
        this.newName(p.name, p, "parameter");
        if (this.scope.has(p.name)) this.fail(`The parameter "${p.name}" appears twice.`, p);
        // Studio calls details with the variables of these names
        if (def.name === "details" && !this.variables.has(p.name)) this.fail(`Each parameter of details must be the name of a variable, and "${p.name}" is not one. Studio passes the value of the variable with that name.`, p);
        this.scope.add(p.name);
      }
      this.params = new Set(this.scope);
      this.collect(def.body);
      if (this.block(def.body) !== 2) {
        this.fail(`The function "${def.name}" does not return a value on every path. Add a return at its end.`, def);
      }
    });
    this.current = defs.length;
    this.scope = null;
  }

  /** Call after `functionsField`, once for each expression field. */
  expression(e: Expr, field: string): void {
    this.field = field;
    this.expr(e);
  }

  /** Refuses a new function, parameter or local name that would hide something. */
  private newName(name: string, at: { line: number; col: number }, what: string): void {
    if (name.startsWith("__")) this.fail(`A name cannot start with two underscores ("${name}").`, at);
    if (name === "ops" || name === "np" || BUILTINS.has(name)) this.fail(`"${name}" is part of the language and cannot be the name of a ${what}.`, at);
    if (this.data.has(name)) this.fail(`"${name}" is a data name and cannot be changed or reused as a ${what}. Please choose another name.`, at);
    if (what !== "function" && this.functions.has(name)) this.fail(`"${name}" is the name of a function and cannot be reused as a ${what}.`, at);
  }

  private collect(body: Stmt[]): void {
    for (const s of body) {
      if (s.k === "for") this.assigned.add(s.name!);
      for (const target of s.targets ?? []) if (target.k === "name") this.assigned.add(target.id!);
      for (const b of s.branches ?? []) this.collect(b.body);
      this.collect(s.orelse ?? []);
      this.collect(s.body ?? []);
    }
  }

  /**
   * Checks the statements and tells how they end: 0 when the line after them is reached, 1 when
   * they always leave the round of a loop (break, continue), 2 when they always return.
   */
  private block(body: Stmt[]): number {
    let end = 0;
    for (const s of body) {
      const how = this.statement(s);
      if (end === 0) end = how;
    }
    return end;
  }

  private statement(s: Stmt): number {
    const scope = this.scope!;
    if (s.k === "return") {
      this.expr(s.e!);
      return 2;
    }
    if (s.k === "pass") return 0;
    if (s.k === "break" || s.k === "continue") {
      if (s.k === "break") this.breaks++;
      return 1;
    }
    if (s.k === "assign") {
      s.values!.forEach((x) => this.expr(x));
      for (const target of s.targets!) {
        if (target.k === "index") {
          // an element: the list must exist already, and must be the function's own
          this.expr(target);
          const base = target.a!;
          if (base.k === "name" && this.data.has(base.id!)) this.fail(`"${base.id}" is data and cannot be changed. Make a copy first, for example mine = ${base.id} * 1.`, target);
          if (base.k === "name" && this.params.has(base.id!) && !this.assigned.has(base.id!)) {
            this.fail(`"${base.id}" was passed to this function, and changing it would change the caller's value. Make a copy first, for example mine = ${base.id} * 1.`, target);
          }
          continue;
        }
        const name = target.id!;
        if (s.op !== "=" && !scope.has(name)) this.fail(`"${name}" has no value yet, so ${s.op} cannot change it. Give it a value first, for example ${name} = 0.`, s);
        this.newName(name, target, "local name");
        scope.add(name);
      }
      return 0;
    }
    if (s.k === "for" || s.k === "while") {
      if (s.k === "for") {
        this.iterable(s.e!);
        this.newName(s.name!, s, "loop variable");
      }
      // the loop may run zero times, so nothing it assigns is sure afterwards
      this.scope = new Set(scope);
      if (s.k === "for") this.scope.add(s.name!);
      else this.expr(s.e!);
      const outer = this.breaks;
      this.breaks = 0;
      this.block(s.body!);
      const left = this.breaks > 0;
      this.breaks = outer;
      this.scope = scope;
      // `while True:` without a break never reaches the line after it
      const endless = s.k === "while" && (s.e!.k === "bool" || s.e!.k === "num") && s.e!.v !== 0;
      return endless && !left ? 2 : 0;
    }
    // if: a name is sure afterwards when every branch that continues has set it
    const ends: Set<string>[] = [];
    let end = 2;
    const branch = (body: Stmt[]) => {
      this.scope = new Set(scope);
      const how = this.block(body);
      if (how === 0) ends.push(this.scope);
      if (how < end) end = how;
    };
    for (const b of s.branches!) {
      this.scope = scope;
      this.expr(b.cond);
      branch(b.body);
    }
    branch(s.orelse ?? []);
    this.scope = ends.length === 0 ? scope : new Set([...ends[0]].filter((name) => ends.every((other) => other.has(name))));
    return end;
  }

  /** What a `for` goes through: a written list and a comprehension are allowed here. */
  private iterable(e: Expr): void {
    if (e.k === "list") e.xs!.forEach((x) => this.expr(x));
    else if (e.k === "comp" && e.op === "[") this.comp(e);
    else this.expr(e);
  }

  private comp(e: Expr): void {
    this.iterable(e.b!);
    this.newName(e.id!, e, "loop variable");
    this.bound.push(e.id!);
    e.xs!.forEach((x) => this.expr(x));
    this.expr(e.a!);
    this.bound.pop();
  }

  private expr(e: Expr): void {
    switch (e.k) {
      case "num":
      case "bool":
        return;
      case "name":
        return this.name(e);
      case "ops": {
        const entry = this.entry(e);
        if (entry.value === undefined) this.fail(`${e.op}.${e.id} is a function. Call it with parentheses: ${e.op}.${e.id}(...).`, e);
        return;
      }
      case "list":
        return this.fail("A list in square brackets can only be used in two places: ops.array([a, b, c]) and for v in [a, b, c].", e);
      case "comp":
        return this.fail("A comprehension can only be used in these places: sum(...), min(...), max(...), ops.array([...]) and for v in [...]. To keep its values as a list, write ops.array([...]).", e);
      case "cond":
        this.expr(e.xs![0]);
        this.expr(e.a!);
        this.expr(e.b!);
        return;
      case "slice":
        if (e.a) this.expr(e.a);
        if (e.b) this.expr(e.b);
        return;
      case "index":
        this.expr(e.a!);
        e.xs!.forEach((x) => this.expr(x));
        return;
      case "shape": {
        // only data is an array of NumPy in every script: a variable, a local name or an argument may be something else
        const id = e.a!.id!;
        if (this.bound.includes(id) || this.scope?.has(id) || (this.scope && this.assigned.has(id)) || !this.data.has(id)) {
          this.expr(e.a!);
          this.fail(`.shape works on the name of data only, as in cost.shape[0]. For "${id}", use len(${id}).`, e);
        }
        return;
      }
      case "call":
        return this.call(e);
      case "cmp":
      case "dict":
      case "pair":
        e.xs!.forEach((x) => this.expr(x));
        return;
      default: // un, bin, logic
        this.expr(e.a!);
        if (e.b) this.expr(e.b);
    }
  }

  private name(e: Expr): void {
    const id = e.id!;
    if (this.bound.includes(id) || this.scope?.has(id)) return;
    if (this.scope && this.assigned.has(id)) this.fail(`"${id}" may not have a value yet at this point. Give it a value before the loop or the if.`, e);
    if (this.data.has(id)) return;
    if (this.variables.has(id)) {
      if (this.scope) this.fail(`A function cannot see the variable "${id}". Add it as a parameter and pass it in when you call the function.`, e);
      return;
    }
    if (id === "ops" || id === "np") this.fail(`\`${id}\` is not a value by itself. Write ${id}.<name>, for example ${id}.sqrt(x).`, e);
    if (BUILTINS.has(id) || this.functions.has(id)) this.fail(`"${id}" is a function. Call it with parentheses: ${id}(...).`, e);
    this.fail(`The name "${id}" is not known. You can use the variables, the data names, your own functions, sum, min, max, abs, len, range, and ops.<name>.`, e);
  }

  /** The entry of ops.<name> or np.<name>. Under np only the names that mean the same in NumPy. */
  private entry(e: Expr): OpsEntry {
    const entry = OPS.get(e.id!);
    if (e.op === "np") {
      if (!entry) this.fail(`np.${e.id} is not available. np.<name> takes only the names of ops that mean the same in NumPy. See the list of ops functions.`, e);
      if (entry.notNp) this.fail(entry.notNp, e);
    }
    if (!entry) this.fail(`ops.${e.id} does not exist. See the list of ops functions.`, e);
    return entry;
  }

  private call(e: Expr): void {
    const fn = e.a!, given = e.xs!.length;
    if (fn.k === "ops") {
      const entry = this.entry(fn), name = `${fn.op}.${fn.id}`;
      if (entry.args === undefined) this.fail(`${name} is a number, not a function. Write it without parentheses.`, fn);
      if (given !== entry.args) this.fail(`${name} takes ${count(entry.args, "argument")}, but ${given} ${given === 1 ? "was" : "were"} given.`, e);
      if (e.axis) {
        if (!entry.axis) this.fail(`${name} does not take axis=.`, e.axis);
        if (!(e.axis.k === "num" && e.axis.int && (e.axis.v === 0 || e.axis.v === 1))) this.fail("axis= must be written as 0 (down the columns) or 1 (along the rows).", e.axis);
      }
      if (fn.id === "array") {
        const list = e.xs![0];
        if (list.k === "comp" && list.op === "[") return this.comp(list);
        if (list.k !== "list") this.fail("ops.array needs a list in square brackets: ops.array([a, b, c]) or ops.array([v * 2 for v in a]).", list);
        list.xs!.forEach((x) => this.expr(x));
        return;
      }
    } else {
      const id = fn.id!, builtin = BUILTINS.get(id), own = this.functions.get(id);
      if (this.bound.includes(id) || this.scope?.has(id) || (this.scope && this.assigned.has(id)) || this.data.has(id) || this.variables.has(id)) {
        this.fail(`"${id}" is a value, not a function, so it cannot be called.`, fn);
      } else if (builtin) {
        if (given < builtin.min || given > builtin.max) this.fail(`${id} does not take ${count(given, "argument")}.`, e);
        // sum, min and max go through a comprehension without making a list of it
        if (given === 1 && e.xs![0].k === "comp" && id !== "abs" && id !== "len" && id !== "range") return this.comp(e.xs![0]);
      } else if (own) {
        if (id === "details") this.fail("The function details is called by Studio, to show the results of a solution. It cannot be called from code.", fn);
        if (own.index === this.current) this.fail(`The function "${id}" cannot call itself.`, fn);
        if (own.index > this.current || own.index < 0) this.fail(`The function "${id}" is defined further down. A function can only call functions defined above it.`, fn);
        if (given !== own.params) this.fail(`The function "${id}" takes ${count(own.params, "argument")}, but ${given} ${given === 1 ? "was" : "were"} given.`, e);
      } else if (id === "ops" || id === "np") {
        this.fail(`\`${id}\` is not a function. Write ${id}.<name>(...), for example ${id}.sqrt(x).`, fn);
      } else {
        this.fail(`The function "${id}" is not known. You can call your own functions, sum, min, max, abs, len, range, and ops.<name>.`, fn);
      }
    }
    e.xs!.forEach((x) => this.expr(x));
  }
}

/**
 * Checks the functions field and returns a checker for the expression fields.
 * `data` and `variables` are the names of the project's inputs.
 */
export function checkFunctions(defs: FuncDef[], field: string, data: ReadonlySet<string>, variables: ReadonlySet<string>): (e: Expr, field: string) => void {
  const checker = new Checker(field, data, variables);
  checker.functionsField(defs);
  return (e, expressionField) => checker.expression(e, expressionField);
}
