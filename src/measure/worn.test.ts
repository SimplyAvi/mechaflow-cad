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
import { newAssembly, newPart, type BodyReading, type PartDocument } from '../precision/documents';
import { buildPacket } from '../sourcing/packet';
import { inProcessKernel } from '../test/inProcessKernel';
import type { Complete } from './armShape';
import { newReference } from './reference';
import { makeRings, ringPart } from './testRings';
import { isWorn, partsOf, WORN_HEADER, WORN_NOTE, wornChecked, wornGate, wornGcode, withWornCheck } from './worn';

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
    expect(isWorn(plain)).toBe(false);
    expect(wornGate(plain, [plain], () => {})).toBeNull();
    expect(wornChecked(ring(), [plain])).toBe(true);
    const worn = ring();
    expect(wornGate(worn, [worn], () => {})!.checked).toBe(false);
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
    const assembly = makeRings(newAssembly('Arm'), measured, mm => `${mm} mm`);
    const ticked = withWornCheck(assembly, partsOf(assembly), true, at);
    expect(wornChecked(ticked, partsOf(ticked))).toBe(true);
    const more = makeRings(ticked, { ...measured, readings: [...measured.readings, { ...reading, id: 's', distanceMm: 60, circumferenceMm: 180, widthMm: 62 }] }, mm => `${mm} mm`);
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
    const sheet = makeDrawing(part, drawing!, '2026-12-19').sheet;
    // Wrapped over several lines on the sheet.
    for (const text of [toDxf(sheet), toSvg(sheet, part.name)]) {
      expect(text).toContain('Design draft. A clinician must');
      expect(text).toContain('after taking it off.');
    }
    const packet = buildPacket([{ part, quantity: 1, tolerancePlusMinusMm: null, neededWithinDays: null, geometry: drawing!, step: step!, stl: null, problem: null }], '2026-12-19');
    expect(packet.request.parts[0]!.notes).toContain(WORN_NOTE);
  });

  it('carries the note in an assembly STEP file, and in G-code that is text', async () => {
    const measured = { ...newReference('2026-12-19'), readings: [reading] };
    const assembly = makeRings(newAssembly('Arm'), measured, mm => `${mm} mm`);
    const step = new TextDecoder().decode((await assemblyStepFile(inProcessKernel(), assembly)).bytes);
    expect(step.split('\n')[1]).toBe(`/* ${WORN_NOTE} */`);
    const text = new TextEncoder().encode('G28\n'), binary = new TextEncoder().encode('GCDE\x01');
    expect(new TextDecoder().decode(wornGcode(text))).toBe(`; ${WORN_NOTE}\nG28\n`);
    expect(wornGcode(binary)).toBe(binary);
  });
});
