// Where shops sit around the user, from coordinates alone. Every shop is synthetic test data.
import { describe, expect, it } from 'vitest';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { bearingDeg, compassPoint, layoutMap, niceStep, ringsFor } from './mapLayout';
import { readShops } from './schema';

const shops = readShops(pack.shops);
const me = { latitudeDeg: 40.015, longitudeDeg: -105.27 };

describe('direction and distance from the user', () => {
  it('reads the compass the way a map does', () => {
    const here = { latitudeDeg: 40, longitudeDeg: -105 };
    expect(bearingDeg(here, { latitudeDeg: 41, longitudeDeg: -105 })).toBeCloseTo(0, 5);
    expect(bearingDeg(here, { latitudeDeg: 40, longitudeDeg: -104 })).toBeCloseTo(90, 0);
    expect(bearingDeg(here, { latitudeDeg: 39, longitudeDeg: -105 })).toBeCloseTo(180, 5);
    expect(bearingDeg(here, { latitudeDeg: 40, longitudeDeg: -106 })).toBeCloseTo(270, 0);
    expect(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N'].map((_, i) => compassPoint(i * 45))).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N']);
    expect(compassPoint(359)).toBe('N');
  });

  it('places the shops with a place by distance, nearest first, and sets the rest apart', () => {
    const { pins, noPlace } = layoutMap(me, shops);
    expect(pins.map(pin => pin.shop.id)).toEqual(['syn-print', 'syn-mill']);
    expect(noPlace.map(shop => shop.id)).toEqual(['syn-unstated']);
    const [print, mill] = pins;
    // The print bench is a little south and east of the user; the mill is far to the north.
    expect(print.km).toBeGreaterThan(20);
    expect(print.northKm).toBeLessThan(0);
    expect(print.eastKm).toBeGreaterThan(0);
    expect(compassPoint(mill.bearingDeg)).toBe('N');
    expect(Math.hypot(mill.eastKm, mill.northKm)).toBeCloseTo(mill.km, 6);
  });

  it('draws no pin without a location, and still names the shops with no place', () => {
    const { pins, noPlace } = layoutMap(null, shops);
    expect(pins).toEqual([]);
    expect(noPlace.map(shop => shop.id)).toEqual(['syn-unstated']);
  });

  it('puts a shop at the user’s own spot at the centre', () => {
    const [pin] = layoutMap(shops[0].location, [shops[0]]).pins;
    expect(pin).toMatchObject({ km: 0, eastKm: 0, northKm: 0 });
  });
});

describe('the rings', () => {
  it('rounds the ruler to 1, 2 or 5 of a power of ten', () => {
    expect([0.7, 1.2, 3, 4.1, 8, 14, 0].map(niceStep)).toEqual([1, 2, 5, 5, 10, 20, 1]);
  });

  it('runs out to the first ring that holds the farthest shop, in the unit shown', () => {
    expect(ringsFor(95, 'metric').map(ring => ring.label)).toEqual(['50 km', '100 km']);
    const miles = ringsFor(95, 'us');
    expect(miles.map(ring => ring.label)).toEqual(['20 mi', '40 mi', '60 mi']);
    expect(miles[0].km).toBeCloseTo(32.18688, 5);
    expect(ringsFor(0, 'metric').at(-1)!.km).toBeGreaterThanOrEqual(0.1);
  });
});
