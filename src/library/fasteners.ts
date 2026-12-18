/* Standard-first proposals for the review queue. On an assembly: screws, washers and
 * nuts from the library for the clearance holes its custom parts have. On a part: a
 * standard size for a hole that is close to one. Nothing here is applied without
 * review. Joints are sized for load separately, in sizing.ts. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { fromFaceUV } from '../kernel/references';
import { sweptExtent, type Extent } from '../precision/partSolid';
import { profileEntities } from '../precision/sketchGeometry';
import { editDocument } from '../precision/documentFile';
import {
  identity, referenceTo, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type CadDocument, type PartChange,
  type Metadata, type PartDocument, type PartFeature, type Proposal, type SketchFeature, isStandardPart, isSwept } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { framePoint, planeFramesOf, planeKeyOf } from '../precision/planes';
import { itemById, items, type LibraryItem } from './catalog';
import { clearanceThread, holeSizes, tappingThread } from './holeSizes';
import { libraryPartDocument } from './part';

export const FASTENER_RECIPE = 'standard-fasteners';

/** What a screw of a fastened joint remembers, on its component's metadata: the washer and nut that go
 * with it and the hole it passes through or threads into in every part the joint holds. The washer and
 * nut name their screw. */
export const JOINT = 'joint';
export const JOINT_OF = 'jointOf';
export interface JointMemory { hardware: string[]; holes: { instanceId: string; ref: HoleRef }[] }

/** Whether a part is a screw, nut or washer from the standard library. */
export const isFastenerPart = (part: PartDocument): boolean =>
  part.source.kind === 'library' && ['screw', 'nut', 'washer'].includes(itemById(part.source.itemId)?.category ?? '');

export const HOLE_RECIPE = 'standard-holes';

/** Where a hole is made in its part, which stays the same when the hole is resized or the part is revised. */
export type HoleRef =
  | { kind: 'circle'; sketchId: string; entityId: string }
  | { kind: 'cut'; featureId: string }
  | { kind: 'hole'; featureId: string };
export const holeKey = (ref: HoleRef): string =>
  ref.kind === 'circle' ? `circle:${ref.sketchId}:${ref.entityId}` : `${ref.kind}:${ref.featureId}`;

/** A round hole of one part, in its own coordinates: from `from`, `lengthMm` along `axis`. */
export interface Hole { from: Vec3; axis: Vec3; lengthMm: number; diameterMm: number; ref: HoleRef }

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

/** The holes that run along the first extrusion: from its sketch, from cuts on the same
 * plane or on one of its caps, and from hole features on its caps. Holes in side faces and
 * in later bosses are not read, and a hole that a later boss reaches is left out. A boss only
 * the kernel can place, or that can no longer be swept, is not known to reach any hole. */
export function holesOf(part: PartDocument): Hole[] {
  if (isStandardPart(part)) return [];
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
      holes.push({ from: top ? plus(center, scaled(n, -lengthMm)) : center, axis: n, lengthMm, diameterMm: feature.diameterMm, ref: { kind: 'hole', featureId: feature.id } });
    }
  }
  const bosses = part.features.filter(isSwept).filter(item => item.id !== extrude.id).flatMap(item => sweptExtent(part, item) ?? []);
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
 * constrained equal to. */
export function holeGroup(part: PartDocument, ref: HoleRef): HoleRef[] {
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
    if (feature.kind === 'hole') feature.diameterMm = diameterMm;
    else if (feature.kind === 'cut') edit(feature.sketchId, next.features.flatMap(item => item.kind === 'sketch' && item.id === feature.sketchId ? item.entities.flatMap(entity => entity.kind === 'circle' ? [entity.id] : []) : []));
  }
  return next;
}

/* Fasteners for an assembly */

/** Holes on one line through the assembly, measured along `direction`. */
export interface Stack { direction: Vector3; foot: Vector3; spans: { low: number; high: number; diameterMm: number; instanceId: string; ref: HoleRef }[] }
export const LINE_TOLERANCE_MM = 0.2;

export const upward = (axis: Vector3): Vector3 => {
  const sign = Math.abs(axis.z) > 1e-6 ? Math.sign(axis.z) : Math.abs(axis.y) > 1e-6 ? Math.sign(axis.y) : Math.sign(axis.x);
  return axis.clone().multiplyScalar(sign);
};

export const placement = (instance: AssemblyInstance) => new Matrix4().makeRotationFromEuler(new Euler(...instance.rotationRad, 'XYZ')).setPosition(...instance.positionMm);

