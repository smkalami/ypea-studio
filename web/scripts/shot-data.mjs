// Takes pictures of the data grid and of the test of a candidate with one variable drawn at
// random, at 1440 px in the light and the dark theme. Run after a build:
//   node scripts/shot-data.mjs <folder>
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { chromium } from "playwright-core";

const folder = process.argv[2];
mkdirSync(folder, { recursive: true });
const dist = new URL("../dist/", import.meta.url);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer(async (request, response) => {
  const file = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
  try {
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(new URL(file, dist)));
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ channel: "chrome" });
// a matrix larger than one page of the grid
const matrix = Array.from({ length: 120 }, (_, r) => Array.from({ length: 30 }, (_, c) => ((r * 31 + c * 7) % 97) / 4).join(",")).join("\n");
try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name) => {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${folder}/${theme}-${name}.png` });
    };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const side = (label) => page.locator(".sidebar").getByRole("button", { name: new RegExp(`^${label}`) });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await button("Calibration line fit").click();
    await page.locator(".runbar").waitFor();
    await side("Data").click();
    await page.locator("#grid-0-2-1").click();
    await page.locator("#grid-0").scrollIntoViewIfNeeded();
    await shot("1-grid-selected");
    await page.keyboard.type("high");
    await page.keyboard.press("Enter");
    await shot("2-grid-not-a-number");
    await page.keyboard.press("Escape");
    await page.locator("#csv-matrix").setInputFiles({ name: "costs.csv", mimeType: "text/csv", buffer: Buffer.from(matrix) });
    await page.locator("#grid-1").click();
    await page.keyboard.press("PageDown");
    await page.locator("#grid-1").scrollIntoViewIfNeeded();
    await shot("3-grid-paged-matrix");
    await side("Test a candidate").click();
    await page.getByLabel(/^offset/).fill("1.5");
    await page.getByRole("button", { name: "Draw gain at random" }).click();
    await page.waitForTimeout(400);
    await button("Test this candidate").click();
    await page.locator(".tested").waitFor();
    await page.getByRole("heading", { name: "Test a candidate", exact: true }).scrollIntoViewIfNeeded();
    await shot("4-candidate-one-drawn");
    console.log(theme, errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors");
    await context.close();
  }
} catch (error) {
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  process.exit();
}
