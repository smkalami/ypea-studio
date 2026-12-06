// Takes every picture of the app that the documentation shows, from a running dev server, in the
// light theme, into public/docs-img/:
//   node scripts/shot-docs.mjs [address]
// It also checks the numbers that the documentation quotes, so a change of the app or of an
// example that makes the text wrong stops this script.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const address = process.argv[2] ?? "http://localhost:5173/";
const folder = fileURLToPath(new URL("../public/docs-img/", import.meta.url));
mkdirSync(folder, { recursive: true });

// A tall window, so that a part of the page is pictured whole and nothing that sticks to the top lies over it.
const TALL = { width: 1200, height: 4200 }, WINDOW = { width: 1360, height: 800 };
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
try {
  const context = await browser.newContext({ viewport: TALL, colorScheme: "light" });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const settle = () => page.waitForTimeout(700);
  const file = (name) => `${folder}${name}.png`;
  /** From the top of one element to the bottom of another, as wide as the first, with a little room around. */
  const between = async (name, first, last, room = 12) => {
    await settle();
    const a = await first.boundingBox(), b = await last.boundingBox();
    await page.screenshot({ path: file(name), clip: { x: Math.max(a.x - room, 0), y: a.y - room, width: a.width + 2 * room, height: b.y + b.height - a.y + 2 * room } });
  };
  /** One element of the page. */
  const crop = (name, locator) => between(name, locator, locator);
  /** The window as a visitor sees it. */
  const whole = async (name) => {
    await page.setViewportSize(WINDOW);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    await page.screenshot({ path: file(name) });
    await page.setViewportSize(TALL);
  };
  const side = (name) => page.locator(".workspace > .sidebar").getByRole("button", { name });
  const button = (name) => page.getByRole("button", { name });
  const panel = page.locator(".panel");
  const example = async (id) => {
    await page.goto(new URL(`#/example/${id}`, address).href);
    await page.locator(".runbar").waitFor();
  };
  const run = async () => {
    await button(/^Run$/).click();
    await page.locator(".runbar").getByText("Run finished.").waitFor({ timeout: 300000 });
  };
  const result = page.locator(".result");
  const pictureOfResult = (name) => between(name, result.locator("h3"), result.locator(".figures, .table-box").last());

  // the start page
  await page.goto(address);
  await button("0/1 knapsack").waitFor();
  await whole("start");

  // 0/1 knapsack: the project of the chapter "A first project"
  await example("knapsack");
  await whole("solver-page");
  await side(/^Variables/).click();
  await whole("workspace");
  await between("sidebar", page.locator(".workspace > .sidebar .nav-group").first(), side(/^Export and share/), 8);
  await crop("data", page.locator("#part-data"));
  await crop("objective", page.locator("#part-objective"));
  await crop("constraints", page.locator("#part-constraints"));
  await button("Add a variable").click();
  await crop("add-variable", page.locator("dialog[open]"));
  await page.keyboard.press("Escape");

  await side(/^Test a candidate/).click();
  const test = async (positions) => {
    for (const n of positions) await page.getByRole("checkbox", { name: String(n), exact: true }).check();
    await button("Test this candidate").click();
    await settle();
    return (await page.locator(".tested").innerText()).replace(/\s+/g, " ");
  };
  let said = await test([0, 2, 4]);
  assert.match(said, /231 \$/);
  assert.match(said, /18 kg/);
  said = await test([1, 8, 11, 17]);
  assert.match(said, /558 \$/);
  assert.match(said, /72 kg/);
  assert.match(said, /Over by 22 kg \(44% of the limit\)/);
  await between("candidate", panel.locator("h3").first(), page.locator(".tested"));
  await crop("comparison-values", page.locator(".pair"));

  await side(/^Quick run/).click();
  await between("solver", panel.locator(".section-head"), panel.getByRole("button", { name: "Reset to the defaults of the solver" }));
  await button("Browse the solvers").click();
  await crop("choose-solver", page.locator("dialog[open]"));
  await page.keyboard.press("Escape");
  await run();
  assert.match(await result.innerText(), /617 \$/);
  assert.match((await page.locator(".runbar").innerText()).replace(/\s+/g, " "), /Quick run: Genetic Algorithm, 20,000 evaluations, seed 1/);
  await crop("runbar", page.locator(".runbar"));
  await pictureOfResult("result");
  await crop("history", result.locator(".figures figure").last());
  await crop("result-note", result.locator(".inset.row"));

  // a second solver for the same problem, then all results and the comparison
  await side(/^Add a solver/).click();
  await button("Browse the solvers").click();
  await page.locator("dialog[open]").getByRole("button", { name: /^Simulated Annealing/ }).click();
  await page.getByLabel("Name of the experiment").fill("Annealing");
  await run();
  await side(/^All results/).click();
  // the chapters quote these numbers, so a change of them must stop the script
  assert.match(await panel.innerText(), /605 \$/);
  await crop("all-results", panel);
  await side(/^Compare over many runs/).click();
  for (const box of await panel.locator(".check-list").first().getByRole("checkbox").all()) await box.check();
  await between("compare-setup", panel.locator("h3").first(), button("Run the comparison"));
  await button("Run the comparison").click();
  await page.getByText("Comparison finished.").waitFor({ timeout: 600000 });
  const comparison = page.locator(".comparison");
  for (const quoted of ["610.5 $", "589 to 617 $", "585 $", "538.75 to 591.5 $", "605 $"]) assert.ok((await comparison.innerText()).includes(quoted), quoted);
  await between("compare", comparison.locator("h3"), comparison.locator(".figures"));
  await comparison.locator("details summary").click();
  await crop("compare-seeds", comparison.locator("details"));
  await side(/^Export and share/).click();
  await between("export-project", panel.locator("h3").first(), button("Project with Results"));
  await between("export-files", panel.getByRole("heading", { name: "Report" }), panel.locator("section > :last-child, :scope > :last-child").last());

  // the objective as Python code: the switch writes a function of the project
  await side(/^Objective/).click();
  await page.locator("#part-objective").getByText("Python code").click();
  await crop("objective-code", page.locator("#part-objective"));

  // Traveling salesman: the drawing, and a result beside its baseline
  await example("tsp");
  await side(/^Data/).click();
  await crop("data-matrix", page.locator("#part-data"));
  await side(/^Solution visualization/).click();
  await crop("drawing", page.locator("#part-view"));
  await run();
  for (const quoted of ["488.45 km", "630.84 km", "22.6% lower"]) assert.ok((await result.innerText()).includes(quoted), quoted);
  await pictureOfResult("result-tsp");
  await crop("route", result.locator(".figures figure").first());

  // Vehicle routing: functions, the guide to the language, and several routes
  await example("vrp");
  await side(/^Functions/).click();
  await crop("functions", page.locator("#part-functions"));
  await page.locator("#part-functions").getByRole("button", { name: "What can I write?" }).click();
  await page.locator("dialog[open] summary", { hasText: "Loops" }).click();
  await crop("language", page.locator("dialog[open]"));
  await page.keyboard.press("Escape");
  await run();
  await crop("routes", result.locator(".figures figure").first());

  // Calibration line fit: a fitted line, with a baseline and a reference solution
  await example("linefit");
  await side(/^Variables/).click();
  await crop("variables-linefit", page.locator("#part-variables"));
  await run();
  assert.ok((await result.innerText()).includes("9.96729"));
  await pictureOfResult("result-linefit");

  // Economic dispatch: an "equal to" constraint with a tolerance
  await example("dispatch");
  await side(/^Constraints/).click();
  await between("tolerance", page.locator("#part-constraints h3"), page.locator("#part-constraints").getByText(/The two sides may differ/).first());

  await context.close();
  if (errors.length) throw new Error(`page errors: ${errors.join(" | ")}`);
  console.log(`pictures written to ${folder}`);
} finally {
  await browser.close();
}
