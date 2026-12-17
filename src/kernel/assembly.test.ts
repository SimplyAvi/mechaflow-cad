// @vitest-environment node
/* Assemblies built in place on the real kernel: overlap, touching, and the STEP file. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { partFromPrimitive } from '../precision/documentAdapter';
import type { PrimitiveFeature } from '../precision/model';
import { evaluateAssembly, OVERLAP_MM3 } from './assembly';
import { kernelPart, type AssemblyComponent } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const placeAt = (x: number, y: number, z: number, turnZ = 0): number[] => {
  const [c, s] = [Math.cos(turnZ), Math.sin(turnZ)];
  return [c, -s, 0, x, s, c, 0, y, 0, 0, 1, z];
};
const component = (id: string, primitive: PrimitiveFeature, placement = placeAt(0, 0, 0)): AssemblyComponent => ({
  id, name: id, partKey: id, part: kernelPart(partFromPrimitive({ id, name: id, feature: primitive, position: [0, 0, 0], rotation: [0, 0, 0], color: '#888', separation: [0, 0, 0] })), placement,
});
const box = (x: number, y: number, z: number): PrimitiveFeature => ({ kind: 'box', size: [x, y, z] });
/** A hex head on a round shank, the way a socket screw is drawn: the head's base is at z = 0. */
const screw: PrimitiveFeature = {
  kind: 'stack', baseMm: 0, sections: [
    { shape: 'hexagon', sizeMm: 8, boreMm: null, lengthMm: 5 },
    { shape: 'circle', sizeMm: 5, boreMm: null, lengthMm: 16 },
  ],
};

describe('overlap', () => {
  it('finds the volume two solids share, and where it is', () => {
    const answer = evaluateAssembly(kernel, [component('a', box(10, 10, 10)), component('b', box(10, 10, 10), placeAt(5, 5, 5))], { overlaps: true });
    expect(answer.failed).toEqual([]);
    expect(answer.overlaps).toHaveLength(1);
    expect(answer.overlaps[0].volumeMm3).toBeCloseTo(125, 3);
    expect(answer.overlaps[0].bounds).toEqual([[0, 0, 0], [5, 5, 5]]);
    expect(answer.overlaps[0].positions.length).toBeGreaterThan(0);
  });

  it('does not take solids that only touch for overlapping', () => {
    const answer = evaluateAssembly(kernel, [component('a', box(10, 10, 10)), component('b', box(10, 10, 10), placeAt(10, 0, 0)), component('c', box(10, 10, 10), placeAt(0, 0, 10))], { overlaps: true });
    expect(answer.overlaps).toEqual([]);
    expect(answer.pairs).toBeGreaterThan(0);
  });

  it('does not compare solids that are far apart', () => {
    const answer = evaluateAssembly(kernel, [component('a', box(10, 10, 10)), component('b', box(10, 10, 10), placeAt(100, 0, 0))], { overlaps: true });
    expect(answer.pairs).toBe(0);
    expect(answer.overlaps).toEqual([]);
  });

  it('finds a screw head buried in a turned bar, as in the episode 2 arm', () => {
    // Bar 200 x 40 x 20 turned 35 degrees about Z, its centre at (50, 40): the head sits inside it.
    const turn = 35 * Math.PI / 180;
    const half = [100, 20], centre = [50, 40];
    const origin = [centre[0] - (half[0] * Math.cos(turn) - half[1] * Math.sin(turn)), centre[1] - (half[0] * Math.sin(turn) + half[1] * Math.cos(turn))];
    const answer = evaluateAssembly(kernel, [
      component('link', { kind: 'extrusion', plane: 'XY', size: [200, 40, 20] }, placeAt(origin[0], origin[1], 8, turn)),
      component('screw', screw, placeAt(50, 40, 9)),
    ], { overlaps: true });
    expect(answer.overlaps).toHaveLength(1);
    // The whole head and shank are inside the bar: hex head 8 mm across flats, 5 mm tall, plus the 5 mm shank.
    expect(answer.overlaps[0].volumeMm3).toBeGreaterThan(300);
    expect(new Set([answer.overlaps[0].a, answer.overlaps[0].b])).toEqual(new Set(['link', 'screw']));
  });

  it('says what could not be built and compares the rest', () => {
    const unbuildable: AssemblyComponent = { id: 'x', name: 'x', partKey: 'x', part: { datumPlanes: [], features: [] }, placement: placeAt(0, 0, 0) };
    const answer = evaluateAssembly(kernel, [component('a', box(10, 10, 10)), unbuildable, component('b', box(10, 10, 10), placeAt(5, 0, 0))], { overlaps: true });
    expect(answer.failed.map(item => item.id)).toEqual(['x']);
    expect(answer.built).toEqual(['a', 'b']);
    expect(answer.overlaps).toHaveLength(1);
  });

  it('ignores less than a rounding of shared volume', () => {
    expect(OVERLAP_MM3).toBeLessThan(1);
    const answer = evaluateAssembly(kernel, [component('a', box(10, 10, 10)), component('b', box(10, 10, 10), placeAt(9.999999, 0, 0))], { overlaps: true });
    expect(answer.overlaps).toEqual([]);
  });
});

