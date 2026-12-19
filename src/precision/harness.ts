/* The harness as things to buy and cut: connectors, wire and a cut list, written as CSV,
 * and as a WireViz input file (https://github.com/wireviz/WireViz). WireViz itself is not
 * needed here; the file is plain YAML. */
import { WORN_NOTE } from '../measure/worn';
import type { AssemblyDocument, Net, PortEnd } from './documents';
import { checkHarness, type RunCheck } from './routing';
import { cableRuns, connectorAt, connectorName, endKey } from './wiring';

/** WireViz colour codes. Supply wires are red and ground black; others take turns. */
const colors = { RD: 'Red', BK: 'Black', YE: 'Yellow', WH: 'White', OG: 'Orange', GN: 'Green', BU: 'Blue', VT: 'Violet', GY: 'Gray', BN: 'Brown' } as const;
export type ColorCode = keyof typeof colors;
export const colorName = (code: ColorCode): string => colors[code];
const palettes: Partial<Record<Net['signal'], ColorCode[]>> = { signal: ['YE', 'WH', 'OG', 'GN'], data: ['BU', 'VT', 'GY', 'BN'] };

export function netColors(assembly: AssemblyDocument): Map<string, ColorCode> {
  const counts = { signal: 0, data: 0 };
  return new Map(assembly.nets.map(net => {
    if (net.signal === 'power') return [net.id, 'RD'];
    if (net.signal === 'ground') return [net.id, 'BK'];
    const palette = palettes[net.signal]!;
    return [net.id, palette[counts[net.signal]++ % palette.length]];
  }));
}

export interface HarnessConnector { id: string; name: string; type: string | null; pins: string[] }
/** One cable: the wires of one gauge in one run. */
export interface HarnessCable {
  id: string; gaugeAwg: number;
  /** Null while the run cannot be routed. */
  lengthMm: number | null;
  wires: { net: string; color: ColorCode; from: { connector: string; pin: number }; to: { connector: string; pin: number } }[];
}
export interface Harness { connectors: HarnessConnector[]; cables: HarnessCable[] }

/** Connectors are X1, X2… and cables W1, W2…, numbered in the order the nets use them. */
export function harnessOf(assembly: AssemblyDocument, checks: RunCheck[]): Harness {
  const colorOf = netColors(assembly);
  const connectors = new Map<string, HarnessConnector>();
  const connector = (end: PortEnd) => {
    const found = connectors.get(endKey(end));
    if (found) return found;
    const source = connectorAt(assembly, end);
    const next = { id: `X${connectors.size + 1}`, name: connectorName(source), type: source.port.connector ?? null, pins: source.port.pins };
    connectors.set(endKey(end), next);
    return next;
  };
  const cables: HarnessCable[] = [];
  for (const { run, cutMm } of checks) {
    const byGauge = new Map<number, HarnessCable>();
    for (const { net, from, to } of run.conductors) {
      let cable = byGauge.get(net.gaugeAwg);
      if (!cable) {
        cable = { id: `W${cables.length + 1}`, gaugeAwg: net.gaugeAwg, lengthMm: cutMm, wires: [] };
        byGauge.set(net.gaugeAwg, cable);
        cables.push(cable);
      }
      const at = (end: typeof from) => {
        const target = connector(end);
        return { connector: target.id, pin: target.pins.indexOf(end.pin) + 1 };
      };
      cable.wires.push({ net: net.name, color: colorOf.get(net.id)!, from: at(from), to: at(to) });
    }
  }
  return { connectors: [...connectors.values()], cables };
}

export interface BomLine { item: 'Connector' | 'Wire'; description: string; quantity: number; unit: 'pcs' | 'mm' }

/** Connectors counted by type and size, wire totalled by gauge and colour. */
export function billOfMaterials(harness: Harness): BomLine[] {
  const lines = new Map<string, BomLine>();
  const add = (item: BomLine['item'], description: string, quantity: number, unit: BomLine['unit']) => {
    const line = lines.get(description) ?? { item, description, quantity: 0, unit };
    line.quantity += quantity;
    lines.set(description, line);
  };
  for (const { type, pins } of harness.connectors) add('Connector', `${type ?? 'Unspecified connector'}, ${pins.length} ${pins.length === 1 ? 'pin' : 'pins'}`, 1, 'pcs');
  for (const cable of harness.cables) {
    for (const wire of cable.wires) if (cable.lengthMm !== null) add('Wire', `${cable.gaugeAwg} AWG ${colorName(wire.color).toLowerCase()} wire`, cable.lengthMm, 'mm');
  }
  return [...lines.values()];
}

