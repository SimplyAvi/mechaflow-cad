/* The hand assist's parts, drawn from its layout (device.ts) for one hand and cuff, and the proposal that adds them to
 * an assembly that already holds the forearm cuff. Everything is ordinary geometry the user can edit; a part edited by
 * hand is replaced only if the user says so, as with the cuff.
 *
 * Each part is drawn along the bone, the hand piece or the arm it rides on, x toward the elbow and z toward the back of
 * the hand, resting on its own floor. The forearm piece is the cuff's shell drawn where the cuff draws it, opening up and
 * turned over in the assembly, with the spring housing on its back, so below the shell in its own file: one print,
 * which takes the shell's place in the assembly. Each component remembers which frame
 * of the hand carries it, so the motion simulation moves it with the wrist and the fingers. Nothing here is powered.
 * See docs/hand-assist.md. */

import { Matrix4, Vector3 } from 'three';
import { libraryPartDocument } from '../../library/part';
import { pinItemId } from '../../library/standards';
import { toFaceUV } from '../../kernel/references';
import { PULLEY_EFFICIENCY } from '../../layout/cables';
import {
  canonicalJson, identity, isBought, newPart, referenceTo, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type FaceReference, type PartDocument, type PartFeature, type PinHoleStandard, type PinReference, type PlanePoint,
  type PrintSetup, type Proposal, type ProposalParameter, type SketchEntity, type SketchFeature, type SketchPoint,
} from '../../precision/documents';
import { editDocument } from '../../precision/documentFile';
import { framePoint, frameUv, planeFramesOf } from '../../precision/planes';
import { digest } from '../../precision/exports';
import { matrixPose, poseMatrix } from '../../precision/mates';
import type { GivenValues, Recipe } from '../../precision/recipes';
import { arcFacing, AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import { CUFF_MATERIALS, cuffPart, cuffPlacement, cuffSettingsOf, isCuffEdited, openingNames, placedCuff, shellRecordFor } from '../cuff';
import { drawnAs, madeAs } from '../handEdits';
import { ASSIST_DEFAULTS, ASSIST_LIMITS, assistLayout, CABLE_ALLOWED_N, handAssist, settingsProblem, SKIN, SPRINGS, type AssistFigures, type HandAssistSettings } from './assist';
import {
  CABLE_ITEM_ID, coilMiddle, frameOf, HOUSING_CORNERS, PIECE, poseAt, PULLEY, PULLEY_ITEM_ID, pulleyEndsAt, pulleyMiddle, SHEAVE, SHEAVE_FORK_MM, SHEAVE_ITEM_ID,
  SHEAVE_POCKET_MM, sheaveRimMm,
  slotDirection, TINE, WRIST_DOWN_DEG, wornCuff, type DeviceLayout, type FrameName, type RingPlace,
} from './device';
import { FINGERS, fingerNames, handModel, handProblem, poseHand, type Digit, type Finger } from './handShape';

export const HAND_RECIPE = 'hand-assist';

/** Every kind of piece, each its own part. The springs, the pulleys' bearings and the pins the small ones turn on are
 * bought, from the library. */
export type PieceKind = 'anchor-ring' | 'thumb-ring' | 'ring-lining' | 'hand-shell' | 'cable-cover' | 'hand-lining'
  | 'forearm-piece' | 'coil-carrier' | 'coil-lid' | BoughtKind;
type BoughtKind = 'spring' | 'pulley' | 'sheave' | 'sheave-pin';
/** Pieces an earlier standard made that this one does not: a housing bonded to the cuff and its end cap, which the
 * forearm piece's housing replaced, the ring on each finger's first bone that the cable ran through, which the cover's
 * tines replaced, and the axle each coil turned on, which its carrier replaced. An update takes them out, with the
 * first rings' linings. */
type RetiredKind = 'spring-housing' | 'end-cap' | 'guide-ring' | 'coil-axle';
/** Which proposal adds a piece: rings, their linings, the back-of-hand piece, its lining, the springs at the cuff. */
export type PieceGroup = 'rings' | 'ring-linings' | 'hand-piece' | 'hand-lining' | 'springs';
const groupOf: Readonly<Record<PieceKind | RetiredKind, PieceGroup>> = {
  'guide-ring': 'rings', 'anchor-ring': 'rings', 'thumb-ring': 'rings', 'ring-lining': 'ring-linings',
  'hand-shell': 'hand-piece', 'cable-cover': 'hand-piece', sheave: 'hand-piece', 'sheave-pin': 'hand-piece', 'hand-lining': 'hand-lining',
  'forearm-piece': 'springs', 'coil-carrier': 'springs', 'coil-lid': 'springs', spring: 'springs', pulley: 'springs', 'spring-housing': 'springs', 'end-cap': 'springs',
  'coil-axle': 'springs',
};
const kindOfKey = (key: string) => key.split(/[:#]/)[0] as PieceKind | RetiredKind;
const kindOfPlace = (place: HandAssistPlace) => kindOfKey(place.key);
/** The group of a piece by its place's key or its kind, for a kind this standard or an earlier one made. */
export const groupOfKey = (key: string): PieceGroup => groupOf[kindOfKey(key)];
const groupOfPlace = (place: HandAssistPlace): PieceGroup | undefined => groupOf[kindOfPlace(place)];
/** The forearm piece's key: there is one, in the cuff shell's place. */
const FOREARM_KEY = 'forearm-piece#0';
export const GROUPS: readonly PieceGroup[] = ['rings', 'ring-linings', 'hand-piece', 'hand-lining', 'springs'];

/** What the hand assist made of a part, kept on the part. */
export interface HandAssistRecord {
  measurementId: string;
  piece: Exclude<PieceKind, BoughtKind> | RetiredKind;
  /** The finger or thumb a ring or a ring's lining is on. */
  digit: Digit | null;
  /** What a lining lines. */
  lines: RingPlace['role'] | 'hand' | null;
  drawn: string; made: string;
  /** The standard it was made to; a part made before there were two has none. */
  standard?: string;
}
const RECORD = 'handAssist';
export function handAssistRecord(part: PartDocument): HandAssistRecord | null {
  const record = part.metadata[RECORD] as Partial<HandAssistRecord> | undefined;
  return record && typeof record.measurementId === 'string' && typeof record.piece === 'string' && typeof record.drawn === 'string'
    && typeof record.made === 'string' ? record as HandAssistRecord : null;
}
/** The hand assist standard the parts are made to, stamped in each part's record. */
export const HAND_STANDARD_ID = 'HS-5';
export const isHandAssistEdited = (part: PartDocument): boolean => madeAs(part) !== handAssistRecord(part)?.made;
const drawnOf = (part: PartDocument): string => digest(canonicalJson([drawnAs(part), part.body?.color ?? null, part.material, part.manufacturing ?? null]));

/** Where a component of the hand assist rides, kept on the component. */
export interface HandAssistPlace {
  measurementId: string;
  /** The piece and which one: stable across remakes, so a remade part keeps its component. */
  key: string;
  frame: FrameName;
  /** The finger whose cable moves it, for its carrier and its pulley, which are drawn along their lane as the cable
   * moves. */
  coil: Finger | null;
}
export function placeOf(instance: AssemblyInstance): HandAssistPlace | null {
  const place = instance.metadata[RECORD] as Partial<HandAssistPlace> | undefined;
  return place && typeof place.measurementId === 'string' && typeof place.key === 'string' && typeof place.frame === 'string' ? place as HandAssistPlace : null;
}

const tidy = (value: number) => Number(value.toFixed(3));
const mm = (value: number) => `${Number(value.toFixed(1))} mm`;
const DEG = Math.PI / 180;

/* ---- Sketches ---- */

/** How far a printed face that looks down may lean from the way the part is built and still print without support:
 * under the 45° a printer holds, so the check that measures it passes with room. */
const LEAN = 40 * DEG;

type Uv = [number, number];
function sketcher(id: string, name: string, planeId: string) {
  const points: SketchPoint[] = [], entities: SketchEntity[] = [];
  const point = ([u, v]: Uv): string => {
    const key = `${id}/p${points.length + 1}`;
    // Not rounded: an arc's ends must lie on its circle.
    points.push({ id: key, uv: [u, v] });
    return key;
  };
  const entity = () => `${id}/e${entities.length + 1}`;
  return {
    point,
    line(start: string, end: string, construction = false): string {
      const key = entity();
      entities.push({ id: key, kind: 'line', start, end, ...construction && { construction: true as const } });
      return key;
    },
    arc(start: string, end: string, center: Uv, clockwise: boolean) {
      entities.push({ id: entity(), kind: 'arc', start, end, center: point(center), clockwise });
    },
    circle(center: Uv, diameterMm: number) {
      entities.push({ id: entity(), kind: 'circle', center: point(center), radius: diameterMm / 2 });
    },
    /** A closed run of straight lines through the points. */
    polygon(corners: readonly Uv[]) {
      const ids = corners.map(point);
      ids.forEach((start, i) => this.line(start, ids[(i + 1) % ids.length]!));
    },
    /** The roof over a round hole whose axis lies across the way the part is built, `up` that way in the sketch, that
     * lets it print without support: a point on that side, its two sides leaning from it no further than a printer holds
     * and touching the hole's wall where the wall leans that far, closed across the hole below them. */
    roof(center: Uv, diameterMm: number, up: Uv) {
      const r = diameterMm / 2, length = Math.hypot(...up), [uu, uv] = [up[0] / length, up[1] / length];
      const at = (along: number, across: number): Uv => [center[0] + uu * along - uv * across, center[1] + uv * along + uu * across];
      const [sin, cos] = [Math.sin(LEAN), Math.cos(LEAN)];
      this.polygon([at(r * sin, r * cos), at(r / sin, 0), at(r * sin, -r * cos)]);
    },
    /** A slot `widthMm` wide with round ends, from one end's middle to the other's. */
    slot(from: Uv, to: Uv, widthMm: number) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]), r = widthMm / 2;
      // Square to the slot, to its left going from `from` to `to`.
      const [pu, pv] = [-(to[1] - from[1]) / length * r, (to[0] - from[0]) / length * r];
      const [a, b, c, d] = [point([from[0] + pu, from[1] + pv]), point([to[0] + pu, to[1] + pv]), point([to[0] - pu, to[1] - pv]), point([from[0] - pu, from[1] - pv])];
      // Each end turns from the left side to the right one round its far side: clockwise as drawn.
      this.line(a, b);
      this.arc(b, c, to, true);
      this.line(c, d);
      this.arc(d, a, from, true);
    },
    done: (): SketchFeature => ({ id, kind: 'sketch', name, planeId, points, entities, dimensions: [], constraints: [], metadata: {} }),
  };
}
type Sketcher = ReturnType<typeof sketcher>;

/** Points of a section drawn round an oval in a sketch: canonical directions, `mirror` the side the little finger is
 * on (sketch u is the arm's y), lifted so the part rests on its floor. */
interface Round { oval: Oval; mirror: 1 | -1; liftMm: number }
const at = ({ oval, mirror, liftMm }: Round, degrees: number, out: number): Uv => {
  const [u, v] = ovalPoint(oval, degrees * DEG, out);
  return [mirror * u, v + liftMm];
};
const centerOf = ({ oval, mirror, liftMm }: Round, degrees: number): Uv => {
  const arc = arcFacing(oval, degrees * DEG);
  return [mirror * arc.centerU, arc.centerV + liftMm];
};
/** A join nearer an edge's end than this, degrees, gets no arc of its own between it and the end: it would be a sliver. */
const SLIVER_DEG = 0.5;
/** Where the oval's own arcs meet between two directions, at least `margin` degrees inside them, in the order met going
 * from the first to the second. */
