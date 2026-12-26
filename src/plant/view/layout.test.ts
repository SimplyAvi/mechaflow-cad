/* Where the floor map puts each station. */
import { describe, expect, it } from 'vitest';
import type { PlantDefinition } from '../sim';
import { carPlant } from '../plants/car';
import { layoutFloor } from './layout';

const cells = (def: PlantDefinition): Record<string, number[]> =>
  Object.fromEntries(layoutFloor(def).placed.map(item => [item.station.id, [item.band, item.column, item.row]]));

describe('the floor map\'s layout', () => {
  // Intent: a plant as big as a whole car factory stays readable at the width of a screen: each shop is a block, a
  // shop too wide for the rest of a band starts the next one, and the assembly line, longer than a band, runs on in
  // the band below.
  it('sets out the car plant shop by shop in bands, the assembly line running on into a second band', () => {
    const blocks = layoutFloor(carPlant).blocks.map(block => [block.area.id, block.band, block.column, block.continued, block.apart]);
    expect(blocks).toEqual([
      ['press', 0, 0, false, true],
      ['body', 1, 0, false, false],
      ['paint', 2, 0, false, false],
      ['foundry', 3, 0, false, true],
      ['machining', 4, 0, false, true],
      ['powertrain', 5, 0, false, false],
      ['modules', 5, 3, false, false],
      ['assembly', 6, 0, false, false],
      ['assembly', 7, 0, true, false],
      ['eol', 8, 0, false, false],
    ]);
    const at = cells(carPlant);
    expect([at['ga-wheels'], at['ga-seats']]).toEqual([[6, 5, 0], [7, 0, 0]]);
  });

  // Intent: a rework or repair station sits under the check that sends it work, since its work goes back there.
  it('puts each shop\'s repair bay under the check that rejects to it', () => {
    const at = cells(carPlant);
    for (const [check, repair] of [['inspection', 'rework'], ['paint-inspection', 'paint-repair'], ['engine-test', 'engine-repair']]) {
      expect(at[repair]).toEqual([at[check][0], at[check][1], at[check][2] + 1]);
    }
  });
});