export function stacks(assembly: AssemblyDocument): Stack[] {
  const lines: Stack[] = [];
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference), matrix = placement(instance);
    for (const hole of holesOf(part)) {
      const start = new Vector3(...hole.from).applyMatrix4(matrix);
      const end = new Vector3(...plus(hole.from, scaled(hole.axis, hole.lengthMm))).applyMatrix4(matrix);
      const direction = upward(end.clone().sub(start).normalize());
      const foot = start.clone().addScaledVector(direction, -start.dot(direction));
      let line = lines.find(item => item.direction.dot(direction) > 1 - 1e-6 && item.foot.distanceTo(foot) <= LINE_TOLERANCE_MM);
      if (!line) lines.push(line = { direction, foot, spans: [] });
      const ends = [start.dot(direction), end.dot(direction)];
      line.spans.push({ low: Math.min(...ends), high: Math.max(...ends), diameterMm: hole.diameterMm, instanceId: instance.id, ref: hole.ref });
    }
  }
  return lines;
}

const screwsFor = (thread: string): LibraryItem[] => items.filter(item => item.category === 'screw' && item.thread === thread).sort((a, b) => a.lengthMm! - b.lengthMm!);
export const washerFor = (thread: string): LibraryItem => items.find(item => item.category === 'washer' && item.thread === thread)!;
export const nutFor = (thread: string): LibraryItem => items.find(item => item.category === 'nut' && item.thread === thread)!;
/** The shortest library screw at least `neededMm` long and no longer than `limitMm`,
 * or else the longest that stays within the limit and reaches `leastMm`. */
