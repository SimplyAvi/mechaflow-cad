// @vitest-environment node
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DrawingSetup, PartDocument } from '../precision/documents';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { add, drilled, edgeAt, elbow, extruded, flange, geometryOf, topFace } from '../test/drawingParts';
import type { AuthoringUnit } from '../types';
import { AXES, figure, planDimensions, stationLabel, type DimensionPlan } from './dimensions';
import type { DrawingGeometry, DrawingSurface } from './geometry';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const nothing: Pick<DrawingSetup, 'hidden' | 'added' | 'tolerances'> = { hidden: [], added: [], tolerances: [] };
const planOf = (part: PartDocument, setup: Partial<typeof nothing> = {}, units: AuthoringUnit = 'mm') =>
  planDimensions({ geometry: geometryOf(kernel, part), features: part.features, units, setup: { ...nothing, ...setup } });
const along = (plan: DimensionPlan, axis: number) => plan.dimensions.filter(item => item.axis === axis && item.shown).map(item => item.text);
const sizes = (plan: DimensionPlan) => plan.callouts.map(item => item.text).sort();
const find = (plan: DimensionPlan, axis: number, text: string) => plan.dimensions.find(item => item.axis === axis && item.text === text)!;

describe('datum dimensioning', () => {
  it('locates each position once from the datum, and calls out each size once', () => {
    const plan = planOf(elbow(kernel));
    expect(along(plan, 0)).toEqual(['15', '50', '75', '105', '120']);
    expect(along(plan, 1)).toEqual(['10', '20', '30', '40']);
    // The blind hole's floor is given as its depth, not as a second position.
    expect(along(plan, 2)).toEqual(['16']);
    expect(sizes(plan)).toEqual(['2× Ø10 THRU', '2× Ø5.5 THRU', 'Ø12 × 8 DEEP']);
    expect(plan.findings).toEqual([]);
    expect(stationLabel(plan, find(plan, 0, '15').to, 'mm')).toBe('15 mm, hole center');
    expect(stationLabel(plan, find(plan, 0, '15').from, 'mm')).toBe('Datum (0)');
  });

  it('keeps the depth of a pocket level with a blind hole when both are mirrored', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 40), top = topFace(kernel, block);
    const pocket = addPoint(addPoint(newDraft(newSketch(top)), [10, 10], 'rectangle'), [25, 25], 'rectangle');
    const drawn = finishSketch(block, pocket.sketch);
    const pocketed = add(drawn, 'cut', { sketchId: drawn.features.at(-1)!.id, depthMm: 10 });
    const holed = add(pocketed, 'hole', { face: top, at: [45, 45], diameterMm: 8, depthMm: 10 });
    const halved = add(holed, 'plane' as never, { name: 'Middle', definition: { kind: 'offset', from: { kind: 'plane', planeId: block.datumPlanes.find(item => item.plane === 'XY')!.id }, offsetMm: 20 } });
    const mirrored = add(halved, 'pattern', { sources: [pocketed.features.at(-1)!.id, holed.features.at(-1)!.id], layout: { kind: 'mirror', about: { kind: 'plane', planeId: halved.features.at(-1)!.id } } });
    const plan = planOf(mirrored);
    expect(sizes(plan)).toEqual(['2× Ø8 × 10 DEEP']);
    expect(along(plan, 2)).toEqual(['10', '30', '40']);
    expect(plan.findings).toEqual([]);
  });

  it('dimensions a round part from its centerline and names a bolt circle instead of positions', () => {
    const plan = planOf(flange(kernel));
    expect(along(plan, 0)).toEqual([]);
    expect(along(plan, 1)).toEqual([]);
    expect(along(plan, 2)).toEqual(['8']);
    expect(sizes(plan)).toEqual(['4× Ø6 THRU, EQ SP ON Ø40', 'Ø16 THRU', 'Ø60']);
    expect(plan.stations[0][0].what).toBe('centerline');
    expect(plan.findings).toEqual([]);
  });

  it('calls out a fillet and a chamfer from their features, on the view of their profile', () => {
    let part = extruded('Plate', { rectangle: [80, 30] }, 10);
    part = add(part, 'fillet', { edges: [edgeAt(kernel, part, [40, 0, 10])], radiusMm: 2 });
    part = add(part, 'chamfer', { edges: [edgeAt(kernel, part, [40, 30, 10])], distanceMm: 1 });
    const plan = planOf(part);
    expect(sizes(plan)).toEqual(['CHAMFER 1 × 45°', 'R2']);
    expect(plan.callouts.map(item => item.axis)).toEqual([0, 0]);
    expect([along(plan, 0), along(plan, 1), along(plan, 2)]).toEqual([['80'], ['30'], ['10']]);
    expect(plan.findings).toEqual([]);
  });

  it('calls out a threaded hole or shaft by its designation, apart from plain holes of the same size', () => {
    const holes = drilled(kernel, extruded('Plate', { rectangle: [80, 30] }, 10), [[10, 15, 4.2, null], [30, 15, 4.2, null], [50, 15, 4.2, 6], [70, 15, 4.2, null]]);
    const [first, , blind, last] = holes.features.filter(feature => feature.kind === 'hole');
    const m5 = { designation: 'M5x0.8', diameterMm: 5, pitchMm: 0.8 };
    let part = add(holes, 'thread', { face: { featureId: first.id, face: 'wall' }, lengthMm: null, ...m5 });
    part = add(part, 'thread', { face: { featureId: blind.id, face: 'wall' }, lengthMm: null, ...m5 });
    part = add(part, 'thread', { face: { featureId: last.id, face: 'wall' }, lengthMm: 8, ...m5 });
    expect(sizes(planOf(part))).toEqual(['M5×0.8 THRU', 'M5×0.8 × 6 DEEP', 'M5×0.8 × 8 THREAD, Ø4.2 THRU', 'Ø4.2 THRU']);
    const pin = extruded('Pin', { circle: 3.175 }, 20);
    const face = geometryOf(kernel, pin).surfaces.find(surface => surface.kind === 'cylinder')!.ref;
    const threaded = add(pin, 'thread', { face, designation: '1/4-20 UNC', diameterMm: 6.35, pitchMm: 1.27, lengthMm: 15 });
    expect(sizes(planOf(threaded))).toEqual(['1/4-20 UNC × 15 THREAD']);
  });

  it('keeps a thread callout on a hole a later cut splits in two', () => {
    const holed = drilled(kernel, extruded('Plate', { rectangle: [80, 30] }, 10), [[10, 15, 4.2, null]]);
    const hole = holed.features.find(feature => feature.kind === 'hole')!;
    const threaded = add(holed, 'thread', { face: { featureId: hole.id, face: 'wall' }, lengthMm: null, designation: 'M5x0.8', diameterMm: 5, pitchMm: 0.8 });
    // A slot through the plate from the front crosses the hole halfway up.
    const xz = threaded.datumPlanes.find(item => item.plane === 'XZ')!.id;
    const slot = ([[5, 4], [15, 6]] as [number, number][]).reduce((value, uv) => addPoint(value, uv, 'rectangle'), newDraft(newSketch(xz))).sketch;
    const sketched = finishSketch(threaded, slot);
    const part = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
    const pieces = geometryOf(kernel, part).surfaces.filter(surface => surface.kind === 'cylinder' && surface.ref.featureId === hole.id);
    expect(pieces.map(surface => surface.ref.face).sort()).toEqual(['wall#1', 'wall#2']);
    // Both pieces are the one threaded hole, called out by its designation and not by its drill size.
    expect(sizes(planOf(part))).toEqual(['2× M5×0.8 THRU']);
  });

  it('calls out every copy of a patterned tapped hole by its thread', () => {
    const plate = extruded('Plate', { rectangle: [80, 30] }, 10);
    const holed = add(plate, 'hole', { face: topFace(kernel, plate), at: [10, 15], diameterMm: 4.2, depthMm: null,
      standard: { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: null, grade: '8.8', fit: 'tapped' } });
    const part = add(holed, 'pattern', { sources: [holed.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } });
    expect(sizes(planOf(part))).toEqual(['4× M5×0.8 THRU']);
  });

  it('gives the corners of a slanted face', () => {
    const plan = planOf(extruded('Wedge', { loop: [[0, 0], [60, 0], [60, 20], [40, 30], [0, 30]] }, 8));
    expect(along(plan, 0)).toEqual(['40', '60']);
    expect(along(plan, 1)).toEqual(['20', '30']);
    expect(plan.findings).toEqual([]);
  });

  it('writes figures in the document units', () => {
    expect(figure(25.4, 'in')).toBe('1');
    expect(figure(12.7, 'cm')).toBe('1.27');
    expect(along(planOf(extruded('Block', { rectangle: [25.4, 50.8] }, 12.7), {}, 'in'), 0)).toEqual(['1']);
  });

  it('gives an arc a radius, and leaves its center to the faces it is tangent to', () => {
    const face = (id: string, normal: [number, number, number], offset: number): DrawingSurface =>
      ({ ref: { featureId: 'f', face: id }, mid: [0, 0, 0], kind: 'plane', normal, offset, vertices: [] });
    const arc = (id: string, x: number): DrawingSurface =>
      ({ ref: { featureId: 'f', face: id }, mid: [x, 0, 0], kind: 'cylinder', axis: [0, 0, 1], point: [x, 5, 0], radius: 5, from: 0, to: 4, sweep: Math.PI / 2, concave: false });
    const geometry = { bounds: [[0, 0, 0], [40, 20, 4]], surfaces: [
      face('a', [-1, 0, 0], 0), face('b', [1, 0, 0], 40), face('c', [0, -1, 0], 0), face('d', [0, 1, 0], 20), face('e', [0, 0, -1], 0), face('g', [0, 0, 1], 4), arc('r1', 5), arc('r2', 17),
    ] } as unknown as DrawingGeometry;
    const plan = planDimensions({ geometry, features: [], units: 'mm', setup: nothing });
    expect(sizes(plan)).toEqual(['2× R5']);
    // 5 is a radius in from the face at 0; 17 is not tangent to anything.
    expect(along(plan, 0)).toEqual(['17', '40']);
    expect(along(plan, 1)).toEqual(['20']);
  });

  it('says so when a surface has no rule', () => {
    const geometry = { bounds: [[0, 0, 0], [1, 1, 1]], surfaces: [{ ref: { featureId: 'f', face: 'x' }, mid: [0, 0, 0], kind: 'other', surface: 'torus' }] } as unknown as DrawingGeometry;
    expect(planDimensions({ geometry, features: [], units: 'mm', setup: nothing }).findings).toEqual([{ kind: 'under', text: expect.stringContaining('no dimensioning rule') }]);
  });
});

