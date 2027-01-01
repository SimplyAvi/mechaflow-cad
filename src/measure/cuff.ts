/* The forearm cuff: a shell and its liner, each blended (lofted) through sections of the measured
 * arm, flared and rounded at both ends, with vents, strap slots and relief openings over marked bony
 * points cut through. Everything it makes is ordinary geometry, so the user edits it like any other.
 * It arrives as a proposal; once accepted, the cuff is remade from the table only when asked, and a
 * part edited by hand is replaced only if the user says so.
 *
 * Part coordinates: x from the wrist crease toward the elbow, y across the arm, z up, the part
 * resting on the floor. Nothing here works out how hard it presses on the skin. See docs/measuring.md. */

import { digest } from '../precision/exports';
import {
  canonicalJson, identity, newPart, referenceTo, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type ConstraintKind, type EdgeReference, type MeasuredReference, type PartDocument, type PartFeature,
  type PrintSetup, type Proposal, type ProposalParameter, type SketchDimension, type SketchEntity, type SketchFeature, type SketchPoint,
} from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { GivenValues, Recipe } from '../precision/recipes';
import { frameUv, pointsFrame } from '../precision/planes';
import { arcFacing, armShape, AXIS_HEIGHT_MM, directionAround, ovalAround, ovalPoint, smoothThrough, type Arc, type ArmShape, type Oval } from './armShape';
import { drawnAs, madeAs } from './handEdits';
import { pointKindNames } from './reference';

export const CUFF_RECIPE = 'forearm-cuff';
export type CuffRole = 'shell' | 'liner';
/** A cuff is always padded: nothing hard is drawn to lie against the skin. */
export type LinerKind = 'tpu' | 'foam';
/** Which side of the forearm the cuff leaves open. */
export type CuffOpening = 'back' | 'palm';

/** The numbers a cuff is made from, in millimetres. A null end follows the first or last reading. */
export interface CuffSettings {
  /** Between the measured skin and the shell: the room the liner fills. */
  gapMm: number;
  wallMm: number;
  fromMm: number | null;
  toMm: number | null;
  /** The width of the opening, as a share of the arm's width, in percent. */
  openingPercent: number;
  /** Open along the back of the forearm (the top), or along the palm side, so the back is whole and can carry a hand
   * assist's springs. A palm-side cuff is drawn the same in its own file and placed turned over about the arm. */
  openOn: CuffOpening;
  /** Zero for none. */
  ventMm: number;
  ventSpacingMm: number;
  straps: number;
  strapWidthMm: number;
  liner: LinerKind;
  /** What the shell is printed in: one of `CUFF_SHELL_MATERIALS`. */
  shellMaterialId: string;
  /** Where set, a shell that covers only this many degrees of the turn round the arm, centred opposite the opening, with
   * the soft straps holding it on and nothing hard on the rest of the arm; `openingPercent` then does not shape the band.
   * Left out, the band goes as far round as the opening allows. */
  shellSpanDeg?: number;
  /** Where `shellSpanDeg` is set, how far the shell's middle is turned from underneath round the arm, degrees, so it can
   * sit toward the side of the arm while a part on the back still has shell to stand on. Positive is toward the first
   * side of the opening. */
  shellTurnDeg?: number;
}

/** The least and the most of the turn a side shell covers, degrees: less is too narrow to carry the straps' slots, and
 * from 180 the opening's own range already reaches. */
export const SIDE_SHELL_SPAN_DEG = { least: 60, most: 180 } as const;

export const CUFF_DEFAULTS: CuffSettings = {
  gapMm: 3, wallMm: 2.4, fromMm: null, toMm: null, openingPercent: 70, openOn: 'back', ventMm: 12, ventSpacingMm: 32, straps: 2, strapWidthMm: 25, liner: 'tpu', shellMaterialId: 'mat-petg-generic',
};
export const linerChoiceNames: Readonly<Record<LinerKind, string>> = { tpu: 'Soft TPU', foam: 'Foam' };
export const openingNames: Readonly<Record<CuffOpening, string>> = { back: 'Along the back', palm: 'Along the palm side' };
const openingOfName = (name: string): CuffOpening | undefined => (Object.keys(openingNames) as CuffOpening[]).find(kind => openingNames[kind] === name);
/** Where the opening is, in words that follow "open along". */
export const openingWhere = (settings: Pick<CuffSettings, 'openOn'>): string => settings.openOn === 'palm' ? 'the palm side' : 'the top';
const linerOfName = (name: string): LinerKind | undefined => (Object.keys(linerChoiceNames) as LinerKind[]).find(kind => linerChoiceNames[kind] === name);

