import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ca } from "./ca.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/ca.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Cultural Algorithm follows ypea's CA bit for bit: ${name}`, () => assertSameTrace(name, ca));
