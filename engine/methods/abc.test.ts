import { readFileSync } from "node:fs";
import { test } from "node:test";
import { abc } from "./abc.ts";
import { assertSameTrace } from "./parity.ts";

const { runs } = JSON.parse(readFileSync(new URL("../../spec/parity/methods/abc.json", import.meta.url), "utf8"));

for (const { name } of runs) test(`Artificial Bee Colony follows ypea's ABC bit for bit: ${name}`, () => assertSameTrace(name, abc));
