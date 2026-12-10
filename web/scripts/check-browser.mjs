// Checks the built app in the installed Chrome: once served at the root of a site, and once
// under a subpath, as a preview build on GitHub Pages is. Run with `npm run check:browser`,
// which builds first. No browser is downloaded. BROWSER=firefox or BROWSER=webkit runs the same
// check in Playwright's build of that browser (`npx playwright-core install firefox webkit`).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

// BROWSER=edge, firefox or webkit uses that browser instead.
const BROWSER_NAME = { edge: "Edge", firefox: "Firefox", webkit: "WebKit" }[process.env.BROWSER] ?? "Chrome";
// Tab skips links in WebKit, as in Safari unless "Press Tab to highlight each item" is set, and Playwright's WebKit
// offers no such setting (Alt+Tab does not reach them either). There a link's stop is focused by script and its halo checked.
// An error of the page's console. Playwright's Firefox logs errors of its own driver (chrome://juggler/...), such as an
// aborted load of a worker in a tab that closes, which are not the app's.
const appError = (message) => message.type() === "error" && !message.text().includes("chrome://juggler/");
const TAB_SKIPS_LINKS = process.env.BROWSER === "webkit";
const open = () => (process.env.BROWSER === "firefox" ? firefox.launch() : process.env.BROWSER === "webkit" ? webkit.launch() : chromium.launch({ channel: process.env.BROWSER === "edge" ? "msedge" : "chrome" }));
import { summarize } from "../../engine/compare.ts";
import { METHODS } from "../../engine/methods/index.ts";
import { parseProject } from "../../engine/project.ts";
import { defaultSizes, GENERATORS } from "../../engine/generators.ts";
import { deriveSeed } from "../../engine/rng.ts";
import { APP_VERSION, runProject, testCandidate, YPEA_TESTED } from "../../engine/run.ts";
import { parseResultFile } from "../../export/data.ts";
import { breach, ruleWords } from "../../export/report.ts";
import { METHOD_WORDS, P_VALUE_WORDS, testsOf } from "../../export/stats.ts";
import { OPS } from "../../engine/lang/check.ts";
import { definitionOf, experimentsOf, projectFor } from "../src/draft.ts";
import { SOLVER_SHORT } from "../src/names.ts";
import { EXAMPLE_FUNCTION } from "../src/presets.ts";
import { suggest } from "../src/suggest.ts";

const dist = new URL("../dist/", import.meta.url);
const example = async (name) => JSON.parse(await readFile(new URL(`../../examples/${name}.json`, import.meta.url), "utf8"));
const csv = (name) => fileURLToPath(new URL(`../../examples/data/${name}.csv`, import.meta.url));
const benchmark = await example("benchmark");
const linefit = await example("linefit");
const tsp = await example("tsp");
const vrp = await example("vrp");
const knapsack = await example("knapsack");
const applications = await Promise.all(["dispatch", "cities51", "coloring", "pid", "inventory", "antenna", "vrptw"].map(example));
// The bundled benchmark finishes in a few milliseconds, so the cancel check needs a run that lasts.
// The engine reports progress only when the best improves. With 100 values the best keeps
// improving for millions of evaluations (with 10 it stops after 36,000, with 1000 it starts late).
const long = {
  ...benchmark,
  name: "Long benchmark",
  variables: [{ name: "x", type: "real", shape: [100], lb: -10, ub: 10 }],
  run: { ...benchmark.run, budget: 2_000_000_000 },
};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
/** A number as the app shows it: at most six significant digits. */
const shown = (value) => String(Number(value.toPrecision(6)));

/** Serves dist/ under `prefix` only. Every other path is 404, so an absolute asset path fails. */
async function serve(prefix) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    // a folder is served by its index.html, as GitHub Pages and the server do
    const file = `${path.slice(prefix.length)}${path.endsWith("/") ? "index.html" : ""}`;
    try {
      if (!path.startsWith(prefix) || file.includes("..")) throw new Error("outside the site");
      const body = await readFile(new URL(file, dist));
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // The server stays up until the process exits. A closed one could hand its port to the next case,
  // and a kept connection to the old server then fails.
  return { url: `http://127.0.0.1:${server.address().port}${prefix}` };
}

