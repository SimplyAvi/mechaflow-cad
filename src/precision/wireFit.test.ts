// @vitest-environment node
/* Cables against the solids of an assembly, on the real geometry kernel: a run through a part with no
 * opening is blocked, one through a hole wide enough for it says which hole, a part that cannot be built
 * is not passed over, and what was found says when the wiring or a part has changed since. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { insertPart, type AssemblyDocument, type PartDocument } from './documents';
import { editDocument } from './documentFile';
import { extrusionOf, putModifier } from './partAuthoring';
import type { Rebuilt } from './partSolid';
import { bundleDiameterMm } from './routing';
import { checkWires, wireFingerprint, wireStanding, type BlockedCrossing, type OpeningCrossing } from './wireFit';
import { cableRuns, connectPins, setRoute } from './wiring';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const rebuilt: Rebuilt = part => {
  const { solid } = evaluatePart(kernel, kernelPart(part));
  return solid ? { solid, revision: part.versionId } : null;
};
const wireKernel = { evaluateAssembly: async (...args: Parameters<typeof evaluateAssembly> extends [unknown, ...infer Rest] ? Rest : never) => evaluateAssembly(kernel, ...args) };

const pins = ['V+', 'GND', 'PWM'];
/** The cable leaves each board's top face (10 mm up) and rises its straight stub of 19 mm: 1.5 bends of 4 bundle diameters. */
const HEIGHT = 29;
const output = (name: string) => plate(name, [60, 40, 10], [{ id: 'out', name: 'Out', pins, face: 'end' }]);
/** A wall 10 mm thick across the way from one board to the other. Its first hole is where the cable runs: u is the drop from the wall's top edge. */
function wall(holes: number[]): PartDocument {
  let part = plate('Wall', [100, 100, 10]);
  const top = { featureId: extrusionOf(part)!.id, face: 'end' };
  holes.forEach((diameterMm, n) => {
    // Turned on its side below, so u runs down from 60 mm up and v along the cable's width.
    part = putModifier(part, { id: `hole-${n}`, kind: 'hole', name: `Hole ${n}`, face: top, at: [30, 20 + (n ? 50 : 0)], diameterMm, depthMm: null, metadata: {} });
  });
  return part;
}

/** Two boards 200 mm apart and a wall between them, 10 mm thick, standing across the cable. Its holes, if any, are at the cable. */
function rig(holes: number[] = []): { assembly: AssemblyDocument; wallId: string } {
  const base = assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]);
  const placed = insertPart(base, wall(holes), [100, 0, HEIGHT + 30]);
  const wallId = placed.instances.at(-1)!.id;
  const turned = editDocument(placed, draft => { draft.instances.find(instance => instance.id === wallId)!.rotationRad = [0, Math.PI / 2, 0]; });
  return { assembly: connectPins(turned, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }])), wallId };
}

describe('a cable through a part with no opening', () => {
  it('is blocked, with the part, where the wire goes in and comes out, and the faces', async () => {
    const { assembly, wallId } = rig();
    const result = await checkWires(wireKernel, assembly, rebuilt);
    expect(result.unbuilt).toEqual([]);
    const [run] = result.runs;
    expect(run.names).toEqual(['From', 'To']);
    // The cable is three wires thick, not a line.
    expect(run.bundleMm).toBeCloseTo(bundleDiameterMm([20, 20, 24]), 2);
    const blocked = run.crossings.filter((item): item is BlockedCrossing => item.kind === 'blocked');
    expect(blocked).toHaveLength(1);
    const [crossing] = blocked;
    expect(crossing).toMatchObject({ instanceId: wallId, partName: 'Wall', segment: 1, nearestOpening: null });
    expect(crossing.wallMm).toBeCloseTo(10, 1);
    // It runs along +X at y 20, z 29, through the wall from x 100 to 110.
    expect(crossing.entryMm[0]).toBeCloseTo(100, 1);
    expect(crossing.exitMm[0]).toBeCloseTo(110, 1);
    expect(crossing.entryMm[1]).toBeCloseTo(20, 1);
    expect(crossing.entryMm[2]).toBeCloseTo(HEIGHT, 1);
    expect(crossing.direction).toEqual([1, 0, 0]);
    // Which face on each side, in the wall's own coordinates, where a hole could be made.
    expect(crossing.entryFace).toMatchObject({ pointMm: expect.any(Array), normal: expect.any(Array) });
    expect(crossing.exitFace).toMatchObject({ pointMm: expect.any(Array), normal: expect.any(Array) });
    expect(crossing.entryFace!.faceKey).not.toBe(crossing.exitFace!.faceKey);
    expect(crossing.region.positions.length).toBeGreaterThan(0);
    expect(wireStanding(assembly, result)).toBe('fail');
  });

  it('is blocked by a hole too narrow for the whole bundle, naming the hole', async () => {
    const { assembly } = rig([3]);
    const [run] = (await checkWires(wireKernel, assembly, rebuilt)).runs;
    const [crossing] = run.crossings.filter((item): item is BlockedCrossing => item.kind === 'blocked');
    expect(crossing).toBeDefined();
    expect(crossing.nearestOpening).toMatchObject({ diameterMm: 3, fits: false });
    expect(crossing.nearestOpening!.offsetMm).toBeLessThan(0.5);
  });
});

