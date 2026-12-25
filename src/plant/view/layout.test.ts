/* Where the floor map puts each station: the car plant it was first drawn for, and a plant wider than a screen. */
import { describe, expect, it } from 'vitest';
import type { PlantDefinition } from '../sim';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { layoutFloor } from './layout';

/** Each station's band, column and row. */
const cells = (def: PlantDefinition): Record<string, number[]> =>
  Object.fromEntries(layoutFloor(def).placed.map(item => [item.station.id, [item.band, item.column, item.row]]));

describe('the floor map\'s layout', () => {
  // Intent: the shared layer keeps its existing behaviour when a plant adds to it. The car plant's map stays one
  // band of six columns: the two press lines one above the other, the body line after them, and the rework bay
  // under the inspection that rejects to it.
  it('keeps the car plant in one band, its rework bay under the inspection', () => {
    expect(cells(carPlant)).toEqual({
      'press-outer': [0, 0, 0], 'press-floor': [0, 0, 1],
      sides: [0, 1, 0], underbody: [0, 1, 1],
      framing: [0, 2, 0], respot: [0, 3, 0], closures: [0, 4, 0], inspection: [0, 5, 0], rework: [0, 5, 1],
    });
    expect(layoutFloor(carPlant).bands).toEqual([2]);
  });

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
