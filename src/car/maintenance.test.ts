import { describe, expect, it } from 'vitest';
import { mf1 } from './design';
import { dueKm, visitsFrom } from './maintenance';

/* The Service step's maintenance intervals, which the car lab's approved design draws along an odometer a person drags.
 * The figures are the European schedule of the Kia Gamma 1.6 MPI, typed here from its owner's manual as
 * docs/car-figures.md cites it. */

const item = (id: string) => mf1.maintenance.items.find(entry => entry.id === id)!;
const visit = (fromKm: number, count = 1) => visitsFrom(mf1.maintenance, fromKm, count).map(({ km, lines }) => ({
  km, lines: lines.map(line => `${line.action} ${line.item.id}`),
}));

describe('the maintenance schedule', () => {
  it('calls a new car in at 15,000 km to change its oil and filter and inspect what every visit inspects', () => {
    expect(visit(0)).toEqual([{ km: 15_000, lines: ['replace engine-oil', 'inspect air-filter', 'inspect brake-fluid', 'inspect every-visit'] }]);
  });

  it('replaces the air filter at 45,000 km, where it is otherwise inspected, and counts a visit due at the reading itself', () => {
    expect(visit(40_000)).toEqual(visit(45_000));
    expect(visit(40_000)).toEqual([{ km: 45_000, lines: ['replace engine-oil', 'replace air-filter', 'inspect brake-fluid', 'inspect every-visit'] }]);
  });

  it('does the most at 60,000 km: spark plugs, cabin filter and brake fluid replaced, and the cooling system first inspected', () => {
    expect(visit(45_001)).toEqual([{
      km: 60_000,
      lines: ['replace engine-oil', 'inspect air-filter', 'replace brake-fluid', 'replace cabin-filter', 'replace spark-plugs', 'inspect cooling-system',
        'inspect crankcase-hoses', 'inspect drive-shafts', 'inspect parking-brake', 'inspect fuel-lines', 'inspect every-visit'],
    }]);
  });

  it('changes the coolant first at 210,000 km and every 30,000 km after, and inspects the belt from 90,000 km', () => {
    expect(dueKm(item('coolant').tasks[0]!, 300_000)).toEqual([210_000, 240_000, 270_000, 300_000]);
    expect(dueKm(item('drive-belt').tasks[0]!, 180_000)).toEqual([90_000, 120_000, 150_000, 180_000]);
    expect(dueKm(item('spark-plugs').tasks[0]!, 180_000)).toEqual([60_000, 120_000, 180_000]);
  });

  it('gives the gearbox oil and the timing chain no service, as the maker gives none', () => {
    // The oil is changed every 15,000 km, so there is a visit every 15,000 km: sixteen reach 240,000 km.
    const visits = visitsFrom(mf1.maintenance, 0, 16);
    expect(visits.map(entry => entry.km)).toEqual(Array.from({ length: 16 }, (_, index) => (index + 1) * 15_000));
    expect(visits.flatMap(entry => entry.lines.map(line => line.item.id))).not.toEqual(expect.arrayContaining(['gearbox-oil']));
    expect(visits.flatMap(entry => entry.lines.map(line => line.item.id))).not.toEqual(expect.arrayContaining(['timing-chain']));
    expect([item('gearbox-oil').tasks, item('timing-chain').tasks]).toEqual([[], []]);
  });
});
