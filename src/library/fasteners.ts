/* Standard-first proposals for the review queue. On an assembly: screws, washers and
 * nuts from the library for the clearance holes its custom parts have. On a part: a
 * standard size for a hole that is close to one. Nothing here is applied without
 * review. Joints are sized for load separately, in sizing.ts. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { faceKey, fromFaceUV, madeBy, unsplit } from '../kernel/references';
import type { KernelFace, KernelSolid } from '../kernel/types';
import { needsKernel, solidFeature, sweptExtent, type Extent } from '../precision/partSolid';
import { profileEntities } from '../precision/sketchGeometry';
import { editDocument } from '../precision/documentFile';
import {
  identity, isInsertHole, isPinHole, isRivetHole, isScrewHole, isSpringHole, referenceTo, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type CadDocument, type PartChange,
  type FaceReference, type HoleStandard, type Metadata, type PartDocument, type PartFeature, type PinHoleStandard, type PinReference, type Proposal, type RivetHoleStandard, type RivetReference, type ScrewHoleStandard, type ScrewReference, type SealGrooveFeature, type InsertHoleStandard, type SketchFeature, type ThreadFeature, isStandardPart, isBoss } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Vec3 } from '../precision/model';
import { framePoint, planeFramesOf, planeKeyOf } from '../precision/planes';
import { threadOn } from '../precision/threads';
import { WIRE_PASSAGE } from '../precision/wirePassage';
import { itemById, items, type LibraryItem } from './catalog';
import { clearanceThread, holeFor, holeSize, holeSizes, tappingThread } from './holeSizes';
import { libraryPartDocument } from './part';
import { fittingOfItemId, insertSize, rivetGrips, rivetLengths, rivetName, rivetSize, springSeriesInfo } from './fittingStandards';
import { pinDesignation, pinDims, pinHoleClass, pinFitText, pinLengths, pinTypeName } from './pinStandards';
import { grooveSpan, wholeWalls, type GrooveSpan } from './seals';
import {
  designationOfKey, fitLabels, followsHole, followsStandard, isThreadedFit, referenceFor, referenceItemId, referenceName, referenceProblem, lengthsFor, lengthText, nutItemId, pinItemId, pinOfItemId, screwDims, screwItemId, screwOfItemId, seatMade, seriesOf, threadKey, washerItemId, type SeatDims,
} from './standards';
import { itemFor } from './view';

export const FASTENER_RECIPE = 'standard-fasteners';

/** What a screw or pin of a fastened joint remembers, on its component's metadata: the washer and nut that go
 * with a screw, and the hole it passes through or threads into in every part the joint holds. The washer and
 * nut name their screw. A pin takes neither. */
export const JOINT = 'joint';
export const JOINT_OF = 'jointOf';
export interface JointMemory { hardware: string[]; holes: { instanceId: string; ref: HoleRef }[] }

/** Whether a part is a screw, nut, washer, pin, insert, rivet or spring: one from the standard library, or a standard one modeled as its own part. */
export const isFastenerPart = (part: PartDocument): boolean =>
  ['screw', 'nut', 'washer', 'pin', 'insert', 'rivet', 'spring'].includes(itemFor(part)?.category ?? (part.source.kind === 'library' ? itemById(part.source.itemId)?.category : undefined) ?? '');

export const HOLE_RECIPE = 'standard-holes';

/** Where a hole is made in its part, which stays the same when the hole is resized or the part is revised. */
export type HoleRef =
  | { kind: 'circle'; sketchId: string; entityId: string }
  | { kind: 'cut'; featureId: string }
  /** `span` tells apart the walls one hole feature drills: both ears of a clevis, or a pattern's copies. */
  | { kind: 'hole'; featureId: string; span?: number };
export const holeKey = (ref: HoleRef): string =>
  ref.kind === 'circle' ? `circle:${ref.sketchId}:${ref.entityId}` : `${ref.kind}:${ref.featureId}${ref.kind === 'hole' && ref.span ? `:${ref.span}` : ''}`;

/** A round hole of one part, in its own coordinates: from `from`, `lengthMm` along `axis`.
 * `standard` is the screw or pin the hole is made for, while the hole is still the size it says. `threads` is where it is
 * threaded, measured from `from`, by the thread features on it or the screw it is tapped for.
 * `seat` is the counterbore or countersink its head sits in, with where its mouth is, measured the same way: two
 * mouths where a mirrored copy gives the other end one too.
 * A countersink is part of the hole's length, since a countersunk head is inside it; a counterbore is not,
 * since a head sits on its floor.
 * `built` is each piece of its wall in the finished solid, measured the same way, when that is known: a recess or slot cut
 * around a sketched hole leaves less of it. Read from the solid, a hole runs out to the mouth of a chamfer or fillet on
 * its rim, which is not part of its wall: what goes through a part is its length, and what bears or threads is `built`.
 * `bore` is shared by the walls that one hole feature, or one copy a pattern makes of it, goes through. */
export interface Hole { from: Vec3; axis: Vec3; lengthMm: number; diameterMm: number; ref: HoleRef; bore?: string; standard?: HoleStandard; threads?: { designation: string; fromMm: number; toMm: number }[]; seat?: SeatDims & { atMm: number[] }; built?: { fromMm: number; toMm: number }[]; open?: Opening }
/** Which way along a hole's axis it was drilled from, and whether it ends in a floor. Read for hole features, and for blind cuts. */
export interface Opening { mouth: 1 | -1; blind: boolean }
/** `seatEnds` are the ends of the wall its hole's seat is at, and `mouths` how far a blend of its rim runs past each end. */
type Wall = Pick<Hole, 'from' | 'axis' | 'lengthMm'> & { faces: string[]; seatEnds: ('low' | 'high')[]; mouths: Mouths };
type Mouths = [low: number, high: number];
/** A piece of a hole's wall along its axis, with how far the blends of its rim reach at each end. */
interface WallPiece { low: number; high: number; from: number; to: number }

/** The screw or pin a hole feature is made for, while its diameter still follows it. */
export const holeStandard = (feature: PartFeature): HoleStandard | undefined =>
  feature.kind === 'hole' && feature.standard && followsStandard(feature.diameterMm, feature.standard) ? feature.standard : undefined;

/** The seat of a hole feature, while it is still the hole its screw asks for. */
export const holeSeat = (feature: PartFeature): SeatDims | undefined =>
  feature.kind === 'hole' ? seatMade(feature.diameterMm, feature.standard) : undefined;
/** A hole read as far as its straight bore, with the seat at each of `ends` added. `high` is the far end along the axis. */
function seated<T extends Pick<Hole, 'from' | 'axis' | 'lengthMm'>>(hole: T, seat: SeatDims, ends: Wall['seatEnds']): T & { seat: NonNullable<Hole['seat']> } {
  const sunk = seat.kind === 'countersink' ? seat.depthMm : 0;
  const lengthMm = hole.lengthMm + sunk * ends.length;
  const from = ends.includes('low') ? unit(hole.from, hole.axis, -sunk) : hole.from;
  const atMm = ends.map(end => end === 'high' ? lengthMm + seat.depthMm - sunk : sunk - seat.depthMm);
  return { ...hole, from, lengthMm, seat: { ...seat, atMm } };
}

/** The round face a hole is made with. A pattern names its copies after it. */
function wallFace(part: PartDocument, ref: HoleRef): FaceReference {
  if (ref.kind === 'hole') return { featureId: ref.featureId, face: 'wall' };
  if (ref.kind === 'circle') return { featureId: part.body!.featureId, face: `side:${ref.entityId}` };
  const cut = part.features.find(item => item.id === ref.featureId);
  const sketch = part.features.find((item): item is SketchFeature => item.kind === 'sketch' && cut?.kind === 'cut' && item.id === cut.sketchId);
  return { featureId: ref.featureId, face: `side:${sketch && profileEntities(sketch)[0].id}` };
}
/** The thread features on these holes and on a pattern's copies of them. */
export const threadsOn = (part: PartDocument, refs: HoleRef[]): ThreadFeature[] => {
  const walls = refs.map(ref => wallFace(part, ref));
  return part.features.filter((item): item is ThreadFeature => item.kind === 'thread' && walls.some(wall => madeBy(item.face, wall.face, wall.featureId)));
};
/** What one wall of a hole is made for. Thread features say what it is, over a screw it was drilled for, and
 * each runs along all the walls of its face, so one that is cut short may not reach this one. */
function madeFor(part: PartDocument, wall: Wall, walls: Wall[], standard?: HoleStandard, open?: Opening): Pick<Hole, 'standard' | 'threads'> {
  const own = isScrewHole(standard) && isThreadedFit(standard.fit) ? { designation: standard.thread, fromMm: 0, toMm: wall.lengthMm }
    : isInsertHole(standard) ? insertThread(standard, wall, open) : undefined;
  const features = part.features.filter((item): item is ThreadFeature => item.kind === 'thread' && wall.faces.includes(unsplit(faceKey(item.face))));
  if (!features.length) return { ...standard && { standard }, ...own && { threads: [own] } };
  const along = (point: Vec3) => dot(point, wall.axis) - dot(wall.from, wall.axis);
  const threads: NonNullable<Hole['threads']> = [];
  for (const span of features.map(feature => {
    const run = walls.filter(item => item.faces.includes(unsplit(faceKey(feature.face))));
    const mark = threadOn({
      point: wall.from, direction: wall.axis, radiusMm: 0, internal: true,
      fromMm: Math.min(...run.map(item => along(item.from))), toMm: Math.max(...run.map(item => along(item.from) + item.lengthMm)),
    }, { ...feature, featureId: feature.id });
    const start = along(mark.start), end = start + dot(mark.direction, wall.axis) * mark.lengthMm;
    return { designation: feature.designation, fromMm: Math.max(0, Math.min(start, end)), toMm: Math.min(wall.lengthMm, Math.max(start, end)) };
  }).sort((a, b) => a.fromMm - b.fromMm)) {
    if (span.toMm - span.fromMm < 1e-6) continue;
    const met = threads.find(item => item.designation === span.designation && span.fromMm <= item.toMm + 1e-6);
    if (met) met.toMm = Math.max(met.toMm, span.toMm);
    else threads.push(span);
  }
  if (!threads.length) return standard && !own ? { standard } : {};
  return { ...threads.every(item => item.designation === own?.designation) && { standard }, threads };
}

/** The thread an insert gives its hole: from the face it is pressed in at, as far as the insert goes. */
function insertThread({ thread, lengthMm }: InsertHoleStandard, { lengthMm: wallMm, mouths: [below, above] }: Wall, open: Opening | undefined) {
  const run = Math.min(lengthMm, below + wallMm + above), from = open?.mouth === 1 ? wallMm + above - run : -below;
  return { designation: thread, fromMm: from, toMm: from + run };
}

/** Where the wall of a hole feature or a round cut is open: a floor closes one end of a blind one, and a through one
 * is taken to open onto the face it was drilled in. Undefined where the solid shows neither. */
