// @vitest-environment node
/* Threaded inserts, blind rivets, die springs, jaw couplings and bore circlips on the real OpenCascade: the
 * sizes each reference gives, what each cuts or builds, how it is placed and what its load check says. The
 * figures asserted are the published ones from the cited tables, and the volumes are worked by hand. */
import { OcctKernel } from 'occt-wasm';
import { Matrix4 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import type { CheckInput } from '../checks/types';
import { billOfMaterials, bomCsv } from '../library/bom';
import { holesOf, proposeStandardParts } from '../library/fasteners';
import { couplingHub, fittingProblem, rivetGrips, springSize } from '../library/fittingStandards';
import { jointsOf, misfits, threadsFitting } from '../library/joints';
import { holeDiameterMm, referenceProblem } from '../library/standards';
import { sharedView } from '../library/view';
import { newAssembly, referenceTo, type AssemblyDocument, type FastenerReference, type HoleCheck, type HoleStandard, type ModifierFeature, type PartDocument } from '../precision/documents';
import { openDocument, saveDocument } from '../precision/documentFile';
import { draftOf, featureFrom, pickedFace } from '../precision/featureDraft';
import { addSnapMate } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import { newFastenerPart, newShaftPart, putModifier } from '../precision/partAuthoring';
import type { Rebuilt } from '../precision/partSolid';
import { acceptProposals, pendingProposals } from '../precision/proposals';
import { roundSurfaces } from '../precision/shaftSeat';
import { add, extruded, topFace } from '../test/drawingParts';
import { METRIC } from '../units/units';
import { evaluatePart } from './evaluate';
import { kernelPart } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const solids = new WeakMap<PartDocument, ReturnType<typeof evaluatePart>>();
const evaluate = (part: PartDocument) => {
  if (!solids.has(part)) solids.set(part, evaluatePart(kernel, kernelPart(part), { drawing: true }));
  return solids.get(part)!;
};
const rebuilt: Rebuilt = part => {
  const { solid, failure } = evaluate(part);
  return solid ? { solid, revision: part.versionId, failure } : null;
};
function solidOf(part: PartDocument) {
  const { solid, failure } = evaluate(part);
  expect(failure).toBeNull();
  return solid!;
}
const volumeOf = (part: PartDocument) => solidOf(part).volumeMm3;
const disc = (diameterMm: number) => Math.PI * diameterMm ** 2 / 4;

const INSERT = { component: 'insert', thread: 'M4x0.7', lengthMm: 8.1 } as const;
const RIVET = { component: 'rivet', diameterMm: 4, lengthMm: 8, strengthClass: 'L' } as const;
const SPRING = { component: 'spring', series: 'medium', holeMm: 16, lengthMm: 38 } as const;
const COUPLING = { component: 'coupling', sizeMm: 19.1, boreMm: 5, matingBoreMm: 8, spider: '92Y' } as const;
const M4 = { component: 'screw', type: 'socket-head', thread: 'M4x0.7', lengthMm: null, grade: '8.8', fit: 'normal' } as const;

/** A 60 × 40 plate of 6061, `thickMm` thick, with a hole for `standard` at each x along its middle. */
function plate(name: string, thickMm: number, standard: HoleStandard, at: number[] = [20], depthMm: number | null = null): PartDocument {
  const blank = { ...extruded(name, { rectangle: [60, 40] }, thickMm), material: { materialId: 'mat-aluminum-6061-t6', name: '6061-T6' } };
  const face = topFace(kernel, blank);
  return at.reduce((part, x) => add(part, 'hole', { face, at: [x, 20], diameterMm: holeDiameterMm(standard)!, depthMm, standard }), blank as PartDocument);
}

const place = (part: PartDocument, id: string, positionMm: Vec3, grounded = false) =>
  ({ id, name: part.name, reference: referenceTo(part), positionMm, rotationRad: [0, 0, 0] as Vec3, grounded, metadata: {} });
/** The second plate set down on the first, which is `underMm` thick. */
const stacked = (under: PartDocument, over: PartDocument, underMm: number): AssemblyDocument => ({
  ...newAssembly('Stack'), parts: [under, over], instances: [place(under, 'under', [0, 0, 0], true), place(over, 'over', [0, 0, underMm])],
});
const placed = (assembly: AssemblyDocument) => {
  const proposed = proposeStandardParts(assembly, rebuilt);
  return acceptProposals(proposed, pendingProposals(proposed).map(item => item.id));
};

const input = (document: AssemblyDocument | PartDocument): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
});
const rows = (document: AssemblyDocument | PartDocument, prefix: string) => runChecks(input(document)).checks.filter(item => item.id.startsWith(prefix));
/** The rows of a part open on its own. */
const partRows = (part: PartDocument, prefix: string) => runChecks({ ...input(part), parts: [{ part, instanceId: null }] }).checks.filter(item => item.id.startsWith(prefix));

