/* Batch making on the plant layer, shown on a lemonade plant balanced in kilograms: a vessel that makes its batch in
 * phases, each taking its own material when it starts; cooling drawn from a chiller's store; a lab sample that leaves
 * by its own route; bottles that carry what was filled into them; and a balance of every kilogram from the tanks to
 * the cases. */
import { describe, expect, it } from 'vitest';
import {
  advance, amountIn, checkDefinition, consumption, createSimulation, level, litresIn, materialBalance, perform, type PlantDefinition, type StationDef,
} from './index';

const FILL_KG = 0.5;
const BOTTLES_PER_CASE = 24;

const mixer: StationDef = {
  id: 'mixer', name: 'Mixing vessel', area: 'process', kind: 'batch-vessel', cycleSeconds: 1200,
  does: 'Charges water, doses syrup under cooling, stirs and samples one batch.',
  inputs: [{ buffer: 'water', take: 1600 }, { buffer: 'syrup', take: 400 }, { buffer: 'glycol', take: 8 }],
  output: { buffer: 'blend', make: 1999, unitName: 'Batch' },
  also: [{ name: 'Lab sample', buffer: 'lab', quantity: 1, unitName: 'Sample' }],
  emptyFirst: true,
  phases: [
    { id: 'charge', name: 'Charge water', kind: 'charge', does: 'Meters the water in.', seconds: 300, takes: [{ buffer: 'water', take: 1600 }] },
    {
      id: 'dose', name: 'Dose syrup', kind: 'dose', does: 'Doses the syrup in four parts while the jacket cools.', seconds: 600, steps: 4,
      takes: [{ buffer: 'syrup', take: 400 }, { buffer: 'glycol', take: 8 }],
    },
    { id: 'mix', name: 'Mix', kind: 'mix', does: 'Stirs until even.', seconds: 240 },
    { id: 'sample', name: 'Sample', kind: 'sample', does: 'Draws the lab sample.', seconds: 60 },
  ],
  quality: { hold: { reason: 'the lab checks its sugar content and acidity' } },
  equipment: [{ id: 'agitator', name: 'Agitator', kind: 'machine', does: 'Stirs the batch.', failureModes: [] }],
};