function openingOf(part: PartDocument, feature: { id: string; diameterMm: number; face?: FaceReference }, wall: Pick<Hole, 'from' | 'axis' | 'lengthMm'>, rebuilt: Rebuilt | undefined): Opening | undefined {
  const faces = rebuilt?.(part)?.solid.faces ?? [], axis = new Vector3(...wall.axis);
  const floors = faces.filter(face => madeBy(face.ref, 'floor', feature.id)).map(face => new Vector3(...face.center));
  const closed = [0, wall.lengthMm].map(along => {
    const end = new Vector3(...unit(wall.from, wall.axis, along));
    return floors.some(floor => floor.distanceTo(end) <= feature.diameterMm / 2 && Math.abs(floor.clone().sub(end).dot(axis)) < 1e-3);
  });
  if (closed[0] !== closed[1]) return { mouth: closed[0] ? 1 : -1, blind: true };
  const { face: drilled } = feature, start = drilled && faces.find(face => unsplit(faceKey(face.ref)) === unsplit(faceKey(drilled)) && face.normal);
  return start ? { mouth: new Vector3(...start.normal!).dot(axis) < 0 ? -1 : 1, blind: false } : undefined;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scaled = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** The circles of a sketch that are holes: all of them, less the rim of a round outline. */
function sketchCircles(sketch: SketchFeature): { at: [number, number]; diameterMm: number; entityId: string }[] {
  const points = new Map(sketch.points.map(point => [point.id, point.uv]));
  const circles = profileEntities(sketch).flatMap(entity => entity.kind === 'circle' ? [{ at: points.get(entity.center)!, diameterMm: entity.radius * 2, entityId: entity.id }] : []);
  if (circles.length === profileEntities(sketch).length && circles.length) {
    circles.splice(circles.findIndex(circle => circle.diameterMm === Math.max(...circles.map(item => item.diameterMm))), 1);
  }
  return circles;
}

const unit = (from: Vec3, direction: Vec3, along: number): Vec3 => plus(from, scaled(direction, along));

/** The seal grooves cut round a hole's wall, by their ids. */
const groovesIn = (part: PartDocument, featureId: string, wall: string) =>
  new Map(part.features.flatMap(item => item.kind === 'seal-groove' && madeBy(item.face, wall, featureId) ? [[item.id, item] as const] : []));

/** Where a seal groove lies, as `along` measures it, from the ends of its floor and one of its flat walls. */
function grooveAlong(part: PartDocument, faces: KernelFace[], seal: SealGrooveFeature, [low, high]: number[], along: (point: Vector3) => number): GrooveSpan[] {
  const side = faces.find(item => item.ref.featureId === seal.id && item.normal);
  return side ? [grooveSpan(seal, part.features, (low + high) / 2, along(new Vector3(...side.center)))].flatMap(span => span ?? []) : [];
}

/** How far along `along` a wall face and the chamfers or fillets of its rim reach. Only a blend that widens the hole is
 * its mouth: one at the bottom of a blind hole narrows it, and is left out. A blend's name says which walls it is off,
 * but the walls of one hole feature share that name, so it also has to touch this one. */
function mouthReach(solid: KernelSolid, wall: KernelFace, along: (point: Vector3) => number, [low, high]: number[]): Pick<WallPiece, 'from' | 'to'> {
  const { point, direction, radiusMm } = wall.cylinder!;
  const origin = new Vector3(...point), axis = new Vector3(...direction).normalize();
  const pointsOf = (face: KernelFace) => [...solid.indices.subarray(face.triangleStart * 3, (face.triangleStart + face.triangleCount) * 3)]
    .map(i => new Vector3().fromArray(solid.positions, i * 3));
  const blended = new Set([unsplit(faceKey(wall.ref))]);
  const reached = new Set([wall]), mouth = pointsOf(wall);
  let from = low, to = high;
  for (let grown = true; grown;) {
    grown = false;
    for (const face of solid.faces) {
      // A blend is named after the edge it replaced, which names the faces either side of it.
      if (reached.has(face) || !face.ref.face.startsWith('blend:') || !face.ref.face.slice('blend:'.length).split('|').some(side => blended.has(unsplit(side)))) continue;
      const points = pointsOf(face);
      if (points.some(found => found.clone().sub(origin).cross(axis).length() < radiusMm - 1e-3)) continue;
      if (!points.some(found => mouth.some(known => known.distanceToSquared(found) < 1e-6))) continue;
      reached.add(face);
      blended.add(unsplit(faceKey(face.ref)));
      mouth.push(...points);
      grown = true;
      // The mesh keeps single precision.
      for (const found of points) {
        const at = Math.round(along(found) * 1e4) / 1e4;
        from = Math.min(from, at);
        to = Math.max(to, at);
      }
    }
  }
  return { from, to };
}

/** The separate walls a hole feature leaves in the rebuilt solid, in order along their axes. */
export function wallsOf(part: PartDocument, holeId: string, rebuilt: Rebuilt | undefined): Wall[] {
  const solid = rebuilt?.(part)?.solid;
  if (!solid) return [];
  const feature = part.features.find(item => item.id === holeId), dims = feature && holeSeat(feature);
  const lines: { foot: Vector3; axis: Vector3; pieces: (WallPiece & { face: string })[]; grooves: GrooveSpan[] }[] = [];
  const walls = solid.faces.filter(face => madeBy(face.ref, 'wall', holeId));
  const seals = groovesIn(part, holeId, 'wall');
  const floors = solid.faces.filter(face => seals.has(face.ref.featureId));
  // The hole itself comes before its copies, so the first span is the one it was drilled at.
  for (const face of [...walls.sort((a, b) => Number(a.ref.face.includes('@')) - Number(b.ref.face.includes('@'))), ...floors]) {
    const cylinder = face.cylinder;
    if (!cylinder?.internal) continue;
    const axis = upward(new Vector3(...cylinder.direction).normalize());
    const ends = [cylinder.fromMm, cylinder.toMm].map(along => new Vector3(...unit(cylinder.point, cylinder.direction, along)));
    const foot = ends[0].clone().addScaledVector(axis, -ends[0].dot(axis));
    let line = lines.find(item => item.axis.dot(axis) > 1 - 1e-6 && item.foot.distanceTo(foot) <= LINE_TOLERANCE_MM);
    const [low, high] = ends.map(end => end.dot(axis)).sort((a, b) => a - b);
    const seal = seals.get(face.ref.featureId);
    if (seal) {
      line?.grooves.push(...grooveAlong(part, solid.faces, seal, [low, high], point => point.dot(axis)));
      continue;
    }
    if (!line) lines.push(line = { foot, axis, pieces: [], grooves: [] });
    line.pieces.push({ low, high, ...mouthReach(solid, face, point => point.dot(axis), [low, high]), face: unsplit(faceKey(face.ref)) });
  }
  // A seat that breaks an edge has its middle off its own axis, so each belongs to the line nearest it.
  const offLine = ({ foot, axis }: Pick<(typeof lines)[number], 'foot' | 'axis'>, at: Vector3) => at.clone().addScaledVector(axis, -at.dot(axis)).distanceTo(foot);
  const middles = dims ? solid.faces.filter(face => madeBy(face.ref, 'seat', holeId)).map(face => new Vector3(...face.center)) : [];
  return lines.flatMap(line => {
    const { foot, axis } = line;
    const whole = wholeWalls(line.pieces, line.grooves);
    // The seats on this line, by how far along it the middle of each lies. Each belongs to the wall nearest it.
    const past = ({ low, high }: { low: number; high: number }, along: number) => Math.max(low - along, along - high);
    const seats = middles.filter(at => offLine(line, at) <= Math.min(dims!.diameterMm / 2, ...lines.map(other => offLine(other, at)))).map(at => at.dot(axis));
    return whole.map(({ low, high, pieces }): Wall => {
      const own = seats.filter(along => past({ low, high }, along) <= Math.min(dims!.depthMm, ...whole.map(span => past(span, along))) + 1e-6);
      const seatEnds = [...new Set(own.map(along => along > high ? 'high' as const : 'low' as const))];
      // A seat is its own mouth.
      const mouths: Mouths = [
        seatEnds.includes('low') ? 0 : low - Math.min(...pieces.map(piece => piece.from)),
        seatEnds.includes('high') ? 0 : Math.max(...pieces.map(piece => piece.to)) - high,
      ];
      return { from: foot.clone().addScaledVector(axis, low).toArray() as Vec3, axis: axis.toArray() as Vec3, lengthMm: high - low, faces: pieces.map(piece => piece.face), seatEnds, mouths };
    });
  });
}

/** The pieces of the wall of a sketched or cut hole in the finished solid, measured from where the hole is drawn from,
 * with the reach of the blends on its rim. They are its own faces, so none are left where a wider hole, a slot or a
 * failed feature took them all. A pattern's copies of the hole lie on other lines. */
function builtWalls(part: PartDocument, hole: Hole, solid: KernelSolid): WallPiece[] {
  const { featureId, face } = wallFace(part, hole.ref), axis = new Vector3(...hole.axis), from = new Vector3(...hole.from);
  const along = (point: Vector3) => point.clone().sub(from).dot(axis);
  const seals = groovesIn(part, featureId, face);
  const pieces: WallPiece[] = [], grooves: GrooveSpan[] = [];
  for (const item of solid.faces) {
    const { cylinder } = item, seal = seals.get(item.ref.featureId);
    if (!cylinder?.internal || !seal && !madeBy(item.ref, face, featureId)) continue;
    const points = [cylinder.fromMm, cylinder.toMm].map(along => new Vector3(...unit(cylinder.point, cylinder.direction, along)).sub(from));
    if (points.some(point => point.clone().cross(axis).length() > LINE_TOLERANCE_MM)) continue;
    const [low, high] = points.map(point => point.dot(axis)).sort((a, b) => a - b);
    if (seal) grooves.push(...grooveAlong(part, solid.faces, seal, [low, high], along));
    else pieces.push({ low, high, ...mouthReach(solid, item, along, [low, high]) });
  }
  // A seal groove parts the faces of a wall, not the wall.
  return wholeWalls(pieces, grooves).map(wall => ({ low: wall.low, high: wall.high, from: Math.min(...wall.pieces.map(piece => piece.from)), to: Math.max(...wall.pieces.map(piece => piece.to)) }));
}

/** A hole read as far as its wall, run out by `below` and `above` to the mouths of the blends on its rim. */
function widened(hole: Hole, below: number, above: number): Hole {
  if (below < 1e-6 && above < 1e-6) return hole;
  return {
    ...hole, from: unit(hole.from, hole.axis, -below), lengthMm: hole.lengthMm + below + above,
    ...hole.threads && { threads: hole.threads.map(span => ({ ...span, fromMm: span.fromMm + below, toMm: span.toMm + below })) },
    ...hole.seat && { seat: { ...hole.seat, atMm: hole.seat.atMm.map(at => at + below) } },
    ...hole.built && { built: hole.built.map(({ fromMm, toMm }) => ({ fromMm: fromMm + below, toMm: toMm + below })) },
  };
}

interface RoundWall { foot: Vector3; axis: Vector3; low: number; high: number; faces: KernelFace[] }

/** The walls these round faces make, each in one unbroken stretch of its axis. */
function roundWalls(faces: KernelFace[]): RoundWall[] {
  const walls: RoundWall[] = [];
  const pieces = faces.flatMap((face): RoundWall[] => {
    const { cylinder } = face;
    if (!cylinder?.internal) return [];
    const axis = upward(new Vector3(...cylinder.direction).normalize());
    const ends = [cylinder.fromMm, cylinder.toMm].map(along => new Vector3(...unit(cylinder.point, cylinder.direction, along)));
    const [low, high] = ends.map(end => end.dot(axis)).sort((a, b) => a - b);
    return [{ foot: ends[0].clone().addScaledVector(axis, -ends[0].dot(axis)), axis, low, high, faces: [face] }];
  });
  for (const piece of pieces.sort((a, b) => a.low - b.low)) {
    const wall = walls.find(item => item.axis.dot(piece.axis) > 1 - 1e-6 && item.foot.distanceTo(piece.foot) <= LINE_TOLERANCE_MM && piece.low <= item.high + 1e-6);
    if (!wall) { walls.push(piece); continue; }
    wall.high = Math.max(wall.high, piece.high);
    wall.faces.push(...piece.faces);
  }
  return walls;
}

/** Whether a wall goes all the way round its axis, on no side less than half as deep as on another. A mouth in a round
 * shaft or a tube is deeper on some sides than on others; a hole that breaks out of its part has a side with no wall. */
function goesRound(solid: KernelSolid, { foot, axis, faces }: RoundWall): boolean {
  const turn = Math.PI * 2, across = new Vector3(...(Math.abs(axis.z) < 0.9 ? [0, 0, 1] : [1, 0, 0]) as Vec3).cross(axis).normalize(), side = axis.clone().cross(across);
  const wrapped = (angle: number) => angle - turn * Math.round(angle / turn);
  // The wall unrolled: each triangle by the angle of its first corner, and its corners by their angle past that one.
  const triangles = faces.flatMap(face => Array.from({ length: face.triangleCount }, (_, i) => {
    const corners = [0, 1, 2].map(corner => {
      const point = new Vector3().fromArray(solid.positions, solid.indices[(face.triangleStart + i) * 3 + corner] * 3), out = point.clone().sub(foot);
      return { angle: Math.atan2(out.dot(side), out.dot(across)), along: point.dot(axis) };
    });
    return { angle: corners[0].angle, corners: corners.map(({ angle, along }) => ({ past: wrapped(angle - corners[0].angle), along })) };
  }));
  const angles = triangles.flatMap(({ angle, corners }) => corners.map(({ past }) => angle + past - turn * Math.floor((angle + past) / turn))).sort((a, b) => a - b);
  if (!angles.length) return false;
  const depthAt = (angle: number) => triangles.reduce((sum, triangle) => {
    const past = wrapped(angle - triangle.angle);
    const met = triangle.corners.flatMap((a, i) => {
      const b = triangle.corners[(i + 1) % 3];
      return (a.past - past) * (b.past - past) < 0 ? [a.along + (b.along - a.along) * (past - a.past) / (b.past - a.past)] : [];
    });
    return met.length === 2 ? sum + Math.abs(met[1] - met[0]) : sum;
  }, 0);
  // Between two corners that follow one another no edge starts or ends, so one reading speaks for that side.
  const depths = angles.flatMap((angle, i) => {
    const next = angles[i + 1] ?? angles[0] + turn;
    return next - angle > 1e-4 ? [depthAt((angle + next) / 2)] : [];
  });
  return Math.min(...depths) * 2 >= Math.max(...depths);
}

/** Whether the solid of a revised part keeps a closed wall round each of these holes, as they were before it, and round
 * every other wall and copy made with them. */
export function keepsWalls(revised: PartDocument, holes: Hole[], solid: KernelSolid): boolean {
  return holes.every(hole => {
    const { featureId, face } = wallFace(revised, hole.ref);
    const walls = roundWalls(solid.faces.filter(item => madeBy(item.ref, face, featureId)));
    const stretches = hole.built ?? [{ fromMm: 0, toMm: hole.lengthMm }];
    return walls.every(wall => goesRound(solid, wall)) && stretches.every(({ fromMm, toMm }) => {
      const ends = [fromMm, toMm].map(along => new Vector3(...unit(hole.from, hole.axis, along)));
      return walls.some(({ foot, axis, low, high }) => {
        const [from, to] = ends.map(end => end.dot(axis)).sort((a, b) => a - b);
        return ends.every(end => end.clone().addScaledVector(axis, -end.dot(axis)).distanceTo(foot) <= LINE_TOLERANCE_MM) && from < high && to > low;
      });
    });
  });
}

/** How many planes would cut a screw through this hole, as its own part draws it. A hole through two
 * walls, such as the ears of a U-shaped bracket, holds another part between them: two planes. Null until it is built. */
export function shearPlanesAsDrawn(part: PartDocument, holeId: string, rebuilt: Rebuilt | undefined): number | null {
  const along = new Map<string, number>();
  // A pattern's copies are other holes; walls on one line are one hole crossed more than once.
  for (const { from, axis } of wallsOf(part, holeId, rebuilt)) {
    const depth = from.reduce((sum, value, i) => sum + value * axis[i], 0);
    const line = [...axis, ...from.map((value, i) => value - depth * axis[i])].map(value => value.toFixed(2)).join();
    along.set(line, (along.get(line) ?? 0) + 1);
  }
  return along.size === 0 ? null : Math.max(1, ...[...along.values()].map(walls => 2 * (walls - 1)));
}

/** The holes of a part a screw or pin can be read against. Those of its first extrusion, and
 * every hole feature, which is read from the rebuilt solid when there is one, so it is found
 * on any face of any solid, through every wall it crosses. Once there is a solid, the others are read
 * from their own walls in it too, and one with no wall left there is no hole. */
export function holesOf(part: PartDocument, rebuilt?: Rebuilt): Hole[] {
  if (isStandardPart(part)) return [];
  const solid = rebuilt?.(part)?.solid;
  const built = part.features.flatMap(feature => {
    if (feature.kind !== 'hole') return [];
    const standard = holeStandard(feature), walls = wallsOf(part, feature.id, rebuilt), seat = holeSeat(feature);
    return walls.map((wall, span): Hole => {
      const open = openingOf(part, feature, wall, rebuilt);
      const hole: Hole = { from: wall.from, axis: wall.axis, lengthMm: wall.lengthMm, diameterMm: feature.diameterMm, ref: { kind: 'hole', featureId: feature.id, ...span && { span } }, bore: wall.faces[0], ...madeFor(part, wall, walls, standard, open), ...open && { open } };
      const whole = seat && wall.seatEnds.length ? seated(hole, seat, wall.seatEnds) : hole;
      return widened({ ...whole, built: [{ fromMm: 0, toMm: whole.lengthMm }] }, ...wall.mouths);
    });
  });
  const drawn = extrusionHoles(part).filter(({ ref }) => !built.some(hole => ref.kind === 'hole' && hole.ref.kind === 'hole' && hole.ref.featureId === ref.featureId));
  return [...drawn.flatMap((hole): Hole[] => {
    const marked = (read: Hole): Hole => {
      const wall: Wall = { ...read, faces: [faceKey(wallFace(part, hole.ref))], seatEnds: [], mouths: [0, 0] };
      return { ...read, ...madeFor(part, wall, [wall], read.standard) };
    };
    // One plain extrusion is its own solid, so its holes are whole with or without it.
    if (!needsKernel(part)) return [marked({ ...hole, ...hole.ref.kind !== 'hole' && { built: [{ fromMm: 0, toMm: hole.lengthMm }] } })];
    if (!solid) return [marked(hole)];
    // A hole feature is read from its walls above, so one that left none there is gone.
    const pieces = hole.ref.kind === 'hole' ? [] : builtWalls(part, hole, solid);
    if (!pieces.length) return [];
    const low = Math.min(...pieces.map(piece => piece.low)), high = Math.max(...pieces.map(piece => piece.high));
    // The floor of a blind cut is where the cut was drawn to, which a fillet there keeps its wall short of.
    const open = hole.ref.kind === 'cut' ? openingOf(part, { id: hole.ref.featureId, diameterMm: hole.diameterMm }, hole, rebuilt) : undefined;
    const left = marked({ ...hole, from: unit(hole.from, hole.axis, low), lengthMm: high - low, ...open && { open } });
    return [widened({ ...left, built: pieces.map(piece => ({ fromMm: piece.low - low, toMm: piece.high - low })) },
      low - Math.min(...pieces.map(piece => piece.from)), Math.max(...pieces.map(piece => piece.to)) - high)];
  }), ...built];
}

/** The holes that run along the first extrusion: from its sketch, from cuts on the same
 * plane or on one of its caps, and from hole features on its caps. Holes in side faces and
 * in later bosses are not read, and a hole that a later boss reaches is left out. A boss only
 * the kernel can place, or that can no longer be swept, is not known to reach any hole. */
function extrusionHoles(part: PartDocument): Hole[] {
  const extrude = part.features.find((item): item is Extract<PartFeature, { kind: 'extrude' }> => item.kind === 'extrude' && item.id === part.body?.featureId);
  if (!extrude) return [];
  const sketch = (id: string) => part.features.find((item): item is SketchFeature => item.kind === 'sketch' && item.id === id)!;
  const frames = planeFramesOf(part);
  const base = sketch(extrude.sketchId), frame = frames.get(planeKeyOf(base));
  if (!frame) return [];
  const { n } = frame;
  const depth = extrude.depthMm;
  const onPlane = ([a, b]: [number, number]): Vec3 => framePoint(frame, a, b);
  const holes: Hole[] = sketchCircles(base).map(circle => ({
    from: onPlane(circle.at), axis: n, lengthMm: depth, diameterMm: circle.diameterMm, ref: { kind: 'circle', sketchId: base.id, entityId: circle.entityId },
  }));
  for (const feature of part.features) {
    if (feature.kind === 'cut') {
      const source = sketch(feature.sketchId), entities = profileEntities(source), [circle] = entities;
      const on = frames.get(planeKeyOf(source));
      // A cut is a round hole only when its profile is one circle, square to the extrusion.
      if (!on || Math.abs(Math.abs(dot(on.n, n)) - 1) > 1e-9 || entities.length !== 1 || circle.kind !== 'circle') continue;
      // Only the faces of this extrusion are known to start the cut.
      if (source.face && source.face.featureId !== extrude.id) continue;
      const center = framePoint(on, ...source.points.find(point => point.id === circle.center)!.uv);
      // Heights along the extrusion, from its sketch. A blind cut runs into the part from a face,
      // along its plane's normal otherwise, and `reversed` turns it round. Through all is the whole depth.
      const start = dot(center, n) - dot(frame.origin, n);
      const run = dot(on.n, n) * (Boolean(source.face) !== Boolean(feature.reversed) ? -1 : 1);
      const [from, to] = feature.depthMm === null ? [0, depth] : [start, start + run * feature.depthMm];
      const [low, high] = [Math.max(0, Math.min(from, to)), Math.min(depth, Math.max(from, to))];
      if (high - low <= 0) continue;
      holes.push({ from: plus(center, scaled(n, low - start)), axis: n, lengthMm: high - low, diameterMm: circle.radius * 2, ref: { kind: 'cut', featureId: feature.id } });
    }
    if (feature.kind === 'hole' && feature.face.featureId === extrude.id && (feature.face.face === 'start' || feature.face.face === 'end')) {
      const top = feature.face.face === 'end';
      const normal = scaled(n, top ? 1 : -1);
      const center = fromFaceUV(feature.at, normal, framePoint(frame, 0, 0, top ? depth : 0));
      const lengthMm = Math.min(depth, feature.depthMm ?? depth);
      // Stored from its low end along the plane normal, whichever cap it starts on.
      const standard = holeStandard(feature), seat = holeSeat(feature);
      const hole: Hole = { from: top ? plus(center, scaled(n, -lengthMm)) : center, axis: n, lengthMm, diameterMm: feature.diameterMm, ref: { kind: 'hole', featureId: feature.id }, ...standard && { standard } };
      // The bore starts at the seat's floor.
      const bore = { ...hole, from: top ? hole.from : plus(center, scaled(n, seat?.depthMm ?? 0)), lengthMm: lengthMm - (seat?.depthMm ?? 0) };
      holes.push(seat && bore.lengthMm > 0 ? seated(bore, seat, [top ? 'high' : 'low']) : hole);
    }
  }
  const bosses = part.features.filter(isBoss).filter(item => item.id !== extrude.id).flatMap(item => sweptExtent(part, item) ?? []);
  return holes.filter(hole => bosses.every(box => !reaches(box, hole)));
}

/** Whether a boss may cover or fill a hole: its box meets the hole's, ends included. */
function reaches(box: Extent, hole: Hole): boolean {
  const end = plus(hole.from, scaled(hole.axis, hole.lengthMm));
  return [0, 1, 2].every(i => {
    const along = Math.abs(hole.axis[i]) > 0.5;
    // Touching an end covers it; touching only the side of the hole does not.
    const slack = along ? 1e-6 : hole.diameterMm / 2 - 1e-6;
    return Math.min(hole.from[i], end[i]) - slack <= box.max[i] && Math.max(hole.from[i], end[i]) + slack >= box.min[i];
  });
}

/** The holes that change together when one is resized: itself, and the circles of its sketch it is
 * constrained equal to. A hole feature is one hole however many walls and copies it has. */
export function holeGroup(part: PartDocument, ref: HoleRef): HoleRef[] {
  if (ref.kind === 'hole') return [{ kind: 'hole', featureId: ref.featureId }];
  if (ref.kind !== 'circle') return [ref];
  const sketch = part.features.find((item): item is SketchFeature => item.kind === 'sketch' && item.id === ref.sketchId);
  if (!sketch) return [ref];
  const group = new Set([ref.entityId]);
  const circles = new Set(sketch.entities.filter(entity => entity.kind === 'circle').map(entity => entity.id));
  for (let grown = true; grown;) {
    grown = false;
    for (const constraint of sketch.constraints) {
      if (constraint.kind !== 'equal' || !constraint.refs.some(id => group.has(id))) continue;
      for (const id of constraint.refs) if (circles.has(id) && !group.has(id)) { group.add(id); grown = true; }
    }
  }
  return [...group].map(entityId => ({ kind: 'circle', sketchId: ref.sketchId, entityId }));
}

/** The part with its hole made `diameterMm` across, with the diameter dimension that drives it. The
 * revision is the caller's to advance. */
export function withHoleDiameter(part: PartDocument, ref: HoleRef, diameterMm: number): PartDocument {
  const next = structuredClone(part);
  const edit = (sketchId: string, entityIds: string[]) => {
    const sketch = next.features.find((item): item is SketchFeature => item.kind === 'sketch' && item.id === sketchId)!;
    for (const entity of sketch.entities) if (entity.kind === 'circle' && entityIds.includes(entity.id)) entity.radius = diameterMm / 2;
    for (const dimension of sketch.dimensions) if (dimension.kind === 'diameter' && entityIds.includes(dimension.entityId)) dimension.valueMm = diameterMm;
  };
  if (ref.kind === 'circle') edit(ref.sketchId, holeGroup(part, ref).flatMap(item => item.kind === 'circle' ? [item.entityId] : []));
  else {
    const feature = next.features.find(item => item.id === ref.featureId)!;
    if (feature.kind === 'hole') {
      feature.diameterMm = diameterMm;
      // A size the referenced screw or pin does not ask for is the designer's own.
      if (feature.standard && !followsStandard(diameterMm, feature.standard)) delete feature.standard;
    }
    else if (feature.kind === 'cut') edit(feature.sketchId, next.features.flatMap(item => item.kind === 'sketch' && item.id === feature.sketchId ? item.entities.flatMap(entity => entity.kind === 'circle' ? [entity.id] : []) : []));
  }
  return next;
}

/* Fasteners for an assembly */

/** The widest section of a library part: a screw's head, a washer's outside, a nut's across flats. */
export const widest = (item: LibraryItem): number =>
  item.geometry.kind === 'stack' ? Math.max(...item.geometry.sections.map(section => section.sizeMm)) : 0;
/** What a part needs to go down a round recess: a hexagon is wider across its corners than its flats. */
export const acrossMm = (item: LibraryItem): number =>
  item.geometry.kind === 'stack' ? Math.max(...item.geometry.sections.map(section => section.shape === 'hexagon' ? section.sizeMm * 2 / Math.sqrt(3) : section.sizeMm)) : 0;
type ScrewSize = Pick<ScrewReference, 'type' | 'thread'>;
/** Whether a screw can hold the part this hole is in. An opening that names no screw and is as wide as the
 * head and its washer gives neither anything to press on: it only lets something through. */
export function canHold(screw: ScrewSize, hole: Pick<Hole, 'diameterMm' | 'standard'> & { threads?: object }): boolean {
  if (hole.standard || hole.threads) return true;
  const { headMm, diameterMm } = screwDims(screw), washerId = followsHole(screw.type) ? undefined : washerItemId(screw.thread);
  const washer = washerId ? itemById(washerId) : undefined;
  return hole.diameterMm < Math.max(headMm, diameterMm, washer ? widest(washer) : 0);
}

/** A hole on a screw's line, from `low` to `high` along it, where it is threaded and where each of its seats opens. */
export interface LineHole { instanceId: string; partVersionId: string; bore?: string; low: number; high: number; diameterMm: number; standard?: HoleStandard; threads?: { designation: string; low: number; high: number }[]; seat?: SeatDims & { at: number[] }; built?: { low: number; high: number }[]; open?: Opening }
/** Whether a seat of a hole opens toward `sign` along the line, so a head coming from there sits in it. */
export const seatFaces = (hole: Pick<LineHole, 'low' | 'high' | 'seat'>, sign: 1 | -1): boolean =>
  Boolean(hole.seat?.at.some(at => (at - (hole.low + hole.high) / 2) * sign > 0));
/** Whether what presses on the `sign` end of a hole only covers the mouth of a countersink there, so it has no flat face to bear on. */
export const overCountersink = (hole: Pick<LineHole, 'low' | 'high' | 'seat'>, sign: 1 | -1, pressing: LibraryItem): boolean =>
  hole.seat?.kind === 'countersink' && seatFaces(hole, sign) && widest(pressing) <= hole.seat.diameterMm;
type PlacedHole = Pick<LineHole, 'instanceId' | 'partVersionId' | 'low' | 'high' | 'seat'> & { ref: HoleRef };
/** Whether the countersink of `head`, under a countersunk head at the `sign` end, is cut by the same hole as `under` at the
 * other end, so that one cannot be changed without the other. */
export const sharesCountersink = (under: PlacedHole, head: PlacedHole | undefined, sign: 1 | -1): head is PlacedHole =>
  head?.seat?.kind === 'countersink' && seatFaces(head, sign) && head.partVersionId === under.partVersionId
    && head.ref.kind === 'hole' && under.ref.kind === 'hole' && head.ref.featureId === under.ref.featureId;
/** How to give a nut over the countersink of `under` a flat face, with the countersink under the head left as it is. */
export const flatNutEnd = (partName: string, under: PlacedHole, head: PlacedHole | undefined, sign: 1 | -1): string =>
  !sharesCountersink(under, head, sign) ? `Open ${partName} and set its hole's type to Clearance.`
    : head.instanceId === under.instanceId ? `Open ${partName} and remove the mirror or pattern that countersinks its hole at both ends, so that only the head's end is.`
      : `${partName} is another copy of the part under the head, so put a separate part with a plain clearance hole there.`;
/** Where a hole and its threads lie on a line, `at` being how far along it a point of the part is. */
export function lineSpan(hole: Hole, at: (point: Vector3) => number): Pick<LineHole, 'low' | 'high' | 'threads' | 'seat' | 'built' | 'open'> {
  const between = (...alongMm: number[]) => {
    const ends = alongMm.map(value => at(new Vector3(...unit(hole.from, hole.axis, value))));
    return { low: Math.min(...ends), high: Math.max(...ends) };
  };
  const { atMm, ...seat } = hole.seat ?? { atMm: [] };
  return {
    ...between(0, hole.lengthMm), ...hole.threads && { threads: hole.threads.map(({ designation, fromMm, toMm }) => ({ designation, ...between(fromMm, toMm) })) },
    ...hole.seat && { seat: { ...seat as SeatDims, at: atMm.map(value => between(value).low) } },
    ...hole.built && { built: hole.built.map(({ fromMm, toMm }) => between(fromMm, toMm)) },
    // A mouth is said along the line, which may run the other way to the hole's own axis.
    ...hole.open && { open: { ...hole.open, mouth: at(new Vector3(...unit(hole.from, hole.axis, 1))) > at(new Vector3(...hole.from)) ? hole.open.mouth : -hole.open.mouth as 1 | -1 } },
  };
}
/** Where a hole can be threaded: where it says, else along its wall. */
const threadable = (hole: LineHole): { low: number; high: number }[] => hole.threads ?? hole.built ?? [hole];
/** How much of a hole's thread lies between `low` and `high`. One that records no thread is taken to have it all along. */
export const threadWithin = (hole: LineHole, low: number, high: number): number =>
  threadable(hole).reduce((sum, span) => sum + Math.max(0, Math.min(span.high, high) - Math.max(span.low, low)), 0);
/** How far a screw goes into a hole, from its high end or its low one, to have `engagedMm` of its thread. */
export function threadDepth(hole: LineHole, engagedMm: number, fromHigh = true): number {
  let depth = 0, left = engagedMm;
  for (const [from, to] of threadable(hole).map(({ low, high }) => fromHigh ? [hole.high - high, hole.high - low] : [low - hole.low, high - hole.low]).sort((a, b) => a[0] - b[0])) {
    if (left <= 0) break;
    const taken = Math.min(left, to - from);
    depth = from + taken;
    left -= taken;
  }
  return depth + left;
}
/** What a screw does with the holes on its line: the one whose thread holds it, every hole it may thread into,
 * those clamped between its head and that thread or its nut, and the ends of that stack. */
export interface Clamp<T extends LineHole> { clamped: T[]; threaded: T[]; tap?: T; low: number; high: number }
/** Decides which holes a screw passes and which it threads into, for a screw to be placed and for one that is.
 * One thread at the end of the joint holds the screw, or its nut does. It has to pass every other hole, threaded or
 * not, since it cannot draw two threads together; only a second threaded wall of the part that holds it may share the thread.
 * `nutted` says whether a placed screw, its head at the high end, has a nut. Left out, the screw is still to be
 * placed: it may thread into either end, and needs a nut where neither end is drilled for its thread. */
export function clampOf<T extends LineHole>(screw: ScrewSize, line: T[], nutted?: boolean): Clamp<T> {
  const thread = threadKey(screw.thread), holes = line.filter(hole => canHold(screw, hole));
  const named = holes.filter(hole => hole.threads), rest = holes.filter(hole => !named.includes(hole));
  const ends = (list: T[]) => ({ low: Math.min(...list.map(hole => hole.low)), high: Math.max(...list.map(hole => hole.high)) });
  const drilled = (hole: T) => !hole.standard && holeFor(thread, hole.diameterMm) === 'tapped';
  const narrow = (hole: T) => !hole.standard && hole.diameterMm < holeSize(thread)!.screwMm - 1e-6;
  if (screw.type === 'set') {
    const tap = (named.length ? named : rest.filter(narrow)).reduce<T | undefined>((top, hole) => !top || hole.high > top.high ? hole : top, undefined);
    return { clamped: rest.filter(hole => hole !== tap), threaded: named.length ? named : tap ? [tap] : [], tap, ...ends(tap ? [tap] : rest) };
  }
  const atEnd = (hole: T) => {
    const { low, high } = ends(holes.filter(other => other !== hole));
    return hole.high <= low + 1e-6 || (nutted === undefined && hole.low >= high - 1e-6);
  };
  const threads = nutted ? [] : [...named, ...rest.filter(nutted === undefined || holes.length === 1 ? drilled : narrow)];
  const tap = threads.filter(atEnd).sort((a, b) => Number(named.includes(b)) - Number(named.includes(a)) || a.low - b.low).at(0);
  const clamped = holes.filter(hole => hole !== tap);
  return { clamped, threaded: threads.filter(hole => hole.instanceId === tap?.instanceId && Boolean(hole.threads) === Boolean(tap.threads)), tap, ...ends(clamped) };
}
const REACH_MM = 0.01;
/** Whether the shank, from `-lengthMm` to 0 under the head, goes into a hole lying from `low` to `high` along it. */
export const shankReaches = (lengthMm: number, low: number, high: number): boolean => high > -lengthMm + REACH_MM && low < -REACH_MM;

/** Holes on one line through the assembly, measured along `direction`. */
export interface Stack { direction: Vector3; foot: Vector3; spans: (LineHole & { ref: HoleRef })[] }
export const LINE_TOLERANCE_MM = 0.2;

export const upward = (axis: Vector3): Vector3 => {
  const sign = Math.abs(axis.z) > 1e-6 ? Math.sign(axis.z) : Math.abs(axis.y) > 1e-6 ? Math.sign(axis.y) : Math.sign(axis.x);
  return axis.clone().multiplyScalar(sign);
};

export const placement = (instance: AssemblyInstance) => new Matrix4().makeRotationFromEuler(new Euler(...instance.rotationRad, 'XYZ')).setPosition(...instance.positionMm);

/** The holes of every component by the line they lie on, less those made for a cable. */
export function stacks(assembly: AssemblyDocument, rebuilt?: Rebuilt): Stack[] {
  const lines: Stack[] = [];
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference), matrix = placement(instance);
    const cables = new Set(part.features.flatMap(feature => feature.metadata?.[WIRE_PASSAGE] ? [feature.id] : []));
    for (const hole of holesOf(part, rebuilt)) {
      if ('featureId' in hole.ref && cables.has(hole.ref.featureId)) continue;
      const start = new Vector3(...hole.from).applyMatrix4(matrix);
      const end = new Vector3(...plus(hole.from, scaled(hole.axis, hole.lengthMm))).applyMatrix4(matrix);
      const direction = upward(end.clone().sub(start).normalize());
      const foot = start.clone().addScaledVector(direction, -start.dot(direction));
      let line = lines.find(item => item.direction.dot(direction) > 1 - 1e-6 && item.foot.distanceTo(foot) <= LINE_TOLERANCE_MM);
      if (!line) lines.push(line = { direction, foot, spans: [] });
      line.spans.push({ ...lineSpan(hole, point => point.applyMatrix4(matrix).dot(direction)), diameterMm: hole.diameterMm, instanceId: instance.id, partVersionId: instance.reference.versionId, ref: hole.ref, bore: hole.bore, ...hole.standard && { standard: hole.standard } });
    }
  }
  return lines;
}