describe('a cable through a hole wider than the bundle', () => {
  it('passes, and names the hole and the room it has', async () => {
    const { assembly, wallId } = rig([8]);
    const result = await checkWires(wireKernel, assembly, rebuilt);
    const [run] = result.runs;
    expect(run.crossings.filter(item => item.kind === 'blocked')).toEqual([]);
    const [through] = run.crossings.filter((item): item is OpeningCrossing => item.kind === 'opening');
    expect(through).toMatchObject({ instanceId: wallId, partName: 'Wall' });
    expect(through.opening).toMatchObject({ diameterMm: 8, fits: true });
    expect(through.opening.lengthMm).toBeCloseTo(10, 1);
    // 8 mm hole, 3.15 mm bundle, dead centre.
    expect(through.clearanceMm).toBeCloseTo((8 - run.bundleMm) / 2, 1);
    expect(through.atMm[1]).toBeCloseTo(20, 1);
    expect(through.atMm[2]).toBeCloseTo(HEIGHT, 1);
    expect(wireStanding(assembly, result)).toBe('pass');
  });

  it('is blocked again when the wire is moved off the hole', async () => {
    const { assembly } = rig([8]);
    // Along the way up at y = 20, but 10 mm out of line with the hole.
    const moved = setRoute(assembly, cableRuns(assembly)[0].ends, { via: [{ instanceId: 'From', atMm: [30, 30, HEIGHT] }, { instanceId: 'To', atMm: [30, 30, HEIGHT] }] });
    const result = await checkWires(wireKernel, moved, rebuilt);
    expect(result.runs[0].crossings.some(item => item.kind === 'blocked')).toBe(true);
    expect(result.runs[0].crossings.some(item => item.kind === 'opening')).toBe(false);
  });
});

describe('a cable that meets no part', () => {
  it('passes, with nothing to name', async () => {
    const base = assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]);
    const assembly = connectPins(base, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }]));
    const result = await checkWires(wireKernel, assembly, rebuilt);
    expect(result.runs[0].crossings).toEqual([]);
    expect(wireStanding(assembly, result)).toBe('pass');
  });
});

/** A part whose hole is nowhere near its face, so its solid cannot be built. */
const unfinished = (): PartDocument => {
  const part = plate('Unfinished', [10, 10, 10]);
  return putModifier(part, { id: 'lost', kind: 'hole', name: 'Lost', face: { featureId: extrusionOf(part)!.id, face: 'end' }, at: [500, 500], diameterMm: 3, depthMm: null, metadata: {} });
};

describe('a cable with no route', () => {
  it('is not passed: a connector with no position leaves nothing to compare', async () => {
    const base = assemblyOf([output('From'), [0, 0, 0]], [plate('To', [60, 40, 10], [{ id: 'out', name: 'Out', pins }]), [200, 0, 0]]);
    const assembly = connectPins(base, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }]));
    const result = await checkWires(wireKernel, assembly, rebuilt);
    expect(result.unrouted).toEqual([cableRuns(assembly)[0].key]);
    expect(wireStanding(assembly, result)).toBe('not-checked');
  });
});

describe('a part that cannot be built', () => {
  it('is never passed over: the cable is Not checked against it', async () => {
    const { assembly } = rig();
    const clear = connectPins(assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]), pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }]));
    const withEmpty = insertPart(clear, unfinished(), [100, 0, 0]);
    const result = await checkWires(wireKernel, withEmpty, rebuilt);
    expect(result.unbuilt).toHaveLength(1);
    expect(result.unbuilt[0].name).toBe('Unfinished');
    expect(wireStanding(withEmpty, result)).toBe('not-checked');
    // Something it did find still fails it.
    const blockedToo = insertPart(assembly, unfinished(), [0, 100, 0]);
    expect(wireStanding(blockedToo, await checkWires(wireKernel, blockedToo, rebuilt))).toBe('fail');
  });
});

describe('what was found', () => {
  it('is Out of date when the route, a wire or a part changes, and not before', async () => {
    const { assembly, wallId } = rig([8]);
    const result = await checkWires(wireKernel, assembly, rebuilt);
    expect(wireStanding(assembly, result)).toBe('pass');
    const ends = cableRuns(assembly)[0].ends;
    expect(wireStanding(setRoute(assembly, ends, { lengthMm: 400 }), result)).toBe('out-of-date');
    expect(wireStanding(setRoute(assembly, ends, { via: [{ instanceId: 'From', atMm: [30, 20, 50] }] }), result)).toBe('out-of-date');
    expect(wireStanding(editDocument(assembly, draft => { draft.nets[0].gaugeAwg = 14; }), result)).toBe('out-of-date');
    expect(wireStanding(editDocument(assembly, draft => { draft.instances.find(instance => instance.id === wallId)!.positionMm = [100, 0, 61]; }), result)).toBe('out-of-date');
    // Renaming something that decides nothing does not.
    expect(wireStanding(editDocument(assembly, draft => { draft.name = 'Renamed'; }), result)).toBe('pass');
    expect(wireFingerprint(assembly)).toBe(result.fingerprint);
  });
});
