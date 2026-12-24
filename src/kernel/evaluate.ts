/* A part's features evaluated on OpenCascade. Runs in the kernel worker, and in
 * Node for tests.
 *
 * Naming: every face is named after the feature that made it ("start", "end",
 * "side:<sketch entity>", "wall", "blend:<edge>", "wall@<copy>.<source>"), and OpenCascade's operation
 * history carries that name through later features. An edge is named by the two
 * faces it separates. See docs/geometry-kernel.md. */
import type { EvolutionData, OcctKernel, ShapeHandle } from 'occt-wasm';
import { isBoss, isScrewHole, type BearingSeatFeature, type CouplingSeatFeature, type EdgeReference, type FaceReference, type FittingReference, type KeywayFeature, type LoftFeature, type PartFeature, type PinReference, type PlaneBase, type PlanePoint, type RingGrooveFeature, type ScrewReference, type SealGrooveFeature, type SketchFeature, type ThreadFeature } from '../precision/documents';
import { bearingProblem, bearingSeatSize, journalRun, SHOULDER_COLLAR_MM, type BearingSeatSize } from '../library/bearingSeats';
import { keyProblem, keySeat, ringProblem, ringSize, ringStandardFor } from '../library/shaftStandards';
import { couplingHub, fittingProblem, spiderGrades } from '../library/fittingStandards';
import { joinCylinders, materialAlong, shaftFrame, shaftPoint, type ShaftFrame } from '../precision/shaftSeat';
import { centerlineMm, grooveOf, grooveProblem, MIN_WALL_MM } from '../library/seals';
import { sectionCorners, type PlaneFrame, type Vec3 } from '../precision/model';
import { pinDims } from '../library/pinStandards';
import { followsStandard, overallLength, referenceGeometry, referenceProblem, screwDims, screwTypes, seatDims, seatProblem, threadInfo, type SeatDims } from '../library/standards';
import { checkCopies, edgeDirection, patternTransforms, type PatternReferences, type Transform } from '../precision/patterns';
import { datumFrames, framePoint, normalFrame, offsetFrame, planeKeyOf, pointsFrame } from '../precision/planes';
import { closedProfile, type ProfileOutline } from '../precision/profile';
import { revolveAxis } from '../precision/revolve';
import { profileOf } from '../precision/sketchGeometry';
import { threadFits, threadOn } from '../precision/threads';
import { drawingGeometry, extrusionNormal } from './drawing';
import { pairClosest } from './pairing';
import { edgeKey, faceAxes, faceKey, fromFaceUV, heldPositions, holdCenter, madeBy, toFaceUV, unsplit } from './references';
import type { EvaluateOptions, KernelCorner, KernelCylinder, KernelEdge, KernelEvaluation, KernelFace, KernelBrokenGroove, KernelGroove, KernelPart, KernelSeat, KernelSolid, KernelThread, MeshTolerance } from './types';

const HASHES = 2 ** 30;
/** TopAbs_ShapeEnum value of a face in the indexed history lists. */
const FACE = 4;
const xyz = ([x, y, z]: Vec3) => ({ x, y, z });
const tuple = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];
const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Deterministic order for otherwise equal names: by position, x then y then z. */
const byPosition = (a: Vec3, b: Vec3): number => {
  for (let i = 0; i < 3; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] - b[i];
  return 0;
};

/** A feature that could not be rebuilt, in words for the person who owns it. */
class FeatureError extends Error {}

/** A solid with a name for each face, in the kernel's face order. */
export interface Named { shape: ShapeHandle; names: FaceReference[] }

const faces = (kernel: OcctKernel, shape: ShapeHandle) => kernel.getSubShapes(shape, 'face');
const hashes = (kernel: OcctKernel, shape: ShapeHandle) => kernel.subShapeHashes(shape, 'face', HASHES);

/** Indexed history records: [input, sub-shape, count, (kind, position) × count]. */
function* records(list: number[]): Generator<{ input: number; index: number; faces: number[] }> {
  for (let i = 0; i < list.length;) {
    const input = list[i], index = list[i + 1], count = list[i + 2];
    const results: number[] = [];
    for (let k = 0; k < count; k++) if (list[i + 3 + k * 2] === FACE) results.push(list[i + 4 + k * 2]);
    yield { input, index, faces: results };
    i += 3 + count * 2;
  }
}

/** Faces split into several pieces get an ordinal, so each name stays unique. */
function disambiguate(kernel: OcctKernel, shape: ShapeHandle, names: FaceReference[]): FaceReference[] {
  const groups = new Map<string, number[]>();
  names.forEach((name, i) => groups.set(faceKey(name), [...groups.get(faceKey(name)) ?? [], i]));
  const result = [...names], handles = faces(kernel, shape);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.map(i => ({ i, center: tuple(kernel.getSurfaceCenterOfMass(handles[i])) }))
      .sort((a, b) => byPosition(a.center, b.center))
      .forEach(({ i }, order) => { result[i] = { featureId: names[i].featureId, face: `${names[i].face}#${order + 1}` }; });
  }
  return result;
}

/* Profiles and prisms */

/** A profile's edges in a plane, lifted `offset` along the plane normal, with their entity ids,
 * split into the outline and the circular holes through it. */
function profileEdges(kernel: OcctKernel, frame: PlaneFrame, profile: ProfileOutline, offset: number) {
  closedProfile(profile); // refuses crossings and degenerate loops with a readable reason
  const at = ([u, v]: readonly [number, number]): Vec3 => framePoint(frame, u, v, offset);
  const points = new Map(profile.points.map(point => [point.id, point.uv]));
  const edges = profile.entities.map(entity => {
    if (entity.kind === 'circle') return kernel.makeCircleEdge(xyz(at(points.get(entity.center)!)), xyz(frame.n), entity.radius);
    const a = points.get(entity.start)!, b = points.get(entity.end)!;
    if (entity.kind === 'line') return kernel.makeLineEdge(xyz(at(a)), xyz(at(b)));
    const c = points.get(entity.center)!;
    const radius = Math.hypot(a[0] - c[0], a[1] - c[1]);
    const start = Math.atan2(a[1] - c[1], a[0] - c[0]), end = Math.atan2(b[1] - c[1], b[0] - c[0]);
    let sweep = (end - start + Math.PI * 2) % (Math.PI * 2);
    if (entity.clockwise) sweep -= Math.PI * 2;
    const mid = start + sweep / 2;
    return kernel.makeArcEdge(xyz(at(a)), xyz(at([c[0] + radius * Math.cos(mid), c[1] + radius * Math.sin(mid)])), xyz(at(b)));
  });
  // As `closedProfile` reads it: the lines and arcs are the outline, or else the largest
  // circle is, and every other circle is a hole through the face.
  const circles = profile.entities.flatMap((entity, i) => entity.kind === 'circle' ? [{ radius: entity.radius, edge: edges[i] }] : []);
  const rim = circles.length === edges.length ? circles.reduce((best, next) => next.radius > best.radius ? next : best).edge : null;
  const holes = circles.map(circle => circle.edge).filter(edge => edge !== rim);
  const outline = rim === null ? edges.filter(edge => !holes.includes(edge)) : [rim];
  return { edges, ids: profile.entities.map(entity => entity.id), outline, holes };
}

/** A profile as one face of its plane, holes and all. */
function profileFace(kernel: OcctKernel, frame: PlaneFrame, profile: ProfileOutline, offset: number) {
  const { edges, ids, outline, holes } = profileEdges(kernel, frame, profile, offset);
  const filled = kernel.makeFace(kernel.makeWire(outline));
  const face = holes.length ? kernel.addHolesInFace(filled, holes.map(edge => kernel.makeWire([edge]))) : filled;
  return { face, edges, ids };
}

type Loop = ReturnType<typeof profileFace>;

/** The entity id of each edge of `shape`. A wire or face may copy and reorder the edges it was
 * built from, so each one is matched back to its entity by shape. */
function entityIds(kernel: OcctKernel, shape: ShapeHandle, edges: ShapeHandle[], ids: string[]): string[] {
  const signature = (edge: ShapeHandle) => ({ center: tuple(kernel.getLinearCenterOfMass(edge)), length: kernel.getLength(edge) });
  const sources = edges.map(signature);
  return kernel.getSubShapes(shape, 'edge').map(edge => {
    const { center, length } = signature(edge);
    const match = sources.findIndex(source => distance(source.center, center) < 1e-6 && Math.abs(source.length - length) < 1e-6);
    if (match < 0) throw new FeatureError('The kernel lost track of a profile edge.');
    return ids[match];
  });
}

/** Name the solid swept from a profile: its caps, and one wall per entity. */
function swept(kernel: OcctKernel, loop: Loop, history: EvolutionData, featureId: string, caps: { start: string; end: string }, wall: (id: string) => string): Named {
  const entityOf = entityIds(kernel, loop.face, loop.edges, loop.ids);
  const names: FaceReference[] = [];
  const name = (position: number, face: string) => { names[position] = { featureId, face }; };
  history.firstShapeIndexed.forEach(position => name(position, caps.start));
  history.lastShapeIndexed.forEach(position => name(position, caps.end));
  for (const record of records(history.edgeGeneratedIndexed)) record.faces.forEach(position => name(position, wall(entityOf[record.index])));
  const count = faces(kernel, history.result).length;
  for (let i = 0; i < count; i++) if (!names[i]) throw new FeatureError('The kernel could not name every face it made.');
  return { shape: history.result, names };
}

/** Sweep a profile along a straight line. */
const prism = (kernel: OcctKernel, loop: Loop, along: Vec3, featureId: string, caps: { start: string; end: string }, wall: (id: string) => string): Named =>
  swept(kernel, loop, kernel.extrudeWithHistory(loop.face, ...along, hashes(kernel, loop.face), HASHES), featureId, caps, wall);

/* Carrying names through an operation */

/** Names for `history.result`: inherited from the inputs, and `made` for new faces. */
function inherit(kernel: OcctKernel, inputs: Named[], history: EvolutionData, made: (sourceEdge: number | null) => FaceReference): FaceReference[] {
  const results = faces(kernel, history.result);
  const names: (FaceReference | undefined)[] = results.map(() => undefined);
  const modified = new Map<string, number[]>();
  for (const record of records(history.modifiedIndexed)) modified.set(`${record.input}:${record.index}`, record.faces);
  const deleted = new Set<string>();
  for (let i = 0; i < history.deletedIndexed.length; i += 2) deleted.add(`${history.deletedIndexed[i]}:${history.deletedIndexed[i + 1]}`);
  inputs.forEach((input, n) => faces(kernel, input.shape).forEach((face, i) => {
    let into = modified.get(`${n}:${i}`);
    if (!into?.length) {
      // Untouched faces appear in no history list: they are the same shape in the result.
      const same = deleted.has(`${n}:${i}`) ? -1 : results.findIndex(result => kernel.isSame(result, face));
      into = same < 0 ? [] : [same];
    }
    for (const position of into) names[position] ??= input.names[i];
  }));
  for (const record of records(history.edgeGeneratedIndexed)) {
    for (const position of record.faces) names[position] ??= made(record.index);
  }
  return names.map(name => name ?? made(null));
}

/** The single solid of an operation's result, with its names in that solid's face order. */
function onlySolid(kernel: OcctKernel, result: ShapeHandle, names: FaceReference[]): Named {
  const solids = kernel.getSubShapes(result, 'solid');
  if (!solids.length) throw new FeatureError('Nothing would be left of the solid.');
  if (solids.length > 1) throw new FeatureError('This would split the part into separate pieces. A part is one solid.');
  const [solid] = solids;
  if (!kernel.isValid(solid)) throw new FeatureError('The kernel could not build a valid solid from this.');
  const originals = faces(kernel, result);
  const ordered = faces(kernel, solid).map(face => names[originals.findIndex(original => kernel.isSame(original, face))]);
  return { shape: solid, names: disambiguate(kernel, solid, ordered) };
}

/* Edges */

