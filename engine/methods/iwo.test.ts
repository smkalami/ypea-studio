import { test } from "node:test";
import { iwo } from "./iwo.ts";
import { assertSameTrace } from "./parity.ts";

for (const [name, what] of [
  ["iwo_sphere_defaults", "with default settings"],
  ["iwo_rank", "with seed counts from ranks"],
  ["constrained_iwo", "with constraints, where auto uses ranks"],
  ["constrained_iwo_paper", "with constraints and the paper's seed counts"],
  ["route_iwo", "on an ordering"],
]) test(`IWO ${what} follows ypea's IWO bit for bit`, () => assertSameTrace(name, iwo));