/** The screws of a thread: the priced socket heads, or those of the referenced screw `like`. */
function screwsFor(thread: string, like?: ScrewReference): LibraryItem[] {
  const listed = items.filter(item => item.category === 'screw' && item.thread === thread);
  const designation = designationOfKey(thread);
  if (!designation || !like && listed.length || like && like.type === 'socket-head' && like.grade === '8.8' && listed.length) {
    return listed.sort((a, b) => a.lengthMm! - b.lengthMm!);
  }
  const reference = referenceFor(like?.type ?? 'socket-head', designation, like);
  return lengthsFor(reference.type, designation).flatMap(lengthMm => itemById(screwItemId({ ...reference, lengthMm })) ?? []);
}
const sized = (category: 'washer' | 'nut', thread: string): LibraryItem => {
  const listed = items.find(item => item.category === category && item.thread === thread);
  if (listed) return listed;
  const designation = designationOfKey(thread), id = designation && (category === 'washer' ? washerItemId : nutItemId)(designation);
  const item = id ? itemById(id) : undefined;
  if (!item) throw Error(`The library has no ${thread} ${category}.`);
  return item;
};
export const washerFor = (thread: string): LibraryItem => sized('washer', thread);
export const nutFor = (thread: string, type?: ScrewReference['type']): LibraryItem => {
  const designation = type === 'hex' && designationOfKey(thread);
  return designation && seriesOf(designation) === 'inch' && itemById(nutItemId(designation, type) ?? '') || sized('nut', thread);
};
/** The shortest library screw at least `neededMm` long and no longer than `limitMm`,
 * or else the longest that stays within the limit and reaches `leastMm`. */
