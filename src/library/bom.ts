/* The bill of materials of an assembly, split into what is bought and what is made.
 * Standard parts are priced from the library; custom parts have no price here, and the
 * totals say how much is missing. */
import { WORN_NOTE } from '../measure/worn';
import type { Rebuilt } from '../precision/partSolid';
import { supplyOf } from './motorTorque';
import { asLoaded } from './shearPlanes';
import { isBought, isStandardPart, resolvePart, type AssemblyDocument } from '../precision/documents';
import type { HarnessLine } from '../precision/harness';
import { processes } from '../precision/processRules';
import { isUnchosen } from './part';
import { keyName, keySeat, keyStandardNames, keySteels, ringName, ringStandardNames, type ShaftPartKind } from './shaftStandards';
import { itemFor, sharedView, type LibraryView } from './view';
import type { Category, Price } from './catalog';
import { checkSelection, verdictLabels } from './selection';

export interface BomLine {
  key: string;
  name: string;
  kind: 'standard' | 'custom';
  /** What a standard part is (screw, bearing, motor, a shaft's key or ring); null for your own parts. */
  category: Category | ShaftPartKind | null;
  designation: string;
  /** For your own parts, how and from what each is to be made. Null for bought ones. */
  made: { process: string | null; material: string | null } | null;
  quantity: number;
  price: Price | null;
  totalUsd: number | null;
  /** For standard parts: the worst selection check among the placements. A shaft's key or ring is judged with its shaft. */
  check: string;
}
export interface Bom {
  lines: BomLine[];
  quantity: number;
  pricedUsd: number;
  /** Lines and pieces with no price, custom ones included. */
  unpricedLines: number;
  unpricedQuantity: number;
}

/** Kept to a hundredth of a cent: a washer costs a quarter of one. */
const money = (value: number) => Math.round(value * 1e4) / 1e4;
const decimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false });
const worst = ['over', 'incomplete', 'not-checked', 'within'] as const;

export function billOfMaterials(assembly: AssemblyDocument, view: LibraryView = sharedView, rebuilt?: Rebuilt): Bom {
  const loaded = asLoaded(assembly, view, rebuilt), { supplyV } = supplyOf(assembly, view);
  const groups = new Map<string, { line: Omit<BomLine, 'quantity' | 'totalUsd' | 'check'>; quantity: number; verdicts: (typeof worst)[number][]; cautions: Set<string> }>();
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    const item = itemFor(part, view);
    const key = item ? `${item.itemId}@${item.version}` : part.versionId;
    const group = groups.get(key) ?? {
      line: {
        key, name: item?.name ?? part.name,
        kind: isBought(part) ? 'standard' as const : 'custom' as const,
        category: item?.category ?? null,
        designation: item?.designation ?? (part.source.kind !== 'library' ? 'Custom part'
          : isUnchosen(part) ? 'No library part chosen'
            : isStandardPart(part) ? `${part.source.itemId} v${part.source.version}, not in this library`
              : `My library, version ${part.source.version}`),
        price: item?.price ?? null,
        made: isBought(part) ? null
          : { process: part.manufacturing ? processes[part.manufacturing.process].name : null, material: part.material?.name ?? null },
      },
      quantity: 0, verdicts: [], cautions: new Set<string>(),
    };
    group.quantity++;
    if (item) {
      const { verdict, checks } = checkSelection(loaded(instance, item), instance.demand, supplyV);
      group.verdicts.push(verdict);
      for (const { rating } of checks) if (rating?.caution) group.cautions.add(rating.caution);
    }
    groups.set(key, group);
  }
  for (const [key, { line, quantity }] of shaftParts(assembly, rebuilt)) groups.set(key, { line, quantity, verdicts: [], cautions: new Set() });
  const lines = [...groups.values()]
    .map(({ line, quantity, verdicts, cautions }): BomLine => ({
      ...line, quantity,
      totalUsd: line.price ? money(line.price.amountUsd * quantity) : null,
      check: verdicts.length ? [verdictLabels[worst.find(verdict => verdicts.includes(verdict))!], ...cautions].join('. ') : '',
    }))
    .sort((a, b) => Number(b.kind === 'standard') - Number(a.kind === 'standard') || a.name.localeCompare(b.name));
  const unpriced = lines.filter(line => line.totalUsd === null);
  return {
    lines,
    quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    pricedUsd: money(lines.reduce((sum, line) => sum + (line.totalUsd ?? 0), 0)),
    unpricedLines: unpriced.length,
    unpricedQuantity: unpriced.reduce((sum, line) => sum + line.quantity, 0),
  };
}

