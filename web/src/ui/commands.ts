// The commands of the menu bar (owner decision 49): the menus as a table, and a small registry
// that a page fills with what it can do now. An item whose command no page has registered is shown
// turned off, with the reason of the page or of the table.

import { useLayoutEffect, useRef } from "react";
import { DOC_LINKS } from "../doc-links.ts";
import type { IconName } from "./Icon.tsx";

/** What a page registers for a command: what it does, what it does with a check mark or under a label of the moment ("Undo: Unit of x"), or why it is off now. */
export type Command = (() => unknown) | { run: () => unknown; checked?: boolean; label?: string } | string;

export interface Item {
  id: string;
  label: string;
  icon?: IconName;
  /** The shortcut as it is shown. `shortcutOf` reads the keys. */
  keys?: string;
  /** A link that is always there. Its command is not registered. */
  href?: string;
  /** Why the item is off when no page registered it. */
  off?: string;
  /** A choice of a group, shown with a check mark when it is the chosen one. */
  radio?: boolean;
}
export type Entry = Item | "-" | { group: string; items: Item[] };
/** `whileOn`: the menu is shown only while one of its items can act (the Project menu, only with a project open). */
export interface Menu { label: string; entries: Entry[]; whileOn?: boolean }

const PROJECT = "Open a project first";
export const MENUS: Menu[] = [
  {
    label: "File",
    entries: [
      { id: "file.new", label: "New Project", icon: "plus" },
      { id: "file.open", label: "Open Project File...", icon: "upload", keys: "Ctrl+O" },
      "-",
      { id: "file.download", label: "Download Project (.ypea.json)", icon: "download", keys: "Ctrl+S", off: PROJECT },
      { id: "file.folder", label: "Download as Folder (.ypea.zip)", icon: "download", off: PROJECT },
      { id: "file.all", label: "Download All Projects", icon: "download", off: "Available on the start page" },
      "-",
      { id: "file.close", label: "Close Project", icon: "x", off: PROJECT },
    ],
  },
  {
    label: "Edit",
    entries: [
      { id: "edit.undo", label: "Undo", icon: "undo-2", keys: "Ctrl+Z", off: PROJECT },
      { id: "edit.redo", label: "Redo", icon: "redo-2", keys: "Ctrl+Y", off: PROJECT },
      "-",
      { id: "edit.rename", label: "Rename Project", icon: "pencil", off: PROJECT },
      { id: "edit.duplicate", label: "Duplicate Project", icon: "copy", off: PROJECT },
    ],
  },
  {
    label: "Project",
    whileOn: true,
    entries: [
      { id: "project.variable", label: "Add Variable", icon: "variable", off: PROJECT },
      { id: "project.data", label: "Add Data", icon: "table", off: PROJECT },
      { id: "project.constraint", label: "Add Constraint", icon: "scale", off: PROJECT },
      { id: "project.solver", label: "Add Solver", icon: "plus", off: PROJECT },
      "-",
      { id: "project.candidate", label: "Test a Candidate", icon: "flask-conical", off: PROJECT },
      { id: "project.run", label: "Run Solver", icon: "play", keys: "Ctrl+Enter", off: PROJECT },
      { id: "project.compare", label: "Run Experiment", icon: "chart-column", off: PROJECT },
      "-",
      { id: "project.python", label: "Export Python Script", icon: "download", off: PROJECT },
      { id: "project.report", label: "Open Report", icon: "file-text", off: PROJECT },
    ],
  },
  {
    label: "View",
    entries: [
      {
        group: "Theme",
        items: [
          { id: "view.theme.system", label: "System", icon: "monitor", radio: true },
          { id: "view.theme.light", label: "Light", icon: "sun", radio: true },
          { id: "view.theme.dark", label: "Dark", icon: "moon", radio: true },
        ],
      },
      "-",
      {
        group: "Projects",
        items: [
          { id: "view.list", label: "List", icon: "list", radio: true, off: "Available on the start page" },
          { id: "view.cards", label: "Cards", icon: "layout-grid", radio: true, off: "Available on the start page" },
        ],
      },
    ],
  },
  {
    label: "Help",
    entries: [
      { id: "help.docs", label: "Documentation", icon: "book-open", href: DOC_LINKS.docs },
      { id: "help.basics", label: "Basics of Optimization", icon: "target", href: DOC_LINKS.basics },
      { id: "help.ecosystem", label: "Ecosystem", icon: "blocks", href: DOC_LINKS.ecosystem },
      "-",
      { id: "help.shortcuts", label: "Keyboard Shortcuts" },
      "-",
      { id: "help.github", label: "GitHub", icon: "github", href: "https://github.com/smkalami/ypea-studio" },
      { id: "help.about", label: "About YPEA Studio", icon: "info" },
    ],
  },
];

