/* Dowel and clevis pins end to end: the sizes and fits of the standards, a hole made for a pin, the pin as a
 * part of its own, Add fasteners placing it, whether it shears, and changing its size. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import type { CheckInput } from '../checks/types';
import materials from '../../schema/materials.json';
import { evaluatePart } from '../kernel/evaluate';
import { Euler, Matrix4, Vector3 } from 'three';
import { madeBy, toFaceUV } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import { openDocument, saveDocument } from '../precision/documentFile';
import {
  isStandardPart, newAssembly, referenceTo, type AssemblyDocument, type CadDocument, type PartDocument, type PinHoleStandard, type ScrewHoleStandard,
} from '../precision/documents';
import type { SketchPlane, Vec3 } from '../precision/model';
import { extrudeSketch, firstPin, newFastenerPart, sketchOf } from '../precision/partAuthoring';
import type { Rebuilt } from '../precision/partSolid';
import { addSnapMate } from '../precision/mates';
import { acceptProposals, pendingProposals } from '../precision/proposals';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { frameUv, normalFrame } from '../precision/planes';
import { add, drilled } from '../test/drawingParts';
import { METRIC } from '../units/units';
import { itemById } from './catalog';
import { dowelEnd, holeKey, holesOf, keepsWalls, proposeStandardParts, withHoleDiameter } from './fasteners';
import { holeFitNotes } from './holeFit';
import { jointsOf } from './joints';
import { setDemand, setShearPlane } from './part';
import { holesRefused, proposePinSize } from './pinCheck';
import { pinJointsOf } from './pinJoints';
import { buildReport } from '../report/rationale';
import { analyzeFasteners } from './sizing';
import {
  pinDesignation, pinDiameters, pinFitLimits, pinFitText, pinLengths, pinShearMpa, pinShearPerPlaneN, pinTypeIds,
} from './pinStandards';
import { followsStandard, holeDiameterMm, pinItemId, pinOfItemId, referenceProblem } from './standards';
import { itemFor, sharedView } from './view';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const solids = new WeakMap<PartDocument, ReturnType<typeof evaluatePart>>();
const evaluate = (part: PartDocument) => {
  if (!solids.has(part)) solids.set(part, evaluatePart(kernel, kernelPart(part)));
  return solids.get(part)!;
};
const rebuilt: Rebuilt = part => {
  const { solid, failure } = evaluate(part);
  return solid ? { solid, revision: part.versionId, failure } : null;
};

const builds: NonNullable<CheckInput['builds']> = part => {
  const { solid, failure } = evaluate(part);
  return { solid, failure: failure?.message ?? null };
};

/** A closed outline drawn on `plane` and extruded. */
function outline(name: string, plane: SketchPlane, points: [number, number][], depth: number): PartDocument {
  const part = { ...newFastenerPart(firstPin), name, features: [], body: null } as PartDocument;
  const draft = points.reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === plane)!.id)));
  const sketched = finishSketch(part, closeLoop(draft).sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
}

const PIN: PinHoleStandard = { component: 'pin', type: 'clevis', diameterMm: 6, lengthMm: null, grade: 'St', fit: 'clearance' };
const DOWEL: PinHoleStandard = { component: 'pin', type: 'dowel-hardened', diameterMm: 6, lengthMm: null, grade: 'hardened', fit: 'press' };

/** A hole for a pin through the face facing `normal`, at a point in space. */
function pinHole(part: PartDocument, normal: Vec3, at: Vec3, standard: PinHoleStandard, depthMm: number | null = null): PartDocument {
  const [face] = evaluate(part).solid!.faces
    .filter(item => item.normal?.every((value, i) => Math.abs(value - normal[i]) < 1e-9))
    .sort((a, b) => b.center.reduce((sum, value, i) => sum + value * normal[i], 0) - a.center.reduce((sum, value, i) => sum + value * normal[i], 0));
  const made = add(part, 'hole', { face: face.ref, at: toFaceUV(at, face.normal!), diameterMm: holeDiameterMm(standard)!, depthMm, standard });
  expect(evaluate(made).failure).toBeNull();
  return made;
}

const place = (part: PartDocument, id: string, grounded = false) =>
  ({ id, name: part.name, reference: referenceTo(part), positionMm: [0, 0, 0] as Vec3, rotationRad: [0, 0, 0] as Vec3, grounded, metadata: {} });

/** A U-shaped bracket, 20 wide with 4 mm ears, and the tongue between them, both holed for the pin. */
function clevis(standard: PinHoleStandard = PIN, inTongue = standard, [left, right] = [4, 16]): AssemblyDocument {
  const fork = outline('Clevis', 'XZ', [[0, 0], [20, 0], [20, 20], [16, 20], [16, 4], [4, 4], [4, 20], [0, 20]], 10);
  const faces = evaluate(fork).solid!.faces.flatMap(face => face.normal?.[0] === 1 ? [face.center] : []);
  const [, y] = faces.sort((a, b) => b[0] - a[0])[0];
  const outer = pinHole(fork, [1, 0, 0], [20, y, 14], standard);
  const tongue = pinHole(outline('Tongue', 'XZ', [[left, 6], [right, 6], [right, 20], [left, 20]], 10), [1, 0, 0], [right, y, 14], inTongue);
  return { ...newAssembly('Hinge'), parts: [outer, tongue], instances: [place(outer, 'fork', true), place(tongue, 'tongue')] };
}

/** Two 40 × 20 plates, 8 mm thick unless said, one on the other, located by a dowel. */
function doweled(lower: PinHoleStandard = DOWEL, upper: PinHoleStandard = { ...DOWEL, fit: 'slip' }, [under, over] = [8, 8]): AssemblyDocument {
  const plate = (name: string, standard: PinHoleStandard, thickMm: number) => pinHole(outline(name, 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], thickMm), [0, 0, 1], [10, 10, thickMm], standard);
  const [base, top] = [plate('Base', lower, under), plate('Top', upper, over)];
  return { ...newAssembly('Stack'), parts: [base, top], instances: [place(base, 'base', true), { ...place(top, 'top'), positionMm: [0, 0, under] }] };
}

const acceptAll = <T extends AssemblyDocument>(document: T): T => acceptProposals(document, pendingProposals(document).map(item => item.id));
const fastened = (assembly: AssemblyDocument) => acceptAll(proposeStandardParts(assembly, rebuilt));
const pinsOf = (assembly: AssemblyDocument) => pinJointsOf(assembly, sharedView, rebuilt);

const input = (document: CadDocument, parts: CheckInput['parts'] = []): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts, partChecks: new Map(), unchosen: 0,
});
const rows = (document: CadDocument, prefix: string, parts: CheckInput['parts'] = []) => runChecks(input(document, parts)).checks.filter(item => item.id.startsWith(prefix));
const pinRow = (assembly: AssemblyDocument) => rows(assembly, 'pin:')[0];
const loaded = (assembly: AssemblyDocument, shearN: number) => setDemand(assembly, pinsOf(assembly)[0].id, { shearN, safetyFactor: 2 });

describe('standard pin sizes', () => {
  it('holds the sizes the standards list, with their designations', () => {
    expect(pinDiameters('dowel-hardened')).toEqual([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20]);
    expect(pinDiameters('clevis')).toEqual([3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20]);
    expect(pinLengths('dowel-hardened', 6)).toEqual([14, 16, 20, 22, 24, 26, 28, 30, 32, 35, 40, 45, 50, 55, 60]);
    expect(pinLengths('dowel', 6)).toContain(18);
    expect(pinLengths('clevis', 3)).toEqual([6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]);
    expect(pinDesignation({ component: 'pin', type: 'dowel-hardened', diameterMm: 6, lengthMm: 30, grade: 'hardened' })).toBe('ISO 8734 - 6 × 30 - A - St');
    expect(pinDesignation({ component: 'pin', type: 'dowel', diameterMm: 5, lengthMm: 24, grade: 'A1' })).toBe('ISO 2338 - 5 m6 × 24 - A1');
    expect(pinDesignation({ component: 'pin', type: 'clevis', diameterMm: 8, lengthMm: 40, grade: 'St' })).toBe('ISO 2341 - B - 8 × 40 - St');
  });

  it('gives each fit its ISO 286 limits, and the clearance or interference they leave', () => {
    expect(pinFitLimits('dowel-hardened', 6, 'press')).toMatchObject({ holeClass: 'H7', pinClass: 'm6', holeUm: [12, 0], pinUm: [12, 4] });
    expect(pinFitText('dowel-hardened', 6, 'press')).toBe('H7 hole on an m6 pin: from 12 µm of interference to 8 µm of clearance');
    expect(pinFitText('dowel', 6, 'slip')).toBe('E7 hole on an m6 pin: 8 to 28 µm of clearance');
    expect(pinFitText('clevis', 6, 'clearance')).toBe('H11 hole on an h11 pin: 0 to 150 µm of clearance');
  });

  it('shears at its steel’s strength over its cross-section', () => {
    expect([pinShearMpa('hardened'), pinShearMpa('St'), pinShearMpa('A1')]).toEqual([896, 240, 300]);
    expect(pinShearPerPlaneN({ diameterMm: 6, grade: 'St' })).toBe(Math.round(240 * Math.PI * 9));
    expect(pinShearPerPlaneN({ diameterMm: 6, grade: 'hardened' })).toBe(Math.round(896 * Math.PI * 9));
    expect(pinShearPerPlaneN({ diameterMm: 6, grade: 'St' }, 500)).toBe(Math.round(500 * Math.PI * 9));
  });

  it('sizes a hole to the pin and follows a change of size', () => {
    expect(holeDiameterMm(PIN)).toBe(6);
    expect(holeDiameterMm({ ...PIN, diameterMm: 8 })).toBe(8);
    expect(followsStandard(6, PIN)).toBe(true);
    expect(followsStandard(6.5, PIN)).toBe(false);
    // A clevis pin is not pressed in, and no pin comes in Ø7.
    expect(holeDiameterMm({ ...PIN, fit: 'press' })).toBeUndefined();
    expect(holeDiameterMm({ ...PIN, diameterMm: 7 })).toBeUndefined();
    expect(referenceProblem({ component: 'pin', type: 'clevis', diameterMm: 7, grade: 'St' })).toMatch(/no Ø7 mm clevis pin/);
    expect(referenceProblem({ component: 'pin', type: 'dowel-hardened', diameterMm: 6, grade: 'A1' })).toMatch(/not listed in A1 stainless/);
  });

  it('expands every listed reference into a library part with a cited shear rating', () => {
    for (const type of pinTypeIds) {
      for (const diameterMm of pinDiameters(type)) {
        const lengthMm = pinLengths(type, diameterMm)[0], grade = type === 'dowel-hardened' ? 'hardened' : 'St';
        const reference = { component: 'pin', type, diameterMm, lengthMm, grade } as const;
        const item = itemById(pinItemId(reference))!;
        expect(pinOfItemId(item.itemId)).toEqual(reference);
        expect(item.ratings).toEqual([expect.objectContaining({ quantity: 'shearN', limit: pinShearPerPlaneN(reference), derived: true })]);
        for (const id of item.sourceIds) expect(sharedView.source(id), id).toBeTruthy();
      }
    }
  });
});

describe('a pin as its own part', () => {
  it('builds a dowel and a clevis pin with its head and split pin hole, and keeps them in the file', () => {
    const dowel = newFastenerPart(firstPin);
    expect(dowel.name).toBe('Ø6 × 20 hardened dowel pin');
    expect(evaluate(dowel).failure).toBeNull();
    expect(evaluatePart(kernel, kernelPart(dowel), { drawing: true }).drawing!.bounds).toEqual([[expect.closeTo(-3, 3), expect.closeTo(-3, 3), expect.closeTo(-20, 3)], [expect.closeTo(3, 3), expect.closeTo(3, 3), expect.closeTo(0, 3)]]);

    const pin = newFastenerPart({ component: 'pin', type: 'clevis', diameterMm: 8, lengthMm: 40, grade: 'St' });
    const { solid, failure } = evaluate(pin);
    expect(failure).toBeNull();
    expect(new Set(solid!.faces.map(face => face.ref.face.split('#')[0]))).toEqual(new Set(['shank', 'under-head', 'head-top', 'head', 'tip', 'split-hole']));
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(pin)))).document).toEqual(pin);
    expect(itemFor(pin)!.designation).toBe('ISO 2341 - B - 8 × 40 - St');
  });
});

