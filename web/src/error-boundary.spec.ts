// The error boundary of the workspace and the start page (M5). Run from web/ with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ErrorBoundary } from "./ui/ErrorBoundary.ts";

const fallback = (error: Error, reset: () => void) => createElement("p", { "data-reset": typeof reset }, `This page could not be shown. ${error.message}`);

test("the page shows while nothing failed", () => {
  assert.equal(renderToStaticMarkup(createElement(ErrorBoundary, { fallback }, createElement("main", null, "The page"))), "<main>The page</main>");
});

test("after an error the fallback shows with the error, and reset shows the page again", () => {
  const boundary = new ErrorBoundary({ fallback, children: "The page" });
  // what React does when a child throws while it is drawn
  boundary.state = ErrorBoundary.getDerivedStateFromError(new RangeError("Invalid time value"));
  assert.equal(renderToStaticMarkup(boundary.render() as any), '<p data-reset="function">This page could not be shown. Invalid time value</p>');
  // a thrown value that is not an Error still gives words
  assert.equal(ErrorBoundary.getDerivedStateFromError("plain text").error.message, "plain text");
  let next: unknown;
  boundary.setState = ((state: unknown) => (next = state)) as never;
  boundary.reset();
  assert.deepEqual(next, { error: undefined });
});
