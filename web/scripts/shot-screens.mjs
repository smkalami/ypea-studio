// Takes pictures of the main screens as a person sees them, with a scalar model and with the
// six-element vector of the economic dispatch example, in both themes, in a desktop window and
// in a narrow one. The same script is run before and after a change of the design, so it finds
// things by their place and not by their words. Run after a build:
//   node scripts/shot-screens.mjs <folder>

import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { chromium } from "playwright-core";
import { FORMAT, FORMAT_VERSION } from "../../engine/project.ts";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: node scripts/shot-screens.mjs <folder>");
  process.exit(2);
}
mkdirSync(folder, { recursive: true });

/** The scalar model: minimize (x - 0.3)^2 through a helper function, with x at most 0.8 and a baseline of 0.5. */
const scalar = {
  format: FORMAT, version: FORMAT_VERSION, name: "Scalar model", description: "One number x between 0 and 1, as close to 0.3 as possible.",
  variables: [{ name: "x", type: "real", shape: [], lb: 0, ub: 1 }],
  functions: "def loss(x):\n    residual = x - 0.3\n    return residual * residual\n",
  objective: { sense: "min", source: "loss(x)" },
  constraints: [{ name: "Upper limit", left: "x", op: "<=", right: "0.8" }],
  baseline: { label: "Current setting", solution: { x: 0.5 } },
  run: { method: "cmaes", settings: {}, budget: 200, seed: 1 },
};

const dist = new URL("../dist/", import.meta.url);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = createServer(async (request, response) => {
  const file = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
  try {
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(new URL(file, dist)));
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const launch = async () => {
  try {
    return await chromium.launch({ channel: "chrome" });
  } catch {
    return await chromium.launch({ channel: "chrome" }); // the first launch sometimes fails on this kind of computer
  }
};
const browser = await launch();
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      const page = await context.newPage();
      let number = 0;
      const shot = async (name, fullPage = false) => {
        await page.waitForTimeout(900); // the page moves smoothly to a part
        await page.screenshot({ path: `${folder}/${width}-${theme}-${String(++number).padStart(2, "0")}-${name}.png`, fullPage });
      };
      /** Shows an entry of the sidebar by its place. In a narrow window the sidebar is a drawer. */
      const go = async (pick) => {
        if (width < 1180) await page.locator(".project-bar .btn-icon").first().click();
        await pick(page.locator(".sidebar .nav-item:not(.new)")).click();
        if (width < 1180) await page.locator("dialog.drawer[open]").waitFor({ state: "detached" });
      };
      // The parts of the problem are the first seven entries (project, variables, data, functions, objective, constraints, visualization),
      // then the test of a candidate, then the solver setups. The parts are one page, and an entry moves the page to its part.
      const part = (n) => go((entries) => entries.nth(n));
      const run = async () => {
        const box = await page.locator(".runbar .btn.run").boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.locator(".result").waitFor({ timeout: 120_000 });
      };
      await page.goto(url);
      await page.locator(".cards").first().waitFor();
      await shot("home-new-visitor", true);

      await page.locator("#project-file").setInputFiles({ name: "scalar.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(scalar)) });
      await page.locator(".runbar").waitFor();
      await part(0);
      await shot("scalar-overview");
      await part(1);
      await shot("scalar-variables");
      await part(4);
      await page.locator("#part-objective .cm-content").first().waitFor();
      await shot("scalar-objective");
      await part(5);
      await shot("scalar-constraints");
      await part(3);
      await shot("scalar-functions");
      await part(7);
      await page.locator(".panel .row.actions .btn").first().click();
      await page.locator(".tested").waitFor();
      await shot("scalar-candidate-tested", true);
      await part(8);
      await shot("scalar-experiment-before-a-run");
      await run();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot("scalar-experiment-with-result");
      await shot("scalar-experiment-with-result-whole-page", true);
      await go((entries) => entries.nth(-2));
      await shot("scalar-compare");
      await go((entries) => entries.last());
      await shot("scalar-share", true);
      // an expression that names something unknown, and then the result of the earlier definition
      await part(4);
      await page.locator("#part-objective .cm-content").first().click();
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText("loss(x) + missing");
      await page.locator("#part-objective .problems").waitFor();
      await shot("scalar-objective-invalid");
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText("loss(x) + 1");
      await page.waitForTimeout(900);
      await part(8);
      await shot("scalar-result-of-an-earlier-definition", true);
      await page.locator('.project-bar button[aria-label="All projects"]').click();
      await page.locator(".projects").waitFor();
      await shot("home-with-a-project");

      // six elements, each with its own limits, and a solver with a long name
      await page.getByRole("button", { name: "Economic dispatch", exact: true }).click();
      await page.locator(".runbar").waitFor();
      await part(1);
      await shot("vector-variables");
      await part(5);
      await shot("vector-constraints");
      await part(8);
      await shot("vector-experiment-long-solver-name");
      await run();
      await shot("vector-result-whole-page", true);
      await context.close();
      console.log(`${width} ${theme}: ${number} pictures`);
    }
  }
  console.log("saved pictures to", folder);
} catch (error) {
  console.error(`The pictures were not all taken.\n${error.stack}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  process.exit(); // the server is still listening
}
