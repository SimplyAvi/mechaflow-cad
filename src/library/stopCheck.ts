/* Whether the model has a stop in the path of the motor power: a latching emergency stop whose normally closed
 * contact, pressed, takes the motor supply away from every driver and from the converter that feeds the servo.
 *
 * It is a walk through the wiring, not a judgement of safety. For each motor supply pin it follows the nets,
 * through a fuse, a stop's contact, a relay's contacts and a converter, to a supply. A stop counts when
 * opening it alone leaves no route from that pin to a supply: either its contact is in the route, or it is in
 * series with the coil of a relay whose normally open contact is. A relay's normally closed contact does not
 * count, and a route round the stop defeats it. Whether pressing it brings the machine to rest in time, whether
 * releasing it restarts motion, which stop category the machine needs and whether a contact can break the load
 * are not looked at. The row is advisory and says so; it never says an arm is safe or certified. See docs/checks.md. */
import type { CheckEntry, CheckState } from '../checks/types';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { netOf } from '../precision/wiring';
import type { Category, LibraryItem } from './catalog';
import { unreadableParts, walkRail, type WalkOptions } from './rail';
import { pinsWithRole, UNREADABLE_FIX, type RailPass } from './roles';
import { itemFor, type LibraryView } from './view';

/** What the row rests on, named and not reproduced: the standards the stop function is designed to. */
export const STOP_STANDARDS = [
  { id: 'ISO 13850', title: 'Safety of machinery, Emergency stop function, Principles for design', url: 'https://www.iso.org/standard/59970.html', readOn: '2026-12-17' },
  { id: 'IEC 60204-1', title: 'Safety of machinery, Electrical equipment of machines, General requirements', url: 'https://webstore.iec.ch/en/publication/26037', readOn: '2026-12-17' },
] as const;

/** What the row says first when a stop is present, and the caution its Pass carries: the stop is not a latch the wiring holds off. A stop's
 * contact closes again when it is released, and this check does not look for a reset that must be pressed first. Said before the stop is
 * called present. Where the stop circuit is the one Wire the arm made, it also says that plan has no reset. */
export const RESTART_ON_RELEASE = 'Releasing the stop can bring motor power back on its own: this check does not look for a reset.';
export const RESTART_ON_RELEASE_PLANNED = 'Releasing the stop can bring motor power back on its own: this check does not look for a reset, and the arm\u2019s wiring plan has none (the standards ask that one is needed).';

/** How the walk goes: from a motor supply pin through a fuse, a stop's contact, a relay's contacts and a converter's output and input, to a supply's +V. */
const POWER: Pick<WalkOptions, 'follow' | 'sources'> = { follow: ['fuse', 'stop', 'contact', 'closed-contact', 'converter'], sources: ['supply'] };
const COIL = ['coil-a', 'coil-b'];

interface Seen { instance: AssemblyInstance; item: LibraryItem }
class Wiring {
  private readonly parts = new Map<string, Seen | null>();
  constructor(readonly assembly: AssemblyDocument, readonly library: LibraryView) {}
  part(id: string): Seen | null {
    if (!this.parts.has(id)) {
      const instance = this.assembly.instances.find(entry => entry.id === id);
      const item = instance && itemFor(resolvePart(this.assembly, instance.reference), this.library);
      this.parts.set(id, instance && item ? { instance, item } : null);
    }
    return this.parts.get(id) ?? null;
  }
  /** The parts of a category, in the order they were placed. */
  all(category: Category): Seen[] {
    return this.assembly.instances.flatMap(instance => { const seen = this.part(instance.id); return seen?.item.category === category ? [seen] : []; });
  }
  /** The power supplies a pin reaches, each with the parts passed on the way. `blocked` names passes that are open. The walk is the rail walk (`rail.ts`). */
  reach(from: NetPin, blocked: (instanceId: string, pass: RailPass) => boolean = () => false): { source: Seen; via: string[]; pin: string }[] {
    return walkRail(this.assembly, from, this.library, { ...POWER, blocked }).sources.flatMap(found => {
      const source = this.part(found.instanceId);
      return source ? [{ source, via: found.via, pin: found.pin }] : [];
    });
  }
  /** Whether a pin has a way back to a supply's return (-V), through the parts a rail passes. */
  returns(from: NetPin): boolean {
    return walkRail(this.assembly, from, this.library, { follow: POWER.follow, sources: ['supply'], sourceRole: 'rail-return' }).sources.length > 0;
  }
}

/** One place the motor power comes in: a driver's motor supply, or the input of the converter that feeds a motor. */
export interface PowerEntry { pin: NetPin; instance: AssemblyInstance; item: LibraryItem; what: string }

