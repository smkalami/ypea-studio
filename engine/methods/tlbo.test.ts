import { test } from "node:test";
import { assertSameTrace } from "./parity.ts";
import { tlbo } from "./tlbo.ts";

for (const [name, what] of [
  ["tlbo_sphere_defaults", "with default settings"],
  ["tlbo_one_variable", "with one code, where NumPy's mean adds in pairs"],
  ["tlbo_rosenbrock", "on Rosenbrock's function"],
  ["constrained_tlbo", "with constraints"],
  ["route_tlbo", "on an ordering"],
]) test(`TLBO ${what} follows ypea's TLBO bit for bit`, () => assertSameTrace(name, tlbo));
