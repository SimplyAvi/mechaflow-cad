/* Lays the views, dimensions, section and title block of one part out on an ISO sheet.
 * Pure: the result is marks on paper. Line widths and text heights are paper sizes, so
 * they stay the same at every scale. */
import type { DrawingSetup, SheetSize } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { AuthoringUnit } from '../types';
import { isFull, rounds, type Callout, type DimensionPlan, type LinearDimension, type Round, type Station } from './dimensions';
import { axisOf, dot3, type Curve, type DrawingGeometry, type OrthoView, type Point2, type ViewBasis } from './geometry';
import { clip, textWidth, wrap, type Anchor, type Layer, type Mark, type Sheet } from './sheet';

/** `label` is the part's process label, as decided so far. */
export interface TitleBlock {
  name: string; material: string; process: string; label: string; revision: number; date: string;
  /** Empty where nothing is typed or accepted. */
  finish: string; heatTreatment: string;
}
export interface LayoutInput {
  geometry: DrawingGeometry;
  plan: DimensionPlan;
  units: AuthoringUnit;
  setup: Pick<DrawingSetup, 'projection' | 'sheet' | 'generalTolerance' | 'surfaceFinish' | 'notes'>;
  title: TitleBlock;
}

export const sheetSizes: Record<SheetSize, [number, number]> = { A4: [297, 210], A3: [420, 297] };
/** ISO 5455 scales, largest first. */
const SCALES = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001];
export const scaleText = (scale: number): string => scale >= 1 ? `${scale}:1` : `1:${Math.round(1 / scale)}`;

const MARGIN = { left: 20, right: 10, top: 10, bottom: 10 };
const TITLE = { width: 140, height: 42 };
/** Wide enough for the longest process label. */
export const LABEL_CELL = 58;
const GAP = 6;
const TEXT = 2.5;
const ROW = 7;
/** Baseline dimensions stack up to this many; past it they run from one origin. */
const STACKED = 3;

type Extent = [number, number, number, number];

/** Points along a curve, fine enough to measure and hatch. */
export function curvePoints(curve: Curve, steps = 48): Point2[] {
  if (curve.kind === 'line') return [curve.a, curve.b];
  if (curve.kind === 'polyline') return curve.points;
  const count = Math.max(2, Math.ceil(steps * curve.sweep / (Math.PI * 2)));
  return Array.from({ length: count + 1 }, (_, i): Point2 => {
    const angle = curve.start + curve.sweep * i / count;
    return [curve.c[0] + curve.r * Math.cos(angle), curve.c[1] + curve.r * Math.sin(angle)];
  });
}

function extentOf(curves: Curve[]): Extent {
  const extent: Extent = [Infinity, Infinity, -Infinity, -Infinity];
  for (const curve of curves) for (const [u, v] of curvePoints(curve, 96)) {
    extent[0] = Math.min(extent[0], u);
    extent[1] = Math.min(extent[1], v);
    extent[2] = Math.max(extent[2], u);
    extent[3] = Math.max(extent[3], v);
  }
  return extent[0] === Infinity ? [0, 0, 0, 0] : extent;
}

interface Margins { left: number; right: number; top: number; bottom: number }
interface Block {
  basis: ViewBasis;
  extent: Extent;
  /** The sharp edges it shows, for finding where an extension line starts. */
  visible: Curve[];
  margins: Margins;
  /** Where the cutting line's ends go, out past the dimensions: how far before and after the view. */
  cut?: { across: 'up' | 'right'; before: number; after: number };
  /** Dimensions read across and up the view. */
  across: LinearDimension[];
  up: LinearDimension[];
  callouts: Callout[];
}

/** Which view each dimension is on: a center where its circle shows, else the first view
 * the direction lies in. */
function assign(plan: DimensionPlan, views: [OrthoView, ViewBasis][]) {
  const linear = new Map<OrthoView, LinearDimension[]>(), callouts = new Map<OrthoView, Callout[]>();
  const holds = (basis: ViewBasis, axis: number) => axisOf(basis.right) === axis || axisOf(basis.up) === axis;
  for (const item of plan.dimensions) {
    if (!item.shown) continue;
    const along = item.to.along ?? item.from.along;
    const [name] = views.find(([, basis]) => holds(basis, item.axis) && along !== undefined && axisOf(basis.toViewer) === along)
      ?? views.find(([, basis]) => holds(basis, item.axis))!;
    linear.set(name, [...linear.get(name) ?? [], item]);
  }
  for (const item of plan.callouts) {
    if (!item.shown) continue;
    const [name] = views.find(([, basis]) => axisOf(basis.toViewer) === item.axis) ?? views[0];
    callouts.set(name, [...callouts.get(name) ?? [], item]);
  }
  return { linear, callouts };
}

