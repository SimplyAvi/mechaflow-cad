/* A cord's bands on the middling simulated wearer, each worn or torn on its own. The captain asked that a person can see,
 * stop and repair a fault, and the Steady band is what catches a knee standing still, so a torn tube in a Rise band must
 * leave it whole. */
import { describe, expect, it } from 'vitest';
import { hipsDesign, WEARERS } from './design';
import { cordsAtStart, cordsStep, GIVE_BEND, lengthening, type Pair } from './suit';

describe('a tube torn in a cord’s first band', () => {
  const { cords, lengths } = hipsDesign(WEARERS[1]);
  const both = (length: number): Pair => [length, length];
  // Standing, one of the left cord's two first-band tubes tears, so the band keeps half its stiffness.
  const torn = cordsStep(cordsAtStart(), cords, both(0), 0, [{ at: 0, kind: 'cord-worn', side: 0, share: 0.5, band: 'first' }]);

  it('leaves the Steady band pulling as fitted when a knee bends standing still', () => {
    const bent = lengthening(cords.levers, { lumbar: 0, hip: 0, knee: GIVE_BEND });
    const steady = cordsStep(torn, cords, both(bent), 0.01, [{ at: 0.01, kind: 'steady-on', side: 0 }]);
    expect(steady.state[0]).toBe('steady');
    expect(steady.tension[0]).toBeCloseTo(cords.steadyStiffness * (bent - cords.steadySlack), 6);
  });

  it('takes half the first band’s pull in Rise and leaves the second band’s whole at the deepest lean', () => {
    const leaning = cordsStep(torn, cords, both(lengths.peak), 0.01, []);
    expect(leaning.state[0]).toBe('pulling');
    expect(leaning.tension[0]).toBeCloseTo(cords.stiffness / 2 * (lengths.peak - cords.slack) + cords.second!.stiffness * (lengths.peak - cords.second!.slack), 6);
  });
});
