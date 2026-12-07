// Takes pictures of "Insert Snippet" (decision 52, part C) from a running dev server, and checks
// it with the keyboard: the picker, a search with its previews, the objective after inserting a
// call, one Undo, and Functions after inserting a function with the keyboard only.
//   node scripts/shot-snippets.mjs <folder> [address]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const folder = process.argv[2], address = process.argv[3] ?? "http://localhost:5173/";
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const log = (...words) => console.log(...words);
try {
  const errors = [];
  for (const scheme of ["light", "dark"]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name, target = page) => {
      await page.waitForTimeout(500);
      await target.screenshot({ path: `${folder}/${scheme}-${name}.png` });
    };
    const text = (where) => page.locator(`${where} .cm-content`).first().innerText();
    const focused = () => page.evaluate(() => {
      const a = document.activeElement;
      return a ? `${a.tagName.toLowerCase()}${a.className ? `.${String(a.className).split(" ")[0]}` : ""} "${(a.getAttribute("aria-label") ?? a.textContent ?? "").trim().slice(0, 40)}"` : "none";
    });
    await page.goto(new URL("#/example/tsp", address).href);
    await page.waitForURL(/#\/project\//);
    const project = page.url().replace(/\/$/, "");

    // the objective: its expression is selected, and the call of a snippet takes its place
    await page.goto(`${project}/objective`);
    const objective = page.locator(".code-editor").first();
    await objective.locator(".cm-content").waitFor();
    await objective.locator(".cm-content").click();
    await page.keyboard.press("Control+a");
    await page.getByRole("button", { name: "Insert Snippet" }).first().click();
    await page.locator("dialog[open]").waitFor();
    log(scheme, "focus when the picker opens:", await focused());
    await shot("picker", page.locator("dialog[open]"));
    if (scheme === "dark") {
      await page.context().close();
      continue;
    }
    await page.keyboard.type("tour");
    await shot("search-preview", page.locator("dialog[open]"));
    await page.keyboard.press("Tab");
    log("focus after Tab:", await focused());
    await page.keyboard.press("Enter");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    await page.waitForTimeout(800);
    log("focus after the insertion:", await focused());
    log("objective after the insertion:", JSON.stringify(await text(".code-editor")));
    await shot("objective-inserted");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(800);
    log("objective after one Ctrl+Z:", JSON.stringify(await text(".code-editor")));
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(800);

    // Functions: the function of tour_length was added. A second snippet goes in at the end, by keyboard only.
    await page.goto(`${project}/functions`);
    const functions = page.locator(".code-editor").first();
    await functions.locator(".cm-content").waitFor();
    log("functions before:", JSON.stringify(await text(".code-editor")));
    await functions.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    log("focus after Escape and Tab:", await focused());
    await page.keyboard.press("Enter");
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.type("squared excess");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    await page.waitForTimeout(800);
    log("focus after the insertion:", await focused());
    log("functions after:", JSON.stringify(await text(".code-editor")));
    await shot("functions-inserted");
    // Escape closes the picker without a change
    await page.getByRole("button", { name: "Insert Snippet" }).first().click();
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.type("nothing like this");
    await shot("search-empty", page.locator("dialog[open]"));
    // the first Escape clears a search field that holds text, as browsers do, and the second closes the dialog
    await page.keyboard.press("Escape");
    log("search after one Escape:", JSON.stringify(await page.locator("dialog[open] input[type=search]").inputValue()));
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    log("focus after the second Escape:", await focused());

    // Undo across the two stores: Ctrl+Z in the editor, then Edit > Undo, each on a fresh insertion into the objective
    const pick = async (words) => {
      await page.getByRole("button", { name: "Insert Snippet" }).first().click();
      await page.locator("dialog[open]").waitFor();
      await page.keyboard.type(words);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.locator("dialog[open]").waitFor({ state: "detached" });
      await page.waitForTimeout(800);
    };
    const functionsText = async () => {
      await page.goto(`${project}/functions`);
      await page.locator(".code-editor .cm-content").first().waitFor();
      return JSON.stringify(await text(".code-editor"));
    };
    await page.goto(`${project}/objective`);
    await page.locator(".code-editor .cm-content").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" + ");
    await pick("count above");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(800);
    log("objective after Ctrl+Z:", JSON.stringify(await text(".code-editor")));
    log("functions after Ctrl+Z (count_above stays?):", await functionsText());
    await page.goto(`${project}/objective`);
    await page.locator(".code-editor .cm-content").first().click();
    await page.keyboard.press("Control+End");
    await pick("variance");
    await page.getByRole("menuitem", { name: "Edit" }).or(page.getByRole("button", { name: "Edit", exact: true })).first().click();
    await page.getByRole("menuitem", { name: /^Undo/ }).click();
    await page.waitForTimeout(800);
    log("objective after Edit > Undo:", JSON.stringify(await text(".code-editor")));
    log("functions after Edit > Undo (variance gone?):", await functionsText());

    // the objective written as Python code: the call goes in its function, and the snippet's function above it
    await page.goto(`${project}/objective`);
    await page.getByText("Python code", { exact: true }).first().click();
    await page.waitForTimeout(800);
    const code = page.locator(".code-editor").first();
    log("objective code before:", JSON.stringify(await code.locator(".cm-content").innerText()));
    await code.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("End");
    await page.keyboard.type(" + ");
    await pick("path length");
    log("objective code after:", JSON.stringify(await code.locator(".cm-content").innerText()));
    await page.keyboard.type(" + 0");
    await page.waitForTimeout(800);
    log("objective code after typing:", JSON.stringify(await code.locator(".cm-content").innerText()));
    await shot("objective-code-inserted");
    log("functions with the objective's code:", await functionsText());

    // a constraint's right side
    await page.goto(`${project}/constraints`);
    await page.getByRole("button", { name: "Add Constraint" }).first().click();
    await page.waitForTimeout(800);
    const right = page.locator(".code-editor").nth(1);
    await right.locator(".cm-content").click();
    await page.getByRole("button", { name: "Insert Snippet" }).nth(1).click();
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.type("budget gap");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    await page.waitForTimeout(800);
    log("right side after:", JSON.stringify(await right.locator(".cm-content").innerText()));
    await shot("constraint-inserted");
    log("functions with the constraint:", await functionsText());
    await page.context().close();
  }
  if (errors.length) console.log("page errors:", errors);
} finally {
  await browser.close();
}