const drinksPlant: PlantDefinition = {
  id: 'drinks-batch-sample',
  name: 'Lemonade blending and filling',
  summary: 'Blends lemonade in batches and fills it into half-kilogram bottles, 24 to a case.',
  product: { name: 'Case of lemonade', unit: 'case', units: 'cases', measure: 'count', piece: { station: 'filler', unit: 'bottle', units: 'bottles', perUnit: BOTTLES_PER_CASE } },
  balance: 'kilogram',
  taktSeconds: 12,
  idealCycleSeconds: 12,
  shiftSeconds: 8 * 3600,
  shiftStart: { hour: 6, minute: 0 },
  areas: [{ id: 'process', name: 'Process hall', does: 'Blends and fills.' }],
  buffers: [
    { id: 'water', name: 'Treated water tank', capacity: 10000, measure: 'kilogram', kind: 'tank', area: 'process' },
    { id: 'syrup', name: 'Syrup tank', capacity: 3000, measure: 'kilogram', kind: 'tank', area: 'process', density: 1.3 },
    { id: 'glycol', name: 'Chilled glycol store', capacity: 20, measure: 'kilowatt-hour', kind: 'tank', area: 'process' },
    { id: 'blend', name: 'Mixing vessel contents', capacity: 2000, measure: 'kilogram', kind: 'tank', area: 'process' },
    { id: 'lab', name: 'Lab samples', capacity: 1000, measure: 'kilogram', kind: 'storage', area: 'process' },
    { id: 'empties', name: 'Empty bottles', capacity: 500, measure: 'count', kind: 'storage', area: 'process' },
    { id: 'filled', name: 'Filled bottle conveyor', capacity: 200, measure: 'count', kind: 'conveyor', area: 'process' },
    { id: 'checked', name: 'Checked bottle conveyor', capacity: 200, measure: 'count', kind: 'conveyor', area: 'process' },
    { id: 'rejects', name: 'Rejected bottles', capacity: 500, measure: 'count', kind: 'storage', area: 'process' },
    { id: 'rework', name: 'Rework tank', capacity: 500, measure: 'kilogram', kind: 'tank', area: 'process' },
    { id: 'scrap', name: 'Scrap bottles', capacity: 100000, measure: 'count', kind: 'storage', area: 'process' },
    { id: 'cases', name: 'Finished cases', capacity: 100000, measure: 'count', kind: 'conveyor', area: 'process' },
  ],
  sources: [
    { id: 'water-supply', name: 'Water treatment', into: 'water', quantity: 1000, unitName: 'Water' },
    { id: 'syrup-delivery', name: 'Syrup delivery', into: 'syrup', quantity: 1000, unitName: 'Syrup lot' },
    { id: 'bottle-supply', name: 'Bottle store', into: 'empties', quantity: 100, unitName: 'Empty bottle' },
  ],
  stations: [
    {
      id: 'chiller', name: 'Glycol chiller', area: 'process', kind: 'chiller', cycleSeconds: 60,
      does: 'Makes a kilowatt-hour of cooling a minute into the glycol store.',
      inputs: [],
      output: { buffer: 'glycol', make: 1, unitName: 'Cooling' },
      power: { kW: 20, basis: { text: 'Estimate: 60 kW of cooling at a coefficient of performance of 3.', estimate: true } },
      equipment: [{ id: 'compressor', name: 'Compressor', kind: 'machine', does: 'Compresses the refrigerant.', failureModes: [] }],
    },
    mixer,
    {
      id: 'filler', name: 'Bottle filler', area: 'process', kind: 'filler', cycleSeconds: 0.5,
      does: 'Fills and caps one half-kilogram bottle.',
      inputs: [{ buffer: 'blend', take: FILL_KG }, { buffer: 'empties', take: 1 }],
      output: { buffer: 'filled', make: 1, unitName: 'Bottle' },
      quality: { defectRate: 0.02, defect: 'Underfilled' },
      equipment: [{ id: 'valves', name: 'Filling valves', kind: 'machine', does: 'Fill by weight.', failureModes: [] }],
    },
    {
      id: 'checkweigher', name: 'Checkweigher', area: 'process', kind: 'checkweigher', cycleSeconds: 0.4,
      does: 'Weighs every bottle and pushes a light one off the line.',
      inputs: [{ buffer: 'filled', take: 1 }],
      output: { buffer: 'checked', make: 1, unitName: 'Bottle' },
      reject: 'rejects',
      quality: { inspects: { detection: 1, checks: 'The weight of every bottle', method: 'Weighing in motion' } },
      equipment: [{ id: 'scale', name: 'Weigh cell', kind: 'machine', does: 'Weighs in motion.', failureModes: [] }],
    },
    {
      id: 'emptier', name: 'Rework station', area: 'process', kind: 'rework', cycleSeconds: 20,
      does: 'Empties a rejected bottle into the rework tank and scraps the bottle.',
      inputs: [{ buffer: 'rejects', take: 1 }],
      output: { buffer: 'rework', make: FILL_KG, unitName: 'Rework', contents: true },
      also: [{ name: 'Emptied bottle', buffer: 'scrap', quantity: 1, unitName: 'Scrap bottle' }],
      equipment: [{ id: 'funnel', name: 'Draining rack', kind: 'machine', does: 'Drains bottles.', failureModes: [] }],
    },
    {
      id: 'packer', name: 'Case packer', area: 'process', kind: 'case-packer', cycleSeconds: 6,
      does: 'Packs 24 bottles into a case.',
      inputs: [{ buffer: 'checked', take: BOTTLES_PER_CASE }],
      output: { buffer: 'cases', make: 1, unitName: 'Case' },
      equipment: [{ id: 'head', name: 'Pick head', kind: 'machine', does: 'Lifts a layer of bottles.', failureModes: [] }],
    },
  ],
  sinks: ['cases'],
  people: [
    { id: 'ana', name: 'Ana Ruiz', role: 'operator' },
    { id: 'ben', name: 'Ben Okafor', role: 'quality' },
  ],
};

const firstBatch = (sim: ReturnType<typeof createSimulation>) => sim.batches[0];

