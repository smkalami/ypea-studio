// The start of the app: the list of the user's projects with the welcome actions. An open
// project is a workspace (Workspace.tsx). The page title, the description and the Python link
// are static HTML in index.html.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Project } from "../../engine/project.ts";
import { APP_VERSION } from "../../engine/run.ts";
import { dateText } from "../../export/report-html.ts";
import { Benchmarks } from "./Benchmarks.tsx";
import { ProblemLibrary } from "./ProblemLibrary.tsx";
import { importedProject, PROBLEM_TYPES } from "./problems.ts";
import { isStandardFile } from "../../engine/tsplib.ts";
import { cecFunctions } from "../../engine/cec.ts";
import { BENCHMARKS, CEC_SUITES, MULTI_BENCHMARKS } from "./benchmarks.ts";
import { ENGINEERING } from "./engineering.ts";
import { blankProject, experimentsOf, FIRST, tidy } from "./draft.ts";
import { CARD_LINES } from "./card-lines.ts";
import { EXAMPLE_ALIASES, EXAMPLE_GROUPS, LINKED_EXAMPLES, type Example } from "./examples.ts";
import { formatRoute, parseRoute, type Route } from "./route.ts";
import { DOC_LINKS } from "./doc-links.ts";
import { download } from "./share.ts";
import { bundleProjects, copyProject, deleteProject, listProjects, onStoredElsewhere, readProjectFile, saveComparison, saveProject, saveResult, type StoredProject, unlessEdited } from "./storage.ts";
import { Alert, Disclosure, IconButton, Loading, ThemeSwitch } from "./ui/controls.tsx";
import { ErrorBoundary } from "./ui/ErrorBoundary.ts";
import { useCommands } from "./ui/commands.ts";
import { ConfirmDialog, Dialog, NameDialog } from "./ui/Dialog.tsx";
import { MenuBar } from "./ui/MenuBar.tsx";
import { FileButton } from "./ui/fields.tsx";
import { Icon, type IconName } from "./ui/Icon.tsx";
import { Workspace } from "./Workspace.tsx";
import { messageOf } from "./util.ts";

/** How the list of projects is shown, kept in this browser. */
type View = "list" | "cards";
/** What File > Open takes: a project file, or a TSPLIB or CVRPLIB file with its tour. */
const OPEN_ACCEPT = ".json,application/json,.tsp,.tour,.vrp";
const VIEW_KEY = "ypea-studio-project-view";
function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list"; // storage is blocked: the list
  }
}
function keepView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // the choice then lasts until the page is closed
  }
}
/** The owner's profile on the Yarpiz site, the one address his name links to (owner decision 44). */
const PROFILE = "https://yarpiz.com/author/mostapha-kalami-heris";

/** What YPEA Studio is, who made it, its license and the rest of YPEA. Opened from the lower part of the start page's sidebar. */
function About({ onClose }: { onClose: () => void }) {
  return (
    <Dialog heading="About YPEA Studio" onClose={onClose} closable>
      <div className="about">
        {/* the YPEA logo of the app, never edited (owner decision 35); the heading names the app, so it is decorative */}
        <img className="ypea-logo" src="./favicon.svg" alt="" width="64" height="64" />
        <p>
          YPEA Studio is a free app in the browser for describing an optimization problem once and solving it with many
          metaheuristics, with nothing to install. It is the visual member of YPEA, the Yarpiz Evolutionary Algorithms.
        </p>
        <dl className="facts">
          <dt>Author</dt>
          <dd><a href={PROFILE}>Mostapha Kalami Heris</a>, the creator of the YPEA framework and its tools</dd>
          <dt>Version</dt>
          <dd>{APP_VERSION}</dd>
          <dt>License</dt>
          <dd><a href="https://github.com/smkalami/ypea-studio/blob/main/LICENSE">MIT</a>, open source</dd>
          <dt>Code</dt>
          <dd><a href="https://github.com/smkalami/ypea-studio">smkalami/ypea-studio</a> on GitHub</dd>
          <dt>YPEA</dt>
          <dd><a href={DOC_LINKS.ecosystem}>The ecosystem</a>: YPEA for Python, YPEA for MATLAB and Studio</dd>
        </dl>
        <p className="hint">MATLAB is a registered trademark of The MathWorks, Inc.</p>
      </div>
    </Dialog>
  );
}

