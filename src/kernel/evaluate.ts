/* A part's features evaluated on OpenCascade. Runs in the kernel worker, and in
 * Node for tests.
 *
 * Naming: every face is named after the feature that made it ("start", "end",
 * "side:<sketch entity>", "wall", "blend:<edge>"), and OpenCascade's operation
 * history carries that name through later features. An edge is named by the two
 * faces it separates. See docs/geometry-kernel.md. */
import type { EvolutionData, OcctKernel, ShapeHandle } from 'occt-wasm';
import type { EdgeReference, FaceReference, PartFeature, SketchFeature } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { closedProfile, type ProfileOutline } from '../precision/profile';
import { revolveAxis } from '../precision/revolve';
import { datumFrame, faceFrame, framePoint, type SketchFrame } from '../precision/sketchFrame';
import { profileOf } from '../precision/sketchGeometry';
import { drawingGeometry, extrusionNormal } from './drawing';
import { edgeKey, faceKey, fromFaceUV } from './references';
import type { EvaluateOptions, KernelEdge, KernelEvaluation, KernelFace, KernelPart, KernelSolid, MeshTolerance } from './types';

const HASHES = 2 ** 30;
/** TopAbs_ShapeEnum value of a face in the indexed history lists. */
const FACE = 4;
const xyz = ([x, y, z]: Vec3) => ({ x, y, z });
const tuple = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];
const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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

/** A profile's face in a sketch frame, lifted `offset` off it, with its edges and their entity ids. */
function profileFace(kernel: OcctKernel, frame: SketchFrame, profile: ProfileOutline, offset: number) {
  closedProfile(profile); // refuses crossings and degenerate loops with a readable reason
  const at = (uv: readonly [number, number]): Vec3 => framePoint(frame, uv, offset);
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
  const outline = kernel.makeFace(kernel.makeWire(rim === null ? edges.filter(edge => !holes.includes(edge)) : [rim]));
  const face = holes.length ? kernel.addHolesInFace(outline, holes.map(edge => kernel.makeWire([edge]))) : outline;
  return { face, edges, ids: profile.entities.map(entity => entity.id) };
}

type Loop = ReturnType<typeof profileFace>;

