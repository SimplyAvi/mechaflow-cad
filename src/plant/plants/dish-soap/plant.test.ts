/* The dish soap plant on the shared plant layer: every kilogram accounted for over a shift, the same seed giving the
 * same run, a batch moving through its phases to a pallet, bottles, cases and pallets counted, and the utilities and
 * the cleaning the process draws on. Expected values are the design's own (docs/dish-soap-plant.md), typed here. */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  advance, checkDefinition, consumption, createSimulation, level, materialBalance, perform, ROLES, runUntil, type BatchRecord, type PlantDefinition, type RoleId,
  type Simulation, type Unit,
} from '../../sim';
import { plantById, plants } from '../index';
import { dishSoapPlant } from './index';

const SHIFT = 12 * 3600;
const FILL_KG = 0.52;
/** 108 cases of twelve 520 g bottles. */
const PALLET_KG = 673.92;

/** The plant with other opening stock, such as empty holding tanks after a full clean-down. */
const startingWith = (levels: Record<string, number>, plant: PlantDefinition = dishSoapPlant): PlantDefinition => ({
  ...plant,
  buffers: plant.buffers.map(buffer => (buffer.id in levels ? { ...buffer, initial: levels[buffer.id] } : buffer)),
});

/** The plant with machines that make no bad bottle, so its counts are exact. */
const faultless = (plant: PlantDefinition): PlantDefinition => ({
  ...plant,
  stations: plant.stations.map(station => (station.quality?.defectRate ? { ...station, quality: { ...station.quality, defectRate: 0 } } : station)),
});

/** The plant whose batches always test in spec, so the shift keeps the throughput the recipe's plan is written for. */
const inSpec = (plant: PlantDefinition): PlantDefinition => ({
  ...plant,
  assurance: { ...plant.assurance!, batch: { ...plant.assurance!.batch!, checks: plant.assurance!.batch!.checks.map(check => ({ ...check, sd: 0 })) } },
});

/** The plant with machines that neither wear nor break, which is the plant the recipe's plan is written for. */
const sound = (plant: PlantDefinition): PlantDefinition => inSpec({
  ...plant,
  disturbances: [],
  stations: plant.stations.map(station => ({
    ...station,
    equipment: station.equipment.map(equipment => ({ ...equipment, signals: [], failureModes: [], tasks: [] })),
  })),
});

const everyoneBut = (role: RoleId): RoleId[] => ROLES.filter(other => other !== role);

const batchesOf = (sim: Simulation, station: string): BatchRecord[] => sim.batches.filter(batch => batch.station === station);
const phaseTimes = (batch: BatchRecord): Array<[string, number | null, number | null]> => batch.phases.map(phase => [phase.id, phase.startedAt, phase.endedAt]);
const phase = (batch: BatchRecord, id: string) => batch.phases.find(candidate => candidate.id === id)!;

const pieces = (units: Unit[]): number => units.reduce((sum, unit) => sum + (unit.pieces ?? 0), 0);
/** The units of the cycle a station has under way. */
const working = (sim: Simulation, station: string): Unit[] => sim.stations[station].current ?? [];
/** The units a station has made that wait for room, all of them or those bound for one buffer. */
const leaving = (sim: Simulation, station: string, to?: string): Unit[] =>
  sim.stations[station].out.filter(item => to === undefined || item.to === to).map(item => item.unit);
/** Sold pieces a station holds, at work and waiting to leave. */
const piecesAt = (sim: Simulation, station: string): number => pieces(working(sim, station)) + pieces(leaving(sim, station));

/** Checks that every bottle the filler made is rejected, on the line or in a case of twelve, every case on the line
 * or on a pallet of 108, and every pallet on the line or finished. */
