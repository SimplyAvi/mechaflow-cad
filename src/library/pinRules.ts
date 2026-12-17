/* Voltage and pin rules for the electronics of an assembly. Three rules, each from what the library says and what is wired:
 *
 *   - the voltage on a pin's rail, against the range the part takes there (a servo's supply, a converter's input, a driver's motor
 *     and logic supplies, a relay's coil, a fuse's and a relay contact's voltage). The rail's voltage is found by following the nets
 *     from the pin, through any fuse, stop or relay contact, to a supply, converter or controller output (`rail.ts`).
 *   - every pin the part needs to work is connected, or left unconnected on purpose with a reason. A part with nothing wired yet is
 *     not started, and is not counted as a mistake.
 *   - the parts that have a ground share one: ground pins on one part are one point, and the nets they sit on are one ground.
 *
 * It reads published ratings and the wiring. It is not an electrical simulation: nothing drops along a wire, no load is applied, and
 * the order of switching on is not considered. The result is recorded when the user checks it, and says it is out of date when a net,
 * a pin mark or a part changes afterwards. See docs/wiring-electronics.md. */
import type { CheckFigure, CheckState } from '../checks/types';
import { editDocument } from '../precision/documentFile';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { netOf, pinKey } from '../precision/wiring';
import type { Units } from '../units/units';
import type { Category, LibraryItem, Rating } from './catalog';
import { isServo as servoGuard } from './gripForce';
import { railSources, type RailSource } from './rail';
import { itemFor, type LibraryView } from './view';

/** Where the record of the last check is kept: on the assembly, so it travels with the design. */
export const PIN_RULES_CHECK = 'pinRulesCheck';

export interface PinRulesRecord { fingerprint: string }

/** What the assembly says about the last time the rules were checked, or null when they never were. */
export function pinRulesRecordOf(assembly: AssemblyDocument): PinRulesRecord | null {
  const record = assembly.metadata[PIN_RULES_CHECK] as Partial<PinRulesRecord> | undefined;
  return record && typeof record === 'object' && typeof record.fingerprint === 'string' ? { fingerprint: record.fingerprint } : null;
}

/** Whether the last check still stands: never made, made before the wiring changed, or of the wiring as it is. */
export function pinRulesCurrency(assembly: AssemblyDocument, judged: Pick<PinRulesJudgement, 'fingerprint'>): 'never' | 'stale' | 'current' {
  const record = pinRulesRecordOf(assembly);
  return !record ? 'never' : record.fingerprint === judged.fingerprint ? 'current' : 'stale';
}

/** One edit, one Undo: say that the rules were checked against the assembly as it is. */
export function recordPinRulesCheck(assembly: AssemblyDocument, library: LibraryView): AssemblyDocument {
  const judged = judgePinRules(assembly, library);
  if (!judged) throw Error('There are no electronics here to check.');
  return editDocument(assembly, draft => { draft.metadata[PIN_RULES_CHECK] = { fingerprint: judged.fingerprint }; });
}

/* ---- What each kind of part takes, in the library's words ---- */

/** How a voltage rating is read: a range the pin must sit inside, a single figure it must match, or a most it must stay under. */
type Reading = 'range' | 'nominal' | 'max';

interface VoltageRule {
  /** What the pin is, for the working. */
  what: string;
  applies: (item: LibraryItem) => boolean;
  pin: (pin: string, note: string) => boolean;
  rating: (item: LibraryItem) => Rating | undefined;
  reading: Reading;
}

/** A hobby servo, as a plain test rather than a type guard. */
const isServo = (item: LibraryItem): boolean => servoGuard(item);
const voltageOf = (item: LibraryItem, test: (rating: Rating) => boolean): Rating | undefined => item.ratings.find(rating => rating.quantity === 'voltageV' && test(rating));
const called = (pattern: RegExp) => (rating: Rating) => pattern.test(rating.label);
const category = (...found: Category[]) => (item: LibraryItem) => found.includes(item.category);
const labelled = (...names: string[]) => (pin: string) => names.includes(pin);
const noted = (pattern: RegExp) => (_: string, note: string) => pattern.test(note);