describe('a batch made in phases', () => {
  // Intent: recipes and phases in the ISA-88 sense: a batch moves through its
  // phases in order, and each phase takes its own material when it starts, not when the batch starts.
  it('takes each phase\'s material when that phase starts and records when each phase ran', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    advance(sim, 299);
    // 10,000 kg less the 1,600 kg charge leaves room for one 1,000 kg top-up; the syrup has not been touched yet.
    expect(level(sim, 'water')).toBe(9400);
    expect(level(sim, 'syrup')).toBe(3000);
    advance(sim, 451);
    // Two of the four 100 kg syrup doses are in: one at 300 s, one at 450 s.
    expect(level(sim, 'syrup')).toBe(2800);
    advance(sim, 1201);
    expect(firstBatch(sim)).toMatchObject({ id: 'mixer-0001', station: 'mixer', number: 1, startedAt: 0, endedAt: 1200, made: 'Batch 0001' });
    expect(firstBatch(sim).phases.map(phase => [phase.id, phase.startedAt, phase.endedAt])).toEqual([
      ['charge', 0, 300], ['dose', 300, 900], ['mix', 900, 1140], ['sample', 1140, 1200],
    ]);
    expect(firstBatch(sim).phases[1].took).toEqual({ syrup: 400, glycol: 8 });
  });

  // Intent: a batch vessel has a quality hold, and each batch loss follows a named route; the
  // sample the release waits on goes to the lab while the batch itself stays held.
  it('sends the lab sample on its way while the batch waits for its release', () => {
    const sim = createSimulation(drinksPlant, { seed: 3, simulated: ['operator'] });
    advance(sim, 1201);
    expect(sim.stations.mixer.status).toBe('held');
    expect(level(sim, 'lab')).toBe(1);
    expect(level(sim, 'blend')).toBe(0);
    expect(perform(sim, 'ben', 'release-hold', { station: 'mixer' }).ok).toBe(true);
    expect(level(sim, 'blend')).toBeCloseTo(1999 - FILL_KG, 6);
  });

  // Intent: stations draw on shared utilities, so that losing a utility stops the stations
  // that need it. With the chiller paused the syrup dose waits, with the water already in the vessel.
  it('holds a phase that needs cooling until the chiller has made it', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    expect(perform(sim, 'ana', 'pause', { station: 'chiller' }).ok).toBe(true);
    advance(sim, 400);
    expect(sim.stations.mixer.status).toBe('starved');
    expect(sim.stations.mixer.waitingSince).toBe(300);
    expect(level(sim, 'syrup')).toBe(3000);
    advance(sim, 500);
    expect(perform(sim, 'ana', 'resume', { station: 'chiller' }).ok).toBe(true);
    advance(sim, 700);
    // The chiller finishes the minute it was paused in at 560 s and a second kilowatt-hour at 620 s: the first
    // dose needs two.
    expect(firstBatch(sim).phases[1]).toMatchObject({ startedAt: 620, waited: 320 });
    expect(level(sim, 'syrup')).toBe(2900);
  });

  // Intent: a vessel that makes its batch in place cannot start the next one on top of it.
  // The filler empties the 1,999 kg batch in 3,998 fills of half a second from its release at 1,800 s.
  it('starts the next batch only when the vessel has been emptied', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    advance(sim, 3798);
    expect(sim.batches).toHaveLength(1);
    advance(sim, 3799);
    expect(sim.batches).toHaveLength(2);
    expect(sim.batches[1].startedAt).toBe(3798.5);
  });
});