export function screwOfLength(thread: string, neededMm: number, limitMm = Infinity, leastMm = neededMm, like?: ScrewReference): LibraryItem | undefined {
  const fitting = screwsFor(thread, like).filter(item => item.lengthMm! <= limitMm + 1e-9);
  return fitting.find(item => item.lengthMm! >= neededMm - 1e-9) ?? fitting.reverse().find(item => item.lengthMm! >= leastMm - 1e-9);
}

/** The rotation that turns a library part's +Z axis onto `direction`. */
function rotationTo(direction: Vector3): Vec3 {
  const euler = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction), 'XYZ');
  return [euler.x, euler.y, euler.z].map(value => Math.abs(value) < 1e-9 ? 0 : value) as unknown as Vec3;
}
const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;

/** `host` is the component the item sits on. */
export interface Seat { point: Vec3; rotationRad: Vec3; host: string }
/** Changes that add one library item at each seat, reusing the part when the assembly has it,
 * each fastened to its host so it moves with that component. */
export function placements(assembly: AssemblyDocument, item: LibraryItem, seats: Seat[], prefix: string, remember?: (index: number) => Metadata): AssemblyChange[] {
  const part = libraryPartDocument(item.itemId);
  const present = assembly.instances.filter(instance => instance.reference.versionId === part.versionId).length;
  return [
    { collection: 'parts', before: null, after: part },
    ...seats.flatMap(({ point, rotationRad, host }, i): AssemblyChange[] => {
      const id = `${prefix}-${item.itemId}-${i + 1}`, name = present + i ? `${part.name} (${present + i + 1})` : part.name;
      return [
        {
          collection: 'instances', before: null,
          after: { id, name, reference: referenceTo(part), positionMm: point.map(tidy) as unknown as Vec3, rotationRad, grounded: false, metadata: remember?.(i) ?? {} },
        },
        {
          collection: 'mates', before: null,
          // No connector frames: the mate keeps the placement above.
          after: {
            id: `${id}-mate`, name, kind: 'fastened', motion: null, limits: null, metadata: {},
            ends: [{ instanceId: host, portId: null, frame: null }, { instanceId: id, portId: null, frame: null }],
          },
        },
      ];
    }),
  ];
}