/** Every drawable edge of a solid, named by the faces either side of it. */
function edgeTable(kernel: OcctKernel, solid: Named) {
  const edges = kernel.getSubShapes(solid.shape, 'edge');
  const { offsets, values } = kernel.ancestorsIndexed(solid.shape, 'edge', 'face');
  const table = edges.map((shape, position) => {
    const sides = Array.from(values.slice(offsets[position], offsets[position + 1]), face => solid.names[face]);
    const length = kernel.getLength(shape);
    return { shape, position, sides, length, midpoint: length > 1e-9 ? tuple(kernel.getLinearCenterOfMass(shape)) : [0, 0, 0] as Vec3, ref: null as EdgeReference | null };
  }).filter(edge => edge.length > 1e-9);
  const groups = new Map<string, typeof table>();
  for (const edge of table) {
    if (edge.sides.length !== 2) continue;
    const key = edge.sides.map(faceKey).sort().join('|');
    groups.set(key, [...groups.get(key) ?? [], edge]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => byPosition(a.midpoint, b.midpoint) || a.length - b.length).forEach((edge, index) => {
      const [first, second] = [...edge.sides].sort((a, b) => faceKey(a).localeCompare(faceKey(b)));
      edge.ref = { faces: [first, second], index };
    });
  }
  return table;
}

/** Finds an edge of the solid among a face's own, which run the way that face goes round. */
function faceEdges(kernel: OcctKernel, face: ShapeHandle): (edge: ShapeHandle) => ShapeHandle | undefined {
  const byHash = new Map<number, ShapeHandle[]>();
  for (const item of kernel.getSubShapes(face, 'edge')) {
    const hash = kernel.hashCode(item, HASHES), alike = byHash.get(hash);
    if (alike) alike.push(item); else byHash.set(hash, [item]);
  }
  return edge => byHash.get(kernel.hashCode(edge, HASHES))?.find(item => kernel.isSame(item, edge));
}

/** The direction to the material beside a straight edge, along the flat face `edgeOn` looks in. */
function localMaterialSide(kernel: OcctKernel, edgeOn: ReturnType<typeof faceEdges>, edge: ShapeHandle, normal: Vec3): Vec3 | null {
  const vertices = kernel.getSubShapes(edge, 'vertex').map(vertex => tuple(kernel.vertexPosition(vertex)));
  if (vertices.length < 2) return null;
  const a = toFaceUV(vertices[0], normal), b = toFaceUV(vertices[1], normal);
  const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(span > 1e-6)) return null;
  const faceEdge = edgeOn(edge);
  if (!faceEdge) return null;
  const tangent = vertices[1].map((value, i) => (value - vertices[0][i]) * (kernel.shapeOrientation(faceEdge) === 'forward' ? 1 : -1)) as unknown as Vec3;
  const length = Math.hypot(...tangent);
  return length > 1e-6 ? cross(normal, tangent).map(value => value / length) as unknown as Vec3 : null;
}

/** Where a hole's center is on its face: at its own position, or off the edges that hold it. */
function holeCenter(kernel: OcctKernel, solid: Named, feature: { at: [number, number]; metadata: Record<string, unknown> }, normal: Vec3, face: ShapeHandle, what = 'hole'): [number, number] {
  const held = heldPositions(feature.metadata);
  if (!held.length) return feature.at;
  const table = edgeTable(kernel, solid), edgeOn = faceEdges(kernel, face);
  const center = holdCenter(feature.at, held.map(({ edge: ref, distanceMm }) => {
    const edge = table.find(item => item.ref && edgeKey(item.ref) === edgeKey(ref));
    const inward = edge && localMaterialSide(kernel, edgeOn, edge.shape, normal);
    const [a, b] = edge ? kernel.getSubShapes(edge.shape, 'vertex').map(vertex => tuple(kernel.vertexPosition(vertex))) : [];
    if (!edge || !inward || Math.abs(distance(a, b) - edge.length) > 1e-4 * Math.max(1, edge.length)) {
      throw new FeatureError(`The straight edge this ${what} is dimensioned from is no longer on its face. Move the ${what}, or dimension it from another edge.`);
    }
    return { start: toFaceUV(a, normal), toward: toFaceUV(inward, normal), distanceMm };
  }));
  if (!center) throw new FeatureError(`The two edges this ${what} is dimensioned from are now parallel, so they no longer set its position. Move the ${what}, then dimension it again.`);
  return center;
}

/* Corners and round faces */

/** Every corner of a solid, named by the faces that meet there. */
function cornerTable(kernel: OcctKernel, solid: Named): KernelCorner[] {
  const vertices = kernel.getSubShapes(solid.shape, 'vertex');
  const { offsets, values } = kernel.ancestorsIndexed(solid.shape, 'vertex', 'face');
  const groups = new Map<string, { faces: FaceReference[]; point: Vec3 }[]>();
  vertices.forEach((vertex, position) => {
    const names = new Map(Array.from(values.slice(offsets[position], offsets[position + 1]), face => [faceKey(solid.names[face]), solid.names[face]]));
    if (names.size < 3) return;
    const keys = [...names.keys()].sort(), key = keys.join('|');
    groups.set(key, [...groups.get(key) ?? [], { faces: keys.map(item => names.get(item)!), point: tuple(kernel.vertexPosition(vertex)) }]);
  });
  return [...groups.values()].flatMap(group => group.sort((a, b) => byPosition(a.point, b.point)).map((corner, index) => ({ ...corner, index })));
}

/** Rounding noise a boolean or a turn leaves behind, removed. */
const tidy = (vector: Vec3): Vec3 => vector.map(value => Math.abs(value) < 1e-9 ? 0 : value) as unknown as Vec3;

function cylinderOf(kernel: OcctKernel, face: ShapeHandle): KernelCylinder | null {
  if (kernel.surfaceType(face) !== 'cylinder') return null;
  const data = kernel.surfaceData(face);
  if (data.kind !== 'cylinder') return null;
  const { uMin, uMax, vMin, vMax } = kernel.uvBounds(face);
  const point = tidy(tuple(data.location)), direction = tidy(tuple(data.axis));
  const u = (uMin + uMax) / 2, v = (vMin + vMax) / 2;
  const on = tuple(kernel.pointOnSurface(face, u, v));
  const out = add(add(on, point, -1), direction, -dot(add(on, point, -1), direction));
  return { point, direction, radiusMm: data.radius, fromMm: vMin, toMm: vMax, internal: dot(tuple(kernel.surfaceNormal(face, u, v)), out) < 0 };
}

/* Features */

/** The solids a cut, hole or pattern removes, built afresh against `solid`. A through-all one
 * reaches `pad` further, so a copy that lands somewhere thicker still goes through. */
type ToolMaker = (solid: Named, pad: number) => Named[];
interface Build {
  part: KernelPart;
  /** Every plane placed so far, datum planes first. */
  frames: Map<string, PlaneFrame>;
  makers: Map<string, ToolMaker>;
  /** Where each hole dimensioned from an edge was put. */
  holes: KernelEvaluation['holes'];
  /** The keyways and ring grooves cut so far. */
  seats: CutSeat[];
  /** The round faces radial seal grooves were cut in. */
  grooves: KernelGroove[];
  gauges: GrooveGauge[];
}
/** A seat as it was cut, with the round face it is in, the name of its floor, the frame a keyway was measured along and
 * the rings a bearing stands on and bears in. */
interface CutSeat { seat: Omit<KernelSeat, 'faceKey' | 'shoulder' | 'bearsMm'>; face: FaceReference; floor: string; frame?: ShaftFrame; rings?: SeatRings }
/** What a seal groove needs to stay whole: a thin skin of its walls and floor, which no cut may reach, and the
 * opening between them, which no boss may. */
interface GrooveGauge { featureId: string; skin: ShapeHandle; opening: ShapeHandle; brokenBy: string | null }
const newBuild = (part: KernelPart): Build => ({ part, frames: datumFrames(part), makers: new Map(), holes: {}, seats: [], grooves: [], gauges: [] });

function sketchFor(build: Build, sketchId: string): { sketch: SketchFeature; frame: PlaneFrame; profile: ProfileOutline } {
  const sketch = build.part.features.find((feature): feature is SketchFeature => feature.kind === 'sketch' && feature.id === sketchId);
  if (!sketch) throw new FeatureError('The sketch this feature uses is missing.');
  const frame = build.frames.get(planeKeyOf(sketch));
  if (!frame) throw new FeatureError('The sketch has a missing datum plane.');
  return { sketch, frame, profile: profileOf(sketch) };
}

/** A sketch on a face takes its plane from the solid as it stands at this point of the history. */
function placeSketch(kernel: OcctKernel, build: Build, sketch: SketchFeature, solid: Named | null): void {
  if (!sketch.face) return;
  const position = solid?.names.findIndex(name => faceKey(name) === faceKey(sketch.face!)) ?? -1;
  if (position < 0) throw new FeatureError('The face this sketch was drawn on no longer exists.');
  const face = faces(kernel, solid!.shape)[position];
  if (kernel.surfaceType(face) !== 'plane') throw new FeatureError('A sketch is drawn on a flat face, and this one is now curved.');
  build.frames.set(sketch.id, normalFrame(planarNormal(kernel, face), tuple(kernel.getSurfaceCenterOfMass(face))));
}

/** How far the solid reaches along `direction`, from the plane through the origin, or a little further. It only sizes
 * tools that must pass the solid, so the loose box, which always holds the exact one, is enough; on a blended face the
 * exact box takes the kernel longer than the cut. */
function reach(kernel: OcctKernel, shape: ShapeHandle, direction: Vec3): [number, number] {
  const box = kernel.getBoundingBox(shape, { precise: false });
  const corners = [box.xmin, box.xmax].flatMap(x => [box.ymin, box.ymax].flatMap(y => [box.zmin, box.zmax].map(z => dot([x, y, z], direction))));
  return [Math.min(...corners), Math.max(...corners)];
}
/** At least the solid's diagonal, for a length that has to pass it. */
const diagonal = (kernel: OcctKernel, shape: ShapeHandle): number => {
  const box = kernel.getBoundingBox(shape, { precise: false });
  return Math.hypot(box.xmax - box.xmin, box.ymax - box.ymin, box.zmax - box.zmin);
};

/** More of a shape than rounding in the kernel could account for. */
const isPart = (kernel: OcctKernel, piece: ShapeHandle, whole: ShapeHandle): boolean => kernel.getVolume(piece) > kernel.getVolume(whole) * 1e-7;

/** Mark each earlier groove whose skin a cut reaches, or whose opening a boss does. */
function markBroken(kernel: OcctKernel, build: Build, what: 'skin' | 'opening', reach: ShapeHandle, featureId: string): void {
  for (const gauge of build.gauges) {
    if (!gauge.brokenBy && isPart(kernel, kernel.common(gauge[what], reach), gauge[what])) gauge.brokenBy = featureId;
  }
}

/** A solid's volume, worked out once: on a curved solid it takes longer than the cut that made it. A cut or a boss
 * carries it on by what it removes or adds, so a solid with a blended face, whose volume took the kernel over a second
 * each time on a laptop, is not worked out again after every later cut. */
const volumes = new WeakMap<Named, number>();
function volumeOf(kernel: OcctKernel, solid: Named): number {
  const known = volumes.get(solid) ?? kernel.getVolume(solid.shape);
  volumes.set(solid, known);
  return known;
}
/** The volume two solids share: only their faces inside each other are worked out, not the whole of either. */
const overlap = (kernel: OcctKernel, a: ShapeHandle, b: ShapeHandle): number => kernel.getVolume(kernel.common(a, b));

function subtract(kernel: OcctKernel, solid: Named, tool: Named, featureId: string, miss: string): Named {
  const before = volumeOf(kernel, solid);
  const history = kernel.cutWithHistory(solid.shape, tool.shape, [...hashes(kernel, solid.shape), ...hashes(kernel, tool.shape)], HASHES);
  const names = inherit(kernel, [solid, tool], history, () => ({ featureId, face: 'cut' }));
  const next = onlySolid(kernel, history.result, names);
  const removed = overlap(kernel, solid.shape, tool.shape);
  if (!(removed > before * 1e-9)) throw new FeatureError(miss);
  volumes.set(next, before - removed);
  checkSeat(kernel, solid, next, tool);
  return next;
}

/** Cut a tool out of the part as it stands, and mark the earlier grooves it reaches. */
function removeMaterial(kernel: OcctKernel, build: Build, solid: Named, tool: Named, featureId: string, miss: string): Named {
  const next = subtract(kernel, solid, tool, featureId, miss);
  markBroken(kernel, build, 'skin', tool.shape, featureId);
  return next;
}

