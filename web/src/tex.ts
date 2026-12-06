// A small subset of TeX, turned into a tree of MathML elements, for the formulas of the
// benchmark gallery. Only what those formulas use: letters, numbers, operators, ^ and _,
// braces, and the commands in COMMANDS. Anything else throws, so a test catches a typo.
// No browser code: Benchmarks.tsx turns the tree into elements.

export type MathNode = { tag: "mi" | "mn" | "mo" | "mtext"; text: string; stretchy?: false } | { tag: "mrow" | "msub" | "msup" | "msubsup" | "mfrac" | "msqrt"; children: MathNode[] };

const SYMBOLS: Record<string, ["mi" | "mo" | "mtext", string]> = {
  pi: ["mi", "π"], theta: ["mi", "θ"], alpha: ["mi", "α"], in: ["mo", "∈"], le: ["mo", "≤"], ge: ["mo", "≥"],
  cdot: ["mo", "·"], cdots: ["mo", "⋯"], ldots: ["mo", "…"], lfloor: ["mo", "⌊"], rfloor: ["mo", "⌋"], sum: ["mo", "∑"], prod: ["mo", "∏"],
  sin: ["mi", "sin"], cos: ["mi", "cos"], exp: ["mi", "exp"], max: ["mi", "max"], quad: ["mtext", " "],
};

/** The MathML tree of a formula. Throws on anything outside the subset. */
export function tex(source: string): MathNode {
  let at = 0;
  const fail = (what: string): never => {
    throw new Error(`${what} at ${at} in "${source}"`);
  };
  const row = (children: MathNode[]): MathNode => (children.length === 1 ? children[0] : { tag: "mrow", children });

  /** One item: a group in braces, a command, a number, a letter or an operator. */
  function atom(): MathNode {
    const c = source[at];
    if (c === "{") {
      at++;
      const inner = sequence("}");
      at++;
      return row(inner);
    }
    if (c === "\\") {
      const name = /^\\([a-zA-Z]+)/.exec(source.slice(at))?.[1] ?? fail("a command without a name");
      at += name.length + 1;
      if (name === "frac") return { tag: "mfrac", children: [argument(), argument()] };
      if (name === "sqrt") return { tag: "msqrt", children: [argument()] };
      if (name === "text") {
        const end = source.indexOf("}", at);
        if (source[at] !== "{" || end < 0) fail("\\text without braces");
        const text = source.slice(at + 1, end);
        at = end + 1;
        return { tag: "mtext", text: ` ${text} ` };
      }
      const symbol = SYMBOLS[name] ?? fail(`an unknown command \\${name}`);
      return { tag: symbol[0], text: symbol[1] };
    }
    const number = /^\d+(\.\d+)?/.exec(source.slice(at))?.[0];
    if (number) {
      at += number.length;
      return { tag: "mn", text: number };
    }
    at++;
    if (/[a-zA-Z]/.test(c)) return { tag: "mi", text: c };
    // brackets keep their size, as in the documentation
    if ("()[]|".includes(c)) return { tag: "mo", text: c, stretchy: false };
    if ("+-=,/<>!".includes(c)) return { tag: "mo", text: c === "-" ? "−" : c };
    return fail(`an unknown character "${c}"`);
  }

  function argument(): MathNode {
    while (source[at] === " ") at++;
    return source[at] === "{" ? atom() : fail("a missing argument");
  }

  /** Items up to `end` (not taken), each with its subscript and superscript. */
  function sequence(end?: string): MathNode[] {
    const out: MathNode[] = [];
    while (at < source.length && source[at] !== end) {
      if (source[at] === " ") {
        at++;
        continue;
      }
      if (source[at] === "}") fail("a brace that closes nothing");
      const base = atom();
      let sub: MathNode | undefined, sup: MathNode | undefined;
      while (source[at] === "_" || source[at] === "^") {
        const mark = source[at++];
        const script = atom();
        if (mark === "_") sub = script;
        else sup = script;
      }
      out.push(sub && sup ? { tag: "msubsup", children: [base, sub, sup] } : sub ? { tag: "msub", children: [base, sub] } : sup ? { tag: "msup", children: [base, sup] } : base);
    }
    if (end && source[at] !== end) fail(`a missing "${end}"`);
    return out;
  }

  const all = sequence();
  return row(all);
}

/** A formula in lines: one for each part after a quad space, which is where a long formula breaks. */
export const lines = (source: string): MathNode[] => source.split(/,?\s*\\quad\s*/).map((line) => tex(line));
