import { describe, expect, it } from 'vitest';
import { baseUnit, convert, effectiveLengthUnit, fieldLabel, fieldValue, figure, format, fromStored, parse, readField, text, toStored, localizeText, unitFor, unitsFor as units, type Quantity, type UnitSystem } from './units';

const stored = (quantity: Quantity, input: string, system: UnitSystem = 'metric') => {
  const result = parse(quantity, input, system);
  if (!result.ok) throw Error(result.reason);
  return result.value;
};

describe('showing a stored value', () => {
  it('shows metric as stored, with the unit that fits its size', () => {
    expect(text('length', 5.5, 'metric')).toBe('5.5 mm');
    expect(text('length', 12_000, 'metric')).toBe('12 m');
    expect(text('length', 900, 'metric')).toBe('900 mm');
    expect(text('length', 1720, 'metric')).toBe('1.72 m');
    expect(text('mass', 0.25, 'metric')).toBe('250 g');
    expect(text('mass', 2, 'metric')).toBe('2 kg');
    expect(text('force', 20, 'metric')).toBe('20 N');
    expect(text('torque', 5, 'metric')).toBe('5 N·m');
    expect(text('stress', 12.5, 'metric')).toBe('12.5 MPa');
    expect(text('temperature', 21, 'metric')).toBe('21 °C');
    expect(text('density', 1270, 'metric')).toBe('1,270 kg/m³');
    expect(text('acceleration', 9.80665, 'metric')).toBe('9.81 m/s²');
  });

  // The car lab's engine views show cylinder pressure in bar (docs/units.md); 2.38 MPa is the simulated MF16's peak at
  // 2,000 rpm and 30 % load.
  it('shows a gas pressure in bar where a screen asks for it, and in psi in US customary', () => {
    expect(text('stress', 2.38, 'metric', { unit: 'bar' })).toBe('23.8 bar');
    expect(text('stress', 2.38, 'us')).toBe('345 psi');
  });

  it('shows US customary in inches, ounces and pounds, pounds-force, lbf in, psi and Fahrenheit', () => {
    expect(text('length', 25.4, 'us')).toBe('1 in');
    expect(text('length', 5.5, 'us')).toBe('0.217 in');
    expect(text('length', 3048, 'us')).toBe('10 ft');
    expect(text('length', 900, 'us')).toBe('35.4 in');
    expect(text('mass', 0.45359237, 'us')).toBe('1 lb');
    expect(text('mass', 0.25, 'us')).toBe('8.82 oz');
    expect(text('force', 20, 'us')).toBe('4.5 lbf');
    expect(text('force', 4.4482216152605, 'us')).toBe('1 lbf');
    expect(text('torque', 5, 'us')).toBe('44.3 lbf·in');
    expect(text('torque', 20, 'us')).toBe('14.8 lbf·ft');
    expect(text('stress', 12.5, 'us')).toBe('1,810 psi');
    expect(text('temperature', 21, 'us')).toBe('69.8 °F');
    expect(text('temperature', 0, 'us')).toBe('32 °F');
    expect(text('density', 1270, 'us')).toBe('0.0459 lb/in³');
    expect(text('acceleration', 9.80665, 'us')).toBe('32.2 ft/s²');
  });

  it('shows no metric unit in US customary and no US unit in metric', () => {
    const metric = /\b(mm|cm|kg|g|N|MPa|GPa|°C|N·m|m)\b/;
    const us = /\b(in|ft|oz|lb|lbf|psi|°F)\b/;
    for (const quantity of ['length', 'mass', 'force', 'torque', 'stress', 'temperature', 'density', 'acceleration', 'area', 'volume', 'distance'] as Quantity[]) {
      for (const value of [0.001, 0.5, 7, 250, 40_000, 3_000_000]) {
        expect(text(quantity, value, 'us'), `${quantity} ${value}`).not.toMatch(metric);
        expect(text(quantity, value, 'metric'), `${quantity} ${value}`).not.toMatch(us);
      }
    }
  });

  it('shows straight-line distance in kilometres or miles, to two figures up to 100 and three above', () => {
    expect(units('metric').distance(5.57)).toBe('5.6 km');
    expect(units('metric').distance(40.3)).toBe('40 km');
    expect(units('metric').distance(1234)).toBe('1,230 km');
    expect(units('us').distance(1.609344)).toBe('1 mi');
    expect(units('us').distance(50)).toBe('31 mi');
    expect(units('us').unit('distance')).toBe('mi');
    expect(stored('distance', '10 mi')).toBeCloseTo(16.09344, 6);
    expect(stored('distance', '5', 'us')).toBeCloseTo(8.04672, 5);
    expect(stored('distance', '5 km', 'us')).toBe(5);
  });

  it('writes a distance in a metric sentence as miles on a US screen, and leaves speed alone', () => {
    expect(localizeText('12 km away in a straight line; 20 km at most asked.', 'us')).toBe('7.46 mi away in a straight line; 12.4 mi at most asked.');
    expect(localizeText('Delivery over 3.2 km in a straight line', 'metric')).toBe('Delivery over 3.2 km in a straight line');
    expect(localizeText('0 to 100 km/h in 8 s', 'us')).toBe('0 to 100 km/h in 8 s');
  });

  it('can be told which unit, how many figures and whether to group', () => {
    expect(format('length', 25.4, 'metric', { unit: 'in' })).toEqual({ value: 1, unit: 'in', text: '1 in' });
    expect(text('force', 12345, 'metric', { digits: 6, grouping: false, unit: 'N' })).toBe('12345 N');
    expect(text('force', 12345, 'metric', { digits: 6, unit: 'N' })).toBe('12,345 N');
    expect(figure('force', 20, 'us')).toBe('4.5');
    expect(text('length', -0.0001, 'metric')).toBe('-1E-4 mm');
    expect(text('stress', 0.000012, 'metric')).toBe('1.2E-5 MPa');
    expect(units('us').fixed('stress', 1500)).toBe('218,000 psi');
    expect(text('length', Number.NaN, 'us')).toBe('-');
  });

  it('keeps a negative temperature in its own sign', () => {
    expect(text('temperature', -40, 'us')).toBe('-40 °F');
    expect(unitFor('temperature', -300, 'metric')).toBe('°C');
  });
});