function expectEveryBottleCounted(day: Simulation): void {
  const made = (id: string): number => day.stations[id].made;
  const rejected = day.stations.checkweigher.rejected + day.stations.vision.rejected;
  const bottlesOnTheLine = pieces(leaving(day, 'filler'))
    + ['acc-labeller', 'labelled', 'coded', 'weighed', 'acc-packer'].reduce((sum, id) => sum + level(day, id), 0)
    + piecesAt(day, 'labeller') + piecesAt(day, 'coder')
    + pieces(working(day, 'checkweigher')) + pieces(leaving(day, 'checkweigher', 'weighed'))
    + pieces(working(day, 'vision')) + pieces(leaving(day, 'vision', 'acc-packer'))
    + pieces(working(day, 'case-packer'));
  expect(made('filler')).toBe(bottlesOnTheLine + rejected + 12 * made('case-packer'));
  const rejectsWaiting = leaving(day, 'checkweigher', 'rejects').length + leaving(day, 'vision', 'rejects').length + level(day, 'rejects') + working(day, 'rework').length;
  expect(rejected).toBe(rejectsWaiting + made('rework'));

  const casesOnTheLine = pieces(leaving(day, 'case-packer')) / 12 + level(day, 'packed-cases') + piecesAt(day, 'case-sealer') / 12 + level(day, 'case-conveyor')
    + pieces(working(day, 'palletiser')) / 12;
  expect(made('case-packer')).toBe(casesOnTheLine + 108 * made('palletiser'));
  const palletsOnTheLine = pieces(leaving(day, 'palletiser')) / 1296 + level(day, 'pallets-to-wrap') + piecesAt(day, 'wrapper') / 1296 + level(day, 'wrapped')
    + piecesAt(day, 'pallet-labeller') / 1296;
  expect(made('palletiser')).toBe(palletsOnTheLine + day.finished.length);
  expect(day.finished.every(item => item.unit.pieces === 1296)).toBe(true);
}

describe('the dish soap plant', () => {
  // Intent: the plant is registered like the layer's other plants, under the id dish-soap.
  it('is one of the plants the plant view lists, and a definition the layer accepts', () => {
    expect(plantById('dish-soap')).toBe(dishSoapPlant);
    expect(plants.map(plant => plant.id)).toEqual(['car', 'dish-soap']);
    expect(checkDefinition(dishSoapPlant)).toEqual([]);
  });
});

describe('the receiving bay\'s pumps', () => {
  // Intent: THIS STEP, a plant a plant engineer would build: acid and caustic never pass through one pump, and no
  // ingredient carries into another's tank, so each material's route has its own pump, lettered as its coupling is.
  it('gives each material its own unloading pump and drum pump', () => {
    const pumps = (prefix: string) => dishSoapPlant.stations.filter(station => station.id.startsWith(prefix)).map(station => [station.name, station.equipment.find(item => item.kind === 'pump')!.name]);
    expect(pumps('unload-')).toEqual([
      ['U-101 unloading SLES', 'P-101A unloading pump'],
      ['U-101 unloading LABSA', 'P-101B unloading pump'],
      ['U-101 unloading caustic soda', 'P-101C unloading pump'],
      ['U-101 unloading CAPB', 'P-101D unloading pump'],
    ]);
    expect(pumps('decant-').map(([, pump]) => pump)).toEqual(['P-115A drum pump', 'P-115B drum pump', 'P-115C drum pump', 'P-115D drum pump']);
  });
});

