// @vitest-environment node
/* The geometry the workspace sends the solver, from the real kernel. The files it
 * writes are what the backend's solver tests mesh and solve, so both sides are
 * held to the same export. Regenerate with UPDATE_SOLVER_FIXTURES=1. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import { faceKey } from '../kernel/references';
import type { KernelPart } from '../kernel/types';
import type { SketchFeature } from '../precision/documents';
import { solveGeometry } from './geometry';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const rectangle = (width: number, height: number, circles: [number, number, number][] = []): SketchFeature => {
  const corners: [number, number][] = [[0, 0], [width, 0], [width, height], [0, height]];
  return {
    id: 'sketch', name: 'Sketch 1', kind: 'sketch', planeId: 'xy', dimensions: [], constraints: [], metadata: {},
    points: [...corners.map((uv, i) => ({ id: `p${i}`, uv })), ...circles.map(([u, v], i) => ({ id: `c${i}`, uv: [u, v] as [number, number] }))],
    entities: [
      ...corners.map((_, i) => ({ id: `e${i}`, kind: 'line' as const, start: `p${i}`, end: `p${(i + 1) % 4}` })),
      ...circles.map(([, , radius], i) => ({ id: `h${i}`, kind: 'circle' as const, center: `c${i}`, radius })),
    ],
  };
};
const outline = (corners: [number, number][]): SketchFeature => ({
  id: 'sketch', name: 'Sketch 1', kind: 'sketch', planeId: 'xy', dimensions: [], constraints: [], metadata: {},
  points: corners.map((uv, i) => ({ id: `p${i}`, uv })),
  entities: corners.map((_, i) => ({ id: `e${i}`, kind: 'line' as const, start: `p${i}`, end: `p${(i + 1) % corners.length}` })),
});
const extruded = (sketch: SketchFeature, depthMm: number): KernelPart => ({
  datumPlanes: [{ id: 'xy', name: 'Top', plane: 'XY' }],
  features: [sketch, { id: 'extrude', name: 'Extrude 1', kind: 'extrude', sketchId: sketch.id, depthMm, metadata: {} }],
});

const parts: Record<string, KernelPart> = {
  /** A flat bar, 100 × 20 × 10 mm, held at one end: a textbook cantilever. */
  cantilever: extruded(rectangle(100, 20), 10),
  /** Short against its thickness, so a read distance is a good part of its load arm. */
  'short-block': extruded(rectangle(30, 20), 20),
  /** A bracket plate with two screw holes, so round faces are found in the mesh too. */
  'holed-bracket': extruded(rectangle(80, 40, [[15, 20, 4], [30, 20, 4]]), 6),
  /** A plate with one hole in its middle: held there, the part is all round the support. */
  'center-holed': extruded(rectangle(60, 40, [[30, 20, 4]]), 6),
  /** An angle with a sharp inside corner, where stress has no finite value. */
  angle: extruded(outline([[0, 0], [60, 0], [60, 10], [10, 10], [10, 60], [0, 60]]), 20),
};

describe('solver geometry', () => {
  for (const [name, part] of Object.entries(parts)) {
    it(`exports ${name} with its named faces`, () => {
      const evaluation = evaluatePart(kernel, part, { brep: true });
      expect(evaluation.failure).toBeNull();
      const geometry = solveGeometry(evaluation, evaluation.solid!.faces.map(face => faceKey(face.ref)));
      expect(geometry.brep).toContain('CASCADE Topology');
      // The text is the exact solid: reading it back gives the same volume.
      const shape = kernel.fromBREP(geometry.brep);
      expect(kernel.getVolume(shape)).toBeCloseTo(geometry.volume_mm3, 6);
      kernel.releaseAll();

      const path = resolve(__dirname, `../../tests/fixtures/solver/${name}.json`);
      if (process.env.UPDATE_SOLVER_FIXTURES) writeFileSync(path, `${JSON.stringify(geometry, null, 2)}\n`);
      expect(geometry).toEqual(JSON.parse(readFileSync(path, 'utf8')));
    });
  }

  it('refuses a part that does not rebuild, and a face that is gone', () => {
    const evaluation = evaluatePart(kernel, parts.cantilever, { brep: true });
    expect(() => solveGeometry(evaluation, ['extrude/nowhere'])).toThrow('no longer on the part');
    expect(() => solveGeometry({ solid: evaluation.solid, failure: { featureId: 'x', message: 'Broken.' }, brep: evaluation.brep, planes: {}, holes: {} }, [])).toThrow('does not rebuild');
  });
});
