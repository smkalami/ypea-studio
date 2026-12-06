import { test } from "node:test";
import { hs } from "./hs.ts";
import { assertSameTrace } from "./parity.ts";

for (const [name, what] of [
  ["hs_sphere_defaults", "with default settings"],
  ["hs_original", "with one new harmony per iteration and a fixed bandwidth"],
  ["hs_one_variable", "with one code"],
  ["constrained_hs", "with constraints"],
  ["route_hs", "on an ordering"],
]) test(`HS ${what} follows ypea's HS bit for bit`, () => assertSameTrace(name, hs));