function joins(oval: Oval, from: number, to: number, margin = SLIVER_DEG): number[] {
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  const found = oval.arcs.flatMap(arc => [-2, -1, 0, 1, 2].map(turn => arc.from / DEG + 360 * turn))
    .filter(degrees => degrees > low + margin && degrees < high - margin);
  const unique = [...new Set(found.map(degrees => Number(degrees.toFixed(6))))].sort((a, b) => a - b);
  return from <= to ? unique : unique.reverse();
}
/** A direction an edge ends at, moved onto a join less than a sliver from it inside an edge drawn from it toward one of
 * `toward`. `along` draws no sliver: its arc runs on past such a join round the next circle, which an end left short of
 * the join is not on, and the profile check refuses the arc unless the end is within a hundredth of a degree or so. A
 * join outside every edge is never moved to. */
function onJoin(oval: Oval, degrees: number, ...toward: number[]): number {
  const near = toward.flatMap(other => joins(oval, degrees, other, 0))
    .filter(join => join !== degrees && Math.abs(join - degrees) < SLIVER_DEG)
    .sort((a, b) => Math.abs(a - degrees) - Math.abs(b - degrees));
  return near[0] ?? degrees;
}
/** Arcs round the oval `out` from the skin, from one direction to another, starting at the point `start` already drawn
 * and ending at `end`, or at a new point. Returns the point it ends at. */
