// @vitest-environment node
/* Bearing seats against the real OpenCascade build: what they remove, their checks, the fit note on a
 * joined bearing and the drawing callouts, worked by hand. */
import { Matrix4 } from 'three';
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import { planDimensions } from '../drawing/dimensions';
import { proposeFit, seatTrials } from '../library/holeFit';
import { libraryPartDocument } from '../library/part';
import { sharedView } from '../library/view';
import { newAssembly, referenceTo, type AssemblyDocument, type BearingSeatFeature, type FaceReference, type PartDocument, type SketchFeature } from '../precision/documents';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { draftOf, featureFrom, pickedFace, type FeatureDraft } from '../precision/featureDraft';
import { addSnapMate, poseMatrix } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import { newShaftPart, putModifier, settleHoles } from '../precision/partAuthoring';
import type { Rebuilt } from '../precision/partSolid';
import { describeProposal } from '../precision/describeProposal';
import { acceptProposals, pendingProposals } from '../precision/proposals';
import { roundSurfaces } from '../precision/shaftSeat';
import { add, extruded, geometryOf, topFace } from '../test/drawingParts';
import { METRIC } from '../units/units';
import { evaluatePart } from './evaluate';
import { toFaceUV } from './references';
import { kernelPart, type KernelSolid } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const evaluate = (part: PartDocument) => evaluatePart(kernel, kernelPart(part));
function solidOf(part: PartDocument): KernelSolid {
  const { solid, failure } = evaluate(part);
  expect(failure).toBeNull();
  return solid!;
}
const failureOf = (part: PartDocument) => evaluate(part).failure?.message;
const removed = (before: PartDocument, after: PartDocument) => solidOf(before).volumeMm3 - solidOf(after).volumeMm3;

type Bore = Extract<BearingSeatFeature, { seat: 'bore' }>;
type Journal = Extract<BearingSeatFeature, { seat: 'shaft' }>;
const reference = (designation: string) => ({ component: 'bearing' as const, designation });

/** A 40 × 40 plate with a bearing bore through its middle. */
const plate = (thicknessMm = 20) => extruded('Housing', { rectangle: [40, 40] }, thicknessMm);
const bore = (part: PartDocument, designation = '608', values: Partial<Bore> = {}) => putModifier(part, {
  id: 'pocket', kind: 'bearing-seat', name: 'Bearing seat 1', face: values.face ?? topFace(kernel, part), seat: 'bore', at: [20, 20], rotating: 'shaft',
  standard: reference(designation), metadata: {}, ...values,
});

/** The round face of a shaft. */
const surfaceOf = (part: PartDocument): FaceReference => roundSurfaces(solidOf(part), part)[0].ref;
const journal = (part: PartDocument, designation = '608', values: Partial<Journal> = {}) => putModifier(part, {
  id: values.id ?? 'journal', kind: 'bearing-seat', name: 'Bearing seat 1', face: values.face ?? surfaceOf(part), seat: 'shaft', atMm: 0, rotating: 'shaft',
  standard: reference(designation), metadata: {}, ...values,
});
/** The 100 mm shaft along X, Ø20 as it comes. */
const shaft = (diameterMm = 20) => editDocument(newShaftPart('Shaft'), draft => {
  const sketch = draft.features[0] as SketchFeature;
  sketch.entities = sketch.entities.map(entity => entity.kind === 'circle' ? { ...entity, radius: diameterMm / 2 } : entity);
  sketch.dimensions = sketch.dimensions.map(item => item.kind === 'diameter' ? { ...item, valueMm: diameterMm } : item);
});

/** A shaft with rounds of these sizes added one after another on its end at +X. */
const stepped = (part: PartDocument, steps: [diameterMm: number, lengthMm: number][]) => steps.reduce((made, [diameterMm, lengthMm], i) => {
  const solid = solidOf(made), end = solid.faces.find(face => face.normal?.[0] === 1 && Math.abs(face.center[0] - solid.bounds[1][0]) < 1e-6)!.ref;
  return editDocument(made, draft => {
    draft.features.push(
      { id: `round${i}`, kind: 'sketch', name: `Round ${i}`, planeId: null, face: end, points: [{ id: 'center', uv: [0, 0] }], entities: [{ id: 'rim', kind: 'circle', center: 'center', radius: diameterMm / 2 }], dimensions: [], constraints: [], metadata: {} },
      { id: `step${i}`, kind: 'extrude', name: `Step ${i}`, sketchId: `round${i}`, depthMm: lengthMm, metadata: {} },
    );
  });
}, part);