/** A head needs material under it: where a tool cuts a seat, the wall of its hole has to start at the bottom of that seat. */
function checkSeat(kernel: OcctKernel, before: Named, after: Named, tool: Named): void {
  const made = (base: string) => tool.names.findIndex(name => unsplit(name.face).split('@')[0] === base);
  const seat = made('seat'), wall = made('wall');
  if (seat < 0) return;
  const handles = faces(kernel, tool.shape), bore = cylinderOf(kernel, handles[wall])!;
  const ends = (cylinder: KernelCylinder): Vec3[] => [cylinder.fromMm, cylinder.toMm].map(along => add(cylinder.point, cylinder.direction, along));
  const start = tuple(kernel.getSurfaceCenterOfMass(handles[made('start')]));
  const [floor] = ends(bore).sort((a, b) => distance(a, start) - distance(b, start));
  const [, copy] = tool.names[wall].face.split('@'), source = copy ? unsplit(copy).slice(copy.indexOf('.') + 1) : tool.names[wall].featureId;
  const left = faces(kernel, after.shape).some((face, i) => {
    const cylinder = madeBy(after.names[i], 'wall', source) ? cylinderOf(kernel, face) : null;
    return cylinder && Math.abs(cylinder.radiusMm - bore.radiusMm) < 1e-6 && ends(cylinder).some(end => distance(end, floor) < 1e-4);
  });
  if (left) return;
  const kind = made('seat-floor') < 0 ? 'countersink' : 'counterbore';
  const inside = add(start, add(floor, start, -1), 1e-3), [x, y, z] = inside;
  const drilled = !kernel.containsPoint(before.shape, { x, y, z }) && faces(kernel, before.shape).some(face => {
    const cylinder = cylinderOf(kernel, face);
    if (!cylinder?.internal) return false;
    const along = dot(add(inside, cylinder.point, -1), cylinder.direction);
    return distance(add(cylinder.point, cylinder.direction, along), inside) < cylinder.radiusMm;
  });
  if (drilled) throw new FeatureError(`There is already a hole where this ${kind} goes. Remove that hole first, then add this one.`);
  throw new FeatureError(`The ${kind} is as deep as the part is thick here, so no hole is left under the head. Use a thicker part or a smaller screw.`);
}

function planarNormal(kernel: OcctKernel, face: ShapeHandle): Vec3 {
  const { uMin, uMax, vMin, vMax } = kernel.uvBounds(face);
  // Remove the negative zeros and rounding noise a rotated frame leaves behind.
  return tidy(tuple(kernel.surfaceNormal(face, (uMin + uMax) / 2, (vMin + vMax) / 2)));
}

/** Join a new boss to the solid. Faces that now lie on one surface become one, under the
 * name the earlier feature gave it. */
function addMaterial(kernel: OcctKernel, build: Build, solid: Named, boss: Named, featureId: string): Named {
  const before = volumeOf(kernel, solid);
  const fused = kernel.fuseWithHistory(solid.shape, boss.shape, [...hashes(kernel, solid.shape), ...hashes(kernel, boss.shape)], HASHES);
  if (kernel.getSubShapes(fused.result, 'solid').length > 1) {
    throw new FeatureError('This does not touch the solid. A part is one piece, so move its sketch onto the part.');
  }
  const joined: Named = { shape: fused.result, names: inherit(kernel, [solid, boss], fused, () => ({ featureId, face: 'boss' })) };
  const merged = kernel.unifySameDomainWithHistory(joined.shape, hashes(kernel, joined.shape), HASHES);
  const age = (name: FaceReference) => build.part.features.findIndex(feature => feature.id === name.featureId);
  const earliestFirst = joined.names.map((name, index) => ({ name, index }))
    .sort((a, b) => age(a.name) - age(b.name) || a.name.face.localeCompare(b.name.face));
  const into = new Map<number, number[]>();
  for (const record of records(merged.modifiedIndexed)) into.set(record.index, record.faces);
  const results = faces(kernel, merged.result), handles = faces(kernel, joined.shape);
  const names: (FaceReference | undefined)[] = results.map(() => undefined);
  for (const { name, index } of earliestFirst) {
    const positions = into.get(index) ?? [results.findIndex(result => kernel.isSame(result, handles[index]))];
    for (const position of positions) if (position >= 0) names[position] ??= name;
  }
  const next = onlySolid(kernel, merged.result, names.map(name => name ?? { featureId, face: 'boss' }));
  const added = volumeOf(kernel, boss) - overlap(kernel, solid.shape, boss.shape);
  if (!(added > before * 1e-9)) {
    throw new FeatureError('This adds nothing: it is inside the solid already. Make it larger or move its sketch.');
  }
  volumes.set(next, before + added);
  markBroken(kernel, build, 'opening', boss.shape, featureId);
  return next;
}

function findFace(kernel: OcctKernel, solid: Named, ref: FaceReference): ShapeHandle {
  const position = solid.names.findIndex(name => faceKey(name) === faceKey(ref));
  if (position < 0) throw new FeatureError('The face this feature was placed on no longer exists.');
  return faces(kernel, solid.shape)[position];
}

function flatFace(kernel: OcctKernel, solid: Named | null, ref: FaceReference, what: string): PlaneFrame {
  if (!solid) throw new FeatureError('There is no solid to take a face from yet.');
  const face = findFace(kernel, solid, ref);
  if (kernel.surfaceType(face) !== 'plane') throw new FeatureError(what);
  return normalFrame(planarNormal(kernel, face), tuple(kernel.getSurfaceCenterOfMass(face)));
}

/** The frame of a datum plane, an earlier plane feature or a flat face. */
function baseFrame(kernel: OcctKernel, build: Build, solid: Named | null, base: PlaneBase): PlaneFrame | null {
  return base.kind === 'face' ? flatFace(kernel, solid, base.face, 'A plane is offset from a flat face.') : build.frames.get(base.planeId) ?? null;
}

function planePoint(kernel: OcctKernel, build: Build, solid: Named | null, point: PlanePoint): Vec3 {
  if (point.kind === 'sketch-point') {
    const sketch = build.part.features.find((feature): feature is SketchFeature => feature.kind === 'sketch' && feature.id === point.sketchId);
    const frame = sketch && build.frames.get(planeKeyOf(sketch)), uv = sketch?.points.find(item => item.id === point.pointId)?.uv;
    if (!frame || !uv) throw new FeatureError('A sketch point this plane goes through no longer exists.');
    return framePoint(frame, ...uv);
  }
  const key = point.faces.map(faceKey).sort().join('|');
  const corner = solid && cornerTable(kernel, solid).find(item => item.index === point.index && item.faces.map(faceKey).sort().join('|') === key);
  if (!corner) throw new FeatureError('A corner this plane goes through no longer exists.');
  return corner.point;
}

/* Copies */

/** A tool moved or mirrored, its faces named after the copy that owns them. */
function copyOf(kernel: OcctKernel, tool: Named, matrix: Transform, featureId: string, copy: number): Named {
  const shape = kernel.transform(tool.shape, [...matrix]);
  return { shape, names: tool.names.map(name => ({ featureId, face: `${name.face}@${copy}.${name.featureId}` })) };
}

function references(kernel: OcctKernel, build: Build, solid: Named): PatternReferences {
  return {
    mirrorPlane: about => baseFrame(kernel, build, solid, about),
    cylinderAxis: ref => {
      const cylinder = cylinderOf(kernel, findFace(kernel, solid, ref));
      if (!cylinder) throw new FeatureError('A circular pattern turns about a part axis or a round face.');
      return cylinder;
    },
    edgeDirection: ref => {
      const edge = edgeTable(kernel, solid).find(item => item.ref && edgeKey(item.ref) === edgeKey(ref));
      if (!edge || kernel.curveType(edge.shape) !== 'line') return null;
      const [a, b] = kernel.getSubShapes(edge.shape, 'vertex').map(vertex => tuple(kernel.vertexPosition(vertex)));
      return edgeDirection(a, b);
    },
  };
}

/* Threads */

/** A thread changes no geometry. It is refused where its size cannot be cut. */
function checkThread(kernel: OcctKernel, solid: Named, feature: ThreadFeature): void {
  const cylinder = cylinderOf(kernel, findFace(kernel, solid, feature.face));
  if (!cylinder) throw new FeatureError('A thread goes on a round hole or shaft.');
  const diameterMm = cylinder.radiusMm * 2;
  if (!threadFits(feature, diameterMm, cylinder.internal)) {
    throw new FeatureError(`${feature.designation} does not fit this ${Number(diameterMm.toFixed(3))} mm ${cylinder.internal ? 'hole' : 'shaft'}.`);
  }
  const length = cylinder.toMm - cylinder.fromMm;
  if (feature.lengthMm !== null && feature.lengthMm > length + 1e-6) throw new FeatureError(`The thread is longer than the ${Number(length.toFixed(3))} mm surface it is on.`);
}

/** The thread a hole or a screw carries by being made for a standard size, one mark on each of its round faces. */
function impliedThreads(kernel: OcctKernel, handles: ShapeHandle[], solid: Named, feature: PartFeature): KernelThread[] {
  // A pin has no thread.
  const standard = feature.kind === 'fastener' ? isScrewReference(feature.standard) ? feature.standard : undefined
    : feature.kind === 'hole' && isScrewHole(feature.standard) && feature.standard.fit === 'tapped' && followsStandard(feature.diameterMm, feature.standard) ? feature.standard : undefined;
  const size = standard && threadInfo(standard.thread);
  if (!size) return [];
  const face = feature.kind === 'fastener' ? 'shank' : 'wall';
  return solid.names.flatMap((name, i) => {
    const cylinder = madeBy(name, face, feature.id) ? cylinderOf(kernel, handles[i]) : null;
    return cylinder ? [threadOn(cylinder, { featureId: feature.id, lengthMm: null, diameterMm: size.diameterMm, pitchMm: size.pitchMm })] : [];
  });
}

/** Where each thread is drawn on the finished solid. A thread whose face a later feature removed is not drawn. */
function threadMarks(kernel: OcctKernel, part: KernelPart, solid: Named, built: number): KernelThread[] {
  const handles = faces(kernel, solid.shape);
  return part.features.slice(0, built).flatMap(feature => {
    if (feature.kind === 'fastener' || feature.kind === 'hole') return impliedThreads(kernel, handles, solid, feature);
    if (feature.kind !== 'thread') return [];
    // A face a later feature split keeps the name, with a number.
    const pieces = solid.names.flatMap((name, i) => name.featureId === feature.face.featureId && unsplit(name.face) === unsplit(feature.face.face) ? [i] : []);
    const cylinders = pieces.flatMap(i => cylinderOf(kernel, handles[i]) ?? []);
    if (!cylinders.length) return [];
    const [first] = cylinders;
    return [threadOn(
      { ...first, fromMm: Math.min(...cylinders.map(item => item.fromMm)), toMm: Math.max(...cylinders.map(item => item.toMm)) },
      { ...feature, featureId: feature.id },
    )];
  });
}

type Fastener = Extract<PartFeature, { kind: 'fastener' }>;
const isScrewReference = (standard: Fastener['standard']): standard is ScrewReference => standard.component === 'screw';

/** A standard pin, running down -Z from its origin. A clevis pin has its head above the origin and the
 * hole its split pin goes through near the far end. A dowel has a short chamfer at each end, drawn at 45°
 * over half the standard's chamfer length. */
function pinSolid(kernel: OcctKernel, featureId: string, reference: PinReference): Named {
  const { diameterMm, chamferMm, head } = pinDims(reference);
  const { lengthMm } = reference, radius = diameterMm / 2, chamfer = chamferMm / 2;
  const up = (shape: ShapeHandle, z: number) => kernel.translate(shape, 0, 0, z);
  let shape: ShapeHandle;
  if (head) {
    shape = kernel.fuseAll([up(kernel.makeCylinder(radius, lengthMm), -lengthMm), kernel.makeCylinder(head.diameterMm / 2, head.heightMm)]);
    const hole = kernel.makeCircleEdge({ x: -diameterMm, y: 0, z: head.splitHoleFromEndMm - lengthMm }, { x: 1, y: 0, z: 0 }, head.splitHoleMm / 2);
    shape = kernel.cut(shape, kernel.extrude(kernel.makeFace(kernel.makeWire([hole])), diameterMm * 2, 0, 0));
  } else {
    shape = kernel.fuseAll([
      up(kernel.makeCone(radius - chamfer, radius, chamfer), -lengthMm),
      up(kernel.makeCylinder(radius, lengthMm - 2 * chamfer), chamfer - lengthMm),
      up(kernel.makeCone(radius, radius - chamfer, chamfer), -chamfer),
    ]);
  }
  const names = faces(kernel, shape).map((handle): FaceReference => {
    const of = (face: string) => ({ featureId, face });
    if (kernel.surfaceType(handle) === 'plane') {
      const height = tuple(kernel.getSurfaceCenterOfMass(handle))[2];
      if (Math.abs(height + lengthMm) < 1e-6) return of('tip');
      return of(head && Math.abs(height) < 1e-6 ? 'under-head' : head ? 'head-top' : 'end');
    }
    const cylinder = cylinderOf(kernel, handle);
    if (!cylinder) return of('chamfer');
    return of(cylinder.internal ? 'split-hole' : Math.abs(cylinder.radiusMm - radius) < 1e-6 ? 'shank' : 'head');
  });
  return onlySolid(kernel, shape, names);
}

