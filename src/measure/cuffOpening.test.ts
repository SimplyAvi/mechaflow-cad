// @vitest-environment node
/* The cuff's opening, vents and strap slots, built here by the real kernel, as docs/measuring.md#forearm-cuff describes them. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CUFF_DEFAULTS, cuffLayout, type CuffRole, type CuffSettings } from './cuff';
import { startKernel, measured, piece, built } from './cuffTestSupport';

beforeAll(startKernel);

// The real kernel takes several seconds a build, more on a busy runner.
describe('the shape of a forearm cuff', { timeout: 60_000 }, () => {
  it.each<[string, Partial<CuffSettings>]>([
    ['the usual numbers', { toMm: 105 }],
    ['the narrowest opening and the widest gap', { openingPercent: 40, gapMm: 15, ventMm: 6, toMm: 105, straps: 0 }],
    ['the widest opening', { openingPercent: 90, gapMm: 2, toMm: 105, straps: 0 }],
  ])('leaves the asked share of the arm open, liner and rounded edge included, with %s', (_name, settings) => {
    const values = { ...CUFF_DEFAULTS, ...settings, ventMm: 0, straps: 0 };
    const layout = cuffLayout(measured, values);
    const nearest = layout.stations.map(station => ({ atMm: station.atMm, half: values.openingPercent / 100 * station.oval.halfWidth }));
    const open = ['shell', 'liner'].map(role => {
      const solid = built(piece(role as CuffRole, values));
      return nearest.map(({ atMm, half }) => {
        let least = Infinity;
        for (let i = 0; i < solid.positions.length; i += 3) {
          const above = solid.positions[i + 2]! > layout.liftMm;
          if (above && Math.abs(solid.positions[i]! - atMm) < 0.5) least = Math.min(least, Math.abs(solid.positions[i + 1]!));
        }
        return least - half;
      });
    });
    // Whichever of the two comes nearer the middle stops at the opening asked for.
    const closest = open[0]!.map((value, i) => Math.min(value, open[1]![i]!));
    for (const value of closest.filter(Number.isFinite)) expect(value).toBeGreaterThan(-0.7);
  });

  it('cuts every vent and a pair of strap slots below the opening', () => {
    const short = { toMm: 150 };
    const layout = cuffLayout(measured, { ...CUFF_DEFAULTS, ...short });
    expect(layout.side[0]!.count).toBeGreaterThanOrEqual(4);
    expect(layout.side[0]!.heightMm + CUFF_DEFAULTS.ventMm / 2).toBeLessThan(Math.min(...layout.straps.map(strap => strap.bottomMm)));
    const whole = built(piece('shell', { ...short, ventMm: 0, straps: 0 })), vented = built(piece('shell', short));
    expect(vented.volumeMm3).toBeLessThan(whole.volumeMm3 * 0.95);
    // Each vent underneath and through each side leaves a wall of its own, as each slot does.
    const cut = vented.faces.length - whole.faces.length;
    expect(cut).toBeGreaterThanOrEqual(layout.bottom[0]!.count + 2 * layout.side[0]!.count + 8 * layout.straps.length);
  });
});
