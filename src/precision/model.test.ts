import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { animationProgress, createGeometry, displayPosition, kernelCapabilities, planeFrames, volumeMm3, type SketchPlane } from './model';
import { sampleAssembly } from './sampleAssembly';

describe('analytic mesh boundary', () => {
  it('constructs twelve individually identified, closed solid component meshes in millimeters', () => {
    const parts = sampleAssembly();
    expect(parts).toHaveLength(12);
    expect(new Set(parts.map(part => part.id)).size).toBe(12);
    const base = createGeometry(parts[0].feature);
    base.computeBoundingBox();
    expect(base.boundingBox?.getSize(new Vector3()).toArray()).toEqual([164, 92, 10]);
    expect(volumeMm3(parts[0].feature)).toBe(150880);
    expect(base.index?.count).toBe(36);
    base.dispose();
    const rail = parts.find(part => part.id === 'rail-front')!;
    const geometry = createGeometry(rail.feature);
    const mesh = new Mesh(geometry);
    mesh.rotation.set(...rail.rotation);
    const size = new Box3().setFromObject(mesh).getSize(new Vector3()).toArray();
    [146, 10, 10].forEach((value, i) => expect(size[i]).toBeCloseTo(value, 5));
    expect(volumeMm3(rail.feature)).toBeCloseTo(3650 * Math.PI, 8);
    expect(geometry.index!.count / 3).toBe(256);
    geometry.dispose();
  });

  it.each(['XY', 'XZ', 'YZ'] as SketchPlane[])('builds a right-handed %s rectangle extrusion with independent bounds and volume', plane => {
    const frame = planeFrames[plane];
    expect(new Vector3(...frame.u).cross(new Vector3(...frame.v)).toArray()).toEqual(frame.n);
    const feature = { kind: 'extrusion' as const, plane, size: [40, 25, 10] as const };
    const geometry = createGeometry(feature);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.getSize(new Vector3()).toArray()).toEqual(plane === 'XY' ? [40, 25, 10] : plane === 'XZ' ? [40, 10, 25] : [10, 40, 25]);
    expect(geometry.boundingBox!.min.toArray()).toEqual(plane === 'XZ' ? [0, -10, 0] : [0, 0, 0]);
    expect(volumeMm3(feature)).toBe(10000);
    geometry.dispose();
  });

  it('rejects invalid geometry without mutating parts', () => {
    const parts = sampleAssembly();
    const before = structuredClone(parts);
    for (const bad of [0, -1, NaN, Infinity, 100001]) {
      expect(() => createGeometry({ kind: 'box', size: [40, bad, 10] })).toThrow();
      expect(() => volumeMm3({ kind: 'cylinder', radius: bad, length: 10 })).toThrow();
    }
    expect(parts).toEqual(before);
    expect(kernelCapabilities.booleanCut).toBe(false);
    expect(kernelCapabilities.brep).toBe(false);
  });

  it('explodes with exact endpoints and never alters the parts', () => {
    const parts = sampleAssembly();
    const original = structuredClone(parts);
    const carriage = parts.find(part => part.id === 'carriage')!;
    expect(displayPosition(carriage, 1)).toEqual([0, 0, 98]);
    expect(displayPosition(carriage, 0.5)).toEqual([0, 0, 68]);
    expect(displayPosition(carriage, 0)).toEqual(carriage.position);
    expect(parts).toEqual(original);
    expect(() => displayPosition(carriage, NaN)).toThrow();
  });

  it('respects reduced motion, exact endpoints and interrupted starts', () => {
    expect(animationProgress(0, 1, 0, true)).toBe(1);
    expect(animationProgress(1, 0, 0, true)).toBe(0);
    expect(animationProgress(0, 1, 240, false)).toBe(0.5);
    expect(animationProgress(0.3, 0, 480, false)).toBe(0);
  });
});
