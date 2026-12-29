// @vitest-environment node
/* The arm assist standard's cuffs have a hard shell over only part of the turn round the arm, with soft straps round the
 * rest (docs/arm-assist-standard.md, design decision 6): the cuff tool builds that shell, centred underneath the arm or
 * turned toward one side, with the real kernel. Intent: the shell covers the span asked, round the middle asked. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CUFF_DEFAULTS, cuffLayout, settingsProblem, SIDE_SHELL_SPAN_DEG, type CuffSettings } from './cuff';
import { built, measured, piece, slice, startKernel } from './cuffTestSupport';

beforeAll(startKernel);

/** Where the cross-section's points lie round the arm, measured as the cuff's own band is: up from the width axis, so
 * underneath is 270°, in degrees, turned to lie within 180° of `middleDeg`. */
function directionsAround(settings: CuffSettings, middleDeg: number): number[] {
  const layout = cuffLayout(measured, settings), middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
  const solid = built(piece('shell', settings));
  return slice(solid, middle.atMm, layout.liftMm).flat().map(([u, v]) => {
    const degrees = Math.atan2(v / middle.oval.halfDepth, u / middle.oval.halfWidth) * 180 / Math.PI;
    return middleDeg + (((degrees - middleDeg + 180) % 360) + 360) % 360 - 180;
  });
}

describe('a cuff whose shell covers part of the turn', { timeout: 120_000 }, () => {
  // The edges are rounded by half the wall and the section is not a circle, so the extent is read to a few degrees.
  const TOLERANCE_DEG = 10;
  it.each<[string, number, number]>([
    ['80° underneath', 80, 0],
    ['110° turned 45° toward the first side', 110, 45],
    ['110° turned 45° toward the other side', 110, -45],
    ['150° turned 70° toward the first side', 150, 70],
    ['180° turned 90° toward the other side', 180, -90],
  ])('puts a shell of %s over just that part of the arm', (_name, span, turn) => {
    const settings: CuffSettings = { ...CUFF_DEFAULTS, toMm: 105, ventMm: 0, straps: 0, openOn: 'palm', shellSpanDeg: span, shellTurnDeg: turn };
    expect(settingsProblem(settings)).toBeUndefined();
    const middle = 270 + turn, directions = directionsAround(settings, middle);
    expect(Math.abs(Math.min(...directions) - (middle - span / 2))).toBeLessThan(TOLERANCE_DEG);
    expect(Math.abs(Math.max(...directions) - (middle + span / 2))).toBeLessThan(TOLERANCE_DEG);
  });

  it.each<[number, number]>([[110, 45], [150, 70], [180, -90]])('cuts the strap slots into a %s° shell turned %s° without losing the shell', (span, turn) => {
    const settings: CuffSettings = { ...CUFF_DEFAULTS, toMm: 105, ventMm: 0, straps: 2, openOn: 'palm', shellSpanDeg: span, shellTurnDeg: turn };
    expect(settingsProblem(settings)).toBeUndefined();
    const middle = 270 + turn, directions = directionsAround(settings, middle);
    expect(Math.abs(Math.min(...directions) - (middle - span / 2))).toBeLessThan(TOLERANCE_DEG);
    expect(Math.abs(Math.max(...directions) - (middle + span / 2))).toBeLessThan(TOLERANCE_DEG);
  });

  it('refuses a span narrower or wider than the tool carries, and a shell turned past the side', () => {
    const base = { ...CUFF_DEFAULTS, shellSpanDeg: 100 };
    expect(settingsProblem({ ...base, shellSpanDeg: SIDE_SHELL_SPAN_DEG.least - 1 })).toMatch(/covers 60 to 180 degrees/);
    expect(settingsProblem({ ...base, shellSpanDeg: SIDE_SHELL_SPAN_DEG.most + 1 })).toMatch(/covers 60 to 180 degrees/);
    expect(settingsProblem({ ...base, shellTurnDeg: 91 })).toMatch(/turned no more than 90 degrees/);
  });
});
