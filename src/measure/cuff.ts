/* The forearm cuff: a shell and its liner, each blended (lofted) through sections of the measured
 * arm, flared and rounded at both ends, with vents, strap slots and relief openings over marked bony
 * points cut through. Everything it makes is ordinary geometry, so the
 * user edits it like any other. It arrives as a proposal; once accepted, the cuff is remade from the
 * table only when asked, and a part edited by hand is replaced only if the user says so.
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
import { arcFacing, armShape, AXIS_HEIGHT_MM, directionAround, ovalAround, ovalPoint, type Arc, type ArmShape, type Oval } from './armShape';
import { drawnAs, madeAs } from './handEdits';
import { pointKindNames } from './reference';

export const CUFF_RECIPE = 'forearm-cuff';
export type CuffRole = 'shell' | 'liner';
/** A cuff is always padded: nothing hard is drawn to lie against the skin. */
export type LinerKind = 'tpu' | 'foam';

/** The numbers a cuff is made from, in millimetres. A null end follows the first or last reading. */
export interface CuffSettings {
  /** Between the measured skin and the shell: the room the liner fills. */
  gapMm: number;
  wallMm: number;
  fromMm: number | null;
  toMm: number | null;
  /** The width of the opening along the top, as a share of the arm's width, in percent. */
  openingPercent: number;
  /** Zero for none. */
  ventMm: number;
  ventSpacingMm: number;
  straps: number;
  strapWidthMm: number;
  liner: LinerKind;
}

export const CUFF_DEFAULTS: CuffSettings = {
  gapMm: 3, wallMm: 2.4, fromMm: null, toMm: null, openingPercent: 70, ventMm: 12, ventSpacingMm: 32, straps: 2, strapWidthMm: 25, liner: 'tpu',
};
export const linerChoiceNames: Readonly<Record<LinerKind, string>> = { tpu: 'Soft TPU', foam: 'Foam' };
const linerOfName = (name: string): LinerKind | undefined => (Object.keys(linerChoiceNames) as LinerKind[]).find(kind => linerChoiceNames[kind] === name);