function along(sketch: Sketcher, round: Round, start: string, from: number, to: number, out: number, end?: string): string {
  const stops = [from, ...joins(round.oval, from, to), to];
  // Counterclockwise as drawn round the oval when the direction grows, unless mirrored.
  const clockwise = round.mirror === 1 ? to < from : to > from;
  let last = start;
  stops.slice(1).forEach((stop, i) => {
    const next = end && i === stops.length - 2 ? end : sketch.point(at(round, stop, out));
    sketch.arc(last, next, centerOf(round, (stops[i]! + stop) / 2), clockwise);
    last = next;
  });
  return last;
}
/** A band round the oval from `inner` to `outer` over a span of directions, its ends rounded or square, with any holes. */
function bandSketch(id: string, name: string, planeId: string, round: Round, span: readonly [number, number], inner: number, outer: number,
  ends: 'round' | 'square', holes: readonly { center: Uv; diameterMm: number }[] = []): SketchFeature {
  const from = onJoin(round.oval, span[0], span[1]), to = onJoin(round.oval, span[1], from);
  const sketch = sketcher(id, name, planeId);
  const first = sketch.point(at(round, from, outer));
  const outerEnd = along(sketch, round, first, from, to, outer);
  const innerEnd = sketch.point(at(round, to, inner));
  const midway = (degrees: number): Uv => {
    const [a, b] = [at(round, degrees, inner), at(round, degrees, outer)];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  // A rounded end turns the same way as the outer edge: on round past the end.
  const outward = round.mirror === 1 ? to < from : to > from;
  if (ends === 'round') sketch.arc(outerEnd, innerEnd, midway(to), outward);
  else sketch.line(outerEnd, innerEnd);
  const innerStart = along(sketch, round, innerEnd, to, from, inner);
  if (ends === 'round') sketch.arc(innerStart, first, midway(from), outward);
  else sketch.line(innerStart, first);
  holes.forEach(hole => sketch.circle(hole.center, hole.diameterMm));
  return sketch.done();
}

const datum = (part: PartDocument, plane: 'XY' | 'XZ' | 'YZ') => part.datumPlanes.find(item => item.plane === plane)!.id;
const offsetPlane = (id: string, name: string, from: string, offsetMm: number): PartFeature =>
  ({ id, kind: 'plane', name, definition: { kind: 'offset', from: { kind: 'plane', planeId: from }, offsetMm: tidy(offsetMm) }, metadata: {} });
const extrude = (id: string, name: string, sketchId: string, depthMm: number): PartFeature =>
  ({ id, kind: 'extrude', name, sketchId, depthMm: tidy(depthMm), metadata: {} });

/* ---- The pieces ---- */

/** What the pieces are made of: the cuff's printed shell, and its washable soft TPU for every lining. */
const RIGID = CUFF_MATERIALS.shell, SOFT = CUFF_MATERIALS.tpu;
/** The linings sage, apart from the skin they lie on and the cuff's tan liner, so each shows where it is and comes out. */
const COLORS = { rigid: '#356caa', cover: '#4b83c4', lining: '#8fbf9f' } as const;
const standing: PrintSetup = { process: 'fdm', buildDirection: [1, 0, 0], layerHeightMm: 0.2, infillPercent: 100 };
/** Standing on its wrist end, for the cover: its tines rise from the knuckle end. */
const standingTinesUp: PrintSetup = { ...standing, buildDirection: [-1, 0, 0] };
const flat: PrintSetup = { process: 'fdm', buildDirection: [0, 0, 1], layerHeightMm: 0.2, infillPercent: 100 };

interface Drawn { name: string; features: PartFeature[]; body: string; color: string; material: { materialId: string; name: string }; manufacturing: PrintSetup }

/** A finger ring: round the bone and its lining, with an eyelet on top for the cable. */
function ringShape(part: PartDocument, place: RingPlace, key: string): Drawn {
  const R = place.outerMm / 2, d = place.eyeletMm, r = PIECE.eyeletHoleMm / 2 + PIECE.eyeletWallMm;
  // Where the eyelet's boss meets the ring.
  const y0 = (R * R - r * r + d * d) / (2 * d), x0 = Math.sqrt(R * R - y0 * y0);
  const sketch = sketcher(`${key}/outline`, 'Ring outline', datum(part, 'YZ'));
  const [right, left] = [sketch.point([x0, R + y0]), sketch.point([-x0, R + y0])];
  // Round under the finger, then over the eyelet.
  sketch.arc(right, left, [0, R], true);
  sketch.arc(left, right, [0, R + d], true);
  sketch.circle([0, R], place.boreMm);
  sketch.circle([0, R + d], PIECE.eyeletHoleMm);
  const done = sketch.done();
  const name = place.role === 'thumb' ? 'Thumb ring' : `${fingerNames[place.digit as Finger]}, middle ring`;
  return { name, features: [done, extrude(`${key}/ring`, 'Ring', done.id, place.lengthMm)], body: `${key}/ring`, color: COLORS.rigid, material: RIGID, manufacturing: standing };
}
/** Where a ring sits in its bone's frame. */
const ringAt = (place: RingPlace) => new Matrix4().makeTranslation(-(place.fromMm + place.lengthMm), 0, -place.outerMm / 2);

/** A ring's lining: a soft sleeve with a lip at the knuckle end that stops against the ring, and a bead at the other
 * that snaps past the ring's edge. A middle ring's lining runs on as a tongue over the middle knuckle, for the cable to
 * lie on. It prints standing on its bead with no support: the lip's underside is a cone within 40° of upright, which the
 * ring's edge seats on, and the tongue stands on the lip's top, rising from it to its full thickness as steeply. */
function liningSizes(place: RingPlace) {
  const ri = place.skinMm / 2, rl = ri + PIECE.linerMm, rb = place.boreMm / 2;
  return { ri, rl, rb, lipR: rb + PIECE.lipMm, beadR: rb + PIECE.beadMm, length: PIECE.beadWidthMm + place.lengthMm + PIECE.lipWidthMm };
}
function liningShape(part: PartDocument, place: RingPlace, layout: DeviceLayout, key: string): Drawn {
  const { ri, rl, lipR, beadR, length } = liningSizes(place);
  const lift = lipR, inRing = PIECE.beadWidthMm + place.lengthMm;
  const slope = Math.min((lipR - rl) * 1.25, PIECE.lipWidthMm - 0.05);
  const sketch = sketcher(`${key}/section`, 'Lining section', datum(part, 'XZ'));
  sketch.polygon([[0, lift + ri], [0, lift + beadR], [PIECE.beadWidthMm, lift + beadR], [PIECE.beadWidthMm, lift + rl], [inRing, lift + rl],
    [inRing + slope, lift + lipR], [length, lift + lipR], [length, lift + ri]]);
  const axis = sketch.line(sketch.point([0, lift]), sketch.point([length, lift]), true);
  const section = sketch.done();
  const features: PartFeature[] = [section, { id: `${key}/sleeve`, kind: 'revolve', name: 'Sleeve', sketchId: section.id, axisId: axis, angleDeg: 360, metadata: {} }];
  if (place.role === 'anchor') {
    // On over the middle knuckle as far as the cable wraps it, bent right over.
    const reach = place.fromMm - PIECE.lipWidthMm + layout.middleKnuckleMm[place.digit as Finger] * 1.7;
    const width = Math.min(8, 0.6 * place.bearingMm);
    const plane = `${key}/tongue-plane`;
    // Drawn side on and extruded across, from one side of the finger to the other. It starts on the lip's top, which it
    // stands on, as high as its corners stay on the lip, and rises from there to its thickness no flatter than the lip's
    // cone.
    const strip = sketcher(`${key}/tongue-outline`, 'Tongue outline', plane);
    const top = lift + ri + PIECE.tongueMm, onLip = Math.min(top, lift + Math.sqrt(lipR * lipR - width * width / 4) - 0.05), rise = (top - onLip) * 1.25;
    strip.polygon([[length, lift + ri], [length + reach, lift + ri], [length + reach, top], ...(rise > 0 ? [[length + rise, top] as Uv] : []), [length, onLip]]);
    const outline = strip.done();
    // The XZ plane faces -y: set off by minus half the width, it is drawn at +y and extruded back across the finger.
    features.push(offsetPlane(plane, 'Tongue plane', datum(part, 'XZ'), -width / 2), outline, extrude(`${key}/tongue`, 'Tongue', outline.id, width));
  }
  const name = `${place.role === 'thumb' ? 'Thumb ring' : `${fingerNames[place.digit as Finger]}, middle ring`} lining`;
  return { name, features, body: `${key}/sleeve`, color: COLORS.lining, material: SOFT, manufacturing: standing };
}
const liningAt = (place: RingPlace) => new Matrix4().makeTranslation(-(place.fromMm + place.lengthMm) - PIECE.beadWidthMm, 0, -liningSizes(place).lipR);

/** The back-of-hand piece's sections, round the hand at the knuckles. */
const handRound = (layout: DeviceLayout): Round => ({ oval: layout.handPiece.oval, mirror: layout.ulnar, liftMm: layout.handPiece.liftMm });
const handOut = PIECE.handGapMm + PIECE.handWallMm;

/** The pin each small pulley turns on: a hardened dowel through the bearing's bore, as long as the fork is wide. */
const SHEAVE_PIN: PinReference = { component: 'pin', type: 'dowel-hardened', diameterMm: SHEAVE.boreMm, lengthMm: SHEAVE_FORK_MM, grade: 'hardened' };
export const SHEAVE_PIN_ITEM_ID = pinItemId(SHEAVE_PIN);
/** Pressed into both cheeks: the bearing turns on its balls, not on the pin. The load across the pin is stated as the
 * most both legs of the cable round it are allowed, so it does not change with the spring chosen, across the plane
 * either side of the bearing: the bearing is bought and has no hole, so the joint would show only one. */
const SHEAVE_PIN_HOLE: PinHoleStandard = { ...SHEAVE_PIN, fit: 'press', check: { shearN: 2 * CABLE_ALLOWED_N, planes: 2 } };
/** The slot a bridge pin slides along in its fork's first cheek as it goes in with its pulley, a little wider than it. */
const PIN_SLOT_MM = SHEAVE.boreMm + 0.2;

/** A plane through three points of sketches, each named by its sketch and its point. */
const throughPoints = (id: string, name: string, points: [string, string][]): PartFeature => ({
  id, kind: 'plane', name, metadata: {},
  definition: { kind: 'points', points: points.map(([sketchId, pointId]) => ({ kind: 'sketch-point', sketchId, pointId })) as [PlanePoint, PlanePoint, PlanePoint] },
});
/**
 * The hole for a small pulley's pin, through both cheeks of the fork it turns in: a hole made for the pin, as the Hole
 * tool makes one, so the pin's row in Checks reads the hole in each cheek. It is drilled from `face`, the outer face of
 * one cheek, whose outward normal is `out`, to past the other. A roof cut over it, on the side `up` the part is built
 * toward, lets it print without support. The roof is drawn on a plane set off from the pulley's own `plane` past one
 * cheek and cut through both, so none of its faces lies on a cheek's.
 */
const pinHole = (id: string, name: string, face: FaceReference, out: Vector3, center: Vector3, up: Vector3, plane: string, frames: ReturnType<typeof planeFramesOf>): PartFeature[] => {
  const hole: PartFeature = {
    id, kind: 'hole', name, face, at: toFaceUV(center.toArray(), out.toArray()), diameterMm: SHEAVE.boreMm, depthMm: SHEAVE_FORK_MM + 0.5, standard: SHEAVE_PIN_HOLE, metadata: {},
  };
  const frame = frames.get(plane)!, [u, v] = frameUv(frame, center.toArray()), [uu, uv] = frameUv(frame, center.clone().add(up).toArray());
  const roofPlane = `${id}-roof-plane`, sketch = sketcher(`${id}-roof-outline`, `${name} roof outline`, roofPlane);
  sketch.roof([u, v], SHEAVE.boreMm, [uu - u, uv - v]);
  const roof = sketch.done();
  return [hole, offsetPlane(roofPlane, `${name} roof plane`, plane, -SHEAVE_FORK_MM / 2 - 0.5), roof,
    { id: `${id}-roof`, kind: 'cut', name: `${name} roof`, sketchId: roof.id, depthMm: SHEAVE_FORK_MM + 1, metadata: {} }];
};

/** The shell over the back of the hand and round its little-finger edge, with the bridge on its wrist end that holds
 * the cables off the back of the wrist. Each cable climbs through the bridge in a straight line from the channel, so it
 * runs through a slot from where the cable is at the bridge's hand end to where it is under its pulley, cut through the
 * bridge's length: a sketch's holes can only be circles. Each pulley turns in a fork standing on the bridge over its
 * cable, in a pocket from the cable's slot to the fork's top, open at the wrist end, on a pin through both cheeks. The
 * forks stand closer together than a pin is long, so no pin goes in from the side: each goes in with its pulley from
 * the wrist end, set over toward the fork's first side, along a slot in that cheek, and is then pressed across into the
 * second cheek. The slot is closed toward the hand, the way the cable pulls the pulley. */
function shellShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const { handPiece } = layout, { bridge } = handPiece, round = handRound(layout), toPart = handPieceAt(layout).invert();
  const band = bandSketch(`${key}/section`, 'Shell section', datum(part, 'YZ'), round, handPiece.shellDeg, PIECE.handGapMm, handOut, 'round');
  const plane = `${key}/bridge-plane`, slotPlane = `${key}/bridge-slot-plane`, pocketPlane = `${key}/pocket-plane`;
  const bridgePlane = offsetPlane(plane, 'Bridge plane', datum(part, 'YZ'), handPiece.lengthMm - bridge.lengthMm);
  const bridgeSketch = bandSketch(`${key}/bridge-section`, 'Bridge section', plane, round, bridge.spanDeg, handOut - 0.6, handOut + bridge.standMm, 'square');
  const slots = FINGERS.flatMap((finger): PartFeature[] => {
    const outline = sketcher(`${key}/${finger}-slot-outline`, `${fingerNames[finger]} cable slot outline`, slotPlane);
    outline.slot(at(round, handPiece.exitsDeg[finger], bridge.holeInMm), at(round, handPiece.exitsDeg[finger], bridge.holeOutMm), PIECE.eyeletHoleMm);
    const done = outline.done();
    return [done, { id: `${key}/${finger}-slot`, kind: 'cut', name: `${fingerNames[finger]} cable slot`, sketchId: done.id, depthMm: tidy(bridge.lengthMm + 1), metadata: {} }];
  });
  // Each pulley turns square to the line its cable leaves the bridge along, straight out from the round: its fork and
  // its pocket are drawn about that line, `half` to either side of it, so their sides stand square to the pin. The
  // first side is on the left going out.
  const about = (finger: Finger, from: number, to: number, half: number): Uv[] => {
    const [base, over] = [at(round, handPiece.exitsDeg[finger], from), at(round, handPiece.exitsDeg[finger], to)];
    const length = Math.hypot(over[0] - base[0], over[1] - base[1]);
    const [au, av] = [-(over[1] - base[1]) / length * half, (over[0] - base[0]) / length * half];
    return [[base[0] + au, base[1] + av], [over[0] + au, over[1] + av], [over[0] - au, over[1] - av], [base[0] - au, base[1] - av]];
  };
  // Each fork rises from inside the bridge, where the cables cross it, to the pulley's top.
  const forks = FINGERS.flatMap((finger): PartFeature[] => {
    const outline = sketcher(`${key}/${finger}-fork-outline`, `${fingerNames[finger]} pulley fork outline`, plane);
    outline.polygon(about(finger, handOut + bridge.standMm - 1, handOut + bridge.heightMm, SHEAVE_FORK_MM / 2));
    const done = outline.done();
    return [done, extrude(`${key}/${finger}-fork`, `${fingerNames[finger]} pulley fork`, done.id, bridge.lengthMm)];
  });
  const pocketFrom = bridge.pulleyAtMm - SHEAVE.outerMm / 2 - PIECE.sheaveClearMm;
  const pockets = FINGERS.flatMap((finger): PartFeature[] => {
    const outline = sketcher(`${key}/${finger}-pocket-outline`, `${fingerNames[finger]} pulley pocket outline`, pocketPlane);
    outline.polygon(about(finger, bridge.holeOutMm, handOut + bridge.heightMm + 1, SHEAVE_POCKET_MM / 2));
    const done = outline.done();
    return [done, { id: `${key}/${finger}-pocket`, kind: 'cut', name: `${fingerNames[finger]} pulley pocket`, sketchId: done.id, depthMm: tidy(handPiece.lengthMm + 1 - pocketFrom), metadata: {} }];
  });
  // Each pin's roof and slot are drawn on the pulley's own plane, through its cable's line at the pulley and a point
  // toward the hand from it.
  const pointsPlane = `${key}/pulley-points-plane`, nearPlane = `${key}/pulley-points-near-plane`;
  const atPulley = sketcher(`${key}/pulley-points`, 'Pulley points', pointsPlane), near = sketcher(`${key}/pulley-points-near`, 'Pulley points toward the hand', nearPlane);
  const lines = FINGERS.map(finger => ({
    finger, inner: atPulley.point(at(round, handPiece.exitsDeg[finger], bridge.holeOutMm)), outer: atPulley.point(at(round, handPiece.exitsDeg[finger], bridge.holeOutMm + 5)),
    near: near.point(at(round, handPiece.exitsDeg[finger], bridge.holeOutMm)),
  }));
  const [pointsSketch, nearSketch] = [atPulley.done(), near.done()];
  const pulleyPlanes = lines.map(({ finger, inner, outer, near: toward }) => throughPoints(`${key}/${finger}-pulley-plane`, `${fingerNames[finger]} bridge pulley plane`,
    [[pointsSketch.id, inner], [pointsSketch.id, outer], [nearSketch.id, toward]]));
  const placing: PartFeature[] = [
    offsetPlane(pointsPlane, 'Pulley points plane', datum(part, 'YZ'), bridge.pulleyAtMm), pointsSketch,
    offsetPlane(nearPlane, 'Pulley points toward the hand plane', datum(part, 'YZ'), bridge.pulleyAtMm - 5), nearSketch, ...pulleyPlanes,
  ];
  const frames = planeFramesOf({ datumPlanes: part.datumPlanes, features: [bridgePlane, ...placing] });
  // Each pin goes in through its fork's first side, whose outward normal is from the pin's middle toward that side. The
  // shell is built from its knuckle end toward the wrist: the roof's point faces that way.
  const bridgeFrame = frames.get(plane)!;
  const pins = FINGERS.flatMap((finger): PartFeature[] => {
    const [first, , , last] = about(finger, 0, 1, 1).map(([u, v]) => new Vector3(...framePoint(bridgeFrame, u, v)));
    const out = first!.sub(last!).normalize(), center = new Vector3().setFromMatrixPosition(handPiece.pulleys[finger].bridge).applyMatrix4(toPart);
    const pulleyPlane = `${key}/${finger}-pulley-plane`, frame = frames.get(pulleyPlane)!, name = fingerNames[finger];
    // The slot is drawn on the pulley's own plane, from the pin's middle to past the wrist end, and cut from there
    // through the first cheek alone.
    const from = frameUv(frame, center.toArray()), to = frameUv(frame, [handPiece.lengthMm + 1, center.y, center.z]);
    const slot = sketcher(`${key}/${finger}-pin-slot-outline`, `${name} bridge pin slot outline`, pulleyPlane);
    const [du, dv] = [to[0] - from[0], to[1] - from[1]], length = Math.hypot(du, dv), [pu, pv] = [-dv / length * PIN_SLOT_MM / 2, du / length * PIN_SLOT_MM / 2];
    slot.polygon([[from[0] + pu, from[1] + pv], [to[0] + pu, to[1] + pv], [to[0] - pu, to[1] - pv], [from[0] - pu, from[1] - pv]]);
    const slotSketch = slot.done();
    return [
      ...pinHole(`${key}/${finger}-pin-hole`, `${name} bridge pin hole`, { featureId: `${key}/${finger}-fork`, face: `side:${key}/${finger}-fork-outline/e1` },
        out, center, new Vector3(...standing.buildDirection), pulleyPlane, frames),
      slotSketch, { id: `${key}/${finger}-pin-slot`, kind: 'cut', name: `${name} bridge pin slot`, sketchId: slotSketch.id, depthMm: SHEAVE_FORK_MM / 2 + 0.5, reversed: out.dot(new Vector3(...frame.n)) < 0, metadata: {} },
    ];
  });
  return {
    name: 'Back-of-hand shell', body: `${key}/shell`, color: COLORS.rigid, material: RIGID, manufacturing: standing,
    features: [
      band, extrude(`${key}/shell`, 'Shell', band.id, handPiece.lengthMm),
      bridgePlane, bridgeSketch, extrude(`${key}/bridge`, 'Bridge', bridgeSketch.id, bridge.lengthMm), ...forks,
      offsetPlane(slotPlane, 'Cable slot plane', datum(part, 'YZ'), handPiece.lengthMm - bridge.lengthMm - 0.5), ...slots,
      offsetPlane(pocketPlane, 'Pulley pocket plane', datum(part, 'YZ'), pocketFrom), ...pockets, ...placing, ...pins,
    ],
  };
}

/** The cover over the cable channel: a curved roof on two feet, open at both ends for the cables, with a tine standing
 * out from its knuckle end over each finger. */
function coverShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const { handPiece } = layout, round = handRound(layout), { oval } = round;
  const from = onJoin(oval, handPiece.coverDeg[0], handPiece.coverDeg[1]), to = onJoin(oval, handPiece.coverDeg[1], from);
  // Each foot's inner end is an end of two edges, the foot's and the roof's underside, one on either side of it.
  const [fromFoot, toFoot] = [onJoin(oval, from + PIECE.footDeg, from, to), onJoin(oval, to - PIECE.footDeg, from, to)];
  const roof = handOut + PIECE.channelMm, top = roof + PIECE.coverWallMm;
  const sketch = sketcher(`${key}/section`, 'Cover section', datum(part, 'YZ'));
  const start = sketch.point(at(round, from, handOut));
  const up = sketch.point(at(round, from, top));
  sketch.line(start, up);
  const over = along(sketch, round, up, from, to, top);
  const down = sketch.point(at(round, to, handOut));
  sketch.line(over, down);
  const footEnd = along(sketch, round, down, to, toFoot, handOut);
  const underRoof = sketch.point(at(round, toFoot, roof));
  sketch.line(footEnd, underRoof);
  const back = along(sketch, round, underRoof, toFoot, fromFoot, roof);
  const otherFoot = sketch.point(at(round, fromFoot, handOut));
  sketch.line(back, otherFoot);
  along(sketch, round, otherFoot, fromFoot, from, handOut, start);
  const section = sketch.done();
  return {
    name: 'Cable cover', features: [section, extrude(`${key}/cover`, 'Cover', section.id, handPiece.coverToMm), ...tineFeatures(part, layout, key, roof)],
    body: `${key}/cover`, color: COLORS.cover, material: RIGID, manufacturing: standingTinesUp,
  };
}

/** How far across the way it is built a printed face that looks down may move for each millimetre it rises. */
const PRINT_LEAN = Math.tan(LEAN);

/**
 * Each finger's tine: a bar from the cover's knuckle end out over the finger to a fork at the tip, where a small pulley
 * turns on a pin through the fork's two cheeks. The cable comes up from the middle ring, over the pulley and back along
 * under the bar into the channel. The bar runs straight from where the cable enters the channel to the tip and the
 * pulley turns in line with it, so both are drawn side on, on an upright plane through the two, and the pocket between
 * the cheeks is cut from them. The cover prints standing on its wrist end, so every face that looks back toward the
 * cover leans no further than a printer holds: the cheeks' back edge and the bar's root on the cover are chamfered, and
 * the pin's hole has a roof that comes to a point toward the tip.
 */
function tineFeatures(part: PartDocument, layout: DeviceLayout, key: string, roof: number): PartFeature[] {
  const { handPiece } = layout, round = handRound(layout), toPart = handPieceAt(layout).invert();
  const cableR = layout.cableMm / 2, rim = sheaveRimMm(layout.cableMm);
  // Every plane here is upright: each goes through points of these two sketches, one above the other.
  const below = sketcher(`${key}/tine-points`, 'Tine points', datum(part, 'XY'));
  const abovePlane = `${key}/tine-points-plane`, above = sketcher(`${key}/tine-points-above`, 'Tine points above', abovePlane);
  const RISE = 10;
  const tines = FINGERS.map(finger => {
    const tip = handPiece.tips[finger].clone().applyMatrix4(toPart);
    const pulley = new Vector3().setFromMatrixPosition(handPiece.pulleys[finger].tip).applyMatrix4(toPart);
    const [entryY] = at(round, handPiece.entriesDeg[finger], handOut + PIECE.channelMm / 2);
    const middle = at(round, handPiece.entriesDeg[finger], roof + PIECE.coverWallMm / 2)[1];
    const run: Uv = [tip.x, tip.y - entryY], S = Math.hypot(...run), d: Uv = [run[0] / S, run[1] / S];
    const points = { entry: below.point([0, entryY]), tip: below.point([tip.x, tip.y]), tipAbove: above.point([tip.x, tip.y]) };
    return { finger, pulley, entryY, middle, d, points };
  });
  const [lower, upper] = [below.done(), above.done()];
  const features: PartFeature[] = [lower, offsetPlane(abovePlane, 'Tine points above plane', datum(part, 'XY'), RISE), upper];
  for (const { finger, points } of tines) {
    const name = fingerNames[finger], plane = `${key}/${finger}-tine-plane`;
    features.push(
      throughPoints(plane, `${name} tine plane`, [[lower.id, points.entry], [lower.id, points.tip], [upper.id, points.tipAbove]]),
      offsetPlane(`${key}/${finger}-tine-side-plane`, `${name} tine side plane`, plane, -SHEAVE_FORK_MM / 2),
      offsetPlane(`${key}/${finger}-pocket-plane`, `${name} tine pocket plane`, plane, -SHEAVE_POCKET_MM / 2),
    );
  }
  const frames = planeFramesOf({ datumPlanes: part.datumPlanes, features });
  const ROOT_MM = 12;
  for (const { finger, pulley, entryY, middle, d } of tines) {
    const name = fingerNames[finger];
    // Side on: s along the bar from the cable's entry toward the tip, z up.
    const at3 = ([s, z]: Uv): [number, number, number] => [d[0] * s, entryY + d[1] * s, z];
    const [sc, zc] = [pulley.x * d[0] + (pulley.y - entryY) * d[1], pulley.z];
    // The bar's underside runs from the middle of the cover's roof at the root to over the cable where it leaves the
    // pulley's top; the fork's front reaches past the cable round the pulley, and its cheeks a cheek's thickness below
    // the pin.
    const slope = (zc + rim + cableR + TINE.clearMm - middle) / sc;
    const under = (s: number) => middle + slope * s, top = (s: number) => under(s) + TINE.barMm;
    const front = sc + rim + cableR + PIECE.sheaveClearMm, bottom = zc - SHEAVE.boreMm / 2 - PIECE.sheaveCheekMm, low = sc - PIECE.sheaveCheekMm;
    // Where the cheeks' back edge, rising from their lowest corner behind the pin toward the cover, meets the bar's
    // underside, and where the root's chamfer, rising from inside the cover's roof, meets the bar's top.
    const join = (bottom + PRINT_LEAN * low - middle) / (PRINT_LEAN + slope);
    const rootS = (TINE.barMm - ROOT_MM * PRINT_LEAN) / (PRINT_LEAN - slope);
    const sidePlane = `${key}/${finger}-tine-side-plane`, side = frames.get(sidePlane)!;
    const outline = sketcher(`${key}/${finger}-tine-outline`, `${name} tine outline`, sidePlane);
    outline.polygon(([[front, top(front)], [front, zc - SHEAVE.boreMm / 2], [sc, bottom], [low, bottom], [join, under(join)], [0, middle], [-ROOT_MM, middle], [rootS, top(rootS)]] as Uv[])
      .map(point => frameUv(side, at3(point))));
    const bar = outline.done();
    const pocketPlane = `${key}/${finger}-pocket-plane`, pocketFrame = frames.get(pocketPlane)!;
    const cutout = sketcher(`${key}/${finger}-pocket-outline`, `${name} tine pocket outline`, pocketPlane);
    cutout.polygon(([[join, under(join)], [front + 1, under(front + 1)], [front + 1, bottom - 1], [join, bottom - 1]] as Uv[]).map(point => frameUv(pocketFrame, at3(point))));
    const pocket = cutout.done();
    features.push(
      bar, extrude(`${key}/${finger}-tine`, `${name} tine`, bar.id, SHEAVE_FORK_MM),
      pocket, { id: `${key}/${finger}-pocket`, kind: 'cut', name: `${name} tine pocket`, sketchId: pocket.id, depthMm: SHEAVE_POCKET_MM, metadata: {} },
      // The pin goes in through the tine's far side, where the extrusion ends. The cover is built toward the tines'
      // tips: the roof's point faces that way.
      ...pinHole(`${key}/${finger}-pin-hole`, `${name} tine pin hole`, { featureId: `${key}/${finger}-tine`, face: 'end' }, new Vector3(...side.n),
        new Vector3(...at3([sc, zc])), new Vector3(...standingTinesUp.buildDirection), `${key}/${finger}-tine-plane`, frames),
    );
  }
  return features;
}

/** The soft lining inside the shell. */
function handLiningShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const { handPiece } = layout, round = handRound(layout);
  const band = bandSketch(`${key}/section`, 'Lining section', datum(part, 'YZ'), round, handPiece.shellDeg, 0, PIECE.handGapMm, 'round');
  return { name: 'Back-of-hand lining', features: [band, extrude(`${key}/lining`, 'Lining', band.id, handPiece.lengthMm)], body: `${key}/lining`, color: COLORS.lining, material: SOFT, manufacturing: standing };
}
const handPieceAt = (layout: DeviceLayout) =>
  new Matrix4().makeRotationZ(layout.handPiece.turnRad).setPosition(layout.handPiece.originX, 0, AXIS_HEIGHT_MM).multiply(new Matrix4().makeTranslation(0, 0, -layout.handPiece.liftMm));

/** About the arm's middle line, canonical, to a forearm piece's own y and z: a palm-side cuff is drawn turned over. */
function toPartOf(layout: DeviceLayout) {
  const { cuff, ulnar } = layout, lift = cuff.layout.liftMm, turned = cuff.layout.openOn === 'palm';
  return ([u, v]: readonly [number, number]): Uv => turned ? [-ulnar * u, lift - v] : [ulnar * u, lift + v];
}

/** The forearm piece: the cuff's shell as the cuff draws it, with the spring housing on its back, printed in one. The
 * housing is blended through its sections from inside the shell's wall, so the two are one solid. Each finger has a
 * lane along the back, as wide as its pulley with the cable's two legs either side and as tall as the carrier's plate
 * and the pulley on it, and a pocket for its coil at the lane's end, open on top for the lid; the carrier slides along
 * the lane, pulled toward the elbow by the coil's strip. The cable comes in through a hole in the end wall at the
 * wrist end, round the pulley, and goes back out through a second hole, where its end is spliced into an eye too wide
 * to pull back through. */