describe('a bore seat', () => {
  it('cuts the bearing pocket flush with the face, on a shoulder with a bore through it', () => {
    const blank = plate(), seated = bore(blank);
    // Ø22 for the 7 mm width, then Ø20 through the other 13.
    expect(removed(blank, seated)).toBeCloseTo(Math.PI * (11 ** 2 * 7 + 10 ** 2 * 13), 2);
    const solid = solidOf(seated);
    expect(solid.seats).toEqual([{
      featureId: 'pocket', diameterMm: 22, material: [{ fromMm: 0, toMm: 7 }], internal: true, bearsMm: 7, shoulder: { diameterMm: 20, behindMm: 13, whole: true }, faceKey: expect.any(String),
    }]);
    const shoulder = solid.faces.find(face => face.ref.featureId === 'pocket' && face.ref.face === 'shoulder')!;
    expect(shoulder.center[2]).toBeCloseTo(13, 6);
    expect(openDocument(saveDocument(seated)).document).toEqual(seated);
  });

  it('follows the bearing it names', () => {
    const blank = plate();
    expect(removed(blank, bore(blank, '6000'))).toBeCloseTo(Math.PI * (13 ** 2 * 8 + 12 ** 2 * 12), 2);
    expect(removed(blank, bore(blank, '625'))).toBeCloseTo(Math.PI * (8 ** 2 * 5 + 7 ** 2 * 15), 2);
  });

  it('stops the bore behind the shoulder at a depth', () => {
    const blank = plate(), blind = bore(blank, '608', { depthMm: 10 });
    expect(removed(blank, blind)).toBeCloseTo(Math.PI * (11 ** 2 * 7 + 10 ** 2 * 3), 2);
    expect(solidOf(blind).seats![0].shoulder).toEqual({ diameterMm: 20, behindMm: 3, whole: true });
  });

  const under = (part: PartDocument): FaceReference => solidOf(part).faces.find(face => face.normal?.[2] === -1)!.ref;
  const drill = (part: PartDocument, values: Record<string, unknown>) => add(part, 'hole', { id: 'drill', face: topFace(kernel, part), at: [20, 20], diameterMm: 6, depthMm: null, ...values });

  it('takes a second bearing on the same axis from the other face, and judges the land between them', () => {
    const first = bore(plate(30));
    const both = bore(first, '608', { id: 'other', face: under(first), at: toFaceUV([20, 20, 0], [0, 0, -1]) });
    const axes = solidOf(both).faces.filter(face => face.ref.face === 'bore').map(face => face.cylinder!.point.slice(0, 2));
    expect(axes).toEqual([[expect.closeTo(20, 6), expect.closeTo(20, 6)], [expect.closeTo(20, 6), expect.closeTo(20, 6)]]);
    expect(solidOf(both).seats!.map(seat => seat.shoulder)).toEqual([{ diameterMm: 20, behindMm: 16, whole: true }, { diameterMm: 20, behindMm: 16, whole: true }]);
    expect(failureOf(bore(drill(plate(), { diameterMm: 20 })))).toBeUndefined();
    expect(failureOf(bore(drill(plate(), { diameterMm: 22, depthMm: 7 })))).toBeUndefined();
    expect(failureOf(bore(drill(plate(), { diameterMm: 21 })))).toContain('a wider hole is already there');
  });

  it('counts only the material straight behind the shoulder, as the finished part has it', () => {
    const block = plate(40), seated = bore(block);
    const side = solidOf(block).faces.find(face => face.normal?.[0] === -1)!.ref;
    // A round slot right across the block leaves a near arm the bearing is in and a far one behind it.
    const slot = (part: PartDocument, diameterMm: number, zMm: number) => add(part, 'hole', { id: 'slot', face: side, at: toFaceUV([0, 20, zMm], [-1, 0, 0]), diameterMm, depthMm: null });
    const crossed = solidOf(slot(seated, 10, 15));
    // A Ø10 hole from z = 10 to 20, under a shoulder at z = 33.
    expect(crossed.seats![0].shoulder).toEqual({ diameterMm: 20, behindMm: 13, whole: true });
    const thinned = drill(seated, { face: under(seated), at: toFaceUV([20, 20, 0], [0, 0, -1]), diameterMm: 30, depthMm: 23 });
    expect(solidOf(thinned).seats![0].shoulder).toEqual({ diameterMm: 20, behindMm: 10, whole: true });
    const opened = drill(seated, { face: under(seated), at: toFaceUV([20, 20, 0], [0, 0, -1]), diameterMm: 21 });
    expect(solidOf(opened).seats![0].shoulder).toMatchObject({ whole: false });
    expect(solidOf(bore(plate(), '608', { at: [20, 8] })).seats![0].shoulder).toMatchObject({ whole: false });
  });

  it('says why a bore cannot be cut', () => {
    expect(failureOf(bore(plate(7)))).toContain('no thicker here than its 7 mm width');
    expect(failureOf(bore(plate(), '608', { depthMm: 7 }))).toContain('there is no shoulder');
    expect(failureOf(bore(plate(), '999'))).toBe('No shoulder sizes are recorded for a 999 bearing. Choose 625, 608, 6000, 6200.');
    const blank = plate(), drilled = add(blank, 'hole', { id: 'drill', face: topFace(kernel, blank), at: [8, 8], diameterMm: 6, depthMm: null });
    expect(failureOf(bore(drilled, '608', { face: { featureId: 'drill', face: 'wall' } }))).toBe('A bearing bore starts on a flat face. For a journal, pick a round shaft.');
  });

  it('is refused on a round boss no wider than the bearing', () => {
    const boss = (radiusMm: number) => extruded('Boss', { circle: radiusMm }, 20);
    const centred = { at: [0, 0] as [number, number] };
    expect(failureOf(bore(boss(13), '6000', centred))).toBe('Nothing is left round the bearing: the part is no wider here than its 26 mm outside, or a wider hole is already there. Use a wider part or a smaller bearing.');
    expect(failureOf(bore(boss(10.5), '608', centred))).toContain('Nothing is left round the bearing');
    expect(failureOf(bore(boss(13), '608', centred))).toBeUndefined();
    expect(failureOf(bore(boss(15), '6000', centred))).toBeUndefined();
  });

  it('holds its distance from an edge as the plate changes', () => {
    const blank = plate(), face = topFace(kernel, blank);
    const edge = solidOf(blank).edges.find(item => item.ref && item.ref.faces.some(ref => ref.face === 'end') && Math.abs(item.midpoint[0]) < 1e-6)!.ref!;
    const held = bore(blank, '608', { face, metadata: { holePosition: { edge, distanceMm: 14 } } });
    const evaluation = evaluate(held);
    expect(evaluation.failure).toBeNull();
    const settled = settleHoles(held, evaluation.holes).features.at(-1) as Bore;
    expect(Math.abs(settled.at[0])).toBeCloseTo(14, 6);
  });
});