const proposal = (id: string, groupId: string, title: string, rationale: string[], changes: Proposal['changes'], recipeId: string, requires: string[] = []): Proposal => ({
  id, title, status: 'pending', requires, rationale, changes,
  source: { recipeId, recipeVersion: 1, groupId, prompt: null, parameters: [] },
});

type Span = Stack['spans'][number];
/** What goes on one line of holes: the screw, what sits under its head and behind the parts, and where. */
interface Choice {
  thread: string; screw: LibraryItem; washer?: LibraryItem; nut?: LibraryItem;
  clamped: Span[]; tap?: Span;
  /** The way the head faces, and the ends of the clamped stack along it. */
  direction: Vector3; low: number; high: number; grip: number;
  /** How far past the parts the screw's origin sits: on its washer, or standing proud of a plain hole. */
  lift: number;
  /** What the review says of it. */
  why: string[];
}

/** The head goes on the far side from the thread; by default on top. */
const headSide = (line: Stack, { tap, low, high }: Clamp<Span>): { direction: Vector3; low: number; high: number } =>
  tap && tap.low >= high - 1e-6 ? { direction: line.direction.clone().negate(), low: -high, high: -low } : { direction: line.direction, low, high };

/** A line whose holes name no screw and carry no thread: the size is read from the diameters, M3 to M8. */
function byDiameter(line: Stack): Choice | null {
  const standard = line.spans.filter(span => clearanceThread(span.diameterMm));
  if (!standard.length) return null;
  // The smallest clearance hole on the line decides the screw.
  const thread = clearanceThread(Math.min(...standard.map(span => span.diameterMm)))!;
  const { screwMm } = holeSizes[thread], washer = washerFor(thread);
  const clamp = clampOf({ type: 'socket-head', thread: designationOfKey(thread)! }, line.spans), { clamped, tap } = clamp;
  const side = headSide(line, clamp);
  const grip = side.high - side.low + washer.lengthMm!;
  const screw = tap
    ? screwOfLength(thread, grip + screwMm, grip + (tap.high - tap.low), grip + screwMm / 2)
    : screwOfLength(thread, grip + screwMm);
  if (!screw) return null;
  return { thread, screw, washer, ...!tap && { nut: nutFor(thread) }, clamped, tap, ...side, grip, lift: washer.lengthMm!, why: [] };
}

/** How far a countersunk head stands above the face when the `holeMm` hole it rests in has no countersink. */
export function countersunkProud(designation: string, holeMm: number): number {
  const { headMm, headHeightMm, diameterMm } = screwDims({ type: 'countersunk', thread: designation });
  return headMm > holeMm ? tidy(Math.min(1, (headMm - holeMm) / (headMm - diameterMm)) * headHeightMm) : 0;
}

/** The hole at the `sign` end of what a screw clamps, where it has a seat opening outward. */
const endSeat = ({ clamped, low, high }: Clamp<Span>, sign: 1 | -1): Span | undefined =>
  clamped.find(span => seatFaces(span, sign) && (sign > 0 ? span.high >= high - 1e-6 : span.low <= low + 1e-6));

/** A line with a hole made for a standard screw, or threaded for one: that screw, at its length or one that reaches. */
function byReference(line: Stack, nameOf: (instanceId: string) => string): Choice | null {
  // A seat says which head the line is for, so a seated hole is heard first.
  const named = line.spans.filter((span): span is Span & { standard: ScrewHoleStandard } => isScrewHole(span.standard) && !followsHole(span.standard.type));
  const outward = named.filter(span => {
    const clamp = clampOf(span.standard, line.spans), far = clamp.tap && clamp.tap.low >= clamp.high - 1e-6;
    return !far && endSeat(clamp, 1) === span || (far || !clamp.tap) && endSeat(clamp, -1) === span;
  });
  // A nut can sit in a counterbore and not over a countersink, so of the two the countersink takes the head.
  const sunk = outward.find(span => span.seat!.kind === 'countersink') ?? outward[0] ?? named.find(span => span.seat);
  const like = (sunk ?? named[0])?.standard;
  // A thread feature names the thread and no more: the kind of screw is the one another hole asks for.
  const asks = ({ standard, threads }: Span): ScrewHoleStandard | undefined => {
    if (isScrewHole(standard) || !threads) return isScrewHole(standard) ? standard : undefined;
    const made = referenceFor(like?.type ?? 'socket-head', threads[0].designation, like);
    return referenceProblem(made) ? undefined : { ...made, lengthMm: like?.thread === made.thread ? like.lengthMm : null, fit: 'tapped' };
  };
  const referenced = line.spans.flatMap(span => {
    const standard = asks(span);
    return standard ? [{ ...span, standard }] : [];
  });
  if (!referenced.length) return null;
  // The thread is the tapped hole's, and the head the seated one's, where that screw is made in the thread.
  const seatedHole = sunk && referenced.find(span => span.standard === sunk.standard && span.instanceId === sunk.instanceId);
  const held = referenced.find(span => span.threads) ?? seatedHole ?? referenced[0];
  const headed = seatedHole && referenceFor(seatedHole.standard.type, held.standard.thread, seatedHole.standard);
  const { type, thread: designation, grade } = headed && !referenceProblem(headed) ? headed : held.standard;
  const suits = (span: Span & { standard: ScrewHoleStandard }) => span.standard.type === type && span.standard.thread === designation;
  const asked = seatedHole && suits(seatedHole) ? seatedHole : held;
  const stated = asked.standard.lengthMm ?? (suits(held) ? held.standard.lengthMm : null);
  const thread = threadKey(designation), screwMm = holeSize(thread)!.screwMm;
  const set = type === 'set', plain = followsHole(type);
  const clamp = clampOf({ type, thread: designation }, line.spans), { clamped, tap } = clamp;
  // A set screw works in its thread alone; every other screw has something to clamp.
  if (set ? !tap : clamped.every(span => span.threads) || type === 'self-tapping' && !tap) return null;
  let side = set ? { direction: line.direction, low: clamp.low, high: clamp.high } : headSide(line, clamp);
  // With a nut either end could take the head: it goes to the end with a seat for its kind of head.
  const seatedAt = (sign: 1 | -1) => {
    const found = endSeat(clamp, sign);
    return found && (found.seat!.kind === 'countersink') === (type === 'countersunk') ? found : undefined;
  };
  if (!set && !tap && !seatedAt(1) && seatedAt(-1)) side = { direction: line.direction.clone().negate(), low: -clamp.high, high: -clamp.low };
  const sign = side.direction === line.direction ? 1 : -1;
  const seat = set ? undefined : seatedAt(sign);
  // A head sunk into a seat takes no washer, and neither does a countersunk one.
  const washerId = plain || seat || type === 'countersunk' ? undefined : washerItemId(designation), washer = washerId ? itemById(washerId) : undefined;
  const nutId = plain || tap ? undefined : nutItemId(designation, type), nut = nutId ? itemById(nutId) : undefined;
  // A countersunk head with no countersink rests on the rim of the hole, standing proud of the face.
  const outer = [...clamped].sort((a, b) => sign > 0 ? b.high - a.high : a.low - b.low)[0];
  const behind = [...clamped].sort((a, b) => sign > 0 ? a.low - b.low : b.high - a.high)[0];
  const proud = type === 'countersunk' && !seat && outer ? countersunkProud(designation, outer.diameterMm) : 0;
  const lift = washer?.lengthMm ?? proud;
  const grip = set ? 0 : side.high - side.low + lift;
  const depth = tap ? tap.high - tap.low : Infinity;
  const into = (engagedMm: number) => tap ? threadDepth(tap, engagedMm, side.direction === line.direction) : screwMm;
  const least = set ? into(REACH_MM) : grip + into(screwMm / 2), wanted = set ? Math.min(depth, into(screwMm)) : grip + into(screwMm), most = set ? depth : grip + depth;
  const reaches = (length: number) => length >= least - 1e-9 && length <= most + 1e-9;
  const lengths = lengthsFor(type, designation);
  const chosen = stated !== null && reaches(stated) ? stated
    : lengths.filter(reaches).find(length => length >= wanted - 1e-9) ?? lengths.filter(reaches).at(-1);
  if (chosen === undefined) return null;
  const screw = itemById(screwItemId({ component: 'screw', type, thread: designation, lengthMm: chosen, grade }));
  if (!screw) return null;
  const size = (diameterMm: number) => Math.round(diameterMm * 1000) / 1000;
  const others = [...new Set(referenced.filter(span => span.standard.thread !== designation).map(span => `${threadKey(span.standard.thread)} in ${nameOf(span.instanceId)}`))];
  const insert = line.spans.find(span => span.instanceId === asked.instanceId && span.ref === asked.ref && isInsertHole(span.standard));
  return {
    thread, screw, washer, nut, clamped: set ? [] : clamped, tap, ...side, grip, lift,
    why: [
      insert ? `Standard ${screw.designation}, to thread into the ${thread} insert in ${nameOf(asked.instanceId)}.`
        : `Standard ${screw.designation}, the screw the ${fitLabels[asked.standard.fit].toLowerCase()} hole (${size(asked.diameterMm)} mm) in ${nameOf(asked.instanceId)} is made for.`,
      ...stated !== null && Math.abs(stated - chosen) > 1e-6
        ? [`The hole asks for ${lengthText(designation, stated)}, which ${stated < least ? 'does not reach through what it holds' : 'runs past the end of the tapped hole'}, so this is ${lengthText(designation, chosen)}.`] : [],
      ...others.length ? [`One screw passes this line, so it does not follow ${others.join(' or ')}: change one of the holes.`] : [],
      ...!tap && !plain && !nut ? [`The library has no ${thread} nut, so none is placed behind the parts.`] : [],
      ...nut && overCountersink(behind, sign > 0 ? -1 : 1, nut) ? [`The nut covers only the mouth of the countersink in ${nameOf(behind.instanceId)}, so it has no flat face to bear on. ${flatNutEnd(nameOf(behind.instanceId), behind, seat, sign)}`] : [],
      ...seat ? [`Its head sits in the ${seat.seat!.kind} in ${nameOf(seat.instanceId)}, so there is no washer under it.`] : [],
      ...proud ? [`No hole on this line is countersunk for it, so its head stands ${size(proud)} mm proud of the face: give the outer hole a countersink.`] : [],
    ],
  };
}

