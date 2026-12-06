// Pictures of the experiment and of the code editor: node scripts/shot-feedback.mjs <address> <folder> <label>
// At 1440 and 390 px wide. The screens with code are taken in the light and in the dark theme.
import { chromium } from "playwright-core";

const [site, folder, label = "now"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
for (const width of [1440, 390]) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  const shot = (name, whole = true) => page.screenshot({ path: `${folder}/${label}-${name}-${width}.png`, fullPage: whole });
  // the code screens, in both themes. The theme follows the system until the visitor chooses one.
  const both = async (name, whole = true) => {
    await shot(`${name}-light`, whole);
    await page.emulateMedia({ colorScheme: "dark" });
    // colors change with a short transition
    await page.waitForTimeout(400);
    await shot(`${name}-dark`, whole);
    await page.emulateMedia({ colorScheme: "light" });
  };
  const side = async (name) => {
    const entry = page.locator(".sidebar").getByRole("button", { name: new RegExp(`^${name}`) });
    // at narrow widths the parts are in a drawer behind a menu button
    if (!(await entry.isVisible())) await page.getByRole("button", { name: "Show the parts of the project", exact: true }).click();
    await entry.click();
    await page.waitForTimeout(400);
  };
  await page.goto(site);
  await page.getByRole("button", { name: "Traveling salesman", exact: true }).click();
  await page.getByRole("heading", { name: "Traveling salesman", exact: true }).waitFor();
  await shot("1-project");
  await side("Quick run");
  await shot("2-experiment");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.locator(".result").filter({ hasText: /solution found/ }).waitFor({ timeout: 120_000 });
  await page.waitForTimeout(400);
  // what the window shows after Run, and then the whole page
  await shot("3-after-run-window", false);
  await shot("3-after-run");
  await side("Functions");
  await page.locator(".code-editor").first().waitFor();
  await both("4-functions");
  await side("Objective");
  await both("5-objective");
  // a completion: the helpers of ops, from the list of the language itself
  await page.locator(".code-editor .cm-content").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" + ops.s");
  await page.locator(".cm-tooltip-autocomplete").waitFor();
  await both("6-completion", false);
  await page.keyboard.press("Escape");
  // an empty Functions part and its example, on a blank project
  await page.getByRole("button", { name: "All projects" }).click();
  await page.getByRole("button", { name: "New blank project", exact: true }).click();
  await page.getByRole("heading", { name: "Untitled project", exact: true }).waitFor();
  await side("Functions");
  await shot("7-functions-empty");
  await page.getByRole("button", { name: "Insert an example", exact: true }).click();
  await page.locator(".code-editor .cm-content").first().click();
  await both("8-functions-example");
  await side("Constraints");
  await page.getByRole("button", { name: "Add a constraint", exact: true }).click();
  await page.getByLabel("Left side", { exact: true }).click();
  await page.keyboard.type("excess(x, 1");
  // an editor measures itself when it comes into the window, and a picture of the whole page does not bring it there
  await page.getByLabel("Right side", { exact: true }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  await both("9-constraint");
  await page.context().close();
}
await browser.close();