const primary = (items: LinearDimension[]) => items.filter(item => !item.added);
const running = (items: LinearDimension[]) => primary(items).length > STACKED;
/** The room a view's dimensions need on one side. */
function reachOf(items: LinearDimension[]): number {
  if (!items.length) return 4;
  const longest = Math.max(...items.map(item => textWidth(item.text, TEXT)));
  if (!running(items)) return 8 + ROW * items.length;
  return 14 + longest + ROW * items.filter(item => item.added).length;
}

function block(basis: ViewBasis, visible: Curve[], linear: LinearDimension[], callouts: Callout[]): Block {
  const across = linear.filter(item => item.axis === axisOf(basis.right));
  const up = linear.filter(item => item.axis === axisOf(basis.up));
  return {
    basis, extent: extentOf(visible), visible, across, up, callouts,
    margins: {
      left: Math.max(10, reachOf(up)),
      bottom: Math.max(8, reachOf(across)),
      top: 11,
      right: callouts.length ? 14 + Math.max(...callouts.map(item => textWidth(item.text, TEXT))) : 12,
    },
  };
}

/** Make room around the front view for the ends of the cutting line. */
function cutRoom(front: Block, across: 'up' | 'right'): Block {
  const [near, far] = across === 'up' ? ['left', 'right'] as const : ['bottom', 'top'] as const;
  const cut = { across, before: front.margins[near] + 2.5, after: 5 };
  return { ...front, cut, margins: { ...front.margins, [near]: front.margins[near] + 10, [far]: front.margins[far] + 9 } };
}

/* Marks */

class Ink {
  marks: Mark[] = [];
  line(layer: Layer, a: Point2, b: Point2) { this.marks.push({ kind: 'line', layer, a, b }); }
  arc(layer: Layer, c: Point2, r: number, start = 0, sweep = Math.PI * 2) { this.marks.push({ kind: 'arc', layer, c, r, start, sweep }); }
  path(layer: Layer, points: Point2[]) { this.marks.push({ kind: 'polyline', layer, points }); }
  box(layer: Layer, x: number, y: number, width: number, height: number) { this.path(layer, [[x, y], [x + width, y], [x + width, y + height], [x, y + height], [x, y]]); }
  text(at: Point2, text: string, { height = TEXT, anchor = 'start' as Anchor, angle = 0 as 0 | 90, bold = false, layer = 'text' as Layer } = {}) {
    this.marks.push({ kind: 'text', layer, at, text, height, anchor, angle, ...(bold ? { bold } : {}) });
  }
  /** A closed 3 mm arrowhead with its tip at `at`, pointing along `direction`. */
  arrow(at: Point2, [dx, dy]: Point2, layer: Layer = 'dimension') {
    const length = Math.hypot(dx, dy) || 1, [x, y] = [dx / length, dy / length];
    const back: Point2 = [at[0] - x * 2.6, at[1] - y * 2.6];
    this.marks.push({ kind: 'fill', layer, points: [at, [back[0] - y * 0.48, back[1] + x * 0.48], [back[0] + y * 0.48, back[1] - x * 0.48]] });
  }
}

/** Where a view's model origin sits on the paper. */
interface Placed { block: Block; origin: Point2; scale: number }
const paper = ({ origin, scale }: Placed, [u, v]: Point2): Point2 => [origin[0] + u * scale, origin[1] + v * scale];
const flat = (basis: ViewBasis, point: Vec3): Point2 => [dot3(point, basis.right), dot3(point, basis.up)];

function curve(ink: Ink, view: Placed, layer: Layer, item: Curve) {
  if (item.kind === 'line') ink.line(layer, paper(view, item.a), paper(view, item.b));
  else if (item.kind === 'arc') ink.arc(layer, paper(view, item.c), item.r * view.scale, item.start, item.sweep);
  else ink.path(layer, item.points.map(point => paper(view, point)));
}