/* Pins in the holes made for them */

const PIN_PASS_MM = 1;
/** Whether a pin joins the part this hole is in. A hole made for a pin always counts, so one of another size is
 * reported; any other is a separate feature on the line once it is more than 1 mm wider than the pin. */
export const pinCanHold = (diameterMm: number, hole: Pick<Hole, 'diameterMm' | 'standard'>): boolean =>
  isPinHole(hole.standard) || hole.diameterMm <= diameterMm + PIN_PASS_MM;
/** The widest space between two holes on a line, in mm, that is play between parts one dowel still crosses. */
const DOWEL_GAP_MM = 1;
/** The holes of a line by the stacks they make: a dowel sits inside one, never across the open space to the next.
 * The walls of one bore, such as both ears of a fork, are one stack with whatever is between them. A stack ends at any
 * of `stops`, however thin. */
export function dowelRuns<T extends Pick<LineHole, 'instanceId' | 'bore' | 'low' | 'high'>>(holes: T[], stops: T[] = []): T[][] {
  const runs: T[][] = [];
  let end = -Infinity;
  for (const hole of [...holes].sort((a, b) => a.low - b.low)) {
    if (hole.low - end > DOWEL_GAP_MM || stops.some(stop => stop.low >= end - REACH_MM && stop.high <= hole.low + REACH_MM)) runs.push([]);
    runs.at(-1)!.push(hole);
    const walls = holes.filter(other => hole.bore && other.bore === hole.bore && other.instanceId === hole.instanceId);
    end = Math.max(end, hole.high, ...walls.map(wall => wall.high));
  }
  return runs;
}
/** Whether a hole is a screw's: made for one, or threaded. */
const isScrews = (hole: Pick<LineHole, 'standard' | 'threads'>): boolean => isScrewHole(hole.standard) || Boolean(hole.threads);
/** Whether a hole goes on, through the same part, from the one a dowel of this size sits in, and is not the dowel's:
 * the dowel takes a hole made for its size, or a plain one of it, and stops where the size or the purpose changes.
 * A hole made for a pin of another size counts where the part has none that fits, so a mismatch is reported. */
function leavesDowel<T extends LineHole>(diameterMm: number, hole: T, holes: T[]): boolean {
  const run = dowelRuns(holes.filter(other => other.instanceId === hole.instanceId).map(other => ({ instanceId: other.instanceId, low: other.low, high: other.high, hole: other })))
    .map(found => found.map(item => item.hole)).find(found => found.includes(hole))!;
  const fits = (other: T) => !isScrews(other) && Math.abs(other.diameterMm - diameterMm) <= 1e-3;
  return !fits(hole) && run.some(other => isPinHole(other.standard)) && (!isPinHole(hole.standard) || run.some(fits));
}
/** The holes on a line that are a pin's own, by the stacks they make: one stack for a clevis pin, however far apart
 * they are, and one for each dowel. Holes made for a screw, or threaded, are left to it outside the span of the holes
 * made for a pin in the stack. */
export function pinStacks<T extends LineHole>(pin: Pick<PinReference, 'type' | 'diameterMm'>, holes: T[]): T[][] {
  const takes = holes.filter(hole => pinCanHold(pin.diameterMm, hole)).sort((a, b) => a.low - b.low);
  const left = pinDims(pin).head ? [] : holes.filter(hole => leavesDowel(pin.diameterMm, hole, holes));
  const stacks = pinDims(pin).head ? [takes] : dowelRuns(takes.filter(hole => !left.includes(hole)), left.filter(hole => hole.diameterMm < pin.diameterMm - 1e-3));
  return stacks.map(stack => {
    const made = stack.filter(hole => isPinHole(hole.standard));
    const low = Math.min(...made.map(hole => hole.low)), high = Math.max(...made.map(hole => hole.high));
    return made.length ? stack.filter(hole => !isScrews(hole) || hole.high > low + REACH_MM && hole.low < high - REACH_MM) : stack;
  });
}
/** Where the high end of a dowel of this length lies along its holes: inside them, with as much of it as can be in
 * the part that holds least of it. Undefined where it is too long, or no seat goes into every part. In the holes of
 * one part alone it has to go into every wall. */
export function dowelEnd(holes: Pick<LineHole, 'instanceId' | 'low' | 'high' | 'built'>[], lengthMm: number): number | undefined {
  const first = Math.min(...holes.map(hole => hole.low)) + lengthMm, high = Math.max(...holes.map(hole => hole.high));
  if (first > high + 1e-9) return undefined;
  const last = Math.max(first, high);
  // What holds the dowel is wall: not the slot a hole drawn through it spans, nor the chamfer at its mouth.
  const bearing = holes.flatMap(hole => (hole.built ?? [hole]).map(({ low, high: top }) => ({ instanceId: hole.instanceId, low, high: top })));
  const ids = [...new Set(bearing.map(wall => wall.instanceId))];
  const parts = ids.length > 1 ? ids.map(id => bearing.filter(wall => wall.instanceId === id)) : bearing.map(wall => [wall]);
  const within = (wall: typeof bearing[number], end: number) => Math.max(0, Math.min(wall.high, end) - Math.max(wall.low, end - lengthMm));
  const least = (end: number) => Math.min(...parts.map(walls => Math.max(...walls.map(wall => within(wall, end)))));
  // What a wall holds changes evenly between these seats, so the best seat is one of them or where two walls hold the same.
  const marks = [first, last, ...bearing.flatMap(({ low, high: top }) => [low, top, low + lengthMm, top + lengthMm])]
    .filter(end => end >= first && end <= last).sort((a, b) => a - b);
  const level = marks.slice(1).flatMap((to, i) => bearing.flatMap((one, k) => bearing.slice(k + 1).flatMap(other => {
    const from = marks[i], before = within(one, from) - within(other, from), after = within(one, to) - within(other, to);
    return before * after < 0 ? [from + (to - from) * before / (before - after)] : [];
  })));
  const seats = [...marks, ...level].sort((a, b) => a - b), most = Math.max(...seats.map(least));
  if (most <= REACH_MM) return undefined;
  const best = seats.filter(end => least(end) >= most - 1e-9), middle = (best[0] + best.at(-1)!) / 2;
  return least(middle) >= most - 1e-9 ? middle : best[0];
}
/** The holes of one pin on a line, from the low end up, and the one that names it. */
interface PinRun { asked: Span; held: Span[] }
/** The pins a line of holes asks for, from the low end up: one clevis pin through all that are its own, or a dowel for each stack. */
function pinRuns(line: Stack): PinRun[] {
  const found: PinRun[] = [];
  let rest = [...line.spans].sort((a, b) => a.low - b.low || a.high - b.high);
  for (let asked = rest.find(span => isPinHole(span.standard)); asked; asked = rest.find(span => isPinHole(span.standard))) {
    const named = asked, standard = named.standard as PinHoleStandard;
    const held = pinStacks(standard, pinDims(standard).head ? rest : line.spans).find(stack => stack.includes(named))!.filter(span => rest.includes(span));
    found.push({ asked: named, held });
    rest = rest.filter(span => !held.includes(span));
  }
  return found;
}
/** The length of a line a pin fills, with its holes. */
interface PinFill { low: number; high: number }
/** The holes of a line that its pins leave for screws, in the stacks the pins part them into. A pin takes every
 * opening along its length, and blocks the plain ones stacked against its holes: no screw gets out at that end. */
function besidePins(line: Stack, pins: PinFill[]): Stack[] {
  const filled = pins.map(({ low, high }) => ({ instanceId: '', low, high })), plain = line.spans.filter(span => !span.standard && !span.threads);
  const blocked = new Set(dowelRuns<Pick<LineHole, 'instanceId' | 'bore' | 'low' | 'high'>>([...filled, ...plain]).filter(run => filled.some(pin => run.includes(pin))).flat());
  const left = line.spans.filter(span => !blocked.has(span) && !pins.some(({ low, high }) => span.high > low && span.low < high));
  const sections = new Map<number, Stack['spans']>();
  for (const span of left) {
    const below = pins.filter(pin => pin.low < span.low).length;
    sections.set(below, [...sections.get(below) ?? [], span]);
  }
  return [...sections.values()].map(spans => ({ ...line, spans }));
}
/** What goes in the holes of one pin: the pin, where it sits along the line, and the component that keeps it. */
interface PinChoice {
  item: LibraryItem; standard: PinHoleStandard; asked: Span; held: Span[];
  /** How far along the line the pin's origin is: under a clevis pin's head, or a dowel's far end. */
  at: number; host: string; why: string[];
}

/** Holes of which one is made for a standard pin: that pin, at the length the hole asks for or one that suits
 * what it joins. A dowel sits inside the holes and goes into every part. A clevis pin has its
 * head on the outer face and runs on far enough for its split pin to be clear of the last part. */
function byPin({ asked, held }: PinRun): PinChoice | string {
  const standard = asked.standard as PinHoleStandard;
  const { type, diameterMm, grade, lengthMm: stated } = standard;
  const low = Math.min(...held.map(span => span.low)), high = Math.max(...held.map(span => span.high));
  const { head } = pinDims(standard), lengths = pinLengths(type, diameterMm);
  const grip = high - low, needed = head ? grip + head.splitHoleFromEndMm + head.splitHoleMm / 2 : 0;
  const suits = (length: number) => head ? length >= needed - 1e-9 : dowelEnd(held, length) !== undefined;
  const chosen = stated !== null && suits(stated) ? stated : head ? lengths.find(suits) : lengths.filter(suits).at(-1);
  if (chosen === undefined) {
    return `No Ø${diameterMm} ${pinTypeName(type)} is ${head ? `long enough to pass ${tidy(grip)} mm of parts and take its split pin` : lengths[0] > grip ? `short enough to sit inside ${tidy(grip)} mm of holes` : `long enough to reach every part along ${tidy(grip)} mm of holes`}.`;
  }
  const press = held.find(span => isPinHole(span.standard) && span.standard.fit === 'press');
  const host = head ? held.reduce((top, span) => span.high > top.high ? span : top) : press ?? held[0];
  const item = itemById(pinItemId({ component: 'pin', type, diameterMm, lengthMm: chosen, grade }));
  if (!item) return `The table has no Ø${diameterMm} ${pinTypeName(type)}.`;
  return {
    item, standard, asked, held, at: head ? high : dowelEnd(held, chosen)!, host: host.instanceId,
    why: stated !== null && stated !== chosen
      ? [`The hole asks for ${stated} mm, which ${head ? 'is too short to take its split pin past the parts' : stated > grip ? 'is longer than the holes it sits in' : 'does not reach every part it joins'}, so this is ${chosen} mm.`] : [],
  };
}

/* Inserts, rivets and springs in the holes made for them */

/** What goes in one hole, or through one line of them: the part, where its origin is along the line and which way it faces. */
interface FittingChoice { item: LibraryItem; at: number; facing: 1 | -1; host: string; holes: JointMemory['holes']; why: string[] }
/** What a line's inserts, rivets and springs take: the parts to add, the stretches its screws cannot use and the holes left to them. */
interface FittedLine { choices: FittingChoice[]; already: number; problems: string[]; fills: PinFill[]; rest: Stack }
/** A placed insert, rivet or spring, as the stretch of a line it fills. */
type Filled = { direction: Vector3; foot: Vector3; low: number; high: number; category: string };

