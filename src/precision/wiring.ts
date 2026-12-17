/* Nets and cable runs: what is electrically connected, and which connectors need wire
 * between them. Every edit returns a validated copy of the assembly. Where the wire runs
 * is in `routing.ts`. */
import { editDocument } from './documentFile';
import {
  identity, resolvePart, type AssemblyDocument, type CableRoute, type Net, type NetPin, type PartDocument, type Port,
  type PortEnd, type SignalType,
} from './documents';

export const signalNames: Record<SignalType, string> = { power: 'Power', ground: 'Ground', signal: 'Signal', data: 'Data' };
/** Starting gauges for hobby and small machine wiring. No current has been analyzed. */
export const defaultGauge: Record<SignalType, number> = { power: 20, ground: 20, signal: 24, data: 26 };

/** What a pin label says the pin carries. A guess the user can change. */
export function signalOf(pin: string): SignalType {
  const name = pin.toUpperCase().replace(/[\s_.]/g, '');
  // A supply's own terminals (-V, FG for a frame ground) are named the way its maker names them.
  if (/^(0V|V-|-V|VSS|COM|-|FG)$/.test(name) || /GND|GROUND/.test(name)) return 'ground';
  // Supply rails, a sensor's supply, and the phases of a motor, which carry its current.
  if (/^(\+|\+V|V\+|B\+|VCC|VDD|VIN|VOUT|VRP|VBUS|VBAT|VM|VMOT|PWR|AC\/[LN]|\+?\d+(\.\d+)?V\d*)$/.test(name) || /^(M[12+-]|[AB][+-])$/.test(name) || /^[A-Z]+(VCC|VDD)$/.test(name)) return 'power';
  if (/^(TX|RX|SDA|SCL|CANH|CANL|MOSI|MISO|SCK|D\+|D-|RS485[AB]?)\d*$/.test(name)) return 'data';
  return 'signal';
}

export const endKey = ({ instanceId, portId }: PortEnd): string => JSON.stringify([instanceId, portId]);
export const pinKey = (pin: NetPin): string => JSON.stringify([pin.instanceId, pin.portId, pin.pin]);

/** An electrical port on a component. */
export interface Connector extends PortEnd { instanceName: string; part: PartDocument; port: Port }

export function connectorsOf(assembly: AssemblyDocument): Connector[] {
  return assembly.instances.flatMap(instance => {
    const part = resolvePart(assembly, instance.reference);
    return part.ports.filter(port => port.kind === 'electrical')
      .map(port => ({ instanceId: instance.id, portId: port.id, instanceName: instance.name, part, port }));
  });
}
export function connectorAt(assembly: AssemblyDocument, end: PortEnd): Connector {
  const found = connectorsOf(assembly).find(item => item.instanceId === end.instanceId && item.portId === end.portId);
  if (!found) throw Error('That connector is no longer in the assembly.');
  return found;
}
export const connectorName = (connector: Connector): string => `${connector.instanceName} · ${connector.port.name}`;
export const pinName = (assembly: AssemblyDocument, pin: NetPin): string => `${connectorName(connectorAt(assembly, pin))} ${pin.pin}`;

export const netOf = (assembly: AssemblyDocument, pin: NetPin): Net | undefined =>
  assembly.nets.find(net => net.pins.some(item => pinKey(item) === pinKey(pin)));

/** For each pin of `from`, the pin of `to` it would normally be wired to: the same label,
 * else the only other supply or ground pin. */
export function pairPins(from: Port, to: Port): (string | null)[] {
  const plain = (pin: string) => pin.trim().toUpperCase();
  const taken = new Set<string>();
  const byName = from.pins.map(pin => {
    const match = to.pins.find(other => plain(other) === plain(pin) && !taken.has(other));
    if (match) taken.add(match);
    return match ?? null;
  });
  return byName.map((match, i) => {
    const signal = signalOf(from.pins[i]);
    if (match || (signal !== 'power' && signal !== 'ground')) return match;
    const alike = (pins: string[]) => pins.filter(pin => signalOf(pin) === signal);
    const others = alike(to.pins).filter(pin => !taken.has(pin));
    if (alike(from.pins).length !== 1 || others.length !== 1) return null;
    taken.add(others[0]);
    return others[0];
  });
}

