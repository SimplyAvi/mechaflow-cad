/* How warm a wire runs, and what a part's material makes of it: the working, checked by hand. */
import { describe, expect, it } from 'vitest';
import { METRIC, US_CUSTOMARY } from '../units/units';
import {
  AMBIENT_C, HEAT_MARGIN_C, copperDiameterMm, heatLimitOf, heatOfRun, judgeHeat, materialSteps, openingForHeat, resistancePerM, wireSteps,
  type WireLoad,
} from './wireHeat';
import { bundleFactor, ratedGauges, ratingSource, wireRating } from './wireRatings';
import { bundleDiameterMm } from './routing';
import { OPENING_CLEARANCE_MM } from './wireFit';
import { holeDiameterMm } from './wirePassage';

const load = (over: Partial<WireLoad> = {}): WireLoad => ({ netId: 'n', name: 'V+', gaugeAwg: 20, insulationC: 105, currentA: 10, ...over });

describe('the ratings table', () => {
  it('is the published one, cited, with nothing invented for a gauge or insulation it lacks', () => {
    expect(ratingSource.publisher).toMatch(/Allied Wire & Cable/);
    expect(ratingSource.url).toMatch(/^https:\/\/www\.awcwire\.com\//);
    expect(wireRating(20, 105)).toBe(13);
    expect(wireRating(20, 200)).toBe(14);
    expect(wireRating(24, 105)).toBe(6.6);
    expect(wireRating(10, 250)).toBe(73);
    // The table starts at 24 AWG, and has no 80 °C column.
    expect(wireRating(26, 105)).toBeNull();
    expect(wireRating(20, 80)).toBeNull();
    expect(ratedGauges[0]).toBe(24);
  });

  it('gives the cable factor for more than three wires carrying current', () => {
    expect([1, 3, 4, 6, 7, 9, 10, 20, 21, 41, 80].map(bundleFactor)).toEqual([1, 1, 0.8, 0.8, 0.7, 0.7, 0.5, 0.5, 0.45, 0.35, 0.35]);
  });
});

describe('how warm a wire runs', () => {
  it('warms it by the share of the rated rise that the current is of the rating, squared', () => {
    const heat = heatOfRun([load({ currentA: 10 })]);
    const wire = heat.hottest!;
    expect(wire.ratedA).toBe(13);
    expect(wire.riseC).toBeCloseTo((105 - AMBIENT_C) * (10 / 13) ** 2, 9);
    expect(wire.tempC).toBeCloseTo(78.46, 2);
    expect(wire.overRating).toBe(false);
    // At its rating it reaches its insulation's temperature, and no more.
    expect(heatOfRun([load({ currentA: 13 })]).hottest!.tempC).toBeCloseTo(105, 9);
    expect(heatOfRun([load({ currentA: 0 })]).hottest!.tempC).toBe(AMBIENT_C);
  });

  it('allows a wire less when more than three wires of its cable carry current', () => {
    const many = heatOfRun(Array.from({ length: 4 }, (_, i) => load({ netId: `n${i}`, name: `W${i}`, currentA: 6 })));
    expect(many.carrying).toBe(4);
    expect(many.factor).toBe(0.8);
    expect(many.hottest!.allowedA).toBeCloseTo(13 * 0.8, 9);
    const alone = heatOfRun([load({ currentA: 6 })]);
    expect(many.hottest!.tempC).toBeGreaterThan(alone.hottest!.tempC);
  });

  it('says a wire over its allowance is hotter than its insulation allows', () => {
    const wire = heatOfRun([load({ currentA: 15 })]).hottest!;
    expect(wire.overRating).toBe(true);
    expect(wire.tempC).toBeGreaterThan(105);
  });

  it('knows nothing of a wire with no current, or with a gauge or insulation the table lacks', () => {
    const heat = heatOfRun([load({ currentA: null }), load({ netId: 'm', name: 'D', gaugeAwg: 26 }), load({ netId: 'k', name: 'S', insulationC: 80 })]);
    expect(heat.wires.map(wire => wire.state)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(heat.hottest).toBeNull();
    expect(heat.wires[0]).toMatchObject({ why: 'No current is entered for V+.' });
    expect(heat.wires[1]).toMatchObject({ why: expect.stringMatching(/26 AWG.*no 105 °C rating.*4 to 24 AWG/) });
  });

  it('makes heat from the current squared and the resistance of copper at its temperature', () => {
    // 20 AWG copper is 0.812 mm across and about 0.0333 ohms a metre at 20 degrees.
    expect(copperDiameterMm(20)).toBeCloseTo(0.812, 3);
    expect(resistancePerM(20, 20)).toBeCloseTo(0.0333, 3);
    expect(resistancePerM(20, 120)).toBeCloseTo(0.0333 * (1 + 0.00393 * 100), 3);
    const wire = heatOfRun([load({ currentA: 10 })]).hottest!;
    expect(wire.heatWPerM).toBeCloseTo(100 * resistancePerM(20, wire.tempC), 9);
    expect(wire.heatWPerM).toBeCloseTo(4.1, 1);
  });
});

describe('the heat limit of a material', () => {
  it('is the catalog heat deflection temperature for a plastic and the service limit for a metal, and none where the catalog gives neither', () => {
    expect(heatLimitOf('mat-petg-generic')).toMatchObject({ limitC: 70, kind: 'heat deflection temperature' });
    expect(heatLimitOf('mat-aluminum-6061-t6')).toMatchObject({ limitC: 150, kind: 'service temperature limit' });
    expect(heatLimitOf('mat-nothing')).toBeNull();
    expect(heatLimitOf(null)).toBeNull();
  });
});

describe('a warm 20 AWG wire through PETG', () => {
  const heat = heatOfRun([load({ currentA: 10 })]);
  const petg = heatLimitOf('mat-petg-generic')!;

  it('is given a larger opening and a sleeve, with the working', () => {
    const verdict = judgeHeat(heat, petg, null)!;
    expect(verdict.state).toBe('fail');
    expect(verdict.allowedC).toBe(70 - HEAT_MARGIN_C);
    expect(verdict.overC).toBeCloseTo(heat.hottest!.tempC - 60, 9);
    // The bundle is one 1.61 mm wire; the opening is that times e^(2 pi k drop / heat).
    expect(heat.bundleMm).toBeCloseTo(bundleDiameterMm([20]), 9);
    expect(verdict.airOpeningMm).toBeCloseTo(heat.bundleMm * Math.exp(2 * Math.PI * 0.0263 * verdict.overC / heat.heatWPerM), 9);
    // The hole is sized where a proposed hole is: the same figure W2's hole for this cable and heat gets, not a second formula.
    expect(verdict.openingMm).toBe(holeDiameterMm(heat.bundleMm, 0, 0, verdict.allowance));
    expect(verdict.openingMm!).toBeGreaterThanOrEqual(verdict.airOpeningMm!);
    expect(verdict.openingMm!).toBeLessThan(verdict.airOpeningMm! + 0.1);
    expect(verdict.allowance.extraMm).toBeCloseTo(verdict.airOpeningMm! - heat.bundleMm - OPENING_CLEARANCE_MM, 9);
    expect(verdict.openingMm!).toBeGreaterThan(heat.bundleMm + OPENING_CLEARANCE_MM);
    expect(verdict.sleeveC).toBe(Math.ceil(heat.hottest!.tempC));
    const steps = materialSteps(heat, petg, verdict, null, METRIC).join('\n');
    expect(steps).toMatch(/PETG/);
    expect(steps).toMatch(/heat deflection temperature of 70 °C/);
    expect(steps).toMatch(/10 °C under it/);
    expect(steps).toMatch(/2π × 0\.0263/);
    expect(steps).toMatch(/sleeve or grommet in the opening, rated for at least 79 °C/);
  });

  it('passes once the part has an opening the heat asks for, and fails in a narrower one', () => {
    const asked = judgeHeat(heat, petg, null)!.openingMm!;
    expect(judgeHeat(heat, petg, { diameterMm: asked + 0.1 })!.state).toBe('pass');
    expect(judgeHeat(heat, petg, { diameterMm: asked - 0.1 })!.state).toBe('fail');
  });

  it('is fine in aluminium, which takes far more heat', () => {
    const verdict = judgeHeat(heat, heatLimitOf('mat-aluminum-6061-t6')!, null)!;
    expect(verdict).toMatchObject({ state: 'pass', openingMm: null, sleeveC: null });
  });

  it('is fine in PETG while it is cool', () => {
    const cool = heatOfRun([load({ currentA: 5 })]);
    expect(cool.hottest!.tempC).toBeLessThan(60);
    expect(judgeHeat(cool, petg, null)).toMatchObject({ state: 'pass', openingMm: null });
  });

  it('wants a wider opening for a hotter wire', () => {
    const hotter = heatOfRun([load({ currentA: 12 })]);
    expect(judgeHeat(hotter, petg, null)!.openingMm!).toBeGreaterThan(judgeHeat(heat, petg, null)!.openingMm!);
  });

  it('wants none where there is no heat to carry', () => {
    expect(openingForHeat({ bundleMm: 1.6, heatWPerM: 0, tempC: 80, allowedC: 60 })).toBeNull();
    expect(openingForHeat({ bundleMm: 1.6, heatWPerM: 4, tempC: 50, allowedC: 60 })).toBeNull();
  });
});

describe('the working in the units of the screen', () => {
  const heat = heatOfRun([load({ currentA: 10 })]);
  it('writes the wire steps in degrees Fahrenheit and the rises as rises', () => {
    const metric = wireSteps(heat, METRIC).join('\n');
    const us = wireSteps(heat, US_CUSTOMARY).join('\n');
    expect(metric).toMatch(/to 78\.5 °C|78\.5 °C/);
    expect(metric).toMatch(/a rise of|65 °C/);
    expect(us).toMatch(/173 °F/);
    // 65 degrees of rise is 117 degrees of rise, not 149.
    expect(us).toMatch(/117 °F/);
    expect(us).not.toMatch(/149 °F/);
    expect(us).not.toMatch(/\d °C(?! insulation)/);
  });
  it('shows the amperes as typed', () => {
    expect(wireSteps(heat, METRIC)[0]).toMatch(/carrying 10 A/);
    expect(wireSteps(heatOfRun([load({ currentA: 0.05 })]), METRIC)[0]).toMatch(/carrying 50 mA/);
  });
});
