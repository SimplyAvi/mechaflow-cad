/* The parts list as the car lab's first step shows it: each line with the words its row reads, the lines a search
 * keeps, the order a column header puts them in, and the lines grouped under their systems. */

import { midSentence } from './charts';
import { bySystem, lineMassKg, type CarAssembly, type CarDesign, type CarPart, type CarSystem } from './design';
import { orderedParts } from './partsFile';

export interface PartLine {
  part: CarPart;
  system: CarSystem;
  assembly: CarAssembly;
  material: string;
  /** The steps that make the part, as a sentence: "Die casting, then machining". */
  process: string;
  source: 'Make' | 'Buy';
  lineKg: number;
}

/** Every line of the design, in the order of the downloaded files. */
export function partLines(design: CarDesign): PartLine[] {
  const named = <T extends { id: string }>(items: readonly T[], id: string): T => items.find(item => item.id === id)!;
  return orderedParts(design).map(part => ({
    part,
    system: named(design.systems, part.system),
    assembly: named(design.assemblies, part.assembly),
    material: named(design.materials, part.material).name,
    process: part.process.map((id, index) => index ? midSentence(named(design.processes, id).name) : named(design.processes, id).name).join(', then '),
    source: part.source === 'make' ? 'Make' : 'Buy',
    lineKg: lineMassKg(part),
  }));
}

/** The lines whose name, number or material holds every word of the search, in any letter case. An empty search keeps
 * them all. */
export function search(lines: readonly PartLine[], query: string): PartLine[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...lines];
  return lines.filter(line => {
    const text = `${line.part.number}\n${line.part.name}\n${line.material}`.toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export const sortKeys = ['number', 'name', 'system', 'quantity', 'each', 'line', 'material', 'process', 'source'] as const;
export type SortKey = typeof sortKeys[number];
/** The column the lines are sorted by and which way; null leaves them in the order of the downloaded files. */
export type Sort = { key: SortKey; descending: boolean } | null;

const amounts: Partial<Record<SortKey, (line: PartLine) => number>> = {
  quantity: line => line.part.quantity, each: line => line.part.unitMassKg, line: line => line.lineKg,
};
const words: Partial<Record<SortKey, (line: PartLine) => string>> = {
  number: line => line.part.number, name: line => line.part.name, system: line => line.system.name,
  material: line => line.material, process: line => line.process, source: line => line.source,
};

/** What a press on a column's header does: the first sorts by it, an amount from the largest and words from A; the
 * second turns that around; the third goes back to the order of the downloaded files. */
export function nextSort(sort: Sort, key: SortKey): Sort {
  const first = key in amounts;
  if (sort?.key !== key) return { key, descending: first };
  return sort.descending === first ? { key, descending: !first } : null;
}

/** The lines in the order a sort asks for. Lines that tie keep the order they came in. */
export function sorted(lines: readonly PartLine[], sort: Sort): PartLine[] {
  if (!sort) return [...lines];
  const amount = amounts[sort.key], word = words[sort.key];
  const compare = amount ? (a: PartLine, b: PartLine) => amount(a) - amount(b)
    : (a: PartLine, b: PartLine) => word!(a).localeCompare(word!(b), 'en', { numeric: true, sensitivity: 'base' });
  return [...lines].sort((a, b) => sort.descending ? compare(b, a) : compare(a, b));
}

/** How a sort reads in a sentence: "sorted by line mass, largest first". */
export function sortText(sort: Sort): string {
  if (!sort) return 'in the order of the downloaded files';
  const names: Record<SortKey, string> = {
    number: 'part number', name: 'part name', system: 'system', quantity: 'quantity', each: 'mass of one piece', line: 'line mass',
    material: 'material', process: 'how it is made', source: 'make or buy',
  };
  const way = sort.key in amounts ? (sort.descending ? 'largest first' : 'smallest first') : (sort.descending ? 'Z to A' : 'A to Z');
  return `sorted by ${names[sort.key]}, ${way}`;
}

export interface SystemLines {
  system: CarSystem;
  /** The whole system, whatever the search keeps: its lines, its pieces and its mass. */
  lines: number;
  pieces: number;
  massKg: number;
  /** The lines the search keeps, under their assemblies, in the design's order of both. */
  assemblies: { assembly: CarAssembly; lines: PartLine[] }[];
  kept: number;
}

/** The systems that have a line among those kept, in the design's order, each with its kept lines under their assemblies. */
export function bySystemLines(design: CarDesign, kept: readonly PartLine[]): SystemLines[] {
  return bySystem(design).flatMap(({ group: system, lines, pieces, massKg }) => {
    const mine = kept.filter(line => line.system.id === system.id);
    if (!mine.length) return [];
    const assemblies = design.assemblies.filter(assembly => assembly.system === system.id)
      .map(assembly => ({ assembly, lines: mine.filter(line => line.assembly.id === assembly.id) }))
      .filter(group => group.lines.length);
    return [{ system, lines, pieces, massKg, assemblies, kept: mine.length }];
  });
}
