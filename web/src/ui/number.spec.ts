// The text of number fields: thousands separators on screen, plain numbers in the project.
// Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { numberText, parseNumber } from "./number.ts";

test("a number field reads digits with or without thousands separators, and never a comma as a decimal point", () => {
  for (const [text, value] of [["20000", 20000], ["20,000", 20000], ["-1,234,567.25", -1234567.25], ["1,000e3", 1e6], ["1e-6", 1e-6], ["0.5", 0.5], ["  7 ", 7], ["", undefined]] as const) {
    assert.equal(parseNumber(text), value, text);
  }
  // what is refused stays text, as before: a comma that is not between groups of three, or a decimal comma
  for (const text of ["20,00", "0,5", "1,0000", ",100", "100,", "1,,000", "abc", "1.5.2"]) assert.equal(parseNumber(text), text, text);
  // in a list the comma separates values
  assert.deepEqual(parseNumber("1,000", true), [1, 0]);
  assert.deepEqual(parseNumber("1, 2.5, -3", true), [1, 2.5, -3]);
});

test("a number is shown with its whole part grouped, its decimals and exponent kept, and reads back the same", () => {
  for (const [value, text] of [[20000, "20,000"], [999, "999"], [-1234567.25, "-1,234,567.25"], [1e-6, "0.000001"], [1.5e-7, "1.5e-7"], [1e21, "1e+21"], [0.1, "0.1"], [1000000, "1,000,000"]] as const) {
    assert.equal(numberText(value), text, String(value));
    assert.equal(parseNumber(numberText(value)), value, text);
  }
  assert.equal(numberText([1000, 2]), "1000, 2");
  assert.equal(numberText(20000, true), "20000");
  assert.equal(numberText("20,00"), "20,00");
  assert.equal(numberText(null), "");
});
