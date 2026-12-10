// Code generation: turns checked trees into JavaScript source, and checks kinds and shapes on
// the way (spec/language.md, sections 2 to 6).
//
// Security (spec/language.md, section 1). Every identifier in the output is made here: t<n> for temporaries,
// l<n> for the user's local names, f<n> and e<n> for functions, a<n> and v<n> for variables,
// d<n> for data, s<n> for scratch buffers, q<n> for the places that can fail, and r_<name> for
// the runtime library. A user's name is only ever a key in a Map. Numbers are printed again from their parsed value. The output
// holds no text in quotes and reads no property except length, d, r and c.
//
// Kinds of numbers. Python tells truth values, whole numbers and decimal numbers apart, and so
// does NumPy, with different rules (np.True_ + np.True_ is True, True + True is 2). The
// generator therefore tracks, for every value, which of six kinds it can be. At run time all of
// them are plain float64 numbers, and a truth value is 1 or 0.

import { npSum } from "../numpy.ts";
import { OPS } from "./check.ts";
import { LanguageError, type Expr, type FuncDef, type Stmt } from "./parse.ts";

// The six kinds, as bits: a plain Python value or a NumPy value, each truth, whole or decimal.
const PB = 1, PI = 2, PF = 4, NB = 8, NI = 16, NF = 32;
const BOOLS = PB | NB, FLOATS = PF | NF;
const BITS = [PB, PI, PF, NB, NI, NF];
/** 0 for a truth value, 1 for a whole number, 2 for a decimal number. */
const level = (bit: number) => (bit & BOOLS ? 0 : bit & FLOATS ? 2 : 1);
const isPy = (bit: number) => bit < NB;
const bitOf = (lvl: number, py: boolean) => (py ? [PB, PI, PF] : [NB, NI, NF])[lvl];
/** The kinds as NumPy holds them in a list or table. */
const toNp = (d: number) => ((d & 7) << 3) | (d & 56);
/** Truth values counted: what a sum of them is. */
const counted = (d: number) => (d & FLOATS ? NF : 0) | (d & ~FLOATS ? NI : 0);

/** What is known about a value when the project is translated. */
export interface Ty {
  /**
   * 0 a single number, 1 a list, 2 a table, 3 the groups of a partition, 4 the named results of details (an array of numbers and
   * lists), 5 a tensor of data with 3 or more axes. A tensor is never a value of its own: it is only read through the forms
   * that `ev` lets it into (positions, len, .shape and five reductions of ops).
   */
  r: number;
  /** The kinds the numbers can be (bits). */
  d: number;
  /** True for a range(...) value, which Python lets you use in fewer places than a list. */
  range?: boolean;
  /**
   * A single whole number: a bound on its size known when the project is translated, so that + - * need no check against
   * 2^53. Written numbers, lengths, sizes, and the name of a counting loop have one. A name given a value by the code has none.
   */
  mag?: number;
  /**
   * The name of a counting loop whose range proves it a position from 0: below `n`, or below the length of the list or table
   * held in `len` (its name in the generated code, which the loop's body never gives a new value). Lost on assignment.
   */
  fact?: { n?: number; len?: string };
  /**
   * True for a list or table that the code itself made, so that it shares no memory with a
   * variable, with data or with an argument. Only such a value can be changed (a[i] = v).
   */
  own?: boolean;
}

/** Whether a statement of `body`, at any depth, gives `name` a new value: an assignment to it, or a loop that it names. */
function assigns(body: Stmt[], name: string): boolean {
  return body.some((s) => (s.k === "assign" && s.targets!.some((t) => t.k === "name" && t.id === name)) || (s.k === "for" && s.name === name) ||
    [...(s.branches ?? []).map((b) => b.body), s.orelse ?? [], s.body ?? []].some((inner) => assigns(inner, name)));
}

const sameFact = (a: Ty["fact"], b: Ty["fact"]) => a?.n === b?.n && a?.len === b?.len;

/** A whole number written in the text, with its sign: `3` or `-3`. Undefined for anything else. */
function written(e: Expr): number | undefined {
  if (e.k === "num" && e.int) return e.v;
  if (e.k === "un" && e.op === "-" && e.a!.k === "num" && e.a!.int) return -e.a!.v!;
  return undefined;
}

/** A value while code is generated. A list or table may be "lazy": not computed yet, only described element by element. */
interface Val extends Ty {
  /** A number: its expression. A list, table or groups: the name that holds it, or "" when lazy. */
  js: string;
  /** Name of the flat array of elements, or "" when lazy. */
  flat: string;
  /** Number of elements, rows and columns, as names or as written numbers. */
  n: string;
  rows: string;
  cols: string;
  /** The expression for element i. It may add statements to the loop body first. */
  at: (i: string, body: string[]) => string;
  /** A tensor: the size of each axis, known when the project is translated. */
  dims?: number[];
  /**
   * A part of a tensor that is not made yet: element i is base[off + i]. solid() and flatten() make it a list or table that
   * shares the tensor's memory, as in NumPy, and element by element it is read in place, with nothing made.
   */
  view?: { base: string; off: string };
}

type Slot = (Ty & { js: string }) | { conflict: true };
type Env = Map<string, Slot>;

export interface Input {
  name: string;
  ty: Ty;
  data: boolean;
  /** Position among the data values or among the variables. */
  index: number;
  shape: number[];
}

interface Context {
  lines: string[];
  temps: number;
  locals: Map<string, number>;
  env: Env;
  /** Field for a LanguageError, and label for a runtime error. */
  field: string;
  label: string;
  /** What the function returns, joined over its return statements. */
  ret: Ty | null;
  /** Variables an expression reads. */
  used: Set<number>;
  /** The loop being generated: what is known at each `break` and at each `continue`. */
  loop?: { breaks: Env[]; continues: Env[] };
}

const MAX_WORK = 200_000;
const MAX_VARIANTS = 300;
/** A `while` loop that makes more rounds than this stops with an error (spec/language.md, section 8). */
const MAX_ROUNDS = 10_000_000;
/** Whole numbers below this size are exact in float64 (2^53 - 1). */
const MAX_WHOLE = Number.MAX_SAFE_INTEGER;
/** A bound on every length: the engine's lists, data and variables are far shorter. */
const MAX_LEN = 2 ** 32;
const RANKS = ["a single number", "a list", "a table", "the groups of a partition", "the named results of details", "a tensor"];
const TENSOR = "A tensor can only be used with positions, one for each axis as in c[i, j, k], or fewer to take a table or a list as in c[i] and c[i, j], " +
  "and in len(c), c.shape[k], ops.sum, ops.mean, ops.prod, ops.min and ops.max. Take a part of it with positions first.";
/** The reductions of ops that take a tensor whole. */
const TENSOR_OPS = new Set(["sum", "mean", "prod", "min", "max"]);

/** A number as JavaScript source. Only finite, non-negative numbers reach this. */
function num(v: number): string {
  const text = String(v);
  if (!(Number.isFinite(v) && v >= 0 && /^[0-9.e+-]+$/.test(text))) throw new Error("internal: a number that cannot be written");
  return text;
}

/**
 * Kinds and meaning of `a op b`. Returns a message when Python refuses the pair, or when the
 * answer would depend on which kind the values turn out to be.
 */
function arith(op: string, A: number, B: number): { d: number; sem: string } | string {
  let d = 0, or = false, plain = false, float = false, np = false;
  for (const a of BITS) {
    if (!(A & a)) continue;
    for (const b of BITS) {
      if (!(B & b)) continue;
      const py = isPy(a) && isPy(b), lvl = Math.max(level(a), level(b));
      if (lvl === 0 && !py && (op === "+" || op === "*")) {
        // NumPy: + on truth values is "or" and * is "and"
        d |= NB;
        if (op === "+") or = true;
        continue;
      }
      if (lvl === 0 && !py && op === "-") {
        return "Python cannot subtract two truth values. Turn one into a number first, for example (a > 1) * 1.";
      }
      plain = true;
      const out = op === "/" ? 2 : Math.max(lvl, 1);
      if (out === 2) float = true;
      else if (!py) np = true;
      d |= op === "**" && out === 1 && py ? PI | PF : bitOf(out, py);
    }
  }
  if (or && plain) return "This adds values that are truth values on one path and numbers on another, and Python treats the two differently. Turn the truth values into numbers first, for example (a > 1) * 1.";
  return { d, sem: or ? "or" : float ? "float" : np ? "npint" : "pyint" };
}

/** Kinds of the result of a NumPy function that picks or mixes its arguments (minimum, where, clip, dot). */
function promote(kinds: number[]): number {
  // start from truth values, the lowest level, so that whole inputs give a whole result as in NumPy
  let levels = 1;
  for (const d of kinds) {
    let next = 0;
    for (const bit of BITS) if (d & bit) for (let l = 0; l < 3; l++) if (levels & (1 << l)) next |= 1 << Math.max(l, level(bit));
    levels = next;
  }
  return (levels & 1 ? NB : 0) | (levels & 2 ? NI : 0) | (levels & 4 ? NF : 0);
}