/** Name the solid swept from a profile: its caps, and one wall per entity. */
function swept(kernel: OcctKernel, loop: Loop, history: EvolutionData, featureId: string, caps: { start: string; end: string }, wall: (id: string) => string): Named {
  // The wire may copy and reorder edges, so each one is matched back to its entity by shape.
  const signature = (edge: ShapeHandle) => ({ center: tuple(kernel.getLinearCenterOfMass(edge)), length: kernel.getLength(edge) });
  const sources = loop.edges.map(signature);
  const entityOf = kernel.getSubShapes(loop.face, 'edge').map(edge => {
    const { center, length } = signature(edge);
    const match = sources.findIndex(source => distance(source.center, center) < 1e-6 && Math.abs(source.length - length) < 1e-6);
    if (match < 0) throw new FeatureError('The kernel lost track of a profile edge.');
    return loop.ids[match];
  });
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

/* Features */

/** Where each sketch on a face lies, found as the history reaches it. */
type Frames = Record<string, SketchFrame>;

function sketchFor(part: KernelPart, sketchId: string, frames: Frames): { sketch: SketchFeature; frame: SketchFrame; profile: ProfileOutline } {
  const sketch = part.features.find((feature): feature is SketchFeature => feature.kind === 'sketch' && feature.id === sketchId);
  if (!sketch) throw new FeatureError('The sketch this feature uses is missing.');
  const plane = sketch.planeId === null ? null : part.datumPlanes.find(item => item.id === sketch.planeId);
  const frame = plane ? datumFrame(plane.plane) : frames[sketch.id];
  if (!frame) throw new FeatureError('The sketch has a missing datum plane.');
  return { sketch, frame, profile: profileOf(sketch) };
}

/** A sketch on a face takes its plane from the solid as it stands at this point of the history. */
function placeSketch(kernel: OcctKernel, sketch: SketchFeature, solid: Named | null, frames: Frames): void {
  if (!sketch.face) return;
  const position = solid?.names.findIndex(name => faceKey(name) === faceKey(sketch.face!)) ?? -1;
  if (position < 0) throw new FeatureError('The face this sketch was drawn on no longer exists.');
  const face = faces(kernel, solid!.shape)[position];
  if (kernel.surfaceType(face) !== 'plane') throw new FeatureError('A sketch is drawn on a flat face, and this one is now curved.');
  frames[sketch.id] = faceFrame({ point: tuple(kernel.getSurfaceCenterOfMass(face)), normal: planarNormal(kernel, face) });
}

/** How far the solid reaches along `direction`, from the plane through the origin. */
function reach(kernel: OcctKernel, shape: ShapeHandle, direction: Vec3): [number, number] {
  const box = kernel.getBoundingBox(shape, false);
  const corners = [box.xmin, box.xmax].flatMap(x => [box.ymin, box.ymax].flatMap(y => [box.zmin, box.zmax].map(z => dot([x, y, z], direction))));
  return [Math.min(...corners), Math.max(...corners)];
}

function removeMaterial(kernel: OcctKernel, solid: Named, tool: Named, featureId: string, miss: string): Named {
  const before = kernel.getVolume(solid.shape);
  const history = kernel.cutWithHistory(solid.shape, tool.shape, [...hashes(kernel, solid.shape), ...hashes(kernel, tool.shape)], HASHES);
  const names = inherit(kernel, [solid, tool], history, () => ({ featureId, face: 'cut' }));
  const next = onlySolid(kernel, history.result, names);
  if (!(before - kernel.getVolume(next.shape) > before * 1e-9)) throw new FeatureError(miss);
  return next;
}

function planarNormal(kernel: OcctKernel, face: ShapeHandle): Vec3 {
  const { uMin, uMax, vMin, vMax } = kernel.uvBounds(face);
  const normal = tuple(kernel.surfaceNormal(face, (uMin + uMax) / 2, (vMin + vMax) / 2));
  // Remove the negative zeros and rounding noise a rotated frame leaves behind.
  return normal.map(value => Math.abs(value) < 1e-12 ? 0 : value) as unknown as Vec3;
}

/** Join a new boss to the solid. Faces that now lie on one surface become one, under the
 * name the earlier feature gave it. */
function addMaterial(kernel: OcctKernel, part: KernelPart, solid: Named, boss: Named, featureId: string): Named {
  const before = kernel.getVolume(solid.shape);
  const fused = kernel.fuseWithHistory(solid.shape, boss.shape, [...hashes(kernel, solid.shape), ...hashes(kernel, boss.shape)], HASHES);
  if (kernel.getSubShapes(fused.result, 'solid').length > 1) {
    throw new FeatureError('This does not touch the solid. A part is one piece, so move its sketch onto the part.');
  }
  const joined: Named = { shape: fused.result, names: inherit(kernel, [solid, boss], fused, () => ({ featureId, face: 'boss' })) };
  const merged = kernel.unifySameDomainWithHistory(joined.shape, hashes(kernel, joined.shape), HASHES);
  const age = (name: FaceReference) => part.features.findIndex(feature => feature.id === name.featureId);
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
  if (!(kernel.getVolume(next.shape) - before > before * 1e-9)) {
    throw new FeatureError('This adds nothing: it is inside the solid already. Make it larger or move its sketch.');
  }
  return next;
}

function findFace(kernel: OcctKernel, solid: Named, ref: FaceReference): ShapeHandle {
  const position = solid.names.findIndex(name => faceKey(name) === faceKey(ref));
  if (position < 0) throw new FeatureError('The face this feature was placed on no longer exists.');
  return faces(kernel, solid.shape)[position];
}

function apply(kernel: OcctKernel, part: KernelPart, feature: PartFeature, solid: Named | null, frames: Frames): Named | null {
  if (feature.kind === 'sketch') {
    placeSketch(kernel, feature, solid, frames);
    return solid;
  }
  if (feature.kind === 'extrude' || feature.kind === 'revolve') {
    const { sketch, frame, profile } = sketchFor(part, feature.sketchId, frames);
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
    return solid ? addMaterial(kernel, part, solid, made, feature.id) : made;
  }
  if (feature.kind === 'imported-primitive') throw new FeatureError('Imported primitives have no exact solid yet.');
  if (!solid) throw new FeatureError('There is no solid to change yet.');

  if (feature.kind === 'cut') {
    const { sketch, frame, profile } = sketchFor(part, feature.sketchId, frames);
    // A sketch on a face is cut into the part; one on a datum plane, the way the plane faces.
    const sense = sketch.face ? -1 : 1;
    const direction = add([0, 0, 0], frame.n, sense);
    // Through all reaches past both ends of the body; a blind cut starts at the sketch.
    const [low, high] = reach(kernel, solid.shape, direction);
    const from = feature.depthMm === null ? low - 1 - dot(frame.origin, direction) : 0;
    const length = feature.depthMm === null ? high - low + 2 : feature.depthMm;
    const tool = prism(kernel, profileFace(kernel, frame, profile, from * sense), add([0, 0, 0], direction, length), feature.id, { start: 'start', end: 'floor' }, id => `side:${id}`);
    return removeMaterial(kernel, solid, tool, feature.id, 'The cut does not reach into the solid. Move the sketch over it.');
  }
  if (feature.kind === 'hole') {
    const target = findFace(kernel, solid, feature.face);
    if (kernel.surfaceType(target) !== 'plane') throw new FeatureError('A hole starts on a flat face.');
    const normal = planarNormal(kernel, target);
    const center = fromFaceUV(feature.at, normal, tuple(kernel.getSurfaceCenterOfMass(target)));
    const inward = add([0, 0, 0], normal, -1);
    const [low] = reach(kernel, solid.shape, normal);
    const length = feature.depthMm ?? dot(center, normal) - low + 1;
    const circle = kernel.makeCircleEdge(xyz(center), xyz(normal), feature.diameterMm / 2);
    const disc = kernel.makeFace(kernel.makeWire([circle]));
    const tool = prism(kernel, { face: disc, edges: kernel.getSubShapes(disc, 'edge'), ids: ['circle'] }, add([0, 0, 0], inward, length), feature.id, { start: 'start', end: 'floor' }, () => 'wall');
    return removeMaterial(kernel, solid, tool, feature.id, 'The hole misses the solid. Move its center onto the face.');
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
  const before = kernel.getVolume(solid.shape);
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
  if (!(Math.abs(before - kernel.getVolume(next.shape)) > before * 1e-9)) throw new FeatureError(refused);
  return next;
}

/* Display data */

function describe(kernel: OcctKernel, solid: Named, frames: Frames, tolerance?: MeshTolerance): KernelSolid {
  const box = kernel.getBoundingBox(solid.shape, false);
  const size = Math.hypot(box.xmax - box.xmin, box.ymax - box.ymin, box.zmax - box.zmin);
  const mesh = kernel.meshShape(solid.shape, tolerance
    ? { linearDeflection: tolerance.linearMm, angularDeflection: tolerance.angularRad }
    : { linearDeflection: Math.max(0.005, size * 0.0005), angularDeflection: 0.2 });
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
      areaMm2: kernel.getSurfaceArea(handle),
    };
  });
  const lines = kernel.wireframe(solid.shape, { source: 'triangulation' });
  const table = new Map(edgeTable(kernel, solid).map(edge => [edge.position, edge]));
  const edges: KernelEdge[] = [];
  lines.edgeGroupsIndexed.forEach((position, group) => {
    const edge = table.get(position);
    // A seam closes a curved face on itself; it is not an edge of the design.
    if (!edge?.ref) return;
    // Each edge's run is reported in array elements, not in points.
    const [start, count] = [lines.edgeGroups[group * 3], lines.edgeGroups[group * 3 + 1]];
    edges.push({ ref: edge.ref, points: lines.points.slice(start, start + count), midpoint: edge.midpoint, lengthMm: edge.length });
  });
  return {
    positions: mesh.positions, normals: mesh.normals, indices: mesh.indices, faces: faceData, edges,
    volumeMm3: kernel.getVolume(solid.shape), areaMm2: kernel.getSurfaceArea(solid.shape),
    bounds: [[box.xmin, box.ymin, box.zmin], [box.xmax, box.ymax, box.zmax]],
    sketchFrames: frames,
  };
}

