/* Studies: creating one, binding it to real named faces and mates, what keeps it
 * unresolved, and what automation proposes for it. */
import { describe, expect, it } from 'vitest';
import type { DesignBrief, FaceReference, PartDocument, Study, StudyFixture, StudyLoad } from './documents';
import { type MateMotion, newAssembly, newPart, resolvePart } from './documents';
import { openDocument, saveDocument } from './documentFile';
import { addMate, anchorsOf, removeInstance, removeMate } from './mates';
import type { Rebuilt } from './partSolid';
import { extrudeSketch, extrusionOf, putModifier, removeModifier, setExtrusionDepth } from './partAuthoring';
import { acceptProposal, acceptProposals, pendingProposals, reopenProposal } from './proposals';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import {
  analysisRefusal, checkStudy, createStudy, putFixture, putLoad, removeStudy, studyFor, studyStatus, type KnownFaces,
} from './studies';
import { proposeStudy, studyProposals } from './studyAutomation';
import { faceLabels } from './topologyLabels';
import { insertComponent } from './useAssembly';
import { insertItem } from '../library/part';
import { faceKey } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import { inProcessKernel } from '../test/inProcessKernel';
import { solverResult } from '../solver/testResult';

const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };

/** A length × width × depth block sketched on XY and extruded, as the workspace makes one. */
function block(name: string, length = 100, width = 30, depth = 10): PartDocument {
  let part = newPart(name);
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [length, 0], [length, width], [0, width]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = finishSketch(part, sketch);
  part = extrudeSketch(part, sketch.id, depth);
  return { ...part, material: aluminum };
}

const kernel = inProcessKernel();
/** The part's faces as the kernel names them. */
async function facesOf(part: PartDocument) {
  const { solid, failure } = await kernel.evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  const known: KnownFaces = failure ? { problem: failure.message } : { keys: new Set(faces.map(face => face.key)) };
  const face = (label: string): FaceReference => faces.find(item => item.label === label)!.item.ref;
  return { faces, known, face };
}

const fixture = (face: FaceReference): StudyFixture =>
  ({ id: 'fix', name: 'Base held', target: { kind: 'face', face }, provenance: 'user-stated', reason: 'Set by you.' });
const force = (face: FaceReference, forceN: [number, number, number] | null = [0, 0, -12]): StudyLoad =>
  ({ id: 'push', name: 'Push', kind: 'force', target: { kind: 'face', face }, forceN, provenance: 'user-stated', reason: 'Set by you.' });

const studyOfPart = (part: PartDocument) => {
  const made = createStudy(part, null);
  return { ...made, study: studyFor(made.document, null)! };
};

describe('creating a study', () => {
  it('adds one empty study to a part, and returns that one when asked again', () => {
    const part = block('Bracket');
    const made = createStudy(part, null);
    expect(made.document.studies).toEqual([{ id: made.studyId, name: 'Bracket study', instanceId: null, fixtures: [], loads: [], metadata: {} }]);
    expect(createStudy(made.document, null)).toEqual(made);
    expect(part.studies).toBeUndefined();
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(made.document)))).document).toEqual(made.document);
  });

  it('keeps a solved result through save and reopen', () => {
    const made = createStudy(block('Bracket'), null);
    const study = studyFor(made.document, null)!;
    const result = solverResult();
    const saved = { ...made.document, studies: [{ ...study, solvedResult: {
      fingerprint: 'solved-against', documentRevision: made.document.revision,
      geometryRevision: 'geometry-1', result, notes: ['The whole face is held.'],
    } }] };
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(saved)))).document as PartDocument;
    expect(reopened.studies?.[0].solvedResult).toMatchObject({
      fingerprint: 'solved-against', documentRevision: 1, geometryRevision: 'geometry-1',
      result: { kind: 'solver_result', summary: result.summary }, notes: ['The whole face is held.'],
    });
  });

  it('opens a 2.18 study file without inventing a result', () => {
    const file = JSON.parse(JSON.stringify(saveDocument(createStudy(block('Bracket'), null).document)));
    file.schema_version = '2.18';
    const reopened = openDocument(file).document as PartDocument;
    expect(reopened.studies?.[0].solvedResult).toBeUndefined();
  });

  it('studies a component of an assembly, and drops the study with the component', () => {
    const inserted = insertComponent(newAssembly(), block('Link'));
    const made = createStudy(inserted.assembly, inserted.instanceId);
    expect(studyFor(made.document, inserted.instanceId)?.name).toBe('Link study');
    expect(removeInstance(made.document, inserted.instanceId).studies).toEqual([]);
  });

  it('refuses a part with no solid, and a standard part, which is checked instead', () => {
    expect(() => createStudy(newPart('Empty'), null)).toThrow('Model this part');
    const standard: PartDocument = { ...block('Screw'), source: { kind: 'library', libraryId: 'fasteners', itemId: 'm5', version: '1' } };
    expect(analysisRefusal(standard)).toContain('Standard parts');
    expect(() => createStudy(standard, null)).toThrow('Standard parts');
    expect(studyStatus(standard, null, { keys: new Set() })).toBe('Not analyzed');
  });

  it('refuses a second study of one part, and a mate binding with no assembly', () => {
    const { document, study } = studyOfPart(block('Bracket'));
    expect(() => openDocument({ ...saveDocument(document), document: { ...document, studies: [study, { ...study, id: 'other' }] } }))
      .toThrow('one study');
    const bound: StudyFixture = { id: 'f', name: 'Held', target: { kind: 'mate', mateId: 'm' }, provenance: 'user-stated', reason: 'Set by you.' };
    expect(() => putFixture(document, study.id, bound)).toThrow('no mates');
  });
});