/** The error with its stack. Chrome's stack starts with the message, and Firefox's and Safari's hold only the calls. */
const errorText = (error: Error) => (error.stack?.includes(error.message) ? error.stack : [String(error), error.stack].filter(Boolean).join("\n"));

/**
 * What shows in place of a page that failed while it was drawn (M5): what happened, the error in a closed fold, and the way to
 * the start page. One column without the sidebar, because what failed may be the sidebar itself.
 */
const failedPage = (onHome: () => unknown) => (error: Error, reset: () => void) => (
  <div className="page failed-page">
    <h2 tabIndex={-1}>This page could not be shown</h2>
    <Alert kind="danger" role="alert"><p>Something went wrong while this page was drawn. The text of the error below helps to report it.</p></Alert>
    <Disclosure summary="Text of the Error"><pre className="code">{errorText(error)}</pre></Disclosure>
    <p><button type="button" className="btn btn-secondary" onClick={() => void Promise.resolve(onHome()).then(reset, reset)}><Icon name="chevron-left" />All Projects</button></p>
  </div>
);

/** Draws its content when it is drawn itself, not when its parent builds it, so that an error boundary above it catches an error of that content. */
const Later = ({ children }: { children: () => ReactNode }) => children();

const VIEWS: [View, string, IconName][] = [["list", "Show as a list", "list"], ["cards", "Show as cards", "layout-grid"]];
/** Words that the cards show and the list only says, because its heads of columns show them. */
const Words = ({ list, children }: { list: boolean; children: ReactNode }) => (list ? <span className="visually-hidden">{children}</span> : <>{children}</>);

// Asks the browser once to keep the data from automatic clearing. It waits for
// the first project, because some browsers ask the user and a new visitor has nothing to keep.
let askedToKeep = false;
function keepData(): void {
  if (askedToKeep) return;
  askedToKeep = true;
  navigator.storage?.persist?.().catch(() => {});
}

