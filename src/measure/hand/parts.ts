/* The hand assist's parts, drawn from its layout (device.ts) for one hand and cuff, and the proposal that adds them to
 * an assembly that already holds the forearm cuff. Everything is ordinary geometry the user can edit; a part edited by
 * hand is replaced only if the user says so, as with the cuff.
 *
 * Each part is drawn along the bone, the hand piece or the arm it rides on, x toward the elbow and z toward the back of
 * the hand, resting on its own floor. Each component remembers which frame of the hand carries it, so the motion
 * simulation moves it with the wrist and the fingers. Nothing here is powered. See docs/hand-assist.md. */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { libraryPartDocument } from '../../library/part';
import {
  canonicalJson, identity, isBought, newPart, referenceTo, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type PartDocument, type PartFeature,
  type PrintSetup, type Proposal, type ProposalParameter, type SketchEntity, type SketchFeature, type SketchPoint,
} from '../../precision/documents';
import { editDocument } from '../../precision/documentFile';
import { digest } from '../../precision/exports';
import { matrixPose, poseMatrix } from '../../precision/mates';
import type { GivenValues, Recipe } from '../../precision/recipes';
import { arcFacing, AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import { CUFF_MATERIALS, cuffLayout, cuffSettingsOf, placedCuff } from '../cuff';
import { drawnAs, madeAs } from '../handEdits';
import { ASSIST_DEFAULTS, assistLayout, handAssist, settingsProblem, SKIN, SPRINGS, type AssistFigures, type HandAssistSettings } from './assist';
import { CABLE_ITEM_ID, frameOf, PIECE, poseAt, type DeviceLayout, type FrameName, type RingPlace } from './device';
import { FINGERS, fingerNames, handModel, handProblem, poseHand, type Digit, type Finger, type HandModel } from './handShape';

export const HAND_RECIPE = 'hand-assist';

/** Every kind of piece, each its own part. The springs are bought, from the library. */
export type PieceKind = 'guide-ring' | 'anchor-ring' | 'thumb-ring' | 'ring-lining' | 'hand-shell' | 'cable-cover' | 'hand-lining'
  | 'spring-housing' | 'end-cap' | 'coil-axle' | 'spring';
/** Which proposal adds a piece: rings, their linings, the back-of-hand piece, its lining, the springs at the cuff. */
export type PieceGroup = 'rings' | 'ring-linings' | 'hand-piece' | 'hand-lining' | 'springs';
const groupOf: Readonly<Record<PieceKind, PieceGroup>> = {
  'guide-ring': 'rings', 'anchor-ring': 'rings', 'thumb-ring': 'rings', 'ring-lining': 'ring-linings',
  'hand-shell': 'hand-piece', 'cable-cover': 'hand-piece', 'hand-lining': 'hand-lining',
  'spring-housing': 'springs', 'end-cap': 'springs', 'coil-axle': 'springs', spring: 'springs',
};
export const GROUPS: readonly PieceGroup[] = ['rings', 'ring-linings', 'hand-piece', 'hand-lining', 'springs'];

/** What the hand assist made of a part, kept on the part. */
export interface HandAssistRecord {
  measurementId: string;
  piece: Exclude<PieceKind, 'spring'>;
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
export const HAND_STANDARD_ID = 'HS-2';
export const isHandAssistEdited = (part: PartDocument): boolean => madeAs(part) !== handAssistRecord(part)?.made;
const drawnOf = (part: PartDocument): string => digest(canonicalJson([drawnAs(part), part.body?.color ?? null, part.material, part.manufacturing ?? null]));

/** Where a component of the hand assist rides, kept on the component. */
export interface HandAssistPlace {
  measurementId: string;
  /** The piece and which one: stable across remakes, so a remade part keeps its component. */
  key: string;
  frame: FrameName;
  /** The finger whose cable moves it, for a coil and its axle, which slide along their bore as the cable slackens. */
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
  const name = place.role === 'thumb' ? 'Thumb ring' : `${fingerNames[place.digit as Finger]}, ${place.role === 'guide' ? 'first' : 'middle'} ring`;
  return { name, features: [done, extrude(`${key}/ring`, 'Ring', done.id, place.lengthMm)], body: `${key}/ring`, color: COLORS.rigid, material: RIGID, manufacturing: standing };
}
/** Where a ring sits in its bone's frame. */
const ringAt = (place: RingPlace) => new Matrix4().makeTranslation(-(place.fromMm + place.lengthMm), 0, -place.outerMm / 2);

/** A ring's lining: a soft sleeve with a lip at the knuckle end that stops against the ring, and a bead at the other
 * that snaps past the ring's edge. A middle ring's lining runs on as a tongue over the middle knuckle, for the cable to
 * lie on. It prints standing on its bead with no support: the lip's underside is a cone within 40° of upright, which the
 * ring's edge seats on, and the tongue stands on the lip's top. */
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
    const reach = place.fromMm - PIECE.lipWidthMm + layout.knuckleMm[place.digit as Finger][1] * 1.7;
    const width = Math.min(8, 0.6 * place.bearingMm);
    const plane = `${key}/tongue-plane`;
    const strip = sketcher(`${key}/tongue-outline`, 'Tongue outline', plane);
    // From the lip's top, which it stands on, so nothing hangs under it.
    strip.polygon([[length, -width / 2], [length + reach, -width / 2], [length + reach, width / 2], [length, width / 2]]);
    const outline = strip.done();
    features.push(offsetPlane(plane, 'Tongue plane', datum(part, 'XY'), lift + ri), outline, extrude(`${key}/tongue`, 'Tongue', outline.id, PIECE.tongueMm));
  }
  const name = `${place.role === 'thumb' ? 'Thumb ring' : `${fingerNames[place.digit as Finger]}, ${place.role === 'guide' ? 'first' : 'middle'} ring`} lining`;
  return { name, features, body: `${key}/sleeve`, color: COLORS.lining, material: SOFT, manufacturing: standing };
}
const liningAt = (place: RingPlace) => new Matrix4().makeTranslation(-(place.fromMm + place.lengthMm) - PIECE.beadWidthMm, 0, -liningSizes(place).lipR);

