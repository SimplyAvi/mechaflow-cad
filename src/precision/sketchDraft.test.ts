import { type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { documentSolids } from './documentAdapter';
import { openDocument, saveDocument } from './documentFile';
import { newPart, type PartDocument } from './documents';
import { createGeometry, volumeMm3, type SketchPlane } from './model';
import { extrudeSketch, partVisibility, replaceSketch, setPartVisibility, sketchOf } from './partAuthoring';
import { PROFILE_CHORD_TOLERANCE_MM } from './profile';
import { addPoint, closeLoop, finishSketch, isClosed, newSketch, profileDimension, resizeSketch, undoPoint } from './sketchDraft';

type Points = [number, number][];
function draw(part: PartDocument, points: Points, plane: SketchPlane = 'XY') {
  return points.reduce((sketch, point) => addPoint(sketch, point, 'line'), newSketch(part.datumPlanes.find(item => item.plane === plane)!.id));
}
const rectangle: Points = [[0, 0], [40, 0], [40, 20], [0, 20]];

/** A "D": three sides and a half circle. */
function dShape(part: PartDocument, plane: SketchPlane) {
  let sketch = draw(part, [[0, -10], [20, -10]], plane);
  sketch = addPoint(sketch, [20, 10], 'arc');
  sketch = addPoint(sketch, [0, 10], 'line');
  return closeLoop(sketch);
}

/** Independent check of the display mesh: closed, consistently wound, and its volume. */
function measure(geometry: BufferGeometry) {
  const attribute = geometry.getAttribute('position'), index = geometry.index;
  const vertex = (i: number) => { const n = index ? index.getX(i) : i; return [attribute.getX(n), attribute.getY(n), attribute.getZ(n)]; };
  const edges = new Map<string, number>();
  let volume = 0;
  for (let i = 0; i < (index?.count ?? attribute.count); i += 3) {
    const [a, b, c] = [vertex(i), vertex(i + 1), vertex(i + 2)];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const keys = [a, b, c].map(point => JSON.stringify(point));
    keys.forEach((key, j) => {
      const next = keys[(j + 1) % 3];
      const edge = key < next ? `${key}|${next}` : `${next}|${key}`;
      edges.set(edge, (edges.get(edge) ?? 0) + (key < next ? 1 : -1));
    });
  }
  return { volume, open: [...edges.values()].filter(balance => balance !== 0).length };
}

describe('drawing a sketch', () => {
  it('closes on the first point, with shared endpoints and no duplicates', () => {
    let sketch = draw(newPart(), rectangle);
    expect(isClosed(sketch)).toBe(false);
    sketch = addPoint(sketch, [0, 0], 'line');
    expect(isClosed(sketch)).toBe(true);
    expect(sketch.points).toHaveLength(4);
    expect(sketch.entities).toHaveLength(4);
    expect(() => addPoint(sketch, [5, 5], 'line')).toThrow(/closed/);
    expect(closeLoop(sketch)).toBe(sketch);
  });

  it('refuses points that cannot make a profile, leaving the draft as it was', () => {
    const sketch = draw(newPart(), [[0, 0], [40, 0]]);
    const before = structuredClone(sketch);
    expect(() => addPoint(sketch, [40, 0], 'line')).toThrow(/away from the previous/);
    expect(() => addPoint(sketch, [NaN, 0], 'line')).toThrow(/100,000/);
    expect(() => addPoint(sketch, [0, 0], 'line')).toThrow();
    expect(() => addPoint(draw(newPart(), [[0, 0], [40, 0], [40, 20]]), [0, 0], 'arc')).not.toThrow();
    // The same arc the other way round would cut through the first edge.
    expect(() => addPoint(draw(newPart(), [[0, 0], [40, 0], [40, 20]]), [0, 0], 'arc', true)).toThrow(/Self-crossing/);
    expect(() => addPoint(draw(newPart(), rectangle), [40, 0], 'line')).toThrow(/same point twice/);
    expect(() => closeLoop(newSketch('plane'))).toThrow(/at least one edge/);
    expect(sketch).toEqual(before);
  });

  it('undoes one edge at a time, down to nothing', () => {
    let sketch = dShape(newPart(), 'XY');
    expect(sketch.points).toHaveLength(5); // four corners and the arc centre
    for (const [edges, points] of [[3, 5], [2, 4], [1, 2], [0, 1], [0, 0]]) {
      sketch = undoPoint(sketch);
      expect([sketch.entities.length, sketch.points.length]).toEqual([edges, points]);
      expect(sketch.constraints).toHaveLength(edges);
    }
  });
});

describe('from sketch to solid', () => {
  it.each(['XY', 'XZ', 'YZ'] as const)('extrudes a line and arc profile on %s into a closed mesh', plane => {
    let part = newPart();
    const sketch = dShape(part, plane);
    part = finishSketch(part, sketch);
    part = extrudeSketch(part, sketch.id, 7);
    const [solid] = documentSolids(part);
    const exact = (20 * 20 + Math.PI * 10 ** 2 / 2) * 7;
    expect(volumeMm3(solid.feature)).toBeCloseTo(exact, 9);
    const geometry = createGeometry(solid.feature);
    const mesh = measure(geometry);
    geometry.dispose();
    expect(mesh.open).toBe(0);
    expect(exact - mesh.volume).toBeGreaterThan(0);
    expect(exact - mesh.volume).toBeLessThan(Math.PI * 10 * PROFILE_CHORD_TOLERANCE_MM * 7 + 0.01);
    // The document survives its own validation, with history intact.
    expect(openDocument(saveDocument(part)).document).toEqual(part);
  });

  it('dimensions the first edge, and scaling to it rebuilds the dependent solid', () => {
    let part = newPart();
    const sketch = closeLoop(draw(part, rectangle));
    expect(profileDimension(sketch)!.valueMm).toBe(40);
    part = extrudeSketch(finishSketch(part, sketch), sketch.id, 10);
    const before = structuredClone(part);
    const next = resizeSketch(part, sketchOf(part)!, 80);
    expect(profileDimension(sketchOf(next)!)!.valueMm).toBe(80);
    expect(volumeMm3(documentSolids(next)[0].feature)).toBe(80 * 40 * 10);
    expect(next.features.map(feature => feature.id)).toEqual(part.features.map(feature => feature.id));
    expect(part).toEqual(before);
    expect(() => resizeSketch(part, sketchOf(part)!, 0)).toThrow(/greater than zero/);
    expect(() => extrudeSketch(part, sketch.id, 3)).toThrow(/already has a solid/);
    expect(() => replaceSketch(part, { ...sketch, id: 'other' })).toThrow(/existing sketch/);
  });

  it('saves show and hide choices beside the geometry', () => {
    let part = newPart();
    const sketch = closeLoop(draw(part, rectangle));
    part = finishSketch(part, sketch);
    expect(partVisibility(part).sketch(sketch.id)).toBe(true);
    part = extrudeSketch(part, sketch.id, 4);
    expect(partVisibility(part).sketch(sketch.id)).toBe(false);
    part.metadata.vendor = { note: 'kept' };
    const next = setPartVisibility(setPartVisibility(setPartVisibility(part, { kind: 'sketch', id: sketch.id }, true), { kind: 'planes' }, true), { kind: 'body' }, false);
    const saved = openDocument(saveDocument(next)).document as PartDocument;
    expect([partVisibility(saved).body, partVisibility(saved).planes, partVisibility(saved).sketch(sketch.id)]).toEqual([false, true, true]);
    expect(saved.metadata.vendor).toEqual({ note: 'kept' });
    expect(documentSolids(saved)).toEqual(documentSolids(part));
  });
});