describe('checking a study', () => {
  it('stays unresolved until it has a material, a fixture and a sized load', async () => {
    const { document, study } = studyOfPart({ ...block('Bracket'), material: null });
    const { known, face } = await facesOf(document);
    const check = (current: PartDocument) => checkStudy(current, studyFor(current, null)!, known);

    expect(check(document)).toMatchObject({ state: 'unresolved', issues: [
      'Assign a material to Bracket.', 'Add a fixture: what holds this part.', 'Add a load: what pushes or pulls on it.',
    ] });
    let next = putFixture({ ...document, material: aluminum }, study.id, fixture(face('Bottom face')));
    next = putLoad(next, study.id, force(face('Top face'), null));
    expect(check(next).issues).toEqual(['Push: enter its size and direction.']);
    next = putLoad(next, study.id, force(face('Top face'), [0, 0, 0]));
    expect(check(next).issues).toEqual(['Push is zero.']);
    next = putLoad(next, study.id, force(face('Bottom face')));
    expect(check(next).issues).toEqual(['Push acts where the part is held, so it would do nothing.']);
    next = putLoad(next, study.id, force(face('Top face')));
    expect(check(next)).toMatchObject({ state: 'defined', issues: [] });
    expect(studyStatus(next, null, known)).toBe('Not solved');
  });

  it('does not call a study defined while its faces are still being built', async () => {
    const { document, study } = studyOfPart(block('Bracket'));
    const { face } = await facesOf(document);
    const next = putLoad(putFixture(document, study.id, fixture(face('Bottom face'))), study.id, force(face('Top face')));
    expect(checkStudy(next, studyFor(next, null)!, { building: true }).state).toBe('checking');
    expect(checkStudy(next, studyFor(next, null)!, { problem: 'The kernel is not running.' }).state).toBe('unresolved');
  });

  it('keeps its bindings through a parameter edit, and says which one a removed feature broke', async () => {
    const plain = block('Bracket', 100, 30, 10);
    const top = (await facesOf(plain)).face('Top face');
    const drilled = putModifier(plain, { id: 'hole', kind: 'hole', name: 'Hole 1', face: top, at: [20, 15], diameterMm: 6, depthMm: null, metadata: {} });
    const before = await facesOf(drilled);
    const wall = before.faces.find(item => item.label === 'Hole 1 wall')!.item.ref;
    let { document, studyId } = createStudy(drilled, null);
    document = putFixture(document, studyId, fixture(wall));
    document = putLoad(document, studyId, force(before.face('Top face')));
    const study = () => studyFor(document, null)!;
    expect(checkStudy(document, study(), before.known).state).toBe('defined');

    // A deeper extrusion and a wider hole rebuild every face; the names still find them.
    document = setExtrusionDepth(document, extrusionOf(document)!.id, 25);
    document = putModifier(document, { id: 'hole', kind: 'hole', name: 'Hole 1', face: top, at: [60, 12], diameterMm: 11, depthMm: null, metadata: {} });
    const after = await facesOf(document);
    expect(after.faces.find(item => item.key === faceKey(wall))!.item.areaMm2).toBeGreaterThan(before.faces.find(item => item.key === faceKey(wall))!.item.areaMm2);
    expect(checkStudy(document, study(), after.known)).toMatchObject({ state: 'defined', issues: [] });

    document = removeModifier(document, 'hole');
    const gone = checkStudy(document, study(), (await facesOf(document)).known);
    expect(gone.state).toBe('unresolved');
    expect(gone.issues).toEqual(['Base held: its face is no longer on the part.']);
    expect([...gone.broken]).toEqual(['fix']);
  });
});

const rebuilt: Rebuilt = () => null;

