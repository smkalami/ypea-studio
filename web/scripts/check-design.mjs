// Walks every screen of the built app in the installed Chrome, at several window sizes and in
// both themes, and checks what can be measured: no sideways scrolling of the page, no control
// outside the window, at most one filled primary button, equal insets of chevrons, equal
// heights of controls in a row, a visible focus halo, a clean console, and the rules of the
// axe accessibility scanner. With OUT set to a folder, it also saves a picture of each screen.
//
// Run after a build: node scripts/check-design.mjs            (every size, both themes)
//                    node scripts/check-design.mjs 1280       (one width only)

import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const dist = new URL("../dist/", import.meta.url);
const axeSource = await readFile(new URL("../node_modules/axe-core/axe.min.js", import.meta.url), "utf8");
const tsp = JSON.parse(await readFile(new URL("../../examples/tsp.json", import.meta.url), "utf8"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const out = process.env.OUT;

// The last entry stands for 200 percent zoom of a 1280 by 800 window: the same layout width, at twice the pixel density.
const SIZES = [
  { name: "1280", width: 1280, height: 800 }, { name: "390", width: 390, height: 844 }, { name: "320", width: 320, height: 640 },
  { name: "768", width: 768, height: 1024 }, { name: "1440", width: 1440, height: 900 },
  { name: "640-as-200-percent-of-1280", width: 640, height: 400, deviceScaleFactor: 2 },
].filter((size) => !process.argv[2] || size.name.startsWith(process.argv[2]));

const server = createServer(async (request, response) => {
  // a folder is served by its index.html, as GitHub Pages does (the documentation is at /docs/<page>/)
  const path = new URL(request.url, "http://localhost").pathname.slice(1);
  const file = `${path}${path === "" || path.endsWith("/") ? "index.html" : ""}`;
  try {
    // the file is read before the head is written, so that a missing file can still be answered with 404
    const body = await readFile(new URL(file, dist));
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const findings = [];
const measured = {};
/** A text as a regular expression that matches it literally. */
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let screens = 0;

/** What the page itself can measure about the screen that is shown. */
function measure() {
  const problems = [];
  const root = document.documentElement, width = root.clientWidth;
  if (root.scrollWidth > width) problems.push(`the page scrolls sideways: ${root.scrollWidth} wide in a window of ${width}`);
  const top = [...document.querySelectorAll("dialog[open]")].at(-1);
  const scope = top ?? document;
  const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
  // controls that leave the window, unless they are inside a box that scrolls on its own
  for (const control of scope.querySelectorAll("button, a, input:not([hidden]):not(.visually-hidden), textarea, .code-editor, summary, [role=combobox]")) {
    if (!visible(control) || control.closest(".table-box, .drawing-box, .visually-hidden")) continue;
    const box = control.getBoundingClientRect();
    if (box.left < -0.5 || box.right > width + 0.5) problems.push(`outside the window: ${control.tagName} "${(control.getAttribute("aria-label") ?? control.textContent).trim().slice(0, 40)}" from ${box.left.toFixed(1)} to ${box.right.toFixed(1)}`);
    if (box.width < 24 || box.height < 24) {
      // a small box is fine when the label around it is the target
      const label = control.closest("label");
      const target = label ? label.getBoundingClientRect() : box;
      // A link in a sentence may be a short word: its width is that of its text (the exception of WCAG 2.5.8 for a target in a sentence). Its height still counts.
      const inSentence = control.tagName === "A" && getComputedStyle(control).display === "inline" && control.parentElement.textContent.trim() !== control.textContent.trim();
      if ((target.width < 24 && !inSentence) || target.height < 24) problems.push(`a target under 24px: ${control.tagName} "${control.textContent.trim().slice(0, 30)}" ${box.width.toFixed(0)} by ${box.height.toFixed(0)}`);
    }
  }
  const primaries = [...scope.querySelectorAll(".btn-primary")].filter(visible);
  if (primaries.length > 1) problems.push(`${primaries.length} filled primary buttons: ${primaries.map((b) => b.textContent.trim()).join(", ")}`);
  // a chevron is as far from the end edge as what the control holds is from the start edge: the icon of the chosen option where there is one, or else the text
  // The Formula of a gallery card is the house disclosure drawn quietly, with a compact inset (DESIGN.md, "The Formula inside a gallery card")
  const pads = { usual: parseFloat(getComputedStyle(root).getPropertyValue("--space-sm")), quiet: parseFloat(getComputedStyle(root).getPropertyValue("--space-xs")) };
  for (const holder of scope.querySelectorAll(".select-trigger, .disclosure > summary")) {
    if (!visible(holder)) continue;
    const pad = holder.matches(".gallery .card > .disclosure > summary") ? pads.quiet : pads.usual;
    const box = holder.getBoundingClientRect(), style = getComputedStyle(holder);
    const chevron = holder.querySelector(".chevron").getBoundingClientRect(), text = (holder.querySelector(":scope > .icon:first-child") ?? holder.querySelector("span")).getBoundingClientRect();
    const end = box.right - parseFloat(style.borderRightWidth) - chevron.right, start = text.left - box.left - parseFloat(style.borderLeftWidth);
    const middle = Math.abs((chevron.top + chevron.bottom) / 2 - (box.top + box.bottom) / 2);
    if (Math.abs(end - pad) > 0.5 || Math.abs(start - pad) > 0.5 || middle > 0.5) problems.push(`chevron inset: end ${end.toFixed(1)}, text start ${start.toFixed(1)}, expected ${pad}, off center by ${middle.toFixed(1)}`);
  }
  // the controls of one row have one height
  for (const row of scope.querySelectorAll(".row")) {
    const heights = new Set([...row.querySelectorAll(":scope > .field > .input, :scope > .field > .select > .input")].filter(visible).map((c) => Math.round(c.getBoundingClientRect().height)));
    if (heights.size > 1) problems.push(`controls of one row differ in height: ${[...heights].join(", ")}`);
  }
  // a button beside the fields of a row stands at the middle of their controls, while it is on their line
  for (const beside of scope.querySelectorAll(".row > .beside-field")) {
    const control = beside.parentElement.querySelector(":scope > .field > .input");
    if (!visible(beside) || !control) continue;
    const box = beside.getBoundingClientRect(), other = control.getBoundingClientRect();
    if (box.top >= other.bottom) continue; // wrapped onto a line of its own in a narrow window
    const off = Math.abs((box.top + box.bottom) / 2 - (other.top + other.bottom) / 2);
    if (off > 0.5) problems.push(`a button beside a field is off the middle of the control by ${off.toFixed(1)}`);
  }
  // an offer in a hint: when its button wraps onto a line of its own, its words start where the words of the hint start
  for (const offer of scope.querySelectorAll(".hint .btn")) {
    if (!visible(offer)) continue;
    const box = offer.getBoundingClientRect(), hint = offer.closest(".hint").getBoundingClientRect();
    const start = box.left + parseFloat(getComputedStyle(offer).paddingLeft) + parseFloat(getComputedStyle(offer).borderLeftWidth);
    const wrapped = box.left < hint.left + 1;
    if (wrapped && Math.abs(start - hint.left) > 0.5) problems.push(`the words of an offer start at ${start.toFixed(1)}, the hint at ${hint.left.toFixed(1)}`);
  }
  // text under 12px
  for (const element of scope.querySelectorAll("p, span, label, button, a, th, td, dt, dd, li, legend, figcaption, input, textarea, .cm-line, .cm-gutterElement, h1, h2, h3, h4")) {
    if (visible(element) && parseFloat(getComputedStyle(element).fontSize) < 12) problems.push(`text under 12px: ${element.tagName} "${element.textContent.trim().slice(0, 30)}"`);
  }
  return [...new Set(problems)];
}

// ---- figures, start: what the page can measure about every drawing and chart that is shown
/**
 * For every figure on the screen: no two texts overlap, no text is cut by the edge of the figure, the text is at its full size,
 * every axis of a chart has at least three tick labels, and every series that has a color has its name and is not told apart by color alone.
 */
function measureFigures() {
  const problems = [];
  for (const svg of document.querySelectorAll(".drawing svg")) {
    if (svg.getClientRects().length === 0) continue;
    const name = `the figure "${(svg.getAttribute("aria-label") ?? "").slice(0, 36)}"`;
    const frame = svg.getBoundingClientRect();
    if (frame.width / svg.viewBox.baseVal.width < 0.999) problems.push(`${name} is drawn smaller than its natural size, so its text is under 12px`);
    // the box of the letters themselves on the screen, without the halo around a label, also for a text that is turned
    const boxOf = (text) => {
      const box = text.getBBox(), matrix = text.getScreenCTM();
      const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
      const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    const texts = [...svg.querySelectorAll("text")].map((text) => ({ words: text.textContent, box: boxOf(text) }));
    for (let i = 0; i < texts.length; i++) {
      const a = texts[i].box;
      if (a.left < frame.left - 0.5 || a.right > frame.right + 0.5 || a.top < frame.top - 0.5 || a.bottom > frame.bottom + 0.5) problems.push(`${name}: the text "${texts[i].words}" is cut by the edge of the figure`);
      for (let j = 0; j < i; j++) {
        const b = texts[j].box;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) problems.push(`${name}: the texts "${texts[j].words}" and "${texts[i].words}" overlap`);
      }
    }
    for (const axis of ["x", "y"]) {
      const ticks = svg.querySelectorAll(`text[data-tick=${axis}]`).length;
      if (ticks > 0 && ticks < 3) problems.push(`${name}: the ${axis} axis has ${ticks} tick labels`);
    }
    if (svg.querySelector("[data-tick]") && !svg.querySelector("text[data-tick=x]")) problems.push(`${name}: a chart without tick labels along the bottom`);
    // Owner decision 56: a series is never told apart by its color alone. It passes when it has its name twice (beside
    // its line and in the legend, as a route has), when its name is a tick label beside its row (a box plot), or when
    // it has a legend entry and a mark or line style that no other series of the figure shares.
    const seriesOf = [...new Set([...svg.querySelectorAll(":not(text)[data-series]")].map((mark) => mark.getAttribute("data-series")))];
    const styleOf = (series) => {
      const shapes = [...svg.querySelectorAll(`:not(text)[data-series="${series}"]`)];
      const marks = [...new Set(shapes.map((s) => s.getAttribute("data-mark")).filter(Boolean))].sort().join(",");
      const dashes = [...new Set(shapes.map((s) => s.getAttribute("stroke-dasharray")).filter(Boolean))].sort().join(",");
      return marks || dashes ? `${marks}|${dashes}` : "";
    };
    for (const series of seriesOf) {
      const texts = [...svg.querySelectorAll(`text[data-series="${series}"]`)];
      if (texts.length >= 2 || texts.some((text) => text.hasAttribute("data-tick"))) continue;
      const style = styleOf(series);
      if (texts.length === 0) problems.push(`${name}: series ${series} has a color and no name, neither in a legend nor beside its line`);
      else if (!style || seriesOf.some((other) => other !== series && styleOf(other) === style)) problems.push(`${name}: series ${series} is told apart by color alone: its legend entry needs a mark or a line style of its own`);
    }
  }
  return [...new Set(problems)];
}
// ---- figures, end

async function walk(browser, size, theme) {
  const label = `${size.name} ${theme}`;
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.deviceScaleFactor ?? 1, colorScheme: theme, bypassCSP: true }); // axe is injected as an inline script, which the app's policy refuses
  const page = await context.newPage();
  page.on("pageerror", (error) => findings.push(`${label}: page error: ${error.message}`));
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && findings.push(`${label}: console ${message.type()}: ${message.text()}`));
  page.on("requestfailed", (request) => findings.push(`${label}: request failed (${request.failure()?.errorText}): ${request.url()}`));
  // Requests still loading, so that the walk never leaves a page while a helper's script is on its way: leaving would cancel
  // it, and that is the walk's doing, not the app's. A real failure (a missing file, a status of 400 or more) is still found.
  let loading = 0;
  page.on("request", () => loading++);
  page.on("requestfinished", () => loading--);
  page.on("requestfailed", () => loading--);
  const loaded = async () => {
    for (let quiet = 0, n = 0; quiet < 5 && n < 200; n++) {
      await page.waitForTimeout(100);
      quiet = loading > 0 ? 0 : quiet + 1;
    }
  };
  const leave = async (address) => {
    await loaded();
    await page.goto(address);
  };
  if (out) await mkdir(`${out}/${size.name}-${theme}`, { recursive: true });

  let number = 0;
  /** Checks the screen that is shown, and saves its picture. */
  const audit = async (name) => {
    screens++;
    const id = `${String(++number).padStart(2, "0")}-${name}`;
    await page.waitForTimeout(250);
    // A color in the middle of a transition is not a color of the design. On a busy computer a transition can start late, so wait for the ones that run.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))));
    for (const problem of [...await page.evaluate(measure), ...await page.evaluate(measureFigures)]) findings.push(`${label}, ${id}: ${problem}`);
    await page.addScriptTag({ content: axeSource });
    const scan = await page.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
    for (const violation of scan.violations) {
      findings.push(`${label}, ${id}: axe ${violation.id} (${violation.impact}): ${violation.help}. ${violation.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(" | ")}`);
    }
    if (out) await page.screenshot({ path: `${out}/${size.name}-${theme}/${id}.png`, fullPage: true });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  /** Starts a run, waits until the summary line of the solver names the new run (the page stays on the solver, decision 78), and opens it. */
  const runAndOpen = async (start) => {
    const latest = page.locator(".latest-run"), before = (await latest.count()) ? await latest.innerText() : "";
    await start();
    await page.waitForFunction((text) => { const line = document.querySelector(".latest-run"); return line && line.innerText !== text; }, before, { timeout: 300000 });
    await latest.getByRole("button").click();
    await page.locator(".result").waitFor();
  };
  /** The page that is shown. Every node of the tree has a page of its own. */
  const panel = page.locator(".panel");
  /** Opens item `n` of the list that the page shows (a variable, a table, a constraint) by its row, and waits for its own page. */
  const openItem = async (n = 0) => {
    await panel.locator("table.rows tbody th > .btn").nth(n).click();
    await panel.locator("fieldset.item").first().waitFor();
  };
  /** The one item that an item's page shows. */
  const card = () => panel.locator("fieldset.item").first();
  /** A field by its label. A required field has a star after its label, and an optional one says "(optional)". The switch between "Expression" and "Python code" is not a field. */
  const field = (name, within = page) => within.getByLabel(new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*| \\(optional\\))?\\s*$`)).and(page.locator(":not([type=radio])"));
  // a code field is written with the keys: everything selected, deleted, and the new text put in at once
  const write = async (box, text) => {
    await box.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    if (text) await page.keyboard.insertText(text);
  };
  const narrow = size.width < 1180;
  /** Shows an entry of the sidebar. In a narrow window the sidebar is a drawer. */
  const go = async (name) => {
    if (narrow) await button("Show the project explorer").click();
    await page.locator(".sidebar").getByRole("treeitem", { name: new RegExp(`^${escaped(name)}`) }).first().click();
    if (narrow) await page.locator("dialog.drawer[open]").waitFor({ state: "detached" });
  };
  /**
   * Run is on the page of a solver only (F53), and a project opens on its Overview (S1.5). The solver that the run bar names is opened,
   * with its Run button, or with Cancel in its place while it runs.
   */
  const openSetup = async (action = "Run") => {
    await page.locator(".runbar .setup strong").waitFor();
    await go((await page.locator(".runbar .setup strong").innerText()).trim());
    await button(action).waitFor();
  };
  const choose = async (box, value) => {
    await box.click();
    await page.getByRole("listbox").locator(`[data-value="${value}"]`).click();
    // the list is gone before the next step, which could otherwise only close it
    await page.getByRole("listbox").waitFor({ state: "detached" });
  };
  /** The halo of a button that the keyboard reached: it is left and reached again, so that the focus is one that shows. */
  const haloOf = async (name, what) => {
    await button(name).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(250);
    const [reached, shadow] = await page.evaluate(() => [(document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).trim(), getComputedStyle(document.activeElement).boxShadow]);
    if (reached !== name || shadow === "none") findings.push(`${label}: no focus halo on ${what}: the focus is on "${reached}" with ${shadow}`);
    measured[`${theme}: halo of ${what}`] = shadow;
  };
  const toList = async () => {
    await button("All projects").click();
    await page.getByRole("heading", { name: "Your Projects" }).waitFor();
  };

  await page.goto(url);
  await button("Calibration line fit").waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
  // The scanner is tried on a fault first: a picture without a text must be reported, or its silence means nothing.
  await page.addScriptTag({ content: axeSource });
  const planted = await page.evaluate(async () => {
    const picture = document.body.appendChild(document.createElement("img"));
    const scan = await window.axe.run(document, { resultTypes: ["violations"] });
    picture.remove();
    return scan.violations.map((violation) => violation.id);
  });
  assert.ok(planted.includes("image-alt"), "the scanner reports a planted fault");
  await audit("welcome-new-visitor");

  // Keyboard only, from the first Tab to a result: open the first example and run it.
  // the header, the choice of theme, the entries of the sidebar where it shows, and the page down to the first example
  for (let n = 0; n < 30 && (await page.evaluate(() => document.activeElement.textContent.trim())) !== "Calibration line fit"; n++) await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Calibration line fit", "Tab reaches the first example");
  await page.keyboard.press("Enter");
  // the project opens on its Overview with the focus on its heading: Shift+Tab leads back to the tree, one Tab stop, and the down arrow to the setup (S9.1).
  // In a narrow window the tree is in a drawer: Shift+Tab leads back to its button, Enter opens it, and Tab goes on into the tree.
  await page.locator(".runbar .setup strong").waitFor();
  const firstSetup = (await page.locator(".runbar .setup strong").innerText()).trim();
  for (let n = 0; n < 40; n++) {
    const [inTree, onSetup, onDrawer, inDrawer] = await page.evaluate((name) => {
      const element = document.activeElement;
      return [!!element.closest(".sidebar"), element.textContent.trim().startsWith(name), element.getAttribute("aria-label") === "Show the project explorer", !!element.closest("dialog.drawer")];
    }, firstSetup);
    if (inTree && onSetup) break;
    if (onDrawer) {
      await page.keyboard.press("Enter");
      await page.locator("dialog.drawer[open]").waitFor();
    } else if (inDrawer && !inTree) await page.keyboard.press("Tab");
    else if (!inTree) await page.keyboard.press("Shift+Tab");
    else {
      // the tree moves the focus to the next node a moment after the key
      const from = await page.evaluate(() => document.activeElement.dataset.key);
      await page.keyboard.press("ArrowDown");
      await page.waitForFunction((key) => document.activeElement.dataset.key !== key, from);
    }
  }
  await page.keyboard.press("Enter");
  await button("Run").waitFor();
  await audit("experiment-no-result");
  for (let n = 0; n < 30 && (await page.evaluate(() => document.activeElement.textContent.trim())) !== "Run"; n++) await page.keyboard.press("Tab");
  // the halo of the focused Run button: its edge against the page, as a contrast ratio
  await page.waitForTimeout(250);
  measured[`${theme}: halo of the filled Run button`] = await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
  await audit("focus-on-run");
  await runAndOpen(() => page.keyboard.press("Enter"));
  await audit("result");
  // Going back up with the keyboard: nothing that takes the focus may end under the run bar that stays in view.
  /**
   * The page moves smoothly to what takes the focus, so the end of the movement is waited for: no step for 300 ms.
   * On a busy computer Chrome can start the movement later than that (measured with the processor slowed six times), so
   * a focus that is still under the bar is given up to 2 s for the movement to start. A focus that stays under the bar is still reported.
   */
  const settled = () => page.evaluate(() => new Promise((resolve) => {
    let last = window.scrollY, still = 0;
    const start = Date.now();
    const timer = setInterval(() => {
      still = window.scrollY === last ? still + 1 : 0;
      last = window.scrollY;
      const bar = document.querySelector(".runbar"), element = document.activeElement;
      const clear = getComputedStyle(bar).position !== "sticky" || bar.contains(element) || !element.closest(".panel") || element.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom - 0.5;
      if (still >= 6 && (clear || Date.now() - start > 2000)) (clearInterval(timer), resolve());
    }, 50);
  }));
  await button("Run again with a new seed").focus();
  // the movement to the button ends first, so that it does not take the place of the movement to the next focus
  await settled();
  for (let n = 0; n < 14; n++) {
    await page.keyboard.press("Shift+Tab");
    await settled();
    const hidden = await page.evaluate(() => {
      const bar = document.querySelector(".runbar"), element = document.activeElement;
      if (getComputedStyle(bar).position !== "sticky" || bar.contains(element) || !element.closest(".panel")) return "";
      const top = element.getBoundingClientRect().top, edge = bar.getBoundingClientRect().bottom;
      return top < edge - 0.5 ? `${element.tagName} "${(element.getAttribute("aria-label") ?? element.textContent).trim().slice(0, 30)}" starts at ${top.toFixed(0)}, the bar ends at ${edge.toFixed(0)}` : "";
    });
    if (hidden) findings.push(`${label}: the focus is under the run bar: ${hidden}`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));

  if (narrow) {
    // the drawer: it takes the focus, Escape closes it, and the focus returns to its button
    await button("Show the project explorer").focus();
    await page.keyboard.press("Enter");
    await page.locator("dialog.drawer[open]").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.closest("dialog") !== null), true, "the focus is inside the drawer");
    await audit("drawer-open");
    await page.keyboard.press("Escape");
    await page.locator("dialog.drawer[open]").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Show the project explorer");
  }

  // every part, and the page of the first item of each list (a variable, a table and a constraint each have their own page)
  for (const part of ["Overview", "Variables", "Data", "Functions", "Objective", "Constraints", "Solution Visualization"]) {
    await go(part);
    await audit(part.toLowerCase().replace(" ", "-"));
    if (["Variables", "Data", "Constraints"].includes(part) && (await panel.locator("table.rows tbody th > .btn").count())) {
      await openItem(0);
      await audit(`${part.toLowerCase()}-item`);
    }
  }
  // a list of choices, open, and a field that has the focus
  await go("Variables");
  await openItem(0);
  const holds = field("Type", card());
  await holds.click();
  await page.getByRole("listbox").waitFor();
  await audit("variables-choice-open");
  await page.keyboard.press("Escape");
  await field("Name", card()).focus();
  await page.waitForTimeout(250);
  measured[`${theme}: halo of a field`] = await page.evaluate(() => [getComputedStyle(document.activeElement).boxShadow, getComputedStyle(document.activeElement).borderColor].join(" | border "));
  await audit("variables-field-focus");

  // a problem next to its field, and a run that is refused: Run is on the solver's page (F53)
  await go("Objective");
  await write(field("Expression"), "sum((pressure - offset)\n  ** )");
  await panel.locator(".problems").waitFor();
  await audit("objective-problem");
  await openSetup();
  await button("Run").click();
  await page.locator(".run-status[data-state=error]").waitFor();
  await audit("run-refused");
  await go("Objective");
  await write(field("Expression"), "sum((pressure - (offset + gain * voltage)) ** 2)");
  await panel.locator(".problems").waitFor({ state: "detached" });
  await page.getByText("Write the expression from a preset").click();
  await audit("objective-preset-open");

  await go("Test a Candidate");
  await audit("candidate");
  await button("Test This Candidate").click();
  await page.locator(".tested").waitFor();
  await audit("candidate-tested");
  await field("gain (kPa/V)").fill("500");
  await button("Test This Candidate").click();
  await page.getByRole("alert").waitFor();
  await audit("candidate-refused");

  // the list of projects and its dialogs
  await page.evaluate(() => window.scrollTo(0, 0));
  await toList();
  await audit("project-list");
  await button("Rename Calibration line fit").click();
  await page.getByRole("dialog").waitFor();
  await audit("dialog-rename");
  await field("Project name", page.getByRole("dialog")).fill("");
  await page.getByRole("dialog").getByRole("button", { name: "Rename", exact: true }).click();
  await audit("dialog-rename-refused");
  await page.keyboard.press("Escape");
  await button("Delete Calibration line fit").click();
  await page.getByRole("dialog").waitFor();
  // the keyboard moves away and back, so that the focus on Cancel is one that shows
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.waitForTimeout(250);
  measured[`${theme}: halo of a quiet button (Cancel in a dialog)`] = await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
  await audit("dialog-delete");
  await page.keyboard.press("Escape");
  // a file that is not a project
  await page.locator("#project-file").setInputFiles({ name: "not-a-project.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await page.getByRole("alert").waitFor();
  await audit("project-list-file-refused");

  // the knapsack: a constraint, check boxes, a solver that was designed for other values, settings, two solvers
  await button("0/1 knapsack").click();
  await openSetup();
  // a solver that was designed for other values than yes or no, to see the note
  await choose(field("Algorithm"), "pso");
  await page.getByRole("note").waitFor();
  await page.getByRole("heading", { name: /^Settings of/ }).waitFor();
  await audit("experiment-note-and-settings");
  await go("Constraints");
  await audit("constraints-one");
  await openItem(0);
  await audit("constraints-one-item");
  // an "equal to" constraint with its list of tolerances, the note about a right side of 0, and a constraint that is off.
  // Each constraint has a page of its own, which Add Constraint opens.
  await go("Constraints");
  await button("Add Constraint").click();
  await field("Name", card()).fill("Seven items");
  await write(field("Left side", card()), "sum(take)");
  await choose(field("Comparison", card()), "==");
  await write(field("Right side", card()), "0");
  await choose(field("Tolerance"), "0.01");
  await page.getByText("the right side is 0").waitFor();
  await audit("constraint-tolerance-right-side-of-zero");
  await write(field("Right side", card()), "7");
  await choose(field("Tolerance"), "both");
  await field("Fixed amount").fill("0.5");
  await field("Fraction").fill("0.02");
  await audit("constraint-tolerance-by-hand");
  /**
   * The row of the tolerance and the check box: the controls that share a line start at one height, the check box starts
   * where the fields of its item start, and its label stays inside the item. Run on the page of each constraint.
   */
  const constraintLayout = async (tolerance) => {
    for (const problem of await page.evaluate((tolerance) => {
      const problems = [], box = (element) => element.getBoundingClientRect();
      const row = [...document.querySelectorAll(".panel .item .row")].find((r) => r.textContent.includes("Fixed amount"));
      if (tolerance && !row) problems.push("the row of the tolerance by hand is not shown");
      const controls = row ? [...row.querySelectorAll(":scope > .field")].map((f) => ({ label: box(f.querySelector("label")), control: box(f.querySelector(".input")) })) : [];
      for (const other of controls.slice(1)) {
        if (Math.abs(other.label.top - controls[0].label.top) > 0.5) continue; // wrapped onto a line of its own in a narrow window
        if (Math.abs(other.control.top - controls[0].control.top) > 0.5) problems.push(`the controls of the tolerance row start at ${controls[0].control.top.toFixed(1)} and ${other.control.top.toFixed(1)}`);
      }
      const items = document.querySelectorAll(".panel fieldset.item");
      if (items.length === 0) problems.push("no constraint is shown");
      for (const item of items) {
        const check = item.querySelector(".field.setting .check"), first = item.querySelector(".field label"), inside = box(item);
        if (Math.abs(box(check).left - box(first).left) > 0.5) problems.push(`the check box of a constraint starts at ${box(check).left.toFixed(1)}, its fields at ${box(first).left.toFixed(1)}`);
        if (box(check).right > inside.right + 0.5 || box(item.querySelector(".field.setting .hint")).right > inside.right + 0.5) problems.push("the check box of a constraint or its hint leaves the item");
        if (box(check).height < 24) problems.push(`the label of the check box of a constraint is ${box(check).height.toFixed(0)}px high`);
      }
      return problems;
    }, tolerance)) findings.push(`${label}: ${problem}`);
  };
  await constraintLayout(true);
  // the halo of a control, reached with the keyboard
  const haloOfControl = async (control, what) => {
    await control.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(250);
    const [same, shadow] = await control.evaluate((element) => [element === document.activeElement, getComputedStyle(element).boxShadow]);
    if (!same || shadow === "none") findings.push(`${label}: no focus halo on ${what}: ${same ? shadow : "the focus is elsewhere"}`);
    measured[`${theme}: halo of ${what}`] = shadow;
  };
  await haloOfControl(field("Tolerance"), "the list of tolerances");
  await go("Constraints");
  await button("Add Constraint").click();
  await field("Name", card()).fill("Few items");
  await write(field("Left side", card()), "sum(take)");
  await write(field("Right side", card()), "3");
  await field("Enabled", card()).uncheck();
  await audit("constraint-off");
  await constraintLayout(false);
  await haloOfControl(field("Enabled", card()), "the check box that turns a constraint off");
  await go("Constraints");
  await audit("constraints-tolerance-by-hand-and-one-off");
  await openItem(0);
  await constraintLayout(false);
  await go("Test a Candidate");
  await page.locator("fieldset.checks").getByLabel("4", { exact: true }).check();
  await audit("candidate-check-boxes");
  // the test of a candidate: a limit that is broken with its percentage, an "equal to" with its rule, and the constraint that is off
  for (const position of ["0", "1", "8", "17"]) await page.locator("fieldset.checks").getByLabel(position, { exact: true }).check();
  await button("Test This Candidate").click();
  await page.locator(".tested").getByText("Off, not checked").waitFor();
  await audit("candidate-breach-rule-and-off");
  await go("Add Solver");
  await choose(field("Algorithm"), "ga");
  await runAndOpen(() => button("Run").click());
  await audit("second-experiment-result");
  // the result is on the run's own page: Delete is on the page of its solver
  await openSetup();
  await button("Delete").click();
  await page.getByRole("dialog").waitFor();
  await audit("dialog-delete-experiment");
  await page.keyboard.press("Escape");

  // compare: the form with two budgets, a comparison that runs, seen from another part too, the summary with its charts, and share
  await field("Budget (evaluations)").fill("2000000000");
  await go("Experiments");
  await page.getByRole("note").waitFor();
  await page.getByLabel("Add Random Search as a reference").check();
  await field("Runs of each solver").fill("0");
  await audit("compare-form-refused");
  await field("Runs of each solver").fill("3");
  await field("Budget of every run (evaluations)").fill("2000000000");
  await button("Run Experiment").click();
  await page.locator(".comparing").waitFor();
  await audit("compare-running");
  await go("Variables");
  await audit("compare-running-seen-from-another-part");
  await button("Show the experiment").click();
  await button("Cancel Experiment").click();
  await page.getByText("Experiment cancelled.").waitFor();
  await audit("compare-cancelled-and-empty");
  await field("Budget of every run (evaluations)").fill("3000");
  await button("Run Experiment").click();
  // a finished experiment is kept as "Experiment N", and its page opens
  await page.locator(".panel").getByRole("heading", { name: /^Experiment \d+$/ }).waitFor({ timeout: 120000 });
  await audit("compare-summary");
  await page.getByText("What ran: the solvers and the seeds").click();
  await audit("compare-seeds-open");
  await go("Export and Share");
  await audit("share");
  await field("Result to share").click();
  await page.getByRole("listbox").waitFor();
  await audit("share-choice-open");
  await page.keyboard.press("Escape");

  // vehicle routing: ordered groups, the drawing of several routes with its form, and the two presets that write helper functions
  await toList();
  await button("Vehicle routing").click();
  await openSetup();
  await runAndOpen(() => button("Run").click());
  await audit("routes-result");
  await go("Variables");
  await openItem(0);
  await audit("routes-ordered-groups");
  await go("Solution Visualization");
  await audit("routes-drawing-form");
  await go("Objective");
  await page.getByText("Write the expression from a preset").click();
  await choose(field("Preset", panel), "routes-length");
  await button("Write the expression").click();
  await page.getByText(/^Functions already has route_length, total_length/).waitFor();
  await audit("routes-objective-preset");
  await go("Constraints");
  await page.getByText("Add a constraint from a preset").click();
  await choose(field("Preset", panel), "largest-load");
  await audit("routes-constraint-preset");

  // ---- figures, start: the checks of figures are tried on planted faults, the chart of a run is read with the keyboard, and the examples that the walk has not run yet are run
  const runExample = async (name) => {
    await toList();
    // the benchmark functions have no card on the start page (decision 49): their address still opens them
    if (name === "Benchmark functions") await leave(`${url}#/example/benchmark`);
    else await button(name).click();
    await openSetup();
    await runAndOpen(() => button("Run").click());
  };
  await runExample("Benchmark functions");
  // Planted faults: a text on top of a tick label, a text outside the figure, a value axis with two ticks, and a series with no name. Each must be reported, or the silence of the checks means nothing.
  await page.evaluate(() => {
    const svg = document.querySelector(".result .drawing svg"), tick = svg.querySelector("text[data-tick=x]");
    for (const x of [tick.getAttribute("x"), "-30"]) {
      const copy = svg.appendChild(tick.cloneNode(true));
      copy.removeAttribute("data-tick");
      copy.setAttribute("x", x);
      copy.setAttribute("data-planted", "");
    }
    svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path")).setAttribute("data-series", "9");
    svg.lastChild.setAttribute("data-planted", "");
    // a series with a legend entry and nothing but its color to tell it apart
    for (const tag of ["path", "text"]) {
      svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", tag)).setAttribute("data-series", "8");
      svg.lastChild.setAttribute("data-planted", "");
    }
    for (const label of [...svg.querySelectorAll("text[data-tick=y]")].slice(2)) {
      label.removeAttribute("data-tick");
      label.setAttribute("data-was-tick", "");
    }
  });
  const faults = (await page.evaluate(measureFigures)).join("\n");
  for (const fault of [/" overlap$/m, /is cut by the edge of the figure$/m, /the y axis has 2 tick labels$/m, /series 9 has a color and no name/, /series 8 is told apart by color alone/]) assert.match(faults, fault, "the checks of figures report a planted fault");
  await page.evaluate(() => {
    for (const planted of document.querySelectorAll("[data-planted]")) planted.remove();
    for (const label of document.querySelectorAll("[data-was-tick]")) label.setAttribute("data-tick", "y");
  });
  await audit("figures-benchmark-result");
  // the chart of a run gives its values to the keyboard: End goes to the last checkpoint, the left arrow one back, and Escape clears the mark
  const read = page.locator(".result .chart-read"), readout = read.locator(".hint");
  const idleWords = await readout.innerText();
  await read.locator(".drawing-box").focus();
  await page.keyboard.press("End");
  assert.match(await readout.innerText(), /^After 20,000 evaluations: \S+\.$/);
  await page.keyboard.press("ArrowLeft");
  assert.match(await readout.innerText(), /^After 19,800 evaluations: \S+\.$/);
  assert.equal(await read.locator("svg circle").count(), 1, "the checkpoint that is read is marked on the chart");
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("drawing-box")), true, "the chart keeps the focus while it is read");
  // In a narrow window the chart is wider than its box, and the arrow keys no longer scroll it. So the box follows the mark: at both ends of the run the mark is in view.
  const markInView = () => read.evaluate((holder) => {
    const box = holder.querySelector(".drawing-box").getBoundingClientRect(), mark = holder.querySelector("svg circle").getBoundingClientRect();
    return mark.left >= box.left && mark.right <= box.right;
  });
  assert.equal(await markInView(), true, "the mark of the checkpoint before the last is in view");
  await page.keyboard.press("Home");
  assert.match(await readout.innerText(), /^After 200 evaluations: \S+\.$/);
  assert.equal(await markInView(), true, "the mark of the first checkpoint is in view");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await audit("figures-history-read-with-the-keyboard");
  await page.keyboard.press("Escape");
  assert.equal(await readout.innerText(), idleWords);
  // the pointer reads a value too, and leaving the chart clears it
  await read.locator(".drawing-box").hover();
  assert.match(await readout.innerText(), /^After [\d,]+ evaluations: \S+\.$/);
  await page.mouse.move(0, 0);
  await readout.filter({ hasText: idleWords }).waitFor();
  for (const name of ["Traveling salesman", "Assignment"]) {
    await runExample(name);
    await audit(`figures-${name.toLowerCase().replace(" ", "-")}-result`);
  }
  // ---- figures, end

  // a run that lasts: the live preview, then cancelled
  await toList();
  await page.locator("#project-file").setInputFiles({ name: "route.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...tsp, name: "Long route", run: { ...tsp.run, budget: 2_000_000_000 } })) });
  await openSetup();
  // where the panel under the run bar starts, and the box of the Run button where the page has one (a solver's page, F53), to see whether a run or a message moves the page
  const place = () => page.evaluate(() => {
    const panel = { panel: Math.round(document.querySelector(".panel").getBoundingClientRect().top + window.scrollY) };
    const run = document.querySelector(".runbar .run")?.getBoundingClientRect();
    return run ? { ...panel, width: Math.round(run.width), height: Math.round(run.height) } : panel;
  });
  const idle = await place();
  await button("Run").click();
  await page.locator(".live svg").waitFor();
  const during = await place();
  await audit("running");
  await go("Variables");
  await audit("running-seen-from-another-part");
  // Cancel is on the page of the solver that runs, in the place of Run
  await openSetup("Cancel");
  await button("Cancel").click();
  await page.getByRole("status").filter({ hasText: "Run cancelled." }).waitFor();
  const after = await place();
  // In a wide window nothing may move. In a narrow one the progress text wraps onto more lines, which is recorded, not refused.
  if (JSON.stringify(idle) !== JSON.stringify(during) || JSON.stringify(idle) !== JSON.stringify(after)) {
    const moved = `a run moves the page: idle ${JSON.stringify(idle)}, running ${JSON.stringify(during)}, cancelled ${JSON.stringify(after)}`;
    if (size.width >= 1180) findings.push(`${label}: ${moved}`);
    else measured[`${label}: ${moved}`] = "recorded, a narrow window";
  } else measured[`${label}: the panel and the Run button keep their place through idle, running and cancelled`] = JSON.stringify(idle);
  await audit("cancelled");
  // a long name of a project must not break the frame
  await go("Overview");
  await field("Project name").fill("A project with a very long name that goes on and on, Supercalifragilisticexpialidocious_and_more_without_any_space_to_break_at");
  await page.getByRole("heading", { name: /^A project with a very long name/ }).waitFor();
  await audit("long-names");

  // a blank project: empty states, and a run that cannot start yet
  await toList();
  await button("New Blank Project").click();
  await page.getByRole("heading", { name: "Untitled project" }).waitFor();
  // what a blank project still needs is marked at its part in the sidebar
  await page.locator(".sidebar .mark").first().waitFor({ state: "attached" });
  await audit("blank-project");
  for (const part of ["Data", "Variables", "Constraints"]) {
    await go(part);
    await audit(`blank-${part.toLowerCase()}`);
  }
  await go("Test a Candidate");
  await audit("blank-candidate");
  await openSetup();
  await button("Run").click();
  // A blank project is not wrong (status.ts): the run is refused with its next step, said without the color of a fault, and the page that needs it opens
  await page.getByRole("status").filter({ hasText: "Add a variable to run." }).waitFor();
  await page.locator(".panel").getByRole("heading", { name: "Variables", exact: true }).waitFor();
  await audit("blank-run-refused");

  // editing: the suggested solver, a removal with Undo and then Redo in the status line, the dialog that names what uses a column,
  // a new name offered to the places that use the old one, and the way from a part to the newest run
  await go("Variables");
  await button("Add Variable").click();
  await page.getByRole("dialog").waitFor();
  await audit("dialog-add-a-variable");
  await page.locator('dialog[open] .card-link[aria-describedby$="-real"]').click();
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  await openSetup();
  await page.locator(".suggested").waitFor();
  await audit("suggested-solver");
  // a variable is removed on its own page
  await go("Variables");
  await openItem(0);
  const calm = await place();
  await button("Remove variable x").click();
  await button("Undo").waitFor();
  const noted = await place();
  await audit("removed-with-undo");
  // The Undo button must not make the status line taller than its words. Where the button does not fit beside the words
  // it takes a line of its own, which is recorded, not refused.
  const line = await page.evaluate(() => {
    const row = document.querySelector(".run-status"), words = row.querySelector("p").getBoundingClientRect(), undo = row.querySelector("button").getBoundingClientRect();
    return { extra: Math.round((row.getBoundingClientRect().height - words.height) * 10) / 10, wrapped: undo.top >= words.bottom - 1 };
  });
  if (line.wrapped) measured[`${label}: the Undo button takes a line of its own under the words, and the status line is ${line.extra}px taller`] = "recorded, a narrow window";
  else if (Math.abs(line.extra) > 0.5) findings.push(`${label}: the Undo button makes the status line ${line.extra}px taller than its words`);
  else measured[`${label}: the status line is as tall with the Undo button as its words alone`] = `${line.extra}px more`;
  // In a wide window, where every message is one line, the page must not move at all. The message before was the refusal of a run.
  if (size.width >= 1180) {
    if (JSON.stringify(calm) !== JSON.stringify(noted)) findings.push(`${label}: the Undo message moves the page: before ${JSON.stringify(calm)}, with it ${JSON.stringify(noted)}`);
    else measured[`${label}: the panel and the Run button keep their place when the Undo message appears`] = JSON.stringify(calm);
  }
  await button("Undo").focus();
  await page.keyboard.press("Enter");
  await button("Redo").waitFor();
  // the same button, used with the keyboard, still has the focus and shows it
  await page.waitForTimeout(250);
  const haloOfUndo = await page.evaluate(() => [document.activeElement.textContent, getComputedStyle(document.activeElement).boxShadow]);
  if (haloOfUndo[0] !== "Redo" || haloOfUndo[1] === "none") findings.push(`${label}: after Undo by the keyboard the focus is on "${haloOfUndo[0]}" with the halo ${haloOfUndo[1]}`);
  measured[`${theme}: halo of the Redo button in the status line`] = haloOfUndo[1];
  await audit("undone-with-redo");
  // a very long name in the message must not break the bar
  await openItem(0);
  await field("Name", card()).fill("a_variable_with_a_very_long_name_that_goes_on_and_on_Supercalifragilisticexpialidocious_and_more_without_a_break");
  await card().locator(".item-remove .btn").click();
  await button("Undo").waitFor();
  await audit("removed-long-name");
  await toList();
  await button("0/1 knapsack").click();
  await openSetup();
  await go("Data");
  await openItem(0);
  await button("Remove column weight").click();
  await page.getByRole("dialog").waitFor();
  await audit("dialog-remove-column-in-use");
  await page.keyboard.press("Escape");
  await field("Name of column 0").fill("mass");
  await button("Rename there too").waitFor();
  await audit("rename-offer");
  await haloOf("Rename there too", "the offer under a name");
  await haloOf("Remove column mass", "the Remove column button");
  await button("Rename there too").click();
  // the first solver of the knapsack: the second one was given a budget of two billion above
  if (narrow) await button("Show the project explorer").click();
  await page.locator('.sidebar [role=treeitem][data-key^="experiment."]').first().click();
  if (narrow) await page.locator("dialog.drawer[open]").waitFor({ state: "detached" });
  await button("Run").click();
  // the page stays on the solver after a run (decision 78), and its summary line opens the run's own page
  await page.locator(".latest-run").waitFor();
  await audit("run-of-a-solver");
  await haloOfControl(page.locator(".latest-run").getByRole("button"), "the Open Run button of the summary line");
  await page.locator(".latest-run").getByRole("button").click();
  await page.locator(".result").waitFor();

  // the documentation: pages of static text in the frame and the styles of the app. The cover, a chapter with formulas and a chapter with pictures of the app.
  for (const [file, name] of [["docs/", "docs-cover"], ["docs/basics/", "docs-chapter-with-formulas"], ["docs/first-project/", "docs-chapter-with-pictures"]]) {
    await leave(`${url}${file}`);
    await page.locator(".segmented").waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
    await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => {}))));
    await audit(name);
  }
  // a link of the text, reached with the keyboard: after the header, the choice of theme and the contents
  await leave(`${url}docs/`);
  await page.locator(".segmented").waitFor();
  const inText = () => page.evaluate(() => document.activeElement.closest(".page.guide") !== null);
  for (let n = 0; n < 60 && !(await inText()); n++) await page.keyboard.press("Tab");
  await page.waitForTimeout(250);
  const link = await page.evaluate(() => {
    const element = document.activeElement;
    return [element.textContent.trim(), element.closest(".page.guide") !== null, getComputedStyle(element.closest(".card") ?? element).boxShadow];
  });
  if (!link[1] || link[2] === "none") findings.push(`${label}: no focus halo on a link of the documentation: the focus is on "${link[0]}" with ${link[2]}`);
  measured[`${theme}: halo of a link of the documentation`] = link[2];
  await context.close();
  console.log(`  ${label}: ${number} screens`);
}