function centerlines(ink: Ink, view: Placed, geometry: DrawingGeometry, keep: (round: Round) => boolean = () => true) {
  const { basis } = view.block;
  const drawn = new Set<string>();
  const line = (a: Point2, b: Point2, layer: Layer = 'center') => {
    const key = [...a, ...b].map(value => value.toFixed(2)).join();
    if (drawn.has(key)) return;
    drawn.add(key);
    ink.line(layer, a, b);
  };
  for (const round of rounds(geometry.surfaces).filter(round => isFull(round) && keep(round))) {
    const radius = round.radius * view.scale;
    const at = (position: number) => paper(view, flat(basis, round.point.map((value, i) => i === round.axis ? position : value) as unknown as Vec3));
    if (axisOf(basis.toViewer) === round.axis) {
      const [x, y] = at(round.to), reach = radius + 2, layer = radius < 5 ? 'centermark' : 'center';
      line([x - reach, y], [x + reach, y], layer);
      line([x, y - reach], [x, y + reach], layer);
    } else {
      const a = at(round.from), b = at(round.to), length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dy] = [(b[0] - a[0]) / length * 2.5, (b[1] - a[1]) / length * 2.5];
      line([a[0] - dx, a[1] - dy], [b[0] + dx, b[1] + dy]);
    }
  }
}

/** Keep labels `gap` apart, moving each no further than it has to. */
function spread(positions: number[], gap: number): number[] {
  const order = positions.map((value, i) => ({ value, i })).sort((a, b) => a.value - b.value);
  const clusters: { start: number; items: typeof order }[] = [];
  for (const item of order) {
    clusters.push({ start: item.value, items: [item] });
    // Merge while the last two would overlap, centering each cluster on what it holds.
    while (clusters.length > 1) {
      const [a, b] = clusters.slice(-2);
      if (a.start + a.items.length * gap <= b.start) break;
      const items = [...a.items, ...b.items];
      const start = items.reduce((sum, entry, i) => sum + entry.value - i * gap, 0) / items.length;
      clusters.splice(-2, 2, { start, items });
    }
  }
  const result = [...positions];
  for (const cluster of clusters) cluster.items.forEach((item, i) => { result[item.i] = cluster.start + i * gap; });
  return result;
}

/** Dimensions along one direction of a view. Everything is worked out as if the direction
 * ran across the sheet with the dimensions below; `turn` puts it up the left side. */
