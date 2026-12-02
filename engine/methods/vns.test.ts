import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { vns } from "./vns.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/vns.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Variable Neighborhood Search follows ypea's VNS bit for bit: ${name}`, () => assertSameTrace(name, vns));
