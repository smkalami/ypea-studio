// Takes pictures of the problem library (New Problem) from a running dev server: the gallery in both
// themes, the dialog of one type, and two generated projects after a run.
//   node scripts/shot-problems.mjs <folder> [address]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const folder = process.argv[2], address = process.argv[3] ?? "http://localhost:5173/";
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const errors = [];
  for (const scheme of ["light", "dark"]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name, fullPage = false) => {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${folder}/${scheme}-${name}.png`, fullPage });
    };
    await page.goto(address);
    await page.locator("#problems-heading").waitFor();
    await page.locator(".workspace > .sidebar").getByRole("button", { name: /^New Problem/ }).click();
    await shot("gallery");
    if (scheme === "dark") {
      await page.context().close();
      continue;
    }
    // one dialog, then two projects run with their suggested solver
    for (const [type, name] of [["Job Shop Scheduling", "job-shop"], ["Curve Fitting", "curve-fit"]]) {
      await page.goto(address);
      await page.locator("#problems-heading").waitFor();
      await page.locator(".problem-types").getByRole("button", { name: type }).click();
      await page.locator("dialog[open]").waitFor();
      if (name === "job-shop") await shot("dialog");
      await page.getByRole("button", { name: "Create Project" }).click();
      await page.waitForURL(/#\/project\//);
      await page.goto(`${page.url().replace(/\/$/, "")}/solver/~first`);
      await page.getByRole("button", { name: /^Run/ }).first().click();
      await page.locator(".result").first().waitFor({ timeout: 120000 });
      await page.waitForTimeout(1500);
      await shot(`${name}-after-run`, true);
    }
    await page.context().close();
  }
  if (errors.length) console.log("page errors:", errors);
} finally {
  await browser.close();
}
