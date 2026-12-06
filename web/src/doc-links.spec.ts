import assert from "node:assert/strict";
import { test } from "node:test";
import { address, DOC_PAGES, pageAt } from "../docs-frame.ts";
import { DOC_LINKS } from "./doc-links.ts";

test("every address the app links to is a page of the documentation", () => {
  const pages = DOC_PAGES.map(address);
  for (const link of Object.values(DOC_LINKS)) assert.ok(pages.includes(link.split("#")[0]), link);
});

test("a page is found by its path, in the build and in the dev server", () => {
  assert.equal(pageAt("/docs/index.html"), 0);
  assert.equal(pageAt("/docs/"), 0);
  assert.equal(DOC_PAGES[pageAt("/docs/basics/index.html")].slug, "basics");
  assert.equal(DOC_PAGES[pageAt("docs/basics/")].slug, "basics");
  assert.equal(pageAt("/index.html"), -1);
  assert.equal(pageAt("/docs/nothing/index.html"), -1);
});