describe('a twelve-hour shift', () => {
  let day: Simulation;
  // A shift takes a few seconds to simulate and more on a busy machine, so the hook gets a test's time limit in
  // place of a hook's ten seconds.
  beforeAll(() => {
    day = createSimulation(sound(dishSoapPlant), { seed: 1 });
    advance(day, SHIFT);
  }, 30_000);

  // Intent: mass is conserved from raw materials to pallets over a simulated shift. Under a gram may be rounding; a
  // station that made or lost material would show as kilograms.
  it('accounts for every kilogram delivered or in stock at the start', () => {
    const balance = materialBalance(day)!;
    expect(balance.measure).toBe('kilogram');
    expect(Math.abs(balance.unaccounted)).toBeLessThan(0.001);
    // Opening stock alone is over 170 t; the shift adds deliveries, mains water and salt.
    expect(balance.suppliedTotal).toBeGreaterThan(170000);
    expect(balance.shipped).toBeCloseTo(day.finished.length * PALLET_KG, 6);
    // The plan is three batches a shift, 44 pallets and a part.
    expect(day.finished.length).toBeGreaterThanOrEqual(44);
  });

  // Intent: the design's "Out of the batch" table: each loss leaves by a named route. Three batches are sampled,
  // filtered and cleaned after in a shift (the mixer makes one every 221 minutes).
  it('sends each loss down its own route in the quantity the mass balance plans', () => {
    expect(batchesOf(day, 'mixer').filter(batch => batch.endedAt !== null)).toHaveLength(3);
    expect(level(day, 'qc-lab')).toBe(9);
    expect(level(day, 'retained')).toBe(6);
    expect(level(day, 'filter-waste')).toBe(15);
    expect(consumption(day).byBuffer.residue).toBe(90);
    // The rework tank holds 0.1 kg of purge for each part fed to the filler and 520 g for each bottle emptied.
    expect(day.stations.rework.made).toBeGreaterThan(0);
    expect(level(day, 'tk-363')).toBeCloseTo(0.1 * day.stations['filler-feed'].made + FILL_KG * day.stations.rework.made, 6);
    expect(level(day, 'scrap')).toBe(day.stations.rework.made);
    // The sewer has the reverse osmosis reject, 25 kg of every 100 kg of mains water, and what the wastewater plant passed.
    expect(level(day, 'sewer')).toBe(25 * day.stations['water-treatment'].made + 100 * day.stations.wastewater.made);
  });

  // Intent: the simulation is deterministic from a seed: the same seed gives the same run.
  it('replays exactly from the same seed', () => {
    const again = createSimulation(sound(dishSoapPlant), { seed: 1 });
    advance(again, SHIFT);
    expect(again.log).toEqual(day.log);
    expect(again.batches).toEqual(day.batches);
    expect(again.finished).toEqual(day.finished);
    expect(dishSoapPlant.buffers.map(buffer => level(again, buffer.id))).toEqual(dishSoapPlant.buffers.map(buffer => level(day, buffer.id)));
    expect(dishSoapPlant.stations.map(station => again.stations[station.id].made)).toEqual(dishSoapPlant.stations.map(station => day.stations[station.id].made));
  });

  // Intent: a run's chance comes from its seed alone: another seed rejects other bottles, while the recipe makes the
  // same batches.
  it('rejects other bottles from another seed, and makes the same batches', () => {
    const other = createSimulation(sound(dishSoapPlant), { seed: 2 });
    advance(other, SHIFT);
    const rejects = (sim: Simulation): string[] => sim.log.filter(entry => entry.kind === 'reject').map(entry => entry.text);
    expect(rejects(day).length).toBeGreaterThan(0);
    expect(rejects(other)).not.toEqual(rejects(day));
    expect(batchesOf(other, 'mixer')).toEqual(batchesOf(day, 'mixer'));
  });

  // Intent: bottles and cases are counted. Every bottle the filler made is rejected, on the line, or in a case of
  // twelve; every case is on the line or on a pallet of 108.
  it('counts every filled bottle into a case, a pallet or the reject bin', () => {
    // Three batches of 19,125 bottles are planned for the shift.
    expect(day.stations.filler.made).toBeGreaterThan(57375);
    expectEveryBottleCounted(day);
  });
});

