// @vitest-environment node
/* The rings are ordinary parts: built here by the real kernel and solved by the real sketch solver. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { drawingOf } from '../drawing/drawing';
import { evaluatePart } from '../kernel/evaluate';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, resolvePart, type AssemblyDocument, type BodyReading, type MeasuredReference, type PartDocument, type SketchFeature } from '../precision/documents';
import { withExport } from '../precision/exports';
import { massRollUp } from '../precision/massProperties';
import { closedProfile } from '../precision/profile';
import { loadSketchSolver } from '../precision/sketchSolver';
import { AXIS_HEIGHT_MM, ovalAround, ovalOf } from './armShape';
import { newReference, withReference } from './reference';
import { isEdited, makeRings, placedRings, RING, ringLift, ringPart, ringPlan, ringRecord } from './testRings';
import { withWornCheck } from './worn';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const reading = (id: string, distanceMm: number, circumferenceMm: number, widthMm: number): BodyReading => ({ id, distanceMm, circumferenceMm, widthMm, method: 'calipers' });
const measured: MeasuredReference = {
  ...newReference('2026-12-19'), id: 'arm', arm: 'right',
  readings: [reading('a', 15, 165, 58), reading('b', 60, 180, 62), reading('c', 105, 215, 74), reading('d', 150, 245, 86), reading('e', 195, 262, 93)],
};
const length = (value: number) => `${value} mm`;
const start = () => withReference(newAssembly('Arm'), measured);
const rings = () => makeRings(start(), measured, [], length);
const sketchOf = (part: PartDocument) => part.features[0] as SketchFeature;
const change = (assembly: AssemblyDocument, id: string, values: Partial<BodyReading>): MeasuredReference =>
  ({ ...assembly.measuredReference!, readings: assembly.measuredReference!.readings.map(item => item.id === id ? { ...item, ...values } : item) });

describe('a test ring', () => {
  it.each([[58, 165], [86, 245], [93, 262], [55, 190], [60, 60 * Math.PI], [90, 214]])('is a solid to the reading, open on top: %d wide, %d round', (width, around) => {
    const part = ringPart('arm', { id: 'r', distanceMm: 15, circumferenceMm: around, widthMm: width }, 'Ring');
    closedProfile(sketchOf(part));
    const { solid, failure } = evaluatePart(kernel, structuredClone(part));
    expect(failure).toBeNull();
    const [min, max] = solid!.bounds;
    const box = (axis: 0 | 1 | 2) => max[axis] - min[axis];
    const oval = ovalOf(width, around);
    expect(box(0)).toBeCloseTo(RING.lengthMm, 3);
    expect(box(1)).toBeCloseTo(width + 2 * RING.wallMm, 1);
    // Resting on the floor in its own part.
    expect(min[2]).toBeCloseTo(ringLift(oval) - oval.halfDepth - RING.wallMm, 2);

    // The inside wall plus the opening is the way round that was measured.
    const sketch = sketchOf(part), at = new Map(sketch.points.map(point => [point.id, point.uv]));
    const inside = sketch.entities.filter(entity => entity.id.includes('/in') && entity.kind === 'arc');
    const run = inside.reduce((sum, entity) => {
      if (entity.kind !== 'arc') return sum;
      const center = at.get(entity.center)!, a = at.get(entity.start)!, b = at.get(entity.end)!;
      const radius = Math.hypot(a[0] - center[0], a[1] - center[1]);
      const turn = Math.abs(Math.atan2(b[1] - center[1], b[0] - center[0]) - Math.atan2(a[1] - center[1], a[0] - center[0]));
      return sum + radius * Math.min(turn, 2 * Math.PI - turn);
    }, 0);
    expect(run).toBeLessThan(ovalAround(oval));
    expect(run).toBeGreaterThan(ovalAround(oval) - 1.3 * width);
    const ends = sketch.points.filter(point => /\/inner0$|\/inner\d+$/.test(point.id)).map(point => point.uv);
    const gap = Math.abs(ends.at(-1)![0] - ends[0]![0]);
    expect(gap).toBeGreaterThan(0.6 * width);
    expect(gap).toBeLessThan(0.8 * width);
  });

  it('opens in the sketch editor as it was made', async () => {
    const solver = await loadSketchSolver();
    const sketch = sketchOf(ringPart('arm', { id: 'r', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Ring'));
    const solved = solver.analyze(sketch);
    expect([solved.conflicting, solved.problem]).toEqual([[], undefined]);
    for (const point of solved.sketch.points) {
      const before = sketch.points.find(item => item.id === point.id)!.uv;
      expect(Math.hypot(point.uv[0] - before[0], point.uv[1] - before[1])).toBeLessThan(1e-6);
    }
  });

  it('is printed standing on its end, in PETG', () => {
    const part = ringPart('arm', { id: 'r', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Ring');
    expect(part.manufacturing).toMatchObject({ process: 'fdm', buildDirection: [1, 0, 0] });
    expect(part.material?.materialId).toBe('mat-petg-generic');
    expect(ringRecord(part)).toMatchObject({ measurementId: 'arm', readingId: 'r' });
    expect(isEdited(part)).toBe(false);
  });
});

describe('the rings of a measurement', () => {
  it('makes one for each reading, anchored round the arm, and only they weigh anything', () => {
    const assembly = rings();
    expect(assembly.instances.map(instance => [instance.name, instance.positionMm[0], instance.grounded])).toEqual([
      ['Test ring at 15 mm', 10, true], ['Test ring at 60 mm', 55, true], ['Test ring at 105 mm', 100, true],
      ['Test ring at 150 mm', 145, true], ['Test ring at 195 mm', 190, true],
    ]);
    const first = assembly.instances[0]!;
    expect(first.positionMm[2] + ringLift(ovalOf(58, 165))).toBeCloseTo(AXIS_HEIGHT_MM, 9);
    expect(assembly.revision).toBe(start().revision + 1);
    expect(massRollUp(assembly).massKg).toBeGreaterThan(0);
    expect(massRollUp(start()).massKg).toBe(0);
    // Saved and reopened, the readings and the rings are as they were.
    const reopened = openDocument(saveDocument(assembly)).document as AssemblyDocument;
    expect(reopened.measuredReference).toEqual(measured);
    expect(ringPlan(reopened, reopened.measuredReference!, [])).toEqual({ missing: [], stale: [], orphaned: [], edited: [] });
  });

  it('remakes a corrected ring, adds a new one and takes out one whose reading went', () => {
    const made = rings();
    let reference = change(made, 'b', { circumferenceMm: 186 });
    reference = { ...reference, readings: [...reference.readings.filter(item => item.id !== 'e'), reading('f', 225, 270, 95)] };
    const corrected = withReference(made, reference);
    const plan = ringPlan(corrected, reference, []);
    expect([plan.missing.map(item => item.id), plan.stale.map(item => item.reading.id), plan.orphaned.map(item => item.readingId), plan.edited])
      .toEqual([['f'], ['b'], ['e'], []]);
    const next = makeRings(corrected, reference, [], length);
    expect(placedRings(next, 'arm', []).map(ring => ring.readingId).sort()).toEqual(['a', 'b', 'c', 'd', 'f']);
    expect(ringPlan(next, reference, [])).toMatchObject({ missing: [], stale: [], orphaned: [] });
  });

  it('keeps a ring edited by hand unless told to replace it', () => {
    const made = rings();
    const target = placedRings(made, 'arm', []).find(ring => ring.readingId === 'b')!;
    // A longer ring, as someone might try.
    const edited: AssemblyDocument = {
      ...made,
      parts: made.parts.map(part => part.id !== target.part.id ? part : {
        ...part, features: part.features.map(feature => feature.kind === 'extrude' ? { ...feature, depthMm: 25 } : feature),
      }),
    };
    expect(isEdited(resolvePart(edited, target.instance.reference))).toBe(true);
    const reference = change(edited, 'b', { circumferenceMm: 186 });
    expect(ringPlan(edited, reference, []).edited.map(ring => ring.readingId)).toEqual(['b']);
    const kept = makeRings(edited, reference, [], length);
    expect(placedRings(kept, 'arm', []).find(ring => ring.readingId === 'b')!.part.id).toBe(target.part.id);
    const replaced = makeRings(edited, reference, [], length, true);
    expect(placedRings(replaced, 'arm', []).find(ring => ring.readingId === 'b')).toMatchObject({ edited: false });
    expect(placedRings(replaced, 'arm', [])).toHaveLength(5);
  });
  const edits: [string, (part: PartDocument) => PartDocument][] = [
    ['material', part => ({ ...part, material: { materialId: 'mat-pla-generic', name: 'Generic PLA' } })],
    ['layer height', part => ({ ...part, manufacturing: { ...part.manufacturing!, layerHeightMm: 0.12 } as PartDocument['manufacturing'] })],
    ['print direction', part => ({ ...part, manufacturing: { ...part.manufacturing!, buildDirection: [0, 0, 1] } as PartDocument['manufacturing'] })],
    ['drawing notes', part => ({ ...part, drawing: { ...drawingOf(part), notes: 'Round the edges' } })],
    ['name', part => ({ ...part, name: 'Wrist ring' })],
    ['shape', part => ({ ...part, features: part.features.map(feature => feature.kind === 'extrude' ? { ...feature, depthMm: 25 } : feature) })],
    ['plane', part => ({ ...part, features: part.features.map(feature => feature.kind === 'sketch' ? { ...feature, planeId: part.datumPlanes.find(plane => plane.plane === 'XY')!.id } : feature) })],
  ];
  it.each(edits)('asks before replacing a ring whose %s was changed, in the assembly or only in its own document', (_what, edit) => {
    const made = rings(), target = placedRings(made, 'arm', []).find(ring => ring.readingId === 'b')!;
    const reference = change(made, 'b', { circumferenceMm: 186 });
    const pinned = { ...made, parts: made.parts.map(part => part.id === target.part.id ? edit(part) : part) };
    expect(ringPlan(pinned, reference, []).edited.map(ring => ring.readingId)).toEqual(['b']);
    const own = edit(target.part);
    expect(ringPlan(made, reference, [own]).edited.map(ring => ring.readingId)).toEqual(['b']);
    const kept = makeRings(made, reference, [own], length);
    expect(placedRings(kept, 'arm', []).find(ring => ring.readingId === 'b')!.part.id).toBe(target.part.id);
  });

  it('does not take saving, the tick or a download of a ring for an edit', () => {
    const made = rings(), target = placedRings(made, 'arm', [])[0]!.part;
    const used = withExport(withWornCheck(target, [target], true, '2026-12-19T10:00:00Z'), 'stl', 'ring.stl', '2026-12-19T10:00:00Z');
    expect(isEdited(openDocument(saveDocument(used)).document as PartDocument)).toBe(false);
  });
});