export const CUFF_MATERIALS = {
  shell: { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' },
  tpu: { materialId: 'mat-tpu-generic', name: 'Generic TPU flexible filament' },
  foam: { materialId: 'mat-eva-foam-generic', name: 'Generic EVA foam sheet' },
} as const;

/** The least length that leaves room for a strap and a row of vents. */
export const CUFF_MIN_LENGTH_MM = 60;
/** Sections are no further apart than this, so the blend stays with the arm between readings. */
const STATION_MM = 50;
/** Interpolated sections this near an end would make the blend crease. */
const NEAR_END_MM = 5;
/** Wall left between a vent or slot and the ends of the cuff, the opening or each other. */
const END_WEB_MM = 8;
const SLOT_HEIGHT_MM = 4;
const EDGE_WEB_MM = 5;
/** The material left between a relief opening and a vent or another relief, so two never meet in a sharp point. */
const RELIEF_WEB_MM = 3;
const SLOT_RELIEF_WEB_MM = 2;
/** How much further out the band stands at its very ends, and how far along that fades away. */
export const FLARE_MM = 2;
export const FLARE_LENGTH_MM = 12;
/** The end edges are rounded by this share of the band's thickness. The kernel cannot round them by 0.4 of
 * it at the widest openings, and can by this. */
const ROUND_SHARE = 0.25;
/** Across a relief opening over a marked bony point. */
export const RELIEF_MM = 22;
/** The most a relief may open round the skin. Where the arm curves too tightly to keep to it, none is cut. */
export const RELIEF_AROUND_MM = 27.5;
/** The least a relief takes out of the band's edge. Any less, and the place is already in the opening. */
const RELIEF_BITE_MM = 2;
/** The corners where a relief opens out through an edge of the cuff are rounded by this. */
export const MOUTH_MM = 4;
/** How far into the arm a relief's cut may start and still stay clear of the band's other side. */
const DEEPEST_START_MM = 16;

const mm = (value: number) => `${Number(value.toFixed(1))} mm`;
const tidy = (value: number) => Number(value.toFixed(3));

/** The first thing wrong with the numbers themselves, in words, or nothing. */
export function settingsProblem(settings: CuffSettings): string | undefined {
  const { gapMm, wallMm, openingPercent, ventMm, ventSpacingMm, straps, strapWidthMm } = settings;
  const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  if (!within(gapMm, 1, 15)) return `The gap for the liner is ${mm(1)} to ${mm(15)}. A cuff is always padded.`;
  if (!within(wallMm, 1.2, 8)) return `The shell wall is ${mm(1.2)} to ${mm(8)}.`;
  if (!within(openingPercent, 40, 90)) return 'The opening is 40 to 90 percent of the arm’s width. Nothing closes all the way round the arm.';
  if (ventMm !== 0 && !within(ventMm, 4, 20)) return `A vent is ${mm(4)} to ${mm(20)} across, or 0 for none.`;
  if (ventMm !== 0 && !within(ventSpacingMm, ventMm + END_WEB_MM, 200)) return `Vents are spaced ${mm(ventMm + END_WEB_MM)} to ${mm(200)} apart.`;
  if (!Number.isInteger(straps) || !within(straps, 0, 4)) return 'A cuff has 0 to 4 straps.';
  if (straps > 0 && !within(strapWidthMm, 10, 50)) return `A strap is ${mm(10)} to ${mm(50)} wide.`;
  return undefined;
}

const QUARTER = Math.PI / 2;
/** The least turn of an edge's own corner of the band, radians. */
const LEAST_TURN = Math.PI / 45;

/** The cuff's own oval for a section: the same width and depth as the arm's, with the four arcs
 * meeting at 45 degrees in every section. The arm's ovals move their joins between a flat section
 * and a deep one, and a blend through joins that move bulges and dips by several millimetres. */
export function cuffOval({ halfWidth: a, halfDepth: b }: Oval): Oval {
  const shift = (a - b) / (2 - Math.SQRT2);
  const arc = (centerU: number, centerV: number, radius: number, quarter: number): Arc =>
    ({ centerU, centerV, radius, from: (quarter - 0.5) * QUARTER, to: (quarter + 0.5) * QUARTER });
  return {
    halfWidth: a, halfDepth: b,
    arcs: [arc(shift, 0, a - shift, 0), arc(0, -shift, b + shift, 1), arc(-shift, 0, a - shift, 2), arc(0, shift, b + shift, 3)],
  };
}

/** The two bands of a section, liner then shell, as distances out from the skin's oval. */
const bands = (settings: Pick<CuffSettings, 'gapMm' | 'wallMm'>, flareMm: number): [number, number][] =>
  [[flareMm, flareMm + settings.gapMm], [flareMm + settings.gapMm, flareMm + settings.gapMm + settings.wallMm]];
/** How near the middle the rounded edge of the liner or the shell comes, whichever is nearer. */
const openingReach = (oval: Oval, edge: number, settings: CuffSettings, flareMm: number): number =>
  Math.min(...bands(settings, flareMm).map(([inner, outer]) => ovalPoint(oval, edge, (inner + outer) / 2)[0] - (outer - inner) / 2));

/** The direction, measured up from the side, where the opening begins: where the nearest part of the
 * padded band, its rounded edge included, leaves the asked share of the arm's width open. */
function openingDirection(oval: Oval, settings: CuffSettings, flareMm: number): number {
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
function bandStops(edge: number): number[] {
  const start = Math.PI - edge, end = 2 * Math.PI + edge;
  const [leftJoin, rightJoin] = [1.5 * QUARTER, 4.5 * QUARTER];
  return [
    start, start < leftJoin - 1e-9 ? leftJoin : Math.max(start, leftJoin) + LEAST_TURN, 2.5 * QUARTER, 3.5 * QUARTER,
    end > rightJoin + 1e-9 ? rightJoin : Math.min(end, rightJoin) - LEAST_TURN, end,
  ];
}

/** A section's cross-section: a band from `inner` to `outer` out from the skin's oval, open on top,
 * its two edges rounded. */
function bandSketch(id: string, name: string, planeId: string, oval: Oval, liftMm: number, inner: number, outer: number, edge: number): SketchFeature {
  const points: SketchPoint[] = [], entities: SketchEntity[] = [];
  const point = (key: string, [u, v]: readonly [number, number]) => { points.push({ id: `${id}/${key}`, uv: [u, v + liftMm] }); return `${id}/${key}`; };
  const stops = bandStops(edge);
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

/** One strap: where its pair of slots is along the arm, the slots' heights from the arm's middle
 * line, and about how long to cut the strap. */
export interface Strap { atMm: number; bottomMm: number; topMm: number; lengthMm: number }
/** A row of equal vents along the arm. */
export interface VentRow { firstMm: number; count: number; spacingMm: number; heightMm: number }

/** An opening over a marked bony point, cut square to the skin. `direction` is the way the place
 * faces; `acrossMm` and `heightMm` are where it is on the skin, from the arm's middle line. */
export interface Relief {
  atMm: number; direction: number; acrossMm: number; heightMm: number;
  /** How far inside the skin the cut starts. */
  startMm: number;
  /** The end of the cuff it opens out through, where the strip left there would be too thin. */
  end: 'wrist' | 'elbow' | null;
  /** Where it opens out through the edge of the opening: how far up from its middle the edge of each
   * piece is, at each of `brimAt` along the arm from it. */
  brim: Record<CuffRole, number[]> | null;
}
const brimAt = [-RELIEF_MM / 2 - MOUTH_MM, -RELIEF_MM / 2, RELIEF_MM / 2, RELIEF_MM / 2 + MOUTH_MM] as const;

/** Where everything goes, worked out from the readings and the numbers. */
export interface CuffLayout {
  fromMm: number; toMm: number;
  stations: { atMm: number; flareMm: number; oval: Oval; edge: number }[];
  /** How high the arm's middle line is in the parts, so they rest on the floor. */
  liftMm: number;
  straps: Strap[];
  /** The vents in each side and in the underside, as evenly spaced runs broken where a relief opening is. */
  side: VentRow[];
  bottom: VentRow[];
  reliefs: Relief[];
  /** What became of each marked point, in the table's order. */
  fates: PointFate[];
  notes: string[];
}

/** What a marked point means for the cuff. */
export type PointFate =
  | { fate: 'relief'; relief: Relief }
  | { fate: 'open' | 'outside' | 'unplaced' | 'tight' | 'beside' | 'edge' | 'strap' | 'other' };
/** Where a relief is cut, whatever shape it takes. */
type Place = Pick<Relief, 'atMm' | 'direction' | 'acrossMm' | 'heightMm'>;

/** The cuff's oval at a distance along the arm, at the nearest reading for one a rounding past it. */
const ovalNear = (shape: ArmShape, atMm: number): Oval => cuffOval(shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, atMm)))!);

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