function netName(assembly: AssemblyDocument, label: string): string {
  const used = new Set(assembly.nets.map(net => net.name));
  let name = label;
  for (let n = 2; used.has(name); n++) name = `${label} ${n}`;
  return name;
}

/** Wire each pair of pins. A pin already on a net brings that net to the other pin. */
export function connectPins(assembly: AssemblyDocument, pairs: [NetPin, NetPin][]): AssemblyDocument {
  if (!pairs.length) throw Error('Choose at least one pair of pins to connect.');
  return editDocument(assembly, draft => {
    for (const [from, to] of pairs) {
      if (endKey(from) === endKey(to)) throw Error('Choose two different connectors.');
      const first = netOf(draft, from), second = netOf(draft, to);
      if (first && second) {
        if (first !== second) throw Error(`${pinName(draft, from)} is on net ${first.name} and ${pinName(draft, to)} is on net ${second.name}. Disconnect one first.`);
        continue;
      }
      const net = first ?? second;
      if (net) {
        const added = net === first ? to : from;
        const there = net.pins.find(pin => endKey(pin) === endKey(added));
        if (there) throw Error(`Net ${net.name} already uses ${pinName(draft, there)}. A net takes one pin from each connector.`);
        net.pins.push({ ...added });
        continue;
      }
      const inferred = signalOf(from.pin), signal = inferred === 'signal' ? signalOf(to.pin) : inferred;
      draft.nets.push({ id: identity(), name: netName(draft, from.pin), signal, gaugeAwg: defaultGauge[signal], pins: [{ ...from }, { ...to }], metadata: {} });
    }
    // A pin that now has a wire is not unused any more.
    dropUnused(draft);
  });
}

/** Forget the pins marked unused that are on a net or are gone. */
function dropUnused(draft: AssemblyDocument): void {
  if (!draft.unusedPins) return;
  const wired = new Set(draft.nets.flatMap(net => net.pins.map(pinKey)));
  const connectors = new Map(connectorsOf(draft).map(connector => [endKey(connector), connector.port]));
  const kept = draft.unusedPins.filter(item => !wired.has(pinKey(item)) && Boolean(connectors.get(endKey(item))?.pins.includes(item.pin)));
  if (kept.length) draft.unusedPins = kept; else delete draft.unusedPins;
}

/** Say that a pin is left unconnected on purpose, and why. A pin on a net is not unused: remove its wire first. */
export function markUnused(assembly: AssemblyDocument, pin: NetPin, reason: string): AssemblyDocument {
  const why = reason.trim();
  if (!why) throw Error('Say why the pin is left unconnected.');
  return editDocument(assembly, draft => {
    if (netOf(draft, pin)) throw Error(`${pinName(draft, pin)} is wired to a net. Remove the net first.`);
    connectorAt(draft, pin);
    const others = (draft.unusedPins ?? []).filter(item => pinKey(item) !== pinKey(pin));
    draft.unusedPins = [...others, { instanceId: pin.instanceId, portId: pin.portId, pin: pin.pin, reason: why }];
  });
}

/** Take back the word that a pin is unused, so it is asked about again. */
export function clearUnused(assembly: AssemblyDocument, pin: NetPin): AssemblyDocument {
  return editDocument(assembly, draft => {
    draft.unusedPins = (draft.unusedPins ?? []).filter(item => pinKey(item) !== pinKey(pin));
    if (!draft.unusedPins.length) delete draft.unusedPins;
  });
}

