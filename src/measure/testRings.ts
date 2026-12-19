/* Test rings: one thin open ring at each reading, to print, slip on and check the table against.
 * Each is an ordinary part, a sketch of the reading's oval and a wall around it, extruded along the
 * arm, so it can be edited like any other. */

import { digest } from '../precision/exports';
import {
  canonicalJson, identity, insertPart, newPart, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type MeasuredReference, type PartDocument, type SketchEntity, type SketchFeature, type SketchPoint,
} from '../precision/documents';
import { removeInstance } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import { AXIS_HEIGHT_MM, drawableReadings, ovalOf, ovalPoint, type Arc, type Complete, type Oval } from './armShape';

export const RING = { wallMm: 2.4, lengthMm: 10, openingShare: 0.7, layerHeightMm: 0.2 } as const;
export const RING_MATERIAL = { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' } as const;
/** How near, in radians, the end of the opening may come to where two arcs meet before it is moved onto it. */
const NEAR_JOIN = 0.05;

/** The direction on the inner oval where the opening ends: half the opening's width from the middle, on top. */
function openingEdge(oval: Oval): number {
  const half = RING.openingShare * oval.halfWidth;
  let low = 0, high = Math.PI / 2;
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (ovalPoint(oval, middle)[0] > half) low = middle;
    else high = middle;
  }
  const edge = (low + high) / 2;
  const join = oval.arcs.flatMap(arc => [arc.from, arc.to]).find(angle => Math.abs(angle - edge) < NEAR_JOIN);
  return join ?? edge;
}

/** The parts of the oval's arcs that the ring keeps, going round from one side of the opening to the other. */
function keptArcs(oval: Oval): { arc: Arc; from: number; to: number }[] {
  const edge = openingEdge(oval), start = Math.PI - edge, end = 2 * Math.PI + edge;
  return oval.arcs.flatMap(arc => [-2 * Math.PI, 0, 2 * Math.PI, 4 * Math.PI].flatMap(turn => {
    const from = Math.max(start, arc.from + turn), to = Math.min(end, arc.to + turn);
    return to - from > 1e-6 ? [{ arc, from, to }] : [];
  })).sort((a, b) => a.from - b.from);
}

/** How high the oval's middle is in the ring's own part, so the ring rests on the floor there. */
export const ringLift = (oval: Oval): number => oval.halfDepth + RING.wallMm;

/** The ring's cross-section: a band of the wall's thickness round the oval, open on top. */
export function ringSketch(id: string, planeId: string, oval: Oval): SketchFeature {
  const points: SketchPoint[] = [], entities: SketchEntity[] = [];
  const point = (key: string, [u, v]: [number, number]) => { points.push({ id: `${id}/${key}`, uv: [u, v + ringLift(oval)] }); return `${id}/${key}`; };
  const arcs = keptArcs(oval);
  // Both walls of one arc turn about the one centre, which keeps them parallel when edited.
  const centers = arcs.map(({ arc }, i) => point(`center${i}`, [arc.centerU, arc.centerV]));
  const wall = (name: string, out: number) => Array.from({ length: arcs.length + 1 }, (_, i) => {
    const { arc, from, to } = arcs[Math.min(i, arcs.length - 1)]!;
    return point(`${name}${i}`, ovalPoint(oval, i < arcs.length ? from : to, out, arc));
  });
  const outer = wall('outer', RING.wallMm), inner = wall('inner', 0);
  const arc = (key: string, i: number, start: string, end: string, clockwise: boolean) =>
    entities.push({ id: `${id}/${key}`, kind: 'arc', start, end, center: centers[i]!, clockwise });
  const last = arcs.length;
  arcs.forEach((_, i) => arc(`out${i}`, i, outer[i]!, outer[i + 1]!, false));
  entities.push({ id: `${id}/end`, kind: 'line', start: outer[last]!, end: inner[last]! });
  for (let i = last - 1; i >= 0; i--) arc(`in${i}`, i, inner[i + 1]!, inner[i]!, true);
  entities.push({ id: `${id}/start`, kind: 'line', start: inner[0]!, end: outer[0]! });
  return { id, kind: 'sketch', name: 'Ring section', planeId, points, entities, dimensions: [], constraints: [], metadata: {} };
}

/** What the measurement made of a ring, kept on the part: `drawn` is the shape the reading gave, and
 * `made` all a user can change, so a hand edit can be told apart. */
export interface RingRecord { measurementId: string; readingId: string; drawn: string; made: string }
const TEST_RING = 'testRing';
export function ringRecord(part: PartDocument): RingRecord | null {
  const record = part.metadata[TEST_RING] as Partial<RingRecord> | undefined;
  return record && typeof record.measurementId === 'string' && typeof record.readingId === 'string' && typeof record.drawn === 'string' && typeof record.made === 'string' ? record as RingRecord : null;
}
/** A digest of the shape, with a datum plane told by its direction: each part has planes of its own. */
const drawnAs = (part: PartDocument): string => digest(canonicalJson(part.features.map(feature => feature.kind === 'sketch'
  ? { ...feature, planeId: part.datumPlanes.find(item => item.id === feature.planeId)?.plane ?? feature.planeId } : feature)));