function forearmPiece(blank: PartDocument, layout: DeviceLayout, measurementId: string, key: string): PartDocument {
  const { cuff, housing } = layout;
  const shell = cuffPart(blank, measurementId, 'shell', cuff.settings, cuff.layout);
  const toPart = toPartOf(layout);
  const features: PartFeature[] = [...shell.features];
  const sections = housing.sections.map((section, k) => {
    const plane = `${key}/housing-plane${k + 1}`;
    const sketch = sketcher(`${key}/housing-section${k + 1}`, `Housing section ${k + 1}`, plane);
    const corners = (out: number) => Array.from({ length: HOUSING_CORNERS }, (_, i) =>
      toPart(ovalPoint(section.oval, (section.spanDeg[0] + (section.spanDeg[1] - section.spanDeg[0]) * i / (HOUSING_CORNERS - 1)) * DEG, out)));
    sketch.polygon([...corners(section.floorMm), ...corners(section.topMm).reverse()]);
    const done = sketch.done();
    features.push(offsetPlane(plane, `Housing section ${k + 1} plane`, datum(blank, 'YZ'), section.atMm), done);
    return done.id;
  });
  features.push({ id: `${key}/housing`, kind: 'loft', name: 'Spring housing', sketchIds: sections, metadata: {} });
  // The four lanes share one floor and open into one tray, and the coils' pockets are one cavity beyond it: three cuts
  // across the whole width, where a cut for each lane and pocket took the kernel past its time limit in the browser.
  const slot = housing.slots.index, [y] = toPart([0, 0]);
  const floor = (x: number) => slot.floorMm + slot.slope * (x - housing.fromMm);
  const box = (x0: number, x1: number, heightMm: number) =>
    [[x0, floor(x0)], [x1, floor(x1)], [x1, floor(x1) + heightMm], [x0, floor(x0) + heightMm]].map(([x, v]) => [x!, toPart([0, v!])[1]] as Uv);
  const trayWidth = 3 * housing.pitchMm + housing.slotWidthMm, cavityWidth = 3 * housing.pitchMm + housing.pocketWidthMm;
  const pocketsAt = housing.fromMm + housing.pocketsFromMm, end = housing.fromMm + PIECE.capMm + housing.lengthMm - PIECE.housingWallMm;
  const tray = sketcher(`${key}/tray-outline`, 'Lane tray outline', `${key}/tray-plane`);
  tray.polygon(box(housing.fromMm + PIECE.capMm, pocketsAt + 0.5, housing.slotHeightMm));
  const traySketch = tray.done();
  const cavity = sketcher(`${key}/cavity-outline`, 'Coil cavity outline', `${key}/cavity-plane`);
  cavity.polygon(box(pocketsAt, end, 4 * housing.pocketHeightMm));
  const cavitySketch = cavity.done();
  // On a plane square to y at the cut's side: the XZ plane faces -y, so it is offset by -y, and a cut as deep as it is wide
  // goes across to its other side.
  features.push(
    offsetPlane(`${key}/tray-plane`, 'Lane tray plane', datum(blank, 'XZ'), -(y + trayWidth / 2)), traySketch,
    { id: `${key}/tray`, kind: 'cut', name: 'Lane tray', sketchId: traySketch.id, depthMm: tidy(trayWidth), metadata: {} },
    offsetPlane(`${key}/cavity-plane`, 'Coil cavity plane', datum(blank, 'XZ'), -(y + cavityWidth / 2)), cavitySketch,
    { id: `${key}/cavity`, kind: 'cut', name: 'Coil cavity', sketchId: cavitySketch.id, depthMm: tidy(cavityWidth), metadata: {} },
  );
  for (const finger of FINGERS) {
    const name = fingerNames[finger], holePlane = `${key}/${finger}-hole-plane`;
    // A sketch's circles inside one another are its holes, so each hole has its own.
    const [cableIn, cableBack] = pulleyEndsAt(layout, finger).map((end, i) => {
      const hole = sketcher(`${key}/${finger}-${i ? 'return-' : ''}hole-outline`, `${name} ${i ? 'return' : 'cable'} hole outline`, holePlane);
      hole.circle(toPart(end), layout.cableMm + 1);
      return hole.done();
    }) as [SketchFeature, SketchFeature];
    features.push(
      offsetPlane(holePlane, `${name} cable hole plane`, datum(blank, 'YZ'), housing.fromMm - 0.5),
      cableIn, { id: `${key}/${finger}-hole`, kind: 'cut', name: `${name} cable hole`, sketchId: cableIn.id, depthMm: PIECE.capMm + 1, metadata: {} },
      cableBack, { id: `${key}/${finger}-return-hole`, kind: 'cut', name: `${name} return hole`, sketchId: cableBack.id, depthMm: PIECE.capMm + 1, metadata: {} },
    );
  }
  const part: PartDocument = { ...shell, name: 'Forearm piece', features, metadata: {} };
  part.metadata = {
    ...shellRecordFor(part, shell),
    [RECORD]: { measurementId, piece: 'forearm-piece', digit: null, lines: null, drawn: drawnOf(part), made: madeAs(part), standard: HAND_STANDARD_ID } satisfies HandAssistRecord,
  };
  return part;
}

/** The lid over the four coils' pockets: a wrap round the back on the housing's last two sections, a lid's thickness
 * deep, that snaps onto the housing's top once the coils are in. It is drawn in the forearm piece's own frame. */
function lidShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const toPart = toPartOf(layout);
  const features: PartFeature[] = [];
  const sections = layout.housing.sections.slice(-2).map((section, k) => {
    const plane = `${key}/lid-plane${k + 1}`;
    const sketch = sketcher(`${key}/lid-section${k + 1}`, `Lid section ${k + 1}`, plane);
    const corners = (out: number) => Array.from({ length: HOUSING_CORNERS }, (_, i) =>
      toPart(ovalPoint(section.oval, (section.spanDeg[0] + (section.spanDeg[1] - section.spanDeg[0]) * i / (HOUSING_CORNERS - 1)) * DEG, out)));
    sketch.polygon([...corners(section.topMm - PIECE.lidMm), ...corners(section.topMm).reverse()]);
    const done = sketch.done();
    features.push(offsetPlane(plane, `Lid section ${k + 1} plane`, datum(part, 'YZ'), section.atMm), done);
    return done.id;
  });
  features.push({ id: `${key}/lid`, kind: 'loft', name: 'Coil lid', sketchIds: sections, metadata: {} });
  return { name: 'Coil lid', body: `${key}/lid`, color: COLORS.rigid, material: RIGID, manufacturing: flat, features };
}

/** What a pulley rides on along its lane: a flat plate from the pulley's middle toward the coil, whose end the coil's
 * strip clips onto, with a peg the bearing presses onto. Drawn with x along the lane toward the elbow, y across it and z
 * up from the plate's underside. */
function carrierShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const plate = sketcher(`${key}/plate-outline`, 'Plate outline', datum(part, 'XY'));
  plate.slot([0, 0], [PIECE.carrierLeadMm, 0], layout.housing.slotWidthMm - 2 * PIECE.laneClearMm);
  const plateSketch = plate.done();
  const pegPlane = `${key}/peg-plane`;
  const peg = sketcher(`${key}/peg-outline`, 'Bearing peg outline', pegPlane);
  peg.circle([0, 0], PULLEY.boreMm - PIECE.pegClearMm);
  const pegSketch = peg.done();
  return {
    name: 'Pulley carrier', body: `${key}/plate`, color: COLORS.rigid, material: RIGID, manufacturing: flat,
    features: [
      plateSketch, extrude(`${key}/plate`, 'Plate', plateSketch.id, PIECE.cheekMm),
      offsetPlane(pegPlane, 'Peg plane', datum(part, 'XY'), PIECE.cheekMm),
      pegSketch, extrude(`${key}/peg`, 'Bearing peg', pegSketch.id, PULLEY.widthMm + 0.5),
    ],
  };
}
/** Where a carrier, its pulley or its coil goes, in arm coordinates: x along the lane toward the elbow, z up from the
 * lane's floor, with `base` the point on the underside of what is placed, on the lane's middle. */
function onLane(layout: DeviceLayout, finger: Finger, base: Vector3): Matrix4 {
  const along = slotDirection(layout, finger), up = new Vector3(-along.z, 0, along.x);
  return new Matrix4().makeBasis(along, up.clone().cross(along), up).setPosition(base);
}
/** A carrier's underside at the middle of its pulley, which rides at the cable's height, on the plate. */
const underPulley = (layout: DeviceLayout, finger: Finger, slideMm: number): Vector3 => {
  const middle = pulleyMiddle(layout, finger, slideMm), along = slotDirection(layout, finger), up = new Vector3(-along.z, 0, along.x);
  return middle.addScaledVector(up, -(PIECE.cheekMm + PULLEY.widthMm / 2));
};
/** A coil's underside, on the floor of its pocket, with the clearance under it. */
const underCoil = (layout: DeviceLayout, finger: Finger): Vector3 => {
  const middle = coilMiddle(layout, finger), along = slotDirection(layout, finger), up = new Vector3(-along.z, 0, along.x);
  return middle.addScaledVector(up, -layout.housing.pocketHeightMm / 2 + PIECE.sheaveClearMm);
};
const atRest = (layout: DeviceLayout, finger: Finger) => layout.housing.restSlideMm[finger];

/* ---- Building them ---- */

interface Piece {
  key: string; kind: PieceKind; group: PieceGroup; digit: Digit | null; lines: HandAssistRecord['lines'];
  part: PartDocument;
  /** Where each component goes, in the frame that carries it at the rest pose. */
  places: { frame: FrameName; local: Matrix4; coil: Finger | null; name: string }[];
}

/** A blank part whose identities follow the request, so editing a number replaces the same records. */
function blankPart(prefix: string): PartDocument {
  const part = newPart('Hand assist part');
  part.id = `${prefix}-part`;
  part.definitionId = `${prefix}-definition`;
  part.datumPlanes = part.datumPlanes.map(plane => ({ ...plane, id: `${prefix}-${plane.plane}` }));
  return part;
}

function filled(blank: PartDocument, drawn: Drawn, record: Omit<HandAssistRecord, 'drawn' | 'made' | 'standard'>): PartDocument {
  const part: PartDocument = {
    ...blank, name: drawn.name, features: drawn.features, body: { id: `${drawn.body}/body`, featureId: drawn.body, color: drawn.color },
    material: { ...drawn.material }, manufacturing: drawn.manufacturing, metadata: {},
  };
  part.metadata = { [RECORD]: { ...record, drawn: drawnOf(part), made: madeAs(part), standard: HAND_STANDARD_ID } satisfies HandAssistRecord };
  return part;
}

/** Every piece of the hand assist for a layout, each part blank from `blankFor`. */
function pieces(layout: DeviceLayout, measurementId: string, spring: string, blankFor: (key: string) => PartDocument): Piece[] {
  const list: Piece[] = [];
  const add = (key: string, kind: Exclude<PieceKind, BoughtKind>, digit: Digit | null, lines: HandAssistRecord['lines'], shape: (part: PartDocument, key: string) => Drawn,
    places: Piece['places']) => {
    const blank = blankFor(key);
    const part = filled(blank, shape(blank, key), { measurementId, piece: kind, digit, lines });
    list.push({ key, kind, group: groupOf[kind], digit, lines, part, places: places.map(place => ({ ...place, name: place.name || part.name })) });
  };
  for (const place of layout.rings) {
    const frame: FrameName = `${place.digit}:${place.segment}`;
    const kind = place.role === 'thumb' ? 'thumb-ring' : 'anchor-ring';
    add(`${kind}:${place.digit}`, kind, place.digit, null, (part, key) => ringShape(part, place, key), [{ frame, local: ringAt(place), coil: null, name: '' }]);
  }
  for (const place of layout.rings) {
    const frame: FrameName = `${place.digit}:${place.segment}`;
    add(`ring-lining:${place.digit}:${place.role}`, 'ring-lining', place.digit, place.role, (part, key) => liningShape(part, place, layout, key),
      [{ frame, local: liningAt(place), coil: null, name: '' }]);
  }
  add('hand-shell', 'hand-shell', null, null, (part, key) => shellShape(part, layout, key), [{ frame: 'hand', local: handPieceAt(layout), coil: null, name: '' }]);
  add('cable-cover', 'cable-cover', null, null, (part, key) => coverShape(part, layout, key), [{ frame: 'hand', local: handPieceAt(layout), coil: null, name: '' }]);
  add('hand-lining', 'hand-lining', null, 'hand', (part, key) => handLiningShape(part, layout, key), [{ frame: 'hand', local: handPieceAt(layout), coil: null, name: '' }]);
  const forearm = forearmPiece(blankFor('forearm-piece'), layout, measurementId, 'forearm-piece');
  list.push({
    key: 'forearm-piece', kind: 'forearm-piece', group: 'springs', digit: null, lines: null, part: forearm,
    places: [{ frame: 'forearm', local: poseMatrix(cuffPlacement(layout.cuff.layout)), coil: null, name: forearm.name }],
  });
  add('coil-carrier', 'coil-carrier', null, null, (part, key) => carrierShape(part, layout, key),
    FINGERS.map(finger => ({ frame: 'forearm' as const, local: onLane(layout, finger, underPulley(layout, finger, atRest(layout, finger))), coil: finger, name: `Pulley carrier, ${fingerNames[finger].toLowerCase()}` })));
  add('coil-lid', 'coil-lid', null, null, (part, key) => lidShape(part, layout, key),
    [{ frame: 'forearm', local: poseMatrix(cuffPlacement(layout.cuff.layout)), coil: null, name: 'Coil lid' }]);
  const bought = (kind: BoughtKind, itemId: string, places: (name: string) => Piece['places']) => {
    const part = libraryPartDocument(itemId);
    list.push({ key: kind, kind, group: groupOf[kind], digit: null, lines: null, part, places: places(part.name) });
  };
  const inLanes = (base: (finger: Finger) => Vector3, slides: boolean) => (name: string) =>
    FINGERS.map(finger => ({ frame: 'forearm' as const, local: onLane(layout, finger, base(finger)), coil: slides ? finger : null, name: `${name}, ${fingerNames[finger].toLowerCase()}` }));
  const plateTop = (finger: Finger) => { const along = slotDirection(layout, finger); return underPulley(layout, finger, atRest(layout, finger)).addScaledVector(new Vector3(-along.z, 0, along.x), PIECE.cheekMm); };
  bought('pulley', PULLEY_ITEM_ID, inLanes(plateTop, true));
  bought('spring', spring, inLanes(finger => underCoil(layout, finger), false));
  // Each finger's two small pulleys on the hand, the tine's and the bridge's, and the pins they turn on: a library
  // bearing or pin stands on its axis, which runs along each pulley's axle, the bearing from one face and the pin from
  // its far end.
  const onAxle = new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0));
  const onHand = (fromMm: number) => (name: string) => FINGERS.flatMap(finger => (['tip', 'bridge'] as const).map(where => ({
    frame: 'hand' as const, local: layout.handPiece.pulleys[finger][where].clone().multiply(onAxle).multiply(new Matrix4().makeTranslation(0, 0, fromMm)), coil: null,
    name: `${name}, ${fingerNames[finger].toLowerCase()} ${where === 'tip' ? 'tine' : 'bridge'}`,
  })));
  bought('sheave', SHEAVE_ITEM_ID, onHand(-SHEAVE.widthMm / 2));
  bought('sheave-pin', SHEAVE_PIN_ITEM_ID, onHand(SHEAVE_FORK_MM / 2));
  return list;
}

