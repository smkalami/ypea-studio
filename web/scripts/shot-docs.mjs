// Takes every picture of the app that the documentation shows, from a running server of the app (the dev server,
// or a server of the built app in dist/), in the light theme, into public/docs-img/:
//   node scripts/shot-docs.mjs [address]
// It also checks the numbers that the documentation quotes, so a change of the app or of an example that makes
// the text wrong stops this script. With DUMP=<file>, it also writes the text of each pictured page to that file.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const address = process.argv[2] ?? "http://localhost:5173/";
const folder = fileURLToPath(new URL("../public/docs-img/", import.meta.url));
mkdirSync(folder, { recursive: true });
const dump = process.env.DUMP;
if (dump) writeFileSync(dump, "");

// A tall window, so that a part of the page is pictured whole and nothing that sticks to the top lies over it.
const TALL = { width: 1200, height: 4200 }, WINDOW = { width: 1360, height: 800 };
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
try {
  const context = await browser.newContext({ viewport: TALL, colorScheme: "light" });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const settle = async () => {
    // no focus halo in a picture: the focus that a new page puts on its heading is taken away
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.waitForTimeout(700);
  };
  const file = (name) => `${folder}${name}.png`;
  const note = async (name, locator) => dump && appendFileSync(dump, `\n\n===== ${name}\n${await locator.innerText()}`);
  /** From the top of one element to the bottom of another, as wide as the wider of the two, with a little room around. */
  const between = async (name, first, last, room = 12) => {
    await settle();
    const a = await first.boundingBox(), b = await last.boundingBox();
    const left = Math.max(Math.min(a.x, b.x) - room, 0), right = Math.max(a.x + a.width, b.x + b.width) + room;
    await page.screenshot({ path: file(name), clip: { x: left, y: Math.max(a.y - room, 0), width: right - left, height: b.y + b.height - a.y + 2 * room } });
    await note(name, first);
  };
  /** One element of the page. */
  const crop = (name, locator, room) => between(name, locator, locator, room);
  /** The window as a visitor sees it. */
  const whole = async (name) => {
    await page.setViewportSize(WINDOW);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    await page.screenshot({ path: file(name) });
    await page.setViewportSize(TALL);
  };
  const side = (name) => page.locator(".workspace > .sidebar").getByRole("treeitem", { name }).first();
  const button = (name) => page.getByRole("button", { name });
  const panel = page.locator(".panel");
  const dialog = page.locator("dialog[open]");
  const heading = (name) => panel.getByRole("heading", { name, exact: true });
  const example = async (id) => {
    await page.goto(new URL(`#/example/${id}`, address).href);
    await page.locator(".runbar").waitFor();
  };
  const run = async () => {
    await button(/^Run$/).click();
    await page.locator(".runbar").getByText("Run finished.").waitFor({ timeout: 300000 });
  };
  const result = page.locator(".result").first();
  const text = async (locator) => (await locator.innerText()).replace(/\s+/g, " ");

  // the start page
  await page.goto(address);
  await button("0/1 knapsack").waitFor();
  await whole("start");
  // the New Problem dialog of the traveling salesman, and the gallery of benchmark functions
  await page.locator(".problem-types").getByRole("button", { name: /^Traveling Salesman/ }).click();
  await crop("new-problem", dialog, 0); // a dialog without the page behind it
  await page.keyboard.press("Escape");
  await between("benchmarks", page.locator("#benchmarks-heading"), button("Show All 26 Functions"));

  // 0/1 knapsack: the project of the chapter "A first project"
  await example("knapsack");
  await whole("workspace");
  await between("sidebar", page.locator(".workspace > .sidebar .nav-group").first(), side(/^Export and Share/), 8);
  await page.setViewportSize(WINDOW);
  await page.getByRole("menubar").getByRole("menuitem", { name: "Project", exact: true }).click();
  await between("menu-bar", page.locator("header").first(), page.getByRole("menu").first(), 0);
  await page.keyboard.press("Escape");
  await page.setViewportSize(TALL);
  // Help, Keyboard Shortcuts, in the tall window so that the dialog shows whole: the keys that the workspace chapter lists
  await page.getByRole("menubar").getByRole("menuitem", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: "Keyboard Shortcuts" }).click();
  for (const keys of ["Ctrl+O", "Ctrl+S", "Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z", "Ctrl+Enter"]) assert.ok((await text(dialog)).includes(keys.replace(/\+/g, " + ")) || (await text(dialog)).includes(keys), keys);
  await crop("shortcuts", dialog, 0);
  await page.keyboard.press("Escape");
  await side(/^items/).click();
  await heading("items").or(panel.locator("h3").first()).first().waitFor();
  await between("data", panel.locator("h3").first(), panel.locator("table").first());
  await side(/^Total weight/).click();
  await between("constraints", panel.locator("h3").first(), panel.getByText(/^Clear the box to turn the constraint off/));
  await side(/^Objective/).click();
  await crop("objective", panel.locator("section").first());
  await side(/^Variables/).click();
  await button("Add Variable").click();
  await crop("add-variable", dialog, 0);
  await page.keyboard.press("Escape");

  await side(/^Test a Candidate/).click();
  // the form starts with the baseline, so the boxes are cleared first
  for (let n = 0; n < 20; n++) await page.getByRole("checkbox", { name: String(n), exact: true }).uncheck();
  const test = async (positions) => {
    for (const n of positions) await page.getByRole("checkbox", { name: String(n), exact: true }).check();
    await button("Test This Candidate").click();
    await settle();
    return text(page.locator(".tested"));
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

  await side(/^GA 1/).click();
  await whole("solver-page");
  // the same project in a second tab: read only, with Edit Here (one editing tab)
  const other = await context.newPage();
  other.on("pageerror", (error) => errors.push(error.message));
  await other.goto(page.url());
  const readOnly = other.locator(".read-only");
  await readOnly.getByRole("button", { name: "Edit Here" }).waitFor();
  assert.match(await text(readOnly), /This project is open for editing in another tab\./);
  await other.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await other.waitForTimeout(700);
  {
    const a = await other.locator(".runbar").boundingBox(), b = await readOnly.boundingBox();
    const left = Math.min(a.x, b.x) - 12, right = Math.max(a.x + a.width, b.x + b.width) + 12;
    await other.screenshot({ path: file("read-only"), clip: { x: left, y: a.y - 12, width: right - left, height: b.y + b.height - a.y + 24 } });
  }
  await other.close();
  await between("solver", panel.locator("h3").first(), panel.getByRole("heading", { name: /^Settings of/ }).locator("xpath=following::table[1]"));
  await button("Browse Algorithms").click();
  await between("choose-solver", dialog, dialog.getByRole("button", { name: /^Particle Swarm Optimization/ }), 0);
  await page.keyboard.press("Escape");
  await run();
  assert.match(await text(page.locator(".runbar")), /GA 1: Genetic Algorithm, 20,000 evaluations, seed 1/);
  if (dump) appendFileSync(dump, `

===== address after the run: ${page.url()}`);
  await side(/^GA 1/).click();
  await crop("runbar", page.locator(".runbar"));
  assert.equal(await page.locator(".runbar").getByRole("button", { name: "Run", exact: true }).count(), 1, "the run bar of a solver's page has Run");
  // the run's own page holds the full result
  await side(/^Run 1/).click();
  await result.waitFor();
  const first = await text(result);
  for (const quoted of ["617 $", "Greedy by value per kg", "605 $", "12 $", "Dynamic programming", "None: the two values agree"]) assert.ok(first.includes(quoted), quoted);
  await between("result", result.locator("h3, h4").first(), result.locator(".figures").first());
  await crop("history", result.locator(".figures figure").last());
  await crop("result-note", result.locator(".inset.row").first());

  // a second solver for the same problem, the runs, and an experiment of both
  await side(/^Add Solver/).click();
  await button("Browse Algorithms").click();
  await dialog.getByRole("button", { name: /Simulated Annealing/ }).first().click();
  await run();
  assert.match(await text(page.locator(".runbar")), /Objective 605 \$/);
  await side(/^Runs/).click();
  await crop("runs", panel);
  await side(/^Experiments/).click();
  await between("compare-setup", panel.locator("h3").first(), panel.getByText(/^The runs go on in the background/));
  await button("Run Experiment").click();
  const comparison = page.locator(".comparison");
  await comparison.locator("table tbody tr").first().waitFor({ timeout: 600000 });
  await settle();
  const summary = await text(comparison);
  await note("experiment", comparison);
  for (const quoted of ["10 of 10", "610.5", "589 to 617", "585", "538.75 to 591.5", "605", "589 to 617 6.5", "538.75 to 591.5 32"]) assert.ok(summary.includes(quoted), quoted);
  // a wide window, so that the table of statistics shows its last columns too
  await page.setViewportSize({ width: 1800, height: TALL.height });
  await between("compare", comparison.getByRole("heading", { name: "Descriptive Statistics" }), comparison.locator("figure").first());
  await page.setViewportSize(TALL);
  const tests = comparison.locator("details").filter({ has: page.locator("summary", { hasText: "Statistical Tests" }) });
  await tests.locator("summary").click();
  assert.match(await text(tests), /SA 1 10 17\.5 0\.0147/);
  await crop("statistical-tests", tests);
  await tests.locator("summary").click();
  const ran = comparison.locator("details").filter({ has: page.locator("summary", { hasText: "What ran" }) });
  await ran.locator("summary").click();
  await crop("compare-seeds", ran);
  await side(/^Export and Share/).click();
  await crop("export", panel);
  // a deleted run waits under Recently Deleted until the project is left, and Restore puts it back
  await side(/^Run 2/).click();
  await button("Delete this run").click();
  await page.locator(".runbar").getByRole("button", { name: "Undo" }).waitFor();
  await side(/^Runs/).click();
  const deleted = panel.locator("details.recently-deleted");
  await deleted.locator("summary").click();
  assert.match(await text(deleted), /Recently Deleted \(1\).*Run 2 · SA 1 Restore/);
  await crop("recently-deleted", deleted);
  await deleted.getByRole("button", { name: /^Restore/ }).click();
  await side(/^Run 2/).waitFor();

  // the objective as Python code: the switch writes a function of the project
  await side(/^Objective/).click();
  await panel.getByText("Python code").first().click();
  await crop("objective-code", panel.locator("section").first());

  // Traveling salesman: the data, the drawing, a result beside its baseline, Try It and the snippets
  await example("tsp");
  await side(/^distance/).click();
  await between("data-matrix", panel.locator("h3").first(), panel.locator("table").first());
  await side(/^Solution Visualization/).click();
  await crop("drawing", panel);
  await side(/^SA 1/).click();
  await run();
  await side(/^Run 1/).click();
  await result.waitFor();
  for (const quoted of ["488.45 km", "630.84 km", "22.6% lower"]) assert.ok((await text(result)).includes(quoted), quoted);
  await between("result-tsp", result.locator("h3, h4").first(), result.locator(".figures").first());
  await crop("route", result.locator(".figures figure").first());
  await side(/^Functions/).click();
  const tryIt = panel.locator("section", { has: page.locator("#try-heading") });
  await tryIt.locator(".cm-content").click();
  await page.keyboard.type("distance[route, ops.roll(route, -1)]");
  await tryIt.getByRole("button", { name: "Evaluate" }).click();
  await tryIt.locator("figure").first().waitFor();
  await crop("try-it", tryIt);
  await side(/^Objective/).click();
  await button("Insert Snippet").first().click();
  await between("snippets", dialog, dialog.getByText(/^Use it as path_length/), 0);
  await page.keyboard.press("Escape");
  // a new Sequence: its stages, before any change
  await side(/^Add Solver/).click();
  await button("Browse Algorithms").click();
  await dialog.getByRole("button", { name: /^Sequence/ }).click();
  const stages = panel.getByRole("heading", { name: "Stages", exact: true });
  await stages.waitFor();
  assert.match(await text(panel), /Stage 0 (\(open below\) )?Genetic Algorithm 0\.8 none/);
  assert.match(await text(panel), /Stage 1 Hill Climbing 0\.2 none/);
  await between("sequence", stages, panel.getByRole("heading", { name: /^Stage 0:/ }));

  // Job shop scheduling from the problem library: the Gantt chart of its baseline
  await page.goto(address);
  await page.locator(".problem-types").getByRole("button", { name: /^Job Shop Scheduling/ }).click();
  await dialog.getByRole("button", { name: "Create Project" }).click();
  await page.locator(".runbar").waitFor();
  await side(/^Test a Candidate/).click();
  await button("Test This Candidate").click();
  const gantt = page.locator(".tested figure").first();
  await gantt.waitFor();
  assert.match(await text(gantt), /Schedule of 6 jobs on 6 machines, ending after 672 min\./);
  await crop("gantt", gantt);

  // A tensor of 3 workers by 4 tasks by 2 shifts, its table at worker 1
  const cost = Array.from({ length: 24 }, (_, k) => Number((((k * 7) % 11) * 1.35 + (k % 3) * 0.2 + 1).toFixed(2)));
  const shifts = {
    format: "ypea-studio-project", version: 1, name: "Workers, tasks and shifts",
    description: "Each of 3 workers takes one task in one shift. The cost of every choice is a tensor of workers by tasks by shifts.",
    data: [{ name: "cost", kind: "tensor", unit: "$", shape: [3, 4, 2], values: cost }],
    variables: [{ name: "task", type: "integer", shape: [3], lb: 0, ub: 3 }, { name: "shift", type: "integer", shape: [3], lb: 0, ub: 1 }],
    objective: { sense: "min", unit: "$", source: "sum(cost[w, task[w], shift[w]] for w in range(len(cost)))" },
    constraints: [],
    run: { method: "ga", settings: {}, budget: 2000, seed: 1, name: "GA 1" },
  };
  await page.goto(address);
  await page.locator("#project-file").setInputFiles({ name: "shifts.ypea.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(shifts)) });
  await page.getByRole("heading", { name: shifts.name, exact: true }).waitFor();
  await side(/^cost/).click();
  await page.getByLabel("Position on axis 0").fill("1");
  await page.getByText("The grid shows cost[1]").waitFor();
  await between("data-tensor", panel.locator("h3").first(), panel.locator("table").last());

  // Vehicle routing: functions, and several routes
  await example("vrp");
  await side(/^Functions/).click();
  await crop("functions", panel.locator(".code-editor").first());
  await side(/^SA 1/).click();
  await run();
  await side(/^Run 1/).click();
  await result.waitFor();
  await crop("routes", result.locator(".figures figure").first());

  // Calibration line fit: a fitted line, with a baseline and a reference solution
  await example("linefit");
  await side(/^Variables/).click();
  await crop("variables-linefit", panel);
  await side(/^NM 1|^Nelder/).click();
  await run();
  await side(/^Run 1/).click();
  await result.waitFor();
  assert.ok((await text(result)).includes("9.96729"));
  await between("result-linefit", result.locator("h3, h4").first(), result.locator(".figures").first());

  // Economic dispatch: an "equal to" constraint with a tolerance
  await example("dispatch");
  await side(/^Power balance/).click();
  await between("tolerance", panel.locator("h3").first(), panel.getByText(/^Clear the box to turn the constraint off/));

  // PID tuning: the details of a solution
  await example("pid");
  await page.locator(".workspace > .sidebar").getByRole("treeitem").filter({ hasText: /^L-?SHADE 1/ }).first().click();
  await run();
  await side(/^Run 1/).click();
  const details = page.getByRole("heading", { name: "Details", exact: true });
  await details.waitFor();
  await between("details", details, result.getByText(/^Step response against time \(s\): /).last());

  // ZDT1 with NSGA-II: a front and its indicators
  await page.goto(address);
  await page.getByRole("button", { name: /^ZDT1/ }).first().click();
  await page.locator(".runbar").waitFor();
  await page.locator(".workspace > .sidebar").getByRole("treeitem").filter({ hasText: /^NSGA-II 1/ }).first().click();
  await run();
  await side(/^Run 1/).click();
  await page.getByRole("heading", { name: "Quality Indicators" }).waitFor();
  await between("front", result.getByRole("heading", { name: "Front", exact: true }), result.getByText(/^One value per objective/));

  await context.close();
  if (errors.length) throw new Error(`page errors: ${errors.join(" | ")}`);
  console.log(`pictures written to ${folder}`);
} finally {
  await browser.close();
}