export class Generator {
  /** For each place that can fail at run time: the field and line to report. */
  readonly sites: { field: string; line: number }[] = [];
  /** The finished JavaScript functions. */
  readonly functions: string[] = [];
  scratch = 0;
  private readonly inputs: ReadonlyMap<string, Input>;
  private readonly defs: ReadonlyMap<string, FuncDef>;
  private readonly functionsField: string;
  private readonly optimize: boolean;
  private readonly variants = new Map<string, { name: string; ret: Ty }>();
  private work = 0;
  private cx!: Context;
  /** The one call of `details` that may be generated: the one Studio makes. */
  private detailsCall?: Expr;
  /** The names of the results of `details`, and whether each is a number (0), a list (1) or a pair (6). The same at every return. */
  details?: { keys: string[]; ranks: number[] };

  /** The values of the data, bound as D[k], to which a reduction of whole data computed once is added (optimized only). */
  private readonly bound: unknown[];
  /** The reductions of whole data already computed: "sum 3" for ops.sum(d3), and the name that holds it. */
  private readonly once = new Map<string, string>();

  constructor(inputs: ReadonlyMap<string, Input>, defs: FuncDef[], functionsField: string, optimize: boolean, bound: unknown[] = []) {
    this.inputs = inputs;
    this.bound = bound;
    this.defs = new Map(defs.map((def) => [def.name, def]));
    this.functionsField = functionsField;
    this.optimize = optimize;
  }

  /** Generates the function e<index>(a<i>, ...) for one expression field. */
  expression(e: Expr, label: string, index: number, details = false): { ty: Ty; used: number[] } {
    this.cx = { lines: [], temps: 0, locals: new Map(), env: new Map(), field: label, label, ret: null, used: new Set() };
    this.detailsCall = details ? e : undefined;
    const v = this.solid(this.ev(e));
    const used = [...this.cx.used].sort((a, b) => a - b);
    const byIndex = new Map([...this.inputs.values()].filter((input) => !input.data).map((input) => [input.index, input]));
    const head = used.map((i) => {
      const { ty, shape } = byIndex.get(i)!;
      return `const v${i} = ${ty.r === 0 ? `a${i}[0]` : ty.r === 2 ? `r_tab(a${i}, ${num(shape[0])}, ${num(shape[1])})` : `a${i}`};`;
    });
    this.functions.push(`function e${index}(${used.map((i) => `a${i}`).join(", ")}) {\n${[...head, ...this.cx.lines, `return ${v.js};`].join("\n")}\n}`);
    return { ty: { r: v.r, d: v.d, range: v.range }, used };
  }

  // ---- small tools ----

  private fail(message: string, at: { line: number; col: number }): never {
    throw new LanguageError(message, this.cx.field, at.line, at.col);
  }

  private site(at: { line: number }): string {
    this.sites.push({ field: this.cx.label, line: at.line });
    return `q${this.sites.length - 1}`;
  }

  private t(): string {
    return `t${this.cx.temps++}`;
  }

  /** Stores an expression in a fresh constant and returns its name. */
  private copy(js: string): string {
    const name = this.t();
    this.cx.lines.push(`const ${name} = ${js};`);
    return name;
  }

  /** A name or literal for an expression, so that it can be used many times. */
  private bind(js: string): string {
    return /^(?:[a-z]\d+|\d+)$/.test(js) ? js : this.copy(js);
  }

  private scalar(js: string, d: number, mag?: number, fact?: Ty["fact"]): Val {
    return { r: 0, d, mag, fact, js, flat: "", n: "", rows: "", cols: "", at: () => js };
  }

  /** A list held in a typed array. Its length is `size` when it is known as a written number (data). */
  private list(js: string, d: number, range = false, own = false, size?: number): Val {
    const a = this.bind(js), n = size === undefined ? this.copy(`${a}.length`) : num(size);
    return { r: 1, d: toNp(d), range, own, js: a, flat: a, n, rows: "", cols: "", at: (i) => `${a}[${i}]` };
  }

  /** A list that a runtime function has just made. */
  private fresh(js: string, d: number): Val {
    return this.list(js, d, false, true);
  }

  /** A table held in a Table object. Its sizes are `shape` when they are known as written numbers (data). */
  private table(js: string, d: number, own = false, shape?: number[]): Val {
    const a = this.bind(js), flat = this.copy(`${a}.d`);
    if (shape) return { r: 2, d: toNp(d), own, js: a, flat, n: num(shape[0] * shape[1]), rows: num(shape[0]), cols: num(shape[1]), at: (i) => `${flat}[${i}]` };
    const rows = this.copy(`${a}.r`), cols = this.copy(`${a}.c`);
    return { r: 2, d: toNp(d), own, js: a, flat, n: this.copy(`${rows} * ${cols}`), rows, cols, at: (i) => `${flat}[${i}]` };
  }

  private groups(js: string): Val {
    return { r: 3, d: NI, js: this.bind(js), flat: "", n: "", rows: "", cols: "", at: () => "" };
  }

  private value(js: string, ty: Ty): Val {
    return ty.r === 0 ? this.scalar(js, ty.d, ty.mag, ty.fact) : ty.r === 1 ? this.list(js, ty.d, ty.range, ty.own) : ty.r === 2 ? this.table(js, ty.d, ty.own) : this.groups(js);
  }

  /** Computes the elements of a list or table into a flat array. A scratch buffer is only for a value that is used up at once. */
  private flatten(v: Val, scratch: boolean): string {
    if (v.flat) return v.flat;
    if (v.view) return this.copy(`r_sub(${v.view.base}, ${v.view.off}, ${v.view.off} + ${v.n})`);
    const out = this.t(), i = this.t(), L = this.cx.lines;
    if (scratch && this.optimize) {
      const s = `s${this.scratch++}`;
      L.push(`if (${s}.length < ${v.n}) ${s} = r_f64(${v.n});`, `const ${out} = ${s};`);
    } else {
      L.push(`const ${out} = r_f64(${v.n});`);
    }
    const body: string[] = [];
    const element = v.at(i, body);
    L.push(`for (let ${i} = 0; ${i} < ${v.n}; ${i}++) {`, ...body, `${out}[${i}] = ${element};`, "}");
    return out;
  }

  /** A value that can be stored, passed on or returned: computed, and in memory of its own. */
  private solid(v: Val): Val {
    if (v.r === 0 || v.r === 3 || v.js) return v;
    // a part of a tensor shares its memory, as in NumPy, so it is never own
    if (v.view) return v.r === 1 ? this.list(this.flatten(v, false), v.d, false, false, +v.n) : this.table(`r_tab(${this.flatten(v, false)}, ${v.rows}, ${v.cols})`, v.d, false, [+v.rows, +v.cols]);
    const flat = this.flatten(v, false);
    return v.r === 1 ? this.list(flat, v.d, v.range, true) : this.table(`r_tab(${flat}, ${v.rows}, ${v.cols})`, v.d, true);
  }

  /**
   * Whether the range of a counting loop proves the single position `i` inside an axis of `size` elements (optimized only):
   * its stop is at most a size written as a number, or it is the length of the very list or table `js` being read.
   */
  private proven(i: Val, size: string, js = ""): boolean {
    const f = i.fact;
    if (!this.optimize || !f || i.r !== 0) return false;
    return (f.n !== undefined && /^[0-9]+$/.test(size) && f.n <= +size) || (f.len !== undefined && f.len === js);
  }

  /** Statements that turn the position `value` into a checked position from 0 to n - 1. Returns its name. */
  private position(value: string, n: string, site: string, body: string[]): string {
    const j = this.t();
    body.push(`let ${j} = ${value};`, `if (${j} < 0) ${j} += ${n};`, `if (!(${j} >= 0 && ${j} < ${n})) r_fail(1, ${site});`);
    return j;
  }

  /**
   * Applies a function of single numbers element by element, with the shape rules of the spec:
   * numbers with anything, lists of one length, tables of one shape, a table with a list that
   * has one value for each column.
   */
  private map(args: Val[], d: number, at: Expr, fn: (xs: string[], body: string[]) => string): Val {
    const rank = Math.max(...args.map((a) => a.r));
    for (const a of args) {
      if (a.r === 3) this.fail("The groups of a partition cannot be used in arithmetic. Take one group, as in g[0], or loop over them.", at);
      if (a.range) this.fail("A range can only be used in a for loop, as positions (a[range(n)]), and in sum, min, max and len.", at);
    }
    if (rank === 0) return this.scalar(fn(args.map((a) => a.js), this.cx.lines), d);
    const L = this.cx.lines, site = this.site(at);
    // single numbers are computed once, before the loop
    let xs = args.map((a) => (a.r === 0 ? this.scalar(this.bind(a.js), a.d) : a));
    const first = xs.find((a) => a.r === rank)!;
    for (const a of xs) {
      if (a === first || a.r === 0) continue;
      if (a.r === rank) L.push(rank === 1 ? `if (${a.n} !== ${first.n}) r_fail(2, ${site});` : `if (${a.rows} !== ${first.rows} || ${a.cols} !== ${first.cols}) r_fail(3, ${site});`);
      else L.push(`if (${a.n} !== ${first.cols}) r_fail(3, ${site});`);
    }
    if (rank === 2) {
      xs = xs.map((a) => {
        if (a.r !== 1) return a;
        const flat = this.flatten(a, false);
        return { ...a, at: (i: string) => `${flat}[${i} % ${first.cols}]` };
      });
    }
    const out: Val = {
      r: rank, d: toNp(d), js: "", flat: "", n: first.n, rows: first.rows, cols: first.cols,
      at: (i, body) => fn(xs.map((a) => a.at(i, body)), body),
    };
    return this.optimize ? out : this.solid(out);
  }