/** The library item a bought piece is. */
const boughtItem = (piece: Piece): string | null => piece.part.source.kind === 'library' ? piece.part.source.itemId : null;

/** What the hand assist is made of for a layout, piece by piece: its key, kind and group, what it is called, how
 * many are worn and how it is drawn. Nothing is placed: this is what a proposal would add. */
export interface PieceSummary { key: string; kind: PieceKind; group: PieceGroup; digit: Digit | null; name: string; count: number; drawn: string; part: PartDocument }
export function pieceSummary(layout: DeviceLayout, springItemId: string, measurementId = 'standard'): PieceSummary[] {
  return pieces(layout, measurementId, springItemId, key => blankPart(`standard:${key}`)).map(piece => ({
    key: piece.key, kind: piece.kind, group: piece.group, digit: piece.digit, name: piece.part.name, count: piece.places.length,
    drawn: boughtItem(piece) ?? handAssistRecord(piece.part)!.drawn, part: piece.part,
  }));
}

/** A component at the rest pose: wrist level, fingers straight, each coil rolled back by its rest slide. */
function placed(layout: DeviceLayout, measurementId: string, piece: Piece, index: number, id: string): AssemblyInstance {
  const place = piece.places[index]!;
  const rest = poseHand(layout.model, poseAt(layout.model, 0, 0));
  const world = frameOf(rest, place.frame).clone().multiply(place.local);
  const metadata = { [RECORD]: { measurementId, key: `${piece.key}#${index}`, frame: place.frame, coil: place.coil } satisfies HandAssistPlace };
  return { id, name: place.name, reference: referenceTo(piece.part), ...matrixPose(world), grounded: true, metadata };
}

/** The cuff shell's component holding the forearm piece instead: the same component, so its mates and anything else
 * kept on it stay, placed and recorded as the forearm piece. */
const asForearmPiece = (shell: AssemblyInstance, next: AssemblyInstance): AssemblyInstance =>
  ({ ...shell, name: next.name, reference: next.reference, positionMm: next.positionMm, rotationRad: next.rotationRad, metadata: { ...shell.metadata, ...next.metadata } });

/** Whether two components sit in the same place, to a thousandth of a millimetre: compared as transforms, so two ways
 * of writing one turn are the same. */
function samePose(a: AssemblyInstance, b: AssemblyInstance): boolean {
  const [x, y] = [poseMatrix(a).elements, poseMatrix(b).elements];
  return x.every((value, i) => Math.abs(value - y[i]!) < (i >= 12 ? 1e-3 : 1e-6));
}

/** Where a component is at a pose of the hand, as a transform, with each coil `slideMm` back from its slot's end wall. */
export function posedMatrix(layout: DeviceLayout, instance: AssemblyInstance, posed: ReturnType<typeof poseHand>, slideMm: (finger: Finger) => number): Matrix4 {
  const place = placeOf(instance);
  const saved = poseMatrix(instance);
  if (!place) return saved;
  const rest = frameOf(poseHand(layout.model, poseAt(layout.model, 0, 0)), place.frame);
  const along = place.coil && slotDirection(layout, place.coil).multiplyScalar(slideMm(place.coil) - layout.housing.restSlideMm[place.coil]);
  const slide = along ? new Matrix4().makeTranslation(along.x, along.y, along.z) : new Matrix4();
  return frameOf(posed, place.frame).clone().multiply(slide).multiply(rest.clone().invert()).multiply(saved);
}

/* ---- The proposal ---- */

/** The numbers of a proposal, and where each came from. */
function read(given: GivenValues) {
  const list: ProposalParameter[] = [];
  const number = (name: string, label: string, fallback: number, unit: ProposalParameter['unit'], chosen = given[`hand.${name}`]): number => {
    const typed = chosen?.value ?? fallback;
    const value = typeof typed === 'string' && !typed.trim() ? Number.NaN : Number(typed);
    // A value with a unit is kept as the number it reads as, which the Proposals panel shows in the project's units:
    // one typed as text into a proposal saved before it had a unit would be shown as typed, with no unit.
    list.push({ name: `hand.${name}`, label, value: unit && Number.isFinite(value) ? value : typed, unit, basis: chosen?.basis ?? 'defaulted' });
    if (!Number.isFinite(value)) throw Error(`${label} must be a number.`);
    return value;
  };
  const pull = given['hand.openPull'];
  const stiffnessNm = number('stiffness', 'Finger stiffness at each knuckle', ASSIST_DEFAULTS.stiffnessNm, 'N·m',
    given['hand.stiffness'] ?? (pull && { ...pull, value: stiffnessFromPull(Number(pull.value)) }));
  const gripN = number('grip', 'Wearer’s grip at a middle ring', ASSIST_DEFAULTS.gripN, 'N');
  const wristRaiseDeg = number('wristRaise', 'Wrist raised in use, degrees', ASSIST_DEFAULTS.wristRaiseDeg, null);
  const graspsPerDay = number('grasps', 'Grasps a day', ASSIST_DEFAULTS.graspsPerDay, null);
  const springName = given['hand.spring']?.value;
  list.push({ name: 'hand.spring', label: 'Spring', value: springName ?? CHOSEN, unit: null, basis: given['hand.spring']?.basis ?? 'defaulted' });
  const springItemId = springName === undefined || springName === CHOSEN ? null : SPRINGS.find(item => springLabel(item.itemId) === springName)?.itemId;
  if (springItemId === undefined) throw Error(`Spring must be one of ${[CHOSEN, ...SPRINGS.map(item => springLabel(item.itemId))].join(', ')}.`);
  const settings: HandAssistSettings = { stiffnessNm, gripN, wristRaiseDeg, graspsPerDay, springItemId };
  const problem = settingsProblem(settings);
  if (problem) throw Error(problem);
  return { settings, list };
}
/** The cable ran this far above the knuckle in HS-3, m, on the median sample hand: the pull it took at the middle ring
 * to straighten a finger, a figure HS-3 asked for, turned the knuckle over it. */
const HS3_LEVER_M = 0.015;
/** A finger's stiffness at its knuckle from the pull HS-3 asked for, N·m, to the thousandth. */
const stiffnessFromPull = (pullN: number) => Number((pullN * HS3_LEVER_M).toFixed(3));

/** The spring choices as the review form lists them. */
export const CHOSEN = 'Chosen by the design';
export const springLabel = (itemId: string): string => {
  const spring = SPRINGS.find(item => item.itemId === itemId)!;
  return `${spring.forceN} N constant-force spring`;
};
export const springChoices = (): string[] => [CHOSEN, ...SPRINGS.map(item => springLabel(item.itemId))];

/** Why a hand assist cannot be worn with the cuff as it is set, or null: the springs ride on the back of the forearm
 * piece, so the cuff opens along the palm side. */
export const PALM_CUFF_NEEDED = `The springs sit on the back of the forearm piece, so the cuff must open ${openingNames.palm.toLowerCase()}. Set the cuff to open there first.`;

/** What the assist is worn with: the cuff of this measurement, accepted and open along the palm side, and the hand's
 * sizes. */
export function wornWith(assembly: AssemblyDocument, documents: readonly CadDocument[] = []) {
  const reference = assembly.measuredReference;
  if (!reference) throw Error('A hand assist is proposed on an assembly with a measured arm.');
  const problem = handProblem(reference.hand);
  if (problem) throw Error(problem);
  const cuff = placedCuff(assembly, reference.id, documents);
  if (!cuff.some(item => item.role === 'shell')) throw Error('Accept the forearm cuff first: the forearm piece is made from its shell.');
  const settings = cuffSettingsOf(assembly, cuff);
  if (settings.openOn !== 'palm') throw Error(PALM_CUFF_NEEDED);
  const model = handModel({ lengthMm: reference.hand!.lengthMm!, breadthMm: reference.hand!.breadthMm! }, reference);
  return { reference, model, cuff: wornCuff(reference, settings) };
}

/** The figures for an assembly's hand and cuff at these settings. */
export function assistFor(assembly: AssemblyDocument, settings: HandAssistSettings, documents: readonly CadDocument[] = []) {
  const { reference, model, cuff } = wornWith(assembly, documents);
  return { reference, ...handAssist(model, cuff, settings) };
}

/** Where the assist's pieces and cables sit, without its figures: the wearer's numbers change none of it. */
export function assistLayoutFor(assembly: AssemblyDocument, documents: readonly CadDocument[] = []) {
  const { reference, model, cuff } = wornWith(assembly, documents);
  return { reference, layout: assistLayout(model, cuff) };
}

export const groupTitles: Readonly<Record<PieceGroup, string>> = {
  rings: 'Finger rings', 'ring-linings': 'Finger ring linings', 'hand-piece': 'Back-of-hand piece and cable cover',
  'hand-lining': 'Back-of-hand lining', springs: 'Forearm piece and constant-force springs',
};
/** Which group needs which accepted first. */
const needs: Readonly<Record<PieceGroup, PieceGroup | null>> = { rings: null, 'ring-linings': 'rings', 'hand-piece': null, 'hand-lining': 'hand-piece', springs: null };

/** A lining's rough mass, from its volume: a sleeve, its lip and bead, and a tongue. */
export function liningGrams(layout: DeviceLayout): { rings: number; hand: number } {
  const density = 1.21;
  const rings = layout.rings.reduce((sum, place) => {
    const { ri, rl, lipR, beadR } = liningSizes(place);
    const ring = (outer: number, length: number) => Math.PI * (outer * outer - ri * ri) * length;
    return sum + ring(rl, place.lengthMm) + ring(lipR, PIECE.lipWidthMm) + ring(beadR, PIECE.beadWidthMm);
  }, 0) / 1000 * density;
  const { oval, lengthMm, shellDeg } = layout.handPiece;
  const around = (shellDeg[1] - shellDeg[0]) * DEG * (oval.halfWidth + oval.halfDepth) / 2;
  return { rings, hand: around * PIECE.handGapMm * lengthMm / 1000 * density };
}

