// @vitest-environment node
/* Fit of an assembly, against the real geometry kernel: solids that share volume, holes that do not
 * line up, and a result that says when the assembly has changed since. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { partFromPrimitive } from './documentAdapter';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';
import { checkFit, fitComponents, fitFingerprint } from './fit';
import { extrudeSketch, extrusionOf, putModifier, sketchOf } from './partAuthoring';
import type { Rebuilt } from './partSolid';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { insertComponent } from './placeSources';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const rebuilt: Rebuilt = part => {
  const { solid } = evaluatePart(kernel, kernelPart(part));
  return solid ? { solid, revision: part.versionId } : null;
};
const fitKernel = { evaluateAssembly: async (...args: Parameters<typeof evaluateAssembly> extends [unknown, ...infer Rest] ? Rest : never) => evaluateAssembly(kernel, ...args) };

/** A plate `width` x `depth` x `thick`, with a round hole of `hole` mm at each of `holes`, as u, v on its top face. */
function plate(name: string, [width, depth, thick]: [number, number, number], hole: number, holes: [number, number][]): PartDocument {
  const blank = newPart(name);
  const plane = blank.datumPlanes.find(item => item.plane === 'XY')!.id;
  const corners: [number, number][] = [[0, 0], [width, 0], [width, depth], [0, depth]];
  const sketch = closeLoop(corners.reduce((draft, uv) => addPoint(draft, uv, 'line'), newDraft(newSketch(plane)))).sketch;
  const sketched = finishSketch(blank, sketch);
  let part = extrudeSketch(sketched, sketchOf(sketched)!.id, thick);
  const top = { featureId: extrusionOf(part)!.id, face: 'end' };
  holes.forEach(([u, v], n) => {
    part = putModifier(part, { id: `hole-${n}`, kind: 'hole', name: `Hole ${n}`, face: top, at: [u, v], diameterMm: hole, depthMm: null, metadata: {} });
  });
  return { ...part, material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
}

function stack(...parts: [PartDocument, [number, number, number]][]): { assembly: AssemblyDocument; ids: string[] } {
  let assembly = newAssembly('Joint');
  const ids: string[] = [];
  for (const [part, at] of parts) {
    const next = insertComponent(assembly, part);
    assembly = next.assembly;
    ids.push(next.instanceId);
    assembly.instances.find(instance => instance.id === next.instanceId)!.positionMm = at;
  }
  return { assembly, ids };
}

describe('holes of stacked parts', () => {
  it('pass when each lies on the axis of the other', async () => {
    const { assembly } = stack([plate('Base', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 8]]);
    const result = await checkFit(fitKernel, assembly, rebuilt);
    expect(result.findings).toEqual([]);
    expect(result.unbuilt).toEqual([]);
    expect(result.pairs).toBe(1);
  });

  it('are listed with the parts and how far out of line they are when they miss', async () => {
    const { assembly, ids } = stack([plate('Base', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, [[50, 30]]), [2, 0, 8]]);
    const { findings } = await checkFit(fitKernel, assembly, rebuilt);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: 'holes', parties: [{ instanceId: ids[0], name: 'Base' }, { instanceId: ids[1], name: 'Bracket' }] });
    if (findings[0].kind !== 'holes') throw Error('holes');
    expect(findings[0].offsetMm).toBeCloseTo(2, 1);
    expect(findings[0].passesMm).toBeCloseTo(3.5, 1);
    // Midway between the two centres, on the joint.
    expect(findings[0].at[0]).toBeCloseTo(51, 1);
    expect(findings[0].at[1]).toBeCloseTo(30, 1);
  });

  it('leave a smaller hole that sits inside a larger one alone', async () => {
    const { assembly } = stack([plate('Base', [100, 60, 8], 6.6, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5, [[50, 30]]), [0.5, 0, 8]]);
    expect((await checkFit(fitKernel, assembly, rebuilt)).findings).toEqual([]);
  });

  it('are not compared when they are apart, or too far across to be one hole', async () => {
    const apart = stack([plate('Base', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, [[50, 30]]), [2, 0, 50]]);
    expect((await checkFit(fitKernel, apart.assembly, rebuilt)).findings).toEqual([]);
    const across = stack([plate('Base', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, [[50, 30]]), [20, 0, 8]]);
    expect((await checkFit(fitKernel, across.assembly, rebuilt)).findings).toEqual([]);
  });
});

describe('overlap', () => {
  const screwPart = () => partFromPrimitive({
    id: 'screw', name: 'M5 screw', color: '#888', position: [0, 0, 0], rotation: [0, 0, 0], separation: [0, 0, 0],
    feature: { kind: 'stack', baseMm: 0, sections: [{ shape: 'hexagon', sizeMm: 8, boreMm: null, lengthMm: 5 }, { shape: 'circle', sizeMm: 5, boreMm: null, lengthMm: 16 }] },
  });

  it('flags a screw head inside the part it should sit on, and passes it where the shank has a hole to go through', async () => {
    const buried = stack([plate('Upper arm link', [100, 40, 20], 5.5, []), [0, 0, 0]], [screwPart(), [50, 20, 4]]);
    const found = await checkFit(fitKernel, buried.assembly, rebuilt);
    expect(found.findings).toHaveLength(1);
    expect(found.findings[0]).toMatchObject({ kind: 'overlap', parties: [{ name: 'Upper arm link' }, { name: 'M5 screw' }] });
    if (found.findings[0].kind !== 'overlap') throw Error('overlap');
    expect(found.findings[0].volumeMm3).toBeGreaterThan(200);
    expect(found.findings[0].mesh.positions.length).toBeGreaterThan(0);

    // Head down on the plate, shank through a hole that clears it: touching, not sharing material.
    const through = (hole: number | null) => {
      const seated = stack([plate('Base plate', [100, 40, 8], 5.6, hole === null ? [] : [[50, 20]]), [0, 0, 0]], [screwPart(), [50, 20, 13]]);
      seated.assembly.instances[1].rotationRad = [Math.PI, 0, 0];
      return seated.assembly;
    };
    expect((await checkFit(fitKernel, through(5.6), rebuilt)).findings).toEqual([]);
    // The same screw, with no hole in the plate for its shank.
    const blocked = (await checkFit(fitKernel, through(null), rebuilt)).findings;
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ kind: 'overlap', parties: [{ name: 'Base plate' }, { name: 'M5 screw' }] });
  });
});

describe('what a result stands for', () => {
  it('changes when a part moves or is replaced, and not when only a name is edited', () => {
    const { assembly, ids } = stack([plate('Base', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, [[50, 30]]), [0, 0, 8]]);
    const before = fitFingerprint(assembly);
    expect(fitFingerprint(structuredClone(assembly))).toBe(before);
    const moved = structuredClone(assembly);
    moved.instances.find(instance => instance.id === ids[1])!.positionMm = [1, 0, 8];
    expect(fitFingerprint(moved)).not.toBe(before);
    const renamed = structuredClone(assembly);
    renamed.name = 'Another name';
    expect(fitFingerprint(renamed)).toBe(before);
  });

  it('lists each component once with where it stands', () => {
    const { assembly } = stack([plate('Base', [100, 60, 8], 5.5, []), [0, 0, 0]], [plate('Bracket', [100, 60, 8], 5.5, []), [0, 0, 8]]);
    expect(fitComponents(assembly).map(item => [item.name, item.placement.slice(3, 12).filter((_, i) => i % 4 === 0)])).toEqual([['Base', [0, 0, 0]], ['Bracket', [0, 0, 8]]]);
  });
});
