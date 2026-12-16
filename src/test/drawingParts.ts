/* Parts for drawing tests, built the way the workspace builds them. */
import type { OcctKernel } from 'occt-wasm';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import type { DrawingGeometry } from '../drawing/geometry';
import { newPart, type EdgeReference, type FaceReference, type ModifierFeature, type PartDocument } from '../precision/documents';
import type { SketchPlane } from '../precision/model';
import { extrudeSketch, featureName, putModifier, sketchOf } from '../precision/partAuthoring';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch, type DrawTool } from '../precision/sketchDraft';

type Point = [number, number];

const draft = (part: PartDocument, points: Point[], tool: DrawTool, plane: SketchPlane) =>
  points.reduce((value, uv) => addPoint(value, uv, tool), newDraft(newSketch(part.datumPlanes.find(item => item.plane === plane)!.id)));

/** A rectangle, a circle (center and rim) or a closed run of lines, extruded. */
export function extruded(name: string, shape: { rectangle: Point } | { circle: number } | { loop: Point[] }, depth: number, plane: SketchPlane = 'XY'): PartDocument {
  const part = newPart(name);
  const sketch = 'rectangle' in shape ? draft(part, [[0, 0], shape.rectangle], 'rectangle', plane).sketch
    : 'circle' in shape ? draft(part, [[0, 0], [shape.circle, 0]], 'circle', plane).sketch
      : closeLoop(draft(part, shape.loop, 'line', plane)).sketch;
  const sketched = finishSketch(part, sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
}

export const geometryOf = (kernel: OcctKernel, part: PartDocument): DrawingGeometry => {
  const { drawing, failure } = evaluatePart(kernel, kernelPart(part), { drawing: true });
  if (!drawing) throw new Error(failure?.message ?? 'no drawing');
  return drawing;
};

export function add(part: PartDocument, kind: ModifierFeature['kind'], values: object): PartDocument {
  return putModifier(part, { id: crypto.randomUUID(), kind, name: featureName(part, kind), metadata: {}, ...values } as ModifierFeature);
}

/** A face of the solid facing +Z, which holes start from. */
export function topFace(kernel: OcctKernel, part: PartDocument): FaceReference {
  return evaluatePart(kernel, kernelPart(part)).solid!.faces.find(face => face.normal?.[2] === 1)!.ref;
}

export function edgeAt(kernel: OcctKernel, part: PartDocument, midpoint: [number, number, number]): EdgeReference {
  const edge = evaluatePart(kernel, kernelPart(part)).solid!.edges.find(item => item.midpoint.every((value, i) => Math.abs(value - midpoint[i]) < 1e-6));
  return edge!.ref!;
}

/** Holes at [x, y, diameter, depth] on the top face; a null depth goes through. */
export function drilled(kernel: OcctKernel, part: PartDocument, holes: [number, number, number, number | null][]): PartDocument {
  const face = topFace(kernel, part);
  return holes.reduce((value, [x, y, diameterMm, depthMm]) => add(value, 'hole', { face, at: [x, y], diameterMm, depthMm }), part);
}

/** A 120 × 40 × 16 link: a Ø10 hole near each end, two Ø5.5 holes and a blind Ø12. */
export const elbow = (kernel: OcctKernel): PartDocument => ({
  ...drilled(kernel, extruded('Elbow link', { rectangle: [120, 40] }, 16), [[15, 20, 10, null], [105, 20, 10, null], [50, 10, 5.5, null], [50, 30, 5.5, null], [75, 20, 12, 8]]),
  material: { materialId: 'mat-aluminum-6061-t6', name: '6061-T6' }, manufacturing: { process: 'cnc-milling', buildDirection: [0, 0, 1] },
});

/** A Ø60 × 8 disc: four Ø6 holes on Ø40 and a Ø16 bore. */
export const flange = (kernel: OcctKernel): PartDocument =>
  drilled(kernel, extruded('Flange', { circle: 30 }, 8), [[20, 0, 6, null], [0, 20, 6, null], [-20, 0, 6, null], [0, -20, 6, null], [0, 0, 16, null]]);
