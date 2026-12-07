// Takes pictures of the known instances and the import of the problem library (decision 52, part B)
// from a running dev server: the gallery, a dialog with a known instance in both themes, the
// import of a TSPLIB file with its tour, its run with the gap to the optimum, a refused file, and
// the chapter of the documentation.
//   node scripts/shot-instances.mjs <folder> <folder with berlin52.tsp and berlin52.opt.tour> [address]
// TSPLIB states no license, so its files are not in the project: download them from TSPLIB first.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const folder = process.argv[2], files = process.argv[3], address = process.argv[4] ?? "http://localhost:5173/";
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const errors = [];
  for (const scheme of ["light", "dark"]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name, target = page) => {
      await page.waitForTimeout(600);
      await target.screenshot({ path: `${folder}/${scheme}-${name}.png`, ...(target === page && { fullPage: false }) });
    };
    const openCard = async (type) => {
      await page.goto(address);
      await page.locator("#problems-heading").waitFor();
      await page.locator(".problem-types").getByRole("button", { name: type }).click();
      await page.locator("dialog[open]").waitFor();
    };
    // a known instance in the dialog of its type
    await openCard("Job Shop Scheduling");
    await page.locator("dialog[open] .select-trigger").click();
    await page.getByRole("option", { name: /^ft06/ }).click();
    await shot("dialog-instance", page.locator("dialog[open]"));
    if (scheme === "dark") {
      await page.context().close();
      continue;
    }
    // the gallery with its cards
    await page.keyboard.press("Escape");
    await page.locator(".workspace > .sidebar").getByRole("button", { name: /^New Problem/ }).click();
    await shot("gallery");
    // a refused file says why, and the dialog stays open
    await openCard("Traveling Salesman");
    const bad = join(tmpdir(), "bad.tsp");
    writeFileSync(bad, "NAME: bad\nTYPE: TSP\nDIMENSION: 3\nEDGE_WEIGHT_TYPE: EUC_3D\nNODE_COORD_SECTION\n1 0 0 0\n2 1 1 1\n3 2 2 2\nEOF\n");
    await page.locator("dialog[open] input[type=file]").setInputFiles(bad);
    await page.locator("dialog[open] [role=alert]").waitFor();
    await shot("import-refused", page.locator("dialog[open]"));
    // berlin52 with its optimal tour, imported from the dialog, then its functions and a run
    await page.locator("dialog[open] input[type=file]").setInputFiles([join(files, "berlin52.tsp"), join(files, "berlin52.opt.tour")]);
    await page.waitForURL(/#\/project\//);
    const project = page.url().replace(/\/$/, "");
    await page.goto(`${project}/functions`);
    await page.waitForTimeout(1500);
    await shot("import-functions");
    await page.goto(`${project}/solver/~first`);
    await page.getByRole("button", { name: /^Run/ }).first().click();
    await page.locator(".result").first().waitFor({ timeout: 180000 });
    await page.waitForTimeout(1500);
    await page.locator(".result .facts").first().scrollIntoViewIfNeeded();
    await shot("tsplib-run-gap");
    await page.screenshot({ path: `${folder}/${scheme}-tsplib-run-full.png`, fullPage: true });
    // the chapter of the documentation
    await page.goto(`${address}docs/instances/`);
    await page.locator("table").first().waitFor();
    await page.screenshot({ path: `${folder}/${scheme}-docs-instances.png`, fullPage: true });
    await page.context().close();
  }
  if (errors.length) console.log("page errors:", errors);
} finally {
  await browser.close();
}
