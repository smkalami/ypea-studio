// The pages of the documentation. Their words are static HTML (docs/**/index.html inside the frame of docs-frame.ts), so they read without scripts.
// This adds the styles of the app, the menu bar, the theme choice and the tooltips.

import { createRoot } from "react-dom/client";
import { DOC_LINKS } from "./doc-links.ts";
import { COMMAND_IDS, useCommands } from "./ui/commands.ts";
import { ThemeSwitch } from "./ui/controls.tsx";
import { MenuBar } from "./ui/MenuBar.tsx";
import { startScrollSpy, startTopButton } from "./ui/page.ts";
import { startTooltips } from "./ui/tooltip.ts";

startTooltips();
startTopButton();
startScrollSpy();

// Code is shown with the colors of the editor (owner decision 34). The script of the editor loads only on a page that shows code.
const samples = document.querySelectorAll<HTMLElement>("pre.sample");
if (samples.length) {
  void import("./editor/editor.ts").then(({ highlight }) => {
    for (const sample of samples) {
      sample.replaceChildren(...highlight(sample.textContent ?? "").map((piece) => (piece.className ? Object.assign(document.createElement("span"), { className: piece.className, textContent: piece.text }) : piece.text)));
    }
  });
}
createRoot(document.getElementById("bar-tools")!).render(<ThemeSwitch />);

/** The menu bar of a page of the documentation: View and Help work here, and the work on projects is done in the app. */
function DocsMenu() {
  useCommands({
    ...Object.fromEntries(COMMAND_IDS.map((id) => [id, "Available in the app, not in the documentation"])),
    "help.about": () => location.assign(DOC_LINKS.about),
  });
  return <MenuBar />;
}
createRoot(document.getElementById("bar-menu")!).render(<DocsMenu />);
