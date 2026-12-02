import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ils } from "./ils.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/ils.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Iterated Local Search follows ypea's ILS bit for bit: ${name}`, () => assertSameTrace(name, ils));
