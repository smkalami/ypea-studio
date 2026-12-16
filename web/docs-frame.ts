// The frame of the documentation, which is one book. Each chapter is a static HTML file that holds
// only its own text between two placeholders, and the build puts the same frame around each: the
// header, the contents on the left by part, "On this page" on the right, the way to the previous
// and the next chapter, and the related topics. The pages read without scripts.
//
// Addresses (owner feedback F65): the cover is docs/index.html and each chapter docs/<slug>/index.html, so the site
// shows /docs/ and /docs/<slug>/. In the sources and in this file every "./" means the root of the site, where the
// app is ("./#/example/tsp", "./docs/basics/", "./docs-img/x.png"). The frame then turns each "./" into the way up
// from the page ("../" or "../../"), so that every link is relative and the site works under any base path.

import { readFileSync } from "node:fs";
import { INSTANCES } from "../examples/instances/index.ts";

export interface DocPage {
  /** The folder of the page under docs/, "" for the cover. Its address is docs/<slug>/ (owner feedback F65). */
  slug: string;
  title: string;
  /** A shorter title for the contents in the sidebar, where the full one would wrap (F66). */
  short?: string;
  /** One line for the table of contents on the first page. */
  about: string;
  /** The part of the book: an index of DOC_PARTS. The first page, the cover, has none. */
  part?: number;
  /** Slugs of related pages. */
  related: string[];
}

export const DOC_PARTS = [
  { id: "basics", title: "Part 1: Foundations", about: "Optimization from the start: what a problem is made of, how a metaheuristic searches, and how results are compared fairly. No software is needed to read it." },
  { id: "using-studio", title: "Part 2: Using Studio", about: "The app from a first project to an experiment and an exported Python script, in the order of the work." },
  { id: "reference", title: "Part 3: Examples and Reference", about: "The twelve worked examples, the problem library, the known instances, the limits, the other tools of YPEA, and how to cite." },
];

