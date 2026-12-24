import { describe, expect, it } from 'vitest';
import { LIFT_LB, pounds } from '../library/lifting';
import { STANDARD_GRAVITY } from '../precision/studies';
import { CUFF_DEFAULTS, CUFF_SHELL_MATERIALS, settingsProblem, type CuffSettings } from './cuff';
import { cuffMoment, judgeCuffShell, lightestShellWall, ringStress } from './cuffStrength';
import { measured, piece } from './cuffTestSupport';

const nylon: CuffSettings = { ...CUFF_DEFAULTS, shellMaterialId: 'mat-carbon-fiber-nylon', wallMm: 1.6 };

describe('what the cuff holds', () => {
  it('is the wearer\u2019s arm, and with the hand holding the load, that load\u2019s moment too', () => {
    const arm = cuffMoment(measured, 'arm'), both = cuffMoment(measured, 'arm-and-load');
    expect(arm.loadNm).toBe(0);
    expect(arm.momentNm).toBeGreaterThan(2);
    expect(arm.momentNm).toBeLessThan(8);
    expect(both.armNm).toBeCloseTo(arm.armNm, 9);
    // 25 lb at the study's 341 mm from the elbow, with the default adult's forearm and hand.
    expect(both.loadNm).toBeCloseTo(pounds(LIFT_LB) * STANDARD_GRAVITY * 0.341, 0);
    expect(both.momentNm).toBeCloseTo(both.armNm + both.loadNm, 9);
  });

  it('is worked at the person’s standing height where there is one: a longer arm holds more at the elbow', () => {
    expect(cuffMoment(measured, 'arm', 1.9).armNm).toBeGreaterThan(cuffMoment(measured, 'arm').armNm);
    expect(cuffMoment(measured, 'arm', 1.7).armNm).toBeCloseTo(cuffMoment(measured, 'arm').armNm, 9);
  });
});

describe('the shell wall against that load', () => {
  it('matches a hand-worked thin ring: a couple over half the length, Roark\u2019s PR/\u03c0, and 6M/bt\u00b2', () => {
    // 10 N·m over a 100 mm cuff: the ends push 10 / 0.05 = 200 N. A ring of 50 mm radius loaded across its diameter
    // bends most by PR/\u03c0 = 200 x 50 / \u03c0 = 3183 N·mm; over 100 mm of length that is 31.83 N·mm per mm, and in a
    // 2 mm wall 6 x 31.83 / 2\u00b2 = 47.7 N/mm\u00b2. With vents leaving half the length, the stress doubles.
    const plain = ringStress(10, 100, 50, 100, 2);
    expect(plain.forceN).toBeCloseTo(200, 9);
    expect(plain.stressMpa).toBeCloseTo(47.7, 1);
    expect(ringStress(10, 100, 50, 50, 2).stressMpa).toBeCloseTo(95.4, 0);
  });

  it('judges the stress against the rating at the design safety factor, and shows its working', () => {
    const found = judgeCuffShell(measured, nylon, 'arm', 2);
    expect(found.figures).toMatchObject({ strengthMpa: 70, factor: 2 });
    expect(found.figures!.margin).toBeCloseTo(70 / (found.figures!.stressMpa * 2), 9);
    expect(found.steps.join(' ')).toMatch(/thin ring/);
    expect(found.state).toBe(found.figures!.margin >= 1 ? 'pass' : 'fail');
  });

  it('asks more of a thin wall than a thick one, and more of the arm with its load than of the arm', () => {
    const at = (wallMm: number, loadCase: 'arm' | 'arm-and-load') => judgeCuffShell(measured, { ...nylon, wallMm }, loadCase, 2).figures!.stressMpa;
    expect(at(1.6, 'arm')).toBeGreaterThan(at(3.2, 'arm'));
    // Stress goes as the wall squared, a little less for the ring being larger by the wall.
    expect(at(1.6, 'arm') / at(3.2, 'arm')).toBeGreaterThan(3.8);
    expect(at(1.6, 'arm') / at(3.2, 'arm')).toBeLessThan(4);
    expect(at(1.6, 'arm-and-load')).toBeGreaterThan(at(1.6, 'arm') * 3);
  });

  it('is not checked where the material has no strength figure', () => {
    expect(judgeCuffShell(measured, { ...nylon, shellMaterialId: 'mat-eva-foam-generic' }, 'arm', 2).state).toBe('not-checked');
  });

  it('goes less far for a vented shell than a plain one', () => {
    const vented = judgeCuffShell(measured, nylon, 'arm', 2).figures!.stressMpa, plain = judgeCuffShell(measured, { ...nylon, ventMm: 0 }, 'arm', 2).figures!.stressMpa;
    expect(vented).toBeGreaterThan(plain);
  });
});

describe('the lightest shell wall', () => {
  it('is the cuff\u2019s own least wall where the arm alone is held, and the wall now is more than it needs', () => {
    const found = lightestShellWall(measured, { ...nylon, wallMm: 3 }, 'arm', 2);
    expect(found).toMatchObject({ ok: true, wallMm: 1.2, wasMm: 3, held: true });
    expect(found.ok && found.massRatio).toBeCloseTo(1.2 / 3, 9);
  });

  it('is thicker for the hand holding the load, holds there, and a tenth thinner does not', () => {
    const settings = { ...nylon, wallMm: 4 };
    const found = lightestShellWall(measured, settings, 'arm-and-load', 2);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.wallMm).toBeGreaterThan(1.2);
    expect(judgeCuffShell(measured, { ...settings, wallMm: found.wallMm }, 'arm-and-load', 2).state).toBe('pass');
    expect(judgeCuffShell(measured, { ...settings, wallMm: Math.round((found.wallMm - 0.1) * 10) / 10 }, 'arm-and-load', 2).state).toBe('fail');
  });

  it('says so when no wall up to the most holds', () => {
    const found = lightestShellWall(measured, { ...CUFF_DEFAULTS, wallMm: 2.4 }, 'arm-and-load', 50);
    expect(found).toMatchObject({ ok: false });
  });

  it('shows the wall now is too thin when it is, with a heavier wall to put right', () => {
    const found = lightestShellWall(measured, { ...CUFF_DEFAULTS, wallMm: 1.2 }, 'arm-and-load', 2);
    expect(found.ok && found.held).toBe(false);
    expect(found.ok && found.massRatio).toBeGreaterThan(1);
  });
});

describe('the shell material', () => {
  it('makes the shell part of the material chosen, and the liner stays its own', () => {
    expect(piece('shell', { shellMaterialId: 'mat-carbon-fiber-nylon' }).material).toEqual({ materialId: 'mat-carbon-fiber-nylon', name: 'Carbon-fiber reinforced nylon' });
    expect(piece('shell').material?.materialId).toBe('mat-petg-generic');
    expect(piece('liner', { shellMaterialId: 'mat-carbon-fiber-nylon' }).material?.materialId).toBe('mat-tpu-generic');
  });

  it('refuses a material a shell is not printed in', () => {
    expect(settingsProblem({ ...CUFF_DEFAULTS, shellMaterialId: 'mat-aluminum-6061-t6' })).toMatch(/printed in/);
    for (const { materialId } of CUFF_SHELL_MATERIALS) expect(settingsProblem({ ...CUFF_DEFAULTS, shellMaterialId: materialId })).toBeUndefined();
  });
});