function linearDimensions(ink: Ink, view: Placed, items: LinearDimension[], vertical: boolean) {
  if (!items.length) return;
  const { block: { basis, extent } } = view;
  const direction = vertical ? basis.up : basis.right;
  const turn = (along: number, across: number): Point2 => vertical ? [across, along] : [along, across];
  const origin = view.origin[vertical ? 1 : 0];
  const edge = vertical ? view.origin[0] + extent[0] * view.scale : view.origin[1] + extent[1] * view.scale;
  const position = (station: Station) => origin + station.value * direction[station.axis] * view.scale;
  /** Where the extension line starts: at the center, or at the face's own near edge. */
  const foot = (station: Station): number => {
    if (station.center) return paper(view, flat(basis, station.center))[vertical ? 0 : 1];
    const at = station.value * direction[station.axis];
    const i = vertical ? 1 : 0, j = vertical ? 0 : 1;
    const ends = view.block.visible.flatMap(item => item.kind === 'line' && Math.abs(item.a[i] - at) < 1e-4 && Math.abs(item.b[i] - at) < 1e-4 ? [item.a[j], item.b[j]] : []);
    return ends.length ? view.origin[j] + Math.min(...ends) * view.scale - 1 : edge - 1;
  };
  const lines = new Map<string, { station: Station; end: number }>();
  const extend = (station: Station, end: number) => {
    const known = lines.get(station.key);
    if (!known || end < known.end) lines.set(station.key, { station, end });
  };
  const label = (along: number, across: number, text: string, anchor: Anchor) => ink.text(turn(along, across), text, { anchor, angle: vertical ? 90 : 0 });

  const chained = running(items);
  const stacked = items.filter(item => item.added || !chained)
    .sort((a, b) => Number(a.added) - Number(b.added) || Math.abs(position(a.to) - position(a.from)) - Math.abs(position(b.to) - position(b.from)));
  let next = edge - 8;

  if (chained) {
    const chain = primary(items);
    const row = next;
    const [datum] = chain.map(item => item.from);
    const zero = position(datum);
    const marks = chain.map(item => ({ item, at: position(item.to) })).sort((a, b) => a.at - b.at);
    extend(datum, row - 1.5);
    ink.arc('dimension', turn(zero, row), 0.9);
    for (const side of [marks.filter(mark => mark.at < zero), marks.filter(mark => mark.at > zero)]) {
      if (side.length) ink.line('dimension', turn(zero, row), turn(side[0].at < zero ? side[0].at : side.at(-1)!.at, row));
    }
    // Labels stand on their extension lines, jogged apart where positions are close.
    const all = [{ at: zero, text: '0', station: datum }, ...marks.map(mark => ({ at: mark.at, text: mark.item.text, station: mark.item.to }))];
    const placed = spread(all.map(mark => mark.at), vertical ? TEXT * 1.7 : TEXT * 1.5);
    all.forEach((mark, i) => {
      if (mark.station !== datum) {
        ink.arrow(turn(mark.at, row), turn(Math.sign(mark.at - zero), 0));
        extend(mark.station, row - 1.5);
      }
      const jog = row - 4;
      if (Math.abs(placed[i] - mark.at) > 0.05) ink.path('dimension', [turn(mark.at, row - 1.5), turn(placed[i], jog)]);
      else ink.line('dimension', turn(mark.at, row - 1.5), turn(mark.at, jog));
      // Across the sheet the value reads upward below its line; up the side it reads level.
      if (vertical) ink.text([jog - 1, placed[i] - TEXT / 2], mark.text, { anchor: 'end' });
      else ink.text([placed[i] + TEXT / 2, jog - 1], mark.text, { anchor: 'end', angle: 90 });
    });
    next = row - 6 - Math.max(...all.map(mark => textWidth(mark.text, TEXT))) - ROW / 2;
  }

  for (const item of stacked) {
    const row = next;
    next -= ROW;
    const a = position(item.from), b = position(item.to), sign = Math.sign(b - a) || 1;
    extend(item.from, row - 1.5);
    extend(item.to, row - 1.5);
    const room = Math.abs(b - a), width = textWidth(item.text, TEXT);
    if (room >= width + 6) {
      ink.line('dimension', turn(a, row), turn(b, row));
      ink.arrow(turn(a, row), turn(-sign, 0));
      ink.arrow(turn(b, row), turn(sign, 0));
      label((a + b) / 2, vertical ? row - 0.8 : row + 0.8, item.text, 'middle');
    } else {
      // Too narrow: the arrows come from outside and the value goes past the far one.
      const inner = room >= 6;
      const past = b + sign * (4 + (inner ? 0 : width));
      ink.line('dimension', turn(a - (inner ? 0 : sign * 4), row), turn(past, row));
      ink.arrow(turn(a, row), turn(inner ? -sign : sign, 0));
      ink.arrow(turn(b, row), turn(inner ? sign : -sign, 0));
      label(b + sign * (3 + width / 2), vertical ? row - 0.8 : row + 0.8, item.text, 'middle');
    }
  }
  for (const { station, end } of lines.values()) {
    const at = position(station), start = foot(station);
    if (start > end) ink.line('dimension', turn(at, start), turn(at, end));
  }
}

function callouts(ink: Ink, view: Placed) {
  const { basis, extent, callouts: items } = view.block;
  if (!items.length) return;
  const right = view.origin[0] + extent[2] * view.scale;
  const top = view.origin[1] + extent[3] * view.scale;
  // Past the end of a level cutting line.
  const x = right + (view.block.cut?.across === 'up' ? 18 : 9);
  // Each points at its instance nearest the label column.
  const targets = items.map(item => ({
    item,
    at: item.anchors.map(anchor => paper(view, flat(basis, anchor))).reduce((best, next) => next[0] + next[1] * 0.1 > best[0] + best[1] * 0.1 ? next : best),
  })).sort((a, b) => b.at[1] - a.at[1]);
  // A target on the top edge is labelled above the view, so its leader does not run along it.
  const onTop = (at: Point2) => at[1] >= top - 1.5;
  const rows = spread(targets.map(({ at }) => onTop(at) ? at[1] + 7 : Math.min(top, at[1] + 4)), 5.5);
  targets.forEach(({ item, at }, i) => {
    const elbow: Point2 = [onTop(at) ? Math.min(x - 3, at[0] + Math.max(5, rows[i] - at[1])) : x - 3, rows[i]];
    const circle = item.radius > 0 && item.kind !== 'radius' && axisOf(basis.toViewer) === item.axis;
    const length = Math.hypot(elbow[0] - at[0], elbow[1] - at[1]) || 1;
    const tip: Point2 = circle ? [at[0] + (elbow[0] - at[0]) / length * item.radius * view.scale, at[1] + (elbow[1] - at[1]) / length * item.radius * view.scale] : at;
    ink.line('dimension', tip, elbow);
    ink.arrow(tip, [tip[0] - elbow[0], tip[1] - elbow[1]]);
    ink.line('dimension', elbow, [x + textWidth(item.text, TEXT), rows[i]]);
    ink.text([x, rows[i] + 0.8], item.text);
    if (item.center) {
      const middle = paper(view, flat(basis, item.center)), first = paper(view, flat(basis, item.anchors[0]));
      ink.arc('center', middle, Math.hypot(first[0] - middle[0], first[1] - middle[1]));
    }
  });
}

