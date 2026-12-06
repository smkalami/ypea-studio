// Drag and drop to reorder the items of a list, by a grip at the start of each item (owner
// feedback F26). The grip is for the pointer only: the Move up and Move down buttons beside it
// stay the keyboard path, so the grip is hidden from assistive technology and takes no focus.

import { useState, type DragEvent } from "react";

/** The list with the item at `from` moved to `to`, the others keeping their order. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * The props of the grips and of the items of one list. Spread `item(i)` on the element of item
 * `i` and `grip(i)` on its Grip. `onMove(from, to)` is called on a drop, with `to` the place the
 * item takes (use `moved`). A drag from another list or from outside the page is ignored.
 */
export function useReorder(onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; over?: number }>();
  return {
    grip: (i: number) => ({
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        // the whole item follows the pointer, not only the grip
        const item = event.currentTarget.closest<HTMLElement>("[data-reorder]");
        if (item) event.dataTransfer.setDragImage(item, event.nativeEvent.offsetX, event.nativeEvent.offsetY);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", ""); // some browsers start a drag only with data
        setDrag({ from: i });
      },
      onDragEnd: () => setDrag(undefined),
    }),
    item: (i: number) => ({
      "data-reorder": "",
      "data-dragging": drag?.from === i ? "" : undefined,
      // where the item will land: a line above or below the item under the pointer
      "data-drop": drag?.over === i && drag.from !== i ? (i < drag.from ? "before" : "after") : undefined,
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!drag) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (drag.over !== i) setDrag({ ...drag, over: i });
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!drag) return;
        event.preventDefault();
        setDrag(undefined);
        if (drag.from !== i) onMove(drag.from, i);
      },
    }),
  };
}

/** The grip of one item: six dots, the grip-vertical icon of Lucide (ISC license, see ../icons/LICENSE). */
export function Grip(props: ReturnType<ReturnType<typeof useReorder>["grip"]>) {
  return (
    <span className="grip" aria-hidden="true" data-tip="Drag to move" {...props}>
      <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <circle cx="9" cy="12" r="1" /><circle cx="9" cy="5" r="1" /><circle cx="9" cy="19" r="1" />
        <circle cx="15" cy="12" r="1" /><circle cx="15" cy="5" r="1" /><circle cx="15" cy="19" r="1" />
      </svg>
    </span>
  );
}