let browser;
for (let attempt = 1; !browser; attempt++) {
  try {
    browser = await chromium.launch({ channel: "chrome" });
  } catch (error) {
    if (attempt === 2) throw error;
    console.log("Chrome did not start. Trying once more.");
  }
}
/** Forced colors remove shadows, so the halo must be replaced there by an outline of the system. */
async function forcedColors(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, forcedColors: "active", bypassCSP: true });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Calibration line fit", exact: true }).waitFor();
  const seen = [];
  // the skip link, the links of the header, the theme choice, the entries of the sidebar and the page down to the first card, then a button and a field of the workspace
  const outlined = () => page.evaluate(() => {
    const element = document.activeElement;
    // the input of the theme choice is clipped away, so only an outline on its label counts
    const drawn = [element.closest(".segmented label") ?? element].find((e) => getComputedStyle(e).outlineStyle !== "none");
    return `${element.tagName}${element.type ? ` ${element.type}` : ""}: ${drawn ? `${getComputedStyle(drawn).outlineStyle} ${getComputedStyle(drawn).outlineWidth} on ${drawn.tagName}` : "NO OUTLINE"}`;
  });
  for (let n = 0; n < 30 && (await page.evaluate(() => document.activeElement.textContent.trim())) !== "Calibration line fit"; n++) {
    await page.keyboard.press("Tab");
    seen.push(await outlined());
  }
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Calibration line fit", "Tab reaches the first example");
  await page.keyboard.press("Enter");
  // the project opens on its Overview (S1.5), and Run is on the page of a solver (F53): the solver that the run bar names is opened
  await page.locator(".runbar .setup strong").waitFor();
  const setup = (await page.locator(".runbar .setup strong").innerText()).trim();
  await page.locator(".sidebar").getByRole("treeitem", { name: new RegExp(`^${escaped(setup)}`) }).first().click();
  await page.getByRole("button", { name: "Run", exact: true }).waitFor();
  for (const control of [page.getByRole("button", { name: "Run", exact: true }), page.getByLabel("Name of the solver"), page.getByLabel("Algorithm", { exact: true }), page.locator(".nav-item").first()]) {
    await control.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    seen.push(await outlined());
  }
  await context.close();
  console.log(`  forced colors: ${seen.join("; ")}`);
  for (const line of seen) if (line.includes("NO OUTLINE")) findings.push(`forced colors: the focus has no outline: ${line}`);
}

let failed = false;
try {
  console.log(`Chrome ${browser.version()}`);
  if (!process.argv[2]) await forcedColors(browser);
  for (const size of SIZES) for (const theme of ["light", "dark"]) await walk(browser, size, theme);
} catch (error) {
  failed = true;
  console.error(`\nThe walk stopped: ${error.stack}`);
}
console.log(`\n${screens} screens checked. ${findings.length} findings.`);
for (const finding of findings) console.log(`  ${finding}`);
console.log("\nMeasured focus halos (computed box shadows):");
for (const [what, value] of Object.entries(measured)) console.log(`  ${what}: ${value}`);
if (out) await writeFile(`${out}/findings.json`, JSON.stringify({ screens, findings, measured }, null, 2));
await browser.close();
process.exit(failed || findings.length ? 1 : 0);
