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
import { libraryPartDocument } from '../library/part';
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
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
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
    // The Special Springs table for a 16 × 38 medium spring: 33.9 N/mm, longest life to 25% of 38 and at most 37.5% of it.
    expect(springSize(SPRING)).toMatchObject({ rodMm: 8, rateNmm: 33.9, lengthMm: 38, longLifeMm: 9.5, maxMm: 14.25 });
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

  it.each([['blind', 9], ['through', null]] as const)('presses an insert flush with the face of a chamfered %s hole, with its thread where it is', (_name, depthMm) => {
    const square = plate('Base', 10, { ...INSERT }, [20], depthMm);
    const rim = solidOf(square).edges.find(edge => Math.abs(edge.midpoint[2] - 10) < 1e-6 && edge.ref?.faces.some(face => face.face === 'wall'))!;
    const base = add(square, 'chamfer', { edges: [rim.ref!], distanceMm: 0.5 });
    const [hole] = holesOf(base, rebuilt), [thread] = hole.threads!;
    // The hole opens at 10 mm, and the 8.1 mm insert goes down from there.
    expect([thread.fromMm, thread.toMm].map(mm => hole.from[2] + mm)).toEqual([expect.closeTo(1.9, 4), expect.closeTo(10, 4)]);
    const assembly = placed(stacked(base, plate('Lid', 4, M4), 10));
    expect(assembly.instances.find(item => item.name.includes('threaded insert'))!.positionMm[2]).toBeCloseTo(10, 4);
    expect(jointsOf(assembly, sharedView, rebuilt).map(joint => misfits(joint))).toEqual([[]]);
    expect(rows(assembly, 'fitting:').map(item => item.state)).not.toContain('fail');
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
    expect(result).toMatchObject({ state: 'fail', why: expect.stringContaining('is made for') });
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

describe('a placed rivet and every hole it goes through', () => {
  const rivet = (diameterMm = 4, strengthClass: 'L' | 'H' = 'L', check?: { shearN: number }) =>
    ({ component: 'rivet', diameterMm, lengthMm: null, strengthClass, ...check && { check } }) as const;
  const bare = (part: PartDocument): PartDocument => ({ ...part, material: null });
  /** Plates 2 mm thick, set one on the other from the anchored first. */
  const pile = (...parts: PartDocument[]): AssemblyDocument => ({
    ...newAssembly('Pile'), parts, instances: parts.map((part, i) => place(part, part.name, [0, 0, 2 * i], i === 0)),
  });
  const brief = (kg: number) => ({ statement: 'A panel', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: kg, unit: 'kg' as const, provenance: 'user-stated' as const }] });
  const rowOf = (assembly: AssemblyDocument) => rows(assembly, 'fitting:')[0];
  /** The assembly with one part's hole edited after the rivet was placed. */
  const edited = (assembly: AssemblyDocument, name: string, change: (part: PartDocument) => PartDocument): AssemblyDocument => {
    const before = assembly.parts.find(part => part.name === name)!, after = { ...change(before), versionId: `${before.versionId}-edited` };
    return { ...assembly, parts: assembly.parts.map(part => part === before ? after : part), instances: assembly.instances.map(item => item.name === name ? { ...item, reference: referenceTo(after) } : item) };
  };
  const holeAs = (diameterMm: number, standard?: HoleStandard) => (part: PartDocument): PartDocument => ({
    ...part, features: part.features.map(feature => { if (feature.kind !== 'hole') return feature; const { standard: _, ...plain } = feature; return { ...plain, diameterMm, ...standard && { standard } }; }),
  });

  it('does not pass on a load that leaves out a part of unknown mass', () => {
    const known = placed(pile(plate('Back', 2, rivet()), plate('Bracket', 2, rivet()), plate('Cover', 2, rivet())));
    expect(rowOf(known)).toMatchObject({ state: 'pass', needs: ['safety-factor'] });
    const floor = placed(pile(plate('Back', 2, rivet()), plate('Bracket', 2, rivet()), bare(plate('Cover', 2, rivet()))));
    expect(rowOf(floor)).toMatchObject({ state: 'not-checked', needs: [], why: expect.stringContaining('mass unknown: Cover'), fix: expect.stringContaining('Give Cover a material') });
    // 200 kg is 1,961 N, over the 850 N of a Ø4 class L rivet, whatever the cover weighs.
    expect(rowOf({ ...floor, brief: brief(200) })).toMatchObject({ state: 'fail' });
    const nothing = placed(pile(plate('Back', 2, rivet()), bare(plate('Cover', 2, rivet()))));
    expect(rowOf(nothing)).toMatchObject({ state: 'not-checked', why: expect.stringContaining('Cover') });
  });

  it('says when the payload is in the load, and serves that need', () => {
    const assembly = placed(pile(plate('Back', 2, rivet()), plate('Cover', 2, rivet())));
    const result = rowOf({ ...assembly, brief: brief(1) });
    expect(result).toMatchObject({ state: 'pass', needs: ['safety-factor', 'payload'] });
    expect(result.why).toContain('1 kg payload');
  });

  it('takes the largest load stated on any of its holes', () => {
    const assembly = placed(pile(plate('Back', 2, rivet(4, 'L', { shearN: 10 })), plate('Cover', 2, rivet(4, 'L', { shearN: 900 }))));
    expect(rowOf(assembly)).toMatchObject({ state: 'fail', why: expect.stringContaining('stated on the hole in Cover') });
  });

  it.each([
    ['another class', 'Cover', holeAs(4.1, rivet(4, 'H'))],
    ['another size', 'Cover', holeAs(3.1, rivet(3))],
    ['a screw', 'Cover', holeAs(4.5, M4)],
    ['a plain hole too narrow', 'Cover', holeAs(3)],
    ['a plain hole wider than 4.2 mm', 'Back', holeAs(4.6)],
    ['no hole', 'Cover', (part: PartDocument) => ({ ...part, features: part.features.filter(feature => feature.kind !== 'hole') })],
  ] as const)('fails when one hole becomes %s', (_name, host, change) => {
    const assembly = placed(pile(plate('Back', 2, rivet()), plate('Cover', 2, rivet())));
    expect(rowOf(assembly).state).toBe('pass');
    expect(rowOf(edited(assembly, host, change))).toMatchObject({ state: 'fail', why: expect.stringContaining(host) });
  });

  it('keeps a placed rivet whose hole asked for a length that does not grip', () => {
    // 4 mm of material: the 8 mm rivet, not the 16 mm one asked for.
    const assembly = placed(pile(plate('Back', 2, rivet()), plate('Cover', 2, { ...rivet(), lengthMm: 16 })));
    expect(assembly.instances.some(item => item.name.includes('Ø4 × 8 blind rivet'))).toBe(true);
    expect(rowOf(assembly).state).toBe('pass');
  });

  it.each([
    ['made for another rivet', () => plate('Cover', 2, rivet(3)), /made for/],
    ['narrower than the rivet', () => holeAs(2)(plate('Cover', 2, rivet())), /does not go through/],
    ['wider than the standard allows', () => holeAs(4.8)(plate('Cover', 2, rivet())), /wider than/],
    ['much wider', () => holeAs(8)(plate('Cover', 2, rivet())), /wider than/],
    ['made for a screw', () => plate('Cover', 2, M4), /Cover is made for/],
  ])('puts no rivet through a hole %s', (_name, cover, said) => {
    expect(() => proposeStandardParts(pile(plate('Back', 2, rivet()), cover()), rebuilt)).toThrow(said);
  });

  it('puts no rivet where its tail would meet a floor', () => {
    const block = plate('Block', 20, rivet(), [20], 5), alone = (part: PartDocument): AssemblyDocument => ({ ...newAssembly('Alone'), parts: [part], instances: [place(part, 'block', [0, 0, 0], true)] });
    expect(() => proposeStandardParts(alone(block), rebuilt)).toThrow(/Block has a floor/);
    // Also where only the plain hole under the rivet's own ends in one.
    const under = holeAs(4.1)(block);
    expect(() => proposeStandardParts(stacked(under, plate('Cover', 2, rivet()), 20), rebuilt)).toThrow(/Block has a floor/);
    // And where that hole is a round cut with a fillet at its floor.
    const blank = extruded('Block', { rectangle: [60, 40] }, 20), face = topFace(kernel, blank);
    const sketched = finishSketch(blank, addPoint(addPoint(newDraft(newSketch(face)), [20, 20], 'circle'), [22.05, 20], 'circle').sketch);
    const cut = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: 5 });
    const rim = solidOf(cut).edges.find(edge => Math.abs(edge.midpoint[2] - 15) < 1e-6)!;
    const rounded = add(cut, 'fillet', { edges: [rim.ref!], radiusMm: 0.5 });
    solidOf(rounded);
    expect(() => proposeStandardParts(stacked(rounded, plate('Cover', 2, rivet()), 20), rebuilt)).toThrow(/Block has a floor/);
  });

  describe('once the parts around it change', () => {
    const joined = () => {
      const assembly = placed(pile(plate('Back', 2, rivet(4, 'L', { shearN: 100 })), plate('Cover', 2, rivet())));
      expect(rowOf(assembly)).toMatchObject({ state: 'pass' });
      return assembly;
    };
    const moved = (assembly: AssemblyDocument, name: string, by: Vec3): AssemblyDocument => ({
      ...assembly, instances: assembly.instances.map(item => item.name === name ? { ...item, positionMm: [item.positionMm[0] + by[0], item.positionMm[1] + by[1], item.positionMm[2] + by[2]] as Vec3 } : item),
    });
    const swapped = (assembly: AssemblyDocument, name: string, made: PartDocument) => edited(assembly, name, before => {
      const old = before.features.find(feature => feature.kind === 'hole')!;
      return { ...made, id: before.id, features: made.features.map(feature => feature.kind === 'hole' ? { ...feature, id: old.id } : feature) };
    });

    it('fails a rivet that no longer grips', () => {
      // 14 mm of parts; ISO 15977 gives the Ø4 × 8 rivet 2.5 to 4 mm.
      const thick = moved(swapped(joined(), 'Back', plate('Back', 12, rivet())), 'Back', [0, 0, -10]);
      expect(rowOf(thick)).toMatchObject({ state: 'fail', why: expect.stringContaining('does not grip the 14 mm') });
      expect(rowOf(moved(joined(), 'Back', [0, 0, -5]))).toMatchObject({ state: 'fail', why: expect.stringContaining('does not grip') });
    });

    it('fails a rivet out of line, off its face or over a floor', () => {
      expect(rowOf(moved(joined(), 'Cover', [5, 0, 0]))).toMatchObject({ state: 'fail', why: expect.stringContaining('Cover is not in line') });
      expect(rowOf(swapped(joined(), 'Cover', plate('Cover', 2, rivet(), [25])))).toMatchObject({ state: 'fail', why: expect.stringContaining('Cover is not in line') });
      expect(rowOf(swapped(joined(), 'Back', plate('Back', 2, rivet(), [20], 1)))).toMatchObject({ state: 'fail', why: expect.stringContaining('Back has a floor') });
      const lifted = joined(), pin = lifted.instances.find(item => item.name.includes('rivet'))!;
      expect(rowOf(moved(lifted, pin.name, [0, 0, 3]))).toMatchObject({ state: 'fail', why: expect.stringContaining('not on the face') });
    });

    it('fails an insert in a hole made too shallow, and one whose hole moved', () => {
      const assembly = placed(stacked(plate('Base', 12, { ...INSERT, check: { axialN: 100 } }), plate('Lid', 4, M4), 12));
      expect(rowOf(assembly)).toMatchObject({ state: 'pass' });
      // The insert is 8.1 mm long.
      expect(rowOf(swapped(assembly, 'Base', plate('Base', 12, { ...INSERT }, [20], 5)))).toMatchObject({ state: 'fail', why: expect.stringContaining('5 mm deep') });
      expect(rowOf(swapped(assembly, 'Base', plate('Base', 12, { ...INSERT }, [30])))).toMatchObject({ state: 'fail', why: expect.stringContaining('not in line') });
      expect(rowOf(swapped(assembly, 'Base', plate('Base', 12, { ...INSERT, check: { axialN: 100 } }, [20], 10)))).toMatchObject({ state: 'pass' });
    });

    it('fails a spring whose pocket goes through or is another depth', () => {
      const seat = plate('Seat', 30, { ...SPRING, check: { axialN: 100 } }, [30], 20);
      const assembly = placed({ ...newAssembly('Sprung'), parts: [seat], instances: [place(seat, 'seat', [0, 0, 0], true)] });
      expect(rowOf(assembly)).toMatchObject({ state: 'pass' });
      expect(rowOf(swapped(assembly, 'Seat', plate('Seat', 30, { ...SPRING }, [30])))).toMatchObject({ state: 'fail', why: expect.stringContaining('nothing to sit on') });
      expect(rowOf(swapped(assembly, 'Seat', plate('Seat', 30, { ...SPRING }, [30], 10)))).toMatchObject({ state: 'fail', why: expect.stringContaining('at its floor') });
    });
  });

  describe('placed by hand, with no holes remembered', () => {
    const byHand = (assembly: AssemblyDocument, standard: FastenerReference, positionMm: Vec3, demand?: { axialN?: number; shearN?: number }): AssemblyDocument => {
      const part = newFastenerPart(standard);
      return { ...assembly, parts: [...assembly.parts, part], instances: [...assembly.instances, { ...place(part, 'hand', positionMm), ...demand && { demand: { ...demand, safetyFactor: 1 } } }] };
    };
    const one = (part: PartDocument): AssemblyDocument => ({ ...newAssembly('One'), parts: [part], instances: [place(part, 'base', [0, 0, 0], true)] });
    /** With the holes' own rows, which a part found in the hole takes the place of. */
    const all = (assembly: AssemblyDocument) => runChecks({ ...input(assembly), parts: assembly.instances.filter(item => item.id !== 'hand').map(item => ({ part: assembly.parts.find(part => part.versionId === item.reference.versionId)!, instanceId: item.id })) })
      .checks.filter(item => item.id.startsWith('fitting'));

    it('judges an insert by the part its hole is in', () => {
      const base = one(plate('Base', 12, { ...INSERT }));
      // 12.8 kN is what 6061-T6 holds of this insert, worked out by hand below.
      expect(rowOf(byHand(base, INSERT, [20, 20, 12], { axialN: 1000 }))).toMatchObject({ state: 'pass', why: expect.stringContaining('12.8 kN') });
      expect(rowOf(byHand(base, INSERT, [20, 20, 12], { axialN: 14000 }))).toMatchObject({ state: 'fail' });
      expect(rowOf(byHand(base, { ...INSERT, lengthMm: 4 }, [20, 20, 12], { axialN: 100 }))).toMatchObject({ state: 'fail', why: expect.stringContaining('Base is made for') });
      const astray = rowOf(byHand(base, INSERT, [40, 20, 12], { axialN: 1000 }));
      expect(astray).toMatchObject({ state: 'not-checked', why: expect.stringContaining('No hole made for') });
      expect(astray.why).not.toContain('yield strength');
    });

    it('judges a rivet by its whole stack and the load on any hole of it', () => {
      const short = { ...RIVET, lengthMm: 8 } as const;
      const thin = pile(plate('Back', 2, rivet()), plate('Cover', 2, rivet(4, 'L', { shearN: 900 })));
      // 900 N is over the 850 N of ISO 15977, said once.
      expect(all(byHand(thin, short, [20, 20, 4]))).toEqual([expect.objectContaining({ id: 'fitting:hand', state: 'fail', why: expect.stringContaining('stated on the hole in Cover') })]);
      const thick = stacked(plate('Back', 12, rivet()), plate('Cover', 2, rivet()), 12);
      expect(rowOf(byHand(thick, short, [20, 20, 14]))).toMatchObject({ state: 'fail', why: expect.stringContaining('does not grip the 14 mm') });
      expect(rowOf(byHand(thin, short, [40, 20, 4], { shearN: 100 })).why).toContain('No hole made for');
    });

    it('judges a spring by the force stated on its pocket', () => {
      const seat = one(plate('Seat', 30, { ...SPRING, check: { axialN: 600 } }, [30], 20));
      // Over the 483 N its table allows, and 10 mm up on the floor of the pocket.
      expect(all(byHand(seat, SPRING, [30, 20, 10]))).toEqual([expect.objectContaining({ id: 'fitting:hand', state: 'fail', why: expect.stringContaining('stated on the hole in Seat') })]);
    });
  });

  it('fails an insert whose hole is gone, whatever its load', () => {
    const assembly = placed(stacked(plate('Base', 10, { ...INSERT }), plate('Lid', 4, M4), 10));
    expect(rowOf(edited(assembly, 'Base', holeAs(5.7)))).toMatchObject({ state: 'fail', why: expect.stringContaining('Base') });
  });
});

