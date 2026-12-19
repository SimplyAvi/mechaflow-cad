// @vitest-environment node
/* A hole made for a standard screw, and a screw as its own part, built on the real OpenCascade.
 * The sizes asserted are the published ones: ISO 273 clearance, coarse tap drills, ISO 898-1 stress
 * areas, ASME B18.2.8 and the #7 tap drill of 1/4-20. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import type { CheckInput } from '../checks/types';
import { planDimensions } from '../drawing/dimensions';
import { evaluatePart } from '../kernel/evaluate';
import { toFaceUV } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import { openDocument, saveDocument } from '../precision/documentFile';
import materials from '../../schema/materials.json';
import { isStandardPart, newAssembly, newPart, referenceTo, type AssemblyDocument, type CadDocument, type ScrewHoleStandard, type PartDocument, type PartFeature, type PlaneBase, type ScrewReference } from '../precision/documents';
import type { SketchPlane, Vec3 } from '../precision/model';
import { frameUv, normalFrame } from '../precision/planes';
import { extrudeSketch, firstScrew, newFastenerPart, sketchOf } from '../precision/partAuthoring';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { needsKernel, type Rebuilt } from '../precision/partSolid';
import { threadSize } from '../precision/threads';
import { WIRE_PASSAGE } from '../precision/wirePassage';
import { acceptProposals, pendingProposals } from '../precision/proposals';
import { add } from '../test/drawingParts';
import { designNeeds } from '../sourcing/parts';
import { METRIC } from '../units/units';
import { massRollUp } from '../precision/massProperties';
import { analysisRefusal } from '../precision/studies';
import { itemById } from './catalog';
import { proposeStandardParts, holesOf, shearPlanesAsDrawn } from './fasteners';
import { bomCsv, billOfMaterials } from './bom';
import { holeCallouts, jointsOf, misfits, proposeThreadChange } from './joints';
import { libraryPartDocument, setDemand, setShearPlane, standardInstances } from './part';
import { proposeFastenerSizing } from './sizing';
import { describeProposal } from '../precision/describeProposal';
import { holeDiameterMm, lengthsFor, nutItemId, referenceProblem, screwDims, screwItemId, stressAreaMm2 } from './standards';
import { itemFor, sharedView } from './view';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

// Kept per object: an edit returns a new part, but with the same version id until it is saved.
const solids = new WeakMap<PartDocument, ReturnType<typeof evaluatePart>>();
const evaluate = (part: PartDocument) => {
  if (!solids.has(part)) solids.set(part, evaluatePart(kernel, kernelPart(part), { drawing: true }));
  return solids.get(part)!;
};
/** The kernel's solid, for the parts the workspace has it build. */
const rebuilt: Rebuilt = part => {
  if (!needsKernel(part)) return null;
  const { solid } = evaluate(part);
  return solid ? { solid, revision: part.versionId } : null;
};

/** A closed outline drawn on `plane` and extruded. */
function outline(name: string, plane: SketchPlane, points: [number, number][], depth: number): PartDocument {
  const part = { ...newFastenerPart(firstScrew), name, features: [], body: null } as PartDocument;
  const draft = points.reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === plane)!.id)));
  const sketched = finishSketch(part, closeLoop(draft).sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
}

const M5: ScrewHoleStandard = { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: null, grade: '8.8', fit: 'normal' };

/** A hole for a screw through the face facing `normal`, at a point in space. */
function screwHole(part: PartDocument, normal: Vec3, at: Vec3, standard: ScrewHoleStandard): PartDocument {
  // Outermost first: a U has two faces looking the same way, the outside of one ear and the inside of the other.
  const [face] = evaluate(part).solid!.faces
    .filter(item => item.normal?.every((value, i) => Math.abs(value - normal[i]) < 1e-9))
    .sort((a, b) => b.center.reduce((sum, value, i) => sum + value * normal[i], 0) - a.center.reduce((sum, value, i) => sum + value * normal[i], 0));
  const made = add(part, 'hole', { face: face.ref, at: toFaceUV(at, face.normal!), diameterMm: holeDiameterMm(standard)!, depthMm: null, standard });
  expect(evaluate(made).failure).toBeNull();
  return made;
}

/** A U-shaped bracket, 20 wide with 4 mm ears, and the middle of each ear's face in space. */
function hinge(standard: ScrewHoleStandard) {
  const part = outline('U-hinge', 'XZ', [[0, 0], [20, 0], [20, 20], [16, 20], [16, 4], [4, 4], [4, 20], [0, 20]], 10);
  const box = evaluate(part).solid!.faces.flatMap(face => face.normal?.[0] === 1 ? [face.center] : []);
  const [, y] = box.sort((a, b) => b[0] - a[0])[0];
  return { part: screwHole(part, [1, 0, 0], [20, y, 14], standard), y };
}

/** The design with every made part in PLA, carrying `kg`. */
function carrying(assembly: AssemblyDocument, kg: number): AssemblyDocument {
  const pla = materials.find(item => item.materialId === 'mat-pla-generic')!;
  return {
    ...assembly, parts: assembly.parts.map(part => isStandardPart(part) ? part : { ...part, material: { materialId: pla.materialId, name: pla.name } }),
    brief: { statement: 'A bracket', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: kg, unit: 'kg', provenance: 'user-stated' }] },
  };
}

/** Two 80 × 20 plates, `thickMm` thick, one on the other, each with a screw hole at every `at` along them. */
function stacked(lower: ScrewHoleStandard, upper: ScrewHoleStandard = lower, at: number[] = [10], thickMm = 5): AssemblyDocument {
  const plate = (name: string, standard: ScrewHoleStandard) => at.reduce((part, x) => screwHole(part, [0, 0, 1], [x, 10, thickMm], standard),
    outline(name, 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], thickMm));
  const [base, top] = [plate('Base', lower), plate('Top', upper)];
  return { ...newAssembly('Stack'), parts: [base, top], instances: [place(base, 'base', true), { ...place(top, 'top'), positionMm: [0, 0, thickMm] }] };
}

/** The tongue that sits between the ears. */
function tongue(y: number): PartDocument {
  const part = outline('Tongue', 'XZ', [[4, 6], [16, 6], [16, 20], [4, 20]], 10);
  return screwHole(part, [1, 0, 0], [16, y, 14], M5);
}

const acceptAll = <T extends AssemblyDocument>(document: T): T => acceptProposals(document, pendingProposals(document).map(item => item.id));
const place = (part: PartDocument, id: string, grounded = false) =>
  ({ id, name: part.name, reference: referenceTo(part), positionMm: [0, 0, 0] as Vec3, rotationRad: [0, 0, 0] as Vec3, grounded, metadata: {} });

function hinged(standard: ScrewHoleStandard = M5) {
  const { part, y } = hinge(standard), inner = tongue(y);
  const assembly: AssemblyDocument = { ...newAssembly('Hinge'), parts: [part, inner], instances: [place(part, 'fork', true), place(inner, 'tongue')] };
  return { assembly: acceptAll(proposeStandardParts(assembly, rebuilt)), fork: part };
}

const input = (document: CadDocument, parts: CheckInput['parts'] = []): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts, partChecks: new Map(), unchosen: 0,
});
const row = (document: CadDocument, prefix: string, parts: CheckInput['parts'] = []) => runChecks(input(document, parts)).checks.find(item => item.id.startsWith(prefix));

describe('standard sizes', () => {
  it('drills the published diameter for each fit, in millimetres and in inches', () => {
    const socket = { type: 'socket-head' } as const;
    expect([holeDiameterMm({ ...socket, thread: 'M5x0.8', fit: 'close' }), holeDiameterMm({ ...socket, thread: 'M5x0.8', fit: 'normal' }), holeDiameterMm({ ...socket, thread: 'M5x0.8', fit: 'loose' })]).toEqual([5.3, 5.5, 5.8]);
    expect(holeDiameterMm({ ...socket, thread: 'M5x0.8', fit: 'tapped' })).toBe(4.2);
    expect(holeDiameterMm({ ...socket, thread: '1/4-20 UNC', fit: 'tapped' })).toBeCloseTo(0.201 * 25.4, 2);
    expect(stressAreaMm2('M5x0.8')).toBeCloseTo(14.2, 1);
    expect(stressAreaMm2('M8x1.25')).toBeCloseTo(36.6, 1);
    expect(stressAreaMm2('1/4-20 UNC')).toBeCloseTo(0.0318 * 645.16, 0);
  });

  it('has a library screw for an inch size, rated from its grade', () => {
    const item = itemById(screwItemId({ component: 'screw', type: 'socket-head', thread: '1/4-20 UNC', lengthMm: 25.4, grade: 'A574' }))!;
    expect(item).toMatchObject({ category: 'screw', thread: '1/4-20 UNC', lengthMm: 25.4 });
    expect(item.ratings.map(rating => rating.quantity)).toEqual(['axialN', 'shearN']);
  });
});

describe('a screw as its own part', () => {
  it('builds the screw of its standard and follows a change of size', () => {
    const part = newFastenerPart(firstScrew);
    expect(part.name).toBe('M5 × 16 socket head cap screw, class 8.8');
    const { solid, failure, drawing } = evaluate(part);
    expect(failure).toBeNull();
    // 16 mm of shank under a 5 mm head of 8.5 mm.
    const [low, high] = drawing!.bounds;
    expect(low[2]).toBeCloseTo(-16, 3);
    expect(high[2]).toBeCloseTo(5, 3);
    expect(high[0]).toBeCloseTo(4.25, 3);
    expect(solid!.threads).toHaveLength(1);
    expect(itemFor(part, sharedView)).toMatchObject({ itemId: 'iso4762-m5x16-8.8' });

    const longer: ScrewReference = { ...firstScrew, thread: 'M8x1.25', lengthMm: 30 };
    expect(evaluate(newFastenerPart(longer)).drawing!.bounds[0][2]).toBeCloseTo(-30, 3);
  });

  it.each(['button-head', 'hex', 'pan-head', 'set', 'self-tapping'] as const)('builds a %s screw', type => {
    const thread = type === 'self-tapping' ? 'ST4.2' : 'M5x0.8';
    const grade = ({ 'button-head': '10.9', hex: '8.8', 'pan-head': '4.8', set: '45H', 'self-tapping': 'tapping' } as const)[type];
    const { solid, failure } = evaluate(newFastenerPart({ component: 'screw', type, thread, lengthMm: 16, grade }));
    expect(failure).toBeNull();
    expect(solid!.faces.some(face => face.ref.face.startsWith('shank'))).toBe(true);
  });

  it('is saved and read again, and a screw no table lists is refused', () => {
    const part = newFastenerPart(firstScrew);
    const file = saveDocument(part);
    expect(openDocument(JSON.parse(JSON.stringify(file))).document).toEqual(part);
    const unknown = { ...part, features: [{ ...part.features[0], standard: { ...firstScrew, thread: 'M99x1' } }] };
    expect(() => openDocument({ ...file, document: unknown })).toThrow('no M99x1');
  });
});

describe('standard screws beside revolves and added bosses', () => {
  it('reads a screw hole in the end of a revolved body, which no extrusion holds', () => {
    // A 20 x 10 rectangle turned about its bottom edge: a 20 mm long round bar, 20 across.
    const blank = { ...newFastenerPart(firstScrew), name: 'Bar', features: [], body: null } as PartDocument;
    const drawn = ([[0, 0], [20, 0], [20, 10], [0, 10]] as [number, number][])
      .reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(blank.datumPlanes.find(item => item.plane === 'XY')!.id)));
    const sketch = closeLoop(drawn).sketch;
    const bar: PartDocument = {
      ...blank,
      features: [...finishSketch(blank, sketch).features, { id: 'turn', kind: 'revolve', name: 'Revolve', sketchId: sketch.id, axisId: sketch.entities[0].id, angleDeg: 360, metadata: {} }],
      body: { id: 'body', featureId: 'turn', color: '#888888' },
    };
    const [hole, ...others] = holesOf(screwHole(bar, [1, 0, 0], [20, 0, 0], M5), rebuilt);
    expect(others).toEqual([]);
    expect(hole).toMatchObject({ diameterMm: 5.5, standard: M5 });
    expect(hole.lengthMm).toBeCloseTo(20, 6);
    expect(Math.abs(hole.axis[0])).toBeCloseTo(1, 9);
  });

  it('refuses a boss on a standard screw, whose shape is only its size', () => {
    const screw = newFastenerPart(firstScrew);
    const drawn = ([[0, 0], [4, 0], [4, 4]] as [number, number][])
      .reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(screw.datumPlanes.find(item => item.plane === 'XY')!.id)));
    const sketched = finishSketch(screw, closeLoop(drawn).sketch);
    expect(() => extrudeSketch(sketched, sketchOf(sketched)!.id, 5)).toThrow('A standard screw cannot be added to.');
  });
});

