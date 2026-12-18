/* Roles: the stable machine keys the library gives its ratings and pins, and the rail table that goes with them.
 *
 * A check that needs "the motor supply range of this driver" or "the relay's normally open contact" asks for it by role, not by the words of
 * a label or the maker's note on a pin, so rewording either cannot change a check. A rating carries `role`; a connector's `pinRoles` maps
 * pin names to roles and is copied onto the placed port's metadata, as `pinNotes` is. The keys are in data/standard-parts.seed.json and
 * `scripts/validate_catalog.py` checks their form; `roles.test.ts` runs every rule against every shipped part. See docs/standard-parts.md. */
import data from '../../data/standard-parts.seed.json';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin, type Port } from '../precision/documents';
import { itemById, LIBRARY_ID, type Category, type LibraryConnector, type LibraryItem, type Rating } from './catalog';

/** The rating of an item that has this role, or undefined: a part of a version that carries none, or one the library gives no such figure. */
export const ratingWithRole = (item: LibraryItem, role: string): Rating | undefined => item.ratings.find(rating => rating.role === role);

/** What a port says each of its pins is for, by pin name. A port with no roles (a part of a version that predates them) says nothing. */
export function pinRolesOf(port: Pick<Port, 'metadata'>): Record<string, string> {
  const roles = port.metadata.pinRoles;
  return roles && typeof roles === 'object' && !Array.isArray(roles)
    ? Object.fromEntries(Object.entries(roles).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {};
}

/** Whether any pin of a port carries a role. */
export const hasRoleKeys = (ports: readonly Pick<Port, 'metadata'>[]): boolean => ports.some(port => Object.keys(pinRolesOf(port)).length > 0);

/* A part of a version from before the role keys has the pins and ratings of the library's current entry of the same part, without their keys.
 * They are read from that entry: a pin's role by its connector and pin name, a rating's by its quantity and label, and a motor's kind. What
 * the current entry does not match stays without one, and `unreadableParts` names a part left with no pin roles at all. */
const currentPinRoles = (connector: LibraryConnector | undefined, pins: readonly string[]): Record<string, string> | undefined => {
  const roles = Object.entries(connector?.pinRoles ?? {}).filter(([pin]) => pins.includes(pin));
  return roles.length ? Object.fromEntries(roles) : undefined;
};
const filled = new WeakMap<LibraryItem, LibraryItem>();
/** A library item with the role keys of the current entry of the same part where its own version carries none. */
export function withRoleKeys(item: LibraryItem): LibraryItem {
  const current = itemById(item.itemId);
  if (!current || current === item) return item;
  const known = filled.get(item);
  if (known) return known;
  const found: LibraryItem = {
    ...item,
    ...!item.kind && current.kind ? { kind: current.kind } : {},
    ratings: item.ratings.map(rating => {
      const role = rating.role ?? current.ratings.find(entry => entry.quantity === rating.quantity && entry.label === rating.label)?.role;
      return role && !rating.role ? { ...rating, role } : rating;
    }),
    ...item.connectors ? {
      connectors: item.connectors.map(connector => {
        const pinRoles = connector.pinRoles ?? currentPinRoles(current.connectors?.find(entry => entry.id === connector.id), connector.pins);
        return pinRoles && !connector.pinRoles ? { ...connector, pinRoles } : connector;
      }),
    } : {},
  };
  filled.set(item, found);
  return found;
}

/** The electrical ports of a placed part. A standard part of a version from before the role keys takes its pins' roles from the library's current entry. */
export function electricalPorts(assembly: AssemblyDocument, instance: AssemblyInstance): Port[] {
  const part = resolvePart(assembly, instance.reference);
  const current = part.source.kind === 'library' && part.source.libraryId === LIBRARY_ID ? itemById(part.source.itemId) : undefined;
  return part.ports.filter(port => port.kind === 'electrical').map(port => {
    const pinRoles = current && port.metadata.pinRoles === undefined
      ? currentPinRoles(current.connectors?.find(entry => port.id.endsWith(`:${entry.id}`)), port.pins) : undefined;
    return pinRoles ? { ...port, metadata: { ...port.metadata, pinRoles } } : port;
  });
}

/** What is said of a library part whose pins have no role, even from the library's current entry of it: the checks cannot read its wiring. */
export const unreadableText = (name: string, item: Pick<LibraryItem, 'version' | 'name'>): string =>
  `${name} is version ${item.version} of ${item.name}, and the library does not say what its pins are for`;
/** What to do about a part `unreadableParts` names. */
export const UNREADABLE_FIX = 'Update it to the library\u2019s newer version, or choose another part from Standard parts, then check again.';

/** The pins of a placed part that have one of these roles, in the order its connectors list them. `connector` limits it to one connector (the end of its port id). */
export function pinsWithRole(assembly: AssemblyDocument, instance: AssemblyInstance, roles: string | readonly string[], connector?: string): NetPin[] {
  const wanted = typeof roles === 'string' ? [roles] : roles;
  return electricalPorts(assembly, instance).filter(port => !connector || port.id.endsWith(`:${connector}`)).flatMap(port => {
    const mine = pinRolesOf(port);
    return port.pins.filter(pin => mine[pin] !== undefined && wanted.includes(mine[pin]!)).map((pin): NetPin => ({ instanceId: instance.id, portId: port.id, pin }));
  });
}

/** The role of one placed pin, or undefined. */
export function roleOfPin(assembly: AssemblyDocument, instance: AssemblyInstance, pin: NetPin): string | undefined {
  const port = electricalPorts(assembly, instance).find(entry => entry.id === pin.portId);
  return port ? pinRolesOf(port)[pin.pin] : undefined;
}

/** The roles of a library item's connectors, by pin name, whichever connector. */
export const itemPinRoles = (item: LibraryItem): string[] => (item.connectors ?? []).flatMap(connector => Object.values(connector.pinRoles ?? {}));

/** A driver's four coil pins, in the order a stepper's phases A+, A-, B+, B- run: one coil's two ends, then the other's. */
export const COIL_ROLES: readonly string[] = ['motor-coil-1', 'motor-coil-2', 'motor-coil-3', 'motor-coil-4'];

/** The pin roles that are a ground: a part's grounds are one point, and so is the return of a supply. */
export const GROUND_ROLES: readonly string[] = ['ground', 'rail-return'];

/* ---- The rail table: how a rail goes through the library's parts ---- */

/** What a pass is: a fuse, a stop's contact, a relay's normally open or closed contact, or a converter followed from its output to its input. */
export type PassKind = 'fuse' | 'stop' | 'contact' | 'closed-contact' | 'converter';
/** A pair of pin roles of one part that a rail goes straight through. `oneWay`: only from `from` to `to`. */
export interface RailPass { kind: PassKind; from: string; to: string; oneWay: boolean }

interface RailsData { sources: Record<string, string>; passes: Record<string, { kind: string; from: string; to: string; oneWay?: boolean }[]> }
const rails = data.rails as RailsData;

/** The pin role a part of each category makes a rail at: a supply's +V, a converter's output, a controller's 5 V. */
export const RAIL_SOURCES: Readonly<Partial<Record<Category, string>>> = rails.sources;
/** The pairs of pin roles a rail passes straight through, by category. */
export const RAIL_PASSES: Readonly<Partial<Record<Category, readonly RailPass[]>>> = Object.fromEntries(
  Object.entries(rails.passes).map(([category, passes]) => [category, passes.map((pass): RailPass => ({ ...pass, kind: pass.kind as PassKind, oneWay: pass.oneWay === true }))]));