/** An ISO datum feature symbol on the extension of a datum edge. */
function datum(ink: Ink, view: Placed, axis: number, station: Station | undefined, letter: string) {
  if (!station || station.what !== 'datum') return;
  const { basis, extent } = view.block;
  const vertical = axisOf(basis.up) === axis;
  if (!vertical && axisOf(basis.right) !== axis) return;
  const at = view.origin[vertical ? 1 : 0] + station.value * (vertical ? basis.up : basis.right)[axis] * view.scale;
  const [low, high] = vertical ? [extent[1], extent[3]] : [extent[0], extent[2]];
  const nearHigh = at > view.origin[vertical ? 1 : 0] + (low + high) / 2 * view.scale;
  // Past the far end of the edge: right of the view for a level datum, above it for an upright one.
  const far = vertical ? view.origin[0] + extent[2] * view.scale : view.origin[1] + extent[3] * view.scale;
  const turn = (along: number, across: number): Point2 => vertical ? [across, along] : [along, across];
  const out = vertical ? (nearHigh ? 1 : -1) : -1;
  ink.line('dimension', turn(at, far + 1), turn(at, far + 8));
  ink.marks.push({ kind: 'fill', layer: 'dimension', points: [turn(at, far + 4), turn(at, far + 7), turn(at + out * 2.4, far + 5.5)] });
  ink.line('dimension', turn(at + out * 2.4, far + 5.5), turn(at + out * 4, far + 5.5));
  const [cx, cy] = turn(at + out * 6.25, far + 5.5);
  ink.box('dimension', cx - 2.25, cy - 2.25, 4.5, 4.5);
  ink.text([cx, cy - TEXT / 2], letter, { anchor: 'middle' });
}

/** 45° section lining inside the cut boundaries, by the even-odd rule. */
export function hatchLines(boundary: Point2[][], spacing: number): [Point2, Point2][] {
  const segments = boundary.flatMap(points => points.slice(1).map((b, i) => [points[i], b] as const));
  if (!segments.length) return [];
  const offsets = segments.flatMap(([a, b]) => [a[0] - a[1], b[0] - b[1]]);
  const step = spacing * Math.SQRT2;
  const lines: [Point2, Point2][] = [];
  // Offset from the corners, so no hatch line runs exactly through one.
  for (let c = Math.floor(Math.min(...offsets) / step) * step + step * 0.487; c < Math.max(...offsets); c += step) {
    const crossings = segments.flatMap(([a, b]) => {
      const da = a[0] - a[1] - c, db = b[0] - b[1] - c;
      if ((da > 0) === (db > 0)) return [];
      const t = da / (da - db);
      return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point2];
    }).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < crossings.length; i += 2) lines.push([crossings[i], crossings[i + 1]]);
  }
  return lines;
}

/** The cutting plane marked on the front view, with arrows the way the section is seen. */
function cuttingLine(ink: Ink, view: Placed, offset: number) {
  const { extent, cut } = view.block;
  if (!cut) return;
  const { across, before, after } = cut;
  const turn = (along: number, at: number): Point2 => across === 'up' ? [along, at] : [at, along];
  const i = across === 'up' ? 0 : 1, j = 1 - i;
  const at = view.origin[j] + offset * view.scale;
  const first = view.origin[i] + extent[i] * view.scale, last = view.origin[i] + extent[i + 2] * view.scale;
  const low = first - before, high = last + after;
  // The chain line crosses the view only; its thick ends stand clear of the dimensions.
  ink.line('center', turn(first - 3, at), turn(last + 3, at));
  for (const [end, outward] of [[low, -1], [high, 1]] as const) {
    ink.line('visible', turn(end, at), turn(end + outward * 3, at));
    const stem = turn(end + outward * 3, at), tip = turn(end + outward * 3, at - 4.5);
    ink.line('dimension', stem, tip);
    ink.arrow(tip, [tip[0] - stem[0], tip[1] - stem[1]]);
    const [x, y] = turn(end + outward * 5.5, at - 2.5);
    ink.text([x, y - 1.75], 'A', { height: 3.5, anchor: 'middle', bold: true });
  }
}