describe('the referenced sizes', () => {
  it('drills what each maker or standard asks for', () => {
    // CNC Kitchen's M4 insert, the ISO 15977 Ø4 drill and the ISO 10243 pocket.
    expect([holeDiameterMm(INSERT), holeDiameterMm(RIVET), holeDiameterMm(SPRING)]).toEqual([5.7, 4.1, 16]);
    expect(rivetGrips(4, 8, 4)).toBe(true);
    expect(rivetGrips(4, 8, 4.5)).toBe(false);
    // Green-book rate and deflections of a 16 × 38 medium die spring.
    expect(springSize(SPRING)).toMatchObject({ rodMm: 8, rateNmm: expect.any(Number), lengthMm: 38 });
    expect(couplingHub(19.1)).toMatchObject({ hubMm: 9.8, lengthMm: 27.2 });
  });

  it('refuses a size no table has', () => {
    expect(referenceProblem({ ...INSERT, lengthMm: 7 })).toContain('no M4 insert 7 mm long');
    expect(referenceProblem({ ...RIVET, lengthMm: 9 })).toContain('no Ø4 rivet 9 mm long');
    expect(referenceProblem({ ...SPRING, holeMm: 17 })).toContain('no medium die spring');
    expect(fittingProblem({ ...COUPLING, boreMm: 12 })).toContain('has no 12 mm bore');
  });
});

describe('each as its own part', () => {
  const tube = (outer: number, inner: number, length: number) => (disc(outer) - disc(inner)) * length;
  it.each([
    ['insert', INSERT, tube(6.3, 4, 8.1)],
    // The body to the length, and the head on top of it.
    ['rivet', RIVET, disc(4) * 8 + disc(8.4) * 1.7],
    ['spring', SPRING, tube(16, 8, 38)],
    // Two hubs about their bores, and the spider's solid middle.
    ['coupling', COUPLING, tube(19.1, 5, 9.8) + disc(19.1) * (27.2 - 2 * 9.8) + tube(19.1, 8, 9.8)],
  ] as const)('builds the %s of its standard, and saves only the reference', (_name, standard: FastenerReference, volume) => {
    const part = newFastenerPart(standard);
    expect(volumeOf(part)).toBeCloseTo(volume, 1);
    const file = openDocument(saveDocument(part));
    expect(file.document).toEqual(part);
    expect((file.document as PartDocument).features).toEqual([expect.objectContaining({ kind: 'fastener', standard })]);
  });
});