  private single(v: Val, at: Expr, what: string): Val {
    if (v.r !== 0) this.fail(`${what} must be a single number or truth value, but this is ${RANKS[v.r]}.`, at);
    return v;
  }

  /** A position must be a whole number in Python: 2.0 and True are refused there, so they are refused here. */
  private whole(v: Val, at: Expr, what = "A position"): Val {
    if (v.r > 1) this.fail(`${what} must be a whole number or a list of whole numbers, but this is ${RANKS[v.r]}.`, at);
    if (v.d & BOOLS) this.fail(`${what} must be a whole number, but this is (or may be) a truth value.`, at);
    if (v.d & FLOATS) {
      this.fail(`${what} must be a whole number, but this is (or may be) a decimal number. Python refuses decimal numbers here, even 2.0. Build it from whole numbers with + - * // and %.`, at);
    }
    return v;
  }

  private noRange(v: Val, at: Expr, where: string): Val {
    if (v.range) this.fail(`A range cannot be used in ${where}. It can be used in a for loop, as positions (a[range(n)]), and in sum, min, max and len.`, at);
    return v;
  }

  // ---- expressions ----

  /** The value of an expression. Only the few places that read a tensor pass `tensor`, so a tensor never reaches the rest. */
  private ev(e: Expr, tensor = false): Val {
    const v = this.any(e);
    if (v.r === 5 && !tensor) this.fail(TENSOR, e);
    return v;
  }

  private any(e: Expr): Val {
    if (++this.work > MAX_WORK) this.fail("The functions and expressions are too complex to translate. Please simplify them.", e);
    switch (e.k) {
      case "num":
        return this.scalar(num(e.v!), e.int ? PI : PF, e.int ? e.v! : undefined);
      case "bool":
        return this.scalar(e.v ? "1" : "0", PB);
      case "name":
        return this.name(e);
      case "ops":
        return this.scalar(e.id === "inf" ? "(1 / 0)" : num(OPS.get(e.id!)!.value!), PF);
      case "un": {
        const a = this.ev(e.a!);
        if (e.op === "not") return this.scalar(`(${this.single(a, e.a!, "The value after `not`").js} === 0 ? 1 : 0)`, PB);
        let d = 0;
        for (const bit of BITS) {
          if (!(a.d & bit)) continue;
          if (bit === NB) this.fail(`Python cannot apply ${e.op} to a truth value that comes from data or variables. Turn it into a number first, for example (a > 1) * 1.`, e);
          d |= bit === PB ? PI : bit;
        }
        const out = this.map([a], d, e, ([x]) => (e.op === "+" ? x : d & FLOATS ? `(-${x})` : `(0 - ${x})`));
        return a.r === 0 ? { ...out, mag: a.mag } : out;
      }
      case "bin":
        return this.binary(e.op!, this.ev(e.a!), this.ev(e.b!), e, e.b!.k === "num" ? e.b!.v! : -1);
      case "cmp":
        return this.compare(e);
      case "logic": {
        const a = this.single(this.ev(e.a!), e.a!, `The value before \`${e.op}\``), result = this.t(), L = this.cx.lines;
        L.push(`let ${result} = ${a.js};`, `if (${result} ${e.op === "and" ? "!==" : "==="} 0) {`);
        const b = this.single(this.ev(e.b!), e.b!, `The value after \`${e.op}\``);
        L.push(`${result} = ${b.js};`, "}");
        return this.scalar(result, a.d | b.d);
      }
      case "cond": {
        // only the chosen side is computed, as in Python
        const c = this.single(this.ev(e.xs![0]), e.xs![0], "The condition of `a if c else b`"), result = this.t(), L = this.cx.lines;
        L.push(`let ${result};`, `if (${c.js} !== 0) {`);
        const a = this.solid(this.ev(e.a!));
        L.push(`${result} = ${a.js};`, "} else {");
        const b = this.solid(this.ev(e.b!));
        L.push(`${result} = ${b.js};`, "}");
        if (a.r !== b.r) this.fail(`This gives ${RANKS[a.r]} when the condition holds and ${RANKS[b.r]} when it does not. Both sides must be the same kind of value.`, e);
        return this.value(result, { r: a.r, d: a.d | b.d, range: a.range && b.range, own: a.own && b.own });
      }
      case "index":
        return this.index(e);
      case "shape":
        return this.shape(e);
      case "call":
        if (e.a!.k === "ops") return this.ops(e);
        return this.defs.has(e.a!.id!) ? this.callOwn(e) : this.builtin(e);
      default:
        return this.fail("This cannot be used as a value here.", e);
    }
  }

  private name(e: Expr): Val {
    const slot = this.cx.env.get(e.id!);
    if (slot) {
      if ("conflict" in slot) this.fail(`"${e.id}" is a single number on one path and a list or table on another. Use two different names.`, e);
      return this.value(slot.js, slot);
    }
    const input = this.inputs.get(e.id!);
    if (!input) return this.fail(`The name "${e.id}" is not known.`, e);
    if (input.ty.r === 5) {
      // a tensor of data or a variable with 3 or more axes: one flat array, read only through the forms that `ev` lets it into
      if (!input.data) this.cx.used.add(input.index);
      const js = `${input.data ? "d" : "v"}${input.index}`;
      return { r: 5, d: toNp(input.ty.d), js, flat: js, n: num(input.shape.reduce((a, b) => a * b, 1)), rows: "", cols: "", at: (i) => `${js}[${i}]`, dims: input.shape };
    }
    // the sizes of data never change, so they are written into the code as numbers (optimized only)
    if (input.data && this.optimize && input.ty.r === 1) return this.list(`d${input.index}`, input.ty.d, false, false, input.shape[0]);
    if (input.data && this.optimize && input.ty.r === 2) return this.table(`d${input.index}`, input.ty.d, false, input.shape);
    if (input.data) return this.value(`d${input.index}`, input.ty);
    this.cx.used.add(input.index);
    return this.value(`v${input.index}`, input.ty);
  }

  /** `literal` is the right side when it is a written number, else -1. */
  private binary(op: string, a: Val, b: Val, at: Expr, literal: number): Val {
    const kinds = arith(op, a.d, b.d);
    if (typeof kinds === "string") return this.fail(kinds, at);
    let { d } = kinds;
    const { sem } = kinds;
    // a whole number to a written power of at least 0 stays a whole number
    if (op === "**" && sem === "pyint" && literal >= 0 && Number.isInteger(literal)) d = PI;
    // whole numbers from + - * and ** stop at 2^53, where float64 would drop digits (r_wh, spec section 2), unless their sizes prove them smaller
    const known = a.mag !== undefined && b.mag !== undefined;
    const mag = !known ? undefined : op === "+" || op === "-" ? a.mag! + b.mag! : op === "*" ? a.mag! * b.mag! : op === "//" ? a.mag : op === "%" ? b.mag : undefined;
    const whole = (sem === "pyint" || sem === "npint") && d !== NB && (op === "**" || ((op === "+" || op === "-" || op === "*") && !(mag! <= MAX_WHOLE)));
    const site = whole ? this.site(at) : "";
    const out = this.map([a, b], d, at, ([x, y], body) => {
      switch (op) {
        case "+":
          return sem === "or" ? `(${x} | ${y})` : whole ? `r_wh(${x} + ${y}, ${site})` : `(${x} + ${y})`;
        case "-":
          return whole ? `r_wh(${x} - ${y}, ${site})` : `(${x} - ${y})`;
        case "*":
          // whole numbers have no negative zero, and r_wh removes it too
          return whole ? `r_wh(${x} * ${y}, ${site})` : sem === "float" || d === NB ? `(${x} * ${y})` : `(${x} * ${y} + 0)`;
        case "/":
          return `(${x} / ${y})`;
        case "//":
          return `r_${sem === "float" ? "fdiv" : sem === "npint" ? "idiv" : "pdiv"}(${x}, ${y})`;
        case "%":
          return `r_${sem === "float" ? "fmod" : sem === "npint" ? "imod" : "pmod"}(${x}, ${y})`;
        default: {
          if (sem === "npint") return `r_ipow(${x}, ${y}, ${site})`;
          if (sem === "pyint") return `r_ppow(${x}, ${y}, ${site})`;
          if (literal !== 2) return `r_pow(${x}, ${y})`;
          const base = this.t();
          body.push(`const ${base} = ${x};`);
          return `(${base} * ${base})`;
        }
      }
    });
    return out.r === 0 && sem !== "float" && sem !== "or" ? { ...out, mag } : out;
  }