describe('load checks', () => {
  it('judges an insert in a bolted joint by the strength its own row uses', () => {
    const shown = (base: PartDocument) => {
      const assembly = placed(stacked(base, plate('Lid', 4, M4), 10));
      return rows(assembly, 'bolt:')[0];
    };
    // Half of π × 6.3 × 8.1 mm at 0.577 × the 276 MPa yield of 6061-T6: 12,765 N. At 40 MPa as stated, 1,850 N.
    const limit = (base: PartDocument) => shown(base).figures!.rows.find(item => item.name === 'Base: insert pull-out')!.limit;
    const own = plate('Base', 10, { ...INSERT }), said = plate('Base', 10, { ...INSERT, check: { axialN: 0, strengthMpa: 40 } });
    expect(limit(own)).toBe('12.8 kN');
    expect(limit(said)).toBe('1,850 N');
    expect(limit({ ...said, material: null })).toBe('1,850 N');
  });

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
    // 33.9 N/mm over the 14.25 mm the table allows is 483 N.
    const judged = (axialN: number) => runChecks({ ...input(stated(SPRING, { axialN }, 30, 20)), safetyFactor: { ...requiredSafetyFactor(null), value: 1 }, parts: [{ part: stated(SPRING, { axialN }, 30, 20), instanceId: null }] })
      .checks.find(item => item.id.startsWith('fitting-hole:'))!;
    expect(judged(300)).toMatchObject({ state: 'pass' });
    expect(judged(300).caution ?? '').not.toContain('shorter life');
    // Past 9.5 mm, 322 N, the maker gives it a shorter life.
    expect(judged(470)).toMatchObject({ state: 'pass', caution: expect.stringContaining('shorter life') });
    expect(judged(495)).toMatchObject({ state: 'fail', why: expect.stringContaining('past what it takes') });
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

  it('judges a coupling by the strongest motor on its line, whichever was added first', () => {
    const coupling = newFastenerPart(COUPLING), wrist = libraryPartDocument('motor-pololu-micro-75-1'), base = libraryPartDocument('motor-nema23-23hs22-2804s');
    const on = [place(wrist, 'wrist', [0, 0, 300]), place(base, 'base', [0, 0, -60])];
    const judged = (motors: typeof on) => rows({ ...newAssembly('Arm'), parts: [coupling, wrist, base], instances: [place(coupling, 'coupling', [0, 0, 0], true), ...motors] }, 'fitting:coupling')[0];
    // The maker rates the NEMA 23 at 1.24 N·m and the gearmotor at 0.098; the spider carries 1.
    for (const motors of [on, [...on].reverse()]) expect(judged(motors)).toMatchObject({ state: 'fail', why: expect.stringContaining(base.name) });
    expect(judged([on[0]])).toMatchObject({ state: 'pass', why: expect.stringContaining(wrist.name) });
    expect(judged([on[0], place(base, 'base', [40, 0, -60])])).toMatchObject({ state: 'pass' });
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