const VOLTAGE_RULES: VoltageRule[] = [
  { what: 'supply', applies: item => isServo(item), pin: labelled('V+'), rating: item => voltageOf(item, called(/^(supply|operating) voltage$/i)), reading: 'range' },
  { what: 'bus supply', applies: item => item.category === 'motor' && !isServo(item), pin: labelled('V+'), rating: item => voltageOf(item, called(/\(bus\) voltage$/i)), reading: 'range' },
  { what: 'input', applies: category('converter'), pin: labelled('VIN'), rating: item => voltageOf(item, called(/^input voltage$/i)), reading: 'range' },
  { what: 'power input', applies: category('controller'), pin: labelled('VIN'), rating: item => voltageOf(item, rating => /limit/i.test(rating.label) && rating.min !== undefined), reading: 'range' },
  { what: 'motor supply', applies: category('driver'), pin: (_, note) => /motor supply/i.test(note), rating: item => voltageOf(item, rating => rating.min !== undefined && /motor supply/i.test(rating.label)), reading: 'range' },
  { what: 'logic supply', applies: category('driver'), pin: (_, note) => /logic supply/i.test(note), rating: item => voltageOf(item, rating => rating.min !== undefined && /logic supply/i.test(rating.label)), reading: 'range' },
  { what: 'coil', applies: category('relay'), pin: labelled('Coil 1'), rating: item => voltageOf(item, called(/^coil voltage$/i)), reading: 'nominal' },
  { what: 'contact', applies: category('relay'), pin: labelled('C', 'NO', 'NC'), rating: item => voltageOf(item, called(/^maximum switching voltage/i)), reading: 'max' },
  { what: 'blade', applies: category('fuse'), pin: labelled('Blade 1', 'Blade 2'), rating: item => voltageOf(item, called(/^rated voltage/i)), reading: 'max' },
];

/** A pin is wanted by a part: all the pins `pins` stand for it, and any one of them is enough. */
interface Requirement { label: string; pins: NetPin[] }

/** The pins a kind of part needs to do its job, by label or by the library's note on the pin. */
type PinTest = (pin: string, note: string) => boolean;
interface RequiredPins {
  applies: (item: LibraryItem) => boolean;
  /** Pins that are each needed, by label. */
  names: string[];
  /** Pins that are each needed, found by what the library says they are. */
  each?: PinTest[];
  /** Kinds of pin of which any one is enough: a part's grounds are one point. */
  oneOf?: { label: string; test: PinTest }[];
}

const GROUND = (pin: string, note: string): boolean => /^(GND(-\d)?|-V)$/.test(pin) || /^ground/i.test(note) || /DC output -V/i.test(note);
const COIL_PINS = noted(/motor coil/i);

const REQUIRED: RequiredPins[] = [
  { applies: item => item.category === 'motor' && !!item.frame, names: ['A+', 'A-', 'B+', 'B-'] },
  { applies: item => isServo(item), names: ['SIGNAL', 'V+'], oneOf: [{ label: 'a ground pin', test: GROUND }] },
  { applies: item => item.category === 'motor' && !item.frame && !isServo(item) && item.ratings.some(rating => /bus\) voltage/i.test(rating.label)), names: ['V+'], oneOf: [{ label: 'a ground pin', test: GROUND }] },
  { applies: item => item.category === 'motor' && item.connectors?.some(connector => connector.pins.includes('M1') && connector.pins.includes('M2')) === true, names: ['M1', 'M2'] },
  { applies: category('supply'), names: ['+V', 'AC/L', 'AC/N'], oneOf: [{ label: 'the -V output', test: (pin, note) => pin === '-V' || /DC output -V/i.test(note) }] },
  { applies: category('converter'), names: ['VIN', 'VOUT'], oneOf: [{ label: 'a ground pin', test: GROUND }] },
  { applies: category('controller'), names: [], oneOf: [{ label: 'a ground pin', test: GROUND }] },
  { applies: category('driver'), names: ['STEP', 'DIR'], each: [noted(/motor supply/i), noted(/logic supply/i), COIL_PINS], oneOf: [{ label: 'a ground pin', test: GROUND }] },
  { applies: category('relay'), names: ['Coil 1', 'Coil 2', 'C'] },
  { applies: category('estop'), names: ['NC-1', 'NC-2'] },
  { applies: category('fuse'), names: ['Blade 1', 'Blade 2'] },
  { applies: category('limit-switch'), names: ['C'] },
];

/** The pins of a placed part, with the library's note on each. */
interface PlacedPin extends NetPin { note: string }
function pinsOfInstance(assembly: AssemblyDocument, instance: AssemblyInstance): PlacedPin[] {
  return resolvePart(assembly, instance.reference).ports.filter(port => port.kind === 'electrical').flatMap(port => {
    const notes = Array.isArray(port.metadata.pinNotes) ? port.metadata.pinNotes as unknown[] : [];
    return port.pins.map((pin, at): PlacedPin => ({ instanceId: instance.id, portId: port.id, pin, note: typeof notes[at] === 'string' ? notes[at] : '' }));
  });
}

