// Axes as matplotlib lays them out (owner decision 56): the view is the data with a margin of 5
// percent, the ticks come from matplotlib's AutoLocator (MaxNLocator with the steps 1, 2, 2.5, 5
// and 10) and LogLocator, and a tick is written as its ScalarFormatter and LogFormatterSciNotation
// write it. Each function is a port of the code of the pinned matplotlib in the project's .venv
// (`matplotlib/ticker.py`), and `figures.test.ts` compares it with cases that matplotlib itself
// wrote. Pure arithmetic, the same in a browser and in Node.

/** Units of a figure for one point: text of 12 units is matplotlib's 10 pt. Every size of a chart is in points times this. */
export const PT = 1.2;
/** The font size of matplotlib, in points. Tick labels, axis titles and the legend all use it. */
export const FONT_PT = 10;
/** The room that matplotlib leaves on both sides of the data (`axes.xmargin` and `axes.ymargin`). */
export const MARGIN = 0.05;

/** Python's divmod of two floats, as CPython computes it. */
function divmod(x: number, y: number): [number, number] {
  let mod = x % y, div = (x - mod) / y;
  if (mod && (y < 0) !== (mod < 0)) {
    mod += y;
    div -= 1;
  }
  let floor = Math.floor(div);
  if (div - floor > 0.5) floor += 1;
  return [div ? floor : 0, mod];
}
const floorDiv = (x: number, y: number) => divmod(x, y)[0];

/** Where the view of an axis ends: the data widened when flat (matplotlib's `nonsingular`), then the margin on both sides. */
export function viewOf(low: number, high: number, margin = MARGIN): [number, number] {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [-0.05, 0.05];
  if (high < low) [low, high] = [high, low];
  const most = Math.max(Math.abs(low), Math.abs(high));
  if (most < 1e6 * 2.2250738585072014e-308) [low, high] = [-0.05, 0.05];
  else if (high - low <= most * 1e-15) {
    if (high === 0 && low === 0) [low, high] = [-0.05, 0.05];
    else [low, high] = [low - 0.05 * Math.abs(low), high + 0.05 * Math.abs(high)];
  }
  const room = (high - low) * margin;
  return [low - room, high + room];
}

/** How many intervals matplotlib asks for on an axis of this length in units: one per 3 font sizes along x, one per 2 along y, from 1 to 9. */
export const binsFor = (length: number, axis: "x" | "y") => Math.min(9, Math.max(1, Math.floor(length / PT / (FONT_PT * (axis === "x" ? 3 : 2)))));

const STAIRCASE = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20];

/**
 * The ticks of MaxNLocator for the view [vmin, vmax] with `nbins` intervals (`_raw_ticks`), and
 * of those the ones inside the view. Studio asks for at least `minTicks` inside (matplotlib: 2),
 * because the design check wants three labels on an axis.
 */
export function maxNTicks(vmin: number, vmax: number, nbins: number, minTicks = 2): number[] {
  // mtransforms._nonsingular(vmin, vmax, expander=1e-13, tiny=1e-14)
  if (vmax - vmin <= Math.max(Math.abs(vmin), Math.abs(vmax)) * 1e-14) {
    if (vmin === 0 && vmax === 0) [vmin, vmax] = [-1e-13, 1e-13];
    else [vmin, vmax] = [vmin - 1e-13 * Math.abs(vmin), vmax + 1e-13 * Math.abs(vmax)];
  }
  // scale_range
  const dv = Math.abs(vmax - vmin), meanv = (vmax + vmin) / 2;
  const offset = Math.abs(meanv) / dv < 100 ? 0 : Math.sign(meanv) * 10 ** floorDiv(Math.log10(Math.abs(meanv)), 1);
  const scale = 10 ** floorDiv(Math.log10(dv / nbins), 1);
  const _vmin = vmin - offset, _vmax = vmax - offset;
  const steps = STAIRCASE.map((s) => s * scale), raw = (_vmax - _vmin) / nbins;
  let istep = steps.findIndex((s) => s >= raw);
  if (istep < 0) istep = steps.length - 1;
  let ticks: number[] = [];
  for (let k = istep; k >= 0; k--) {
    const step = steps[k], best = floorDiv(_vmin, step) * step;
    // _Edge_integer: more slop when the offset is large next to the step
    const tol = offset ? Math.min(0.4999, Math.max(1e-10, 10 ** (Math.log10(Math.abs(offset) / step) - 12))) : 1e-10;
    const le = (x: number) => { const [d, m] = divmod(x, step); return Math.abs(m / step - 1) < tol ? d + 1 : d; };
    const ge = (x: number) => { const [d, m] = divmod(x, step); return Math.abs(m / step) < tol ? d : d + 1; };
    const low = le(_vmin - best), high = ge(_vmax - best);
    ticks = Array.from({ length: high - low + 1 }, (_, i) => (low + i) * step + best);
    if (ticks.filter((t) => t <= _vmax && t >= _vmin).length >= minTicks) break;
  }
  return ticks.map((t) => t + offset).filter((t) => t >= vmin && t <= vmax);
}