describe('a journal', () => {
  it('turns the end of a shaft to the bore, with a collar where the shaft is wider than the shield allows', () => {
    const blank = shaft(), seated = journal(blank);
    // Ø8 for the 7 mm width, then Ø10.5 for 1 mm, both out of Ø20.
    expect(removed(blank, seated)).toBeCloseTo(Math.PI * ((10 ** 2 - 4 ** 2) * 7 + (10 ** 2 - 5.25 ** 2)), 2);
    const solid = solidOf(seated);
    const face = (name: string) => solid.faces.find(item => item.ref.featureId === 'journal' && item.ref.face === name)!;
    expect(face('journal').cylinder!.radiusMm).toBeCloseTo(4, 6);
    expect(face('collar').cylinder!.radiusMm).toBeCloseTo(5.25, 6);
    // From the end at x = 100: the bearing against x = 93, the step to the shaft at x = 92.
    expect(face('shoulder').center[0]).toBeCloseTo(93, 6);
    expect(face('step').center[0]).toBeCloseTo(92, 6);
    expect(solid.seats![0]).toMatchObject({ diameterMm: 20, internal: false, material: [{ fromMm: 0, toMm: 7 }], shoulder: { diameterMm: 10.5, behindMm: null, whole: true } });
    expect(openDocument(saveDocument(seated)).document).toEqual(seated);
  });

  it('needs no collar on a shaft the shield clears, and runs past the bearing when asked', () => {
    const blank = shaft(10);
    expect(removed(blank, journal(blank))).toBeCloseTo(Math.PI * (5 ** 2 - 4 ** 2) * 7, 2);
    expect(removed(blank, journal(blank, '608', { atMm: 3 }))).toBeCloseTo(Math.PI * (5 ** 2 - 4 ** 2) * 10, 2);
    // From the other end: the bearing against x = 7.
    const far = solidOf(journal(blank, '608', { fromFarEnd: true }));
    expect(far.faces.find(item => item.ref.face === 'shoulder')!.center[0]).toBeCloseTo(7, 6);
  });

  it('keeps the journal and the shaft for a ring groove, and nothing else of the seat', () => {
    const seated = journal(shaft(), '6000', { atMm: 4 });
    const surfaces = roundSurfaces(solidOf(seated), seated);
    expect(surfaces.map(item => item.cylinder.radiusMm * 2)).toEqual([expect.closeTo(20, 6), expect.closeTo(10, 6)]);
    const ringed = putModifier(seated, {
      id: 'groove', kind: 'ring-groove', name: 'Ring groove 1', face: surfaces[1].ref, atMm: 2, standard: { component: 'retaining-ring', standard: 'din471' }, metadata: {},
    });
    expect(failureOf(ringed)).toBeUndefined();
  });

  it('takes a chamfered shaft end as its end', () => {
    const blank = shaft(10);
    const rim = solidOf(blank).edges.filter(edge => edge.ref && edge.midpoint[0] > 99).map(edge => edge.ref);
    const chamfered = add(blank, 'chamfer', { edges: rim, distanceMm: 0.5 });
    expect(failureOf(journal(chamfered))).toBeUndefined();
  });

  it('slides over a narrower stub on the end, but not over anything wider past it', () => {
    const blank = shaft(), stub = stepped(blank, [[6, 20]]);
    const round = roundSurfaces(solidOf(stub), stub).find(item => Math.abs(item.cylinder.radiusMm - 10) < 1e-6)!.ref;
    expect(failureOf(journal(stub, '608', { face: round }))).toBeUndefined();
    expect(failureOf(journal(stub, '625', { face: round }))).toContain('The shaft goes on past this end');
    const necked = stepped(blank, [[6, 20], [12, 5]]);
    expect(failureOf(journal(necked, '608', { face: round }))).toContain('The shaft goes on past this end');
  });

  /** A shaft standing on XY, with a hole down from its top end. */
  const hollow = (diameterMm: number, depthMm: number | null = null) => {
    const solid = extruded('Tube', { circle: 10 }, 100);
    return add(solid, 'hole', { face: topFace(kernel, solid), at: [0, 0], diameterMm, depthMm });
  };

  it('is refused on a shaft whose hole leaves no journal', () => {
    const refusal = 'The hole in this shaft is too wide for the bearing\'s 8 mm bore, so no journal is left to hold it. Use a smaller hole, or a bearing with a larger bore.';
    expect(failureOf(journal(hollow(9)))).toBe(refusal);
    expect(failureOf(journal(hollow(8)))).toBe(refusal);
    expect(failureOf(journal(hollow(6)))).toBeUndefined();
    expect(failureOf(journal(hollow(9), '6000'))).toBeUndefined();
    // Only the first 3 mm are hollowed away, so 4 mm of journal are left against the shoulder.
    expect(solidOf(journal(hollow(9, 3))).seats![0].bearsMm).toBe(4);
  });

  it('needs some of the shaft left for a shoulder', () => {
    const short = editDocument(shaft(10), draft => { for (const feature of draft.features) if (feature.kind === 'extrude') feature.depthMm = 7; });
    expect(failureOf(journal(short))).toBe('The seat takes all 7 mm of this surface, so no shoulder is left to stop the bearing. Use a longer shaft, or bring the bearing nearer the end.');
  });

  it('says why a journal cannot be turned', () => {
    expect(failureOf(journal(shaft(8)))).toContain('no thicker than the bearing\'s 8 mm bore');
    expect(failureOf(journal(shaft(), '608', { atMm: 95 }))).toBe('The seat takes 103 mm of a surface that is 100 mm long. Use a longer shaft, or bring the bearing nearer the end.');
    // The far end of a journal is the shoulder of the first seat, not an end a bearing can slide on from.
    const first = journal(shaft(), '6000');
    const step = roundSurfaces(solidOf(first), first).find(item => Math.abs(item.cylinder.radiusMm - 5) < 1e-6)!.ref;
    expect(failureOf(journal(first, '625', { id: 'second', face: step, fromFarEnd: true }))).toBe('The shaft goes on past this end, so the bearing cannot slide onto it. Start from the other end.');
  });
});