/** Base, Arm and Tip in a row along X, revolute about one axis, the base grounded, with a 2 kg payload. */
function arm(payload: DesignBrief | null = {
  statement: 'A robot arm, 2 kg payload', templateId: null,
  requirements: [{ id: 'payload', label: 'Payload', value: 2, unit: 'kg', provenance: 'user-stated' }],
}, motion: MateMotion = 'driven', axis: 'Y' | 'Z' = 'Y', kind: 'revolute' | 'slider' = 'revolute') {
  let assembly = { ...newAssembly('Arm'), ...payload ? { brief: payload } : {} };
  const ids = ['Base', 'Arm', 'Tip'].map(name => {
    const next = insertComponent(assembly, block(name, 100, 20, 20));
    assembly = next.assembly;
    return next.instanceId;
  });
  const mates = ids.slice(1).map((id, i) => {
    const next = addMate(assembly, { kind, axis, motion, limits: null, base: { instanceId: ids[i], anchorId: '+X' }, moving: { instanceId: id, anchorId: '-X' } });
    assembly = next.assembly;
    return next.mateId;
  });
  return { assembly, ids, mates };
}

/** 100 × 20 × 20 mm of aluminum. */
const blockKg = 100 * 20 * 20 * 1e-9 * 2700;

async function proposed(assembly: ReturnType<typeof arm>['assembly'], instanceId: string) {
  const made = createStudy(assembly, instanceId);
  const { faces, known } = await facesOf(resolvePart(made.document, made.document.instances.find(item => item.id === instanceId)!.reference));
  return { ...made, known, faces, document: proposeStudy({ document: made.document, studyId: made.studyId, faces, rebuilt }) };
}
const records = (document: { proposals: ReturnType<typeof arm>['assembly']['proposals'] }) => document.proposals.flatMap(proposal => proposal.changes)
  .flatMap(change => change.collection === 'studyFixtures' || change.collection === 'studyLoads' ? [change.after!] : []);