  private compare(e: Expr): Val {
    const xs = e.xs!, ops = e.ops!.map((op) => (op === "==" ? "===" : op === "!=" ? "!==" : op));
    // Python's own truth value when both sides are plain Python numbers, NumPy's when either
    // side comes from NumPy. A name that can be both gives a result that can be both.
    const kind = (a: Val, b: Val) => (a.d & 7 && b.d & 7 && a.r === 0 && b.r === 0 ? PB : 0) | (a.d & 56 || b.d & 56 || a.r > 0 || b.r > 0 ? NB : 0);
    if (xs.length === 2) {
      const a = this.ev(xs[0]), b = this.ev(xs[1]);
      return this.map([a, b], kind(a, b), e, ([x, y]) => `(${x} ${ops[0]} ${y} ? 1 : 0)`);
    }
    // a < b < c: each operand is computed once, and the later ones only when needed
    const L = this.cx.lines, result = this.t();
    const operand = (x: Expr) => {
      const v = this.ev(x);
      if (v.r !== 0) this.fail("A chain of comparisons (a < b < c) only works for single numbers. For lists, compare twice and combine the results with *, as in (a < b) * (b < c).", x);
      return { ...v, js: this.bind(v.js) };
    };
    let previous = operand(xs[0]), d = 0;
    L.push(`let ${result} = 1;`);
    for (let k = 1; k < xs.length; k++) {
      if (k > 1) L.push(`if (${result} !== 0) {`);
      const next = operand(xs[k]);
      L.push(`${result} = ${previous.js} ${ops[k - 1]} ${next.js} ? 1 : 0;`);
      d |= kind(previous, next);
      previous = next;
    }
    L.push("}".repeat(xs.length - 2));
    return this.scalar(result, d);
  }

  private index(e: Expr): Val {
    const base = this.ev(e.a!, true), subs = e.xs!, site = this.site(e);
    if (base.r === 5) return this.part(base, subs, e, site);
    if (base.r === 0) this.fail("A single number has no elements, so it cannot take a position in square brackets.", e);
    if (base.range) this.fail("A range cannot take a position. Use the numbers directly.", e);
    if (subs.some((s) => s.k === "slice") && (base.r !== 1 || subs.length !== 1)) {
      this.fail("A slice (a[i:j]) only works on a list. For a table, take a row with t[i] or elements with t[rows, cols].", e);
    }
    if (base.r === 3) {
      if (subs.length !== 1) this.fail("Take one group with a single position, as in g[0].", e);
      const i = this.whole(this.ev(subs[0]), subs[0]);
      if (i.r !== 0) this.fail("Take one group with a single position, as in g[0].", subs[0]);
      return this.list(`r_grp(${base.js}, ${i.js}, ${site})`, NI);
    }
    if (base.r === 1) {
      if (subs.length !== 1) this.fail("A list has one position, as in a[i]. Two positions are for tables.", e);
      const s = subs[0], a = this.solid(base);
      if (s.k === "slice") {
        const end = (x: Expr | undefined, open: string) => (x ? this.single(this.whole(this.ev(x), x, "The end of a slice"), x, "The end of a slice").js : open);
        return this.list(`r_sl(${a.js}, ${end(s.a, "0")}, ${end(s.b, "(1 / 0)")}, ${site})`, a.d, false, a.own);
      }
      const i = this.whole(this.noRangeOk(this.ev(s)), s);
      if (i.r === 0) return this.scalar(`${a.js}[${this.proven(i, a.n, a.js) ? i.js : `r_ix(${i.js}, ${a.n}, ${site})`}]`, a.d);
      const out: Val = {
        r: 1, d: a.d, js: "", flat: "", n: i.n, rows: "", cols: "",
        at: (k, body) => `${a.js}[${this.position(i.at(k, body), a.n, site, body)}]`,
      };
      return this.optimize ? out : this.solid(out);
    }
    const t = this.solid(base);
    if (subs.length > 2) this.fail("A table has two positions, as in t[i, j]. More positions are for tensors.", e);
    if (subs.length === 1) {
      const i = this.whole(this.ev(subs[0]), subs[0]);
      if (i.r !== 0) this.fail("To pick elements of a table with lists of positions, give both rows and columns: t[rows, cols].", subs[0]);
      return this.list(`r_row(${t.js}, ${i.js}, ${site})`, t.d, false, t.own);
    }
    const i = this.whole(this.noRangeOk(this.ev(subs[0])), subs[0]), j = this.whole(this.noRangeOk(this.ev(subs[1])), subs[1]);
    if (i.r === 0 && j.r === 0) {
      const r = this.proven(i, t.rows, t.js) ? i.js : `r_ix(${i.js}, ${t.rows}, ${site})`, c = this.proven(j, t.cols) ? j.js : `r_ix(${j.js}, ${t.cols}, ${site})`;
      return this.scalar(`${t.flat}[${r} * ${t.cols} + ${c}]`, t.d);
    }
    // paired positions: element k is t[rows[k], cols[k]], and one of the two may be a single number
    const fixed = (v: Val, n: string) => (v.r === 0 ? this.copy(`r_ix(${v.js}, ${n}, ${site})`) : "");
    const row = fixed(i, t.rows), col = fixed(j, t.cols);
    if (i.r === 1 && j.r === 1) this.cx.lines.push(`if (${i.n} !== ${j.n}) r_fail(2, ${site});`);
    const out: Val = {
      r: 1, d: t.d, js: "", flat: "", n: i.r === 1 ? i.n : j.n, rows: "", cols: "",
      at: (k, body) => {
        const r = row || this.position(i.at(k, body), t.rows, site, body);
        const c = col || this.position(j.at(k, body), t.cols, site, body);
        return `${t.flat}[${r} * ${t.cols} + ${c}]`;
      },
    };
    return this.optimize ? out : this.solid(out);
  }

  /**
   * A tensor with single positions: one for each axis gives a number, and one or two fewer give a list or a table that
   * shares the tensor's memory, as in NumPy. The sizes of the axes are written into the code as numbers.
   */
  private part(v: Val, subs: Expr[], e: Expr, site: string): Val {
    const dims = v.dims!, rest = dims.slice(subs.length);
    if (subs.some((s) => s.k === "slice")) this.fail("A slice does not work on a tensor. Take a part of it with single positions, as in c[i] or c[i, j].", e);
    if (subs.length > dims.length) this.fail(`This tensor has ${dims.length} axes, so it takes at most ${dims.length} positions.`, e);
    if (rest.length > 2) this.fail(`This leaves a tensor of ${rest.length} axes, which cannot be used by itself. Give at least ${dims.length - 2} positions, to take a table.`, e);
    const terms = subs.map((s, k) => {
      const i = this.whole(this.ev(s), s);
      if (i.r !== 0) this.fail("A tensor takes single positions, one for each axis. Lists of positions are not supported.", s);
      const stride = dims.slice(k + 1).reduce((a, b) => a * b, 1);
      return `${this.proven(i, num(dims[k]), k === 0 ? v.js : "") ? i.js : `r_ix(${i.js}, ${num(dims[k])}, ${site})`} * ${num(stride)}`;
    });
    const at = this.copy(terms.join(" + ")), size = rest.reduce((a, b) => a * b, 1);
    if (rest.length === 0) return this.scalar(`${v.flat}[${at}]`, v.d);
    if (this.optimize) {
      // a view: nothing is made until a form needs a list or table of its own
      const base = v.flat;
      return { r: rest.length, d: v.d, js: "", flat: "", n: num(size), rows: rest.length === 2 ? num(rest[0]) : "", cols: rest.length === 2 ? num(rest[1]) : "",
        at: (i) => `${base}[${at} + ${i}]`, view: { base, off: at } };
    }
    const part = `r_sub(${v.flat}, ${at}, ${at} + ${num(size)})`;
    return rest.length === 1 ? this.list(part, v.d) : this.table(`r_tab(${part}, ${num(rest[0])}, ${num(rest[1])})`, v.d);
  }

  /** name.shape[k] of data: its size along axis k, a plain Python whole number. The checker made sure that the name is data. */
  private shape(e: Expr): Val {
    const id = e.a!.id!, input = this.cx.env.has(id) ? undefined : this.inputs.get(id);
    if (!input?.data) return this.fail(`.shape works on the name of data only, as in cost.shape[0]. For "${id}", use len(${id}).`, e);
    const n = input.shape.length, k = e.v!;
    if (n === 0) this.fail(`"${id}" is a single number, which has no axes. Python would refuse .shape[${k}] on it.`, e);
    if (k < -n || k >= n) this.fail(`"${id}" has ${n === 1 ? "one axis" : `${n} axes`}, so the position after .shape goes from 0 to ${n - 1} (or from -${n} to -1).`, e);
    return this.scalar(num(input.shape[k < 0 ? k + n : k]), PI, input.shape[k < 0 ? k + n : k]);
  }

