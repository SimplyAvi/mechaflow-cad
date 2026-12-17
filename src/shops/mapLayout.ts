/* Where shops sit around the user, for the offline map: how far and in which direction, from
 * the coordinates in the directory. Nothing here reads a network or a map; the picture is the
 * numbers drawn. Distance is the straight line, north is up. */

import { fromStored, toStored, baseUnit, type UnitSystem } from '../units/units';
import { distanceKm } from './estimate';
import type { Coordinates, Shop } from './schema';

const radians = (degrees: number) => degrees * Math.PI / 180;

/** The direction from one place to another, in degrees clockwise from north, 0 up to 360. */
export function bearingDeg(from: Coordinates, to: Coordinates): number {
  const latitude = radians(from.latitudeDeg), target = radians(to.latitudeDeg), longitude = radians(to.longitudeDeg - from.longitudeDeg);
  const east = Math.sin(longitude) * Math.cos(target);
  const north = Math.cos(latitude) * Math.sin(target) - Math.sin(latitude) * Math.cos(target) * Math.cos(longitude);
  return (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export const compassPoint = (bearing: number): string => POINTS[Math.round(bearing / 45) % 8]!;

export interface Pin {
  shop: Shop;
  /** Straight-line distance from the user. */
  km: number;
  bearingDeg: number;
  /** Kilometres east and north of the user. */
  eastKm: number;
  northKm: number;
}

export interface MapLayout {
  /** Nearest first. */
  pins: Pin[];
  /** Shops with no place listed, so no pin whoever the user is. */
  noPlace: Shop[];
}

/** Every shop with a place becomes a pin around `origin`; the rest are set apart. Without an origin there are no pins. */
export function layoutMap(origin: Coordinates | null, shops: readonly Shop[]): MapLayout {
  const pins = origin ? shops.flatMap((shop): Pin[] => {
    if (!shop.location) return [];
    const km = distanceKm(origin, shop.location), bearing = km === 0 ? 0 : bearingDeg(origin, shop.location);
    return [{ shop, km, bearingDeg: bearing, eastKm: km * Math.sin(radians(bearing)), northKm: km * Math.cos(radians(bearing)) }];
  }).sort((a, b) => a.km - b.km || a.shop.name.localeCompare(b.shop.name)) : [];
  return { pins, noPlace: shops.filter(shop => !shop.location) };
}

/** 1, 2 or 5 times a power of ten, at least `value`: the steps of a ruler. */
export function niceStep(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value)), ratio = value / power;
  return (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * power;
}

export interface Ring { km: number; label: string }
/** Rings at round distances of the shown unit, out to the first that holds the farthest pin. */
export function ringsFor(farthestKm: number, system: UnitSystem): Ring[] {
  const unit = baseUnit('distance', system), farthest = Math.max(fromStored('distance', farthestKm, unit), 0.1);
  const step = niceStep(farthest / 3);
  const count = Math.max(1, Math.ceil(farthest / step - 1e-9));
  return Array.from({ length: count }, (_, index) => {
    const value = step * (index + 1);
    return { km: toStored('distance', value, unit), label: `${Number(value.toPrecision(3)).toLocaleString('en-US')} ${unit}` };
  });
}