/** One line of what the harness needs bought: a connector by the piece, or wire by gauge and colour in millimetres of cut length. */
export type HarnessLine = BomLine;

/** What an assembly's wiring takes, for the Materials list and where to buy. Wire for a run with no route cannot be cut to length, so it is counted apart. */
export function harnessBill(assembly: AssemblyDocument): { lines: HarnessLine[]; unrouted: number } {
  const runs = cableRuns(assembly);
  if (!runs.length) return { lines: [], unrouted: 0 };
  const checks = checkHarness(assembly, runs, mm => `${mm} mm`);
  return { lines: billOfMaterials(harnessOf(assembly, checks)), unrouted: checks.filter(check => check.cutMm === null).length };
}

/** A cell a spreadsheet will not run as a formula. */
function cell(value: string | number): string {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
const row = (...values: (string | number)[]) => values.map(cell).join(',');

export function bomCsv(harness: Harness, worn = false): string {
  const pinOf = (end: { connector: string; pin: number }) => {
    const found = harness.connectors.find(item => item.id === end.connector)!;
    return `${found.name} pin ${end.pin} (${found.pins[end.pin - 1]})`;
  };
  return [
    row('Item', 'Description', 'Quantity', 'Unit'),
    ...billOfMaterials(harness).map(line => row(line.item, line.description, line.quantity, line.unit)),
    '',
    row('Cable', 'Net', 'From', 'To', 'AWG', 'Color', 'Cut length (mm)'),
    ...harness.cables.flatMap(cable => cable.wires.map(wire =>
      row(cable.id, wire.net, pinOf(wire.from), pinOf(wire.to), cable.gaugeAwg, colorName(wire.color), cable.lengthMm ?? 'not routed'))),
    ...worn ? [row(WORN_NOTE, '', '', '', '', '', '')] : [],
    '',
  ].join('\r\n');
}

/** A YAML double-quoted scalar: JSON's escaping is valid YAML. */
const quoted = (value: string) => JSON.stringify(value);
const list = (values: (string | number)[]) => `[${values.map(value => typeof value === 'string' ? quoted(value) : value).join(', ')}]`;

export function wireVizYaml(title: string, harness: Harness, worn = false): string {
  const lines = [
    `# Wiring harness of ${title.replace(/\s+/g, ' ')}, from MechaFlow CAD.`,
    '# Cable lengths are cut lengths in metres. No current or voltage drop has been analyzed.',
    ...worn ? [`# ${WORN_NOTE}`] : [],
    'connectors:',
    ...harness.connectors.flatMap(connector => [
      `  ${connector.id}:`,
      ...connector.type ? [`    type: ${quoted(connector.type)}`] : [],
      `    pinlabels: ${list(connector.pins)}`,
      `    notes: ${quoted(connector.name)}`,
    ]),
    'cables:',
    ...harness.cables.flatMap(cable => [
      `  ${cable.id}:`,
      `    gauge: ${quoted(`${cable.gaugeAwg} AWG`)}`,
      ...cable.lengthMm === null ? ['    # Length unknown: a connector has no position.'] : [`    length: ${Math.round(cable.lengthMm) / 1000}`],
      `    colors: ${list(cable.wires.map(wire => wire.color))}`,
      `    wirelabels: ${list(cable.wires.map(wire => wire.net))}`,
    ]),
    'connections:',
    // One connection set per pair of connectors on a cable.
    ...harness.cables.flatMap(cable => {
      const sets = new Map<string, { from: string; to: string; wires: number[] }>();
      cable.wires.forEach((wire, i) => {
        const key = `${wire.from.connector} ${wire.to.connector}`;
        const set = sets.get(key) ?? { from: wire.from.connector, to: wire.to.connector, wires: [] };
        set.wires.push(i);
        sets.set(key, set);
      });
      return [...sets.values()].flatMap(set => [
        `  - - ${set.from}: ${list(set.wires.map(i => cable.wires[i].from.pin))}`,
        `    - ${cable.id}: ${list(set.wires.map(i => i + 1))}`,
        `    - ${set.to}: ${list(set.wires.map(i => cable.wires[i].to.pin))}`,
      ]);
    }),
    '',
  ];
  return lines.join('\n');
}