  /** Positions may be a range: nothing to check, the name only marks the place. */
  private noRangeOk(v: Val): Val {
    return v.range ? { ...v, range: false } : v;
  }

  private args(e: Expr): Val[] {
    return e.xs!.map((x) => this.ev(x));
  }

  private builtin(e: Expr): Val {
    const id = e.a!.id!, L = this.cx.lines;
    if (e.xs![0].k === "comp") return this.reduce(id, e);
    const args = id === "len" ? [this.ev(e.xs![0], true)] : this.args(e), v = args[0];
    switch (id) {
      case "sum": {
        if (v.r === 0 || v.r === 3) this.fail(`sum needs a list or a table, but this is ${RANKS[v.r]}.`, e);
        // Python starts from the whole number 0, which is also the answer for an empty list
        const whole = v.range || !(v.d & FLOATS);
        // the columns of a table of whole numbers are exact while the sizes in each add up to less than 2^53 (r_wtab)
        if (v.r === 2) return this.fresh(whole ? `r_sum0(r_wtab(${this.solid(v).js}, 0, ${this.site(e)}))` : `r_sum0(${this.solid(v).js})`, counted(v.d));
        const total = this.t(), i = this.t(), body: string[] = [];
        const element = v.at(i, body);
        // whole numbers are checked after every step: a sum that stays below 2^53 is then exact (r_wh)
        const add = whole ? `${total} = r_wh(${total} + ${element}, ${this.site(e)});` : `${total} += ${element};`;
        L.push(`let ${total} = 0;`, `for (let ${i} = 0; ${i} < ${v.n}; ${i}++) {`, ...body, add, "}");
        return this.scalar(total, v.range ? PI : PI | counted(v.d));
      }
      case "min":
      case "max": {
        if (args.length === 1) {
          if (v.r === 2) this.fail(`${id} of a table is an error in Python. Use ops.${id}(t), or ops.${id}(t, axis=0) for each column.`, e);
          if (v.r !== 1) this.fail(`${id} needs a list, or two or more numbers.`, e);
          return this.scalar(`r_py${id}(${this.flatten(v, true)}, ${v.n}, ${this.site(e)})`, v.range ? PI : v.d);
        }
        args.forEach((a, k) => this.single(a, e.xs![k], `With several arguments, each argument of ${id}`));
        const best = this.t();
        L.push(`let ${best} = ${v.js};`);
        for (const a of args.slice(1)) {
          const next = this.bind(a.js);
          L.push(`if (${next} ${id === "min" ? "<" : ">"} ${best}) ${best} = ${next};`);
        }
        return this.scalar(best, args.reduce((d, a) => d | a.d, 0));
      }
      case "abs":
        return this.map([v], v.d & PB ? (v.d & ~PB) | PI : v.d, e, ([x]) => `r_abs(${x})`);
      case "len": {
        if (v.r === 0) this.fail("len needs a list, a table or groups, but this is a single number.", e);
        if (v.r === 5) return this.scalar(num(v.dims![0]), PI, v.dims![0]);
        const s = this.solid(v);
        return this.scalar(s.r === 1 ? s.n : s.r === 2 ? s.rows : `${s.js}.length`, PI, MAX_LEN);
      }
      default: {
        // range as a value
        args.forEach((a, k) => this.single(this.whole(a, e.xs![k], "An argument of range"), e.xs![k], "An argument of range"));
        const [a, b, c] = args.length === 1 ? ["0", v.js, "1"] : [v.js, args[1].js, args.length === 3 ? args[2].js : "1"];
        return this.list(`r_range(${a}, ${b}, ${c}, ${this.site(e)})`, NI, true);
      }
    }
  }

  private ops(e: Expr): Val {
    const id = e.a!.id!, np = e.a!.op === "np", pre = `${e.a!.op}.${id}`, L = this.cx.lines, site = this.site(e);
    if (id === "array" && e.xs![0].k === "comp") {
      const made = this.collect(e.xs![0]);
      return this.fresh(`r_sub(${made.flat}, 0, ${made.n})`, NF);
    }
    if (id === "array") {
      const items = e.xs![0].xs!.map((x) => this.single(this.ev(x), x, "An element of ops.array([...])").js);
      return this.fresh(`r_arr([${items.join(", ")}])`, NF);
    }
    const args = e.xs!.map((x, k) => this.ev(x, k === 0 && TENSOR_OPS.has(id))), v = args[0];
    args.forEach((a, k) => {
      this.noRange(a, e.xs![k], pre);
      if (a.r === 3) this.fail(`${pre} cannot take the groups of a partition. Take one group, as in g[0], or loop over them.`, e.xs![k]);
    });
    const listOnly = () => {
      if (v.r !== 1) this.fail(`${pre} needs a list, but this is ${RANKS[v.r]}.`, e.xs![0]);
    };
    // ops makes a whole number of a length or a shift first. NumPy refuses a decimal length and gives decimals
    // from arange. A decimal shift is kept out too, because NumPy does not document what it does with one.
    const whole = (k: number, what: string) => {
      if (np && args[k].d & (FLOATS | BOOLS)) this.fail(`The ${what} in ${pre} must be a whole number. ops.${id} takes any number and drops its decimals.`, e.xs![k]);
    };
    const noTruth = (a: Val, k: number) => {
      if (a.d & BOOLS) this.fail(`${pre} of truth values gives a low-precision result in NumPy. Turn them into numbers first, for example (a > 1) * 1.`, e.xs![k]);
    };
    switch (id) {
      case "zeros":
      case "ones":
      case "arange":
        whole(0, "length");
        return this.fresh(`r_${id}(${this.single(v, e.xs![0], `The length in ${pre}`).js}, ${site})`, id === "arange" ? NI : NF);
      case "sum":
      case "mean":
      case "prod":
      case "min":
      case "max": {
        if (v.r === 0) this.fail(`${pre} needs a list or a table, but this is a single number.`, e.xs![0]);
        const d = id === "mean" ? NF : id === "min" || id === "max" ? v.d : counted(v.d);
        // a product of whole numbers must not end as negative zero
        const fix = (out: Val) => (id === "prod" && !(d & FLOATS) ? this.map([out], d, e, ([x]) => `(${x} + 0)`) : out);
        // sums and products of whole numbers stop at 2^53 (r_wsum, r_wprod and the like)
        const whole = (id === "sum" || id === "prod") && !(d & FLOATS);
        if (e.axis) {
          if (v.r !== 2) this.fail(v.r === 5 ? "axis= only works on a table. Take a table of the tensor first, as in c[i]." : "axis= only works on a table.", e.axis);
          const needsSite = id === "min" || id === "max", axis = num(e.axis.v!), t = this.solid(v).js;
          if (whole && id === "prod") return fix(this.fresh(`r_wprodax(${t}, ${axis}, ${site})`, d));
          // the built-in sum adds a table's rows in index order (r_sum0), and np.sum adds a single column in pairs
          const fn = id === "sum" && e.axis.v === 0 ? "npsum0" : `${id}${axis}`;
          return fix(this.fresh(`r_${fn}(${whole ? `r_wtab(${t}, ${axis}, ${site})` : t}${needsSite ? `, ${site}` : ""})`, d));
        }
        // a reduction of whole data is computed once, when the project is translated, and bound as D[k] (optimized only)
        const arg = e.xs![0], input = arg.k === "name" && !this.cx.env.has(arg.id!) ? this.inputs.get(arg.id!) : undefined;
        if (this.optimize && input?.data && v.n !== "0" && d & FLOATS && (id === "sum" || id === "mean" || id === "prod")) {
          const key = `${id} ${input.index}`;
          if (!this.once.has(key)) {
            const held = this.bound[input.index] as Float64Array | { d: Float64Array }, values = held instanceof Float64Array ? held : held.d;
            let value = 1;
            // the same operations, in the same order, as the code below would run
            if (id === "prod") for (let i = 0; i < values.length; i++) value *= values[i];
            else value = id === "sum" ? npSum(values) + 0 : (npSum(values) + 0) / values.length;
            this.bound.push(value);
            this.once.set(key, `d${this.bound.length - 1}`);
          }
          return this.scalar(this.once.get(key)!, d);
        }
        // a part of a tensor is added where it lies, with nothing made
        if (v.view && d & FLOATS && (id === "sum" || id === "mean")) {
          const total = `(r_npSum(${v.view.base}, ${v.view.off}, ${v.view.off} + ${v.n}) + 0)`;
          return this.scalar(id === "sum" ? total : `(${total} / ${v.n})`, d);
        }
        if (id === "prod" && !whole) {
          const total = this.t(), i = this.t(), body: string[] = [];
          const element = v.at(i, body);
          L.push(`let ${total} = 1;`, `for (let ${i} = 0; ${i} < ${v.n}; ${i}++) {`, ...body, `${total} *= ${element};`, "}");
          return this.scalar(total, d);
        }
        const flat = this.flatten(v, true);
        if (id === "prod") return this.scalar(`(r_wprod(${flat}, ${v.n}, ${site}) + 0)`, d);
        if (id === "min" || id === "max") return this.scalar(`r_np${id}(${flat}, ${v.n}, ${site})`, d);
        // np.sum adds in pairs and starts from 0, which turns a sum of negative zeros into +0
        const total = whole ? `r_wsum(${flat}, ${v.n}, ${site})` : `(r_npSum(${flat}, 0, ${v.n}) + 0)`;
        return this.scalar(id === "sum" ? total : `(${total} / ${v.n})`, d);
      }
      case "argmin":
      case "argmax":
        listOnly();
        return this.scalar(`r_${id}(${this.flatten(v, true)}, ${v.n}, ${site})`, PI);
      case "argsort":
      case "sort":
      case "cumsum": {
        listOnly();
        const d = id === "argsort" ? NI : id === "sort" ? v.d : counted(v.d);
        // each running sum of whole numbers is checked: they are then all exact
        const made = `r_${id}(${this.flatten(v, true)}, ${v.n})`;
        return this.fresh(id === "cumsum" && !(d & FLOATS) ? `r_wlist(${made}, ${site})` : made, d);
      }
      case "roll": {
        listOnly();
        whole(1, "shift");
        const shift = this.single(args[1], e.xs![1], `The shift in ${pre}`).js;
        if (!this.optimize) return this.fresh(`r_roll(${this.flatten(v, false)}, ${v.n}, ${shift}, ${site})`, v.d);
        const a = this.solid(v), k = this.copy(`r_rollk(${shift}, ${a.n}, ${site})`);
        return {
          r: 1, d: a.d, js: "", flat: "", n: a.n, rows: "", cols: "",
          at: (i, body) => {
            const j = this.t();
            body.push(`let ${j} = ${i} - ${k};`, `if (${j} < 0) ${j} += ${a.n};`);
            return `${a.js}[${j}]`;
          },
        };
      }
      case "sqrt":
      case "exp":
      case "log":
      case "sin":
      case "cos":
      case "tan":
        noTruth(v, 0);
        return this.map([v], NF, e, ([x]) => `r_${id}(${x})`);
      case "round":
      case "sign":
        noTruth(v, 0);
        return this.map([v], toNp(v.d), e, ([x]) => `r_${id}(${x})`);
      case "abs":
        return this.map([v], toNp(v.d), e, ([x]) => `r_abs(${x})`);
      case "floor":
      case "ceil":
        return this.map([v], toNp(v.d), e, ([x]) => (v.d & FLOATS ? `r_${id}(${x})` : x));
      case "minimum":
      case "maximum":
        return this.map(args, promote(args.map((a) => a.d)), e, ([x, y]) => `r_${id === "minimum" ? "min2" : "max2"}(${x}, ${y})`);
      case "clip":
        return this.map(args, promote(args.map((a) => a.d)), e, ([x, low, high]) => `r_min2(r_max2(${x}, ${low}), ${high})`);
      case "where":
        return this.map(args, promote([args[1].d, args[2].d]), e, ([c, x, y]) => `(${c} !== 0 ? ${x} : ${y})`);
      default: {
        // dot
        const b = args[1];
        noTruth(v, 0);
        noTruth(b, 1);
        if (b.r !== 1 || (v.r !== 1 && v.r !== 2)) this.fail(`${pre} needs two lists, or a table and a list.`, e);
        const d = promote([v.d, b.d]);
        // two lists of whole numbers: exact while the sizes of the products add up to less than 2^53 (r_wdot)
        const w = (v.d | b.d) & FLOATS ? "" : "w";
        if (v.r === 1) return this.scalar(`r_${w}dot(${this.flatten(v, true)}, ${this.flatten(b, true)}, ${v.n}, ${b.n}, ${site})`, d);
        return this.fresh(`r_${w}dot2(${this.solid(v).js}, ${this.flatten(b, true)}, ${b.n}, ${site})`, d);
      }
    }
  }