/** The tool of a hole with a counterbore or a countersink: one profile turned about the hole's axis, so
 * its bore is a single face called "wall", as a plain hole's is, and its seat is named apart. */
function seatedTool(kernel: OcctKernel, featureId: string, center: Vec3, inward: Vec3, radiusMm: number, lengthMm: number, seat: SeatDims): Named {
  const outer = seat.diameterMm / 2, deep = seat.depthMm;
  const outline: [number, number][] = [[0, 0], [outer, 0], ...seat.kind === 'counterbore' ? [[outer, deep] as [number, number]] : [], [radiusMm, deep], [radiusMm, lengthMm], [0, lengthMm]];
  return turnedTool(kernel, featureId, center, inward, outline, {
    flat: down => Math.abs(down) < 1e-6 ? 'start' : Math.abs(down - lengthMm) < 1e-6 ? 'floor' : 'seat-floor',
    round: radius => radius !== undefined && Math.abs(radius - radiusMm) < 1e-6 ? 'wall' : 'seat',
  });
}

/** A profile of [radius, distance along] points turned about an axis, its faces named by where they lie. */
function turnedTool(
  kernel: OcctKernel, featureId: string, origin: Vec3, along: Vec3, outline: [number, number][],
  name: { flat: (down: number) => string; round: (radiusMm: number | undefined) => string },
): Named {
  const across = faceAxes(along).u;
  const at = ([out, down]: readonly [number, number]) => xyz(add(add(origin, across, out), along, down));
  const face = kernel.makeFace(kernel.makeWire(outline.map((from, i) => kernel.makeLineEdge(at(from), at(outline[(i + 1) % outline.length])))));
  const shape = kernel.revolve(face, { point: xyz(origin), direction: xyz(along) }, Math.PI * 2);
  const names = faces(kernel, shape).map((handle): FaceReference => ({
    featureId,
    face: kernel.surfaceType(handle) === 'plane'
      ? name.flat(dot(add(tuple(kernel.getSurfaceCenterOfMass(handle)), origin, -1), along))
      : name.round(cylinderOf(kernel, handle)?.radiusMm),
  }));
  return onlySolid(kernel, shape, names);
}

/* Bearing seats */

/** An end of a shaft may be chamfered or rounded back this far and still be its end. */
const END_TREATMENT_MM = 2.5;

/** A ring of material that holds a bearing: round an axis from `origin`, up to `lengthMm` along it. */
interface SeatRing { origin: Vec3; along: Vec3; innerMm: number; outerMm: number; lengthMm: number }
/** What is behind a bearing's shoulder, and the skin of the bore or journal it bears on, from the shoulder to its far face. */
interface SeatRings { shoulder: SeatRing; surface: SeatRing }
/** How thick that skin is, on the diameter. */
const SKIN_MM = 0.1;

const seatRings = (shoulder: SeatRing, size: BearingSeatSize, internal: boolean): SeatRings => ({
  shoulder,
  surface: {
    origin: shoulder.origin, along: add([0, 0, 0], shoulder.along, -1), lengthMm: size.widthMm,
    innerMm: internal ? size.outerMm : size.boreMm - SKIN_MM, outerMm: internal ? size.outerMm + SKIN_MM : size.boreMm,
  },
});

const tube = (kernel: OcctKernel, origin: Vec3, along: Vec3, outline: [number, number][]): ShapeHandle =>
  turnedTool(kernel, '', origin, along, outline, { flat: () => 'flat', round: () => 'round' }).shape;
const ringTube = (kernel: OcctKernel, { origin, along, innerMm, outerMm }: SeatRing, lengthMm: number): ShapeHandle =>
  tube(kernel, origin, along, [[innerMm / 2, 0], [outerMm / 2, 0], [outerMm / 2, lengthMm], [innerMm / 2, lengthMm]]);

/** Whether any of the solid is at a ring's inner edge, where it starts. */
const standsOn = (kernel: OcctKernel, solid: Named, ring: SeatRing): boolean =>
  kernel.getVolume(kernel.common(solid.shape, ringTube(kernel, { ...ring, outerMm: ring.innerMm + SKIN_MM }, 0.01))) > 1e-6;

/** How far along a ring the solid goes without a gap anywhere round it: zero where it starts broken. */
function unbroken(kernel: OcctKernel, solid: Named, ring: SeatRing): number {
  const gaps = kernel.cut(ringTube(kernel, ring, ring.lengthMm), solid.shape);
  if (!(kernel.getVolume(gaps) > 1e-6)) return ring.lengthMm;
  const { origin, along } = ring, across = faceAxes(along).u;
  const rows = [across, cross(along, across), along].flatMap(axis => [...axis, -dot(axis, origin)]);
  return Math.max(0, kernel.getBoundingBox(kernel.transform(gaps, rows), false).zmin);
}

/** A bore the bearing drops into, flush with the face, on a shoulder with a bore through it. */
function cutBoreSeat(kernel: OcctKernel, build: Build, solid: Named, feature: Extract<BearingSeatFeature, { seat: 'bore' }>, size: BearingSeatSize): Named {
  const target = findFace(kernel, solid, feature.face);
  if (kernel.surfaceType(target) !== 'plane') throw new FeatureError('A bearing bore starts on a flat face. For a journal, pick a round shaft.');
  const normal = planarNormal(kernel, target);
  const at = holeCenter(kernel, solid, feature, normal, target, 'seat');
  if (heldPositions(feature.metadata).length) build.holes[feature.id] = at;
  const center = fromFaceUV(at, normal, tuple(kernel.getSurfaceCenterOfMass(target)));
  const inward = add([0, 0, 0], normal, -1);
  const bore = size.outerMm / 2, shoulder = size.housingShoulderMm / 2, deep = size.widthMm;
  if (feature.depthMm !== undefined && feature.depthMm <= deep) throw new FeatureError(`The depth is no more than the bearing's ${deep} mm width, so there is no shoulder. Make it deeper, or through all.`);
  const [low] = reach(kernel, solid.shape, normal);
  const length = feature.depthMm ?? Math.max(deep, dot(center, normal) - low) + 1;
  const tool = turnedTool(kernel, feature.id, center, inward, [[0, 0], [bore, 0], [bore, deep], [shoulder, deep], [shoulder, length], [0, length]], {
    flat: down => Math.abs(down) < 1e-6 ? 'start' : Math.abs(down - deep) < 1e-6 ? 'shoulder' : 'floor',
    round: radius => radius !== undefined && Math.abs(radius - bore) < 1e-6 ? 'bore' : 'wall',
  });
  const next = removeMaterial(kernel, build, solid, tool, feature.id, 'The seat misses the solid. Move its center onto the face.');
  const rings = seatRings({ origin: add(center, inward, deep), along: inward, innerMm: size.housingShoulderMm, outerMm: size.outerMm, lengthMm: length - deep }, size, true);
  if (!standsOn(kernel, next, rings.shoulder)) {
    throw new FeatureError(`Nothing is left to hold the bearing: the part is no thicker here than its ${deep} mm width, or a wider hole is already there. Use a thicker part or move the seat.`);
  }
  if (!standsOn(kernel, next, rings.surface)) {
    throw new FeatureError(`Nothing is left round the bearing: the part is no wider here than its ${size.outerMm} mm outside, or a wider hole is already there. Use a wider part or a smaller bearing.`);
  }
  build.seats.push({
    seat: { featureId: feature.id, diameterMm: size.outerMm, material: [{ fromMm: 0, toMm: deep }], internal: true },
    face: feature.face, floor: 'shoulder', rings,
  });
  return next;
}

/** A journal turned on the end of a round shaft. Its step is the shoulder, and where the shaft is wider than
 * the bearing's shield allows, a short collar of the shoulder's size stands between them. */
function cutShaftSeat(kernel: OcctKernel, build: Build, solid: Named, feature: Extract<BearingSeatFeature, { seat: 'shaft' }>, size: BearingSeatSize): Named {
  const pieces = roundPieces(kernel, solid, feature.face), cylinder = joinCylinders(pieces);
  if (cylinder.internal) throw new FeatureError('A journal goes on a round shaft. For a bearing in a bore, pick the flat face it goes into.');
  const radius = cylinder.radiusMm, diameterMm = radius * 2, journal = size.boreMm / 2;
  if (diameterMm <= size.boreMm + 0.01) {
    throw new FeatureError(`This shaft is ${mm(diameterMm)} mm, no thicker than the bearing's ${size.boreMm} mm bore, so there is no shoulder to stop it. Use a shaft of at least ${size.shaftShoulderMinMm} mm.`);
  }
  const frame = shaftFrame(cylinder, feature.fromFarEnd);
  const { shoulderAt, stepAt, collared, fits } = journalRun(size, diameterMm, feature.atMm, frame.lengthMm);
  if (stepAt > frame.lengthMm + 1e-6) throw new FeatureError(`The seat takes ${mm(stepAt)} mm of a surface that is ${mm(frame.lengthMm)} mm long. Use a longer shaft, or bring the bearing nearer the end.`);
  if (!fits) throw new FeatureError(`The seat takes all ${mm(frame.lengthMm)} mm of this surface, so no shoulder is left to stop the bearing. Use a longer shaft, or bring the bearing nearer the end.`);
  if (!slidesOn(kernel, solid, frame, radius, journal, size.outerMm / 2)) {
    throw new FeatureError('The shaft goes on past this end, so the bearing cannot slide onto it. Start from the other end.');
  }
  const outer = radius + 0.1, from = -END_TREATMENT_MM - 0.5, collar = size.shaftShoulderMaxMm / 2;
  const tool = turnedTool(kernel, feature.id, frame.start, frame.along, collared
    ? [[journal, from], [outer, from], [outer, stepAt], [collar, stepAt], [collar, shoulderAt], [journal, shoulderAt]]
    : [[journal, from], [outer, from], [outer, shoulderAt], [journal, shoulderAt]], {
    flat: down => Math.abs(down - shoulderAt) < 1e-6 ? 'shoulder' : Math.abs(down - stepAt) < 1e-6 ? 'step' : 'start',
    round: found => found !== undefined && Math.abs(found - journal) < 1e-6 ? 'journal' : found !== undefined && Math.abs(found - collar) < 1e-6 ? 'collar' : 'outer',
  });
  const next = removeMaterial(kernel, build, solid, tool, feature.id, 'The seat misses the solid.');
  const rings = seatRings({ origin: shaftPoint(frame, shoulderAt, 0, 0), along: frame.along, innerMm: size.boreMm, outerMm: Math.min(diameterMm, size.shaftShoulderMaxMm), lengthMm: SHOULDER_COLLAR_MM }, size, false);
  if (!standsOn(kernel, next, rings.surface)) {
    throw new FeatureError(`The hole in this shaft is too wide for the bearing's ${size.boreMm} mm bore, so no journal is left to hold it. Use a smaller hole, or a bearing with a larger bore.`);
  }
  build.seats.push({
    seat: { featureId: feature.id, diameterMm: mm(diameterMm), material: [{ fromMm: feature.atMm, toMm: shoulderAt }], internal: false },
    face: feature.face, floor: 'shoulder', rings,
  });
  return next;
}

/** Whether a part with a bore of `boreRadius`, this wide outside, can be slid onto a shaft from the end of its
 * frame: nothing past that end is wider than the bore, but for a chamfer or a rounded edge, which the seat cuts away. */