/** Whether points, each along, across and up from the arm's middle line, are clear of a relief and of
 * everything between it and an edge it opens through. */
function clearOf(relief: Relief, points: readonly Vec3[], webMm: number): boolean {
  return points.every(([x, u, v]) => {
    const { upMm, outMm } = fromRelief(relief, [u, v]), along = x - relief.atMm;
    const opened = relief.end === 'wrist' ? along < 0 : relief.end === 'elbow' && along > 0;
    return outMm < -relief.startMm || Math.hypot(opened ? 0 : along, relief.brim && upMm > 0 ? 0 : upMm) >= RELIEF_MM / 2 + webMm;
  });
}
/** A relief that opens through an edge makes a new edge, to be kept as clear of as the ends are. */
const webBeside = (relief: Relief, webMm: number): number => relief.end || relief.brim ? END_WEB_MM : webMm;

/** The relief over a place, opened out through each edge it would leave less than END_WEB_MM to, or why there is none. */
function reliefOver(place: Place, shape: ArmShape, settings: CuffSettings, fromMm: number, toMm: number): PointFate {
  const radius = RELIEF_MM / 2, left = Math.cos(place.direction) < 0;
  const section = (atMm: number) => {
    const oval = ovalNear(shape, atMm), flareMm = flareAt(atMm, fromMm, toMm), edge = openingDirection(oval, settings, flareMm);
    const facing = left ? Math.PI - edge : edge, turn = Math.atan2(Math.sin(facing - place.direction), Math.cos(facing - place.direction));
    return { oval, edge: place.direction + turn, covered: left ? turn < 0 : turn > 0, pieces: bands(settings, flareMm) };
  };
  /** The rounded edge of a piece, from the relief's middle: how far up its tip is, and how far out its inmost part. */
  const rim = ({ oval, edge }: ReturnType<typeof section>, [inner, outer]: [number, number]) => {
    const { upMm, outMm } = fromRelief(place, ovalPoint(oval, edge, (inner + outer) / 2)), round = (outer - inner) / 2;
    return { upMm: upMm + round, outMm: outMm - round, middleMm: upMm };
  };
  const here = section(place.atMm);
  if (here.pieces.some(piece => rim(here, piece).middleMm < RELIEF_BITE_MM - radius)) return { fate: 'open' };
  const around = [-radius, radius].map(upMm => facingAt(here.oval, place, upMm, 0));
  if (around.includes(null) || wayRound(here.oval, around[0]!, around[1]!, 0) > RELIEF_AROUND_MM) return { fate: 'tight' };

  const end = place.atMm - fromMm < radius + END_WEB_MM ? 'wrist' : toMm - place.atMm < radius + END_WEB_MM ? 'elbow' : null;
  const last = end && section(end === 'wrist' ? fromMm : toMm);
  const thin = [here, ...last ? [last] : []].some(at => at.pieces.some(([inner, outer]) => {
    const top = facingAt(at.oval, place, radius, inner);
    if (top === null || !at.covered || (left ? top <= at.edge : top >= at.edge)) return true;
    return wayRound(at.oval, top, at.edge, inner) + (outer - inner) / 2 < END_WEB_MM;
  }));
  const rims = thin ? brimAt.map(off => { const at = section(place.atMm + off); return at.pieces.map(piece => rim(at, piece)); }) : [];
  const corners = last ? [-1, ...thin ? [] : [1]].map(side => facingAt(last.oval, place, side * (radius + MOUTH_MM), 0)) : [];
  if (corners.includes(null)) return { fate: 'edge' };
  // Far enough in to take in the curve of the band, and of every edge it opens through.
  const startMm = tidy(Math.max(radius, ...rims.flat().map(item => 1 - item.outMm), ...corners.map(facing => 1 - fromRelief(place, ovalPoint(last!.oval, facing!)).outMm)));
  if (startMm > DEEPEST_START_MM) return { fate: 'edge' };
  const brim = thin ? { liner: rims.map(([liner]) => tidy(liner!.upMm)), shell: rims.map(([, shell]) => tidy(shell!.upMm)) } : null;
  return { fate: 'relief', relief: { ...place, startMm, end, brim } };
}