/** What a shell can be printed in, with the filament printer the cuff is set up for. */
export const CUFF_SHELL_MATERIALS: readonly { materialId: string; name: string }[] = [
  { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' },
  { materialId: 'mat-pla-generic', name: 'Generic PLA printed polymer' },
  { materialId: 'mat-carbon-fiber-nylon', name: 'Carbon-fiber reinforced nylon' },
];
const shellMaterialOfName = (name: string) => CUFF_SHELL_MATERIALS.find(item => item.name === name);

export const CUFF_MATERIALS = {
  shell: { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' },
  tpu: { materialId: 'mat-tpu-generic', name: 'Generic TPU flexible filament' },
  foam: { materialId: 'mat-eva-foam-generic', name: 'Generic EVA foam sheet' },
} as const;

/** The least length that leaves room for a strap and a row of vents. */
export const CUFF_MIN_LENGTH_MM = 60;
/** The thinnest and thickest shell wall a cuff is made with, mm. */
export const CUFF_LEAST_WALL_MM = 1.2, CUFF_MOST_WALL_MM = 8;
/** Sections are no further apart than this, so the blend stays with the arm between readings. */
const STATION_MM = 50;
/** Interpolated sections this near an end would make the blend crease. */
const NEAR_END_MM = 5;
/** Through this many sections or fewer the kernel's blend is the one curve that passes through them
 * all, so `bandAlong` knows where it goes. Through more it swings out between them. */
const MOST_SECTIONS = 8;
/** The band is drawn at least this far outside the arm: more than `bandAlong` is out by against the
 * kernel's blend wherever the band stays within MOST_STRAY_MM of the arm. */
const BLEND_ERROR_MM = 0.1;
/** A band that stands off the arm by no more than this beyond the gap and the flare keeps close to it.
 * One that cannot be kept within the second is not drawn. */
const CLOSE_MM = 1;
const MOST_STRAY_MM = 6;
/** Places the band is checked at between two sections, and times the sections are widened to suit. */
const CHECKS = 16;
const PASSES = 10;
/** Wall left between a vent or slot and the ends of the cuff, the opening or each other. */
const END_WEB_MM = 8;
/** A strap's slot is this much longer along the cuff than the strap is wide, mm, so the strap threads through it. */
const SLOT_EASE_MM = 2;
/** The length of cuff its strap slots take, with the wall between them and to each end, mm. */
const strapsNeedMm = (settings: Pick<CuffSettings, 'straps' | 'strapWidthMm'>): number => (
  settings.straps ? settings.straps * (settings.strapWidthMm + SLOT_EASE_MM) + (settings.straps + 1) * END_WEB_MM : 0
);
/** The shortest cuff that can be made with these settings: the tool's least, or what its straps need. */
export const leastCuffLengthMm = (settings: Pick<CuffSettings, 'straps' | 'strapWidthMm'>): number => Math.max(CUFF_MIN_LENGTH_MM, strapsNeedMm(settings));
export const SLOT_HEIGHT_MM = 4;
export const EDGE_WEB_MM = 5;
/** The material left between a relief opening and a vent or another relief, so two never meet in a sharp point. */
const RELIEF_WEB_MM = 3;
const SLOT_RELIEF_WEB_MM = 2;
/** How much further out the band stands at its very ends, and how far along that fades away. */
export const FLARE_MM = 2;
/** Any shorter and the kernel cannot round the ends of a thick band on a small or narrow arm. */
export const FLARE_LENGTH_MM = 24;
/** Vents keep this far from the ends. */
const VENT_END_MM = 12;
/** The end edges are rounded by this share of the band's thickness, and never by more than the most.
 * The kernel cannot round them by more at the widest openings or the thickest bands. */
const ROUND_SHARE = 0.25;
const END_ROUND_MOST_MM = 3;
/** Across a relief opening over a marked bony point. */
export const RELIEF_MM = 22;
/** The most a relief may open round the skin. Where the arm curves too tightly to keep to it, none is cut. */
export const RELIEF_AROUND_MM = 27.5;
/** The least a relief takes out of the band's edge. Any less, and the place is already in the opening. */
const RELIEF_BITE_MM = 2;
/** A relief's edges are rounded like the ends, but never by more than the webs beside it can take. */
const RELIEF_ROUND_MOST_MM = 1;
/** A wall of the band names a relief's rounded edge only where the relief reaches at least this far
 * into it, and stops at least this far short of crossing it from side to side, radians. */
const WALL_MARGIN = Math.PI / 120;

const mm = (value: number) => `${Number(value.toFixed(1))} mm`;
const tidy = (value: number) => Number(value.toFixed(3));

/** The first thing wrong with the numbers themselves, in words, or nothing. */
export function settingsProblem(settings: CuffSettings): string | undefined {
  const { gapMm, wallMm, openingPercent, ventMm, ventSpacingMm, straps, strapWidthMm } = settings;
  const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  if (!within(gapMm, 1, 15)) return `The gap for the liner is ${mm(1)} to ${mm(15)}. A cuff is always padded.`;
  if (!within(wallMm, CUFF_LEAST_WALL_MM, CUFF_MOST_WALL_MM)) return `The shell wall is ${mm(CUFF_LEAST_WALL_MM)} to ${mm(CUFF_MOST_WALL_MM)}.`;
  if (settings.shellTurnDeg !== undefined && !within(settings.shellTurnDeg, -90, 90)) return 'A side shell is turned no more than 90 degrees from underneath the arm.';
  if (settings.shellSpanDeg !== undefined && !within(settings.shellSpanDeg, SIDE_SHELL_SPAN_DEG.least, SIDE_SHELL_SPAN_DEG.most)) return `A side shell covers ${SIDE_SHELL_SPAN_DEG.least} to ${SIDE_SHELL_SPAN_DEG.most} degrees of the turn round the arm.`;
  if (!within(openingPercent, 40, 90)) return 'The opening is 40 to 90 percent of the arm’s width. Nothing closes all the way round the arm.';
  if (ventMm !== 0 && !within(ventMm, 4, 20)) return `A vent is ${mm(4)} to ${mm(20)} across, or 0 for none.`;
  if (ventMm !== 0 && !within(ventSpacingMm, ventMm + END_WEB_MM, 200)) return `Vents are spaced ${mm(ventMm + END_WEB_MM)} to ${mm(200)} apart.`;
  if (!CUFF_SHELL_MATERIALS.some(item => item.materialId === settings.shellMaterialId)) return `The shell is printed in ${CUFF_SHELL_MATERIALS.map(item => item.name).join(', ')}.`;
  if (!Number.isInteger(straps) || !within(straps, 0, 4)) return 'A cuff has 0 to 4 straps.';
  if (straps > 0 && !within(strapWidthMm, 10, 50)) return `A strap is ${mm(10)} to ${mm(50)} wide.`;
  if (!Number.isFinite(ventSpacingMm)) return 'Vent spacing must be a number.';
  if (!Number.isFinite(strapWidthMm)) return 'Strap width must be a number.';
  return undefined;
}

const QUARTER = Math.PI / 2;
/** The least turn of an edge's own corner of the band, radians. */
const LEAST_TURN = Math.PI / 45;

/** The cuff's own oval of a width and depth, with the four arcs meeting at 45 degrees in every section.
 * The arm's ovals move their joins between a flat section and a deep one, and a blend through joins
 * that move bulges and dips by several millimetres. */
function bandOval(a: number, b: number): Oval {
  const shift = (a - b) / (2 - Math.SQRT2);
  const arc = (centerU: number, centerV: number, radius: number, quarter: number): Arc =>
    ({ centerU, centerV, radius, from: (quarter - 0.5) * QUARTER, to: (quarter + 0.5) * QUARTER });
  return {
    halfWidth: a, halfDepth: b,
    arcs: [arc(shift, 0, a - shift, 0), arc(0, -shift, b + shift, 1), arc(-shift, 0, a - shift, 2), arc(0, shift, b + shift, 3)],
  };
}

/** The cuff's oval that just goes round a measured one. They differ most between their joins. */
function ovalRound(arm: Oval): Oval {
  const own = bandOval(arm.halfWidth, arm.halfDepth);
  const reach = (oval: Oval, direction: number) => {
    const { centerU, centerV, radius } = arcFacing(oval, direction);
    return centerU * Math.cos(direction) + centerV * Math.sin(direction) + radius;
  };
  const short = Math.max(0, ...Array.from({ length: 41 }, (_, i) => (35 + i / 2) * Math.PI / 180).map(direction => reach(arm, direction) - reach(own, direction)));
  return bandOval(arm.halfWidth + short, arm.halfDepth + short);
}

/** The two bands of a section, liner then shell, as distances out from the skin's oval. */
const bands = (settings: Pick<CuffSettings, 'gapMm' | 'wallMm'>, flareMm: number): [number, number][] =>
  [[flareMm, flareMm + settings.gapMm], [flareMm + settings.gapMm, flareMm + settings.gapMm + settings.wallMm]];
/** How near the middle the rounded edge of the liner or the shell comes, whichever is nearer. */
const openingReach = (oval: Oval, edge: number, settings: CuffSettings, flareMm: number): number =>
  Math.min(...bands(settings, flareMm).map(([inner, outer]) => ovalPoint(oval, edge, (inner + outer) / 2)[0] - (outer - inner) / 2));

const turnOf = (settings: CuffSettings): number => (settings.shellSpanDeg === undefined ? 0 : (settings.shellTurnDeg ?? 0) * Math.PI / 180);

/** The direction, measured up from the side, where the opening begins: where the nearest part of the
 * padded band, its rounded edge included, leaves the asked share of the arm's width open. */
function openingDirection(oval: Oval, settings: CuffSettings, flareMm: number): number {
  // A side shell's edges are where its span ends, below the arm's width axis: the band goes from there round underneath.
  if (settings.shellSpanDeg !== undefined) return (settings.shellSpanDeg - 180) / 2 * Math.PI / 180;
  const half = settings.openingPercent / 100 * oval.halfWidth;
  let low = 0, high = QUARTER;
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (openingReach(oval, middle, settings, flareMm) > half) low = middle;
    else high = middle;
  }
  const edge = (low + high) / 2;
  // An edge all but on a join is put on it, rather than leave a sliver of an arc.
  return Math.abs(edge - QUARTER / 2) < LEAST_TURN / 4 ? QUARTER / 2 : edge;
}

/** The directions the band is drawn in, from one side of the opening round underneath to the other.
 * Always five arcs, split at the same directions in every section, so the blend pairs like with like.
 * Each arc lies within one of the oval's: where the band starts past a join, its first arc is a short one. */
function bandStops(edge: number, turnRad = 0): number[] {
  const start = Math.PI - edge + turnRad, end = 2 * Math.PI + edge + turnRad;
  const [leftJoin, rightJoin] = [1.5 * QUARTER, 4.5 * QUARTER];
  // A side shell, turned or not, may start past the first of the oval's joins or end before the last: it is split at every join it covers.
  if (edge < 0 || turnRad !== 0) {
    const joins = [1.5, 2.5, 3.5, 4.5, 5.5].map(n => n * QUARTER);
    return [start, ...joins.filter(join => join > start + LEAST_TURN && join < end - LEAST_TURN), end];
  }
  return [
    start, start < leftJoin - 1e-9 ? leftJoin : Math.max(start, leftJoin) + LEAST_TURN, 2.5 * QUARTER, 3.5 * QUARTER,
    end > rightJoin + 1e-9 ? rightJoin : Math.min(end, rightJoin) - LEAST_TURN, end,
  ];
}

/** A section's cross-section: a band from `inner` to `outer` out from the skin's oval, open on top,
 * its two edges rounded. */
function bandSketch(id: string, name: string, planeId: string, oval: Oval, liftMm: number, inner: number, outer: number, edge: number, turnRad = 0): SketchFeature {
  const points: SketchPoint[] = [], entities: SketchEntity[] = [];
  const point = (key: string, [u, v]: readonly [number, number]) => { points.push({ id: `${id}/${key}`, uv: [u, v + liftMm] }); return `${id}/${key}`; };
  const stops = bandStops(edge, turnRad);
  const arcs = stops.slice(1).map((to, i) => arcFacing(oval, (stops[i]! + to) / 2));
  const at = (i: number, out: number) => ovalPoint(oval, stops[i]!, out, arcs[Math.min(i, arcs.length - 1)]!);
  const centers = arcs.map((arc, i) => point(`center${i}`, [arc.centerU, arc.centerV]));
  const last = arcs.length;
  const outers = stops.map((_, i) => point(`outer${i}`, at(i, outer)));
  const inners = stops.map((_, i) => point(`inner${i}`, at(i, inner)));
  const arc = (key: string, start: string, end: string, center: string, clockwise: boolean) =>
    entities.push({ id: `${id}/${key}`, kind: 'arc', start, end, center, clockwise });
  const middle = (i: number): [number, number] => {
    const [a, b] = [at(i, inner), at(i, outer)];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  arcs.forEach((_, i) => arc(`out${i}`, outers[i]!, outers[i + 1]!, centers[i]!, false));
  arc('end', outers[last]!, inners[last]!, point('end-center', middle(last)), false);
  for (let i = last - 1; i >= 0; i--) arc(`in${i}`, inners[i + 1]!, inners[i]!, centers[i]!, true);
  arc('start', inners[0]!, outers[0]!, point('start-center', middle(0)), false);
  return { id, kind: 'sketch', name, planeId, points, entities, dimensions: [], constraints: [], metadata: {} };
}

function circleSketch(id: string, name: string, planeId: string, center: [number, number], diameterMm: number): SketchFeature {
  return {
    id, kind: 'sketch', name, planeId, points: [{ id: `${id}/center`, uv: center }],
    entities: [{ id: `${id}/circle`, kind: 'circle', center: `${id}/center`, radius: diameterMm / 2 }],
    dimensions: [{ id: `${id}/diameter`, kind: 'diameter', entityId: `${id}/circle`, valueMm: diameterMm }], constraints: [], metadata: {},
  };
}

function lineSketch(id: string, name: string, planeId: string, ends: readonly [[number, number], [number, number]]): SketchFeature {
  const points = ends.map((uv, i) => ({ id: `${id}/p${i + 1}`, uv }));
  return {
    id, kind: 'sketch', name, planeId, points, entities: [{ id: `${id}/line`, kind: 'line', start: points[0]!.id, end: points[1]!.id }],
    dimensions: [], constraints: [], metadata: {},
  };
}

function rectangleSketch(id: string, name: string, planeId: string, [u, v]: [number, number], width: number, height: number): SketchFeature {
  const corners: [number, number][] = [[u, v], [u + width, v], [u + width, v + height], [u, v + height]];
  const points = corners.map((uv, i) => ({ id: `${id}/p${i + 1}`, uv }));
  const entities: SketchEntity[] = points.map((item, i) => ({ id: `${id}/edge${i + 1}`, kind: 'line', start: item.id, end: points[(i + 1) % 4]!.id }));
  const constraints = entities.map((entity, i) => ({ id: `${id}/c${i + 1}`, kind: (i % 2 ? 'vertical' : 'horizontal') as ConstraintKind, refs: [entity.id] }));
  const dimensions: SketchDimension[] = [
    { id: `${id}/width`, kind: 'distance', start: points[0]!.id, end: points[1]!.id, valueMm: width },
    { id: `${id}/height`, kind: 'distance', start: points[1]!.id, end: points[2]!.id, valueMm: height },
  ];
  return { id, kind: 'sketch', name, planeId, points, entities, dimensions, constraints, metadata: {} };
}

/** Where a strap passes through the shell. A shell centred underneath has one level slot, cut through both sides at its
 * edges' height (`topMm`, `bottomMm`). A shell turned to one side has its two edges at different heights, so `slots` gives
 * each edge its own: a level cut through its side, or, where the edge is nearly underneath the arm, a cut straight up
 * through the underside at `acrossMm` from the arm's middle. */
export type StrapSlot = { kind: 'level'; side: 'near' | 'far'; bottomMm: number; topMm: number } | { kind: 'under'; acrossMm: number };
/** One strap: where its pair of slots is along the arm, the slots' heights from the arm's middle
 * line, and about how long to cut the strap. */
export interface Strap { atMm: number; bottomMm: number; topMm: number; lengthMm: number; slots?: StrapSlot[] }
/** A row of equal vents along the arm. */
export interface VentRow { firstMm: number; count: number; spacingMm: number; heightMm: number }

/** An opening over a marked bony point, cut square to the skin, well clear of every edge of the
 * cuff. `direction` is the way the place faces; `acrossMm` and `heightMm` are where it is on the
 * skin, from the arm's middle line. */
export interface Relief extends Place {
  /** For each piece, a wall of its band that the opening's edge is on, for its inner and its outer
   * face. An edge with no such wall is left out, and stays square. */
  walls: Record<CuffRole, string[]>;
}
/** Whether some edge of a relief is left for the user to smooth. */
const leftSquare = ({ walls }: Relief): boolean => walls.liner.length + walls.shell.length < 4;
/** Where a relief is cut: how far along, the way it faces, and where on the skin. */
interface Place { atMm: number; direction: number; acrossMm: number; heightMm: number }

/** Where everything goes, worked out from the readings and the numbers. */
export interface CuffLayout {
  fromMm: number; toMm: number;
  stations: { atMm: number; flareMm: number; oval: Oval; edge: number }[];
  /** How high the arm's middle line is in the parts, so they rest on the floor. */
  liftMm: number;
  /** The side left open: a palm-side cuff's parts are placed turned over about the arm. */
  openOn: CuffOpening;
  straps: Strap[];
  /** The vents in each side and in the underside, as evenly spaced runs broken where a relief opening is. */
  side: VentRow[];
  bottom: VentRow[];
  reliefs: Relief[];
  /** What became of each marked point, in the table's order. */
  fates: PointFate[];
  /** The furthest the cuff stands off the arm beyond the gap and the flare. */
  strayMm: number;
  notes: string[];
}

/** What a marked point means for the cuff. `wrist`, `elbow` and `opening` name the edge a relief
 * there would reach, so none is cut. */
export type PointFate =
  | { fate: 'relief'; relief: Relief }
  | { fate: 'wrist' | 'elbow' | 'opening' | 'open' | 'outside' | 'unplaced' | 'tight' | 'beside' | 'strap' | 'other' };

/** A point of a section from a relief's middle: how far round the arm, upward, and how far out. */
function fromRelief({ direction, acrossMm, heightMm }: Place, [u, v]: readonly [number, number]): { upMm: number; outMm: number } {
  const [c, s] = [Math.cos(direction), Math.sin(direction)], [du, dv] = [u - acrossMm, v - heightMm];
  return { upMm: (c < 0 ? -1 : 1) * (dv * c - du * s), outMm: du * c + dv * s };
}

const STEP = Math.PI / 360;
/** The way round from a direction to another, `outMm` out from the skin. */
function wayRound(oval: Oval, from: number, to: number, outMm: number): number {
  const count = Math.ceil(Math.abs(to - from) / STEP), turn = (to - from) / count;
  return Array.from({ length: count }, (_, i) => (arcFacing(oval, from + (i + 0.5) * turn).radius + outMm) * Math.abs(turn)).reduce((sum, way) => sum + way, 0);
}
/** The direction in which the band comes to `upMm` above a relief's middle, or null if it curves away first. */
function facingAt(oval: Oval, place: Place, upMm: number, outMm: number): number | null {
  const turn = Math.sign(upMm) * (Math.cos(place.direction) < 0 ? -STEP : STEP);
  for (let i = 0; i * STEP < QUARTER; i++) {
    const direction = place.direction + i * turn;
    if (fromRelief(place, ovalPoint(oval, direction, outMm)).upMm * Math.sign(upMm) >= Math.abs(upMm)) return direction;
  }
  return null;
}

/** Whether points, each along, across and up from the arm's middle line, are clear of a relief. */
function clearOf(relief: Relief, points: readonly Vec3[], webMm: number): boolean {
  return points.every(([x, u, v]) => {
    const { upMm, outMm } = fromRelief(relief, [u, v]);
    return outMm < -RELIEF_MM / 2 || Math.hypot(x - relief.atMm, upMm) >= RELIEF_MM / 2 + webMm;
  });
}

/** For the inner and outer face of a piece's band, a wall that the edge of a relief is certainly on:
 * one it reaches well into and does not cross from side to side, which would leave two walls of other
 * names. The kernel carries a rounding on round the whole edge from any one of them. A face with no
 * such wall is left out. */
function reliefWalls(place: Place, oval: Oval, edge: number, pieceBands: [number, number], turnRad: number): string[] {
  const stops = bandStops(edge, turnRad);
  const turned = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  // The relief's own direction, counted as the band's stops are.
  const middle = place.direction + 2 * Math.PI * Math.round(((stops[0]! + stops.at(-1)!) / 2 - place.direction) / (2 * Math.PI));
  return (['in', 'out'] as const).flatMap((side, face) => {
    const reach = [-RELIEF_MM / 2, RELIEF_MM / 2].map(upMm => facingAt(oval, place, upMm, pieceBands[face]!));
    if (reach.includes(null)) return [];
    const [a, b] = reach.map(direction => middle + turned(middle, direction!)).sort((x, y) => x - y) as [number, number];
    let found: string[] = [], most = WALL_MARGIN;
    stops.slice(1).forEach((to, i) => {
      const from = stops[i]!, overlap = Math.min(b, to) - Math.max(a, from);
      if (overlap >= most && (from < a - WALL_MARGIN || to > b + WALL_MARGIN)) [found, most] = [[`${side}${i}`], overlap];
    });
    return found;
  });
}

/** What becomes of a marked place under the cuff: the relief over a bony one, or why there is none. One
 * that would leave less than END_WEB_MM of the cuff to an end or to the opening is not cut, so no
 * thin strip or sharp point is ever left. */
function reliefOver(place: Place, bony: boolean, band: Band, settings: CuffSettings, fromMm: number, toMm: number): PointFate {
  const left = Math.cos(place.direction) < 0, radius = RELIEF_MM / 2;
  const section = (atMm: number) => {
    const { oval, flareMm } = band.at(atMm), edge = openingDirection(oval, settings, flareMm);
    const facing = left ? Math.PI - edge : edge, turn = Math.atan2(Math.sin(facing - place.direction), Math.cos(facing - place.direction));
    return { oval, rim: edge, edge: place.direction + turn, covered: left ? turn < 0 : turn > 0, pieces: bands(settings, flareMm) };
  };
  const here = section(place.atMm);
  // How far up the middle of each piece's rounded edge is.
  const rims = here.pieces.map(([inner, outer]) => ({ upMm: fromRelief(place, ovalPoint(here.oval, here.edge, (inner + outer) / 2)).upMm, round: (outer - inner) / 2 }));
  if (!bony) return { fate: rims.every(({ upMm, round }) => upMm + round < 0) ? 'open' : 'other' };
  if (rims.some(({ upMm }) => upMm < RELIEF_BITE_MM - radius)) return { fate: 'open' };
  const around = [-radius, radius].map(upMm => facingAt(here.oval, place, upMm, 0));
  if (around.includes(null) || wayRound(here.oval, around[0]!, around[1]!, 0) > RELIEF_AROUND_MM) return { fate: 'tight' };
  if (place.atMm - fromMm < radius + END_WEB_MM) return { fate: 'wrist' };
  if (toMm - place.atMm < radius + END_WEB_MM) return { fate: 'elbow' };
  const thin = [-radius, 0, radius].map(off => section(place.atMm + off)).some(at => at.pieces.some(([inner, outer]) => {
    const top = facingAt(at.oval, place, radius, inner);
    if (top === null || !at.covered || (left ? top <= at.edge : top >= at.edge)) return true;
    return wayRound(at.oval, top, at.edge, inner) + (outer - inner) / 2 < END_WEB_MM;
  }));
  if (thin) return { fate: 'opening' };
  const [liner, shell] = here.pieces.map(piece => reliefWalls(place, here.oval, here.rim, piece, (settings.shellTurnDeg ?? 0) * Math.PI / 180)) as [string[], string[]];
  return { fate: 'relief', relief: { ...place, walls: { liner, shell } } };
}

/** What becomes of each marked point, in the table's order: an earlier relief keeps its place, and
 * the straps keep theirs, so a relief that `strapsFit` says would leave a slot nowhere to go is not cut. */
function pointFates(reference: MeasuredReference, band: Band, settings: CuffSettings, fromMm: number, toMm: number, strapsFit: (reliefs: readonly Relief[]) => boolean): PointFate[] {
  const reliefs: Relief[] = [];
  return reference.points.map((point): PointFate => {
    if (point.distanceMm === null) return { fate: 'unplaced' };
    if (point.distanceMm < fromMm - 1e-6 || point.distanceMm > toMm + 1e-6) return { fate: 'outside' };
    const around = directionAround(point.around, reference.arm);
    if (around === null) return { fate: 'unplaced' };
    if (point.around === (settings.openOn === 'palm' ? 'underneath' : 'top')) return { fate: 'open' };
    // A palm-side cuff is drawn open on top in its own frame and turned over about the arm: so is the point.
    const direction = settings.openOn === 'palm' ? around + Math.PI : around;
    const [u, v] = ovalPoint(band.at(point.distanceMm).oval, direction);
    const found = reliefOver({ atMm: point.distanceMm, direction, acrossMm: tidy(u), heightMm: tidy(v) }, point.kind === 'bony', band, settings, fromMm, toMm);
    if (found.fate !== 'relief') return found;
    const { relief } = found, middle = ({ atMm, acrossMm, heightMm }: Relief): Vec3 => [atMm, acrossMm, heightMm];
    const apart = RELIEF_MM / 2 + RELIEF_WEB_MM;
    const meets = (other: Relief) => Math.hypot(...middle(relief).map((value, i) => value - middle(other)[i]!)) < RELIEF_MM / 2 + apart
      || !clearOf(other, [middle(relief)], apart) || !clearOf(relief, [middle(other)], apart);
    if (reliefs.some(meets)) return { fate: 'beside' };
    if (!strapsFit([...reliefs, relief])) return { fate: 'strap' };
    reliefs.push(relief);
    return found;
  });
}

/** Where everything goes, or an Error saying what cannot be done. */
export function cuffLayout(reference: MeasuredReference, settings: CuffSettings): CuffLayout {
  const problem = settingsProblem(settings);
  if (problem) throw Error(problem);
  const shape = armShape(reference.readings);
  if (!shape || shape.readings.length < 2) throw Error('Two complete readings draw the arm a cuff goes round. Add them in the table.');
  const fromMm = settings.fromMm ?? shape.fromMm, toMm = settings.toMm ?? shape.toMm;
  if (fromMm < shape.fromMm - 1e-6 || toMm > shape.toMm + 1e-6) {
    throw Error(`The arm is measured from ${mm(shape.fromMm)} to ${mm(shape.toMm)}, and a cuff cannot reach past the readings.`);
  }
  if (toMm - fromMm < CUFF_MIN_LENGTH_MM) throw Error(`A cuff is at least ${mm(CUFF_MIN_LENGTH_MM)} long. It runs from ${mm(fromMm)} to ${mm(toMm)}.`);

  const notes: string[] = [];
  const { gapMm, wallMm, openingPercent, ventMm, straps: strapCount } = settings;
  const share = openingPercent / 100;
  const band = bandAlong(shape, fromMm, toMm);
  const stations = band.sections.map(section => ({ ...section, edge: openingDirection(section.oval, settings, section.flareMm) }));
  if (band.unused.length) {
    const [are, each] = band.unused.length === 1 ? ['reading', 'it'] : ['readings', 'each of them'];
    notes.push(`No section of its own for the ${are} at ${band.unused.map(mm).join(' and ')}: too near an end of the cuff, or too close to other readings for the blend to follow. The cuff is widened where needed, so it is not drawn inside the arm at ${each} but may stand further off there.`);
  }
  const liftMm = tidy(Math.max(...stations.map(item => item.oval.halfDepth + item.flareMm)) + gapMm + wallMm);
  const length = toMm - fromMm;
  /** How low the opening's edge comes at a distance along the arm, `outMm` out from the skin. */
  const edgeHeight = (atMm: number, outMm: number): number => {
    const { oval, flareMm: flare } = band.at(atMm);
    return ovalPoint(oval, openingDirection(oval, settings, flare), outMm + flare)[1];
  };
  const turned = turnOf(settings) !== 0;
  /** The shell's edge in one of its two ends: the band ends at the opening's direction shifted by the turn, and starts at its mirror. */
  const edgeAt = (atMm: number, outMm: number, side: 'near' | 'far'): { direction: number; point: [number, number] } => {
    const { oval, flareMm: flare } = band.at(atMm);
    const opening = openingDirection(oval, settings, flare);
    const direction = side === 'near' ? opening + turnOf(settings) : Math.PI - opening + turnOf(settings);
    return { direction, point: ovalPoint(oval, direction, outMm + flare) };
  };
  /** One slot beside an edge, inside the shell by a web: level through its side, or up through the underside where the edge is nearly underneath. */
  const slotBeside = (atMm: number, side: 'near' | 'far'): StrapSlot => {
    const { direction, point: [edgeU, edgeV] } = edgeAt(atMm, gapMm, side);
    const middle = ovalPoint(band.at(atMm).oval, 3 * QUARTER + turnOf(settings), gapMm)[0];
    if (edgeV < 0 && Math.abs(Math.sin(direction)) > Math.SQRT1_2) {
      return { kind: 'under', acrossMm: tidy(edgeU + Math.sign(middle - edgeU) * (EDGE_WEB_MM + SLOT_HEIGHT_MM / 2)) };
    }
    const topMm = tidy(Math.min(...[-slot / 2, 0, slot / 2].map(off => edgeAt(atMm + off, gapMm, side).point[1])) - EDGE_WEB_MM);
    return { kind: 'level', side, topMm, bottomMm: tidy(topMm - SLOT_HEIGHT_MM) };
  };

  /** Where a hole cut through the sides at a height, or through underneath at a distance across, meets
   * the skin and the outside of the shell, on both sides of the arm. */
  const pierced = (through: 'sides' | 'underneath', atMm: number, value: number): Vec3[] => {
    const { oval, flareMm: flare } = band.at(atMm);
    const [axis, top] = through === 'sides' ? [1, QUARTER] as const : [0, 0] as const;
    return [flare, flare + gapMm + wallMm].flatMap(outMm => {
      let low = -QUARTER, high: number = top;
      for (let i = 0; i < 32; i++) {
        const middle = (low + high) / 2;
        if (ovalPoint(oval, middle, outMm)[axis] < value) low = middle;
        else high = middle;
      }
      const [u, v] = ovalPoint(oval, low, outMm);
      return [[atMm, u, v], [atMm, -u, v]] as Vec3[];
    });
  };
  const slot = settings.strapWidthMm + SLOT_EASE_MM;
  if (strapsNeedMm(settings) > length) {
    throw Error(strapCount === 1
      ? `A strap ${mm(settings.strapWidthMm)} wide does not fit on a ${mm(length)} cuff. Use a narrower one.`
      : `${strapCount} straps ${mm(settings.strapWidthMm)} wide do not fit on a ${mm(length)} cuff. Use fewer or narrower straps.`);
  }
  const first = fromMm + END_WEB_MM + slot / 2, last = toMm - END_WEB_MM - slot / 2;
  /** Where the straps go, or null where no slot is clear of the reliefs. */
  const strapsClearOf = (reliefs: readonly Relief[]): Strap[] | null => {
    const straps: Strap[] = [];
    for (let i = 0; i < strapCount; i++) {
      const at = (atMm: number): Strap => {
        // Below the lowest the opening's edge comes anywhere along the slot.
        const topMm = tidy(Math.min(...[-slot / 2, 0, slot / 2].map(off => edgeHeight(atMm + off, gapMm))) - EDGE_WEB_MM);
        const around = ovalAround(band.at(atMm).oval);
        return { atMm: tidy(atMm), topMm, bottomMm: tidy(topMm - SLOT_HEIGHT_MM), lengthMm: Math.ceil((around / 2 + 120) / 10) * 10, ...turned ? { slots: [slotBeside(atMm, 'near'), slotBeside(atMm, 'far')] } : {} };
      };
      const usual = strapCount === 1 ? (fromMm + toMm) / 2 : first + (last - first) * i / (strapCount - 1);
      const clear = (strap: Strap) => straps.every(other => Math.abs(other.atMm - strap.atMm) >= slot + END_WEB_MM - 1e-6)
        && reliefs.every(relief => {
          const nearest = Math.min(strap.atMm + slot / 2, Math.max(strap.atMm - slot / 2, relief.atMm));
          return clearOf(relief, [...(strap.slots ?? [strap]).flatMap(slotAt => 'bottomMm' in slotAt ? [slotAt.bottomMm, (slotAt.bottomMm + slotAt.topMm) / 2, slotAt.topMm] : []).flatMap(height => pierced('sides', nearest, height)),
            ...(strap.slots ?? []).flatMap(slotAt => slotAt.kind === 'under' ? [-1, 0, 1].flatMap(k => pierced('underneath', nearest, Math.abs(slotAt.acrossMm + k * SLOT_HEIGHT_MM / 2))) : [])], SLOT_RELIEF_WEB_MM);
        });
      // Where a relief opening would take the slot, the strap moves along to the nearest clear place.
      const places = [usual, ...Array.from({ length: Math.ceil(last - first) }, (_, k) => [usual - k - 1, usual + k + 1]).flat().filter(atMm => atMm >= first && atMm <= last)];
      const found = places.map(at).find(clear);
      if (!found) return null;
      straps.push(found);
    }
    return straps;
  };
  const fates = pointFates(reference, band, settings, fromMm, toMm, reliefs => strapsClearOf(reliefs) !== null);
  const reliefs = fates.flatMap(found => found.fate === 'relief' ? [found.relief] : []);
  // Every relief kept left the straps a place, and with none they always have one.
  const straps = strapsClearOf(reliefs)!;

  const side: VentRow[] = [], bottom: VentRow[] = [];
  if (ventMm) {
    const radius = ventMm / 2;
    // A vent through underneath also passes where the opening is, so it must be narrower than it.
    const narrowest = Math.min(...stations.map(item => share * item.oval.halfWidth));
    if (radius + EDGE_WEB_MM > narrowest) throw Error(`Vents ${mm(ventMm)} across would cut the edges of the opening. Make them smaller or the opening wider.`);
    const margin = radius + VENT_END_MM, room = length - 2 * margin;
    if (room < 0) notes.push('The cuff is too short for vents, so it has none.');
    else {
      const count = Math.floor(room / settings.ventSpacingMm + 1e-9) + 1;
      const firstMm = tidy(fromMm + margin + (room - (count - 1) * settings.ventSpacingMm) / 2);
      /** The row's places, less any that would run into a relief opening. */
      const runs = (through: 'sides' | 'underneath', heightMm: number): VentRow[] => {
        const found: VentRow[] = [];
        let open = false;
        for (let i = 0; i < count; i++) {
          const atMm = tidy(firstMm + i * settings.ventSpacingMm);
          const rim = Array.from({ length: 24 }, (_, k) => k * Math.PI / 12)
            .flatMap(turn => pierced(through, atMm + radius * Math.cos(turn), heightMm + radius * Math.sin(turn)));
          const clear = reliefs.every(relief => clearOf(relief, rim, RELIEF_WEB_MM));
          if (clear && open) found.at(-1)!.count++;
          else if (clear) found.push({ firstMm: atMm, count: 1, spacingMm: settings.ventSpacingMm, heightMm: tidy(heightMm) });
          open = clear;
        }
        return found;
      };
      // A palm-side cuff's underside in its own frame is the back of the forearm, where a hand assist's springs sit.
      if (settings.openOn === 'palm') notes.push('No vents along the back of the forearm, which carries the springs of a hand assist.');
      else bottom.push(...runs('underneath', 0));
      // On the side, below the strap slots and the edge of the liner.
      const lowestEdge = Math.min(...Array.from({ length: count }, (_, i) => edgeHeight(firstMm + i * settings.ventSpacingMm, 0)));
      const height = Math.min(0, lowestEdge - EDGE_WEB_MM - radius, ...straps.map(strap => strap.bottomMm - EDGE_WEB_MM - radius));
      const shallowest = Math.min(...stations.map(item => item.oval.halfDepth));
      if (height - radius < -shallowest + 2) notes.push(settings.openOn === 'palm' ? 'The sides are too shallow for vents beside the opening and strap slots, so it has none.' : 'The sides are too shallow for vents under the opening and strap slots, so only the underside is vented.');
      else side.push(...runs('sides', height));
    }
  }
  if (wallMm < 2) notes.push(`A wall under ${mm(2)} may crack when dropped or flex too much. Its strength under the arm's lift is checked in the shell numbers; being dropped is not.`);
  return { fromMm, toMm, stations, liftMm, openOn: settings.openOn, straps, side, bottom, reliefs, fates, strayMm: band.strayMm, notes };
}

/** The usual two straps, or one where two would not fit or would cost a relief that one keeps. */
function strapsToStart(reference: MeasuredReference, settings: CuffSettings): number {
  const lost = (straps: number) => {
    try { return cuffLayout(reference, { ...settings, straps }).fates.filter(found => found.fate === 'strap').length; }
    catch { return Infinity; }
  };
  return lost(1) < lost(CUFF_DEFAULTS.straps) ? 1 : CUFF_DEFAULTS.straps;
}
/** The numbers a new cuff starts from on this arm. */
export const startingSettings = (reference: MeasuredReference): CuffSettings => ({ ...CUFF_DEFAULTS, straps: strapsToStart(reference, CUFF_DEFAULTS) });

export const NO_THUMB_RELIEF = 'No relief at the base of the thumb: it lies past the wrist crease, where nothing is measured.';

/** What the table's marked points mean for this cuff, for the screen only: it names them, so it is
 * never saved with a design. */
export function reliefNotes(reference: MeasuredReference, layout: CuffLayout): string[] {
  const notes = reference.points.map((point, i) => {
    const name = point.name.trim() || pointKindNames[point.kind];
    const where = point.distanceMm === null ? name : `${name} at ${mm(point.distanceMm)}`;
    const found = layout.fates[i]!;
    const pad = 'Pad around that spot or have a clinician check it.';
    if (found.fate === 'relief') return `Relief opening cut over ${where}.${leftSquare(found.relief) ? ' Not all its edges could be rounded: smooth them by hand before wear.' : ''}`;
    if (found.fate === 'wrist' || found.fate === 'elbow' || found.fate === 'opening') {
      const reached = found.fate === 'opening' ? `the edge of the opening along ${openingWhere(layout)}` : `the ${found.fate} end of the cuff`;
      return `${where} gets no relief opening: one there would reach ${reached}, so the cuff is left whole. ${pad}`;
    }
    if (found.fate === 'open') return `${where} is in the opening, so nothing covers it.`;
    if (found.fate === 'outside') return `${where} is outside the cuff, so no relief is cut for it. Check the end nearest it.`;
    if (found.fate === 'tight') return `${where} gets no relief opening: the arm curves too tightly there for one ${mm(RELIEF_MM)} across. ${pad}`;
    if (found.fate === 'strap') return `${where} gets no relief opening: it would leave no room for the strap slots. Use fewer or narrower straps to cut it. ${pad}`;
    if (found.fate === 'beside') return `${where} is in or right beside the relief opening over another marked point, so it gets none of its own. Have a clinician check it.`;
    if (found.fate === 'other') return `${where} is under the cuff and gets no relief opening. Have a clinician check it.`;
    return `${where} cannot be placed: say how far from the wrist crease it is, and which arm it is. No relief is cut for it.`;
  });
  const bony = reference.points.some(point => point.kind === 'bony' && point.distanceMm !== null
    && point.distanceMm >= layout.fromMm - 1e-6 && point.distanceMm <= layout.toMm + 1e-6);
  return [...notes, ...bony ? [] : ['No relief over the wrist bones: no bony point is marked under the cuff. Mark them in the table if the cuff reaches them.'], NO_THUMB_RELIEF];
}

/** How far the band stands out beyond its usual place at a distance along the arm. */
function flareAt(atMm: number, fromMm: number, toMm: number): number {
  const near = Math.min(atMm - fromMm, toMm - atMm);
  return near >= FLARE_LENGTH_MM ? 0 : FLARE_MM * (1 - Math.max(0, near) / FLARE_LENGTH_MM) ** 2;
}

/** Where the sections are: the ends and where their flare starts, the marks between, and enough more
 * that no two are far apart, up to MOST_SECTIONS. */
function sectionsAlong(marks: readonly number[], fromMm: number, toMm: number): number[] {
  for (let step = STATION_MM; ; step *= 1.1) {
    const along = marks.slice(1).flatMap((next, i) => {
      const start = marks[i]!, count = Math.ceil((next - start) / step);
      return Array.from({ length: count }, (_, k) => start + (next - start) * k / count);
    });
    if (along.length + 3 <= MOST_SECTIONS) return [fromMm, ...along, marks.at(-1)!, toMm].map(tidy);
  }
}

interface Section { atMm: number; flareMm: number; oval: Oval }
/** The band along the cuff, as the kernel blends it through its sections. */
interface Band {
  sections: Section[];
  at: (atMm: number) => Omit<Section, 'atMm'>;
  /** The furthest it stands off the arm beyond its flare. */
  strayMm: number;
  /** The readings inside the cuff with no section of their own. */
  unused: number[];
}

/** The sections of the cuff, and the band between them. The band is checked against the arm all along
 * the cuff. Where sections crowded together make it swing away further on, the reading with the least
 * room between its neighbours gives up its section, until the band keeps close to the arm. Where it
 * never does, the closest is taken. */
export function bandAlong(shape: ArmShape, fromMm: number, toMm: number): Band {
  const round = (atMm: number) => ovalRound(shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, atMm)))!);
  const places = [...Array.from({ length: Math.ceil(toMm - fromMm - 1e-6) }, (_, i) => fromMm + i), toMm];
  const ovals = places.map(round);
  const arm: Arm = { round, sizes: [smoothThrough(places, ovals.map(oval => oval.halfWidth)), smoothThrough(places, ovals.map(oval => oval.halfDepth))] };
  const inner = fromMm + FLARE_LENGTH_MM, outer = toMm - FLARE_LENGTH_MM;
  const marks = [inner, ...shape.readings.map(reading => reading.distanceMm).filter(at => at > inner + NEAR_END_MM && at < outer - NEAR_END_MM), outer];
  let best: ReturnType<typeof bandThrough> | undefined;
  for (;;) {
    if (marks.length <= MOST_SECTIONS - 2) {
      const band = bandThrough(sectionsAlong(marks, fromMm, toMm), arm, fromMm, toMm);
      if (!best || band.strayMm < best.strayMm) best = band;
      if (band.strayMm <= CLOSE_MM) break;
    }
    if (marks.length === 2) break;
    const room = marks.slice(2).map((next, i) => next - marks[i]!);
    marks.splice(room.indexOf(Math.min(...room)) + 1, 1);
  }
  if (!best || best.strayMm > MOST_STRAY_MM) {
    throw Error('The readings change too sharply along the arm for a cuff to follow them. Check the table, or start and end the cuff where the arm is more even.');
  }
  const { sections, at, strayMm } = best;
  const unused = shape.readings.map(reading => reading.distanceMm)
    .filter(distanceMm => distanceMm > fromMm && distanceMm < toMm && !sections.some(section => Math.abs(section.atMm - distanceMm) < 1e-3));
  return { sections, at, strayMm, unused };
}