/** numpy's rint: halves to even. */
const rint = (x: number) => {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
};
/** The minus of matplotlib's labels (`axes.unicode_minus`). */
export const minus = (text: string) => text.replace(/-/g, "−");

/**
 * The tick labels of ScalarFormatter for the ticks inside the view: one number of decimals for all,
 * no separators, and an offset or a power of ten in `offset` when the ticks share many leading
 * digits or are very large or small (`axes.formatter.offset_threshold` 4, `limits` -5 and 6).
 */
export function scalarLabels(ticks: number[], vmin: number, vmax: number): { labels: string[]; offset: string } {
  if (ticks.length === 0) return { labels: [], offset: "" };
  // _compute_offset
  let offset = 0;
  const lmin = Math.min(...ticks), lmax = Math.max(...ticks);
  if (!(lmin === lmax || (lmin <= 0 && 0 <= lmax))) {
    const [absMin, absMax] = [Math.abs(lmin), Math.abs(lmax)].sort((a, b) => a - b), sign = Math.sign(lmin);
    const oomMax = Math.ceil(Math.log10(absMax));
    let oom = oomMax;
    while (floorDiv(absMin, 10 ** oom) === floorDiv(absMax, 10 ** oom)) oom--;
    oom += 1;
    if ((absMax - absMin) / 10 ** oom <= 1e-2) {
      oom = oomMax;
      while (!(floorDiv(absMax, 10 ** oom) - floorDiv(absMin, 10 ** oom) > 1)) oom--;
      oom += 1;
    }
    offset = floorDiv(absMax, 10 ** oom) >= 10 ** 3 ? sign * floorDiv(absMax, 10 ** oom) * 10 ** oom : 0;
  }
  // _set_order_of_magnitude
  let order = 0;
  const oom = offset ? Math.floor(Math.log10(vmax - vmin)) : Math.max(...ticks.map(Math.abs)) === 0 ? 0 : Math.floor(Math.log10(Math.max(...ticks.map(Math.abs))));
  if (oom <= -5 || oom >= 6) order = oom;
  // _set_format
  const locs = (ticks.length < 2 ? [...ticks, vmin, vmax] : ticks).map((t) => (t - offset) / 10 ** order);
  let range = Math.max(...locs) - Math.min(...locs);
  if (range === 0) range = Math.max(...locs.map(Math.abs));
  if (range === 0) range = 1;
  const shown = ticks.length < 2 ? locs.slice(0, -2) : locs;
  const rangeOom = Math.floor(Math.log10(range)), thresh = 1e-3 * 10 ** rangeOom;
  let sigfigs = Math.max(0, 3 - rangeOom);
  while (sigfigs >= 0 && Math.max(...shown.map((l) => Math.abs(l - rint(l * 10 ** sigfigs) / 10 ** sigfigs))) < thresh) sigfigs--;
  sigfigs += 1;
  const labels = ticks.map((t) => {
    let xp = (t - offset) / 10 ** order;
    if (Math.abs(xp) < 1e-8) xp = 0;
    return minus(xp.toFixed(sigfigs));
  });
  // get_offset
  const data = (value: number) => {
    const e = Math.floor(Math.log10(Math.abs(value))), s = Math.round((value / 10 ** e) * 1e10) / 1e10;
    const significand = s % 1 === 0 ? String(s) : String(Number(s.toPrecision(10)));
    return e === 0 ? significand : `${significand}e${e}`;
  };
  const text = (order ? `1e${order}` : "") + (offset ? `${offset > 0 ? "+" : ""}${data(offset)}` : "");
  return { labels, offset: minus(text) };
}

