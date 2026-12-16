/* What a shop's recorded rates come to, and how old they are. Always an estimate from
 * figures the user holds, with their date: never a quote, and never zero for unknown. */

import type { Range, Shop, ShopMachine } from './schema';

export interface Coordinate { latitudeDeg: number; longitudeDeg: number }
const EARTH_KM = 6371.0088;

/** Great-circle distance. Roads are longer. */
export function distanceKm(from: Coordinate, to: Coordinate): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitude = radians(to.latitudeDeg - from.latitudeDeg), longitude = radians(to.longitudeDeg - from.longitudeDeg);
  const half = Math.sin(latitude / 2) ** 2 + Math.cos(radians(from.latitudeDeg)) * Math.cos(radians(to.latitudeDeg)) * Math.sin(longitude / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(half)));
}
export const kmText = (km: number): string => `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString('en-US')} km`;

/** Facts with no end date are called old after this long. */
export const STALE_AFTER_DAYS = 90;
export type FreshnessState = 'current' | 'old' | 'expired';
export interface Freshness { state: FreshnessState; label: string }

export function freshness({ asOf, validUntil }: Pick<Shop, 'asOf' | 'validUntil'>, today: string): Freshness {
  if (validUntil && today > validUntil) return { state: 'expired', label: `Dated ${asOf}, expired after ${validUntil}` };
  if (validUntil) return { state: 'current', label: `Dated ${asOf}, valid to ${validUntil}` };
  const days = (Date.parse(today) - Date.parse(asOf)) / 86_400_000;
  return days > STALE_AFTER_DAYS
    ? { state: 'old', label: `Dated ${asOf}, over ${STALE_AFTER_DAYS} days old` }
    : { state: 'current', label: `Dated ${asOf}` };
}

/** Delivery is kept apart because one order pays it once, however many parts it holds. */
export interface EstimateLine { kind: 'work' | 'setup' | 'delivery'; label: string; usd: Range }
export interface Estimate {
  lines: EstimateLine[];
  /** The sum of the lines, or null when the work itself cannot be priced. */
  totalUsd: Range | null;
  /** What is left out, or why there is no figure. */
  notes: string[];
  freshness: Freshness;
}

/** The calendar day where the user is, which is what a dated figure is compared with. */
export function localDay(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const times = ([low, high]: Range, [least, most]: Range): Range => [low * least, high * most];
export const sum = (ranges: Range[]): Range => ranges.reduce<Range>(([low, high], [a, b]) => [low + a, high + b], [0, 0]);

/** `hours` is machine time for one piece, or null when it is not known. */
export function estimateShop(shop: Shop, machine: ShopMachine, requirement: { quantity: number },
  hours: Range | null, km: number | null, today: string): Estimate {
  const age = freshness(shop, today), none = (note: string): Estimate => ({ lines: [], totalUsd: null, notes: [note], freshness: age });
  if (age.state === 'expired') return none(`These rates expired after ${shop.validUntil}.`);
  const { rate } = machine, count: Range = [requirement.quantity, requirement.quantity];
  const lines: EstimateLine[] = [], notes: string[] = [];
  const pieces = `${requirement.quantity} ${requirement.quantity === 1 ? 'piece' : 'pieces'}`;
  if (rate.hourUsd && hours) lines.push({ kind: 'work', label: `Machine time, ${pieces}`, usd: times(rate.hourUsd, times(hours, count)) });
  else if (rate.pieceUsd) lines.push({ kind: 'work', label: `${pieces} at the price per piece`, usd: times(rate.pieceUsd, count) });
  else return none(rate.hourUsd ? 'Needs the machine time for one piece.' : 'No rate is recorded for this machine.');
  if (rate.setupUsd) lines.push({ kind: 'setup', label: 'Setup, once', usd: rate.setupUsd });
  else notes.push('No setup charge is recorded.');

  const { flatUsd = null, perKmUsd = null } = shop.delivery ?? {};
  if (perKmUsd && km === null) notes.push('Delivery is left out: it is priced by distance, which is unknown.');
  else if (flatUsd || perKmUsd) {
    lines.push({
      kind: 'delivery',
      label: perKmUsd ? `Delivery over ${kmText(km!)} in a straight line` : 'Delivery',
      usd: sum([flatUsd ?? [0, 0], perKmUsd ? times(perKmUsd, [km!, km!]) : [0, 0]]),
    });
  } else notes.push('Delivery is not included.');
  notes.push('Leaves out tax, finishing and anything the shop adds. Ask the shop what a figure covers, material included.');
  return { lines, totalUsd: sum(lines.map(line => line.usd)), notes, freshness: age };
}