// Intent (this step, requirement 3): machines wear and break down on the shared layer. A stop must not make or lose
// material: a machine frozen mid-cycle keeps what it holds, so the same balances close on the shift with its
// failures, which makes fewer pallets than the 44 planned.
describe('a twelve-hour shift with its failures', () => {
  let day: Simulation;
  beforeAll(() => {
    day = createSimulation(inSpec(dishSoapPlant), { seed: 1 });
    advance(day, SHIFT);
  }, 30_000);

  it('still accounts for every kilogram and every bottle, and stops machines for repair', () => {
    const balance = materialBalance(day)!;
    expect(Math.abs(balance.unaccounted)).toBeLessThan(0.001);
    expect(balance.shipped).toBeCloseTo(day.finished.length * PALLET_KG, 6);
    expectEveryBottleCounted(day);
    expect(day.workOrders.filter(order => order.closedAt !== null).length).toBeGreaterThan(0);
    expect(day.finished.length).toBeLessThan(44);
  });

  it('replays exactly from the same seed', () => {
    const again = createSimulation(inSpec(dishSoapPlant), { seed: 1 });
    advance(again, SHIFT);
    expect(again.log).toEqual(day.log);
    expect(again.alarms).toEqual(day.alarms);
    expect(again.workOrders).toEqual(day.workOrders);
  });
});