export function App() {
  const [projects, setProjects] = useState<StoredProject[]>();
  // What is shown is in the address (route.ts), so that a part of a project can be bookmarked and Back works.
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash) ?? {});
  /** Counts the addresses that came from the browser (Back, a bookmark, a typed address), not those the app wrote itself. */
  const [arrivals, setArrivals] = useState(0);
  const shown = useRef(route);
  shown.current = route;
  const openId = route.project;
  /** Shows another address. A step that the user chose is a new entry of the browser's history, and a correction replaces the entry. */
  const go = (next: Route, replace = false) => {
    const hash = formatRoute(next);
    // a browser may refuse when the address is written very often, and what is shown does not depend on it
    try {
      if (hash !== location.hash) history[replace ? "replaceState" : "pushState"](null, "", hash);
    } catch {}
    setRoute(next);
  };
  useEffect(() => {
    const onHash = () => {
      const next = parseRoute(location.hash);
      // an anchor of the page, such as the skip link, is not an address of the app: the address of what is shown comes back
      if (next) (setRoute(next), setArrivals((n) => n + 1));
      else {
        history.replaceState(null, "", formatRoute(shown.current));
        // the skip link leads past the header and the sidebar, to the main area of the page
        document.querySelector<HTMLElement>(".workspace > .main")?.focus();
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<ReactNode>();
  /** The example that is being fetched and stored. */
  const [opening, setOpening] = useState<Example>();
  const [view, setView] = useState(storedView);

  /** Does one storage action, then reads the list again. A failure becomes a notice. An action that gives the id of a project opens it. */
  const act = async (work?: () => Promise<unknown>) => {
    setNotice("");
    try {
      const made = await work?.();
      setProjects(await listProjects());
      if (typeof made === "string") go({ project: made });
    } catch (error) {
      setNotice(messageOf(error));
      // what was stored before the failure is listed, such as the first of several files (L2), and a refused rename shows what is stored now
      listProjects().then(setProjects, () => {});
    }
  };
  useEffect(() => void act(), []);
  // Another tab stored or deleted a project: the list shows what is stored now, so that Rename and Duplicate start from it (H1).
  // Results and requests to edit change nothing on the list.
  useEffect(() => onStoredElsewhere((message) => void (shown.current.project === undefined && !message.results && !message.release && listProjects().then(setProjects, () => {}))), []);
  useEffect(() => {
    if (projects?.length) keepData();
  }, [projects]);

  const open = projects?.find((p) => p.id === openId);
  // A project can be left by the button, by Back and by a typed address. The list is read again each time,
  // because a project opened from the earlier list would start from an older copy.
  // The workspace stores its last edit as it goes, and that write is started before this read, so the read sees it.
  const left = useRef(open?.id);
  useEffect(() => {
    if (left.current && left.current !== open?.id) {
      setProjects(undefined);
      void act();
    }
    left.current = open?.id;
  }, [open?.id]);
  // A link to a worked example, from the documentation: the example becomes a project of the user's own, once.
  useEffect(() => {
    if (!projects || !route.example) return;
    const example = [...EXAMPLE_GROUPS.flatMap((group) => group.examples), ...LINKED_EXAMPLES].find((e) => e.id === (EXAMPLE_ALIASES[route.example!] ?? route.example));
    go({}, true);
    if (example) void addExample(example);
    else setNotice("This address names an example that the app does not have.");
  }, [projects, route.example]);
  useEffect(() => {
    if (!projects || !openId || open) return;
    go({}, true);
    setNotice("This address names a project that is not kept in this browser. A project opens only in the browser that stores it.");
  }, [projects, openId, open]);

  /** `suggested` lists the experiments that start as the suggested solver: the first one of a blank project, and none of an example. */
  const add = (project: Project, suggested?: string[]) => act(async () => (await saveProject(project, undefined, suggested)).id);
  /** An application is fetched first. While that goes on its group says so, and a failure becomes a notice. */
  const addExample = async (example: Example) => {
    if (opening) return;
    setOpening(example);
    await act(async () => {
      const project = await example.load().catch(() => {
        throw new Error(`The example "${example.name}" could not be loaded. Check the connection and try again.`);
      });
      return (await saveProject(project)).id;
    });
    setOpening(undefined);
  };
  const openFile = (file: File, all: File[] = [file]) =>
    act(async () => {
      const texts = await Promise.all(all.map(async (f) => ({ name: f.name, text: await f.text() })));
      // a TSPLIB or CVRPLIB file, with its tour, becomes a new project that starts as the suggested solver
      if (texts.some((f) => isStandardFile(f.text))) return (await saveProject(importedProject(texts), undefined, [FIRST])).id;
      const saved: StoredProject[] = [];
      for (const { text } of texts) {
        for (const { project, results, comparison } of readProjectFile(text)) {
          const record = await saveProject(project);
          saved.push(record);
          // the results that the file carries go to the store of results, never into the project
          // every run the file carries, pinned or not: the limit of kept runs applies to the runs made here (M4)
          for (const result of results) await saveResult({ ...result, projectId: record.id }, false);
          if (comparison) await saveComparison({ ...comparison, projectId: record.id });
        }
      }
      // a file of all projects stays on the list, and a single project opens
      return saved.length === 1 ? saved[0].id : undefined;
    });
  const rename = (p: StoredProject, old: string) =>
    setDialog(
      <NameDialog
        heading="Rename the project" label="Project name" initial={old} action="Rename"
        onDone={(name) => {
          setDialog(undefined);
          // refused when another tab edits the project (decision 73), or changed it since the list was read (H1)
          if (name) void act(() => unlessEdited(p.id, () => saveProject({ ...p.project, name }, p.id, p.suggested, p.updated)));
        }}
      />,
    );
  const remove = (p: StoredProject, name: string) =>
    setDialog(
      <ConfirmDialog
        heading="Delete this project?" action="Delete" body={<>"{name}" and its results will be deleted. This cannot be undone.</>}
        onDone={async (confirmed) => {
          setDialog(undefined);
          if (!confirmed) return;
          // refused while another tab edits the project: its work would go with it (decision 73)
          await act(() => unlessEdited(p.id, () => deleteProject(p.id)));
          document.getElementById("root")?.focus(); // the button that had the focus is gone with its row
        }}
      />,
    );
  const has = projects !== undefined && projects.length > 0;
  /** Asks for a project file, from the menu or Ctrl+O, on any page of the app. */
  const chooseFile = () => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: OPEN_ACCEPT, multiple: true });
    input.onchange = () => input.files?.[0] && void openFile(input.files[0], [...input.files]);
    input.click();
  };
  const showAs = (value: View) => (keepView(value), setView(value));
  // What the menu bar can do from here. An open project registers its own commands (Workspace.tsx).
  useCommands({
    "file.new": () => add(blankProject(), [FIRST]),
    "file.open": chooseFile,
    // the list of an open project is older than the project, so the bundle is made on the start page only
    "file.all": open ? "Available on the start page" : has ? () => download("ypea-studio-projects", bundleProjects(projects.map((p) => p.project))) : "There are no projects yet",
    ...(open && { "file.close": () => go({}) }),
    ...(!open && {
      "view.list": { run: () => showAs("list"), checked: view === "list" },
      "view.cards": { run: () => showAs("cards"), checked: view === "cards" },
    }),
    "help.about": () => setDialog(<About onClose={() => setDialog(undefined)} />),
  });
  /** An entry of the start page's sidebar: it brings a section of the page to the top and gives its heading the focus. */
  const jump = (id: string, label: string, icon: IconName, count?: number, inner?: ReactNode) => (
    <li key={id}>
      <button type="button" className="nav-item" data-spy={id} onClick={() => { const heading = document.getElementById(id); heading?.scrollIntoView({ block: "start" }); heading?.focus({ preventScroll: true }); }}>
        <Icon name={icon} />
        <span className="label">{label}</span>
        {count !== undefined && <span className="count">{count}</span>}
      </button>
      {inner}
    </li>
  );

  return (
    <>
      {createPortal(<MenuBar />, document.getElementById("bar-menu")!)}
      {createPortal(<ThemeSwitch />, document.getElementById("bar-tools")!)}
      {dialog}
      {open ? (
        <ErrorBoundary key={open.id} fallback={failedPage(() => go({}))}>
          <Workspace key={open.id} record={open} part={route.part} arrival={arrivals} onPart={(part, replace) => go({ project: open.id, part }, replace)} onBack={() => go({})} onOpen={(id) => void act(async () => id)} />
        </ErrorBoundary>
      ) : (
        // the same frame as a project: the sidebar lists what the page holds, and the main area holds it.
        // Drawn inside the boundary (Later), so that an error in it is caught there.
        // the list is read again first, so that a page drawn from what is stored now replaces the one that failed
        <ErrorBoundary fallback={failedPage(() => (go({}), listProjects().then(setProjects)))}><Later>{() => (
        <div className="workspace start">
        <nav className="sidebar" aria-label="Parts of the start page">
          <p className="nav-group" id="group-start">Start</p>
          <ul aria-labelledby="group-start">
            {has && jump("projects-heading", "Your Projects", "file-text", projects.length)}
            {EXAMPLE_GROUPS.map((group, g) => jump(`examples-${g}-heading`, group.title, "flask-conical", group.examples.length))}
            {jump("problems-heading", "New Problem", "blocks", PROBLEM_TYPES.length)}
            {jump("benchmarks-heading", "Benchmark Functions", "square-sigma", BENCHMARKS.length + CEC_SUITES.reduce((n, c) => n + cecFunctions(c.id).length, 0) + MULTI_BENCHMARKS.length + ENGINEERING.length, (
              // the two kinds one level down, so that each is one click away (owner, 2026-12-06)
              <ul className="nav-sub">
                {jump("benchmarks-single-heading", "Single Objective", "target", BENCHMARKS.length)}
                {CEC_SUITES.map(({ id, name }) => jump(`benchmarks-${id}-heading`, name, "target", cecFunctions(id).length))}
                {jump("benchmarks-multi-heading", "Multiple Objectives", "scale", MULTI_BENCHMARKS.length)}
                {jump("benchmarks-engineering-heading", "Engineering Design", "wrench", ENGINEERING.length)}
              </ul>
            ))}
            {has ? (
              // like the button of the page, this opens the file dialog at once (owner feedback F12)
              <li>
                <button type="button" className="nav-item" onClick={() => document.getElementById("project-file")?.click()}>
                  <Icon name="upload" /><span className="label">Open a Project File</span>
                </button>
              </li>
            ) : jump("own-heading", "Start Your Own", "upload")}
          </ul>
          <p className="nav-group" id="group-learn">Learn</p>
          <ul aria-labelledby="group-learn">
            <li><a className="nav-item" href={DOC_LINKS.docs}><Icon name="book-open" /><span className="label">Documentation</span></a></li>
          </ul>
          <ul className="sidebar-foot">
            <li>
              <button type="button" className="nav-item" onClick={() => setDialog(<About onClose={() => setDialog(undefined)} />)}>
                <Icon name="info" /><span className="label">About</span>
              </button>
            </li>
          </ul>
        </nav>
        <div className="main" tabIndex={-1}>
        <div className="page">
          <p className="lead">
            Define an optimization problem once and solve it with many metaheuristics, right in your browser.
          </p>
          {notice && <Alert kind="danger" role="alert">{notice}</Alert>}
          {!projects && !notice && <Loading>Loading your projects.</Loading>}
          {!projects && notice && <p><button type="button" className="btn btn-secondary" onClick={() => void act()}>Try again</button></p>}

          {has && (
            <section className="your-projects" aria-labelledby="projects-heading">
              <div className="section-head">
                <h2 id="projects-heading" tabIndex={-1}>Your Projects</h2>
                <div className="row actions">
                  {/* the same control as the theme: icons, one tab stop, arrow keys move */}
                  <fieldset className="segmented">
                    <legend className="visually-hidden">Show the projects as</legend>
                    {VIEWS.map(([value, label, icon]) => (
                      <label key={value} data-tip={label}>
                        <input type="radio" name="project-view" className="visually-hidden" checked={view === value} onChange={() => showAs(value)} />
                        <Icon name={icon} />
                        <span className="visually-hidden">{label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <button type="button" className="btn btn-secondary" onClick={() => download("ypea-studio-projects", bundleProjects(projects.map((p) => p.project)))}>
                    <Icon name="download" />Download All Projects
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => add(blankProject(), [FIRST])}><Icon name="plus" />New Blank Project</button>
                </div>
                {/* where the projects are kept, beside the copy that keeps them safe (actions K.2) */}
                <p className="hint section-note">Kept only in this browser, on this computer. Clearing the browser's data deletes them, so download a copy to keep them safe.</p>
              </div>
              {/* The whole row is a link that opens the project. Its other actions show while the pointer or the focus is on the row. */}
              <ul className={view === "cards" ? "cards projects" : "projects is-list"}>
                {/* the heads of the columns, for the eye: each row also says them to assistive technology */}
                {view === "list" && (
                  <li className="projects-head" aria-hidden="true">
                    <span>Name</span><span className="solvers-col">Solvers</span><span>Changed</span><span><span className="visually-hidden">Actions</span></span>
                  </li>
                )}
                {projects.map((p) => {
                  // a stored project may be unfinished, so it is read with care
                  const shown = tidy(p.project), name = shown.name, solvers = experimentsOf(shown).length;
                  return (
                    <li key={p.id} className="card project">
                      <a className="card-link" href={formatRoute({ project: p.id })} aria-label={`Open ${name}`} aria-describedby={`project-${p.id}-solvers project-${p.id}-changed`}>
                        <span className="card-title">{name}</span>
                      </a>
                      {/* in the list the words are the heads of the columns, so they are only said */}
                      <span className="card-text solvers-col" id={`project-${p.id}-solvers`}>{solvers}<Words list={view === "list"}>{` ${solvers === 1 ? "solver" : "solvers"}`}</Words></span>
                      <span className="card-text" id={`project-${p.id}-changed`}><Words list={view === "list"}>Changed </Words><time dateTime={new Date(p.updated).toISOString()}>{dateText(p.updated)}</time></span>
                      <span className="project-actions">
                        <IconButton icon="pencil" label={`Rename ${name}`} tip="Rename" onClick={() => rename(p, name)} />
                        <IconButton icon="copy" label={`Duplicate ${name}`} tip="Duplicate" onClick={() => void act(() => copyProject(p.id))} />
                        <IconButton icon="download" label={`Download ${name}`} tip="Download" onClick={() => download(name, p.project)} />
                        <IconButton icon="trash" label={`Delete ${name}`} tip="Delete" onClick={() => remove(p, name)} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {EXAMPLE_GROUPS.map((group, g) => (
            <section key={group.title} aria-labelledby={`examples-${g}-heading`}>
              <h2 id={`examples-${g}-heading`} tabIndex={-1}>{group.title}</h2>
              <p>{group.text}</p>
              {opening && group.examples.includes(opening) && <Loading>Loading "{opening.name}".</Loading>}
              <ul className="cards examples">
                {group.examples.map((example, n) => (
                  <li key={example.name} className="card">
                    <button type="button" className="card-link" aria-describedby={`example-${g}-${n}-text`} onClick={() => void addExample(example)}>
                      <span className="card-title">{example.name}</span>
                      <Icon name="chevron-right" />
                    </button>
                    <span className="card-text" id={`example-${g}-${n}-text`}>{CARD_LINES[example.id] ?? example.description}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <ProblemLibrary onOpen={(project) => add(project, [FIRST])} />

          <Benchmarks onOpen={(project) => add(project, [FIRST])} />

          <section aria-labelledby="own-heading">
            <h2 id="own-heading" tabIndex={-1}>{has ? "Open a Project File" : "Start Your Own"}</h2>
            <p>{has ? "Load a project file from this computer." : "Begin with a blank project, or load a project file from this computer."}</p>
            <div className="row">
              {projects?.length === 0 && <button type="button" className="btn btn-secondary" onClick={() => add(blankProject(), [FIRST])}><Icon name="plus" />New Blank Project</button>}
              <FileButton id="project-file" accept={OPEN_ACCEPT} multiple label="Open a Project" hint="A JSON file that was downloaded from YPEA Studio, with or without results, or a TSPLIB or CVRPLIB file (.tsp with its .opt.tour, or .vrp)." onFile={(file, all) => void openFile(file, all)} />
            </div>
          </section>

          {/* with projects, the header of Your Projects says this; a first visitor reads it here, before making one */}
          {!has && (
            <aside aria-label="Where your projects are kept">
              <Alert kind="neutral">
                <p>
                  Your projects are kept in this browser, on this computer, and nowhere else. Clearing the data of the browser
                  deletes them. Download a copy to keep them safe.
                </p>
              </Alert>
            </aside>
          )}
        </div>
        </div>
        </div>
        )}</Later></ErrorBoundary>
      )}
    </>
  );
}
