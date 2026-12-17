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

export interface Placed {
  pin: Pin;
  /** Where its badge is drawn, from the centre, in the picture's units: east right, north up. */
  x: number;
  y: number;
  /** Where the shop truly is on the same scale. The badge sits on it unless a crowd or the user's own spot is in the way. */
  atX: number;
  atY: number;
}

/** Badges for the pins at `scale` picture units a kilometre. A badge is moved only as far as it takes to keep it off the user's marker and off its neighbours, so no two overlap and the true spot is always kept for a leader line. */
export function placePins(pins: readonly Pin[], scale: number, { gap = 26, clear = 22 } = {}): Placed[] {
  const placed = pins.map((pin, index): Placed => {
    const atX = pin.eastKm * scale, atY = pin.northKm * scale;
    // A shop at the user's own spot has no direction; spread such shops around instead.
    const angle = pin.km === 0 ? index * 2.4 : Math.atan2(atX, atY);
    const reach = Math.hypot(atX, atY), out = Math.max(reach, clear);
    return { pin, atX, atY, x: Math.sin(angle) * out, y: Math.cos(angle) * out };
  });
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let a = 0; a < placed.length; a++) for (let b = a + 1; b < placed.length; b++) {
      const dx = placed[b]!.x - placed[a]!.x, dy = placed[b]!.y - placed[a]!.y, apart = Math.hypot(dx, dy);
      if (apart >= gap) continue;
      const push = (gap - apart) / 2 + 0.01, along = apart === 0 ? [Math.cos(a + b), Math.sin(a + b)] : [dx / apart, dy / apart];
      placed[a]!.x -= along[0]! * push; placed[a]!.y -= along[1]! * push;
      placed[b]!.x += along[0]! * push; placed[b]!.y += along[1]! * push;
      moved = true;
    }
    // Pushing must not drive a badge back onto the user's marker.
    for (const item of placed) {
      const reach = Math.hypot(item.x, item.y);
      if (reach < clear) {
        const angle = reach === 0 ? 0 : Math.atan2(item.x, item.y);
        item.x = Math.sin(angle) * clear; item.y = Math.cos(angle) * clear;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return placed;
}