/** What may change about a net. A null current or insulation rating clears it: no current has been entered, and the insulation is the lowest the ampacity table lists. */
export type NetChange = Partial<Pick<Net, 'name' | 'signal' | 'gaugeAwg'>> & { currentA?: number | null; insulationC?: number | null };
export function updateNet(assembly: AssemblyDocument, netId: string, change: NetChange): AssemblyDocument {
  return editDocument(assembly, draft => {
    const net = draft.nets.find(item => item.id === netId);
    if (!net) throw Error('That net is no longer in the assembly.');
    const { currentA, insulationC, ...plain } = change;
    if (currentA !== undefined && currentA !== null && !(Number.isFinite(currentA) && currentA >= 0 && currentA <= 1000)) throw Error('Enter a current from 0 to 1000 amperes, or leave it blank.');
    Object.assign(net, plain);
    // Absent, not null: a net that says nothing about its current is one nobody has entered.
    if (currentA === null) delete net.currentA;
    else if (currentA !== undefined) net.currentA = currentA;
    // What the figure came from is no longer what it is once it is changed.
    if (currentA !== undefined) delete net.metadata.currentBasis;
    if (insulationC === null) delete net.insulationC;
    else if (insulationC !== undefined) net.insulationC = insulationC;
  });
}

export interface Conductor { net: Net; from: NetPin; to: NetPin }
/** The wires between one pair of connectors, which run together. */
export interface CableRun { key: string; ends: [PortEnd, PortEnd]; conductors: Conductor[]; route: CableRoute | null }

const runKey = (a: PortEnd, b: PortEnd): string => [endKey(a), endKey(b)].sort().join();

/** Each net is wired from its first pin to each of the others. */
export function cableRuns(assembly: AssemblyDocument): CableRun[] {
  const runs = new Map<string, CableRun>();
  for (const net of assembly.nets) {
    const [from, ...rest] = net.pins;
    for (const to of rest) {
      const key = runKey(from, to);
      const run = runs.get(key) ?? {
        key, conductors: [],
        ends: [{ instanceId: from.instanceId, portId: from.portId }, { instanceId: to.instanceId, portId: to.portId }],
        route: assembly.routes.find(route => runKey(...route.ends) === key) ?? null,
      };
      // A wire entered the other way round is listed from the same end as its neighbours.
      const forward = endKey(from) === endKey(run.ends[0]);
      run.conductors.push(forward ? { net, from, to } : { net, from: to, to: from });
      runs.set(key, run);
    }
  }
  return [...runs.values()];
}

/** Drop what a removed or replaced component leaves dangling: pins that are gone, nets
 * with nothing left to join and the routes no wire follows. */
export function pruneWiring(draft: AssemblyDocument): void {
  const placed = new Set(draft.instances.map(instance => instance.id));
  const connectors = new Map(connectorsOf(draft).map(connector => [endKey(connector), connector.port]));
  const exists = (pin: NetPin) => Boolean(connectors.get(endKey(pin))?.pins.includes(pin.pin));
  draft.nets = draft.nets.map(net => ({ ...net, pins: net.pins.filter(exists) })).filter(net => net.pins.length > 1);
  dropUnused(draft);
  const wired = new Set(cableRuns(draft).map(run => run.key));
  draft.routes = draft.routes.filter(route => wired.has(runKey(...route.ends)))
    .map(route => ({ ...route, via: route.via?.filter(point => placed.has(point.instanceId)) ?? null }));
}

export function removeNet(assembly: AssemblyDocument, netId: string): AssemblyDocument {
  return editDocument(assembly, draft => {
    draft.nets = draft.nets.filter(net => net.id !== netId);
    pruneWiring(draft);
  });
}

export type RouteChange = Partial<Pick<CableRoute, 'via' | 'lengthMm' | 'minBendRadiusMm'>>;
/** Record a decision about one run. A route with nothing decided is not kept. */
export function setRoute(assembly: AssemblyDocument, ends: [PortEnd, PortEnd], change: RouteChange): AssemblyDocument {
  return editDocument(assembly, draft => {
    const key = runKey(...ends);
    const found = draft.routes.find(route => runKey(...route.ends) === key);
    const route: CableRoute = { ...(found ?? { id: identity(), ends: [{ ...ends[0] }, { ...ends[1] }], via: null, lengthMm: null, minBendRadiusMm: null, metadata: {} }), ...change };
    draft.routes = draft.routes.filter(item => item !== found);
    if (route.via !== null || route.lengthMm !== null || route.minBendRadiusMm !== null) draft.routes.push(route);
  });
}