/** The back-of-hand piece's sections, round the hand at the knuckles. */
const handRound = (layout: DeviceLayout): Round => ({ oval: layout.handPiece.oval, mirror: layout.ulnar, liftMm: layout.handPiece.liftMm });
const handOut = PIECE.handGapMm + PIECE.handWallMm;

/** The shell over the back of the hand and round its little-finger edge, with the keel under the heel of the hand that
 * holds the cables off the wrist. */
function shellShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const { handPiece } = layout, { keel } = handPiece, round = handRound(layout);
  const band = bandSketch(`${key}/section`, 'Shell section', datum(part, 'YZ'), round, handPiece.shellDeg, PIECE.handGapMm, handOut, 'round');
  const plane = `${key}/keel-plane`;
  const holes = FINGERS.map(finger => ({ center: at(round, keel.holesDeg[finger], keel.holeOutMm), diameterMm: PIECE.eyeletHoleMm }));
  const keelSketch = bandSketch(`${key}/keel-section`, 'Keel section', plane, round, keel.spanDeg, handOut - 0.6, handOut + keel.heightMm, 'square', holes);
  return {
    name: 'Back-of-hand shell', body: `${key}/shell`, color: COLORS.rigid, material: RIGID, manufacturing: standing,
    features: [
      band, extrude(`${key}/shell`, 'Shell', band.id, handPiece.lengthMm),
      offsetPlane(plane, 'Keel plane', datum(part, 'YZ'), handPiece.lengthMm - keel.lengthMm), keelSketch, extrude(`${key}/keel`, 'Keel', keelSketch.id, keel.lengthMm),
    ],
  };
}

/** The cover over the cable channel: a curved roof on two feet, open at both ends for the cables. */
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
  return { name: 'Cable cover', features: [section, extrude(`${key}/cover`, 'Cover', section.id, handPiece.coverToMm)], body: `${key}/cover`, color: COLORS.cover, material: RIGID, manufacturing: standing };
}