function powerEntries(wiring: Wiring): PowerEntry[] {
  const { assembly } = wiring;
  const entries: PowerEntry[] = [];
  for (const { instance, item } of wiring.all('driver')) {
    const [pin] = pinsWithRole(assembly, instance, 'motor-supply');
    if (pin) entries.push({ pin, instance, item, what: instance.name });
    else entries.push({ pin: { instanceId: instance.id, portId: '', pin: '' }, instance, item, what: instance.name });
  }
  for (const { instance, item } of wiring.all('converter')) {
    const [input] = pinsWithRole(assembly, instance, 'rail-in');
    const [output] = pinsWithRole(assembly, instance, 'rail-out');
    if (!input || !output) continue;
    // Only a converter that feeds a motor or a servo is motor power.
    const feeds = (netOf(assembly, output)?.pins ?? [])
      .map(pin => wiring.part(pin.instanceId)).filter((seen): seen is Seen => !!seen && seen.item.category === 'motor');
    if (feeds.length) entries.push({ pin: input, instance, item, what: `${instance.name} (it feeds ${[...new Set(feeds.map(seen => seen.instance.name))].join(' and ')})` });
  }
  return entries;
}

/** The stops a single press of which cuts a pin from every supply, and the relays it works through. */
interface Cut { stop: Seen; relays: string[]; direct: boolean }

export interface StopJudgement extends Pick<CheckEntry, 'state' | 'why' | 'working' | 'caution'> {
  fix?: string;
  entries: PowerEntry[];
  /** The stops that cut at least one entry, by name and by component. */
  stops: string[];
  stopIds: string[];
  /** The stops placed in the design. */
  placed: string[];
}

const names = (list: string[]): string => list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