async function check(browser, prefix) {
  const say = (text) => console.log(`  ${text}`);
  console.log(`\nServed at ${prefix}`);
  const site = await serve(prefix);
  // a fresh context has its own empty storage
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  // runs and checks use two worker files, so that the runs can be counted
  let runWorkers = 0, helpWorkers = 0;
  page.on("worker", (worker) => (/\/worker-[^/]*\.js$/.test(worker.url()) ? runWorkers++ : /\/helper-[^/]*\.js$/.test(worker.url()) ? helpWorkers++ : problems.push(`unknown worker: ${worker.url()}`)));
  // WebKit reports a ResizeObserver that settles in a later frame as an error. It is a notice of the browser, not a fault of the page.
  page.on("pageerror", (error) => /^ResizeObserver loop/.test(error.message) || problems.push(`page error: ${error.message}`));
  page.on("console", (message) => appError(message) && problems.push(`console error: ${message.text()}`));
  // a browser cancels the favicon of a page that it leaves at once (Firefox: NS_BINDING_ABORTED), which is not a fault of the page
  page.on("requestfailed", (request) => (/\/favicon\.svg$/.test(request.url()) && /ABORTED/.test(request.failure()?.errorText ?? "")) || problems.push(`request failed (${request.failure()?.errorText}, on ${page.url()}): ${request.url()}`));
  page.on("response", (response) => response.status() >= 400 && problems.push(`status ${response.status()}: ${response.url()}`));
  page.on("request", (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(site.url)) problems.push(`request outside the site: ${request.url()}`);
  });

  // With SHOTS set to a folder, pictures of the main screens are saved there (root case only).
  const shot = async (name) => {
    if (process.env.SHOTS && prefix === "/") await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  /** Presses Run. Run is only on the page of a solver, so the setup that the run bar names is opened first when another page is shown. */
  const run = async () => {
    if (!(await button("Run").count())) await side((await page.locator(".runbar .setup strong").innerText()).trim()).click();
    await button("Run").click();
  };
  /** Opens the setup that the run bar names. A project opens on its Overview (S1.5). */
  const openSetup = async () => {
    await side((await page.locator(".runbar .setup strong").innerText()).trim()).click();
    await page.locator("#panel-heading", { hasText: /^Solver$/ }).waitFor();
  };
  /** A project of the list on the start page: its whole row is a link. */
  const opener = (name) => page.getByRole("link", { name: `Open ${name}`, exact: true });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  /** Where a field or a card is looked for: the page that is shown, the run bar, the bar of the project and an open dialog. Every node of the tree has a page of its own. */
  const here = page.locator(".panel, .runbar, .project-bar, dialog[open], .page");
  /** A field by its label. A required field has a star after its label, and an optional one says "(optional)". The switch between "Expression" and "Python code" is not a field. */
  const field = (label, within = here) => within.getByLabel(new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*| \\(optional\\))?\\s*$`)).and(page.locator(":not([type=radio])"));
  /** "Add a variable" asks what is decided, with a card for each type. */
  const addVariable = async (type = "real") => {
    await side("Variables").click();
    await button("Add Variable").click();
    await page.locator(`dialog[open] .card-link[aria-describedby$="-${type}"]`).click();
    await page.locator("dialog[open]").waitFor({ state: "detached" });
  };
  /** Opens item `n` of the list that the page shows (a variable, a table, a constraint, a run), by its row. */
  const openItem = async (n = 0) => {
    await here.locator("table.rows tbody th > .btn").nth(n).click();
    await here.locator("#panel-heading").waitFor();
  };
  /** Opens a fold of the part in work by its summary. The parts of the problem are one page, so a fold that was opened before is still open. */
  const unfold = async (summary) => {
    const fold = here.locator("details").filter({ has: page.locator("summary", { hasText: summary }) });
    if (!(await fold.evaluate((details) => details.open))) await fold.locator("summary").click();
  };
  /** The solver setups in the sidebar, with "Add a solver" as the last entry. */
  const solverList = page.locator(".sidebar .tree > li").nth(8).locator(":scope > ul").first();
  /** The text of a code field: of the editor when its script has loaded, and of the plain field before. */
  // read after the next frame, so that a text the app has just put in has reached the editor (it failed now and then in a busy Firefox and WebKit)
  const code = (box) => box.evaluate((element) => new Promise((done) => requestAnimationFrame(() => setTimeout(() => done("value" in element ? element.value : [...element.querySelectorAll(".cm-line")].map((line) => line.textContent).join("\n"))))));
  /** The text of a code field once it says `text`, or after 5 seconds what it says then: a preset writes the project, and the editor follows. */
  const codeBecomes = async (box, text) => {
    for (let n = 0; n < 50; n++) if ((await code(box)) === text) return text; else await page.waitForTimeout(100);
    return code(box);
  };
  /**
   * Replaces the text of a code field with the keys: everything selected, deleted, and the new text put in at once.
   * (Playwright's own fill selects the lines of the editor from outside and then leaves an empty last line.)
   */
  const write = async (box, text) => {
    await box.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    if (text) await page.keyboard.insertText(text);
  };
  /**
   * Pastes text into what has the focus with Ctrl+V, as a user does. (A paste event made by a script carries no data
   * in Firefox, and Firefox fires no paste on an element that cannot be edited, which the app has to handle.)
   * The text is copied with Ctrl+C from a field made for it, because navigator.clipboard.writeText does not reach
   * what Ctrl+V reads in Playwright's WebKit on Windows. This uses the clipboard of the computer.
   */
  const paste = async (text) => {
    await page.evaluate(() => (window.__paste = [document.activeElement]));
    // The copy is tried until a paste into a second field made for it gives the text back: in WebKit a copy is now and then
    // not on the clipboard yet (28 of 30 in a probe), and a paste into the app must not be repeated.
    for (let tries = 0; ; tries++) {
      await page.evaluate((text) => {
        const box = document.createElement("textarea");
        box.value = text;
        document.body.append(box);
        box.focus();
        box.select();
      }, text);
      await page.keyboard.press("Control+c");
      await page.evaluate(() => {
        document.body.lastElementChild.remove();
        const check = document.createElement("textarea");
        document.body.append(check);
        check.focus();
      });
      await page.keyboard.press("Control+v");
      const back = await page.evaluate(() => {
        const check = document.body.lastElementChild, value = check.value;
        check.remove();
        return value;
      });
      if (back.replace(/\r\n/g, "\n") === text) break;
      assert.ok(tries < 5, `the clipboard did not take the text to paste: "${back}"`);
    }
    assert.ok(await page.evaluate(() => {
      const [back] = window.__paste;
      back.focus();
      return back.isConnected && document.activeElement === back;
    }), "the paste goes to the element that had the focus");
    await page.keyboard.press("Control+v");
  };  /**
   * What the browser has stored for the project of this name: its definition with the setup of its first experiment,
   * and the definition that the stored result of that experiment ran. The two differ when something wrote to the
   * project after the run started.
   */
  const storedDefinitions = async (name) => {
    // Opened at the version the app made, so that a change of version cannot leave this waiting forever.
    const { project, result } = await page.evaluate((name) => new Promise((resolve, reject) => {
      const open = indexedDB.open("ypea-studio");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction(["projects", "runs"], "readonly"), all = {};
        for (const store of ["projects", "runs"]) tx.objectStore(store).getAll().onsuccess = (event) => (all[store] = event.target.result);
        tx.oncomplete = () => {
          const record = all.projects.find((p) => p.project.name === name);
          // the newest run of the first experiment: its keys sort in the order the runs ran
          const runs = all.runs.filter((r) => r.projectId === record.id && r.experiment === "");
          resolve({ project: record.project, result: runs.at(-1) });
        };
      };
    }), name);
    return [JSON.parse(definitionOf(projectFor(project, experimentsOf(project)[0]))), JSON.parse(definitionOf(result.project))];
  };
  /** Fails, with the difference, when the stored project of this name is no longer what its stored result ran. */
  const unwritten = async (name) => {
    const [stored, ran] = await storedDefinitions(name);
    assert.deepEqual(stored, ran, `the stored project "${name}" is not the definition its result ran`);
  };  // CPU=4 slows the page four times, to look for a fault that depends on timing
  if (process.env.CPU) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.CPU) });
  const status = page.getByRole("status");
  const result = page.locator(".result");
  /** The newest run of a setup in one line above the setup. Its button opens the run's own page, where the result is shown in full (actions J2.1). */
  const latest = page.locator(".latest-run");
  /** Shows a setup's newest result in full: through the summary line on the setup's page, or as it is on a run's page. */
  const openResult = async () => {
    // a project opens on its Overview (S1.5): the setup that the run bar names is opened first
    const overview = page.locator('.panel[data-page="overview"]');
    await result.or(latest).or(overview).first().waitFor();
    if (await overview.count()) await openSetup();
    await result.or(latest).first().waitFor();
    if (!(await result.count())) await latest.getByRole("button").click();
    await result.waitFor();
  };
  /** The note on a result, or on the summary of a setup's newest run, whose project or setup has changed since the run. */
  const EARLIER = "This result is from an earlier version of the problem or the settings.";
  const projectFile = page.locator("#project-file");
  /**
   * A node of the tree in the sidebar. Its name starts with the label, and may go on with a count and a problem mark.
   * "First setup" is the first solver setup, whose name follows its solver ("GA 1").
   */
  const RENAMED = { "Test a candidate": "Test a Candidate", "Solution visualization": "Solution Visualization", "Compare over many runs": "Experiments", "Export and share": "Export and Share", "Add a solver": "Add Solver", "All results": "Solvers", Project: "Overview" };
  const side = (label) => {
    if (label === "First setup") return page.locator(".sidebar .tree > li").nth(8).locator(":scope > ul .nav-item").first();
    const name = RENAMED[label] ?? label;
    return page.locator(".sidebar").getByRole("treeitem", { name: typeof name === "string" ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : name }).first();
  };  const saved = () => page.locator(".saving").filter({ hasText: "Saved in this browser" }).waitFor();
  // A choice is a button that opens a list. These three stand for picking a value, reading the choices and reading the value.
  const choose = async (box, value) => {
    await box.click();
    await page.getByRole("listbox").locator(`[data-value="${value}"]`).click();
    await page.getByRole("listbox").waitFor({ state: "detached" });
  };
  const choices = async (box) => {
    await box.click();
    const texts = await page.getByRole("option").allInnerTexts();
    await page.keyboard.press("Escape");
    await page.getByRole("listbox").waitFor({ state: "detached" });
    return texts;
  };
  const chosen = (box) => box.getAttribute("data-value");
  const dialog = page.getByRole("dialog");
  /** Waits for the end of a run. A run that ends in a message instead of a result fails here, with that message. */
  const finished = async (timeout) => {
    await page.waitForFunction(() => {
      const region = document.querySelector("[role=status]");
      return region.textContent.includes("Run finished") || region.parentElement.dataset.state === "error";
    }, undefined, { timeout });
    assert.match(await status.innerText(), /^Run finished\./);
  };
  const fromList = async (name) => {
    await opener(name).click();
    await heading(name).waitFor();
  };
  const toList = async () => {
    await button("All projects").click();
    await heading("Your Projects").waitFor();
  };
  const blank = async (name) => {
    await button("New Blank Project").click();
    await heading("Untitled project").waitFor();
    await field("Project name").fill(name);
    await heading(name).waitFor();
  };

  // The code editor writes to a project only when the user edits. Opening every part with code, with the script of the
  // editor at hand or late, stores nothing, leaves the history empty and leaves the result as it is.
  const editorWrites = async () => {
    const name = "Editor writes";
    const recordOf = () => page.evaluate((name) => new Promise((resolve, reject) => {
      const open = indexedDB.open("ypea-studio");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const request = open.result.transaction("projects", "readonly").objectStore("projects").getAll();
        request.onsuccess = () => resolve(JSON.stringify(request.result.find((p) => p.project.name === name)));
      };
    }), name);
    const editorFile = /\/editor-[^/]*\.js$/;
    const afterReload = async () => {
      await page.reload();
      // the address names what was open: the list of projects, or the project itself
      await heading("Your Projects").or(heading(name)).first().waitFor();
      if (await heading("Your Projects").count()) await fromList(name);
      await openResult();
    };
    await blank(name);
    await side("Variables").click();
    await addVariable();
    await side("Functions").click();
    await write(field("Function definitions"), "def twice(v):\n    return 2 * v\n");
    await side("Objective").click();
    await write(field("Expression"), "twice(x) + x * x");
    await side("Constraints").click();
    await button("Add Constraint").click();
    await write(field("Left side"), "x");
    await write(field("Right side"), "1");
    await saved();
    await run();
    await finished();
    await openResult(); // the page stays on the solver after a run (decision 78)
    await saved();
    await unwritten(name);
    const record = await recordOf(), shownResult = await result.innerText();
    for (const late of [0, 1500]) {
      if (late) await page.route(editorFile, async (route) => (await new Promise((done) => setTimeout(done, late)), route.continue()));
      await afterReload();
      for (const part of ["Objective", "Constraints", "Functions"]) {
        await side(part).click();
        // a constraint's code is on its own page
        if (part === "Constraints") await openItem(0);
        if (late && part === "Objective") assert.equal(await page.locator(".code-editor").count(), 0, "the plain field shows while the script of the editor is on its way");
        await page.locator(".code-editor").first().waitFor();
        // longer than the pause after which an edit is saved
        await page.waitForTimeout(700);
        assert.equal(await page.locator(".saving").innerText(), "Saved in this browser");
      }
      assert.equal(await recordOf(), record, `nothing was stored by opening the parts (script of the editor ${late ? "late" : "at hand"})`);
      // the history is empty: there is nothing to undo
      await heading("Functions").focus();
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(300);
      assert.equal(await status.filter({ hasText: "The last change was undone." }).count(), 0);
      await side("First setup").click();
      await openResult();
      assert.equal(await result.innerText(), shownResult, "the result is not marked as changed");
      await toList();
      assert.equal(await recordOf(), record);
      if (late) await page.unroute(editorFile);
    }

    // Text typed in the plain field while the script of the editor is on its way is kept, once, and the typing goes on in the editor.
    let release;
    const held = new Promise((done) => (release = done));
    await page.route(editorFile, async (route) => (await held, route.continue()));
    await afterReload();
    await side("Objective").click();
    const expression = field("Expression");
    assert.equal(await expression.evaluate((element) => element.tagName), "TEXTAREA");
    await expression.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" + 1", { delay: 20 });
    release();
    await page.keyboard.type(" + 2 + 3 + 4 + 5 + 6", { delay: 25 });
    await here.locator(".code-editor").first().waitFor();
    await page.keyboard.type(" + 7", { delay: 20 });
    const typed = "twice(x) + x * x + 1 + 2 + 3 + 4 + 5 + 6 + 7";
    assert.equal(await code(expression), typed);
    assert.equal(await page.evaluate(() => document.activeElement.closest(".code-editor") !== null), true, "the focus went from the plain field to the editor");
    await saved();
    assert.equal(JSON.parse(await recordOf()).project.objective.source, typed);
    await page.unroute(editorFile);

    // An edit in the editor is stored also when the pause that saves the edit before it ends at that very moment.
    // The page is held busy while the key 9 goes down, as a slow computer would be, so that the save of the key before
    // it is due before the 9 is drawn. That save once took the project as it was last drawn, without the 9, and
    // then counted the 9 as saved.
    await page.evaluate(() => window.addEventListener("keydown", (event) => {
      if (event.key !== "9") return;
      for (const end = performance.now() + 450; performance.now() < end;);
    }, true));
    await expression.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" + 8");
    await page.waitForTimeout(100);
    await page.keyboard.type("9");
    assert.equal(await code(expression), `${typed} + 89`);
    await saved();
    await page.waitForTimeout(700);
    const last = `${typed} + 89`;
    assert.equal(JSON.parse(await recordOf()).project.objective.source, last, "what is stored is what the editor shows");    await toList();
    assert.equal(JSON.parse(await recordOf()).project.objective.source, last);
    say("the code editor wrote nothing by itself: after opening every part with code, with its script at hand and 1.5 s late, the stored project was the same byte for byte, the history was empty and the result was not marked as changed. Text typed while the script was on its way was kept once, and a key typed just as the save of the key before it was due was stored");
  };

  // A project that is left and opened again at once opens as it was left, not as the list last knew it.
  const reopened = async () => {
    const name = "Reopened";
    /** Leaves the project and opens it again in the same moment that the list shows it. */
    const leaveAndOpen = async () => {
      await page.evaluate((label) => new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          const open = document.querySelector(`a[aria-label="${label}"]`);
          if (!open) return;
          observer.disconnect();
          open.click();
          resolve();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        document.querySelector('button[aria-label="All projects"]').click();
      }), `Open ${name}`);
      await heading(name).waitFor();
      await openResult();
    };
    const note = result.locator(".alert").filter({ hasText: EARLIER });
    await blank(name);
    await side("Variables").click();
    await addVariable();
    await side("Objective").click();
    await write(field("Expression"), "x * x");
    await saved();
    await run();
    await finished();
    // an edit after the run, then out and in again without a pause
    await side("Objective").click();
    await write(field("Expression"), "x * x + 1");
    await saved();
    await leaveAndOpen();
    assert.equal(await note.count(), 1, "the result was made before the edit, and says so");
    await side("Objective").click();
    assert.equal(await code(field("Expression")), "x * x + 1");
    // a save from the project that was opened again must not bring the older text back
    await field("Unit").fill("m");
    await saved();
    await page.reload();
    // the address names the project and its part, so the reload shows the objective again
    await heading(name).waitFor();
    await side("First setup").click();
    await openResult();
    assert.equal(await note.count(), 1);
    await side("Objective").click();
    assert.equal(await code(field("Expression")), "x * x + 1");
    // a result made after the edit is not marked, also after leaving and opening again at once
    await run();
    await finished();
    await saved();
    await unwritten(name);
    await leaveAndOpen();
    assert.equal(await note.count(), 0, "the result was made after the edit");
    await toList();
    await unwritten(name);
    say('a project left and opened again at once opened as it was left: the edit was there, also after a save and a reload, the result made before the edit was marked as changed, and the one made after it was not');
  };
  // Two tabs on one project (H1 of the audit of 2026-12-08), an edit and a reload at once (M1), an address of a page that does not
  // exist (L6) and a start page that fails while it is drawn (M5). In a context of their own, so that the projects of the other steps stay.
  const tabs = async () => {
    const own = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const [a, b] = [await own.newPage(), await own.newPage()];
    for (const [p, label] of [[a, "tab A"], [b, "tab B"]]) {
      p.on("pageerror", (error) => /^ResizeObserver loop/.test(error.message) || problems.push(`${label} page error: ${error.message}`));
      p.on("console", (message) => appError(message) && problems.push(`${label} console error: ${message.text()}`));
    }
    const named = (p, name) => p.getByRole("heading", { name, exact: true });
    const savedIn = (p) => p.locator(".saving").filter({ hasText: "Saved in this browser" }).waitFor();
    const nameOf = (p) => p.locator(".panel").getByLabel(/^\s*Project name/);
    await a.goto(site.url);
    await a.getByRole("button", { name: "New Blank Project", exact: true }).click();
    await named(a, "Untitled project").waitFor();
    await savedIn(a);
    await b.goto(a.url());
    await named(b, "Untitled project").waitFor();
    // Only the first tab edits (decision 73): B shows the project read only, with Edit Here, no Run and disabled fields
    const notice = b.locator(".read-only");
    await notice.getByText("This project is open for editing in another tab.").waitFor();
    await b.locator(".saving").filter({ hasText: "Read only in this tab" }).waitFor();
    assert.equal(await nameOf(b).isDisabled(), true);
    await b.locator(".sidebar [role=treeitem][data-key^='experiment.']").first().click();
    assert.equal(await b.getByRole("button", { name: "Run", exact: true }).count(), 0);
    await b.locator(".sidebar [role=treeitem][data-key='overview']").click();
    // A renames: B follows at once
    await nameOf(a).fill("Renamed in tab A");
    await savedIn(a);
    await named(b, "Renamed in tab A").waitFor();
    // Edit Here: A stores its last edit and turns read only with the same notice, and B edits
    await a.locator(".panel").getByLabel(/^\s*Description/).fill("Typed in tab A");
    await notice.getByRole("button", { name: "Edit Here", exact: true }).click();
    await notice.waitFor({ state: "detached" });
    await a.locator(".read-only").getByText("This project is open for editing in another tab.").waitFor();
    assert.equal(await b.locator(".panel").getByLabel(/^\s*Description/).inputValue(), "Typed in tab A", "A stored its edit before it let go");
    await nameOf(b).fill("Renamed in tab B");
    await savedIn(b);
    await named(a, "Renamed in tab B").waitFor();
    assert.equal(await nameOf(a).isDisabled(), true);
    // B leaves, and A takes the editing back
    await b.goto(site.url);
    await a.locator(".read-only").getByRole("button", { name: "Edit Here", exact: true }).click();
    await a.locator(".read-only").waitFor({ state: "detached" });
    // the start page of the other tab follows a rename at once, and cannot rename or delete the project that A edits
    await b.getByRole("link", { name: "Open Renamed in tab B", exact: true }).waitFor();
    await nameOf(a).fill("Renamed again");
    await b.getByRole("link", { name: "Open Renamed again", exact: true }).waitFor();
    await b.getByRole("button", { name: "Rename Renamed again", exact: true }).click();
    await b.getByRole("dialog").getByLabel(/Project name/).fill("Renamed on the list");
    await b.getByRole("dialog").getByRole("button", { name: "Rename", exact: true }).click();
    await b.getByRole("alert").filter({ hasText: "This project is open for editing in another tab. Close it there, then try again." }).waitFor();
    await b.getByRole("link", { name: "Open Renamed again", exact: true }).waitFor();
    say('two tabs: the second showed the project read only and followed the first, Edit Here moved the editing after the first stored its last edit, and a start page followed a rename and refused to rename the project another tab edits');
    // an edit and a reload at once keep the edit
    for (let k = 0; k < 5; k++) {
      await nameOf(a).fill(`Reloaded ${k}`);
      await a.reload();
      await named(a, `Reloaded ${k}`).waitFor();
    }
    // an address of a page that the project does not have says so
    await a.goto(a.url().replace(/(#\/project\/[^/]+).*$/, "$1/variable.99"));
    await a.getByRole("status").filter({ hasText: "This address names a page that this project does not have" }).waitFor();
    say("an edit followed at once by a reload was kept 5 times of 5, and an address of a missing variable said so");
    // a stored record that the start page cannot draw: the page says so, with the error in a closed fold, and comes back once the record is gone
    await a.goto(site.url);
    await named(a, "Your Projects").waitFor();
    const quiet = problems.length;
    const damage = (put) => a.evaluate((put) => new Promise((resolve) => {
      const open = indexedDB.open("ypea-studio");
      open.onsuccess = () => {
        const store = open.result.transaction("projects", "readwrite").objectStore("projects");
        store.getAll().onsuccess = (event) => ((put ? store.put({ ...event.target.result[0], id: "damaged", updated: "not a time" }) : store.delete("damaged")).onsuccess = () => resolve());
      };
    }), put);
    await damage(true);
    await a.reload();
    await named(a, "This page could not be shown").waitFor();
    const fold = a.locator("details", { hasText: "Text of the Error" });
    assert.equal(await fold.evaluate((details) => details.open), false);
    await fold.locator("summary").click();
    // the browser's own words for the bad date: Chrome's "Invalid time value", Firefox's "invalid date", WebKit's "Invalid Date"
    await fold.getByText(/Invalid time value|invalid date/i).waitFor();
    await damage(false);
    await a.getByRole("button", { name: "All Projects", exact: true }).click();
    await named(a, "Your Projects").waitFor();
    // the errors of this part are the ones it made
    assert.ok(problems.length > quiet);
    problems.splice(quiet);
    say('a start page that failed while it was drawn said "This page could not be shown" with the error in a closed fold, and All Projects brought the list back');
    await own.close();

    // A browser without Web Locks: both tabs edit, and the refused save of 0.2.0 is the safety net (H1). In a context of its own.
    const bare = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await bare.addInitScript(() => Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined }));
    const [c, d] = [await bare.newPage(), await bare.newPage()];
    for (const [p, label] of [[c, "tab C"], [d, "tab D"]]) {
      p.on("pageerror", (error) => /^ResizeObserver loop/.test(error.message) || problems.push(`${label} page error: ${error.message}`));
      p.on("console", (message) => appError(message) && problems.push(`${label} console error: ${message.text()}`));
    }
    await c.goto(site.url);
    await c.getByRole("button", { name: "New Blank Project", exact: true }).click();
    await named(c, "Untitled project").waitFor();
    await savedIn(c);
    await d.goto(c.url());
    await named(d, "Untitled project").waitFor();
    assert.equal(await d.locator(".read-only").count(), 0, "without Web Locks every tab edits");
    // C renames: D says so at once, and keeps its own later edit unsaved, offered as a file
    await nameOf(c).fill("Renamed in tab C");
    await savedIn(c);
    const refused = d.locator(".changed-elsewhere");
    await refused.getByText("This project was changed in another tab. Reload to see it.").waitFor();
    await d.locator(".panel").getByLabel(/^\s*Description/).fill("Typed in tab D");
    await d.locator(".saving").filter({ hasText: "Not saved" }).waitFor();
    const [mine] = await Promise.all([d.waitForEvent("download"), refused.getByRole("button", { name: "Download Your Version", exact: true }).click()]);
    assert.equal(JSON.parse(await readFile(await mine.path(), "utf8")).description, "Typed in tab D");
    await refused.getByRole("button", { name: "Reload", exact: true }).click();
    await named(d, "Renamed in tab C").waitFor();
    assert.equal(await d.locator(".panel").getByLabel(/^\s*Description/).inputValue(), "", "nothing of D was stored over C");
    say('without Web Locks: both tabs edited, the second said "This project was changed in another tab. Reload to see it." at once, stored nothing over the first, and offered its own edit as a file');
    await bare.close();
  };

  // 1. The description and the Python link are in the HTML itself, before any script runs.
  const html = await (await fetch(site.url)).text();
  assert.match(html, /<meta name="description" content="A free browser app, by Yarpiz, for describing optimization problems and solving them with 30\+ metaheuristics\." \/>/);
  // the documentation and the ecosystem are reached through the Help menu, whose bar the app puts in this place
  assert.match(html, /<div id="bar-menu"><\/div>/);
  // the header leads to the public repository, never to the private one
  assert.deepEqual(html.match(/https:\/\/github\.com\/[^"]+/g), ["https://github.com/smkalami/ypea-studio"]);
  // the documentation is static HTML too: a book of pages, each with the frame that the build put around it
  const cover = await (await fetch(`${site.url}docs/`)).text();
  // each page is a folder under docs/, named relative to the site
  const pages = [...new Set([...cover.matchAll(/<a class="nav-item" href="([^"#]+)"/g)].map((match) => new URL(match[1], `${site.url}docs/`).href.slice(site.url.length)))];
  // every page that the build wrote is in the contents
  const built = ["docs/", ...(await readdir(join(fileURLToPath(dist), "docs"), { withFileTypes: true })).filter((entry) => entry.isDirectory() && existsSync(join(fileURLToPath(dist), "docs", entry.name, "index.html"))).map((entry) => `docs/${entry.name}/`)];
  assert.deepEqual([...pages].sort(), built.sort());
  assert.ok(pages.length >= 23, "the book has its cover and 22 chapters");
  for (const file of pages) {
    const text = await (await fetch(`${site.url}${file}`)).text();
    assert.doesNotMatch(text, /%[A-Z_]+%/, `no placeholder is left in ${file}`);
    assert.equal(text.match(/<h1[ >]/g).length, 1, `${file} has one first heading`);
  }
  // the build wrote the versions of the engine into the page that says how to cite the app, and the ecosystem page leads to Python
  const about = (await (await fetch(`${site.url}docs/about/`)).text()).replace(/\s+/g, " ");
  assert.ok(about.includes(`which was tested with ypea ${YPEA_TESTED}.`) && about.includes(`YPEA Studio, version ${APP_VERSION}.`), "the documentation names the versions of the engine");
  assert.match(await (await fetch(`${site.url}docs/ecosystem/`)).text(), /href="https:\/\/pypi\.org\/project\/ypea\/"/);
  // an old address of the documentation leads to its new place, with the part after the #
  // (in a page of its own, whose favicon and scripts may still be on their way when it is closed)
  const moved = await context.newPage();
  await moved.goto(`${site.url}guide-functions.html#values`);
  await moved.waitForURL(`${site.url}docs/functions/#values`);
  await moved.close();
  say(`static HTML holds the description, the place of the menu bar and the link to the public repository, the book has ${pages.length} pages with no placeholder left, an old address redirects, and it names ypea ${YPEA_TESTED} and version ${APP_VERSION}`);

  // 2. A new visitor sees the examples and no project list.
  await page.goto(site.url);
  await heading("Try an Example").waitFor();
  if (process.env.QUICK) return void (await reopened(), await context.close());
  assert.equal(await heading("Your Projects").count(), 0);
  await button("New Blank Project").waitFor();
  await shot("01-welcome");
  say("new visitor: Try an Example is shown, with no project list, and a blank project can be started");
  // keyboard focus is visible: Tab reaches the skip link, the name of the app, the menu bar (one stop), the link to GitHub and the choice of theme,
  // then the entries of the sidebar and the page, down to the first example
  const focused = () => page.evaluate(() => {
    // a card is one button whose halo is drawn around the whole card, and a choice of the theme is drawn on its label
    const element = document.activeElement, style = getComputedStyle(element.closest(".card, .segmented label") ?? element);
    return [(element.getAttribute("aria-label") ?? element.textContent).trim(), getComputedStyle(element).outlineStyle, style.boxShadow !== "none"];
  });
  /** Focuses the link of this name by script, where Tab skips links. */
  const focusLink = (name) => page.evaluate((name) => [...document.querySelectorAll("a[href]")].find((a) => (a.getAttribute("aria-label") ?? a.textContent).trim() === name)?.focus(), name);
  for (const expected of ["Skip to the content", "YPEA Studio", "File", `smkalami/ypea-studio v${APP_VERSION} on GitHub`, ""]) {
    if (TAB_SKIPS_LINKS && expected !== "File" && expected !== "") await focusLink(expected);
    else await page.keyboard.press("Tab");
    // the halo is a shadow around the focused element, with no outline
    assert.deepEqual(await focused(), [expected, "none", true]);
  }
  // the choice of theme: one tab stop, arrow keys move, and the choice is applied to the page
  assert.equal(await page.evaluate(() => document.activeElement.closest("label").parentElement.querySelector("legend").textContent), "Theme");
  assert.equal(await page.locator(".segmented label:has(input:focus-visible)").evaluate((label) => getComputedStyle(label).boxShadow !== "none"), true);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  say("theme: the arrow keys move through system, light and dark, and the page follows");
  const stops = [];
  for (let n = 0; n < 20 && stops.at(-1) !== "Calibration line fit"; n++) {
    await page.keyboard.press("Tab");
    const [text, outline, halo] = await focused();
    assert.deepEqual([outline, halo], ["none", true], `the focus on "${text}" shows a halo`);
    stops.push(text);
  }
  assert.equal(stops.at(-1), "Calibration line fit", `Tab reaches the first example: ${stops.join(", ")}`);
  if (TAB_SKIPS_LINKS) {
    // the links that Tab skipped show the same halo when they have the focus
    const links = await page.locator(".sidebar a[href]").count();
    assert.ok(links > 0);
    for (let n = 0; n < links; n++) {
      await page.locator(".sidebar a[href]").nth(n).focus();
      const [text, outline, halo] = await focused();
      assert.deepEqual([outline, halo], ["none", true], `the focus on the link "${text}" shows a halo`);
    }
    await page.getByRole("button", { name: "Calibration line fit", exact: true }).focus();
  }
  // the halo fades in, so its full size is waited for: a glow of 2px around an edge of 1px
  await page.waitForFunction(() => getComputedStyle(document.activeElement.closest(".card")).boxShadow.includes("0px 0px 0px 3px"));
  say(`keyboard focus shows a halo on the header, its menu bar, on the entries of the sidebar and on a button (${stops.length} stops after the theme: ${stops.join(", ")})`);

  // The documentation: a book of pages beside the app. The Help menu opens it with the keyboard, its links are relative,
  // so it is found under a subpath too, it keeps the chosen theme, and its own link leads back to the app.
  await page.getByRole("menubar").getByRole("menuitem", { name: "Help", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Documentation", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.locator("#page-title", { hasText: "Start Here" }).waitFor();
  assert.equal(new URL(page.url()).pathname, `${prefix}docs/`);
  assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  await page.locator(".segmented").waitFor();
  // the contents list every page of the book, and every entry of "On this page" leads to a heading of the page
  const contents = page.getByRole("navigation", { name: "Contents" });
  assert.equal(await contents.getByRole("link").count(), pages.length);
  // the contents mark the page in view (an entry may carry a shorter name than its heading)
  assert.equal(new URL(await contents.locator('[aria-current="page"]').evaluate((a) => a.href)).pathname, new URL(page.url()).pathname);
  const lost = () => page.evaluate(() => [...document.querySelectorAll("nav.onpage a")].map((a) => a.getAttribute("href")).filter((href) => !document.querySelector(`h3${href}`)));
  assert.ok(await page.locator("nav.onpage a").count() > 0);
  assert.deepEqual(await lost(), []);
  await shot("01-guide");
  // Next leads through the whole book in reading order, with the keyboard, and every page has its frame
  const chapters = [new URL(page.url()).pathname];
  for (let next = page.locator('nav.pager a[rel="next"]'); await next.count(); ) {
    await next.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.pathname !== chapters.at(-1));
    chapters.push(new URL(page.url()).pathname);
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
    // the contents mark the page in view (an entry may carry a shorter name than its heading)
  assert.equal(new URL(await contents.locator('[aria-current="page"]').evaluate((a) => a.href)).pathname, new URL(page.url()).pathname);
    assert.deepEqual(await lost(), [], `"On this page" of ${chapters.at(-1)}`);
    // every picture of the page was found
    assert.deepEqual(await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().then(() => "", () => image.src))).then((failed) => failed.filter(Boolean))), []);
  }
  assert.equal(chapters.length, pages.length, `Next led through ${chapters.length} pages`);
  assert.ok(chapters.every((path) => path.startsWith(`${prefix}docs/`)));
  // the name of the app in the header leads back to it
  await page.getByRole("banner").getByRole("link", { name: "YPEA Studio", exact: true }).focus();
  await page.keyboard.press("Enter");
  await heading("Try an Example").waitFor();
  assert.equal(new URL(page.url()).pathname, prefix);
  say(`documentation: the Help menu opens it with the keyboard, the contents list its ${pages.length} pages, Next leads through all of them, every entry of "On this page" has its heading, every picture loads, and the name of the app in the header leads back`);

  // 3. Create the benchmark project and run it to the end, with one click on Run.
  // the example has no card on the start page since the gallery of benchmarks (decision 49), and opens from its address
  await page.goto(`${site.url}#/example/benchmark`);
  await heading("Benchmark functions").waitFor();
  await run();
  await status.filter({ hasText: "Run finished. Best feasible solution found." }).waitFor();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const first = await result.innerText();
  // a run is named after its number in the project and its solver (owner decision 54)
  assert.match(first, /^Run 1 · PSO 1$/m);
  assert.match(first, /Best feasible solution found\./);
  assert.match(first, /Objective \(minimized\)\s+[\d.e-]+/);
  assert.match(first, /Reference solution: reference\s+0\s+Difference from the reference solution\s+[\d.e-]+/);
  assert.match(first, /Evaluations\s+20,000 of 20,000/);
  assert.match(first, /Time\s+[\d.]+ m?s/);
  assert.match(first, /x\s+\[(-?[\d.e-]+, ){9}-?[\d.e-]+\]/);
  assert.match(first, /This is one run of a randomized solver \(Particle Swarm Optimization\) with a recorded seed \(base seed 1\)\./);
  const objective = first.match(/Objective \(minimized\)\s+(\S+)/)[1];
  assert.equal(Number(objective), 3.97294e-12); // the seeded run of the command line, to six digits
  // the chart of the best value has its axes named and says in words what it shows
  const chart = result.getByRole("img", { name: /^The best value went from .* after 200 evaluations to 3\.97294e-12 after 20,000\.$/ });
  assert.match(await chart.innerHTML(), />Evaluations<.*>Best value, log scale</s);
  assert.match(first, /The best value went from/);
  await button("Run again with a new seed").waitFor();
  say(`benchmark ran to the end: objective ${objective}, ${first.match(/20,000 of 20,000/)[0]} evaluations, with its chart`);

  // 4. Open a long project from disk, see live progress, and cancel.
  await toList();
  await projectFile.setInputFiles({ name: "long.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(long)) });
  await heading("Long benchmark").waitFor();
  await run();
  const progress = page.locator(".progress span");
  await progress.waitFor();
  const before = await progress.innerText();
  assert.match(before, /of 2,000,000,000 evaluations/);
  await page.waitForFunction((text) => document.querySelector(".progress span")?.textContent !== text, before);
  const after = await progress.innerText();
  say(`live progress: "${before}" then "${after}"`);
  await button("Cancel").click();
  await status.filter({ hasText: "Run cancelled." }).waitFor();
  await button("Run").waitFor();
  await page.waitForTimeout(300); // a terminated worker posts nothing more
  assert.equal(await progress.count(), 0);
  assert.equal(await result.count(), 0);
  assert.equal(await latest.count(), 0);
  assert.match(await status.innerText(), /Run cancelled\./);
  say("cancelled: the run stopped and left no result");

  // 5. A file that is not a project shows the message of parseProject and adds nothing.
  await toList();
  await projectFile.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...benchmark, version: 7 })) });
  const alert = page.getByRole("alert");
  await alert.waitFor();
  assert.match(await alert.innerText(), /Project file: version 7 is not supported/);
  say(`bad file: "${await alert.innerText()}"`);

  // 6. An example with data, a baseline and a known answer runs, and reports against both.
  await button("Calibration line fit").click();
  await heading("Calibration line fit").waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const fit = await result.innerText();
  assert.match(fit, /Best feasible solution found/);
  assert.match(fit, /Baseline: Current settings/);
  assert.match(fit, /Reference solution: Least-squares line/);
  await result.getByRole("img", { name: /^12 data points of pressure \(kPa\) against voltage \(V\), with the fitted line\. The line is at most [\d.]+ kPa away from a point\. The residuals \(data minus line\) lie between -?[\d.]+ and -?[\d.]+ kPa\.$/ }).waitFor();
  await shot("02-linefit-result");
  say("line fit: ran to the end, is compared with the current settings and the least-squares line, and draws the fitted line");

  // Try It (owner decision 55): under the objective, an expression is evaluated in the helper worker for the baseline and
  // for a random candidate, and shows a number, a chart, or the error with its line. The best of a kept run is a candidate too.
  await side("Objective").click();
  const trying = page.locator("section").filter({ has: page.getByRole("heading", { name: "Try It", exact: true }) });
  const tryField = trying.getByLabel(/^Expression to try/), candidateBox = trying.getByLabel("Candidate", { exact: true });
  const evaluate = trying.getByRole("button", { name: "Evaluate", exact: true });
  assert.ok(await evaluate.isDisabled());
  assert.equal(await chosen(candidateBox), "baseline");
  assert.ok((await choices(candidateBox)).some((text) => /^Best of Run \d+ · /.test(text)));
  await write(tryField, "offset + gain");
  await evaluate.click();
  await trying.locator("p", { hasText: /^Value: 24$/ }).waitFor();
  assert.equal(await trying.locator(".solution-text").innerText(), "offset = 0; gain = 24");
  await write(tryField, "offset + gain * voltage");
  await choose(candidateBox, "random");
  await evaluate.click();
  await trying.getByRole("img", { name: /^offset \+ gain \* voltage: 12 values at positions 0 to 11, from / }).waitFor();
  assert.match(await trying.locator(".solution-text").innerText(), /^offset = -?[\d.e-]+; gain = [\d.e-]+$/);
  // the random candidate is kept for the next expression until Draw Another
  await trying.getByRole("button", { name: "Draw Another", exact: true }).waitFor();
  // completions are looked up a moment after typing: a list that arrives after the focus has left is closed, not left over the page
  await write(tryField, "offset + gain * volt");
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".cm-tooltip-autocomplete").count(), 0, "no list of completions stays open after the focus left the editor");
  await write(tryField, "voltage[20]");
  await evaluate.click();
  await trying.locator(".problems li", { hasText: /Problem on line 1: A position is out of range\./ }).waitFor();
  say("Try It: a number for the baseline, a chart for a random candidate, and an error with its line");

  // 7. Duplicate, rename, download and delete, from the list.
  await toList();
  await button("Duplicate Benchmark functions").click();
  await button("Rename Benchmark functions copy").waitFor();
  // rename asks in a dialog of the app: Escape leaves the name alone and gives the focus back
  await button("Rename Benchmark functions copy").click();
  await dialog.getByRole("heading", { name: "Rename the project" }).waitFor();
  assert.equal(await field("Project name", dialog).inputValue(), "Benchmark functions copy");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "INPUT");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Rename Benchmark functions copy");
  await button("Rename Benchmark functions copy").click();
  // an empty name is refused next to the field, and the dialog stays open
  await field("Project name", dialog).fill("  ");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await dialog.locator(".problems").filter({ hasText: "Problem: Type a name." }).waitFor();
  await field("Project name", dialog).fill("Renamed copy");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await button("Download Renamed copy").waitFor();
  const read = async (download) => JSON.parse(await readFile(await download.path(), "utf8"));
  let [download] = await Promise.all([page.waitForEvent("download"), button("Download Renamed copy").click()]);
  assert.equal(download.suggestedFilename(), "Renamed-copy.ypea.json");
  assert.deepEqual(await read(download), { ...benchmark, name: "Renamed copy" });
  // delete asks first, with the focus on Cancel. Cancel keeps the project.
  await button("Delete Renamed copy").click();
  await dialog.getByText('"Renamed copy" and its results will be deleted. This cannot be undone.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  await button("Delete Renamed copy").click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await button("Delete Renamed copy").waitFor({ state: "detached" });
  [download] = await Promise.all([page.waitForEvent("download"), button("Download All Projects").click()]);
  const names = (await read(download)).projects.map((p) => p.name).sort();
  assert.deepEqual(names, ["Benchmark functions", "Calibration line fit", "Long benchmark"]);
  say(`duplicate, rename, download and delete work. Download all projects holds: ${names.join(", ")}`);

  // The route example draws its round trip in the result, and redraws it while a run improves it.
  await button("Traveling salesman").click();
  await heading("Traveling salesman").waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  await result.getByRole("img", { name: /^Round trip through 30 points, in this order: (\d+, ){30}and back to \d+\.$/ }).waitFor();
  assert.match(await result.innerText(), /Baseline: Nearest-neighbor tour\s+[\d.]+ km/);
  await toList();
  await projectFile.setInputFiles({ name: "route.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...tsp, name: "Long route", run: { ...tsp.run, budget: 2_000_000_000 } })) });
  await heading("Long route").waitFor();
  await run();
  const live = page.locator(".live").getByRole("img", { name: /^Round trip through 30 points/ });
  await live.waitFor();
  const route = await live.getAttribute("aria-label");
  await page.waitForFunction((label) => document.querySelector(".live svg")?.getAttribute("aria-label") !== label, route);
  await button("Cancel").click();
  await status.filter({ hasText: "Run cancelled." }).waitFor();
  say("route: the result draws the round trip, and the drawing changes while a run improves it");
  await toList();

  // The vehicle routing example: several routes from one depot, with a capacity limit in kg.
  await button("Vehicle routing").click();
  await heading("Vehicle routing").waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const routed = await result.innerText();
  const expected = runProject(parseProject(vrp));
  assert.match(routed, /Best feasible solution found\./);
  assert.ok(routed.includes(`Objective (minimized)\n${shown(expected.best.objective)} km`));
  assert.ok(routed.includes(`Baseline: Nearest customer that still fits, one vehicle after another\n${shown(expected.baseline.objective)} km`));
  assert.match(routed, /Difference from the baseline\s+-[\d.]+ km \([\d.]+% lower\), which is better/);
  const load = routed.match(/Heaviest load\s+(\d+) kg\s+at most 60 kg\s+Yes/)[1];
  assert.equal(Number(load), expected.best.constraints[0].left);
  // every route that is used has its own solid color, its name beside its line, and a legend entry with its stops, its length and its load (S5.2)
  const drawnRoutes = /^(\d) routes from the depot and back\.( Route \d: \d+ stops?, [\d.]+ km, \d+ kg, in this order: [\d, ]+\.)+$/;
  const picture = result.getByRole("img", { name: drawnRoutes });
  await picture.waitFor();
  const used = Number((await picture.getAttribute("aria-label")).match(drawnRoutes)[1]);
  const drawnLines = (kind) => picture.locator(`${kind}[data-series]`).evaluateAll((lines) => lines.map((line) => `${getComputedStyle(line).stroke} ${line.getAttribute("stroke-dasharray") ?? "solid"}`));
  // each route is drawn twice with the same color: once on the map, and once in the legend
  const lines = await drawnLines("path");
  assert.equal(lines.length, used);
  assert.equal(new Set(lines).size, used);
  assert.ok(lines.every((line) => line.endsWith(" solid")), "with few routes no line is dashed");
  assert.deepEqual(await drawnLines("line"), lines);
  assert.equal(await picture.locator("text[data-series]").filter({ hasText: /^Route \d$/ }).count(), used);
  const legend = await picture.locator("text[data-series]").filter({ hasText: /^Route \d: \d+ stops?, [\d.]+ km, \d+ kg$/ }).allTextContents();
  assert.equal(legend.length, used);
  // the lengths of the legend are read from the table of distances, so together they are the objective
  const legendTotal = legend.reduce((sum, text) => sum + Number(text.match(/, ([\d.]+) km, /)[1]), 0);
  // the loads of the legend are within the capacity and add up to all the demand
  const loads = legend.map((text) => Number(text.match(/, (\d+) kg$/)[1]));
  assert.ok(loads.every((kg) => kg <= 60), `loads ${loads}`);
  assert.equal(loads.reduce((sum, kg) => sum + kg, 0), vrp.data[1].columns[0].values.reduce((sum, kg) => sum + kg, 0));
  // a stop is named by its row in the data, so with the depot in row 0 the customers are 1 to 15
  const stopNames = (await picture.locator("text:not([data-series])").allTextContents()).filter((text) => /^\d+$/.test(text)).map(Number);
  assert.ok(stopNames.length > 0 && stopNames.every((n) => n >= 1 && n <= 15), `stops ${stopNames}`);
  assert.ok(Math.abs(legendTotal - expected.best.objective) < 0.05 * used, `the legend adds up to ${legendTotal} km, the objective is ${expected.best.objective} km`);
  assert.match(await result.locator("figcaption").first().innerText(), /^Each line is one route: it leaves the depot \(the square\), visits its stops in order and returns\. A route has its own color and, beside its line, its name in bold\./);
  await shot("09-vehicle-routing-result");
  await toList();
  await projectFile.setInputFiles({ name: "routes.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...vrp, name: "Long routes", run: { ...vrp.run, budget: 2_000_000_000 } })) });
  await heading("Long routes").waitFor();
  await run();
  const liveRoutes = page.locator(".live").getByRole("img", { name: /routes? from the depot and back\./ });
  await liveRoutes.waitFor();
  const plan = await liveRoutes.getAttribute("aria-label");
  await page.waitForFunction((label) => document.querySelector(".live svg")?.getAttribute("aria-label") !== label, plan);
  await button("Cancel").click();
  await status.filter({ hasText: "Run cancelled." }).waitFor();
  say(`vehicle routing: ${shown(expected.best.objective)} km against ${shown(expected.baseline.objective)} km of the baseline, the heaviest load is ${load} kg of at most 60 kg, ${used} routes are drawn in ${used} colors with legend lengths that add up to ${shown(legendTotal)} km, and the drawing changes while a run improves it`);
  await toList();

  // The six drawings of the problem library: a generated project of each kind runs, and its result draws the solution with its legend.
  const drawings = [
    ["job_shop", "gantt", /^Schedule of 6 jobs on 6 machines, ending after [\d.]+ min\./, /^Makespan, [\d.]+ min$/],
    ["bin_packing", "bins", /^40 items in \d+ of \d+ groups/, /^Capacity, 150$/],
    ["coloring", "graph", /^A graph of 30 nodes and \d+ edges, colored with \d colors?\./, /^Conflict: /],
    ["portfolio", "weights", /^Shares of the 10 items of weight/, /^Equal share, 10%$/],
    ["assignment", "assignment", /^Each of 8 rows is given one column: /, /^Chosen pair, [\d.]+ \$ in all$/],
    ["facility_location", "facility", /^\d+ of 10 sites (is|are) open/, /^Open site \(\d+\)$/],
  ];
  for (const [id, kind, words, key] of drawings) {
    const generator = GENERATORS.find((g) => g.id === id);
    const made = { ...generator.make(defaultSizes(generator), 1), name: `Drawing ${kind}`, run: { method: "ga", settings: {}, budget: 2000, seed: 1 } };
    assert.equal(made.view.kind, kind);
    await projectFile.setInputFiles({ name: `${kind}.ypea.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(made)) });
    await heading(`Drawing ${kind}`).waitFor();
    await run();
    await finished();
    await openResult();
    const picture = result.getByRole("img", { name: words });
    await picture.waitFor();
    await picture.locator("text").filter({ hasText: key }).first().waitFor();
    await shot(`09-drawing-${kind}`);
    await toList();
    // the list of projects is counted later, so each of these goes again
    await button(`Delete Drawing ${kind}`).click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await button(`Delete Drawing ${kind}`).waitFor({ state: "detached" });
  }
  say("problem library: the Gantt chart, the bins, the colored graph, the shares, the assignment grid and the facility map each draw the result of a run, with their legends");

  // The CEC suites: a card of each opens with the official data of its function, fetched then from the site, runs in the
  // run worker (which fetches the same file) and ends at or above the function's minimum.
  const cecCards = [["F5 Rastrigin", "CEC 2017 F5 Rastrigin (10 variables)", 500], ["F1 Zakharov", "CEC 2022 F1 Zakharov (10 variables)", 300]];
  for (const [card, name, minimum] of cecCards) {
    await button(card).click();
    await heading(name).waitFor();
    await side("Objective").click();
    await here.getByText("It is not written in Studio's language, so it cannot be edited here.", { exact: false }).waitFor();
    await run();
    await finished();
    await openResult();
    const best = Number((await result.innerText()).match(/Objective \(minimized\)\s+(\S+)/)[1].replaceAll(",", ""));
    assert.ok(best >= minimum, `${name}: ${best}`);
    await shot(`09-cec-${minimum}`);
    await toList();
    await button(`Delete ${name}`).click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await button(`Delete ${name}`).waitFor({ state: "detached" });
  }
  say("CEC suites: a function of CEC 2017 and one of CEC 2022 open from their cards with their official data, show their objective as not editable, and run to a value at or above their minimum");

  // Try It on a front (owner decision 69): after a run of NSGA-II on ZDT1, each solution of its front is a candidate under
  // the objectives, picked in a select in the order of the front, with the keys on the front chart, or by a click on a mark.
  await page.getByRole("button", { name: /^ZDT1/ }).first().click();
  await page.locator(".runbar").waitFor();
  await run();
  await finished();
  await side("Objective").click();
  const tryFront = page.locator("section").filter({ has: page.getByRole("heading", { name: "Try It", exact: true }) });
  const frontCandidate = tryFront.getByLabel("Candidate", { exact: true });
  const frontChoice = (await choices(frontCandidate)).find((text) => /^Front of Run \d+ · NSGA-II 1/.test(text));
  assert.ok(frontChoice, "a run with several objectives is offered as a front");
  await choose(frontCandidate, `front.${frontChoice.match(/^Front of Run (\d+)/)[1]}`);
  const member = tryFront.getByLabel("Solution of the front", { exact: true });
  assert.equal(await chosen(member), "0");
  const members = await choices(member);
  assert.match(members[0], /^Solution 0: f1 = -?[\d.e-]+, f2 = -?[\d.e-]+$/);
  // ZDT1 has no constraints, so every solution of the front is a mark of the chart
  const frontChart = tryFront.getByRole("group", { name: /^The front of the run\./ });
  await frontChart.focus();
  await page.keyboard.press("End");
  assert.equal(await chosen(member), String(members.length - 1));
  await page.keyboard.press("ArrowLeft");
  assert.equal(await chosen(member), String(members.length - 2));
  await tryFront.locator(".hint[aria-live]", { hasText: `${members[members.length - 2]}.` }).waitFor();
  // the first solution has the smallest f1 and the largest f2, so it is the mark nearest the top left corner of the chart
  await frontChart.scrollIntoViewIfNeeded();
  const chartBox = await frontChart.locator("svg").boundingBox();
  await page.mouse.click(chartBox.x + chartBox.width * 0.12, chartBox.y + chartBox.height * 0.08);
  assert.equal(await chosen(member), "0");
  await write(tryFront.getByLabel(/^Expression to try/), "x[0]");
  await tryFront.getByRole("button", { name: "Evaluate", exact: true }).click();
  await tryFront.locator("p", { hasText: /^Value: -?[\d.e-]*\d$/ }).waitFor();
  assert.match(await tryFront.locator(".solution-text").innerText(), /^x = /);
  await toList();
  await page.getByRole("button", { name: /^Delete ZDT1/ }).first().click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: /^Delete ZDT1/ }).waitFor({ state: "detached" });
  say(`Try It on a front: the ${members.length} solutions of an NSGA-II run on ZDT1 are offered in the order of the front, End and the left arrow on the chart and a click on its first mark picked them, and x[0] was evaluated for the solution picked`);

  // 8. The line fit, built from a blank project with its own CSV.
  await button("New Blank Project").click();
  await heading("Untitled project").waitFor();
  await field("Project name").fill("My line fit");
  await heading("My line fit").waitFor();
  // a blank project cannot run yet, and says what to do next, where it belongs
  await side("Variables").getByRole("img", { name: "has a problem" }).waitFor();
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles(csv("calibration"));
  await field("Table name").waitFor();
  assert.equal(await field("Table name").inputValue(), "calibration");
  assert.deepEqual([await field("Name of column 0").inputValue(), await field("Name of column 1").inputValue()], ["voltage", "pressure"]);
  const grid = page.getByRole("grid", { name: "Values of calibration" });
  assert.match(await grid.innerText(), /^12 rows and 2 columns\. Positions start at 0\.\s+Position\s+voltage\s+pressure\s+0\s+0\.5\s+14\.38/);
  // the data grid: typing replaces a cell and Enter stores it and moves down
  const cell = (r, c) => page.locator(`#grid-0-${r}-${c}`);
  await cell(1, 0).click();
  await page.keyboard.type("7.5");
  await page.keyboard.press("Enter");
  assert.equal(await cell(1, 0).innerText(), "7.5");
  assert.equal(await grid.getAttribute("aria-activedescendant"), "grid-0-2-0");
  // text that is not a number is not stored, and Escape keeps the value
  await page.keyboard.type("x");
  await page.keyboard.press("Enter");
  await alert.filter({ hasText: '"x" is not a number.' }).waitFor();
  assert.equal(await grid.getByRole("textbox").getAttribute("aria-invalid"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await cell(2, 0).innerText(), "1.23");
  // a block copied from a spreadsheet fills cells from the selected one and grows the table
  await page.keyboard.press("Control+End");
  await paste("1\t2\t3\n4\t5\t6\n");
  await status.filter({ hasText: "6 values were pasted into calibration from row 11, pressure. The table grew to 13 rows and 4 columns" }).waitFor();
  assert.match(await grid.locator("caption").innerText(), /^13 rows and 4 columns\./);
  assert.equal(await field("Name of column 3").inputValue(), "column_1");
  await button("Add a row below row 11").click();
  assert.match(await grid.locator("caption").innerText(), /^14 rows and 4 columns\./);
  // each of the three changes is one step of Undo
  for (let k = 0; k < 3; k++) await page.keyboard.press("Control+z");
  assert.match(await grid.locator("caption").innerText(), /^12 rows and 2 columns\./);
  assert.equal(await cell(1, 0).innerText(), "0.86");
  // Ctrl+C copies the selected cell and Ctrl+V puts it into another, with the keys (Firefox fires neither on the grid itself)
  const gridFocused = () => page.waitForFunction(() => document.activeElement?.getAttribute("role") === "grid");
  await cell(1, 0).click();
  await gridFocused();
  await page.keyboard.press("Control+c");
  await gridFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+v");
  await status.filter({ hasText: "One value was pasted into calibration from row 1, pressure." }).waitFor();
  assert.equal(await cell(1, 1).innerText(), "0.86");
  await gridFocused();
  await page.keyboard.press("Control+z");
  assert.equal(await cell(1, 1).innerText(), "22.92");
  say("data grid: a typed cell, a refused cell, a pasted block that grows the table and an added row, each undone by one Undo");
  await field("Unit of column 0").fill("V");
  await field("Unit of column 1").fill("kPa");
  // a file that is not all numbers names the line and the column of the bad cell
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2\n3,oops\n") });
  await alert.waitFor();
  assert.equal(await alert.innerText(), 'bad.csv was not imported. Line 3 of the file, column "b": "oops" is not a number. Only numbers can be imported.');
  say(`CSV import: calibration.csv gives the table "calibration" with voltage and pressure. A bad file says: "${await alert.innerText()}"`);

  // each variable has a page of its own, and Add Variable opens the new one: the card is the one on the page
  const card = () => here.locator("fieldset.item").first();
  for (const [n, name, low, high, unit] of [[0, "offset", "-10", "10", "kPa"], [1, "gain", "0", "100", "kPa/V"]]) {
    await addVariable();
    await field("Name", card(n)).fill(name);
    await field("Lowest value", card(n)).fill(low);
    await field("Highest value", card(n)).fill(high);
    await field("Unit", card(n)).fill(unit);
  }
  assert.equal((await choices(field("Type", card(0)))).length, 11);
  // a name that the engine refuses shows the engine's message next to the name
  await field("Name", card(1)).fill("voltage");
  await card(1).locator(".problems").filter({ hasText: 'Problem: the name "voltage" is used twice' }).waitFor();
  assert.equal(await field("Name", card(1)).getAttribute("aria-invalid"), "true");
  await field("Name", card(1)).fill("gain");
  await card(1).locator(".problems").waitFor({ state: "detached" });
  await shot("03-variables");
  say("variables: offset and gain added with limits and units. A name used twice shows the engine's message at the name");

  await side("Objective").click();
  await field("Unit").fill("kPa^2");
  await unfold("Write the expression from a preset");
  await choose(field("Preset"), "squared-error");
  // the preset offers the names that exist, and starts each need on a name of its own
  assert.deepEqual(await choices(field("Measured values (data column)")), ["voltage", "pressure"]);
  assert.deepEqual(await choices(field("Gain variable")), ["offset", "gain"]);
  assert.deepEqual([await chosen(field("Offset variable")), await chosen(field("Gain variable"))], ["offset", "gain"]);
  await choose(field("Measured values (data column)"), "pressure");
  // a choice works from the keyboard too: the arrow keys move in the open list and Enter picks
  await field("Input values (data column)").focus();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("listbox").waitFor();
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  assert.equal(await chosen(field("Input values (data column)")), "voltage");
  await button("Write the expression").click();
  const squared = "sum((pressure - (offset + gain * voltage)) ** 2)";
  assert.equal(await code(field("Expression")), squared);
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  say(`objective: the squared error preset wrote "${squared}", and the check accepts it`);

  // text outside the language shows its problem next to the field, with the line, and marks the part
  await write(field("Expression"), "sum((pressure - offset)\n  ** )");
  const objectiveProblems = page.locator(".field", { has: field("Expression", page) }).locator(".problems");
  await objectiveProblems.waitFor();
  const languageError = await objectiveProblems.innerText();
  assert.match(languageError, /^Problem on line 2, column \d+: \S/);
  assert.equal(await field("Expression").getAttribute("aria-invalid"), "true");
  assert.ok((await field("Expression").getAttribute("aria-describedby")).split(" ").includes(await objectiveProblems.getAttribute("id")));
  await shot("04-objective-error");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor();
  // a run is refused with the same message while the problem is there, and no worker starts
  const runsBefore = runWorkers;
  // before the click the status already says what to fix, in place of anything a past run found
  await status.filter({ hasText: "Fix Objective to run." }).waitFor();
  assert.equal(await page.locator(".run-status").getAttribute("data-state"), "error");
  await run();
  // the refused run puts the focus in the field with the problem
  await page.waitForFunction(() => document.activeElement?.closest(".field")?.querySelector("label")?.textContent === "Expression");
  await status.filter({ hasText: "Fix Objective to run." }).waitFor();
  assert.equal(runWorkers, runsBefore);
  await write(field("Expression"), squared);
  await objectiveProblems.waitFor({ state: "detached" });
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  say(`language error next to the objective field: "${languageError}"`);

  await side("Solution visualization").click();
  await choose(field("What to draw"), "line");
  await choose(field("Column along the bottom (x)"), "voltage");
  await choose(field("Column up the side (y)"), "pressure");
  await write(field("Expression of the line"), "offset + gain * voltage");

  // test a candidate by hand: the current settings of the example
  await side("Test a candidate").click();
  await field("offset (kPa)").fill("0");
  await field("gain (kPa/V)").fill("24");
  await button("Test This Candidate").click();
  const tested = page.locator(".tested");
  await tested.waitFor();
  const byHand = shown(testCandidate(parseProject(linefit), { offset: 0, gain: 24 }).objective);
  assert.match(await tested.innerText(), new RegExp(`Objective \\(to minimize\\)\\s+${byHand.replace(".", "\\.")} kPa\\^2\\s`));
  await tested.getByRole("img", { name: /^12 data points of pressure/ }).waitFor();
  // a candidate outside the limits is refused with the engine's message
  await field("gain (kPa/V)").fill("500");
  await button("Test This Candidate").click();
  await alert.filter({ hasText: 'Problem: "gain" must be from 0 to 100, got 500' }).waitFor();
  await field("gain (kPa/V)").fill("24");
  await field("Name of the baseline").fill("Current settings");
  await button("Store This Candidate as the Baseline").click();
  await page.getByText("Stored: Current settings, offset = 0, gain = 24.").waitFor();
  // one variable drawn at random in the engine, the other typed
  await field("offset (kPa)").fill("1.5");
  await page.getByRole("button", { name: "Draw gain at random" }).click();
  await page.waitForFunction(() => document.activeElement && [...document.querySelectorAll("input")].some((input) => input.labels?.[0]?.textContent.startsWith("gain") && input.value !== "24"));
  const randomGain = Number((await field("gain (kPa/V)").inputValue()).replaceAll(",", ""));
  assert.ok(randomGain >= 0 && randomGain <= 100, `gain ${randomGain} is within its limits`);
  assert.equal(await field("offset (kPa)").inputValue(), "1.5");
  await button("Test This Candidate").click();
  const mixed = shown(testCandidate(parseProject(linefit), { offset: 1.5, gain: randomGain }).objective);
  await tested.filter({ hasText: `${mixed} kPa^2` }).waitFor();
  say(`one variable drawn and one typed: gain ${shown(randomGain)} with offset 1.5 gives ${mixed} kPa^2, as the engine gives`);
  await field("offset (kPa)").fill("0");
  await field("gain (kPa/V)").fill("24");
  await shot("05-candidate");
  say(`candidate by hand (offset 0, gain 24): objective ${byHand} kPa^2, as the engine gives. Stored as the baseline`);

  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const mine = await result.innerText();
  assert.match(mine, /Baseline: Current settings\s+[\d.]+ kPa\^2\s+Difference from the baseline\s+-[\d.]+ kPa\^2 \([\d.]+% lower\), which is better/);
  assert.ok(mine.includes(`Baseline: Current settings\n${byHand} kPa^2`));
  assert.match(mine, /offset\s+-?[\d.]+\s+kPa\s+gain\s+[\d.]+\s+kPa\/V/);
  await result.getByRole("img", { name: /^12 data points of pressure/ }).waitFor();
  const versus = mine.match(/Difference from the baseline\s+(.*)/)[1];
  await saved();
  // nothing wrote to the project after the run started: what is stored is what the result ran
  await unwritten("My line fit");
  say(`my line fit ran: against the baseline the result is ${versus}`);

  // 9. The knapsack, built from a blank project: a yes or no variable, two presets and two experiments.
  await toList();
  await blank("My knapsack");
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles(csv("items"));
  await field("Unit of column 0").fill("kg");
  await field("Unit of column 1").fill("$");
  await side("Variables").click();
  await addVariable();
  await field("Name", card(0)).fill("take");
  await choose(field("Type", card(0)), "binary");
  await choose(field("Shape", card(0)), "1");
  await field("Number of values", card(0)).fill("20");
  await side("Objective").click();
  await choose(field("Goal"), "max");
  await field("Unit").fill("$");
  await unfold("Write the expression from a preset");
  await choose(field("Preset"), "selected-total");
  await choose(field("Value of each item (data column)"), "value");
  await button("Write the expression").click();
  assert.equal(await codeBecomes(field("Expression"), "sum(value * take)"), "sum(value * take)");
  await side("Constraints").click();
  await unfold("Add a constraint from a preset");
  assert.deepEqual(await choices(field("Preset")), ["Capacity limit", "Largest load of a group at most a limit"]);
  await choose(field("Size of each item (data column)"), "weight");
  await field("Limit").fill("50");
  await button("Add the constraint").click();
  assert.deepEqual(
    [await field("Name", card(0)).inputValue(), await code(field("Left side")), await chosen(field("Comparison")), await code(field("Right side")), await field("Unit", card(0)).inputValue()],
    ["Total weight", "sum(weight * take)", "<=", "50", "kg"],
  );
  await side("Solution visualization").click();
  await choose(field("What to draw"), "selection");
  assert.equal(await chosen(field("Yes or no variable")), "take");
  await choose(field("Column for the size of each item"), "weight");
  // check boxes that were never touched are zeros: nothing taken, then item 4 alone (2 kg, 86 $)
  await side("Test a candidate").click();
  assert.equal(await page.locator("fieldset.checks input").count(), 20);
  await button("Test This Candidate").click();
  await tested.filter({ hasText: /Objective \(to maximize\)\s*0 \$/ }).waitFor();
  await page.locator("fieldset.checks").getByLabel("4", { exact: true }).check();
  await button("Test This Candidate").click();
  await tested.filter({ hasText: /Objective \(to maximize\)\s*86 \$.*Total weight\s*2 kg\s*at most 50 kg\s*Yes/ }).waitFor();
  say('knapsack: the presets wrote "sum(value * take)" and the constraint "Total weight": sum(weight * take) <= 50 kg');

  // the first experiment is the suggestion for yes or no values, which was designed for them, so there is no note
  await side("First setup").click();
  const note = page.getByRole("note");
  assert.equal(await page.locator(".suggested").innerText(), `${METHODS.ga.name} is suggested for this project because it holds yes or no values or whole numbers. You can change it.`);
  assert.equal(await note.count(), 0);
  // a solver that was designed for other values, picked by hand: a calm note, not a warning and not a block, and no longer a suggestion
  await choose(field("Algorithm"), "pso");
  await page.locator(".suggested").waitFor({ state: "detached" });
  assert.equal(
    (await note.innerText()).replace(/\s+/g, " "),
    "Note: Particle Swarm Optimization was designed for decimal numbers. This project has yes or no values, and the solver may still work well on them. " +
    "Solvers designed for every kind of value in this project: Random Search, Genetic Algorithm, Simulated Annealing, Hill Climbing, Tabu Search, Variable Neighborhood Search, Iterated Local Search, Greedy Randomized Adaptive Search Procedure, Ant System, Ant Colony System, MAX-MIN Ant System.",
  );
  assert.equal(await note.getAttribute("class"), "alert alert-neutral ");
  await field("Name of the solver").fill("PSO quick run");
  // a second experiment, as a copy with another solver and one of its settings changed
  await side("Add a solver").click();
  await field("Name of the solver").fill("GA run");
  await choose(field("Algorithm"), "ga");
  await note.waitFor({ state: "detached" });
  // the settings are in plain view, under their heading, and need no click
  await heading("Settings of Genetic Algorithm").waitFor();
  assert.equal(await page.locator(".panel details").count(), 0);
  // a setting whose own name says little has readable words on screen, and the project keeps the names of the file
  assert.deepEqual(await choices(field("Work on")), ["Auto, from the variables", "Codes between 0 and 1", "The values themselves"]);
  await page.getByText("Working on the values themselves changes orderings, selections and yes or no values directly, which suits routes and assignments. Auto chooses the values when every variable is an ordering, a selection or a set of groups, and the codes otherwise.").waitFor();
  assert.equal(await page.getByLabel("space", { exact: true }).count(), 0);
  // a setting is named in words first, with its key of the project file and the exported script beside it
  await page.locator("tr", { has: field("Population size", page) }).locator("code", { hasText: /^pop_size$/ }).waitFor();
  await choose(field("Work on"), "native");
  assert.equal(await chosen(field("Work on")), "native");
  // a changed setting says so in words, with its default, and a setting at its default does not
  // a setting is a row of the table of settings, with its description in the row
  const settingHint = (label) => page.locator("tr", { has: field(label, page) }).locator(".hint").innerText();
  assert.match(await settingHint("Work on"), /Changed: the default is "Auto, from the variables"\.$/);
  assert.doesNotMatch(await settingHint("Population size"), /Changed/);
  await field("Population size").fill("60");
  assert.match(await settingHint("Population size"), /Changed: the default is 100\.$/);
  await button("Reset to Defaults").click();
  assert.doesNotMatch(await settingHint("Population size") + (await settingHint("Work on")), /Changed/);
  assert.equal(await field("Population size").inputValue(), "100");
  await choose(field("Work on"), "native");
  await saved();
  [download] = await Promise.all([page.waitForEvent("download"), button("Download project").click()]);
  assert.deepEqual((await read(download)).experiments[0].settings, { space: "native" });
  await button("Reset to Defaults").click();
  assert.equal(await chosen(field("Work on")), "auto");
  // an empty setting is refused by the engine, with its message at that setting
  await field("Population size").fill("");
  const settingProblems = page.locator("tr", { has: field("Population size", page) }).locator(".problems");
  await settingProblems.filter({ hasText: 'Problem: Genetic Algorithm: "pop_size" must be a whole number from 1 to 1000000' }).waitFor();
  assert.equal(await field("Population size").getAttribute("aria-invalid"), "true");
  await field("Budget (evaluations)").fill("0.5");
  await page.locator(".field", { has: field("Budget (evaluations)", page) }).locator(".problems").filter({ hasText: "must be a positive whole number of evaluations" }).waitFor();
  await field("Budget (evaluations)").fill("20000");
  await field("Population size").fill("50");
  await settingProblems.waitFor({ state: "detached" });
  assert.equal(await solverList.locator(":scope > li > .tree-row > .nav-item").count(), 2);
  assert.match(await page.locator(".output .empty").innerText(), /"GA run" has no result yet/);
  // an experiment asks before it is deleted, and Cancel keeps it
  await button("Delete").click();
  await dialog.getByText('"GA run" will be deleted. This cannot be undone.').waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await solverList.locator(":scope > li > .tree-row > .nav-item").count(), 2);

  await side("PSO quick run").click();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const pso = await result.innerText();
  assert.match(pso, /^Run \d+ · PSO quick run$/m);
  assert.match(pso, /Total weight\s+\d+ kg\s+at most 50 kg\s+(Yes|No, broken)/);
  assert.match(pso, /randomized solver \(Particle Swarm Optimization\)/);
  await result.getByRole("img", { name: /^\d+ of 20 items are chosen: positions [\d, ]+\.$/ }).waitFor();
  await side("GA run").click();
  await run();
  await status.filter({ hasText: "Run finished. Best feasible solution found." }).waitFor();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const ga = await result.innerText();
  assert.match(ga, /^Run \d+ · GA run$/m);
  assert.match(ga, /randomized solver \(Genetic Algorithm\) with a recorded seed \(base seed 1\)\./);
  const weight = ga.match(/Total weight\s+(\d+ kg)\s+at most 50 kg\s+Yes/)[1];
  assert.ok(Number.parseInt(weight) <= 50 && Number.parseInt(weight) > 30);
  const value = ga.match(/Objective \(maximized\)\s+(\d+ \$)/)[1];
  // each experiment keeps its own result
  await side("PSO quick run").click();
  await openResult();
  assert.equal(await result.innerText(), pso);
  await shot("06-knapsack-experiments");
  say(`knapsack ran twice. GA run: ${value} with total weight ${weight} of at most 50 kg. PSO quick run keeps its own result, with the note that the solver was designed for other values and may still work well`);

  // Run again with a new seed belongs to the experiment: it moves the seed and adds a run to that experiment only
  await side("GA run").click();
  await openResult();
  await button("Run again with a new seed").click();
  await status.filter({ hasText: "Run finished." }).waitFor();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const again2 = await result.innerText();
  assert.match(again2, /randomized solver \(Genetic Algorithm\) with a recorded seed \(base seed 2\)\./);
  assert.equal((await result.innerText()).includes(EARLIER), false);
  await side("GA run").click();
  assert.equal(await field("Seed").inputValue(), "2");
  // an edit after the run is said next to the summary of the run and next to the result, and the result stays as it was
  await field("Budget (evaluations)").fill("30000");
  await page.locator(".panel .alert", { hasText: EARLIER }).waitFor();
  await openResult();
  await result.getByText(EARLIER).waitFor();
  assert.match(await result.innerText(), /Evaluations\s+20,000 of 20,000/);
  await side("GA run").click();
  await field("Budget (evaluations)").fill("20000");
  await page.locator(".panel .alert", { hasText: EARLIER }).waitFor({ state: "detached" });
  await openResult();
  assert.equal((await result.innerText()).includes(EARLIER), false);
  await saved();
  await shot("07-ga-result");
  say("run again with a new seed: the GA run now has seed 2. An edit after a run is noted next to the result");

  // The status line belongs to the experiment it shows. Another experiment never takes over the outcome of a run.
  const statusText = () => status.innerText();
  await side("PSO quick run").click();
  await status.filter({ hasText: /^Ready\. Last run: / }).waitFor();
  assert.doesNotMatch(await statusText(), /^Run finished/);
  await side("GA run").click();
  // back on the experiment whose run ended last: its own outcome again
  await status.filter({ hasText: /^Run finished\. Best feasible solution found\. Objective .+\.$/ }).waitFor();
  // a copy has no result and says so, in the status line and under its setup
  await button("Duplicate").click();
  await field("Name of the solver").waitFor();
  assert.equal(await field("Name of the solver").inputValue(), "GA run copy");
  await status.filter({ hasText: /^Ready\. No runs yet\.$/ }).waitFor();
  assert.match(await page.locator(".output .empty").innerText(), /"GA run copy" has no result yet/);
  // a run that ends while another experiment is shown is said as the run of its own experiment
  await run();
  await side("PSO quick run").click();
  await status.filter({ hasText: /^Ready\. Last run: .*\. The run of "GA run copy" has finished\.$/ }).waitFor();
  // the page shown stays: the run's page does not open when the run ends elsewhere
  assert.equal(await page.locator("#panel-heading").innerText(), "Solver");
  await openResult();
  assert.equal(await result.innerText(), pso);
  await side("GA run copy").click();
  await latest.waitFor();
  await button("Delete").click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await side("GA run copy").waitFor({ state: "detached" });
  say("status: an experiment shows only its own run and result, a copy says \"Ready. No runs yet.\", and a run that ends elsewhere is named with its experiment");

  // A run is added only when it finishes: a cancelled run leaves the newest result as it was.
  await side("GA run").click();
  await openResult();
  const keptResult = await result.innerText();
  await side("GA run").click();
  await field("Budget (evaluations)").fill("2000000000");
  await run();
  await button("Cancel").click();
  await status.filter({ hasText: "Run cancelled. Nothing was kept from it. The earlier result is kept." }).waitFor();
  await field("Budget (evaluations)").fill("20000");
  await page.locator(".panel .alert", { hasText: EARLIER }).waitFor({ state: "detached" });
  assert.equal(await field("Seed").inputValue(), "2");
  await openResult();
  assert.equal(await result.innerText(), keptResult);
  await saved();
  say("a cancelled run keeps the earlier result");

  // The runs of the solver: both runs are kept, newest first, as links on its page (owner decision 54), and each opens in full
  await side("GA run").click();
  const ownRuns = here.locator("table.rows tbody tr");
  await ownRuns.first().waitFor();
  assert.equal(await ownRuns.count(), 2);
  const runNames = (await ownRuns.locator("th").allInnerTexts()).map((t) => t.trim());
  assert.ok(runNames.every((t) => /^Run \d+$/.test(t)), String(runNames));
  const [newerRun, olderRun] = runNames.map((t) => Number(t.slice(4)));
  assert.ok(newerRun > olderRun, "newest first");
  await shot("07b-solver-runs");
  await ownRuns.nth(1).locator("th > .btn").click();
  await result.getByText("recorded seed (base seed 1)").waitFor();
  assert.match(await result.innerText(), /^Run \d+ · GA run$/m);
  assert.match(await result.innerText(), /recorded seed \(base seed 1\)\./);
  // pinned, the run says so in the tree and in the list of its solver, and stays pinned when it is opened again
  await button("Pin").click();
  await button("Unpin").waitFor();
  await side(`Run ${olderRun} ·`).locator(".pinned").waitFor();
  // deleting a run, a pinned one too, happens at once, and Undo puts it back as it was (decision 72)
  const pinnedResult = await result.innerText();
  await button("Delete this run").click();
  await status.filter({ hasText: new RegExp(`^Run ${olderRun} · GA run was deleted\\.$`) }).waitFor();
  assert.equal(await side(`Run ${olderRun} ·`).count(), 0);
  await page.locator(".runbar .run-status").getByRole("button", { name: "Undo", exact: true }).click();
  await status.filter({ hasText: `Run ${olderRun} · GA run is back.` }).waitFor();
  await side(`Run ${olderRun} ·`).locator(".pinned").waitFor();
  await side(`Run ${olderRun} ·`).click();
  assert.equal(await result.innerText(), pinnedResult, "the same run, with its number, its pin and its result");
  await side("GA run").click();
  // a pinned run is listed first (decision 77)
  assert.match(await ownRuns.nth(0).innerText(), new RegExp(`^Run ${olderRun}[\\s\\S]*pinned`));
  await ownRuns.nth(0).locator("th > .btn").click();
  await button("Unpin").waitFor();
  // deleted again, it waits under Recently Deleted of the Runs page until the project is left, and Restore puts it back (decision 73)
  await button("Delete this run").click();
  await status.filter({ hasText: new RegExp(`^Run ${olderRun} · GA run was deleted\\.$`) }).waitFor();
  await side("Runs").click();
  const bin = page.locator(".recently-deleted");
  await bin.locator("summary").filter({ hasText: "Recently Deleted (1)" }).click();
  await bin.getByRole("button", { name: `Restore Run ${olderRun} · GA run`, exact: true }).click();
  await status.filter({ hasText: `Run ${olderRun} · GA run is back.` }).waitFor();
  await bin.waitFor({ state: "detached" });
  await side(`Run ${olderRun} ·`).locator(".pinned").waitFor();
  await side(`Run ${olderRun} ·`).click();
  assert.equal(await result.innerText(), pinnedResult, "Restore puts back the same run as Undo");
  await button("Unpin").waitFor();

  // The population explorer: the members of the picked run, one at a time, by button and by keyboard
  const population = page.locator(".population");
  await population.getByRole("heading", { name: `Population at the end of run ${olderRun}` }).waitFor();
  const memberRows = population.locator(".members-list tbody tr");
  const memberCount = await memberRows.count();
  assert.ok(memberCount > 1, `${memberCount} members`);
  const memberHeading = () => population.locator("#member-heading").innerText();
  assert.match(await memberHeading(), /^Member \d+ \(1 of \d+ in this order\)$/);
  assert.match(await memberRows.nth(0).innerText(), /^Member \d+\s+0\s/);
  await population.getByRole("button", { name: "Next", exact: true }).click();
  assert.match(await memberHeading(), /\(2 of/);
  await page.keyboard.press("ArrowDown");
  assert.match(await memberHeading(), /\(3 of/);
  await page.keyboard.press("ArrowLeft");
  assert.match(await memberHeading(), /\(2 of/);
  // the constraint of the knapsack, for the member shown, from the run's own definition
  await population.locator(".member").getByText("Total weight").waitFor();
  assert.match(await population.locator(".member").innerText(), /Show the codes[\s\S]*Total weight/);
  // sorted by objective, the first row has the best objective (maximized here)
  await population.getByRole("button", { name: "Objective", exact: true }).click();
  await population.getByRole("button", { name: "Objective", exact: true }).click();
  const memberObjectives = (await memberRows.allInnerTexts()).map((t) => Number(t.split("	")[2]));
  assert.ok(memberObjectives.every((v, k) => k === 0 || Number.isNaN(v) || v <= memberObjectives[k - 1]), String(memberObjectives.slice(0, 5)));
  await shot("07c-population");
  await button("Unpin").click();
  await button("Pin").waitFor();
  await side("GA run").click();
  await ownRuns.nth(0).locator("th > .btn").click();
  await result.getByText("recorded seed (base seed 2)").waitFor();
  assert.equal(await result.innerText(), keptResult);
  say(`the two runs of the GA run are listed on its page and open in full, a run can be pinned, and the explorer steps through ${memberCount} members by button and by keyboard, with each member's constraint`);

  // The limits of a list in pairs, and a baseline that no longer fits after the shape of its variable changed.
  await toList();
  await blank("Limits in pairs");
  await side("Variables").click();
  await addVariable();
  await side("Objective").click();
  await write(field("Expression"), "x * x");
  await side("Test a candidate").click();
  await field("x").fill("0.5");
  await button("Store This Candidate as the Baseline").click();
  await page.getByText("Stored: Current solution, x = 0.5.").waitFor();
  await side("Variables").click();
  await openItem(0);
  await choose(field("Shape"), "1");
  await status.filter({ hasText: /^The baseline "Current solution" has 1 value, and x now has \d+ values\./ }).waitFor();
  // the page of the variable says so at once, with the step that fixes it and a way to the page that holds the baseline (F56)
  const staleNote = here.locator(".alert", { hasText: 'The baseline "Current solution" no longer fits the variables' });
  await staleNote.getByRole("button", { name: "Remove Baseline" }).waitFor();
  await staleNote.getByRole("button", { name: "Open Test a Candidate" }).waitFor();
  // the status line offers the same step
  await page.locator(".run-status").getByRole("button", { name: "Remove Baseline" }).waitFor();  await choose(field("Limits"), "each");
  const lowest = (i) => field(`Lowest value of x[${i}]`), highest = (i) => field(`Highest value of x[${i}]`);
  assert.deepEqual([await lowest(2).inputValue(), await highest(2).inputValue()], ["0", "1"]);
  // two values pasted into three rows: the rows that were filled and the one that was not are named
  await lowest(0).focus();
  await paste("0.1\n0.2");
  await page.getByText("Pasted 2 values into x[0] to x[1]. x[2] was not changed.").waitFor();
  assert.deepEqual([await lowest(0).inputValue(), await lowest(1).inputValue(), await lowest(2).inputValue()], ["0.1", "0.2", "0"]);
  // a pair the wrong way round is named by its place
  await lowest(2).fill("5");
  await page.locator(".bounds .problems").getByText("x[2]: the lowest value 5 is above the highest value 1.").waitFor();
  await lowest(2).fill("0.3");
  await page.locator(".bounds .problems").waitFor({ state: "detached" });
  await side("Objective").click();
  await write(field("Expression"), "sum(x * x)");
  // the run is refused because of the baseline, which is named, and the part that holds it is shown
  await status.filter({ hasText: /^Fix the baseline "Current solution" to run\. It no longer fits the variables/ }).waitFor();
  // the status line offers the same step
  await page.locator(".run-status").getByRole("button", { name: "Remove Baseline" }).waitFor();
  const refusedForBaseline = runWorkers;
  await page.waitForTimeout(700); // the check of the project as it is now answers. Before that, the run worker is the one that refuses
  await run();
  await heading("Test a Candidate").waitFor();
  await page.getByText("The variables changed after this baseline was stored").waitFor();
  assert.equal(runWorkers, refusedForBaseline);
  await button("Remove the Baseline").click();
  await status.filter({ hasText: "The baseline was removed." }).waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  assert.match(await result.innerText(), /x\s+\[0\.1\d*, 0\.2\d*, 0\.3\d*\]/);
  say("limits in pairs: a grid with a row for each value, a paste names the rows it filled, a reversed pair is named by its place, and a baseline of an earlier shape is named, refuses the run and can be removed");

  // A tensor (decision 48): a shape of three axes, one cell edited in the table at a chosen position, then used by position in the objective.
  await toList();
  await blank("Tensor");
  await side("Data").click();
  await button("Add Tensor").click();
  await field("Tensor name").fill("c");
  await field("Shape").fill("2, 2, 3");
  await button("Change Shape").click();
  await status.filter({ hasText: "The shape of c changed from 2 by 2 by 2 to 2 by 2 by 3." }).waitFor();
  await field("Position on axis 0").fill("1");
  await page.getByText("The grid shows c[1]").waitFor();
  await page.locator("#grid-0-1-2").click();
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  // the size of a table of the tensor comes from its shape, so the grid has no buttons to add rows or columns
  assert.equal(await here.getByRole("button", { name: /^Add a (row|column)/ }).count(), 0);
  await side("Data").click();
  assert.match(await here.locator("table.rows tbody").innerText(), /c\s+Tensor\s+2 by 2 by 3 values/);
  await addVariable();
  await side("Objective").click();
  await write(field("Expression"), "x * x + c[1, 1, 2] + c[0, 1, 2]");
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  assert.match(await result.innerText(), /Objective \(minimized\)\s+5(\.0+\d*)?\s/);
  say("tensor: c of 2 by 2 by 3 values, c[1, 1, 2] = 5 typed in the table c[1], and x * x + c[1, 1, 2] + c[0, 1, 2] ran to about 5");

  // A variable of three axes (decision 71): its sizes typed as 2 x 3 x 4, read by position in the objective, and its values
  // on the run's page one table at a time, as the page of a tensor shows them.
  await addVariable();
  await choose(field("Shape"), "3");
  await field("Sizes of the axes").fill("2 x 3 x 4");
  await side("Variables").click();
  assert.match(await here.locator("table.rows tbody").innerText(), /x2\s+Real\s+2 by 3 by 4\s+0 to 1/);
  await side("Objective").click();
  await write(field("Expression"), "x * x + c[1, 1, 2] + c[0, 1, 2] + x2[1, 2, 3] + ops.sum(x2[0]) * 0.001");
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  assert.match(await result.innerText(), /x2\s+2 by 3 by 4 values, shown below one table at a time/);
  await result.getByRole("heading", { name: "Values of x2" }).waitFor();
  await field("Position on axis 0", result).fill("1");
  await result.getByText("The grid shows x2[1]: axis 1 down the rows and axis 2 across the columns.").waitFor();
  assert.equal(await result.getByRole("group", { name: "Values of x2[1]" }).locator("tbody tr").count(), 3);
  say("variable of three axes: x2 of 2 x 3 x 4 typed under Shape, read as x2[1, 2, 3] and ops.sum(x2[0]) in the objective, and its table x2[1] shown on the run's page");

  // A vector and a number (decision 48): each is an item of Data with its own page, and an objective uses both by name.
  await toList();
  await blank("Vector and number");
  await side("Data").click();
  await button("Add Vector").click();
  await field("Vector name").fill("w");
  await page.locator("#grid-0-0-0").click();
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await button("Add a row below row 0").click();
  await page.locator("#grid-0-1-0").click();
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  assert.equal(await button("Add a column after w").count(), 0);
  await side("Data").click();
  await button("Add Number").click();
  await field("Number name").fill("r");
  await field("Value").fill("2");
  await side("Data").click();
  const listed = await here.locator("table.rows tbody").innerText();
  assert.match(listed, /w\s+Vector\s+2 values/);
  assert.match(listed, /r\s+Number\s+2/);
  await addVariable();
  await side("Objective").click();
  await write(field("Expression"), "r * x * x + sum(w)");
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  assert.match(await result.innerText(), /Objective \(minimized\)\s+7(\.0+\d*)?\s/);
  say("vector and number: w = [3, 4] and r = 2 were made on their own pages, and r * x * x + sum(w) ran to about 7");

  // The menu bar: Ctrl+Z undoes exactly one step, Ctrl+Enter runs on the page of a solver, and Project, Run Comparison starts a comparison.
  await side("Data").click();
  await openItem(1);
  await field("Value").fill("5");
  await page.waitForTimeout(1100); // a pause ends the step of typing
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.querySelector(".panel input:not([type=checkbox])[id]") && [...document.querySelectorAll(".panel input")].some((input) => input.labels?.[0]?.textContent.startsWith("Value") && input.value === "2"));
  assert.equal(await field("Number name").inputValue(), "r", "one press undid one step, not the name too");
  const workersBeforeMenu = runWorkers;
  await side("First setup").click();
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+Enter");
  await finished();
  assert.equal(runWorkers, workersBeforeMenu + 1, "Ctrl+Enter started one run");
  await side("Run 2").waitFor();
  await page.getByRole("menubar").getByRole("menuitem", { name: "Project", exact: true }).click();
  await page.getByRole("menuitem", { name: "Run Experiment", exact: true }).click();
  await page.locator('.panel[data-page^="comparison."]').waitFor({ timeout: 120000 });
  await heading("Experiment 1").waitFor();
  // deleting an experiment happens at once, and Undo puts it back under its own number (decision 72)
  await button("Delete This Experiment").click();
  await status.filter({ hasText: "Experiment 1 was deleted." }).waitFor();
  await page.locator(".runbar .run-status").getByRole("button", { name: "Undo", exact: true }).click();
  await status.filter({ hasText: "Experiment 1 is back." }).waitFor();
  await side("Experiment 1").click();
  await heading("Experiment 1").waitFor();
  // and once more from Recently Deleted of the Experiments page (decision 73)
  await button("Delete This Experiment").click();
  await status.filter({ hasText: "Experiment 1 was deleted." }).waitFor();
  await side("Experiments").click();
  await page.locator(".recently-deleted summary").filter({ hasText: "Recently Deleted (1)" }).click();
  await page.locator(".recently-deleted").getByRole("button", { name: "Restore Experiment 1", exact: true }).click();
  await status.filter({ hasText: "Experiment 1 is back." }).waitFor();
  await side("Experiment 1").click();
  await heading("Experiment 1").waitFor();
  say("menu bar: Ctrl+Z undid one step, Ctrl+Enter ran the solver of its page, and Project, Run Comparison ran a comparison and opened it, which was deleted and put back with Undo, and then with Restore from Recently Deleted");  // Vehicle routing, built from a blank project: ordered groups, and the two presets that write helper functions.
  await toList();
  await blank("My routes");
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles(csv("nodes"));
  await field("Unit of column 0", card(0)).fill("km");
  await field("Unit of column 1", card(0)).fill("km");
  // an imported table opens on its own page, and the list of tables takes the next file
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles(csv("customers"));
  await field("Unit of column 0", card(1)).fill("kg");
  await side("Data").click();
  await page.locator("#csv-matrix").setInputFiles(csv("distance"));
  await page.getByText("16 rows and 16 columns.").waitFor();
  await side("Variables").click();
  await addVariable();
  await field("Name", card(0)).fill("routes");
  const kinds = await choices(field("Type", card(0)));
  // a type shows its description under its name
  assert.ok(kinds.some((k) => k.startsWith("Partition\nItems in ordered groups. ")) && kinds.some((k) => k.startsWith("Binary Partition\nItems in groups without order. ")));
  await choose(field("Type", card(0)), "partition");
  await card(0).getByText("For the routes of several vehicles or the jobs on several machines. An ordering of all items is cut into groups by separators, and the order inside a group counts.").waitFor();
  await field("Number of items (n)", card(0)).fill("15");
  await field("Number of groups (k)", card(0)).fill("4");
  await shot("10-ordered-groups-variable");
  await side("Objective").click();
  await field("Unit").fill("km");
  await unfold("Write the expression from a preset");
  await choose(field("Preset"), "routes-length");
  assert.deepEqual([await chosen(field("Ordered groups variable")), await chosen(field("Distance table (matrix)")), await field("Row of the depot").inputValue()], ["routes", "distance", "0"]);
  // a row that the table does not have is refused, and nothing is written
  await field("Row of the depot").fill("16");
  await button("Write the expression").click();
  await alert.filter({ hasText: "The row of the depot must be a whole number from 0 to 15." }).waitFor();
  assert.equal(await code(field("Expression")), "");
  await field("Row of the depot").fill("0");
  await button("Write the expression").click();
  assert.equal(await codeBecomes(field("Expression"), "total_length(routes)"), "total_length(routes)");
  await page.getByText("Added to Functions: route_length, total_length.", { exact: true }).waitFor();
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await shot("11-routes-preset");
  // the functions are ordinary text. One is changed by hand, and the preset then leaves it alone
  await side("Functions").click();
  const helpers = vrp.functions.slice(0, vrp.functions.indexOf("def heaviest_load")).trimEnd() + "\n";
  assert.equal(await code(field("Function definitions")), helpers);
  const own = helpers.replace("total += route_length(g)", "total += 2 * route_length(g)");
  await write(field("Function definitions"), own);
  await side("Objective").click();
  await unfold("Write the expression from a preset");
  await choose(field("Preset"), "routes-length");
  await button("Write the expression").click();
  await page.getByText("Functions already has route_length, total_length, which were kept as they are. Check that they do what this preset expects.", { exact: true }).waitFor();
  await side("Functions").click();
  assert.equal(await code(field("Function definitions")), own);
  await write(field("Function definitions"), helpers);
  await side("Constraints").click();
  await unfold("Add a constraint from a preset");
  await choose(field("Preset"), "largest-load");
  assert.deepEqual([await chosen(field("Ordered groups variable")), await chosen(field("Load of each item (data column)"))], ["routes", "x"]);
  await choose(field("Load of each item (data column)"), "demand");
  await field("Limit").fill("60");
  await button("Add the constraint").click();
  await status.filter({ hasText: "Added to Functions: heaviest_load." }).waitFor();
  assert.deepEqual(
    [await field("Name", card(0)).inputValue(), await code(field("Left side")), await chosen(field("Comparison")), await code(field("Right side")), await field("Unit", card(0)).inputValue()],
    ["Largest load", "heaviest_load(routes)", "<=", "60", "kg"],
  );
  await side("Functions").click();
  // the text the presets wrote is the text of the worked example
  assert.equal(await code(field("Function definitions")), vrp.functions);
  await side("Solution visualization").click();
  assert.ok((await choices(field("What to draw"))).includes("Several routes from one depot"));
  await choose(field("What to draw"), "routes");
  assert.deepEqual(
    [await chosen(field("Ordered groups variable")), await chosen(field("Column with the x position")), await chosen(field("Column with the y position")), await field("Row of the depot").inputValue()],
    ["routes", "x", "y", "0"],
  );
  // a row that the columns do not have shows the engine's message
  await field("Row of the depot").fill("16");
  await page.locator(".problems").filter({ hasText: '"view.depot" must be the row of the depot, a whole number from 0 to 15' }).waitFor();
  await field("Row of the depot").fill("0");
  await here.locator(".problems").waitFor({ state: "detached" });
  await shot("12-routes-drawing-form");
  // the plan of the example, typed by hand, gives the value the engine gives
  await side("Test a candidate").click();
  await page.getByLabel(/^routes/).fill(vrp.baseline.solution.routes.map((group) => group.join(", ")).join("\n"));
  await button("Test This Candidate").click();
  await tested.filter({ hasText: new RegExp(`Objective \\(to minimize\\)\\s*${shown(expected.baseline.objective).replace(".", "\\.")} km`) }).waitFor();
  // ---- figures, start: the optional table of distances of a drawing
  // Without a table the drawing names the stops of each route and gives no length, which could disagree with the result.
  await tested.getByRole("img", { name: /^\d routes from the depot and back\.( Route \d: \d+ stops?, in this order: [\d, ]+\.)+$/ }).waitFor();
  assert.equal(await tested.locator("svg text").filter({ hasText: / km$/ }).count(), 1, "only the bar of the scale has a unit");
  await side("Solution visualization").click();
  assert.equal(await chosen(field("Table of distances")), "");
  assert.deepEqual(await choices(field("Table of distances")), ["None, show no length", "distance"]);
  await choose(field("Table of distances"), "distance");
  await here.locator(".problems").waitFor({ state: "detached" });
  // with the table, the candidate is drawn with the length of each route. This table was imported without a unit, so the number is named as a length.
  const drawnLengths = /^\d routes from the depot and back\.( Route \d: \d+ stops?, length [\d.]+, in this order: [\d, ]+\.)+$/;
  await side("Test a candidate").click();
  await button("Test This Candidate").click();
  await tested.getByRole("img", { name: drawnLengths }).waitFor();
  // ---- figures, end
  // the solver suggested for a blank project with ordered groups, with the same definition as the example, gives the same routes as the engine
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const mineRouted = await result.innerText();
  const forGroups = suggest(vrp.variables);
  assert.equal(forGroups.method, "sa");
  assert.match(mineRouted, new RegExp(`randomized solver \\(${METHODS.sa.name}\\)`));
  const byEngine = runProject(parseProject({ ...vrp, run: { method: forGroups.method, settings: forGroups.settings, budget: forGroups.budget, seed: 1 } }));
  assert.ok(mineRouted.includes(`Objective (minimized)\n${shown(byEngine.best.objective)} km`));
  assert.match(mineRouted, /Largest load\s+\d+ kg\s+at most 60 kg\s+Yes/);
  await result.getByRole("img", { name: drawnLengths }).waitFor();

  // a new name for a matrix, typed key by key: the function that uses the table by its name can follow
  await side("Data").click();
  await openItem(2);
  await field("Table name", card(2)).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("dist", { delay: 30 });
  const tableOffer = card(2).locator(".field", { has: field("Table name", page) }).locator(".hint");
  assert.equal((await tableOffer.innerText()).replace(/\s+/g, " "), "2 places still use the old name distance. Rename there too");
  await button("Rename there too").click();
  await side("Functions").click();
  assert.equal(await code(field("Function definitions")), vrp.functions.replaceAll("distance[", "dist["));
  await side("Functions").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  await side("Objective").click();
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await saved();
  say(`ordered groups from a blank project: the presets wrote "total_length(routes)", the constraint "Largest load": heaviest_load(routes) <= 60 kg, and the three helper functions of the example. A function changed by hand was kept. The run gives ${shown(byEngine.best.objective)} km, as the engine does`);

  // Editing: the suggested solver, Undo, names that are used, and the way back from a run.
  await toList();
  await blank("My edits");
  const suggestion = page.locator(".suggested");
  const setup = page.locator(".runbar .setup");
  const undoButton = page.locator(".run-status").getByRole("button", { name: "Undo", exact: true });
  const redoButton = page.locator(".run-status").getByRole("button", { name: "Redo", exact: true });
  const items = here.locator("fieldset.item");
  const solverOf = (id) => METHODS[id].name;
  // a blank project: its experiment is a suggestion, and says so in plain words, not as a warning
  await side("First setup").click();
  assert.equal(await suggestion.innerText(), `${solverOf("cmaes")} is suggested for this project as a start, and the suggestion will follow the variables you add. You can change it.`);
  assert.equal(await suggestion.getAttribute("class"), "hint suggested");
  assert.equal(await page.locator(".alert").count(), 0);
  await side("Data").click();
  await page.locator("#csv-table").setInputFiles(csv("items"));
  await side("Variables").click();
  await addVariable();
  await side("First setup").click();
  assert.equal(await suggestion.innerText(), `${solverOf("cmaes")} is suggested for this project because it holds only decimal numbers. You can change it.`);
  assert.equal(await chosen(field("Algorithm")), "cmaes");
  assert.equal(await field("Budget (evaluations)").inputValue(), "20,000");
  // an ordering is added: the suggestion changes, the setup takes the name of its new solver, and the status line says so where the variables are edited
  const variableNodes = page.locator(".sidebar .tree > li").nth(1).locator(":scope > ul > li");
  await addVariable();
  await choose(field("Type", card()), "permutation");
  await status.filter({ hasText: `The suggested solver of "CMA-ES 1" is now ${solverOf("ga")}.` }).waitFor();
  assert.equal(await status.getAttribute("aria-live"), "polite");
  assert.match(await setup.innerText(), new RegExp(`^GA 1: ${solverOf("ga")}, 20,000 evaluations, seed 1$`));
  await side("Variables").click();
  await openItem(0);
  await choose(field("Type", card()), "selection");
  await status.filter({ hasText: `The suggested solver of "GA 1" is now ${solverOf("sa")}.` }).waitFor();
  await side("First setup").click();
  assert.equal(await suggestion.innerText(), `${solverOf("sa")} is suggested for this project because its variables are orderings, selections or groups. You can change it.`);
  await saved();
  [download] = await Promise.all([page.waitForEvent("download"), button("Download project").click()]);
  const suggestedFor = suggest([{ type: "selection" }, { type: "permutation" }]);
  const { name: storedName, ...storedRun } = (await read(download)).run;
  assert.deepEqual(storedRun, { method: suggestedFor.method, settings: suggestedFor.settings, budget: 20000, seed: 1 });
  assert.ok(storedName === undefined || storedName === "SA 1", `the stored name of the setup: ${storedName}`);
  await side("Variables").click();
  await openItem(0);
  await choose(field("Type", card()), "real");
  await status.filter({ hasText: `The suggested solver of "SA 1" is now ${solverOf("ga")}.` }).waitFor();
  say(`suggested solver: a blank project starts with ${solverOf("cmaes")}, an ordering beside decimal numbers gives ${solverOf("ga")} on the values themselves, orderings alone give ${solverOf("sa")}, each said in the status line and on the experiment, and the setup is named after its solver`);

  // Remove a variable that nothing uses, on its own page: it goes at once, the list of variables opens, and it comes back with the button and with the keyboard.
  await side("Variables").click();
  await openItem(1);
  await button("Remove variable x2").click();
  assert.equal(await dialog.count(), 0);
  await status.filter({ hasText: `The variable x2 was removed. The suggested solver of "GA 1" is now ${solverOf("cmaes")}.` }).waitFor();
  await page.locator('.panel[data-page="variables"]').waitFor();
  assert.equal(await variableNodes.count(), 1);
  // the message covers no control: it is the status line of the run bar
  assert.equal(await undoButton.evaluate((b) => b.closest(".runbar") !== null && b.closest("[role=status]") === null), true);
  await undoButton.click();
  await status.filter({ hasText: "The last change was undone." }).waitFor();
  assert.equal(await variableNodes.count(), 2);
  assert.match(await setup.innerText(), new RegExp(`^GA 1: ${solverOf("ga")},`));
  // the same button now offers the other way, and still has the focus
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Redo");
  await redoButton.click();
  await status.filter({ hasText: "The change was made again." }).waitFor();
  assert.equal(await variableNodes.count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Undo");
  // the keyboard: Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, while the focus is not in a text field
  await page.keyboard.press("Control+z");
  await variableNodes.nth(1).waitFor();
  await page.keyboard.press("Control+y");
  await variableNodes.nth(1).waitFor({ state: "detached" });
  await page.keyboard.press("Control+z");
  await variableNodes.nth(1).waitFor();
  await page.keyboard.press("Control+Shift+z");
  await variableNodes.nth(1).waitFor({ state: "detached" });
  await page.keyboard.press("Meta+z");
  await variableNodes.nth(1).waitFor();
  // Typing in one field is one step. Inside the field the keys belong to the browser, which undoes the typing and no step of the project.
  await openItem(0);
  await field("Unit", card()).click();
  await page.keyboard.type("kilogram", { delay: 20 });
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  assert.equal(await variableNodes.count(), 2);
  const afterBrowserUndo = await field("Unit", card()).inputValue();
  assert.notEqual(afterBrowserUndo, "kilogram");
  // what the field shows after the browser's undo is what the project holds: the page is drawn again from the project, and says the same
  await side("Objective").click();
  await side("Variables").click();
  await openItem(0);
  assert.equal(await field("Unit", card()).inputValue(), afterBrowserUndo);
  // a pause ends a step: emptying the field is one step, and the word typed after the next pause is another
  await page.waitForTimeout(1100);
  await field("Unit", card()).fill("");
  await page.waitForTimeout(1100);
  await page.keyboard.type("kilogram", { delay: 20 });
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.activeElement.id === "panel-heading");
  assert.equal(await field("Unit", card()).inputValue(), "");
  assert.equal(await variableNodes.count(), 2);
  await page.keyboard.press("Control+y");
  assert.equal(await field("Unit", card()).inputValue(), "kilogram");
  await page.keyboard.press("Control+z");
  assert.equal(await field("Unit", card()).inputValue(), "");
  // the other way round: after the app's undo, Ctrl+Z inside that field is the browser's again, and field and project still agree
  await field("Unit", card()).click();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  const afterBoth = await field("Unit", card()).inputValue();
  assert.equal(await variableNodes.count(), 2);
  await side("Objective").click();
  await side("Variables").click();
  await openItem(0);
  assert.equal(await field("Unit", card()).inputValue(), afterBoth);
  await field("Unit", card()).fill("");
  await side("Variables").click();
  await openItem(1);
  await button("Remove variable x2").click();
  await variableNodes.nth(1).waitFor({ state: "detached" });
  say(`undo: a variable that nothing uses was removed at once from its own page, and came back with the Undo button and with Ctrl+Z. Redo, Ctrl+Y and Ctrl+Shift+Z work. Typing a word in one field is one step, and Ctrl+Z inside the field was left to the browser (the field then held "${afterBrowserUndo}")`);

  // The definition: yes or no values with a limit that is a variable, so that one name holds another.
  await openItem(0);
  await field("Name", card()).fill("weight_limit");
  await field("Highest value", card()).fill("60");
  await addVariable();
  await field("Name", card()).fill("take");
  await choose(field("Type", card()), "binary");
  await status.filter({ hasText: `The suggested solver of "CMA-ES 1" is now ${solverOf("ga")}.` }).waitFor();
  await choose(field("Shape", card()), "1");
  await field("Number of values", card()).fill("20");
  await side("Objective").click();
  await choose(field("Goal"), "max");
  const profit = "sum(value * take) - sum(weight * take) / (1 + weight_limit)  # weight counts a little";
  await write(field("Expression"), profit);
  // each constraint is added from the list of constraints and opens on its own page
  for (const [name, left, right] of [["Total weight", "sum(weight * take)", "weight_limit"], ["Items", "sum(take)", "15"], ["Limit", "weight_limit", "60"]]) {
    await side("Constraints").click();
    await button("Add Constraint").click();
    await field("Name", card()).fill(name);
    await write(field("Left side", card()), left);
    await write(field("Right side", card()), right);
  }
  await saved();
  await side("Constraints").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  await side("First setup").click();
  assert.equal(await suggestion.innerText(), `${solverOf("ga")} is suggested for this project because it holds yes or no values or whole numbers. You can change it.`);
  assert.deepEqual([await field("Mutation step size").inputValue(), await field("Step size damping").inputValue(), await chosen(field("Work on"))], ["0.3", "1", "auto"]);

  // In a narrow window the settings make the form long, and the live view starts far below. A run moves the page to it, under the run bar.
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.querySelector(".output").getBoundingClientRect().top > window.innerHeight), "the live view starts below the window");
  const latestBefore = await latest.count() ? await latest.innerText() : "";
  await run();
  await finished();
  // the page stays on the solver (decision 78): its summary line names the new run, and Run is offered again at once
  await latest.waitFor();
  assert.notEqual(await latest.innerText(), latestBefore, "the summary line shows the new run");
  assert.equal(await result.count(), 0, "the run's own page did not open");
  await button("Run").waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  // Run belongs to the page of a solver (F53): a constraint's page has none, no way back, and no button to a result (decision 78)
  await side("Constraints").click();
  await openItem(2);
  assert.equal(await button("Run").count(), 0);
  assert.equal(await page.getByRole("button", { name: /^Back to / }).count(), 0);
  assert.equal(await button("Show the result").count(), 0);
  await side("First setup").click();
  await openResult();
  const kept = await result.innerText();
  say("A run keeps the page on its solver, with the new run in its summary line and Run offered again, and a constraint's page has no Run, no way back and no button to a result");

  // Remove a column that is used: a dialog names each place, and Cancel has the focus.
  await side("Data").click();
  await openItem(0);
  await button("Remove column weight").click();
  await dialog.getByRole("heading", { name: "Remove the column weight?" }).waitFor();
  assert.deepEqual(await dialog.locator(".uses li").allInnerTexts(), ["The objective uses weight.", 'The constraint "Total weight" uses weight.']);
  assert.equal(await dialog.locator(".uses code").first().innerText(), "weight");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
  // the keys of Undo do nothing behind a dialog
  await page.keyboard.press("Control+z");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await field("Name of column 0").inputValue(), "weight");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Remove column weight");
  await side("Constraints").click();
  await openItem(2);
  assert.equal(await code(field("Right side", card())), "60");
  await side("Data").click();
  await openItem(0);
  // remove anyway: nothing else is changed, and the parts that used the column show their problem
  // with the keyboard: Enter on the button opens the dialog, Tab goes from Cancel to "Remove anyway", Enter removes
  // press on the locator: it waits until the button is ready, so the key is not lost while the page still settles (it failed now and then)
  await button("Remove column weight").press("Enter");
  await dialog.waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Remove anyway");
  await page.keyboard.press("Enter");
  await status.filter({ hasText: "The column weight was removed." }).waitFor();
  assert.equal(await field("Name of column 0").inputValue(), "value");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor();
  await side("Constraints").getByRole("img", { name: "has a problem" }).waitFor();
  await side("Constraints").click();
  await openItem(0);
  assert.match(await card(0).locator(".field", { has: field("Left side", page) }).locator(".problems").innerText(), /The name "weight" is not known/);
  // a run is refused, and says so: the message of the removal does not stand in its way
  const refusedBefore = runWorkers;
  await run();
  await status.filter({ hasText: /Fix (Objective|Constraints) to run\./ }).waitFor();
  assert.equal(await page.locator(".run-status").getAttribute("data-state"), "error");
  assert.equal(runWorkers, refusedBefore);
  await side("Objective").click();
  assert.equal(await code(field("Expression")), profit);
  const missing = await page.locator(".field", { has: field("Expression", page) }).locator(".problems").innerText();
  assert.match(missing, /weight/);
  // the only column that is left cannot be removed, and says why
  await side("Data").click();
  await openItem(0);
  assert.equal(await button("Remove column value").getAttribute("aria-disabled"), "true");
  assert.equal(await button("Remove column value").getAttribute("data-tip"), "A table needs at least one column. Remove the table instead.");
  await button("Remove column value").click({ force: true });
  assert.equal(await field("Name of column 0").inputValue(), "value");
  // undo: the column is back, and the problem marks go. The button went with the message when Run was pressed, so the keyboard is used.
  assert.equal(await undoButton.count(), 0);
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  assert.equal(await field("Name of column 0").inputValue(), "weight");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  await side("Constraints").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  // the run and its result were never part of what Undo takes back
  await side("First setup").click();
  await openResult();
  assert.equal(await result.innerText(), kept);
  say(`a column in use: the dialog listed "The objective uses weight." and 'The constraint "Total weight" uses weight.' with the focus on Cancel. After "Remove anyway" the objective said: "${missing.replace(/\s+/g, " ")}". Undo brought the column back, the marks went, and the result of the run stayed`);

  // A new name, typed key by key: the places that use the old one can follow, and a longer name that holds it is left alone.
  await side("Data").click();
  await openItem(0);
  await field("Name of column 0").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("mass", { delay: 30 });
  const offer = page.locator(".field", { has: field("Name of column 0", page) }).locator(".hint");
  assert.equal((await offer.innerText()).replace(/\s+/g, " "), "2 places still use the old name weight. Rename there too");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor();
  await button("Rename there too").click();
  await offer.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.value), "mass");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  await side("Objective").click();
  const followed = "sum(value * take) - sum(mass * take) / (1 + weight_limit)  # weight counts a little";
  assert.equal(await code(field("Expression")), followed);
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  await side("Constraints").click();
  await openItem(2);
  assert.equal(await code(field("Left side", card())), "weight_limit");
  await side("Constraints").click();
  await openItem(0);
  assert.deepEqual([await code(field("Left side", card(0))), await code(field("Right side", card(0)))], ["sum(mass * take)", "weight_limit"]);
  // the carried name is a step of its own: Ctrl+Z takes it back and leaves the new name of the column, so the old name is missing again
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  assert.equal(await code(field("Left side", card(0))), "sum(weight * take)");
  await side("Objective").getByRole("img", { name: "has a problem" }).waitFor();
  await side("Data").click();
  await openItem(0);
  assert.equal(await field("Name of column 0").inputValue(), "mass");
  await side("Constraints").click();
  await openItem(0);
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+y");
  assert.equal(await code(field("Left side", card(0))), "sum(mass * take)");
  // a variable: its name follows into the expressions, and the variable whose name holds it keeps its own
  await side("Variables").click();
  await openItem(1);
  await field("Name", card(1)).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("pick", { delay: 30 });
  // with the keyboard: the offer is the next stop after the field, and the field has the focus again afterward
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Rename there too");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement.value === "pick");
  await side("Objective").click();
  assert.equal(await code(field("Expression")), followed.replaceAll("take", "pick"));
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  say(`rename: "weight" became "mass" key by key, the line under the field said "2 places still use the old name weight.", and "Rename there too" gave "${followed}" with weight_limit and the comment untouched. A variable followed in the same way`);

  // A function is renamed in the text itself. The calls can follow while the text has the same functions, and nothing is offered after one is deleted.
  await side("Functions").click();
  const defs = "def total(t):\n    return sum(t)\n\ndef twice(t):\n    return 2 * total(t)\n";
  await write(field("Function definitions"), defs);
  await side("Constraints").click();
  await openItem(1);
  await write(field("Left side", card(1)), "twice(pick)");
  await write(field("Right side", card(1)), "30");
  await saved();
  await side("Constraints").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  await side("Functions").click();
  await field("Function definitions").click();
  // the caret goes behind "def total" with the keys, as a person moves it
  await page.keyboard.press("Control+Home");
  for (let n = 0; n < "def total".length; n++) await page.keyboard.press("ArrowRight");
  await page.keyboard.type("_of", { delay: 30 });
  const functionOffer = page.locator(".field", { has: field("Function definitions", page) }).locator(".hint").filter({ hasText: "old name" });
  assert.equal((await functionOffer.innerText()).replace(/\s+/g, " ").trim(), "1 place still uses the old name total. Rename there too");
  await button("Rename there too").click();
  assert.equal(await code(field("Function definitions")), defs.replaceAll("total", "total_of"));
  await functionOffer.waitFor({ state: "detached" });
  await side("Functions").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  // the first function is deleted: the second is now the first in the text, and its name is not offered to the call of the one that is gone
  await page.keyboard.press("Control+Home");
  for (let n = 0; n < 3; n++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Delete");
  assert.equal(await code(field("Function definitions")), "def twice(t):\n    return 2 * total_of(t)\n");
  await page.locator(".field", { has: field("Function definitions", page) }).locator(".problems").filter({ hasText: "total_of" }).waitFor();
  assert.equal(await button("Rename there too").count(), 0);
  // leaving the field and coming back to it changes nothing about that
  await heading("Functions").focus();
  await field("Function definitions").click();
  await page.waitForTimeout(200);
  assert.equal(await button("Rename there too").count(), 0);
  await heading("Functions").focus();
  await page.keyboard.press("Control+z");
  assert.equal(await code(field("Function definitions")), defs.replaceAll("total", "total_of"));
  await side("Functions").getByRole("img", { name: "has a problem" }).waitFor({ state: "detached" });
  say('a function renamed in the text ("total" to "total_of") was followed by its call with "Rename there too". After the first function was deleted, nothing was offered');

  // The user picks a solver: the experiment is theirs from then on, and the variables no longer change it.
  await side("First setup").click();
  await suggestion.waitFor();
  await choose(field("Algorithm"), "de");
  await suggestion.waitFor({ state: "detached" });
  await side("Variables").click();
  await addVariable();
  await choose(field("Type", card(2)), "permutation");
  await page.waitForTimeout(300);
  assert.match(await setup.innerText(), new RegExp(`^DE 1: ${solverOf("de")}, 20,000 evaluations, seed 1$`));
  assert.doesNotMatch(await status.innerText(), /suggested/);
  // an experiment that starts from nothing starts as the suggestion, here for a mix
  await side("Add a solver").click();
  await heading("Solver").waitFor();
  assert.equal(await field("Name of the solver").inputValue(), "GA 1");
  assert.match(await suggestion.innerText(), new RegExp(`^${solverOf("ga")} is suggested for this project because it mixes orderings`));
  assert.equal(await chosen(field("Work on")), "native");
  await saved();
  say(`a solver picked by hand (${solverOf("de")}) stayed when an ordering was added, and a new experiment started from the suggestion for the mix`);

  // Compare: two experiments of the knapsack example and Random Search, five runs each.
  await toList();
  await button("0/1 knapsack").click();
  await heading("0/1 knapsack").waitFor();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  const quick = await result.innerText();
  // a second experiment with another solver and another budget of its own
  await side("Add a solver").click();
  await field("Name of the solver").fill("PSO run");
  await choose(field("Algorithm"), "pso");
  // The example may get another solver, budget or seed later, so nothing below names its numbers: they are read from the example.
  const sack = { name: experimentsOf(parseProject(knapsack))[0].name, solver: METHODS[knapsack.run.method].name, budget: knapsack.run.budget, half: knapsack.run.budget / 2 };
  const commas = (n) => n.toLocaleString("en-US");
  await field("Budget (evaluations)").fill(String(sack.half));
  await side("Compare over many runs").click();
  await heading("Experiments").waitFor();
  await page.locator(".panel .empty").filter({ hasText: "No experiment yet." }).waitFor();
  // the one filled button of this page runs the comparison, in the place of Run (F53)
  assert.deepEqual(await page.locator(".btn-primary").allInnerTexts(), ["Run Experiment"]);
  assert.equal(await field("Runs of each solver").inputValue(), "10");
  // the setups are rows of a list, with Select All and Select None (F54)
  const pick = [page.getByLabel(`${sack.name} (${sack.solver})`), page.getByLabel("PSO run (Particle Swarm Optimization)")];
  await button("Select None").click();
  assert.deepEqual([await pick[0].isChecked(), await pick[1].isChecked()], [false, false]);
  await button("Select All").click();
  assert.deepEqual([await pick[0].isChecked(), await pick[1].isChecked()], [true, true]);
  // different budgets are said plainly, and one budget is set for the comparison
  assert.equal(
    (await page.getByRole("note").innerText()).replace(/\s+/g, " "),
    `Note: the chosen solvers have different budgets (${sack.name}: ${commas(sack.budget)}, PSO run: ${commas(sack.half)}). An experiment gives every run the same number of evaluations, so the budget above is used for all of them.`,
  );
  assert.equal(await field("Budget of every run (evaluations)").inputValue(), commas(sack.budget));
  // the budget field is there also when the chosen solvers agree, filled with their budget (S3.5), and then no note is needed
  // the whole card is the control, so the click goes to the card as a user's would
  await pick[1].locator("xpath=ancestor::label").click();
  assert.equal(await pick[1].isChecked(), false);
  assert.equal(await field("Budget of every run (evaluations)").inputValue(), commas(sack.budget));
  assert.equal(await page.getByRole("note").count(), 0);
  await pick[1].locator("xpath=ancestor::label").click();
  assert.equal(await pick[1].isChecked(), true);
  // a number of runs that cannot be is refused at its field, and the comparison does not start
  await field("Runs of each solver").fill("0");
  await page.locator(".problems").filter({ hasText: "The number of runs must be a whole number from 1 to 100." }).waitFor();
  assert.equal(await button("Run Experiment").getAttribute("aria-disabled"), "true");
  const cores = await page.evaluate(() => navigator.hardwareConcurrency);
  // the app's own rule: one core is left to the page, at most eight workers, and never more than there are runs
  const pool = Math.max(1, Math.min((cores || 2) - 1, 8, 15));
  const runsBeforeCompare = runWorkers;
  // forced, because the button says that it cannot be used
  await button("Run Experiment").click({ force: true });
  await page.waitForTimeout(200);
  assert.equal(runWorkers, runsBeforeCompare);
  // the usual numbers of runs are one click away, and the field takes any other
  await page.getByText("Papers in this field usually report 20 to 30 runs.").waitFor();
  for (const runs of ["30", "20", "10"]) {
    await button(`${runs} runs`).click();
    assert.equal(await field("Runs of each solver").inputValue(), runs);
  }
  await page.getByText(`The runs go on in the background: 2 solvers × 10 runs, ${commas(sack.budget)} evaluations per run, ${commas(20 * sack.budget)} evaluations planned.`).waitFor();
  await field("Runs of each solver").fill("5");
  await page.getByLabel("Add Random Search as a reference").check();
  await page.getByText(`The runs go on in the background: 2 solvers and Random Search × 5 runs, ${commas(sack.budget)} evaluations per run, ${commas(15 * sack.budget)} evaluations planned.`).waitFor();
  await shot("13-compare-form");

  // a comparison that lasts: it shows in the run bar from every part, the page stays in use, and it can be cancelled
  await field("Budget of every run (evaluations)").fill("2000000000");
  await button("Run Experiment").click();
  const comparing = page.locator(".comparing span");
  await comparing.filter({ hasText: "Experiment: 0 of 15 runs done" }).waitFor();
  await page.getByText("The experiment is running. You can keep working in this project.").waitFor();
  await side("Variables").click();
  await heading("Variables").waitFor();
  assert.equal(await comparing.innerText(), "Experiment: 0 of 15 runs done");
  await openItem(0);
  await field("Unit", card(0)).fill("item");
  await saved();
  await field("Unit", card(0)).fill("");
  await button("Show the experiment").click();
  await heading("Experiments").waitFor();
  // the button went away with the part it was on, so the heading of the new part has the focus
  await page.waitForFunction(() => document.activeElement.id === "panel-heading" && document.activeElement.closest('.panel[data-page="comparisons"]'));
  // the browser reports its workers a moment after they start, so the count is given time to arrive, and then it must be exact
  for (let tries = 0; tries < 100 && runWorkers < runsBeforeCompare + pool; tries++) await page.waitForTimeout(100);
  assert.equal(runWorkers, runsBeforeCompare + pool);
  await button("Cancel Experiment").click();
  await page.getByText("Experiment cancelled. Nothing was kept from it.").waitFor();
  await button("Run Experiment").waitFor();
  await page.waitForTimeout(300); // ended workers post nothing more
  assert.equal(await comparing.count(), 0);
  await page.locator(".panel .empty").filter({ hasText: "No experiment yet." }).waitFor();
  say(`a comparison of 15 long runs started in ${pool} workers, showed in the run bar while another part was edited, and was cancelled with nothing kept`);

  // the comparison itself, with a budget of its own
  await field("Budget of every run (evaluations)").fill("5000");
  await button("Run Experiment").click();
  // a comparison that finishes is kept as "Comparison N", and its page opens
  // workers are reported a moment after they start, and a short comparison can end before all of them are counted
  for (let tries = 0; tries < 100 && runWorkers < runsBeforeCompare + 2 * pool; tries++) await page.waitForTimeout(100);
  assert.equal(runWorkers, runsBeforeCompare + 2 * pool);
  const table = page.locator(".comparison table").first();
  await table.locator("tbody tr").first().waitFor();
  // the Solver cell breaks its line before the full name, which only a screen reader reads, so spaces are joined
  const rows = (await table.locator("tbody tr").allInnerTexts()).map((row) => row.split("\t").map((cell) => cell.replace(/\s+/g, " ").trim()));
  // the same runs, done here by the engine: the summary must not depend on how the workers shared them
  const setups = [
    { ...knapsack.run, name: sack.name, budget: 5000 },
    { name: "PSO run", method: "pso", settings: {}, budget: 5000, seed: knapsack.run.seed },
    { name: "Random Search (reference)", method: "random", settings: {}, budget: 5000, seed: knapsack.run.seed },
  ];
  const ran = setups.map((run) => {
    const project = parseProject({ ...knapsack, run });
    return { name: run.name, project, results: [0, 1, 2, 3, 4].map((runIndex) => runProject(project, { runIndex })) };
  });
  const summary = summarize(ran);
  // the knapsack has a reference solution, so the table has the gap of each median to it (S4.1). It is maximized: reference less median.
  const referenceObjective = ran[0].results[0].reference?.objective;
  assert.equal(typeof referenceObjective, "number");
  // the short name of each solver, with its full name for a screen reader (J1.8)
  const solvers = [knapsack.run.method, "pso", "random"].map((id) => `${SOLVER_SHORT[id][0]} (${METHODS[id].name})`);
  // the descriptive statistics of F31: best, median, mean, sample standard deviation, worst and the quartiles, over the feasible runs
  assert.deepEqual(rows, summary.experiments.map((e, n) => {
    const finals = ran[n].results.filter((r) => r.best.feasible).map((r) => r.best.objective);
    const mean = finals.reduce((a, b) => a + b, 0) / finals.length;
    const sd = finals.length > 1 ? Math.sqrt(finals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (finals.length - 1)) : undefined;
    return [
      e.name, solvers[n], `${e.feasibleRuns} of 5`,
      // the budget of every run is said once, in the words above the table
      e.evaluations.usedMin === e.evaluations.usedMax ? e.evaluations.usedMax.toLocaleString("en-US") : `${e.evaluations.usedMin.toLocaleString("en-US")} to ${e.evaluations.usedMax.toLocaleString("en-US")}`,
      ...(e.objective
        ? [shown(e.objective.best), shown(e.objective.median), shown(mean), sd === undefined ? "One run" : shown(sd), shown(Math.min(...finals)), `${shown(e.objective.q1)} to ${shown(e.objective.q3)}`, shown(referenceObjective - e.objective.median)]
        : ["No numbers, because no run was counted"]),
    ];
  }));
  // the unit is said once, in the headings of the columns of values, and those columns and their headings end at the end (owner feedback F63)
  assert.deepEqual((await table.locator("thead th").allInnerTexts()).map((h) => h.trim()), ["Solver", "Algorithm", "Feasible runs", "Evaluations used", "Best ($)", "Median ($)", "Mean ($)", "Standard deviation ($)", "Worst ($)", "First to third quartile ($)", "Gap to reference ($)"]);
  assert.deepEqual(await table.locator("thead th").evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).textAlign)), ["start", "start", ...Array(9).fill("end")]);
  // "More digits" shows every digit of each value (S3.4), and goes back
  await page.getByLabel("More digits").check();
  assert.equal((await table.locator("tbody tr").first().innerText()).split("\t")[5].trim(), String(summary.experiments[0].objective.median));
  await page.getByLabel("More digits").uncheck();
  // the experiments stay in the order of the project, whatever their numbers are
  assert.deepEqual(rows.map((row) => row[0]), [sack.name, "PSO run", "Random Search (reference)"]);
  assert.ok(summary.experiments.some((e) => e.feasibleRuns > 0 && e.objective));
  assert.match(await page.locator("#comparison-words").innerText(), /^Every solver was run 5 times, each run with its own seed and with 5,000 evaluations\. The objective is maximized, in \$\. The median, the quartiles and the best value, the mean, the standard deviation and the worst value are over the counted runs only \(feasible, with a finite objective value\)/);
  await page.getByText("These numbers only describe the runs, and the conclusion is the reader's.").waitFor();
  // four charts, one in view at a time, drawn as the report draws them (owner, 2026-12-06): the convergence first
  const chartNames = ["Convergence", "Box Plot", "Mean and Deviation", "Distribution"];
  for (const name of chartNames) await page.getByRole("radio", { name }).waitFor({ state: "attached" });
  assert.equal(await page.locator(".comparison .drawing-box svg").count(), 1);
  assert.equal(await page.locator(".comparison .drawing-box").first().getAttribute("tabindex"), "0");
  // the box plot names every solver with a counted run, with its count, in its description
  await page.getByText("Box Plot", { exact: true }).click();
  const drawn = summary.experiments.filter((e) => e.values.length > 0);
  for (const e of drawn) {
    await page.locator(".comparison").getByRole("img", { name: new RegExp(`${e.name.replace(/[()]/g, "\\$&")}: ${e.values.length} counted runs?, lowest `) }).waitFor();
  }
  // knapsack values are positive, so the log scale is offered, here and for the downloads
  await page.getByLabel("Log scale").waitFor();
  await page.getByText("Convergence", { exact: true }).click();
  // nothing outside the closed fold of statistical tests judges: no winner, no ranking, no test
  const judging = /winner|best solver|significan|p-value|\branking|\branked|statistical test|outperform/i;
  const fold = page.locator(".comparison details").filter({ has: page.locator("summary", { hasText: "Statistical Tests" }) });
  assert.equal(await fold.count(), 1);
  assert.equal(await fold.evaluate((d) => d.open), false);
  // read as the page shows it, with only the fold of the tests taken out of view for the moment
  assert.doesNotMatch(await fold.evaluate((d) => {
    d.hidden = true;
    const shownText = document.body.innerText;
    d.hidden = false;
    return shownText;
  }), judging);
  // opened, it holds the Wilcoxon rank-sum test of each solver against the one with the best median, as export/stats.ts computes it
  await fold.locator("summary").click();
  const rankTests = testsOf(summary);
  const testRows = (await fold.locator("tbody tr").allInnerTexts()).map((row) => row.split("\t").map((cell) => cell.trim()));
  assert.deepEqual(testRows, summary.experiments.map((e, n) => {
    const t = rankTests.tests[n];
    return [e.name, String(e.values.length), ...(n === rankTests.best ? ["The solver every other is tested against"] : [shown(t.u), Number.isNaN(t.p) ? "None (all values equal)" : t.p.toPrecision(3), METHOD_WORDS[t.method]])];
  }));
  await fold.getByText(P_VALUE_WORDS).waitFor();
  await fold.locator("summary").click();
  assert.equal(await page.locator(".comparison table .holds, .comparison table strong, .comparison table mark").count(), 0);
  // every seed is on record
  await page.getByText("What ran: the solvers and the seeds").click();
  const seeds = (await page.locator(".comparison .disclosure").filter({ hasText: "What ran: the solvers and the seeds" }).locator("tbody tr").first().innerText()).split("\t").at(-1).trim();
  assert.equal(seeds, [0, 1, 2, 3, 4].map((runIndex) => deriveSeed(knapsack.run.seed, runIndex)).join(", "));
  await shot("14-compare-summary");
  const compared = await table.innerText();
  // the experiments kept their own budgets
  await side("PSO run").click();
  assert.equal(await field("Budget (evaluations)").inputValue(), commas(sack.half));
  // an edit of a compared experiment is said next to the summary, and going back takes the note away
  await field("Seed").fill("5");
  await side("Experiment 1").click();
  await page.locator(".comparison").getByText("has changed since this experiment").waitFor();
  assert.equal(await table.innerText(), compared);
  await side("PSO run").click();
  await field("Seed").fill(String(knapsack.run.seed));
  await side("Experiment 1").click();
  await table.waitFor();
  assert.equal(await page.locator(".comparison").getByText("has changed since this experiment").count(), 0);
  await saved();
  say(`comparison of ${rows.length} experiments with 5 runs each: ${rows.map((row) => `${row[0]} ${row[2]} feasible, median ${row[5]}`).join("; ")}. No judging word on the page, the order is the user's, and an edit afterwards is noted`);

  // Share: every download of the result and of the comparison.
  const text = async (download) => readFile(await download.path(), "utf8");
  const save = async (name, within = page) => {
    try {
      const started = Date.now();
      // a PNG of 300 dpi takes long to encode on a slow machine without a GPU (CI), so the wait is long and a slow one is said
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), within.getByRole("button", { name, exact: true }).click()]);
      if (Date.now() - started > 5000) say(`${name}: the download took ${((Date.now() - started) / 1000).toFixed(1)} s`);
      return download;
    } catch (error) {
      // say what the page said instead of a download, for a failure on a machine that cannot be watched (CI)
      const said = await page.locator('[role=alert], [role=status], .error').allTextContents().catch(() => []);
      // each step of a PNG made from an SVG, timed, to find the one that never ends
      const steps = await page.evaluate(async () => {
        const out = [];
        const step = async (what, work) => {
          const started = performance.now();
          try { out.push(`${what}: ${await Promise.race([work(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 15 s")), 15000))])} in ${Math.round(performance.now() - started)} ms`); }
          catch (e) { out.push(`${what}: ${e.message}`); }
        };
        const font = performance.getEntriesByType("resource").map((r) => r.name).find((n) => /dejavu.*\.woff/.test(n));
        let data = "";
        await step(`fetch of the font ${font}`, async () => {
          const blob = await (await fetch(font)).blob();
          data = await new Promise((yes, no) => { const r = new FileReader(); r.onload = () => yes(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
          return blob.size;
        });
        await step("decode of an SVG with the font inside", async () => {
          const withFont = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="300"><style>@font-face{font-family:"DejaVu Sans";src:url(${data}) format("woff")}</style><text x="10" y="20" font-family="DejaVu Sans">x</text></svg>`;
          const i = new Image(); i.src = URL.createObjectURL(new Blob([withFont], { type: "image/svg+xml" })); await i.decode(); return i.naturalWidth;
        });
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="300"><rect width="440" height="300" fill="#fff"/><text x="10" y="20">x</text></svg>';
        const image = new Image();
        await step("decode of a plain SVG", async () => { image.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); await image.decode(); return image.naturalWidth; });
        const canvas = document.createElement("canvas");
        canvas.width = 1528; canvas.height = 5000;
        await step("drawImage", async () => { canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height); return "drawn"; });
        await step("toBlob of 1528 by 5000", () => new Promise((yes) => canvas.toBlob((b) => yes(b ? b.size : "null"), "image/png")));
        return out;
      }).catch((e) => [`the steps failed: ${e.message}`]);
      // a download that starts 2 s after the click, outside its user activation, as the PNG does after its work
      const late = await Promise.all([
        page.waitForEvent("download", { timeout: 15000 }).then(() => "came", () => "never came"),
        page.evaluate(async () => {
          await new Promise((yes) => setTimeout(yes, 2000));
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob(["x"], { type: "text/plain" }));
          link.download = "late.txt";
          link.click();
          return navigator.userActivation?.isActive;
        }),
      ]);
      steps.push(`a late download of a small file ${late[0]} (user activation ${late[1]})`);
      // the same steps as pngOf (web/src/share.ts) on the real SVG of this button, when it has one
      const svgName = name.replace("(PNG)", "(SVG)");
      if (svgName !== name && await within.getByRole("button", { name: svgName, exact: true }).count()) {
        const [svgDownload] = await Promise.all([page.waitForEvent("download"), within.getByRole("button", { name: svgName, exact: true }).click()]);
        const source = await readFile(await svgDownload.path(), "utf8");
        steps.push(...await page.evaluate(async ({ source, font }) => {
          const out = [];
          const step = async (what, work) => {
            const started = performance.now();
            try { out.push(`${what}: ${await Promise.race([work(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 20 s")), 20000))])} in ${Math.round(performance.now() - started)} ms`); }
            catch (e) { out.push(`${what}: ${e.message}`); }
          };
          const [, width, height] = source.match(/ width="([\d.]+)" height="([\d.]+)"/);
          const scale = 300 / 72 / 1.2;
          let data = "";
          await step("the font as data", async () => {
            const blob = await (await fetch(font)).blob();
            data = await new Promise((yes) => { const r = new FileReader(); r.onload = () => yes(r.result); r.readAsDataURL(blob); });
            return data.length;
          });
          const svg = source.replace(/^(<svg[^>]*>)/, `$1<style>@font-face{font-family:"DejaVu Sans";src:url(${data}) format("woff")}</style>`);
          const image = new Image();
          await step(`decode of the real SVG, ${width} by ${height}, ${svg.length} characters`, async () => { image.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); await image.decode(); return image.naturalWidth; });
          const canvas = document.createElement("canvas");
          canvas.width = Number(width) * scale; canvas.height = Number(height) * scale;
          await step(`drawImage on ${canvas.width} by ${canvas.height}`, async () => { canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height); return "drawn"; });
          await step("toBlob", () => new Promise((yes) => canvas.toBlob((b) => yes(b ? b.size : "null"), "image/png")));
          return out;
        }, { source, font: performance === undefined ? "" : await page.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name).find((n) => /dejavu.*\.woff/.test(n))) }).catch((e) => [`the real steps failed: ${e.message}`]));
      }
      throw new Error(`${name}: no download. The page said: ${JSON.stringify(said.filter(Boolean))}. Steps: ${steps.join("; ")}`, { cause: error });
    }
  };
  // the two most used files are next to the result
  await side("First setup").click();
  await openResult();
  assert.equal(await result.innerText(), quick);
  download = await save("Download the report");
  assert.equal(download.suggestedFilename(), `0-1-knapsack-${sack.name.replaceAll(" ", "-")}-report.html`);
  await button("All downloads").click();
  await page.locator('.panel[data-page="share"]').waitFor();
  await page.waitForFunction(() => document.activeElement.id === "panel-heading" && document.activeElement.closest('.panel[data-page="share"]'));
  // and from the summary of a comparison in the same way, with the keyboard
  await side("Experiment 1").click();
  await button("All Downloads").focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement.id === "panel-heading" && document.activeElement.closest('.panel[data-page="share"]'));
  // Run is on the pages of solvers only (F53)
  assert.deepEqual(await page.locator(".btn-primary").allInnerTexts(), []);
  assert.equal(await chosen(field("Result to share")), "");
  // each thing that leaves the browser says whether it is of the project as it is now
  await page.getByText(`Current definition: nothing has changed since the run of "${sack.name}".`).waitFor();
  await page.getByText("Current definition: nothing has changed since the experiment.").waitFor();
  // a new seed alone is no change of the run's definition, as on the rest of the app, while the experiment, which ran from the seeds, notes it
  await side("First setup").click();
  await field("Seed").fill("77");
  await side("Export and share").click();
  await page.locator(".select-value", { hasText: `${sack.name} (current definition)` }).waitFor();
  await page.locator(".alert").filter({ hasText: "Earlier definition: the project or a solver has changed since the experiment." }).waitFor();
  // after a change of the budget, the list and a callout say that the result is of an earlier definition, and so does the comparison, each on its own
  await side("First setup").click();
  await field("Budget (evaluations)").fill(String(sack.budget + 1));
  await side("Export and share").click();
  await page.locator(".select-value", { hasText: `${sack.name} (earlier definition)` }).waitFor();
  await page.locator(".alert").filter({ hasText: `Earlier definition: the project or a solver has changed since the run of "${sack.name}".` }).waitFor();
  await page.locator(".alert").filter({ hasText: "Earlier definition: the project or a solver has changed since the experiment." }).waitFor();
  await button("Return to the run").click();
  await page.locator('.panel[data-page^="run."]').waitFor();
  // the button opens the run that was shared. Its setup is the node above it.
  await side("First setup").click();
  await field("Seed").fill(String(knapsack.run.seed));
  await field("Budget (evaluations)").fill(String(sack.budget));
  await side("Export and share").click();
  await page.locator(".select-value", { hasText: `${sack.name} (current definition)` }).waitFor();
  await page.getByText("Current definition: nothing has changed since the experiment.").waitFor();
  await shot("15-share");
  const objectiveShown = Number(quick.match(/Objective \(maximized\)\s+(\S+)/)[1]);
  const resultOnScreen = { used: Number(quick.match(/Evaluations\s+([\d,]+) of/)[1].replaceAll(",", "")) };
  assert.match(quick, /Best feasible solution found\./);

  download = await save("Python Script (.py)");
  assert.equal(download.suggestedFilename(), `0-1-knapsack-${sack.name.replaceAll(" ", "-")}.py`);
  const script = await text(download);
  assert.match(script, /^# Exported from YPEA Studio \d+\.\d+\.\d+\. Tested with ypea \d+\.\d+\.\d+, which needs Python 3\.10 or newer\.\n/);
  assert.ok(script.includes("import ypea") && script.includes(`# In the app it gave the objective value ${objectiveShown} after ${resultOnScreen.used} evaluations.`));

  download = await save("Report (.html)");
  const report = await text(download);
  assert.match(report, /^<!doctype html>\n<html lang="en">/);
  assert.equal(report.match(/<html/g).length, 1);
  assert.doesNotMatch(report, /<script|<link|<img|src=|url\(/i);
  assert.ok(report.includes("<h1>0/1 knapsack</h1>") && report.includes("<h2>Experiment</h2>") && report.includes("Random Search (reference)"));
  // without the comparison, when the user says so
  await page.getByLabel("Include the experiment in the report and in the result file").uncheck();
  assert.equal((await text(await save("Report (.html)"))).includes("<h2>Experiment</h2>"), false);
  await page.getByLabel("Include the experiment in the report and in the result file").check();
  // printing: the report opens in a tab of its own, where the print command of the browser prints it
  const [tab] = await Promise.all([context.waitForEvent("page"), button("Open the report to print").click()]);
  await tab.waitForURL(/^blob:/);
  await tab.getByRole("heading", { name: "0/1 knapsack", exact: true }).waitFor();
  assert.equal(await tab.locator("script").count(), 0);
  await tab.close();

  download = await save("Result (JSON)");
  assert.equal(download.suggestedFilename(), `0-1-knapsack-${sack.name.replaceAll(" ", "-")}-result.json`);
  const resultFile = JSON.parse(await text(download));
  assert.deepEqual([resultFile.format, resultFile.version, resultFile.experiment, resultFile.result.best.objective], ["ypea-studio-result", 1, sack.name, objectiveShown]);
  assert.equal(resultFile.comparison.experiments.length, 3);
  assert.equal(parseResultFile(resultFile).project.name, "0/1 knapsack");
  download = await save("Solution (CSV)");
  assert.equal(download.suggestedFilename(), `0-1-knapsack-${sack.name.replaceAll(" ", "-")}-solution.csv`);
  const solutionRows = (await text(download)).trimEnd().split("\r\n");
  assert.deepEqual([solutionRows[0], solutionRows.length], ["variable,position,value,unit", 21]);
  assert.deepEqual(solutionRows.slice(1).map((row) => Number(row.split(",")[2])), resultFile.result.best.solution.take);
  download = await save("History of the run (CSV)");
  const historyRows = (await text(download)).trimEnd().split("\r\n");
  assert.deepEqual([historyRows[0], historyRows.length, historyRows.at(-1)], ["evaluations,best_value,feasible", 101, `${sack.budget},${objectiveShown},yes`]);
  download = await save("Summary (CSV)");
  assert.equal(download.suggestedFilename(), "0-1-knapsack-experiment-1.csv");
  const summaryRows = (await text(download)).trimEnd().split("\r\n");
  assert.equal(summaryRows[0], "experiment,solver,runs,feasible_runs,budget,evaluations_used_min,evaluations_used_max,median,first_quartile,third_quartile,best,unit,mean,standard_deviation,worst,counted_runs,reference,median_gap_to_reference");
  assert.deepEqual(summaryRows.slice(1).map((row) => row.split(",").slice(0, 5).join(",")), summary.experiments.map((e) => `${e.name},${e.method},5,${e.feasibleRuns},5000`));
  // every run of the experiment, one per row (S3.2)
  download = await save("Runs (CSV)");
  assert.equal(download.suggestedFilename(), "0-1-knapsack-experiment-1-runs.csv");
  const runRows = (await text(download)).trimEnd().split("\r\n");
  assert.equal(runRows[0], "solver,algorithm,run_index,base_seed,seed,objective,unit,feasible,counted,evaluations");
  assert.deepEqual(runRows.slice(1).map((row) => row.split(",").slice(4, 6).map(Number)), ran.flatMap((e) => e.results.map((r) => [r.seed.run, r.best.objective])));
  // the report and the Python script of the experiment (S3.1)
  download = await save("Report of This Experiment (HTML)");
  assert.equal(download.suggestedFilename(), "0-1-knapsack-experiment-1-report.html");
  const experimentReport = await text(download);
  assert.doesNotMatch(experimentReport, /<script|<link|<img|src=|url\(/i);
  assert.ok(experimentReport.includes("<h2>What Ran</h2>") && experimentReport.includes("Statistical tests") && experimentReport.includes("Random Search (reference)"));
  download = await save("Python Script");
  assert.equal(download.suggestedFilename(), "0-1-knapsack-experiment-1.py");
  const experimentScript = await text(download);
  assert.ok(experimentScript.includes("ypea.derive_seed(base_seed, run_index)") && experimentScript.includes("import matplotlib"));

  // charts: an SVG file that needs no page, and a PNG picture of it
  const png = async (download) => {
    const bytes = await readFile(await download.path());
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // 300 dots per inch, for a paper: 11,811 dots per meter in a pHYs chunk right after the header
    assert.equal(bytes.toString("latin1", 37, 41), "pHYs");
    assert.deepEqual([bytes.readUInt32BE(41), bytes.readUInt32BE(45), bytes[49]], [11811, 11811, 1]);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes.length];
  };
  for (const [name, file, words, height] of [
    // a history has a legend, and so 38 more in height, when a part of its line is not a result
    ["History chart", `0-1-knapsack-${sack.name.replaceAll(" ", "-")}-history`, /<title id="history-title">Best value against evaluations<\/title><desc id="history-desc">The best value went from /, [294]],
    ["Solution visualization", `0-1-knapsack-${sack.name.replaceAll(" ", "-")}-drawing`, /<title id="drawing-title">Chosen items<\/title><desc id="drawing-desc">\d+ of 20 items are chosen: positions /, [268]],
    ["All Charts", "0-1-knapsack-experiment-1-charts", /<title id="comparison-title">Charts of an experiment<\/title><desc id="comparison-desc">[^<]+/, undefined],
  ]) {
    download = await save(`${name} (SVG)`);
    assert.equal(download.suggestedFilename(), `${file}.svg`);
    const svg = await text(download);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 440 \d+" width="440" height="\d+" role="img" aria-labelledby="[a-z]+-title [a-z]+-desc" font-size="12" font-family="[^"]+"><title /);
    assert.match(svg, words);
    // its own background right after its title and its description, every color written out, and nothing that points outside the file
    assert.match(svg, /<\/desc><rect width="440" height="\d+" fill="#ffffff"\/>/);
    assert.doesNotMatch(svg, /var\(|<script|href=|class=|<style|style=|currentColor/);
    const tall = Number(svg.match(/ height="(\d+)"/)[1]);
    if (height) assert.ok(height.includes(tall), `${name}: a height of ${tall}`);
    // the file stands on its own: a browser draws it as a picture, with the size it names
    assert.deepEqual(await page.evaluate(async (source) => {
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, svg), [440, tall]);
    // shortcut: Chrome on GitHub's Linux runners never starts this download, though each step of it works there (LIMITATIONS.md); Chrome on Windows checks it before every publish
    if (process.env.CI && BROWSER_NAME === "Chrome") {
      say(`SKIPPED: ${name} (PNG) on CI in Chrome`);
      continue;
    }
    download = await save(`${name} (PNG)`);
    assert.equal(download.suggestedFilename(), `${file}.png`);
    const [wide, high, size] = await png(download);
    // 300 dpi at the figure's true size: a unit of the picture is 1/1.2 pt, as in the script's matplotlib figures (decision 56)
    assert.deepEqual([wide, high], [Math.floor((440 * 300) / 72 / 1.2), Math.floor((tall * 300) / 72 / 1.2)]);
    assert.ok(size > 3000, `${name}: a picture of ${size} bytes is empty`);
  }
  await page.getByText("Pictures are saved in the light theme, whatever theme the app has").waitFor();
  assert.equal(await alert.count(), 0);
  say("share: the Python script, the report with and without the comparison, the report in a tab for printing, the result as JSON, three CSV files, and the history chart, the drawing and the comparison charts as SVG and PNG all hold what they should");

  // the downloaded script, run in real Python with the pinned ypea, gives the result of the screen
  const python = [new URL("../../.venv/Scripts/python.exe", import.meta.url), new URL("../../.venv/bin/python", import.meta.url)].map(fileURLToPath).find(existsSync);
  const pinned = python && spawnSync(python, ["-c", "import ypea; print(ypea.__version__)"], { encoding: "utf8" });
  if (!python) say("SKIPPED: the downloaded script was not run in Python, because the project has no .venv folder");
  else if (pinned.status !== 0 || pinned.stdout.trim() !== YPEA_TESTED) say(`SKIPPED: the downloaded script was not run in Python, because the .venv does not hold ypea ${YPEA_TESTED}`);
  else {
    const ran = spawnSync(python, ["-"], { input: script, encoding: "utf8", env: { ...process.env, YPEA_STUDIO_JSON: "1", PYTHONIOENCODING: "utf-8" } });
    assert.equal(ran.status, 0, ran.stderr);
    const lines = ran.stdout.trimEnd().split(/\r?\n/), inPython = JSON.parse(lines.at(-1));
    assert.equal(lines[0], "Best feasible solution found");
    assert.equal(inPython.best.obj_value, objectiveShown);
    assert.equal(inPython.best.obj_value, resultFile.result.best.objective);
    assert.equal(inPython.nfe, resultFile.result.evaluations.used);
    assert.deepEqual(inPython.best.position, resultFile.result.best.codes);
    assert.deepEqual(inPython.best.solution.take, resultFile.result.best.solution.take);
    assert.deepEqual(inPython.trace.nfe, resultFile.result.trace.nfe);
    say(`the downloaded script ran in Python with ypea ${YPEA_TESTED}: objective ${inPython.best.obj_value} after ${inPython.nfe} evaluations, the same solution and the same improvements as on screen`);
  }

  // the project with its results, opened as a new project the way a colleague would open it
  // its label says what it holds: every run kept in this browser, and the newest comparison
  const withResults = page.getByRole("button", { name: /^Project with Results \(\.ypea\.json, \d+ runs?, 1 experiment\)$/ });
  const runsSaid = Number((await withResults.innerText()).match(/(\d+) runs?/)[1]);
  download = (await Promise.all([page.waitForEvent("download"), withResults.click()]))[0];
  assert.equal(download.suggestedFilename(), "0-1-knapsack-with-results.ypea.json");
  const shared = await read(download);
  assert.ok(runsSaid >= 1);
  assert.deepEqual([shared.format, shared.version, shared.projects.length, shared.results.map((r) => r.experiment), shared.comparisons.length], ["ypea-studio-projects", 1, 1, Array(runsSaid).fill(""), 1]);
  assert.equal(parseProject(shared.projects[0]).name, "0/1 knapsack");
  assert.equal(shared.projects[0].results, undefined);
  // the plain project file still holds the definition only
  assert.equal((await read(await save("Project (.ypea.json)"))).format, "ypea-studio-project");
  await toList();
  await projectFile.setInputFiles({ name: "shared.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...shared, projects: [{ ...shared.projects[0], name: "Shared knapsack" }] })) });
  await heading("Shared knapsack").waitFor();
  const workersBeforeShared = runWorkers;
  await openResult();
  assert.equal(await result.innerText(), quick);
  await side("Experiment 1").click();
  assert.equal(await table.innerText(), compared);
  assert.equal(await page.locator(".comparison").getByText("has changed since this experiment").count(), 0);
  assert.equal(runWorkers, workersBeforeShared);
  // a file whose results were tampered with is refused as a whole
  await toList();
  const tampered = structuredClone(shared);
  tampered.comparisons[0].experiments[0].results[1].seed.run = 1;
  await projectFile.setInputFiles({ name: "tampered.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(tampered)) });
  await alert.filter({ hasText: "This file holds an experiment that cannot be read." }).waitFor();
  // two more than before the redesign: the projects of the vector and the number, and of the tensor
  assert.equal(await page.locator(".projects > .project").count(), 16);
  await fromList("Shared knapsack");
  say("a project downloaded with its results opens as a new project with the same result and the same comparison, without a run. A file with a changed seed is refused");

  // The result that is not feasible: the difference from the baseline, and no "better" or "worse".
  await toList();
  await projectFile.setInputFiles({ name: "overloaded.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...vrp, name: "Overloaded routes", constraints: [{ ...vrp.constraints[0], right: "20" }] })) });
  await heading("Overloaded routes").waitFor();
  await run();
  await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Run finished"));
  await openResult(); // the page stays on the solver after a run (decision 78)
  const overloaded = await result.innerText();
  assert.match(overloaded, /No feasible solution found\./);
  assert.match(overloaded, /Difference from the baseline\s+-?[\d.]+ km \([\d.]+% (lower|higher)\)\n/);
  assert.doesNotMatch(overloaded, /which is (better|worse)/);
  // and its history says that its values are not results, with the whole line dashed
  assert.match(overloaded, /No candidate was feasible during this run\. The whole line is dashed: its values belong to candidates that break a constraint, and they are not results\./);
  // one line only, in the muted color and dashed, and the legend under the chart names it
  const historyLines = await result.locator("figure").last().locator("path").evaluateAll((paths) => paths.map((path) => [path.getAttribute("class"), path.getAttribute("d").length > 0, getComputedStyle(path).strokeDasharray]));
  assert.deepEqual(historyLines.map((line) => [line[0], line[1]]), [["fig-stroke-muted", true]]);
  assert.notEqual(historyLines[0][2], "none");
  assert.equal(await result.locator("figure").last().locator("text").filter({ hasText: "Not a result: breaks a constraint" }).count(), 1);
  await shot("16-not-feasible-result");
  say(`a result that is not feasible: "${overloaded.match(/Difference from the baseline\s+(.*)/)[1]}" with no verdict, and a dashed history that says its values are not results`);

  // Constraints: a breach in the same words on screen and in the report, the list of tolerances, and a constraint that is off.
  const overloadedProject = { ...vrp, name: "Overloaded routes", constraints: [{ ...vrp.constraints[0], right: "20" }] };
  const heavy = runProject(parseProject(structuredClone(overloadedProject))).best.checks[0];
  assert.match(breach(heavy), /^Over by [\d.]+ kg \([\d.]+% of the limit\)$/);
  /** The cells of the row of one constraint, in a result or in a test. */
  const cells = async (name, within = result) =>
    (await within.locator("table.constraints tbody tr").filter({ has: page.getByRole("rowheader", { name, exact: true }) }).locator("th, td").allInnerTexts()).map((cell) => cell.trim());
  assert.deepEqual(await cells("Heaviest load"), ["Heaviest load", `${shown(heavy.left)} kg`, "at most 20 kg", "No, broken", breach(heavy)]);
  let reported = await text(await save("Download the report"));
  assert.ok(reported.includes(`<td class="broken">No, broken</td><td>${breach(heavy)}</td>`), "the report says the breach in the words of the screen");

  // an "equal to" constraint is exact at first, and the list writes the two plain fields of the project file
  /** The second constraint as the downloaded project file holds it. The file must be one the engine accepts. */
  const second = async () => {
    const file = await read((await Promise.all([page.waitForEvent("download"), button("Download project").click()]))[0]);
    parseProject(structuredClone(file));
    return file.constraints[1];
  };
  const described = (box) => box.evaluate((element) => element.getAttribute("aria-describedby").split(" ").map((id) => document.getElementById(id).textContent).join(" "));
  const near = { name: "Near one", left: "1", op: "==", right: "1.0005" };
  await side("Constraints").click();
  await button("Add Constraint").click();
  await field("Name", card(1)).fill(near.name);
  await write(field("Left side", card(1)), near.left);
  await write(field("Right side", card(1)), near.right);
  assert.equal(await field("Tolerance").count(), 0, "only an equal to constraint has a tolerance");
  await choose(field("Comparison", card(1)), "==");
  const tolerance = field("Tolerance");
  assert.equal(await chosen(tolerance), "exact");
  assert.deepEqual(await choices(tolerance), ["Exact", "Within 0.1% of the right side", "Within 1% of the right side", "Within a fixed amount", "Both, typed by hand"]);
  assert.deepEqual(await second(), near);
  await choose(tolerance, "0.001");
  assert.deepEqual(await second(), { ...near, relative_tolerance: 0.001 });
  // a percentage of a right side of 0 allows nothing: said in general, and as a note when the right side is plainly 0
  assert.equal(await described(tolerance), "A percentage of the right side adds nothing when the right side is 0.");
  await write(field("Right side", card(1)), "0");
  assert.equal(await described(tolerance), "Note: the right side is 0, so a percentage of it allows no difference at all. Use a fixed amount instead.");
  await write(field("Right side", card(1)), near.right);
  assert.equal(await described(tolerance), "A percentage of the right side adds nothing when the right side is 0.");
  // a fixed amount: the choice stays while its field is empty, so a number can be typed, deleted and typed again
  await choose(tolerance, "fixed");
  assert.deepEqual([await chosen(tolerance), await field("Fixed amount").inputValue()], ["fixed", ""]);
  assert.deepEqual(await second(), near);
  await field("Fixed amount").fill("0.5");
  await field("Fixed amount").fill("");
  assert.equal(await chosen(tolerance), "fixed");
  await field("Fixed amount").fill("0.25");
  assert.deepEqual(await second(), { ...near, tolerance: 0.25 });
  // a choice from the list is a step that Undo takes back
  await choose(tolerance, "0.01");
  assert.deepEqual(await second(), { ...near, relative_tolerance: 0.01 });
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  await status.filter({ hasText: "The last change was undone." }).waitFor();
  assert.deepEqual([await chosen(tolerance), await field("Fixed amount").inputValue()], ["fixed", "0.25"]);
  // both numbers typed by hand, with the exact rule and both values in words
  await choose(tolerance, "both");
  await field("Fraction").fill("0.02");
  assert.deepEqual(await second(), { ...near, tolerance: 0.25, relative_tolerance: 0.02 });
  const rule = ruleWords({ op: "==", tolerance: 0.25, relativeTolerance: 0.02 });
  assert.equal(rule, "The two sides may differ by 0.25 plus 2% of the size of the right side (tolerance 0.25, relative tolerance 0.02)");
  assert.equal(await card(1).locator("p.hint").filter({ hasText: "The rule:" }).innerText(), `${rule}. The rule: abs(left - right) <= tolerance + relative_tolerance * abs(right).`);
  // numbers that fit no entry of the list read as typed by hand when the part is shown again
  await side("Objective").click();
  await side("Constraints").click();
  await openItem(1);
  assert.equal(await chosen(field("Tolerance")), "both");
  // the test of a candidate says the rule in the same words
  await side("Test a candidate").click();
  await button("Fill From the Baseline").click();
  await tested.waitFor();
  assert.deepEqual(await cells(near.name, tested), [near.name, "1", `equal to 1.0005. ${rule}`, "Yes", "None"]);
  // another comparison has no tolerance: both fields leave the file, which the engine would otherwise refuse
  await side("Constraints").click();
  await openItem(1);
  await choose(field("Comparison", card(1)), "<=");
  assert.equal(await field("Tolerance").count(), 0);
  await write(field("Right side", card(1)), "0.5");
  const loose = { ...near, op: "<=", right: "0.5" };
  assert.deepEqual(await second(), loose);
  await page.waitForTimeout(700); // the check of the project answers
  assert.equal(await side("Constraints").getByRole("img", { name: "has a problem" }).count(), 0);

  // a constraint is turned off without removing it: said in words at the constraint and in the sidebar, and one step for Undo
  const on = field("Enabled", card(1));
  const sideWords = async () => (await side("Constraints").innerText()).replace(/\s+/g, " ").trim();
  assert.equal(await sideWords(), "Constraints 2");
  await on.uncheck();
  await card(1).locator("legend").filter({ hasText: /^Constraint, at most \(off, not checked\)$/ }).waitFor({ state: "attached" });
  assert.equal(await card(1).locator(".item-title").innerText(), "Constraint, at most (off, not checked)");
  assert.equal(await sideWords(), "Constraints 2, 1 off");
  assert.deepEqual(await second(), { ...loose, enabled: false });
  // with the keyboard, from the check box itself
  await on.focus();
  await page.keyboard.press("Control+z");
  await status.filter({ hasText: "The last change was undone." }).waitFor();
  assert.deepEqual([await on.isChecked(), await sideWords(), await card(1).locator(".item-title").innerText()], [true, "Constraints 2", "Constraint, at most"]);
  assert.deepEqual(await second(), loose);
  await page.keyboard.press("Control+y");
  await status.filter({ hasText: "The change was made again." }).waitFor();
  assert.deepEqual([await on.isChecked(), await sideWords()], [false, "Constraints 2, 1 off"]);
  // the test of a candidate shows both sides of it and no verdict, and names it
  await side("Test a candidate").click();
  await button("Test This Candidate").click();
  await tested.filter({ hasText: "Off, not checked" }).waitFor();
  assert.deepEqual(await cells(near.name, tested), [near.name, "1", "at most 0.5", "Off, not checked", ""]);
  assert.match(await tested.innerText(), /Not checked: one constraint was turned off in this test \("Near one"\)\. The test does not say whether it holds\./);
  assert.match(await tested.innerText(), /Constraints\s+(1 of 1 broken\.|Every constraint that is on holds\.)/);
  // and so does the result of a run, in the words of the report
  await run();
  await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Run finished"));
  await openResult(); // the page stays on the solver after a run (decision 78)
  await result.filter({ hasText: "Not checked:" }).waitFor();
  const partly = runProject(parseProject({ ...structuredClone(overloadedProject), constraints: [overloadedProject.constraints[0], { ...loose, enabled: false }] })).best.checks;
  assert.deepEqual(partly.map((check) => check.applied), [true, false]);
  assert.deepEqual(await cells("Heaviest load"), ["Heaviest load", `${shown(partly[0].left)} kg`, "at most 20 kg", "No, broken", breach(partly[0])]);
  assert.deepEqual(await cells(near.name), [near.name, "1", "at most 0.5", "Off, not checked", ""]);
  const notChecked = 'one constraint was turned off in this run ("Near one"). The result does not say whether it holds.';
  assert.ok((await result.innerText()).includes(`Not checked: ${notChecked}`));
  reported = await text(await save("Download the report"));
  assert.ok(reported.replaceAll("&quot;", '"').replaceAll("&#34;", '"').includes(`<strong>Not checked:</strong> ${notChecked}`), "the report names the constraint that was off in the words of the screen");
  assert.ok(reported.includes(`<td class="off">Off, not checked</td><td></td>`) && reported.includes(`<td>${breach(partly[0])}</td>`));
  // a constraint that is off still uses its names: removing a variable it names asks first
  await side("Variables").click();
  await addVariable();
  await side("Constraints").click();
  await openItem(1);
  await write(field("Left side", card(1)), "x");
  await side("Variables").click();
  await openItem(1);
  await button("Remove variable x").click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /The constraint "Near one" uses x\./);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  // the variable stays, on its own page
  say(`constraints: "${breach(partly[0])}" on screen and in the report, the list of tolerances writes "tolerance" and "relative_tolerance" and both leave the file with "==", a right side of 0 is noted, and a constraint that is off stays, is named in the test, the result and the report, and still counts as a use of its names`);

  // 10. Code that takes too long is stopped, by ending its worker.
  await toList();
  await fromList("Long benchmark");
  await side("Functions").click();
  await write(field("Function definitions"), "def slow(a):\n    s = 0\n    for i in range(1000000000000):\n        s += 1\n    return s\n");
  await side("Objective").click();
  await write(field("Expression"), "sum(x ** 2) + slow(x)");
  await side("Test a candidate").click();
  const helpersBefore = helpWorkers;
  await button("Fill With a Random Candidate").click();
  await alert.filter({ hasText: "This takes too long, so it was stopped after 5 seconds." }).waitFor({ timeout: 20000 });
  assert.ok(helpWorkers >= helpersBefore + 2);
  // the page is still alive
  await side("Objective").click();
  await write(field("Expression"), "sum(x ** 2)");
  await saved();
  say(`a loop over a huge range: "${await status.innerText()}"`);

  // 11. A hard reload (no cache): the projects come first, and every result is still there.
  await toList();
  if (process.env.BROWSER === "firefox" || process.env.BROWSER === "webkit") {
    await page.reload(); // only Chromium can be told to skip its cache, so this is a plain reload
  } else {
    const cdp = await context.newCDPSession(page);
    await Promise.all([page.waitForEvent("load"), cdp.send("Page.reload", { ignoreCache: true })]);
  }
  await heading("Your Projects").waitFor();
  assert.equal(await page.locator("main h2").first().innerText(), "Your Projects");
  // the theme chosen at the start is still applied after the reload
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  assert.equal(await page.locator(".projects > .project").count(), 17, (await page.locator(".projects > .project").allInnerTexts()).map((t) => t.split("\n")[0]).join(" | "));
  await button("New Blank Project").waitFor();
  await fromList("Benchmark functions");
  await openResult();
  const again = await result.innerText();
  assert.equal(again, first);
  // a result of an earlier visit is not a run that just finished
  assert.equal(await status.innerText(), "Ready. Last run: Best feasible solution found.");
  await toList();
  await fromList("Long benchmark");
  await openSetup();
  await page.waitForTimeout(300);
  assert.equal(await result.count(), 0);
  assert.equal(await latest.count(), 0);
  // the projects built by hand are there as they were left
  await toList();
  // still what its result ran, in the store and then on screen
  await unwritten("My line fit");
  await fromList("My line fit");
  await openResult();
  assert.equal(await result.innerText(), mine);
  await side("Objective").click();
  assert.equal(await code(field("Expression")), squared);
  await side("Data").click();
  await openItem(0);
  assert.deepEqual([await field("Unit of column 0").inputValue(), await field("Unit of column 1").inputValue()], ["V", "kPa"]);
  await toList();
  await fromList("My knapsack");
  await openResult();
  assert.equal(await result.innerText(), pso);
  await side("GA run").click();
  assert.equal(await field("Population size").inputValue(), "50");
  assert.equal(await field("Seed").inputValue(), "2");
  await openResult();
  assert.equal(await result.innerText(), again2);
  // the comparison is still there, with the definition it ran, and so is the note when the project has changed since
  await toList();
  await fromList("0/1 knapsack");
  await side("Experiment 1").click();
  assert.equal(await page.locator(".comparison table").first().innerText(), compared);
  assert.equal(await page.locator(".comparison").getByText("has changed since this experiment").count(), 0);
  await side("Objective").click();
  await write(field("Expression"), "sum(value * take) + 0");
  await side("Experiment 1").click();
  await page.locator(".comparison").getByText("has changed since this experiment").waitFor();
  assert.equal(await page.locator(".comparison table").first().innerText(), compared);
  await saved();
  await toList();
  await fromList("My knapsack");
  await side("GA run").click();
  // the downloaded file carries both experiments, and no results
  [download] = await Promise.all([page.waitForEvent("download"), button("Download project").click()]);
  const file = await read(download);
  assert.deepEqual(file.run, { method: "pso", settings: {}, budget: 20000, seed: 1, name: "PSO quick run" });
  assert.deepEqual(file.experiments, [{ id: "e2", name: "GA run", method: "ga", settings: { pop_size: 50 }, budget: 20000, seed: 2 }]);
  assert.equal(parseProject(file).name, "My knapsack");

  // what is the user's own and what still is a suggestion are both as they were left
  await toList();
  // a new name given in the list of projects keeps what is still a suggestion
  await button("Rename My edits").click();
  await field("Project name", dialog).fill("My edits, renamed");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await opener("My edits, renamed").waitFor();
  await fromList("My edits, renamed");
  // the history of edits belongs to one visit: after a reload there is nothing to undo
  await side("Variables").click();
  await page.locator("#panel-heading").focus();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  assert.equal(await variableNodes.count(), 3);
  assert.equal(await page.locator(".run-status").getByRole("button", { name: /^(Undo|Redo)$/ }).count(), 0);
  await side("First setup").click();
  assert.equal(await chosen(field("Algorithm")), "de");
  assert.equal(await page.locator(".suggested").count(), 0);
  await side("GA 1").click();
  assert.match(await page.locator(".suggested").innerText(), /because it mixes orderings/);
  await side("Variables").click();
  await openItem(2);
  await button("Remove variable x").click();
  await status.filter({ hasText: 'The variable x was removed. The suggested settings of "GA 1" changed with the variables.' }).waitFor();
  await side("First setup").click();
  assert.equal(await chosen(field("Algorithm")), "de");
  await side("GA 1").click();
  assert.equal(await page.locator(".suggested").innerText(), `${METHODS.ga.name} is suggested for this project because it holds yes or no values or whole numbers. You can change it.`);
  assert.equal(await chosen(field("Work on")), "auto");
  // the first experiment is deleted: the next one takes its place, and is still the suggestion
  await side("First setup").click();
  await button("Delete").click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  // a deleted setup leaves its page, and the list of solvers opens with the focus on its heading
  await page.locator('.panel[data-page="solvers"]').waitFor();
  assert.equal(await solverList.locator(":scope > li > .tree-row > .nav-item").count(), 1);
  // deleting an experiment starts the history again, so the removal of the variable before it can no longer be undone
  await page.waitForFunction(() => document.activeElement.id === "panel-heading");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  assert.equal(await solverList.locator(":scope > li > .tree-row > .nav-item").count(), 1);
  assert.equal(await variableNodes.count(), 2);
  await side("First setup").click();
  assert.equal(await field("Name of the solver").inputValue(), "GA 1");
  await page.locator(".suggested").waitFor();
  // and the experiment that moved up still follows the variables
  await addVariable();
  await choose(field("Type", card(2)), "permutation");
  await status.filter({ hasText: 'The suggested settings of "GA 1" changed with the variables.' }).waitFor();
  await saved();
  await shot("08-after-reload");
  say("after a hard reload: 16 projects listed first, an experiment changed by hand stays as it is while one that is still a suggestion follows the variables, also after the project was renamed in the list and after the first experiment was deleted, the history of edits starts again, the benchmark result is unchanged, the cancelled run has none, both built projects are as they were left, each experiment of the knapsack keeps its own result, and the stored comparison is there and notes a later edit");

  // An application is fetched when its card is used. One that cannot be fetched says so, opens nothing, and opens at the next try.
  await toList();
  const known = problems.length, antennaFile = /\/antenna-[^/]*\.js$/;
  await page.route(antennaFile, (route) => route.abort());
  await button("Antenna array").click();
  await page.getByRole("alert").filter({ hasText: 'The example "Antenna array" could not be loaded. Check the connection and try again.' }).waitFor();
  await heading("Try an Application").waitFor();
  await page.unroute(antennaFile);
  // the failure that this step made is the only one, and it is not a problem of the app
  const made = problems.splice(known);
  assert.ok(made.some((p) => antennaFile.test(p)) && made.every((p) => antennaFile.test(p) || p.startsWith("console error: Failed to load resource")), made.join("\n"));
  say('an application that cannot be fetched: "The example "Antenna array" could not be loaded. Check the connection and try again."');
  await editorWrites();
  await reopened();
  await tabs();
  // The code editor. An empty Functions part offers a start that works. A function is then typed key by key.
  await blank("Editor");
  await side("Variables").click();
  await addVariable();
  await side("Functions").click();
  const editor = field("Function definitions");
  await here.locator(".code-editor").first().waitFor();
  assert.equal(await editor.getAttribute("role"), "textbox");
  await button("Insert an example").click();
  assert.equal(await code(editor), EXAMPLE_FUNCTION);
  assert.equal(await button("Insert an example").count(), 0);
  assert.equal(await here.locator(".code-editor").first().locator(".cm-lineNumbers .cm-gutterElement").last().innerText(), String(EXAMPLE_FUNCTION.split("\n").length));
  assert.ok((await here.locator(".code-editor .tok-keyword").count()) >= 5, "keywords have their color");
  // Enter after a colon indents the next line, and a bracket closes itself
  const typedFunctions = `${EXAMPLE_FUNCTION}def twice(v):\n    return 2 * v`;
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("def twice(v):\nreturn 2 * v", { delay: 10 });
  assert.equal(await code(editor), typedFunctions);
  const inEditor = () => page.evaluate(() => document.activeElement.closest(".code-editor") !== null);
  // Tab indents the line and the focus stays. Shift+Tab takes the indent back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Tab");
  assert.equal(await code(editor), `${EXAMPLE_FUNCTION}def twice(v):\n        return 2 * v`);
  await page.keyboard.press("Shift+Tab");
  assert.deepEqual([await code(editor), await inEditor()], [typedFunctions, true]);
  // the hint of the editor says how to leave it, and it is part of what a screen reader hears
  const keysHint = page.locator(".field", { has: field("Function definitions", page) }).locator(".hint").filter({ hasText: "press Escape and then Tab" });
  assert.ok((await editor.getAttribute("aria-describedby")).split(" ").includes(await keysHint.getAttribute("id")));
  // Ctrl+Z inside the editor takes back the typing there, and only that
  await page.waitForTimeout(700);
  await page.keyboard.type(" + 1", { delay: 10 });
  assert.equal(await code(editor), `${typedFunctions} + 1`);
  await page.keyboard.press("Control+z");
  assert.equal(await code(editor), typedFunctions);
  assert.equal(await status.filter({ hasText: "The last change was undone." }).count(), 0);
  // Escape and then Tab leaves the editor, and nothing is typed
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  assert.deepEqual([await code(editor), await inEditor()], [typedFunctions, false]);
  // outside the editor Ctrl+Z is the undo of the project: the typing in the editor was one step, and the editor shows the text before it
  await heading("Functions").focus();
  await page.keyboard.press("Control+z");
  await status.filter({ hasText: "The last change was undone." }).waitFor();
  assert.equal(await code(editor), EXAMPLE_FUNCTION);
  await page.keyboard.press("Control+y");
  await page.waitForFunction((text) => [...document.querySelector(".panel[data-page=\"functions\"] .code-editor").querySelectorAll(".cm-line")].map((line) => line.textContent).join("\n") === text, typedFunctions);
  // After an undo of the project the editor has no older step of its own, so its Ctrl+Z cannot bring text back a second time.
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("  # twice", { delay: 10 });
  await heading("Functions").focus();
  await page.keyboard.press("Control+z");
  await page.waitForFunction((text) => [...document.querySelector(".panel[data-page=\"functions\"] .code-editor").querySelectorAll(".cm-line")].map((line) => line.textContent).join("\n") === text, typedFunctions);
  await editor.click();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  assert.equal(await code(editor), typedFunctions);
  assert.equal(await status.filter({ hasText: "The last change was undone." }).count(), 1);  // Completion offers the names of the project and of the language, and nothing else of Python
  await side("Objective").click();
  const expression = field("Expression");
  const offered = page.locator(".cm-tooltip-autocomplete .cm-completionLabel");
  await expression.click();
  await page.keyboard.type("tw", { delay: 30 });
  await offered.first().waitFor();
  assert.deepEqual(await offered.allInnerTexts(), ["twice"]);
  // the editor takes no choice in the first moment after its list opens, so that a key meant for the text is not taken for one
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  assert.equal(await code(expression), "twice");
  await page.keyboard.type("(x) + ops.", { delay: 30 });
  await offered.first().waitFor();
  assert.deepEqual((await offered.allInnerTexts()).sort(), [...OPS.keys()].sort());
  await page.keyboard.type("sq", { delay: 30 });
  await page.waitForFunction(() => document.querySelectorAll(".cm-tooltip-autocomplete .cm-completionLabel").length === 1);
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.keyboard.type("(x)", { delay: 30 });
  assert.equal(await code(expression), "twice(x) + ops.sqrt(x)");
  await page.keyboard.press("Escape");
  // in a field of one expression Tab is not kept: it moves on
  await expression.click();
  await page.keyboard.press("Tab");
  assert.equal(await inEditor(), false);
  // a name of Python that the language does not have is not offered
  await expression.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" + pri", { delay: 30 });
  await page.waitForTimeout(400);
  assert.equal(await offered.count(), 0);
  // a problem that names a line marks that line in the editor, and the mark goes with the problem
  await write(expression, "twice(x)\n  ** )");
  await page.locator(".field", { has: field("Expression", page) }).locator(".problems").filter({ hasText: "Problem on line 2" }).waitFor();
  assert.deepEqual(await here.locator(".code-editor").first().locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.classList.contains("cm-problem-line"))), [false, true]);
  // all of it is selected and replaced, as with Ctrl+A and a paste
  await expression.click();
  await page.keyboard.press("Control+a");
  // the first letter is a key that replaces the two lines. (Playwright's insertText is an input method's text in Firefox,
  // which arrives at once over the selection and left the field empty, a path a typing user does not take.)
  await page.keyboard.type("t");
  await page.keyboard.insertText("wice(x) + ops.sqrt(x)");
  assert.equal(await code(expression), "twice(x) + ops.sqrt(x)");
  await page.locator(".ok").filter({ hasText: "Checked: this gives one number." }).waitFor();
  assert.equal(await page.locator(".cm-problem-line").count(), 0);
  // a side of a constraint holds one line: Enter adds none
  await side("Constraints").click();
  await button("Add Constraint").click();
  await field("Left side").click();
  await page.keyboard.type("twice(x)\n", { delay: 10 });
  await page.keyboard.press("Escape");
  assert.equal(await code(field("Left side")), "twice(x)");
  await write(field("Right side"), "3");
  await saved();
  await run();
  await finished();
  await openResult(); // the page stays on the solver after a run (decision 78)
  assert.match(await result.innerText(), /solution found/);
  await toList();
  say("code editor: an example function was inserted, a function typed with automatic indentation, Tab indented and Escape then Tab left the editor, Ctrl+Z undid the typing inside and the project step outside, completion gave twice and every name of ops, a problem marked its line, and the project ran");

  // Without the script of the editor the plain fields stay and work.
  const plain = await context.newPage();
  await plain.route(/\/editor-[^/]*\.js$/, (route) => route.abort());
  await plain.goto(site.url);
  await plain.getByRole("link", { name: "Open Editor", exact: true }).click();
  await plain.locator(".sidebar").getByRole("treeitem", { name: /^Objective/ }).click();
  const area = plain.getByRole("textbox", { name: "Expression", exact: true });
  await area.fill("twice(x) + 1");
  assert.deepEqual([await area.evaluate((element) => element.tagName), await plain.locator(".code-editor").count()], ["TEXTAREA", 0]);
  // Run is on the page of a solver
  await plain.locator(".sidebar .tree > li").nth(8).locator(":scope > ul .nav-item").first().click();
  await plain.getByRole("button", { name: "Run", exact: true }).click();
  await plain.locator(".latest-run").filter({ hasText: /Run \d+,/ }).waitFor(); // the page stays on the solver (decision 78)
  await plain.close();
  say("with the script of the editor blocked, the objective was typed in the plain text area and the project ran");
  // The seven application examples open from their own group of the start page and run to the end.
  for (const { name } of applications) {
    await button(name).click();
    await heading(name).waitFor();
    await run();
    await finished(180_000);
    await openResult(); // the page stays on the solver after a run (decision 78)
    assert.match(await result.innerText(), /Best feasible solution found/, name);
    await toList();
  }
  assert.deepEqual(await page.getByRole("heading", { level: 2 }).allInnerTexts(), ["Your Projects", "Try an Example", "Try an Application", "New Problem", "Benchmark Functions", "Open a Project File"]);
  say(`applications: ${applications.map((p) => `"${p.name}"`).join(", ")} each opened from "Try an Application" and ran to a feasible result`);

  // The run bar speaks of the page (actions J1.1): on Comparisons the plan of the form, with Random Search in the total when it is chosen,
  // on a kept comparison what it ran from its own record, also after a setup changed, and on a solver's page that setup as it is now.
  await button(linefit.name).click();
  await heading(linefit.name).waitFor();
  const barSetup = page.locator(".runbar .setup");
  const lineSetup = experimentsOf(parseProject(linefit))[0];
  await side("Add a solver").click();
  await field("Budget (evaluations)").fill(String(lineSetup.budget));
  await side("Compare over many runs").click();
  await field("Runs of each solver").fill("2");
  const planned = (setups, budget, total) => `New experiment: ${setups} × 2 runs, ${commas(budget)} evaluations per run, ${commas(total)} evaluations planned`;
  await barSetup.filter({ hasText: planned("2 solvers", lineSetup.budget, 4 * lineSetup.budget) }).waitFor();
  await page.getByLabel("Add Random Search as a reference").check();
  assert.equal(await barSetup.innerText(), planned("2 solvers and Random Search", lineSetup.budget, 6 * lineSetup.budget));
  await page.getByLabel("Add Random Search as a reference").uncheck();
  await button("Run Experiment").click();
  await heading("Experiment 1").waitFor({ timeout: 120000 });
  const comparedRuns = `Experiment 1: 2 solvers × 2 runs, ${commas(lineSetup.budget)} evaluations per run, base seed ${lineSetup.seed}`;
  assert.equal(await barSetup.innerText(), comparedRuns);
  // no word there about the runs of a solver
  assert.equal(await status.innerText(), "");
  assert.equal(await button("Show the result").count(), 0);
  // one setup changes afterwards: its own page shows its new budget and seed
  await side(lineSetup.name).click();
  await field("Budget (evaluations)").fill("500");
  await field("Seed").fill("7");
  await barSetup.filter({ hasText: `${lineSetup.name}: ${METHODS[lineSetup.method].name}, 500 evaluations, seed 7` }).waitFor();
  // the kept comparison still says what it ran
  await side("Experiment 1").click();
  await heading("Experiment 1").waitFor();
  assert.equal(await barSetup.innerText(), comparedRuns);
  // and the plan of a new one follows the setups as they are now: the budget of the first chosen setup, until the form sets one
  await side("Compare over many runs").click();
  await barSetup.filter({ hasText: planned("2 solvers", 500, 4 * 500) }).waitFor();
  await toList();
  say(`run bar: "${comparedRuns}" on the kept comparison before and after its setup changed to 500 evaluations and seed 7, which its own page showed, and the plan of Comparisons counted Random Search when it was chosen`);

  // one worker per run, and for each of the four comparisons (the knapsack, the long benchmark, the one of the menu and the one of the run bar) as many workers as the app's rule gives on this computer
  const pools = 3 * Math.max(1, Math.min((cores || 2) - 1, 8, 10)) + Math.max(1, Math.min((cores || 2) - 1, 8, 4));
  // 25 runs counted on 2026-12-06 after the redesign, the run of Ctrl+Enter among them, one more for the tensor and one for Try It on a front (2026-12-07), and one for the variable of three axes
  assert.equal(runWorkers, 28 + applications.length + drawings.length + cecCards.length + pools, "one worker per run, and one pool per comparison");
  assert.deepEqual(problems, []);
  say(`${runWorkers} run workers (${28 + applications.length + drawings.length + cecCards.length} runs and ${pools} for four comparisons) and ${helpWorkers} helper workers loaded, no page errors, no failed requests, no requests outside the site`);
  await context.close();
}

// A launch of the installed Chrome sometimes fails for reasons outside the app, so it gets a second try.
let browser;
for (let attempt = 1; !browser; attempt++) {
  try {
    browser = await open();
  } catch (error) {
    if (attempt === 2) {
      console.error(`${BROWSER_NAME} could not be started:\n${error.message}`);
      process.exit(1);
    }
    console.log(`${BROWSER_NAME} did not start. Trying once more.`);
  }
}
try {
  console.log(`${BROWSER_NAME} ${browser.version()}`);
  // shortcut: WebKit now and then misses a page change, at a different step each time (LIMITATIONS.md), so it gets a second try
  for (let attempt = 1; ; attempt++) {
    try {
      await check(browser, "/");
      await check(browser, "/preview/studio/");
      break;
    } catch (error) {
      if (process.env.BROWSER !== "webkit" || attempt === 2) throw error;
      console.log(`\nWebKit failed on the first try, and the check starts once more:\n${error.message}\n`);
    }
  }
  console.log("\nBrowser check passed.");
} catch (error) {
  console.error(`\nBrowser check FAILED\n${error.stack}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  process.exit(); // the servers are still listening
}