/** Where the lining's top is across the hand, `u` from the middle toward the little finger: the direction it faces. */
function topDirection(oval: Oval, u: number): number {
  let low = 2, high = 178;
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    if (ovalPoint(oval, middle * DEG)[0] > u) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/** The soft lining inside the shell, with a tongue over each knuckle for the cable to lie on. */
function handLiningShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const { handPiece, model } = layout, round = handRound(layout);
  const band = bandSketch(`${key}/section`, 'Lining section', datum(part, 'YZ'), round, handPiece.shellDeg, 0, PIECE.handGapMm, 'round');
  const features: PartFeature[] = [band, extrude(`${key}/lining`, 'Lining', band.id, handPiece.lengthMm)];
  const toPiece = new Matrix4().makeRotationZ(handPiece.turnRad).setPosition(handPiece.originX, 0, AXIS_HEIGHT_MM).invert();
  for (const finger of FINGERS) {
    const knuckle = model.fingers[finger].knuckle.clone().applyMatrix4(toPiece);
    const u = layout.ulnar * knuckle.y, width = Math.min(10, 0.6 * model.fingers[finger].segments[0].widthMm);
    // From the middle of the lining up to where the cable lies, as far over the knuckle as the cable wraps it.
    const bottom = at(round, topDirection(handPiece.oval, u), PIECE.handGapMm / 2)[1];
    const topZ = knuckle.z + layout.knuckleMm[finger][0] + handPiece.liftMm;
    const reach = knuckle.x - layout.knuckleMm[finger][0] * 1.3;
    const plane = `${key}/${finger}-plane`;
    const strip = sketcher(`${key}/${finger}-outline`, `${fingerNames[finger]} tongue outline`, plane);
    strip.polygon([[reach, knuckle.y - width / 2], [4, knuckle.y - width / 2], [4, knuckle.y + width / 2], [reach, knuckle.y + width / 2]]);
    const outline = strip.done();
    features.push(offsetPlane(plane, `${fingerNames[finger]} tongue plane`, datum(part, 'XY'), bottom), outline,
      extrude(`${key}/${finger}-tongue`, `${fingerNames[finger]} tongue`, outline.id, Math.max(PIECE.tongueMm, topZ - bottom)));
  }
  return { name: 'Back-of-hand lining', features, body: `${key}/lining`, color: COLORS.lining, material: SOFT, manufacturing: standing };
}
const handPieceAt = (layout: DeviceLayout) =>
  new Matrix4().makeRotationZ(layout.handPiece.turnRad).setPosition(layout.handPiece.originX, 0, AXIS_HEIGHT_MM).multiply(new Matrix4().makeTranslation(0, 0, -layout.handPiece.liftMm));

/** The spring housing on the cuff, a bore for each finger's coil, and its end cap with an eyelet for each cable. */
const housingRound = (layout: DeviceLayout): Round => ({ oval: layout.housing.oval, mirror: layout.ulnar, liftMm: housingLift(layout) });
const housingOuter = (layout: DeviceLayout) => layout.housing.boreOutMm + layout.housing.boreMm / 2 + PIECE.housingWallMm;
const housingLift = (layout: DeviceLayout) => layout.housing.oval.halfDepth + housingOuter(layout);
function housingShape(part: PartDocument, layout: DeviceLayout, key: string, cap: boolean): Drawn {
  const { housing } = layout, round = housingRound(layout);
  const holes = FINGERS.map(finger => ({ center: at(round, housing.bores[finger], housing.boreOutMm), diameterMm: cap ? layout.cableMm + 1 : housing.boreMm }));
  const section = bandSketch(`${key}/section`, cap ? 'Cap section' : 'Housing section', datum(part, 'YZ'), round, housing.spanDeg, housing.onMm, housingOuter(layout), 'square', holes);
  const body = `${key}/${cap ? 'cap' : 'housing'}`;
  return {
    name: cap ? 'Housing end cap' : 'Spring housing', body, color: COLORS.rigid, material: RIGID, manufacturing: standing,
    features: [section, extrude(body, cap ? 'Cap' : 'Housing', section.id, cap ? PIECE.capMm : housing.lengthMm)],
  };
}
const housingAt = (layout: DeviceLayout, cap: boolean) =>
  new Matrix4().makeTranslation(layout.housing.fromMm + (cap ? 0 : PIECE.capMm), 0, AXIS_HEIGHT_MM - housingLift(layout));