/** The items of a menu in their order, without separators and groups. */
export const itemsOf = (menu: Menu): Item[] => menu.entries.flatMap((entry) => (entry === "-" ? [] : "group" in entry ? entry.items : [entry]));
/** Every item that is not a link, for a page that turns them all off with its own reason. */
export const COMMAND_IDS = MENUS.flatMap(itemsOf).filter((item) => !item.href).map((item) => item.id);

/**
 * The command of a shortcut, or nothing. Ctrl and Cmd both count. Redo is also Ctrl+Shift+Z.
 * Whether a focused field keeps the keys for itself is decided by the menu bar, which sees the page.
 */
export function shortcutOf(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): string | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return undefined;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "edit.redo" : "edit.undo";
  if (event.shiftKey) return undefined;
  return ({ y: "edit.redo", s: "file.download", o: "file.open", enter: "project.run" } as Record<string, string>)[key];
}

/** The next item after `from` whose label starts with the letter, round the end, or -1. */
export function nextByLetter(labels: string[], from: number, letter: string): number {
  const want = letter.toLowerCase();
  for (let step = 1; step <= labels.length; step++) {
    const at = (from + step) % labels.length;
    if (labels[at].toLowerCase().startsWith(want)) return at;
  }
  return -1;
}

// ---- the registry: one layer for each component that registers, the newest layer first

type Layer = { commands: Record<string, Command> };
const layers: Layer[] = [];
const listeners = new Set<() => void>();
const pending = new Set<string>();
let shape = "";
let version = 0;

/** The command that applies: the newest layer that can do it, or else the newest reason. */
export function lookup(id: string): Command | undefined {
  let reason: string | undefined;
  for (let n = layers.length - 1; n >= 0; n--) {
    const command = layers[n].commands[id];
    if (typeof command === "string") reason ??= command;
    else if (command) return command;
  }
  return reason;
}
const runnerOf = (command: Command | undefined) => (typeof command === "function" ? command : typeof command === "object" ? command.run : undefined);

/** The menus that the bar shows now: a `whileOn` menu only while one of its items can act. */
export const shownMenus = (): Menu[] => MENUS.filter((menu) => !menu.whileOn || itemsOf(menu).some((item) => runnerOf(lookup(item.id))));

/** Runs a command. False when it is off. */
export function runCommand(id: string): boolean {
  const run = runnerOf(lookup(id));
  if (run) void run();
  return run !== undefined;
}

/**
 * Runs a command now, or as soon as a page registers it, for a command of a page that is opened
 * first (an Add button of a list). The wish lasts one second.
 */
export function runWhenReady(id: string): void {
  if (runCommand(id)) return;
  pending.add(id);
  setTimeout(() => pending.delete(id), 1000);
}

/** Tells the menu bar when what it shows has changed: which items are on, their reasons and their check marks. */
function changed(): void {
  const ids = new Set(layers.flatMap((layer) => Object.keys(layer.commands)));
  const next = [...ids].map((id) => {
    const command = lookup(id);
    return typeof command === "string" ? `${id}:${command}` : typeof command === "object" ? `${id}:${command.checked}` : id;
  }).join("|");
  if (next !== shape) {
    shape = next;
    version++;
    for (const listener of listeners) listener();
  }
  for (const id of pending) if (runnerOf(lookup(id))) (pending.delete(id), runCommand(id));
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const commandsVersion = () => version;

/** Registers what this component can do now, for as long as it is shown. The newest functions are always called. */
export function useCommands(commands: Record<string, Command>): void {
  const layer = useRef<Layer>(undefined);
  layer.current ??= { commands };
  layer.current.commands = commands;
  useLayoutEffect(() => {
    const own = layer.current!;
    layers.push(own);
    return () => {
      layers.splice(layers.indexOf(own), 1);
      changed();
    };
  }, []);
  useLayoutEffect(changed);
}

/** For tests: registers a layer outside React and gives back its removal. */
export function registerForTest(commands: Record<string, Command>): () => void {
  const own = { commands };
  layers.push(own);
  changed();
  return () => (layers.splice(layers.indexOf(own), 1), changed());
}