/** What becomes of each marked point, in the table's order: an earlier relief keeps its place. */
function pointFates(reference: MeasuredReference, shape: ArmShape, settings: CuffSettings, fromMm: number, toMm: number): PointFate[] {
  const reliefs: Relief[] = [];
  return reference.points.map((point): PointFate => {
    if (point.distanceMm === null) return { fate: 'unplaced' };
    if (point.distanceMm < fromMm - 1e-6 || point.distanceMm > toMm + 1e-6) return { fate: 'outside' };
    if (point.kind !== 'bony') return { fate: 'other' };
    const direction = directionAround(point.around, reference.arm);
    if (direction === null) return { fate: 'unplaced' };
    if (point.around === 'top') return { fate: 'open' };
    const [u, v] = ovalPoint(ovalNear(shape, point.distanceMm), direction);
    const found = reliefOver({ atMm: point.distanceMm, direction, acrossMm: tidy(u), heightMm: tidy(v) }, shape, settings, fromMm, toMm);
    if (found.fate !== 'relief') return found;
    const { relief } = found, middle = ({ atMm, acrossMm, heightMm }: Relief): Vec3 => [atMm, acrossMm, heightMm];
    const apart = RELIEF_MM + RELIEF_WEB_MM;
    const meets = (other: Relief) => Math.hypot(...middle(relief).map((value, i) => value - middle(other)[i]!)) < apart
      || !clearOf(other, [middle(relief)], apart - RELIEF_MM / 2) || !clearOf(relief, [middle(other)], apart - RELIEF_MM / 2);
    if (reliefs.some(meets)) return { fate: 'beside' };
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
  const stations = stationsAlong(shape, fromMm, toMm).map(([atMm, flareMm]) => {
    const oval = ovalNear(shape, atMm);
    return { atMm, flareMm, oval, edge: openingDirection(oval, settings, flareMm) };
  });
  const liftMm = tidy(Math.max(...stations.map(item => item.oval.halfDepth + item.flareMm)) + gapMm + wallMm);
  const length = toMm - fromMm;
  /** How low the opening's edge comes at a distance along the arm, `outMm` out from the skin. */
  const edgeHeight = (atMm: number, outMm: number): number => {
    const oval = ovalNear(shape, atMm);
    const flare = flareAt(atMm, fromMm, toMm);
    return ovalPoint(oval, openingDirection(oval, settings, flare), outMm + flare)[1];
  };

  /** Where a hole cut through the sides at a height, or through underneath at a distance across, meets
   * the skin and the outside of the shell, on both sides of the arm. */
  const pierced = (through: 'sides' | 'underneath', atMm: number, value: number): Vec3[] => {
    const oval = ovalNear(shape, atMm), flare = flareAt(atMm, fromMm, toMm);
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
  const slot = settings.strapWidthMm + 2;
  if (strapCount && strapCount * slot + (strapCount + 1) * END_WEB_MM > length) {
    throw Error(`${strapCount} straps ${mm(settings.strapWidthMm)} wide do not fit on a ${mm(length)} cuff. Use fewer or narrower straps.`);
  }
  const first = fromMm + END_WEB_MM + slot / 2, last = toMm - END_WEB_MM - slot / 2;
  /** Where the straps go, or null where no slot is clear of the reliefs. */
  const strapsClearOf = (reliefs: readonly Relief[]): Strap[] | null => {
    const straps: Strap[] = [];
    for (let i = 0; i < strapCount; i++) {
      const at = (atMm: number): Strap => {
        // Below the lowest the opening's edge comes anywhere along the slot.
        const topMm = tidy(Math.min(...[-slot / 2, 0, slot / 2].map(off => edgeHeight(atMm + off, gapMm))) - EDGE_WEB_MM);
        const around = ovalAround(ovalNear(shape, atMm));
        return { atMm: tidy(atMm), topMm, bottomMm: tidy(topMm - SLOT_HEIGHT_MM), lengthMm: Math.ceil((around / 2 + 120) / 10) * 10 };
      };
      const usual = strapCount === 1 ? (fromMm + toMm) / 2 : first + (last - first) * i / (strapCount - 1);
      const clear = (strap: Strap) => straps.every(other => Math.abs(other.atMm - strap.atMm) >= slot + END_WEB_MM - 1e-6)
        && reliefs.every(relief => {
          const nearest = Math.min(strap.atMm + slot / 2, Math.max(strap.atMm - slot / 2, relief.atMm));
          return clearOf(relief, [strap.bottomMm, (strap.bottomMm + strap.topMm) / 2, strap.topMm].flatMap(height => pierced('sides', nearest, height)), webBeside(relief, SLOT_RELIEF_WEB_MM));
        });
      // Where a relief opening would take the slot, the strap moves along to the nearest clear place.
      const places = [usual, ...Array.from({ length: Math.ceil(last - first) }, (_, k) => [usual - k - 1, usual + k + 1]).flat().filter(atMm => atMm >= first && atMm <= last)];
      const found = places.map(at).find(clear);
      if (!found) return null;
      straps.push(found);
    }
    return straps;
  };
  const reliefsOf = (fates: readonly PointFate[]) => fates.flatMap(found => found.fate === 'relief' ? [found.relief] : []);
  // A relief that opens through an edge gives way to the straps; one that does not is for the user to make room for.
  const marked = pointFates(reference, shape, settings, fromMm, toMm);
  const opened = reliefsOf(marked).filter(relief => relief.end || relief.brim);
  const choices = [[], ...opened.map(relief => [relief]), opened].map(dropped => {
    const fates = marked.map((found): PointFate => found.fate === 'relief' && dropped.includes(found.relief) ? { fate: 'strap' } : found);
    return { fates, reliefs: reliefsOf(fates) };
  });
  const chosen = choices.find(choice => strapsClearOf(choice.reliefs));
  if (!chosen) throw Error('A strap slot would run into the relief over a marked bony point. Use fewer or narrower straps.');
  const { fates, reliefs } = chosen, straps = strapsClearOf(reliefs)!;

  const side: VentRow[] = [], bottom: VentRow[] = [];
  if (ventMm) {
    const radius = ventMm / 2;
    // A vent through underneath also passes where the opening is, so it must be narrower than it.
    const narrowest = Math.min(...stations.map(item => share * item.oval.halfWidth));
    if (radius + EDGE_WEB_MM > narrowest) throw Error(`Vents ${mm(ventMm)} across would cut the edges of the opening. Make them smaller or the opening wider.`);
    const margin = radius + Math.max(END_WEB_MM, FLARE_LENGTH_MM), room = length - 2 * margin;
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
          const clear = reliefs.every(relief => clearOf(relief, rim, webBeside(relief, RELIEF_WEB_MM)));
          if (clear && open) found.at(-1)!.count++;
          else if (clear) found.push({ firstMm: atMm, count: 1, spacingMm: settings.ventSpacingMm, heightMm: tidy(heightMm) });
          open = clear;
        }
        return found;
      };
      bottom.push(...runs('underneath', 0));
      // On the side, below the strap slots and the edge of the liner.
      const lowestEdge = Math.min(...Array.from({ length: count }, (_, i) => edgeHeight(firstMm + i * settings.ventSpacingMm, 0)));
      const height = Math.min(0, lowestEdge - EDGE_WEB_MM - radius, ...straps.map(strap => strap.bottomMm - EDGE_WEB_MM - radius));
      const shallowest = Math.min(...stations.map(item => item.oval.halfDepth));
      if (height - radius < -shallowest + 2) notes.push('The sides are too shallow for vents under the opening and strap slots, so only the underside is vented.');
      else side.push(...runs('sides', height));
    }
  }
  if (wallMm < 2) notes.push(`A wall under ${mm(2)} may crack when dropped or flex too much. Nothing here checks that.`);
  return { fromMm, toMm, stations, liftMm, straps, side, bottom, reliefs, fates, notes };
}