/** The pin a coil turns on: the cable is tied round it, either side of the coil. */
const axleLength = (layout: DeviceLayout) => layout.coil.widthMm + 2;
function axleShape(part: PartDocument, layout: DeviceLayout, key: string): Drawn {
  const sketch = sketcher(`${key}/outline`, 'Axle outline', datum(part, 'XY'));
  sketch.circle([0, 0], layout.coil.insideMm - PIECE.axleClearMm);
  const done = sketch.done();
  return { name: 'Coil axle', features: [done, extrude(`${key}/axle`, 'Axle', done.id, axleLength(layout))], body: `${key}/axle`, color: COLORS.rigid, material: RIGID, manufacturing: flat };
}
/** A coil's middle at rest against the cap, its axis across its bore, in arm coordinates; `widthMm` long along z. */
function coilAt(layout: DeviceLayout, finger: Finger, widthMm: number): Matrix4 {
  const { housing } = layout, direction = housing.bores[finger] * DEG;
  const [u, v] = ovalPoint(housing.oval, direction, housing.boreOutMm);
  const middle = new Vector3(housing.fromMm + PIECE.capMm + layout.coil.outsideMm / 2, layout.ulnar * u, AXIS_HEIGHT_MM + v);
  const across = new Vector3(0, layout.ulnar * -Math.sin(direction), Math.cos(direction)).normalize();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), across);
  return new Matrix4().compose(middle, turn, new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(0, 0, -widthMm / 2));
}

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
  const add = (key: string, kind: Exclude<PieceKind, 'spring'>, digit: Digit | null, lines: HandAssistRecord['lines'], shape: (part: PartDocument, key: string) => Drawn,
    places: Piece['places']) => {
    const blank = blankFor(key);
    const part = filled(blank, shape(blank, key), { measurementId, piece: kind, digit, lines });
    list.push({ key, kind, group: groupOf[kind], digit, lines, part, places: places.map(place => ({ ...place, name: place.name || part.name })) });
  };
  for (const place of layout.rings) {
    const frame: FrameName = `${place.digit}:${place.segment}`;
    const kind = place.role === 'thumb' ? 'thumb-ring' : place.role === 'guide' ? 'guide-ring' : 'anchor-ring';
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
  add('spring-housing', 'spring-housing', null, null, (part, key) => housingShape(part, layout, key, false), [{ frame: 'forearm', local: housingAt(layout, false), coil: null, name: '' }]);
  add('end-cap', 'end-cap', null, null, (part, key) => housingShape(part, layout, key, true), [{ frame: 'forearm', local: housingAt(layout, true), coil: null, name: '' }]);
  add('coil-axle', 'coil-axle', null, null, (part, key) => axleShape(part, layout, key),
    FINGERS.map(finger => ({ frame: 'forearm' as const, local: coilAt(layout, finger, axleLength(layout)), coil: finger, name: `Coil axle, ${fingerNames[finger].toLowerCase()}` })));
  const bought = libraryPartDocument(spring);
  const width = SPRINGS.find(item => item.itemId === spring)!.coil.widthMm;
  list.push({
    key: 'spring', kind: 'spring', group: 'springs', digit: null, lines: null, part: bought,
    places: FINGERS.map(finger => ({ frame: 'forearm' as const, local: coilAt(layout, finger, width), coil: finger, name: `${bought.name}, ${fingerNames[finger].toLowerCase()}` })),
  });
  return list;
}

/** What the hand assist is made of for a layout, piece by piece: its key, kind and group, what it is called, how
 * many are worn and how it is drawn. Nothing is placed: this is what a proposal would add. */
export interface PieceSummary { key: string; kind: PieceKind; group: PieceGroup; digit: Digit | null; name: string; count: number; drawn: string; part: PartDocument }
export function pieceSummary(layout: DeviceLayout, springItemId: string, measurementId = 'standard'): PieceSummary[] {
  return pieces(layout, measurementId, springItemId, key => blankPart(`standard:${key}`)).map(piece => ({
    key: piece.key, kind: piece.kind, group: piece.group, digit: piece.digit, name: piece.part.name, count: piece.places.length,
    drawn: piece.kind === 'spring' ? springItemId : handAssistRecord(piece.part)!.drawn, part: piece.part,
  }));
}