  // ---- the user's functions ----

  private callOwn(e: Expr): Val {
    const def = this.defs.get(e.a!.id!)!;
    if (def.name === "details" && e !== this.detailsCall) this.fail("The function details is called by Studio, to show the results of a solution. It cannot be called from code.", e);
    const args = this.args(e).map((a) => this.solid(a));
    const variant = this.variant(def, args, e);
    const call = `${variant.name}(${args.map((a) => a.js).join(", ")})`;
    if (variant.ret.r === 4) return { r: 4, d: 0, js: this.copy(call), flat: "", n: "", rows: "", cols: "", at: () => "" };
    return variant.ret.r === 0 ? this.scalar(this.copy(call), variant.ret.d) : this.value(call, variant.ret);
  }

  /** One JavaScript function for each different set of argument kinds that a function is called with. */
  private variant(def: FuncDef, args: Ty[], at: Expr): { name: string; ret: Ty } {
    const key = `${def.name} ${args.map((a) => `${a.r}.${a.d}.${a.range ? 1 : 0}`).join(" ")}`;
    const known = this.variants.get(key);
    if (known) return known;
    if (this.variants.size >= MAX_VARIANTS) this.fail("The functions are called in too many different ways to translate. Please simplify them.", at);
    const outer = this.cx;
    this.cx = { lines: [], temps: 0, locals: new Map(), env: new Map(), field: this.functionsField, label: def.name, ret: null, used: outer.used };
    def.params.forEach((p, k) => {
      this.cx.locals.set(p.name, k);
      this.cx.env.set(p.name, { r: args[k].r, d: args[k].d, range: args[k].range, js: `l${k}` });
    });
    this.block(def.body);
    const { lines, locals, ret } = this.cx;
    this.cx = outer;
    if (!ret) return this.fail(`The function "${def.name}" never returns a value.`, at);
    const name = `f${this.variants.size}`;
    const own = [...locals.values()].filter((k) => k >= def.params.length).map((k) => `l${k}`);
    const body = [...(own.length ? [`let ${own.join(", ")};`] : []), ...lines];
    this.functions.push(`function ${name}(${def.params.map((_, k) => `l${k}`).join(", ")}) {\n${body.join("\n")}\n}`);
    const made = { name, ret };
    this.variants.set(key, made);
    return made;
  }

  private assign(name: string, v: Val, js = v.js): void {
    const { locals, env, lines } = this.cx;
    if (!locals.has(name)) locals.set(name, locals.size);
    const slot = `l${locals.get(name)}`;
    lines.push(`${slot} = ${js};`);
    env.set(name, { r: v.r, d: v.d, range: v.range, own: v.own, js: slot });
  }

  /**
   * The element that `target` (a[i] or t[i, j]) names, as a place to read and to write. NumPy
   * changes the memory itself, for every name that shares it. So only a value that the code made
   * itself can be changed: never a variable, data or an argument, or a part of one.
   */
  private element(target: Expr): { place: string; d: number } {
    const base = this.ev(target.a!), subs = target.xs!, site = this.site(target);
    if (base.r === 0) this.fail("A single number has no elements to change.", target);
    if (base.r === 3 || base.range) this.fail(`An element of ${base.range ? "a range" : "the groups of a partition"} cannot be changed.`, target);
    if (!base.js || !base.own) {
      this.fail("Only a list or table that this function made itself can be changed, for example one from ops.zeros(n) or from arithmetic. This one is, or may be, a variable, data or an argument, or a part of one, and Python would change that too. Make a copy first, for example mine = a * 1.", target);
    }
    const one = (x: Expr) => {
      const i = this.whole(this.ev(x), x);
      if (i.r !== 0) this.fail("Only one element can be changed at a time. Use a loop to change several.", x);
      return i.js;
    };
    if (base.r === 1) {
      if (subs.length !== 1) this.fail("A list has one position, as in a[i]. Two positions are for tables.", target);
      return { place: `${base.js}[${this.copy(`r_ix(${one(subs[0])}, ${base.n}, ${site})`)}]`, d: base.d };
    }
    if (subs.length !== 2) this.fail("Only one element of a table can be changed at a time: t[i, j] = v. A whole row cannot be assigned.", target);
    const row = this.copy(`r_ix(${one(subs[0])}, ${base.rows}, ${site})`), col = this.copy(`r_ix(${one(subs[1])}, ${base.cols}, ${site})`);
    return { place: `${base.flat}[${row} * ${base.cols} + ${col}]`, d: base.d };
  }