describe('proposed loads and fixtures', () => {
  it('holds a middle link at its ground-side mate and puts gravity, outboard weight, payload and motor reaction on it', async () => {
    const { assembly, ids, mates } = arm();
    const { document } = await proposed(assembly, ids[1]);
    const [held, gravity, weight, payload, reaction] = records(document);
    expect(records(document)).toHaveLength(5);
    expect(held).toMatchObject({ target: { kind: 'mate', mateId: mates[0] }, provenance: 'inferred' });
    expect(gravity).toMatchObject({ kind: 'gravity', accelerationMS2: [0, 0, -9.80665], provenance: 'defaulted' });
    expect(weight).toMatchObject({ kind: 'force', target: { kind: 'mate', mateId: mates[1] }, provenance: 'estimated' });
    expect((weight as unknown as { forceN: number[] }).forceN[2]).toBeCloseTo(-blockKg * 9.80665, 2);
    expect(payload).toMatchObject({ kind: 'force', forceN: [0, 0, -19.61], provenance: 'user-stated' });
    // The tip's weight acts 50 mm beyond the joint and the payload hangs at its far end, 100 mm beyond.
    expect(reaction).toMatchObject({ kind: 'moment', name: expect.stringContaining('Motor reaction'), provenance: 'estimated' });
    const [x, y, z] = (reaction as unknown as { momentNm: number[] }).momentNm;
    expect(y).toBeCloseTo(blockKg * 9.80665 * 0.05 + 2 * 9.80665 * 0.1, 2);
    expect([x, z]).toEqual([0, 0]);
    // Every suggestion says why, and nothing has joined the study.
    expect(document.proposals.every(proposal => proposal.status === 'pending' && proposal.rationale.length > 0)).toBe(true);
    expect(document.studies![0]).toMatchObject({ fixtures: [], loads: [] });
  });

  it('counts standard parts beyond a joint at their published mass, and names one without', async () => {
    let { assembly, ids } = arm(null);
    // A motor and a screw with no published mass, both fastened to the tip.
    for (const itemId of ['motor-nema17-17hs19-2004s1', 'iso4762-m5x8-8.8']) {
      assembly = insertItem(assembly, itemId);
      const added = assembly.instances[assembly.instances.length - 1].id;
      assembly = addMate(assembly, {
        kind: 'fastened', axis: 'Z', limits: null,
        base: { instanceId: ids[2], anchorId: '+X' }, moving: { instanceId: added, anchorId: anchorsOf(assembly, added, rebuilt)[0].id },
      }).assembly;
    }
    const { document } = await proposed(assembly, ids[1]);
    const weight = records(document).find(record => record.name === 'Weight beyond Revolute 2')!;
    expect((weight as unknown as { forceN: number[] }).forceN[2]).toBeCloseTo(-(blockKg + 0.39) * 9.80665, 2);
    const why = document.proposals.find(proposal => proposal.title.startsWith('Load: weight carried'))!.rationale.join(' ');
    expect(why).toContain('published masses of standard parts');
    expect(why).toContain('M5 × 8 socket head cap screw, class 8.8 has no known mass, so its weight is not included.');
  });

  it('reacts a motor only at a driven joint: a free one passes nothing on about its axis', async () => {
    const moments = async (motion: MateMotion, axis: 'Y' | 'Z') => {
      const { assembly, ids } = arm(undefined, motion, axis);
      const { document } = await proposed(assembly, ids[1]);
      return records(document).flatMap(record => 'momentNm' in record ? [[record.name.replace(/ at .*/, ''), record.momentNm![1] > 0]] : []);
    };
    // Weight hanging along X turns about Y: all of it is about a Y joint's axis, none about a Z joint's.
    expect(await moments('driven', 'Y')).toEqual([['Motor reaction', true]]);
    expect(await moments('static', 'Y')).toEqual([['Joint moment', true]]);
    expect(await moments('free', 'Y')).toEqual([]);
    expect(await moments('free', 'Z')).toEqual([['Joint moment', true]]);
    expect(await moments('driven', 'Z')).toEqual([['Joint moment', true]]);
  });

  it('carries no weight through a free joint along the way it slides', async () => {
    const forces = async (motion: MateMotion) => {
      const { assembly, ids } = arm(undefined, motion, 'Z', 'slider');
      const { document } = await proposed(assembly, ids[1]);
      return records(document).flatMap(record => 'forceN' in record ? [record.name] : []);
    };
    expect(await forces('free')).toEqual([]);
    expect(await forces('driven')).toHaveLength(2);
  });

  it('puts the payload on the far face of the last link, and becomes a defined study once accepted', async () => {
    const { assembly, ids, mates } = arm();
    const { document, faces, known } = await proposed(assembly, ids[2]);
    const [held, , payload] = records(document);
    expect(held).toMatchObject({ target: { kind: 'mate', mateId: mates[1] } });
    expect(payload).toMatchObject({ name: 'Payload', forceN: [0, 0, -19.61], target: { kind: 'face', face: faces.find(face => face.label === 'Right face')!.item.ref } });

    const accepted = acceptProposals(document, pendingProposals(document).map(item => item.id));
    const study = studyFor(accepted, ids[2])!;
    expect([study.fixtures.length, study.loads.length]).toEqual([1, 2]);
    expect(checkStudy(accepted, study, known)).toMatchObject({ state: 'defined', issues: [] });

    // Asking again offers nothing new, and undoing one decision takes just that record out.
    expect(() => proposeStudy({ document: accepted, studyId: study.id, faces, rebuilt })).toThrow('Nothing new');
    const undone = reopenProposal(accepted, accepted.proposals[2].id);
    expect(studyFor(undone, ids[2])!.loads.map(load => load.name)).toEqual(['Gravity']);
    expect(removeStudy(undone, study.id)).toMatchObject({ studies: [], proposals: [] });
  });

  it('proposes no payload without a recorded one, and reports a mate that is removed', async () => {
    const { assembly, ids, mates } = arm(null);
    const { document, known } = await proposed(assembly, ids[2]);
    expect(records(document).map(record => record.name)).toEqual(['Held at Revolute 2', 'Gravity']);
    const accepted = acceptProposals(document, pendingProposals(document).map(item => item.id));
    const broken = removeMate(accepted, mates[1]);
    expect(checkStudy(broken, studyFor(broken, ids[2])!, known).issues).toEqual(['Held at Revolute 2: its mate no longer joins this part.']);
  });

  it('holds a part on its own by its holes, one fastener each', async () => {
    const plain = block('Plate', 80, 40, 6);
    const top = (await facesOf(plain)).face('Top face');
    let plate = plain;
    for (const [n, u] of [[1, 12], [2, 68]]) {
      plate = putModifier(plate, { id: `hole-${n}`, kind: 'hole', name: `Hole ${n}`, face: top, at: [u, 20], diameterMm: 5, depthMm: null, metadata: {} });
    }
    const made = createStudy(plate, null);
    const { faces } = await facesOf(plate);
    const proposals = studyProposals({ document: made.document, studyId: made.studyId, faces, rebuilt });
    expect(proposals.map(proposal => proposal.title)).toEqual(['Fixture: fastener at Hole 1', 'Fixture: fastener at Hole 2', 'Load: gravity on the part']);
    const accepted = acceptProposal({ ...made.document, proposals: proposals as PartDocument['proposals'] }, proposals[0].id);
    expect((studyFor(accepted, null) as Study).fixtures[0].target).toMatchObject({ kind: 'face', face: { featureId: 'hole-1' } });
  });
});