describe('the panel', () => {
  const picked = (part: PartDocument, pick: (solid: KernelSolid) => KernelSolid['faces'][number]) => {
    const solid = solidOf(part), result = pickedFace(draftOf('bearing-seat', part, undefined, 'mm'), part, solid, pick(solid), 'mm');
    return 'draft' in result ? featureFrom(result.draft as FeatureDraft, part, 'mm', new Map()) : result;
  };

  it('makes a bore of a flat face and a journal of a shaft', () => {
    expect(picked(plate(), solid => solid.faces.find(face => face.normal?.[2] === 1)!)).toMatchObject({ kind: 'bearing-seat', seat: 'bore', standard: { designation: '608' }, rotating: 'shaft' });
    const made = picked(shaft(), solid => solid.faces.find(face => face.cylinder)!);
    expect(made).toMatchObject({ kind: 'bearing-seat', seat: 'shaft', atMm: 0, standard: { designation: '608' } });
    expect(made).not.toHaveProperty('check');
    expect(made).not.toHaveProperty('at');
  });

  it('starts a shaft too thin for the bearing with the largest that sits on it', () => {
    expect(picked(shaft(9), solid => solid.faces.find(face => face.cylinder)!)).toMatchObject({ standard: { designation: '625' } });
  });

  it('steps a journal down for a smaller bearing, but takes no other round face of a seat', () => {
    const first = journal(shaft(), '6000');
    const face = (name: string) => (solid: KernelSolid) => solid.faces.find(item => item.ref.featureId === 'journal' && item.ref.face === name)!;
    const second = picked(first, face('journal'));
    expect(second).toMatchObject({ kind: 'bearing-seat', seat: 'shaft', face: { featureId: 'journal', face: 'journal' } });
    expect(failureOf(journal(first, '625', { id: 'second', face: { featureId: 'journal', face: 'journal' } }))).toBeUndefined();
    expect(picked(first, face('collar'))).toEqual({ problem: 'Click the round surface of the shaft itself.' });
  });

  it('lets go of the edges that held a bore when the seat moves to a shaft', () => {
    const shafted = shaft();
    const edge = solidOf(plate()).edges.find(item => item.ref)!.ref!;
    const part = bore(shafted, '608', { face: { featureId: shafted.features[1].id, face: 'end' }, metadata: { holePosition: { edge, distanceMm: 14 }, note: 'kept' } });
    const made = featureFrom({ ...draftOf('bearing-seat', part, part.features.at(-1) as BearingSeatFeature, 'mm'), seat: 'shaft', face: surfaceOf(shafted) } as FeatureDraft, part, 'mm', new Map());
    expect(made.metadata).toEqual({ note: 'kept' });
  });

  it('takes no wall of a seal groove for a shaft, and reports a groove its journal turns away', () => {
    const blank = shaft();
    const sealed = putModifier(blank, {
      id: 'seal', kind: 'seal-groove', name: 'Seal groove 1', face: surfaceOf(blank), seal: { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 15 },
      placement: { on: 'round', offsetMm: 30 }, metadata: {},
    });
    expect(picked(sealed, solid => solid.faces.find(face => face.ref.featureId === 'seal' && face.cylinder)!)).toEqual({ problem: 'Click the round surface of the shaft itself.' });
    // A 608 journal at the end stops 23 mm short of the groove; one that runs 30 mm past its bearing turns it away.
    const face = surfaceOf(blank);
    expect(solidOf(journal(sealed, '608', { face })).brokenGrooves).toEqual([]);
    expect(solidOf(journal(sealed, '608', { face, atMm: 30 })).brokenGrooves).toEqual([{ featureId: 'seal', brokenBy: 'journal' }]);
  });

  it('asks for a face before it can be made', () => {
    expect(() => featureFrom(draftOf('bearing-seat', plate(), undefined, 'mm'), plate(), 'mm', new Map())).toThrow('Click the flat face');
  });
});

