/* The parts list leaves the app as a spreadsheet for people and as JSON for a tool, such as a plant planner, that
 * builds from it. Both hold the same lines in the same order as the list on screen. */

import { csvCell } from '../library/bom';
import { byAssembly, lineMassKg, massKg, pieces, type CarDesign, type CarPart } from './design';

/** Masses keep three decimals, which is a gram: the lightest parts weigh a few grams. */
const kg = (value: number): string => value.toFixed(3);

const nameOf = (items: { id: string; name: string }[], id: string): string => items.find(item => item.id === id)?.name ?? id;

/** The lines by system and then by assembly, in the design's own order of each, which is how the list on screen groups them. */
export const orderedParts = (design: CarDesign): CarPart[] =>
  design.systems.flatMap(system => byAssembly(design, system.id).flatMap(group => group.parts));

export function partsCsv(design: CarDesign): string {
  const header = ['Number', 'Name', 'System', 'Assembly', 'Quantity', 'Unit mass (kg)', 'Line mass (kg)', 'Material', 'Process',
    'Make or buy', 'Join', 'Control', 'Warnings it can raise', 'Role'];
  const rows = orderedParts(design).map(part => [
    part.number, part.name, nameOf(design.systems, part.system), nameOf(design.assemblies, part.assembly), part.quantity,
    kg(part.unitMassKg), kg(lineMassKg(part)), nameOf(design.materials, part.material),
    part.process.map(step => nameOf(design.processes, step)).join(' then '), part.source, part.join, part.control ?? '',
    part.feeds.map(id => nameOf(design.warnings, id)).join('; '), part.role,
  ]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function partsJson(design: CarDesign): string {
  const parts = orderedParts(design);
  return JSON.stringify({
    design: design.id, name: design.name, title: design.title, version: design.version,
    totals: { lines: parts.length, pieces: pieces(parts), massKg: Number(kg(massKg(parts))) },
    systems: design.systems, assemblies: design.assemblies, materials: design.materials, processes: design.processes, warnings: design.warnings,
    parts: parts.map(part => ({ ...part, lineMassKg: Number(kg(lineMassKg(part))) })),
  }, null, 2) + '\n';
}

export const partsFileName = (design: CarDesign, extension: 'csv' | 'json'): string =>
  `${design.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase()}-v${design.version}-parts.${extension}`;