  /** Writes a single number to an element. NumPy keeps the kind of the list, so the value must fit it. */
  private store(place: { place: string; d: number }, v: Val, at: Expr): void {
    this.single(v, at, "The value for an element");
    const holds = Math.min(...BITS.filter((bit) => place.d & bit).map(level)), given = Math.max(...BITS.filter((bit) => v.d & bit).map(level));
    if (given > holds) {
      this.fail(holds === 1
        ? "This list holds whole numbers, and the value is (or may be) a decimal number. NumPy would drop the decimals without saying so. Start from a list of decimal numbers, for example ops.zeros(n)."
        : "This list holds truth values, and the value is (or may be) a number. NumPy would turn it into a truth value without saying so. Start from a list of numbers, for example ops.zeros(n).", at);
    }
    this.cx.lines.push(`${place.place} = ${v.js};`);
  }

  /** Generates the statements. Returns true when the line after them is never reached. */
  private block(body: Stmt[]): boolean {
    for (const s of body) if (this.statement(s)) return true; // what follows can never run
    return false;
  }

  private statement(s: Stmt): boolean {
    const L = this.cx.lines, at = s as unknown as Expr;
    if (s.k === "return" && s.e!.k === "dict") {
      // only details returns one (the parser sees to it): an array of the values, and the names apart, as data
      const result = (x: Expr) => {
        const v = this.solid(this.ev(x));
        if (v.r > 1 || v.range) this.fail(`A result of details must be a single number or a list of numbers, but this is ${v.range ? "a range" : RANKS[v.r]}.`, x);
        if (v.d & BOOLS) this.fail("A result of details must be a number, but this is (or may be) a truth value, which Python would print as True or False. Turn it into a number first, for example (a > 1) * 1.", x);
        return v;
      };
      // a pair (t, y) is two lists of one length, written as one JavaScript array of the two; its rank is 6
      const values = s.e!.xs!.map((x) => {
        if (x.k !== "pair") return result(x);
        const [t, y] = x.xs!.map((part) => {
          const v = result(part);
          if (v.r !== 1) this.fail("Each part of a pair (t, y) must be a list of numbers, but this is a single number.", part);
          return v;
        });
        L.push(`if (${t.n} !== ${y.n}) r_fail(2, ${this.site(x)});`);
        return { r: 6, js: `[${t.js}, ${y.js}]` };
      });
      const shape = { keys: s.e!.keys!, ranks: values.map((v) => v.r) }, known = this.details;
      if (known && (known.keys.join("\n") !== shape.keys.join("\n") || known.ranks.join() !== shape.ranks.join())) {
        this.fail("Every return of details must give the same names, in the same order, each with the same kind of value (a number, a list or a pair).", at);
      }
      this.details = shape;
      this.cx.ret = { r: 4, d: 0 };
      L.push(`return [${values.map((v) => v.js).join(", ")}];`);
      return true;
    }
    if (s.k === "return") {
      const v = this.solid(this.ev(s.e!)), ret = this.cx.ret;
      if (ret && ret.r !== v.r) this.fail(`This function returns ${RANKS[ret.r]} in one place and ${RANKS[v.r]} here. It must always return the same kind of value.`, at);
      this.cx.ret = { r: v.r, d: v.d | (ret?.d ?? 0), range: v.range && (ret?.range ?? true), own: v.own && (ret?.own ?? true) };
      L.push(`return ${v.js};`);
      return true;
    }
    if (s.k === "pass") return false;
    if (s.k === "break" || s.k === "continue") {
      this.cx.loop![s.k === "break" ? "breaks" : "continues"].push(this.cx.env);
      L.push(`${s.k};`);
      return true;
    }
    if (s.k === "assign") {
      const targets = s.targets!, values = s.values!;
      if (s.op !== "=") {
        // in Python, += on a list or table changes it in place, for every name that holds it
        const target = targets[0], op = s.op![0];
        const whole = (current: Val) => {
          if (current.r !== 0) this.fail(`${s.op} on a list or table is not supported, because in Python it would also change the original. Write a = a ${op} ... instead.`, at);
        };
        if (target.k === "name") {
          const v = this.ev(values[0]), current = this.name(target);
          whole(current);
          this.assign(target.id!, this.solid(this.binary(op, current, v, at, -1)));
        } else {
          const place = this.element(target), v = this.ev(values[0]);
          whole(v);
          this.store(place, this.binary(op, this.scalar(place.place, place.d), v, at, -1), at);
        }
        return false;
      }
      // every value is computed before anything is assigned, as in Python: a, b = b, a
      const made = values.map((x) => this.solid(this.ev(x)));
      const held = targets.length === 1 ? made.map((v) => v.js) : made.map((v) => this.copy(v.js));
      targets.forEach((target, k) => {
        if (target.k === "name") this.assign(target.id!, made[k], held[k]);
        else this.store(this.element(target), { ...made[k], js: held[k] }, values[k]);
      });
      return false;
    }
    if (s.k === "if") {
      const before = this.cx.env, ends: Env[] = [];
      for (const { cond, body } of s.branches!) {
        this.cx.env = before;
        const c = this.single(this.ev(cond), cond, "The condition of an `if`");
        L.push(`if (${c.js} !== 0) {`);
        this.cx.env = new Map(before);
        if (!this.block(body)) ends.push(this.cx.env);
        L.push("} else {");
      }
      this.cx.env = new Map(before);
      if (!this.block(s.orelse ?? [])) ends.push(this.cx.env);
      L.push("}".repeat(s.branches!.length));
      if (ends.length === 0) return true;
      this.cx.env = ends.reduce((a, b) => this.join(a, b));
      return false;
    }
    return this.loop(s);
  }

  /**
   * How to go through the values of a `for`: the line that opens the loop, the expression for the
   * value of a round, what kind it is, and the most rounds there can be (a name, or "" for a
   * counting loop). With `counted`, range(...) becomes a list, so that the number is known.
   */
  private iterate(it: Expr, counted: boolean, body: Stmt[] = []): { head: string; element: string; ty: Ty; n: string } {
    const k = this.t();
    if (!counted && it.k === "call" && it.a!.k === "name" && it.a!.id === "range") {
      // a counting loop: no list is made
      const site = this.site(it);
      const vs = it.xs!.map((x) => this.single(this.whole(this.ev(x), x, "An argument of range"), x, "An argument of range")), xs = vs.map((v) => v.js);
      const args = it.xs!.length === 1 ? [undefined, it.xs![0], undefined] : [it.xs![0], it.xs![1], it.xs![2]];
      const [a, b, c] = xs.length === 1 ? ["0", xs[0], "1"] : [xs[0], xs[1], xs[2] ?? "1"];
      // every value lies between the start and the stop
      const [m0, m1] = vs.length === 1 ? [0, vs[0].mag] : [vs[0].mag, vs[1].mag];
      const mag = m0 === undefined || m1 === undefined ? undefined : Math.max(m0, m1);
      const step = args[2] ? written(args[2]) : 1;
      if (!this.optimize || !step) {
        const from = this.copy(`r_rng(${a}, ${site})`), to = this.copy(`r_rng(${b}, ${site})`), by = this.copy(`r_step(${c}, ${site})`);
        return { head: `for (let ${k} = ${from}; ${by} > 0 ? ${k} < ${to} : ${k} > ${to}; ${k} += ${by}) {`, element: k, ty: { r: 0, d: PI, mag }, n: "" };
      }
      // a step written as a number other than 0: a plain header, and a written start or stop needs no check either
      const bound = (x: Expr | undefined, js: string) => (x === undefined ? "0" : x.k === "num" ? js : this.copy(`r_rng(${js}, ${site})`));
      const from = bound(args[0], a), to = bound(args[1], b);
      const head = `for (let ${k} = ${from}; ${k} ${step > 0 ? "<" : ">"} ${to}; ${k} ${step > 0 ? "+" : "-"}= ${num(Math.abs(step))}) {`;
      return { head, element: k, ty: { r: 0, d: PI, mag, fact: step > 0 ? this.fact(args[0], args[1]!, body) : undefined }, n: "" };
    }
    if (it.k === "comp") {
      // the values keep the kinds they have in Python's list
      const made = this.collect(it);
      return { head: `for (let ${k} = 0; ${k} < ${made.n}; ${k}++) {`, element: `${made.flat}[${k}]`, ty: { r: 0, d: made.d }, n: made.n };
    }
    if (it.k === "list") {
      const items = it.xs!.map((x) => this.solid(this.ev(x)));
      if (items.length === 0) this.fail("A loop over an empty list does nothing.", it);
      if (items.some((v) => v.r !== items[0].r)) this.fail("The elements of this list must all be single numbers, or all lists, or all tables.", it);
      const all = this.copy(`[${items.map((v) => v.js).join(", ")}]`), n = num(items.length);
      const ty = { r: items[0].r, d: items.reduce((d, v) => d | v.d, 0), range: items.every((v) => v.range), own: items.every((v) => v.own) };
      return { head: `for (let ${k} = 0; ${k} < ${n}; ${k}++) {`, element: `${all}[${k}]`, ty, n };
    }
    const v = this.solid(this.ev(it));
    if (v.r === 0) this.fail("A `for` needs a list, a table, groups or a range to go through, but this is a single number.", it);
    const n = v.r === 1 ? v.n : v.r === 2 ? v.rows : this.copy(`${v.js}.length`);
    // a constant, because the body may give the name of the list a new value, and Python goes on with the old list
    const source = v.r === 2 ? v.flat : this.copy(v.js);
    return {
      head: `for (let ${k} = 0; ${k} < ${n}; ${k}++) {`,
      // a row of a table shares the table's memory, in NumPy too
      element: v.r === 2 ? `r_sub(${source}, ${k} * ${v.cols}, ${k} * ${v.cols} + ${v.cols})` : `${source}[${k}]`,
      ty: v.r === 1 ? { r: 0, d: v.range ? PI : v.d } : v.r === 2 ? { r: 1, d: v.d, own: v.own } : { r: 1, d: v.d },
      n,
    };
  }