/** A component at the rest pose: wrist level, fingers straight, the coils against the cap. */
function placed(layout: DeviceLayout, measurementId: string, piece: Piece, index: number, id: string): AssemblyInstance {
  const place = piece.places[index]!;
  const rest = poseHand(layout.model, poseAt(layout.model, 0, 0));
  const world = frameOf(rest, place.frame).clone().multiply(place.local);
  const metadata = { [RECORD]: { measurementId, key: `${piece.key}#${index}`, frame: place.frame, coil: place.coil } satisfies HandAssistPlace };
  return { id, name: place.name, reference: referenceTo(piece.part), ...matrixPose(world), grounded: true, metadata };
}

/** Whether two components sit in the same place, to a thousandth of a millimetre: compared as transforms, so two ways
 * of writing one turn are the same. */
function samePose(a: AssemblyInstance, b: AssemblyInstance): boolean {
  const [x, y] = [poseMatrix(a).elements, poseMatrix(b).elements];
  return x.every((value, i) => Math.abs(value - y[i]!) < (i >= 12 ? 1e-3 : 1e-6));
}

/** Where a component is at a pose of the hand, as a transform. */
export function posedMatrix(model: HandModel, instance: AssemblyInstance, posed: ReturnType<typeof poseHand>, slideMm: (finger: Finger) => number): Matrix4 {
  const place = placeOf(instance);
  const saved = poseMatrix(instance);
  if (!place) return saved;
  const rest = frameOf(poseHand(model, poseAt(model, 0, 0)), place.frame);
  const slide = place.coil ? new Matrix4().makeTranslation(slideMm(place.coil), 0, 0) : new Matrix4();
  return frameOf(posed, place.frame).clone().multiply(slide).multiply(rest.clone().invert()).multiply(saved);
}

/* ---- The proposal ---- */

/** The numbers of a proposal, and where each came from. */
function read(given: GivenValues) {
  const list: ProposalParameter[] = [];
  const number = (name: string, label: string, fallback: number, unit: 'mm' | null): number => {
    const chosen = given[`hand.${name}`];
    const typed = chosen?.value ?? fallback;
    list.push({ name: `hand.${name}`, label, value: typed, unit, basis: chosen?.basis ?? 'defaulted' });
    const value = typeof typed === 'string' && !typed.trim() ? Number.NaN : Number(typed);
    if (!Number.isFinite(value)) throw Error(`${label} must be a number.`);
    return value;
  };
  const openPullN = number('openPull', 'Pull that straightens a finger, N', ASSIST_DEFAULTS.openPullN, null);
  const wristEffortNm = number('wristEffort', 'Comfortable wrist lift, N·m', ASSIST_DEFAULTS.wristEffortNm, null);
  const wristRaiseDeg = number('wristRaise', 'Comfortable wrist raise, degrees', ASSIST_DEFAULTS.wristRaiseDeg, null);
  const graspsPerDay = number('grasps', 'Grasps a day', ASSIST_DEFAULTS.graspsPerDay, null);
  const springName = given['hand.spring']?.value;
  list.push({ name: 'hand.spring', label: 'Spring', value: springName ?? CHOSEN, unit: null, basis: given['hand.spring']?.basis ?? 'defaulted' });
  const springItemId = springName === undefined || springName === CHOSEN ? null : SPRINGS.find(item => springLabel(item.itemId) === springName)?.itemId;
  if (springItemId === undefined) throw Error(`Spring must be one of ${[CHOSEN, ...SPRINGS.map(item => springLabel(item.itemId))].join(', ')}.`);
  const settings: HandAssistSettings = { openPullN, wristEffortNm, wristRaiseDeg, graspsPerDay, springItemId };
  const problem = settingsProblem(settings);
  if (problem) throw Error(problem);
  return { settings, list };
}
/** The spring choices as the review form lists them. */
export const CHOSEN = 'Chosen by the design';
export const springLabel = (itemId: string): string => {
  const spring = SPRINGS.find(item => item.itemId === itemId)!;
  return `${spring.forceN} N constant-force spring`;
};
export const springChoices = (): string[] => [CHOSEN, ...SPRINGS.map(item => springLabel(item.itemId))];