describe('a plant that balances its material', () => {
  // Intent: mass is conserved from raw materials to packed product. Every kilogram the sources put in
  // is in a tank, in a station, in a bottle on a conveyor, in the lab, in the rework tank or shipped in a case.
  it('accounts for every kilogram after two hours of blending, filling, rejecting and packing', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    advance(sim, 2 * 3600);
    const balance = materialBalance(sim)!;
    expect(balance.measure).toBe('kilogram');
    expect(balance.suppliedTotal).toBeGreaterThan(13000);
    expect(balance.unaccounted).toBeCloseTo(0, 6);
    expect(balance.shipped).toBeCloseTo(sim.finished.length * BOTTLES_PER_CASE * FILL_KG, 6);
    expect(sim.finished.length).toBeGreaterThan(100);
  });

  // Intent: a rejected bottle returns its real contents, and sold units are counted: a case
  // holds 24 bottles, and each emptied reject gives its half kilogram to the rework tank.
  it('counts bottles through cases and returns each rejected bottle\'s contents to the rework tank', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    advance(sim, 2 * 3600);
    const emptied = sim.stations.emptier.made;
    expect(emptied).toBeGreaterThan(10);
    expect(level(sim, 'scrap')).toBe(emptied);
    expect(level(sim, 'rework')).toBeCloseTo(emptied * FILL_KG, 6);
    expect(sim.finished[0].unit.pieces).toBe(BOTTLES_PER_CASE);
    expect(sim.finished[0].unit.content).toBeCloseTo(BOTTLES_PER_CASE * FILL_KG, 9);
    // Every bottle the filler made is on a conveyor, in a machine, rejected, or in a case.
    const filler = sim.stations.filler;
    const inMachines = ['filler', 'checkweigher', 'packer', 'emptier'].reduce((sum, id) =>
      sum + [...(sim.stations[id].current ?? []), ...sim.stations[id].out.map(item => item.unit)].reduce((pieces, unit) => pieces + (unit.pieces ?? 0), 0), 0);
    const cased = sim.finished.length * BOTTLES_PER_CASE;
    expect(filler.made).toBe(level(sim, 'filled') + level(sim, 'checked') + level(sim, 'rejects') + emptied + inMachines + cased);
  });

  // Intent: each loss follows a named route, with mass conserved: what a station sends aside
  // comes off what its counted units carry. A filler that drips 5 g a bottle takes 505 g and puts 500 g in the bottle.
  it('takes what a filler drips off what each bottle carries', () => {
    const dripping: PlantDefinition = {
      ...drinksPlant,
      buffers: [...drinksPlant.buffers, { id: 'drips', name: 'Drip tray', capacity: 100, measure: 'kilogram', kind: 'storage', area: 'process' }],
      stations: drinksPlant.stations.map(station => (station.id === 'filler'
        ? { ...station, inputs: [{ buffer: 'blend', take: 0.505 }, { buffer: 'empties', take: 1 }], also: [{ name: 'Drips', buffer: 'drips', quantity: 0.005, unitName: 'Drips' }] }
        : station)),
    };
    expect(checkDefinition(dripping)).toEqual([]);
    const sim = createSimulation(dripping, { seed: 3 });
    advance(sim, 2400);
    const filled = sim.stations.filler.made;
    expect(filled).toBeGreaterThan(1000);
    expect(level(sim, 'drips')).toBeCloseTo(0.005 * filled, 9);
    expect(sim.finished[0].unit.content).toBeCloseTo(BOTTLES_PER_CASE * FILL_KG, 9);
    expect(materialBalance(sim)!.unaccounted).toBeCloseTo(0, 6);
  });

  // Intent: a definition that would make or lose material is refused before it runs (mass conserved). Forgetting the
  // 1 kg lab sample makes the vessel send out a kilogram more than it takes.
  it('refuses a station whose takes and makes do not add up', () => {
    const wrong: PlantDefinition = {
      ...drinksPlant,
      stations: drinksPlant.stations.map(station => (station.id === 'mixer' ? { ...mixer, output: { ...mixer.output, make: 2000 } } : station)),
    };
    expect(checkDefinition(wrong)).toEqual(['Station mixer takes 2000 kg and sends out 2001 kg: the difference has no route.']);
    expect(checkDefinition(drinksPlant)).toEqual([]);
  });

  // Intent: mass conserved, for a vessel that waits for its clean-in-place: the token that says
  // the vessel is clean is counted but carries no material, so the vessel's kilograms are still checked.
  it('checks a vessel that also takes a counted token, such as one for a cleaned vessel', () => {
    const tokened: StationDef = {
      ...mixer,
      inputs: [{ buffer: 'ready', take: 1 }, ...mixer.inputs],
      output: { ...mixer.output, make: 2000 },
      phases: mixer.phases!.map(phase => (phase.id === 'charge' ? { ...phase, takes: [{ buffer: 'ready', take: 1 }, ...phase.takes!] } : phase)),
    };
    const wrong: PlantDefinition = {
      ...drinksPlant,
      buffers: [...drinksPlant.buffers, { id: 'ready', name: 'Vessel cleaned and ready', capacity: 1, measure: 'count', kind: 'storage', area: 'process', initial: 1 }],
      stations: drinksPlant.stations.map(station => (station.id === 'mixer' ? tokened : station)),
    };
    expect(checkDefinition(wrong)).toEqual(['Station mixer takes 2000 kg and sends out 2001 kg: the difference has no route.']);
  });

  // Intent: phases are the station's whole cycle; a recipe whose phases dose less than the station's inputs is refused.
  it('refuses phases that do not add up to the station\'s inputs and cycle', () => {
    const short: StationDef = { ...mixer, phases: mixer.phases!.map(phase => (phase.id === 'dose' ? { ...phase, seconds: 500, takes: [{ buffer: 'syrup', take: 300 }, { buffer: 'glycol', take: 8 }] } : phase)) };
    const wrong: PlantDefinition = { ...drinksPlant, stations: drinksPlant.stations.map(station => (station.id === 'mixer' ? short : station)) };
    expect(checkDefinition(wrong)).toEqual([
      'Station mixer: its phases take 1100 s, its cycle 1200 s.',
      'Station mixer: its phases take 300 from syrup, its inputs 400.',
    ]);
  });
});