/* The border, title block and notes */

/** ISO 5456 projection symbol: a cone frustum and the circles seen from its narrow end. */
function projectionSymbol(ink: Ink, x: number, y: number, first: boolean) {
  const cone = first ? x : x + 9, circles = first ? x + 11 : x + 3;
  ink.path('dimension', [[cone, y - 1.5], [cone + 6, y - 3], [cone + 6, y + 3], [cone, y + 1.5], [cone, y - 1.5]]);
  ink.line('center', [cone - 1, y], [cone + 7, y]);
  ink.arc('dimension', [circles, y], 1.5);
  ink.arc('dimension', [circles, y], 3);
  ink.line('center', [circles - 4, y], [circles + 4, y]);
  ink.line('center', [circles, y - 4], [circles, y + 4]);
}

const orNone = (text: string) => text.trim() || 'Not specified';

function titleBlock(ink: Ink, input: LayoutInput, width: number, height: number, scale: number, size: SheetSize) {
  const { setup, title, units } = input;
  ink.box('frame', MARGIN.left, MARGIN.bottom, width - MARGIN.left - MARGIN.right, height - MARGIN.top - MARGIN.bottom);
  const x = width - MARGIN.right - TITLE.width, y = MARGIN.bottom;
  ink.box('frame', x, y, TITLE.width, TITLE.height);
  const cell = (left: number, bottom: number, w: number, label: string, value: string, tall = false, size = tall ? 5 : TEXT) => {
    ink.box('dimension', left, bottom, w, tall ? 14 : 7);
    ink.text([left + 1.2, bottom + (tall ? 10.8 : 4.7)], label.toUpperCase(), { height: 1.4 });
    ink.text([left + 1.2, bottom + (tall ? 3 : 1.2)], clip(value, size, w - 2.4), { height: size, bold: size > TEXT });
  };
  const half = TITLE.width / 2;
  cell(x, y + 28, TITLE.width - LABEL_CELL, 'Title', title.name, true);
  cell(x + TITLE.width - LABEL_CELL, y + 28, LABEL_CELL, 'Process label', title.label, true, TEXT);
  cell(x, y + 21, half, 'Material', title.material);
  cell(x + half, y + 21, half, 'Process', title.process);
  cell(x, y + 14, half, 'Finish', orNone(title.finish));
  cell(x + half, y + 14, half, 'Heat treatment', orNone(title.heatTreatment));
  cell(x, y + 7, half, 'General tolerances', setup.generalTolerance ? `ISO 2768-${setup.generalTolerance}` : 'Not specified');
  cell(x + half, y + 7, half, 'Surface texture', orNone(setup.surfaceFinish));
  cell(x, y, 18, 'Scale', scaleText(scale));
  cell(x + 18, y, 16, 'Units', units);
  cell(x + 34, y, 30, 'Sheet', `${size}, 1 of 1`);
  cell(x + 64, y, 14, 'Rev', String(title.revision));
  cell(x + 78, y, 34, 'Date', title.date);
  ink.box('dimension', x + 112, y, TITLE.width - 112, 7);
  projectionSymbol(ink, x + 117, y + 3.5, setup.projection === 'first-angle');

  const columnWidth = x - MARGIN.left - 8;
  const notes = [
    `Dimensions in ${units}. Drawing conventions after ISO 128 and ISO 129-1.`,
    ...setup.generalTolerance ? [`Unless stated, tolerances follow ISO 2768-${setup.generalTolerance}.`] : [],
    ...setup.surfaceFinish.trim() ? ['Surface texture as stated unless marked (ISO 21920-1).'] : [],
    ...setup.notes.split('\n').map(line => line.trim()).filter(Boolean),
  ];
  const lines = notes.flatMap((note, i) => wrap(note, TEXT, columnWidth - 6).map((text, j) => ({ text, number: j === 0 ? `${i + 1}.` : '' })));
  const fits = Math.floor((TITLE.height - 8) / 4);
  ink.text([MARGIN.left + 3, MARGIN.bottom + TITLE.height - 5], 'NOTES', { bold: true });
  lines.slice(0, fits).forEach((line, i) => {
    const bottom = MARGIN.bottom + TITLE.height - 10 - i * 4;
    ink.text([MARGIN.left + 3, bottom], line.number);
    ink.text([MARGIN.left + 9, bottom], i === fits - 1 && lines.length > fits ? clip(`${line.text} …`, TEXT, columnWidth - 8) : line.text);
  });
}