/** The chapters, in the order they are read. The position in this list is the number of the chapter. */
export const DOC_PAGES: DocPage[] = [
  { slug: "", title: "Start Here", about: "What YPEA Studio is, and the contents of this book.", related: ["basics", "first-project", "examples"] },
  { part: 0, slug: "basics", title: "What an Optimization Problem Is", short: "Optimization Problems", about: "Variables, an objective and constraints, in words and in symbols.", related: ["variable-types", "feasibility", "first-project"] },
  { part: 0, slug: "variable-types", title: "Variables and Their Types", about: "The eleven kinds of decision that Studio knows, and how to pick one.", related: ["codes", "data-variables"] },
  { part: 0, slug: "feasibility", title: "Objective, Constraints and Feasibility", short: "Feasibility", about: "What \"better\" means when a solution must also keep limits.", related: ["objective-constraints", "candidate"] },
  { part: 0, slug: "search", title: "How Metaheuristics Search", short: "Metaheuristic Search", about: "Populations, exploring and exploiting, the budget and the seed.", related: ["solvers", "randomness"] },
  { part: 0, slug: "codes", title: "Codes and Decoding", about: "How one solver can work on numbers, orderings and groups alike.", related: ["variable-types", "solvers"] },
  { part: 0, slug: "randomness", title: "Randomness and Fair Comparison", short: "Fair Comparison", about: "Why one run is one sample, and how to compare solvers honestly.", related: ["compare", "run"] },
  { part: 1, slug: "first-project", title: "A First Project", about: "The knapsack example from the start page to a result, step by step.", related: ["workspace", "run"] },
  { part: 1, slug: "workspace", title: "The Workspace", about: "The Project Explorer, the menu bar, saving, one editing tab, undo, removing, renaming and keyboard shortcuts.", related: ["first-project", "export", "limits"] },
  { part: 1, slug: "data-variables", title: "Data and Variables", about: "Tables, matrices, vectors and numbers, and saying what the solver may change.", related: ["variable-types", "objective-constraints"] },
  { part: 1, slug: "objective-constraints", title: "The Objective and the Constraints", short: "Objective and Constraints", about: "Expressions, presets, tolerances, and how a breach reads.", related: ["feasibility", "functions"] },
  { part: 1, slug: "functions", title: "Functions and the Language", short: "Functions and Language", about: "Python code for what one expression cannot hold, snippets, Try It, details of a solution, and what the language allows.", related: ["objective-constraints", "export"] },
  { part: 1, slug: "candidate", title: "Solution Visualization and the Candidate Test", short: "Visualize and Test", about: "See a solution as a picture, and test one by hand before any run.", related: ["feasibility", "run"] },
  { part: 1, slug: "solvers", title: "Solvers and Their Settings", about: "The twenty-nine solvers of one objective and the five of several, when each fits, and what the settings do.", related: ["search", "codes", "objectives", "run"] },
  { part: 1, slug: "run", title: "Run and Read a Result", about: "The run bar, the page of a run, its population, and the list of all runs.", related: ["randomness", "compare"] },
  { part: 1, slug: "compare", title: "Experiments Over Many Runs", short: "Experiments", about: "Repeated runs with their own seeds, described side by side, with optional statistical tests.", related: ["randomness", "objectives", "export"] },
  { part: 1, slug: "objectives", title: "Several Objectives", about: "Pareto fronts, the five solvers that find them, and the indicators that measure them.", related: ["feasibility", "solvers", "compare"] },
  { part: 1, slug: "export", title: "Export and Continue in Python", short: "Export", about: "Project files, the report, data, pictures, and the script for ypea.", related: ["ecosystem", "limits"] },
  { part: 2, slug: "examples", title: "The Worked Examples and the Problem Library", short: "Examples and Library", about: "Twelve projects to open, each with what it teaches, and the generators, benchmark functions and design problems of the start page.", related: ["first-project", "solvers", "instances"] },
  { part: 2, slug: "instances", title: "Known Instances and Imported Files", short: "Known Instances", about: "The instances from the literature that ship with the app, with their sources, citations and licenses, and the TSPLIB and CVRPLIB files it imports.", related: ["examples", "limits"] },
  { part: 2, slug: "limits", title: "Limits and Privacy", about: "What the app does not do, and what stays on your computer.", related: ["workspace", "instances", "about"] },
  { part: 2, slug: "ecosystem", title: "The YPEA Ecosystem", about: "YPEA in Python, YPEA for MATLAB and YPEA Studio: where the code and the documentation of each are.", related: ["", "about"] },
  { part: 2, slug: "about", title: "About, Citing and Roadmap", short: "About and Citing", about: "Who made it, how to cite it, and what is planned.", related: ["", "ecosystem"] },
];

/** The owner's profile on the Yarpiz site: the one address his name links to (owner decision 44). */
export const PROFILE = "https://yarpiz.com/author/mostapha-kalami-heris";
const AUTHOR =
  `<a href="${PROFILE}">Mostapha Kalami Heris</a> (<a href="https://orcid.org/0000-0002-2425-3796">ORCID</a>, <a href="https://github.com/smkalami">GitHub</a>, <a href="https://linkedin.com/in/smkalami">LinkedIn</a>, <a href="https://x.com/smkalami">X</a>)`;
/** The sentence about the author. The owner wants it in three places only: the first page, the ecosystem page and the About dialog of the app. */
export const CREATED_BY = `The YPEA framework and its tools, YPEA Studio among them, were created and are maintained by ${AUTHOR}.`;

/** The drawing inside an icon file of the app, as inline SVG for a static page. */
const icon = (name: string) =>
  readFileSync(new URL(`./src/icons/${name}.svg`, import.meta.url), "utf8")
    .replace(/^[\s\S]*?<svg[^>]*>/, '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">')
    .replace(/\s*\n\s*/g, "");

/** The header of the app (index.html), so that every page has the same one. Its menu bar is drawn by the script of the page (guide.tsx). */
function header(): string {
  const app = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const top = app.slice(app.indexOf('<a class="skip-link"'), app.indexOf("</header>") + "</header>".length);
  return top.replace(/<!--[\s\S]*?-->\s*/g, "");
}

/**
 * The products of the ecosystem page, side by side. Python and MATLAB have the same rows, so that they read alike.
 * Their marks are neutral icons: the logos of Python and MATLAB are trademarks of others.
 */
