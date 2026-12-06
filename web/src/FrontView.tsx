// The front viewer of a multi-objective card in the benchmark gallery: a dialog with the true Pareto
// front as a 2-D chart of a chosen pair of objectives, and for three objectives a 3-D view that turns
// with a drag or the arrow keys. Both are figures of export/figures/, so they look like matplotlib,
// follow the theme, and save as SVG and PNG as other charts do.

import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { front3dFigure, frontFigure, HOME_VIEW, type View3d } from "../../export/figures/build.ts";
import type { Figure as FigureData } from "../../export/figures/figure.ts";
import type { Front } from "./benchmarks.ts";
import { Figure } from "./Drawing.tsx";
import { choosePair, dragView, keyView, modesOf, type Pair } from "./front-view.ts";
import { chartSvg, fileName, pngOf, saveFile } from "./share.ts";
import { Select, Ways } from "./ui/controls.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { Field } from "./ui/fields.tsx";
import { Icon } from "./ui/Icon.tsx";

/** The SVG and PNG buttons of one figure. */
function Downloads({ figure, file, what }: { figure: FigureData; file: string; what: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="row actions">
      <button type="button" className="btn btn-quiet btn-compact" onClick={() => saveFile(`${file}.svg`, chartSvg(figure), "image/svg+xml")}><Icon name="download" />{what} (SVG)</button>
      <button type="button" className="btn btn-quiet btn-compact" onClick={() => pngOf(chartSvg(figure)).then((png) => saveFile(`${file}.png`, png, "image/png"), () => setFailed(true))}><Icon name="download" />{what} (PNG)</button>
      {failed && <p className="hint" role="status">The browser could not make the picture.</p>}
    </div>
  );
}

/** The 3-D view: a drag or the arrow keys turn it, Home resets it, and it is drawn again at most once a frame. */
function Turning({ name, front, file }: { name: string; front: Front; file: string }) {
  const [view, setView] = useState<View3d>(HOME_VIEW);
  const figure = useMemo(() => front3dFigure(name, front, view), [name, front, view]);
  const latest = useRef(view), frame = useRef(0), drag = useRef<{ x: number; y: number; from: View3d }>(undefined);
  // the newest view waits for the next frame, so a fast drag draws once a frame and never queues
  const turn = (next: View3d) => {
    latest.current = next;
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      setView(latest.current);
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // the picture is written again at every frame, so the box that holds it keeps the pointer
  const box = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, y: event.clientY, from: latest.current };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => drag.current && turn(dragView(drag.current.from, event.clientX - drag.current.x, event.clientY - drag.current.y)),
    onPointerUp: () => (drag.current = undefined),
    onPointerCancel: () => (drag.current = undefined),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const next = keyView(latest.current, event.key);
      if (!next) return;
      event.preventDefault();
      turn(next);
    },
  };
  return (
    <div className="front-turn">
      <Figure figure={figure} label="3-D view of the front. The arrow keys turn it and Home resets it." box={box} />
      <p className="hint">Drag the view to turn it, or focus it and press the arrow keys. Home goes back to the first view.</p>
      <Downloads figure={figure} file={`${file}-3d`} what="This View" />
    </div>
  );
}

/** The dialog of one front. */
export function FrontDialog({ name, front, onClose }: { name: string; front: Front; onClose: () => void }) {
  const modes = modesOf(front.objectives);
  const [mode, setMode] = useState(modes[0]);
  const [pair, setPair] = useState<Pair>([0, 1]);
  const objectives = Array.from({ length: front.objectives }, (_, j) => ({ value: String(j), label: `f${j + 1}` }));
  const chart = useMemo(() => frontFigure(name, front, pair), [name, front, pair]);
  const file = fileName(name, "front");
  return (
    <Dialog heading={`True Pareto Front of ${name}`} onClose={onClose} closable>
      <div className="front-view">
        {modes.length > 1 && <Ways legend="How the front is shown" value={mode} options={modes.map((m) => ({ value: m, label: m }))} onChange={(m) => setMode(m as typeof mode)} />}
        {mode === "3-D" ? <Turning name={name} front={front} file={file} /> : (
          <>
            {front.objectives > 2 && (
              <div className="row">
                {(["Horizontal axis", "Vertical axis"] as const).map((label, axis) => (
                  <Field key={label} label={label} className="narrow">
                    {(tie) => <Select {...tie} value={String(pair[axis])} options={objectives} onChange={(v) => setPair(choosePair(pair, axis as 0 | 1, Number(v)))} />}
                  </Field>
                ))}
              </div>
            )}
            {front.objectives > 3 && <p className="hint">This front has {front.objectives} objectives, so it is shown two at a time.</p>}
            <Figure figure={chart} label={chart.title} />
            <Downloads figure={chart} file={`${file}-${pair.map((j) => `f${j + 1}`).join("-")}`} what="This Chart" />
          </>
        )}
      </div>
    </Dialog>
  );
}
