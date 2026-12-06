// The menu bar of the header on every page (owner decision 49), after the WAI-ARIA menu bar
// pattern: one tab stop, the arrow keys move between and inside the menus, a letter jumps to the
// next item with that letter, Escape closes and gives the focus back, and a click outside closes.
// What an item does comes from the page (commands.ts). The theme, the links of Help and the list
// of shortcuts are its own, so they work on every page.

import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { commandsVersion, type Item, itemsOf, lookup, MENUS, nextByLetter, runCommand, shortcutOf, shownMenus, subscribe, useCommands } from "./commands.ts";
import { chooseTheme, useTheme } from "./controls.tsx";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./Icon.tsx";

/** The keys that a focused field keeps: its own undo, and the new line of a code editor. */
const KEPT_BY: Record<string, string> = {
  "edit.undo": "input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable]",
  "edit.redo": "input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable]",
  "project.run": "textarea, [contenteditable]",
};

/** A label with its file extension, "(.ypea.json)", as inline code (owner feedback F69). */
function withCode(label: string): ReactNode {
  return label.split(/(?<=\()(\.[\w.]+)(?=\))/).map((part, n) => (n % 2 ? <code key={n}>{part}</code> : part));
}
/** A shortcut drawn as key caps joined by "+". */
function Keys({ keys }: { keys: string }) {
  return <span className="keys">{keys.split("+").map((key, n) => <Fragment key={n}>{n > 0 && "+"}<kbd className="key">{key}</kbd></Fragment>)}</span>;
}

/** The shortcuts and what they do, from the menus, so that the list cannot differ from them. */
function Shortcuts({ onClose }: { onClose: () => void }) {
  const rows = MENUS.flatMap(itemsOf).filter((item) => item.keys).flatMap((item) => [[item.keys!, item.label], ...(item.id === "edit.redo" ? [["Ctrl+Shift+Z", item.label]] : [])]);
  return (
    <Dialog heading="Keyboard Shortcuts" onClose={onClose} closable>
      <div className="shortcuts">
        <p>These keys work on every page of the app. On a Mac, use Cmd where a key says Ctrl.</p>
        <dl className="facts">
          {rows.map(([keys, label]) => (
            <Fragment key={keys}><dt><Keys keys={keys} /></dt><dd>{withCode(label)}</dd></Fragment>
          ))}
        </dl>
        <h3>In the Menu Bar</h3>
        <dl className="facts">
          <dt><Keys keys="Left" /> or <Keys keys="Right" /></dt><dd>Move between the menus</dd>
          <dt><Keys keys="Up" /> or <Keys keys="Down" /></dt><dd>Move between the items</dd>
          <dt><Keys keys="Enter" /></dt><dd>Open a menu or choose an item</dd>
          <dt><Keys keys="Esc" /></dt><dd>Close the menu</dd>
        </dl>
        <h3>Where They Do Not Apply</h3>
        <ul className="hint">
          <li>In a text field or a code editor, <Keys keys="Ctrl+Z" /> and <Keys keys="Ctrl+Y" /> undo and redo the typing there.</li>
          <li>In a code editor, <Keys keys="Ctrl+Enter" /> starts a new line.</li>
          <li>While a dialog is open, no shortcut acts.</li>
        </ul>
      </div>
    </Dialog>
  );
}