describe('one batch from the mixer to a pallet', () => {
  const emptyHolding = startingWith({ holding: 0 });

  // Intent: a batch moves through its phases, the design's process steps 6 to 17: each phase runs in order for its
  // own time and takes the recipe's quantity. The mixer uses the premix in stock; the reactor makes the next one once
  // the mixer has taken it, at 44 minutes.
  it('runs the premix and the batch through their phases in order, each taking what the recipe says', () => {
    const sim = createSimulation(emptyHolding, { seed: 1 });
    advance(sim, 9300);
    const [premix] = batchesOf(sim, 'reactor');
    expect(phaseTimes(premix)).toEqual([
      ['charge-water', 2640, 3240], ['charge-caustic', 3240, 3540], ['dose-acid', 3540, 5820], ['check-hold', 5820, 6720],
    ]);
    expect(phase(premix, 'charge-water').took['pw-loop']).toBeCloseTo(2000, 6);
    expect(phase(premix, 'charge-caustic').took['tk-113']).toBeCloseTo(318, 6);
    expect(phase(premix, 'dose-acid').took['tk-112']).toBeCloseTo(1200, 6);
    expect(phase(premix, 'dose-acid').took.glycol).toBeCloseTo(62.2, 6);
    expect(premix.made).toBe('Premix 0002');
    expect(level(sim, 'r-311')).toBe(3518);

    const [batch] = batchesOf(sim, 'mixer');
    expect(batch).toMatchObject({ id: 'mixer-0001', startedAt: 0, endedAt: 9300, made: 'Batch 0001' });
    expect(phaseTimes(batch)).toEqual([
      ['prepare', 0, 60], ['charge-water', 60, 1560], ['transfer-premix', 1560, 2760], ['add-sles', 2760, 4560], ['add-betaine', 4560, 4860],
      ['cool', 4860, 5940], ['add-minors', 5940, 6300], ['set-ph', 6300, 6600], ['thicken', 6600, 8400], ['sample', 8400, 9300],
    ]);
    const took = Object.assign({}, ...batch.phases.map(item => item.took)) as Record<string, number>;
    const expected: Record<string, number> = {
      'mixer-clean': 1, 'pw-loop': 4322, 'hot-water': 60, 'r-311': 3518, 'tk-111': 1200, 'tk-114': 500, glycol: 30, 'tk-123': 10, 'tk-121': 30, 'tk-122': 10,
      'tk-124': 10, 'tk-131': 400,
    };
    expect(Object.keys(took).sort()).toEqual(Object.keys(expected).sort());
    for (const [buffer, quantity] of Object.entries(expected)) expect(took[buffer]).toBeCloseTo(quantity, 6);
    expect(batch.phases.every(item => item.waited === 0)).toBe(true);
    // 10,000 kg less the 3 kg and 2 kg samples, and less the first of the 30 parts P-322 pumps the batch on in,
    // which it takes the moment the batch is done.
    expect(level(sim, 'm-321')).toBeCloseTo(9995 - 9995 / 30, 6);
  });

  // Intent: a batch goes through its quality hold, the filter, holding, filling and packing to a pallet, and by the
  // design's roles quality alone releases it. Until then it waits in its holding tank and the filler gets none of it.
  it('holds the filtered batch until quality releases it, then fills and packs it onto a pallet', () => {
    // A batch that is exactly on target in every test, so this journey is about the steps and not about a failed result.
    const onTarget: PlantDefinition = {
      ...emptyHolding,
      assurance: { ...emptyHolding.assurance!, batch: { ...emptyHolding.assurance!.batch!, checks: emptyHolding.assurance!.batch!.checks.map(check => ({ ...check, sd: 0 })) } },
    };
    const sim = createSimulation(onTarget, { seed: 1, simulated: everyoneBut('quality') });
    advance(sim, 11100);
    expect(batchesOf(sim, 'transfer')[0]).toMatchObject({ startedAt: 9300, endedAt: 11100, made: 'Batch 0001' });
    expect(sim.stations.transfer.status).toBe('held');
    expect(level(sim, 'qc-lab')).toBe(3);
    expect(level(sim, 'retained')).toBe(2);
    expect(level(sim, 'filter-waste')).toBe(5);
    advance(sim, 14000);
    expect(sim.stations.transfer.status).toBe('held');
    expect(level(sim, 'holding')).toBe(0);
    expect(sim.stations.filler.made).toBe(0);

    expect(perform(sim, 'ines', 'release-hold', { station: 'transfer' }).ok).toBe(false);
    expect(sim.stations.transfer.status).toBe('held');
    // Quality samples the batch, waits for the laboratory and enters its results before the batch can be released.
    expect(perform(sim, 'hana', 'sample', { station: 'transfer' }).ok).toBe(true);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' }).ok).toBe(false);
    advance(sim, sim.now + 45 * 60);
    expect(perform(sim, 'hana', 'enter-results', { station: 'transfer' }).ok).toBe(true);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' }).ok).toBe(true);
    // 9,960 kg reach the holding tank: the batch less its samples, the filter's 5 kg and the 30 kg left for cleaning.
    // The feed pump takes its first 99.6 kg at once.
    expect(level(sim, 'holding')).toBeCloseTo(9960 - 99.6, 6);
    expect(sim.buffers.holding.units[0].name).toBe('Batch 0001');

    expect(runUntil(sim, now => now.finished.length === 1, SHIFT)).toBe(true);
    const pallet = sim.finished[0].unit;
    expect(pallet.pieces).toBe(1296);
    expect(pallet.content).toBeCloseTo(PALLET_KG, 6);
    // A bottle names the batch it was filled from, which is what a recall traces back along.
    const bottles = [
      ...['acc-labeller', 'labelled', 'coded', 'weighed', 'acc-packer'].flatMap(id => sim.buffers[id].units),
      ...['labeller', 'coder', 'checkweigher', 'vision'].flatMap(id => [...working(sim, id), ...leaving(sim, id)]),
    ].filter(unit => unit.pieces === 1);
    expect(bottles.length).toBeGreaterThan(0);
    expect([...new Set(bottles.map(bottle => bottle.lot))]).toEqual(['Batch 0001']);
  });

  // Intent: a phase whose material is missing waits, with the batch in the vessel, and takes nothing until it
  // arrives. With no premix in stock and the reactor paused, the mixer has its water in at 1,560 s and waits. The
  // reactor, started at 3,000 s, makes a premix in its four phases of 600 s, 300 s, 2,280 s and 900 s, done at
  // 7,080 s, so the mixer's premix transfer has waited 5,520 s.
  it('makes the mixer wait at its premix transfer until the reactor has a premix for it', () => {
    const sim = createSimulation(startingWith({ 'r-311': 0 }), { seed: 1 });
    expect(perform(sim, 'ines', 'pause', { station: 'reactor' }).ok).toBe(true);
    advance(sim, 3000);
    const [batch] = batchesOf(sim, 'mixer');
    expect(phase(batch, 'charge-water').endedAt).toBe(1560);
    expect(phase(batch, 'transfer-premix').startedAt).toBeNull();
    expect(sim.stations.mixer.status).toBe('starved');
    expect(sim.stations.mixer.taken['r-311']).toBeUndefined();

    expect(perform(sim, 'ines', 'resume', { station: 'reactor' }).ok).toBe(true);
    advance(sim, 9000);
    expect(batchesOf(sim, 'reactor')[0].endedAt).toBe(7080);
    expect(phase(batch, 'transfer-premix').startedAt).toBe(7080);
    expect(phase(batch, 'transfer-premix').waited).toBe(5520);
    expect(sim.stations.mixer.taken['r-311']).toBeCloseTo(3518, 6);
  });

  // Intent: bottles and cases are counted, against the design's 19,125 bottles a batch. With the reactor
  // stopped only the first batch is made: 9,960 kg in holding, 10 kg of purge, 9,950 kg at 520 g is 19,134 bottles and
  // 0.32 kg over; 1,594 cases with 6 bottles over; 14 pallets with 82 cases over.
  it('fills 19,134 bottles from one batch and packs them into 1,594 cases and 14 pallets', () => {
    const sim = createSimulation(faultless(emptyHolding), { seed: 1 });
    expect(perform(sim, 'ines', 'pause', { station: 'reactor' }).ok).toBe(true);
    advance(sim, SHIFT);
    expect(batchesOf(sim, 'mixer').filter(batch => batch.endedAt !== null)).toHaveLength(1);
    expect(sim.stations.filler.made).toBe(19134);
    expect(level(sim, 'filler-bowl')).toBeCloseTo(0.32, 6);
    expect(level(sim, 'tk-363')).toBeCloseTo(10, 6);
    expect(sim.stations['case-packer'].made).toBe(1594);
    expect(level(sim, 'acc-packer')).toBe(6);
    expect(sim.finished).toHaveLength(14);
    expect(level(sim, 'case-conveyor') + piecesAt(sim, 'palletiser') / 12).toBe(82);
    expect(materialBalance(sim)!.shipped).toBeCloseTo(14 * PALLET_KG, 6);
  });

  // Intent: the design's rework route: a rejected bottle's 520 g goes to the rework tank with the line's purge, and
  // the bottle to recycling. Defect rates are set for about ten rejects a batch.
  it('empties each rejected bottle into the rework tank', () => {
    const sim = createSimulation(emptyHolding, { seed: 1 });
    perform(sim, 'ines', 'pause', { station: 'reactor' });
    advance(sim, SHIFT);
    const rejected = sim.stations.checkweigher.rejected + sim.stations.vision.rejected;
    expect(rejected).toBeGreaterThan(0);
    expect(rejected).toBeLessThan(30);
    expect(sim.stations.rework.made).toBe(rejected);
    expect(level(sim, 'scrap')).toBe(rejected);
    expect(level(sim, 'tk-363')).toBeCloseTo(10 + FILL_KG * rejected, 6);
    expect(sim.stations.filler.made).toBe(19134);
  });
});