const checked = (part: PartDocument) => runChecks({
  document: part, units: METRIC, library: sharedView, rebuilt: item => ({ solid: evaluate(item).solid!, revision: 'one' }),
  safetyFactor: { value: 1, basis: 'set' }, stated: new Map(), facesOf: () => ({ faces: [], solid: null, known: { building: true } }),
  solvedRun: () => undefined, parts: [{ part, instanceId: null }], partChecks: new Map(), unchosen: 0,
}).checks.filter(check => check.id.startsWith('bearing-seats:'));

describe('the load check', () => {
  const check = (axialN: number) => ({ radialN: 500, axialN, strengthMpa: 100 });

  it('judges the bearing, its seat and its shoulder', () => {
    const [entry] = checked(bore(plate(), '608', { check: check(200) }));
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('bearing axial load takes');
    expect(entry.caution).toContain('one way only');
    const shares = [
      // 608: static rating 1370 N, a quarter of it axially for an 8 mm bore.
      500 / 1370, 200 / (0.25 * 1370),
      // 22 × 7 mm of seat, a Ø21.4 to Ø20 shoulder, and 13 mm of material behind it, at 100 MPa.
      500 / (22 * 7 * 100), 200 / (Math.PI / 4 * (21.4 ** 2 - 20 ** 2) * 100), 200 / (Math.PI * 22 * 13 * 0.577 * 100),
    ];
    expect(entry.figures!.rows.map(row => row.name)).toEqual(['Bearing static load', 'Bearing axial load', 'Seat pressure', 'Shoulder pressure', 'Shoulder shear']);
    entry.figures!.rows.forEach((row, i) => expect(row.share).toBeCloseTo(shares[i], 9));
  });

  it('judges a journal by its own seat and shoulder', () => {
    const [entry] = checked(journal(shaft(), '608', { check: check(200) }));
    expect(entry.figures!.rows.map(row => row.name)).toEqual(['Bearing static load', 'Bearing axial load', 'Seat pressure', 'Shoulder pressure']);
    expect(entry.figures!.rows[2].share).toBeCloseTo(500 / (8 * 7 * 100), 9);
    expect(entry.figures!.rows[3].share).toBeCloseTo(200 / (Math.PI / 4 * (10.5 ** 2 - 8.6 ** 2) * 100), 9);
  });

  it('judges the shoulder of an inch shaft, which is no round number of millimetres', () => {
    // 13/32 in, which the panel shows as 10.319 mm.
    const inches = journal(shaft(13 / 32 * 25.4), '608', { check: { radialN: 100, axialN: 50, strengthMpa: 100 } });
    expect(solidOf(inches).seats![0].shoulder).toEqual({ diameterMm: 10.319, behindMm: null, whole: true });
    expect(checked(inches)[0].state).toBe('pass');
  });

  it('fails past the bearing\'s axial limit', () => {
    expect(checked(bore(plate(), '608', { check: check(400) }))[0]).toMatchObject({ state: 'fail', why: expect.stringContaining('bearing axial load'), fix: expect.any(String) });
  });

  it('says nothing without a load, but fails a shoulder too small to hold the inner ring', () => {
    expect(checked(bore(plate()))).toEqual([]);
    expect(checked(journal(shaft(10)))).toEqual([]);
    expect(checked(journal(shaft(9.5)))[0]).toMatchObject({ state: 'fail', why: 'The shaft leaves a 9.5 mm shoulder: a 608 needs at least 10 mm to bear on its inner ring.' });
  });

  it('presses only on the length later features left of the seat', () => {
    // A 625 takes 5 mm and a 1 mm collar off an 8 mm journal.
    const stepped = journal(journal(shaft(), '6000', { check: check(0) }), '625', { id: 'second', face: { featureId: 'journal', face: 'journal' } });
    const [entry] = checked(stepped);
    expect(entry.figures!.rows.find(row => row.name === 'Seat pressure')!.share).toBeCloseTo(500 / (10 * 2 * 100), 6);
    const blank = plate(), opened = add(bore(blank, '608', { check: check(0) }), 'hole', { face: topFace(kernel, blank), at: [20, 20], diameterMm: 30, depthMm: 4 });
    expect(checked(opened)[0].figures!.rows.find(row => row.name === 'Seat pressure')!.share).toBeCloseTo(500 / (22 * 3 * 100), 6);
    const gone = journal(journal(shaft(), '6000', { check: check(0) }), '625', { id: 'second', atMm: 2, face: { featureId: 'journal', face: 'journal' } });
    expect(failureOf(gone)).toBeUndefined();
    expect(checked(gone)[0]).toMatchObject({ state: 'not-checked' });
  });

  it('does not pass a seat whose bore breaks out of the part', () => {
    const [entry] = checked(bore(plate(), '608', { at: [20, 8], check: check(200) }));
    expect(entry).toMatchObject({ state: 'not-checked', why: expect.stringContaining('does not go all the way round') });
    expect(entry.figures!.rows.map(row => row.name)).toEqual(['Bearing static load', 'Bearing axial load']);
  });

  it('does not judge the part without a strength', () => {
    expect(checked(bore(plate(), '608', { check: { radialN: 500, axialN: 0 } }))[0]).toMatchObject({ state: 'not-checked' });
  });
});

const solids = new WeakMap<PartDocument, ReturnType<typeof evaluatePart>>();
const rebuilt: Rebuilt = part => {
  if (!solids.has(part)) solids.set(part, evaluatePart(kernel, kernelPart(part), { drawing: true }));
  const { solid, failure } = solids.get(part)!;
  return solid ? { solid, revision: part.versionId, failure } : null;
};