function slidesOn(kernel: OcctKernel, solid: Named, frame: ShaftFrame, radiusMm: number, boreRadius: number, outerRadius: number): boolean {
  const beside = radiusMm + 0.05, passes = boreRadius + 0.01, clear = Math.max(outerRadius, radiusMm + 1), far = -diagonal(kernel, solid.shape) - END_TREATMENT_MM;
  const path = tube(kernel, frame.start, frame.along, [[passes, far], [clear, far], [clear, 0], [beside, 0], [beside, -END_TREATMENT_MM], [passes, -END_TREATMENT_MM]]);
  return !(kernel.getVolume(kernel.common(solid.shape, path)) > 1e-3);
}

/* Coupling seats */

/** The end of a shaft turned to a coupling's bore, over the depth it goes into the hub. A shaft already that
 * size is left as it is, and only checked for room. */
function cutCouplingSeat(kernel: OcctKernel, build: Build, solid: Named, feature: CouplingSeatFeature): Named {
  const { sizeMm, boreMm } = feature.standard;
  const problem = fittingProblem({ component: 'coupling', sizeMm, boreMm, matingBoreMm: boreMm, spider: spiderGrades[0] });
  if (problem) throw new FeatureError(problem);
  const { hubMm } = couplingHub(sizeMm)!;
  const cylinder = joinCylinders(roundPieces(kernel, solid, feature.face));
  if (cylinder.internal) throw new FeatureError('A coupling goes on the end of a round shaft, and this surface is a bore.');
  const radius = cylinder.radiusMm, diameterMm = radius * 2, journal = boreMm / 2;
  if (diameterMm < boreMm - 0.01) throw new FeatureError(`This shaft is ${mm(diameterMm)} mm, thinner than the coupling's ${boreMm} mm bore, so the hub would not grip it. Use a ${boreMm} mm shaft, or choose a smaller bore.`);
  const frame = shaftFrame(cylinder, feature.fromFarEnd);
  if (hubMm > frame.lengthMm + 1e-6) throw new FeatureError(`The shaft goes ${hubMm} mm into the hub, and this surface is ${mm(frame.lengthMm)} mm long. Use a longer shaft end.`);
  if (!slidesOn(kernel, solid, frame, radius, journal, sizeMm / 2)) throw new FeatureError('The shaft goes on past this end, so the coupling cannot slide onto it. Start from the other end.');
  let next = solid;
  if (diameterMm > boreMm + 0.01) {
    const outer = radius + 0.1, from = -END_TREATMENT_MM - 0.5;
    const tool = turnedTool(kernel, feature.id, frame.start, frame.along, [[journal, from], [outer, from], [outer, hubMm], [journal, hubMm]], {
      flat: down => Math.abs(down - hubMm) < 1e-6 ? 'shoulder' : 'start',
      round: found => found !== undefined && Math.abs(found - journal) < 1e-6 ? 'journal' : 'outer',
    });
    next = removeMaterial(kernel, build, solid, tool, feature.id, 'The seat misses the solid.');
    const gripped: SeatRing = { origin: shaftPoint(frame, hubMm / 2, 0, 0), along: frame.along, innerMm: boreMm - SKIN_MM, outerMm: boreMm, lengthMm: 1 };
    if (!standsOn(kernel, next, gripped)) throw new FeatureError(`The hole in this shaft is too wide for the coupling's ${boreMm} mm bore, so nothing is left for the hub to grip. Use a smaller hole, or a larger bore.`);
  }
  build.seats.push({ seat: { featureId: feature.id, diameterMm: boreMm, material: [{ fromMm: 0, toMm: hubMm }], internal: false }, face: feature.face, floor: 'shoulder' });
  return next;
}

/* Lofts */

/** One closed loop of a profile, as a loft takes it. */
interface Section { wire: ShapeHandle; ids: string[] }

/** Blend smoothly through one loop of each profile. Each wall is named after the entity it starts
 * from on the profile that comes first in `rank`, so reordering or adding profiles keeps names. */
function blend(kernel: OcctKernel, sections: Section[], rank: number[], featureId: string): Named {
  const refused = 'The kernel could not blend these profiles. Check that they are in order and that none twists against the next.';
  let history: EvolutionData;
  try {
    history = kernel.loftWithHistory(sections.map(section => section.wire), true, false, [], HASHES);
  } catch {
    throw new FeatureError(refused);
  }
  const names: FaceReference[] = [];
  const name = (position: number, face: string) => { names[position] = { featureId, face }; };
  history.firstShapeIndexed.forEach(position => name(position, 'start'));
  history.lastShapeIndexed.forEach(position => name(position, 'end'));
  for (const record of [...records(history.edgeGeneratedIndexed)].sort((a, b) => rank[a.input] - rank[b.input])) {
    for (const position of record.faces) names[position] ??= { featureId, face: `side:${sections[record.input].ids[record.index]}` };
  }
  const count = faces(kernel, history.result).length;
  for (let i = 0; i < count; i++) if (!names[i]) throw new FeatureError('The kernel could not name every face it made.');
  if (!(kernel.getVolume(history.result) > 1e-6)) throw new FeatureError(refused);
  return { shape: history.result, names };
}

/** A loft's solid: the outlines blended, less each hole blended through the same profiles. */
function lofted(kernel: OcctKernel, build: Build, feature: LoftFeature): Named {
  const profiles = feature.sketchIds.map(id => {
    const { sketch, frame, profile } = sketchFor(build, id);
    closedProfile(profile);
    const loops = profileEdges(kernel, frame, profile, 0);
    const section = (edges: ShapeHandle[]): Section => {
      const wire = kernel.makeWire(edges);
      return { wire, ids: entityIds(kernel, wire, loops.edges, loops.ids) };
    };
    return {
      sketch, frame,
      outline: section(loops.outline),
      holes: loops.holes.map(edge => ({ section: section([edge]), center: tuple(kernel.getLinearCenterOfMass(edge)) }))
        .sort((a, b) => a.center[0] - b.center[0] || a.center[1] - b.center[1] || a.center[2] - b.center[2]),
    };
  });
  checkLoftPlanes(profiles);
  const [first] = profiles;
  const uneven = profiles.find(item => item.holes.length !== first.holes.length);
  if (uneven) {
    const holes = (item: typeof first) => `${item.sketch.name} has ${item.holes.length || 'no'} ${item.holes.length === 1 ? 'hole' : 'holes'}`;
    throw new FeatureError(`Every profile needs the same number of holes: ${holes(first)} and ${holes(uneven)}.`);
  }
  const history = build.part.features.map(item => item.id);
  const rank = profiles.map(item => history.indexOf(item.sketch.id));
  const outer = blend(kernel, profiles.map(item => item.outline), rank, feature.id);
  let solid = onlySolid(kernel, outer.shape, outer.names);
  const chains = first.holes.map(hole => [hole]);
  for (const { holes } of profiles.slice(1)) {
    const next = pairClosest(chains.map(chain => chain[chain.length - 1].center), holes.map(hole => hole.center));
    chains.forEach((chain, i) => chain.push(holes[next[i]]));
  }
  for (const chain of chains) {
    solid = subtract(kernel, solid, blend(kernel, chain.map(hole => hole.section), rank, feature.id), feature.id, 'A hole through these profiles removes nothing.');
  }
  return solid;
}

/** Profiles need a plane each, and parallel ones have to come in order: a blend that turns back passes through itself. */
function checkLoftPlanes(profiles: { sketch: SketchFeature; frame: PlaneFrame }[]): void {
  const parallel = (a: Vec3, b: Vec3) => Math.abs(dot(a, b)) > 1 - 1e-9;
  profiles.forEach((profile, i) => {
    const same = profiles.slice(i + 1).find(other => parallel(profile.frame.n, other.frame.n)
      && Math.abs(dot(add(other.frame.origin, profile.frame.origin, -1), profile.frame.n)) < 1e-6);
    if (same) throw new FeatureError(`${profile.sketch.name} and ${same.sketch.name} are on the same plane. Put each profile on its own plane.`);
  });
  const { n } = profiles[0].frame;
  if (!profiles.every(profile => parallel(profile.frame.n, n))) return;
  const heights = profiles.map(profile => dot(profile.frame.origin, n));
  const sense = Math.sign(heights[1] - heights[0]);
  const turned = heights.findIndex((height, i) => i > 1 && Math.sign(height - heights[i - 1]) !== sense);
  if (turned >= 0) throw new FeatureError(`${profiles[turned].sketch.name} is out of order. List the profiles as their planes follow one another.`);
}

/* Keyways and retaining ring grooves */

/** The faces a round surface is in, more than one where something split it. */
function piecesOf(kernel: OcctKernel, solid: Named, ref: FaceReference): ShapeHandle[] {
  const handles = faces(kernel, solid.shape);
  return solid.names.flatMap((name, i) => name.featureId === ref.featureId && unsplit(name.face) === unsplit(ref.face) ? [handles[i]] : []);
}

/** The pieces of the round surface a reference names. */
function roundPieces(kernel: OcctKernel, solid: Named, ref: FaceReference): KernelCylinder[] {
  const pieces = piecesOf(kernel, solid, ref);
  if (!pieces.length) throw new FeatureError('The face this feature was placed on no longer exists.');
  const cylinders = pieces.flatMap(face => cylinderOf(kernel, face) ?? []);
  const turns = pieces.map(face => { const { uMin, uMax } = kernel.uvBounds(face); return uMax - uMin; });
  const sameAxis = (a: KernelCylinder, b: KernelCylinder) => {
    const off = add(b.point, a.point, -1);
    return Math.hypot(...add(off, a.direction, -dot(off, a.direction))) < 1e-6 && Math.abs(dot(a.direction, b.direction)) > 1 - 1e-9;
  };
  // A fillet is a cylinder too, but only part of the way round: what counts is how far round the pieces side by side go.
  const turn = Math.max(...cylinders.map(piece => {
    const middle = (piece.fromMm + piece.toMm) / 2;
    return cylinders.reduce((sum, item, i) => sameAxis(piece, item) && item.fromMm < middle && item.toMm > middle ? sum + turns[i] : sum, 0);
  }));
  if (cylinders.length !== pieces.length || turn < Math.PI * 1.5) throw new FeatureError('This goes on a round shaft or bore.');
  return cylinders;
}

/** The seats as the finished solid leaves them: a key bears only on what later features kept of its surface, and a
 * bearing on what they kept of its shoulder and its bore or journal. */
const seatMarks = (kernel: OcctKernel, solid: Named, seats: CutSeat[]): KernelSeat[] => seats.map(({ seat, face, floor, frame, rings }) => {
  const named = (ref: FaceReference) => solid.names.find(name => unsplit(faceKey(name)) === unsplit(faceKey(ref)));
  return {
    ...seat, faceKey: faceKey(named({ featureId: seat.featureId, face: floor }) ?? named(face) ?? face),
    ...frame && { material: materialAlong(frame, piecesOf(kernel, solid, face).flatMap(item => cylinderOf(kernel, item) ?? [])) },
    ...rings && { shoulder: shoulderOf(kernel, solid, rings.shoulder, seat.internal), bearsMm: mm(unbroken(kernel, solid, rings.surface)) },
  };
});

const mm = (value: number) => Number(value.toFixed(3));

function shoulderOf(kernel: OcctKernel, solid: Named, ring: SeatRing, internal: boolean): KernelSeat['shoulder'] {
  const behindMm = mm(unbroken(kernel, solid, ring));
  return { diameterMm: mm(internal ? ring.innerMm : ring.outerMm), behindMm: internal ? behindMm : null, whole: behindMm > 0 };
}

/** A solid swept from a closed loop, its walls named by the loop's entities. */
function sweptLoop(kernel: OcctKernel, edges: ShapeHandle[], ids: string[], along: Vec3, featureId: string, holes: number = 0): Named {
  const wire = (items: ShapeHandle[]) => kernel.makeWire(items);
  const outline = kernel.makeFace(wire(edges.slice(0, edges.length - holes)));
  const face = holes ? kernel.addHolesInFace(outline, edges.slice(edges.length - holes).map(edge => wire([edge]))) : outline;
  return prism(kernel, { face, edges, ids }, along, featureId, { start: 'start', end: 'end' }, id => id);
}