export const LINING_CARE = [
  'Every lining comes out: a finger ring’s lining pushes out from the bead end, the back-of-hand lining peels off its hook-and-loop dots, and the cuff’s liner lifts out through the cuff’s opening.',
  'Wash the linings by hand in warm water with mild soap after each day’s wear, rinse well and let them dry fully before wearing them again. Keep a second set to wear while one dries.',
  'Replace a lining that cracks, stays smelly after washing, loses its snap or leaves the skin red: with daily wear, plan on about every 3 months. This is a starting guide, not a clinical figure.',
] as const;

/** Why a group is drawn as it is, as its proposal says. */
export function rationale(group: PieceGroup, layout: DeviceLayout, figures: AssistFigures, settings: HandAssistSettings): string[] {
  const failed = figures.checks.filter(check => !check.pass);
  const summary = failed.length ? `${failed.length} of ${figures.checks.length} checks fail: ${failed.map(check => check.label.toLowerCase()).join('; ')}. The hand assist section says why.`
    : `All ${figures.checks.length} checks pass.`;
  const grams = liningGrams(layout);
  const common = [summary, 'Nothing is powered: no motor, no battery, no sensor.', 'Not a medical device. A clinician must check it before anyone wears it.'];
  const { bridge } = layout.handPiece;
  const cables = figures.fingers.map(item => `${fingerNames[item.finger].toLowerCase()} ${mm(item.cutMm)}`).join(', ');
  switch (group) {
    case 'rings': return [
      `A ring on the middle bone of each finger with an eyelet on top that the cable is tied to. From there the cable rises to a tine on the back-of-hand piece, so the first bone needs no ring.`,
      `Each ring is ${mm(PIECE.ringWallMm)} thick round a ${mm(PIECE.linerMm)} lining, with ${mm(PIECE.easeMm)} of ease so the lining slides in. A thumb ring holds the thumb out of the way, strapped with hook-and-loop over the back of the web to the back-of-hand piece’s edge above the thumb’s side.`,
      'They print standing on end, with no support.', ...common,
    ];
    case 'ring-linings': return [
      `A soft TPU sleeve in every ring, ${mm(PIECE.linerMm)} thick: a lip at the knuckle end stops it against the ring, and a bead at the other end snaps past the ring’s edge to hold it in. A middle ring’s lining runs on over the middle knuckle as a tongue, so the cable never lies on skin. They print standing on the bead, with no support: the lip’s underside is a cone the ring’s edge seats on.`,
      `About ${grams.rings.toFixed(0)} g of TPU for all ${layout.rings.length}: a few cents at a typical $20 to $30 a kilogram of filament, so a lining is cheap to reprint rather than wash.`,
      ...LINING_CARE.slice(0, 1), ...LINING_CARE.slice(1), ...common,
    ];
    case 'hand-piece': return [
      `A shell over the back of the hand and round its little-finger edge, ending on the line of the knuckles, ${mm(layout.handPiece.lengthMm)} long. Each cable rises from its finger’s middle ring over a small pulley at the tip of a tine on the cover, ${mm(TINE.aboveMm)} above the ring’s tie, so it turns the knuckle with a long lever. It runs back under the tine into the channel under the cover, up through a bridge at its wrist end and under a second pulley there, in a fork standing ${mm(bridge.heightMm)} tall on the bridge, over the back of the wrist and into the springs on the back of the forearm piece. Nothing sits in the palm or under the wrist.`,
      `Each small pulley is a ${SHEAVE.designation} ball bearing, ${SHEAVE.boreMm} × ${SHEAVE.outerMm} × ${SHEAVE.widthMm} mm, on a ${SHEAVE.boreMm} × ${SHEAVE_FORK_MM} mm hardened dowel pin pressed through the printed cheeks either side: ${2 * FINGERS.length} of each for a hand. The bridge’s forks stand too close together for a pin to go in from the side: each goes in with its pulley from the wrist end, along a slot in one cheek, and is then pressed across into the other. Rolling, each takes about ${Math.round((1 - PULLEY_EFFICIENCY.bearing) * 100)}% of the pull, less than the cable would lose sliding round so sharp a turn, so a lighter spring opens the hand and gripping presses less. That share is a sheave table’s figure for pulleys many times the cord’s width; at this size it is not measured.`,
      `The springs pull the cables back toward the elbow, which straightens the fingers. The wearer closes the hand by gripping against them, with up to ${figures.closeN.toFixed(2)} N at a middle ring, and letting go lets them open it again. The bridge holds the cables off the back of the wrist as it bends down to ${Math.abs(WRIST_DOWN_DEG)}°.`,
      'The cover snaps over the channel after the cables are laid in, so a cable can be replaced. Both print standing on end: the cover on its wrist end with no support, every face of each tine that looks back toward the cover leaning no more than 40° from upright and each pin’s hole roofed to a point toward the tip, and the curved shell with support where the printing check marks overhangs, as the cuff does.',
      `Cables: cut four lengths of the library’s HMPE cable (${CABLE_ITEM_ID}): ${cables}, with ${mm(40)} at each end for the splices.`,
      ...common,
    ];
    case 'hand-lining': return [
      `A soft TPU lining under the shell, ${mm(PIECE.handGapMm)} thick, held by hook-and-loop dots. It prints standing on end, with no support.`,
      `About ${grams.hand.toFixed(0)} g of TPU: well under a dollar to reprint.`,
      ...LINING_CARE, ...common,
    ];
    case 'springs': return [
      `The forearm piece is the cuff’s shell with the spring housing on its back, printed as one part: it takes the shell’s place, and the cuff’s soft liner stays separate so it comes out to wash. The housing has a flat lane along the back for each finger, only as wide as a small pulley with the cable either side of it and as tall as the bearing is thick, and two holes in the lane’s end wall at the wrist end for the cable.`,
      `Each ${figures.spring.forceN} N constant-force spring sits fixed in a pocket at the end of its lane, its coil lying flat, and its strip is clipped to a printed carrier that slides along the lane, with a ${PULLEY.designation} ball bearing pressed onto the carrier’s peg as a pulley. The cable comes in through one hole, goes round the pulley and back out through the other, where its end is spliced into an eye too wide to pull back through, so the carrier travels half as far as the cable and pulls it with about half the strip’s force. The pockets are in two rows, a finger’s at the end of its lane and the next finger’s one pocket short of it, so the lanes stay narrow; a printed lid snaps over the four coils once they are in. The carrier slides into its lane through the pocket end before the coil is set in. The springs pull the cables back, holding the fingers open; the wearer grips to close the hand against them.`,
      `${figures.chosen ? 'Chosen by the design: the lightest spring in the library that opens the hand, so it is the easiest to close and the gentlest at rest.' : 'Chosen by you.'} At rest it pulls a finger with up to ${figures.restN.toFixed(2)} N, against ${SKIN.fingerN.toFixed(2)} N (200 g) for a steady pull.`,
      `Each carrier can travel ${mm(layout.housing.travelMm)}. A spring lasts ${figures.spring.cycles.toLocaleString('en-US')} cycles: about ${figures.springMonths.toFixed(0)} months at ${settings.graspsPerDay} grasps a day. A worn spring is lifted out of its pocket under the lid and a new one set in.`,
      'The forearm piece prints lying down with the opening up, as the cuff shell does; the housing on its back then needs support, and the printing check says so.', ...common,
    ];
  }
}

/** Build the proposals for an assembly: one per group, each adding its parts and their components. */
export const handAssistRecipe: Recipe = {
  id: HAND_RECIPE,
  version: 2,
  label: 'Hand assist',
  summary: 'Finger rings, their linings, a back-of-hand piece, and a forearm piece printed in one with a spring for each finger: the springs pull the fingers open and the wearer grips to close.',
  target: 'assembly',
  documentName: 'Hand assist',
  read: () => ({}),
  limits: { 'hand.stiffness': ASSIST_LIMITS.stiffnessNm, 'hand.grip': ASSIST_LIMITS.gripN },
  build(document, groupId, prompt, given) {
    if (document.kind !== 'assembly') throw Error('A hand assist is proposed on an assembly with a measured arm.');
    const { settings, list } = read(given);
    const { reference, layout, figures } = assistFor(document, settings);
    const all = pieces(layout, reference.id, figures.spring.itemId, key => {
      const blank = blankPart(`${groupId}:${key}`);
      blank.versionId = identity();
      return blank;
    });
    const ids = Object.fromEntries(GROUPS.map(group => [group, `${groupId}:${group}`])) as Record<PieceGroup, string>;
    const shell = placedCuff(document, reference.id, []).find(item => item.role === 'shell')!;
    return GROUPS.map((group): Proposal => {
      const inGroup = all.filter(piece => piece.group === group);
      const changes = inGroup.flatMap((piece): Proposal['changes'] => piece.key === 'forearm-piece'
        // In the shell's place: its component stays, so its mates do, and the shell's part goes once nothing uses it.
        ? [
          { collection: 'parts', before: null, after: piece.part },
          { collection: 'instances', before: shell.instance, after: asForearmPiece(shell.instance, placed(layout, reference.id, piece, 0, shell.instance.id)) },
          { collection: 'parts', before: shell.part, after: null },
        ]
        : [
          { collection: 'parts', before: null, after: piece.part },
          ...piece.places.map((_, i) => ({ collection: 'instances' as const, before: null, after: placed(layout, reference.id, piece, i, `${groupId}:${piece.key}#${i}-instance`) })),
        ]);
      const editedShell = group === 'springs' && shell.edited ? ['It takes the place of the cuff shell, which was edited by hand: reject it to keep yours.'] : [];
      return {
        id: ids[group], title: groupTitles[group], status: 'pending', requires: needs[group] ? [ids[needs[group]!]] : [],
        rationale: [...editedShell, ...rationale(group, layout, figures, settings)],
        source: { recipeId: HAND_RECIPE, recipeVersion: this.version, groupId, prompt, parameters: group === 'rings' ? list : [] },
        changes,
      };
    });
  },
};

/* ---- In an assembly ---- */

const proposalsIn = (assembly: AssemblyDocument): Proposal[] => (assembly.proposals as Proposal[]).filter(item => item.source.recipeId === HAND_RECIPE);
export const pendingHandAssist = (document: CadDocument): boolean => document.kind === 'assembly' && proposalsIn(document).some(item => item.status === 'pending');

const SETTINGS = 'handAssistSettings';
/** The figures HS-2 started every design at, when the wrist opened the hand. HS-2 saved them as if typed, so a design
 * that kept every one of them was never given the wearer's own: it starts again from this standard's. Only HS-2 saved
 * the wrist's lift, which tells its figures apart. */
const HS2_START: Readonly<Record<string, number>> = { openPullN: 1.2, wristEffortNm: 1, wristRaiseDeg: 35, graspsPerDay: 100 };
const startedAt = (earlier: Record<string, unknown>, start: Readonly<Record<string, number>>) => Object.entries(start).every(([name, value]) => earlier[name] === value);