  /**
   * What a range with a step written as a positive number proves about its loop name: with a start written as 0 or more,
   * it stays below a stop written as a number, or below the length of a name that the loop's body never gives a new value.
   */
  private fact(start: Expr | undefined, stop: Expr, body: Stmt[]): Ty["fact"] {
    const from = start === undefined ? 0 : written(start);
    if (from === undefined || from < 0) return undefined;
    const n = written(stop);
    if (n !== undefined) return { n };
    if (stop.k !== "call" || stop.a!.k !== "name" || stop.a!.id !== "len" || stop.xs!.length !== 1 || stop.xs![0].k !== "name") return undefined;
    const id = stop.xs![0].id!, slot = this.cx.env.get(id), input = this.inputs.get(id);
    if (assigns(body, id)) return undefined;
    if (slot) return "conflict" in slot ? undefined : { len: slot.js };
    // the shape of a variable is trusted here as it is in r_tab and in the positions of a tensor: Studio's solutions have it, and value() checks it
    return input && { len: `${input.data ? "d" : "v"}${input.index}`, n: input.shape[0] };
  }

  /**
   * Runs a comprehension: `each` gets every element that passes the conditions, as a single
   * number. The loop variable lives only inside it, as in Python, and hides nothing afterwards.
   */
  private comprehend(e: Expr, counted: boolean, each: (v: Val) => void): void {
    const L = this.cx.lines, it = this.iterate(e.b!, counted), outer = this.cx.env, slot = this.t();
    this.cx.env = new Map(outer).set(e.id!, { ...it.ty, js: slot });
    L.push(it.head, `const ${slot} = ${it.element};`);
    for (const cond of e.xs!) L.push(`if (${this.single(this.ev(cond), cond, "The condition of a comprehension").js} !== 0) {`);
    each(this.single(this.ev(e.a!), e.a!, "The element of a comprehension"));
    L.push("}".repeat(e.xs!.length + 1));
    this.cx.env = outer;
  }

  /** The values of a comprehension in a new array: its name, how many there are, and their kinds. */
  private collect(e: Expr): { flat: string; n: string; d: number } {
    const L = this.cx.lines, it = this.iterate(e.b!, true), outer = this.cx.env, slot = this.t(), out = this.t(), n = this.t();
    let d = 0;
    // no more values than rounds, so the array is made at that length and cut afterwards
    L.push(`const ${out} = r_f64(${it.n});`, `let ${n} = 0;`, it.head, `const ${slot} = ${it.element};`);
    this.cx.env = new Map(outer).set(e.id!, { ...it.ty, js: slot });
    for (const cond of e.xs!) L.push(`if (${this.single(this.ev(cond), cond, "The condition of a comprehension").js} !== 0) {`);
    const v = this.single(this.ev(e.a!), e.a!, "The element of a comprehension");
    d = v.d;
    L.push(`${out}[${n}] = ${v.js};`, `${n} += 1;`, "}".repeat(e.xs!.length + 1));
    this.cx.env = outer;
    return { flat: out, n, d };
  }

  /** sum, min or max of a comprehension, without making a list of it. */
  private reduce(id: string, e: Expr): Val {
    const L = this.cx.lines, comp = e.xs![0], result = this.t();
    if (id === "sum") {
      let kinds = 0;
      L.push(`let ${result} = 0;`);
      const site = this.site(e);
      this.comprehend(comp, false, (v) => {
        kinds = v.d;
        // whole numbers are checked after every step (r_wh)
        L.push(v.d & FLOATS ? `${result} += ${v.js};` : `${result} = r_wh(${result} + ${v.js}, ${site});`);
      });
      // Since Python 3.12, sum adds plain decimal numbers with a correction for lost digits, and
      // drops it when a NumPy value comes. So the answer depends on the version of Python.
      if (kinds & PF) {
        this.fail("Python's sum adds decimal numbers that are written out, such as 0.1, in a way of its own, and the result depends on the version of Python. Use ops.sum(ops.array([...])) here, or add them in a loop with total += ...", e);
      }
      // Python starts from the whole number 0 and adds one element after another
      let d = PI;
      for (;;) {
        const next = arith("+", d, kinds);
        if (typeof next === "string") return this.fail(next, e);
        if ((d | next.d) === d) return this.scalar(result, d);
        d |= next.d;
      }
    }
    const any = this.t(), site = this.site(e);
    let kinds = 0;
    L.push(`let ${result} = 0, ${any} = 0;`);
    this.comprehend(comp, false, (v) => {
      const x = this.bind(v.js);
      kinds = v.d;
      // Python keeps the first of equal values, and a NaN only when it comes first
      L.push(`if (${any} === 0) {`, `${result} = ${x};`, `${any} = 1;`, `} else if (${x} ${id === "min" ? "<" : ">"} ${result}) {`, `${result} = ${x};`, "}");
    });
    L.push(`if (${any} === 0) r_fail(4, ${site});`);
    return this.scalar(result, kinds);
  }

  private loop(s: Stmt): boolean {
    const L = this.cx.lines, at = s as unknown as Expr, outer = this.cx.loop;
    const it = s.k === "for" ? this.iterate(s.e!, false, s.body!) : null;
    let slot = "", rounds = "", site = "";
    if (it) {
      if (!this.cx.locals.has(s.name!)) this.cx.locals.set(s.name!, this.cx.locals.size);
      slot = `l${this.cx.locals.get(s.name!)}`;
    } else {
      rounds = this.t();
      site = this.site(at);
      L.push(`let ${rounds} = 0;`);
    }
    // The kinds of the names at the top of the body depend on the body itself (total = 0, then
    // total += v). So the body is generated again until they stop changing. They can only grow.
    let entry = this.cx.env;
    for (;;) {
      if (++this.work > MAX_WORK) this.fail("The functions and expressions are too complex to translate. Please simplify them.", at);
      const mark = L.length, loop = { breaks: [] as Env[], continues: [] as Env[] };
      this.cx.loop = loop;
      if (it) {
        this.cx.env = new Map(entry).set(s.name!, { ...it.ty, js: slot });
        L.push(it.head, `${slot} = ${it.element};`);
      } else {
        // the condition is computed again before every round, so its lines are inside the loop
        this.cx.env = new Map(entry);
        L.push("for (;;) {", `if (++${rounds} > ${num(MAX_ROUNDS)}) r_fail(10, ${site});`);
        L.push(`if (${this.single(this.ev(s.e!), s.e!, "The condition of a `while`").js} === 0) break;`);
      }
      const left = this.block(s.body!);
      L.push("}");
      this.cx.loop = outer;
      // what holds at the top of a round: what held before the loop, and at every way back to the top
      const next = [...(left ? [] : [this.cx.env]), ...loop.continues].reduce((a, b) => this.join(a, b), entry);
      const same = [...next].every(([name, a]) => {
        const b = entry.get(name)!;
        return "conflict" in a ? "conflict" in b : !("conflict" in b) && a.r === b.r && a.d === b.d && !a.range === !b.range && !a.own === !b.own && sameFact(a.fact, b.fact);
      });
      // the loop may run zero times, so afterwards only the names from before it are sure
      this.cx.env = loop.breaks.reduce((a, b) => this.join(a, b), next);
      if (same && next.size === entry.size) return false;
      entry = next;
      L.length = mark;
    }
  }

  /** What is known after two paths meet: the names both have, with the kinds of either. */
  private join(a: Env, b: Env): Env {
    const out: Env = new Map();
    for (const [name, x] of a) {
      const y = b.get(name);
      if (!y) continue;
      if ("conflict" in x || "conflict" in y || x.r !== y.r) out.set(name, { conflict: true });
      // a range's proof about a loop name holds after both paths only when both have it
      else out.set(name, { r: x.r, d: x.d | y.d, range: x.range && y.range, own: x.own && y.own, js: x.js, ...(sameFact(x.fact, y.fact) && x.fact ? { fact: x.fact } : {}) });
    }
    return out;
  }
}
