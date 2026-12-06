// Two helps for a long page, started once for the page: a round button that goes back to the
// top, and a sidebar that marks the section in view. Plain DOM, so the static documentation
// page uses them as the app does.

import arrowUp from "../icons/arrow-up.svg?raw";

/** The entries that follow the page: buttons of the start page's sidebar, and the links of "On this page" in the documentation. */
const SPIED = ".sidebar [data-spy], .onpage a[href^='#']";
/** How far under the header (or the top of the window, once the header has scrolled away) a section counts as the one in view. */
const LINE = 96;
const line = () => Math.max(0, document.querySelector("header.site")?.getBoundingClientRect().bottom ?? 0) + LINE;

/** Calls `work` at most once for each frame while the page scrolls. */
function onScroll(work: () => void): void {
  let waiting = false;
  window.addEventListener("scroll", () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => (waiting = false, work()));
  }, { passive: true });
}

/** A round button in the lower corner, shown soon after the page has moved: by a third of the window (owner feedback F7). */
export function startTopButton(): void {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-secondary btn-icon to-top";
  button.setAttribute("aria-label", "Back to the top");
  button.dataset.tip = "Back to the top";
  button.innerHTML = arrowUp;
  button.firstElementChild!.setAttribute("class", "icon");
  button.firstElementChild!.setAttribute("aria-hidden", "true");
  button.hidden = true;
  button.addEventListener("click", () => {
    window.scrollTo(0, 0);
    // the button goes away at the top, so the focus goes to the content
    document.getElementById("root")?.focus({ preventScroll: true });
  });
  document.body.append(button);
  onScroll(() => (button.hidden = window.scrollY < window.innerHeight / 3));
}

/**
 * Marks the entry of a sidebar whose section is in view. An entry is a link to an anchor of the
 * page in "On this page", or a button with `data-spy` that names the id of its section. The sidebar of a project
 * has neither: the workspace marks its own entries.
 */
export function startScrollSpy(): void {
  let quietUntil = 0;
  const entries = () => [...document.querySelectorAll<HTMLElement>(SPIED)];
  const mark = (current: HTMLElement | undefined) => {
    for (const entry of entries()) entry === current ? entry.setAttribute("aria-current", "true") : entry.removeAttribute("aria-current");
  };
  const update = () => {
    if (Date.now() < quietUntil) return;
    const all = entries();
    const at = line();
    let current: HTMLElement | undefined = all[0];
    for (const entry of all) {
      const section = document.getElementById(entry.dataset.spy ?? entry.getAttribute("href")!.slice(1));
      if (section && section.getBoundingClientRect().top <= at) current = entry;
    }
    // the last sections may be too short to reach the line
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = all.at(-1);
    mark(current);
  };
  // an entry that was chosen stays marked while the page moves to it, also when its section cannot reach the line
  document.addEventListener("click", (event) => {
    const entry = (event.target as Element).closest<HTMLElement>(SPIED);
    if (!entry) return;
    // the page moves smoothly, so the pause lasts until the move has ended
    quietUntil = Date.now() + 1500;
    mark(entry);
  });
  window.addEventListener("scrollend", () => (quietUntil = 0));
  onScroll(update);
  window.addEventListener("load", update);
}