function fitLine(line: Stack, placed: Filled[], nameOf: (instanceId: string) => string): FittedLine {
  const found: FittedLine = { choices: [], already: 0, problems: [], fills: [], rest: line };
  const holds = (category: string, low: number, high: number) => placed.some(item => item.category === category && item.direction.dot(line.direction) > 1 - 1e-6
    && item.foot.distanceTo(line.foot) <= LINE_TOLERANCE_MM && high > item.low + REACH_MM && low < item.high - REACH_MM);
  const say = (problem: string) => { if (!found.problems.includes(problem)) found.problems.push(problem); };
  const memory = (spans: Span[]) => spans.map(span => ({ instanceId: span.instanceId, ref: span.ref }));
  const riveted = new Set<Span>();
  for (const span of line.spans) {
    const { standard } = span, mouth = span.open?.mouth ?? 1;
    if (isInsertHole(standard)) {
      const { thread, lengthMm } = standard, name = `${threadKey(thread)} × ${lengthMm} insert`;
      if (holds('insert', span.low, span.high)) found.already++;
      else if (span.high - span.low < lengthMm - 1e-6) say(`The hole for the ${name} in ${nameOf(span.instanceId)} is ${tidy(span.high - span.low)} mm deep, less than the insert is long. Deepen it or choose a shorter insert.`);
      else {
        const item = itemById(referenceItemId(standard));
        if (item) {
          found.choices.push({
            item, at: mouth === 1 ? span.high : span.low, facing: mouth, host: span.instanceId, holes: memory([span]),
            why: [`CNC Kitchen's ${threadKey(thread)} insert, ${lengthMm} mm long, in the Ø${tidy(span.diameterMm)} mm hole made for it in ${nameOf(span.instanceId)}. Press it in with a soldering iron until it is flush; its maker asks for at least ${insertSize(thread, lengthMm)!.wallMm} mm of wall round the hole.`],
          });
        }
      }
    }
    if (isSpringHole(standard)) {
      const name = `${standard.holeMm} mm spring`;
      if (holds('spring', span.low, span.high)) found.already++;
      else if (!span.open?.blind) say(`The hole for the ${name} in ${nameOf(span.instanceId)} goes right through, so the spring has nothing to sit on. Give the hole a depth.`);
      else {
        const item = itemById(referenceItemId(standard)), deep = tidy(span.high - span.low);
        if (item) {
          found.choices.push({
            item, at: mouth === 1 ? span.low : span.high, facing: mouth, host: span.instanceId, holes: memory([span]),
            why: [`A ${springSeriesInfo[standard.series].label.toLowerCase()} die spring on the floor of the Ø${tidy(span.diameterMm)} mm pocket in ${nameOf(span.instanceId)}. It is drawn at its free length, ${standard.lengthMm} mm, ${standard.lengthMm > deep ? `so it stands ${tidy(standard.lengthMm - deep)} mm out of the ${deep} mm pocket until something presses it down` : `inside the ${deep} mm pocket`}.`],
          });
        }
      }
    }
    if (isRivetHole(standard) && !riveted.has(span)) {
      const run = dowelRuns(line.spans).find(stack => stack.includes(span))!;
      for (const held of run) riveted.add(held);
      const low = Math.min(...run.map(held => held.low)), high = Math.max(...run.map(held => held.high));
      const size = rivetSize(standard.diameterMm);
      if (!size) continue;
      const facing = mouth, blind = size.blindMm;
      if (holds('rivet', low, high)) {
        found.already++;
        found.fills.push({ low, high });
        continue;
      }
      const shut = run.find(held => held.open?.blind);
      if (shut) {
        say(`The hole in ${nameOf(shut.instanceId)} has a floor, so the Ø${standard.diameterMm} blind rivet cannot set its tail behind the parts. Make the hole go through.`);
        continue;
      }
      const misfits = run.flatMap(held => {
        const misfit = rivetMisfit(standard, held);
        return misfit ? [`The hole in ${nameOf(held.instanceId)} ${misfit}`] : [];
      });
      if (misfits.length) {
        misfits.forEach(misfit => say(`${misfit}. Make every hole on this line for one rivet.`));
        continue;
      }
      const chosen = rivetChoice(standard, high - low);
      if (chosen === undefined) {
        say(`No Ø${standard.diameterMm} blind rivet grips ${tidy(high - low)} mm: ISO 15977 grips ${size.grips[0].fromMm} to ${size.grips.at(-1)!.toMm} mm at this diameter.`);
        continue;
      }
      const item = itemById(referenceItemId({ component: 'rivet', diameterMm: standard.diameterMm, strengthClass: standard.strengthClass, lengthMm: chosen }));
      if (!item) continue;
      const head = facing === 1 ? high : low;
      found.fills.push({ low, high });
      found.choices.push({
        item, at: head, facing, host: span.instanceId, holes: memory(run),
        why: [
          `${item.designation}, the rivet the Ø${tidy(span.diameterMm)} mm hole in ${nameOf(span.instanceId)} is made for. It grips the ${tidy(high - low)} mm it joins.`,
          ...standard.lengthMm !== null && standard.lengthMm !== chosen ? [`The hole asks for ${standard.lengthMm} mm, which does not grip ${tidy(high - low)} mm, so this is ${chosen} mm.`] : [],
          `Leave ${tidy(chosen + blind - (high - low))} mm clear behind the parts for the tail before it is set.`,
        ],
      });
    }
  }
  // A spring's pocket and a rivet's holes take no screw; an insert's hole is where one goes.
  const rest = line.spans.filter(span => !isSpringHole(span.standard) && !riveted.has(span));
  if (rest.length !== line.spans.length) found.rest = { ...line, spans: rest };
  return found;
}

/** Why a rivet does not suit a hole it goes through, to read after "the hole in Base", or undefined where it does. */
export function rivetMisfit(rivet: Pick<RivetReference, 'diameterMm' | 'strengthClass'>, { diameterMm, standard }: Pick<Hole, 'diameterMm' | 'standard'>): string | undefined {
  const name = rivetName({ component: 'rivet', diameterMm: rivet.diameterMm, strengthClass: rivet.strengthClass, lengthMm: null });
  if (standard && !(isRivetHole(standard) && standard.diameterMm === rivet.diameterMm && standard.strengthClass === rivet.strengthClass)) return `is made for ${referenceName(standard)}, not for ${name}`;
  if (diameterMm < rivet.diameterMm - 1e-3) return `is Ø${tidy(diameterMm)} mm, which ${name} does not go through`;
  const { holeMaxMm } = rivetSize(rivet.diameterMm)!;
  return diameterMm > holeMaxMm + 1e-3 ? `is Ø${tidy(diameterMm)} mm, wider than the Ø${holeMaxMm} mm ISO 15977 allows ${name}` : undefined;
}

/** The length of the rivet for a stack this thick: the one asked for where it grips, else the shortest that does. */
export function rivetChoice({ diameterMm, lengthMm }: Pick<RivetHoleStandard, 'diameterMm' | 'lengthMm'>, thickMm: number): number | undefined {
  return lengthMm !== null && rivetGrips(diameterMm, lengthMm, thickMm) ? lengthMm : rivetLengths(diameterMm).find(length => rivetGrips(diameterMm, length, thickMm));
}

/** How a review names the parts of one kind it adds. */
function fittingTitle(item: LibraryItem, count: number): string {
  const reference = fittingOfItemId(item.itemId)!, s = count === 1 ? '' : 's';
  switch (reference.component) {
    case 'insert': return `${count} × ${threadKey(reference.thread)} × ${reference.lengthMm} threaded insert${s}`;
    case 'rivet': return `${count} × Ø${reference.diameterMm} × ${reference.lengthMm} blind rivet${s}`;
    case 'spring': return `${count} × ${reference.holeMm} × ${reference.lengthMm} ${springSeriesInfo[reference.series].label.toLowerCase()} die spring${s}`;
    case 'coupling': return `${count} × ${item.name}`;
  }
}

