/* Standard-first proposals for the review queue. On an assembly: screws, washers and
 * nuts from the library for the clearance holes its custom parts have. On a part: a
 * standard size for a hole that is close to one. Nothing here is applied without
 * review. Joints are sized for load separately, in sizing.ts. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { faceKey, fromFaceUV, madeBy, unsplit } from '../kernel/references';
import type { KernelFace } from '../kernel/types';
import { needsKernel, solidFeature, sweptExtent, type Extent } from '../precision/partSolid';
import { profileEntities } from '../precision/sketchGeometry';
import { editDocument } from '../precision/documentFile';
import {
  identity, referenceTo, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type CadDocument, type PartChange,
  type FaceReference, type HoleStandard, type Metadata, type PartDocument, type PartFeature, type Proposal, type ScrewReference, type SealGrooveFeature, type SketchFeature, type ThreadFeature, isStandardPart, isBoss } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Vec3 } from '../precision/model';
import { framePoint, planeFramesOf, planeKeyOf } from '../precision/planes';
import { threadOn } from '../precision/threads';
import { WIRE_PASSAGE } from '../precision/wirePassage';
import { itemById, items, type LibraryItem } from './catalog';
import { clearanceThread, holeFor, holeSize, holeSizes, tappingThread } from './holeSizes';
import { libraryPartDocument } from './part';
import { grooveSpan, wholeWalls, type GrooveSpan } from './seals';
import {
  designationOfKey, fitLabels, followsHole, followsStandard, isThreadedFit, referenceFor, referenceProblem, lengthsFor, lengthText, nutItemId, screwDims, screwItemId, screwOfItemId, seatMade, seriesOf, threadKey, washerItemId, type SeatDims,
} from './standards';
import { itemFor } from './view';

export const FASTENER_RECIPE = 'standard-fasteners';

/** What a screw of a fastened joint remembers, on its component's metadata: the washer and nut that go
 * with it and the hole it passes through or threads into in every part the joint holds. The washer and
 * nut name their screw. */
export const JOINT = 'joint';
export const JOINT_OF = 'jointOf';
export interface JointMemory { hardware: string[]; holes: { instanceId: string; ref: HoleRef }[] }

/** Whether a part is a screw, nut or washer: one from the standard library, or a standard screw modeled as its own part. */
export const isFastenerPart = (part: PartDocument): boolean =>
  ['screw', 'nut', 'washer'].includes(itemFor(part)?.category ?? (part.source.kind === 'library' ? itemById(part.source.itemId)?.category : undefined) ?? '');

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
 * `standard` is the screw the hole is made for, while the hole is still the size it says. `threads` is where it is
 * threaded, measured from `from`, by the thread features on it or the screw it is tapped for.
 * `seat` is the counterbore or countersink its head sits in, with where its mouth is, measured the same way: two
 * mouths where a mirrored copy gives the other end one too.
 * A countersink is part of the hole's length, since a countersunk head is inside it; a counterbore is not,
 * since a head sits on its floor.
 * `built` is each piece of its wall in the finished solid, measured the same way, when that is known: a recess or slot cut
 * around a sketched hole leaves less of it. */
export interface Hole { from: Vec3; axis: Vec3; lengthMm: number; diameterMm: number; ref: HoleRef; standard?: HoleStandard; threads?: { designation: string; fromMm: number; toMm: number }[]; seat?: SeatDims & { atMm: number[] }; built?: { fromMm: number; toMm: number }[] }
/** `seatEnds` are the ends of the wall its hole's seat is at. */
type Wall = Pick<Hole, 'from' | 'axis' | 'lengthMm'> & { faces: string[]; seatEnds: ('low' | 'high')[] };

/** The screw a hole feature is made for, while its diameter still follows it. */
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
function madeFor(part: PartDocument, wall: Wall, walls: Wall[], standard?: HoleStandard): Pick<Hole, 'standard' | 'threads'> {
  const own = standard && isThreadedFit(standard.fit) ? { designation: standard.thread, fromMm: 0, toMm: wall.lengthMm } : undefined;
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

/** The separate walls a hole feature leaves in the rebuilt solid, in order along their axes. */
export function wallsOf(part: PartDocument, holeId: string, rebuilt: Rebuilt | undefined): Wall[] {
  const solid = rebuilt?.(part)?.solid;
  if (!solid) return [];
  const feature = part.features.find(item => item.id === holeId), dims = feature && holeSeat(feature);
  const lines: { foot: Vector3; axis: Vector3; pieces: { low: number; high: number; face: string }[]; grooves: GrooveSpan[] }[] = [];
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
    line.pieces.push({ low, high, face: unsplit(faceKey(face.ref)) });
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
      return { from: foot.clone().addScaledVector(axis, low).toArray() as Vec3, axis: axis.toArray() as Vec3, lengthMm: high - low, faces: pieces.map(piece => piece.face), seatEnds };
    });
  });
}

