import { test } from "node:test";
import { acor } from "./acor.ts";
import { assertSameTrace } from "./parity.ts";

for (const [name, what] of [
  ["acor_sphere_defaults", "with default settings"],
  ["acor_one_variable", "with one code, where NumPy adds the distances in pairs"],
  ["acor_rosenbrock", "on Rosenbrock's function"],
  ["constrained_acor", "with constraints"],
  ["route_acor", "on an ordering"],
]) test(`ACOR ${what} follows ypea's ACOR bit for bit`, () => assertSameTrace(name, acor));