describe('typed values', () => {
  it('reads a bare number in the system’s own unit', () => {
    expect(stored('force', '5')).toBe(5);
    expect(stored('force', '5', 'us')).toBeCloseTo(22.2411, 3);
    expect(stored('length', '2', 'us')).toBeCloseTo(50.8, 10);
    expect(stored('temperature', '70', 'us')).toBeCloseTo(21.1111, 3);
  });

  it('reads a unit of either system, in either system', () => {
    for (const system of ['metric', 'us'] as const) {
      expect(stored('force', '5 lbf', system)).toBeCloseTo(22.2411, 3);
      expect(stored('force', '5 N', system)).toBe(5);
      expect(stored('length', '2 in', system)).toBeCloseTo(50.8, 10);
      expect(stored('length', '2in', system)).toBeCloseTo(50.8, 10);
      expect(stored('length', '2"', system)).toBeCloseTo(50.8, 10);
      expect(stored('length', '3 cm', system)).toBe(30);
      expect(stored('mass', '2 lb', system)).toBeCloseTo(0.907185, 5);
      expect(stored('mass', '8 oz', system)).toBeCloseTo(0.226796, 5);
      expect(stored('torque', '44.3 lbf in', system)).toBeCloseTo(5.005, 2);
      expect(stored('torque', '5 N m', system)).toBe(5);
      expect(stored('torque', '5 Nm', system)).toBe(5);
      expect(stored('torque', '2 lbf ft', system)).toBeCloseTo(2.7116, 3);
      expect(stored('stress', '1810 psi', system)).toBeCloseTo(12.48, 1);
      expect(stored('stress', '12 MPa', system)).toBe(12);
      expect(stored('temperature', '70 °F', system)).toBeCloseTo(21.1111, 3);
      expect(stored('temperature', '21 C', system)).toBe(21);
    }
  });

  it('reads fractions, feet and inches, and pounds and ounces together', () => {
    expect(stored('length', '1/2 in')).toBeCloseTo(12.7, 10);
    expect(stored('length', '1 1/2 in')).toBeCloseTo(38.1, 10);
    expect(stored('length', '5 ft 6 in')).toBeCloseTo(1676.4, 8);
    expect(stored('length', `5'6"`)).toBeCloseTo(1676.4, 8);
    expect(stored('mass', '1 lb 8 oz')).toBeCloseTo(0.680389, 5);
    expect(stored('length', '-2 in')).toBeCloseTo(-50.8, 10);
    expect(stored('length', '−2 in')).toBeCloseTo(-50.8, 10);
  });

  it('turns away what is not a number, or a unit of another kind', () => {
    for (const bad of ['', 'five', '5 kg', '5 widgets', '5 6', '1/0 in', '1,5 mm']) {
      expect(parse('length', bad, 'metric'), bad).toMatchObject({ ok: false });
    }
    expect(parse('force', '5 kg', 'metric')).toMatchObject({ ok: false, reason: expect.stringContaining('force') });
    expect(parse('length', '5 in in', 'metric')).toMatchObject({ ok: false });
  });

  it('reads a bare lb in a force field as pounds-force', () => {
    expect(stored('force', '5 lb')).toBeCloseTo(22.2411, 3);
  });

  it('says whether a unit was typed', () => {
    expect(parse('force', '5', 'metric')).toMatchObject({ ok: true, typedUnit: false, unit: 'N' });
    expect(parse('force', '5 lbf', 'metric')).toMatchObject({ ok: true, typedUnit: true, unit: 'lbf' });
  });
});