/** The most straps, up to the usual two, that fit on a cuff without giving up a relief. */
function strapsToStart(reference: MeasuredReference, settings: CuffSettings): number {
  for (let straps = CUFF_DEFAULTS.straps; straps > 0; straps--) {
    try {
      if (!cuffLayout(reference, { ...settings, straps }).fates.some(found => found.fate === 'strap')) return straps;
    } catch { /* One fewer may fit. */ }
  }
  return 0;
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
    if (found.fate === 'relief') {
      const { end, brim } = found.relief, edges = [...end ? [`the ${end} end of the cuff`] : [], ...brim ? ['the edge of the opening along the top'] : []];
      return `Relief opening cut over ${where}.${edges.length ? ` It opens out through ${edges.join(' and ')}, so no thin strip is left beside it.` : ''}`;
    }
    if (found.fate === 'open') return `${where} is in the opening, so nothing covers it.`;
    if (found.fate === 'outside') return `${where} is outside the cuff, so no relief is cut for it. Check the end nearest it.`;
    if (found.fate === 'tight') return `${where} gets no relief opening: the arm curves too tightly there for one ${mm(RELIEF_MM)} across. Have a clinician check it.`;
    if (found.fate === 'edge') return `${where} gets no relief opening: it would have to open out through an edge of the cuff, and the arm curves too tightly there. Have a clinician check it.`;
    if (found.fate === 'strap') return `${where} gets no relief opening: it would have to open out through an edge of the cuff, and that leaves no room for the strap slots. Use fewer or narrower straps, or have a clinician check it.`;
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

/** The sections and the flare of each: the ends and where their flare starts, the readings between,
 * and enough more that no two are far apart. */
function stationsAlong(shape: ArmShape, fromMm: number, toMm: number): [number, number][] {
  const inner = fromMm + FLARE_LENGTH_MM, outer = toMm - FLARE_LENGTH_MM;
  const marks = [inner, ...shape.readings.map(reading => reading.distanceMm).filter(at => at > inner + NEAR_END_MM && at < outer - NEAR_END_MM), outer];
  const along = marks.slice(1).flatMap((next, i) => {
    const start = marks[i]!, count = Math.ceil((next - start) / STATION_MM);
    return Array.from({ length: count }, (_, k) => start + (next - start) * k / count);
  });
  return [fromMm, ...along, outer, toMm].map(at => [tidy(at), tidy(flareAt(at, fromMm, toMm))]);
}

/* The parts */

const roleNames: Readonly<Record<CuffRole, string>> = { shell: 'Forearm cuff shell', liner: 'Cuff liner' };

/** A corner where a relief opens out through an edge: an arc tangent to the edge, `h + m * across` from
 * the relief's middle, and to the relief's side. Points are across and outward. */
function mouthCorner(h: number, m: number, side: 1 | -1): { onEdge: [number, number]; onRelief: [number, number]; center: [number, number]; straight: boolean } {
  const radius = RELIEF_MM / 2, reach = radius + MOUTH_MM, k = Math.hypot(1, m), q = h - MOUTH_MM * k;
  const straight = q + m * side * reach > 1e-3;
  // Beside the straight sides, or against the round where the edge is nearer than that.
  const across = straight ? side * reach : (-q * m + side * Math.sqrt((q * m) ** 2 - k * k * (q * q - reach * reach))) / (k * k);
  const center: [number, number] = [across, q + m * across];
  return {
    center, straight, onEdge: [across - MOUTH_MM * m / k, center[1] + MOUTH_MM / k],
    onRelief: straight ? [side * radius, center[1]] : [across * radius / reach, center[1] * radius / reach],
  };
}

/** The outline of a relief that opens through an edge, in steps from a first point. Points are along the
 * arm and up from its middle; `uv` puts one on the sketch's plane. */
function openReliefSketch(id: string, name: string, planeId: string, { atMm, end, brim }: Relief, role: CuffRole, layout: CuffLayout, uv: (along: number, up: number) => [number, number]): SketchFeature {
  type Point = [number, number];
  const radius = RELIEF_MM / 2, flip = end === 'elbow' ? -1 : 1, past = 6;
  // Drawn as if the end were toward the wrist. The edges are met a little inside, never just touched.
  const far = end === 'elbow' ? layout.toMm - atMm : atMm - layout.fromMm;
  const atEnd = (side: 1 | -1) => {
    const corner = mouthCorner(far - 0.2, 0, side), turned = ([across, out]: Point): Point => [-out, across];
    return { onEdge: turned(corner.onEdge), onRelief: turned(corner.onRelief), center: turned(corner.center), straight: corner.straight, round: [0, side * radius] as Point };
  };
  const tips = brim?.[role] ?? [];
  const atTop = (side: 1 | -1) => {
    const [outer, inner] = side * flip < 0 ? [tips[0]!, tips[1]!] : [tips[3]!, tips[2]!];
    const m = side * (outer - inner) / MOUTH_MM;
    return { ...mouthCorner(inner - m * side * radius - 0.5, m, side), round: [side * radius, 0] as Point };
  };
  const enter = end ? atEnd(-1) : atTop(-1), leave = brim ? atTop(1) : atEnd(1);
  const over = Math.max(...tips) + past, outside = -far - past;
  const steps: { to: Point; center?: Point; clockwise?: boolean }[] = [
    { to: enter.onRelief, center: enter.center, clockwise: true },
    ...enter.straight ? [{ to: enter.round }] : [],
    { to: leave.straight ? leave.round : leave.onRelief, center: [0, 0], clockwise: false },
    ...leave.straight ? [{ to: leave.onRelief }] : [],
    { to: leave.onEdge, center: leave.center, clockwise: true },
    { to: brim ? [leave.onEdge[0], over] : [outside, leave.onEdge[1]] },
    ...end && brim ? [{ to: [outside, over] as Point }] : [],
    { to: end ? [outside, enter.onEdge[1]] : [enter.onEdge[0], over] },
  ];
  const placed = ([along, up]: Point) => uv(flip * along, up);
  const [o, a, b] = [placed([0, 0]), placed([1, 0]), placed([0, 1])];
  const mirrored = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) < 0;
  const corners = [enter.onEdge, ...steps.map(step => step.to)].map((point, i) => ({ id: `${id}/p${i + 1}`, uv: placed(point) }));
  const centers: SketchPoint[] = [];
  const entities = [...steps, { to: enter.onEdge }].map((step: typeof steps[number], i): SketchEntity => {
    const ends = { start: corners[i]!.id, end: corners[(i + 1) % corners.length]!.id };
    if (!step.center) return { id: `${id}/edge${i + 1}`, kind: 'line', ...ends };
    const center = { id: `${id}/center${i + 1}`, uv: placed(step.center) };
    centers.push(center);
    return { id: `${id}/edge${i + 1}`, kind: 'arc', ...ends, center: center.id, clockwise: step.clockwise !== mirrored };
  });
  return { id, kind: 'sketch', name, planeId, points: [...corners, ...centers], entities, dimensions: [], constraints: [], metadata: {} };
}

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
    const sketch = bandSketch(id(`section${i + 1}`), `Section ${i + 1}`, planeId, station.oval, layout.liftMm, inner, outer, station.edge);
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
      const sketch = rectangleSketch(id(`strap${i + 1}-sketch`), `Strap ${i + 1} outline`, plane('XZ'),
        [tidy(strap.atMm - (strapWidthMm + 2) / 2), tidy(layout.liftMm + strap.bottomMm)], strapWidthMm + 2, SLOT_HEIGHT_MM);
      features.push(sketch, { id: id(`strap${i + 1}`), kind: 'cut', name: `Strap ${i + 1} slots`, sketchId: sketch.id, depthMm: null, metadata: {} });
    });
  }
  // Every edge round both end faces, named by the faces that meet at it. Rounded after the vents and
  // slots, which cut far faster from the plain blend, and before the reliefs, which may notch an end.
  const walls = sketchEntityIds(features.find(item => item.id === sketches[0]) as SketchFeature);
  const edges: EdgeReference[] = (['start', 'end'] as const).flatMap(cap => walls.map((wall): EdgeReference =>
    ({ faces: [{ featureId: loft, face: cap }, { featureId: loft, face: `side:${wall}` }], index: 0 })));
  features.push({ id: id('ends'), kind: 'fillet', name: 'Rounded ends', edges, radiusMm: tidy(ROUND_SHARE * (role === 'shell' ? wallMm : gapMm)), metadata: {} });
  // Last, so a vent or slot already there never leaves a relief with nothing to remove.
  layout.reliefs.forEach((relief, i) => {
    const { atMm, direction, acrossMm, heightMm, startMm } = relief;
    const name = `Relief ${i + 1}`, key = `relief${i + 1}`;
    const [c, s] = [Math.cos(direction), Math.sin(direction)], half = RELIEF_MM / 2;
    // Square to the skin, starting inside the arm. The plane goes through the same line at both ends.
    const at = (along: number): [number, number] => [tidy(acrossMm - startMm * c - along * s), tidy(layout.liftMm + heightMm - startMm * s + along * c)];
    const line = [at(-half), at(half)] as const;
    const guides = [['near', plane('YZ')], ['far', id(`plane${layout.stations.length}`)]].map(([end, planeId]) =>
      lineSketch(id(`${key}-${end}`), `${name} ${end} guide`, planeId!, line));
    const [near, far] = guides as [SketchFeature, SketchFeature];
    const through = (sketch: SketchFeature, point: number) => ({ kind: 'sketch-point' as const, sketchId: sketch.id, pointId: sketch.points[point]!.id });
    const planeId = id(`${key}-plane`);
    const frame = pointsFrame([0, ...line[0]], [0, ...line[1]], [layout.toMm, ...line[0]]);
    const up = c < 0 ? -1 : 1;
    const uv = (along: number, upMm: number) => frameUv(frame, [atMm + along, acrossMm - up * upMm * s, layout.liftMm + heightMm + up * upMm * c]);
    const sketch = relief.end || relief.brim ? openReliefSketch(id(`${key}-sketch`), `${name} outline`, planeId, relief, role, layout, uv)
      : circleSketch(id(`${key}-sketch`), `${name} outline`, planeId, uv(0, 0).map(tidy) as [number, number], RELIEF_MM);
    features.push(near, far,
      { id: planeId, kind: 'plane', name: `${name} plane`, definition: { kind: 'points', points: [through(near, 0), through(near, 1), through(far, 0)] }, metadata: {} },
      sketch,
      {
        id: id(key), kind: 'cut', name, sketchId: sketch.id, metadata: {},
        depthMm: tidy(startMm + half + FLARE_MM + gapMm + wallMm), ...frame.n[1] * c + frame.n[2] * s < 0 && { reversed: true },
      });
  });
  const material = role === 'shell' ? CUFF_MATERIALS.shell : CUFF_MATERIALS[liner === 'foam' ? 'foam' : 'tpu'];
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

