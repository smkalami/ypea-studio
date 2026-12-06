// Takes pictures of the frame of every page (start page, a project, the documentation) from a
// running dev server:
//   node scripts/shot-frame.mjs <folder> [address]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const folder = process.argv[2], address = process.argv[3] ?? "http://localhost:5173/";
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const errors = [];
  let number = 0;
  for (const scheme of ["light", "dark"]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name, fullPage = false) => {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${folder}/${String(++number).padStart(2, "0")}-${scheme}-${name}.png`, fullPage });
    };
    const side = (name) => page.locator(".workspace > .sidebar").getByRole("button", { name });
    await page.goto(address);
    await page.getByRole("button", { name: "0/1 knapsack", exact: true }).waitFor();
    await shot("start");
    await page.getByRole("button", { name: "0/1 knapsack", exact: true }).click();
    await page.locator(".runbar").waitFor();
    await side(/^Variables/).click();
    await shot("variables");
    if (scheme === "light") {
      await page.locator("#part-variables [role=combobox]").first().click();
      await shot("type-list");
      await page.keyboard.press("Escape");
      await side(/^Functions/).click();
      await shot("functions");
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(1200);
      console.log("part in view after scrolling:", await page.locator(".workspace > .sidebar [aria-current]").innerText());
      await shot("scrolled");
      await side(/^Constraints/).click();
      await shot("constraints");
      await page.locator(".workspace > .sidebar ul").nth(1).getByRole("button").first().click();
      await page.locator(".panel [role=combobox]").first().click();
      await shot("solver-list");
      await page.keyboard.press("Escape");
      await shot("solver");
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.getByRole("button", { name: /^Run/ }).first().click();
      await page.waitForTimeout(1500);
      console.log("scroll after Run:", await page.evaluate(() => window.scrollY), page.url());
      await page.locator(".result").first().waitFor({ timeout: 120000 }).catch(() => {});
      await shot("after-run");
    }
    await page.goto(new URL("docs/", address).href);
    await shot("documentation");
    await page.goto(new URL("docs/basics/", address).href);
    await page.locator(".onpage a", { hasText: "The problem in symbols" }).click();
    await page.waitForTimeout(1200);
    console.log(scheme, "on this page marks:", await page.locator(".onpage [aria-current]").innerText());
    await shot("basics-symbols");
    await page.goto(new URL("docs/functions/", address).href);
    await page.locator(".onpage a", { hasText: "Functions" }).first().click();
    await page.waitForTimeout(1200);
    await shot("problem-functions");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1200);
    await shot("problem-end");
    await page.context().close();
  }
  if (errors.length) console.log("page errors:", errors);
} finally {
  await browser.close();
}