/** The cuff's oval round the arm at a distance, and its half width and half depth. */
interface Arm { round: (atMm: number) => Oval; sizes: [(atMm: number) => number, (atMm: number) => number] }

/** The band through sections at these places, each widened until the band is nowhere inside the arm,
 * and the furthest it then stands off the arm beyond its flare. */
function bandThrough(along: readonly number[], arm: Arm, fromMm: number, toMm: number): Omit<Band, 'unused'> {
  const flares = along.map(atMm => tidy(flareAt(atMm, fromMm, toMm)));
  const ovals = along.map(arm.round), widths = ovals.map(oval => oval.halfWidth), depths = ovals.map(oval => oval.halfDepth);
  const blend = (values: readonly number[], share: readonly number[]) => values.reduce((sum, value, i) => sum + value * share[i]!, 0);
  /** How far along the kernel's one curve each section is: by the way its points go between them. */
  const ways = (): number[] => {
    const way = [0];
    for (let i = 1; i < along.length; i++) {
      const [x, u, v, flare] = [along, widths, depths, flares].map(values => values[i]! - values[i - 1]!) as [number, number, number, number];
      way.push(way[i - 1]! + Math.sqrt(x ** 2 + ((u + flare) ** 2 + (v + flare) ** 2) / 2));
    }
    return way;
  };
  /** How much of each section is in the band at a place on that curve. */
  const sharesAt = (way: readonly number[], place: number) =>
    way.map((own, i) => way.reduce((share, other, j) => j === i ? share : share * (place - other) / (own - other), 1));
  /** The band all along the curve: where each place is, and how far out it is past the arm. */
  const walk = () => {
    const way = ways();
    return way.slice(1).flatMap((next, i) => Array.from({ length: CHECKS }, (_, k) => {
      const share = sharesAt(way, way[i]! + (next - way[i]!) * (k + 1) / CHECKS), atMm = blend(along, share), flare = blend(flares, share);
      return { share, next: i + 1, atMm, off: [widths, depths].map((sizes, axis) => blend(sizes, share) + flare - arm.sizes[axis]!(atMm)) as [number, number] };
    }));
  };

  const widen = (i: number, [across, up]: readonly [number, number]) => { widths[i]! += across; depths[i]! += up; };
  const inside = (off: number) => Math.max(0, BLEND_ERROR_MM - off);
  for (let pass = 0; pass < PASSES; pass++) {
    // Each section by the most that any place beside it asks of it.
    const asked = along.map((): [number, number] => [0, 0]);
    for (const { share, next, off } of walk()) {
      const [before, after] = [share[next - 1]!, share[next]!], all = before ** 2 + after ** 2;
      off.forEach((value, axis) => [[next - 1, before], [next, after]].forEach(([i, own]) => {
        asked[i!]![axis] = Math.max(asked[i!]![axis]!, inside(value) * own! / all);
      }));
    }
    asked.forEach((most, i) => widen(i, most));
  }
  // Widening one section can narrow the band elsewhere. Widening all alike cannot.
  const most = [0, 1].map(axis => Math.max(...walk().map(({ off }) => inside(off[axis]!)))) as [number, number];
  along.forEach((_, i) => widen(i, most));

  const way = ways(), all = walk();
  // A curve that doubles back along the arm has no one size at a distance.
  const forward = all.every(({ atMm }, i) => atMm > (i ? all[i - 1]!.atMm : fromMm));
  return {
    strayMm: forward ? Math.max(...all.flatMap(({ atMm, off }) => off.map(value => value - flareAt(atMm, fromMm, toMm)))) : Infinity,
    sections: along.map((atMm, i) => ({ atMm, flareMm: flares[i]!, oval: bandOval(widths[i]!, depths[i]!) })),
    at: atMm => {
      const held = Math.min(along.at(-1)!, Math.max(along[0]!, atMm)), next = Math.max(1, along.findIndex(own => own >= held));
      let low = way[next - 1]!, high = way[next]!;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (blend(along, sharesAt(way, middle)) < held) low = middle;
        else high = middle;
      }
      const share = sharesAt(way, high);
      return { flareMm: blend(flares, share), oval: bandOval(blend(widths, share), blend(depths, share)) };
    },
  };
}

