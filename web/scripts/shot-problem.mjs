// Takes pictures of the page of the problem, the choice of a type, an objective as code and the
// choice of a solver, at desktop width in the light theme. Run after a build:
//   node scripts/shot-problem.mjs <folder>
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { chromium } from "playwright-core";

const folder = process.argv[2];
mkdirSync(folder, { recursive: true });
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
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let number = 0;
  const shot = async (name, fullPage = false) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${folder}/${String(++number).padStart(2, "0")}-${name}.png`, fullPage });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await button("0/1 knapsack").click();
  await page.locator(".runbar").waitFor();
  await page.locator(".sidebar").getByRole("button", { name: /^Project/ }).click();
  await shot("problem-page-top");
  await shot("problem-page-whole", true);
  await page.locator(".sidebar").getByRole("button", { name: /^Variables/ }).click();
  await button("Add a variable").click();
  await shot("what-are-you-deciding");
  await page.getByRole("dialog").getByRole("button", { name: "Real" }).click();
  await page.locator(".sidebar").getByRole("button", { name: /^Variables/ }).click();
  await shot("variables-as-rows");
  await page.locator(".sidebar").getByRole("button", { name: /^Objective/ }).click();
  await shot("objective-as-an-expression");
  await page.locator("#part-objective .segmented label", { hasText: "Python code" }).click();
  await shot("objective-as-python-code");
  await page.locator(".sidebar").getByRole("button", { name: /^Constraints/ }).click();
  await shot("constraints");
  await page.locator(".sidebar").getByRole("button", { name: /^Quick run/ }).click();
  await button("Browse the solvers").click();
  await shot("choose-a-solver");
  await page.getByRole("dialog").getByRole("button", { name: "Particle Swarm Optimization" }).click();
  await button("Run").click();
  await page.locator(".result").waitFor({ timeout: 120000 });
  await page.locator(".sidebar").getByRole("button", { name: /^Add a solver/ }).click();
  await page.locator(".sidebar").getByRole("button", { name: /^All results/ }).click();
  await shot("all-results");
  // every icon of the app on one sheet, at the size of a heading and at twice that size
  const names = await page.evaluate(() => [...document.querySelectorAll(".sidebar .icon")].length);
  await page.locator(".sidebar").getByRole("button", { name: /^Variables/ }).click();
  for (const part of ["Data", "Functions", "Constraints"]) await page.getByRole("button", { name: `${part}: hide` }).click();
  await page.locator(".sidebar").getByRole("button", { name: /^Project/ }).click();
  await shot("parts-closed");
  console.log(`${number} pictures in ${folder}`, errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors");
} catch (error) {
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  process.exit();
}
