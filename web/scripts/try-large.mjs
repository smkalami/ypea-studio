// A one-off look at a large example in a real browser: node scripts/try-large.mjs "<name>" <folder for pictures>
// It times each step and goes on after a step that fails, so that one report shows all of them.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { chromium } from "playwright-core";

const name = process.argv[2] ?? "Antenna array", shots = process.argv[3];
const dist = new URL("../dist/", import.meta.url);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(async (request, response) => {
  const file = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
  try {
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(new URL(file, dist)));
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
// SITE names a published address to look at in place of the local build
const url = process.env.SITE ?? `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const problems = [];
page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
const button = (label) => page.getByRole("button", { name: label, exact: true });
const side = (label) => page.locator(".sidebar").getByRole("button", { name: new RegExp(`^${label}`) });
const saved = () => page.locator(".saving").filter({ hasText: "Saved in this browser" }).waitFor({ timeout: 60_000 });
const step = async (label, action) => {
  const start = Date.now();
  try {
    const note = await action();
    console.log(`${label}: ${Date.now() - start} ms${note ? `, ${note}` : ""}`);
  } catch (error) {
    console.log(`${label}: FAILED after ${Date.now() - start} ms: ${String(error.message).split("\n")[0]}`);
  }
};
const size = async (download) => `${((await stat(await download.path())).size / 1e6).toFixed(2)} MB (${download.suggestedFilename()})`;
const save = async (label) => size((await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button(label).click()]))[0]);

await page.goto(url);
// the loading line, seen with a slow fetch at a narrow width
await page.setViewportSize({ width: 390, height: 844 });
await page.route(/\/assets\/[a-z0-9_]+-[^/]*\.js$/i, async (route) => {
  if (route.request().resourceType() === "script" && !/index-|worker-|helper-/.test(route.request().url())) await new Promise((resolve) => setTimeout(resolve, 2500));
  await route.continue();
});
await step("open the example (fetch slowed by 2.5 s)", async () => {
  await button(name).click();
  await page.waitForTimeout(800);
  const line = await page.getByText(`Loading "${name}".`).count();
  if (shots) await page.screenshot({ path: `${shots}/loading-390.png`, fullPage: true });
  await page.getByRole("heading", { name, exact: true }).waitFor({ timeout: 60_000 });
  return `loading line shown: ${line > 0}`;
});
await page.unroute(/\/assets\/[a-z0-9_]+-[^/]*\.js$/i);
await page.setViewportSize({ width: 1440, height: 900 });
await step("first save", saved);
await step("open the Data part", async () => {
  await side("Data").click();
  await page.waitForTimeout(500);
  return `${await page.locator("*").count()} elements on the page`;
});
await step("edit the objective by one character", async () => {
  await side("Objective").click();
  const box = page.locator(".cm-content, textarea").first();
  await box.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" ");
  await saved();
});
await step("undo", async () => {
  await page.locator("h1, h2").first().click();
  await page.keyboard.press("Control+z");
  await saved();
});
await step("run", async () => {
  await button("Run").click();
  await page.locator(".result").filter({ hasText: /solution found|No feasible/ }).waitFor({ timeout: 300_000 });
  await saved();
  return (await page.locator(".result").innerText()).split("\n")[0];
});
await step("candidate test part", async () => {
  await side("Test a candidate").click();
  await page.waitForTimeout(500);
});
await step("open the Share part", async () => {
  await side("Export and share").click();
  await page.waitForTimeout(300);
});
for (const label of ["Download the report", "Download the Python script", "Download the project with results", "Download the project"]) {
  await step(label, () => save(label));
}
await step("storage used by this address", async () => `${((await page.evaluate(() => navigator.storage.estimate())).usage / 1e6).toFixed(2)} MB`);
await step("reload and find the project again", async () => {
  await page.reload();
  await page.getByRole("heading", { name: "Your projects", exact: true }).waitFor({ timeout: 60_000 });
});
console.log(problems.length ? problems.join("\n") : "no page errors");
await browser.close();
server.close();