/* The parts */

const roleNames: Readonly<Record<CuffRole, string>> = { shell: 'Forearm cuff shell', liner: 'Cuff liner' };

/** What a cuff part is made of, on `part`'s own planes. */
function cuffShape(part: PartDocument, role: CuffRole, settings: CuffSettings, layout: CuffLayout) {
  const plane = (direction: 'XY' | 'XZ' | 'YZ') => part.datumPlanes.find(item => item.plane === direction)!.id;
  const id = (name: string) => `cuff-${role}/${name}`;
  const { gapMm, wallMm, ventMm, strapWidthMm, liner } = settings;
  const features: PartFeature[] = [];
  const sketches = layout.stations.map((station, i) => {
    const planeId = id(`plane${i + 1}`);
    features.push({ id: planeId, kind: 'plane', name: `Section ${i + 1} plane`, definition: { kind: 'offset', from: { kind: 'plane', planeId: plane('YZ') }, offsetMm: station.atMm }, metadata: {} });
    const [inner, outer] = bands(settings, station.flareMm)[role === 'liner' ? 0 : 1]!;
    const sketch = bandSketch(id(`section${i + 1}`), `Section ${i + 1}`, planeId, station.oval, layout.liftMm, inner, outer, station.edge, (settings.shellTurnDeg ?? 0) * Math.PI / 180);
    features.push(sketch);
    return sketch.id;
  });
  const loft = id('loft');
  features.push({ id: loft, kind: 'loft', name: role === 'shell' ? 'Shell' : 'Liner', sketchIds: sketches, metadata: {} });
  const row = (key: string, name: string, planeId: string, vents: VentRow, center: (first: number) => [number, number]) => {
    const sketch = circleSketch(id(`${key}-sketch`), `${name} outline`, planeId, center(vents.firstMm), ventMm);
    const cut = id(key);
    features.push(sketch, { id: cut, kind: 'cut', name, sketchId: sketch.id, depthMm: null, metadata: {} });
    if (vents.count > 1) {
      features.push({ id: id(`${key}-row`), kind: 'pattern', name: `${name} row`, sources: [cut], layout: { kind: 'linear', along: 'x', spacingMm: vents.spacingMm, count: vents.count }, metadata: {} });
    }
  };
  // Through both walls from the arm's middle plane, and straight up through the underside.
  const numbered = (i: number) => i ? ` ${i + 1}` : '';
  layout.side.forEach((vents, i) => row(`side-vent${i ? i + 1 : ''}`, `Side vents${numbered(i)}`, plane('XZ'), vents,
    first => [first, tidy(layout.liftMm + vents.heightMm)]));
  layout.bottom.forEach((vents, i) => row(`bottom-vent${i ? i + 1 : ''}`, `Underside vents${numbered(i)}`, plane('XY'), vents, first => [first, 0]));
  if (role === 'shell') {
    layout.straps.forEach((strap, i) => {
      const left = tidy(strap.atMm - (strapWidthMm + SLOT_EASE_MM) / 2);
      (strap.slots ?? [undefined]).forEach((slotAt, k) => {
        const key = slotAt ? `-${k + 1}` : '';
        // A level slot of a turned shell goes through one wall only, cut from the arm's middle plane towards its own side.
        const sketch = slotAt?.kind === 'under'
          ? rectangleSketch(id(`strap${i + 1}${key}-sketch`), `Strap ${i + 1} outline`, plane('XY'), [left, slotAt.acrossMm - SLOT_HEIGHT_MM / 2], strapWidthMm + SLOT_EASE_MM, SLOT_HEIGHT_MM)
          : rectangleSketch(id(`strap${i + 1}${key}-sketch`), `Strap ${i + 1} outline`, plane('XZ'), [left, tidy(layout.liftMm + (slotAt?.bottomMm ?? strap.bottomMm))], strapWidthMm + SLOT_EASE_MM, SLOT_HEIGHT_MM);
        const oneWall = slotAt?.kind === 'level' ? { depthMm: 2 * layout.liftMm, reversed: slotAt.side === 'near' } : { depthMm: null };
        features.push(sketch, { id: id(`strap${i + 1}${key}`), kind: 'cut', name: `Strap ${i + 1} slot${key ? ` ${k + 1}` : 's'}`, sketchId: sketch.id, ...oneWall, metadata: {} });
      });
    });
  }
  // Every edge round both end faces, named by the faces that meet at it. Rounded after the vents and
  // slots, which cut far faster from the plain blend.
  const walls = sketchEntityIds(features.find(item => item.id === sketches[0]) as SketchFeature);
  const edges: EdgeReference[] = (['start', 'end'] as const).flatMap(cap => walls.map((wall): EdgeReference =>
    ({ faces: [{ featureId: loft, face: cap }, { featureId: loft, face: `side:${wall}` }], index: 0 })));
  const roundMm = (most: number) => tidy(Math.min(most, ROUND_SHARE * (role === 'shell' ? wallMm : gapMm)));
  features.push({ id: id('ends'), kind: 'fillet', name: 'Rounded ends', edges, radiusMm: roundMm(END_ROUND_MOST_MM), metadata: {} });
  // Last, so a vent or slot already there never leaves a relief with nothing to remove.
  const rounded: EdgeReference[] = [];
  layout.reliefs.forEach((relief, i) => {
    const { atMm, direction, acrossMm, heightMm } = relief;
    const name = `Relief ${i + 1}`, key = `relief${i + 1}`;
    const [c, s] = [Math.cos(direction), Math.sin(direction)], half = RELIEF_MM / 2;
    // Square to the skin, starting inside the arm. The plane goes through the same line at both ends.
    const at = (along: number): [number, number] => [tidy(acrossMm - half * c - along * s), tidy(layout.liftMm + heightMm - half * s + along * c)];
    const line = [at(-half), at(half)] as const;
    const guides = [['near', plane('YZ')], ['far', id(`plane${layout.stations.length}`)]].map(([end, planeId]) =>
      lineSketch(id(`${key}-${end}`), `${name} ${end} guide`, planeId!, line));
    const [near, far] = guides as [SketchFeature, SketchFeature];
    const through = (sketch: SketchFeature, point: number) => ({ kind: 'sketch-point' as const, sketchId: sketch.id, pointId: sketch.points[point]!.id });
    const planeId = id(`${key}-plane`);
    const frame = pointsFrame([0, ...line[0]], [0, ...line[1]], [layout.toMm, ...line[0]]);
    const center = frameUv(frame, [atMm, acrossMm, layout.liftMm + heightMm]).map(tidy) as [number, number];
    const sketch = circleSketch(id(`${key}-sketch`), `${name} outline`, planeId, center, RELIEF_MM);
    const hole = { featureId: id(key), face: `side:${sketch.entities[0]!.id}` };
    rounded.push(...relief.walls[role].map((wall): EdgeReference =>
      ({ faces: [{ featureId: loft, face: `side:${id('section1')}/${wall}` }, hole], index: 0 })));
    features.push(near, far,
      { id: planeId, kind: 'plane', name: `${name} plane`, definition: { kind: 'points', points: [through(near, 0), through(near, 1), through(far, 0)] }, metadata: {} },
      sketch,
      {
        id: id(key), kind: 'cut', name, sketchId: sketch.id, metadata: {},
        depthMm: tidy(RELIEF_MM + FLARE_MM + gapMm + wallMm), ...frame.n[1] * c + frame.n[2] * s < 0 && { reversed: true },
      });
  });
  if (rounded.length) {
    features.push({ id: id('relief-edges'), kind: 'fillet', name: 'Rounded relief edges', edges: rounded, radiusMm: roundMm(RELIEF_ROUND_MOST_MM), metadata: {} });
  }
  const material = role === 'shell' ? CUFF_SHELL_MATERIALS.find(item => item.materialId === settings.shellMaterialId) ?? CUFF_MATERIALS.shell : CUFF_MATERIALS[liner === 'foam' ? 'foam' : 'tpu'];
  // The shell lies down with its opening up, so its layers do not pull apart along the arm. The soft
  // liner carries nothing and stands on its end, with no support to cut away. Foam is cut by hand.
  const manufacturing: PrintSetup | undefined = role === 'liner' && liner === 'foam' ? undefined
    : { process: 'fdm', buildDirection: role === 'shell' ? [0, 0, 1] : [1, 0, 0], layerHeightMm: 0.2, infillPercent: 100 };
  return { features, loft, material: { ...material }, manufacturing, color: role === 'shell' ? '#356caa' : '#c08a5a' };
}