describe('retaining rings in a bore', () => {
  const withBore = (outerMm = 40) => {
    const blank = { ...extruded('Hub', { circle: outerMm / 2 }, 20), material: { materialId: 'mat-aluminum-6061-t6', name: '6061-T6' } };
    return add(blank, 'hole', { face: topFace(kernel, blank), at: [0, 0], diameterMm: 20, depthMm: null });
  };
  const bore = (part: PartDocument) => roundSurfaces(solidOf(part), part).find(item => item.cylinder.internal)!.ref;
  const grooved = (part: PartDocument, standard: 'din471' | 'din472') => putModifier(part, {
    id: 'groove', kind: 'ring-groove', name: 'Ring groove 1', face: bore(part), atMm: 3, standard: { component: 'retaining-ring', standard }, metadata: {},
  });

  it('cuts the DIN 472 groove out into the wall', () => {
    const part = withBore();
    // DIN 472 for a 20 mm bore: a 21 mm groove, 1.1 wide.
    expect(volumeOf(part) - volumeOf(grooved(part, 'din472'))).toBeCloseTo((disc(21) - disc(20)) * 1.1, 2);

  });

  it('refuses the shaft ring in a bore, and a wall the groove would break through', () => {
    expect(evaluate(grooved(withBore(), 'din471')).failure?.message).toMatch(/DIN 472/);
    expect(evaluate(grooved(withBore(20.8), 'din472')).failure?.message).toMatch(/wall/i);
  });

  it('picks DIN 472 for a bore from the panel, and the check names it', () => {
    const part = withBore(), face = solidOf(part).faces.find(item => item.cylinder?.internal)!;
    const picked = pickedFace(draftOf('ring-groove', part, undefined, 'mm'), part, solidOf(part), face, 'mm');
    if (!('draft' in picked)) throw Error(picked.problem);
    const made = featureFrom(picked.draft, part, 'mm', new Map()) as Extract<ModifierFeature, { kind: 'ring-groove' }>;
    expect(made.standard).toEqual({ component: 'retaining-ring', standard: 'din472' });
    const loaded = putModifier(part, { ...made, check: { axialN: 1000, abutment: 'sharp' } });
    const [result] = partRows(loaded, 'shaft-loads:');
    expect(result).toMatchObject({ state: 'pass', title: expect.stringContaining('Ring groove 1') });
    expect(result.source).toContain('DIN 472');
  });
});

describe('a shaft end for a coupling', () => {
  const surface = (part: PartDocument) => roundSurfaces(solidOf(part), part)[0].ref;
  const seated = (part: PartDocument, boreMm: number, fromFarEnd = false) => putModifier(part, {
    id: 'end', kind: 'coupling-seat', name: 'Shaft end 1', face: surface(part), standard: { component: 'coupling', sizeMm: 41.3, boreMm }, metadata: {}, ...fromFarEnd && { fromFarEnd },
  });

  it('turns the end to the bore, as far as the hub goes on, and follows a change of bore', () => {
    const shaft = newShaftPart('Shaft');
    // The 41.3 coupling's hubs are 18 long.
    for (const boreMm of [16, 14]) expect(volumeOf(shaft) - volumeOf(seated(shaft, boreMm))).toBeCloseTo((disc(20) - disc(boreMm)) * 18, 1);
    expect(solidOf(seated(shaft, 16)).seats).toEqual([expect.objectContaining({ featureId: 'end', diameterMm: 16 })]);
    const far = solidOf(seated(shaft, 16, true));
    expect(far.faces.find(face => face.ref.featureId === 'end' && face.normal)!.center[0]).toBeCloseTo(18, 6);
  });

  it('leaves an end that is already the bore as it is, and refuses a shaft thinner than it', () => {
    const shaft = newShaftPart('Shaft');
    expect(volumeOf(seated(shaft, 20))).toBeCloseTo(volumeOf(shaft), 6);
    expect(evaluate(seated(extruded('Pin shaft', { circle: 5 }, 60), 16)).failure?.message).toMatch(/16 mm/);
  });

  it('notes a coupling joined to a shaft of another size', () => {
    const shaft = extruded('Drive shaft', { circle: 5 }, 40), coupling = newFastenerPart(COUPLING);
    const assembly: AssemblyDocument = { ...newAssembly('Drive'), parts: [shaft, coupling], instances: [place(shaft, 'shaft', [0, 0, 0], true), place(coupling, 'coupling', [0, 0, 35])] };
    const mated = addSnapMate(assembly, { baseId: 'shaft', movingId: 'coupling', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(0, 0, 40) }).assembly;
    const [note] = rows(mated, 'hole-fit:');
    expect(note.why).toContain('10 mm shaft of Drive shaft');
    expect(note.why).toContain('it will not go in');
  });
});