describe('the STEP file', () => {
  it('holds every part by name, in place, and reads back the same', () => {
    const answer = evaluateAssembly(kernel, [
      component('Base plate', { kind: 'extrusion', plane: 'XY', size: [100, 60, 8] }),
      component('Screw', screw, placeAt(50, 30, 8)),
      component('Washer', { kind: 'stack', baseMm: 0, sections: [{ shape: 'circle', sizeMm: 10, boreMm: 5.5, lengthMm: 1 }] }, placeAt(50, 30, 7)),
    ], { step: { name: 'Arm' } });
    expect(answer.failed).toEqual([]);
    expect(answer.step).toContain('Arm');

    const back = kernel.importXCAFFromSTEP(answer.step!);
    try {
      const [root] = back.getRoots();
      expect(back.getLabelInfo(root).name).toBe('Arm');
      const read = back.getChildren(root).map(label => {
        const inner = back.getReferredLabel(label)!;
        const shape = kernel.transform(back.getLabelInfo(inner).shapeHandle!, back.getLocation(label));
        const { xmin, ymin, zmin, xmax, ymax, zmax } = kernel.getBoundingBox(shape, false);
        return { name: back.getLabelInfo(label).name, bounds: [xmin, ymin, zmin, xmax, ymax, zmax].map(value => Math.round(value * 1000) / 1000), volume: kernel.getVolume(shape) };
      });
      expect(read.map(item => item.name)).toEqual(['Base plate', 'Screw', 'Washer']);
      expect(read[0].bounds).toEqual([0, 0, 0, 100, 60, 8]);
      // The screw's head sits on the plate at (50, 30), its shank pointing up.
      expect(read[1].bounds[2]).toBe(8);
      expect(read[1].bounds[5]).toBe(8 + 21);
      expect(read[1].bounds.slice(0, 2).map(value => Math.round(value))).toEqual([50 - 4.619, 30 - 4].map(value => Math.round(value)));
      // The washer is a ring: its bore is not filled in.
      expect(read[2].volume).toBeCloseTo(Math.PI * (25 - 5.5 ** 2 / 4) * 1, 1);
      expect(read[2].bounds).toEqual([45, 25, 7, 55, 35, 8]);
    } finally {
      back.close();
      kernel.releaseAll();
    }
  });

  it('is written only when asked for, and leaves out what could not be built', () => {
    expect(evaluateAssembly(kernel, [component('a', box(1, 1, 1))], {}).step).toBeUndefined();
    const unbuildable: AssemblyComponent = { id: 'x', name: 'x', partKey: 'x', part: { datumPlanes: [], features: [] }, placement: placeAt(0, 0, 0) };
    expect(evaluateAssembly(kernel, [unbuildable], { step: { name: 'None' } }).step).toBeUndefined();
  });
});