export function MenuBar() {
  useSyncExternalStore(subscribe, commandsVersion);
  const theme = useTheme();
  const [shortcuts, setShortcuts] = useState(false);
  useCommands({
    "view.theme.system": { run: () => chooseTheme("system"), checked: theme === "system" },
    "view.theme.light": { run: () => chooseTheme("light"), checked: theme === "light" },
    "view.theme.dark": { run: () => chooseTheme("dark"), checked: theme === "dark" },
    "help.shortcuts": () => setShortcuts(true),
  });
  const menus = shownMenus();
  const id = useId();
  /** The menu that is open, and the top item that has the tab stop. */
  const [open, setOpen] = useState<number>();
  const [chosen, setStop] = useState(0);
  // the Project menu comes and goes with a project, so the tab stop stays on a menu that is there
  const stop = Math.min(chosen, menus.length - 1);
  /** The item to focus when a menu opens: its place, or -1 for the last. */
  const [aim, setAim] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const tops = () => [...bar.current!.querySelectorAll<HTMLElement>(".menubar-item")];
  const items = () => [...bar.current!.querySelectorAll<HTMLElement>(".menu-list [role^='menuitem']")];

  // the item to focus, once the menu is there
  useEffect(() => {
    if (open === undefined) return;
    const all = items();
    // preventScroll: the header is under the scroll padding of the page, so a plain focus scrolled the page (owner feedback F68)
    all.at(aim < 0 ? -1 : Math.min(aim, all.length - 1))?.focus({ preventScroll: true });
  }, [open, aim]);
  // a click outside the bar closes the menu
  useEffect(() => {
    if (open === undefined) return;
    const outside = (event: PointerEvent) => !bar.current?.contains(event.target as Node) && setOpen(undefined);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  // The shortcuts, on every page. A dialog is finished first, and a focused field keeps the keys it needs.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const command = shortcutOf(event);
      if (!command || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (KEPT_BY[command] && (event.target as Element | null)?.closest?.(KEPT_BY[command])) return;
      if (runCommand(command)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const show = (menu: number, at = 0) => (setStop(menu), setOpen(menu), setAim(at));
  const focus = (element: HTMLElement | undefined) => element?.focus({ preventScroll: true });
  const close = () => (setOpen(undefined), focus(tops()[stop]));
  const move = (by: number) => {
    const next = ((open ?? stop) + by + menus.length) % menus.length;
    if (open === undefined) (setStop(next), focus(tops()[next]));
    else show(next);
  };
  /** Runs an item: the menu closes first and the focus goes back to its name, where a dialog that opens returns it. */
  const activate = (item: Item, element: HTMLElement) => {
    if (element.getAttribute("aria-disabled") === "true") return;
    close();
    if (item.href) element.click();
    else runCommand(item.id);
  };

  const onTopKey = (event: KeyboardEvent, menu: number) => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(1), ArrowLeft: () => move(-1),
      Home: () => (setStop(0), focus(tops()[0])), End: () => (setStop(menus.length - 1), focus(tops().at(-1))),
      ArrowDown: () => show(menu), Enter: () => show(menu), " ": () => show(menu), ArrowUp: () => show(menu, -1),
    };
    const letter = event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && nextByLetter(menus.map((m) => m.label), menu, event.key);
    if (keys[event.key]) (event.preventDefault(), keys[event.key]());
    else if (typeof letter === "number" && letter >= 0) (setStop(letter), focus(tops()[letter]));
  };
  const onMenuKey = (event: KeyboardEvent) => {
    const all = items(), at = all.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => focus(all.at(n % all.length));
    const keys: Record<string, () => void> = {
      ArrowDown: () => go(at + 1), ArrowUp: () => go(at - 1), Home: () => go(0), End: () => go(-1),
      ArrowRight: () => move(1), ArrowLeft: () => move(-1), Escape: close,
    };
    if (keys[event.key]) return (event.preventDefault(), event.stopPropagation(), keys[event.key]());
    // Tab leaves the bar from the name of the menu, as from a closed menu
    if (event.key === "Tab") return close();
    if (event.key === " " && document.activeElement instanceof HTMLAnchorElement) return (event.preventDefault(), document.activeElement.click());
    if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const next = nextByLetter(all.map((element) => element.textContent ?? ""), at, event.key);
      if (next >= 0) (event.preventDefault(), go(next));
    }
  };

  const entry = (item: Item) => {
    const command = item.href ? undefined : lookup(item.id);
    const reason = item.href ? undefined : typeof command === "string" ? command : command ? undefined : item.off ?? "Not available on this page";
    const checked = typeof command === "object" ? command.checked : undefined;
    const tip = reason && `${id}-${item.id}`;
    const inner = (
      <>
        {item.icon ? <Icon name={item.icon} /> : <span className="icon" aria-hidden="true" />}
        <span className="menu-label">{withCode((typeof command === "object" && command.label) || item.label)}</span>
        {/* said through aria-keyshortcuts, so that the name of the item is its label */}
        {item.keys && <kbd className="menu-keys" aria-hidden="true">{item.keys}</kbd>}
        {item.radio && checked && <Icon name="check" className="menu-check" />}
      </>
    );
    const common = {
      className: "menu-item", tabIndex: -1, "aria-disabled": reason ? true : undefined, "aria-describedby": tip || undefined, "data-tip": reason,
      "aria-keyshortcuts": item.keys?.replace("Ctrl", "Control"),
      onClick: (event: MouseEvent<HTMLElement>) => {
        // a link follows its address itself, and its menu closes
        if (item.href) return setOpen(undefined);
        event.preventDefault();
        activate(item, event.currentTarget);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" && !item.href) (event.preventDefault(), activate(item, event.currentTarget));
        if (event.key === " " && !item.href) (event.preventDefault(), activate(item, event.currentTarget));
      },
    };
    return (
      <li key={item.id} role="none">
        {item.href
          ? <a role="menuitem" href={item.href} {...common}>{inner}</a>
          : <button type="button" role={item.radio ? "menuitemradio" : "menuitem"} aria-checked={item.radio ? checked === true : undefined} {...common}>{inner}</button>}
        {/* the reason is the description of the item, outside its name */}
        {tip && <span className="visually-hidden" id={tip}>{reason}</span>}
      </li>
    );
  };

  return (
    <>
      <div className="menubar" role="menubar" aria-label="Menu" ref={bar}>
        {menus.map((menu, m) => (
          <div key={menu.label} className="menu">
            <button
              type="button" role="menuitem" id={`${id}-${m}`} className="menubar-item" aria-haspopup="menu" aria-expanded={open === m}
              tabIndex={m === stop ? 0 : -1}
              onClick={() => (open === m ? setOpen(undefined) : show(m))}
              onPointerEnter={() => open !== undefined && open !== m && show(m)}
              onKeyDown={(event) => onTopKey(event, m)}
            >
              {menu.label}
            </button>
            {open === m && (
              <ul className="menu-list" role="menu" aria-labelledby={`${id}-${m}`} onKeyDown={onMenuKey}>
                {menu.entries.map((e, n) =>
                  e === "-" ? <li key={n} role="separator" className="menu-separator" />
                  : "group" in e ? (
                    <li key={n} role="none">
                      <p className="menu-group" id={`${id}-${m}-${n}`}>{e.group}</p>
                      <ul role="group" aria-labelledby={`${id}-${m}-${n}`}>{e.items.map(entry)}</ul>
                    </li>
                  ) : entry(e))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {shortcuts && <Shortcuts onClose={() => setShortcuts(false)} />}
    </>
  );
}