/** What the assist is worn with: the cuff of this measurement, accepted, and the hand's sizes. */
export function wornWith(assembly: AssemblyDocument, documents: readonly CadDocument[] = []) {
  const reference = assembly.measuredReference;
  if (!reference) throw Error('A hand assist is proposed on an assembly with a measured arm.');
  const problem = handProblem(reference.hand);
  if (problem) throw Error(problem);
  const cuff = placedCuff(assembly, reference.id, documents);
  if (!cuff.some(item => item.role === 'shell')) throw Error('Accept the forearm cuff first: the springs sit on its shell.');
  const settings = cuffSettingsOf(assembly, cuff);
  const model = handModel({ lengthMm: reference.hand!.lengthMm!, breadthMm: reference.hand!.breadthMm! }, reference);
  return { reference, model, cuff: { layout: cuffLayout(reference, settings), settings } };
}

/** The figures for an assembly's hand and cuff at these settings. */
export function assistFor(assembly: AssemblyDocument, settings: HandAssistSettings, documents: readonly CadDocument[] = []) {
  const { reference, model, cuff } = wornWith(assembly, documents);
  return { reference, ...handAssist(model, cuff, settings) };
}

/** Where the assist's pieces and cables sit at these settings, without its figures. */
export function assistLayoutFor(assembly: AssemblyDocument, settings: HandAssistSettings, documents: readonly CadDocument[] = []) {
  const { reference, model, cuff } = wornWith(assembly, documents);
  return { reference, layout: assistLayout(model, cuff, settings) };
}

export const groupTitles: Readonly<Record<PieceGroup, string>> = {
  rings: 'Finger rings', 'ring-linings': 'Finger ring linings', 'hand-piece': 'Back-of-hand piece and cable cover',
  'hand-lining': 'Back-of-hand lining', springs: 'Spring housing and constant-force springs',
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
  'Every lining comes out: a finger ring’s lining pushes out from the bead end, the back-of-hand lining peels off its hook-and-loop dots, and the cuff’s liner lifts out through the open top.',
  'Wash the linings by hand in warm water with mild soap after each day’s wear, rinse well and let them dry fully before wearing them again. Keep a second set to wear while one dries.',
  'Replace a lining that cracks, stays smelly after washing, loses its snap or leaves the skin red: with daily wear, plan on about every 3 months. This is a starting guide, not a clinical figure.',
] as const;