/** The numbers the hand assist in an assembly was last made from, or the starting ones. */
export function handAssistSettingsOf(assembly: AssemblyDocument): HandAssistSettings {
  const saved = assembly.metadata[SETTINGS] as { measurementId?: string; groupId?: string; settings?: Partial<HandAssistSettings> } | undefined;
  const earlier = saved?.settings as Record<string, unknown> | undefined;
  if (saved?.measurementId === assembly.measuredReference?.id && earlier
    && 'wristEffortNm' in earlier && startedAt(earlier, HS2_START)) {
    return { ...ASSIST_DEFAULTS, springItemId: (earlier.springItemId as string | null | undefined) ?? null };
  }
  const settingsIn = (parameters: readonly ProposalParameter[], fallback: HandAssistSettings): HandAssistSettings => {
    try {
      return read(Object.fromEntries(parameters.flatMap(({ name, value, basis }) => basis === 'defaulted' ? [] : [[name, { value, basis }]]))).settings;
    } catch {
      return fallback;
    }
  };
  if (saved?.measurementId === assembly.measuredReference?.id && saved?.settings) {
    // Only the numbers there are now: one an earlier standard kept, as the wrist's lift, is left behind, and the pull
    // HS-3 kept becomes the stiffness it stood for.
    const pull = earlier?.openPullN;
    const now: Partial<HandAssistSettings> = { ...typeof pull === 'number' && { stiffnessNm: stiffnessFromPull(pull) }, ...saved.settings };
    const kept = Object.fromEntries(Object.entries(ASSIST_DEFAULTS).map(([name, value]) => [name, now[name as keyof HandAssistSettings] ?? value])) as unknown as HandAssistSettings;
    const built = proposalsIn(assembly).find(item => item.source.groupId === saved.groupId && item.source.parameters.length);
    return built ? settingsIn(built.source.parameters, kept) : kept;
  }
  return settingsIn(proposalsIn(assembly).flatMap(item => item.source.parameters), ASSIST_DEFAULTS);
}

/** The assembly keeping these as the wearer's figures and spring for its hand assist, as they are typed: a hand assist
 * already made then shows as needing an update, and the next one is made from them. */
export function withHandAssistSettings(assembly: AssemblyDocument, settings: HandAssistSettings): AssemblyDocument {
  return editDocument(assembly, draft => {
    draft.metadata = { ...draft.metadata, [SETTINGS]: { measurementId: assembly.measuredReference?.id, settings } };
  });
}

/** The settings as values the recipe reads, marked as the user's. */
function givenBy(settings: HandAssistSettings): GivenValues {
  return {
    'hand.stiffness': { value: settings.stiffnessNm, basis: 'edited' }, 'hand.grip': { value: settings.gripN, basis: 'edited' },
    'hand.wristRaise': { value: settings.wristRaiseDeg, basis: 'edited' }, 'hand.grasps': { value: settings.graspsPerDay, basis: 'edited' },
    'hand.spring': { value: settings.springItemId ? springLabel(settings.springItemId) : CHOSEN, basis: 'edited' },
  };
}

export interface PlacedPiece { instance: AssemblyInstance; part: PartDocument; place: HandAssistPlace; edited: boolean }
/** Whether a part was edited by hand since it was made: the cuff's shell standing in the forearm piece's place by the
 * cuff's own record. */
const editedByHand = (part: PartDocument): boolean => handAssistRecord(part) ? isHandAssistEdited(part) : isCuffEdited(part);
/** The components of a measurement's hand assist in an assembly. */
export function placedHandAssist(assembly: AssemblyDocument, measurementId: string, documents: readonly CadDocument[] = []): PlacedPiece[] {
  return assembly.instances.flatMap(instance => {
    const place = placeOf(instance);
    if (place?.measurementId !== measurementId) return [];
    const part = resolvePart(assembly, instance.reference);
    const edited = !isBought(part) && (editedByHand(part) || documents.some(document => document.kind === 'part' && document.id === part.id && editedByHand(document)));
    return [{ instance, part, place, edited }];
  });
}

/** The assembly with the hand assist waiting for review at these settings, in place of one still undecided. Groups
 * already accepted are left as they are. */
export function proposeHandAssist(assembly: AssemblyDocument, settings: HandAssistSettings): AssemblyDocument {
  const reference = assembly.measuredReference;
  const placedKeys = new Set(placedHandAssist(assembly, reference?.id ?? '').map(item => groupOfPlace(item.place)));
  const undecided = proposalsIn(assembly).filter(item => item.status !== 'accepted');
  const accepted = proposalsIn(assembly).filter(item => item.status === 'accepted');
  const groupId = identity();
  const added = handAssistRecipe.build(assembly, groupId, null, givenBy(settings))
    .filter(item => !placedKeys.has(item.id.slice(groupId.length + 1) as PieceGroup))
    .map(item => {
      // What an added group needs may already be in place, from an earlier request.
      const need = item.requires[0];
      if (!need) return item;
      const group = need.slice(groupId.length + 1) as PieceGroup;
      const earlier = accepted.find(proposal => proposal.id.endsWith(`:${group}`));
      return placedKeys.has(group) ? { ...item, requires: earlier ? [earlier.id] : [] } : item;
    });
  const kept = (assembly.proposals as Proposal[]).filter(item => !undecided.includes(item));
  return {
    ...assembly, metadata: { ...assembly.metadata, [SETTINGS]: { measurementId: reference?.id, groupId, settings } },
    proposals: [...kept, ...added] as AssemblyDocument['proposals'], revision: assembly.revision + 1, versionId: identity(),
  };
}

/** How the hand assist in an assembly stands against the hand, the cuff and the numbers. */
export interface HandAssistPlan {
  /** Components whose part changes. The cuff's shell is one while the forearm piece is not in place and the springs
   * are, or are missing and so made by an update: when the cuff was remade, the hand assist was made to an earlier
   * standard, or its springs were never made. The forearm piece takes the shell's component. */
  stale: PlacedPiece[];
  /** Of the stale and the obsolete, those edited by hand, which are kept unless the user says. */
  edited: PlacedPiece[];
  /** Components whose part stays but which sit somewhere else now, as when the hand's sizes change. */
  moved: PlacedPiece[];
  /** Components of pieces the hand assist no longer has, as an earlier standard's spring housing and its end cap. */
  obsolete: PlacedPiece[];
  /** Groups neither placed nor waiting for review. */
  missing: PieceGroup[];
  /** Kinds of piece this standard has that none of a placed group's components are, as the carriers and pulleys springs
   * made to an earlier standard did without. An update adds them. */
  added: PieceKind[];
}
export function handAssistPlan(assembly: AssemblyDocument, documents: readonly CadDocument[], settings: HandAssistSettings,
  worked: ReturnType<typeof assistFor> = assistFor(assembly, settings, documents)): HandAssistPlan {
  const { reference, layout, figures } = worked;
  const now = new Map<string, Piece>(pieces(layout, reference.id, figures.spring.itemId, () => newPart()).flatMap(piece => piece.places.map((_, i) => [`${piece.key}#${i}`, piece] as const)));
  const placedNow = placedHandAssist(assembly, reference.id, documents);
  const index = (item: PlacedPiece) => Number(item.place.key.split('#').at(-1));
  const stale = placedNow.filter(item => {
    const piece = now.get(item.place.key);
    if (!piece) return false;
    const bought = boughtItem(piece);
    return bought ? item.part.source.kind !== 'library' || item.part.source.itemId !== bought
      : handAssistRecord(item.part)?.drawn !== handAssistRecord(piece.part)?.drawn;
  });
  const there = new Set(placedNow.map(item => groupOfPlace(item.place)));
  const waiting = new Set(proposalsIn(assembly).filter(item => item.status === 'pending').map(item => item.id.split(':').at(-1) as PieceGroup));
  const missing = GROUPS.filter(group => !there.has(group) && !waiting.has(group));
  if ((there.has('springs') || missing.includes('springs')) && !placedNow.some(item => item.place.key === FOREARM_KEY)) {
    const shell = placedCuff(assembly, reference.id, documents).find(item => item.role === 'shell');
    if (shell) stale.push({ instance: shell.instance, part: shell.part, place: { measurementId: reference.id, key: FOREARM_KEY, frame: 'forearm', coil: null }, edited: shell.edited });
  }
  const obsolete = placedNow.filter(item => !now.has(item.place.key));
  const moved = placedNow.filter(item => {
    const piece = now.get(item.place.key);
    return piece && !stale.includes(item) && !samePose(item.instance, placed(layout, reference.id, piece, index(item), item.instance.id));
  });
  // Only a kind none of the group has: a component the user took out of a group stays out.
  const kinds = new Set(placedNow.map(item => kindOfPlace(item.place)));
  const added = [...new Set([...now.values()].filter(piece => there.has(piece.group) && !kinds.has(piece.kind)).map(piece => piece.kind))];
  return { stale, edited: [...stale, ...obsolete].filter(item => item.edited), moved, obsolete, missing, added };
}

/** Make the hand assist match the hand, the cuff and the numbers, in one step. A part edited by hand is left as it is
 * unless `replaceEdited`. A remade part keeps its component, moved to where the new layout puts it; the forearm piece
 * takes the cuff shell's component. */
export function updateHandAssist(assembly: AssemblyDocument, documents: readonly CadDocument[], settings: HandAssistSettings, replaceEdited = false): AssemblyDocument {
  const worked = assistFor(assembly, settings, documents);
  const { reference, layout, figures } = worked;
  const plan = handAssistPlan(assembly, documents, settings, worked);
  const fresh = pieces(layout, reference.id, figures.spring.itemId, () => newPart());
  const byKey = new Map<string, { piece: Piece; index: number }>(fresh.flatMap(piece => piece.places.map((_, i) => [`${piece.key}#${i}`, { piece, index: i }] as const)));
  const replaces = (item: PlacedPiece) => replaceEdited || !item.edited;
  const parts = [...assembly.parts];
  const added = new Set<string>();
  const use = (piece: Piece) => {
    if (!added.has(piece.key)) { parts.push(piece.part); added.add(piece.key); }
  };
  const gone = new Set(plan.obsolete.filter(replaces).map(item => item.instance.id));
  let instances = assembly.instances.filter(instance => !gone.has(instance.id)).map(instance => {
    const item = plan.stale.find(stale => stale.instance.id === instance.id);
    const moved = plan.moved.find(stale => stale.instance.id === instance.id);
    if (moved) {
      // Its own part stays, edited or not; only where it sits changes.
      const { piece, index } = byKey.get(moved.place.key)!;
      const next = placed(layout, reference.id, piece, index, instance.id);
      return { ...instance, positionMm: next.positionMm, rotationRad: next.rotationRad, metadata: next.metadata };
    }
    if (!item || !replaces(item)) return instance;
    const { piece, index } = byKey.get(item.place.key)!;
    use(piece);
    const next = placed(layout, reference.id, piece, index, instance.id);
    return handAssistRecord(item.part) ? { ...instance, reference: next.reference, positionMm: next.positionMm, rotationRad: next.rotationRad, metadata: next.metadata }
      : asForearmPiece(instance, next);
  });
  // The forearm piece takes the shell's component, so it is never added beside the shell, kept or replaced.
  const inShell = plan.stale.some(item => item.place.key === FOREARM_KEY);
  for (const piece of fresh.filter(item => (plan.missing.includes(item.group) || plan.added.includes(item.kind)) && !(inShell && item.key === 'forearm-piece'))) {
    use(piece);
    instances = [...instances, ...piece.places.map((_, i) => placed(layout, reference.id, piece, i, identity()))];
  }
  const used = new Set([...instances.map(instance => instance.reference.versionId), ...assembly.nodes.flatMap(node => node.part ? [node.part.versionId] : [])]);
  const replaced = new Set([...plan.stale.filter(replaces), ...plan.obsolete.filter(replaces)].map(item => item.part.versionId));
  return {
    ...assembly, instances, parts: parts.filter(part => used.has(part.versionId) || !replaced.has(part.versionId)),
    metadata: { ...assembly.metadata, [SETTINGS]: { measurementId: reference.id, settings } }, revision: assembly.revision + 1, versionId: identity(),
  };
}