describe('no stored value moves', () => {
  it('goes from metric to US customary and back to the same number', () => {
    for (const quantity of ['length', 'mass', 'force', 'torque', 'stress', 'temperature', 'density', 'acceleration'] as Quantity[]) {
      for (const value of [0.37, 5, 12.34567, 99_999.9]) {
        const unit = baseUnit(quantity, 'us');
        expect(toStored(quantity, fromStored(quantity, value, unit), unit)).toBeCloseTo(value, 9);
        expect(convert(quantity, convert(quantity, value, baseUnit(quantity, 'metric'), unit), unit, baseUnit(quantity, 'metric'))).toBeCloseTo(value, 9);
      }
    }
  });

  it('keeps the stored number when a prefilled field is left as it was', () => {
    for (const system of ['metric', 'us'] as const) {
      for (const [quantity, original] of [['length', 5.5], ['length', 12.3456789], ['force', 20], ['torque', 0.123456789], ['mass', 0.31337], ['stress', 12.5]] as const) {
        const prefilled = fieldValue(quantity, original, system);
        const result = readField(quantity, prefilled, original, system);
        expect(result).toMatchObject({ ok: true, value: original });
      }
    }
  });

  it('reads an edited field as typed', () => {
    expect(readField('length', '3', 5.5, 'us')).toMatchObject({ ok: true, value: 76.2 });
    expect(readField('length', '3 in', 76.2, 'us')).toMatchObject({ ok: true, value: 76.2 });
  });

  it('labels a field with the unit it is read in', () => {
    expect(fieldLabel('Size', 'force', 'metric')).toBe('Size (N)');
    expect(fieldLabel('Size', 'force', 'us')).toBe('Size (lbf)');
    expect(fieldLabel('Torque', 'torque', 'us')).toBe('Torque (lbf·in)');
  });
});

describe('the ribbon’s length choice', () => {
  it('keeps the document’s own unit when the system has it', () => {
    expect(effectiveLengthUnit('metric', 'cm')).toBe('cm');
    expect(effectiveLengthUnit('us', 'in')).toBe('in');
  });
  it('shows the system’s usual unit when the document’s is from the other', () => {
    expect(effectiveLengthUnit('us', 'mm')).toBe('in');
    expect(effectiveLengthUnit('metric', 'in')).toBe('mm');
  });
});

