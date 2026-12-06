// Takes pictures of the guide to the language, from a running dev server:
//   node scripts/shot-guide.mjs <folder> [address]
import { chromium } from "playwright-core";

const [folder, url = "http://localhost:5173/"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
try {
  for (const theme of ["light", "dark"]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page.getByRole("button", { name: "0/1 knapsack", exact: true }).click();
    await page.locator(".sidebar").getByRole("button", { name: /^Functions/ }).click();
    await page.locator("#part-functions").getByRole("button", { name: "What can I write?" }).click();
    const dialog = page.locator("dialog[open]");
    await dialog.waitFor();
    await page.screenshot({ path: `${folder}/guide-${theme}-1-open.png` });
    for (const title of ["Loops", "Names and changing a list", "Built-in functions and ops"]) await dialog.locator("summary", { hasText: title }).click();
    await dialog.locator("summary", { hasText: "Where code goes" }).click();
    await dialog.screenshot({ path: `${folder}/guide-${theme}-2-parts.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }
  console.log(errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors");
} finally {
  await browser.close();
}