function cutKeyway(kernel: OcctKernel, build: Build, solid: Named, feature: KeywayFeature): Named {
  const pieces = roundPieces(kernel, solid, feature.face), cylinder = joinCylinders(pieces);
  const { radiusMm, internal } = cylinder;
  const { standard, form, lengthMm } = feature.standard;
  const seat = keySeat(standard, radiusMm * 2);
  if (!seat) throw new FeatureError(keyProblem(standard, radiusMm * 2)!);
  const frame = shaftFrame(cylinder, feature.fromFarEnd, feature.angleDeg);
  const half = seat.widthMm / 2, side = Math.sqrt(radiusMm ** 2 - half ** 2);
  const line = (a: Vec3, b: Vec3) => kernel.makeLineEdge(xyz(a), xyz(b));
  let tool: Named;
  if (internal) {
    // Broached the whole length of the bore.
    const inner = side - 0.1;
    const corner = (t: number, r: number) => shaftPoint(frame, 0, t, r);
    const corners = [corner(-half, inner), corner(half, inner), corner(half, seat.hubFloorMm), corner(-half, seat.hubFloorMm)];
    tool = sweptLoop(kernel, corners.map((point, i) => line(point, corners[(i + 1) % 4])), ['inner', 'side-a', 'floor', 'side-b'], add([0, 0, 0], frame.along, frame.lengthMm), feature.id);
  } else {
    const from = feature.atMm, to = from + lengthMm;
    if (to > frame.lengthMm + 1e-6) throw new FeatureError(`The keyway ends ${mm(to)} mm along a surface that is ${mm(frame.lengthMm)} mm long. Shorten the key or move it toward the end.`);
    if (form === 'A' && lengthMm <= seat.widthMm) throw new FeatureError(`A form A key is longer than it is wide: this one is ${mm(seat.widthMm)} mm wide.`);
    if (seat.shaftFloorMm <= 0) throw new FeatureError('The keyseat is deeper than the shaft.');
    const point = (s: number, t: number) => shaftPoint(frame, s, t, seat.shaftFloorMm);
    let edges: ShapeHandle[], ids: string[];
    if (form === 'A') {
      edges = [
        line(point(from + half, -half), point(to - half, -half)),
        kernel.makeArcEdge(xyz(point(to - half, -half)), xyz(point(to, 0)), xyz(point(to - half, half))),
        line(point(to - half, half), point(from + half, half)),
        kernel.makeArcEdge(xyz(point(from + half, half)), xyz(point(from, 0)), xyz(point(from + half, -half))),
      ];
      ids = ['side-a', 'end-b', 'side-b', 'end-a'];
    } else {
      const corners = [point(from, -half), point(to, -half), point(to, half), point(from, half)];
      edges = corners.map((corner, i) => line(corner, corners[(i + 1) % 4]));
      ids = ['side-a', 'end-b', 'side-b', 'end-a'];
    }
    tool = sweptLoop(kernel, edges, ids, add([0, 0, 0], frame.out, radiusMm + 0.1 - seat.shaftFloorMm), feature.id);
  }
  const next = removeMaterial(kernel, build, solid, tool, feature.id, 'The keyway misses the solid.');
  build.seats.push({
    seat: { featureId: feature.id, diameterMm: mm(radiusMm * 2), material: materialAlong(frame, pieces), internal },
    face: feature.face, floor: internal ? 'floor' : 'start', frame,
  });
  return next;
}

function cutGroove(kernel: OcctKernel, build: Build, solid: Named, feature: RingGrooveFeature): Named {
  const pieces = roundPieces(kernel, solid, feature.face), cylinder = joinCylinders(pieces);
  const { internal } = cylinder, standard = ringStandardFor(internal);
  if (feature.standard.standard !== standard) {
    throw new FeatureError(internal ? 'This groove was sized for a ring round a shaft, and its surface is now a bore. Pick the bore again to size a DIN 472 ring.'
      : 'This groove was sized for a ring in a bore, and its surface is now a shaft. Pick the shaft again to size a DIN 471 ring.');
  }
  const diameterMm = cylinder.radiusMm * 2;
  const ring = ringSize(diameterMm, standard);
  if (!ring) throw new FeatureError(ringProblem(diameterMm, standard)!);
  const frame = shaftFrame(cylinder, feature.fromFarEnd);
  const from = feature.atMm, to = from + ring.grooveWidthMm;
  if (to > frame.lengthMm + 1e-6) throw new FeatureError(`The groove ends ${mm(to)} mm along a surface that is ${mm(frame.lengthMm)} mm long. Move it toward the end.`);
  const centre = xyz(shaftPoint(frame, from, 0, 0));
  const circle = (radius: number) => kernel.makeCircleEdge(centre, xyz(frame.along), radius);
  // A bore's groove opens inward, so its floor is the outer circle.
  const [edges, ids] = internal ? [[circle(ring.grooveDiameterMm / 2), circle(cylinder.radiusMm - 0.1)], ['floor', 'inner']]
    : [[circle(cylinder.radiusMm + 0.1), circle(ring.grooveDiameterMm / 2)], ['outer', 'floor']];
  const tool = sweptLoop(kernel, edges, ids, add([0, 0, 0], frame.along, ring.grooveWidthMm), feature.id, 1);
  if (internal) {
    const beyond: SeatRing = { origin: shaftPoint(frame, from, 0, 0), along: frame.along, innerMm: ring.grooveDiameterMm, outerMm: ring.grooveDiameterMm + SKIN_MM, lengthMm: ring.grooveWidthMm };
    if (unbroken(kernel, solid, beyond) < ring.grooveWidthMm - 1e-6) {
      throw new FeatureError(`The wall round this bore is too thin for the groove, which is cut out to ${mm(ring.grooveDiameterMm)} mm. Use a thicker wall or a smaller bore.`);
    }
  }
  const next = removeMaterial(kernel, build, solid, tool, feature.id, 'The groove misses the solid.');
  build.seats.push({ seat: { featureId: feature.id, diameterMm: mm(diameterMm), material: materialAlong(frame, pieces), internal }, face: feature.face, floor: 'floor' });
  return next;
}

/** An insert, rivet, die spring or coupling, turned from its envelope's profile: a spring is drawn as the tube
 * it fills, and a coupling as its two hubs and the spider between, without its jaws or screws. */
function fittingSolid(kernel: OcctKernel, featureId: string, reference: FittingReference): Named {
  const geometry = referenceGeometry(reference);
  if (geometry.kind !== 'stack') throw new FeatureError('This part has no solid.');
  const { sections, baseMm } = geometry;
  const up: Vec3 = [0, 0, 1], origin: Vec3 = [0, 0, baseMm];
  const lengthMm = sections.reduce((sum, section) => sum + section.lengthMm, 0);
  // The outline runs out along the bottom, up the outside, in along the top and down the bores.
  const outside: [number, number][] = [], inside: [number, number][] = [];
  let at = 0;
  for (const { sizeMm, boreMm, lengthMm: run } of sections) {
    outside.push([sizeMm / 2, at], [sizeMm / 2, at + run]);
    inside.push([(boreMm ?? 0) / 2, at], [(boreMm ?? 0) / 2, at + run]);
    at += run;
  }
  const outline = [...outside, ...inside.reverse()].filter((point, i, all) => {
    const [r, z] = point, [beforeR, beforeZ] = all[(i + all.length - 1) % all.length];
    return Math.abs(r - beforeR) > 1e-9 || Math.abs(z - beforeZ) > 1e-9;
  });
  const widest = Math.max(...sections.map(section => section.sizeMm)) / 2;
  const [top, bottom] = reference.component === 'rivet' ? ['head-top', 'tip'] : ['top', 'bottom'];
  return turnedTool(kernel, featureId, origin, up, outline, {
    flat: down => Math.abs(down) < 1e-6 ? bottom : Math.abs(down - lengthMm) < 1e-6 ? top : reference.component === 'rivet' ? 'under-head' : 'step',
    round: radius => radius === undefined ? 'outer' : reference.component === 'rivet' ? Math.abs(radius - reference.diameterMm / 2) < 1e-6 ? 'shank' : 'head'
      : Math.abs(radius - widest) < 1e-6 ? 'outer' : reference.component === 'insert' ? 'thread' : 'bore',
  });
}

/** A standard screw or pin. A screw has its shank running down -Z from under the head, the head above, and its
 * hex socket. A dome or a cross recess is not modeled, and a socket is drawn half the head's height deep. */
function fastenerSolid(kernel: OcctKernel, feature: Fastener): Named {
  const problem = referenceProblem(feature.standard);
  if (problem) throw new FeatureError(problem);
  const { standard } = feature;
  if (standard.component === 'pin') return pinSolid(kernel, feature.id, standard);
  if (standard.component !== 'screw') return fittingSolid(kernel, feature.id, standard);
  const { diameterMm, headMm, headHeightMm, socketMm } = screwDims(standard);
  const { lengthMm, type } = standard, head = screwTypes[type].head;
  // A countersunk screw's length is overall, so its head is within it and nothing is above its origin.
  const cone = head === 'countersunk';
  const hexagon = (acrossFlatsMm: number, fromMm: number, heightMm: number) => {
    const corners = sectionCorners({ shape: 'hexagon', sizeMm: acrossFlatsMm, boreMm: null, lengthMm: heightMm });
    const point = ([u, v]: readonly number[]) => ({ x: u, y: v, z: fromMm });
    const edges = corners.map((from, i) => kernel.makeLineEdge(point(from), point(corners[(i + 1) % corners.length])));
    return kernel.extrude(kernel.makeFace(kernel.makeWire(edges)), 0, 0, heightMm);
  };
  let shape = kernel.translate(kernel.makeCylinder(diameterMm / 2, cone ? lengthMm - headHeightMm : lengthMm), 0, 0, -lengthMm);
  if (cone) shape = kernel.fuseAll([shape, kernel.translate(kernel.makeCone(diameterMm / 2, headMm / 2, headHeightMm), 0, 0, -headHeightMm)]);
  else if (head !== 'none') shape = kernel.fuseAll([shape, head === 'hex' ? hexagon(headMm, 0, headHeightMm) : kernel.makeCylinder(headMm / 2, headHeightMm)]);
  const top = overallLength(type) ? 0 : headHeightMm;
  if (socketMm) {
    const depth = head === 'none' ? Math.min(socketMm, lengthMm / 2) : headHeightMm / 2;
    shape = kernel.cut(shape, hexagon(socketMm, top - depth, depth + 1));
  }
  const names = faces(kernel, shape).map((handle): FaceReference => {
    const of = (face: string) => ({ featureId: feature.id, face });
    if (kernel.surfaceType(handle) === 'plane') {
      const height = tuple(kernel.getSurfaceCenterOfMass(handle))[2], up = planarNormal(kernel, handle)[2];
      if (Math.abs(up) < 0.5) return of('flat');
      return of(Math.abs(height - top) < 1e-6 ? 'head-top' : Math.abs(height + lengthMm) < 1e-6 ? 'tip' : up < 0 ? 'under-head' : 'socket');
    }
    const cylinder = cylinderOf(kernel, handle);
    return of(cylinder && !cylinder.internal && Math.abs(cylinder.radiusMm - diameterMm / 2) < 1e-6 ? 'shank' : 'head');
  });
  return onlySolid(kernel, shape, names);
}

