// @vitest-environment node
/* Mates and mass on parts with cuts, against the real geometry kernel. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { documentSolids } from './documentAdapter';
import { newAssembly, newPart, type PartDocument } from './documents';
import { massRollUp } from './massProperties';
import { addMate, anchorsOf, type MateInput } from './mates';
import { extrudeSketch, featureName, putModifier, sketchOf } from './partAuthoring';
import type { Rebuilt } from './partSolid';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { insertComponent } from './placeSources';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const rectangle = (part: PartDocument, x0: number, y0: number, x1: number, y1: number) => {
  const plane = part.datumPlanes.find(item => item.plane === 'XY')!.id;
  const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return closeLoop(corners.reduce((draft, uv) => addPoint(draft, uv, 'line'), newDraft(newSketch(plane)))).sketch;
};
const cut = (part: PartDocument, x0: number, y0: number, x1: number, y1: number): PartDocument => {
  const sketched = finishSketch(part, rectangle(part, x0, y0, x1, y1));
  return putModifier(sketched, { id: crypto.randomUUID(), kind: 'cut', name: featureName(sketched, 'cut'), sketchId: sketched.features.at(-1)!.id, depthMm: null, metadata: {} });
};

/** A 100 × 20 × 10 bar, shortened to 80 by one cut and pierced near its start by another. */
function trimmedBar(name: string): PartDocument {
  const blank = newPart(name);
  const sketched = finishSketch(blank, rectangle(blank, 0, 0, 100, 20));
  const bar = extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
  return { ...cut(cut(bar, 80, 0, 100, 20), 10, 5, 20, 15), material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
}

const rebuilt: Rebuilt = part => {
  const { solid, failure } = evaluatePart(kernel, kernelPart(part));
  expect(failure).toBeNull();
  return { solid: solid!, revision: part.versionId };
};

function pair() {
  let assembly = newAssembly();
  const ids = ['Base', 'Link'].map(name => {
    const next = insertComponent(assembly, trimmedBar(name));
    assembly = next.assembly;
    return next.instanceId;
  });
  // The second bar stands clear of the first, along X.
  assembly.instances[1].positionMm = [120, 0, 0];
  return { assembly, ids };
}

describe('parts the kernel builds', () => {
  const join = (ids: string[]): MateInput => ({
    kind: 'revolute', axis: 'Z', limits: null,
    base: { instanceId: ids[0], anchorId: '+X' }, moving: { instanceId: ids[1], anchorId: '-X' },
  });

  it('are placed before they are built, but claim no mate points, mass or solid until then', () => {
    const { assembly, ids } = pair();
    expect(assembly.instances[1].positionMm).toEqual([120, 0, 0]);
    expect(anchorsOf(assembly, ids[0])).toEqual([]);
    expect(() => addMate(assembly, join(ids))).toThrow('Base is still being built.');
    expect(massRollUp(assembly)).toMatchObject({ unbuilt: ['Base', 'Link'], missing: [], counted: 0, centerMm: null });
    expect(documentSolids(assembly)).toEqual([]);
  });

  it('mate on their real faces and weigh what is left after the cuts', () => {
    const { assembly, ids } = pair();
    const end = anchorsOf(assembly, ids[0], rebuilt).find(anchor => anchor.id === '+X')!;
    expect(end.originMm[0]).toBeCloseTo(80, 6);
    const mated = addMate(assembly, join(ids), rebuilt).assembly;
    expect(mated.instances[1].positionMm[0]).toBeCloseTo(80, 6);

    const mass = massRollUp(mated, rebuilt);
    const grams = (80 * 20 * 10 - 10 * 10 * 10) * 0.0027;
    expect(mass.massKg).toBeCloseTo(2 * grams / 1000, 6);
    // Each bar balances beyond its middle, away from the window; the second sits 80 mm along.
    const center = (16000 * 40 - 1000 * 15) / 15000;
    expect(mass.centerMm![0]).toBeCloseTo(center + 40, 3);
    expect(documentSolids(mated, rebuilt).map(solid => solid.feature.kind)).toEqual(['mesh', 'mesh']);
  });
});