function fastenerProposals(assembly: AssemblyDocument, rebuilt?: Rebuilt): Proposal[] {
  // A hole feature is read in full only from the built solid; without it the stack could be missing a wall or a part.
  const unbuilt = assembly.instances.filter(instance => {
    const part = resolvePart(assembly, instance.reference);
    return part.features.some(feature => feature.kind === 'hole') && !solidFeature(part, rebuilt);
  });
  if (unbuilt.length) throw Error(`The holes cannot be read until the parts are built. Not built yet: ${unbuilt.map(item => item.name).join(', ')}. Add fasteners again when the model has settled.`);
  const taken = assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference));
    if (item?.category !== 'screw' && item?.category !== 'pin') return [];
    const axis = new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ')), direction = upward(axis);
    const at = new Vector3(...instance.positionMm), head = at.dot(direction), tip = head - item.lengthMm! * axis.dot(direction);
    return [{ direction, foot: at.clone().addScaledVector(direction, -head), low: Math.min(head, tip), high: Math.max(head, tip) }];
  });
  const placedFittings = assembly.instances.flatMap((instance): Filled[] => {
    const item = itemFor(resolvePart(assembly, instance.reference));
    if (!item || !['insert', 'rivet', 'spring'].includes(item.category)) return [];
    const axis = new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ')), direction = upward(axis);
    const at = new Vector3(...instance.positionMm), start = at.dot(direction);
    // A spring stands on its origin; an insert and a rivet run back from theirs.
    const end = start + (item.category === 'spring' ? 1 : -1) * item.lengthMm! * axis.dot(direction);
    return [{ direction, foot: at.clone().addScaledVector(direction, -start), low: Math.min(start, end), high: Math.max(start, end), category: item.category }];
  });
  const nameOf = (instanceId: string) => assembly.instances.find(item => item.id === instanceId)!.name;
  const fittingGroups = new Map<string, { item: LibraryItem; seats: Seat[]; holes: JointMemory['holes'][]; why: string[]; lone: number }>();
  const unfitted: string[] = [];
  let fittingsThere = 0;
  interface Group { choice: Choice; seats: Seat[]; nutSeats: Seat[]; grips: number[]; why: string[]; holes: JointMemory['holes'][]; lone: number }
  const groups = new Map<string, Group>();
  const unmatched = new Map<number, number>();
  let fitted = 0, pinned = 0, unsuited = 0;
  const pinGroups = new Map<string, { choice: PinChoice; seats: Seat[]; holes: JointMemory['holes'][]; why: string[]; lone: number }>();
  const noPin: string[] = [];
  const inHoles = (line: Stack, spans: Span[]) => taken.filter(item => item.direction.dot(line.direction) > 1 - 1e-6 && item.foot.distanceTo(line.foot) <= LINE_TOLERANCE_MM
    && spans.some(span => span.high > item.low + REACH_MM && span.low < item.high - REACH_MM));
  const forScrews = stacks(assembly, rebuilt).flatMap(whole => {
    const fitted = fitLine(whole, placedFittings, nameOf), line = fitted.rest;
    fittingsThere += fitted.already;
    unfitted.push(...fitted.problems.filter(problem => !unfitted.includes(problem)));
    for (const { item, at, facing, host, holes, why } of fitted.choices) {
      const group = fittingGroups.get(item.itemId) ?? { item, seats: [], holes: [], why: [], lone: 0 };
      group.seats.push({ point: whole.foot.clone().addScaledVector(whole.direction, at).toArray() as Vec3, rotationRad: rotationTo(whole.direction.clone().multiplyScalar(facing)), host });
      group.holes.push(holes);
      group.why.push(...why.filter(text => !group.why.includes(text)));
      if (item.category === 'rivet' && new Set(holes.map(hole => hole.instanceId)).size === 1) group.lone++;
      fittingGroups.set(item.itemId, group);
    }
    const fills: PinFill[] = [...fitted.fills];
    for (const run of pinRuns(line)) {
      const placed = inHoles(line, run.held), choice = placed.length ? undefined : byPin(run);
      const ends = choice && typeof choice !== 'string' ? [{ low: choice.at - choice.item.lengthMm!, high: choice.at }] : placed;
      fills.push({
        low: Math.min(...[...run.held, ...ends].map(end => end.low)), high: Math.max(...[...run.held, ...ends].map(end => end.high)),
      });
      if (!choice) {
        pinned++;
        continue;
      }
      if (typeof choice === 'string') {
        if (!noPin.includes(choice)) noPin.push(choice);
        continue;
      }
      const group = pinGroups.get(choice.item.itemId) ?? { choice, seats: [], holes: [], why: [], lone: 0 };
      group.seats.push({ point: line.foot.clone().addScaledVector(line.direction, choice.at).toArray() as Vec3, rotationRad: rotationTo(line.direction), host: choice.host });
      group.holes.push(choice.held.map(span => ({ instanceId: span.instanceId, ref: span.ref })));
      group.why.push(...choice.why.filter(text => !group.why.includes(text)));
      if (new Set(choice.held.map(span => span.instanceId)).size === 1) group.lone++;
      pinGroups.set(choice.item.itemId, group);
    }
    return besidePins(line, fills);
  });
  for (const line of forScrews) {
    if (!line.spans.length) continue;
    const choice = line.spans.some(span => span.standard || span.threads) ? byReference(line, nameOf) : byDiameter(line);
    if (!choice && !line.spans.some(span => clearanceThread(span.diameterMm))) {
      for (const span of line.spans) unmatched.set(tidy(span.diameterMm), (unmatched.get(tidy(span.diameterMm)) ?? 0) + 1);
      continue;
    }
    if (inHoles(line, line.spans).length) {
      fitted++;
      continue;
    }
    if (!choice) {
      unsuited++;
      continue;
    }
    const { screw, washer, nut, clamped, tap, direction, low, high, grip, lift } = choice;
    const key = [screw.itemId, Boolean(tap), washer?.itemId, nut?.itemId, lift].join(':');
    const group = groups.get(key) ?? { choice, seats: [], nutSeats: [], grips: [], why: [], holes: [], lone: 0 };
    const seat = (height: number, host: string): Seat => ({ point: line.foot.clone().addScaledVector(direction, height).toArray() as Vec3, rotationRad: rotationTo(direction), host });
    // The parts the head and the nut bear on: the outermost ones at each end.
    const flipped = direction !== line.direction;
    const outer = (end: 'low' | 'high') => clamped.reduce((found, span) => (end === 'high') !== flipped
      ? span.high > found.high ? span : found
      : span.low < found.low ? span : found).instanceId;
    group.seats.push(seat(high, clamped.length ? outer('high') : tap!.instanceId));
    if (nut) group.nutSeats.push(seat(low - nut.lengthMm!, outer('low')));
    // A line that names its screw says why; one read from its diameters is explained by the sizes.
    if (choice.why.length) group.why.push(...choice.why.filter(text => !group.why.includes(text)));
    else group.grips.push(grip);
    // Every hole its shank goes into is the joint's, whatever its size, so one that does not suit is reported.
    const head = high + lift, reference = screwOfItemId(screw.itemId)!;
    const held = line.spans.filter(span => canHold(reference, span)
      && (flipped ? shankReaches(screw.lengthMm!, -span.high - head, -span.low - head) : shankReaches(screw.lengthMm!, span.low - head, span.high - head)));
    group.holes.push(held.map(span => ({ instanceId: span.instanceId, ref: span.ref })));
    // A screw whose holes are all in one part fastens nothing to anything else.
    if (clamped.length && new Set(held.map(span => span.instanceId)).size === 1) group.lone++;
    groups.set(key, group);
  }

  const others = [...unmatched].map(([diameter, count]) => `${count} × Ø${diameter}`).join(', ');
  const skipped = [...others ? [`Not fastened, no standard clearance size matches: ${others} mm.`] : [], ...noPin, ...unfitted];
  if (!groups.size && !pinGroups.size && !fittingGroups.size) {
    throw Error(noPin.length || unfitted.length ? [...noPin, ...unfitted].join(' ')
      : fittingsThere ? ['Every hole made for an insert, a rivet or a spring already has its part.', ...skipped].join(' ')
      : pinned ? [others || unsuited ? 'Every hole made for a pin already has its library pin.' : 'Every hole already has its library screw or pin.', ...skipped].join(' ') : fitted ? 'Every standard clearance hole already has a library screw.'
        : `No standard screw clearance holes (M3 to M8, or a hole made for a standard screw, pin, insert, rivet or spring) were found in the custom parts.${others ? ` Holes found: ${others} mm.` : ''}`);
  }
  const groupId = identity();
  // Proposals build on one another, so later ones number and reuse parts correctly.
  let working = assembly;
  const add = (changes: AssemblyChange[]) => {
    working = { ...working, instances: [...working.instances, ...changes.flatMap(change => change.collection === 'instances' ? [change.after!] : [])] };
    return changes;
  };
  const pins = [...pinGroups.values()].map(({ choice, seats, holes, why, lone }, i) => {
    const { item, standard, asked } = choice, count = seats.length, id = `${groupId}:pins-${i + 1}`;
    const reference = pinOfItemId(item.itemId)!, { head } = pinDims(reference);
    return proposal(id, groupId, `${count} × Ø${reference.diameterMm} × ${reference.lengthMm} ${pinTypeName(reference.type)}${count === 1 ? '' : 's'}`, [
      `Standard ${pinDesignation(reference)}, the pin the ${pinHoleClass(standard.fit)} hole (Ø${reference.diameterMm} mm) in ${nameOf(asked.instanceId)} is made for.`,
      `${pinFitText(reference.type, reference.diameterMm, standard.fit)}.`,
      ...why,
      ...head ? [`A split pin goes through the Ø${head.splitHoleMm} mm hole ${head.splitHoleFromEndMm} mm from the end, clear of the parts. Split pins are not in the library, so none is placed.`] : [],
      ...!lone ? [] : [`${lone === count ? count === 1 ? 'This pin is' : 'These pins are' : `${lone} of these ${count} pins are`} in the holes of one part only, so ${lone === 1 ? 'it joins' : 'they join'} nothing in the model. Keep ${lone === 1 ? 'it' : 'them'} to locate something that is not modeled; otherwise reject.`],
      'Checks says whether the pin shears. State its load in Standard parts, on the placed pin, where the weights of the design do not tell it.',
      ...i || groups.size ? [] : skipped,
    ], add(placements(working, item, seats, id, k => ({ [JOINT]: { hardware: [], holes: holes[k] } satisfies JointMemory }))), FASTENER_RECIPE);
  });
  const fittings = [...fittingGroups.values()].map(({ item, seats, holes, why, lone }, i) => {
    const count = seats.length, id = `${groupId}:fittings-${i + 1}`;
    return proposal(id, groupId, fittingTitle(item, count), [
      ...why,
      ...!lone ? [] : [`${lone === count ? count === 1 ? 'This rivet is' : 'These rivets are' : `${lone} of these ${count} rivets are`} in the holes of one part only, so ${lone === 1 ? 'it joins' : 'they join'} nothing in the model. Keep ${lone === 1 ? 'it' : 'them'} to join something that is not modeled; otherwise reject.`],
      ...item.category === 'insert' ? [] : [item.category === 'rivet' ? 'Checks says whether the rivet shears. State its load in Standard parts, on the placed rivet, or on its hole.' : 'Checks says how far the spring is pressed under a stated load. State it in Standard parts, on the placed spring, or on its hole.'],
      ...i || groups.size || pinGroups.size ? [] : skipped,
    ], add(placements(working, item, seats, id, k => ({ [JOINT]: { hardware: [], holes: holes[k] } satisfies JointMemory }))), FASTENER_RECIPE);
  });
  return [...pins, ...fittings, ...[...groups.values()].flatMap(({ choice, seats, nutSeats, grips, why, holes, lone }, i) => {
    const { thread, screw, washer, nut, tap } = choice;
    const id = `${groupId}:screws-${i + 1}`, count = seats.length;
    const nutId = `${groupId}:nuts-${i + 1}`;
    const screwIdAt = (k: number) => `${id}-${screw.itemId}-${k + 1}`;
    const hardwareAt = (k: number) => [...washer ? [`${id}-${washer.itemId}-${k + 1}`] : [], ...nut ? [`${nutId}-${nut.itemId}-${k + 1}`] : []];
    const rememberScrew = (k: number): Metadata => ({ [JOINT]: { hardware: hardwareAt(k), holes: holes[k] } satisfies JointMemory });
    const rememberOther = (k: number): Metadata => ({ [JOINT_OF]: screwIdAt(k) });
    const screwSeats = seats.map(({ point, rotationRad, host }): Seat => ({
      point: new Vector3(...point).addScaledVector(new Vector3(0, 0, 1).applyEuler(new Euler(...rotationRad, 'XYZ')), choice.lift).toArray() as Vec3,
      rotationRad, host,
    }));
    const plural = count === 1 ? '' : 's';
    const designation = designationOfKey(thread);
    const long = designation && seriesOf(designation) === 'inch' ? lengthText(designation, screw.lengthMm!) : String(screw.lengthMm);
    const title = `${count} × ${thread} × ${long} screw${plural}${washer ? ` with washer${plural}` : ''}`;
    const basis = [...why, ...!grips.length ? [] : [
      `Standard ${screw.designation} for ${grips.length} ${holeSizes[thread].holeMm} mm clearance hole${grips.length === 1 ? '' : 's'}, the ISO 273 medium size for ${thread}.`,
      tap
        ? `It threads into the ${holeSizes[thread].tapMm} mm tapping hole behind. The tapped thread is not modeled.`
        : `The length leaves at least ${holeSizes[thread].screwMm} mm past ${tidy(Math.max(...grips))} mm of washer and parts, for a nut.`,
    ]];
    const screws = proposal(id, groupId, title, [
      ...basis,
      ...!lone ? [] : lone === count
        ? ['These holes are in one part only, so these screws join nothing in the model. Keep them to bolt that part to something that is not modeled; otherwise reject them.']
        : [`${lone} of these ${count} screws pass through holes in one part only, so they join nothing in the model. Rejecting this would drop the others too, so accept it and delete those screws afterwards unless they bolt that part to something that is not modeled.`],
      'Use Size fasteners to estimate the load on the joint, or state it on a placed screw in Standard parts.',
      ...i ? [] : skipped,
    ], [...washer ? add(placements(working, washer, seats, id, rememberOther)) : [], ...add(placements(working, screw, screwSeats, id, rememberScrew))], FASTENER_RECIPE);
    if (!nut) return [screws];
    return [screws, proposal(nutId, groupId, `${count} × ${thread} nut${plural}`, [
      `Standard ${nut.designation} behind the parts. Reject this if the screw goes into a thread or a part that is not modeled.`,
    ], add(placements(working, nut, nutSeats, nutId, rememberOther)), FASTENER_RECIPE, [id])];
  })];
}

/* Hole sizes for a part */

/** A hole this close to a standard size is taken to have meant it. */
const NEAR_MM = 0.6;

function holeProposals(part: PartDocument): Proposal[] {
  const groupId = identity();
  const list = part.features.flatMap(feature => {
    // A hole made for a standard part, or threaded for a screw, is already the size it should be.
    if (feature.kind !== 'hole' || holeStandard(feature) || threadsOn(part, [{ kind: 'hole', featureId: feature.id }]).length || clearanceThread(feature.diameterMm) || tappingThread(feature.diameterMm)) return [];
    const [thread, gap] = Object.entries(holeSizes)
      .map(([name, size]) => [name, Math.abs(size.holeMm - feature.diameterMm)] as const)
      .sort((a, b) => a[1] - b[1])[0];
    if (gap > NEAR_MM) return [];
    const { holeMm } = holeSizes[thread];
    const changes: PartChange[] = [{ collection: 'features', before: feature, after: { ...feature, diameterMm: holeMm } }];
    return [proposal(`${groupId}:${feature.id}`, groupId, `${feature.name}: ${tidy(feature.diameterMm)} mm to ${holeMm} mm`, [
      `${holeMm} mm is the ISO 273 medium clearance size for a standard ${thread} screw.`,
      'Keep the size you have if something other than a screw goes through it.',
    ], changes, HOLE_RECIPE)];
  });
  if (!list.length) throw Error('Every hole is already a standard size, or not close to one.');
  return list;
}

/** The document with standard-part proposals added for review. */
export function proposeStandardParts<T extends CadDocument>(document: T, rebuilt?: Rebuilt): T {
  const recipe = document.kind === 'assembly' ? FASTENER_RECIPE : HOLE_RECIPE;
  if (document.proposals.some(item => item.status === 'pending' && item.source.recipeId === recipe)) {
    throw Error('These are already waiting in the review queue. Accept or reject them first.');
  }
  const added = document.kind === 'assembly' ? fastenerProposals(document, rebuilt) : holeProposals(document);
  return editDocument(document, draft => { draft.proposals = [...draft.proposals, ...added] as typeof draft.proposals; });
}