function apply(kernel: OcctKernel, build: Build, feature: PartFeature, solid: Named | null): Named | null {
  if (feature.kind === 'sketch') {
    placeSketch(kernel, build, feature, solid);
    return solid;
  }
  if (feature.kind === 'plane') {
    const { definition } = feature;
    let frame: PlaneFrame;
    if (definition.kind === 'offset') {
      const base = baseFrame(kernel, build, solid, definition.from);
      if (!base) throw new FeatureError('The plane this one is offset from is missing.');
      frame = offsetFrame(base, definition.offsetMm);
    } else {
      const [a, b, c] = definition.points.map(point => planePoint(kernel, build, solid, point));
      frame = pointsFrame(a, b, c);
    }
    build.frames.set(feature.id, frame);
    return solid;
  }
  if (feature.kind === 'extrude' || feature.kind === 'revolve') {
    const { sketch, frame, profile } = sketchFor(build, feature.sketchId);
    const loop = profileFace(kernel, frame, profile, 0);
    const caps = { start: 'start', end: 'end' }, wall = (id: string) => `side:${id}`;
    let built: Named;
    if (feature.kind === 'extrude') built = prism(kernel, loop, add([0, 0, 0], frame.n, feature.depthMm), feature.id, caps, wall);
    else {
      const axis = revolveAxis(sketch, feature.axisId, frame);
      const angle = Math.min(feature.angleDeg, 360) * Math.PI / 180;
      let history: EvolutionData;
      try {
        history = kernel.revolveWithHistory(loop.face, { point: xyz(axis.point), direction: xyz(axis.direction) }, angle, hashes(kernel, loop.face), HASHES);
      } catch {
        throw new FeatureError('The kernel could not turn this profile about that line. Try another axis or move the profile off it.');
      }
      built = swept(kernel, loop, history, feature.id, caps, wall);
    }
    const made = onlySolid(kernel, built.shape, built.names);
    return solid ? addMaterial(kernel, build, solid, made, feature.id) : made;
  }
  if (feature.kind === 'loft') {
    const made = lofted(kernel, build, feature);
    return solid ? addMaterial(kernel, build, solid, made, feature.id) : made;
  }
  if (feature.kind === 'imported-primitive') throw new FeatureError('Imported primitives have no exact solid yet.');
  if (feature.kind === 'fastener') {
    if (solid) throw new FeatureError(`A standard ${feature.standard.component} is the whole part.`);
    return fastenerSolid(kernel, feature);
  }
  if (!solid) throw new FeatureError('There is no solid to change yet.');

  if (feature.kind === 'thread') {
    checkThread(kernel, solid, feature);
    return solid;
  }
  if (feature.kind === 'keyway') return cutKeyway(kernel, build, solid, feature);
  if (feature.kind === 'bearing-seat') {
    const size = bearingSeatSize(feature.standard.designation);
    if (!size) throw new FeatureError(bearingProblem(feature.standard.designation));
    return feature.seat === 'bore' ? cutBoreSeat(kernel, build, solid, feature, size) : cutShaftSeat(kernel, build, solid, feature, size);
  }
  if (feature.kind === 'ring-groove') return cutGroove(kernel, build, solid, feature);
  if (feature.kind === 'coupling-seat') return cutCouplingSeat(kernel, build, solid, feature);
  if (feature.kind === 'seal-groove') return cutSealGroove(kernel, build, feature, solid);
  if (feature.kind === 'pattern') {
    // A copied pattern brings what it copies, so a tool reached twice is used once.
    const originals: ToolMaker = (against, pad) => [...new Map(feature.sources.flatMap(id => {
      const maker = build.makers.get(id);
      if (!maker) throw new FeatureError('A feature this pattern copies is missing.');
      return maker(against, pad);
    }).map(tool => [faceKey(tool.names[0]), tool])).values()];
    const transforms = patternTransforms(feature.layout, references(kernel, build, solid));
    const tools = originals(solid, diagonal(kernel, solid.shape));
    checkCopies(tools.length, transforms.length);
    const copies = transforms.flatMap((matrix, i) => tools.map(tool => copyOf(kernel, tool, matrix, feature.id, i + 1)));
    const next = copies.reduce((current, copy, i) => removeMaterial(kernel, build, current, copy, feature.id,
      `Copy ${Math.floor(i / tools.length) + 1} removes nothing: it lands off the solid or on material already removed. ${feature.layout.kind === 'mirror' ? 'Choose another mirror plane.' : 'Change the spacing, angle or count.'}`), solid);
    // A pattern of this pattern copies the originals too.
    build.makers.set(feature.id, (against, pad) => {
      const again = originals(against, pad);
      return [...again, ...transforms.flatMap((matrix, i) => again.map(tool => copyOf(kernel, tool, matrix, feature.id, i + 1)))];
    });
    return next;
  }
  if (feature.kind === 'cut') {
    const { sketch, frame, profile } = sketchFor(build, feature.sketchId);
    // A sketch on a face is cut into the part, one on a plane along its normal; `reversed` turns either round.
    const sense = Boolean(sketch.face) !== Boolean(feature.reversed) ? -1 : 1;
    const direction = add([0, 0, 0], frame.n, sense);
    const make: ToolMaker = (against, pad) => {
      // Through all reaches past both ends of the body; a blind cut starts at the sketch.
      const [low, high] = reach(kernel, against.shape, direction);
      const from = feature.depthMm === null ? low - 1 - pad - dot(frame.origin, direction) : 0;
      const length = feature.depthMm === null ? high - low + 2 + pad * 2 : feature.depthMm;
      return [prism(kernel, profileFace(kernel, frame, profile, from * sense), add([0, 0, 0], direction, length), feature.id, { start: 'start', end: 'floor' }, id => `side:${id}`)];
    };
    build.makers.set(feature.id, make);
    return removeMaterial(kernel, build, solid, make(solid, 0)[0], feature.id, 'The cut does not reach into the solid. Move the sketch over it, or cut the other way.');
  }
  if (feature.kind === 'hole') {
    const target = findFace(kernel, solid, feature.face);
    if (kernel.surfaceType(target) !== 'plane') throw new FeatureError('A hole starts on a flat face.');
    const normal = planarNormal(kernel, target);
    const faceCenter = tuple(kernel.getSurfaceCenterOfMass(target));
    const at = holeCenter(kernel, solid, feature, normal, target);
    if (heldPositions(feature.metadata).length) build.holes[feature.id] = at;
    const center = fromFaceUV(at, normal, faceCenter);
    const inward = add([0, 0, 0], normal, -1);
    const sized = feature.standard && followsStandard(feature.diameterMm, feature.standard) ? feature.standard : undefined;
    const problem = sized && seatProblem(sized);
    if (problem) throw new FeatureError(problem);
    const seat = isScrewHole(sized) ? seatDims(sized) : undefined;
    if (seat && feature.depthMm !== null && feature.depthMm <= seat.depthMm) throw new FeatureError(`The hole is no deeper than its ${seat.kind}, which takes ${seat.depthMm} mm. Make it deeper, or through all.`);
    const make: ToolMaker = (against, pad) => {
      const [low] = reach(kernel, against.shape, normal);
      const length = feature.depthMm ?? Math.max(seat?.depthMm ?? 0, dot(center, normal) - low) + 1 + pad;
      if (seat) return [seatedTool(kernel, feature.id, center, inward, feature.diameterMm / 2, length, seat)];
      const circle = kernel.makeCircleEdge(xyz(center), xyz(normal), feature.diameterMm / 2);
      const disc = kernel.makeFace(kernel.makeWire([circle]));
      return [prism(kernel, { face: disc, edges: kernel.getSubShapes(disc, 'edge'), ids: ['circle'] }, add([0, 0, 0], inward, length), feature.id, { start: 'start', end: 'floor' }, () => 'wall')];
    };
    build.makers.set(feature.id, make);
    return removeMaterial(kernel, build, solid, make(solid, 0)[0], feature.id, 'The hole misses the solid. Move its center onto the face.');
  }

  const table = edgeTable(kernel, solid);
  const chosen = feature.edges.map(ref => {
    const edge = table.find(item => item.ref && edgeKey(item.ref) === edgeKey(ref));
    if (!edge) throw new FeatureError('An edge this feature was applied to no longer exists.');
    return edge;
  });
  const fillet = feature.kind === 'fillet';
  const size = fillet ? feature.radiusMm : feature.distanceMm;
  const refused = fillet
    ? `A ${size} mm fillet does not fit these edges. Try a smaller radius or different edges.`
    : `A ${size} mm chamfer does not fit these edges. Try a smaller distance or different edges.`;
  const before = volumeOf(kernel, solid);
  let history: EvolutionData;
  try {
    const handles = chosen.map(edge => edge.shape);
    history = fillet
      ? kernel.filletWithHistory(solid.shape, handles, size, hashes(kernel, solid.shape), HASHES)
      : kernel.chamferWithHistory(solid.shape, handles, size, hashes(kernel, solid.shape), HASHES);
  } catch {
    throw new FeatureError(refused);
  }
  const names = inherit(kernel, [solid], history, source => {
    // The blend that replaced an edge is named after that edge; corners between blends share a name.
    const edge = chosen.find(item => item.position === source);
    return { featureId: feature.id, face: edge ? `blend:${edgeKey(edge.ref!)}` : 'corner' };
  });
  let next: Named;
  try {
    next = onlySolid(kernel, history.result, names);
  } catch {
    throw new FeatureError(refused);
  }
  if (!(Math.abs(before - volumeOf(kernel, next)) > before * 1e-9)) throw new FeatureError(refused);
  return next;
}

/* Seal grooves */

/** How far a groove's shape reaches out of the face it opens onto. */
const OPENING_MM = 0.001;

/** A closed outline as a wire: a circle, or a rounded rectangle whose sides run along `u` and `v`. */
function outline(kernel: OcctKernel, center: Vec3, frame: { normal: Vec3; u: Vec3; v: Vec3 }, shape: { radius: number } | { length: number; width: number; radius: number }): ShapeHandle {
  if (!('length' in shape)) return kernel.makeWire([kernel.makeCircleEdge(xyz(center), xyz(frame.normal), shape.radius)]);
  const { length, width, radius } = shape, x = length / 2, y = width / 2, a = x - radius, b = y - radius;
  const at = (u: number, v: number) => xyz(add(add(center, frame.u, u), frame.v, v));
  const mid = radius * Math.SQRT1_2;
  const line = (from: [number, number], to: [number, number]) => kernel.makeLineEdge(at(...from), at(...to));
  const arc = (from: [number, number], through: [number, number], to: [number, number]) => kernel.makeArcEdge(at(...from), at(...through), at(...to));
  const straightU = a > 1e-9, straightV = b > 1e-9;
  const edges = [
    ...straightU ? [line([-a, -y], [a, -y])] : [], arc([a, -y], [a + mid, -b - mid], [x, -b]),
    ...straightV ? [line([x, -b], [x, b])] : [], arc([x, b], [a + mid, b + mid], [a, y]),
    ...straightU ? [line([a, y], [-a, y])] : [], arc([-a, y], [-a - mid, b + mid], [-x, b]),
    ...straightV ? [line([-x, b], [-x, -b])] : [], arc([-x, -b], [-a - mid, -b - mid], [-a, -y]),
  ];
  return kernel.makeWire(edges);
}

/** The ring of material between two outlines, swept along `along`. The groove's floor is its flat
 * end on a face, and its curved side round a shaft or bore; the rest are its walls. */
function ringTool(kernel: OcctKernel, outer: ShapeHandle, inner: ShapeHandle, along: Vec3, featureId: string, floor: 'flat' | 'curved'): Named {
  const face = kernel.addHolesInFace(kernel.makeFace(outer), [inner]);
  const shape = kernel.extrude(face, ...along);
  const names = faces(kernel, shape).map((handle): FaceReference => {
    const flat = kernel.surfaceType(handle) === 'plane';
    const normal = flat ? planarNormal(kernel, handle) : null;
    const end = normal && Math.abs(Math.abs(dot(normal, along)) - Math.hypot(...along)) < 1e-6;
    return { featureId, face: (floor === 'flat' ? end : !flat) ? 'floor' : 'wall' };
  });
  return { shape, names };
}