/** Why a group is drawn as it is, as its proposal says. */
export function rationale(group: PieceGroup, layout: DeviceLayout, figures: AssistFigures, settings: HandAssistSettings): string[] {
  const failed = figures.checks.filter(check => !check.pass);
  const summary = failed.length ? `${failed.length} of ${figures.checks.length} checks fail: ${failed.map(check => check.label.toLowerCase()).join('; ')}. The hand assist section says why.`
    : `All ${figures.checks.length} checks pass.`;
  const grams = liningGrams(layout);
  const common = [summary, 'Nothing is powered: there is no motor and no battery.', 'Not a medical device. A clinician must check it before anyone wears it.'];
  const cables = figures.fingers.map(item => `${fingerNames[item.finger].toLowerCase()} ${mm(item.cutMm)}`).join(', ');
  switch (group) {
    case 'rings': return [
      'A ring on the first bone of each finger with an eyelet the cable runs through, and a ring on the middle bone that the cable is tied to. Each first ring sits past the web between fingers, at its own place along the bone, so neighbouring first rings stay apart through the cup grab.',
      `Each ring is ${mm(PIECE.ringWallMm)} thick round a ${mm(PIECE.linerMm)} lining, with ${mm(PIECE.easeMm)} of ease so the lining slides in. A thumb ring holds the thumb out of the way, strapped to the back-of-hand piece with hook-and-loop.`,
      'They print standing on end, with no support.', ...common,
    ];
    case 'ring-linings': return [
      `A soft TPU sleeve in every ring, ${mm(PIECE.linerMm)} thick: a lip at the knuckle end stops it against the ring, and a bead at the other end snaps past the ring’s edge to hold it in. A middle ring’s lining runs on over the middle knuckle as a tongue, so the cable never lies on skin. They print standing on the bead, with no support: the lip’s underside is a cone the ring’s edge seats on.`,
      `About ${grams.rings.toFixed(0)} g of TPU for all nine: a few cents at a typical $20 to $30 a kilogram of filament, so a lining is cheap to reprint rather than wash.`,
      ...LINING_CARE.slice(0, 1), ...LINING_CARE.slice(1), ...common,
    ];
    case 'hand-piece': return [
      `A shell over the back of the hand and round its little-finger edge, ending on the line of the knuckles, ${mm(layout.handPiece.lengthMm)} long. The cables run from the finger rings over the knuckles into the channel under its cover, round the little-finger edge, out through the keel under the heel of the hand, across the palm side of the wrist and into the spring housing on the cuff.`,
      `Raising the wrist stretches the palm side of the wrist, so it pulls the cables through and straightens the fingers; lowering it gives the cables back, and the fingers close on their own. The keel, ${mm(layout.handPiece.keel.heightMm)} deep, holds the cables away from the wrist’s axis so ${figures.perDegreeMm[0].toFixed(2)} to ${figures.perDegreeMm[1].toFixed(2)} mm of cable moves per degree of wrist.`,
      'The cover snaps over the channel after the cables are laid in, so a cable can be replaced. Both print standing on end: the cover with no support, the curved shell with support where the printing check marks overhangs, as the cuff does.',
      `Cables: cut four lengths of the library’s HMPE cable (${CABLE_ITEM_ID}): ${cables}, with ${mm(40)} at each end for the splices.`,
      ...common,
    ];
    case 'hand-lining': return [
      `A soft TPU lining under the shell, ${mm(PIECE.handGapMm)} thick, held by hook-and-loop dots, with a tongue over each knuckle that the cable lies on. It prints standing on end, with support where the printing check marks overhangs.`,
      `About ${grams.hand.toFixed(0)} g of TPU: well under a dollar to reprint.`,
      ...LINING_CARE, ...common,
    ];
    case 'springs': return [
      `A bore for each finger’s coil in a housing on the underside of the cuff, toward the little finger. Each ${figures.spring.forceN} N constant-force spring turns on an axle the cable is tied to; its strip clips over the far end of the housing. Pulled taut, the coil rests on the end cap, so the wrist pulls the cable directly; slack, the coil rolls back and takes it up.`,
      `${figures.chosen ? 'Chosen by the design: the strongest spring whose pull at rest the fingers and the skin take.' : 'Chosen by you.'} It keeps each cable taut with about ${Math.max(...figures.fingers.map(item => item.steadyN[0])).toFixed(2)} N at the finger, against ${SKIN.fingerN.toFixed(2)} N (200 g) for a steady pull.`,
      `Each coil can travel ${mm(layout.housing.travelMm)}. It lasts ${figures.spring.cycles.toLocaleString('en-US')} cycles: about ${figures.springMonths.toFixed(0)} months at ${settings.graspsPerDay} grasps a day. They clip on, so replacing one takes a minute.`,
      'The housing is bonded to the cuff shell, its end cap screwed on after the coils go in.', ...common,
    ];
  }
}

