import { test } from "node:test";
import { bbo } from "./bbo.ts";
import { assertSameTrace } from "./parity.ts";

for (const [name, what] of [
  ["bbo_sphere_defaults", "with default settings"],
  ["bbo_two_habitats", "with two habitats, where the best never immigrates"],
  ["bbo_one_habitat", "with one habitat, which has no migration"],
  ["bbo_rosenbrock", "with a blended migration step"],
  ["constrained_bbo", "with constraints"],
  ["route_bbo", "on an ordering"],
]) test(`BBO ${what} follows ypea's BBO bit for bit`, () => assertSameTrace(name, bbo));