/** The views of the finished solid, turned to suit how it was extruded and cut. */
function drawingOf(kernel: OcctKernel, part: KernelPart, solid: Named) {
  const base = part.features.find(feature => feature.kind === 'extrude' || feature.kind === 'revolve');
  const sketch = base?.kind === 'extrude' ? part.features.find(feature => feature.id === base.sketchId) : undefined;
  const plane = sketch?.kind === 'sketch' ? part.datumPlanes.find(item => item.id === sketch.planeId)?.plane : undefined;
  const cuts = new Set(part.features.flatMap(feature => feature.kind === 'cut' || feature.kind === 'hole' ? [feature.id] : []));
  return drawingGeometry(kernel, solid.shape, solid.names, plane ? extrusionNormal(plane) : null, cuts);
}

/** Apply a part's features one after another. A feature that fails stops the build there, and
 * the solid returned is the last good one. Nothing is freed: the caller owns every shape. */
export function buildSolid(kernel: OcctKernel, part: KernelPart): { solid: Named | null; failure: KernelEvaluation['failure']; frames: Record<string, SketchFrame> } {
  let solid: Named | null = null;
  const frames: Frames = {};
  for (const feature of part.features) {
    try {
      solid = apply(kernel, part, feature, solid, frames);
    } catch (cause) {
      const message = cause instanceof FeatureError ? cause.message
        : cause instanceof Error && !('code' in cause) ? cause.message
          : 'The geometry kernel could not build this feature.';
      return { solid, failure: { featureId: feature.id, message }, frames };
    }
  }
  return { solid, failure: null, frames };
}

/** Rebuild a part from its features. A feature that fails stops the rebuild there,
 * and the solid returned is the last good one. All shapes are freed before returning.
 * `brep` also writes that solid out, from the same build its faces are read from. */
export function evaluatePart(kernel: OcctKernel, part: KernelPart, { brep = false, drawing = false, step = false, tolerance }: EvaluateOptions = {}): KernelEvaluation {
  try {
    const { solid, failure, frames } = buildSolid(kernel, part);
    return {
      solid: solid ? describe(kernel, solid, frames, tolerance) : null, failure,
      ...(brep && solid ? { brep: kernel.toBREP(solid.shape) } : {}),
      // A part that stopped part way is not the part to make, so it is neither drawn nor sent.
      ...(step && solid && !failure ? { step: kernel.exportStep(solid.shape) } : {}),
      ...(drawing && solid && !failure ? { drawing: drawingOf(kernel, part, solid) } : {}),
    };
  } finally {
    kernel.releaseAll();
  }
}
