/* The shop form holds text. This turns a record into that text and back, and the record it
 * makes is held to the same rules as a file. */

import type { ProcessId } from '../precision/documents';
import { fail, identityFrom, readShop, type Coordinates, type Range, type Shop, type ShopKind, type ShopMachine, type ShopSource } from './schema';

export type Pair = [string, string];
export interface MachineDraft {
  id: string;
  name: string;
  process: ProcessId;
  materialIds: string[];
  size: [string, string, string];
  minWall: string;
  minHole: string;
  tolerance: string;
  setup: Pair;
  hour: Pair;
  piece: Pair;
}
/** Whether a shop collects orders: the form has a third answer for "not stated". */
export type PickupAnswer = '' | 'yes' | 'no';
export interface ShopDraft {
  id: string;
  name: string;
  kind: ShopKind;
  /** Comma separated, as services are. */
  supplies: string;
  pickup: PickupAnswer;
  pickupHours: string;
  place: string;
  /** "latitude, longitude", as maps copy it. */
  position: string;
  url: string;
  email: string;
  phone: string;
  services: string;
  asOf: string;
  validUntil: string;
  lead: Pair;
  quantity: Pair;
  flat: Pair;
  perKm: Pair;
  transit: Pair;
  notes: string;
  machines: MachineDraft[];
  /** Where a lookup found it, carried through an edit unchanged except for the user's own confirmation. */
  source: ShopSource | null;
}

const text = (value: number | null | undefined) => value === null || value === undefined ? '' : String(value);
const pair = (range: Range | null | undefined): Pair => [text(range?.[0]), text(range?.[1])];
export const positionText = (location: Coordinates | null): string => location ? `${location.latitudeDeg}, ${location.longitudeDeg}` : '';

export function parsePosition(value: string, what: string): Coordinates | null {
  if (!value.trim()) return null;
  const parts = value.split(',').map(item => item.trim());
  const [latitudeDeg, longitudeDeg] = parts.map(Number);
  if (parts.length !== 2 || parts.some(item => !item) || !Number.isFinite(latitudeDeg) || !Number.isFinite(longitudeDeg)) {
    return fail(`${what} must be a latitude and a longitude, such as 40.015, -105.27.`);
  }
  if (Math.abs(latitudeDeg) > 90 || Math.abs(longitudeDeg) > 180) return fail(`${what} is off the map: latitude runs to 90 and longitude to 180.`);
  return { latitudeDeg, longitudeDeg };
}

export const newMachine = (): MachineDraft => ({
  id: `machine-${crypto.randomUUID()}`, name: '', process: 'fdm', materialIds: [], size: ['', '', ''],
  minWall: '', minHole: '', tolerance: '', setup: ['', ''], hour: ['', ''], piece: ['', ''],
});

export const newDraft = (today: string): ShopDraft => ({
  id: `shop-${crypto.randomUUID()}`, name: '', kind: 'fabrication', supplies: '', pickup: '', pickupHours: '', place: '', position: '', url: '', email: '', phone: '', services: '', asOf: today, validUntil: '',
  lead: ['', ''], quantity: ['', ''], flat: ['', ''], perKm: ['', ''], transit: ['', ''], notes: '', machines: [], source: null,
});

const machineDraft = (machine: ShopMachine): MachineDraft => ({
  id: machine.id, name: machine.name, process: machine.process, materialIds: [...machine.materialIds],
  size: [text(machine.sizeMm?.[0]), text(machine.sizeMm?.[1]), text(machine.sizeMm?.[2])],
  minWall: text(machine.minWallMm), minHole: text(machine.minHoleMm), tolerance: text(machine.tolerancePlusMinusMm),
  setup: pair(machine.rate.setupUsd), hour: pair(machine.rate.hourUsd), piece: pair(machine.rate.pieceUsd),
});

export const draftOf = (shop: Shop): ShopDraft => ({
  id: shop.id, name: shop.name, kind: shop.kind, supplies: shop.supplies.join(', '),
  pickup: shop.pickup ? (shop.pickup.offered ? 'yes' : 'no') : '', pickupHours: shop.pickup?.hours ?? '',
  place: shop.place, position: positionText(shop.location), url: shop.url, email: shop.email, phone: shop.phone,
  services: shop.services.join(', '), asOf: shop.asOf, validUntil: shop.validUntil ?? '',
  lead: pair(shop.leadTimeDays), quantity: pair(shop.quantity),
  flat: pair(shop.delivery?.flatUsd), perKm: pair(shop.delivery?.perKmUsd), transit: pair(shop.delivery?.transitDays),
  notes: shop.notes, machines: shop.machines.map(machineDraft), source: shop.source,
});

function number(value: string, what: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fail(`${what} must be a number.`);
}
/** One end alone means a single figure. */
function range([low, high]: Pair, what: string): Range | null {
  const from = number(low, what), to = number(high, what);
  return from === null && to === null ? null : [from ?? to!, to ?? from!];
}

function machineFrom(draft: MachineDraft, shop: string) {
  const name = draft.name.trim() || fail('Every machine needs a name.');
  const what = `${shop}, ${name}:`;
  const size = draft.size.map(value => number(value, `${what} size`));
  if (size.some(value => value !== null) && size.includes(null)) fail(`${what} give all three sizes or none.`);
  return {
    id: draft.id, name, process: draft.process, materialIds: draft.materialIds, sizeMm: size[0] === null ? null : size,
    minWallMm: number(draft.minWall, `${what} minimum wall`), minHoleMm: number(draft.minHole, `${what} smallest hole`),
    tolerancePlusMinusMm: number(draft.tolerance, `${what} tolerance`),
    rate: {
      setupUsd: range(draft.setup, `${what} setup price`), hourUsd: range(draft.hour, `${what} hourly price`),
      pieceUsd: range(draft.piece, `${what} price per piece`),
    },
  };
}

/** The record the form describes, or an error naming what is wrong. */
export function shopFrom(draft: ShopDraft): Shop {
  const name = draft.name.trim() || fail('Give the shop a name.');
  return readShop({
    id: draft.id || identityFrom('shop', name), name, kind: draft.kind, place: draft.place,
    supplies: draft.supplies.split(/[,;]/).map(item => item.trim()).filter(Boolean),
    pickup: draft.pickup ? { offered: draft.pickup === 'yes', hours: draft.pickupHours } : null, location: parsePosition(draft.position, `${name}: location`),
    url: draft.url.trim(), email: draft.email, phone: draft.phone,
    services: draft.services.split(/[,;]/).map(item => item.trim()).filter(Boolean),
    asOf: draft.asOf, validUntil: draft.validUntil || null,
    leadTimeDays: range(draft.lead, `${name}: lead time`), quantity: range(draft.quantity, `${name}: order quantity`),
    delivery: {
      flatUsd: range(draft.flat, `${name}: delivery price`), perKmUsd: range(draft.perKm, `${name}: delivery price per km`),
      transitDays: range(draft.transit, `${name}: transit days`),
    },
    notes: draft.notes, machines: draft.machines.map(machine => machineFrom(machine, name)), provenance: 'user-entered', source: draft.source,
  });
}
