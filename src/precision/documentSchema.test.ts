/* The unified document schema on the frontend. The fixtures are shared with
 * tests/test_document_schema.py, so both sides are held to the same files. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import invalidCases from '../../tests/fixtures/documents/invalid-cases.json';
import featured from '../../tests/fixtures/documents/featured.mfpart.json';
import referenced from '../../tests/fixtures/documents/referenced.mfpart.json';
import shafted from '../../tests/fixtures/documents/shafted.mfpart.json';
import invalidShaftCases from '../../tests/fixtures/documents/invalid-shaft-cases.json';
import seated from '../../tests/fixtures/documents/seated.mfpart.json';
import invalidSeatCases from '../../tests/fixtures/documents/invalid-seat-cases.json';
import fitted from '../../tests/fixtures/documents/fitted.mfassembly.json';
import invalidFittingCases from '../../tests/fixtures/documents/invalid-fitting-cases.json';
import invalidFeatureCases from '../../tests/fixtures/documents/invalid-feature-cases.json';
import invalidModelingCases from '../../tests/fixtures/documents/invalid-modeling-cases.json';
import invalidLoftCases from '../../tests/fixtures/documents/invalid-loft-cases.json';
import lofted from '../../tests/fixtures/documents/lofted.mfpart.json';
import invalidReferenceCases from '../../tests/fixtures/documents/invalid-reference-cases.json';
import modeled from '../../tests/fixtures/documents/modeled.mfpart.json';
import lined from '../../tests/fixtures/documents/lined.mfpart.json';
import invalidLineCases from '../../tests/fixtures/documents/invalid-line-distance-cases.json';
import full from '../../tests/fixtures/documents/full.mfassembly.json';
import wired from '../../tests/fixtures/documents/wired.mfassembly.json';
import laidOut from '../../tests/fixtures/documents/laid-out.mfassembly.json';
import gripper from '../../tests/fixtures/documents/gripper.mfassembly.json';
import invalidGripperCases from '../../tests/fixtures/documents/invalid-gripper-cases.json';
import invalidHollowCases from '../../tests/fixtures/documents/invalid-hollow-cases.json';
import hollowed from '../../tests/fixtures/documents/hollowed.mfassembly.json';
import lifted from '../../tests/fixtures/documents/lifted.mfassembly.json';
import invalidWristCases from '../../tests/fixtures/documents/invalid-wrist-cases.json';
import wound from '../../tests/fixtures/documents/wound.mfassembly.json';
import wristed from '../../tests/fixtures/documents/wristed.mfassembly.json';
import personed from '../../tests/fixtures/documents/personed.mfassembly.json';
import v254Personed from '../../tests/fixtures/documents/v254-personed.mfassembly.json';
import v253Arm from '../../tests/fixtures/documents/v253-arm-designed.mfassembly.json';
import v253Hand from '../../tests/fixtures/documents/v253-hand-designed.mfassembly.json';
import v253Hips from '../../tests/fixtures/documents/v253-hips-designed.mfassembly.json';
import v253Personed from '../../tests/fixtures/documents/v253-personed.mfassembly.json';
import v253Trunk from '../../tests/fixtures/documents/v253-trunk-only.mfassembly.json';
import v253Whole from '../../tests/fixtures/documents/v253-whole-body.mfassembly.json';
import invalidPersonCases from '../../tests/fixtures/documents/invalid-person-cases.json';
import seedDocuments from '../../tests/fixtures/documents/seed-project.documents.json';
import v1Assembly from '../../tests/fixtures/documents/v1-assembly.mfassembly.json';
import v1Part from '../../tests/fixtures/documents/v1-part.mfpart.json';
import v21Assembly from '../../tests/fixtures/documents/v21-assembly.mfassembly.json';
import v21Mated from '../../tests/fixtures/documents/v21-mated.mfassembly.json';
import v21Part from '../../tests/fixtures/documents/v21-part.mfpart.json';
import v22Assembly from '../../tests/fixtures/documents/v22-assembly.mfassembly.json';
import v24Assembly from '../../tests/fixtures/documents/v24-assembly.mfassembly.json';
import v24Mated from '../../tests/fixtures/documents/v24-mated.mfassembly.json';
import v24Part from '../../tests/fixtures/documents/v24-part.mfpart.json';
import v25Assembly from '../../tests/fixtures/documents/v25-assembly.mfassembly.json';
import v25Part from '../../tests/fixtures/documents/v25-part.mfpart.json';
import v22Part from '../../tests/fixtures/documents/v22-part.mfpart.json';
import v27Mated from '../../tests/fixtures/documents/v27-mated.mfassembly.json';
import v27Part from '../../tests/fixtures/documents/v27-part.mfpart.json';
import v29Assembly from '../../tests/fixtures/documents/v29-assembly.mfassembly.json';
import v29Part from '../../tests/fixtures/documents/v29-part.mfpart.json';
import v29StandardParts from '../../tests/fixtures/documents/v29-standard-parts.mfassembly.json';
import v2Assembly from '../../tests/fixtures/documents/v2-assembly.mfassembly.json';
import v2Mated from '../../tests/fixtures/documents/v2-mated.mfassembly.json';
import v2Part from '../../tests/fixtures/documents/v2-part.mfpart.json';
import v27Assembly from '../../tests/fixtures/documents/v27-assembly.mfassembly.json';
import v28Assembly from '../../tests/fixtures/documents/v28-assembly.mfassembly.json';
import v28Part from '../../tests/fixtures/documents/v28-part.mfpart.json';
import standardParts from '../../tests/fixtures/documents/standard-parts.mfassembly.json';
import studied from '../../tests/fixtures/documents/studied.mfassembly.json';
import invalidStudyCases from '../../tests/fixtures/documents/invalid-study-cases.json';
import v210Assembly from '../../tests/fixtures/documents/v210-assembly.mfassembly.json';
import v210Part from '../../tests/fixtures/documents/v210-part.mfpart.json';
import v210StandardParts from '../../tests/fixtures/documents/v210-standard-parts.mfassembly.json';
import v211Assembly from '../../tests/fixtures/documents/v211-assembly.mfassembly.json';
import v211Part from '../../tests/fixtures/documents/v211-part.mfpart.json';
import v211StandardParts from '../../tests/fixtures/documents/v211-standard-parts.mfassembly.json';
import v211Studied from '../../tests/fixtures/documents/v211-studied.mfassembly.json';
import v26Assembly from '../../tests/fixtures/documents/v26-assembly.mfassembly.json';
import v26Part from '../../tests/fixtures/documents/v26-part.mfpart.json';
import v212Assembly from '../../tests/fixtures/documents/v212-assembly.mfassembly.json';
import v212Part from '../../tests/fixtures/documents/v212-part.mfpart.json';
import v212StandardParts from '../../tests/fixtures/documents/v212-standard-parts.mfassembly.json';
import v212Studied from '../../tests/fixtures/documents/v212-studied.mfassembly.json';
import decided from '../../tests/fixtures/documents/decided.mfassembly.json';
import evidenced from '../../tests/fixtures/documents/evidenced.mfassembly.json';
import invalidEvidenceCases from '../../tests/fixtures/documents/invalid-evidence-cases.json';
import invalidDecisionCases from '../../tests/fixtures/documents/invalid-decision-cases.json';
import v213Assembly from '../../tests/fixtures/documents/v213-assembly.mfassembly.json';
import v213Part from '../../tests/fixtures/documents/v213-part.mfpart.json';
import v213StandardParts from '../../tests/fixtures/documents/v213-standard-parts.mfassembly.json';
import v213Studied from '../../tests/fixtures/documents/v213-studied.mfassembly.json';
import v213Decided from '../../tests/fixtures/documents/v213-decided.mfassembly.json';
import v214Assembly from '../../tests/fixtures/documents/v214-assembly.mfassembly.json';
import v214Part from '../../tests/fixtures/documents/v214-part.mfpart.json';
import v214StandardParts from '../../tests/fixtures/documents/v214-standard-parts.mfassembly.json';
import v214Studied from '../../tests/fixtures/documents/v214-studied.mfassembly.json';
import v216Assembly from '../../tests/fixtures/documents/v216-assembly.mfassembly.json';
import v216Decided from '../../tests/fixtures/documents/v216-decided.mfassembly.json';
import v216Part from '../../tests/fixtures/documents/v216-part.mfpart.json';
import v216Printed from '../../tests/fixtures/documents/v216-printed.mfpart.json';
import v216StandardParts from '../../tests/fixtures/documents/v216-standard-parts.mfassembly.json';
import v216Studied from '../../tests/fixtures/documents/v216-studied.mfassembly.json';
import drawn from '../../tests/fixtures/documents/drawn.mfpart.json';
import invalidDrawingCases from '../../tests/fixtures/documents/invalid-drawing-cases.json';
import v215Assembly from '../../tests/fixtures/documents/v215-assembly.mfassembly.json';
import v215Decided from '../../tests/fixtures/documents/v215-decided.mfassembly.json';
import v215Part from '../../tests/fixtures/documents/v215-part.mfpart.json';
import v215Printed from '../../tests/fixtures/documents/v215-printed.mfpart.json';
import v215StandardParts from '../../tests/fixtures/documents/v215-standard-parts.mfassembly.json';
import v215Studied from '../../tests/fixtures/documents/v215-studied.mfassembly.json';
import fabricated from '../../tests/fixtures/documents/fabricated.mfpart.json';
import invalidFabricationCases from '../../tests/fixtures/documents/invalid-fabrication-cases.json';
import v217Assembly from '../../tests/fixtures/documents/v217-assembly.mfassembly.json';
import v217Decided from '../../tests/fixtures/documents/v217-decided.mfassembly.json';
import v217Part from '../../tests/fixtures/documents/v217-part.mfpart.json';
import v217Printed from '../../tests/fixtures/documents/v217-printed.mfpart.json';
import v217StandardParts from '../../tests/fixtures/documents/v217-standard-parts.mfassembly.json';
import v217Studied from '../../tests/fixtures/documents/v217-studied.mfassembly.json';
import v217Drawn from '../../tests/fixtures/documents/v217-drawn.mfpart.json';
import v214Decided from '../../tests/fixtures/documents/v214-decided.mfassembly.json';
import v214Printed from '../../tests/fixtures/documents/v214-printed.mfpart.json';
import printed from '../../tests/fixtures/documents/printed.mfpart.json';
import invalidPrintCases from '../../tests/fixtures/documents/invalid-print-cases.json';
import { memoryProject } from '../test/memoryDirectory';
import { documentSolids } from './documentAdapter';
import { openDocument, saveDocument } from './documentFile';
import { assertShape } from './documentSchema';
import { upgradeDocumentFile } from './documentUpgrade';
import { DOCUMENT_SCHEMA_VERSION, insertPart, newAssembly, newPart, type AssemblyDocument, type DocumentFile } from './documents';
import { encode, PROJECT_MANIFEST, sha256 } from './projectDirectory';
import { sampleAssemblyDocument } from './sampleAssembly';
import { DOCUMENT_INDEX, SavedDocuments } from './savedDocuments';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { extrudeSketch, setPartVisibility } from './partAuthoring';

/** A 2.4 part differs from the current version only in that number; an assembly also
 * gains the empty system tree and wiring. */