describe('findings', () => {
  it('reports a position or size that is left off', () => {
    const part = elbow(kernel);
    const full = planOf(part);
    const hidden = [find(full, 0, '50').id, full.callouts.find(item => item.text === '2× Ø10 THRU')!.id];
    expect(planOf(part, { hidden }).findings).toEqual([
      { kind: 'under', text: 'Along X, the hole center at 50 mm has no dimension.' },
      { kind: 'under', text: 'The size 2× Ø10 THRU is left off.' },
    ]);
  });

  it('reports a dimension that repeats the others, and accepts one that replaces a hidden one', () => {
    const part = elbow(kernel);
    const full = planOf(part);
    const [from, to] = [find(full, 0, '105').to.key, find(full, 0, '120').to.key];
    const between = { axis: AXES[0], start: from, end: to };
    expect(planOf(part, { added: [between] }).findings).toEqual([{ kind: 'over', text: 'Along X, 15 repeats what other dimensions already give.' }]);
    // Chained from the 105 hole instead of the datum: still everything exactly once.
    const chained = planOf(part, { added: [between], hidden: [find(full, 0, '120').id] });
    expect(chained.findings).toEqual([]);
    expect(along(chained, 0)).toEqual(['15', '50', '75', '105', '15']);
  });

  it('notes an added dimension whose position is gone, and appends tolerances', () => {
    const part = elbow(kernel);
    const full = planOf(part);
    const plan = planOf(part, {
      added: [{ axis: 'x', start: 'datum', end: 'x:gone' }],
      tolerances: [{ dimension: find(full, 2, '16').id, text: '±0.1' }, { dimension: full.callouts[0].id, text: 'H7' }],
    });
    expect(plan.findings).toEqual([{ kind: 'note', text: 'A dimension you added refers to a position the part no longer has.' }]);
    expect(along(plan, 2)).toEqual(['16 ±0.1']);
    expect(plan.callouts[0].text).toMatch(/ H7$/);
  });
});