describe('a check that sees one thing', () => {
  const checking = (finds: string[]): PlantDefinition => ({
    ...drinksPlant,
    stations: drinksPlant.stations.map(station => (station.id === 'checkweigher'
      ? { ...station, quality: { inspects: { detection: 1, checks: 'One thing about every bottle', method: 'In motion', finds } } }
      : station)),
  });

  // Intent: a line checks weight with a checkweigher and cap, label and code with a camera: a check
  // finds only the faults it can see. The filler here underfills one bottle in fifty.
  it('rejects only the defects it names and lets the others pass', () => {
    const weighing = createSimulation(checking(['Underfilled']), { seed: 3 });
    advance(weighing, 2 * 3600);
    expect(weighing.stations.checkweigher.rejected).toBeGreaterThan(10);
    expect(weighing.finished.every(item => item.good)).toBe(true);

    const looking = createSimulation(checking(['Crooked label']), { seed: 3 });
    advance(looking, 2 * 3600);
    expect(looking.stations.filler.madeBad).toBeGreaterThan(10);
    expect(looking.stations.checkweigher.rejected).toBe(0);
    expect(looking.finished.some(item => !item.good)).toBe(true);
  });
});

describe('what a plant uses', () => {
  // Intent: energy and water are metered per station. At 590 s the chiller has worked 590 s at 20 kW,
  // and the vessel has drawn two of its four 2 kWh doses of cooling, at 300 s and 450 s.
  it('meters what each station took and the electricity its drive drew', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    advance(sim, 590);
    const used = consumption(sim);
    expect(used.byBuffer.glycol).toBe(4);
    expect(used.byBuffer.water).toBe(1600);
    expect(used.electricity).toEqual([{ station: 'chiller', name: 'Glycol chiller', kWh: (20 * 590) / 3600 }]);
  });

  // Intent: a density on a material, so a tank in kilograms also shows litres.
  it('shows a tank in kilograms in litres too when it knows its density', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    expect(litresIn(sim, 'syrup')).toEqual({ litres: 3000 / 1.3, capacityLitres: 3000 / 1.3 });
    expect(litresIn(sim, 'water')).toBeNull();
  });

  // Intent: a line the layer writes about a tank's contents carries the unit that tank is measured in, not one
  // fixed unit: kilograms for the syrup, kilowatt-hours for the glycol store, and a bare number for counted bottles.
  it('says a quantity in the unit its buffer is measured in', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    expect(amountIn(sim, 'syrup', 1200)).toBe('1,200 kg');
    expect(amountIn(sim, 'glycol', 5)).toBe('5 kWh');
    expect(amountIn(sim, 'empties', 40)).toBe('40');
  });
});