describe('placing them', () => {
  it('presses an insert into its hole and threads a screw into it', () => {
    const lower = plate('Base', 10, { ...INSERT }, [15, 45], null), upper = plate('Lid', 4, M4, [15, 45]);
    const assembly = placed(stacked(lower, upper, 10));
    const names = assembly.instances.map(item => item.name);
    expect(names.filter(name => name.includes('threaded insert'))).toHaveLength(2);
    expect(names.filter(name => name.includes('socket head'))).toHaveLength(2);
    expect(names.filter(name => name.includes('nut'))).toHaveLength(0);
    const joints = jointsOf(assembly, sharedView, rebuilt);
    expect(joints.map(joint => misfits(joint))).toEqual([[], []]);
    expect(joints.map(joint => joint.tap?.standard?.component)).toEqual(['insert', 'insert']);
    // Another screw size would not thread into the insert, so none is offered.
    expect(threadsFitting(joints[0])).toEqual([]);
    const bought = bomCsv(billOfMaterials(assembly, sharedView));
    expect(bought).toContain('CNC Kitchen heat-set insert M4 × 8.1');
    // Wider than its hole on purpose, so it is no misfit.
    expect(rows(assembly, 'hole-fit:')).toEqual([]);
    expect(rows(assembly, 'joint:').map(item => item.why)).toContainEqual(expect.stringContaining('threading into the insert in Base'));
  });

  it('says when the hole is changed to another insert than the one placed', () => {
    const lower = plate('Base', 10, { ...INSERT }), upper = plate('Lid', 4, M4);
    const assembly = placed(stacked(lower, upper, 10));
    const changed: AssemblyDocument = {
      ...assembly, parts: assembly.parts.map(part => part.name !== 'Base' ? part : {
        ...part, versionId: `${part.versionId}-changed`,
        features: part.features.map(feature => feature.kind === 'hole' ? { ...feature, standard: { ...INSERT, lengthMm: 4 } } : feature),
      }),
      instances: assembly.instances,
    };
    const pinned: AssemblyDocument = { ...changed, instances: changed.instances.map(item => item.name === 'Base' ? { ...item, reference: referenceTo(changed.parts.find(part => part.name === 'Base')!) } : item) };
    const [result] = rows(pinned, 'fitting:');
    expect(result).toMatchObject({ state: 'fail', why: expect.stringContaining('now made for') });
    expect(result.fix).toContain('add fasteners again');
  });

  it('judges the insert pulling out of the part under the screw', () => {
    const lower = plate('Base', 10, { ...INSERT }), upper = plate('Lid', 4, M4);
    const assembly = placed(stacked(lower, upper, 10));
    const loaded: AssemblyDocument = { ...assembly, instances: assembly.instances.map(item => item.name.includes('socket head') ? { ...item, demand: { axialN: 100, safetyFactor: 1 } } : item) };
    const [joint] = rows(loaded, 'bolt:');
    expect(JSON.stringify(joint)).toContain('Base: insert pull-out');
    expect(JSON.stringify(joint)).not.toContain('thread stripping');
  });

  it('puts one rivet through two holes, of the length that grips them', () => {
    const rivet = { component: 'rivet', diameterMm: 4, lengthMm: null, strengthClass: 'L' } as const;
    const assembly = placed(stacked(plate('Back', 3, rivet), plate('Cover', 3, rivet), 3));
    const rivets = assembly.instances.filter(item => item.name.includes('rivet'));
    // 6 mm of material takes the 10 mm rivet, which grips 4 to 6.
    expect(rivets.map(item => item.name)).toEqual([expect.stringContaining('Ø4 × 10 blind rivet')]);
    expect(assembly.instances).toHaveLength(3);
    expect(holesOf(assembly.parts[0], rebuilt)).toHaveLength(1);
  });

  it('stands a die spring in its pocket, once', () => {
    const pocket = plate('Seat', 30, { ...SPRING }, [30], 20);
    const assembly = placed({ ...newAssembly('Sprung'), parts: [pocket], instances: [place(pocket, 'seat', [0, 0, 0], true)] });
    const spring = assembly.instances.find(item => item.name.includes('die spring'))!;
    // On the floor of the 20 mm pocket, 10 mm up.
    expect(spring.positionMm[2]).toBeCloseTo(10, 6);
    expect(() => proposeStandardParts(assembly, rebuilt)).toThrow();
  });
});

