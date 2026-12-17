/* Where a pin's voltage comes from. Follow the nets from a pin, through the parts a rail simply passes
 * (a fuse, an emergency stop's contacts, a relay's contacts), to a library supply, DC-DC converter
 * or controller output, and read that output's voltage from the library. It is a walk through the wiring, not an
 * electrical simulation: nothing drops, nothing is loaded, and a rail that meets no source says so. */
import { resolvePart, type AssemblyDocument, type NetPin } from '../precision/documents';
import { netOf, pinKey } from '../precision/wiring';
import { itemFor, type LibraryView } from './view';
import type { Category, LibraryItem, Rating } from './catalog';

/** The pin that is the output of a part that makes a rail. A controller board's 5 V pin is one: it is its operating voltage. */
const OUTPUT_PIN: Partial<Record<Category, string>> = { supply: '+V', converter: 'VOUT', controller: '5V' };
/** The pairs of pins a rail passes straight through, by part: a blade to its other blade, a contact to the next. */
const PASSES: Partial<Record<Category, readonly (readonly [string, string])[]>> = {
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

/** What the rail at `from` is made by: every library supply or converter its nets reach, each once. */
export function railSources(assembly: AssemblyDocument, from: NetPin, library: LibraryView): RailSource[] {
  const seen = new Set<string>();
  const found = new Map<string, RailSource>();
  const queue: { pin: NetPin; via: string[] }[] = [{ pin: from, via: [] }];
  while (queue.length) {
    const { pin, via } = queue.shift()!;
    if (seen.has(pinKey(pin))) continue;
    const net = netOf(assembly, pin);
    for (const other of net ? net.pins : [pin]) {
      seen.add(pinKey(other));
      const instance = assembly.instances.find(entry => entry.id === other.instanceId);
      const item = instance && itemFor(resolvePart(assembly, instance.reference), library);
      if (!instance || !item) continue;
      if (OUTPUT_PIN[item.category] === other.pin) {
        const key = `${instance.id}:${other.pin}`;
        if (!found.has(key)) found.set(key, { instanceId: instance.id, name: instance.name, item, pin: other.pin, output: outputVoltage(item), via });
        continue;
      }
      for (const [a, b] of PASSES[item.category] ?? []) {
        const across = other.pin === a ? b : other.pin === b ? a : null;
        if (across) queue.push({ pin: { ...other, pin: across }, via: [...via, instance.name] });
      }
    }
  }
  return [...found.values()];
}