const PRODUCTS = [
  {
    id: "studio", name: "YPEA Studio", icon: "app-window", main: ["./", "Open YPEA Studio"],
    what: "The browser app, and the subject of this book. A problem is described in forms and in a little Python, and it is solved in the browser.",
    rows: [
      ["Install", "Nothing to install: it runs in the browser."],
      ["Documentation", '<a href="./docs/">This book</a>'],
      ["Source", '<a href="https://github.com/smkalami/ypea-studio">smkalami/ypea-studio</a> on GitHub'],
      ["Releases", 'The site is always the latest version, see <a href="./docs/about/#roadmap">the roadmap</a>'],
      ["Cite", '<a href="https://doi.org/10.5281/zenodo.25031349">10.5281/zenodo.25031349</a>, all versions'],
    ],
  },
  {
    id: "python", name: "YPEA for Python", icon: "package", main: ["https://github.com/smkalami/ypea-python", "Go to YPEA for Python"],
    what: "The library <code>ypea</code>: the solvers for scripts, notebooks and larger programs.",
    rows: [
      ["Install", "<code>pip install ypea</code>"],
      ["Documentation", '<a href="https://smkalami.github.io/ypea-docs/">YPEA documentation</a>, the Python tab'],
      ["Source", '<a href="https://github.com/smkalami/ypea-python">smkalami/ypea-python</a> on GitHub'],
      ["Releases", '<a href="https://pypi.org/project/ypea/">ypea on PyPI</a> and <a href="https://smkalami.github.io/ypea-docs/changelog/">the changelog</a>'],
      ["Cite", '<a href="https://doi.org/10.5281/zenodo.24744973">10.5281/zenodo.24744973</a>, all versions'],
    ],
  },
  {
    id: "matlab", name: "YPEA for MATLAB", icon: "square-sigma", main: ["https://github.com/smkalami/ypea", "Go to YPEA for MATLAB"],
    what: "The toolbox, which YPEA started as, for people who work in MATLAB, with the same solvers and types of variables.",
    rows: [
      ["Install", '<a href="https://smkalami.github.io/ypea-docs/getting-started/">Getting started</a>: add the toolbox to the MATLAB path'],
      ["Documentation", '<a href="https://smkalami.github.io/ypea-docs/">YPEA documentation</a>, the MATLAB tab, and <a href="https://smkalami.github.io/ypea-docs/api-m/core/">its reference</a>'],
      ["Source", '<a href="https://github.com/smkalami/ypea">smkalami/ypea</a> on GitHub'],
      ["Releases", '<a href="https://github.com/smkalami/ypea/releases/latest">The latest release of the toolbox</a>'],
      ["Cite", '<a href="https://doi.org/10.5281/zenodo.24840979">10.5281/zenodo.24840979</a>, all versions'],
    ],
  },
];
/** The YPEA banner, a copy of the hero of ../YPEA Brand/Logos/Hero (never edited, owner decision 35), as wide as the text. */
const BANNER = '<img class="eco-banner" src="./ypea-hero-1600x500.svg" alt="YPEA, Yarpiz Evolutionary Algorithms: define your optimization problem once, solve it with any metaheuristic." width="1600" height="500" />';
const ECOSYSTEM = `<ul class="products">
${PRODUCTS.map((p) => `          <li class="card is-static">
            <h3 id="${p.id}">${icon(p.icon)}${p.name}</h3>
            <p>${p.what}</p>
            <dl class="facts">${p.rows.map(([term, text]) => `<dt>${term}</dt><dd>${text}</dd>`).join("")}</dl>
            <a class="btn btn-secondary" href="${p.main[0]}">${p.main[1]}</a>
          </li>`).join("\n")}
        </ul>`;

const page = (slug: string) => DOC_PAGES.find((p) => p.slug === slug)!;
/** The address of a page from the root of the site, always with its closing slash. */
export const address = (p: DocPage) => (p.slug ? `./docs/${p.slug}/` : "./docs/");
/** A chapter by its number and name. The cover has no number. */
const number = (p: DocPage) => (DOC_PAGES.indexOf(p) ? `${DOC_PAGES.indexOf(p)}. ` : "");
const named = (p: DocPage) => number(p) + p.title;
const link = (slug: string) => `<a href="${address(page(slug))}">${named(page(slug))}</a>`;
const inPart = (part: number) => DOC_PAGES.filter((p) => p.part === part);