/** The view of a logarithmic axis, as exponents of ten: the data with the margin taken in the logarithms. */
export const logViewOf = (low: number, high: number): [number, number] => viewOf(Math.log10(low), Math.log10(high));

const SUPERSCRIPT: Record<string, string> = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
/** A power of ten as LogFormatterSciNotation writes it, with the exponent raised: 10³, 10⁻¹². */
export const powerText = (exponent: number) => `10${[...String(exponent)].map((ch) => SUPERSCRIPT[ch]).join("")}`;

/**
 * The ticks of a logarithmic axis whose view runs from 10^lo to 10^hi, as LogLocator places them
 * with `nbins` asked for: the major ticks at whole powers of ten (every `stride` of them), and the
 * minor ticks at 2 to 9 times each power when there are fewer than ten powers and every one has a
 * major tick. All are exponents, and only those inside the view are returned.
 */
export function logTicks(lo: number, hi: number, nbins: number): { major: number[]; minor: number[]; stride: number } {
  let request = Math.min(9, Math.max(2, nbins));
  const emin = Math.ceil(lo), emax = Math.floor(hi), avail = emax - emin + 1;
  let stride = Math.floor(avail / (request + 1)) + 1;
  const nr = Math.ceil(avail / stride);
  if (nr <= request) request = nr;
  let decades: number[];
  if (request === 0) {
    decades = [emin - 1, emax + 1];
    stride = decades[1] - decades[0];
  } else if (request === 1) {
    // Python's round: halves to even
    const mid = rint((lo + hi) / 2);
    stride = Math.max(mid - (emin - 1), emax + 1 - mid);
    decades = [mid - stride, mid, mid + stride];
  } else {
    stride = Math.floor((avail - 1) / (request - 1));
    if (stride < avail / request) stride = Math.floor(avail / request);
    const olo = Math.max(avail - stride * request, 0), ohi = Math.min(avail - stride * (request - 1), stride);
    let offset = ((-emin % stride) + stride) % stride;
    if (!(olo <= offset && offset < ohi)) offset = olo;
    decades = [];
    for (let d = emin + offset - stride; d < emax + stride + 1; d += stride) decades.push(d);
  }
  const inside = (e: number) => e >= lo - 1e-12 && e <= hi + 1e-12;
  const minor: number[] = [];
  if (avail < 10 && (stride === 1 || avail <= 1)) for (let d = emin - 1; d <= emax; d++) for (let s = 2; s <= 9; s++) minor.push(d + Math.log10(s));
  return { major: decades.filter(inside), minor: minor.filter(inside), stride };
}

/** A minor tick of a log axis as matplotlib labels one when an axis has few powers of ten: 2×10³. */
export const minorText = (exponent: number) => {
  const power = Math.floor(exponent + 1e-9), times = Math.round(10 ** (exponent - power));
  return `${times}×${powerText(power)}`;
};

/**
 * The value axis is logarithmic when every value is positive and the largest is more than 1,000
 * times the smallest: on a linear axis such a history is one vertical and one flat line. A zero
 * or a negative value keeps the axis linear, because a logarithmic axis cannot show it and
 * leaving it out would misstate the run. The rule does not ask whether the objective is
 * minimized or maximized: it reads the values only. The exported script uses the same rule.
 */
export function useLog(values: number[]): boolean {
  let low = Infinity, high = -Infinity;
  for (const v of values) {
    if (!(v > 0) || !Number.isFinite(v)) return false;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return high / low > 1000;
}

/** A number as a label beside the drawing (a scale bar): plain, with as many decimals as the step needs. */
export function tickText(value: number, step: number): string {
  if (value === 0) return "0";
  const size = Math.max(Math.abs(value), step);
  if (size >= 1e9 || step < 1e-6) return minus(Number(value.toPrecision(6)).toExponential().replace("e+", "e"));
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
