/* Where a pin's voltage comes from. Follow the nets from a pin, through the parts a rail simply passes
 * (a fuse, an emergency stop's contacts, a relay's contacts), to a library supply, DC-DC converter
 * or controller output, and read that output's voltage from the library. It is a walk through the wiring, not an
 * electrical simulation: nothing drops, nothing is loaded, and a rail that meets no source says so.
 *
 * This is the one rail walk: the driver, pin-rule, power-budget and stop checks all use it. Which pins make a rail and which a rail passes
 * through come from the library's rail table, by pin role (`roles.ts`), not from pin names. */
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { netOf, pinKey } from '../precision/wiring';
import { itemFor, type LibraryView } from './view';
import type { Category, LibraryItem, Rating } from './catalog';
import { GROUND_ROLES, hasRoleKeys, unreadableText, pinRolesOf, pinsWithRole, ratingWithRole, RAIL_PASSES, RAIL_SOURCES, electricalPorts, type PassKind, type RailPass } from './roles';

export interface RailSource {
  instanceId: string;
  name: string;
  item: LibraryItem;
  /** The pin the rail leaves it from. */
  pin: string;
  /** Its output voltage as the library gives it; null where the library gives none. */
  output: Rating | null;
  /** The parts the rail passes on the way, nearest the pin first. */
  via: string[];
}

/** The output voltage a supply, converter or controller board gives: the rating with the `output-voltage` role (a board's is its operating voltage). */
export const outputVoltage = (item: LibraryItem): Rating | null => ratingWithRole(item, 'output-voltage') ?? null;

/** A pin of a library part the rail ends at: something that takes power from it. */
export interface RailLoadPin {
  instance: AssemblyInstance;
  item: LibraryItem;
  pin: NetPin;
  /** The parts the rail passed on the way, nearest the source first. */
  via: string[];
}

/** Everything a walk along a rail meets. */
export interface RailWalk {
  sources: RailSource[];
  loads: RailLoadPin[];
  /** The pins met on placed parts that are not library parts: what they take from the rail is not known. */
  unknown: { instance: AssemblyInstance; pin: NetPin }[];
  /** The nets walked, so what carries the rail's current can be read off them. */
  netIds: string[];
}

/** What a walk is told. */
export interface WalkOptions {
  /** A part the walk does not pass through: a fuse, to see which side of it the supply is on. */
  except?: string;
  /** Passes that are open, which the walk does not cross: a stop that is pressed, a relay whose coil is off. */
  blocked?: (instanceId: string, pass: RailPass) => boolean;
  /** The kinds of pass the walk follows. By default a fuse, a stop's contact and a relay's contacts; add `converter` to follow a converter from its output to its input. */
  follow?: readonly PassKind[];
  /** The categories that end the walk as a source of the rail. By default every category the rail table gives a pin for. */
  sources?: readonly Category[];
  /** The pin role a source is met at, where it is not the one the rail table gives: a supply's return, to see that a coil reaches ground.
   * When it is a ground role, a part's ground pins are one point, so the walk crosses from one to the others. */
  sourceRole?: string;
}

const PASSIVE: readonly PassKind[] = ['fuse', 'stop', 'contact', 'closed-contact'];

/** Follow the nets from `from` through the parts a rail passes, and say what makes the rail and what takes from it. A source's own output pin is never a load. */
export function walkRail(assembly: AssemblyDocument, from: NetPin, library: LibraryView, options: WalkOptions = {}): RailWalk {
  const { except, blocked, follow = PASSIVE, sources: sourceCategories, sourceRole } = options;
  const grounds = sourceRole !== undefined && GROUND_ROLES.includes(sourceRole);
  const seen = new Set<string>();
  const found = new Map<string, RailSource>();
  const loads = new Map<string, RailLoadPin>();
  const unknown = new Map<string, { instance: AssemblyInstance; pin: NetPin }>();
  const netIds = new Set<string>();
  const queue: { pin: NetPin; via: string[] }[] = [{ pin: from, via: [] }];
  while (queue.length) {
    const { pin, via } = queue.shift()!;
    if (seen.has(pinKey(pin))) continue;
    const net = netOf(assembly, pin);
    if (net) netIds.add(net.id);
    for (const other of net ? net.pins : [pin]) {
      seen.add(pinKey(other));
      const instance = assembly.instances.find(entry => entry.id === other.instanceId);
      const item = instance && itemFor(resolvePart(assembly, instance.reference), library);
      if (!instance || instance.id === except) continue;
      if (!item) {
        if (pinKey(other) !== pinKey(from)) unknown.set(pinKey(other), { instance, pin: other });
        continue;
      }
      const role = pinRolesOf(electricalPorts(assembly, instance).find(port => port.id === other.portId) ?? { metadata: {} })[other.pin];
      if (role !== undefined && role === (sourceRole ?? RAIL_SOURCES[item.category]) && (!sourceCategories || sourceCategories.includes(item.category))) {
        const key = `${instance.id}:${other.pin}`;
        if (!found.has(key)) found.set(key, { instanceId: instance.id, name: instance.name, item, pin: other.pin, output: outputVoltage(item), via });
        continue;
      }
      if (grounds && role !== undefined && GROUND_ROLES.includes(role)) {
        for (const next of pinsWithRole(assembly, instance, GROUND_ROLES)) queue.push({ pin: next, via });
        continue;
      }
      let passes = false;
      for (const pass of RAIL_PASSES[item.category] ?? []) {
        if (!follow.includes(pass.kind)) continue;
        const across = role === pass.from ? pass.to : !pass.oneWay && role === pass.to ? pass.from : undefined;
        if (across === undefined) continue;
        passes = true;
        if (blocked?.(instance.id, pass)) continue;
        for (const next of pinsWithRole(assembly, instance, across)) queue.push({ pin: next, via: [...via, instance.name] });
      }
      if (!passes && pinKey(other) !== pinKey(from)) loads.set(pinKey(other), { instance, item, pin: other, via });
    }
  }
  return { sources: [...found.values()], loads: [...loads.values()], unknown: [...unknown.values()], netIds: [...netIds] };
}

/** What the rail at `from` is made by: every library supply or converter its nets reach, each once. */
export const railSources = (assembly: AssemblyDocument, from: NetPin, library: LibraryView): RailSource[] => walkRail(assembly, from, library).sources;

/** Why the checks cannot read the wiring of the placed library parts that have pins none of which has a role, even from the library's current
 * entry of the part, one sentence each. A check that reads pins by role is Not checked while there is one, rather than judging a wiring it cannot follow. */
export function unreadableParts(assembly: AssemblyDocument, library: LibraryView): string[] {
  return assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    const ports = item ? electricalPorts(assembly, instance) : [];
    return item && ports.length && !hasRoleKeys(ports)
      ? [`${unreadableText(instance.name, item)}, so its wiring is not read`] : [];
  });
}
