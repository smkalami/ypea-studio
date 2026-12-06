import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMAND_IDS, itemsOf, lookup, MENUS, nextByLetter, registerForTest, runCommand, runWhenReady, shortcutOf, shownMenus } from "./commands.ts";

const keys = (key: string, more: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
  shortcutOf({ key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...more });

test("the menus are the ones the owner chose, in his order and in Title Case", () => {
  assert.deepEqual(MENUS.map((menu) => menu.label), ["File", "Edit", "Project", "View", "Help"]);
  assert.deepEqual(itemsOf(MENUS[0]).map((item) => item.label), ["New Project", "Open Project File...", "Download Project (.ypea.json)", "Download as Folder (.ypea.zip)", "Download All Projects", "Close Project"]);
  assert.deepEqual(itemsOf(MENUS[4]).map((item) => item.label), ["Documentation", "Basics of Optimization", "Ecosystem", "Keyboard Shortcuts", "GitHub", "About YPEA Studio"]);
  const ids = MENUS.flatMap(itemsOf).map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, "every id is used once");
  assert.ok(!COMMAND_IDS.includes("help.docs") && COMMAND_IDS.includes("help.about"));
});

test("every shown shortcut is read back to its own command", () => {
  for (const item of MENUS.flatMap(itemsOf).filter((item) => item.keys)) {
    const [, key] = item.keys!.split("+");
    assert.equal(keys(key === "Enter" ? "Enter" : key.toLowerCase()), item.id, item.keys);
  }
  assert.equal(keys("Z", { shiftKey: true }), "edit.redo");
  assert.equal(keys("z", { ctrlKey: false, metaKey: true }), "edit.undo");
  assert.equal(keys("z", { ctrlKey: false }), undefined);
  assert.equal(keys("s", { altKey: true }), undefined);
  assert.equal(keys("s", { shiftKey: true }), undefined);
});

test("a letter moves to the next item that starts with it, round the end", () => {
  const labels = ["Undo", "Redo", "Rename Project", "Duplicate Project"];
  assert.equal(nextByLetter(labels, 0, "r"), 1);
  assert.equal(nextByLetter(labels, 1, "R"), 2);
  assert.equal(nextByLetter(labels, 2, "r"), 1);
  assert.equal(nextByLetter(labels, 3, "x"), -1);
});

test("the newest layer that can do a command wins, and a reason only turns it off when no layer can", () => {
  const done: string[] = [];
  const page = registerForTest({ "edit.undo": () => done.push("page"), "project.run": "Open a solver first" });
  const inner = registerForTest({ "edit.undo": () => done.push("inner"), "project.run": "A run is going on" });
  assert.equal(runCommand("edit.undo"), true);
  assert.deepEqual(done, ["inner"]);
  assert.equal(lookup("project.run"), "A run is going on");
  assert.equal(runCommand("project.run"), false);
  inner();
  assert.equal(lookup("project.run"), "Open a solver first");
  runCommand("edit.undo");
  assert.deepEqual(done, ["inner", "page"]);
  page();
  assert.equal(lookup("edit.undo"), undefined);
});

test("a command asked for before its page is shown runs when the page registers it", () => {
  const done: string[] = [];
  runWhenReady("variables.add");
  const panel = registerForTest({ "variables.add": () => done.push("picker") });
  assert.deepEqual(done, ["picker"]);
  panel();
});

test("the Project menu is shown only while one of its items can act", () => {
  const labels = () => shownMenus().map((menu) => menu.label);
  assert.deepEqual(labels(), ["File", "Edit", "View", "Help"]);
  // a page that turns every item off with its reason (the documentation) does not show it either
  const docs = registerForTest({ "project.run": "Available in the app" });
  assert.deepEqual(labels(), ["File", "Edit", "View", "Help"]);
  const project = registerForTest({ "project.variable": () => undefined });
  assert.deepEqual(labels(), ["File", "Edit", "Project", "View", "Help"]);
  project();
  docs();
});