describe('placing a pin in the holes made for it', () => {
  it('puts a clevis pin through both ears with its split pin clear, and judges it across two planes', () => {
    const assembly = fastened(clevis());
    const [joint] = pinsOf(assembly);
    // 20 mm of parts, then 3.2 mm to the split pin hole and half its 1.6 mm: 24 mm is the first length that does.
    expect(joint.reference).toEqual({ component: 'pin', type: 'clevis', diameterMm: 6, lengthMm: 24, grade: 'St' });
    expect([...new Set(joint.holes.map(hole => hole.partName))].sort()).toEqual(['Clevis', 'Tongue']);
    const loadedPin = loaded(assembly, 1000);
    const capacity = 2 * pinShearPerPlaneN(joint.reference);
    expect(pinRow(loadedPin)).toMatchObject({ state: 'pass', title: 'Ø6 × 24 clevis pin, unhardened steel (pin joint)' });
    expect(capacity).toBe(13572);
    expect(pinRow(loadedPin).why).toContain('The pin will not shear off: 13.6 kN across 2 shear planes against 1,000 N, 14 times the load.');
    expect(pinRow(loadedPin).figures!.rows[0].share).toBeCloseTo(2000 / capacity, 6);
    expect(pinRow(loadedPin).source).toMatch(/EN 1993-1-8/);
    // One judgment of the pin: the standard-part rating row does not repeat it.
    expect(rows(loadedPin, 'rating:')).toEqual([]);
    expect(rows(assembly, 'ratings').filter(item => item.why.includes('clevis pin'))).toEqual([]);
  });

  it('says a pin will shear, and offers the size that carries the load', () => {
    const assembly = loaded(fastened(clevis()), 8000);
    const failed = pinRow(assembly);
    expect(failed).toMatchObject({ state: 'fail' });
    expect(failed.remedies).toEqual([{ label: 'Review: change the pin to Ø8 mm', action: { kind: 'pin-size', jointIds: [pinsOf(assembly)[0].id], diameterMm: 8 } }]);
    expect(pinRow(loaded(assembly, 15000)).why).toContain('The pin will shear off');
  });

  it('takes the planes and strength stated on the placed pin, and warns when more planes than drawn', () => {
    const assembly = loaded(fastened(clevis()), 8000), [joint] = pinsOf(assembly);
    const stronger = setShearPlane(assembly, joint.id, { count: null, through: 'shank', strengthMpa: 500 });
    expect(pinRow(stronger)).toMatchObject({ state: 'pass', source: 'Shear strength as you stated it' });
    expect(pinRow(setShearPlane(assembly, joint.id, { count: 3, through: 'shank' })).caution).toBe('Set to 3 shear planes; the joint shows 2.');
    expect(pinRow(setShearPlane(assembly, joint.id, { count: 1, through: 'shank' })).why).toContain('across 1 shear plane against');
  });

  it('reads the load stated on the hole until one is stated on the pin', () => {
    const check = { shearN: 500, planes: null };
    const assembly = fastened(clevis({ ...PIN, check }));
    expect(pinRow(assembly).why).toContain('The load is the one stated on the hole in');
    expect(pinRow(loaded(assembly, 700)).why).toContain('The load is the one stated on the pin.');
    // The placed pin is judged once: its holes have no row of their own.
    expect(rows(assembly, 'hole-shear:', assembly.parts.filter(part => !isStandardPart(part)).map((part, i) => ({ part, instanceId: assembly.instances[i].id })))).toEqual([]);
  });

  it('works the load out from the weight the pin holds and the payload', () => {
    const pla = materials.find(item => item.materialId === 'mat-pla-generic')!;
    const bare = fastened(clevis());
    const assembly: AssemblyDocument = {
      ...bare, parts: bare.parts.map(part => isStandardPart(part) ? part : { ...part, material: { materialId: pla.materialId, name: pla.name } }),
      brief: { statement: 'A hinge', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: 2, unit: 'kg', provenance: 'user-stated' }] },
    };
    expect(pinRow(assembly)).toMatchObject({ state: 'pass' });
    expect(pinRow(assembly).why).toContain('the weight of what it holds and the 2 kg payload, taken all as shear');
    // Nothing anchored: the load cannot be worked out, and the row says what to state.
    const floating = { ...assembly, instances: assembly.instances.map(instance => ({ ...instance, grounded: false })) };
    expect(pinRow(floating)).toMatchObject({ state: 'not-checked', fix: 'State the load across this pin in Standard parts, on the pin, or on its hole.' });
  });

  it('does not pass a pin while something it holds has no known mass', () => {
    const pla = materials.find(item => item.materialId === 'mat-pla-generic')!, made = { materialId: pla.materialId, name: pla.name };
    const bare = fastened(clevis()), weight = outline('Weight', 'XY', [[0, 0], [10, 0], [10, 10], [0, 10]], 10);
    const holding = (payload: number, material: typeof made | null): AssemblyDocument => ({
      ...bare,
      parts: [...bare.parts.map(part => isStandardPart(part) ? part : { ...part, material: made }), { ...weight, material }],
      instances: [...bare.instances, place(weight, 'weight')],
      mates: [...bare.mates, { id: 'held', name: 'Held', kind: 'fastened', motion: null, limits: null, metadata: {}, ends: [{ instanceId: 'tongue', portId: null, frame: null }, { instanceId: 'weight', portId: null, frame: null }] }],
      brief: { statement: 'A hinge', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: payload, unit: 'kg', provenance: 'user-stated' }] },
    });
    expect(pinRow(holding(2, made))).toMatchObject({ state: 'pass' });
    const row = pinRow(holding(2, null));
    expect(row).toMatchObject({ state: 'not-checked', fix: expect.stringContaining('Give Weight a material') });
    expect(row.why).toContain('mass unknown: Weight, so the load is only a floor.');
    expect(row.figures!.rows).toHaveLength(1);
    // 13.6 kN at a factor of 2 is about 692 kg: the payload alone is over it.
    expect(pinRow(holding(800, null))).toMatchObject({ state: 'fail' });
    expect(pinRow(loaded(holding(2, null), 100))).toMatchObject({ state: 'pass' });
  });

  it('gives each of two doweled pairs on one line its own dowel, and resizes each in its own holes', () => {
    const pair = doweled(), far = pair.instances.map(instance => ({ ...instance, id: `far-${instance.id}`, positionMm: [0, 0, instance.positionMm[2] + 100] as Vec3 }));
    const apart = { ...pair, instances: [...pair.instances, ...far] };
    const tops = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.pin.positionMm[2], joint.reference.lengthMm, joint.holes.map(hole => hole.instanceId).sort()]);
    const both = fastened(apart);
    expect(tops(both)).toEqual([[16, 16, ['base', 'top']], [116, 16, ['far-base', 'far-top']]]);
    for (const { id } of pinsOf(both)) expect(pinRow(setDemand(both, id, { shearN: 100, safetyFactor: 2 })).why).not.toContain('does not reach');
    expect(() => proposeStandardParts(both, rebuilt)).toThrow('Every hole already has its library screw or pin.');

    // One pair pinned already: the other still gets its dowel.
    const [first, second] = pinsOf(both);
    const half = { ...both, instances: both.instances.filter(item => item.id !== second.id), mates: both.mates.filter(mate => mate.ends.every(end => end.instanceId !== second.id)) };
    expect(tops(fastened(half))).toEqual(tops(both));

    const smaller = acceptAll(proposePinSize(both, [first.id], 5, sharedView, rebuilt));
    expect(pinsOf(smaller).map(joint => [joint.reference.diameterMm, joint.reference.lengthMm, joint.pin.positionMm[2]])).toEqual([[5, 16, 16], [5, 16, 116]]);
  });

  describe('screw holes on the line of a pin', () => {
    const plate = (name: string, hole: Record<string, unknown>) => {
      const bare = outline(name, 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 8), top = evaluate(bare).solid!.faces.find(face => face.normal?.[2] === 1)!;
      return add(bare, 'hole', { face: top.ref, at: toFaceUV([10, 10, 8], top.normal!), depthMm: null, ...hole });
    };
    const clear = () => plate('Bracket', { diameterMm: 5.5 });
    const named = () => plate('Bracket', { diameterMm: 5.5, standard: { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: null, grade: '8.8', fit: 'normal' } });
    const beside = (pinnedPair: AssemblyDocument, part: PartDocument, heights: number[]): AssemblyDocument => ({
      ...pinnedPair, parts: [...pinnedPair.parts, part],
      instances: [...pinnedPair.instances, ...heights.map(z => ({ ...place(part, `plate-${z}`), positionMm: [0, 0, z] as Vec3 }))],
    });
    const screwsOf = (assembly: AssemblyDocument) => jointsOf(assembly, sharedView, rebuilt).map(joint => [joint.thread, joint.holes.map(hole => hole.instanceId).sort()]);

    it.each([['plain clearance holes', clear], ['holes made for a screw', named]])('gives a bolted pair with %s its screw, before and after the dowel is placed', (_, made) => {
      const part = made(), assembly = beside(doweled(), part, [100, 108]);
      const both = fastened(assembly);
      expect(pinsOf(both).map(joint => [joint.pin.positionMm[2], joint.holes.map(hole => hole.instanceId).sort()])).toEqual([[16, ['base', 'top']]]);
      expect(screwsOf(both)).toEqual([['M5', ['plate-100', 'plate-108']]]);
      expect(() => proposeStandardParts(both, rebuilt)).toThrow('Every hole already has its library screw or pin.');

      const dowelFirst = beside(fastened(doweled()), part, [100, 108]);
      expect(screwsOf(fastened(dowelFirst))).toEqual(screwsOf(both));
      expect(pinsOf(fastened(dowelFirst))).toHaveLength(1);
    });

    it('gives a bolted pair on each side of a dowel its own screw, and the second once the first is in', () => {
      const pairs = [['plate--100', 'plate--92'], ['plate-100', 'plate-108']];
      const both = fastened(beside(doweled(), clear(), [-100, -92, 100, 108]));
      expect(screwsOf(both).map(([, holes]) => holes).sort()).toEqual(pairs);
      const [{ screw, washers, nuts }] = jointsOf(both, sharedView, rebuilt), gone = new Set([screw, ...[...washers, ...nuts].map(item => item.instance)].map(item => item.id));
      const half = { ...both, instances: both.instances.filter(item => !gone.has(item.id)), mates: both.mates.filter(mate => mate.ends.every(end => !gone.has(end.instanceId))) };
      expect(screwsOf(half)).toHaveLength(1);
      expect(screwsOf(fastened(half)).map(([, holes]) => holes).sort()).toEqual(pairs);
    });

    it('puts no screw in a wide opening a pin passes or in the relief behind its own hole', () => {
      const relieved = pinHole(outline('Base', 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 20), [0, 0, 1], [10, 10, 20], DOWEL, 12);
      const under = evaluate(relieved).solid!.faces.find(face => face.normal?.[2] === -1)!;
      const base = add(relieved, 'hole', { face: under.ref, at: toFaceUV([10, 10, 0], under.normal!), diameterMm: 9, depthMm: 8 });
      expect(evaluate(base).failure).toBeNull();
      const stack = doweled(), top = stack.parts[1];
      const assembly = fastened({ ...stack, parts: [base, top], instances: [place(base, 'base', true), { ...place(top, 'top'), positionMm: [0, 0, 20] }] });
      expect(pinsOf(assembly)).toHaveLength(1);
      expect(screwsOf(assembly)).toEqual([]);

      const hinge = clevis(), [fork, tongue] = hinge.parts;
      const loose = { ...tongue, features: tongue.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 9, standard: undefined } : feature) };
      const pinned = fastened({ ...hinge, parts: [fork, loose] });
      expect(pinsOf(pinned)).toHaveLength(1);
      expect(screwsOf(pinned)).toEqual([]);
    });

    it('leaves holes made for a screw beyond a hinge to their screw, before and after its clevis pin is placed, and takes plain ones', () => {
      const block = (name: string, from: number, to: number, hole: Record<string, unknown>) => {
        const bare = outline(name, 'XZ', [[from, 6], [to, 6], [to, 20], [from, 20]], 10), side = evaluate(bare).solid!.faces.find(face => face.normal?.[0] === 1)!;
        return add(bare, 'hole', { face: side.ref, at: toFaceUV([to, side.center[1], 14], side.normal!), depthMm: null, ...hole });
      };
      const M5 = { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: null, grade: '8.8' };
      const pair = (from: number, named: boolean) => [
        block('Near', from, from + 8, { diameterMm: 5.5, ...named && { standard: { ...M5, fit: 'normal' } } }),
        block('Far', from + 8, from + 16, named ? { diameterMm: 4.2, standard: { ...M5, fit: 'tapped' } } : { diameterMm: 5.5 }),
      ];
      const beyond = (hinge: AssemblyDocument, [near, far]: PartDocument[]): AssemblyDocument => ({ ...hinge, parts: [...hinge.parts, near, far], instances: [...hinge.instances, place(near, 'near'), place(far, 'far')] });
      const pins = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.reference.lengthMm, joint.holes.map(hole => hole.instanceId).sort()]);
      for (const from of [30, 100]) {
        const parts = pair(from, true), both = fastened(beyond(clevis(), parts));
        expect(pins(both)).toEqual([[24, ['fork', 'fork', 'tongue']]]);
        expect(screwsOf(both)).toEqual([['M5', ['far', 'near']]]);
        expect(() => proposeStandardParts(both, rebuilt)).toThrow('Every hole already has its library screw or pin.');
        const later = fastened(beyond(fastened(clevis()), parts));
        expect([pins(later), screwsOf(later)]).toEqual([pins(both), screwsOf(both)]);
      }
      // Plain holes say nothing of a screw: the pin goes through them, 46 mm of parts and 4 mm for its split pin.
      const plain = fastened(beyond(clevis(), pair(30, false)));
      expect(pins(plain)).toEqual([[50, ['far', 'fork', 'fork', 'near', 'tongue']]]);
      expect(screwsOf(plain)).toEqual([]);
    });

    it.each([[[16]], [[16, 24]], [[-8]]])('puts no screw in the access hole of covers at %j against a dowel', heights => {
      const assembly = fastened(beside(doweled(), plate('Cover', { diameterMm: 9 }), heights));
      expect(pinsOf(assembly)).toHaveLength(1);
      expect(screwsOf(assembly)).toEqual([]);
    });

    it('does not say every hole is filled while one beside the dowel matches no screw', () => {
      const pinned = fastened(doweled());
      expect(() => proposeStandardParts(beside(pinned, plate('Bracket', { diameterMm: 14 }), [100]), rebuilt))
        .toThrow('Every hole made for a pin already has its library pin. Not fastened, no standard clearance size matches: 1 × Ø14 mm.');
    });
  });

  it.each([['narrower', 4], ['slightly wider', 6.5]])('stops a dowel where its hole goes on %s through the same part, placed and resized', (_, diameterMm) => {
    const blind = pinHole(outline('Base', 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 20), [0, 0, 1], [10, 10, 20], DOWEL, 12);
    const under = evaluate(blind).solid!.faces.find(face => face.normal?.[2] === -1)!;
    const base = add(blind, 'hole', { face: under.ref, at: toFaceUV([10, 10, 0], under.normal!), diameterMm, depthMm: 8 });
    expect(evaluate(base).failure).toBeNull();
    const through = doweled(DOWEL, undefined, [20, 8]);
    const swap = (assembly: AssemblyDocument): AssemblyDocument => ({ ...assembly, parts: assembly.parts.map(part => part.versionId === through.parts[0].versionId ? base : part), instances: assembly.instances.map(item => item.id === 'base' ? place(base, 'base', true) : item) });
    const seats = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.reference.diameterMm, joint.reference.lengthMm, joint.pin.positionMm[2]]);
    const holes = (assembly: AssemblyDocument) => assembly.parts.find(part => part.name === 'Base')!.features.flatMap(feature => feature.kind === 'hole' ? [feature.diameterMm] : []);

    // 12 mm of the base's own dowel hole and 8 mm of the plate.
    const assembly = fastened(swap(through));
    expect(seats(assembly)).toEqual([[6, 20, 28]]);
    expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    const resized = acceptAll(proposePinSize(assembly, [pinsOf(assembly)[0].id], 5, sharedView, rebuilt));
    expect(seats(resized)).toEqual([[5, 20, 28]]);
    expect(holes(resized)).toEqual([5, diameterMm]);

    // A dowel put in by hand that runs on into that hole does not fit it, and is refitted without drilling it.
    const full = swap(fastened(through)), long = { ...full, instances: full.instances.map(item => isStandardPart(full.parts.find(part => part.versionId === item.reference.versionId)!) ? { ...item, metadata: {} } : item) };
    expect(seats(long)).toEqual([[6, 28, 28]]);
    expect(pinRow(loaded(long, 100))).toMatchObject({ state: 'fail', why: expect.stringContaining(`Base has a Ø${diameterMm} mm hole`) });
    const refitted = acceptAll(proposePinSize(long, [pinsOf(long)[0].id], 5, sharedView, rebuilt));
    expect(seats(refitted)).toEqual([[5, 20, 28]]);
    expect(holes(refitted)).toEqual([5, diameterMm]);
  });

  it.each([['narrower', 4], ['slightly wider', 6.5]])('keeps two dowels on one line out of a %s hole between them, whichever parts were added first', (_, diameterMm) => {
    const blind = pinHole(outline('Middle', 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 20), [0, 0, 1], [10, 10, 20], DOWEL, 12);
    const under = evaluate(blind).solid!.faces.find(face => face.normal?.[2] === -1)!;
    const middle = add(blind, 'hole', { face: under.ref, at: toFaceUV([10, 10, 0], under.normal!), diameterMm, depthMm: 8 });
    expect(evaluate(middle).failure).toBeNull();
    const at = (part: PartDocument, id: string, z: number) => ({ ...place(part, id), positionMm: [0, 0, z] as Vec3 });
    const [, top] = doweled().parts, [low, next] = doweled().parts;
    const upper = [place(middle, 'middle', true), at(top, 'top', 20)], lower = [at(low, 'low', -16), at(next, 'next', -8)];
    const seats = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.reference.diameterMm, joint.reference.lengthMm, joint.pin.positionMm[2], joint.holes.map(hole => hole.instanceId).sort()]).sort((a, b) => Number(a[2]) - Number(b[2]));
    const holes = (assembly: AssemblyDocument) => assembly.parts.find(part => part.name === 'Middle')!.features.flatMap(feature => feature.kind === 'hole' ? [feature.diameterMm] : []);
    const lowest = (assembly: AssemblyDocument) => pinsOf(assembly).find(joint => joint.holes.some(hole => hole.instanceId === 'low'))!;

    for (const instances of [[...upper, ...lower], [...lower, ...upper]]) {
      const assembly = fastened({ ...newAssembly('Two dowels'), parts: [middle, top, low, next], instances });
      expect(seats(assembly)).toEqual([[6, 16, 0, ['low', 'next']], [6, 20, 28, ['middle', 'top']]]);
      const resized = acceptAll(proposePinSize(assembly, [lowest(assembly).id], 5, sharedView, rebuilt));
      expect(seats(resized)).toEqual([[5, 16, 0, ['low', 'next']], [6, 20, 28, ['middle', 'top']]]);
      expect(holes(resized)).toEqual([6, diameterMm]);

      // Put in by hand 4 mm too high, it runs into the hole between: it does not fit, and is refitted without drilling it.
      const { id } = lowest(assembly);
      const raised = { ...assembly, instances: assembly.instances.map(item => item.id === id ? { ...item, metadata: {}, positionMm: [item.positionMm[0], item.positionMm[1], 4] as Vec3 } : item) };
      expect(rows(setDemand(raised, id, { shearN: 100, safetyFactor: 2 }), `pin:${id}`)[0]).toMatchObject({ state: 'fail', why: expect.stringContaining(`Middle has a Ø${diameterMm} mm hole`) });
      const refitted = acceptAll(proposePinSize(raised, [id], 5, sharedView, rebuilt));
      expect(seats(refitted)).toEqual(seats(resized));
      expect(holes(refitted)).toEqual([6, diameterMm]);
    }
  });

  describe('which holes on one line are a dowel\'s own', () => {
    const rect = (low: number, high: number): [number, number][] => [[0, low], [40, low], [40, high], [0, high]];
    const block = (name: string, points: [number, number][]) => outline(name, 'XZ', points, 10);
    /** A hole from the top or the bottom of a block drawn in the XZ plane, 20 mm along it. */
    const drill = (part: PartDocument, from: 'top' | 'bottom', hole: Record<string, unknown>, depthMm = 20): PartDocument => {
      const up = from === 'top' ? 1 : -1;
      const [face] = evaluate(part).solid!.faces.filter(item => item.normal && Math.abs(item.normal[2] - up) < 1e-9).sort((a, b) => up * (b.center[2] - a.center[2]));
      const { thread, ...values } = hole, made = add(part, 'hole', { face: face.ref, at: toFaceUV([20, face.center[1], face.center[2]], face.normal!), depthMm, ...values });
      const done = thread ? add(made, 'thread', { face: { featureId: made.features.at(-1)!.id, face: 'wall' }, ...thread }) : made;
      expect(evaluate(done).failure).toBeNull();
      return done;
    };
    const pin = (diameterMm: number) => ({ diameterMm, standard: { ...DOWEL, diameterMm } });
    const M5 = { diameterMm: 5.5, standard: { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: null, grade: '8.8', fit: 'normal' } };
    const orders = <T,>(list: T[]): T[][] => list.length < 2 ? [list] : list.flatMap((item, i) => orders(list.filter((_, k) => k !== i)).map(others => [item, ...others]));
    const pinsIn = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => `${joint.reference.diameterMm}: ${joint.holes.map(hole => hole.instanceId).sort().join(' ')}`).sort();
    const screwsIn = (assembly: AssemblyDocument) => jointsOf(assembly, sharedView, rebuilt).map(joint => `${joint.thread}: ${joint.holes.map(hole => hole.instanceId).sort().join(' ')}`).sort();

    /* Two 20 mm thick parts pinned on one line, `low` under `mid`, and one more 20 mm hole: in `mid` or in another part,
     * touching the pinned holes or 40 mm above them. Where the pins go, and which screw is placed, by the rule in
     * docs/standard-parts.md. `fails` are the mismatches between parts that the row of the pin has to report. */
    const pair = '6: low mid';
    it.each<[string, Record<string, unknown>, number, { same: string[]; sameApart: string[]; other: string[]; otherApart: string[]; screw?: string; fails?: boolean }]>([
      ['made for a pin of the same size', pin(6), 6, { same: ['6: low mid mid'], sameApart: [pair, '6: mid'], other: ['6: low mid more'], otherApart: [pair, '6: more'] }],
      ['made for a pin of another size', pin(8), 6, { same: [pair, '8: mid'], sameApart: [pair, '8: mid'], other: ['6: low mid more'], otherApart: [pair, '8: more'], fails: true }],
      ['made for a screw', M5, 6, { same: [pair], sameApart: [pair], other: [pair], otherApart: [pair], screw: 'M5' }],
      ['threaded, and drilled at the size of the pin', { diameterMm: 5, thread: { designation: 'M6x1', diameterMm: 6, pitchMm: 1, lengthMm: 20 } }, 5, { same: ['5: low mid'], sameApart: ['5: low mid'], other: ['5: low mid'], otherApart: ['5: low mid'] }],
      ['plain and narrower', { diameterMm: 4 }, 6, { same: [pair], sameApart: [pair], other: ['6: low mid more'], otherApart: [pair], fails: true }],
      ['plain and fitting', { diameterMm: 6 }, 6, { same: ['6: low mid mid'], sameApart: [pair], other: ['6: low mid more'], otherApart: [pair] }],
      ['plain and slightly wider', { diameterMm: 6.5 }, 6, { same: [pair], sameApart: [pair], other: ['6: low mid more'], otherApart: [pair], fails: true }],
      ['plain and wide', { diameterMm: 9 }, 6, { same: [pair], sameApart: [pair], other: [pair], otherApart: [pair] }],
    ])('reads a hole %s the same in every component order', (_, hole, diameterMm, { fails, screw, ...expected }) => {
      const low = drill(block('Low', rect(0, 20)), 'top', pin(diameterMm)), single = drill(block('Mid', rect(20, 40)), 'bottom', pin(diameterMm));
      const layouts: Record<keyof typeof expected, [string, PartDocument][]> = {
        same: [['low', low], ['mid', drill(drill(block('Mid', rect(20, 60)), 'bottom', pin(diameterMm)), 'top', hole)]],
        sameApart: [['low', low], ['mid', drill(drill(block('Mid', [[0, 20], [40, 20], [40, 40], [5, 40], [5, 80], [40, 80], [40, 100], [0, 100]]), 'bottom', pin(diameterMm)), 'top', hole)]],
        other: [['low', low], ['mid', single], ['more', drill(block('More', rect(40, 60)), 'top', hole)]],
        otherApart: [['low', low], ['mid', single], ['more', drill(block('More', rect(80, 100)), 'top', hole)]],
      };
      for (const layout of Object.keys(expected) as (keyof typeof expected)[]) {
        for (const order of orders(layouts[layout])) {
          const told = `${layout}, ${order.map(([id]) => id).join(' ')}`;
          const assembly = fastened({ ...newAssembly('Line'), parts: order.map(([, part]) => part), instances: order.map(([id, part]) => place(part, id, id === 'low')) });
          expect(pinsIn(assembly), told).toEqual(expected[layout]);
          if (screw) expect(screwsIn(assembly), told).toEqual([`${screw}: ${layout.startsWith('same') ? 'mid' : 'more'}`]);
          for (const { id } of pinsOf(assembly)) {
            expect(rows(setDemand(assembly, id, { shearN: 100, safetyFactor: 2 }), `pin:${id}`)[0].state, told).toBe(fails && layout === 'other' ? 'fail' : 'pass');
          }
        }
      }
    });

    it('gives dowel holes of two sizes that meet in one part a dowel each, and resizes one without the other', () => {
      const under = drill(block('Under', rect(-8, 0)), 'top', pin(6), 8), over = drill(block('Over', rect(20, 28)), 'top', pin(8), 8);
      const middle = drill(drill(block('Middle', rect(0, 20)), 'top', pin(8), 12), 'bottom', pin(6), 8);
      const seats = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.reference.diameterMm, joint.reference.lengthMm, joint.pin.positionMm[2], joint.holes.map(hole => hole.instanceId).sort()]).sort((a, b) => Number(a[2]) - Number(b[2]));
      for (const order of orders<[string, PartDocument]>([['under', under], ['middle', middle], ['over', over]])) {
        const assembly = fastened({ ...newAssembly('Two sizes'), parts: order.map(([, part]) => part), instances: order.map(([id, part]) => place(part, id, id === 'middle')) });
        expect(seats(assembly)).toEqual([[6, 16, 8, ['middle', 'under']], [8, 20, 28, ['middle', 'over']]]);
        const small = pinsOf(assembly).find(joint => joint.reference.diameterMm === 6)!;
        const resized = acceptAll(proposePinSize(assembly, [small.id], 5, sharedView, rebuilt));
        expect(seats(resized)).toEqual([[5, 16, 8, ['middle', 'under']], [8, 20, 28, ['middle', 'over']]]);
        expect(resized.parts.find(part => part.name === 'Middle')!.features.flatMap(feature => feature.kind === 'hole' ? [[feature.diameterMm, (feature.standard as PinHoleStandard).diameterMm]] : [])).toEqual([[8, 8], [5, 5]]);
      }
    });

    it.each(['mid', 'low'])('runs one dowel across a shallow relief where the parts meet, in %s', relieved => {
      const relief = { diameterMm: 9 };
      const low = drill(block('Low', rect(0, 20)), 'bottom', pin(6)), mid = drill(block('Mid', rect(20, 40)), 'top', pin(6));
      const parts: [string, PartDocument][] = [['low', relieved === 'low' ? drill(low, 'top', relief, 0.8) : low], ['mid', relieved === 'mid' ? drill(mid, 'bottom', relief, 0.8) : mid]];
      for (const order of orders(parts)) {
        const assembly = fastened({ ...newAssembly('Relief'), parts: order.map(([, part]) => part), instances: order.map(([id, part]) => place(part, id)) });
        const seats = (document: AssemblyDocument) => pinsOf(document).map(joint => [joint.reference.diameterMm, joint.reference.lengthMm, joint.pin.positionMm[2]]);
        expect(pinsIn(assembly)).toEqual(['6: low mid']);
        expect(seats(assembly)).toEqual([[6, 40, 40]]);
        const [{ id }] = pinsOf(assembly);
        expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass', why: expect.stringContaining('across 1 shear plane') });
        const resized = acceptAll(proposePinSize(assembly, [id], 5, sharedView, rebuilt));
        expect(seats(resized)).toEqual([[5, 40, 40]]);
        expect(resized.parts.flatMap(part => part.features).flatMap(feature => feature.kind === 'hole' ? [feature.diameterMm] : []).sort()).toEqual([5, 5, 9]);
      }
    });

    it('does not run a dowel through a thin lip left in a part as its stop', () => {
      const low = drill(block('Low', rect(-20, 0)), 'top', pin(6)), over = drill(block('Over', rect(20, 40)), 'top', pin(6));
      const lipped = drill(drill(block('Mid', rect(0, 20)), 'top', pin(6), 19), 'bottom', { diameterMm: 4 }, 1);
      for (const order of orders<[string, PartDocument]>([['low', low], ['mid', lipped], ['over', over]])) {
        const assembly = fastened({ ...newAssembly('Lip'), parts: order.map(([, part]) => part), instances: order.map(([id, part]) => place(part, id)) });
        expect(pinsIn(assembly)).toEqual(['6: low', '6: mid over']);
      }
    });
  });

  it('fails a clevis pin that has grown past a bore it used to clear', () => {
    const hinge = clevis(), [fork, tongue] = hinge.parts;
    const lever = { ...tongue, features: tongue.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 7.5, standard: undefined } : feature) };
    const assembly = fastened({ ...hinge, parts: [fork, lever] }), [{ id }] = pinsOf(assembly);
    expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    expect(pinRow(loaded(acceptAll(proposePinSize(assembly, [id], 5, sharedView, rebuilt)), 100))).toMatchObject({ state: 'pass' });
    const grown = acceptAll(proposePinSize(assembly, [id], 8, sharedView, rebuilt));
    expect(grown.parts.find(part => part.name === 'Tongue')!.features.flatMap(feature => feature.kind === 'hole' ? [feature.diameterMm] : [])).toEqual([7.5]);
    expect(pinRow(loaded(grown, 100))).toMatchObject({ state: 'fail', why: expect.stringContaining('Tongue has a Ø7.5 mm hole, which the Ø8 mm pin will not go through.') });
    expect(pinRow(loaded(acceptAll(proposePinSize(grown, [id], 6, sharedView, rebuilt)), 100))).toMatchObject({ state: 'pass' });
  });

  it.each<[string, ScrewHoleStandard]>([
    ['counterbore', { component: 'screw', type: 'socket-head', thread: 'M4x0.7', lengthMm: null, grade: '8.8', fit: 'close', seat: 'counterbore' }],
    ['countersink', { component: 'screw', type: 'countersunk', thread: 'M4x0.7', lengthMm: null, grade: '10.9', fit: 'close', seat: 'countersink' }],
  ])('refuses a pin size that would take the %s from a hole the pin goes through', (seat, standard) => {
    const hinge = clevis({ ...PIN, diameterMm: 4 }), [fork, tongue] = hinge.parts;
    // ISO 273 gives M4 a Ø4.3 mm close clearance hole.
    const lever = { ...tongue, features: tongue.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 4.3, standard } : feature) };
    expect(evaluate(lever).failure).toBeNull();
    const assembly = fastened({ ...hinge, parts: [fork, lever] }), [{ id, holes }] = pinsOf(assembly), kept = structuredClone(assembly);
    expect(holes.filter(hole => !hole.beside).map(hole => hole.partName)).toContain('Tongue');
    expect(() => proposePinSize(assembly, [id], 5, sharedView, rebuilt)).toThrow(`The hole in Tongue has a ${seat}`);
    expect(assembly).toEqual(kept);
  });

  it('fails a dowel that has grown past the relief its hole starts in', () => {
    const square: [number, number][] = [[0, 0], [40, 0], [40, 20], [0, 20]];
    const base = pinHole(outline('Base', 'XY', square, 20), [0, 0, 1], [10, 10, 20], DOWEL);
    const blank = outline('Top', 'XY', square, 20), under = evaluate(blank).solid!.faces.find(face => face.normal?.[2] === -1)!;
    const relieved = add(blank, 'hole', { face: under.ref, at: toFaceUV([10, 10, 0], under.normal!), diameterMm: 9, depthMm: 0.8 });
    const floor = evaluate(relieved).solid!.faces.find(face => face.normal?.[2] === -1 && Math.abs(face.center[2] - 0.8) < 1e-6)!;
    const top = add(relieved, 'hole', { face: floor.ref, at: toFaceUV([10, 10, 0.8], floor.normal!), diameterMm: 6, depthMm: null, standard: { ...DOWEL, fit: 'slip' } });
    expect(evaluate(top).failure).toBeNull();
    const assembly = fastened({ ...newAssembly('Relief'), parts: [base, top], instances: [place(base, 'base', true), { ...place(top, 'top'), positionMm: [0, 0, 20] }] });
    const [{ id, holes }] = pinsOf(assembly);
    expect(holes.map(hole => [hole.instanceId, hole.diameterMm])).toEqual([['base', 6], ['top', 6]]);
    expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    const grown = acceptAll(proposePinSize(assembly, [id], 10, sharedView, rebuilt));
    expect(evaluate(grown.parts.find(part => part.name === 'Top')!).failure).toBeNull();
    expect(pinRow(loaded(grown, 100))).toMatchObject({ state: 'fail', why: expect.stringContaining('Top has a Ø9 mm hole, which the Ø10 mm pin will not go through.') });
  });

  describe('a pin hole drilled over a narrower one', () => {
    /** A 40 × 20 block with a Ø4 hole drawn at [10, 10] in the sketch it is extruded from. */
    const piloted = (name: string, depth: number): PartDocument => {
      const part = { ...newFastenerPart(firstPin), name, features: [], body: null } as PartDocument;
      const outer = closeLoop(([[0, 0], [40, 0], [40, 20], [0, 20]] as [number, number][]).reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id))));
      const draft = addPoint(addPoint(newDraft(outer.sketch), [10, 10], 'circle'), [12, 10], 'circle');
      const sketched = finishSketch(part, draft.sketch);
      return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
    };
    const bores = (part: PartDocument) => holesOf(part, rebuilt).map(hole => [hole.diameterMm, hole.from[2], hole.lengthMm].map(value => Math.round(value * 1e6) / 1e6)).sort((a, b) => a[0] - b[0]);
    const onTop = (base: PartDocument): AssemblyDocument => {
      const top = doweled().parts[1];
      return { ...newAssembly('Pilot'), parts: [base, top], instances: [place(base, 'base', true), { ...place(top, 'top'), positionMm: [0, 0, 20] }] };
    };

    it('reads only what is left of a sketched hole, and passes the dowel that stops above it', () => {
      const base = pinHole(piloted('Base', 20), [0, 0, 1], [10, 10, 20], DOWEL, 12);
      expect(bores(base)).toEqual([[4, 0, 8], [6, 8, 12]]);
      const assembly = fastened(onTop(base)), [joint] = pinsOf(assembly);
      expect([joint.reference.lengthMm, joint.pin.positionMm[2], joint.holes.map(hole => hole.diameterMm)]).toEqual([20, 28, [6, 6]]);
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
      const bare = { ...assembly, instances: assembly.instances.map(item => item.id === joint.id ? { ...item, metadata: {} } : item) };
      expect(pinRow(loaded(bare, 100))).toMatchObject({ state: 'pass' });
    });

    it.each([
      ['sketched', () => piloted('Base', 20)],
      ['drilled', () => drilled(kernel, outline('Base', 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 20), [[10, 10, 4, null]])],
    ])('passes a dowel where a %s pilot hole is drilled out to its size', (_, made) => {
      const base = pinHole(made(), [0, 0, 1], [10, 10, 20], DOWEL);
      expect(bores(base)).toEqual([[6, 0, 20]]);
      const assembly = fastened(onTop(base)), [joint] = pinsOf(assembly);
      expect([joint.reference.lengthMm, joint.holes.map(hole => hole.diameterMm)]).toEqual([28, [6, 6]]);
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    });

    it('passes a clevis pin where a sketched pilot hole is drilled out to its size, and leaves the pilot alone when it changes', () => {
      const lever = pinHole(piloted('Lever', 20), [0, 0, 1], [10, 10, 20], PIN), plate = pinHole(outline('Plate', 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], 8), [0, 0, 1], [10, 10, 8], PIN);
      const assembly = fastened({ ...newAssembly('Lever'), parts: [lever, plate], instances: [place(lever, 'lever', true), { ...place(plate, 'plate'), positionMm: [0, 0, 20] }] });
      const [joint] = pinsOf(assembly);
      expect(joint.holes.map(hole => hole.diameterMm)).toEqual([6, 6]);
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
      const grown = acceptAll(proposePinSize(assembly, [joint.id], 8, sharedView, rebuilt));
      expect(pinRow(loaded(grown, 100))).toMatchObject({ state: 'pass' });
      expect(sketchOf(grown.parts.find(part => part.name === 'Lever')!)!.entities.flatMap(entity => entity.kind === 'circle' ? [entity.radius] : [])).toEqual([2]);
    });
  });

  describe('a hole whose wall is cut back', () => {
    const rectangle = (width: number, height: number): [number, number][] => [[0, 0], [width, 0], [width, height], [0, height]];
    /** A 40 × 20 × 20 block with a hole, Ø4 unless said, drawn at [10, 10] in its sketch. */
    const piloted = (name: string, diameterMm = 4): PartDocument => {
      const part = { ...newFastenerPart(firstPin), name, features: [], body: null } as PartDocument;
      const outer = closeLoop(rectangle(40, 20).reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id))));
      const sketched = finishSketch(part, addPoint(addPoint(newDraft(outer.sketch), [10, 10], 'circle'), [10 + diameterMm / 2, 10], 'circle').sketch);
      return extrudeSketch(sketched, sketchOf(sketched)!.id, 20);
    };
    /** The last hole of a part with its rims broken by `distanceMm`: those on the face at each height given. */
    const chamfered = (part: PartDocument, heights: number[], distanceMm = 1): PartDocument => {
      const hole = part.features.filter(item => item.kind === 'hole').at(-1)!;
      const rims = evaluate(part).solid!.edges.filter(edge => edge.ref?.faces.some(face => madeBy(face, 'wall', hole.id)) && heights.some(z => Math.abs(edge.midpoint[2] - z) < 1e-6));
      expect(rims).toHaveLength(heights.length);
      const made = add(part, 'chamfer', { edges: rims.map(edge => edge.ref!), distanceMm });
      expect(evaluate(made).failure).toBeNull();
      return made;
    };
    /** A slot from 4 to 16 mm up the block, cut in from its front and stopping short of one end. */
    const slotted = (part: PartDocument): PartDocument => {
      const side = evaluate(part).solid!.faces.find(item => item.normal?.[1] === -1)!, frame = normalFrame(side.normal!, side.center);
      const corners: Vec3[] = [[5, 0, 4], [41, 0, 4], [41, 0, 16], [5, 0, 16]];
      const sketched = finishSketch(part, closeLoop(corners.reduce((value, point) => addPoint(value, frameUv(frame, point), 'line'), newDraft(newSketch(side.ref)))).sketch);
      const made = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
      expect(evaluate(made).failure).toBeNull();
      return made;
    };
    const read = (part: PartDocument) => holesOf(part, rebuilt).map(hole => ({
      diameterMm: hole.diameterMm, from: Math.round(hole.from[2] * 1e3) / 1e3, to: Math.round((hole.from[2] + hole.lengthMm) * 1e3) / 1e3,
      wall: hole.built!.map(({ fromMm, toMm }) => [fromMm, toMm].map(value => Math.round((hole.from[2] + value) * 1e3) / 1e3)),
    })).sort((a, b) => a.diameterMm - b.diameterMm || a.from - b.from);
    const alone = (part: PartDocument) => fastened({ ...newAssembly('One'), parts: [part], instances: [place(part, 'base', true)] });

    it.each([
      ['on one rim', [20], [[0, 19]]],
      ['on both rims', [0, 20], [[1, 19]]],
    ])('reads a dowel hole drilled over a sketched pilot and chamfered %s as one hole from face to face', (_, heights, wall) => {
      const base = chamfered(pinHole(piloted('Base'), [0, 0, 1], [10, 10, 20], DOWEL), heights);
      expect(read(base)).toEqual([{ diameterMm: 6, from: 0, to: 20, wall }]);
      const assembly = alone(base), [joint] = pinsOf(assembly);
      expect([joint.reference.lengthMm, joint.holes.map(hole => hole.diameterMm)]).toEqual([20, [6]]);
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    });

    it('runs a hole out to the face past a fillet at its mouth, and not past one at the bottom of a blind hole', () => {
      const bored = pinHole(outline('Base', 'XY', rectangle(40, 20), 20), [0, 0, 1], [10, 10, 20], DOWEL, 16), hole = bored.features.at(-1)!;
      const filleted = (z: number) => {
        const rim = evaluate(bored).solid!.edges.find(edge => edge.ref?.faces.some(face => madeBy(face, 'wall', hole.id)) && Math.abs(edge.midpoint[2] - z) < 1e-6)!;
        return add(bored, 'fillet', { edges: [rim.ref!], radiusMm: 1 });
      };
      expect(read(filleted(20))).toEqual([{ diameterMm: 6, from: 4, to: 20, wall: [[4, 19]] }]);
      expect(read(filleted(4))).toEqual([{ diameterMm: 6, from: 5, to: 20, wall: [[5, 20]] }]);
    });

    it.each([
      ['sketched', 'top', 20, [0, 19]], ['sketched', 'bottom', 0, [1, 20]],
      ['drilled', 'top', 20, [0, 19]], ['drilled', 'bottom', 0, [1, 20]],
    ] as const)('runs a %s hole out to the face past a chamfer on its %s rim whose outer edge is filleted', (made, _, z, wall) => {
      const bored = made === 'sketched' ? piloted('Base', 6) : pinHole(outline('Base', 'XY', rectangle(40, 20), 20), [0, 0, 1], [10, 10, 20], DOWEL);
      const rimAt = (part: PartDocument, radiusMm: number) => {
        const rims = evaluate(part).solid!.edges.filter(edge => edge.ref && [0, 1, 2].every(i => Math.abs(edge.midpoint[i] - [10, 10, z][i]) <= [radiusMm, radiusMm, 0][i] + 1e-6));
        expect(rims).toHaveLength(1);
        return [rims[0].ref!];
      };
      const broken = add(bored, 'chamfer', { edges: rimAt(bored, 3), distanceMm: 1 });
      const base = add(broken, 'fillet', { edges: rimAt(broken, 4), radiusMm: 1 });
      expect(evaluate(base).failure).toBeNull();
      expect(read(base)).toEqual([{ diameterMm: 6, from: 0, to: 20, wall: [wall] }]);
      if (made === 'drilled') expect(pinsOf(alone(base))[0].reference.lengthMm).toBe(20);
    });

    it('reads a blind hole chamfered over a through pilot as each of them where it is', () => {
      const base = chamfered(pinHole(piloted('Base'), [0, 0, 1], [10, 10, 20], DOWEL, 16), [20]);
      expect(read(base)).toEqual([{ diameterMm: 4, from: 0, to: 4, wall: [[0, 4]] }, { diameterMm: 6, from: 4, to: 20, wall: [[4, 19]] }]);
      expect(pinRow(loaded(alone(base), 100))).toMatchObject({ state: 'pass' });
    });

    const sketchedAtPinSize = (): PartDocument => {
      const part = piloted('Fork'), sketch = sketchOf(part)!;
      return slotted({ ...part, features: part.features.map(feature => feature.id !== sketch.id ? feature : { ...sketch, entities: sketch.entities.map(entity => entity.kind === 'circle' ? { ...entity, radius: 3 } : entity) }) });
    };

    it.each([
      // A hole feature is read as one hole for each wall it crosses, a sketched circle as one hole with both.
      ['drilled over a sketched pilot', () => pinHole(slotted(piloted('Fork')), [0, 0, 1], [10, 10, 20], PIN), [{ diameterMm: 6, from: 0, to: 4, wall: [[0, 4]] }, { diameterMm: 6, from: 16, to: 20, wall: [[16, 20]] }]],
      ['sketched at the size of the pin', sketchedAtPinSize, [{ diameterMm: 6, from: 0, to: 20, wall: [[0, 4], [16, 20]] }]],
    ])('reads the two ears of a slotted fork, its hole %s, and the slot between them as open', (_, made, holes) => {
      const fork = made();
      expect(read(fork)).toEqual(holes);
      // A tongue in the slot puts the pin across two planes.
      const tongue = pinHole(outline('Tongue', 'XY', rectangle(20, 20), 12), [0, 0, 1], [10, 10, 12], PIN);
      const assembly = fastened({ ...newAssembly('Hinge'), parts: [fork, tongue], instances: [place(fork, 'fork', true), { ...place(tongue, 'tongue'), positionMm: [0, 0, 4] }] });
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass', why: expect.stringContaining('across 2 shear planes') });
    });

    it('says a pin standing only in the slot does not reach the fork, whose hole is drawn right across it', () => {
      // A 12 mm dowel, placed in a plate and then moved to stand in the fork's 12 mm slot, remembering the fork.
      const plate = pinHole(outline('Plate', 'XY', rectangle(20, 20), 12), [0, 0, 1], [10, 10, 12], { ...DOWEL, type: 'dowel', grade: 'St' });
      const held = fastened({ ...newAssembly('Gap'), parts: [plate], instances: [place(plate, 'plate', true)] }), [joint] = pinsOf(held);
      expect(joint.reference.lengthMm).toBe(12);
      const fork = sketchedAtPinSize(), [circle] = holesOf(fork, rebuilt);
      const pin = { ...joint.pin, positionMm: [10, 10, 16] as Vec3, metadata: { joint: { hardware: [], holes: [{ instanceId: 'fork', ref: circle.ref }] } } };
      const assembly: AssemblyDocument = { ...held, parts: [...held.parts, fork], instances: [...held.instances.filter(item => item.id !== 'plate' && item.id !== joint.id), place(fork, 'fork', true), pin] };
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'fail', why: expect.stringContaining('does not reach into Fork') });
    });

    it('takes a clevis pin through chamfered ears from face to face, and counts the chamfers in what it must pass', () => {
      const hinge = clevis(), [fork, tongue] = hinge.parts;
      const hole = fork.features.filter(item => item.kind === 'hole').at(-1)!;
      const rims = evaluate(fork).solid!.edges.filter(edge => edge.ref?.faces.some(face => madeBy(face, 'wall', hole.id)) && [0, 20].some(x => Math.abs(edge.midpoint[0] - x) < 1e-6));
      expect(rims).toHaveLength(2);
      const broken = add(fork, 'chamfer', { edges: rims.map(edge => edge.ref!), distanceMm: 1.5 });
      expect(evaluate(broken).failure).toBeNull();
      // Each ear keeps its own mouth: the other ear's chamfer is not on its hole, though both are one hole feature's.
      expect(holesOf(broken, rebuilt).map(item => [Number(item.lengthMm.toFixed(3)), ...item.built!.map(wall => Number((wall.toMm - wall.fromMm).toFixed(3)))])).toEqual([[4, 2.5], [4, 2.5]]);
      const assembly = fastened({ ...hinge, parts: [broken, tongue], instances: [place(broken, 'fork', true), hinge.instances[1]] }), [joint] = pinsOf(assembly);
      const plain = pinsOf(fastened(hinge))[0];
      // The head sits on the face, not down the chamfer, and the pin is as long as through ears left square.
      expect([joint.pin.positionMm[0], joint.reference.lengthMm]).toEqual([plain.pin.positionMm[0], plain.reference.lengthMm]);
      expect([Math.min(...joint.holes.map(item => item.low)), Math.max(...joint.holes.map(item => item.high))]).toEqual([expect.closeTo(-20, 3), expect.closeTo(0, 3)]);
      expect(pinRow(loaded(assembly, 100))).toMatchObject({ state: 'pass' });
    });
  });

  describe('a pin size the parts cannot take', () => {
    /** Three plates `width` wide, stacked, each holed for a Ø6 clevis pin, with 15 kN across it: Ø10 would carry it. */
    const stack = (width: number) => {
      const plates = ['Lower ear', 'Tongue', 'Upper ear'].map(name => pinHole(outline(name, 'XY', [[0, 0], [width, 0], [width, 30], [0, 30]], 5), [0, 0, 1], [width / 2, 15, 5], PIN));
      const assembly = fastened({ ...newAssembly('Ears'), parts: plates, instances: plates.map((part, i) => ({ ...place(part, `plate-${i}`, i === 0), positionMm: [0, 0, i * 5] as Vec3 })) });
      return loaded(assembly, 15000);
    };

    it('offers the size where every part builds with it', () => {
      const row = pinRow(stack(20));
      expect(row.remedies).toMatchObject([{ label: 'Review: change the pin to Ø10 mm' }]);
      expect(row.trials!.map(part => part.name)).toEqual(['Lower ear', 'Tongue', 'Upper ear']);
    });

    it('offers no size where the hole would cut a part in two, and says so', () => {
      const row = pinRow(stack(9));
      expect(row).toMatchObject({ state: 'fail' });
      expect(row.remedies).toBeUndefined();
      expect(row.fix).toBe('No larger clevis pin fits these holes. With a Ø10 mm hole, Lower ear does not build. This would split the part into separate pieces. A part is one solid. Use a stronger steel, more shear planes or a lower load, or give the part more material around the hole.');
    });

    it('offers nothing until the parts have been built to find out', () => {
      const assembly = stack(20);
      const row = runChecks({ ...input(assembly), builds: part => part.versionId.includes(':pin-') ? null : builds(part) }).checks.find(item => item.id.startsWith('pin:'))!;
      expect(row.remedies).toBeUndefined();
      expect(row.fix).toBe('Checking whether the parts can take a Ø10 mm hole. Also possible: a stronger steel, more shear planes or a lower load.');
      expect(row.trials).toHaveLength(3);
    });

    /** `stack`, with the holes `fromTip` mm from the end of plates 20 mm wide. */
    const nearTip = (fromTip: number, holed = (plate: PartDocument): PartDocument => pinHole(plate, [0, 0, 1], [10, 30 - fromTip, 5], PIN)) => {
      const plates = ['Lower ear', 'Tongue', 'Upper ear'].map(name => holed(outline(name, 'XY', [[0, 0], [20, 0], [20, 30], [0, 30]], 5)));
      return loaded(fastened({ ...newAssembly('Ears'), parts: plates, instances: plates.map((part, i) => ({ ...place(part, `plate-${i}`, i === 0), positionMm: [0, 0, i * 5] as Vec3 })) }), 15000);
    };
    const BROKEN = 'No larger clevis pin fits these holes. A Ø10 mm hole would break out of the side of Lower ear, so its wall would not go all the way round the pin. Use a stronger steel, more shear planes or a lower load, or give the part more material around the hole.';

    // A Ø10 hole reaches 5 mm from its middle.
    it.each([[4, false], [4.9, false], [5.1, true], [8, true]])('a hole %s mm from the tip of its part: a Ø10 pin offered is %s', (fromTip, offered) => {
      const row = pinRow(nearTip(fromTip));
      expect(row).toMatchObject({ state: 'fail', why: expect.stringContaining('will shear off') });
      expect((row.remedies ?? []).map(remedy => remedy.label)).toEqual(offered ? ['Review: change the pin to Ø10 mm'] : []);
      if (!offered) expect(row.fix).toBe(BROKEN);
    });

    it('offers no size where one ear of a fork would lose its whole end to the hole', () => {
      // The left ear ends 4.5 mm above the middle of the hole, the right one 10 mm above it.
      const hinge = clevis(), short = outline('Clevis', 'XZ', [[0, 0], [20, 0], [20, 24], [16, 24], [16, 4], [4, 4], [4, 18.5], [0, 18.5]], 20);
      const y = evaluate(short).solid!.faces.find(face => face.normal?.[0] === 1)!.center[1];
      const fork = pinHole(short, [1, 0, 0], [20, y, 14], PIN);
      const tongue = pinHole(outline('Tongue', 'XZ', [[4, 6], [16, 6], [16, 24], [4, 24]], 20), [1, 0, 0], [16, y, 14], PIN);
      const row = pinRow(loaded(fastened({ ...hinge, parts: [fork, tongue], instances: [place(fork, 'fork', true), place(tongue, 'tongue')] }), 15000));
      expect(row.remedies).toBeUndefined();
      expect(row.fix).toContain('A Ø10 mm hole would break out of the side of Clevis');
    });

    /** What a change of the one Ø6 hole of a part to `diameterMm` is refused for. */
    const refusal = (part: PartDocument, diameterMm: number) => {
      const [hole] = holesOf(part, rebuilt), after = withHoleDiameter(part, hole.ref, diameterMm), { solid, failure } = evaluate(after);
      return holesRefused({ before: part, after, holes: [holeKey(hole.ref)] }, diameterMm, { solid, failure: failure?.message ?? null }, rebuilt);
    };
    const circles = (name: string, outer: number, inner?: number): PartDocument => {
      const part = { ...newFastenerPart(firstPin), name, features: [], body: null } as PartDocument;
      const sketch = [outer, ...inner ? [inner] : []].reduce((draft, radius) => addPoint(addPoint(draft, [0, 0], 'circle'), [radius, 0], 'circle'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id))).sketch;
      const sketched = finishSketch(part, sketch);
      return extrudeSketch(sketched, sketchOf(sketched)!.id, 40);
    };
    /** A round bar or tube standing on XY, with a Ø6 hole cut across it. */
    const crossed = (part: PartDocument): PartDocument => {
      const sketched = finishSketch(part, addPoint(addPoint(newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XZ')!.id)), [0, 20], 'circle'), [3, 20], 'circle').sketch);
      const made = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
      expect(evaluate(made).failure).toBeNull();
      return made;
    };
    const takesAcross = (part: PartDocument, diameterMm: number) => {
      const ref = { kind: 'cut' as const, featureId: part.features.at(-1)!.id }, after = withHoleDiameter(part, ref, diameterMm), { solid } = evaluate(after);
      return keepsWalls(after, [{ from: [0, 0, 20], axis: [0, 1, 0], lengthMm: 1, diameterMm: 6, ref, built: [] }], solid!);
    };

    it('takes a wider cross hole in a round bar or a tube, whose mouths are curved but closed', () => {
      expect(takesAcross(crossed(circles('Bar', 10)), 10)).toBe(true);
      expect(takesAcross(crossed(circles('Tube', 10, 9)), 10)).toBe(true);
    });

    it('takes a wider or a narrower hole where a smaller one crosses it halfway down, which leaves its wall closed above and below', () => {
      const plate = pinHole(outline('Plate', 'XY', [[0, 0], [40, 0], [40, 30], [0, 30]], 8), [0, 0, 1], [20, 15, 8], PIN);
      const side = evaluate(plate).solid!.faces.find(face => face.normal?.[1] === -1)!;
      const greased = add(plate, 'hole', { face: side.ref, at: toFaceUV([20, 0, 4], side.normal!), diameterMm: 5, depthMm: 15 });
      expect(evaluate(greased).failure).toBeNull();
      expect([5, 8, 10].map(size => refusal(greased, size))).toEqual([null, null, null]);
    });

    it.each([[true, false], [false, true]])('a second hole near a slot, drawn equal to the pin hole: %s, so a Ø10 pin is offered: %s', (equal, offered) => {
      const part = { ...newFastenerPart(firstPin), name: 'Base', features: [], body: null } as PartDocument, plane = part.datumPlanes.find(item => item.plane === 'XY')!.id;
      const loop = (corners: [number, number][]) => closeLoop(corners.reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(plane)))).sketch;
      const { sketch } = ([[10, 15], [13, 15], [30, 15], [33, 15]] as [number, number][]).reduce((value, uv) => addPoint(value, uv, 'circle'), newDraft(loop([[0, 0], [45, 0], [45, 30], [0, 30]])));
      const round = sketch.entities.filter(entity => entity.kind === 'circle').map(entity => entity.id);
      const drawn = finishSketch(part, equal ? { ...sketch, constraints: [...sketch.constraints, { id: 'same', kind: 'equal', refs: [round[0], round[1]] }] } : sketch);
      // The slot starts 4 mm from the middle of the second hole: clear of a Ø6 hole, and inside a Ø10 one.
      const slotted = finishSketch(extrudeSketch(drawn, sketchOf(drawn)!.id, 5), loop([[34, 5], [38, 5], [38, 25], [34, 25]]));
      const base = add(slotted, 'cut', { sketchId: slotted.features.at(-1)!.id, depthMm: null });
      expect(evaluate(base).failure).toBeNull();
      const cover = pinHole(outline('Cover', 'XY', [[0, 0], [20, 0], [20, 30], [0, 30]], 5), [0, 0, 1], [10, 15, 5], PIN);
      const assembly = fastened({ ...newAssembly('Covered'), parts: [base, cover], instances: [place(base, 'base', true), { ...place(cover, 'cover'), positionMm: [0, 0, 5] }] });
      expect(pinsOf(assembly).map(joint => joint.holes.map(hole => hole.partName).sort())).toEqual([['Base', 'Cover']]);
      const row = pinRow(loaded(assembly, 8000));
      expect((row.remedies ?? []).map(remedy => remedy.label)).toEqual(offered ? ['Review: change the pin to Ø10 mm'] : []);
      if (!offered) expect(row.fix).toContain('A Ø10 mm hole would break out of the side of Base');
    });

    it('refuses a sketched hole that would reach past the outline it is drawn in', () => {
      const part = { ...newFastenerPart(firstPin), name: 'Drawn', features: [], body: null } as PartDocument;
      const corners: [number, number][] = [[0, 0], [20, 0], [20, 30], [0, 30]];
      const outer = closeLoop(corners.reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id))));
      const sketched = finishSketch(part, addPoint(addPoint(newDraft(outer.sketch), [10, 25.5], 'circle'), [13, 25.5], 'circle').sketch);
      const drawn = extrudeSketch(sketched, sketchOf(sketched)!.id, 5);
      expect(refusal(drawn, 8)).toBeNull();
      expect(refusal(drawn, 10)).toMatch(/^(With a Ø10 mm hole, Drawn does not build|A Ø10 mm hole would break out of the side of Drawn)/);
    });

    it('refuses a hole that would run into the one beside it', () => {
      const plate = pinHole(outline('Plate', 'XY', [[0, 0], [40, 0], [40, 30], [0, 30]], 5), [0, 0, 1], [10, 15, 5], PIN);
      const pair = pinHole(plate, [0, 0, 1], [17.5, 15, 5], PIN);
      expect(refusal(pair, 8)).toBeNull();
      expect(refusal(pair, 10)).toContain('would break out of the side of Plate');
    });

    it('says the kernel is not running, rather than that a part does not build, and offers nothing', () => {
      const assembly = stack(20), down = { unavailable: 'The geometry kernel stopped unexpectedly.' };
      const row = (builds: CheckInput['builds']) => runChecks({ ...input(assembly), builds }).checks.find(item => item.id.startsWith('pin:'))!;
      const trial = row(part => part.versionId.includes(':pin-') ? down : builds(part));
      expect(trial.remedies).toBeUndefined();
      expect(trial.state).toBe('fail');
      expect(trial.fix).toBe('Whether the parts can take a Ø10 mm hole could not be checked because the geometry kernel is not running. The geometry kernel stopped unexpectedly. Ask for the size under Standard parts, Check to try again. Also possible: a stronger steel, more shear planes or a lower load.');
      const all = row(() => down);
      expect(all).toMatchObject({ state: 'not-checked', why: 'The hole in Lower ear cannot be read because the geometry kernel is not running. The geometry kernel stopped unexpectedly.' });
      expect(all.fix).not.toMatch(/Undo|feature/);
    });

    it('names the part that does not build, rather than a hole to put back or a pin that holds', () => {
      const assembly = stack(9), [joint] = pinsOf(assembly);
      const broken = acceptAll(proposePinSize(assembly, [joint.id], 10, sharedView, rebuilt));
      const row = pinRow(broken);
      expect(row).toMatchObject({ state: 'not-checked', fix: 'Open Lower ear and change or remove the feature that fails, or Undo the change that broke it.' });
      expect(row.why).toBe('Lower ear does not build, so the pin cannot be judged against its hole. This would split the part into separate pieces. A part is one solid.');
      expect(row.remedies).toBeUndefined();
    });
  });

  it('refits a dowel to the stack it sits in once another of its parts has moved away', () => {
    const assembly = fastened(doweled(DOWEL, undefined, [30, 30])), [joint] = pinsOf(assembly);
    expect(joint.reference.lengthMm).toBe(60);
    const parted = { ...assembly, instances: assembly.instances.map(instance => instance.id === 'top' ? { ...instance, positionMm: [0, 0, 130] as Vec3 } : instance) };
    const [changed] = pinsOf(acceptAll(proposePinSize(parted, [joint.id], 5, sharedView, rebuilt)));
    expect([changed.pin.positionMm[2], changed.reference.lengthMm]).toEqual([30, 30]);
  });

  it.each([[5, 24], [8, 24]])('keeps a dowel in both parts when it crosses a gap between them and becomes Ø%i', (diameterMm, lengthMm) => {
    const assembly = fastened(doweled(DOWEL, undefined, [12, 12])), [joint] = pinsOf(assembly);
    expect(joint.reference.lengthMm).toBe(24);
    const raised = { ...assembly, instances: assembly.instances.map(instance => instance.id === 'top' ? { ...instance, positionMm: [0, 0, 14] as Vec3 } : instance) };
    expect(pinRow(loaded(raised, 100))).toMatchObject({ state: 'pass' });
    const resized = acceptAll(proposePinSize(raised, [joint.id], diameterMm, sharedView, rebuilt)), [changed] = pinsOf(resized);
    expect(changed.reference).toMatchObject({ diameterMm, lengthMm });
    // Centered on the gap, from 12 to 14 mm up.
    expect(changed.pin.positionMm[2]).toBeCloseTo(13 + lengthMm / 2, 6);
    expect(pinRow(loaded(resized, 100))).toMatchObject({ state: 'pass' });
  });

  it('puts one dowel through both ears of a fork, whatever is between them, and one through each of two forks', () => {
    const axle = clevis(DOWEL, { ...DOWEL, fit: 'slip' }, [6, 14]), fork = axle.instances[0];
    const open = { ...axle, instances: [fork] };
    const seats = (assembly: AssemblyDocument) => pinsOf(assembly).map(joint => [joint.reference.lengthMm, joint.holes.map(hole => hole.instanceId)]);
    expect(seats(fastened(open))).toEqual([[20, ['fork', 'fork']]]);
    expect(seats(fastened({ ...open, instances: [fork, { ...fork, id: 'other', positionMm: [100, 0, 0] as Vec3 }] }))).toEqual([[20, ['fork', 'fork']], [20, ['other', 'other']]]);

    const held = fastened(axle), [joint] = pinsOf(held);
    expect(seats(held)).toEqual([[20, ['fork', 'tongue', 'fork']]]);
    expect(pinRow(loaded(held, 100))).toMatchObject({ state: 'pass', why: expect.stringContaining('across 2 shear planes') });
    const resized = acceptAll(proposePinSize(held, [joint.id], 8, sharedView, rebuilt));
    expect(seats(resized)).toEqual(seats(held));
    expect(pinRow(loaded(resized, 100))).toMatchObject({ state: 'pass' });
  });

  it('gives a blind hole and its mirrored copy at the other end of a bar a dowel each', () => {
    const square: [number, number][] = [[0, 0], [20, 0], [20, 20], [0, 20]];
    const bored = pinHole(outline('Bar', 'XY', square, 100), [0, 0, 1], [10, 10, 100], DOWEL, 12);
    const halved: PartDocument = { ...bored, features: [...bored.features, { id: 'middle', kind: 'plane', name: 'Middle', metadata: {}, definition: { kind: 'offset', from: { kind: 'plane', planeId: bored.datumPlanes.find(item => item.plane === 'XY')!.id }, offsetMm: 50 } }] };
    const bar = add(halved, 'pattern', { sources: [bored.features.at(-1)!.id], layout: { kind: 'mirror', about: { kind: 'plane', planeId: 'middle' } } });
    expect(evaluate(bar).failure).toBeNull();
    const plate = pinHole(outline('Plate', 'XY', square, 10), [0, 0, 1], [10, 10, 10], { ...DOWEL, fit: 'slip' });
    const at = (id: string, z: number) => ({ ...place(plate, id), positionMm: [0, 0, z] as Vec3 });
    const assembly = fastened({ ...newAssembly('Spacer'), parts: [bar, plate], instances: [place(bar, 'bar', true), at('under', -10), at('over', 100)] });
    // 10 mm of plate and 12 mm of bar at each end: 22 mm fills both.
    const seats = (document: AssemblyDocument) => pinsOf(document).map(joint => [joint.pin.positionMm[2], joint.reference.lengthMm, joint.holes.map(hole => hole.instanceId).sort()]).sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(seats(assembly)).toEqual([[12, 22, ['bar', 'under']], [110, 22, ['bar', 'over']]]);
    for (const { id } of pinsOf(assembly)) expect(rows(setDemand(assembly, id, { shearN: 100, safetyFactor: 2 }), `pin:${id}`)[0]).toMatchObject({ state: 'pass' });
    expect(seats(acceptAll(proposePinSize(assembly, [pinsOf(assembly)[0].id], 8, sharedView, rebuilt)))).toEqual(seats(assembly));
  });

  it('places no dowel, and changes none to a size, that would not reach the ears of a wide fork', () => {
    const wide = (diameterMm: number, lengthMm: number | null = null) => {
      const standard = { ...DOWEL, diameterMm, lengthMm };
      const fork = outline('Fork', 'XZ', [[0, 0], [40, 0], [40, 20], [36, 20], [36, 4], [4, 4], [4, 20], [0, 20]], 10);
      const y = evaluate(fork).solid!.faces.filter(face => face.normal?.[0] === 1).sort((a, b) => b.center[0] - a.center[0])[0].center[1];
      const drilled = pinHole(fork, [1, 0, 0], [40, y, 14], standard);
      return { ...newAssembly('Wide'), parts: [drilled], instances: [place(drilled, 'fork', true)] };
    };
    // ISO 8734 lists Ø3 up to 30 mm, less than the 32 mm between the ears.
    expect(() => proposeStandardParts(wide(3), rebuilt)).toThrow('No Ø3 hardened dowel pin is long enough to reach every part along 40 mm of holes.');
    const assembly = fastened(wide(6, 20)), [joint] = pinsOf(assembly);
    expect(joint.reference.lengthMm).toBe(40);
    expect(() => proposePinSize(assembly, [joint.id], 3, sharedView, rebuilt)).toThrow('No Ø3 mm hardened dowel pin is the right length');
    expect(pinsOf(acceptAll(proposePinSize(assembly, [joint.id], 5, sharedView, rebuilt)))[0].reference.lengthMm).toBe(40);
  });

  it.each([
    ['a thin plate on top', [20, 20, 4], 6, 5, 40],
    ['a thin plate underneath', [4, 20, 20], 6, 5, 40],
    ['a thin plate underneath and a long one in the middle', [2, 38, 20], 4, 5, 40],
    ['a thin plate on top and a long one in the middle', [20, 38, 2], 4, 5, 40],
  ])('seats a dowel in all three plates of a stack with %s, placed and resized', (_, thick, diameterMm, resizedMm, lengthMm) => {
    const parts = thick.map((depth, i) => pinHole(outline(`Plate ${i}`, 'XY', [[0, 0], [40, 0], [40, 20], [0, 20]], depth), [0, 0, 1], [10, 10, depth], { ...DOWEL, diameterMm }));
    const floors = thick.map((_, i) => thick.slice(0, i).reduce((sum, depth) => sum + depth, 0));
    const assembly = fastened({ ...newAssembly('Stack'), parts, instances: parts.map((part, i) => ({ ...place(part, `plate-${i}`, i === 0), positionMm: [0, 0, floors[i]] as Vec3 })) });
    const reachesAll = (document: AssemblyDocument) => {
      const [{ pin, reference }] = pinsOf(document), top = pin.positionMm[2], bottom = top - reference.lengthMm;
      expect(bottom).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThanOrEqual(floors[2] + thick[2]);
      thick.forEach((depth, i) => expect(Math.min(top, floors[i] + depth) - Math.max(bottom, floors[i])).toBeGreaterThan(0.5));
      expect(pinRow(loaded(document, 100))).toMatchObject({ state: 'pass' });
    };
    expect(pinsOf(assembly)[0].reference).toMatchObject({ diameterMm, lengthMm });
    reachesAll(assembly);
    const resized = acceptAll(proposePinSize(assembly, [pinsOf(assembly)[0].id], resizedMm, sharedView, rebuilt));
    expect(pinsOf(resized)[0].reference).toMatchObject({ diameterMm: resizedMm, lengthMm });
    reachesAll(resized);
  });

  it.each([['near the far ear', false], ['near the first ear', true]])('seats a dowel in a fork, a lever and a thin washer plate %s, placed and resized', (_, flipped) => {
    const turn = ([from, to]: [number, number]): [number, number] => flipped ? [44 - to, 44 - from] : [from, to];
    const fork = outline('Fork', 'XZ', [[0, 0], [44, 0], [44, 20], [42, 20], [42, 4], [2, 4], [2, 20], [0, 20]], 10);
    const y = evaluate(fork).solid!.faces.filter(face => face.normal?.[0] === 1).sort((a, b) => b.center[0] - a.center[0])[0].center[1];
    const between = (name: string, [from, to]: [number, number]) => pinHole(outline(name, 'XZ', [[from, 6], [to, 6], [to, 20], [from, 20]], 10), [1, 0, 0], [to, y, 14], DOWEL);
    const parts = [pinHole(fork, [1, 0, 0], [44, y, 14], DOWEL), between('Lever', turn([2, 40])), between('Washer', turn([40, 42]))];
    const assembly = fastened({ ...newAssembly('Lever'), parts, instances: parts.map((part, i) => place(part, part.name, i === 0)) });
    const resized = acceptAll(proposePinSize(assembly, [pinsOf(assembly)[0].id], 5, sharedView, rebuilt));
    for (const [document, diameterMm] of [[assembly, 6], [resized, 5]] as const) {
      const [joint] = pinsOf(document);
      expect(joint.reference).toMatchObject({ diameterMm, lengthMm: 40 });
      // At the washer's end of the fork, 40 mm fills the washer and that ear, 2 mm each, and 36 mm of the lever.
      for (const name of ['Fork', 'Lever', 'Washer']) {
        expect(Math.max(...joint.holes.filter(hole => hole.partName === name).map(hole => Math.min(0, hole.high) - Math.max(-40, hole.low)))).toBeCloseTo(name === 'Lever' ? 36 : 2, 6);
      }
      expect(pinRow(loaded(document, 100))).toMatchObject({ state: 'pass' });
    }
  });

  it('finds a seat for a dowel wherever a scan of every position does, whichever way round the parts are', () => {
    type Wall = [part: string, low: number, high: number];
    const layouts: Wall[][] = [
      [['a', 0, 8], ['b', 8, 60]],
      [['a', 0, 12], ['b', 14, 26]],
      [['a', 0, 20], ['b', 20, 40], ['c', 40, 44]],
      [['a', 0, 2], ['b', 2, 40], ['c', 40, 60]],
      [['a', 0, 2], ['b', 2, 40], ['c', 40, 42], ['a', 42, 44]],
      [['a', 0, 4], ['b', 10, 14], ['a', 36, 40]],
      [['a', 0, 3], ['b', 3, 6], ['c', 20, 24], ['b', 30, 33], ['a', 33, 36]],
      [['a', 0, 20], ['b', 20, 24], ['b', 52, 56], ['c', 56, 60]],
      [['a', 0, 4], ['b', 4, 9], ['a', 9, 13], ['c', 25, 27], ['b', 27, 40], ['d', 40, 41]],
    ];
    const held = (walls: Wall[], lengthMm: number, end: number) => Math.min(...[...new Set(walls.map(([part]) => part))].map(part =>
      Math.max(...walls.filter(wall => wall[0] === part).map(([, low, high]) => Math.max(0, Math.min(high, end) - Math.max(low, end - lengthMm))))));
    const answers = new Set<boolean>();
    for (const layout of layouts) {
      const top = Math.max(...layout.map(wall => wall[2]));
      for (let lengthMm = 1; lengthMm <= top + 1; lengthMm++) {
        const ways = [layout, layout.map(([part, low, high]): Wall => [part, top - high, top - low]).reverse()];
        for (const walls of ways) {
          let most = 0;
          // Walls and lengths are whole millimeters, so quarter steps land on the best seat.
          for (let end = lengthMm; end <= top; end += 0.25) most = Math.max(most, held(walls, lengthMm, end));
          const end = dowelEnd(walls.map(([instanceId, low, high]) => ({ instanceId, low, high })), lengthMm);
          const about = `${JSON.stringify(walls)} × ${lengthMm}`;
          expect(end !== undefined, about).toBe(most > 0);
          answers.add(most > 0);
          if (end === undefined) continue;
          expect(end - lengthMm, about).toBeGreaterThanOrEqual(-1e-9);
          expect(end, about).toBeLessThanOrEqual(top + 1e-9);
          expect(held(walls, lengthMm, end), about).toBeCloseTo(most, 6);
        }
      }
    }
    expect(answers).toEqual(new Set([true, false]));
  });

  it('keeps one dowel through parts with only running clearance between them', () => {
    const pair = doweled(), eased = { ...pair, instances: pair.instances.map(instance => instance.id === 'top' ? { ...instance, positionMm: [0, 0, 8.5] as Vec3 } : instance) };
    expect(pinsOf(fastened(eased)).map(joint => joint.holes.length)).toEqual([2]);
  });

  it('puts one clevis pin through an open fork', () => {
    const open = clevis(), alone = { ...open, instances: open.instances.filter(instance => instance.id === 'fork') };
    expect(pinsOf(fastened(alone)).map(joint => [joint.reference.lengthMm, joint.holes.length])).toEqual([[24, 2]]);
  });

  it('names the tolerance class of a hole in capitals', () => {
    const matched = doweled(), [base, top] = matched.parts;
    const plain = { ...top, features: top.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 7, standard: undefined } : feature) };
    const mated = addSnapMate({ ...matched, parts: [base, plain] }, { baseId: 'base', movingId: 'top', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(10, 10, 8) }).assembly;
    expect(holeFitNotes(mated, sharedView, rebuilt).flatMap(note => note.offers.map(offer => offer.label)).join(' ')).toContain('sliding fit, E7');
  });

  it('sits a dowel inside the holes across the face where the plates meet', () => {
    const assembly = fastened(doweled());
    const [joint] = pinsOf(assembly);
    expect(joint.reference.lengthMm).toBe(16);
    expect(joint.pin.positionMm[2]).toBeCloseTo(16, 6);
    expect(pinRow(loaded(assembly, 100)).why).toContain('across 1 shear plane');
    expect(pinRow(loaded(assembly, 100)).source).toMatch(/ASME B18.8.2/);
    expect(() => proposeStandardParts(assembly, rebuilt)).toThrow('Every hole already has its library screw or pin.');
  });

  it('says when a pin and its holes disagree, and changes the pin and the holes in one review', () => {
    const assembly = fastened(clevis());
    const [joint] = pinsOf(assembly);
    const eight = acceptAll(proposePinSize(assembly, [joint.id], 8, sharedView, rebuilt));
    const [changed] = pinsOf(eight);
    expect(changed.reference).toMatchObject({ type: 'clevis', diameterMm: 8, lengthMm: 26 });
    expect(changed.holes.map(hole => [hole.diameterMm, hole.standard?.diameterMm])).toEqual(changed.holes.map(() => [8, 8]));
    expect(pinRow(loaded(eight, 100))).toMatchObject({ state: 'pass' });

    // One part's hole made for Ø8 while the pin stays Ø6.
    const wider = acceptAll(proposePinSize(assembly, [joint.id], 8, sharedView, rebuilt));
    const mixed: AssemblyDocument = { ...assembly, parts: [...assembly.parts, ...wider.parts.filter(part => part.name === 'Tongue')], instances: assembly.instances.map(instance => instance.id === 'tongue' ? wider.instances.find(item => item.id === 'tongue')! : instance) };
    expect(pinRow(mixed)).toMatchObject({ state: 'fail' });
    expect(pinRow(mixed).why).toContain('Tongue has a Ø8 mm hole, loose on a Ø6 mm pin.');
    expect(pinRow(mixed).remedies).toContainEqual({ label: 'Review: change the pin to Ø8 mm', action: { kind: 'pin-size', jointIds: [joint.id], diameterMm: 8 } });
  });

  it('leaves a placed pin to its own row, not the note on joined sizes', () => {
    const assembly = fastened(doweled());
    expect(holeFitNotes(assembly, sharedView, rebuilt)).toEqual([]);
    expect(rows(assembly, 'joint:')).toEqual([]);

    // A clevis pin may pass a plain hole up to 0.5 mm over it, which the note on joined sizes would question.
    const matched = doweled(PIN, PIN), [base, top] = matched.parts;
    const plain = { ...top, features: top.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 6.3, standard: undefined } : feature) };
    const mated = addSnapMate({ ...matched, parts: [base, plain] }, { baseId: 'base', movingId: 'top', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(10, 10, 8) }).assembly;
    expect(holeFitNotes(mated, sharedView, rebuilt)).toHaveLength(1);
    const pinned = fastened(mated);
    expect(pinRow(loaded(pinned, 100))).toMatchObject({ state: 'pass' });
    expect(holeFitNotes(pinned, sharedView, rebuilt)).toEqual([]);
  });

  it('keeps the note on joined holes a pin elsewhere in the same parts does not go through', () => {
    const matched = doweled(PIN, PIN);
    const parts = matched.parts.map((part, i) => {
      const bored = pinHole(part, [0, 0, 1], [30, 10, 8], { ...PIN, diameterMm: 12 }), last = bored.features.at(-1)!;
      return { ...bored, features: bored.features.map(feature => feature.kind === 'hole' && feature.id === last.id ? { ...feature, diameterMm: [12, 15][i], standard: undefined } : feature) };
    });
    const placed = { ...matched, parts, instances: matched.instances.map((instance, i) => ({ ...instance, reference: referenceTo(parts[i]) })) };
    const mated = addSnapMate(placed, { baseId: 'base', movingId: 'top', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(30, 10, 8) }).assembly;
    const before = holeFitNotes(mated, sharedView, rebuilt);
    expect(before).toHaveLength(1);
    const pinned = fastened(mated);
    expect(pinsOf(pinned)[0].holes.map(hole => hole.instanceId).sort()).toEqual(['base', 'top']);
    expect(pinRow(loaded(pinned, 100))).toMatchObject({ state: 'pass' });
    expect(holeFitNotes(pinned, sharedView, rebuilt)).toEqual(before);
  });

  it('uses the fewest planes stated on any hole, whichever hole states the load', () => {
    const tongue = { ...PIN, check: { shearN: 0, planes: 1 } };
    // 240 MPa over Ø6 carries 6.79 kN for each plane: 5 kN at a factor of 2 needs both.
    expect(pinRow(fastened(clevis({ ...PIN, check: { shearN: 5000, planes: null } }, { ...PIN })))).toMatchObject({ state: 'pass' });
    for (const planes of [null, 2]) {
      const assembly = fastened(clevis({ ...PIN, check: { shearN: 5000, planes } }, tongue));
      expect(pinRow(assembly)).toMatchObject({ state: 'fail' });
      expect(pinRow(assembly).why).toContain('across 1 shear plane against');
      expect(pinRow(setShearPlane(assembly, pinsOf(assembly)[0].id, { count: 2, through: 'shank' }))).toMatchObject({ state: 'pass' });
    }
  });

  it('cites the designer, not the table, for a strength the designer stated', () => {
    const alone = (strengthMpa?: number) => {
      const part = doweled({ ...DOWEL, check: { shearN: 100, planes: null, ...strengthMpa !== undefined && { strengthMpa } } }).parts[0];
      return rows(part, 'hole-shear:', [{ part, instanceId: null }])[0].source;
    };
    expect(alone()).toMatch(/ASME B18.8.2/);
    expect(alone(500)).toBe('Shear strength as you stated it');

    const assembly = loaded(fastened(doweled()), 100);
    const reported = (document: AssemblyDocument) => {
      const report = buildReport({ project: 'Stack', purpose: '', accepted: [], standards: [], documents: [document], date: '2026-12-18', rebuilt, facesOf: () => ({ faces: [], known: { building: true } }) });
      const table = report.blocks.find(block => block.kind === 'table' && block.caption.startsWith('Standard parts, their checks'))!;
      return table.kind === 'table' ? table.rows[0].at(-1) : undefined;
    };
    expect(reported(assembly)).toMatchObject({ href: expect.stringContaining('http') });
    expect(reported(setShearPlane(assembly, pinsOf(assembly)[0].id, { count: null, through: 'shank', strengthMpa: 500 }))).toBe('Shear strength as you stated it');
  });

  it.each([
    ['its part moves aside', { positionMm: [0, 0, 5] as Vec3 }],
    ['its part is tilted', { rotationRad: [0, 0.2, 0] as Vec3 }],
  ])('fails a pin that no longer lines up with its hole once %s', (_, moved) => {
    const assembly = loaded(fastened(clevis()), 100), [{ id }] = pinsOf(assembly);
    expect(pinRow(assembly)).toMatchObject({ state: 'pass' });
    const shifted = { ...assembly, instances: assembly.instances.map(instance => instance.id === 'tongue' ? { ...instance, ...moved } : instance) };
    const row = pinRow(shifted);
    expect(row).toMatchObject({ state: 'fail' });
    expect(row.why).toContain('is not in line with its hole in Tongue.');
    expect(row.why).toContain('across 1 shear plane against');
    expect(row.fix).toContain('back in line with the pin');
    expect(() => proposePinSize(shifted, [id], 8, sharedView, rebuilt)).toThrow('is not in line with its hole in Tongue');
  });

  it('fails a pin whose hole is moved in its part, and not one whose part turns about it', () => {
    const assembly = loaded(fastened(clevis()), 100), tongue = assembly.parts.find(part => part.name === 'Tongue')!;
    const edited = { ...tongue, versionId: 'tongue-2', features: tongue.features.map(feature => feature.kind === 'hole' ? { ...feature, at: [feature.at[0] + 2, feature.at[1]] as [number, number] } : feature) };
    const moved = { ...assembly, parts: [...assembly.parts, edited], instances: assembly.instances.map(instance => instance.id === 'tongue' ? { ...instance, reference: referenceTo(edited) } : instance) };
    expect(evaluate(edited).failure).toBeNull();
    expect(pinRow(moved)).toMatchObject({ state: 'fail' });
    expect(pinRow(moved).why).toContain('is not in line with its hole in Tongue.');

    const [joint] = pinsOf(assembly), center = new Vector3(...joint.pin.positionMm), turn = new Euler(0.4, 0, 0);
    const turned = { ...assembly, instances: assembly.instances.map(instance => instance.id === 'tongue'
      ? { ...instance, rotationRad: [0.4, 0, 0] as Vec3, positionMm: center.clone().sub(center.clone().applyEuler(turn)).toArray() as Vec3 } : instance) };
    expect(pinRow(turned)).toMatchObject({ state: 'pass' });
  });

  it('keeps a hole made for a larger pin in the joint, and fails it', () => {
    const assembly = fastened(clevis(PIN, { ...PIN, diameterMm: 8 }));
    // The same holes are found for a pin that does not remember them.
    const forgotten = { ...assembly, instances: assembly.instances.map(instance => ({ ...instance, metadata: {} })) };
    for (const document of [assembly, forgotten]) {
      const row = pinRow(loaded(document, 100));
      expect(row).toMatchObject({ state: 'fail' });
      expect(row.why).toContain('Tongue has a Ø8 mm hole, loose on a Ø6 mm pin.');
      expect(row.why).toContain('across 2 shear planes');
    }
    const payload: AssemblyDocument = { ...assembly, brief: { statement: 'A hinge', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: 2, unit: 'kg', provenance: 'user-stated' }] } };
    expect(analyzeFasteners(payload, rebuilt, sharedView, 'pin').sized.map(({ joint, carried }) => [joint.members, carried])).toEqual([[['fork', 'tongue'], ['tongue']]]);
  });

  it('uses the lowest strength stated on any hole, whichever hole states the load', () => {
    const check = { shearN: 8000, planes: null };
    const note = (document: AssemblyDocument) => pinRow(document).figures!.rows[0].note;
    const one = fastened(clevis({ ...PIN, check }, { ...PIN, check: { shearN: 100, planes: null, strengthMpa: 500 } }));
    expect(pinRow(one)).toMatchObject({ state: 'pass', source: 'Shear strength as you stated it' });
    expect(pinRow(one).why).toContain('The load is the one stated on the hole in Clevis.');
    expect(note(one)).toContain('500 MPa');
    const two = fastened(clevis({ ...PIN, check: { ...check, strengthMpa: 500 } }, { ...PIN, check: { shearN: 100, planes: null, strengthMpa: 300 } }));
    expect(note(two)).toContain('300 MPa');
    expect(note(setShearPlane(two, pinsOf(two)[0].id, { count: null, through: 'shank', strengthMpa: 700 }))).toContain('700 MPa');
  });

  it.each([
    ['shorter', [8, 52] as [number, number], null, 60, 4, 40],
    ['longer', [8, 30] as [number, number], 20, 20, 10, 35],
  ])('seats a dowel inside its holes and across the parting when it becomes %s', (_, thick, stated, before, diameterMm, after) => {
    const assembly = fastened(doweled({ ...DOWEL, lengthMm: stated }, { ...DOWEL, fit: 'slip', lengthMm: stated }, thick));
    const [joint] = pinsOf(assembly);
    expect(joint.reference.lengthMm).toBe(before);
    const resized = acceptAll(proposePinSize(assembly, [joint.id], diameterMm, sharedView, rebuilt)), [changed] = pinsOf(resized);
    expect(changed.reference).toMatchObject({ diameterMm, lengthMm: after });
    // From the bottom of the lower plate, so it crosses the face at 8 mm and stays inside both.
    expect(changed.pin.positionMm[2]).toBeCloseTo(after, 6);
    expect(pinRow(loaded(resized, 100))).toMatchObject({ state: 'pass' });
  });

  it('calls a pin a pin when its load cannot be worked out', () => {
    const apart = clevis();
    const assembly = fastened({ ...apart, instances: apart.instances.map(instance => instance.id === 'tongue' ? { ...instance, positionMm: [0, 100, 0] } : instance) });
    expect(rows(assembly, 'pin:').map(row => row.why).join(' ')).toContain('what is on the far side of the pins in Tongue is not modeled');
  });
});