export function screwOfLength(thread: string, neededMm: number, limitMm = Infinity, leastMm = neededMm): LibraryItem | undefined {
  const fitting = screwsFor(thread).filter(item => item.lengthMm! <= limitMm + 1e-9);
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

function fastenerProposals(assembly: AssemblyDocument): Proposal[] {
  const taken = assembly.instances.filter(instance => {
    const source = resolvePart(assembly, instance.reference).source;
    return source.kind === 'library' && itemById(source.itemId)?.category === 'screw';
  }).map(instance => {
    const direction = new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
    const at = new Vector3(...instance.positionMm);
    return { direction: upward(direction), foot: at.clone().addScaledVector(upward(direction), -at.dot(upward(direction))) };
  });
  interface Group { thread: string; screw: LibraryItem; tapped: boolean; seats: Seat[]; nutSeats: Seat[]; grips: number[]; holes: JointMemory['holes'][]; lone: number }
  const groups = new Map<string, Group>();
  const unmatched = new Map<number, number>();
  let fitted = 0;
  for (const line of stacks(assembly)) {
    const clearance = line.spans.filter(span => clearanceThread(span.diameterMm));
    if (!clearance.length) {
      for (const span of line.spans) unmatched.set(tidy(span.diameterMm), (unmatched.get(tidy(span.diameterMm)) ?? 0) + 1);
      continue;
    }
    // The smallest clearance hole on the line decides the screw.
    const thread = clearanceThread(Math.min(...clearance.map(span => span.diameterMm)))!;
    if (taken.some(item => item.direction.dot(line.direction) > 1 - 1e-6 && item.foot.distanceTo(line.foot) <= LINE_TOLERANCE_MM)) {
      fitted++;
      continue;
    }
    const { screwMm } = holeSizes[thread], washer = washerFor(thread);
    let low = Math.min(...clearance.map(span => span.low)), high = Math.max(...clearance.map(span => span.high));
    const tap = line.spans.find(span => tappingThread(span.diameterMm) === thread && (span.high <= low + 1e-6 || span.low >= high - 1e-6));
    // The head goes on the far side from the thread; by default on top.
    let direction = line.direction;
    if (tap && tap.low >= high - 1e-6) {
      direction = direction.clone().negate();
      [low, high] = [-high, -low];
    }
    const grip = high - low + washer.lengthMm!;
    const screw = tap
      ? screwOfLength(thread, grip + screwMm, grip + (tap.high - tap.low), grip + screwMm / 2)
      : screwOfLength(thread, grip + screwMm);
    if (!screw) continue;
    const key = `${screw.itemId}:${Boolean(tap)}`;
    const group = groups.get(key) ?? { thread, screw, tapped: Boolean(tap), seats: [], nutSeats: [], grips: [], holes: [], lone: 0 };
    const seat = (height: number, host: string): Seat => ({ point: line.foot.clone().addScaledVector(direction, height).toArray() as Vec3, rotationRad: rotationTo(direction), host });
    // The parts the head and the nut bear on: the outermost ones at each end.
    const flipped = direction !== line.direction;
    const outer = (end: 'low' | 'high') => clearance.reduce((found, span) => (end === 'high') !== flipped
      ? span.high > found.high ? span : found
      : span.low < found.low ? span : found).instanceId;
    group.seats.push(seat(high, outer('high')));
    if (!tap) group.nutSeats.push(seat(low - nutFor(thread).lengthMm!, outer('low')));
    group.grips.push(grip);
    // The holes it passes through, and the one it threads into, are the joint's.
    const held = [...clearance, ...tap ? [tap] : []];
    group.holes.push(held.map(span => ({ instanceId: span.instanceId, ref: span.ref })));
    // A screw whose holes are all in one part fastens nothing to anything else.
    if (new Set(held.map(span => span.instanceId)).size === 1) group.lone++;
    groups.set(key, group);
  }

  const others = [...unmatched].map(([diameter, count]) => `${count} × Ø${diameter}`).join(', ');
  const skipped = others ? [`Not fastened, no standard clearance size matches: ${others} mm.`] : [];
  if (!groups.size) {
    throw Error(fitted ? 'Every standard clearance hole already has a library screw.'
      : `No standard screw clearance holes (M3 to M8) were found in the custom parts.${others ? ` Holes found: ${others} mm.` : ''}`);
  }
  const groupId = identity();
  // Proposals build on one another, so later ones number and reuse parts correctly.
  let working = assembly;
  const add = (changes: AssemblyChange[]) => {
    working = { ...working, instances: [...working.instances, ...changes.flatMap(change => change.collection === 'instances' ? [change.after!] : [])] };
    return changes;
  };
  return [...groups.values()].flatMap(({ thread, screw, tapped, seats, nutSeats, grips, holes, lone }, i) => {
    const id = `${groupId}:screws-${i + 1}`, washer = washerFor(thread), count = seats.length;
    const nutId = `${groupId}:nuts-${i + 1}`, nut = tapped ? undefined : nutFor(thread);
    const screwIdAt = (k: number) => `${id}-${screw.itemId}-${k + 1}`;
    const hardwareAt = (k: number) => [`${id}-${washer.itemId}-${k + 1}`, ...nut ? [`${nutId}-${nut.itemId}-${k + 1}`] : []];
    const rememberScrew = (k: number): Metadata => ({ [JOINT]: { hardware: hardwareAt(k), holes: holes[k] } satisfies JointMemory });
    const rememberOther = (k: number): Metadata => ({ [JOINT_OF]: screwIdAt(k) });
    const washerSeats = seats;
    const screwSeats = seats.map(({ point, rotationRad, host }): Seat => ({
      point: new Vector3(...point).addScaledVector(new Vector3(0, 0, 1).applyEuler(new Euler(...rotationRad, 'XYZ')), washer.lengthMm!).toArray() as Vec3,
      rotationRad, host,
    }));
    const plural = count === 1 ? '' : 's';
    const screws = proposal(id, groupId, `${count} × ${thread} × ${screw.lengthMm} screw${plural} with washer${plural}`, [
      `Standard ${screw.designation} for ${count} ${holeSizes[thread].holeMm} mm clearance hole${plural}, the ISO 273 medium size for ${thread}.`,
      tapped
        ? `It threads into the ${holeSizes[thread].tapMm} mm tapping hole behind. The tapped thread is not modeled.`
        : `The length leaves at least ${holeSizes[thread].screwMm} mm past ${tidy(Math.max(...grips))} mm of washer and parts, for a nut.`,
      ...!lone ? [] : lone === count
        ? ['These holes are in one part only, so these screws join nothing in the model. Keep them to bolt that part to something that is not modeled; otherwise reject them.']
        : [`${lone} of these ${count} screws pass through holes in one part only, so they join nothing in the model. Rejecting this would drop the others too, so accept it and delete those screws afterwards unless they bolt that part to something that is not modeled.`],
      'Use Size fasteners to estimate the load on the joint, or state it on a placed screw in Standard parts.',
      ...i ? [] : skipped,
    ], [...add(placements(working, washer, washerSeats, id, rememberOther)), ...add(placements(working, screw, screwSeats, id, rememberScrew))], FASTENER_RECIPE);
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
    if (feature.kind !== 'hole' || clearanceThread(feature.diameterMm) || tappingThread(feature.diameterMm)) return [];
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
export function proposeStandardParts<T extends CadDocument>(document: T): T {
  const recipe = document.kind === 'assembly' ? FASTENER_RECIPE : HOLE_RECIPE;
  if (document.proposals.some(item => item.status === 'pending' && item.source.recipeId === recipe)) {
    throw Error('These are already waiting in the review queue. Accept or reject them first.');
  }
  const added = document.kind === 'assembly' ? fastenerProposals(document) : holeProposals(document);
  return editDocument(document, draft => { draft.proposals = [...draft.proposals, ...added] as typeof draft.proposals; });
}