const rangeText = (rating: Rating, units: Units, reading: Reading): string => {
  const text = (value: number) => units.text('voltage', value, { digits: 3 });
  return reading === 'range' && rating.min !== undefined ? `${text(rating.min)} to ${text(rating.limit)}` : reading === 'max' ? `up to ${text(rating.limit)}` : text(rating.limit);
};
const EPSILON = 1e-9;
/** Whether a voltage is inside what a rating allows, and how far outside in the proportion the figures table shows. */
function judgeVoltage(volts: number, rating: Rating, reading: Reading): { inside: boolean; share: number; high: boolean } {
  if (reading === 'nominal') return { inside: Math.abs(volts - rating.limit) <= EPSILON, share: volts > rating.limit ? volts / rating.limit : volts < rating.limit ? rating.limit / volts : 1, high: volts > rating.limit };
  const low = reading === 'range' && rating.min !== undefined ? rating.min : -Infinity;
  const high = volts > rating.limit + EPSILON;
  const inside = volts >= low - EPSILON && !high;
  return { inside, share: high ? volts / rating.limit : volts < low ? low / volts : volts / rating.limit, high };
}

/* ---- The judgement ---- */

export type FindingKind = 'voltage' | 'rail' | 'floating' | 'unwired' | 'unknown' | 'ground';
export interface Finding {
  kind: FindingKind;
  /** `fail` is wrong as wired; `not-checked` cannot be judged yet. */
  state: 'fail' | 'not-checked';
  text: string;
  fix: string;
  /** The components it concerns. */
  instanceIds: string[];
}

export interface PinRulesJudgement {
  /** What the findings say, before the record is taken into account. */
  state: Exclude<CheckState, 'out-of-date'>;
  findings: Finding[];
  /** One row for each pin whose voltage was judged, passing or not. */
  figures: CheckFigure[];
  /** The parts whose pins were asked about. */
  parts: number;
  /** How many pins had a voltage range to sit in, and how many were found inside it. */
  voltagePins: number;
  inside: number;
  /** What the assembly was when this was worked out: nets, pin marks and parts. */
  fingerprint: string;
  working: { source: string; steps: string[] };
}

export const PIN_RULES_SOURCE = 'Published ratings of the parts and the wiring: a rule check, not an electrical simulation';

const named = (names: string[]): string => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The fingerprint of what the rules rest on: the nets, the pins left alone and the parts with their library versions. */
function fingerprintOf(assembly: AssemblyDocument, library: LibraryView): string {
  return JSON.stringify([
    assembly.nets.map(net => [net.id, net.name, net.pins.map(pinKey).sort()]).sort(),
    (assembly.unusedPins ?? []).map(pinKey).sort(),
    assembly.instances.map(instance => { const item = itemFor(resolvePart(assembly, instance.reference), library); return [instance.id, instance.name, item ? `${item.itemId}@${item.version}` : null]; }),
  ]);
}

/** The rules the library has for a placed part. */
const rulesFor = (item: LibraryItem | undefined): { voltage: VoltageRule[]; required: RequiredPins[] } => ({
  voltage: item ? VOLTAGE_RULES.filter(rule => rule.applies(item)) : [],
  required: item ? REQUIRED.filter(rule => rule.applies(item)) : [],
});

