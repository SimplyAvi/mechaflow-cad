// @vitest-environment node
/* The clinician tick on worn parts, and the note every file of one carries. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDrawing } from '../drawing/drawing';
import { toDxf } from '../drawing/dxf';
import { toSvg } from '../drawing/svg';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { modelXml, stlBytes } from '../print/formats';
import { assemblyStepFile } from '../precision/assemblyFile';
import { openDocument, saveDocument } from '../precision/documentFile';
import { insertPart, newAssembly, newPart, referenceTo, type AssemblyDocument, type BodyReading, type CadDocument, type MeasuredReference, type PartDocument } from '../precision/documents';
import { firstScrew, newFastenerPart } from '../precision/partAuthoring';
import { buildReport, toMarkdown } from '../report/rationale';
import { buildPacket } from '../sourcing/packet';
import { inProcessKernel } from '../test/inProcessKernel';
import type { Complete } from './armShape';
import { newPoint, newReference, withReference } from './reference';
import { makeRings, ringPart } from './testRings';
import { keepWorn, partsOf, WORN_HEADER, WORN_NOTE, wornChecked, wornGate, wornGcode, wornIn, withWornCheck } from './worn';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const at = '2026-12-19T10:00:00Z';
const reading: BodyReading & Complete = { id: 'r', distanceMm: 15, circumferenceMm: 165, widthMm: 58, method: 'calipers' };
const ring = () => ringPart('arm', reading, 'Test ring at 15 mm');
const wider = (part: PartDocument): PartDocument => ({
  ...part, features: part.features.map(feature => feature.kind === 'extrude' ? { ...feature, depthMm: 14 } : feature),
});

describe('the clinician tick', () => {
  it('is asked for worn parts only', () => {
    const plain = newPart('Bracket');
    expect(wornIn([plain])(plain)).toBe(false);
    expect(wornGate(plain, [plain].filter(wornIn([plain])), () => {})).toBeNull();
    const worn = ring();
    expect(wornIn([worn])(worn)).toBe(true);
    expect(wornGate(worn, [worn], () => {})!.checked).toBe(false);
  });

  it('is asked for a part drawn round a measured arm, in its own document or in the assembly holding the arm', () => {
    const measured = { ...newReference('2026-12-19'), readings: [reading] };
    const cuff: PartDocument = { ...ring(), name: 'Cuff', metadata: {} };
    expect(wornIn([cuff])(cuff)).toBe(false);
    const own = withReference(cuff, measured);
    expect(wornIn([own])(own)).toBe(true);

    const screw = newFastenerPart(firstScrew);
    const arm = insertPart(insertPart(withReference(newAssembly('Arm'), measured), cuff), screw);
    const project = [arm, cuff, screw, newPart('Bracket')];
    expect(project.filter(wornIn(project)).map(item => item.name)).toEqual(['Arm', 'Cuff']);
    expect(partsOf(arm).filter(wornIn(project)).map(part => part.name)).toEqual(['Cuff']);
    // Used again in a design with no arm of its own, it is still the same cuff.
    const holder = insertPart(newAssembly('Holder'), cuff);
    expect(wornIn([...project, holder])(holder)).toBe(true);
    // Modeled for the plan, and not placed yet.
    const planned: AssemblyDocument = { ...withReference(newAssembly('Plan'), measured), nodes: [{ part: referenceTo(cuff) }] as unknown as AssemblyDocument['nodes'] };
    expect(wornIn([planned, cuff])(cuff)).toBe(true);
  });

  it('is asked for a part whose copy in an assembly from another project is marked as worn', () => {
    const cuff: PartDocument = { ...ring(), name: 'Cuff', metadata: {} };
    const arm = insertPart(withReference(newAssembly('Arm'), { ...newReference('2026-12-19'), readings: [reading] }), cuff);
    const holder = insertPart(insertPart(newAssembly('Holder'), cuff), { ...ring(), name: 'Bracket', metadata: {} });
    const sent = openDocument(saveDocument(keepWorn(holder, [arm, cuff, holder]))).document as AssemblyDocument;
    const bracket = sent.parts.find(part => part.name === 'Bracket')!;
    const project = [cuff, sent, bracket];
    expect(project.filter(wornIn(project)).map(item => item.name)).toEqual(['Cuff', 'Holder']);
    // It leaves this project marked too.
    const again = keepWorn(cuff, project);
    expect(wornIn([again])(again)).toBe(true);
  });

  it('is no longer asked for a part once its measurements are removed, though an assembly pins the measured copy', () => {
    const cuff: PartDocument = { ...ring(), name: 'Cuff', metadata: {} };
    const measured = withReference(cuff, { ...newReference('2026-12-19'), readings: [reading] });
    const holder = insertPart(newAssembly('Holder'), measured);
    expect(wornIn([cuff, holder])(cuff)).toBe(false);
  });

  it('is not asked for a table with nothing typed in it, and is for anything typed', () => {
    const blank = newReference('2026-12-19');
    const worn = (over: Partial<MeasuredReference>) => { const part = withReference(newPart('Bracket'), { ...blank, ...over }); return wornIn([part])(part); };
    expect(worn({})).toBe(false);
    expect(worn({ readings: [{ ...blank.readings[0]!, widthMm: 58 }] })).toBe(true);
    expect(worn({ points: [newPoint()] })).toBe(true);
    expect(worn({ posture: 'Palm down' })).toBe(true);
    expect(worn({ notes: 'Swollen' })).toBe(true);
  });

  it('is asked again when a sketch moves to another plane', () => {
    const part = ring(), ticked = withWornCheck(part, [part], true, at);
    const turned: PartDocument = { ...ticked, features: ticked.features.map(feature => feature.kind === 'sketch'
      ? { ...feature, planeId: ticked.datumPlanes.find(plane => plane.plane === 'XY')!.id } : feature) };
    expect(wornChecked(turned, [turned])).toBe(false);
  });

  it('is saved with the design, and asked again once the shape changes', () => {
    const part = ring();
    const ticked = withWornCheck(part, [part], true, at);
    const reopened = openDocument(saveDocument(ticked)).document as PartDocument;
    expect(wornChecked(reopened, [reopened])).toBe(true);
    const changed = wider(reopened);
    expect(wornChecked(changed, [changed])).toBe(false);
    const unticked = withWornCheck(reopened, [reopened], false, at);
    expect(wornChecked(unticked, [unticked])).toBe(false);
    expect(unticked.metadata).not.toHaveProperty('clinicianCheck');
  });

  it('covers the worn parts of an assembly, and a new one is asked about', () => {
    const measured = { ...newReference('2026-12-19'), readings: [reading] };
    const assembly = makeRings(newAssembly('Arm'), measured, [], mm => `${mm} mm`);
    const ticked = withWornCheck(assembly, partsOf(assembly), true, at);
    expect(wornChecked(ticked, partsOf(ticked))).toBe(true);
    const more = makeRings(ticked, { ...measured, readings: [...measured.readings, { ...reading, id: 's', distanceMm: 60, circumferenceMm: 180, widthMm: 62 }] }, [], mm => `${mm} mm`);
    expect(wornChecked(more, partsOf(more))).toBe(false);
  });
});

describe('a file of a worn part', () => {
  it('carries the note in the STL header and the 3MF description', () => {
    const mesh = { positions: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), triangles: new Uint32Array([0, 1, 2]) };
    const placement = { axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as never, moveMm: [0, 0, 0] as [number, number, number] };
    expect(WORN_HEADER.length).toBeLessThanOrEqual(80);
    expect(new TextDecoder().decode(stlBytes(mesh, placement, 'Ring', WORN_HEADER).subarray(0, 80))).toContain('clinician must check before wear');
    expect(modelXml(mesh, placement, 'Ring', WORN_NOTE)).toContain(`<metadata name="Description">${WORN_NOTE}</metadata>`);
    expect(modelXml(mesh, placement, 'Plate')).not.toContain('Description');
  });

  it('carries the note on the drawing and in a quote packet', () => {
    const part = ring();
    const { solid, drawing, step } = evaluatePart(kernel, structuredClone(kernelPart(part)) as PartDocument, { drawing: true, step: true });
    expect(solid).not.toBeNull();
    const sheet = makeDrawing(part, drawing!, '2026-12-19', part.units, true).sheet;
    // Wrapped over several lines on the sheet.
    for (const text of [toDxf(sheet), toSvg(sheet, part.name)]) {
      expect(text).toContain('Design draft, not a medical device. A clinician must');
      expect(text).toContain('after taking it off.');
    }
    const packet = buildPacket([{ part, worn: true, quantity: 1, tolerancePlusMinusMm: null, neededWithinDays: null, geometry: drawing!, step: step!, stl: null, problem: null }], '2026-12-19');
    expect(packet.request.parts[0]!.notes).toContain(WORN_NOTE);
  });

  it('carries the note in the rationale report, which names what is worn', () => {
    const arm = insertPart(withReference(newAssembly('Arm'), { ...newReference('2026-12-19'), readings: [reading] }), { ...ring(), name: 'Cuff', metadata: {} });
    const report = (documents: CadDocument[]) => toMarkdown(buildReport({
      project: 'Brace', purpose: '', accepted: [], standards: [], documents, date: '2026-12-19', facesOf: () => ({ faces: [], known: { building: true } }),
    }));
    const text = report([arm, newPart('Bracket')]);
    expect(text).toContain(WORN_NOTE);
    expect(text).toContain('This applies to: Arm.');
    expect(report([newPart('Bracket')])).not.toContain(WORN_NOTE);
  });

  it('carries the note in an assembly STEP file, and in G-code that is text', async () => {
    const measured = { ...newReference('2026-12-19'), readings: [reading] };
    const assembly = makeRings(newAssembly('Arm'), measured, [], mm => `${mm} mm`);
    const step = new TextDecoder().decode((await assemblyStepFile(inProcessKernel(), assembly, true)).bytes);
    expect(step.split('\n')[1]).toBe(`/* ${WORN_NOTE} */`);
    const text = new TextEncoder().encode('G28\n'), binary = new TextEncoder().encode('GCDE\x01');
    expect(new TextDecoder().decode(wornGcode(text)!)).toBe(`; ${WORN_NOTE}\nG28\n`);
    expect(wornGcode(binary)).toBeNull();
  });
});