const sketchEntityIds = (sketch: SketchFeature): string[] => sketch.entities.map(entity => entity.id);

/** What the measurement made of a cuff part, kept on the part. */
export interface CuffRecord {
  measurementId: string; role: CuffRole; settings: CuffSettings;
  /** How high above its own floor the arm's middle line is. */
  liftMm: number;
  drawn: string; made: string;
}
const CUFF = 'forearmCuff';
export function cuffRecord(part: PartDocument): CuffRecord | null {
  const record = part.metadata[CUFF] as Partial<CuffRecord> | undefined;
  return record && typeof record.measurementId === 'string' && (record.role === 'shell' || record.role === 'liner') && typeof record.liftMm === 'number'
    && typeof record.drawn === 'string' && typeof record.made === 'string' && typeof record.settings === 'object' ? record as CuffRecord : null;
}
/** The shape and what it is made of: what the table and the numbers decide. */
const cuffDrawn = (part: PartDocument): string => digest(canonicalJson([drawnAs(part), part.material, part.manufacturing ?? null]));
export const isCuffEdited = (part: PartDocument): boolean => madeAs(part) !== cuffRecord(part)?.made;
/** The cuff's record for a part made from its shell with more added, as the hand assist's forearm piece is: the part
 * stays the cuff's shell, drawn as the shell it was made from, so the cuff still tells when its own numbers change it,
 * and nothing in it counts as edited by hand. */