/** The pieces of the wall of a sketched or cut hole in the finished solid: one plain extrusion is that solid, and any
 * other part is read once it is rebuilt. A pattern's copies of the hole lie on other lines. */
function builtWalls(part: PartDocument, hole: Hole, rebuilt: Rebuilt | undefined): Hole['built'] {
  if (!needsKernel(part)) return [{ fromMm: 0, toMm: hole.lengthMm }];
  const { featureId, face } = wallFace(part, hole.ref), axis = new Vector3(...hole.axis), from = new Vector3(...hole.from);
  const faces = rebuilt?.(part)?.solid.faces ?? [], seals = groovesIn(part, featureId, face);
  const pieces: { low: number; high: number }[] = [], grooves: GrooveSpan[] = [];
  for (const item of faces) {
    const { cylinder } = item, seal = seals.get(item.ref.featureId);
    if (!cylinder?.internal || !seal && !madeBy(item.ref, face, featureId)) continue;
    const points = [cylinder.fromMm, cylinder.toMm].map(along => new Vector3(...unit(cylinder.point, cylinder.direction, along)).sub(from));
    if (points.some(point => point.clone().cross(axis).length() > LINE_TOLERANCE_MM)) continue;
    const [low, high] = points.map(point => point.dot(axis)).sort((a, b) => a - b);
    if (seal) grooves.push(...grooveAlong(part, faces, seal, [low, high], point => point.sub(from).dot(axis)));
    else pieces.push({ low, high });
  }
  // A seal groove parts the faces of a wall, not the wall.
  return pieces.length ? wholeWalls(pieces, grooves).map(({ low, high }) => ({ fromMm: low, toMm: high })) : undefined;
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
 * on any face of any solid, through every wall it crosses. */
export function holesOf(part: PartDocument, rebuilt?: Rebuilt): Hole[] {
  if (isStandardPart(part)) return [];
  const holes = extrusionHoles(part).map((hole): Hole => {
    const wall = { ...hole, faces: [faceKey(wallFace(part, hole.ref))], seatEnds: [] };
    const built = hole.ref.kind === 'hole' ? undefined : builtWalls(part, hole, rebuilt);
    return { ...hole, ...madeFor(part, wall, [wall], hole.standard), ...built && { built } };
  });
  for (const feature of part.features) {
    if (feature.kind !== 'hole') continue;
    const standard = holeStandard(feature);
    const walls = wallsOf(part, feature.id, rebuilt), seat = holeSeat(feature);
    if (!walls.length) continue;
    const others = holes.filter(hole => hole.ref.kind !== 'hole' || hole.ref.featureId !== feature.id);
    holes.splice(0, holes.length, ...others, ...walls.map((wall, span): Hole => {
      const hole: Hole = { from: wall.from, axis: wall.axis, lengthMm: wall.lengthMm, diameterMm: feature.diameterMm, ref: { kind: 'hole', featureId: feature.id, ...span && { span } }, ...madeFor(part, wall, walls, standard) };
      const whole = seat && wall.seatEnds.length ? seated(hole, seat, wall.seatEnds) : hole;
      return { ...whole, built: [{ fromMm: 0, toMm: whole.lengthMm }] };
    }));
  }
  return holes;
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
      // A size the referenced screw does not ask for is the designer's own.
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
export interface LineHole { instanceId: string; partVersionId: string; low: number; high: number; diameterMm: number; standard?: HoleStandard; threads?: { designation: string; low: number; high: number }[]; seat?: SeatDims & { at: number[] }; built?: { low: number; high: number }[] }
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
export function lineSpan(hole: Hole, at: (point: Vector3) => number): Pick<LineHole, 'low' | 'high' | 'threads' | 'seat' | 'built'> {
  const between = (...alongMm: number[]) => {
    const ends = alongMm.map(value => at(new Vector3(...unit(hole.from, hole.axis, value))));
    return { low: Math.min(...ends), high: Math.max(...ends) };
  };
  const { atMm, ...seat } = hole.seat ?? { atMm: [] };
  return {
    ...between(0, hole.lengthMm), ...hole.threads && { threads: hole.threads.map(({ designation, fromMm, toMm }) => ({ designation, ...between(fromMm, toMm) })) },
    ...hole.seat && { seat: { ...seat as SeatDims, at: atMm.map(value => between(value).low) } },
    ...hole.built && { built: hole.built.map(({ fromMm, toMm }) => between(fromMm, toMm)) },
  };
}
/** How much of a hole's thread lies between `low` and `high`. One that records no thread is taken to have it all along. */
export const threadWithin = (hole: LineHole, low: number, high: number): number =>
  (hole.threads ?? [hole]).reduce((sum, span) => sum + Math.max(0, Math.min(span.high, high) - Math.max(span.low, low)), 0);
/** How far a screw goes into a hole, from its high end or its low one, to have `engagedMm` of its thread. */
export function threadDepth(hole: LineHole, engagedMm: number, fromHigh = true): number {
  let depth = 0, left = engagedMm;
  for (const [from, to] of (hole.threads ?? [hole]).map(({ low, high }) => fromHigh ? [hole.high - high, hole.high - low] : [low - hole.low, high - hole.low]).sort((a, b) => a[0] - b[0])) {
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
      line.spans.push({ ...lineSpan(hole, point => point.applyMatrix4(matrix).dot(direction)), diameterMm: hole.diameterMm, instanceId: instance.id, partVersionId: instance.reference.versionId, ref: hole.ref, ...hole.standard && { standard: hole.standard } });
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
  const named = line.spans.filter(span => span.standard && !followsHole(span.standard.type));
  const outward = named.filter(span => {
    const clamp = clampOf(span.standard!, line.spans), far = clamp.tap && clamp.tap.low >= clamp.high - 1e-6;
    return !far && endSeat(clamp, 1) === span || (far || !clamp.tap) && endSeat(clamp, -1) === span;
  });
  // A nut can sit in a counterbore and not over a countersink, so of the two the countersink takes the head.
  const sunk = outward.find(span => span.seat!.kind === 'countersink') ?? outward[0] ?? named.find(span => span.seat);
  const like = (sunk ?? named[0])?.standard;
  // A thread feature names the thread and no more: the kind of screw is the one another hole asks for.
  const asks = ({ standard, threads }: Span): HoleStandard | undefined => {
    if (standard || !threads) return standard;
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
  const suits = (span: Span & { standard: HoleStandard }) => span.standard.type === type && span.standard.thread === designation;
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
  return {
    thread, screw, washer, nut, clamped: set ? [] : clamped, tap, ...side, grip, lift,
    why: [
      `Standard ${screw.designation}, the screw the ${fitLabels[asked.standard.fit].toLowerCase()} hole (${size(asked.diameterMm)} mm) in ${nameOf(asked.instanceId)} is made for.`,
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

function fastenerProposals(assembly: AssemblyDocument, rebuilt?: Rebuilt): Proposal[] {
  // A hole feature is read in full only from the built solid; without it the stack could be missing a wall or a part.
  const unbuilt = assembly.instances.filter(instance => {
    const part = resolvePart(assembly, instance.reference);
    return part.features.some(feature => feature.kind === 'hole') && !solidFeature(part, rebuilt);
  });
  if (unbuilt.length) throw Error(`The holes cannot be read until the parts are built. Not built yet: ${unbuilt.map(item => item.name).join(', ')}. Add fasteners again when the model has settled.`);
  const taken = assembly.instances.filter(instance => itemFor(resolvePart(assembly, instance.reference))?.category === 'screw').map(instance => {
    const direction = new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
    const at = new Vector3(...instance.positionMm);
    return { direction: upward(direction), foot: at.clone().addScaledVector(upward(direction), -at.dot(upward(direction))) };
  });
  const nameOf = (instanceId: string) => assembly.instances.find(item => item.id === instanceId)!.name;
  interface Group { choice: Choice; seats: Seat[]; nutSeats: Seat[]; grips: number[]; why: string[]; holes: JointMemory['holes'][]; lone: number }
  const groups = new Map<string, Group>();
  const unmatched = new Map<number, number>();
  let fitted = 0;
  for (const line of stacks(assembly, rebuilt)) {
    const choice = line.spans.some(span => span.standard || span.threads) ? byReference(line, nameOf) : byDiameter(line);
    if (!choice && !line.spans.some(span => clearanceThread(span.diameterMm))) {
      for (const span of line.spans) unmatched.set(tidy(span.diameterMm), (unmatched.get(tidy(span.diameterMm)) ?? 0) + 1);
      continue;
    }
    if (taken.some(item => item.direction.dot(line.direction) > 1 - 1e-6 && item.foot.distanceTo(line.foot) <= LINE_TOLERANCE_MM)) {
      fitted++;
      continue;
    }
    if (!choice) continue;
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
  const skipped = others ? [`Not fastened, no standard clearance size matches: ${others} mm.`] : [];
  if (!groups.size) {
    throw Error(fitted ? 'Every standard clearance hole already has a library screw.'
      : `No standard screw clearance holes (M3 to M8, or a hole made for a standard screw) were found in the custom parts.${others ? ` Holes found: ${others} mm.` : ''}`);
  }
  const groupId = identity();
  // Proposals build on one another, so later ones number and reuse parts correctly.
  let working = assembly;
  const add = (changes: AssemblyChange[]) => {
    working = { ...working, instances: [...working.instances, ...changes.flatMap(change => change.collection === 'instances' ? [change.after!] : [])] };
    return changes;
  };
  return [...groups.values()].flatMap(({ choice, seats, nutSeats, grips, why, holes, lone }, i) => {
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
  });
}

/* Hole sizes for a part */

/** A hole this close to a standard size is taken to have meant it. */
const NEAR_MM = 0.6;

function holeProposals(part: PartDocument): Proposal[] {
  const groupId = identity();
  const list = part.features.flatMap(feature => {
    // A hole made for a standard screw, or threaded for one, is already the size it should be.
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