/** Where a cuff part goes: round the measured arm. */
const cuffAt = (layout: CuffLayout): Vec3 => [0, 0, tidy(AXIS_HEIGHT_MM - layout.liftMm)];

/* The proposal */

const linerTitle = (settings: CuffSettings) => `Cuff liner, ${mm(settings.gapMm)} ${settings.liner === 'foam' ? 'foam' : 'soft TPU'}`;
export const PRESSURE_NOT_CHECKED = 'Skin pressure: not checked. Nothing here works out how hard the cuff or its straps press, and no pressure is known to be safe.';

function shellRationale(settings: CuffSettings, layout: CuffLayout): string[] {
  const holes = (rows: VentRow[]) => rows.reduce((sum, row) => sum + row.count, 0);
  const vents = holes(layout.bottom) + 2 * holes(layout.side);
  const reliefs = layout.reliefs.length, opened = layout.reliefs.filter(relief => relief.end || relief.brim).length;
  return [
    `Covers ${mm(layout.fromMm)} to ${mm(layout.toMm)} above the wrist crease, inside the measured readings. Nothing is guessed past them.`,
    `The shell stands about ${mm(settings.gapMm)} off the measured skin and is ${mm(settings.wallMm)} thick. It is open along the top over ${settings.openingPercent}% of the arm’s width, so a stiff hand can get in and out.`,
    `Both ends flare out by ${mm(FLARE_MM)} over the last ${mm(FLARE_LENGTH_MM)}, and their edges are rounded.`,
    ...layout.straps.length ? [`${layout.straps.length} ${layout.straps.length === 1 ? 'strap' : 'straps'}: cut hook-and-loop strap ${mm(settings.strapWidthMm)} wide, about ${layout.straps.map(strap => mm(strap.lengthMm)).join(' and ')} long. They should release before they dig in.`] : ['No strap slots, so nothing holds it on the arm.'],
    vents ? `${vents} vents of ${mm(settings.ventMm)}, clear of the ends, the opening and the strap slots.` : 'No vents.',
    reliefs ? `${reliefs} relief ${reliefs === 1 ? 'opening' : 'openings'} of ${mm(RELIEF_MM)} where the table marks places to keep clear.${opened ? ` ${opened} of them ${opened === 1 ? 'opens' : 'open'} out through an edge of the cuff, with rounded corners.` : ''}` : 'No relief openings: none could be placed from the table.',
    NO_THUMB_RELIEF,
    ...layout.notes,
    'It prints lying down with the opening up, which is much stronger than standing on end. The curved underside then needs support, and the printing check says so.',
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
    const value = Number(take(name, label, fallback, unit));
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
  const ventMm = number('vent', 'Vent size (0 for none)', CUFF_DEFAULTS.ventMm, 'mm');
  const ventSpacingMm = number('ventSpacing', 'Vent spacing', CUFF_DEFAULTS.ventSpacingMm, 'mm');
  const width = Number(given['cuff.strapWidth']?.value ?? CUFF_DEFAULTS.strapWidthMm);
  const fitting = given['cuff.straps'] ? CUFF_DEFAULTS.straps
    : strapsToStart(reference, { ...CUFF_DEFAULTS, gapMm, wallMm, fromMm, toMm, openingPercent, ventMm, ventSpacingMm, strapWidthMm: width });
  const straps = number('straps', 'Straps', fitting, null);
  const strapWidthMm = number('strapWidth', 'Strap width', CUFF_DEFAULTS.strapWidthMm, 'mm');
  const liner = linerOfName(String(take('liner', 'Liner', linerChoiceNames[CUFF_DEFAULTS.liner], null)));
  if (!liner) throw Error(`Liner must be one of ${Object.values(linerChoiceNames).join(', ')}.`);
  const settings: CuffSettings = { gapMm, wallMm, fromMm, toMm, openingPercent, ventMm, ventSpacingMm, straps, strapWidthMm, liner };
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
      const instance: AssemblyInstance = { id: `${prefix}-instance`, name: part.name, reference: referenceTo(part), positionMm: cuffAt(layout), rotationRad: [0, 0, 0], grounded: true, metadata: {} };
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
    gap: settings.gapMm, wall: settings.wallMm, from: settings.fromMm, to: settings.toMm, opening: settings.openingPercent,
    vent: settings.ventMm, ventSpacing: settings.ventSpacingMm, straps: settings.straps, strapWidth: settings.strapWidthMm, liner: linerChoiceNames[settings.liner],
  };
  return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => value === null ? [] : [[`cuff.${name}`, { value, basis: 'edited' as const }]]));
}