export const shellRecordFor = (part: PartDocument, shell: PartDocument): Record<string, CuffRecord> => ({ [CUFF]: { ...cuffRecord(shell)!, made: madeAs(part) } });

/** Fill a blank part with one piece of the cuff. */
export function cuffPart(blank: PartDocument, measurementId: string, role: CuffRole, settings: CuffSettings, layout: CuffLayout): PartDocument {
  const { features, loft, material, manufacturing, color } = cuffShape(blank, role, settings, layout);
  const part: PartDocument = {
    ...blank, name: roleNames[role], features, body: { id: `cuff-${role}/body`, featureId: loft, color }, material,
    ...manufacturing && { manufacturing }, metadata: {},
  };
  part.metadata = { [CUFF]: { measurementId, role, settings, liftMm: layout.liftMm, drawn: cuffDrawn(part), made: madeAs(part) } satisfies CuffRecord };
  return part;
}

/** Where a cuff part goes: round the measured arm, its middle line on the arm's. A palm-side cuff is turned over about
 * that line, so its opening, on top in its own file, is under the arm. */
export const cuffPlacement = (layout: Pick<CuffLayout, 'liftMm' | 'openOn'>): Pick<AssemblyInstance, 'positionMm' | 'rotationRad'> => layout.openOn === 'palm'
  ? { positionMm: [0, 0, tidy(AXIS_HEIGHT_MM + layout.liftMm)], rotationRad: [Math.PI, 0, 0] }
  : { positionMm: [0, 0, tidy(AXIS_HEIGHT_MM - layout.liftMm)], rotationRad: [0, 0, 0] };