/** A ring-shaped groove cut in a flat face, or round a shaft or bore. It is refused when any of it would miss. */
function cutSealGroove(kernel: OcctKernel, build: Build, feature: SealGrooveFeature, solid: Named): Named {
  const problem = grooveProblem(feature);
  if (problem) throw new FeatureError(problem);
  const groove = grooveOf(feature)!, target = findFace(kernel, solid, feature.face), { placement } = feature;
  const { depthMm, widthMm } = groove;
  let tool: Named, lined: Named, opening: ShapeHandle, miss: string, radial: KernelGroove | null = null;
  if (placement.on === 'face') {
    if (kernel.surfaceType(target) !== 'plane') throw new FeatureError('This groove goes on a flat face. Choose one, or place the groove round a shaft or bore.');
    const normal = planarNormal(kernel, target);
    const center = fromFaceUV(placement.at, normal, tuple(kernel.getSurfaceCenterOfMass(target)));
    const frame = { normal, ...faceAxes(normal) };
    const { path } = placement;
    const side = (offset: number) => {
      if (path.shape === 'rectangle') return outline(kernel, center, frame, { length: path.lengthMm + offset * 2, width: path.widthMm + offset * 2, radius: path.cornerRadiusMm + offset });
      return outline(kernel, center, frame, { radius: centerlineMm(path, placement.pressure, groove)! / 2 + offset });
    };
    const ring = (skin: number) => ringTool(kernel, side(widthMm / 2 + skin), side(-widthMm / 2 - skin), add([0, 0, 0], normal, -depthMm - skin), feature.id, 'flat');
    tool = ring(0);
    lined = ring(MIN_WALL_MM);
    opening = kernel.translate(tool.shape, ...add([0, 0, 0], normal, OPENING_MM));
    miss = 'The groove runs off the face or is deeper than the part. Move it, make the part thicker or use a smaller seal.';
  } else {
    const cylinder = cylinderOf(kernel, target);
    if (!cylinder) throw new FeatureError('This groove goes round a shaft or a bore. Choose a round face.');
    const { point, direction, radiusMm, fromMm, toMm, internal } = cylinder;
    const center = placement.fromFarEnd ? toMm - placement.offsetMm : fromMm + placement.offsetMm;
    if (center - widthMm / 2 < fromMm - 1e-6 || center + widthMm / 2 > toMm + 1e-6) {
      throw new FeatureError(`The groove runs off the end of this ${Number((toMm - fromMm).toFixed(3))} mm long face. Move it in from the end.`);
    }
    const floor = radiusMm + (internal ? depthMm : -depthMm);
    if (!(floor > MIN_WALL_MM)) throw new FeatureError('The groove is deeper than the shaft is thick.');
    const frame = { normal: direction, ...faceAxes(direction) };
    const ring = (skin: number, past: number) => {
      const start = add(point, direction, center - widthMm / 2 - skin);
      const open = radiusMm + (internal ? -past : past), bottom = floor + (internal ? skin : -skin);
      return ringTool(kernel, outline(kernel, start, frame, { radius: Math.max(open, bottom) }), outline(kernel, start, frame, { radius: Math.min(open, bottom) }), add([0, 0, 0], direction, widthMm + skin * 2), feature.id, 'curved');
    };
    // Just past the face it opens onto, so no film of material is left over it.
    tool = ring(0, OPENING_MM);
    lined = ring(MIN_WALL_MM, 0);
    opening = tool.shape;
    const atEnd = center - widthMm / 2 < fromMm + MIN_WALL_MM || center + widthMm / 2 > toMm - MIN_WALL_MM;
    miss = atEnd ? 'The groove has no whole wall where this face ends. Move it in from the end.' : internal
      ? 'The groove breaks out of the wall round this bore, or crosses another cut. Move it or use a thinner ring.'
      : 'The groove crosses another cut. Move it along the shaft.';
    radial = { featureId: feature.id, diameterMm: radiusMm * 2, internal };
  }
  // Past its mouth the groove opens onto empty space all the way round, or no ring can be put in it.
  const mouth = kernel.cut(opening, lined.shape);
  if (isPart(kernel, kernel.common(mouth, solid.shape), mouth)) throw new FeatureError('Part of this groove would be closed over by material, so no ring could be fitted. Choose a face that is clear all the way round, or move the groove.');
  const next = removeMaterial(kernel, build, solid, tool, feature.id, miss);
  // The groove and the skin round it all have to lie in the part.
  if (isPart(kernel, kernel.cut(lined.shape, solid.shape), lined.shape)) throw new FeatureError(miss);
  build.gauges.push({ featureId: feature.id, skin: kernel.cut(lined.shape, opening), opening, brokenBy: null });
  if (radial) build.grooves.push(radial);
  return next;
}

/* Display data */

/** The area of a mesh's triangles. */
function meshArea(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(axis => positions[indices[i + k] * 3 + axis]));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return area;
}

/** A part's solid meshed for a print file, from what was read of it. A print file is made of triangles, so its mesh
 * leaves out what only the view reads: on blended surfaces each face's centre and area take the kernel longer than the
 * mesh does. */
function printMesh(kernel: OcctKernel, shape: ShapeHandle, tolerance: MeshTolerance, read: ReadSolid): KernelSolid {
  const { positions, normals, indices } = kernel.meshShape(shape, { linearDeflection: tolerance.linearMm, angularDeflection: tolerance.angularRad });
  return { positions, normals, indices, faces: [], edges: [], corners: [], ...read, areaMm2: meshArea(positions, indices) };
}

function describe(kernel: OcctKernel, solid: Named, threads: KernelThread[], seats: KernelSeat[], grooves: KernelGroove[], brokenGrooves: KernelBrokenGroove[], tolerance?: MeshTolerance): KernelSolid {
  const box = kernel.getBoundingBox(solid.shape, false);
  const size = Math.hypot(box.xmax - box.xmin, box.ymax - box.ymin, box.zmax - box.zmin);
  const bounds: [Vec3, Vec3] = [[box.xmin, box.ymin, box.zmin], [box.xmax, box.ymax, box.zmax]];
  if (tolerance) return printMesh(kernel, solid.shape, tolerance, { threads, seats, grooves, brokenGrooves, volumeMm3: volumeOf(kernel, solid), bounds });
  const mesh = kernel.meshShape(solid.shape, { linearDeflection: Math.max(0.005, size * 0.0005), angularDeflection: 0.2 });
  const handles = faces(kernel, solid.shape);
  // The kernel reports each face's run in indices, three to a triangle.
  const triangles = new Map<number, [number, number]>();
  mesh.faceGroupsIndexed!.forEach((face, group) => triangles.set(face, [mesh.faceGroups![group * 3] / 3, mesh.faceGroups![group * 3 + 1] / 3]));
  const faceData = handles.map((handle, i): KernelFace => {
    const surface = kernel.surfaceType(handle);
    const [triangleStart, triangleCount] = triangles.get(i) ?? [0, 0];
    return {
      ref: solid.names[i], surface, triangleStart, triangleCount,
      center: tuple(kernel.getSurfaceCenterOfMass(handle)),
      normal: surface === 'plane' ? planarNormal(kernel, handle) : null,
      areaMm2: kernel.getSurfaceArea(handle), cylinder: cylinderOf(kernel, handle),
    };
  });
  const lines = kernel.wireframe(solid.shape, { source: 'triangulation' });
  const table = new Map(edgeTable(kernel, solid).map(edge => [edge.position, edge]));
  const flat = new Map(faceData.flatMap(({ ref, normal }, i) => normal ? [[faceKey(ref), { normal, edgeOn: faceEdges(kernel, handles[i]) }] as const] : []));
  const edges: KernelEdge[] = [];
  lines.edgeGroupsIndexed.forEach((position, group) => {
    const edge = table.get(position);
    // A seam closes a curved face on itself; it is not an edge of the design.
    if (!edge?.ref) return;
    // Each edge's run is reported in array elements, not in points.
    const [start, count] = [lines.edgeGroups[group * 3], lines.edgeGroups[group * 3 + 1]];
    const points = lines.points.slice(start, start + count);
    const materialSides = edge.ref.faces.flatMap(face => {
      const on = flat.get(faceKey(face));
      const inward = on && localMaterialSide(kernel, on.edgeOn, edge.shape, on.normal);
      return inward ? [{ face, inward }] : [];
    });
    edges.push({ ref: edge.ref, points, midpoint: edge.midpoint, lengthMm: edge.length, materialSides });
  });
  return {
    positions: mesh.positions, normals: mesh.normals, indices: mesh.indices, faces: faceData, edges, corners: cornerTable(kernel, solid), threads, seats, grooves, brokenGrooves,
    volumeMm3: volumeOf(kernel, solid), areaMm2: faceData.reduce((sum, face) => sum + face.areaMm2, 0), bounds,
  };
}

/** The views of the finished solid, turned to suit how it was extruded and cut. */
function drawingOf(kernel: OcctKernel, part: KernelPart, solid: Named, frames: Build['frames']) {
  const base = part.features.find(isBoss);
  const sketch = base?.kind === 'extrude' ? part.features.find((feature): feature is SketchFeature => feature.id === base.sketchId) : undefined;
  const frame = sketch ? frames.get(planeKeyOf(sketch)) : undefined;
  const cuts = new Set(part.features.flatMap(feature => feature.kind === 'cut' || feature.kind === 'hole' || feature.kind === 'pattern' || feature.kind === 'keyway' || feature.kind === 'seal-groove' || feature.kind === 'bearing-seat' || feature.kind === 'coupling-seat' ? [feature.id] : []));
  return drawingGeometry(kernel, solid.shape, solid.names, frame ? extrusionNormal(frame.n) : null, cuts);
}

/** Apply a part's features one after another. A feature that fails stops the build there, and
 * the solid returned is the last good one. Nothing is freed: the caller owns every shape. */
export function buildSolid(kernel: OcctKernel, part: KernelPart): { solid: Named | null; failure: KernelEvaluation['failure']; frames: Build['frames']; holes: Build['holes']; built: number; seats: CutSeat[]; grooves: KernelGroove[]; brokenGrooves: KernelBrokenGroove[] } {
  const build = newBuild(part);
  let solid: Named | null = null, built = 0;
  const done = (failure: KernelEvaluation['failure']) => ({
    solid, failure, frames: build.frames, holes: build.holes, built, seats: build.seats, grooves: build.grooves,
    brokenGrooves: build.gauges.flatMap(({ featureId, brokenBy }) => brokenBy && brokenBy !== failure?.featureId ? [{ featureId, brokenBy }] : []),
  });
  for (const feature of part.features) {
    try {
      solid = apply(kernel, build, feature, solid);
    } catch (cause) {
      const message = cause instanceof FeatureError ? cause.message
        : cause instanceof Error && !('code' in cause) ? cause.message
          : 'The geometry kernel could not build this feature.';
      return done({ featureId: feature.id, message });
    }
    built++;
  }
  return done(null);
}

/* Solids kept for print files */

/** What a print mesh carries besides its triangles. */
type ReadSolid = Pick<KernelSolid, 'threads' | 'seats' | 'grooves' | 'brokenGrooves' | 'volumeMm3' | 'bounds'>;
/** What a build leaves for its part's print file: the exact solid written out, and what was read from it. */
type BuiltSolid = Pick<KernelEvaluation, 'failure' | 'planes' | 'holes'> & { brep: Uint8Array; read: ReadSolid };
/** By the part's features, oldest first. */
export type BuiltSolids = Map<string, BuiltSolid>;
/** A full forearm cuff writes out to under half a megabyte. */
const BUILT_BYTES = 32 * 1024 * 1024;

function keep(built: BuiltSolids, key: string, solid: BuiltSolid): void {
  built.delete(key);
  built.set(key, solid);
  let bytes = [...built.values()].reduce((sum, item) => sum + item.brep.length, 0);
  for (const [old, item] of built) {
    if (bytes <= BUILT_BYTES || old === key) break;
    built.delete(old);
    bytes -= item.brep.length;
  }
}

/** Rebuild a part from its features. A feature that fails stops the rebuild there,
 * and the solid returned is the last good one. All shapes are freed before returning.
 * `brep` also writes that solid out, from the same build its faces are read from.
 * With `built`, a rebuild leaves its solid there, and a print mesh of the same part is made from it. */
export function evaluatePart(kernel: OcctKernel, part: KernelPart, { brep = false, drawing = false, step = false, tolerance }: EvaluateOptions = {}, built?: BuiltSolids): KernelEvaluation {
  const key = built ? JSON.stringify(part) : '';
  try {
    const kept = tolerance && built?.get(key);
    if (kept) {
      const { failure, planes, holes, read } = kept;
      return { solid: printMesh(kernel, kernel.fromBREPBinary(kept.brep), tolerance, read), failure, planes, holes };
    }
    const { solid, failure, frames, holes, built: applied, seats, grooves, brokenGrooves } = buildSolid(kernel, part);
    const datums = new Set(part.datumPlanes.map(plane => plane.id));
    const planes = Object.fromEntries([...frames].filter(([id]) => !datums.has(id)));
    // Written out before it is meshed for the screen, so a print mesh made from it is the one a fresh build gives.
    const written = built && solid && !tolerance ? kernel.toBREPBinary(solid.shape) : null;
    const described = solid ? describe(kernel, solid, threadMarks(kernel, part, solid, applied), seatMarks(kernel, solid, seats), grooves, brokenGrooves, tolerance) : null;
    if (written && described) {
      const { threads, seats, grooves, brokenGrooves, volumeMm3, bounds } = described;
      keep(built!, key, { brep: written, read: { threads, seats, grooves, brokenGrooves, volumeMm3, bounds }, failure, planes, holes });
    }
    return {
      solid: described, failure, planes, holes,
      ...(brep && solid ? { brep: kernel.toBREP(solid.shape) } : {}),
      // A part that stopped part way is not the part to make, so it is neither drawn nor sent.
      ...(step && solid && !failure ? { step: kernel.exportStep(solid.shape) } : {}),
      ...(drawing && solid && !failure ? { drawing: drawingOf(kernel, part, solid, frames) } : {}),
    };
  } finally {
    kernel.releaseAll();
  }
}
