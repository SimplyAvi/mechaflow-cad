/* A request for a quote that any shop can read: the drawing, the 3D model and what is asked,
 * for one part or several. It says what is wanted and nothing about the sender: no shop,
 * price, estimate, location or file path goes into it. */

import { WORN_NOTE } from '../measure/worn';
import materials from '../../schema/materials.json';
import { toDxf } from '../drawing/dxf';
import { drawingOf, makeDrawing } from '../drawing/drawing';
import type { DrawingGeometry } from '../drawing/geometry';
import { toPdf } from '../drawing/pdf';
import { decodeLabel, fabricationLabel, termOf } from '../fabrication/label';
import { isMoldSetup, isPrintSetup, type PartDocument } from '../precision/documents';
import { moldRules, processes } from '../precision/processRules';
import { fileStem } from '../print/printFile';
import { zip, type ZipEntry } from '../print/zip';

export interface PacketInput {
  part: PartDocument;
  quantity: number;
  /** It goes on a person, so what the shop gets carries the clinician note. */
  worn: boolean;
  /** The tolerance the user asks of the part, from its sourcing record. */
  tolerancePlusMinusMm: number | null;
  neededWithinDays: number | null;
  /** The projected views, for the drawing. Null when there is no exact solid. */
  geometry: DrawingGeometry | null;
  /** The solid as STEP, and as a mesh for a printed part. */
  step: string | null;
  stl: Uint8Array | null;
  /** Why the drawing or a model is missing. */
  problem: string | null;
}

export interface PacketPart {
  name: string;
  revision: number;
  quantity: number;
  material: string | null;
  process: string | null;
  /** The fabrication label, PROCESS-MATERIAL-TREATMENT-FINISH-MARKING, with X for undecided. */
  processLabel: string;
  /** What the label's last three codes say. Null while undecided. */
  labelHeatTreatment: string | null;
  labelFinish: string | null;
  labelMarking: string | null;
  /** How a printed or molded part is set up. */
  processSettings: string[];
  generalTolerance: string | null;
  askedTolerancePlusMinusMm: number | null;
  finish: string;
  heatTreatment: string;
  surfaceTexture: string;
  notes: string[];
  neededWithinDays: number | null;
  /** Paths within the packet. */
  files: string[];
  /** What a shop will have to ask before it can quote. */
  notDecided: string[];
}

export interface QuoteRequest {
  format: 'mechaflow-cad.quote-request';
  schema_version: '1.0';
  date: string;
  units: 'mm';
  parts: PacketPart[];
}

export interface QuotePacket {
  request: QuoteRequest;
  files: ZipEntry[];
}

const encoder = new TextEncoder();
const materialName = (part: PartDocument): string | null => part.material
  ? materials.find(item => item.materialId === part.material!.materialId)?.name ?? part.material.name : null;

function processSettings(part: PartDocument): string[] {
  const setup = part.manufacturing;
  if (!setup) return [];
  if (isPrintSetup(setup)) return [`Layer height ${setup.layerHeightMm} mm`, ...setup.process === 'fdm' ? [`Infill ${setup.infillPercent}%`] : []];
  if (isMoldSetup(setup)) return [`Feedstock: ${moldRules(setup.process).feedstocks.find(item => item.id === setup.feedstock)?.name ?? setup.feedstock}`];
  return [];
}

