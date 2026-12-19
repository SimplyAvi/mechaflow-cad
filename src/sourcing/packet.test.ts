// What a quote packet holds, built from real kernel geometry. Every part is test data.
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { drawingOf } from '../drawing/drawing';
import type { PartDocument } from '../precision/documents';
import { setProcess } from '../precision/printing';
import { extruded } from '../test/drawingParts';
import { buildPacket, packetName, packetZip, type PacketInput } from './packet';

const TODAY = '2026-12-16';
const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

function input(part: PartDocument, over: Partial<PacketInput> = {}): PacketInput {
  const { drawing, step, failure } = evaluatePart(kernel, kernelPart(part), { drawing: true, step: true });
  expect(failure).toBeNull();
  return { part, worn: false, quantity: 2, tolerancePlusMinusMm: 0.1, neededWithinDays: 14, geometry: drawing!, step: step!, stl: null, problem: null, ...over };
}
const milled = (name = 'Elbow link'): PartDocument => {
  const part = { ...extruded(name, { rectangle: [90, 24] }, 16), material: aluminum };
  const setup = setProcess(part, 'cnc-milling');
  return { ...setup, drawing: { ...drawingOf(setup), finish: 'Clear anodize', surfaceFinish: 'Ra 3.2 µm', notes: 'Remove burrs.\nMark the revision.' } };
};
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const fileOf = (files: { path: string; bytes: Uint8Array }[], path: string) => text(files.find(file => file.path === path)!.bytes);

describe('a quote packet', () => {
  it('holds the drawing, the exact solid and what is asked', () => {
    const items = [input(milled())];
    const { files, request } = buildPacket(items, TODAY);
    expect(files.map(file => file.path)).toEqual([
      'README.txt', 'parts.csv', 'request.json',
      'Elbow link/Elbow link-drawing.pdf', 'Elbow link/Elbow link-drawing.dxf', 'Elbow link/Elbow link.step',
    ]);
    expect(fileOf(files, 'Elbow link/Elbow link-drawing.pdf').startsWith('%PDF-1.4')).toBe(true);
    expect(fileOf(files, 'Elbow link/Elbow link.step').startsWith('ISO-10303-21;')).toBe(true);
    expect(request.parts[0]).toMatchObject({
      name: 'Elbow link', quantity: 2, material: 'Aluminum 6061-T6', process: 'CNC milling', generalTolerance: 'ISO 2768-m',
      askedTolerancePlusMinusMm: 0.1, finish: 'Clear anodize', surfaceTexture: 'Ra 3.2 µm', notes: ['Remove burrs.', 'Mark the revision.'],
      neededWithinDays: 14, notDecided: [],
      processLabel: 'CNC-AL6061-X-X-X', labelHeatTreatment: null, labelFinish: null, labelMarking: null,
    });
    const readme = fileOf(files, 'README.txt');
    for (const fact of ['Quantity: 2', 'Material: Aluminum 6061-T6', 'Process: CNC milling', 'ISO 2768-m general, ±0.1 mm asked', 'Finish note on the drawing: Clear anodize', 'Needed within: 14 days', 'This is not an order.']) {
      expect(readme).toContain(fact);
    }
    expect(JSON.parse(fileOf(files, 'request.json'))).toEqual(request);
    expect(packetName(items, 'Arm')).toBe('quote-Elbow link.zip');
  });

  it('keeps parts of one name apart, carries a printed part’s mesh and settings, and lists what is undecided', () => {
    const printed = setProcess({ ...extruded('Cover', { rectangle: [40, 30] }, 4), material: { materialId: 'mat-petg-generic', name: 'PETG' } }, 'fdm');
    const bare = extruded('cover', { rectangle: [10, 10] }, 2);
    const items = [
      input(printed, { stl: new Uint8Array([1, 2, 3]), tolerancePlusMinusMm: null }),
      input(bare, { quantity: 1, tolerancePlusMinusMm: null }),
    ];
    const { files, request } = buildPacket(items, TODAY);
    expect(files.map(file => file.path)).toContain('Cover/Cover.stl');
    expect(files.map(file => file.path)).toContain('cover-2/cover.step');
    expect(request.parts[0].processSettings).toEqual(['Layer height 0.2 mm', 'Infill 20%']);
    expect(request.parts[1].notDecided).toEqual(['Material', 'Process', 'Tolerance']);
    expect(fileOf(files, 'README.txt')).toContain('Material: not chosen - please advise');
    expect(packetName(items, 'Arm: left')).toBe('quote-Arm- left.zip');
  });

  it('carries the part’s process label, the same as its drawing, and what its codes say', () => {
    const part: PartDocument = { ...milled(), fabrication: [{ id: 'heat-treatment', choice: 'none' }, { id: 'finish', choice: 'anodize-2' }] };
    const { files, request } = buildPacket([input(part)], TODAY);
    expect(request.parts[0]).toMatchObject({
      processLabel: 'CNC-AL6061-0-AN2-X', labelHeatTreatment: 'No heat treatment', labelFinish: 'Anodize, Type II', labelMarking: null,
    });
    const readme = fileOf(files, 'README.txt');
    expect(readme).toContain('Process label: CNC-AL6061-0-AN2-X\n    Heat treatment: No heat treatment\n    Finish: Anodize, Type II\n    Marking: not decided');
    expect(readme).toContain('Finish note on the drawing: Clear anodize');
    expect(fileOf(files, 'parts.csv')).toContain('CNC-AL6061-0-AN2-X,No heat treatment,"Anodize, Type II",,');
    expect(fileOf(files, 'Elbow link/Elbow link-drawing.dxf')).toContain('CNC-AL6061-0-AN2-X');
  });

  it('says why a file is missing rather than leaving it out silently', () => {
    const { files, request } = buildPacket([input(milled(), { geometry: null, step: null, problem: 'No drawing: this imported shape has no exact geometry.' })], TODAY);
    expect(files.map(file => file.path)).toEqual(['README.txt', 'parts.csv', 'request.json']);
    expect(request.parts[0].notDecided).toEqual(['No drawing: this imported shape has no exact geometry.']);
  });

  it('holds nothing about the sender’s shops, prices or place, and runs no formula', () => {
    const { files } = buildPacket([input(milled('=HYPERLINK("x")'))], TODAY);
    // STEP and DXF use "$" in their own syntax, so money is looked for in the words only.
    const words = ['README.txt', 'parts.csv', 'request.json'].map(path => fileOf(files, path)).join('\n');
    expect(words).not.toMatch(/\$|USD|totalUsd|latitude|longitude|estimate|shop_|@/i);
    expect(files.map(file => text(file.bytes)).join('\n')).not.toMatch(/\/Users\/|\/home\//);
    expect(fileOf(files, 'parts.csv')).toContain('"\'=HYPERLINK(""x"")",');
  });

  it('is a ZIP holding every file under its own name', () => {
    const packet = buildPacket([input(milled())], TODAY);
    const bytes = packetZip(packet);
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    // The end record counts the files.
    expect(new DataView(bytes.buffer).getUint16(bytes.length - 12, true)).toBe(packet.files.length);
    for (const file of packet.files) expect(text(bytes)).toContain(file.path);
    expect(() => buildPacket([], TODAY)).toThrow(/at least one part/);
  });
});