const added = { nodes: [], nets: [], routes: [] };
const current = <T extends object>(fixture: T) => ({ ...fixture, schema_version: DOCUMENT_SCHEMA_VERSION });
const currentPart = current(v24Part);
const currentAssembly = current({ ...v24Assembly, document: { ...v24Assembly.document, ...added } });

/** An assembly saved before wiring, as it opens now. */
const unwired = <T extends { document: object }>(file: T) => current({ ...file, document: { ...file.document, nets: [], routes: [] } });

/** The same file with its mate ends as they were before they had connector frames. */
const unframed = <T,>(file: T): T => JSON.parse(JSON.stringify(file, (_, value: unknown) =>
  value && typeof value === 'object' && 'instanceId' in value && 'portId' in value ? { ...value, frame: null } : value)) as T;

const patched = (source: unknown, changes: Record<string, unknown>) => {
  const result = structuredClone(source) as Record<string, never>;
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.slice(1).split('/'), last = keys.pop()!;
    let target = result as Record<string, unknown>;
    for (const key of keys) target = target[key] as Record<string, unknown>;
    target[last] = value;
  }
  return result;
};

describe('documents shared with the backend', () => {
  it('writes documents that satisfy the generated schema', () => {
    let part = newPart();
    let draft = newDraft(newSketch(part.datumPlanes[0].id));
    for (const uv of [[0, 0], [40, 0], [40, 20]] as [number, number][]) draft = addPoint(draft, uv, 'line');
    const { sketch } = closeLoop(draft);
    part = finishSketch(part, sketch);
    part = extrudeSketch(part, sketch.id, 8);
    part = setPartVisibility(part, { kind: 'planes' }, true);
    const assembly = insertPart(newAssembly(), part);
    for (const document of [newPart(), newAssembly(), part, assembly, sampleAssemblyDocument()]) {
      const file = saveDocument(document);
      expect(file.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
      expect(() => assertShape('DocumentFile', JSON.parse(JSON.stringify(file)))).not.toThrow();
    }
  });

  it.each([['full', full], ['featured', featured], ['modeled', modeled], ['referenced', referenced], ['line distances', lined], ['standard parts', standardParts], ['studied', studied], ['part', currentPart], ['assembly', currentAssembly]])('round-trips the %s fixture unchanged', (_, fixture) => {
    const file = openDocument(fixture);
    expect(file).toEqual(fixture);
    expect(saveDocument(file.document, file)).toEqual(fixture);
  });

  it('displays the parts of the full fixture at their transforms', () => {
    const [servo, link] = documentSolids(openDocument(full).document);
    expect(servo.position).toEqual([0, 0, 18]);
    expect(link.feature).toMatchObject({ kind: 'profile-extrusion', depthMm: 6 });
  });

  it.each(invalidReferenceCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(referenced, set as Record<string, unknown>))).toThrow();
  });

  it.each(invalidFeatureCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(featured, set as Record<string, unknown>))).toThrow();
  });

  it.each(invalidModelingCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(modeled, set as Record<string, unknown>))).toThrow();
  });

  it('keeps a part with a bearing journal and a bearing bore', () => {
    const file = openDocument(seated);
    expect(file).toEqual(seated);
    expect(saveDocument(file.document, file)).toEqual(seated);
  });

  it.each(invalidSeatCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(seated, set as unknown as Record<string, unknown>))).toThrow();
  });

  it('reads and saves inserts, rivets, springs, couplings, bore rings and a coupling shaft end unchanged', () => {
    const file = openDocument(fitted);
    expect(file).toEqual(fitted);
    expect(saveDocument(file.document, file)).toEqual(fitted);
  });

  it.each(invalidFittingCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(fitted, set as unknown as Record<string, unknown>))).toThrow();
  });

  // 2.43 adds only new kinds of reference and the coupling seat, so a 2.42 file changes its number alone.
  it.each([['shafted', shafted], ['seated', seated]])('opens a 2.42 %s part unchanged as the current version', (_name, saved) => {
    expect(openDocument({ ...saved, schema_version: '2.42' })).toEqual({ ...saved, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // 2.42 adds only the bearing seat feature, so a 2.41 file changes its number alone.
  it('opens a 2.41 shaft unchanged as the current version', () => {
    expect(openDocument({ ...shafted, schema_version: '2.41' })).toEqual({ ...shafted, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it.each(['2.27', '2.28', '2.29', '2.30', '2.31', '2.32', '2.33', '2.34', '2.35', '2.36', '2.37', '2.38', '2.39', '2.40', '2.41', '2.42', '2.43', '2.44', '2.45', '2.46'])('opens a %s part with planes, patterns and threads unchanged as the current version', version => {
    expect(openDocument({ ...referenced, schema_version: version })).toEqual({ ...referenced, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // Every step since 2.29 adds only optional fields, feature kinds and metadata records, so it changes the number alone.
  it.each(['2.29', '2.30', '2.31', '2.32', '2.33', '2.34', '2.35', '2.36', '2.37', '2.38', '2.39', '2.40', '2.41', '2.42', '2.43', '2.44', '2.45', '2.46'])('opens a %s part with sketches on faces and revolves unchanged as the current version', version => {
    expect(openDocument({ ...modeled, schema_version: version })).toEqual({ ...modeled, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it.each(invalidLineCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(lined, set as unknown as Record<string, unknown>))).toThrow();
  });

  it('round trips an assembly with a wrist control', () => {
    expect(saveDocument(openDocument(wristed).document)).toEqual(wristed);
  });

  it.each(invalidWristCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(wristed, set as unknown as Record<string, unknown>))).toThrow();
  });

  it('round trips an assembly designed for a person, whose head and trunk have no side', () => {
    expect(saveDocument(openDocument(personed).document)).toEqual(personed);
    for (const regions of [['head-neck'], ['trunk'], ['head-neck', 'trunk']]) {
      const alone = patched(personed, { '/document/person/regions': regions, '/document/person/arms': null });
      expect(saveDocument(openDocument(alone).document)).toEqual(alone);
    }
    // A side is kept for every region when any of them is one there are two of.
    const mixed = patched(personed, { '/document/person/regions': ['shoulder', 'trunk'] });
    expect(saveDocument(openDocument(mixed).document)).toEqual(mixed);
  });

  it('holds one design for both arms, both legs or the whole body', () => {
    for (const [regions, arms, legs] of [
      [['shoulder', 'elbow', 'hand'], 'both', null], [['hip', 'thigh', 'knee'], null, 'both'],
      [['shoulder', 'hand', 'trunk', 'hip', 'knee'], 'both', 'both'], [['forearm', 'hip'], 'left', 'right'],
    ] as const) {
      const design = patched(personed, { '/document/person/regions': regions, '/document/person/arms': arms, '/document/person/legs': legs });
      expect(openDocument(design).document).toMatchObject({ person: { regions, arms, legs, heightMm: 1750 } });
      expect(saveDocument(openDocument(design).document)).toEqual(design);
    }
  });

  // Each design below was saved by 2.53 or 2.54, which kept one side for every region there are two of. The sides expected are typed from the files.
  it.each([
    ['a hand and forearm design', v253Personed, 'left', null],
    ['an arm assist design with its machine drawn', v253Arm, 'left', null],
    ['a hand assist design on a simulated arm', v253Hand, 'right', null],
    ['a hip assist design', v253Hips, null, 'right'],
    ['a whole-body design', v253Whole, 'left', 'left'],
    ['a design for the head and the chest', v253Trunk, null, null],
    ['a hand and forearm design saved at 2.54', v254Personed, 'left', null],
  ] as const)('opens %s saved before the sides were split, and saves it back with nothing lost', (_name, saved, arms, legs) => {
    expect(['2.53', '2.54']).toContain(saved.schema_version);
    const opened = openDocument(saved);
    if (opened.document.kind !== 'assembly') throw new Error('expected an assembly');
    const { side: _side, ...kept } = saved.document.person as { regions: string[]; side: string | null; heightMm: number };
    expect(opened.document).toMatchObject({ person: { ...kept, arms, legs } });
    expect('side' in opened.document.person!).toBe(false);
    const { person: _before, ...restBefore } = saved.document;
    const { person: _after, ...restAfter } = opened.document;
    expect(restAfter).toEqual(restBefore);
    expect(opened.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
    expect(saveDocument(opened.document, opened)).toEqual(opened);
  });

  it.each(invalidPersonCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(personed, set as unknown as Record<string, unknown>))).toThrow();
  });

  // 2.50 adds only the assembly's optional person, so an earlier file changes its number alone.
  it.each(['2.47', '2.48', '2.49'])('opens a %s assembly unchanged as the current version, with no person', version => {
    expect(openDocument({ ...wristed, schema_version: version })).toEqual({ ...wristed, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // 2.46 adds only the wrist control and its two wiring roles, so an earlier file changes its number alone.
  it.each(['2.44', '2.45', '2.46'])('opens a %s gripper unchanged as the current version', version => {
    expect(openDocument({ ...gripper, schema_version: version })).toEqual({ ...gripper, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // 2.44 adds only the two dimensions to a line, so a 2.43 file changes its number alone.
  it('opens a 2.43 sketch unchanged as the current version', () => {
    expect(openDocument({ ...drawn, schema_version: '2.43' })).toEqual({ ...drawn, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // 2.39 adds only pins beside screws, so a seated screw hole from 2.34, a 2.35 shaft and a 2.36 loft change the number alone.
  it('opens a 2.34 counterbored hole unchanged as the current version', () => {
    const saved = structuredClone(featured);
    const hole = saved.document.features.find(feature => feature.kind === 'hole')!;
    Object.assign(hole, { standard: { component: 'screw', type: 'socket-head', thread: 'M5x0.8', grade: '8.8', lengthMm: null, fit: 'normal', seat: 'counterbore' } });
    expect(openDocument({ ...saved, schema_version: '2.34' })).toEqual({ ...saved, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it('opens a 2.35 shaft with its keyway and ring groove unchanged as the current version', () => {
    expect(openDocument({ ...shafted, schema_version: '2.35' })).toEqual({ ...shafted, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it('opens a 2.36 loft unchanged as the current version', () => {
    expect(openDocument({ ...lofted, schema_version: '2.36' })).toEqual({ ...lofted, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it('keeps a shaft with its keyway and ring groove', () => {
    expect(openDocument(shafted)).toEqual(shafted);
  });

  it.each(invalidShaftCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(shafted, set as Record<string, unknown>))).toThrow();
  });

  it('round-trips the lofted fixture unchanged', () => {
    const file = openDocument(lofted);
    expect(file).toEqual(lofted);
    expect(saveDocument(file.document, file)).toEqual(lofted);
  });

  it('opens a 2.36 part with its loft unchanged as the current version', () => {
    expect(openDocument({ ...lofted, schema_version: '2.36' })).toEqual({ ...lofted, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  const reading = { id: 'r1', distanceMm: 60, circumferenceMm: 190, widthMm: 66, method: null };
  const measured = (extra: object = {}) => ({
    ...referenced,
    document: { ...referenced.document, measuredReference: { id: 'm1', kind: 'forearm', arm: 'right', readings: [{ ...reading, ...extra }], points: [], posture: '', takenOn: '', notes: '' } },
  });

  it('opens a 2.40 measured arm unchanged as the current version, with no photo values', () => {
    expect(openDocument({ ...measured(), schema_version: '2.40' })).toEqual({ ...measured(), schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it('keeps a measured hand’s two sizes, refuses one that is not a length, and opens a 2.50 arm unchanged with no hand', () => {
    const handed = patched(measured(), { '/document/measuredReference/hand': { lengthMm: 189, breadthMm: 87 } });
    expect(openDocument(handed)).toEqual(handed);
    const untyped = patched(handed, { '/document/measuredReference/hand': { lengthMm: null, breadthMm: null } });
    expect(openDocument(untyped)).toEqual(untyped);
    for (const set of [
      { '/document/measuredReference/hand/breadthMm': -1 },
      { '/document/measuredReference/hand/lengthMm': 'long' },
      { '/document/measuredReference/hand': { lengthMm: 189 } },
      { '/document/measuredReference/hand': { lengthMm: 189, breadthMm: 87, widthMm: 80 } },
    ]) expect(() => openDocument(patched(handed, set)), JSON.stringify(set)).toThrow();
    expect(openDocument({ ...measured(), schema_version: '2.50' })).toEqual({ ...measured(), schema_version: DOCUMENT_SCHEMA_VERSION });
    expect(() => openDocument({ ...handed, schema_version: '2.50' })).not.toThrow();
  });

  it('keeps a measured forearm’s own length, refuses one that is not a length, and opens a 2.52 arm unchanged with none', () => {
    const long = patched(measured(), { '/document/measuredReference/forearmLengthMm': 262 });
    expect(openDocument(long)).toEqual(long);
    for (const value of [0, -1, 'long']) expect(() => openDocument(patched(measured(), { '/document/measuredReference/forearmLengthMm': value })), String(value)).toThrow();
    expect(openDocument({ ...measured(), schema_version: '2.52' })).toEqual({ ...measured(), schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // Asked: a US customary project shows and takes the hand assist proposal's stiffness and grip in lbf·in and lbf, so
  // since 2.54 a proposal's value says it is a torque or a force, as a length says it is in millimetres.
  it('keeps a proposal value that is a force or a torque, refuses another unit, and opens a 2.53 file unchanged', () => {
    const unit = '/document/parts/0/proposals/0/source/parameters/0/unit';
    for (const value of ['N', 'N·m']) {
      const file = patched(full, { [unit]: value });
      expect(openDocument(file)).toEqual(file);
    }
    for (const value of ['lbf', 'Nm']) expect(() => openDocument(patched(full, { [unit]: value })), value).toThrow();
    expect(openDocument({ ...full, schema_version: '2.53' })).toEqual({ ...full, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it('keeps what photos made of a line, and which of its sizes are theirs', () => {
    const file = measured({ photo: { distanceMm: 60, circumferenceMm: 182, widthMm: 66, used: ['width'] } });
    expect(openDocument(file)).toEqual(file);
    expect(() => openDocument(measured({ photo: { distanceMm: 60, circumferenceMm: 182, widthMm: 66, used: ['depth'] } }))).toThrow();
    expect(() => openDocument(measured({ photo: { distanceMm: 60, widthMm: 66, used: [] } }))).toThrow();
  });

  it('opens a 2.37 part with its measured arm unchanged as the current version', () => {
    const measuredReference = { id: 'arm', kind: 'forearm', arm: 'left', posture: '', takenOn: '', notes: '', points: [], readings: [{ id: 'r', distanceMm: 15, circumferenceMm: 165, widthMm: 58, method: 'calipers' }] };
    const measured = { ...lofted, document: { ...lofted.document, measuredReference } };
    expect(openDocument({ ...measured, schema_version: '2.37' })).toEqual({ ...measured, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it.each([['featured', featured], ['line distances', lined]])('opens a 2.44 %s part unchanged as the current version, which a cuff record needs', (_, saved) => {
    expect(openDocument({ ...saved, schema_version: '2.44' })).toEqual({ ...saved, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it.each(invalidLoftCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(lofted, set as Record<string, unknown>))).toThrow();
  });

  it('opens a 2.25 part with its content', () => {
    expect(openDocument({ ...featured, schema_version: '2.25' })).toEqual(featured);
  });

  it('opens a 2.37 part as the current version with only its version changed', () => {
    expect(openDocument({ ...featured, schema_version: '2.37' })).toEqual({ ...featured, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // The last version before a distance dimension could be held across or up alone.
  it('opens a 2.39 hole made for a pin with only its version changed', () => {
    const saved = structuredClone(featured);
    const hole = saved.document.features.find(feature => feature.kind === 'hole')!;
    Object.assign(hole, { standard: { component: 'pin', type: 'clevis', diameterMm: 6, grade: 'St', lengthMm: null, fit: 'clearance' } });
    expect(openDocument({ ...saved, schema_version: '2.39' })).toEqual({ ...saved, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  it.each(invalidCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(full, set as Record<string, unknown>))).toThrow();
  });

  it('opens the seed project as read by the backend', () => {
    const documents = seedDocuments.map(file => openDocument(file).document);
    const gripper = documents.find(document => document.kind === 'assembly' && document.instances.length)!;
    expect(documentSolids(gripper).map(solid => solid.name)).toEqual(['Finger link', 'Palm plate', 'Actuator bracket', 'Controller PCB placeholder']);
  });
});

describe('saved mated assemblies', () => {
  const framed = (mate: { ends: object[] }) => ({ ...mate, ends: mate.ends.map(end => ({ ...end, frame: null })) });
  it.each([['2.0', v2Mated], ['2.1', v21Mated], ['2.2', v22Assembly], ['2.4', v24Mated], ['2.5', v25Assembly], ['2.6', v26Assembly], ['2.7', v27Mated]])('keeps a %s assembly and gives its mate ends empty frames', (_, saved) => {
    const untouched = structuredClone(saved);
    const file = openDocument(saved);
    const document = file.document as AssemblyDocument;
    expect(saved).toEqual(untouched);
    expect(file.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
    expect(document.mates.length).toBeGreaterThan(0);
    expect(document.mates).toEqual(saved.document.mates.map(framed));
    expect(document.instances).toEqual(saved.document.instances);
  });

  it('keeps the reference links of a 2.5 assembly', () => {
    const document = openDocument(v25Assembly).document as AssemblyDocument;
    expect(v25Assembly.document.referenceLinks.length).toBeGreaterThan(0);
    expect(document.referenceLinks).toEqual(v25Assembly.document.referenceLinks);
  });

  it.each([['2.4', v24Mated], ['2.5', v25Assembly], ['2.6', v26Assembly], ['2.7', v27Mated]])('gives a %s proposed mate the same empty frames as the applied one, so it can still be undone', (_, saved) => {
    const document = openDocument(saved).document as AssemblyDocument;
    const proposed = document.proposals.flatMap(item => item.changes).filter(change => change.collection === 'mates');
    expect(proposed.length).toBeGreaterThan(0);
    for (const change of proposed) expect(change.after).toEqual(document.mates.find(mate => mate.id === change.after!.id));
  });
});

describe('earlier saved documents', () => {
  it('reads exactly the versions docs/document-schema.md lists, and writes the one it names', () => {
    const sentence = /Readers accept (.+?) and write `([\d.]+)`/.exec(readFileSync(resolve(process.cwd(), 'docs/document-schema.md'), 'utf8'));
    expect(sentence).not.toBeNull();
    const documented = [...sentence![1].matchAll(/`([\d.]+)`/g)].map(match => match[1]);
    expect(sentence![2]).toBe(DOCUMENT_SCHEMA_VERSION);
    const upgraded = (version: string) => upgradeDocumentFile({ ...v24Part, schema_version: version }).schema_version;
    for (const version of documented) expect([version, upgraded(version)]).toEqual([version, DOCUMENT_SCHEMA_VERSION]);
    const unread = ['2.3', `${DOCUMENT_SCHEMA_VERSION}.1`, '3.0'];
    for (const version of unread) expect(upgraded(version)).toBe(version);
  });

  it.each([
    ['1.0 part', v1Part, currentPart], ['1.0 assembly', v1Assembly, currentAssembly],
    ['2.0 part', v2Part, currentPart], ['2.0 assembly', v2Assembly, currentAssembly],
    ['2.1 part', v21Part, currentPart], ['2.1 assembly', v21Assembly, currentAssembly],
    ['2.2 part', v22Part, currentPart],
    ['2.4 part', v24Part, currentPart], ['2.4 assembly', v24Assembly, currentAssembly],
    ['2.5 part', v25Part, currentPart],
    ['2.5 assembly with reference links', v25Assembly, unframed(current({ ...v26Assembly, document: { ...v26Assembly.document, ...added } }))],
    ['2.6 assembly', v26Assembly, unframed(current({ ...v26Assembly, document: { ...v26Assembly.document, ...added } }))],
    ['2.7 assembly', v27Mated, unframed(current({ ...v27Mated, document: { ...v27Mated.document, nets: [], routes: [] } }))],
  ])('upgrades a saved %s the same way the backend does', (_, saved, expected) => {
    const untouched = structuredClone(saved);
    const file = openDocument(saved);
    expect(file).toEqual(expected);
    expect(saved).toEqual(untouched);
    expect(documentSolids(file.document).length).toBeGreaterThan(0);
  });

  it('opens a 2.6 part with cut, hole, fillet and chamfer features unchanged', () => {
    expect(v26Part.schema_version).toBe('2.6');
    expect(openDocument(v26Part)).toEqual(featured);
  });

  it.each([
    ['2.7 part', v27Part, featured], ['2.7 assembly', v27Assembly, unframed(unwired(v27Assembly))],
    ['2.8 part', v28Part, featured], ['2.8 assembly', v28Assembly, unwired(v28Assembly)],
    ['2.9 part', v29Part, featured], ['2.9 assembly', v29Assembly, unwired(v29Assembly)],
    ['2.9 assembly of library parts', v29StandardParts, standardParts],
    ['2.10 part', v210Part, featured], ['2.10 assembly', v210Assembly, unwired(v210Assembly)],
    ['2.10 assembly of library parts', v210StandardParts, standardParts],
    ['2.11 part', v211Part, featured], ['2.11 assembly', v211Assembly, unwired(v211Assembly)],
    ['2.11 assembly of library parts', v211StandardParts, standardParts], ['2.11 studied assembly', v211Studied, studied],
    ['2.12 part', v212Part, featured], ['2.12 assembly', v212Assembly, full],
    ['2.12 assembly of library parts', v212StandardParts, standardParts], ['2.12 studied assembly', v212Studied, studied],
    ['2.13 part', v213Part, featured], ['2.13 assembly', v213Assembly, full],
    ['2.13 assembly of library parts', v213StandardParts, standardParts], ['2.13 studied assembly', v213Studied, studied],
    ['2.13 decided assembly', v213Decided, decided],
    ['2.14 part', v214Part, featured], ['2.14 assembly', v214Assembly, full],
    ['2.14 assembly of library parts', v214StandardParts, standardParts], ['2.14 studied assembly', v214Studied, studied],
    ['2.14 decided assembly', v214Decided, decided], ['2.14 printed part', v214Printed, printed],
    ['2.15 part', v215Part, featured], ['2.15 assembly', v215Assembly, full],
    ['2.15 assembly of library parts', v215StandardParts, standardParts], ['2.15 studied assembly', v215Studied, studied],
    ['2.15 decided assembly', v215Decided, decided], ['2.15 printed part', v215Printed, printed],
    ['2.16 part', v216Part, featured], ['2.16 assembly', v216Assembly, full],
    ['2.16 assembly of library parts', v216StandardParts, standardParts], ['2.16 studied assembly', v216Studied, studied],
    ['2.16 decided assembly', v216Decided, decided], ['2.16 printed part', v216Printed, printed],
    ['2.17 part', v217Part, featured], ['2.17 assembly', v217Assembly, full],
    ['2.17 assembly of library parts', v217StandardParts, standardParts], ['2.17 studied assembly', v217Studied, studied],
    ['2.17 decided assembly', v217Decided, decided], ['2.17 printed part', v217Printed, printed],
    ['2.17 drawn part', v217Drawn, drawn],
  ])('opens a saved %s from an earlier release', (name, saved, expected) => {
    expect(name.startsWith(saved.schema_version)).toBe(true);
    expect(openDocument(saved)).toEqual(expected);
  });

  it('keeps a print setup through a round trip', () => {
    expect(openDocument(printed)).toEqual(printed);
  });

  it.each(invalidPrintCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(printed, set as Record<string, unknown>))).toThrow();
  });

  it.each(invalidStudyCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(studied, set as Record<string, unknown>))).toThrow();
  });

  it('keeps a drawing setup through a round trip', () => {
    expect(openDocument(drawn)).toEqual(drawn);
  });

  it.each(invalidDrawingCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(drawn, set as Record<string, unknown>))).toThrow();
  });

  it('refuses a drawing setup on a standard part', () => {
    const source = { kind: 'library', libraryId: 'mechaflow-standard', itemId: 'bolt', version: '1' };
    expect(() => openDocument(patched(drawn, { '/document/source': source }))).toThrow('not drawn');
  });

  it('reads decision records unchanged', () => {
    expect(openDocument(decided)).toEqual(decided);
  });

  it.each(invalidDecisionCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(decided, set as Record<string, unknown>))).toThrow();
  });

  it('reads fabrication choices, their records and their proposals unchanged', () => {
    expect(fabricated.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
    expect(openDocument(fabricated)).toEqual(fabricated);
  });

  it.each(invalidFabricationCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(fabricated, set as Record<string, unknown>))).toThrow();
  });

  it('rejects a part decision about a component', () => {
    const decisions = [decided.document.decisions[0]];
    expect(() => openDocument(patched(featured, { '/document/decisions': decisions }))).toThrow('no component');
  });

  it('refuses a version 1 file that breaks a rule, as before', () => {
    expect(() => openDocument(patched(v1Part, { '/document/body/featureId': 'gone' }))).toThrow('dependency');
    expect(() => openDocument(patched(v1Assembly, { '/document/parts': [] }))).toThrow('Missing part reference');
  });

  it('opens a 2.2 assembly saved before proposals, keeping its requirements', () => {
    const file = openDocument(v22Assembly);
    const saved = structuredClone(v22Assembly.document);
    expect(file.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
    // Its ports' cap faces take the kernel's names, and its mate ends gain an empty frame.
    expect(JSON.stringify(saved)).toContain('"end-cap"');
    const renamed = JSON.parse(JSON.stringify(saved).replace(/"(start|end)-cap"/g, '"$1"')) as typeof saved;
    expect(file.document).toEqual(unframed({ ...renamed, ...added, proposals: [], parts: renamed.parts.map(part => ({ ...part, proposals: [] })) }));
    expect(file.document.kind === 'assembly' && file.document.brief).toEqual(v22Assembly.document.brief);
  });

  it('reopens version 1 browser storage, keeps its bytes until a change, then saves the current version', async () => {
    const { files, directory } = memoryProject();
    const bytes = encode(v1Part), hash = await sha256(bytes), id = v1Part.document.id;
    const path = `versions/${await sha256(new TextEncoder().encode(id))}/${hash}.mfpart.json`;
    files.set(PROJECT_MANIFEST, encode({ format: 'mechaflow-cad.managed-project', schema_version: '1.0', id: 'project-1', name: 'My project', assets: [] }));
    files.set(DOCUMENT_INDEX, encode({ format: 'mechaflow-cad.saved-documents', schema_version: '1.0', projectId: 'project-1', activeDocumentId: id, documents: [{ documentId: id, kind: 'part', sha256: hash }] }));
    files.set(path, bytes);
    const documents = new SavedDocuments(directory);

    const opened = (await documents.open())!;
    expect(opened.file).toEqual(currentPart);
    const resaved = await documents.save(opened.file, opened.token, opened.file);
    expect(resaved.token.sha256).toBe(hash);
    expect(files.get(path)).toEqual(bytes);

    const renamed: DocumentFile = saveDocument({ ...opened.file.document, name: 'Renamed' }, opened.file);
    const saved = await documents.save(renamed, resaved.token, resaved.file);
    expect(saved.file).toMatchObject({ schema_version: DOCUMENT_SCHEMA_VERSION, document: { name: 'Renamed', revision: v1Part.document.revision + 1 } });
    expect(files.get(path)).toEqual(bytes);
    expect((await documents.open())!.file).toEqual(saved.file);
  });

  it('keeps a one-piece requirement, opens a 2.19 document without one, and refuses it on an unknown field', () => {
    const file = saveDocument({ ...newPart(), onePiece: { reason: 'Must stay rigid' } });
    expect(openDocument(JSON.parse(JSON.stringify(file))).document).toMatchObject({ onePiece: { reason: 'Must stay rigid' } });
    const before = { ...saveDocument(newPart()), schema_version: '2.19' };
    expect(openDocument(before).document).not.toHaveProperty('onePiece');
    expect(() => openDocument(patched(file, { '/document/onePiece': { why: 'x' } }))).toThrow();
  });

  it('keeps the mass a part was weighed at, opens a 2.20 document without one, and refuses a mass that is not positive', () => {
    const file = saveDocument({ ...newPart(), measuredMassKg: 0.083 });
    expect(openDocument(JSON.parse(JSON.stringify(file))).document).toMatchObject({ measuredMassKg: 0.083 });
    const before = { ...saveDocument(newPart()), schema_version: '2.20' };
    expect(openDocument(before).document).not.toHaveProperty('measuredMassKg');
    expect(() => openDocument(patched(file, { '/document/measuredMassKg': 0 }))).toThrow();
  });

  it('keeps the current and insulation rating of a net, opens a 2.22 document without them, and refuses a current no wire carries', () => {
    const kept = openDocument(JSON.parse(JSON.stringify(wired)));
    expect(kept.document).toMatchObject({ nets: [{ currentA: 0.05, insulationC: 200 }] });
    const before = JSON.parse(JSON.stringify(wired));
    before.schema_version = '2.22';
    delete before.document.nets[0].currentA;
    delete before.document.nets[0].insulationC;
    const opened = openDocument(before).document as { nets: object[] };
    expect(opened.nets[0]).not.toHaveProperty('currentA');
    expect(opened.nets[0]).not.toHaveProperty('insulationC');
    expect(() => openDocument(patched(wired, { '/document/nets/0/currentA': -1 }))).toThrow();
    expect(() => openDocument(patched(wired, { '/document/nets/0/insulationC': 5 }))).toThrow();
  });

  it('keeps the pins left unused with their reasons, opens a 2.24 document without them, and refuses a pin that cannot be left alone', () => {
    const kept = openDocument(JSON.parse(JSON.stringify(wired))).document as AssemblyDocument;
    expect(kept.unusedPins).toEqual([expect.objectContaining({ instanceId: 'servo-1', portId: 'lead', pin: '5V', reason: expect.stringMatching(/6 V rail/) })]);
    const before = JSON.parse(JSON.stringify(wired));
    before.schema_version = '2.24';
    delete before.document.unusedPins;
    expect(openDocument(before).document).not.toHaveProperty('unusedPins');
    const refused: Record<string, unknown>[] = [
      { '/document/unusedPins/0/reason': '' }, { '/document/unusedPins/0/reason': '   ' }, { '/document/unusedPins/0/pin': 'NOPE' },
      { '/document/unusedPins/0/portId': 'output' }, { '/document/unusedPins/0/instanceId': 'ghost' },
      // On a net as well, or listed twice.
      { '/document/unusedPins/0/pin': 'SIG' },
    ];
    for (const changes of refused) expect(() => openDocument(patched(wired, changes)), JSON.stringify(changes)).toThrow();
    const twice = JSON.parse(JSON.stringify(wired));
    twice.document.unusedPins.push({ ...twice.document.unusedPins[0] });
    expect(() => openDocument(twice)).toThrow();
  });

  it('keeps a layout and refuses one whose points, links and cables do not agree', () => {
    expect(openDocument(JSON.parse(JSON.stringify(laidOut)))).toEqual(laidOut);
    for (const set of [
      { 'document.layout.standIns.0.shape.to': 'p1' },
      { 'document.layout.standIns.1.shape.atId': 'gone' },
      { 'document.layout.cables.0.via': ['p3', 'p3'] },
      { 'document.layout.points.0.joint.axis': [0, 2, 0] },
      { 'document.layout.points.2.on': 's1' },
    ]) expect(() => openDocument(patched(laidOut, set))).toThrow();
  });

  it('round trips a layout with a hollow link and the material of a link', () => {
    expect(saveDocument(openDocument(hollowed).document)).toEqual(hollowed);
    const link = (openDocument(hollowed).document as AssemblyDocument).layout!.standIns[0]!;
    expect(link).toMatchObject({ materialId: 'mat-aluminum-6061-t6', shape: { hollow: { outerMm: 30, wallMm: 1.5 } } });
  });

  it.each(invalidHollowCases)('rejects $name', ({ set }) => {
    expect(() => openDocument(patched(hollowed, set as unknown as Record<string, unknown>))).toThrow();
  });

  it('keeps the motor that winds a cable, and refuses a drive that no turning joint of the layout owns', () => {
    expect(saveDocument(openDocument(JSON.parse(JSON.stringify(wound))).document)).toEqual(wound);
    expect((openDocument(JSON.parse(JSON.stringify(wound))).document as AssemblyDocument).layout!.cables[0]!.drive).toEqual({ pointId: 'p1', drumDiameterMm: 50 });
    for (const set of [
      // A joint that slides, a point with no joint, a point that is not there, and a drum with no size.
      { 'document.layout.cables.0.drive.pointId': 'p2' },
      { 'document.layout.cables.0.drive.pointId': 'p3' },
      { 'document.layout.cables.0.drive.pointId': 'gone' },
      { 'document.layout.cables.0.drive.drumDiameterMm': 0 },
    ]) expect(() => openDocument(patched(wound, set)), JSON.stringify(set)).toThrow();
    // One joint winds one cable.
    const twice = JSON.parse(JSON.stringify(wound));
    twice.document.layout.cables.push({ ...twice.document.layout.cables[0], id: 'c2', name: 'Cable 2' });
    expect(() => openDocument(twice)).toThrow();
  });

  it('keeps the load set for lifting, and refuses one that is not a weight', () => {
    expect(saveDocument(openDocument(JSON.parse(JSON.stringify(lifted))).document)).toEqual(lifted);
    expect((openDocument(JSON.parse(JSON.stringify(lifted))).document as AssemblyDocument).liftLoadKg).toBe(9.0718474);
    for (const value of [0, -1, 1000.5, Infinity, 'heavy']) expect(() => openDocument(patched(lifted, { '/document/liftLoadKg': value })), String(value)).toThrow();
    // Left out it is 25 lb, so a design that never set one is saved without it.
    expect((saveDocument(openDocument(JSON.parse(JSON.stringify(laidOut))).document) as { document: object }).document).not.toHaveProperty('liftLoadKg');
  });

  it.each(['2.49', '2.51'])('opens a %s file with a load set for lifting, keeping the load', version => {
    const opened = openDocument({ ...lifted, schema_version: version });
    expect(opened).toEqual({ ...lifted, schema_version: DOCUMENT_SCHEMA_VERSION });
    expect((opened.document as AssemblyDocument).liftLoadKg).toBe(9.0718474);
  });

  // 2.52 adds only the assembly's optional lifting load, so an earlier layout changes its number alone.
  it.each(['2.45', '2.46', '2.47', '2.48', '2.49', '2.50', '2.51', '2.52'])('opens a %s layout unchanged as the current version', version => {
    expect(openDocument({ ...laidOut, schema_version: version })).toEqual({ ...laidOut, schema_version: DOCUMENT_SCHEMA_VERSION });
  });

  // 2.49 adds only the layout's weight target, a link's and a cable's mass for each metre and a stand-in's allowance.
  it('keeps what a layout weighs and refuses what cannot be, and opens a 2.48 layout unchanged as the current version', () => {
    const kept = openDocument(JSON.parse(JSON.stringify(laidOut))).document as AssemblyDocument;
    expect(kept.layout).toMatchObject({ massTargetKg: 5, cables: [{ kgPerMetre: 0.0074 }] });
    expect(kept.layout!.standIns.map(item => [item.kgPerMetre, item.allowance])).toEqual([[undefined, undefined], [undefined, true], [0.178, undefined]]);
    for (const set of [
      { 'document.layout.standIns.1.kgPerMetre': 0.2 },
      { 'document.layout.standIns.2.kgPerMetre': -1 },
      { 'document.layout.cables.0.kgPerMetre': -0.1 },
      { 'document.layout.massTargetKg': 0 },
      { 'document.layout.standIns.1.allowance': 'yes' },
    ]) expect(() => openDocument(patched(laidOut, set))).toThrow();
    expect(openDocument({ ...laidOut, schema_version: '2.48' })).toEqual(laidOut);
  });

  it('keeps the pinion coupling of a slider and the grasp point, opens a 2.23 document without them, and refuses what cannot be', () => {
    const kept = openDocument(JSON.parse(JSON.stringify(gripper))).document as AssemblyDocument;
    expect(kept.mates.map(mate => mate.coupling?.pinionRadiusMm)).toEqual([undefined, 8, 8]);
    expect(kept.mates[2]!.coupling!.opposite).toBe(true);
    expect(kept.graspPoint).toMatchObject({ atMm: [30, 20, 45], basis: 'between-jaws' });
    const before = JSON.parse(JSON.stringify(gripper));
    before.schema_version = '2.23';
    for (const mate of before.document.mates) delete mate.coupling;
    delete before.document.graspPoint;
    const opened = openDocument(before).document as AssemblyDocument;
    expect(opened.graspPoint).toBeUndefined();
    expect(opened.mates.some(mate => mate.coupling)).toBe(false);
    // Each case names a mate by its position, since the fixture's ids are generated.
    const resolve = (value: unknown) => typeof value === 'string' && value.startsWith('$mates/') ? gripper.document.mates[Number(value.split('/')[1])]!.id : value;
    for (const { set } of invalidGripperCases) {
      expect(() => openDocument(patched(gripper, Object.fromEntries(Object.entries(set).map(([path, value]) => [path, resolve(value)]))))).toThrow();
    }
  });

  it('keeps the evidence of a decision, refuses what is not evidence, and opens a 2.21 document that has none', () => {
    expect(openDocument(JSON.parse(JSON.stringify(evidenced))).document.decisions![0].evidence?.map(item => item.kind)).toEqual(['analysis', 'hand-calculation', 'rule-of-thumb']);
    for (const { set } of invalidEvidenceCases) expect(() => openDocument(patched(evidenced, set))).toThrow();
    const before = JSON.parse(JSON.stringify(decided));
    before.schema_version = '2.21';
    expect(openDocument(before).document.decisions![0]).not.toHaveProperty('evidence');
  });
});