function packetPart(item: PacketInput, folder: string, date: string): { part: PacketPart; files: ZipEntry[] } {
  const { part } = item;
  const setup = drawingOf(part), stem = fileStem(part.name);
  const files: ZipEntry[] = [], notDecided: string[] = [];
  const add = (name: string, content: string | Uint8Array) =>
    files.push({ path: `${folder}/${name}`, bytes: typeof content === 'string' ? encoder.encode(content) : content });

  let problem = item.problem;
  if (item.geometry) {
    try {
      const { sheet } = makeDrawing(part, item.geometry, date, part.units, item.worn);
      add(`${stem}-drawing.pdf`, toPdf(sheet, part.name));
      add(`${stem}-drawing.dxf`, toDxf(sheet));
    } catch (cause) {
      problem ??= `The drawing could not be made: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
  }
  if (item.step) add(`${stem}.step`, item.step);
  if (item.stl) add(`${stem}.stl`, item.stl);

  if (problem) notDecided.push(problem);
  const processLabel = fabricationLabel(part).code;
  const [processSegment, , heat, finish, marking] = decodeLabel(processLabel);
  const decided = (segment: typeof heat) => segment.id === null ? null : segment.name;
  // A circuit board needs no setup to have a process: its laminate says which.
  const process = part.manufacturing ? processes[part.manufacturing.process].name : termOf('process', processSegment.id ?? undefined)?.name ?? null;
  if (!part.material) notDecided.push('Material');
  if (!process) notDecided.push('Process');
  const callouts = setup.tolerances.length;
  if (setup.generalTolerance === null && item.tolerancePlusMinusMm === null && !callouts) notDecided.push('Tolerance');

  return {
    files,
    part: {
      name: part.name, revision: part.revision, quantity: item.quantity, material: materialName(part),
      process, processLabel, labelHeatTreatment: decided(heat), labelFinish: decided(finish), labelMarking: decided(marking),
      processSettings: processSettings(part),
      generalTolerance: setup.generalTolerance && `ISO 2768-${setup.generalTolerance}`,
      askedTolerancePlusMinusMm: item.tolerancePlusMinusMm,
      finish: setup.finish, heatTreatment: setup.heatTreatment, surfaceTexture: setup.surfaceFinish,
      notes: [...item.worn ? [WORN_NOTE] : [], ...setup.notes.split('\n').map(line => line.trim()).filter(Boolean)],
      neededWithinDays: item.neededWithinDays,
      files: files.map(file => file.path), notDecided,
    },
  };
}

function description(part: PacketPart): string {
  const line = (label: string, value: string | null | undefined) => value ? [`  ${label}: ${value}`] : [];
  const tolerance = [
    part.generalTolerance && `${part.generalTolerance} general`,
    part.askedTolerancePlusMinusMm !== null && `±${part.askedTolerancePlusMinusMm} mm asked`,
  ].filter(Boolean).join(', ');
  return [
    `${part.name} (revision ${part.revision})`,
    `  Quantity: ${part.quantity}`,
    `  Material: ${part.material ?? 'not chosen - please advise'}`,
    `  Process: ${part.process ?? 'not chosen - please advise'}`,
    ...line('Settings', part.processSettings.join(', ')),
    `  Process label: ${part.processLabel}`,
    `    Heat treatment: ${part.labelHeatTreatment ?? 'not decided'}`,
    `    Finish: ${part.labelFinish ?? 'not decided'}`,
    `    Marking: ${part.labelMarking ?? 'not decided'}`,
    `  Tolerance: ${tolerance || 'none stated'}; dimensions with their own tolerance are on the drawing`,
    ...line('Finish note on the drawing', part.finish),
    ...line('Heat treatment note on the drawing', part.heatTreatment),
    ...line('Surface texture', part.surfaceTexture),
    ...line('Notes', part.notes.join(' ')),
    ...line('Needed within', part.neededWithinDays === null ? null : `${part.neededWithinDays} days`),
    ...line('Files', part.files.join(', ') || null),
    ...line('Still open', part.notDecided.join('; ')),
  ].join('\n');
}

const readme = (request: QuoteRequest): string => [
  'Request for quote',
  `Prepared ${request.date} with MechaFlow CAD. Lengths are millimetres.`,
  '',
  'Please quote a price and lead time for the parts below, and say how long the quote holds.',
  'Say what you would change to make a part easier or cheaper to produce.',
  'This is not an order.',
  '',
  request.parts.map(description).join('\n\n'),
  '',
].join('\n');

/** A spreadsheet must not run a part's name as a formula. */
const cell = (value: string | number | null): string => {
  const text = String(value ?? ''), safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function partsCsv(request: QuoteRequest): string {
  const header = [
    'Part', 'Revision', 'Quantity', 'Material', 'Process', 'Process label', 'Heat treatment', 'Finish', 'Marking',
    'General tolerance', 'Asked tolerance (mm)', 'Finish note', 'Heat treatment note', 'Surface texture', 'Files',
  ];
  const rows = request.parts.map(part => [
    part.name, part.revision, part.quantity, part.material, part.process, part.processLabel, part.labelHeatTreatment, part.labelFinish, part.labelMarking,
    part.generalTolerance, part.askedTolerancePlusMinusMm, part.finish, part.heatTreatment, part.surfaceTexture, part.files.join('; '),
  ]);
  return [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function buildPacket(items: readonly PacketInput[], date: string): QuotePacket {
  if (!items.length) throw Error('A packet needs at least one part.');
  const taken = new Set<string>();
  const made = items.map(item => {
    const stem = fileStem(item.part.name);
    let folder = stem;
    for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${stem}-${n}`;
    taken.add(folder.toLowerCase());
    return packetPart(item, folder, date);
  });
  const request: QuoteRequest = { format: 'mechaflow-cad.quote-request', schema_version: '1.0', date, units: 'mm', parts: made.map(item => item.part) };
  return {
    request,
    files: [
      { path: 'README.txt', bytes: encoder.encode(readme(request)) },
      { path: 'parts.csv', bytes: encoder.encode(partsCsv(request)) },
      { path: 'request.json', bytes: encoder.encode(`${JSON.stringify(request, null, 2)}\n`) },
      ...made.flatMap(item => item.files),
    ],
  };
}

export const packetZip = (packet: QuotePacket): Uint8Array<ArrayBuffer> => zip(packet.files);

export const packetName = (items: readonly PacketInput[], design: string): string =>
  `quote-${fileStem(items.length === 1 ? items[0].part.name : design)}.zip`;
