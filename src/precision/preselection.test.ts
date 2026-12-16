// @vitest-environment node
/* A face or edge picked on a plain extrusion, found again on the kernel's solid. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import { edgeKey, faceKey } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import { newPart, type PartDocument } from './documents';
import type { SketchPlane, Vec3 } from './model';
import { extrudeSketch, extrusionOf, sketchOf } from './partAuthoring';
import { solidFeature } from './partSolid';
import { kernelEdge, kernelFace, preselect } from './preselection';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch, type Draft, type DrawTool } from './sketchDraft';
import { solidTopology } from './topology';
import type { UV } from './profile';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const draw = (draft: Draft, tool: DrawTool, ...points: UV[]) => points.reduce((next, uv) => addPoint(next, uv, tool), draft);
function extruded(plane: SketchPlane, profile: (draft: Draft) => Draft): PartDocument {
  const blank = newPart('Part');
  const sketched = finishSketch(blank, profile(newDraft(newSketch(blank.datumPlanes.find(item => item.plane === plane)!.id))).sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
}

const profiles: [string, PartDocument][] = [
  ['a plate with a round hole in its profile', extruded('XY', draft => draw(draw(draft, 'rectangle', [0, 0], [80, 30]), 'circle', [20, 15], [25, 15]))],
  ['lines and an arc on a side plane', extruded('XZ', draft => closeLoop(draw(draw(draw(draft, 'line', [0, 0], [40, 0]), 'arc', [40, 20], [50, 10]), 'line', [0, 20])))],
  // Both upright edges join the same two faces, so only their place tells them apart.
  ['a half disc', extruded('YZ', draft => draw(draw(draft, 'line', [0, 0], [20, 0]), 'arc', [0, 0], [10, 10]))],
];

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe.each(profiles)('what was selected on %s', (_, part) => {
  const feature = () => solidFeature(part, () => null)!;
  const exact = () => evaluatePart(kernel, kernelPart(part)).solid!;

  it('names the same edge, for every edge', () => {
    const solid = exact(), found = new Set<string>();
    for (const edge of solidTopology(feature()).edges) {
      const picked = preselect(feature(), edge.key, extrusionOf(part)!.id);
      expect(picked).toEqual({ type: 'edge', edge });
      const match = kernelEdge(solid, edge)!;
      expect(match, edge.label).toBeDefined();
      // Every point of the kernel's edge lies on the line that was picked.
      for (let at = 0; at < match.points.length; at += 3) {
        const point = [match.points[at], match.points[at + 1], match.points[at + 2]] as Vec3;
        expect(Math.min(...edge.points.slice(1).map((end, i) => distance(edge.points[i], point) + distance(point, end) - distance(edge.points[i], end)))).toBeLessThan(0.05);
      }
      found.add(edgeKey(match.ref!));
    }
    expect(found.size).toBe(solidTopology(feature()).edges.length);
  });

  it('names the same face, for every face', () => {
    const solid = exact(), found = new Set<string>();
    for (const face of solidTopology(feature()).faces) {
      const picked = preselect(feature(), face.key, extrusionOf(part)!.id);
      const match = picked?.type === 'face' ? kernelFace(solid, picked.key) : undefined;
      expect(match, face.label).toBeDefined();
      expect(match!.areaMm2).toBeCloseTo(face.areaMm2, 1);
      found.add(faceKey(match!.ref));
    }
    expect(found.size).toBe(solidTopology(feature()).faces.length);
  });
});