/** The pixel size of a PNG picture of the app, so that the page keeps its room before it has loaded. */
function sized(html: string): string {
  return html.replace(/<img src="\.\/(docs-img\/[a-z0-9-]+\.png)"/g, (tag, name) => {
    const bytes = readFileSync(new URL(`./public/${name}`, import.meta.url));
    return `${tag} width="${bytes.readUInt32BE(16)}" height="${bytes.readUInt32BE(20)}"`;
  });
}

/** The page that a path of the site names ("/docs/basics/index.html", "docs/index.html"), or -1. */
export const pageAt = (path: string) => {
  const match = /(?:^|\/)docs\/(?:([a-z0-9-]+)\/)?(?:index\.html)?$/.exec(path.split(/[?#]/)[0]);
  return match ? DOC_PAGES.findIndex((p) => p.slug === (match[1] ?? "")) : -1;
};

/** The page that an old address (guide.html, guide-<slug>.html) now sends the browser to. Old links must keep working. */
export function redirect(p: DocPage): string {
  const to = address(p).slice(2);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${p.title} · YPEA Studio documentation</title>
    <link rel="canonical" href="./${to}" />
    <meta http-equiv="refresh" content="0; url=./${to}" />
    <script>location.replace("./${to}" + location.hash)</script>
  </head>
  <body>
    <p>This page has moved to <a href="./${to}">${p.title}</a>.</p>
  </body>
</html>
`;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TYPE_NAMES: Record<string, string> = { vrp: "Vehicle Routing", knapsack: "Knapsack", assignment: "Assignment", coloring: "Graph Coloring", bin_packing: "Bin Packing", facility_location: "Facility Location", portfolio: "Portfolio", job_shop: "Job Shop Scheduling" };
/** The known instances that ship with the app, from their records (examples/instances/index.ts), so that this page never disagrees with the gallery: a table of the values, then a list of the citations and licenses. */
const INSTANCE_TABLE = `<div class="table-box" tabindex="0" role="group" aria-label="The known instances, one per row">
          <table class="table">
            <thead><tr><th scope="col">Instance</th><th scope="col">Type</th><th scope="col">Size</th><th scope="col" class="num">Best known value</th><th scope="col">Value from</th></tr></thead>
            <tbody>
${INSTANCES.map((r) => `              <tr><th scope="row"><a href="${r.url}">${escape(r.name)}</a></th><td>${TYPE_NAMES[r.type] ?? r.type}</td><td>${escape(r.size)}</td><td class="num">${r.best.value.toLocaleString("en-US", { maximumFractionDigits: 10 })}</td><td><a href="${r.best.url}">${escape(r.best.source)}</a></td></tr>`).join("\n")}
            </tbody>
          </table>
        </div>
        <h3 id="citations">Citations and licenses</h3>
        <ul>
${INSTANCES.map((r) => `          <li><strong>${escape(r.name)}.</strong> ${escape(r.citation)} Source: <a href="${r.url}">${escape(r.source)}</a>, fetched ${r.fetched}. License: ${r.licenseUrl ? `<a href="${r.licenseUrl}">${escape(r.license)}</a>` : escape(r.license)}</li>`).join("\n")}
        </ul>`;

/** Puts the frame around a page of the documentation, named by its path. Any other page comes back as it is. */
export function frameDocs(html: string, path: string): string {
  const at = pageAt(path);
  if (at < 0) return html;
  const root = at ? "../../" : "../";
  const here = DOC_PAGES[at], previous = DOC_PAGES[at - 1], next = DOC_PAGES[at + 1];
  // the table of contents of the cover goes in first, because its parts are sections of that page
  html = sized(html).replace("%YPEA_BANNER%", BANNER).replace("%ECOSYSTEM%", ECOSYSTEM).replace("%INSTANCES%", INSTANCE_TABLE).replace("%DOCS_PAGES%", DOC_PARTS.map((part, n) => `<h3 id="${part.id}">${part.title}</h3>
          <p>${part.about}</p>
          <ol class="cards">
${inPart(n).map((p) => `            <li class="card"><a class="card-link" href="${address(p)}"><span class="card-title">${named(p)}</span></a><span class="card-text">${p.about}</span></li>`).join("\n")}
          </ol>`).join("\n          "));
  const sections = [...html.matchAll(/<h3 id="([^"]+)"[^>]*>(.*?)<\/h3>/g)].map(([, id, text]) => `<li><a class="nav-item" href="#${id}">${text.replace(/<svg[\s\S]*?<\/svg>/g, "")}</a></li>`);
  // a button with a chevron that points the way: before "Previous", after "Next"
  const step = (next: boolean, to?: DocPage) =>
    to ? `<a class="btn btn-secondary" href="${address(to)}" rel="${next ? "next" : "prev"}">${next ? "" : icon("chevron-left")}<span class="pager-text"><span class="pager-way">${next ? "Next" : "Previous"}</span><span class="pager-title">${named(to)}</span></span>${next ? icon("chevron-right") : ""}</a>` : "";
  const entry = (p: DocPage) => `          <li><a class="nav-item" href="${address(p)}"${p === here ? ' aria-current="page"' : ""}>${number(p)}${p.short ?? p.title}</a></li>`;
  const parts: Record<string, string> = {
    "%DOCS_HEAD%": `<title>${here.title} · YPEA Studio documentation</title>
    <link rel="icon" href="./favicon.ico" sizes="48x48" />
    <link rel="icon" href="./favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <meta name="app-root" content="${root}" />
    <meta property="og:image" content="https://ypea.yarpiz.com/ypea-share-1200x627.png" />
    <link rel="stylesheet" href="/src/styles/tokens.css" />
    <link rel="stylesheet" href="/src/styles/base.css" />
    <link rel="stylesheet" href="/src/styles/components.css" />
    <link rel="stylesheet" href="/src/styles/editor.css" />
    <link rel="stylesheet" href="/src/styles/app.css" />
    <script src="./theme.js"></script>`,
    "%DOCS_TOP%": `${header()}
    <div class="workspace docs">
      <nav class="sidebar" aria-labelledby="contents-heading">
        <p class="nav-group" id="contents-heading">Contents</p>
        <ol>
${entry(DOC_PAGES[0])}
        </ol>
${DOC_PARTS.map((part, n) => `        <p class="nav-group">${part.title}</p>
        <ol>
${inPart(n).map(entry).join("\n")}
        </ol>`).join("\n")}
      </nav>
      <main id="root" class="main" tabindex="-1">
        <div class="page guide">
          ${here.part === undefined ? "" : `<p class="hint">${DOC_PARTS[here.part].title}, chapter ${at} of ${DOC_PAGES.length - 1}</p>`}
          <h2 id="page-title">${named(here)}</h2>`,
    "%CREATED_BY%": CREATED_BY,
    "%DOCS_BOTTOM%": `<nav class="pager" aria-label="Previous and next chapter">${step(false, previous)}${step(true, next)}</nav>
          <aside class="related" aria-labelledby="related-heading">
            <h3 id="related-heading">Related topics</h3>
            <ul>${here.related.map((slug) => `<li>${link(slug)}: ${page(slug).about}</li>`).join("")}</ul>
          </aside>
        </div>
      </main>
      <nav class="onpage" aria-labelledby="onpage-heading">
        <p class="nav-group" id="onpage-heading">On this page</p>
        <ul>${sections.join("")}</ul>
      </nav>
    </div>
    <script type="module" src="/src/guide.tsx"></script>`,
  };
  // a link that names a chapter by its number gets the number from the list, so that a new chapter never leaves a wrong one behind
  html = html.replace(/(<a href="\.\/docs\/([a-z0-9-]+)\/[^"]*">[Cc]hapter )\d+(<\/a>)/g, (_link, start, slug, end) => `${start}${DOC_PAGES.indexOf(page(slug))}${end}`);
  // every "./" is the root of the site: from here it is one or two folders up
  return html.replace(/%(DOCS_[A-Z]+|CREATED_BY)%/g, (name) => parts[name] ?? name).replace(/\b(href|src)="\.\//g,`$1="${root}`);
}
