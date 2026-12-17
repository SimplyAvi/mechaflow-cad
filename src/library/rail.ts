/* Where a pin's voltage comes from. Follow the nets from a pin, through the parts a rail simply passes
 * (a fuse, an emergency stop's contacts, a relay's contacts), to a library supply, DC-DC converter
 * or controller output, and read that output's voltage from the library. It is a walk through the wiring, not an
 * electrical simulation: nothing drops, nothing is loaded, and a rail that meets no source says so. */
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { netOf, pinKey } from '../precision/wiring';
import { itemFor, type LibraryView } from './view';
import type { Category, LibraryItem, Rating } from './catalog';

/** The pin that is the output of a part that makes a rail. A controller board's 5 V pin is one: it is its operating voltage. */
export const OUTPUT_PIN: Partial<Record<Category, string>> = { supply: '+V', converter: 'VOUT', controller: '5V' };
/** The pairs of pins a rail passes straight through, by part: a blade to its other blade, a contact to the next. */
export const PASSES: Partial<Record<Category, readonly (readonly [string, string])[]>> = {
  fuse: [['Blade 1', 'Blade 2']],
  estop: [['NC-1', 'NC-2']],
  relay: [['C', 'NO'], ['C', 'NC']],
};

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

/** The output voltage a supply, converter or controller board gives: the rating with no lower end that says it is the output (a board's is its operating voltage). */
export const outputVoltage = (item: LibraryItem): Rating | null =>
  item.ratings.find(rating => rating.quantity === 'voltageV' && rating.min === undefined && /^(output|operating) voltage$/i.test(rating.label)) ?? null;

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

/** Follow the nets from `from` through the parts a rail passes, and say what makes the rail and what takes from it. `except` is a part the walk
 * does not pass through: a fuse, to see which side of it the supply is on. A source's own output pin is never a load. */
export function walkRail(assembly: AssemblyDocument, from: NetPin, library: LibraryView, except?: string): RailWalk {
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
      if (OUTPUT_PIN[item.category] === other.pin) {
        const key = `${instance.id}:${other.pin}`;
        if (!found.has(key)) found.set(key, { instanceId: instance.id, name: instance.name, item, pin: other.pin, output: outputVoltage(item), via });
        continue;
      }
      const passes = (PASSES[item.category] ?? []).flatMap(([a, b]) => other.pin === a ? [b] : other.pin === b ? [a] : []);
      for (const across of passes) queue.push({ pin: { ...other, pin: across }, via: [...via, instance.name] });
      if (!passes.length && pinKey(other) !== pinKey(from)) loads.set(pinKey(other), { instance, item, pin: other, via });
    }
  }
  return { sources: [...found.values()], loads: [...loads.values()], unknown: [...unknown.values()], netIds: [...netIds] };
}

/** What the rail at `from` is made by: every library supply or converter its nets reach, each once. */
export const railSources = (assembly: AssemblyDocument, from: NetPin, library: LibraryView): RailSource[] => walkRail(assembly, from, library).sources;