/** Null where the design has no motor power to judge: nothing is asked of it. */
export function judgeStop(assembly: AssemblyDocument, library: LibraryView): StopJudgement | null {
  const wiring = new Wiring(assembly, library);
  const unread = unreadableParts(assembly, library);
  if (unread.length && (wiring.all('driver').length || wiring.all('converter').length)) {
    return {
      state: 'not-checked', why: `${unread.join('. ')}. Advisory: nothing is said about a stop until the wiring of the motor power can be followed.`, fix: UNREADABLE_FIX,
      working: { source: `Advisory: whether a stop is present in the model's wiring. It points to ${STOP_STANDARDS.map(item => item.id).join(' and ')}.`, steps: [] },
      entries: [], stops: [], stopIds: [], placed: wiring.all('estop').map(stop => stop.instance.name),
    };
  }
  const entries = powerEntries(wiring);
  if (!entries.length) return null;
  const stops = wiring.all('estop');
  const relays = wiring.all('relay');

  /** The passes a press of `stop` opens: its own contact, and the normally open contact of each relay whose coil it feeds. */
  const controlled = new Map<string, string[]>();
  /** Relays a stop feeds whose coil has no way back to the supply's return: the coil cannot energise, so they are not counted. */
  const unreturned = new Set<string>();
  for (const stop of stops) {
    const opened = (id: string, pass: RailPass) => id === stop.instance.id && pass.kind === 'stop';
    const found: string[] = [];
    for (const relay of relays) {
      const coils = pinsWithRole(assembly, relay.instance, COIL);
      // A coil is fed through the stop when it reaches a supply and no longer does with the stop's contact open. It also needs its other
      // end to reach the supply's return, or it can never pull in.
      const fed = coils.find(coil => wiring.reach(coil).length > 0 && wiring.reach(coil, opened).length === 0);
      if (!fed) continue;
      if (coils.filter(coil => coil !== fed).some(coil => wiring.returns(coil))) found.push(relay.instance.id);
      else unreturned.add(relay.instance.id);
    }
    controlled.set(stop.instance.id, found);
  }
  const press = (stop: Seen) => (id: string, pass: RailPass) =>
    (id === stop.instance.id && pass.kind === 'stop') || (pass.kind === 'contact' && controlled.get(stop.instance.id)!.includes(id));

  const open: string[] = [], unwired: string[] = [];
  const cuts = new Map<string, Cut[]>();
  const routes: string[] = [];
  for (const entry of entries) {
    const supplies = entry.pin.pin ? wiring.reach(entry.pin) : [];
    if (!supplies.length) { unwired.push(entry.what); continue; }
    routes.push(`${entry.what}: the motor supply is wired${supplies[0]!.via.length ? ` through ${names(supplies[0]!.via)}` : ''} to ${supplies[0]!.source.instance.name} ${supplies[0]!.pin}.`);
    const found: Cut[] = [];
    for (const stop of stops) {
      if (wiring.reach(entry.pin, press(stop)).length) continue;
      const direct = wiring.reach(entry.pin, (id, pass) => id === stop.instance.id && pass.kind === 'stop').length === 0;
      found.push({ stop, relays: direct ? [] : controlled.get(stop.instance.id)!, direct });
    }
    cuts.set(entry.instance.id, found);
    if (!found.length) open.push(entry.what);
  }

  const stopsFound = [...new Set([...cuts.values()].flatMap(list => list.map(cut => cut.stop.instance.name)))];
  const stopIds = [...new Set([...cuts.values()].flatMap(list => list.map(cut => cut.stop.instance.id)))];
  const placed = stops.map(stop => stop.instance.name);
  const how = [...new Set([...cuts.values()].flat().map(cut => cut.direct
    ? `${cut.stop.instance.name} is in series with the motor supply`
    : `${cut.stop.instance.name} is in series with the coil of ${names(cut.relays.map(id => wiring.part(id)!.instance.name))}, whose normally open contact is the motor supply`))];

  const working: NonNullable<CheckEntry['working']> = {
    source: `Advisory: whether a stop is present in the model's wiring. It points to ${STOP_STANDARDS.map(item => `${item.id} (${item.title}, ${item.url}, read ${item.readOn})`).join(' and ')}; they are named here and not reproduced.`,
    steps: [
      ...routes,
      ...unreturned.size ? [`${names([...unreturned].map(id => wiring.part(id)!.instance.name))} ${unreturned.size === 1 ? 'is' : 'are'} fed through a stop but ${unreturned.size === 1 ? 'its' : 'their'} coil has no wire back to the power supply\u2019s return (-V), so ${unreturned.size === 1 ? 'it' : 'they'} can never pull in. ${unreturned.size === 1 ? 'It is' : 'They are'} not counted.`] : [],
      'A stop counts when opening its normally closed contact alone leaves no route from a motor supply pin to a power supply: its contact is in the route, or it is in series with the coil of a relay whose normally open contact is. A relay\u2019s normally closed contact does not count, and a route round the stop defeats it.',
      'What this does not look at: whether the stop is wired to the controller, how fast the arm comes to rest, whether releasing the stop restarts motion on its own (the standards ask that a reset does not), which stop category the machine needs, or whether the contacts can break the load. The stop\u2019s own page in Standard parts lists the ratings of its contacts.',
      'It reads the wiring drawn in the model, not the machine. It does not certify anything: a stop being present is not a judgement of how the arm behaves or that it meets a standard.',
    ],
  };
  const add = 'Add a latching emergency stop with a normally closed contact from Standard parts (type: Emergency stops), then wire it in Wiring: in series with the motor supply, or in series with the coil of the relay whose normally open contact is the motor supply, with the coil\u2019s other end wired back to the supply\u2019s -V.';
  const result = (state: CheckState, why: string, fix?: string, caution?: string): StopJudgement => ({ state, why, ...fix ? { fix } : {}, ...caution ? { caution } : {}, working, entries, stops: stopsFound, stopIds, placed });

  if (open.length) {
    const coils = unreturned.size ? ` ${names([...unreturned].map(id => wiring.part(id)!.instance.name))} ${unreturned.size === 1 ? 'is' : 'are'} fed through a stop, but ${unreturned.size === 1 ? 'its coil has' : 'their coils have'} no wire back to the power supply\u2019s return (-V), so ${unreturned.size === 1 ? 'it' : 'they'} can never pull in and ${unreturned.size === 1 ? 'is' : 'are'} not counted.` : '';
    const loose = placed.length ? ` ${names(placed)} ${placed.length === 1 ? 'is' : 'are'} in the design but not in ${open.length === 1 ? 'that' : 'those'} ${open.length === 1 ? 'path' : 'paths'}.` : '';
    return result('fail', `No stop in the power path: ${names(open)} can be fed from a power supply with nothing a stop would open.${loose}${coils}${unwired.length ? ` ${names(unwired)} ${unwired.length === 1 ? 'is' : 'are'} not wired to a supply, so ${unwired.length === 1 ? 'its' : 'their'} path was not followed.` : ''} This is advisory: it only says whether a stop is in the wiring of the model.`, add);
  }
  if (unwired.length) {
    return result('not-checked', `${names(unwired)} ${unwired.length === 1 ? 'is' : 'are'} not wired to a power supply, directly or through a fuse, stop, relay or converter, so the path of its motor power cannot be followed. Advisory: nothing is said about a stop until it can be.`,
      'Wire the motor supply of each driver, and the converter that feeds the servo, to the power supply in Wiring.');
  }
  // The stop circuit is the plan's when Wire the arm made the net joining a stop that cuts the motor power to the relay coil.
  const planned = assembly.nets.some(net => net.metadata.arm === 'stop-coil' && net.pins.some(pin => stopIds.includes(pin.instanceId)));
  const caution = planned ? RESTART_ON_RELEASE_PLANNED : RESTART_ON_RELEASE;
  return result('pass', `${caution} A stop is present: ${names(stopsFound)} opens the motor power of ${names(entries.map(entry => entry.what))}: ${names(how)}. Advisory: this reports what the wiring of the model contains. It does not certify that the arm stops, or how quickly.`, undefined, caution);
}

/** The text of a judgement, whole, for tests that read what it says. */
export const stopText = (judged: StopJudgement): string => [judged.why, judged.fix ?? '', judged.working?.source ?? '', ...judged.working?.steps ?? []].join('\n');

export function stopEntry(judged: StopJudgement): CheckEntry {
  const { state, why, fix, caution, working } = judged;
  return {
    id: 'stop-present', title: 'Stop in the motor power path (advisory)', state, why, ...fix ? { fix } : {}, ...caution ? { caution } : {}, working,
    needs: [], components: judged.entries.map(entry => entry.instance.id),
    show: judged.stops.length ? { kind: 'component', instanceId: judged.stopIds[0]! } : { kind: 'library', category: 'estop' },
    source: 'Advisory: a stop is present in the wiring of the model; ISO 13850 and IEC 60204-1 are named, not reproduced',
  };
}