describe('prose written in metric', () => {
  const us = (sentence: string) => localizeText(sentence, 'us');

  it('is left as written in metric', () => {
    expect(localizeText('20 N at 5.5 mm, 0.5 kg, 70 °C', 'metric')).toBe('20 N at 5.5 mm, 0.5 kg, 70 °C');
  });

  it('shows each figure with its unit in US customary', () => {
    expect(us('Force on Right face: 20 N')).toBe('Force on Right face: 4.5 lbf');
    expect(us('A 6.6 mm clearance hole for an M5 screw')).toBe('A 0.26 in clearance hole for an M5 screw');
    expect(us('0.5 kg of parts hang from this joint, 250 g more')).toBe('1.1 lb of parts hang from this joint, 8.82 oz more');
    expect(us('Torque 5 N·m on the shaft')).toBe('Torque 44.3 lbf·in on the shaft');
    expect(us('Heat to 190 to 220 °C')).toBe('Heat to 374 to 428 °F');
    expect(us('PETG, 1,270 kg/m³')).toBe('PETG, 0.0459 lb/in³');
    expect(us('Yield 276 MPa')).toBe('Yield 40,000 psi');
    // As a link's strength check writes it.
    expect(us('Upper arm holds: 60.2 N/mm² against 276 N/mm² at a safety factor of 2.')).toBe('Upper arm holds: 8,730 psi against 40,000 psi at a safety factor of 2.');
    // As the hip assist standard writes a band's rate; asked, as every figure of its steps, to read in US units in US customary.
    expect(us('2 latex tubes side by side, 172 mm at rest, 612 N/m')).toBe('2 latex tubes side by side, 6.77 in at rest, 3.49 lbf/in');
  });

  it('converts a range or a size as one, in one unit', () => {
    expect(us('A 40 × 20 × 10 mm plate')).toBe('A 1.57 × 0.787 × 0.394 in plate');
    expect(us('Layers of 0.15 to 0.3 mm')).toBe('Layers of 0.00591 to 0.0118 in');
    expect(us('A 0.5 m run')).toBe('A 19.7 in run');
    expect(us('A 3 m run')).toBe('A 9.84 ft run');
    expect(us('A 12 m run')).toBe('A 39.4 ft run');
  });

  it('leaves what is not a figure with a unit', () => {
    expect(us('M5 screw, ISO 2768-m, FDM-PETG-0-0-MI')).toBe('M5 screw, ISO 2768-m, FDM-PETG-0-0-MI');
    expect(us('4 of them, about 3 m/s per second')).toBe('4 of them, about 3 m/s per second');
    expect(us('It is 12 in the box and 5 pm')).toBe('It is 12 in the box and 5 pm');
    expect(us('The moment is 1200 kg·mm')).toBe('The moment is 1200 kg·mm');
  });
});

describe('current and a rise in temperature', () => {
  it('shows amperes, and milliamperes below a tenth of one, the same in both systems', () => {
    for (const system of ['metric', 'us'] as const) {
      expect(text('current', 10, system)).toBe('10 A');
      expect(text('current', 0.05, system)).toBe('50 mA');
      expect(text('current', 0.1, system)).toBe('0.1 A');
    }
    expect(stored('current', '50 mA')).toBeCloseTo(0.05, 12);
    expect(stored('current', '2.5')).toBe(2.5);
    expect(stored('current', '2 amps', 'us')).toBe(2);
  });

  it('shows volts and watts, and millivolts, milliwatts and kilowatts at the ends, the same in both systems', () => {
    for (const system of ['metric', 'us'] as const) {
      expect(text('voltage', 24, system)).toBe('24 V');
      expect(text('voltage', 4.8, system)).toBe('4.8 V');
      expect(text('voltage', 0.25, system)).toBe('250 mV');
      expect(text('voltage', 11000, system)).toBe('11 kV');
      expect(text('power', 15, system)).toBe('15 W');
      expect(text('power', 0.5, system)).toBe('500 mW');
      expect(text('power', 2400, system)).toBe('2.4 kW');
      expect(baseUnit('voltage', system)).toBe('V');
      expect(baseUnit('power', system)).toBe('W');
    }
    expect(stored('voltage', '4800 mV')).toBeCloseTo(4.8, 12);
    expect(stored('voltage', '12 volts', 'us')).toBe(12);
    expect(stored('power', '250 mW')).toBeCloseTo(0.25, 12);
    expect(stored('power', '2 kilowatts')).toBe(2000);
    expect(stored('power', '15')).toBe(15);
    expect(parse('voltage', '5 A', 'metric')).toMatchObject({ ok: false });
    expect(parse('power', '5 V', 'us')).toMatchObject({ ok: false });
  });

  it('converts a rise without the offset a temperature has: 10 °C warmer is 18 °F warmer, not 50', () => {
    expect(text('temperatureRise', 10, 'metric')).toBe('10 °C');
    expect(text('temperatureRise', 10, 'us')).toBe('18 °F');
    expect(text('temperature', 10, 'us')).toBe('50 °F');
    expect(stored('temperatureRise', '18 °F')).toBeCloseTo(10, 9);
  });
});
