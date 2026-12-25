// Finding a standard part without knowing its name, and drawing it from its own geometry.
import { describe, expect, it } from 'vitest';
import { items, itemById, type Category } from './catalog';
import { aliasesOf, searchItems } from './find';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { fitsFilter, lengthFromInput, lengthNumber, measurementsOf, needFromInput } from './measure';
import { describeOutline, outlineOf } from './outline';
import { lengthText } from './measure';

const ids = (query: string, category: Category | 'all' = 'all') => searchItems(query, category).map(entry => entry.itemId);
const categories = (query: string) => new Set(searchItems(query).map(entry => entry.category));
const item = (id: string) => itemById(id)!;
/** The joint modules, each rated well above any motor the library listed before them. */
const ACTUATORS = ['motor-cubemars-ak80-64', 'motor-cubemars-ak60-39', 'motor-cubemars-ak45-36', 'motor-damiao-dm-j4340', 'motor-robstride-rs03'];

describe('everyday words', () => {
  it('finds the parts the captain could not find before', () => {
    // These four returned nothing when the search read only names, designations and threads.
    expect(categories('bolt')).toEqual(new Set(['screw']));
    expect(categories('allen screw')).toEqual(new Set(['screw']));
    expect(categories('wheel bearing')).toEqual(new Set(['bearing']));
    expect(categories('shaft')).toEqual(new Set(['bearing', 'motor', 'coupling']));
    expect(ids('bolt')).toHaveLength(items.filter(entry => entry.category === 'screw').length);
    expect(ids('wheel bearing')).toHaveLength(items.filter(entry => entry.category === 'bearing').length);
  });

  it('keeps finding what already worked', () => {
    // Eight small motors and servos, and the five joint modules.
    expect(ids('motor')).toHaveLength(8 + ACTUATORS.length);
    expect(ids('M5 socket head').every(id => id.startsWith('iso4762-m5x'))).toBe(true);
    expect(ids('m5x16')).toEqual(['iso4762-m5x16-8.8']);
    expect(ids('nema 17')).toEqual(['motor-nema17-17hs19-2004s1']);
    expect(ids('608', 'screw')).toEqual([]);
    expect(ids('sprocket')).toEqual([]);
  });

  it('reads plurals, sizes with a unit and a bolt that is not a nut', () => {
    expect(ids('bolts')).toEqual(ids('bolt'));
    expect(ids('allen bolts m6 40')).toEqual(['iso4762-m6x40-8.8']);
    expect(categories('hex nut')).toEqual(new Set(['nut']));
    expect(ids('bolt').some(id => id.startsWith('iso4032'))).toBe(false);
    // "5 mm" and "5mm" are one size: a thread, a bore or a shaft of 5.
    expect(ids('5 mm')).toEqual(ids('5mm'));
    expect(ids('5mm')).toEqual(expect.arrayContaining(['iso4762-m5x16-8.8', 'iso4032-m5-8', 'bearing-625zz', 'motor-nema17-17hs19-2004s1']));
    expect(ids('5mm')).not.toContain('iso4762-m6x16-8.8');
  });

  it('names kinds of motor the way people do', () => {
    // A stepper driver is also something a person looking for steppers may want, and comes after the motors.
    expect(ids('stepper')).toEqual(['motor-nema17-17hs19-2004s1', 'motor-nema23-23hs22-2804s', 'driver-pololu-a4988', 'driver-pololu-drv8825']);
    expect(ids('stepper', 'motor')).toEqual(['motor-nema17-17hs19-2004s1', 'motor-nema23-23hs22-2804s']);
    expect(ids('hobby servo')).toEqual(['servo-sg92r', 'servo-sg5010', 'servo-mg996r']);
    expect(ids('gear motor')).toEqual(expect.arrayContaining(['motor-pololu-37d-30-1', 'motor-pololu-micro-75-1']));
    expect(ids('gear motor')).not.toContain('motor-nema17-17hs19-2004s1');
    expect(ids('skateboard')).toEqual(['bearing-608zz']);
  });

  it('tells a clevis pin from a dowel pin', () => {
    // ISO 2341 is the clevis pin standard; ISO 2338 and ISO 8734 are the dowel (parallel) pin ones.
    const standards = (query: string) => new Set(searchItems(query).map(entry => entry.designation.split(' - ')[0]));
    for (const query of ['clevis', 'clevis pins', 'hinge pin', 'pivot pin']) expect(standards(query), query).toEqual(new Set(['ISO 2341']));
    for (const query of ['dowel', 'dowel pins', 'locating pin', 'alignment pin', 'parallel pin']) expect(standards(query), query).toEqual(new Set(['ISO 2338', 'ISO 8734']));
    expect(ids('fastener', 'pin')).toEqual(items.filter(entry => entry.category === 'pin').map(entry => entry.itemId));
  });

  it('lists the words that find an item, so a person learns them', () => {
    expect(aliasesOf(item('iso4762-m5x16-8.8'))).toEqual(expect.arrayContaining(['bolt', 'allen screw']));
    expect(aliasesOf(item('bearing-608zz'))).toEqual(expect.arrayContaining(['wheel bearing', 'skateboard']));
    for (const entry of items) expect(aliasesOf(entry).length, entry.itemId).toBeGreaterThan(0);
  });
});

