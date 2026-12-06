import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ba } from "./ba.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/ba.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Bees Algorithm follows ypea's BA bit for bit: ${name}`, () => assertSameTrace(name, ba));