/** Build the proposals for an assembly: one per group, each adding its parts and their components. */
export const handAssistRecipe: Recipe = {
  id: HAND_RECIPE,
  version: 1,
  label: 'Hand assist',
  summary: 'Finger rings, their linings, a back-of-hand piece and a spring housing on the cuff: the wrist’s own motion opens and closes the hand.',
  target: 'assembly',
  documentName: 'Hand assist',
  read: () => ({}),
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
    return GROUPS.map((group): Proposal => {
      const inGroup = all.filter(piece => piece.group === group);
      const changes = inGroup.flatMap(piece => [
        { collection: 'parts' as const, before: null, after: piece.part },
        ...piece.places.map((_, i) => ({ collection: 'instances' as const, before: null, after: placed(layout, reference.id, piece, i, `${groupId}:${piece.key}#${i}-instance`) })),
      ]);
      return {
        id: ids[group], title: groupTitles[group], status: 'pending', requires: needs[group] ? [ids[needs[group]!]] : [],
        rationale: rationale(group, layout, figures, settings),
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
/** The numbers the hand assist in an assembly was last made from, or the starting ones. */
export function handAssistSettingsOf(assembly: AssemblyDocument): HandAssistSettings {
  const saved = assembly.metadata[SETTINGS] as { measurementId?: string; groupId?: string; settings?: Partial<HandAssistSettings> } | undefined;
  const settingsIn = (parameters: readonly ProposalParameter[], fallback: HandAssistSettings): HandAssistSettings => {
    try {
      return read(Object.fromEntries(parameters.flatMap(({ name, value, basis }) => basis === 'defaulted' ? [] : [[name, { value, basis }]]))).settings;
    } catch {
      return fallback;
    }
  };
  if (saved?.measurementId === assembly.measuredReference?.id && saved?.settings) {
    const kept = { ...ASSIST_DEFAULTS, ...saved.settings };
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
    'hand.openPull': { value: settings.openPullN, basis: 'edited' }, 'hand.wristEffort': { value: settings.wristEffortNm, basis: 'edited' },
    'hand.wristRaise': { value: settings.wristRaiseDeg, basis: 'edited' }, 'hand.grasps': { value: settings.graspsPerDay, basis: 'edited' },
    'hand.spring': { value: settings.springItemId ? springLabel(settings.springItemId) : CHOSEN, basis: 'edited' },
  };
}

export interface PlacedPiece { instance: AssemblyInstance; part: PartDocument; place: HandAssistPlace; edited: boolean }
/** The components of a measurement's hand assist in an assembly. */
export function placedHandAssist(assembly: AssemblyDocument, measurementId: string, documents: readonly CadDocument[] = []): PlacedPiece[] {
  return assembly.instances.flatMap(instance => {
    const place = placeOf(instance);
    if (place?.measurementId !== measurementId) return [];
    const part = resolvePart(assembly, instance.reference);
    const edited = !isBought(part) && (isHandAssistEdited(part) || documents.some(document => document.kind === 'part' && document.id === part.id && isHandAssistEdited(document)));
    return [{ instance, part, place, edited }];
  });
}

/** The assembly with the hand assist waiting for review at these settings, in place of one still undecided. Groups
 * already accepted are left as they are. */
export function proposeHandAssist(assembly: AssemblyDocument, settings: HandAssistSettings): AssemblyDocument {
  const reference = assembly.measuredReference;
  const placedKeys = new Set(placedHandAssist(assembly, reference?.id ?? '').map(item => groupOf[item.place.key.split(/[:#]/)[0] as PieceKind]));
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
  /** Components whose part changes. */
  stale: PlacedPiece[];
  /** Of the stale, those edited by hand, which are kept unless the user says. */
  edited: PlacedPiece[];
  /** Components whose part stays but which sit somewhere else now, as when the hand's sizes change. */
  moved: PlacedPiece[];
  /** Groups neither placed nor waiting for review. */
  missing: PieceGroup[];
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
    return piece.kind === 'spring' ? item.part.source.kind !== 'library' || item.part.source.itemId !== figures.spring.itemId
      : handAssistRecord(item.part)?.drawn !== handAssistRecord(piece.part)?.drawn;
  });
  const waiting = new Set(proposalsIn(assembly).filter(item => item.status === 'pending').map(item => item.id.split(':').at(-1) as PieceGroup));
  const there = new Set(placedNow.map(item => groupOf[item.place.key.split(/[:#]/)[0] as PieceKind]));
  const moved = placedNow.filter(item => {
    const piece = now.get(item.place.key);
    return piece && !stale.includes(item) && !samePose(item.instance, placed(layout, reference.id, piece, index(item), item.instance.id));
  });
  return { stale, edited: stale.filter(item => item.edited), moved, missing: GROUPS.filter(group => !there.has(group) && !waiting.has(group)) };
}

/** Make the hand assist match the hand, the cuff and the numbers, in one step. A part edited by hand is left as it is
 * unless `replaceEdited`. A remade part keeps its component, moved to where the new layout puts it. */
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
  let instances = assembly.instances.map(instance => {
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
    return { ...instance, reference: next.reference, positionMm: next.positionMm, rotationRad: next.rotationRad, metadata: next.metadata };
  });
  for (const piece of fresh.filter(item => plan.missing.includes(item.group))) {
    use(piece);
    instances = [...instances, ...piece.places.map((_, i) => placed(layout, reference.id, piece, i, identity()))];
  }
  const used = new Set([...instances.map(instance => instance.reference.versionId), ...assembly.nodes.flatMap(node => node.part ? [node.part.versionId] : [])]);
  const replaced = new Set(plan.stale.filter(replaces).map(item => item.part.versionId));
  return {
    ...assembly, instances, parts: parts.filter(part => used.has(part.versionId) || !replaced.has(part.versionId)),
    metadata: { ...assembly.metadata, [SETTINGS]: { measurementId: reference.id, settings } }, revision: assembly.revision + 1, versionId: identity(),
  };
}