describe('filtering by measurement and need', () => {
  const found = (filter: Parameters<typeof fitsFilter>[1]) => items.filter(entry => fitsFilter(entry, filter)).map(entry => entry.itemId);

  it('measures the hole, the shaft and the length of every kind of part', () => {
    expect(measurementsOf(item('bearing-608zz'))).toMatchObject({ holeMm: 8, outsideMm: 22, lengthMm: 7 });
    expect(measurementsOf(item('iso4762-m5x16-8.8'))).toMatchObject({ shaftMm: 5, lengthMm: 16 });
    expect(measurementsOf(item('iso4032-m5-8'))).toMatchObject({ holeMm: 5 });
    expect(measurementsOf(item('iso7089-m6'))).toMatchObject({ holeMm: 6.4, lengthMm: 1.6 });
    expect(measurementsOf(item('motor-nema17-17hs19-2004s1'))).toMatchObject({ shaftMm: 5, lengthMm: 48 });
    // A box in the library has a shaft its geometry leaves out; the data still knows it.
    expect(measurementsOf(item('motor-pololu-micro-75-1')).shaftMm).toBe(3);
  });

  it('filters by hole, shaft and length', () => {
    // A die spring's hole is the rod that guides it, an insert's its thread, a coupling's either bore.
    expect(found({ holeMm: 8 })).toEqual([
      'iso4032-m8-8', 'iso7089-m8', 'insert~M8x1.25~12.7', 'spring~light~16~38', 'spring~medium~16~38', 'spring~heavy~16~38',
      'coupling~19.1~8~8~92Y', 'coupling~25.4~8~10~92Y', 'bearing-608zz',
    ]);
    expect(found({ shaftMm: 5 }).filter(id => id.startsWith('iso4762')).every(id => id.startsWith('iso4762-m5x'))).toBe(true);
    expect(found({ shaftMm: 5 })).toContain('motor-nema17-17hs19-2004s1');
    expect(found({ lengthMm: 16 }).filter(id => id.startsWith('iso4762'))).toHaveLength(5);
    expect(found({ shaftMm: 5, lengthMm: 16 })).toEqual(['iso4762-m5x16-8.8']);
    expect(found({ holeMm: 8, shaftMm: 5 })).toEqual([]);
  });

  it('filters by a need: rated torque for motors, a load for bolts and bearings', () => {
    // Couplings are rated for the torque they carry, so they are listed with the motors that give it.
    const motors = (atLeast: number) => found({ need: { quantity: 'torqueNm', atLeast } }).filter(id => !id.startsWith('coupling~'));
    expect(motors(1)).toEqual(['motor-nema23-23hs22-2804s', ...ACTUATORS]);
    expect(motors(0.9)).toEqual(['motor-nema23-23hs22-2804s', 'motor-pololu-37d-30-1', 'servo-mg996r', ...ACTUATORS]);
    expect(found({ need: { quantity: 'torqueNm', atLeast: 1 } }).filter(id => id.startsWith('coupling~'))).toHaveLength(4);
    // Only the joint modules are rated for 5 N·m (couplings aside), and only the AK80-64 for 25.
    expect(motors(5)).toEqual(ACTUATORS);
    expect(motors(25)).toEqual(['motor-cubemars-ak80-64']);
    expect(found({ need: { quantity: 'radialN', atLeast: 1300 } })).toContain('bearing-608zz');
    const strong = found({ need: { quantity: 'axialN', atLeast: 10000 } });
    expect(strong).toContain('iso4762-m8x16-8.8');
    expect(strong).not.toContain('iso4762-m3x6-8.8');
  });

  it('narrows what the words found, and says nothing when nothing fits', () => {
    expect(searchItems('motor', 'all', { need: { quantity: 'torqueNm', atLeast: 0.5 } }).map(entry => entry.itemId))
      .toEqual(['motor-nema17-17hs19-2004s1', 'motor-nema23-23hs22-2804s', 'motor-pololu-37d-30-1', 'servo-sg5010', 'servo-mg996r', 'motor-teknic-cpm-sdsk-2321s', ...ACTUATORS]);
    expect(searchItems('bearing', 'all', { holeMm: 8 }).map(entry => entry.itemId)).toEqual(['bearing-608zz']);
    expect(searchItems('bolt', 'all', { holeMm: 8 })).toEqual([]);
  });

  it('reads typed sizes in either unit system, as millimetres', () => {
    expect([lengthFromInput('8', METRIC), lengthFromInput('', METRIC), lengthFromInput('-2', METRIC), lengthFromInput('abc', METRIC)]).toEqual([8, undefined, undefined, undefined]);
    // A bare number is in the system's unit; a typed unit wins in both.
    expect([lengthFromInput('0.25', US_CUSTOMARY), lengthFromInput('0.25 in', METRIC), lengthFromInput('8 mm', US_CUSTOMARY)]).toEqual([6.35, 6.35, 8]);
    expect([needFromInput('torqueNm', '1', METRIC), needFromInput('torqueNm', '10 lbf in', METRIC)]).toEqual([1, expect.closeTo(1.1298, 4)]);
    expect([needFromInput('axialN', '5 lbf', METRIC), needFromInput('speedRpm', '300', US_CUSTOMARY), needFromInput('speedRpm', '', METRIC)]).toEqual([expect.closeTo(22.24, 2), 300, undefined]);
  });

  it('writes lengths in the unit system of the project and never loses a figure to rounding', () => {
    expect([lengthNumber(42.3, METRIC), lengthNumber(8, METRIC), lengthNumber(103.9, METRIC), lengthNumber(0.1 + 0.2, METRIC)]).toEqual(['42.3', '8', '103.9', '0.3']);
    expect([lengthNumber(25.4, US_CUSTOMARY), lengthNumber(8.5, US_CUSTOMARY)]).toEqual(['1', '0.3346']);
  });

  it('finds a part by an inch size as well as a millimetre one', () => {
    expect(ids('0.2in')).toEqual(ids('0.2 in'));
    expect(ids('0.2in')).toEqual(expect.arrayContaining(['iso4762-m5x16-8.8', 'bearing-625zz']));
    expect(ids('0.2in')).not.toContain('iso4762-m6x16-8.8');
  });
});