/** A part with a library bearing set on its axis, along Z until turned, and mated there. */
function bearingOn(under: PartDocument, itemId: string, at: Vec3, rotationRad: Vec3 = [0, 0, 0]): AssemblyDocument {
  const over = libraryPartDocument(itemId);
  const place = (part: PartDocument, id: string, positionMm: Vec3, turned: Vec3, grounded: boolean) =>
    ({ id, name: part.name, reference: referenceTo(part), positionMm, rotationRad: turned, grounded, metadata: {} });
  const assembly: AssemblyDocument = { ...newAssembly('Joined'), parts: [under, over], instances: [place(under, 'under', [0, 0, 0], [0, 0, 0], true), place(over, 'over', at, rotationRad, false)] };
  return addSnapMate(assembly, { baseId: 'under', movingId: 'over', kind: 'cylindrical', transform: new Matrix4(), frame: poseMatrix({ positionMm: at, rotationRad }) }).assembly;
}
const notes = (assembly: AssemblyDocument) => runChecks({
  document: assembly, units: METRIC, library: sharedView, rebuilt, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(assembly, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
}).checks.filter(item => item.id.startsWith('hole-fit:'));

describe('a bearing joined to a seat', () => {
  it('says nothing where the seat was made for it', () => {
    expect(notes(bearingOn(bore(plate()), 'bearing-608zz', [20, 20, 13]))).toEqual([]);
  });

  it('offers to make the seat for the bearing that is there, and the seat follows', () => {
    const assembly = bearingOn(bore(plate()), 'bearing-6000zz', [20, 20, 12]);
    const [note] = notes(assembly);
    expect(note.why).toBe('Housing has a 608 seat (8 × 22 × 7 mm) and is joined to a 6000ZZ bearing (10 × 26 × 8 mm).');
    const [remedy] = note.remedies!;
    expect(remedy.label).toBe('Review: make the Housing seat for the 6000 bearing');
    if (remedy.action.kind !== 'hole-size') throw Error('Not a seat change.');
    const proposed = proposeFit(assembly, remedy.action.offer);
    const [review] = pendingProposals(proposed);
    const revision = describeProposal(proposed, review, 'mm').find(line => line.text.startsWith('Part “Housing”'))!;
    expect(revision.detail).toEqual([{ kind: 'change', text: 'Bearing seat 1: 608 becomes 6000' }]);
    const changed = acceptProposals(proposed, [review.id]);
    const housing = changed.parts.find(part => part.name === 'Housing')!;
    expect(housing.features.at(-1)).toMatchObject({ standard: { designation: '6000' } });
    expect(notes(changed)).toEqual([]);
  });

  it('makes no offer the part has no room for', () => {
    const remedies = (part: PartDocument, at: Vec3) => {
      const [note] = notes(bearingOn(part, 'bearing-6000zz', at));
      expect(note.why).toContain('is joined to a 6000ZZ bearing');
      return note.remedies ?? [];
    };
    expect(remedies(bore(plate(8)), [20, 20, 0])).toEqual([]);
    expect(remedies(bore(plate(), '608', { depthMm: 8 }), [20, 20, 12])).toEqual([]);
    expect(remedies(bore(plate(), '608', { depthMm: 9 }), [20, 20, 12])).toHaveLength(1);
  });

  it('offers a wider bearing only where the housing leaves a wall round it', () => {
    const offers = (radiusMm: number, seat: string, itemId: string, zMm: number) => {
      const [note] = notes(bearingOn(bore(extruded('Boss', { circle: radiusMm }, 20), seat, { at: [0, 0] }), itemId, [0, 0, zMm]));
      expect(note.why).toContain(`has a ${seat} seat`);
      return (note.remedies ?? []).length;
    };
    expect(offers(13, '608', 'bearing-6000zz', 12)).toBe(0);
    expect(offers(15, '608', 'bearing-6000zz', 12)).toBe(1);
    expect(offers(15, '6000', 'bearing-608zz', 13)).toBe(1);
  });

  it('offers a bearing only where the housing is wide enough and has a shoulder for it', () => {
    const block = (widthMm: number, at: [number, number]) => bore(extruded('Block', { rectangle: [widthMm, 40] }, 20), '608', { at });
    const offers = (part: PartDocument, itemId: string, at: Vec3) => (notes(bearingOn(part, itemId, at))[0].remedies ?? []).length;
    expect(offers(block(25, [12.5, 20]), 'bearing-6000zz', [12.5, 20, 12])).toBe(0);
    expect(offers(block(40, [12.5, 20]), 'bearing-6000zz', [12.5, 20, 12])).toBe(0);
    expect(offers(block(40, [20, 20]), 'bearing-6000zz', [20, 20, 12])).toBe(1);
    // A later Ø2 hole across the block, outside the Ø22 pocket but within Ø26 at the new shoulder's depth.
    const wide = block(40, [20, 20]);
    const side = solidOf(wide).faces.find(face => face.normal?.[1] === -1)!.ref;
    const notched = add(wide, 'hole', { face: side, at: toFaceUV([32.2, 0, 13], [0, -1, 0]), diameterMm: 2, depthMm: null });
    expect(offers(notched, 'bearing-6000zz', [20, 20, 12])).toBe(0);
    // A Ø34 flange 7 mm thick on a Ø20 shank: a 625 stands in it, a 608 would have no shoulder.
    const shank = extruded('Bushing', { circle: 10 }, 13), top = topFace(kernel, shank);
    const flanged = editDocument(shank, draft => {
      draft.features.push(
        { id: 'rim', kind: 'sketch', name: 'Rim', planeId: null, face: top, points: [{ id: 'center', uv: [0, 0] }], entities: [{ id: 'edge', kind: 'circle', center: 'center', radius: 17 }], dimensions: [], constraints: [], metadata: {} },
        { id: 'flange', kind: 'extrude', name: 'Flange', sketchId: 'rim', depthMm: 7, metadata: {} },
      );
    });
    const bushed = bore(flanged, '625', { at: [0, 0] });
    expect(failureOf(bushed)).toBeUndefined();
    expect(offers(bushed, 'bearing-608zz', [0, 0, 13])).toBe(0);
  });

  const offeredSeats = (assembly: AssemblyDocument) => notes(assembly).flatMap(note => note.remedies ?? []).map(({ action }) => action.kind === 'hole-size' && 'seat' in action.offer ? action.offer.seat : null);

  it('reads the seat the bearing is at, of two on one axis', () => {
    const seatedAt = (top: string, bottom: string) => {
      const first = bore(plate(30), top, { id: 'top', depthMm: 10 });
      return bore(first, bottom, { id: 'bottom', depthMm: 10, face: solidOf(first).faces.find(face => face.normal?.[2] === -1)!.ref, at: toFaceUV([20, 20, 0], [0, 0, -1]) });
    };
    const opposed = seatedAt('608', '608');
    expect(offeredSeats(bearingOn(opposed, 'bearing-6000zz', [20, 20, 0]))).toEqual([{ featureId: 'bottom', designation: '6000' }]);
    expect(offeredSeats(bearingOn(opposed, 'bearing-6000zz', [20, 20, 22]))).toEqual([{ featureId: 'top', designation: '6000' }]);
    const mixed = seatedAt('625', '608');
    expect(notes(bearingOn(mixed, 'bearing-608zz', [20, 20, 0]))).toEqual([]);
    expect(notes(bearingOn(mixed, 'bearing-608zz', [20, 20, 25]))[0].why).toContain('has a 625 seat');
    // Slid along its mate from the bottom seat to the top one.
    const slid = bearingOn(opposed, 'bearing-6000zz', [20, 20, 0]);
    const moved = { ...slid, instances: slid.instances.map(item => item.id === 'over' ? { ...item, positionMm: [20, 20, 22] as Vec3 } : item) };
    expect(offeredSeats(moved)).toEqual([{ featureId: 'top', designation: '6000' }]);

    const rod = journal(extruded('Rod', { circle: 10 }, 100), '608', { id: 'high' });
    const ends = journal(rod, '608', { id: 'low', fromFarEnd: true, face: { featureId: rod.features[1].id, face: surfaceOf(rod).face } });
    expect(failureOf(ends)).toBeUndefined();
    expect(offeredSeats(bearingOn(ends, 'bearing-6000zz', [0, 0, 0]))).toEqual([{ featureId: 'low', designation: '6000' }]);
    expect(offeredSeats(bearingOn(ends, 'bearing-6000zz', [0, 0, 92]))).toEqual([{ featureId: 'high', designation: '6000' }]);
  });

  it('leaves a bearing on a plain shaft or in a plain bore that suits it out of a seat elsewhere on the axis', () => {
    // Ø10 all along but for a 608 journal over the top 7 mm.
    const rod = journal(extruded('Rod', { circle: 5 }, 100), '608');
    expect(notes(bearingOn(rod, 'bearing-6000zz', [0, 0, 40]))).toEqual([]);
    expect(notes(bearingOn(rod, 'bearing-6000zz', [0, 0, 92]))[0].why).toContain('has a 608 seat');

    const block = plate(40), pocketed = add(block, 'hole', { face: topFace(kernel, block), at: [20, 20], diameterMm: 26, depthMm: 8 });
    const housing = bore(pocketed, '608', { face: solidOf(pocketed).faces.find(face => face.normal?.[2] === -1)!.ref, at: toFaceUV([20, 20, 0], [0, 0, -1]) });
    expect(failureOf(housing)).toBeUndefined();
    expect(notes(bearingOn(housing, 'bearing-6000zz', [20, 20, 32]))).toEqual([]);
    expect(notes(bearingOn(housing, 'bearing-6000zz', [20, 20, 0]))[0].why).toContain('has a 608 seat');
  });

  it('tells a seat from another length of the shaft of the same size', () => {
    // A Ø10 end for a 6200, and a journal for a 6000, also Ø10, at the other end.
    const blank = shaft(), stub = stepped(blank, [[10, 30]]), [low, high] = solidOf(stub).bounds.map(corner => corner[0]);
    const round = roundSurfaces(solidOf(stub), stub).find(item => Math.abs(item.cylinder.radiusMm - 10) < 1e-6)!.ref;
    const both = journal(stub, '6000', { face: round, fromFarEnd: true });
    expect(failureOf(both)).toBeUndefined();
    const alongX: Vec3 = [0, Math.PI / 2, 0];
    expect(notes(bearingOn(both, 'bearing-6200', [high - 20, 0, 0], alongX))).toEqual([]);
    expect(notes(bearingOn(both, 'bearing-6200', [low, 0, 0], alongX))[0].why).toContain('has a 6000 seat');
  });

  it('does not offer a seat that a later feature would cut away', () => {
    const first = bore(plate(30), '608', { id: 'top' });
    const opposed = bore(first, '608', { id: 'bottom', face: solidOf(first).faces.find(face => face.normal?.[2] === -1)!.ref, at: toFaceUV([20, 20, 0], [0, 0, -1]) });
    // The bottom seat's Ø20 bore, cut second, takes the whole of a Ø16 pocket at the top.
    const [note] = notes(bearingOn(opposed, 'bearing-625zz', [20, 20, 25]));
    expect(note.why).toContain('has a 608 seat');
    expect(note.remedies ?? []).toEqual([]);
  });

  it('builds only the parts an offer depends on', () => {
    const housing = bore(plate());
    expect(seatTrials(bearingOn(housing, 'bearing-608zz', [20, 20, 13]))).toEqual([]);
    expect(seatTrials(bearingOn(housing, 'bearing-6000zz', [20, 20, 12])).map(part => part.features.at(-1))).toEqual([{ ...housing.features.at(-1), standard: reference('6000') }]);
  });

  it('offers a smaller journal past its own ring groove, from either end, but not over a hole too wide for it', () => {
    const rod = (holeMm?: number) => {
      const solid = extruded('Rod', { circle: 10 }, 100);
      return holeMm ? add(solid, 'hole', { face: topFace(kernel, solid), at: [0, 0], diameterMm: holeMm, depthMm: null }) : solid;
    };
    const offered = (part: PartDocument, zMm: number) => {
      const [note] = notes(bearingOn(part, 'bearing-608zz', [0, 0, zMm]));
      expect(note.why).toContain('has a 6000 seat');
      return (note.remedies ?? []).length;
    };
    for (const fromFarEnd of [false, true]) {
      const seated = journal(rod(), '6000', { atMm: 4, fromFarEnd });
      const ringed = putModifier(seated, {
        id: 'groove', kind: 'ring-groove', name: 'Ring groove 1', face: { featureId: 'journal', face: 'journal' }, atMm: 2, fromFarEnd, standard: { component: 'retaining-ring', standard: 'din471' }, metadata: {},
      });
      expect(failureOf(ringed)).toBeUndefined();
      expect(offered(ringed, fromFarEnd ? 5 : 88)).toBe(1);
    }
    expect(offered(journal(rod(9), '6000'), 92)).toBe(0);
    expect(offered(journal(rod(6), '6000'), 92)).toBe(1);
  });
});

describe('the drawing', () => {
  const callouts = (part: PartDocument) => planDimensions({ geometry: geometryOf(kernel, part), features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });

  it('calls out a bore with its fit, depth and bearing, and the bore behind it', () => {
    const plan = callouts(bore(plate()));
    expect(plan.callouts.map(item => item.text).sort()).toEqual(['Ø20 THRU', 'Ø22 H7 × 7 DEEP, 608 SEAT']);
    expect(plan.findings).toEqual([]);
    expect(callouts(bore(plate(), '608', { rotating: 'housing', depthMm: 12 })).callouts.map(item => item.text).sort()).toEqual(['Ø20 × 12 DEEP', 'Ø22 M7 × 7 DEEP, 608 SEAT']);
  });

  it('gives the bore behind the shoulder its own depth, apart from a plain hole as wide', () => {
    const wide = extruded('Housing', { rectangle: [80, 40] }, 20), seated = bore(wide, '608', { depthMm: 12 });
    const plan = callouts(add(seated, 'hole', { face: topFace(kernel, seated), at: [60, 20], diameterMm: 20, depthMm: 5 }));
    expect(plan.callouts.map(item => item.text).sort()).toEqual(['Ø20 × 12 DEEP', 'Ø20 × 5 DEEP', 'Ø22 H7 × 7 DEEP, 608 SEAT']);
  });

  it('measures the bore behind the shoulder from the face a later recess leaves', () => {
    const blank = plate(), seated = bore(blank, '608', { depthMm: 12 });
    const plan = callouts(add(seated, 'hole', { face: topFace(kernel, blank), at: [20, 20], diameterMm: 30, depthMm: 4 }));
    expect(plan.callouts.map(item => item.text)).toEqual(expect.arrayContaining(['Ø20 × 8 DEEP', 'Ø22 H7 × 3 DEEP, 608 SEAT']));
  });

  it('calls out a journal with its fit and bearing, and locates its shoulder', () => {
    const plan = callouts(journal(shaft()));
    expect(plan.callouts.map(item => item.text).sort()).toEqual(['Ø10.5', 'Ø20', 'Ø8 js5, 608 SEAT']);
    expect(plan.dimensions.map(item => item.label).sort()).toEqual(expect.arrayContaining(['100', '92', '93']));
  });

  it('keeps the thread cut on a journal', () => {
    const threaded = (lengthMm: number | null) => {
      const seated = journal(shaft(), '608', { atMm: 10 });
      return callouts(add(seated, 'thread', { face: { featureId: 'journal', face: 'journal' }, designation: 'M8x1.25', diameterMm: 8, pitchMm: 1.25, lengthMm })).callouts.map(item => item.text);
    };
    expect(threaded(9)).toContain('Ø8 js5, 608 SEAT, M8×1.25 × 9 THREAD');
    expect(threaded(null)).toContain('Ø8 js5, 608 SEAT, M8×1.25 THREAD');
  });
});