export function judgePinRules(assembly: AssemblyDocument, library: LibraryView, units?: Units): PinRulesJudgement | null {
  const text = (value: number) => units ? units.text('voltage', value, { digits: 3 }) : `${value} V`;
  const range = (rating: Rating, reading: Reading) => units ? rangeText(rating, units, reading) : `${rating.min ?? ''} ${rating.limit}`;
  const cite = (id: string) => { const source = library.source(id); return source ? `${source.title} (${source.url}, read ${source.retrievedOn})` : `source ${id}`; };
  const marked = new Set((assembly.unusedPins ?? []).map(pinKey));
  const onNet = (pin: NetPin) => !!netOf(assembly, pin);
  const taken = (pin: NetPin) => onNet(pin) || marked.has(pinKey(pin));

  const findings: Finding[] = [], figures: CheckFigure[] = [], steps: string[] = [];
  const cited = new Set<string>();
  const sources = new Set<string>();
  let parts = 0, voltagePins = 0, inside = 0;
  const groundOf = new Map<string, { name: string; nets: Set<string> }>();

  for (const instance of assembly.instances) {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    const { voltage, required } = rulesFor(item);
    if (!item || (!voltage.length && !required.length)) continue;
    parts += 1;
    const placed = pinsOfInstance(assembly, instance);
    const anyWired = placed.some(pin => taken(pin));

    // Required pins: connected, or left alone with a reason. A part with nothing wired yet has not been started.
    const wanted: Requirement[] = required.flatMap(rule => [
      ...rule.names.flatMap(name => { const found = placed.filter(pin => pin.pin === name); return found.length ? [{ label: name, pins: found }] : []; }),
      ...(rule.each ?? []).flatMap(test => placed.filter(pin => test(pin.pin, pin.note)).map(pin => ({ label: pin.pin, pins: [pin] }))),
      ...(rule.oneOf ?? []).flatMap(one => { const found = placed.filter(pin => one.test(pin.pin, pin.note)); return found.length ? [{ label: one.label, pins: found }] : []; }),
    ]);
    const missing = wanted.filter(entry => !entry.pins.some(taken));
    if (missing.length && !anyWired) {
      findings.push({ kind: 'unwired', state: 'not-checked', instanceIds: [instance.id],
        text: `${instance.name} is not wired to anything yet.`, fix: `Wire ${instance.name} in Wiring, or Wire the arm.` });
    } else if (missing.length) {
      findings.push({ kind: 'floating', state: 'fail', instanceIds: [instance.id],
        text: `${instance.name} has ${missing.length === 1 ? 'a pin it needs' : 'pins it needs'} unconnected: ${named(missing.map(entry => entry.label))}.`,
        fix: `Connect ${missing.length === 1 ? 'it' : 'them'} in Wiring, or say why ${missing.length === 1 ? 'it is' : 'they are'} left alone.` });
    }

    // Ground pins of one part are one point: the nets they sit on are one ground.
    for (const pin of placed.filter(entry => GROUND(entry.pin, entry.note))) {
      const net = netOf(assembly, pin);
      if (!net) continue;
      const mine = groundOf.get(instance.id) ?? { name: instance.name, nets: new Set<string>() };
      mine.nets.add(net.id);
      groundOf.set(instance.id, mine);
    }

    // The voltage of the rail on each pin that has a range.
    for (const rule of voltage) {
      const rating = rule.rating(item);
      for (const pin of placed.filter(entry => rule.pin(entry.pin, entry.note))) {
        const net = netOf(assembly, pin);
        const name = `${instance.name} ${pin.pin}`;
        if (!net) continue;
        if (!rating) {
          findings.push({ kind: 'unknown', state: 'not-checked', instanceIds: [instance.id], text: `The library gives no ${rule.what} voltage for ${item.name}, so ${name} is not judged.`, fix: 'Choose a part the library has a voltage for.' });
          continue;
        }
        voltagePins += 1;
        const found = railSources(assembly, pin, library);
        const rail = (source: RailSource) => `${source.name} ${source.pin}${source.via.length ? `, through ${named(source.via)}` : ''}`;
        if (!found.length) {
          findings.push({ kind: 'unknown', state: 'not-checked', instanceIds: [instance.id],
            text: `${name} is on net \u201c${net.name}\u201d, which meets no supply, converter or controller output the library knows, so its voltage is not known.`,
            fix: 'Wire the net to a supply or converter output, directly or through a fuse, stop or relay.' });
          continue;
        }
        const unknown = found.filter(source => !source.output);
        if (unknown.length) {
          findings.push({ kind: 'unknown', state: 'not-checked', instanceIds: [instance.id],
            text: `The library gives no output voltage for ${named(unknown.map(source => source.name))}, so ${name} is not judged.`, fix: 'Choose a part the library has an output voltage for.' });
          continue;
        }
        const levels = [...new Set(found.map(source => source.output!.limit))];
        if (levels.length > 1) {
          const key = `${net.id}:${levels.sort().join(',')}`;
          if (!sources.has(key)) {
            sources.add(key);
            findings.push({ kind: 'rail', state: 'fail', instanceIds: [instance.id, ...found.map(source => source.instanceId)],
              text: `Net \u201c${net.name}\u201d is fed by outputs at different voltages: ${found.map(source => `${rail(source)} at ${text(source.output!.limit)}`).join(' and ')}. Two supplies cannot hold one rail.`,
              fix: 'Separate the outputs onto their own nets, or remove one of them from this one.' });
          }
          continue;
        }
        const source = found[0]!;
        const level = source.output!.limit;
        const verdict = judgeVoltage(level, rating, rule.reading);
        figures.push({
          name: `${name}`, takes: text(level), limit: range(rating, rule.reading), share: verdict.share,
          note: `${rule.what} pin, net \u201c${net.name}\u201d, fed by ${rail(source)}`,
        });
        if (verdict.inside) inside += 1;
        else findings.push({
          kind: 'voltage', state: 'fail', instanceIds: [instance.id, source.instanceId],
          text: `${item.name} is on a ${text(level)} net: ${name} is on net \u201c${net.name}\u201d, fed by ${rail(source)} at ${text(level)}; it takes ${range(rating, rule.reading)}${verdict.high ? ' (too high: it can damage the part)' : ' (too low: it will not run)'}.`,
          fix: verdict.high
            ? `Feed ${name} from a rail inside ${range(rating, rule.reading)}: a DC-DC converter between this net and the supply, or a lower rail that is already there.`
            : `Feed ${name} from a rail inside ${range(rating, rule.reading)}, or choose a part that takes ${text(level)}.`,
        });
        if (!cited.has(`${item.itemId}:${rating.label}`)) {
          cited.add(`${item.itemId}:${rating.label}`);
          steps.push(`${item.name}, ${rule.what}: ${rating.label}, ${range(rating, rule.reading)}. ${units ? units.prose(rating.basis) : rating.basis} Source: ${cite(rating.sourceId)}.`);
        }
        if (!cited.has(`${source.item.itemId}:${source.output!.label}`)) {
          cited.add(`${source.item.itemId}:${source.output!.label}`);
          steps.push(`${source.name} gives ${text(level)}: ${source.output!.label}. ${units ? units.prose(source.output!.basis) : source.output!.basis} Source: ${cite(source.output!.sourceId)}.`);
        }
      }
    }
  }
  if (!parts) return null;

  // Common ground: the nets that carry a ground pin, joined wherever one part has pins on more than one.
  const parent = new Map<string, string>([...groundOf.values()].flatMap(({ nets }) => [...nets]).map(id => [id, id]));
  const root = (id: string): string => { let at = id; while (parent.get(at) !== at) at = parent.get(at)!; return at; };
  for (const { nets } of groundOf.values()) {
    const [first, ...rest] = [...nets];
    for (const id of rest) parent.set(root(id), root(first!));
  }
  const groups = new Map<string, string[]>();
  for (const [instanceId, { nets }] of groundOf) {
    const key = root([...nets][0]!);
    groups.set(key, [...groups.get(key) ?? [], instanceId]);
  }
  const grounded = groundOf.size;
  if (groups.size > 1) {
    const sides = [...groups.values()].map(ids => named(ids.map(id => groundOf.get(id)!.name)));
    findings.push({
      kind: 'ground', state: 'fail', instanceIds: [...groups.values()].flat(),
      text: `No common ground: ${sides.map((side, at) => `${side} on ${at === 0 ? 'one ground' : 'another'}`).join(', ')}. A signal between them has no return path.`,
      fix: 'Join the grounds with a wire, or put the parts on one ground net, unless one side is meant to be isolated.',
    });
  }

  steps.unshift(
    'Rail voltage: the nets are followed from each pin that has a range, through any fuse, stop or relay contact, to a supply, converter or controller output, and that output\u2019s voltage is read from the library. Nothing drops along the way and nothing is loaded.',
    'Required pins: each part\u2019s own pins that it needs to work (a servo\u2019s signal, supply and ground; a driver\u2019s supply, coils and step and direction; a supply\u2019s outputs and mains). A pin left unconnected on purpose, with a reason, counts as dealt with. A part with nothing wired yet is Not checked, not a mistake.',
    `Common ground: ground pins on one part are one point, so the nets they sit on are one ground. ${grounded ? `${grounded} ${grounded === 1 ? 'part has' : 'parts have'} a ground wired, on ${groups.size} ${groups.size === 1 ? 'ground' : 'grounds'}.` : 'No part has a ground wired yet.'}`,
    'A motor supply pin is also judged with the driver\u2019s current in the driver\u2019s own row.',
    'It reads the library\u2019s published ratings and the wiring only. It does not simulate voltage drop, ripple, load or the order of switching on.',
  );
  // What is wrong with the rails comes first, then the ground, then the pins, then what cannot be judged yet.
  const order: FindingKind[] = ['voltage', 'rail', 'ground', 'floating', 'unknown', 'unwired'];
  findings.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const failed = findings.some(finding => finding.state === 'fail');
  const state = failed ? 'fail' : findings.length ? 'not-checked' : 'pass';
  return {
    state, findings, figures, parts, voltagePins, inside, fingerprint: fingerprintOf(assembly, library),
    working: { source: PIN_RULES_SOURCE, steps },
  };
}