describe('the outline of every part', () => {
  it('is read from the geometry the workspace inserts, for every item', () => {
    for (const entry of items) {
      const outline = outlineOf(entry);
      expect(outline.slabs.length, entry.itemId).toBeGreaterThan(0);
      for (const slab of outline.slabs) {
        expect(slab.sizeMm > 0 && slab.widthMm >= slab.sizeMm && slab.z1 > slab.z0, entry.itemId).toBe(true);
        if (slab.boreMm !== null) expect(slab.boreMm).toBeLessThan(slab.sizeMm);
      }
    }
  });

  it('stacks a screw under its head and tells a screw from a washer by its view', () => {
    const screw = outlineOf(item('iso4762-m5x16-8.8'));
    expect(screw.slabs.map(slab => [slab.shape, slab.sizeMm, slab.z0, slab.z1])).toEqual([['circle', 5, -16, 0], ['circle', 8.5, 0, 5]]);
    expect(screw).toMatchObject({ socketMm: 4, primary: 'side' });
    expect(outlineOf(item('iso7089-m5')).primary).toBe('end');
    for (const pin of items.filter(entry => entry.category === 'pin')) expect(outlineOf(pin).primary, pin.itemId).toBe('side');
    const nut = outlineOf(item('iso4032-m5-8')).slabs[0];
    expect(nut).toMatchObject({ shape: 'hexagon', sizeMm: 8, boreMm: 5 });
    expect(nut.widthMm).toBeCloseTo(8 * 2 / Math.sqrt(3), 10);
  });

  it('puts the same sizes in words for someone who cannot see the picture', () => {
    expect(describeOutline(item('iso4762-m5x16-8.8'), mm => lengthText(mm, METRIC))).toBe('Simplified outline of M5 × 16 socket head cap screw, class 8.8, from the bottom up: Ø5 mm, 16 mm long; then Ø8.5 mm, 5 mm long.');
    expect(describeOutline(item('bearing-608zz'), mm => lengthText(mm, METRIC))).toContain('Ø22 mm, 7 mm long, with a Ø8 mm hole');
    expect(describeOutline(item('bearing-608zz'), mm => lengthText(mm, US_CUSTOMARY))).toContain('Ø0.8661 in, 0.2756 in long, with a Ø0.315 in hole');
  });
});
