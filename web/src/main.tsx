import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startScrollSpy, startTopButton } from "./ui/page.ts";
import { startTooltips } from "./ui/tooltip.ts";

startTooltips();
startTopButton();
startScrollSpy();
// Safari, and Firefox on macOS, do not focus a button on click. Without this a select's list did not close on Escape
// or on a click elsewhere, and a dialog gave the focus back to the page instead of to the button that opened it.
document.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (button && !button.disabled && document.activeElement !== button) button.focus({ preventScroll: true });
}, true);
createRoot(document.getElementById("root")!).render(<App />);
