/* Where the floor map puts each station. */
import { describe, expect, it } from 'vitest';
import type { PlantDefinition } from '../sim';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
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

describe('the floor map\'s layout of a plant of tanks and lines', () => {
  // Intent: the plant view must look good and explain itself for the dish soap plant too, whose 34 stations do not
  // fit one row at a readable size. Its areas follow one another in bands of six columns: the nine receiving
  // stations, which do not feed one another, in rows of four beside the two of the water train; the four processing
  // stations; the packaging line's thirteen running on from the checkweigher into a second band, with the rework
  // bench under the checkweigher and the case erector just before the case packer it feeds; then cleaning,
  // wastewater and the three utilities.
  it('sets the dish soap plant out in bands no wider than the map', () => {
    expect(cells(dishSoapPlant)).toEqual({
      'unload-sles': [0, 0, 0], 'unload-labsa': [0, 1, 0], 'unload-caustic': [0, 2, 0], 'unload-capb': [0, 3, 0],
      'decant-fragrance': [0, 0, 1], 'decant-dye': [0, 1, 1], 'decant-preservative': [0, 2, 1], 'decant-citric': [0, 3, 1],
      brine: [0, 0, 2],
      'water-treatment': [0, 4, 0], 'water-loop': [0, 5, 0],
      reactor: [1, 0, 0], mixer: [1, 1, 0], transfer: [1, 2, 0], 'filler-feed': [1, 3, 0],
      unscrambler: [2, 0, 0], rinser: [2, 1, 0], filler: [2, 2, 0], labeller: [2, 3, 0], coder: [2, 4, 0], checkweigher: [2, 5, 0],
      rework: [2, 5, 1],
      vision: [3, 0, 0], 'case-erector': [3, 0, 1], 'case-packer': [3, 1, 0], 'case-sealer': [3, 2, 0], palletiser: [3, 3, 0],
      wrapper: [3, 4, 0], 'pallet-labeller': [3, 5, 0],
      cip: [4, 0, 0], wastewater: [4, 1, 0], compressor: [4, 2, 0], chiller: [4, 3, 0], 'hot-water-generator': [4, 4, 0],
    });
    expect(layoutFloor(dishSoapPlant).bands).toEqual([3, 1, 2, 2, 1]);
  });

  // Intent: the same. A line that runs on into the next band is named as continued there, so the two halves read as
  // one line.
  it('marks the second half of the packaging line as continued', () => {
    const packaging = layoutFloor(dishSoapPlant).blocks.filter(block => block.area.id === 'packaging');
    expect(packaging.map(block => [block.band, block.continued])).toEqual([[2, false], [3, true]]);
  });
});
