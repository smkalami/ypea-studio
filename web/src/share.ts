// Files to share: their names, the folder of a project as a zip, the charts of a comparison as
// one SVG file, and the two browser steps (saving a file, and a PNG picture of an SVG). A saved chart is written by
// export/figures/, the code that draws it in the app and in the report.

import type { Comparison } from "../../engine/compare.ts";
import type { Project } from "../../engine/project.ts";
import { resultJson } from "../../export/data.ts";
import { experimentFigures } from "../../export/figures/build.ts";
import { type Figure, figureSvg, stack } from "../../export/figures/figure.ts";
import { PT } from "../../export/figures/scale.ts";

// Vite turns this address into the file of the build. Node, which runs the tests of this module, never fetches it.
const figureFontUrl = new URL("./fonts/dejavu-sans-subset.woff", import.meta.url).href;
import { tableToCsv } from "./csv.ts";
import { experimentsOf } from "./draft.ts";
import type { StoredResult } from "./storage.ts";
import { crc32, zip } from "./zip.ts";

/** A file name from the names of a project and an experiment: no character that a file system refuses, and no spaces. */
export const fileName = (...parts: string[]) => parts.map((part) => String(part).replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "")).filter(Boolean).join("-") || "ypea-studio";

/** One chart as an SVG file. */
export const chartSvg = (figure: Figure) => figureSvg(figure, "file", "comparison");

/**
 * The charts of an experiment as one SVG file, one under the other: the median of the best value
 * so far, the box plot, the mean with one standard deviation and the empirical cumulative
 * distribution, with the colors and the scale of the page. Undefined when no solver has a
 * counted run, because there is no chart then.
 */
export function comparisonSvg(comparison: Parameters<typeof experimentFigures>[0], options: Parameters<typeof experimentFigures>[1] = {}): string | undefined {
  const charts = experimentFigures(comparison, options);
  if (!charts?.box) return undefined;
  const figures = [charts.overlay, charts.box, charts.means, charts.ecdf].filter((f) => f !== undefined);
  return chartSvg(stack(figures.map((figure) => ({ heading: figure.title ?? "", figure })), "Charts of an experiment"));
}

/** The charts of an experiment of several objectives as one SVG file: the four charts of each indicator, one indicator after another. */
export function frontsSvg(fronts: { indicators: { name: string; comparison: Parameters<typeof experimentFigures>[0] }[] }, options: Parameters<typeof experimentFigures>[1] = {}): string | undefined {
  const figures = fronts.indicators.flatMap(({ name, comparison }) => {
    const charts = experimentFigures(comparison, { ...options, what: name });
    return [charts?.overlay, charts?.box, charts?.means, charts?.ecdf].filter((f) => f !== undefined);
  });
  return figures.length ? chartSvg(stack(figures.map((figure) => ({ heading: figure.title ?? "", figure })), "Charts of an experiment of several objectives")) : undefined;
}

/** Hands a file to the browser, which saves it where the user keeps downloads. */
export function saveFile(name: string, content: string | Blob, type: string): void {
  const url = URL.createObjectURL(typeof content === "string" ? new Blob([content], { type }) : content);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // the browser reads the file after the click returns, so the address must outlive it, or a slow machine saves nothing
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const projectFileName = (name: string) => String(name).replace(/[\\/:*?"<>|\s]+/g, "-");

/** A project file, or a file of projects: `<name>.ypea.json` (owner decision 45). The app reads a file by its content, so plain `.json` still opens. */
export function download(name: string, content: unknown): void {
  saveFile(`${projectFileName(name)}.ypea.json`, JSON.stringify(content, null, 2), "application/json");
}

/** One part of a path inside the folder: no character that a file system refuses, and never empty. */
const part = (name: string) => name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").trim().replace(/^\.+/, "") || "Unnamed";

/**
 * The files of a project as a folder, in the order of the project tree: the project file, each
 * data table as CSV under Data, and each stored run as a result file under
 * Solvers/<solver setup>/Run <number>.json. Everything is inside one folder named after the project.
 */
export function folderFiles(project: Project, runs: StoredResult[]): { path: string; text: string }[] {
  const top = part(project.name);
  const files = [{ path: `${top}/${top}.ypea.json`, text: JSON.stringify(project, null, 2) }];
  const taken = new Set<string>();
  const unique = (path: string) => {
    let name = path, k = 2;
    while (taken.has(name.toLowerCase())) name = path.replace(/(\.[a-z]+)?$/, ` (${k++})$1`);
    taken.add(name.toLowerCase());
    return name;
  };
  for (const table of project.data ?? []) files.push({ path: unique(`${top}/Data/${part(table.name)}.csv`), text: tableToCsv(table) });
  const setups = experimentsOf(project);
  for (const setup of setups) {
    const folder = unique(`${top}/Solvers/${part(setup.name)}`);
    const own = runs.filter((r) => r.experiment === setup.id).sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.finished - b.finished);
    own.forEach((run, k) => files.push({
      path: unique(`${folder}/Run ${run.number ?? k + 1}.json`),
      text: resultJson({ project: run.project, result: run.result, finished: run.finished, experiment: setup.name }),
    }));
  }
  return files;
}

/** Saves the folder of a project as `<name>.ypea.zip`. */
export function downloadFolder(project: Project, runs: StoredResult[]): void {
  saveFile(`${projectFileName(project.name)}.ypea.zip`, new Blob([zip(folderFiles(project, runs)) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), "application/zip");
}

/** The pHYs chunk of a PNG file: 300 dots per inch, so that a paper takes the picture at its printed size. */
function at300dpi(png: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(21), view = new DataView(chunk.buffer), perMeter = Math.round(300 / 0.0254);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMeter);
  view.setUint32(12, perMeter);
  chunk[16] = 1; // the unit is the meter
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // after the signature (8 bytes) and the IHDR chunk (25 bytes), as the format asks
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, 33));
  out.set(chunk, 33);
  out.set(png.subarray(33), 54);
  return out;
}

/** The font of figures as a data address, read once: a picture drawn through an image cannot load fonts of the page. */
let figureFont: Promise<string> | undefined;
const fontData = () => (figureFont ??= fetch(figureFontUrl).then((r) => r.blob()).then((blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
})));

/**
 * A PNG picture of an SVG file made here. A chart is drawn at 300 dots per inch, the usual size
 * for a paper, and as matplotlib sizes it: a unit of the figure is 1/1.2 point, so its text is
 * 10 pt as in the exported script's pictures, and the file says 300 dpi. The picture carries the
 * font of figures, so it looks the same on a computer without it.
 */
export async function pngOf(svg: string, scale = 300 / 72 / PT): Promise<Blob> {
  const [, width, height] = svg.match(/ width="([\d.]+)" height="([\d.]+)"/)!;
  const font = await fontData().catch(() => undefined);
  // only the font goes in, as a data address: the picture still loads nothing from anywhere
  if (font) svg = svg.replace(/^(<svg[^>]*>)/, `$1<style>@font-face{font-family:"DejaVu Sans";src:url(${font}) format("woff")}</style>`);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Number(width) * scale;
    canvas.height = Number(height) * scale;
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("The browser could not make the picture."))), "image/png"));
    return new Blob([at300dpi(new Uint8Array(await blob.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
