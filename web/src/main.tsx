import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startScrollSpy, startTopButton } from "./ui/page.ts";
import { startTooltips } from "./ui/tooltip.ts";

startTooltips();
startTopButton();
startScrollSpy();
createRoot(document.getElementById("root")!).render(<App />);
