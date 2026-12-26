/* Where the floor map puts each station. */
import { describe, expect, it } from 'vitest';
import type { PlantDefinition } from '../sim';
import { carPlant } from '../plants/car';
import { layoutFloor } from './layout';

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
});
