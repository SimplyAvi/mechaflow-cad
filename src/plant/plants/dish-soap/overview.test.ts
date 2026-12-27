/* The dish soap plant's overview half way through a shift from seed 1 with the whole crew simulated: bottles against
 * the plan, the machines that lost time, the store, and energy and water for each tonne shipped. */
import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createSimulation, plantFigures, plantOverview, sees, type Overview, type PlantDefinition, type Simulation } from '../../sim';
import { dishSoapPlant } from './index';

const HALF_SHIFT = 6 * 3600;
/** 108 cases of twelve bottles, each bottle 520 g. */
const BOTTLES_PER_PALLET = 1296;
const PALLET_KG = 673.92;

describe('the dish soap plant\'s overview at 12:00', () => {
  let sim: Simulation;
  let overview: Overview;
  beforeAll(() => {
    sim = createSimulation(dishSoapPlant, { seed: 1 });
    advance(sim, HALF_SHIFT);
    overview = plantOverview(sim);
  }, 30_000);

  // Intent: requirement 8, output against plan. The plan is three 19,125-bottle batches in twelve hours, so 28,687
  // bottles by 12:00; the filler has made 26,627, and the 19 pallets that have left hold 1,296 bottles each.
  it('counts the bottles made and shipped against the bottles planned by now', () => {
    expect(overview.pieces).toEqual({ unit: 'bottle', units: 'bottles', made: 26627, shipped: 19 * BOTTLES_PER_PALLET, planned: 28687 });
    expect(overview.pieces!.made).toBe(sim.stations.filler.made);
    expect(overview.figures.finished).toBe(19);
    expect(overview.shipped).toBeCloseTo(19 * PALLET_KG, 6);
    expect(overview.batches).toEqual({ started: 1, held: 0, released: 1, reworked: 0, rejected: 0 });
  });

  // Intent: requirement 8, downtime by cause and machine. By 12:00 the filler feed pump has stood 2 h 14 min for
  // planned maintenance, the mixer 66 min in cleaning after its first batch, and the transfer 49 min with the
  // batch held for its test; no machine is listed for waiting on its neighbours.
  it('ranks the machines by the time each lost for a reason of its own', () => {
    expect(overview.machines.slice(0, 3).map(machine => [machine.name, machine.seconds, machine.causes[0].cause])).toEqual([
      ['P-361 feed to the filler', 8020, 'planned-maintenance'],
      ['M-321 main mixer', 3960, 'cleaning'],
      ['P-322 transfer to holding', 2940, 'quality-hold'],
    ]);
    expect(overview.machines.flatMap(machine => machine.causes.map(item => item.cause))).not.toContain('starved');
    expect(overview.machines.flatMap(machine => machine.causes.map(item => item.cause))).not.toContain('blocked');
  });

  // Intent: requirement 8, spare parts. Work on a pump has taken one of the two bearing and seal sets, which leaves the
  // store at its reorder level of one with two on order.
  it('shows the bearing set at its reorder level with more on order', () => {
    expect(overview.spares.filter(spare => spare.low).map(spare => [spare.name, spare.stock, spare.reorderAt, spare.onOrder])).toEqual([['Bearing and seal set', 1, 1, 2]]);
  });

  // Intent: requirement 8, energy and water, and the design's aspect 26, energy and water per tonne. The water train
  // takes 100 kg of mains water a minute it runs, 265 minutes by 12:00, and rejects 25 kg of each 100 to the sewer:
  // 6,625 kg. The wastewater plant has passed 71 lots of 100 kg, which makes 13,725 kg to the sewer. Each meter's
  // per-tonne figure is its reading over the 12.80448 t on the 19 pallets shipped.
  it('meters electricity, mains water, water to the sewer and gas, each for a tonne shipped', () => {
    const meters = Object.fromEntries(overview.meters.map(meter => [meter.name, meter]));
    expect(Object.keys(meters)).toEqual(['Electricity', 'Mains water', 'Water to the sewer', 'Natural gas']);
    expect(meters['Mains water'].quantity).toBe(26500);
    expect(meters['Water to the sewer'].quantity).toBe(265 * 25 + 71 * 100);
    expect(meters.Electricity.quantity).toBeCloseTo(531.09, 2);
    expect(meters['Natural gas'].quantity).toBeCloseTo(222.22, 2);
    expect(overview.meters.map(meter => [meter.name, Math.round(meter.perTonne! * 100) / 100])).toEqual([
      ['Electricity', 41.48], ['Mains water', 2069.59], ['Water to the sewer', 1071.89], ['Natural gas', 17.36],
    ]);
  });

  // Intent: requirement 5, each role sees only its own part: the supervisor reads the overview, and so does the
  // engineer who improves the plant; an operator, a technician, an inspector and the administrator do not.
  it('is for the shift supervisor and the plant engineer only', () => {
    expect(dishSoapPlant.people.filter(person => sees(person.role, 'overview')).map(person => person.name)).toEqual(['Owen Clarke', 'Lucía Ferrer']);
  });
});

describe('the dish soap plant\'s quality figure', () => {
  // Intent: requirement 8, OEE quality is the good count over the total count, and the plant sells bottles: a bottle
  // with a code nobody can read spoils that bottle, not the 1,296 on its pallet. With the coder printing one bad code
  // in fifty and the cameras blind to codes, about one bottle in fifty leaves bad and nearly every pallet carries one.
  it('counts good bottles over all bottles, so one bad bottle does not spoil its pallet', () => {
    const coder = dishSoapPlant.stations.find(station => station.id === 'coder')!;
    const blind: PlantDefinition = {
      ...dishSoapPlant,
      stations: dishSoapPlant.stations.map(station => {
        if (station.id === 'coder') return { ...station, quality: { ...station.quality!, defectRate: 0.02 } };
        if (station.id !== 'vision') return station;
        const inspects = station.quality!.inspects!;
        return { ...station, quality: { ...station.quality!, inspects: { ...inspects, finds: inspects.finds!.filter(name => name !== coder.quality!.defect) } } };
      }),
    };
    const sim = createSimulation(blind, { seed: 1 });
    advance(sim, HALF_SHIFT);
    const figures = plantFigures(sim);
    expect(figures.finished).toBeGreaterThan(10);
    expect(figures.pieces).toBe(figures.finished * BOTTLES_PER_PALLET);
    expect(figures.good / figures.finished).toBeLessThan(0.1);
    expect(figures.quality).toBeGreaterThan(0.97);
    expect(figures.quality).toBeLessThan(0.99);
    const defects = sim.finished.flatMap(item => item.unit.defects);
    const badCodes = defects.filter(defect => defect.name === coder.quality!.defect).length;
    expect(figures.pieces - figures.firstPassPieces).toBeGreaterThanOrEqual(badCodes);
    expect(figures.pieces - figures.firstPassPieces).toBeLessThanOrEqual(defects.length);
    expect(figures.quality).toBeCloseTo(figures.firstPassPieces / figures.pieces, 12);
  }, 30_000);
});