const madeAs = (part: PartDocument): string => digest(canonicalJson([
  drawnAs(part), part.name, part.body?.color ?? null, part.material, part.manufacturing ?? null, part.drawing ?? null, part.fabrication ?? [],
  part.ports, part.studies ?? [], part.decisions ?? [], part.proposals, part.onePiece ?? null, part.measuredMassKg ?? null, part.measuredReference ?? null,
]));
export const isEdited = (part: PartDocument): boolean => madeAs(part) !== ringRecord(part)?.made;

/** One ring for a reading, ready to print: standing on its end, along the arm. */
export function ringPart(measurementId: string, reading: Complete, name: string): PartDocument {
  const part = newPart(name);
  const planeId = part.datumPlanes.find(item => item.plane === 'YZ')!.id;
  const sketch = ringSketch(`${reading.id}/sketch`, planeId, ovalOf(reading.widthMm, reading.circumferenceMm));
  const extrude = `${reading.id}/extrude`;
  part.features = [sketch, { id: extrude, kind: 'extrude', name: 'Ring', sketchId: sketch.id, depthMm: RING.lengthMm, metadata: {} }];
  part.body = { id: identity(), featureId: extrude, color: '#356caa' };
  part.material = { ...RING_MATERIAL };
  part.manufacturing = { process: 'fdm', buildDirection: [1, 0, 0], layerHeightMm: RING.layerHeightMm, infillPercent: 100 };
  part.metadata = { [TEST_RING]: { measurementId, readingId: reading.id, drawn: drawnAs(part), made: madeAs(part) } };
  return part;
}

export interface PlacedRing { instance: AssemblyInstance; part: PartDocument; readingId: string; edited: boolean }
/** The rings of a measurement that are in an assembly. One is edited when the copy placed is, or its
 * own document among the project's, which the assembly may not have been updated to. */
export function placedRings(assembly: AssemblyDocument, measurementId: string, documents: readonly CadDocument[]): PlacedRing[] {
  return assembly.instances.flatMap(instance => {
    const part = resolvePart(assembly, instance.reference), record = ringRecord(part);
    return record?.measurementId === measurementId ? [{ instance, part, readingId: record.readingId, edited: isEdited(part) || documents.some(document => document.kind === 'part' && document.id === part.id && isEdited(document)) }] : [];
  });
}

/** Where a reading's ring goes: round the arm, its middle at the reading's distance. */
const ringAt = (reading: Complete): Vec3 =>
  [reading.distanceMm - RING.lengthMm / 2, 0, AXIS_HEIGHT_MM - ringLift(ovalOf(reading.widthMm, reading.circumferenceMm))];

/** How the rings in an assembly stand against its table. */
export interface RingPlan {
  /** Readings with no ring yet. */
  missing: Complete[];
  /** Rings whose reading changed: the ring is remade, or moved. */
  stale: { ring: PlacedRing; reading: Complete }[];
  /** Rings whose reading is gone or cannot be drawn. */
  orphaned: PlacedRing[];
  /** Of the stale and orphaned, those edited by hand, which are kept unless the user says. */
  edited: PlacedRing[];
}
export function ringPlan(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[]): RingPlan {
  const wanted = drawableReadings(reference.readings), rings = placedRings(assembly, reference.id, documents);
  const stale = rings.flatMap(ring => {
    const reading = wanted.find(item => item.id === ring.readingId);
    if (!reading) return [];
    const same = ringRecord(ring.part)!.drawn === drawnAs(ringPart(reference.id, reading, ring.part.name)) && ring.instance.positionMm[0] === ringAt(reading)[0];
    return same ? [] : [{ ring, reading }];
  });
  const orphaned = rings.filter(ring => !wanted.some(item => item.id === ring.readingId));
  return {
    missing: wanted.filter(reading => !rings.some(ring => ring.readingId === reading.id)),
    stale, orphaned,
    edited: [...stale.map(item => item.ring), ...orphaned].filter(ring => ring.edited),
  };
}

/** Make the rings match the table: add the missing ones, remake what changed and take out what has
 * no reading. A ring edited by hand is left as it is unless `replaceEdited`. */
export function makeRings(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[], length: (mm: number) => string, replaceEdited = false): AssemblyDocument {
  const plan = ringPlan(assembly, reference, documents);
  const replaced = plan.stale.filter(item => replaceEdited || !item.ring.edited);
  const removed = [...replaced.map(item => item.ring), ...plan.orphaned.filter(ring => replaceEdited || !ring.edited)];
  let next = removed.reduce((current, ring) => removeInstance(current, ring.instance.id), assembly);
  for (const reading of [...plan.missing, ...replaced.map(item => item.reading)].sort((a, b) => a.distanceMm - b.distanceMm)) {
    next = insertPart(next, ringPart(reference.id, reading, `Test ring at ${length(reading.distanceMm)}`), ringAt(reading));
    // Anchored where its reading is, so dragging in the view does not move it off.
    next.instances.at(-1)!.grounded = true;
  }
  // One step, one new version, however many rings changed.
  return { ...next, revision: assembly.revision + 1, versionId: identity() };
}