/** The assembly with a cuff waiting for review, in place of one still undecided or rejected. What the
 * user had set on that one is kept, and a piece already accepted stays as it is. */
export function proposeCuff(assembly: AssemblyDocument): AssemblyDocument {
  const placed = placedCuff(assembly, assembly.measuredReference?.id ?? '', []);
  const undecided = proposalsIn(assembly).filter(item => item.status !== 'accepted');
  const given: GivenValues = {};
  for (const { name, value, basis } of undecided.flatMap(item => item.source.parameters)) {
    if (basis !== 'defaulted') given[name] = { value, basis };
  }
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

/** Whether the waiting proposal was drawn from other readings or numbers than the table gives now. */
export function pendingCuffOutdated(assembly: AssemblyDocument): boolean {
  const waiting = proposalsIn(assembly).filter(item => item.status === 'pending');
  if (!waiting.length) return false;
  const drawn = (proposals: Proposal[]) => proposals.flatMap(item => item.changes).flatMap(change =>
    'collection' in change && change.collection === 'parts' && change.after ? [cuffRecord(change.after)?.drawn ?? ''] : []).sort();
  try {
    const now = drawn(proposalsIn(proposeCuff(assembly)).filter(item => item.status === 'pending'));
    const was = drawn(waiting);
    // A part of it accepted or rejected already is left out of the comparison.
    return !was.every(digest => now.includes(digest));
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
  const liner = placed.find(item => item.role === 'liner');
  return liner ? { ...settings, liner: liner.part.material?.materialId === CUFF_MATERIALS.foam.materialId ? 'foam' : 'tpu' } : settings;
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
    const [x, y, z] = item.instance.positionMm;
    parts.push(part);
    instances = instances.map(instance => instance.id === item.instance.id
      ? { ...instance, reference: referenceTo(part), positionMm: [x, y, tidy(z + cuffRecord(item.part)!.liftMm - plan.layout.liftMm)] as Vec3 } : instance);
  }
  for (const role of plan.missing) {
    const part = cuffPart(newPart(), reference.id, role, settings, plan.layout);
    parts.push(part);
    instances.push({ id: identity(), name: part.name, reference: referenceTo(part), positionMm: cuffAt(plan.layout), rotationRad: [0, 0, 0], grounded: true, metadata: {} });
  }
  // Versions nothing places or plans any more are dropped.
  const used = new Set([...instances.map(instance => instance.reference.versionId), ...assembly.nodes.flatMap(node => node.part ? [node.part.versionId] : [])]);
  const replaced = new Set(plan.stale.filter(replaces).map(item => item.part.versionId));
  return {
    ...assembly, instances, parts: parts.filter(part => used.has(part.versionId) || !replaced.has(part.versionId)),
    metadata: { ...assembly.metadata, [SETTINGS]: { measurementId: reference.id, settings } }, revision: assembly.revision + 1, versionId: identity(),
  };
}
