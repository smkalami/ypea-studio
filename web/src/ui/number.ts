// What a number field reads and shows (owner feedback F55: 20,000 rather than 20000). Kept apart
// from fields.tsx so that a test can import it without JSX.

/**
 * A number with commas anywhere in its whole part, as 20,000, 1000,000 or -1,234.5e3: the commas are
 * ignored, so that deleting one by mistake does not break the field (decision 78). The field writes the
 * groups again when it is left. A decimal comma is not recognized: "0,5" reads as 5.
 */
const GROUPED = /^[+-]?\d[\d,]*(\.\d*)?([eE][+-]?\d+)?$/;

/**
 * What a number field holds: a number, a list of numbers where lists are allowed, nothing
 * when it is empty, or the text as typed when it is not a number. The check of the project
 * then refuses that text with its own message, and the work in progress is kept. A single
 * number ignores the commas of its whole part. In a list the comma separates the values, so there it never groups.
 */
export function parseNumber(text: string, list = false): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  const one = (part: string) => (part.trim() === "" ? NaN : Number(part));
  if (!list && GROUPED.test(trimmed)) return one(trimmed.replaceAll(",", ""));
  if (list && trimmed.includes(",")) {
    const all = trimmed.split(",").map(one);
    return all.every(Number.isFinite) ? all : trimmed;
  }
  return Number.isFinite(one(trimmed)) ? one(trimmed) : trimmed;
}

/**
 * The text of a value in a number field. A single number has commas between groups of three
 * digits of its whole part, and keeps its decimals and its exponent as JavaScript writes them.
 * A list is written with ", " between its values and no grouping, and text stays as it was typed.
 */
export function numberText(value: unknown, list = false): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.join(", ");
  if (list || typeof value !== "number") return String(value);
  return String(value).replace(/^(-?)(\d+)/, (_, sign: string, whole: string) => sign + whole.replace(/\B(?=(\d{3})+$)/g, ","));
}