describe('load checks', () => {
  const stated = (standard: object, check: HoleCheck, thickMm = 10, depthMm: number | null = null) =>
    plate('Panel', thickMm, { ...standard, check } as HoleStandard, [30], depthMm);

  it.each([
    // Half of π × 6.3 × 8.1 mm of 276 MPa aluminium in shear.
    ['an insert', INSERT, { axialN: 500 }, 'pass', 'The insert holds'],
    ['an insert', INSERT, { axialN: 50000 }, 'fail', 'The insert pulls out'],
    // ISO 15977 gives a Ø4 class L rivet 850 N in shear.
    ['a rivet', { ...RIVET, lengthMm: null }, { shearN: 100 }, 'pass', 'The rivet holds'],
    ['a rivet', { ...RIVET, lengthMm: null }, { shearN: 900 }, 'fail', 'The rivet shears'],
  ] as const)('judges %s on its hole against the stated load', (_name, standard, check, state, words) => {
    const [result] = partRows(stated(standard, check as HoleCheck), 'fitting-hole:');
    expect(result.state).toBe(state);
    expect(result.why).toContain(words);
  });

  it('judges a spring by how far the force presses it', () => {
    const { rateNmm, maxMm } = springSize(SPRING)!;
    expect(partRows(stated(SPRING, { axialN: rateNmm * 2 }, 30, 20), 'fitting-hole:')[0]).toMatchObject({ state: 'pass' });
    expect(partRows(stated(SPRING, { axialN: rateNmm * (maxMm + 2) }, 30, 20), 'fitting-hole:')[0]).toMatchObject({ state: 'fail', why: expect.stringContaining('past what it takes') });
  });

  it('judges a placed coupling by the torque stated on it, and says when none is', () => {
    const coupling = newFastenerPart(COUPLING);
    const assembly: AssemblyDocument = { ...newAssembly('Drive'), parts: [coupling], instances: [place(coupling, 'coupling', [0, 0, 0], true)] };
    expect(rows(assembly, 'fitting:')[0]).toMatchObject({ state: 'not-checked' });
    const loaded = (torqueNm: number) => ({ ...assembly, instances: [{ ...assembly.instances[0], demand: { torqueNm, safetyFactor: 1 } }] });
    // A 19.1 coupling's 92Y spider carries 1 N·m.
    expect(rows(loaded(0.3), 'fitting:')[0]).toMatchObject({ state: 'pass' });
    expect(rows(loaded(2), 'fitting:')[0]).toMatchObject({ state: 'fail' });
  });
});

describe('the drafts of the panel', () => {
  it('opens a shaft end as it was made', () => {
    const shaft = newShaftPart('Shaft');
    const made = putModifier(shaft, {
      id: 'end', kind: 'coupling-seat', name: 'Shaft end 1', face: roundSurfaces(solidOf(shaft), shaft)[0].ref,
      standard: { component: 'coupling', sizeMm: 41.3, boreMm: 16 }, fromFarEnd: true, metadata: {},
    });
    expect(featureFrom(draftOf('coupling-seat', made, made.features.at(-1) as Extract<ModifierFeature, { kind: 'coupling-seat' }>, 'mm'), made, 'mm', new Map())).toEqual(made.features.at(-1));
    expect(openDocument(saveDocument(made)).document).toEqual(made);
  });
});