describe('a U-hinge with a standard bolt through both ears', () => {
  it('reads one hole through each ear of a side face, cut twice by the screw', () => {
    const { part } = hinge(M5);
    const holes = holesOf(part, rebuilt);
    expect(holes).toHaveLength(2);
    expect(holes.map(hole => [hole.diameterMm, Number(hole.lengthMm.toFixed(3))])).toEqual([[5.5, 4], [5.5, 4]]);
    expect(shearPlanesAsDrawn(part, part.features.at(-1)!.id, rebuilt)).toBe(2);
  });

  it.each([
    [100, 'pass', /will not shear off/],
    // 13.6 kN across two planes carries 10 kN, but not with the project's factor of 2 on it.
    [10_000, 'fail', /would not shear off yet, but it is inside the safety factor of 2/],
    [20_000, 'fail', /The screw will shear off/],
  ] as const)('says whether the bolt shears under %i N stated on the part', (shearN, state, sentence) => {
    const { part } = hinge({ ...M5, check: { shearN, planes: null, through: 'threads' } });
    const found = row(part, 'hole-shear:', [{ part, instanceId: null }])!;
    expect(found.state).toBe(state);
    expect(found.why).toMatch(sentence);
    expect(found.why).toContain('2 shear planes through the thread');
  });

  it('places the named screw with its washer and nut, and judges it in double shear', () => {
    const { assembly } = hinged();
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.item.itemId).toMatch(/^iso4762-m5x\d+-8\.8$/);
    // Through one ear, the tongue and the other ear.
    expect(joint.holes).toHaveLength(3);
    expect([joint.washers.length, joint.nuts.length]).toEqual([1, 1]);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });

    // 6 kN stated across the bolt: two planes carry it with the project's factor of 2, one would not.
    const loaded = setDemand(assembly, joint.screw.id, { shearN: 6000, safetyFactor: 2 });
    expect(row(loaded, `rating:${joint.screw.id}`)).toMatchObject({ state: 'pass' });
    expect(row(setShearPlane(loaded, joint.screw.id, { count: 1, through: 'threads' }), `rating:${joint.screw.id}`)).toMatchObject({ state: 'fail' });
    expect(row(setShearPlane(loaded, joint.screw.id, { count: null, through: 'shank' }), `rating:${joint.screw.id}`)!.why).toContain('across 2 planes');
  });

  it('judges the joint the bolt makes across both planes', () => {
    const bolt = row(carrying(hinged().assembly, 5), 'bolt:')!;
    expect(bolt.figures!.rows.find(item => item.name === 'Screw shear')!.note).toBe('estimated shear rating, 2 shear planes through the thread');
  });

  it('sizes the bolt across both planes too, so the review agrees with Checks', () => {
    // 500 kg is 4.9 kN: 7.4 kN with the factor of 1.5, over one plane's 6.8 kN and within two planes' 13.6 kN.
    const proposed = proposeFastenerSizing(carrying(hinged().assembly, 500), rebuilt);
    const [review] = pendingProposals(proposed);
    expect(review.title).toMatch(/1 × M5 within rating/);
    expect(review.rationale.join(' ')).not.toContain('would carry it');
  });

  it('warns wherever it judges the bolt when the planes set by hand are more than the joint shows', () => {
    const assembly = acceptAll(proposeStandardParts(stacked(M5), rebuilt));
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    const loaded = setDemand(assembly, joint.screw.id, { shearN: 5000, safetyFactor: 2 });
    expect(row(loaded, `rating:${joint.screw.id}`)).toMatchObject({ state: 'fail' });

    const stated = carrying(setShearPlane(loaded, joint.screw.id, { count: 2, through: 'threads' }), 5);
    const warning = 'Set to 2 shear planes; the joint shows 1.';
    const rating = row(stated, `rating:${joint.screw.id}`)!;
    expect(rating).toMatchObject({ state: 'pass', caution: warning });
    expect(rating.why).toContain(warning);
    const bolt = row(stated, 'bolt:')!;
    expect(bolt.caution).toBe(warning);
    expect(bolt.why).toContain(warning);
    expect(billOfMaterials(stated, sharedView, rebuilt).lines.find(line => line.category === 'screw')!.check).toContain(warning);
    expect(pendingProposals(proposeFastenerSizing(stated, rebuilt))[0].rationale.join(' ')).toContain(warning);

    // The count the joint shows needs no warning.
    const same = setShearPlane(stated, joint.screw.id, { count: 1, through: 'threads' });
    expect(row(same, 'bolt:')!.caution).toBeUndefined();
  });

  it('does not judge a hole by planes that are not built yet', () => {
    const { part } = hinge({ ...M5, check: { shearN: 10_000, planes: null, through: 'threads' } });
    const waiting = runChecks({ ...input(part, [{ part, instanceId: null }]), rebuilt: () => null }).checks.find(item => item.id.startsWith('hole-shear:'))!;
    expect(waiting.state).toBe('not-checked');
  });

  it('warns on a hole of its own part the same way', () => {
    const plate = outline('Plate', 'XY', [[0, 0], [30, 0], [30, 20], [0, 20]], 5);
    const part = screwHole(plate, [0, 0, 1], [15, 10, 5], { ...M5, check: { shearN: 5000, planes: 2, through: 'threads' } });
    expect(row(part, 'hole-shear:', [{ part, instanceId: null }])).toMatchObject({ state: 'pass', caution: 'Set to 2 shear planes; the hole as drawn shows 1.' });
  });

  it('says in the review that the hole through the ears changes size, with its drawing', () => {
    const { assembly } = hinged();
    const proposed = proposeThreadChange(assembly, [jointsOf(assembly, sharedView, rebuilt)[0].id], 'M6', sharedView, rebuilt);
    const detail = describeProposal(proposed, pendingProposals(proposed)[0], 'mm').filter(line => /revision/.test(line.text) && line.detail).map(line => line.detail!.map(item => item.text));
    expect(detail).toHaveLength(2);
    for (const lines of detail) expect(lines).toEqual(['1 hole: Ø5.5 becomes Ø6.6 mm', 'Its drawing: hole callout Ø5.5 THRU becomes Ø6.6 THRU (mm)']);
  });

  it('takes the screw the hole names, and the holes follow a change of size', () => {
    const { assembly } = hinged({ ...M5, type: 'button-head', grade: '10.9' });
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.item.itemId).toMatch(/^screw~button-head~M5x0\.8~\d+~10\.9$/);
    const changed = acceptAll(proposeThreadChange(assembly, [joint.id], 'M6', sharedView, rebuilt));
    const holes = changed.parts.flatMap(part => part.features).flatMap(feature => feature.kind === 'hole' ? [[feature.diameterMm, (feature.standard as ScrewHoleStandard).thread, (feature.standard as ScrewHoleStandard).type]] : []);
    expect(holes).toContainEqual([6.6, 'M6x1', 'button-head']);
    expect(holes.every(([diameter]) => diameter === 6.6)).toBe(true);
  });
});

describe('a tapped hole made for a standard screw', () => {
  it('carries the thread on the solid and calls it out on the drawing', () => {
    const plate = outline('Plate', 'XY', [[0, 0], [30, 0], [30, 20], [0, 20]], 10);
    const tapped = screwHole(plate, [0, 0, 1], [15, 10, 10], { ...M5, fit: 'tapped' });
    expect(evaluate(tapped).solid!.threads).toHaveLength(1);
    expect(evaluate(screwHole(plate, [0, 0, 1], [15, 10, 10], M5)).solid!.threads).toHaveLength(0);
  });
});

describe('screws the table lists beside metric coarse', () => {
  it.each([
    // ASME B18.21.1 washer thicknesses in inches, and ISO 7089 in millimetres.
    ['1/4-20 UNC', 'A574', 0.065 * 25.4], ['M10x1.25', '8.8', 2], ['M8x1', '8.8', 1.6],
  ] as const)('places a %s screw with the washer of its size, which Checks accepts', (thread, grade, thicknessMm) => {
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, thread, grade }), rebuilt));
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.washers).toHaveLength(1);
    expect(joint.washers[0].item.lengthMm).toBeCloseTo(thicknessMm, 2);
    expect(misfits(joint)).toEqual([]);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('changes an inch joint to a metric one, without the inch length on the holes', () => {
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, thread: '1/4-20 UNC', grade: 'A574', lengthMm: 25.4 }), rebuilt));
    const changed = acceptAll(proposeThreadChange(assembly, [jointsOf(assembly, sharedView, rebuilt)[0].id], 'M6', sharedView, rebuilt));
    expect(jointsOf(changed, sharedView, rebuilt)[0]).toMatchObject({ thread: 'M6' });
    expect(row(changed, 'joint:')).toMatchObject({ state: 'pass' });
    expect(changed.parts.flatMap(part => part.features).flatMap(feature => feature.kind === 'hole' ? [[(feature.standard as ScrewHoleStandard).thread, feature.standard!.lengthMm]] : [])).toEqual([['M6x1', null], ['M6x1', null]]);
  });
});

/** The design with the holes of one part edited. */
const withHoles = (assembly: AssemblyDocument, name: string, edit: (feature: PartFeature & { kind: 'hole' }) => PartFeature): AssemblyDocument =>
  ({ ...assembly, parts: assembly.parts.map(part => part.name !== name ? part : { ...part, features: part.features.map(feature => feature.kind === 'hole' ? edit(feature) : feature) }) });
/** A diameter typed by hand, which names no screw. */
const typed = (assembly: AssemblyDocument, name: string, diameterMm: number) => withHoles(assembly, name, feature => {
  const plain = { ...feature, diameterMm };
  delete plain.standard;
  return plain;
});