/* The sheet */

interface Cells {
  front: Block; second: Block; side: Block | null; section: Block | null;
}

/** Two columns and two rows, so projected views stay in line with the front view. */
function grid({ front, second, side, section }: Cells, scale: number, first: boolean) {
  const width = (block: Block) => (block.extent[2] - block.extent[0]) * scale;
  const height = (block: Block) => (block.extent[3] - block.extent[1]) * scale;
  const column = [front, second];
  const left = Math.max(...column.map(item => item.margins.left)), right = Math.max(...column.map(item => item.margins.right));
  const mainWidth = left + Math.max(...column.map(width)) + right;
  // The other column: the side view beside the front, the section beside the second view.
  const beside = side ?? section;
  const below = side ? section : null;
  const otherWidth = Math.max(0, ...[beside, below].map(item => item ? item.margins.left + width(item) + item.margins.right : 0));
  const rowTall = (items: (Block | null)[]) => {
    const real = items.filter((item): item is Block => item !== null);
    const top = Math.max(...real.map(item => item.margins.top)), bottom = Math.max(...real.map(item => item.margins.bottom));
    return { top, bottom, tall: top + Math.max(...real.map(height)) + bottom };
  };
  const frontRow = rowTall([front, beside]), secondRow = rowTall([second, below]);
  const total: Point2 = [mainWidth + (otherWidth ? GAP + otherWidth : 0), frontRow.tall + GAP + secondRow.tall];
  const place = (x: number, y: number) => {
    // First angle reads top to bottom: front, then the view from above beneath it.
    const frontBottom = first ? y + secondRow.tall + GAP : y;
    const secondBottom = first ? y : y + frontRow.tall + GAP;
    const at = (item: Block, leftEdge: number, bottom: number): Placed => ({ block: item, scale, origin: [leftEdge - item.extent[0] * scale, bottom - item.extent[1] * scale] });
    const otherX = x + mainWidth + GAP;
    return {
      front: at(front, x + left, frontBottom + frontRow.bottom),
      second: at(second, x + left, secondBottom + secondRow.bottom),
      side: side ? at(side, otherX + side.margins.left, frontBottom + frontRow.bottom) : null,
      section: section ? at(section, otherX + section.margins.left, (side ? secondBottom + secondRow.bottom : frontBottom + frontRow.bottom)) : null,
    };
  };
  return { total, place };
}