export const isShaftPart = (line: BomLine): boolean => line.category === 'key' || line.category === 'retaining-ring';

/** The keys and retaining rings the placed parts' shafts take: one key for each keyway in a shaft (a hub's
 * keyseat takes the same key), and one ring for each groove. Their sizes are the shaft's, so a line is
 * sized once its part is built. */
function shaftParts(assembly: AssemblyDocument, rebuilt: Rebuilt | undefined) {
  const found = new Map<string, { line: Omit<BomLine, 'quantity' | 'totalUsd' | 'check'>; quantity: number }>();
  const add = (category: ShaftPartKind, name: string, designation: string) => {
    const key = `${category}:${name}:${designation}`;
    const entry = found.get(key) ?? { line: { key, name, kind: 'standard' as const, category, designation, made: null, price: null }, quantity: 0 };
    entry.quantity++;
    found.set(key, entry);
  };
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    for (const feature of part.features) {
      if (feature.kind !== 'ring-groove' && (feature.kind !== 'keyway' || feature.bore)) continue;
      const diameterMm = rebuilt?.(part)?.solid.seats?.find(seat => seat.featureId === feature.id)?.diameterMm;
      if (feature.kind === 'ring-groove') add('retaining-ring', ringName(diameterMm ?? 0, feature.standard.standard), designationFor(diameterMm, ringStandardNames[feature.standard.standard], feature.standard.standard === 'din472' ? 'bore' : 'shaft'));
      else add('key', keyName(feature.standard, diameterMm === undefined ? undefined : keySeat(feature.standard.standard, diameterMm)),
        designationFor(diameterMm, `${keyStandardNames[feature.standard.standard]}, ${keySteels[feature.standard.grade].label}`));
    }
  }
  return found;
}
/** The standard a line is to, saying so where its shaft is not built and the size is not known. */
const designationFor = (diameterMm: number | undefined, standard: string, sizedBy = 'shaft') => diameterMm === undefined ? `${standard}, sized by its ${sizedBy}` : standard;

/** A spreadsheet must not run a part's name as a formula. */
export const csvCell = (value: string | number): string => {
  const text = String(value), safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The harness's lines as rows of the same sheet: connectors by the piece, wire in metres of cut length, each with its Unit so a
 * column of Quantity is never summed across pieces and metres. They carry no price. */
const harnessRows = (harness: readonly HarnessLine[]): (string | number)[][] => harness.map(line => [
  line.unit === 'mm' ? decimal.format(line.quantity / 1000) : line.quantity, line.unit === 'mm' ? 'm' : 'pcs', line.description,
  line.unit === 'mm' ? 'Harness wire, cut length' : 'Harness connector', 'harness', '', '', '', '', '', '', 'buy', '', '',
]);

/** A worn design's note is the last row, under Name, so the columns still read as a table. */
export function bomCsv(bom: Bom, harness: readonly HarnessLine[] = [], worn = false): string {
  const header = ['Quantity', 'Unit', 'Name', 'Designation', 'Type', 'Unit price (USD)', 'Line total (USD)', 'Price date', 'Price source', 'Price note', 'Selection check', 'Buy or make', 'Process', 'Material'];
  const rows = bom.lines.map(line => [
    line.quantity, 'pcs', line.name, line.designation, line.kind, line.price ? decimal.format(line.price.amountUsd) : '', line.totalUsd === null ? '' : decimal.format(line.totalUsd),
    line.price?.retrievedOn ?? '', line.price?.url ?? '', line.price?.note ?? '', line.check,
    line.made ? 'make' : 'buy', line.made?.process ?? '', line.made?.material ?? '',
  ]);
  const note = worn ? [header.map(title => title === 'Name' ? WORN_NOTE : '')] : [];
  return [header, ...rows, ...harnessRows(harness), ...note].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
