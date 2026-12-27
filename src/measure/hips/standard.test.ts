/* The hip assist standard on its simulated wearers. The captain asked for a suit that helps a person stand up by lifting
 * the chest, engaging the core, hips and legs, keeps the legs stable, and lets a person see, stop and repair a fault; then
 * asked that it use no motors, low cable tension and light parts, stay out of the way, and follow how people stand up, so
 * that with some training the wearer gets up by themselves; then asked for cords that press under 4.2 kPa seated upright
 * while still giving the rise its help. */
import { describe, expect, it } from 'vitest';
import { itemById } from '../../library/catalog';
import { gramsPerMetre, PULL_CAP_N, WEARERS } from './design';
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
      'drill-cord-off', 'drill-tube-tears', 'drill-second-tube-tears', 'drill-breakaway', 'drill-let-go', 'drill-fall-back', 'drill-fall-forward', 'drill-tries',
    ]));
  });

  it('names each band grade of the training table in words', () => {
    // The clinician and the wearer read these grades, so each is named as people say it, never as a count of thirds.
    const training = standards[1]!.steps.find(step => step.id === 'training')!;
    expect(training.tables[0]!.rows.map(row => row.label)).toEqual(['The band as fitted', 'Two thirds of its stiffness', 'One third of its stiffness', 'No suit']);
  });

  it('gives one design code to one wearer, and another to another', () => {
    expect(hipsStandard(WEARERS[1]).code).toBe(standards[1]!.code);
    expect(standards[0]!.code).not.toBe(standards[1]!.code);
  });
});

describe('the suit’s rope', () => {
  // A rope with no weight in the library would add no mass to the worn body and let the suit pass its mass check unweighed.
  const rope = itemById('cable-amsteel-blue-7-64')!;

  it('weighs its rope by the weight a metre its library entry gives', () => {
    expect(gramsPerMetre(rope)).toBeCloseTo(4.5, 9);
  });

  it('will not weigh a rope whose library entry gives no weight', () => {
    expect(() => gramsPerMetre({ ...rope, facts: rope.facts!.filter(([name]) => name !== 'Weight') })).toThrow('AmSteel-Blue, 7/64 in gives no weight a metre');
  });
});

describe('sitting hooked on', () => {
  // Sitting upright with the cords hooked on lasts as long as the wearer sits, and a band round the waist is tolerated all
  // day at only 4.2 kPa (Lee et al. 2020), so the cords are fitted to keep every strap under it seated upright.
  const standard = standards[1]!;
  const shank = standard.design.fitting.find(piece => piece.id === 'shank-cuff')!;

  it('checks each strap’s pressure seated', () => {
    expect(standard.checks.filter(check => check.id.startsWith('seated-')).map(check => check.id)).toEqual(['seated-hip-belt', 'seated-thigh-cuff', 'seated-shank-cuff']);
  });

  it('loads the shank cuff with one cord’s seated pull, over its half girth', () => {
    // One cord ends at each shank cuff, and a strap's force is taken over half its girth.
    expect(shank.seatedN).toBeCloseTo(standard.design.pulls.seated, 9);
    expect(shank.seatedKPa).toBeCloseTo(standard.design.pulls.seated / ((shank.girthMm! / 2) * shank.widthMm!) * 1000, 9);
  });

  it('keeps every strap under 4.2 kPa seated upright for each wearer while the cords still pull their most to stand', () => {
    // The ask: cords that press under 4.2 kPa seated upright while still giving the rise its help, so the wearer sits a
    // while hooked on instead of pulling the tabs.
    for (const { design } of standards) {
      for (const piece of design.fitting.filter(item => item.seatedKPa !== null)) expect(piece.seatedKPa, `${design.wearer.heightMm} mm wearer, ${piece.id}`).toBeLessThan(4.2);
      expect(design.pulls.peak).toBeCloseTo(PULL_CAP_N, 6);
    }
    const fitting = standard.steps.find(step => step.id === 'fitting')!;
    expect(fitting.decided).toContainEqual({ label: 'Sitting hooked on', value: { text: 'As long as the wearer likes: no strap presses over 4.2 kPa seated upright' } });
  });
});