export function layoutSheet(input: LayoutInput): Sheet & { size: SheetSize } {
  const { geometry, plan, setup } = input;
  const first = setup.projection === 'first-angle';
  const sideName: OrthoView = first ? 'left' : 'right';
  const names: OrthoView[] = ['front', 'top', sideName];
  const assigned = assign(plan, names.map(name => [name, geometry.views[name].basis]));
  const blockOf = (name: OrthoView) => block(geometry.views[name].basis, [...geometry.views[name].visible, ...geometry.views[name].hidden], assigned.linear.get(name) ?? [], assigned.callouts.get(name) ?? []);
  // A third view is drawn only when something is dimensioned on it.
  const needsSide = assigned.linear.has(sideName) || assigned.callouts.has(sideName);
  const cells: Cells = {
    front: geometry.section ? cutRoom(blockOf('front'), geometry.section.across) : blockOf('front'),
    second: blockOf('top'), side: needsSide ? blockOf(sideName) : null,
    section: geometry.section ? block(geometry.section, geometry.section.visible, [], []) : null,
  };

  const area = (size: SheetSize) => {
    const [width, height] = sheetSizes[size];
    return { width: width - MARGIN.left - MARGIN.right - 6, height: height - MARGIN.top - MARGIN.bottom - TITLE.height - 6 };
  };
  const fit = (size: SheetSize) => {
    const room = area(size);
    return SCALES.find(scale => {
      const { total } = grid(cells, scale, first);
      return total[0] <= room.width && total[1] <= room.height;
    }) ?? SCALES.at(-1)!;
  };
  // A4 unless the part would have to shrink there and A3 shows it larger.
  const size = setup.sheet !== 'auto' ? setup.sheet : fit('A4') < 1 && fit('A3') > fit('A4') ? 'A3' : 'A4';
  const scale = fit(size);
  const [width, height] = sheetSizes[size];
  const room = area(size);
  const { total, place } = grid(cells, scale, first);
  const bottom = MARGIN.bottom + TITLE.height + 3;
  // The pictorial takes what is left beside the views, so the views sit left when it does.
  const spare = room.width - total[0];
  const pictorialBeside = spare >= 45;
  const left = MARGIN.left + 3 + (pictorialBeside ? Math.min(spare / 4, 10) : Math.max(0, spare) / 2);
  const placed = place(left, bottom + Math.max(0, room.height - total[1]) / 2);

  const ink = new Ink();
  titleBlock(ink, input, width, height, scale, size);
  const ortho = [['front', placed.front], ['top', placed.second], [sideName, placed.side]] as const;
  for (const [name, view] of ortho) {
    if (!view) continue;
    const projected = geometry.views[name];
    for (const item of projected.hidden) curve(ink, view, 'hidden', item);
    for (const item of projected.smooth) curve(ink, view, 'smooth', item);
    for (const item of projected.visible) curve(ink, view, 'visible', item);
    centerlines(ink, view, geometry);
    linearDimensions(ink, view, view.block.across, false);
    linearDimensions(ink, view, view.block.up, true);
    callouts(ink, view);
  }

  // Datums: A under the part, B and C the faces the front view is measured from.
  const { basis } = placed.front.block;
  const normal = axisOf(basis.toViewer), across = axisOf(basis.right), up = axisOf(basis.up);
  datum(ink, placed.second, normal, plan.stations[normal]?.[0], 'A');
  datum(ink, placed.front, across, plan.stations[across]?.[0], 'B');
  datum(ink, placed.front, up, plan.stations[up]?.[0], 'C');

  if (placed.section && geometry.section) {
    const view = placed.section, section = geometry.section;
    for (const [a, b] of hatchLines(section.cut.map(item => curvePoints(item, 96).map(point => paper(view, point))), 2.4)) ink.line('hatch', a, b);
    for (const item of section.visible) curve(ink, view, 'visible', item);
    // Only what the plane passes through has a centerline here.
    const normal = geometry.views.front.basis[section.across];
    centerlines(ink, view, geometry, round => round.axis !== axisOf(normal) && Math.abs(dot3(round.point, normal) - section.offsetMm) < round.radius - 1e-6);
    const { extent } = view.block;
    ink.text([view.origin[0] + (extent[0] + extent[2]) / 2 * view.scale, view.origin[1] + extent[3] * view.scale + 4], 'SECTION A-A', { height: 3.5, anchor: 'middle', bold: true });
    cuttingLine(ink, placed.front, section.offsetMm);
  }

  // The pictorial: beside the views where there is room, else under the other column.
  const iso = geometry.views.iso;
  const extent = extentOf(iso.visible);
  const space: Extent = pictorialBeside
    ? [left + total[0] + 3, bottom, MARGIN.left + 3 + room.width, bottom + room.height]
    : [placed.second.origin[0] + placed.second.block.extent[2] * scale + placed.second.block.margins.right, placed.second.origin[1] + placed.second.block.extent[1] * scale, MARGIN.left + 3 + room.width, placed.second.origin[1] + placed.second.block.extent[3] * scale];
  const otherTaken = !pictorialBeside && (placed.section !== null && placed.side !== null);
  const fitted = Math.min(scale, (space[2] - space[0] - 4) / (extent[2] - extent[0] || 1), (space[3] - space[1] - 8) / (extent[3] - extent[1] || 1));
  if (!otherTaken && fitted > 0 && (extent[2] - extent[0]) * fitted > 18) {
    const center: Point2 = [(space[0] + space[2]) / 2, (space[1] + space[3]) / 2];
    const view: Placed = { block: block(iso.basis, iso.visible, [], []), scale: fitted, origin: [center[0] - (extent[0] + extent[2]) / 2 * fitted, center[1] - (extent[1] + extent[3]) / 2 * fitted] };
    for (const item of iso.smooth) curve(ink, view, 'smooth', item);
    for (const item of iso.visible) curve(ink, view, 'visible', item);
  }

  return { width, height, size, scale, marks: ink.marks };
}