/* The proposal */

const linerTitle = (settings: CuffSettings) => `Cuff liner, ${mm(settings.gapMm)} ${settings.liner === 'foam' ? 'foam' : 'soft TPU'}`;
export const PRESSURE_NOT_CHECKED = 'Skin pressure: not checked. Nothing here works out how hard the cuff or its straps press, and no pressure is known to be safe.';

/** Why the cuff shell is drawn as it is, as its proposal says. */
export function shellRationale(settings: CuffSettings, layout: CuffLayout): string[] {
  const holes = (rows: VentRow[]) => rows.reduce((sum, row) => sum + row.count, 0);
  const vents = holes(layout.bottom) + 2 * holes(layout.side);
  const reliefs = layout.reliefs.length;
  const square = layout.reliefs.filter(leftSquare).length;
  /** A line for the marked places with no relief for one reason. It names none: the design is saved. */
  const without = (fates: PointFate['fate'][], why: string) => {
    const count = layout.fates.filter(found => fates.includes(found.fate)).length;
    return count ? [`${count} ${count === 1 ? 'place' : 'places'} marked to keep clear ${count === 1 ? 'gets' : 'get'} no relief opening: ${why}. Pad around ${count === 1 ? 'it' : 'them'} or have a clinician check.`] : [];
  };
  return [
    `Covers ${mm(layout.fromMm)} to ${mm(layout.toMm)} above the wrist crease, inside the measured readings. Nothing is guessed past them.`,
    `The shell stands about ${mm(settings.gapMm)} off the measured skin${layout.strayMm > CLOSE_MM ? `, and up to ${mm(layout.strayMm)} more where the readings change sharply,` : ''} and is ${mm(settings.wallMm)} thick, printed in ${CUFF_SHELL_MATERIALS.find(item => item.materialId === settings.shellMaterialId)?.name ?? CUFF_MATERIALS.shell.name}. ${settings.shellSpanDeg === undefined ? `It is open along ${openingWhere(settings)} over ${settings.openingPercent}% of the arm’s width, so a stiff hand can get in and out.` : `It is a hard shell over ${settings.shellSpanDeg}° of the turn round the arm${settings.shellTurnDeg ? `, turned ${Math.abs(settings.shellTurnDeg)}° to one side` : ''}, held on by soft straps round the rest.`}`,
    `Both ends flare out by ${mm(FLARE_MM)} over the last ${mm(FLARE_LENGTH_MM)}, and their edges are rounded.`,
    ...layout.straps.length ? [`${layout.straps.length} ${layout.straps.length === 1 ? 'strap' : 'straps'}: cut hook-and-loop strap ${mm(settings.strapWidthMm)} wide, about ${layout.straps.map(strap => mm(strap.lengthMm)).join(' and ')} long. They should release before they dig in.`] : ['No strap slots, so nothing holds it on the arm.'],
    vents ? `${vents} vents of ${mm(settings.ventMm)}, clear of the ends, the opening and the strap slots.` : 'No vents.',
    reliefs ? `${reliefs} relief ${reliefs === 1 ? 'opening' : 'openings'} of ${mm(RELIEF_MM)}, ${square ? 'with edges rounded where they can be' : 'with rounded edges'}, where the table marks places to keep clear.` : 'No relief openings are cut.',
    ...square ? [`${square} relief ${square === 1 ? 'opening has edges' : 'openings have edges'} that could not be rounded. Smooth them by hand before wear.`] : [],
    ...without(['wrist', 'elbow', 'opening'], 'one there would reach an end of the cuff or the opening'),
    ...without(['strap'], 'one there would leave no room for the strap slots'),
    ...without(['tight'], 'the arm curves too tightly there'),
    NO_THUMB_RELIEF,
    ...layout.notes,
    `It prints lying down with the opening up, which is much stronger than standing on end. The curved ${settings.openOn === 'palm' ? 'back' : 'underside'} then needs support, and the printing check says so.`,
    'Numb areas, swelling, sores or stiff joints: take these to a clinician before going further.',
    PRESSURE_NOT_CHECKED,
    'Not a medical device. A clinician must check it before anyone wears it.',
  ];
}

const linerRationale = (settings: CuffSettings): string[] => [
  settings.liner === 'foam'
    ? `Fills the ${mm(settings.gapMm)} gap. Cut it by hand from foam sheet: this is the shape to fill, not a flat pattern.`
    : `Fills the ${mm(settings.gapMm)} gap, printed soft, standing on its end, so it can be taken out and washed.`,
];

/** A blank part whose identities follow the request, so editing a number replaces the same records. */
function blankPart(prefix: string, name: string): PartDocument {
  const part = newPart(name);
  part.id = `${prefix}-part`;
  part.definitionId = `${prefix}-definition`;
  part.datumPlanes = part.datumPlanes.map(plane => ({ ...plane, id: `${prefix}-${plane.plane}` }));
  return part;
}

/** The numbers of a proposal, and where each came from. */
function read(given: GivenValues, reference: MeasuredReference) {
  const shape = armShape(reference.readings);
  const list: ProposalParameter[] = [];
  const take = (name: string, label: string, fallback: number | string, unit: 'mm' | null): number | string => {
    const chosen = given[`cuff.${name}`];
    const value = chosen?.value ?? fallback;
    list.push({ name: `cuff.${name}`, label, value, unit, basis: chosen?.basis ?? 'defaulted' });
    return value;
  };
  const number = (name: string, label: string, fallback: number, unit: 'mm' | null): number => {
    // A count typed in the proposal's form arrives as text.
    const typed = take(name, label, fallback, unit);
    const value = typeof typed === 'string' && !typed.trim() ? Number.NaN : Number(typed);
    if (!Number.isFinite(value)) throw Error(`${label} must be a number.`);
    return value;
  };
  /** An end of the cuff, which follows the readings until the user sets it. */
  const end = (name: string, label: string, fallback: number): number | null => {
    const value = number(name, label, fallback, 'mm');
    return given[`cuff.${name}`] ? value : null;
  };
  const gapMm = number('gap', 'Gap for the liner', CUFF_DEFAULTS.gapMm, 'mm');
  const wallMm = number('wall', 'Shell wall', CUFF_DEFAULTS.wallMm, 'mm');
  const fromMm = end('from', 'Starts, from the wrist crease', shape?.fromMm ?? 0);
  const toMm = end('to', 'Ends, from the wrist crease', shape?.toMm ?? 0);
  const openingPercent = number('opening', 'Opening, % of arm width', CUFF_DEFAULTS.openingPercent, null);
  const openOn = openingOfName(String(take('openOn', 'Open', openingNames[CUFF_DEFAULTS.openOn], null)));
  if (!openOn) throw Error(`Open must be one of ${Object.values(openingNames).join(', ')}.`);
  const ventMm = number('vent', 'Vent size (0 for none)', CUFF_DEFAULTS.ventMm, 'mm');
  const ventSpacingMm = number('ventSpacing', 'Vent spacing', CUFF_DEFAULTS.ventSpacingMm, 'mm');
  const width = Number(given['cuff.strapWidth']?.value ?? CUFF_DEFAULTS.strapWidthMm);
  const fitting = given['cuff.straps'] ? CUFF_DEFAULTS.straps
    : strapsToStart(reference, { ...CUFF_DEFAULTS, gapMm, wallMm, fromMm, toMm, openingPercent, openOn, ventMm, ventSpacingMm, strapWidthMm: width });
  const straps = number('straps', 'Straps', fitting, null);
  const strapWidthMm = number('strapWidth', 'Strap width', CUFF_DEFAULTS.strapWidthMm, 'mm');
  const liner = linerOfName(String(take('liner', 'Liner', linerChoiceNames[CUFF_DEFAULTS.liner], null)));
  if (!liner) throw Error(`Liner must be one of ${Object.values(linerChoiceNames).join(', ')}.`);
  const shell = shellMaterialOfName(String(take('shellMaterial', 'Shell material', CUFF_SHELL_MATERIALS.find(item => item.materialId === CUFF_DEFAULTS.shellMaterialId)!.name, null)));
  if (!shell) throw Error(`Shell material must be one of ${CUFF_SHELL_MATERIALS.map(item => item.name).join(', ')}.`);
  const settings: CuffSettings = { gapMm, wallMm, fromMm, toMm, openingPercent, openOn, ventMm, ventSpacingMm, straps, strapWidthMm, liner, shellMaterialId: shell.materialId };
  return { settings, list };
}