describe('utilities and cleaning', () => {
  // Intent: clean-in-place runs with mass conserved: the clean runs its steps once the batch has
  // left the mixer, and its water, its caustic and the product it washed out reach the wastewater plant. The mixer
  // starts its next batch only when the clean has handed it back.
  it('cleans the mixer after the batch has left and sends the wash to the wastewater plant', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1 });
    advance(sim, 13259);
    expect(batchesOf(sim, 'mixer')).toHaveLength(1);
    expect(level(sim, 'mixer-clean')).toBe(0);
    advance(sim, 13260);
    const [clean] = batchesOf(sim, 'cip');
    expect(phaseTimes(clean)).toEqual([
      ['drain', 11100, 11160], ['pre-rinse', 11160, 11460], ['caustic-wash', 11460, 12660], ['rinse', 12660, 12960], ['final-rinse', 12960, 13260],
    ]);
    expect(phase(clean, 'drain').took).toEqual({ residue: 30 });
    expect(phase(clean, 'pre-rinse').took['cip-recovered']).toBeCloseTo(1000, 6);
    expect(phase(clean, 'caustic-wash').took['tk-113']).toBeCloseTo(3, 6);
    expect(phase(clean, 'caustic-wash').took['pw-loop']).toBeCloseTo(97, 6);
    expect(phase(clean, 'rinse').took['pw-loop']).toBeCloseTo(1000, 6);
    expect(phase(clean, 'final-rinse').took['pw-loop']).toBeCloseTo(1000, 6);
    // 30 kg of product, 1,000 kg of pre-rinse, 100 kg of caustic bleed and 1,000 kg of rinse on top of the 5,000 kg the
    // tank started with; the final rinse is back in the recovered water tank.
    expect(level(sim, 'ww-eq') + sim.stations.wastewater.taken['ww-eq']).toBeCloseTo(5000 + 2130, 6);
    expect(level(sim, 'cip-recovered')).toBeCloseTo(1000, 6);
    expect(batchesOf(sim, 'mixer')).toHaveLength(2);
    expect(batchesOf(sim, 'mixer')[1].startedAt).toBe(13260);
  });

  // Intent: stations draw on shared utilities. Each draw is the design's: 62.2 kWh of cooling for a
  // premix and 30 kWh for a batch, 60 kWh of heat for the mixer's water and 75 kWh for a clean, 10 L of air a bottle.
  it('supplies the cooling, heat and air the stations draw', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1 });
    advance(sim, 13260);
    expect(sim.stations.reactor.taken.glycol).toBeCloseTo(62.2, 6);
    expect(sim.stations.mixer.taken.glycol).toBeCloseTo(30, 6);
    expect(sim.stations.mixer.taken['hot-water']).toBeCloseTo(60, 6);
    expect(sim.stations.cip.taken['hot-water']).toBeCloseTo(75, 6);
    const rinsed = sim.stations.rinser.made + (sim.stations.rinser.current ? 1 : 0);
    expect(rinsed).toBeGreaterThan(10000);
    expect(sim.stations.rinser.taken.air).toBe(10 * rinsed);
    // What the chiller made and the tank started with is what was drawn and what is left.
    const waiting = (id: string): number => sim.stations[id].out.reduce((sum, item) => sum + item.unit.quantity, 0);
    expect(20 + 2.5 * sim.stations.chiller.made).toBeCloseTo(consumption(sim).byBuffer.glycol + level(sim, 'glycol') + waiting('chiller'), 6);
    expect(45 + 5 * sim.stations['hot-water-generator'].made).toBeCloseTo(consumption(sim).byBuffer['hot-water'] + level(sim, 'hot-water') + waiting('hot-water-generator'), 6);
  });

  // Intent: a utility that stops halts the stations that draw on it: with the
  // chiller stopped the acid dosing goes on while the glycol tank's 20 kWh last, six doses of 3.27 kWh, and then waits.
  it('makes the acid dosing wait once the glycol tank is used up with the chiller stopped', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1 });
    expect(perform(sim, 'ines', 'pause', { station: 'chiller' }).ok).toBe(true);
    advance(sim, 6000);
    const reactor = sim.stations.reactor;
    expect(reactor.status).toBe('starved');
    // Dosing starts at 3,540 s; the seventh two-minute dose finds 0.36 kWh.
    expect(reactor.waitingSince).toBe(3540 + 6 * 120);
    expect(reactor.taken['tk-112']).toBeCloseTo(6 * 1200 / 19, 6);
    expect(level(sim, 'glycol')).toBeCloseTo(20 - 6 * 62.2 / 19, 6);
    expect(sim.stations.mixer.status).toBe('starved');

    expect(perform(sim, 'ines', 'resume', { station: 'chiller' }).ok).toBe(true);
    advance(sim, SHIFT);
    const [premix] = batchesOf(sim, 'reactor');
    expect(premix.endedAt).not.toBeNull();
    expect(phase(premix, 'dose-acid').took['tk-112']).toBeCloseTo(1200, 6);
    expect(phase(premix, 'dose-acid').waited).toBeGreaterThan(6000 - (3540 + 6 * 120));
  });
});
