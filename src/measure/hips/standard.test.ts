/* The hip assist standard on its simulated wearers. The captain asked for a suit that helps a person stand up by lifting
 * the chest, engaging the hips and legs, and keeps the legs stable. */
import { describe, expect, it } from 'vitest';
import { WEARERS } from './design';
import { hipsStandard } from './standard';

const middling = hipsStandard(WEARERS[1]);

describe('the hip assist standard', () => {
  it('passes every check for the middling simulated wearer', () => {
    expect(middling.failures.map(check => check.id)).toEqual([]);
    expect(middling.code).toMatch(/^HU1-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  it('brings standing up within what healthy older adults use, for a wearer who cannot stand up alone', () => {
    // Samuel et al. 2013: healthy older adults use 73% of their knee strength and 88% of their hip strength to stand up.
    const { rise } = middling.design.efforts;
    expect(rise.kneeWithout).toBeGreaterThan(1);
    expect(rise.hipWithout).toBeGreaterThan(1);
    expect(rise.knee).toBeLessThanOrEqual(0.73);
    expect(rise.hip).toBeLessThanOrEqual(0.88);
  });

  it('catches a knee that gives way, where the wearer would otherwise drop', () => {
    const { suit, none } = middling.design.buckle;
    expect(none.dropped).toBe(true);
    expect(suit.dropped).toBe(false);
    expect(suit.recovered).toBe(true);
  });

  it('gives one design code to one wearer, and another to another', () => {
    expect(hipsStandard(WEARERS[1]).code).toBe(middling.code);
    expect(hipsStandard(WEARERS[0]).code).not.toBe(middling.code);
  });
});
