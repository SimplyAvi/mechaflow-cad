/* A product's part routes as part of a plant's definition: the layer keeps every route on the plant's own flow, from
 * the station that makes a part, or the delivery that brings it, to the station that fits it. The routes here are
 * real lines of the MF-1 car's parts list on the car plant's press and body shops. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { checkDefinition, partsAt, type PartRoute, type PlantDefinition } from './index';

const sideOuter: PartRoute = {
  part: 'body.side-outer', name: 'Body side outer panel', quantity: 2, source: 'make',
  steps: [{ station: 'press-outer', process: 'stamping' }], fittedAt: 'sides', join: 'spot-welded',
};
const roofPanel: PartRoute = {
  part: 'body.roof-panel', name: 'Roof panel', quantity: 1, source: 'make',
  steps: [{ station: 'press-outer', process: 'stamping' }], fittedAt: 'framing', join: 'spot-welded',
};

const plantWith = (parts: PartRoute[]): PlantDefinition => ({ ...carPlant, parts });

describe('a plant\'s part routes', () => {
  // Intent: the captain's "think of all of the car parts needed, how those parts would be manufactured and
  // assembled": a part pressed on one line and welded in the cell that line feeds, or in a cell further on, is a
  // route the plant can run.
  it('accepts a part made at one station and fitted at a station it leads to', () => {
    expect(checkDefinition(plantWith([sideOuter, roofPanel]))).toEqual([]);
  });

  // Intent: the same; a route that runs against the plant's flow, names a station it lacks or brings a bought part
  // to a station its delivery does not feed would show a way of building the car the plant cannot follow.
  it('refuses a route the plant\'s flow cannot follow', () => {
    expect(checkDefinition(plantWith([{ ...roofPanel, steps: [{ station: 'press-closures', process: 'stamping' }] }]))).toEqual([
      'Part body.roof-panel goes from press-closures to framing, which the first does not lead to.',
    ]);
    expect(checkDefinition(plantWith([{ ...sideOuter, steps: [{ station: 'press-side', process: 'stamping' }] }]))).toEqual([
      'Part body.side-outer has a step at station "press-side", which the plant does not have.',
    ]);
    const hinges: PartRoute = {
      part: 'body.hood-hinges-latch', name: 'Hood hinges and latch', quantity: 1, source: 'buy', steps: [], delivery: 'coil-floor', fittedAt: 'closures', join: 'bolted',
    };
    expect(checkDefinition(plantWith([hinges]))).toEqual(['Part body.hood-hinges-latch is delivered by coil-floor, which does not feed closures, the station that fits it.']);
    expect(checkDefinition(plantWith([sideOuter, sideOuter]))).toEqual(['Part body.side-outer has two routes.']);
  });

  // Intent: the same "how those parts would be manufactured": a step names its process, and a station that does not
  // do it, such as the hot stamping line for a panel pressed cold, would show the part made a way the plant cannot.
  it('refuses a step at a station that does not do its process', () => {
    expect(checkDefinition(plantWith([{ ...roofPanel, steps: [{ station: 'press-hot', process: 'stamping' }] }]))).toEqual([
      'Part body.roof-panel has its stamping step at press-hot, which does hot-stamping.',
    ]);
  });

  // Intent: the station faceplate names the car parts a station makes and fits; the press line makes both panels and
  // the side cell fits only the side outers.
  it('says which parts a station makes and which it fits', () => {
    const plant = plantWith([sideOuter, roofPanel]);
    expect(partsAt(plant, 'press-outer')).toEqual({ made: [sideOuter, roofPanel], fitted: [] });
    expect(partsAt(plant, 'sides')).toEqual({ made: [], fitted: [sideOuter] });
  });
});