describe('the size of every hole a screw goes through', () => {
  // ISO 273 takes an M5 screw through 5.3 to 5.8 mm.
  it.each([6.6, 4.5])('fails a U-hinge whose ears are drilled %s mm by hand for an M5 bolt', diameterMm => {
    const { assembly } = hinged();
    const changed = typed(assembly, 'U-hinge', diameterMm), [joint] = jointsOf(changed, sharedView, rebuilt);
    expect(joint.holes.map(hole => [hole.partName, hole.diameterMm])).toEqual(expect.arrayContaining([['U-hinge', diameterMm], ['U-hinge', diameterMm], ['Tongue', 5.5]]));
    expect(joint.holes).toHaveLength(3);
    const check = row(changed, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain(`U-hinge has a Ø${diameterMm} mm hole`);
    // The bolt still crosses both ears, so two planes carry it.
    const loaded = setShearPlane(setDemand(changed, joint.screw.id, { shearN: 5000, safetyFactor: 2 }), joint.screw.id, { count: 2, through: 'threads' });
    expect(row(loaded, `rating:${joint.screw.id}`)!.caution).toBeUndefined();
    // The hole crosses both ears of one part, which is named once.
    expect(row(typed(changed, 'U-hinge', 5.5), 'joint:')).toMatchObject({ state: 'pass', why: expect.stringContaining('holes in U-hinge and Tongue, the standard size') });
  });

  // 4.2 mm is the M5 tap drill, but a bolt with a nut passes through every hole: ISO 273 medium is 5.5 mm.
  it.each([4.2, 4.5])('asks for a clearance hole, never a thread, in ears drilled %s mm on a bolt with a nut', diameterMm => {
    const { assembly } = hinged(), changed = typed(assembly, 'U-hinge', diameterMm);
    const check = row(changed, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain('where M5 needs a Ø5.3 to 5.8 mm clearance hole');
    expect(check.why).not.toContain('thread into');
    expect(row(carrying(changed, 1), 'bolt:')!.figures!.rows.map(item => item.name).join()).not.toContain('thread stripping');
    const set = check.remedies!.find(remedy => remedy.label === 'Review: set the holes to M5 size')!;
    expect(set.action).toMatchObject({ kind: 'joint-thread', thread: 'M5' });
    const [was] = jointsOf(changed, sharedView, rebuilt);
    const fixed = acceptAll(proposeThreadChange(changed, [was.id], 'M5', sharedView, rebuilt)), [now] = jointsOf(fixed, sharedView, rebuilt);
    expect(now.holes.map(hole => [hole.diameterMm, hole.role])).toEqual(Array(3).fill([5.5, 'clearance']));
    expect(now.item.lengthMm).toBe(was.item.lengthMm);
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it.each([
    // ISO 273 takes M5 through 5.3 mm (fine) and 5.5 mm (medium), not through 5 mm.
    [5.5, 5.3, 'pass'], [5.3, 5.5, 'pass'], [5.5, 5, 'fail'], [5, 5.5, 'fail'],
  ] as const)('seats the nut under both plates drilled %s over %s mm by hand', (top, base, state) => {
    const assembly = acceptAll(proposeStandardParts(typed(typed(stacked(M5), 'Top', top), 'Base', base), rebuilt)), [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.holes.map(hole => hole.role)).toEqual(['clearance', 'clearance']);
    // Both 5 mm plates lie between the washer at 10 mm and the 4.7 mm nut (ISO 4032) below 0.
    expect(joint.washers[0].instance.positionMm[2]).toBeCloseTo(10, 6);
    expect(joint.nuts[0].instance.positionMm[2]).toBeCloseTo(-4.7, 6);
    // 10 mm of plates, a 1 mm washer (ISO 7089) and the nut.
    expect(joint.item.lengthMm).toBeGreaterThanOrEqual(15.7);
    expect(row(assembly, 'joint:')).toMatchObject({ state });
    if (state === 'pass') return;
    const fixed = acceptAll(proposeThreadChange(assembly, [joint.id], 'M5', sharedView, rebuilt));
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
    expect(jointsOf(fixed, sharedView, rebuilt)[0].nuts[0].instance.positionMm[2]).toBeCloseTo(-4.7, 6);
  });

  it('moves a nut out of the plate it was left inside when the holes are set', () => {
    const assembly = acceptAll(proposeStandardParts(typed(typed(stacked(M5), 'Top', 5.5), 'Base', 5), rebuilt)), [joint] = jointsOf(assembly, sharedView, rebuilt);
    const buried = { ...assembly, instances: assembly.instances.map(item => item.id === joint.nuts[0].instance.id ? { ...item, positionMm: [10, 10, 0.3] as Vec3 } : item) };
    const fixed = acceptAll(proposeThreadChange(buried, [joint.id], 'M5', sharedView, rebuilt));
    expect(jointsOf(fixed, sharedView, rebuilt)[0].nuts[0].instance.positionMm[2]).toBeCloseTo(-4.7, 6);
  });

  it.each([['Base', 'Top'], ['Top', 'Base']])('threads into a %s drilled 4.2 mm by hand, with no nut, and keeps it the thread when it is drilled wrong', (tapped, passed) => {
    const assembly = acceptAll(proposeStandardParts(typed(typed(stacked(M5), tapped, 4.2), passed, 5.5), rebuilt)), [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.nuts).toEqual([]);
    expect(joint.tap?.partName).toBe(tapped);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    const wrong = typed(assembly, tapped, 4.7);
    expect(row(wrong, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('a Ø4.2 mm hole to thread into') });
    const fixed = acceptAll(proposeThreadChange(wrong, [joint.id], 'M5', sharedView, rebuilt));
    expect(jointsOf(fixed, sharedView, rebuilt)[0].tap).toMatchObject({ partName: tapped, diameterMm: 4.2 });
  });

  it('fails at every copy of a patterned hole drilled by hand, and still changes their screws together', () => {
    const made = stacked(M5);
    const patterned = made.parts.map(part => add(part, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } }));
    const instances = made.instances.map((instance, i) => ({ ...instance, reference: referenceTo(patterned[i]) }));
    const changed = typed(acceptAll(proposeStandardParts({ ...made, parts: patterned, instances }, rebuilt)), 'Top', 6.6);
    const checks = runChecks(input(changed)).checks.filter(item => item.id.startsWith('joint:'));
    expect(checks.map(item => item.state)).toEqual(['fail', 'fail', 'fail', 'fail']);
    const proposed = proposeThreadChange(changed, [jointsOf(changed, sharedView, rebuilt)[2].id], 'M6', sharedView, rebuilt);
    expect(pendingProposals(proposed)[0].title).toMatch(/^Change 4 screws from M5 to M6/);
    expect(runChecks(input(acceptAll(proposed))).checks.filter(item => item.id.startsWith('joint:')).map(item => item.state)).toEqual(['pass', 'pass', 'pass', 'pass']);
  });

  it('is not checked while a hole the screw remembers is not there', () => {
    const { assembly } = hinged();
    const fork = assembly.parts.find(part => part.name === 'U-hinge')!;
    const gone = { ...assembly, parts: assembly.parts.map(part => part === fork ? { ...part, features: part.features.filter(feature => feature.kind !== 'hole') } : part) };
    expect(row(gone, 'joint:')).toMatchObject({ state: 'not-checked', why: expect.stringContaining('in U-hinge is not there') });
    expect(row(carrying(gone, 1), 'bolt:')!.state).not.toBe('pass');
    expect(() => proposeThreadChange(gone, [jointsOf(gone, sharedView, rebuilt)[0].id], 'M6', sharedView, rebuilt)).toThrow('in U-hinge is not there');
    // Nor while it is still being built.
    const waiting = runChecks({ ...input(assembly), rebuilt: part => part.name === 'U-hinge' ? null : rebuilt(part) }).checks.find(item => item.id.startsWith('joint:'))!;
    expect(waiting.state).toBe('not-checked');
  });

  it.each([['Top', 'Base'], ['Base', 'Top']])('fails where %s is made for M5 and %s for M3', (wide, narrow) => {
    const M3: ScrewHoleStandard = { ...M5, thread: 'M3x0.5' };
    const made = wide === 'Top' ? stacked(M3, M5) : stacked(M5, M3);
    // The part made for M5 comes first, so its screw is the one placed.
    const order = { ...made, instances: [...made.instances].sort((a, b) => Number(b.name === wide) - Number(a.name === wide)) };
    const assembly = acceptAll(proposeStandardParts(order, rebuilt)), [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.thread).toBe('M5');
    expect(joint.holes.map(hole => hole.partName).sort()).toEqual(['Base', 'Top']);
    // An M5 nut is 4.7 mm high (ISO 4032) and bears on the bottom of the lower plate, not inside it.
    expect(joint.nuts[0].instance.positionMm[2]).toBeCloseTo(-4.7, 6);
    const check = row(assembly, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain(`${narrow} has a Ø3.4 mm hole`);
  });

  it.each([
    // ISO 273 fits that fall inside the tapping range of the next size up.
    ['M4x0.7', 'M3x0.5', 'normal', 'M4', '3.4'], ['M5x0.8', 'M4x0.7', 'close', 'M5', '4.3'],
  ] as const)('does not take an %s screw through a clearance hole for %s as if it were tapped', (thread, smaller, fit, key, diameter) => {
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, thread }), rebuilt));
    const standard: ScrewHoleStandard = { ...M5, thread: smaller, fit };
    const check = row(withHoles(assembly, 'Top', feature => ({ ...feature, diameterMm: holeDiameterMm(standard)!, standard })), 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain(`Top has a Ø${diameter} mm hole where ${key} needs`);
  });

  it('keeps both holes of a screw that goes up into a thread', () => {
    const assembly = acceptAll(proposeStandardParts(stacked(M5, { ...M5, fit: 'tapped' }), rebuilt));
    expect(jointsOf(assembly, sharedView, rebuilt)[0].holes.map(hole => [hole.partName, hole.role])).toEqual([['Base', 'clearance'], ['Top', 'tapped']]);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('puts the head outside both ears of a U-hinge tapped through', () => {
    const { assembly } = hinged({ ...M5, fit: 'tapped' }), [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.nuts).toEqual([]);
    // The ears end at x = 0 and x = 20: the washer bears on one of them, and the thread of the other holds the screw.
    expect(joint.washers[0].instance.positionMm[0]).toBeCloseTo(20, 6);
    expect(joint.screw.positionMm[0]).toBeCloseTo(21, 6);
    // Through 16 mm of ear and tongue and a 1 mm washer, into the 4 mm ear and not out of it.
    expect(joint.item.lengthMm).toBeGreaterThan(17);
    expect(joint.item.lengthMm).toBeLessThanOrEqual(21);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    expect(row(carrying(assembly, 1), 'bolt:')!.figures!.rows.map(item => item.name)).toContain('U-hinge under the washer: crushing');
  });

  it.each([
    ['a thread', 'tapped', 'Top', ['tapped', 'clearance']],
    ['a nut', 'normal', 'Top', ['clearance', 'clearance']],
    ['a nut', 'normal', 'Base', ['clearance', 'clearance']],
  ] as const)('fails a screw held by %s (%s) when %s is threaded too, and opens that hole', (_, fit, name, roles) => {
    const tapped: ScrewHoleStandard = { ...M5, fit: 'tapped' };
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, fit }, M5), rebuilt));
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    const jammed = withHoles(assembly, name, feature => ({ ...feature, diameterMm: 4.2, standard: tapped }));
    const check = row(jammed, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain(`${name} has a threaded Ø4.2 mm hole where M5 needs a Ø5.3 to 5.8 mm clearance hole`);
    expect(check.remedies!.map(remedy => remedy.label)).toContain('Review: set the holes to M5 size');
    const [joint] = jointsOf(jammed, sharedView, rebuilt);
    const fixed = acceptAll(proposeThreadChange(jammed, [joint.id], 'M5', sharedView, rebuilt));
    expect(jointsOf(fixed, sharedView, rebuilt)[0].holes.map(hole => [hole.partName, hole.role]).sort()).toEqual([['Base', roles[0]], ['Top', roles[1]]]);
    expect(fixed.parts.find(part => part.name === name)!.features.find(feature => feature.kind === 'hole')).toMatchObject({ diameterMm: 5.5, standard: { thread: 'M5x0.8', fit: 'normal' } });
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  // The M5 tapping drill is 4.2 mm; 4.7 mm is a thread drilled wrong.
  it.each([[4.2, false], [4.7, true]])('keeps a Base drilled %s mm by hand the thread when Top is tapped too', (diameterMm, wrong) => {
    const tapped: ScrewHoleStandard = { ...M5, fit: 'tapped' };
    const placed = acceptAll(proposeStandardParts(typed(stacked(M5), 'Base', 4.2), rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const jammed = withHoles(typed(placed, 'Base', diameterMm), 'Top', feature => ({ ...feature, diameterMm: 4.2, standard: tapped }));
    const check = row(jammed, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain('Top has a threaded Ø4.2 mm hole where M5 needs a Ø5.3 to 5.8 mm clearance hole');
    expect(check.why.includes('Base has a Ø4.7 mm hole where M5 needs a Ø4.2 mm hole to thread into')).toBe(wrong);
    expect(check.why.includes('Base has')).toBe(wrong);
    expect(row(carrying(jammed, 1), 'bolt:')!.figures!.rows.map(item => item.name)).toContain('Base: thread stripping');
    const fixed = acceptAll(proposeThreadChange(jammed, [jointsOf(jammed, sharedView, rebuilt)[0].id], 'M5', sharedView, rebuilt));
    expect(jointsOf(fixed, sharedView, rebuilt)[0].holes.map(hole => [hole.partName, hole.diameterMm, hole.role]).sort()).toEqual([['Base', 4.2, 'tapped'], ['Top', 5.5, 'clearance']]);
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('puts no screw through two plates that are both tapped', () => {
    expect(() => proposeStandardParts(stacked({ ...M5, fit: 'tapped' }), rebuilt)).toThrow('No standard screw clearance holes');
  });

  it.each<[string, string[]]>([['neither part', []], ['only the tongue', ['Tongue']], ['only the U-hinge', ['U-hinge']]])('waits for the holes of a U-hinge and its tongue when %s is built', (_, built) => {
    const { part, y } = hinge(M5), inner = tongue(y);
    const assembly: AssemblyDocument = { ...newAssembly('Hinge'), parts: [part, inner], instances: [place(part, 'fork', true), place(inner, 'tongue')] };
    const partly: Rebuilt = used => built.includes(used.name) ? rebuilt(used) : null;
    const waiting = ['U-hinge', 'Tongue'].filter(name => !built.includes(name)).join(', ');
    expect(() => proposeStandardParts(assembly, partly)).toThrow(`Not built yet: ${waiting}.`);
    expect(proposeStandardParts(assembly, rebuilt).proposals.map(item => item.title)).toEqual(['1 × M5 × 30 screw with washer', '1 × M5 nut']);
  });

  it('puts no screw in a hole made for a cable', () => {
    const cable = withHoles(typed(stacked(M5), 'Base', 3.4), 'Base', feature => ({ ...feature, metadata: { [WIRE_PASSAGE]: { kind: 'hole' } } }));
    const only = { ...cable, instances: cable.instances.filter(item => item.id === 'base') };
    expect(() => proposeStandardParts(only, rebuilt)).toThrow('No standard screw clearance holes');
  });
});

describe('a hole threaded for another screw', () => {
  const retapped = (assembly: AssemblyDocument, standard: ScrewHoleStandard): AssemblyDocument => ({ ...assembly, parts: assembly.parts.map(part => part.name !== 'Base' ? part : {
    ...part, features: part.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: holeDiameterMm(standard)!, standard } : feature),
  }) }) as AssemblyDocument;

  it.each([
    // ISO 261: M8 coarse is 1.25 mm, so its 6.8 mm drill is 0.2 mm from the 7 mm one of M8x1.
    ['M8x1.25', '8.8', 'M8x1', 'M8'],
    // Both numbers are drilled #29, 0.136 in.
    ['#8-32 UNC', 'A574', '#8-36 UNF', '#8-32 UNC'],
  ] as const)('does not take an %s screw, however close the drills are', (thread, grade, other, key) => {
    const made = { ...M5, thread, grade }, tapped = { ...made, fit: 'tapped' as const };
    const assembly = carrying(acceptAll(proposeStandardParts(stacked(tapped, made, [10], 12), rebuilt)), 1);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    expect(row(assembly, 'bolt:')!.figures!.rows.map(item => item.name)).toContain('Base: thread stripping');

    const crossed = retapped(assembly, { ...tapped, thread: other });
    const joint = row(crossed, 'joint:')!;
    expect(joint.state).toBe('fail');
    expect(joint.why).toContain(`Base has a hole threaded for ${other}`);
    const bolt = row(crossed, 'bolt:')!;
    expect(bolt.state).not.toBe('pass');
    expect(bolt.figures!.rows.map(item => item.name)).not.toContain('Base: thread stripping');

    const fixed = acceptAll(proposeThreadChange(crossed, [jointsOf(crossed, sharedView, rebuilt)[0].id], key, sharedView, rebuilt));
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('still lets a screw through a clearance hole of its size, whatever the pitch', () => {
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, thread: 'M8x1.25' }), rebuilt));
    expect(row(retapped(assembly, { ...M5, thread: 'M8x1' }), 'joint:')).toMatchObject({ state: 'pass' });
  });
});

describe('a hole threaded with the Thread feature', () => {
  /** The design with one plate's hole drilled by hand and given a thread of its own. */
  const cut = (assembly: AssemblyDocument, name: string, diameterMm: number, designation: string, lengthMm: number | null = null, fromFarEnd = false): AssemblyDocument => {
    const drilled = typed(assembly, name, diameterMm), { diameterMm: majorMm, pitchMm } = threadSize(designation)!;
    return { ...drilled, parts: drilled.parts.map(part => part.name !== name ? part
      : add(part, 'thread', { face: { featureId: part.features.find(item => item.kind === 'hole')!.id, face: 'wall' }, designation, diameterMm: majorMm, pitchMm, lengthMm, ...fromFarEnd && { fromFarEnd } })) };
  };
  const threadsOf = (assembly: AssemblyDocument) => assembly.parts.flatMap(part => part.features).flatMap(item => item.kind === 'thread' ? [item.designation] : []);
  const M8: ScrewHoleStandard = { ...M5, thread: 'M8x1.25' };
  const built = (assembly: AssemblyDocument) => assembly.parts.filter(part => !isStandardPart(part)).map(part => evaluate(part).failure);

  it('gets the screw of its own pitch, not the coarse one its drill is near', () => {
    // ISO 261: M8x1 is fine; its 7 mm drill is 0.2 mm over the 6.8 mm one of M8.
    const assembly = acceptAll(proposeStandardParts(typed(cut(stacked(M8, M8, [10], 12), 'Base', 7, 'M8x1'), 'Top', 9), rebuilt));
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint).toMatchObject({ thread: 'M8x1', nuts: [], tap: { partName: 'Base' } });
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('fails a screw of another pitch, and a change of size cuts the thread again', () => {
    const placed = acceptAll(proposeStandardParts(stacked({ ...M8, fit: 'tapped' }, M8, [10], 12), rebuilt));
    const crossed = cut(placed, 'Base', 7, 'M8x1');
    expect(row(crossed, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('Base has a hole threaded for M8x1') });
    const bolt = row(carrying(crossed, 1), 'bolt:')!;
    expect(bolt.state).not.toBe('pass');
    expect(bolt.figures!.rows.map(item => item.name)).not.toContain('Base: thread stripping');
    const [{ id }] = jointsOf(crossed, sharedView, rebuilt);
    for (const [size, designation] of [['M8', 'M8x1.25'], ['M6', 'M6x1']]) {
      const fixed = acceptAll(proposeThreadChange(crossed, [id], size, sharedView, rebuilt));
      expect(threadsOf(fixed)).toEqual([designation]);
      expect(built(fixed)).toEqual([null, null]);
      expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
    }
  });

  it('takes the thread off a hole the screw has to pass', () => {
    const placed = acceptAll(proposeStandardParts(stacked({ ...M5, fit: 'tapped' }, M5), rebuilt));
    const jammed = cut(placed, 'Top', 4.2, 'M5x0.8');
    expect(row(jammed, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('Top has a threaded Ø4.2 mm hole') });
    const fixed = acceptAll(proposeThreadChange(jammed, [jointsOf(jammed, sharedView, rebuilt)[0].id], 'M5', sharedView, rebuilt));
    expect(threadsOf(fixed)).toEqual([]);
    expect(built(fixed)).toEqual([null, null]);
    expect(row(fixed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('counts only the length that is threaded against stripping', () => {
    const engaged = (lengthMm: number | null) => row(carrying(acceptAll(proposeStandardParts(typed(cut(stacked(M8, M8, [10], 12), 'Base', 6.8, 'M8x1.25', lengthMm), 'Top', 9), rebuilt)), 1), 'bolt:')!
      .figures!.rows.find(item => item.name === 'Base: thread stripping')!.note;
    expect(engaged(3)).toContain(', 3 mm of thread engaged');
    expect(engaged(null)).not.toContain(', 3 mm of thread engaged');
  });

  it.each([
    // Under a 1.6 mm washer (ISO 7089), M8 x 25 goes 11.4 mm into the second of two 12 mm plates and M8 x 30 goes 8.4 mm into
    // the second of two 20 mm ones. A 3 mm thread starts at the higher end of its hole, or at the lower one from its far end.
    ['Base', false, 12, 25, 3], ['Base', true, 12, 25, 2.4], ['Base', true, 20, 30, 0],
    ['Top', true, 12, 25, 3], ['Top', false, 12, 25, 2.4], ['Top', false, 20, 30, 0],
  ] as const)('engages the thread in %s (from its far end: %s) of %s mm only where an M8 x %s reaches it: %s mm', (name, fromFarEnd, thickMm, lengthMm, engagedMm) => {
    const tapped: ScrewHoleStandard = { ...M8, fit: 'tapped' };
    const placed = acceptAll(proposeStandardParts(name === 'Base' ? stacked(tapped, M8, [10], thickMm) : stacked(M8, tapped, [10], thickMm), rebuilt));
    expect(jointsOf(placed, sharedView, rebuilt)[0].item.lengthMm).toBe(lengthMm);
    const bolt = row(carrying(cut(placed, name, 6.8, 'M8x1.25', 3, fromFarEnd), 1), 'bolt:')!;
    const strip = bolt.figures!.rows.find(item => item.name === `${name}: thread stripping`)!;
    expect(strip.note).toContain(`, ${engagedMm} mm of thread engaged`);
    if (!engagedMm) expect(bolt.state).toBe('fail');
  });

  it.each(['Base', 'Top'])('picks a screw that reaches into a thread at the far end of %s', name => {
    const other = name === 'Base' ? 'Top' : 'Base';
    const made = typed(cut(stacked(M8, M8, [10], 20), name, 6.8, 'M8x1.25', 12, name === 'Base'), other, 9);
    const reached = (assembly: AssemblyDocument) => {
      const [joint] = jointsOf(assembly, sharedView, rebuilt);
      expect(joint.tap).toMatchObject({ partName: name });
      // 20 mm of plate, its washer and the 8 mm that are not threaded come first; half a diameter has to engage.
      return joint.item.lengthMm! - 20 - joint.washers[0].item.lengthMm! - 8;
    };
    const placed = acceptAll(proposeStandardParts(made, rebuilt));
    expect(reached(placed)).toBeGreaterThanOrEqual(4);
    const changed = acceptAll(proposeThreadChange(placed, [jointsOf(placed, sharedView, rebuilt)[0].id], 'M6', sharedView, rebuilt));
    expect(reached(changed)).toBeGreaterThanOrEqual(3);
  });

  it('does not count an ear a short thread never reaches as threaded, nor offer one size for both', () => {
    const { part, y } = hinge({ ...M5, fit: 'tapped' }), inner = tongue(y);
    const bare = typed({ ...newAssembly('Hinge'), parts: [part, inner], instances: [place(part, 'fork', true), place(inner, 'tongue')] }, 'U-hinge', 4.2);
    const through = acceptAll(proposeStandardParts(cut(bare, 'U-hinge', 4.2, 'M5x0.8'), rebuilt));
    expect(row(through, 'joint:')).toMatchObject({ state: 'pass' });
    // 4 mm of thread is the whole of one ear.
    const short = acceptAll(proposeStandardParts(cut(bare, 'U-hinge', 4.2, 'M5x0.8', 4), rebuilt));
    const [joint] = jointsOf(short, sharedView, rebuilt), ears = joint.holes.filter(hole => hole.partName === 'U-hinge');
    expect(ears.map(hole => [Boolean(hole.threads), hole.role]).sort()).toEqual([[false, 'clearance'], [true, 'tapped']]);
    const check = row(short, 'joint:')!;
    expect(check).toMatchObject({ state: 'fail', fix: expect.stringContaining('drill them as separate holes') });
    expect(check.remedies ?? []).toEqual([]);
    expect(() => proposeThreadChange(short, [joint.id], 'M5', sharedView, rebuilt)).toThrow('threaded in one place');
  });

  it('reads a thread from each end of a U-hinge as both ears threaded', () => {
    const { part, y } = hinge({ ...M5, fit: 'tapped' }), inner = tongue(y);
    const bare: AssemblyDocument = { ...newAssembly('Hinge'), parts: [part, inner], instances: [place(part, 'fork', true), place(inner, 'tongue')] };
    const both = cut(cut(bare, 'U-hinge', 4.2, 'M5x0.8', 4), 'U-hinge', 4.2, 'M5x0.8', 4, true);
    const assembly = acceptAll(proposeStandardParts(both, rebuilt)), [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    const changed = acceptAll(proposeThreadChange(assembly, [joint.id], 'M4', sharedView, rebuilt));
    expect(threadsOf(changed)).toEqual(['M4x0.7', 'M4x0.7']);
    expect(row(changed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  // The screw enters Base by its higher end and Top by its lower one, whichever thread was added first.
  it.each([['Base', false], ['Base', true], ['Top', false], ['Top', true]] as const)('engages the near one of two threads in a 20 mm %s, added from its far end first: %s', (name, farFirst) => {
    const other = name === 'Base' ? 'Top' : 'Base';
    const twice = cut(cut(stacked(M8, M8, [10], 20), name, 6.8, 'M8x1.25', 5, farFirst), name, 6.8, 'M8x1.25', 5, !farFirst);
    const placed = acceptAll(proposeStandardParts(typed(twice, other, 9), rebuilt)), [joint] = jointsOf(placed, sharedView, rebuilt);
    // 20 mm of plate and a 1.6 mm washer (ISO 7089), then half a diameter: 25.6 mm, with 15 mm to go before the far thread.
    const lengthMm = joint.item.lengthMm!;
    expect(lengthMm).toBeGreaterThanOrEqual(25.6);
    expect(lengthMm).toBeLessThanOrEqual(41.6);
    const engagedMm = 5 + Math.max(0, lengthMm - 21.6 - 15);
    expect(row(carrying(placed, 1), 'bolt:')!.figures!.rows.find(item => item.name === `${name}: thread stripping`)!.note).toContain(`, ${Number(engagedMm.toFixed(2))} mm of thread engaged`);
  });

  it('counts thread that two features share once, and fails a second thread of another pitch', () => {
    const made = (second: string) => typed(cut(cut(stacked(M8, M8, [10], 12), 'Base', 7, 'M8x1.25', 8), 'Base', 7, second, 8, true), 'Top', 9);
    const placed = acceptAll(proposeStandardParts(made('M8x1.25'), rebuilt)), [joint] = jointsOf(placed, sharedView, rebuilt);
    // Both are 8 mm long in a 12 mm hole, so it is threaded all the way: the shank left past Top and its washer engages.
    const note = row(carrying(placed, 1), 'bolt:')!.figures!.rows.find(item => item.name === 'Base: thread stripping')!.note;
    expect(note).toContain(`, ${Number((joint.item.lengthMm! - 13.6).toFixed(2))} mm of thread engaged`);
    const crossed = acceptAll(proposeStandardParts(made('M8x1'), rebuilt));
    expect(row(crossed, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('Base has a hole threaded for M8') });
  });

  it('quotes one hole with two threads once, as the sheet does', () => {
    const part = cut(cut(stacked(M5), 'Base', 4.2, 'M5x0.8', 2), 'Base', 4.2, 'M5x0.8', 2, true).parts.find(item => item.name === 'Base')!;
    const sheet = planDimensions({ geometry: evaluate(part).drawing!, features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text);
    expect(sheet).toHaveLength(1);
    expect(holeCallouts(part, 'mm')).toEqual(sheet);
  });

  it('is quoted in the review as the sheet calls it out, one threaded hole of a pattern apart from the rest', () => {
    const part = cut(stacked(M5), 'Base', 4.2, 'M5x0.8', 4).parts.find(item => item.name === 'Base')!;
    const patterned = add(part, 'pattern', { sources: [part.features.find(item => item.kind === 'hole')!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } });
    const sheet = planDimensions({ geometry: evaluate(patterned).drawing!, features: patterned.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text);
    expect(sheet).toContain('M5×0.8 × 4 THREAD, Ø4.2 THRU');
    expect(holeCallouts(patterned, 'mm').sort()).toEqual(sheet.sort());
  });
});

describe('a joint whose size has no nut in the library', () => {
  it('says to remove the nut, and offers no review that cannot be made', () => {
    const assembly = acceptAll(proposeStandardParts(stacked({ ...M5, thread: 'M8x1' }), rebuilt));
    const [joint] = jointsOf(assembly, sharedView, rebuilt);
    expect(joint.nuts).toEqual([]);
    const nut = libraryPartDocument('iso4032-m8-8');
    const bolted = {
      ...assembly, parts: [...assembly.parts, nut],
      instances: [...assembly.instances.map(item => ({ ...item, metadata: {} })), { ...place(nut, 'nut'), positionMm: [10, 10, -6.8] as Vec3 }],
    };
    const check = row(bolted, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain('is M8, not M8x1');
    expect(check.remedies).toEqual([]);
    expect(check.fix).toMatch(/^Remove .*, since the library has no M8x1 nut, or change the screw/);
    // The other way out it names can be made.
    expect(row(acceptAll(proposeThreadChange(bolted, [joint.id], 'M8', sharedView, rebuilt)), 'joint:')).toMatchObject({ state: 'pass' });
  });
});

describe('the drawing callouts a review quotes', () => {
  const quoted = (fit: ScrewHoleStandard['fit']) => {
    const made = stacked({ ...M5, fit }, M5);
    const patterned = made.parts.map(part => add(part, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } }));
    const instances = made.instances.map((instance, i) => ({ ...instance, reference: referenceTo(patterned[i]) }));
    const assembly = acceptAll(proposeStandardParts({ ...made, parts: patterned, instances }, rebuilt));
    const proposed = proposeThreadChange(assembly, [jointsOf(assembly, sharedView, rebuilt)[0].id], 'M6', sharedView, rebuilt);
    const sheet = (document: AssemblyDocument) => {
      const part = document.parts.find(item => item.name === 'Base')!;
      return planDimensions({ geometry: evaluate(part).drawing!, features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text).join(', ');
    };
    const said = describeProposal(proposed, pendingProposals(proposed)[0], 'mm').flatMap(line => line.detail ?? []).map(line => line.text);
    return { said, before: sheet(assembly), after: sheet(acceptAll(proposed)) };
  };

  it.each([['tapped', '4× M5×0.8 THRU', '4× M6×1 THRU'], ['normal', '4× Ø5.5 THRU', '4× Ø6.6 THRU']] as const)('are those of the sheet, for a pattern of %s holes', (fit, before, after) => {
    const review = quoted(fit);
    expect([review.before, review.after]).toEqual([before, after]);
    expect(review.said).toContain(`Its drawing: hole callout ${before} becomes ${after} (mm)`);
  });
});

describe('a screw with no published strength', () => {
  const tapping: ScrewHoleStandard = { component: 'screw', type: 'self-tapping', thread: 'ST4.2', lengthMm: null, grade: 'tapping', fit: 'pilot' };
  /** A Ø4.5 plate screwed down onto a piloted one. */
  function screwedDown(): AssemblyDocument {
    const assembly = stacked(tapping), [base, top] = assembly.parts;
    const open = { ...top, features: top.features.map(feature => {
      if (feature.kind !== 'hole') return feature;
      const { standard: _, ...plain } = feature;
      return { ...plain, diameterMm: 4.5 };
    }) } as PartDocument;
    return acceptAll(proposeStandardParts({ ...assembly, parts: [base, open] }, rebuilt));
  }

  it('is reported not checked, with the parts still without a material', () => {
    const assembly = screwedDown();
    const bolt = row({ ...assembly, brief: carrying(assembly, 5).brief }, 'bolt:')!;
    expect(bolt.state).toBe('not-checked');
    expect(bolt.title).toContain('ST4.2');
    expect(bolt.why).toContain('has no published strength');
    expect(bolt.why).not.toContain('could not run');
  });

  it('says which hole to resize where it does not fit, and offers no review that cannot be made', () => {
    const assembly = screwedDown();
    const wide = { ...assembly, parts: assembly.parts.map(part => part.name !== 'Top' ? part : {
      ...part, features: part.features.map(feature => feature.kind === 'hole' ? { ...feature, diameterMm: 6 } : feature),
    }) } as AssemblyDocument;
    const joint = row(wide, 'joint:')!;
    expect(joint.state).toBe('fail');
    expect(joint.remedies ?? []).toEqual([]);
    expect(joint.fix).toBe('Open Top and make its hole Ø4.2 mm for ST4.2 to pass through. Then add fasteners again.');
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('does not stop Size fasteners, which records the load and says it is not checked', () => {
    const [review] = pendingProposals(proposeFastenerSizing(carrying(screwedDown(), 5), rebuilt));
    expect(review.title).toMatch(/not checked, no published strength$/);
    expect(review.rationale.join(' ')).toMatch(/Not checked, no published strength: ST4\.2/);
    expect(review.changes).toHaveLength(1);
  });
});

describe('what a screw does not hold', () => {
  it('counts only the planes its shank crosses, with a short screw from each side of a clevis', () => {
    const { part, y } = hinge(M5), inner = screwHole(outline('Tongue', 'XZ', [[4, 6], [16, 6], [16, 20], [4, 20]], 10), [1, 0, 0], [16, y, 14], { ...M5, fit: 'tapped' });
    const screw = itemById('iso4762-m5x8-8.8')!, library = libraryPartDocument(screw.itemId);
    // Each head sits on the outside of its ear, 8 mm of shank through the 4 mm ear and 4 mm into the tongue.
    const turned = (id: string, x: number, turn: number) => ({ ...place(library, id), positionMm: [x, y, 14] as Vec3, rotationRad: [0, turn, 0] as Vec3 });
    const assembly: AssemblyDocument = {
      ...newAssembly('Two screws'), parts: [part, inner, library],
      instances: [place(part, 'fork', true), place(inner, 'tongue'), turned('right', 20, Math.PI / 2), turned('left', 0, -Math.PI / 2)],
    };
    const joints = jointsOf(assembly, sharedView, rebuilt);
    expect(joints.map(joint => [joint.id, joint.holes.map(hole => hole.instanceId).sort()])).toEqual([['right', ['fork', 'tongue']], ['left', ['fork', 'tongue']]]);
    // 5 kN with the factor of 2 is over the 6.8 kN of one plane, though two planes would carry it.
    for (const id of ['right', 'left']) {
      const loaded = setDemand(assembly, id, { shearN: 5000, safetyFactor: 2 });
      expect(row(loaded, `rating:${id}`)).toMatchObject({ state: 'fail' });
      expect(row(setShearPlane(loaded, id, { count: 2, through: 'threads' }), `rating:${id}`)!.caution).toBe('Set to 2 shear planes; the joint shows 1.');
    }
  });

  it('leaves an access hole in a cover out of the joint under it', () => {
    const plates = stacked(M5), blank = outline('Cover', 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 5);
    const top = evaluate(blank).solid!.faces.find(face => face.normal?.[2] === 1)!;
    const cover = add(blank, 'hole', { face: top.ref, at: [10, 10], diameterMm: 12, depthMm: null });
    const covered = { ...plates, parts: [...plates.parts, cover], instances: [...plates.instances, { ...place(cover, 'cover'), positionMm: [0, 0, 10] as Vec3 }] };
    const placed = acceptAll(proposeStandardParts(covered, rebuilt));
    const forgotten = { ...placed, instances: placed.instances.map(instance => ({ ...instance, metadata: {} })) };
    for (const assembly of [placed, forgotten]) {
      const [joint] = jointsOf(assembly, sharedView, rebuilt);
      expect(joint.holes.map(hole => hole.instanceId)).toEqual(['base', 'top']);
      // The washer lies on the plate under the cover, 10 mm up, not over the opening at 15 mm.
      expect(joint.washers[0].instance.positionMm[2]).toBe(10);
      expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
      const changed = acceptAll(proposeThreadChange(assembly, [joint.id], 'M6', sharedView, rebuilt));
      expect(changed.parts.find(part => part.name === 'Cover')!.features.at(-1)).toMatchObject({ diameterMm: 12 });
    }
  });
});

describe('several screws of one part', () => {
  it('changes every screw of a patterned hole together, since the hole is one feature', () => {
    const made = stacked(M5);
    const patterned = made.parts.map(part => add(part, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } }));
    const instances = made.instances.map((instance, i) => ({ ...instance, reference: referenceTo(patterned[i]) }));
    const assembly = acceptAll(proposeStandardParts({ ...made, parts: patterned, instances }, rebuilt));
    const joints = jointsOf(assembly, sharedView, rebuilt);
    expect(joints).toHaveLength(4);
    const proposed = proposeThreadChange(assembly, [joints[2].id], 'M6', sharedView, rebuilt);
    expect(pendingProposals(proposed)[0].title).toMatch(/^Change 4 screws from M5 to M6/);
    const changed = jointsOf(acceptAll(proposed), sharedView, rebuilt);
    expect(changed.map(joint => [joint.thread, joint.holes.map(hole => hole.diameterMm)])).toEqual(Array(4).fill(['M6', [6.6, 6.6]]));
    expect(changed.flatMap(misfits)).toEqual([]);
  });

  it('keeps the warning of every line when one review places the same screw on several', () => {
    const assembly = stacked(M5, M5, [10, 50]);
    const top = assembly.parts[1], second = top.features.at(-1)!.id;
    const mixed = { ...top, features: top.features.map(feature => feature.id === second ? { ...feature, diameterMm: 6.6, standard: { ...M5, thread: 'M6x1' } } : feature) } as PartDocument;
    const [screws] = pendingProposals(proposeStandardParts({ ...assembly, parts: [assembly.parts[0], mixed] }, rebuilt));
    expect(screws.title).toMatch(/^2 × M5/);
    expect(screws.rationale.join(' ')).toContain('so it does not follow M6 in Top');
  });
});

describe('a screw modeled as its own part, placed in an assembly', () => {
  it('is bought, and can be checked like one from the library', () => {
    const screw = newFastenerPart(firstScrew);
    const assembly: AssemblyDocument = { ...newAssembly('Loose screw'), parts: [screw], instances: [place(screw, 'screw', true)] };
    const bom = billOfMaterials(assembly);
    expect(bom.lines[0]).toMatchObject({ kind: 'standard', made: null });
    expect(bomCsv(bom).split('\r\n')[1]).toContain(',buy,');
    expect(standardInstances(assembly).map(entry => entry.item?.itemId)).toEqual(['iso4762-m5x16-8.8']);
    // The library's mass of an M5 × 16, as for the same screw placed from it.
    expect(massRollUp(assembly, rebuilt)).toMatchObject({ missing: [], counted: 1 });
    expect(massRollUp(assembly, rebuilt).massKg).toBeCloseTo(0.00345, 9);
    expect(massRollUp(assembly, () => null).unbuilt).toEqual([screw.name]);
    expect(analysisRefusal(screw)).toMatch(/not analyzed/);
    expect(designNeeds(assembly, [])).toMatchObject({ custom: [], standard: [{ quantity: 1 }] });
  });
});

/** An M5 socket head in a counterbore, and a countersunk screw in a countersink. */
const BORED: ScrewHoleStandard = { ...M5, seat: 'counterbore' };
const SUNK: ScrewHoleStandard = { component: 'screw', type: 'countersunk', thread: 'M5x0.8', lengthMm: null, grade: '8.8' as const, fit: 'normal', seat: 'countersink' };
const PLAIN_SUNK: ScrewHoleStandard = { component: 'screw', type: 'countersunk', thread: 'M5x0.8', lengthMm: null, grade: '10.9', fit: 'normal' };
const fastenedStack = (lower: ScrewHoleStandard, upper: ScrewHoleStandard) => acceptAll(proposeStandardParts(stacked(lower, upper, [10], 10), rebuilt));
const jointOf = (assembly: AssemblyDocument) => jointsOf(assembly, sharedView, rebuilt)[0];

/** The design with its screws, washers and nuts removed. */
const withoutHardware = (assembly: AssemblyDocument): AssemblyDocument => {
  const made = new Set(assembly.parts.filter(part => !isStandardPart(part) && part.source.kind !== 'library').map(part => part.versionId));
  const instances = assembly.instances.filter(item => made.has(item.reference.versionId)), kept = new Set(instances.map(item => item.id));
  return { ...assembly, instances, mates: assembly.mates.filter(mate => mate.ends.every(end => kept.has(end.instanceId))), proposals: [] };
};

describe('a counterbored hole', () => {
  it('takes its screw on the floor of the counterbore, with no washer, and passes', () => {
    const assembly = fastenedStack(M5, BORED), joint = jointOf(assembly);
    expect([joint.washers.length, joint.nuts.length]).toEqual([0, 1]);
    // The counterbore is 5.4 mm deep (DIN 974-1) in the top plate, whose face is at 20.
    expect(joint.screw.positionMm[2]).toBeCloseTo(14.6, 6);
    // 4.6 mm of the top plate, 10 mm of the lower one and the 4.7 mm nut.
    expect(joint.item.lengthMm).toBeGreaterThanOrEqual(19.3);
    expect(misfits(joint)).toEqual([]);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('calls the counterbore out on the drawing, and in the same words where a change reviews it', () => {
    const top = stacked(M5, BORED, [10], 10).parts[1];
    expect(holeCallouts(top, 'mm')).toEqual(['Ø5.5 THRU, CBORE Ø10 × 5.4 DEEP']);
    const texts = planDimensions({ geometry: evaluate(top).drawing!, features: top.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text);
    expect(texts).toEqual(['Ø5.5 THRU, CBORE Ø10 × 5.4 DEEP']);
  });

  it('is called out once on the sheet, on every copy of a pattern and only on the ear it is in', () => {
    const plan = (part: PartDocument) => planDimensions({ geometry: evaluate(part).drawing!, features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });
    const along = (part: PartDocument) => plan(part).dimensions.filter(item => item.axis === 2).map(item => item.valueMm);
    const [, top] = stacked(M5, BORED, [10], 10).parts, [, sunk] = stacked(M5, SUNK, [10], 10).parts;
    // The plate's thickness is the only height: the callout gives the depth of the seat.
    expect([along(top), along(sunk)]).toEqual([[10], [10]]);
    expect([plan(top).findings, plan(sunk).findings]).toEqual([[], []]);
    for (const part of [top, sunk]) {
      const four = add(part, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 4 } });
      expect(plan(four).callouts.map(item => item.text)).toEqual(holeCallouts(four, 'mm'));
      expect(plan(four).callouts[0].text).toMatch(/^4× Ø5.5 THRU, C/);
      expect(plan(four).findings).toEqual([]);
    }
    const { part: fork } = hinge(SUNK);
    expect(plan(fork).callouts.map(item => item.text).sort()).toEqual(['Ø5.5 THRU', 'Ø5.5 THRU, CSK Ø11.2 × 90°']);
  });

  it('fails while the screw and washer stay where the plain hole had them, until they are placed again', () => {
    const bored = withHoles(fastenedStack(M5, M5), 'Top', feature => ({ ...feature, standard: BORED }));
    // The floor is 5.4 mm down (DIN 974-1); the washer and the head on it are still on the face.
    const check = row(bored, 'joint:')!;
    expect(check).toMatchObject({ state: 'fail', why: expect.stringContaining('5.4 mm too high') });
    const { screw, washers, nuts } = jointOf(bored);
    for (const { name } of [screw, washers[0].instance, nuts[0].instance]) expect(check.fix).toContain(name);
    const again = acceptAll(proposeStandardParts(withoutHardware(bored), rebuilt));
    expect(row(again, 'joint:')).toMatchObject({ state: 'pass' });
    // A change of size puts the head on the new floor, 6.4 mm down, on its 1.6 mm washer (ISO 7089).
    const changed = acceptAll(proposeThreadChange(bored, [screw.id], 'M6', sharedView, rebuilt));
    expect(jointOf(changed).screw.positionMm[2]).toBeCloseTo(15.2, 6);
    expect(misfits(jointOf(changed)).map(item => item.text).join(' ')).not.toContain('does not sit');
  });

  it.each([[[10, 50]], [[50, 10]]])('keeps its screw apart from the same screw in a plain hole, drilled at %j', at => {
    const thirty = (standard: ScrewHoleStandard) => ({ ...standard, lengthMm: 30 });
    const made = stacked(M5, thirty(M5), at, 10), [base, top] = made.parts, bored = top.features.at(-1)!.id;
    const mixed = { ...top, features: top.features.map(feature => feature.id === bored ? { ...feature, standard: thirty(BORED) } : feature) } as PartDocument;
    const joints = jointsOf(acceptAll(proposeStandardParts({ ...made, parts: [base, mixed] }, rebuilt)), sharedView, rebuilt);
    const seen = joints.map(({ screw, washers, item }) => [screw.positionMm[0], Number(screw.positionMm[2].toFixed(3)), washers.length, item.lengthMm]);
    // Under a 1 mm washer on the face at 20, and bare on the counterbore floor at 14.6.
    expect(seen.sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([[at[0], 21, 1, 30], [at[1], 14.6, 0, 30]].sort((a, b) => a[0] - b[0]));
    expect(joints.flatMap(misfits)).toEqual([]);
  });

  it('moves the screw down with the floor when the size changes', () => {
    const assembly = fastenedStack(M5, BORED);
    const changed = acceptAll(proposeThreadChange(assembly, [jointOf(assembly).id], 'M6', sharedView, rebuilt)), joint = jointOf(changed);
    expect(joint).toMatchObject({ thread: 'M6' });
    expect(joint.washers).toHaveLength(0);
    // The M6 counterbore is 6.4 mm deep.
    expect(joint.screw.positionMm[2]).toBeCloseTo(13.6, 6);
    expect(row(changed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('refuses a size no counterbore is listed for rather than dropping the counterbore', () => {
    const assembly = fastenedStack(M5, BORED);
    expect(() => proposeThreadChange(assembly, [jointOf(assembly).id], 'M2', sharedView, rebuilt)).toThrow(/M2/);
  });
});

/** The part with a plane `offsetMm` from another, or from a face. */
const withPlane = (part: PartDocument, from: PlaneBase, offsetMm: number): PartDocument =>
  ({ ...part, features: [...part.features, { id: 'middle', kind: 'plane', name: 'Middle', metadata: {}, definition: { kind: 'offset', from, offsetMm } }] });
/** The part with its last hole mirrored to the far face, about a plane halfway through its 10 mm. */
const mirrored = (part: PartDocument, from: 'datum' | 'face' = 'datum'): PartDocument => {
  const hole = part.features.at(-1)! as PartFeature & { kind: 'hole' };
  const base = from === 'face' ? { kind: 'face' as const, face: hole.face } : { kind: 'plane' as const, planeId: part.datumPlanes.find(item => item.plane === 'XY')!.id };
  const halved = withPlane(part, base, from === 'face' ? -5 : 5);
  return add(halved, 'pattern', { sources: [hole.id], layout: { kind: 'mirror', about: { kind: 'plane', planeId: 'middle' } } });
};
/** Two 10 mm plates with the given parts in place of the plain ones. */
const swapped = (assembly: AssemblyDocument, parts: PartDocument[]): AssemblyDocument =>
  ({ ...assembly, parts, instances: assembly.instances.map((instance, i) => ({ ...instance, reference: referenceTo(parts[i]) })) });
const callouts = (part: PartDocument) => planDimensions({ geometry: evaluate(part).drawing!, features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });

describe('a nut over a countersink', () => {
  /** Two cover plates back to back, each countersunk on its outer face. */
  const covers = () => {
    const made = stacked(M5, SUNK, [10], 10), blank = outline('Base', 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 10);
    return swapped(made, [screwHole(blank, [0, 0, -1], [10, 10, 0], SUNK), made.parts[1]]);
  };

  it('fails the joint and the bolt check, is said when it is placed, and passes once that end is plain', () => {
    const proposed = proposeStandardParts(covers(), rebuilt), assembly = acceptAll(proposed);
    expect(pendingProposals(proposed)[0].rationale.join(' ')).toContain('covers only the mouth of the countersink in Base');
    // An M5 nut is 8 mm across flats (ISO 4032) and the countersink 11.2 mm across (ISO 10642).
    const check = row(assembly, 'joint:')!;
    expect(check).toMatchObject({ state: 'fail', why: expect.stringContaining('no flat face to bear on'), fix: "Open Base and set its hole's type to Clearance." });
    const bolt = row(carrying(assembly, 1), 'bolt:')!;
    expect(bolt).toMatchObject({ state: 'fail', fix: expect.stringContaining('Open Base') });
    expect(bolt.figures!.rows.map(item => item.name)).toContain('Base under the nut: nothing to press on');

    const plain = withHoles(assembly, 'Base', feature => ({ ...feature, standard: { ...SUNK, seat: undefined } }));
    expect(row(plain, 'joint:')).toMatchObject({ state: 'pass' });
    expect(row(carrying(plain, 1), 'bolt:')!.figures!.rows.map(item => item.name)).toContain('Base under the nut: crushing');
  });
});

describe('a nut over a countersink cut by the same hole as the one under the head', () => {
  it('is not told to make the hole of a mirrored U-hinge plain, and passes once the mirror is gone', () => {
    const { part, y } = hinge(SUNK), yz = part.datumPlanes.find(item => item.plane === 'YZ')!.id, halved = withPlane(part, { kind: 'plane', planeId: yz }, 10);
    const both = add(halved, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'mirror', about: { kind: 'plane', planeId: 'middle' } } });
    const assembled = (fork: PartDocument): AssemblyDocument => {
      const inner = tongue(y);
      return { ...newAssembly('Hinge'), parts: [fork, inner], instances: [place(fork, 'fork', true), place(inner, 'tongue')] };
    };
    const proposed = proposeStandardParts(assembled(both), rebuilt), assembly = acceptAll(proposed), check = row(assembly, 'joint:')!;
    expect(check).toMatchObject({ state: 'fail', why: expect.stringContaining('no flat face to bear on') });
    for (const said of [check.fix, row(carrying(assembly, 1), 'bolt:')!.fix, pendingProposals(proposed)[0].rationale.join(' ')]) {
      expect(said).toContain('remove the mirror or pattern');
      expect(said).not.toContain('Clearance');
    }
    expect(row(acceptAll(proposeStandardParts(assembled(part), rebuilt)), 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('asks for a separate part where both plates are copies of one', () => {
    const made = stacked(M5, SUNK, [10], 10), cover = made.parts[1];
    const assembly: AssemblyDocument = { ...made, parts: [cover], instances: [{ ...place(cover, 'under', true), name: 'Under', rotationRad: [Math.PI, 0, 0], positionMm: [0, 20, 10] }, { ...place(cover, 'over'), name: 'Over', positionMm: [0, 0, 10] }] };
    const { fix } = row(acceptAll(proposeStandardParts(assembly, rebuilt)), 'joint:')!;
    expect(fix).toContain('Under is another copy of the part under the head');
    expect(fix).not.toContain("type to Clearance");
  });
});

describe('a nut in a counterbore', () => {
  const blank = (name: string) => outline(name, 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 10);
  /** A plate drilled from below, so a seat of its hole opens on the far face. */
  const fromBelow = (standard: ScrewHoleStandard) => screwHole(blank('Base'), [0, 0, -1], [10, 10, 0], standard);

  it('fails while the nut stays on the face a counterbore was cut into, and a change of size puts it on the floor', () => {
    const made = stacked(M5, M5, [10], 10), placed = acceptAll(proposeStandardParts(swapped(made, [fromBelow(M5), made.parts[1]]), rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const bored = withHoles(placed, 'Base', feature => ({ ...feature, standard: BORED })), { id, nuts } = jointOf(bored);
    // 5.4 mm deep for M5 and 6.4 mm for M6 (DIN 974-1); the M6 nut is 5.2 mm high (ISO 4032).
    expect(row(bored, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('5.4 mm off the floor'), fix: expect.stringContaining(nuts[0].instance.name) });
    const bolt = row(carrying(bored, 1), 'bolt:')!;
    expect(bolt.state).toBe('fail');
    expect(bolt.figures!.rows.map(item => item.name)).toContain('Base under the nut: nothing to press on');
    expect(row(acceptAll(proposeStandardParts(withoutHardware(bored), rebuilt)), 'joint:')).toMatchObject({ state: 'pass' });
    expect(jointOf(acceptAll(proposeThreadChange(bored, [id], 'M6', sharedView, rebuilt))).nuts[0].instance.positionMm[2]).toBeCloseTo(1.2, 6);
  });

  it.each(['M4x0.7', 'M6x1', 'M8x1.25'])('is not judged by a %s counterbore that another plate covers, on either side', thread => {
    const plain: ScrewHoleStandard = { ...M5, thread }, bored: ScrewHoleStandard = { ...plain, seat: 'counterbore' };
    const covered = acceptAll(proposeStandardParts(stacked(bored, plain, [10], 10), rebuilt));
    // The washer (ISO 7089) is wider than the counterbore (DIN 974-1), but it is on the plate above.
    expect(jointOf(covered).washers).toHaveLength(1);
    expect(misfits(jointOf(covered))).toEqual([]);
    expect(row(covered, 'joint:')).toMatchObject({ state: 'pass' });
    const made = stacked(plain, plain, [10], 10), facing = acceptAll(proposeStandardParts(swapped(made, [made.parts[0], { ...fromBelow(bored), name: 'Top' }]), rebuilt));
    expect(jointOf(facing).nuts[0].instance.positionMm[2]).toBeLessThan(0);
    expect(misfits(jointOf(facing))).toEqual([]);
    expect(row(facing, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('fails while the nut is left behind by a wall that moved away from it, and a change of size puts it on the floor again', () => {
    const made = stacked(M5, BORED, [10], 10), placed = acceptAll(proposeStandardParts(swapped(made, [fromBelow(BORED), made.parts[1]]), rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const away: AssemblyDocument = { ...placed, instances: placed.instances.map(item => item.id === 'base' ? { ...item, positionMm: [0, 0, -6] } : item) };
    expect(row(away, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining(`${jointOf(placed).nuts[0].instance.name} does not sit in the counterbore in Base`) });
    expect(row(carrying(away, 1), 'bolt:')!.figures!.rows.map(item => item.name)).toContain('Base under the nut: nothing to press on');
    // The M6 floor is 6.4 mm up (DIN 974-1) from the lower face at -6, and the nut 5.2 mm high (ISO 4032).
    const changed = acceptAll(proposeThreadChange(away, [jointOf(away).id], 'M6', sharedView, rebuilt));
    expect(jointOf(changed).nuts[0].instance.positionMm[2]).toBeCloseTo(-4.8, 6);
  });

  it.each([['Top', 'head'], ['Base', 'nut']] as const)('fails when the counterbore in %s is taken away from the %s in it, and a change of size brings it out', (name, held) => {
    const made = stacked(M5, BORED, [10], 10), assembly = name === 'Top' ? made : swapped(made, [fromBelow(BORED), made.parts[1]]);
    const placed = acceptAll(proposeStandardParts(assembly, rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const plain = withHoles(placed, name, feature => ({ ...feature, standard: M5 }));
    expect(row(plain, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining(`5.4 mm inside ${name}`) });
    expect(row(carrying(plain, 1), 'bolt:')!.figures!.rows.map(item => item.name)).toContain(`${name} under the ${held}: nothing to press on`);
    expect(row(acceptAll(proposeThreadChange(plain, [jointOf(plain).id], 'M5', sharedView, rebuilt)), 'joint:')).toMatchObject({ state: 'pass' });
  });

  it.each(['Base first', 'Top first'])('goes with a countersunk head at the other end, whichever way round, with %s', order => {
    const turned = (assembly: AssemblyDocument): AssemblyDocument => order === 'Base first' ? assembly : { ...assembly, instances: [...assembly.instances].reverse() };
    const made = stacked(M5, SUNK, [10], 10), placed = acceptAll(proposeStandardParts(turned(swapped(made, [fromBelow(BORED), made.parts[1]])), rebuilt)), joint = jointOf(placed);
    expect(joint.item.itemId).toMatch(/^screw~countersunk~/);
    expect([joint.screw.positionMm[2], joint.nuts[0].instance.positionMm[2]]).toEqual([20, 0.7]);
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    // The other way up: the counterbore on top and the countersink below, so the screw goes in from below.
    const below = stacked(M5, BORED, [10], 10), flipped = acceptAll(proposeStandardParts(turned(swapped(below, [fromBelow(SUNK), below.parts[1]])), rebuilt));
    expect(jointOf(flipped).screw.positionMm[2]).toBeCloseTo(0, 6);
    expect(row(flipped, 'joint:')).toMatchObject({ state: 'pass' });
  });
});

describe('a recess cut by hand around a hole drawn in the sketch', () => {
  const outlined = (name: string) => {
    const blank = newPart(name), corners: [number, number][] = [[0, 0], [80, 0], [80, 20], [0, 20]];
    const closed = closeLoop(corners.reduce((value, uv) => addPoint(value, uv, 'line'), newDraft(newSketch(blank.datumPlanes.find(item => item.plane === 'XY')!.id))));
    const sketched = finishSketch(blank, addPoint(addPoint(closed, [10, 10], 'circle'), [12.75, 10], 'circle').sketch);
    return extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
  };
  /** The plate with a round Ø10 pocket, 5.4 mm deep, around its Ø5.5 hole on the face at `z`. */
  const recessed = (part: PartDocument, z: number) => {
    const face = evaluate(part).solid!.faces.find(item => item.normal?.[2] === (z ? 1 : -1))!, uv = (x: number) => frameUv(normalFrame(face.normal!, face.center), [x, 10, z]);
    const sketched = finishSketch(part, addPoint(addPoint(newDraft(newSketch(face.ref)), uv(10), 'circle'), uv(15), 'circle').sketch);
    const cut = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: 5.4 });
    // The bore that is left, read from the solid, stops at the pocket's floor.
    const bore = evaluate(cut).solid!.faces.find(item => item.cylinder?.internal && Math.abs(item.cylinder.radiusMm - 2.75) < 1e-6)!.cylinder!;
    expect(Math.abs(bore.toMm - bore.fromMm)).toBeCloseTo(4.6, 6);
    return cut;
  };

  it.each([['head', 14.6, -4.7, 14.6, -3.2], ['nut', 21, 0.7, 20.8, 2.2]] as const)('holds a %s on its floor, which passes and stays there when the size changes', (held, screwZ, nutZ, screwAfter, nutAfter) => {
    const [base, top] = [outlined('Base'), outlined('Top')];
    const parts = held === 'head' ? [base, recessed(top, 10)] : [recessed(base, 0), top];
    const assembly: AssemblyDocument = { ...newAssembly('Stack'), parts, instances: [place(parts[0], 'base', true), { ...place(parts[1], 'top'), positionMm: [0, 0, 10] }] };
    const placed = acceptAll(proposeStandardParts(assembly, rebuilt)), { screw, washers, nuts } = jointOf(placed);
    const to: Record<string, number> = { [screw.id]: screwZ, [nuts[0].instance.id]: nutZ };
    const gone = held === 'head' ? washers[0].instance.id : undefined;
    const down: AssemblyDocument = {
      ...placed, mates: placed.mates.filter(mate => mate.ends.every(end => end.instanceId !== gone)),
      instances: placed.instances.filter(item => item.id !== gone)
        .map(item => item.id in to ? { ...item, positionMm: [10, 10, to[item.id]] as Vec3 } : item),
    };
    expect(row(down, 'joint:')).toMatchObject({ state: 'pass' });
    const names = row(carrying(down, 1), 'bolt:')!.figures!.rows.map(item => item.name);
    expect(names.join()).not.toContain('nothing to press on');
    expect(names.join()).toContain(`under the ${held}: crushing`);
    // The M4 nut is 3.2 mm high (ISO 4032) and the M4 washer 0.8 mm thick (ISO 7089).
    const changed = jointOf(acceptAll(proposeThreadChange(down, [screw.id], 'M4', sharedView, rebuilt)));
    expect(changed.screw.positionMm[2]).toBeCloseTo(screwAfter, 6);
    expect(changed.nuts[0].instance.positionMm[2]).toBeCloseTo(nutAfter, 6);
  });
});

describe('a plate made thicker than it was when its screw was placed', () => {
  /** A 10 mm plate with a Ø5.5 hole, drawn in its outline or cut through it. */
  const plate = (name: string, made: 'circle' | 'cut') => {
    const part = outline(name, 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 10), base = sketchOf(part)!;
    const circled = (sketch: typeof base) => addPoint(addPoint(newDraft(sketch), [10, 10], 'circle'), [12.75, 10], 'circle').sketch;
    if (made === 'circle') return finishSketch(part, circled(base));
    const sketched = finishSketch(part, circled(newSketch(base.planeId!)));
    return add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
  };

  it.each([['nut', 'circle'], ['nut', 'cut'], ['head', 'circle'], ['head', 'cut']] as const)('fails with its %s left inside around a hole made as a %s, and a change of size brings it out', (held, made) => {
    // The lower plate is turned over, so it grows down as the upper one grows up.
    const parts = [plate('Base', made), plate('Top', made)], name = held === 'nut' ? 'Base' : 'Top';
    const assembly: AssemblyDocument = {
      ...newAssembly('Stack'), parts,
      instances: [{ ...place(parts[0], 'base', true), rotationRad: [Math.PI, 0, 0], positionMm: [0, 20, 10] }, { ...place(parts[1], 'top'), positionMm: [0, 0, 10] }],
    };
    const placed = acceptAll(proposeStandardParts(assembly, rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const thick: AssemblyDocument = {
      ...placed, parts: placed.parts.map(part => part.name !== name ? part : { ...part, features: part.features.map(feature => feature.kind === 'extrude' ? { ...feature, depthMm: 15 } : feature) }),
    };
    expect(row(thick, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining(`5 mm inside ${name}`) });
    const changed = acceptAll(proposeThreadChange(thick, [jointOf(thick).id], 'M6', sharedView, rebuilt)), joint = jointOf(changed);
    // The faces are now at -5 and 20, or 0 and 25. The M6 nut is 5.2 mm high (ISO 4032), its washer 1.6 mm thick (ISO 7089).
    expect(joint.nuts[0].instance.positionMm[2]).toBeCloseTo(held === 'nut' ? -10.2 : -5.2, 6);
    expect(joint.screw.positionMm[2]).toBeCloseTo(held === 'nut' ? 21.6 : 26.6, 6);
    expect(joint.item.lengthMm).toBeGreaterThanOrEqual(31.8);
    expect(row(changed, 'joint:')).toMatchObject({ state: 'pass' });
  });
});

describe('hardware held in a slot across its hole', () => {
  /** A 20 mm block with an M5 hole along Z, and a slot from 8 to 13 mm up it that is cut in from the side across the hole. */
  const slotted = (made: 'circle' | 'hole') => {
    const blank = outline('Block', 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 20), base = sketchOf(blank)!;
    const bored = made === 'hole' ? screwHole(blank, [0, 0, 1], [10, 10, 20], M5)
      : finishSketch(blank, addPoint(addPoint(newDraft(base), [10, 10], 'circle'), [12.75, 10], 'circle').sketch);
    const side = evaluate(bored).solid!.faces.find(item => item.normal?.[1] === -1)!, frame = normalFrame(side.normal!, side.center);
    const corners: Vec3[] = [[-1, 0, 8], [30, 0, 8], [30, 0, 13], [-1, 0, 13]];
    const drawn = closeLoop(corners.reduce((value, point) => addPoint(value, frameUv(frame, point), 'line'), newDraft(newSketch(side.ref)))).sketch;
    const sketched = finishSketch(bored, drawn), part = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
    const bores = evaluate(part).solid!.faces.flatMap(item => item.cylinder?.internal ? [Math.abs(item.cylinder.toMm - item.cylinder.fromMm)] : []);
    expect(bores.sort((a, b) => a - b).map(value => Number(value.toFixed(6)))).toEqual([7, 8]);
    return part;
  };
  /** The block with a 10 mm plate on the side away from what the slot holds, and its hardware moved to the heights given. */
  const held = (made: 'circle' | 'hole', plateZ: number, heights: (joint: ReturnType<typeof jointOf>) => Record<string, number>) => {
    const block = slotted(made), [plate] = stacked(M5, M5, [10], 10).parts;
    const placed = acceptAll(proposeStandardParts({ ...newAssembly('Stack'), parts: [block, plate], instances: [place(block, 'block', true), { ...place(plate, 'plate'), positionMm: [0, 0, plateZ] }] }, rebuilt));
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
    const to = heights(jointOf(placed));
    return { ...placed, instances: placed.instances.map(item => item.id in to ? { ...item, positionMm: [10, 10, to[item.id]] as Vec3 } : item) };
  };
  const resized = (assembly: AssemblyDocument) => jointOf(acceptAll(proposeThreadChange(assembly, [jointOf(assembly).id], 'M6', sharedView, rebuilt)));
  const bolted = (assembly: AssemblyDocument) => row(carrying(assembly, 1), 'bolt:')!.figures!.rows.map(item => item.name).join();

  it.each(['circle', 'hole'] as const)('passes with a nut against the upper side of the slot across a %s, and keeps it there when the size changes', made => {
    // The M5 nut is 4.7 mm high and the M6 one 5.2 mm (ISO 4032).
    const captive = held(made, 20, joint => ({ [joint.nuts[0].instance.id]: 8.3 }));
    expect(row(captive, 'joint:')).toMatchObject({ state: 'pass' });
    expect(bolted(captive)).not.toContain('nothing to press on');
    expect(resized(captive).nuts[0].instance.positionMm[2]).toBeCloseTo(7.8, 6);
  });

  it.each(['circle', 'hole'] as const)('passes with a head on the lower side of the slot across a %s, and keeps it there when the size changes', made => {
    // The M5 washer is 1 mm thick and the M6 one 1.6 mm (ISO 7089).
    const captive = held(made, -10, joint => ({ [joint.washers[0].instance.id]: 8, [joint.screw.id]: 9 }));
    expect(row(captive, 'joint:')).toMatchObject({ state: 'pass' });
    expect(bolted(captive)).not.toContain('nothing to press on');
    expect(resized(captive).screw.positionMm[2]).toBeCloseTo(9.6, 6);
  });

  it.each(['circle', 'hole'] as const)('still fails with a nut inside the wall past the slot across a %s, and a change of size brings it out', made => {
    const buried = held(made, 20, joint => ({ [joint.nuts[0].instance.id]: 0.3 }));
    expect(row(buried, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('5 mm inside Block') });
    expect(bolted(buried)).toContain('Block under the nut: nothing to press on');
    expect(resized(buried).nuts[0].instance.positionMm[2]).toBeCloseTo(-5.2, 6);
  });
});

describe('a hole with a seat at each end', () => {
  it.each([['from the top', 0], ['turned over', Math.PI]] as const)('takes a countersunk screw flush %s', (_, turn) => {
    const made = stacked(M5, SUNK, [10], 10), assembly = swapped(made, [made.parts[0], mirrored(made.parts[1])]);
    // Turned about X, the 20 mm wide plate is put back over the other one.
    assembly.instances[1] = { ...assembly.instances[1], rotationRad: [turn, 0, 0], positionMm: turn ? [0, 20, 20] : [0, 0, 10] };
    const placed = acceptAll(proposeStandardParts(assembly, rebuilt)), joint = jointOf(placed);
    expect(joint.screw.positionMm[2]).toBeCloseTo(20, 6);
    expect(joint.washers).toHaveLength(0);
    const top = joint.holes.find(hole => hole.partName === 'Top')!;
    expect(top.high - top.low).toBeCloseTo(10, 6);
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('holds a head in one counterbore and a nut in the other, and moves both with their floors', () => {
    const part = outline('Block', 'XY', [[0, 0], [80, 0], [80, 20], [0, 20]], 20), bored = screwHole(part, [0, 0, 1], [10, 10, 20], BORED);
    const halved = withPlane(bored, { kind: 'plane', planeId: bored.datumPlanes.find(item => item.plane === 'XY')!.id }, 10);
    const both = add(halved, 'pattern', { sources: [bored.features.at(-1)!.id], layout: { kind: 'mirror', about: { kind: 'plane', planeId: 'middle' } } });
    const placed = acceptAll(proposeStandardParts({ ...newAssembly('Block'), parts: [both], instances: [place(both, 'block', true)] }, rebuilt)), joint = jointOf(placed);
    // Floors 5.4 mm in from each face (DIN 974-1); the nut is 4.7 mm high (ISO 4032).
    expect([joint.screw.positionMm[2], joint.nuts[0].instance.positionMm[2], joint.washers.length]).toEqual([14.6, 0.7, 0]);
    expect(row(placed, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it.each(['datum', 'face'] as const)('is one callout for both ends, on the sheet and in a review, mirrored about a plane off a %s', from => {
    for (const [standard, text] of [[SUNK, 'Ø5.5 THRU, CSK Ø11.2 × 90° BOTH ENDS'], [{ ...BORED, thread: 'M3x0.5' }, 'Ø3.4 THRU, CBORE Ø6.5 × 3.4 DEEP BOTH ENDS']] as const) {
      const part = mirrored(stacked(M5, standard, [10], 10).parts[1], from), plan = callouts(part);
      expect(plan.callouts.map(item => item.text)).toEqual([text]);
      expect(plan.findings).toEqual([]);
      expect(holeCallouts(part, 'mm')).toEqual([text]);
      const row4 = add(part, 'pattern', { sources: [part.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 20, count: 3 } });
      expect(callouts(row4).callouts.map(item => item.text)).toEqual([`3× ${text}`]);
      expect(holeCallouts(row4, 'mm')).toEqual([`3× ${text}`]);
    }
  });

  it('leaves no flat face for a nut at its other end, which the row says how to give it', () => {
    const made = stacked(M5, SUNK, [10], 10), both = mirrored(made.parts[1]);
    const assembly = acceptAll(proposeStandardParts({ ...swapped(made, [both, both]), parts: [both], instances: [place(both, 'one', true)] }, rebuilt));
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'fail', fix: expect.stringContaining('Open Top and remove the mirror or pattern') });
  });
});

describe('a countersunk screw', () => {
  it('sits flush in its countersink, its length counted overall, with a nut and no washer', () => {
    const assembly = fastenedStack(M5, SUNK), joint = jointOf(assembly);
    expect(joint.item.itemId).toMatch(/^screw~countersunk~M5x0\.8~/);
    expect([joint.washers.length, joint.nuts.length]).toEqual([0, 1]);
    expect(joint.screw.positionMm[2]).toBeCloseTo(20, 6);
    expect(joint.item.lengthMm).toBeGreaterThanOrEqual(24.7);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
    expect(holeCallouts(assembly.parts.find(part => part.name === 'Top')!, 'mm')).toEqual(['Ø5.5 THRU, CSK Ø11.2 × 90°']);
  });

  it('stands proud of a plain hole, which the check says, with what to do', () => {
    const assembly = fastenedStack(PLAIN_SUNK, PLAIN_SUNK), joint = jointOf(assembly);
    expect(joint.screw.positionMm[2]).toBeGreaterThan(20);
    const check = row(assembly, 'joint:')!;
    expect(check.state).toBe('fail');
    expect(check.why).toContain('Top has no countersink for it');
    expect(check.fix).toContain("set the hole's type to Countersink");
    expect(check.remedies ?? []).toHaveLength(0);
  });

  it('still fails once its hole is countersunk, until it is placed again in the seat', () => {
    const sunk = withHoles(fastenedStack(PLAIN_SUNK, PLAIN_SUNK), 'Top', feature => ({ ...feature, standard: { ...PLAIN_SUNK, seat: 'countersink' } }));
    expect(row(sunk, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('does not sit in the countersink in Top') });
    const again = acceptAll(proposeStandardParts(withoutHardware(sunk), rebuilt));
    expect(jointOf(again).screw.positionMm[2]).toBeCloseTo(20, 6);
    expect(row(again, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it.each([['a tapped hole', { ...M5, fit: 'tapped' }, 'M5'], ['a tapped hole of another size', { ...M5, thread: 'M6x1', fit: 'tapped' }, 'M6']] as const)('is the screw placed through a countersink into %s', (_, tapped, thread) => {
    const joint = jointOf(fastenedStack(tapped, { ...SUNK, lengthMm: 16 }));
    expect(joint).toMatchObject({ thread, tap: { partName: 'Base' }, washers: [], nuts: [] });
    expect(joint.item.itemId).toMatch(/^screw~countersunk~/);
    expect(joint.screw.positionMm[2]).toBeCloseTo(20, 6);
    if (thread === 'M5') {
      expect(joint.item.lengthMm).toBe(16);
      expect(misfits(joint)).toEqual([]);
    }
  });

  it.each([['countersink', SUNK, 20], ['counterbore', BORED, 14.6]] as const)('is placed in a %s that breaks the edge of its plate', (kind, standard, height) => {
    // 4.5 mm from the end of the plate: inside the seat's radius, outside the bore's.
    const assembly = acceptAll(proposeStandardParts(stacked(M5, standard, [4.5], 10), rebuilt)), joint = jointOf(assembly);
    expect(joint.holes.find(hole => hole.partName === 'Top')!.seat).toMatchObject({ kind });
    expect(joint.washers).toHaveLength(0);
    expect(joint.screw.positionMm[2]).toBeCloseTo(height, 6);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('names its nut with it wherever it says to place the screw again, since removing the screw leaves the nut', () => {
    const plain = fastenedStack(PLAIN_SUNK, PLAIN_SUNK), { screw, nuts } = jointOf(plain);
    const bored = withHoles(plain, 'Top', feature => ({ ...feature, standard: BORED }));
    const grade = withHoles(fastenedStack(M5, M5), 'Top', feature => ({ ...feature, standard: { ...M5, grade: '12.9' } }));
    const lost = { ...plain, parts: plain.parts.map(part => part.name === 'Top' ? { ...part, features: part.features.filter(feature => feature.kind !== 'hole') } : part) };
    for (const assembly of [plain, bored, lost]) expect(row(assembly, 'joint:')!.fix).toContain(`remove ${screw.name}, ${nuts[0].instance.name}, then add fasteners again`);
    const { screw: other, washers, nuts: [nut] } = jointOf(grade);
    expect(row(grade, 'joint:')!.fix).toContain(`remove ${[other, washers[0].instance, nut.instance].map(item => item.name).join(', ')}, then`);
  });

  it('is still held to the kind of the hole its head sits in', () => {
    const assembly = fastenedStack(M5, SUNK);
    const bored = withHoles(assembly, 'Top', feature => ({ ...feature, standard: BORED }));
    expect(row(bored, 'joint:')).toMatchObject({ state: 'fail', why: expect.stringContaining('made for a M5 socket head cap screw') });
  });

  it('says a socket head on a countersink bears on its rim', () => {
    const assembly = fastenedStack(M5, BORED);
    const sunk = withHoles(assembly, 'Top', feature => ({ ...feature, standard: SUNK }));
    expect(row(sunk, 'joint:')!.why).toContain('bears only on its rim');
  });

  it('is offered no length its head would not fit in', () => {
    expect(lengthsFor('countersunk', 'M16x2')[0]).toBeGreaterThan(screwDims({ type: 'countersunk', thread: 'M16x2' }).headHeightMm);
    expect(referenceProblem({ type: 'countersunk', thread: 'M20x2.5', grade: '8.8', lengthMm: 10 })).toMatch(/longer than its head/);
  });
});

describe('inch screws beside the socket head', () => {
  const inch = (type: ScrewHoleStandard['type'], thread: string, grade: ScrewHoleStandard['grade']): ScrewHoleStandard => ({ component: 'screw', type, thread, lengthMm: null, grade, fit: 'normal' });

  it.each([
    ['1/4-20 UNC', 'nut~1/4-20 UNC~hex', 0.226], ['7/16-14 UNC', 'nut~7/16-14 UNC', 0.385], ['1/2-13 UNC', 'nut~1/2-13 UNC', 0.448],
  ] as const)('places a %s hex bolt with its washer and finished hex nut', (thread, nutId, thickIn) => {
    const assembly = acceptAll(proposeStandardParts(stacked(inch('hex', thread, 'J429-5'), undefined, [10]), rebuilt)), joint = jointOf(assembly);
    expect([joint.washers.length, joint.nuts.length]).toEqual([1, 1]);
    expect(joint.nuts[0].item.itemId).toBe(nutId);
    expect(joint.nuts[0].item.lengthMm).toBeCloseTo(thickIn * 25.4, 3);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });

  it('gives a socket head of the same size the machine screw nut, as before', () => {
    const assembly = acceptAll(proposeStandardParts(stacked(inch('socket-head', '1/4-20 UNC', 'A574')), rebuilt));
    expect(jointOf(assembly).nuts[0].item).toMatchObject({ itemId: 'nut~1/4-20 UNC', name: '1/4-20 UNC hex nut' });
    expect(nutItemId('1/4-20 UNC', 'hex')).toBe('nut~1/4-20 UNC~hex');
  });

  it.each([
    ['pan-head', '#10-24 UNC', '18-8'], ['hex', '3/8-16 UNC', 'J429-8'], ['countersunk', '1/4-20 UNC', '18-8'],
  ] as const)('judges a %s %s bolt for shear across a stated load', (type, thread, grade) => {
    const item = itemById(screwItemId({ component: 'screw', type, thread, lengthMm: 25.4, grade }))!;
    expect(item.ratings.map(rating => rating.quantity)).toEqual(['axialN', 'shearN']);
    const capacity = item.ratings.find(rating => rating.quantity === 'shearN')!.limit;
    const part = stacked(inch(type, thread, grade), undefined, [10], 10).parts[1];
    const loaded = (shearN: number) => ({ ...part, features: part.features.map(feature => feature.kind === 'hole' ? { ...feature, standard: { ...feature.standard as ScrewHoleStandard, check: { shearN, planes: 1, through: 'threads' as const } } } : feature) });
    expect(row(loaded(capacity / 4), 'hole-shear:', [{ part: loaded(capacity / 4), instanceId: null }])).toMatchObject({ state: 'pass' });
    expect(row(loaded(capacity * 2), 'hole-shear:', [{ part: loaded(capacity * 2), instanceId: null }])).toMatchObject({ state: 'fail' });
  });

  it('rates SAE grades from their tensile strength and never judges a set screw', () => {
    const bolt = (grade: 'J429-2' | 'J429-5' | 'J429-8') => itemById(screwItemId({ component: 'screw', type: 'hex', thread: '1/4-20 UNC', lengthMm: 25.4, grade }))!.ratings.find(rating => rating.quantity === 'shearN')!.limit;
    expect(bolt('J429-8')).toBeGreaterThan(bolt('J429-5'));
    expect(bolt('J429-5')).toBeGreaterThan(bolt('J429-2'));
    expect(itemById(screwItemId({ component: 'screw', type: 'set', thread: '1/4-20 UNC', lengthMm: 9.525, grade: 'F912' }))!.ratings).toEqual([]);
  });

  it('places an inch set screw alone in its tapped hole', () => {
    const tapped: ScrewHoleStandard = { ...inch('set', '1/4-20 UNC', 'F912'), fit: 'tapped' };
    const assembly = acceptAll(proposeStandardParts(stacked(tapped, { ...inch('set', '1/4-20 UNC', 'F912'), fit: 'tapped' }), rebuilt)), joint = jointOf(assembly);
    expect([joint.washers.length, joint.nuts.length]).toEqual([0, 0]);
    expect(row(assembly, 'joint:')).toMatchObject({ state: 'pass' });
  });
});