export const forearmCuff: Recipe = {
  id: CUFF_RECIPE,
  version: 1,
  label: 'Forearm cuff',
  summary: 'A padded, vented, strapped cuff round a measured forearm.',
  target: 'assembly',
  documentName: 'Forearm cuff',
  read: () => ({}),
  build(document, groupId, prompt, given) {
    const reference = document.measuredReference;
    if (document.kind !== 'assembly' || !reference) throw Error('A forearm cuff is proposed on an assembly with a measured arm.');
    const { settings, list } = read(given, reference);
    const layout = cuffLayout(reference, settings);
    const piece = (role: CuffRole, title: string, requires: string[], rationale: string[], parameters: ProposalParameter[]): Proposal => {
      const prefix = `${groupId}:${role}`;
      const blank = blankPart(prefix, roleNames[role]);
      blank.versionId = identity();
      const part = cuffPart(blank, reference.id, role, settings, layout);
      // Anchored round the arm, so dragging in the view does not move it off.
      const instance: AssemblyInstance = { id: `${prefix}-instance`, name: part.name, reference: referenceTo(part), ...cuffPlacement(layout), grounded: true, metadata: {} };
      return {
        id: prefix, title, status: 'pending', requires, rationale,
        source: { recipeId: CUFF_RECIPE, recipeVersion: this.version, groupId, prompt, parameters },
        changes: [{ collection: 'parts', before: null, after: part }, { collection: 'instances', before: null, after: instance }],
      };
    };
    const shell = piece('shell', 'Forearm cuff shell', [], shellRationale(settings, layout), list);
    return [shell, piece('liner', linerTitle(settings), [shell.id], linerRationale(settings), [])];
  },
};

const proposalsIn = (assembly: AssemblyDocument): Proposal[] => (assembly.proposals as Proposal[]).filter(item => item.source.recipeId === CUFF_RECIPE);
export const pendingCuff = (document: CadDocument): boolean =>
  document.kind === 'assembly' && proposalsIn(document).some(item => item.status === 'pending');

/** Which piece a proposal of the cuff adds. */
const roleOf = (proposal: Proposal): CuffRole | undefined => proposal.changes.flatMap(change =>
  'collection' in change && change.collection === 'parts' && change.after ? [cuffRecord(change.after)?.role] : [])[0];

/** The numbers of an accepted piece, as if the user had set them, so the other is drawn to fit it. */
function givenBy(settings: CuffSettings): GivenValues {
  const values: Record<string, number | string | null> = {
    gap: settings.gapMm, wall: settings.wallMm, from: settings.fromMm, to: settings.toMm, opening: settings.openingPercent, openOn: openingNames[settings.openOn ?? 'back'],
    vent: settings.ventMm, ventSpacing: settings.ventSpacingMm, straps: settings.straps, strapWidth: settings.strapWidthMm, liner: linerChoiceNames[settings.liner],
    shellMaterial: CUFF_SHELL_MATERIALS.find(item => item.materialId === settings.shellMaterialId)?.name ?? CUFF_MATERIALS.shell.name,
  };
  return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => value === null ? [] : [[`cuff.${name}`, { value, basis: 'edited' as const }]]));
}

/** The assembly with a cuff waiting for review, in place of one still undecided or rejected. What the
 * user had set on that one is kept, and a piece already accepted stays as it is. A side to open on that the request
 * states, as the hand assist's does, is used unless the user set one. */
export function proposeCuff(assembly: AssemblyDocument, stated: Partial<Pick<CuffSettings, 'openOn'>> = {}): AssemblyDocument {
  const placed = placedCuff(assembly, assembly.measuredReference?.id ?? '', []);
  const undecided = proposalsIn(assembly).filter(item => item.status !== 'accepted');
  const given: GivenValues = {};
  for (const { name, value, basis } of undecided.flatMap(item => item.source.parameters)) {
    if (basis !== 'defaulted') given[name] = { value, basis };
  }
  if (stated.openOn) given['cuff.openOn'] ??= { value: openingNames[stated.openOn], basis: 'stated' };
  if (placed.length) Object.assign(given, givenBy(cuffSettingsOf(assembly, placed)));
  const acceptedShell = proposalsIn(assembly).find(item => item.status === 'accepted' && roleOf(item) === 'shell');
  const added = forearmCuff.build(assembly, identity(), null, given)
    .filter(item => !placed.some(piece => piece.role === roleOf(item)))
    .map(item => placed.some(piece => piece.role === 'shell') ? { ...item, requires: acceptedShell ? [acceptedShell.id] : [] } : item);
  const kept = (assembly.proposals as Proposal[]).filter(item => !undecided.includes(item));
  // A cuff started afresh takes nothing from one that was removed.
  const metadata = { ...assembly.metadata };
  if (!placed.length) delete metadata[SETTINGS];
  return { ...assembly, metadata, proposals: [...kept, ...added] as AssemblyDocument['proposals'], revision: assembly.revision + 1, versionId: identity() };
}

/** Whether the table as it is now would change the waiting proposal: its shape, or the reasons it gives. */
export function pendingCuffOutdated(assembly: AssemblyDocument): boolean {
  const waiting = proposalsIn(assembly).filter(item => item.status === 'pending');
  if (!waiting.length) return false;
  const content = (proposal: Proposal) => canonicalJson([proposal.rationale, proposal.changes.flatMap(change =>
    'collection' in change && change.collection === 'parts' && change.after ? [cuffRecord(change.after)?.drawn ?? ''] : [])]);
  try {
    const now = proposalsIn(proposeCuff(assembly)).filter(item => item.status === 'pending').map(content);
    // A part of it accepted or rejected already is left out of the comparison.
    return !waiting.every(item => now.includes(content(item)));
  } catch {
    return true;
  }
}

/* After it is accepted */

export interface PlacedCuff { instance: AssemblyInstance; part: PartDocument; role: CuffRole; edited: boolean }
/** The cuff parts of a measurement that are in an assembly. One is edited when the copy placed is, or
 * its own document among the project's, which the assembly may not have been updated to. */
export function placedCuff(assembly: AssemblyDocument, measurementId: string, documents: readonly CadDocument[]): PlacedCuff[] {
  return assembly.instances.flatMap(instance => {
    const part = resolvePart(assembly, instance.reference), record = cuffRecord(part);
    return record?.measurementId === measurementId
      ? [{ instance, part, role: record.role, edited: isCuffEdited(part) || documents.some(document => document.kind === 'part' && document.id === part.id && isCuffEdited(document)) }] : [];
  });
}

const SETTINGS = 'forearmCuffSettings';
/** The numbers the cuff in an assembly was last made from. */
export function cuffSettingsOf(assembly: AssemblyDocument, placed: readonly PlacedCuff[]): CuffSettings {
  const made = (placed.find(item => item.role === 'shell') ?? placed[0]);
  const record = made && cuffRecord(made.part)!;
  const saved = assembly.metadata[SETTINGS] as { measurementId?: string; settings?: CuffSettings } | undefined;
  const settings = { ...CUFF_DEFAULTS, ...record?.settings, ...record && saved?.measurementId === record.measurementId ? saved.settings : {} };
  // The liner is whatever is there; one rejected or removed comes back as the last chosen.
  const liner = placed.find(item => item.role === 'liner'), shellPart = placed.find(item => item.role === 'shell');
  const shellMaterialId = CUFF_SHELL_MATERIALS.find(item => item.materialId === shellPart?.part.material?.materialId)?.materialId ?? settings.shellMaterialId;
  return liner ? { ...settings, shellMaterialId, liner: liner.part.material?.materialId === CUFF_MATERIALS.foam.materialId ? 'foam' : 'tpu' } : { ...settings, shellMaterialId };
}

/** How the cuff in an assembly stands against the table and the numbers. */
export interface CuffPlan {
  layout: CuffLayout;
  /** Pieces to add: neither placed nor waiting for review. */
  missing: CuffRole[];
  /** Pieces whose shape or material changes. */
  stale: PlacedCuff[];
  /** Of the stale, those edited by hand, which are kept unless the user says. */
  edited: PlacedCuff[];
}
export function cuffPlan(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[], settings: CuffSettings): CuffPlan {
  const layout = cuffLayout(reference, settings);
  const placed = placedCuff(assembly, reference.id, documents);
  const waiting = proposalsIn(assembly).filter(item => item.status === 'pending').map(roleOf);
  const stale = placed.filter(item => cuffRecord(item.part)!.drawn !== cuffDrawn(cuffPart(newPart(), reference.id, item.role, settings, layout)));
  return {
    layout, stale,
    missing: (['shell', 'liner'] as const).filter(role => !waiting.includes(role) && !placed.some(item => item.role === role)),
    edited: stale.filter(item => item.edited),
  };
}

/** Make the cuff match the table and the numbers, in one step. A part edited by hand is left as it is
 * unless `replaceEdited`. A part remade keeps its component, so its mates and any move stay. */
export function updateCuff(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[], settings: CuffSettings, replaceEdited = false): AssemblyDocument {
  const plan = cuffPlan(assembly, reference, documents, settings);
  const replaces = (item: PlacedCuff) => replaceEdited || !item.edited;
  const parts = [...assembly.parts];
  let instances = [...assembly.instances];
  for (const item of plan.stale.filter(replaces)) {
    const part = cuffPart(newPart(), reference.id, item.role, settings, plan.layout);
    const [x, y, z] = item.instance.positionMm, was = cuffRecord(item.part)!;
    parts.push(part);
    // The component keeps any move along and across the arm; its height follows the new lift. A cuff that changes
    // the side it opens on is turned the other way, so it goes back round the arm.
    const turned = (was.settings.openOn ?? 'back') !== plan.layout.openOn;
    const place = turned ? cuffPlacement(plan.layout)
      : { positionMm: [x, y, tidy(plan.layout.openOn === 'palm' ? z - was.liftMm + plan.layout.liftMm : z + was.liftMm - plan.layout.liftMm)] as Vec3 };
    instances = instances.map(instance => instance.id === item.instance.id ? { ...instance, reference: referenceTo(part), ...place } : instance);
  }
  for (const role of plan.missing) {
    const part = cuffPart(newPart(), reference.id, role, settings, plan.layout);
    parts.push(part);
    instances.push({ id: identity(), name: part.name, reference: referenceTo(part), ...cuffPlacement(plan.layout), grounded: true, metadata: {} });
  }
  // Versions nothing places or plans any more are dropped.
  const used = new Set([...instances.map(instance => instance.reference.versionId), ...assembly.nodes.flatMap(node => node.part ? [node.part.versionId] : [])]);
  const replaced = new Set(plan.stale.filter(replaces).map(item => item.part.versionId));
  return {
    ...assembly, instances, parts: parts.filter(part => used.has(part.versionId) || !replaced.has(part.versionId)),
    metadata: { ...assembly.metadata, [SETTINGS]: { measurementId: reference.id, settings } }, revision: assembly.revision + 1, versionId: identity(),
  };
}
