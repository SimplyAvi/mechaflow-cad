/* The hip assist standard on its simulated wearers. The captain asked for a suit that helps a person stand up by lifting
 * the chest, engaging the core, hips and legs, keeps the legs stable, and lets a person see, stop and repair a fault; then
 * asked that it use no motors, low cable tension and light parts, stay out of the way, and follow how people stand up, so
 * that with some training the wearer gets up by themselves. */
import { describe, expect, it } from 'vitest';
import { WEARERS } from './design';
import { hipsStandard } from './standard';

const standards = WEARERS.map(wearer => hipsStandard(wearer));

describe('the hip assist standard', () => {
  it('passes every check for each simulated wearer', () => {
    for (const standard of standards) {
      expect(standard.failures.map(check => check.id)).toEqual([]);
      expect(standard.code).toMatch(/^HU2-[0-9A-F]{4}-[0-9A-F]{4}$/);
    }
  });

  it('holds the checks the captain’s words ask for', () => {
    // Standing up by themselves, and again after training without the suit; a low pull and a light suit; out of the way of
    // sitting, a table, a chair's arms and walking; steady legs; and each fault drilled through the monitor.
    const ids = standards[1]!.checks.map(check => check.id);
    expect(ids).toEqual(expect.arrayContaining([
      'stands', 'sits', 'weaned', 'core', 'no-false-alerts', 'low-pull', 'mass', 'seat', 'table', 'armrests', 'walking', 'hook-on', 'catch',
      'drill-cord-off', 'drill-breakaway', 'drill-let-go', 'drill-fall-back', 'drill-fall-forward', 'drill-tries',
    ]));
  });

  it('gives one design code to one wearer, and another to another', () => {
    expect(hipsStandard(WEARERS[1]).code).toBe(standards[1]!.code);
    expect(standards[0]!.code).not.toBe(standards[1]!.code);
  });
});
