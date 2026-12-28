/* The dish soap plant's quality, safety and roles, through the engine: a batch is sampled, tested and released,
 * reworked or rejected before the filler may have it; a chart watches the fill weight; a bottle's code leads back to
 * its batch and the deliveries in it; emergency stops, lockout, protective equipment, trips, spills, permits and
 * bypasses need the person and the order the design gives (docs/dish-soap-plant.md, "Quality specification and
 * checks", "Safety" and "People in the loop"). Expected values are the design's own, typed here. */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  advance, brokenRules, checkDefinition, createSimulation, deliveries, heldBatch, level, materialBalance, perform, ROLES, runUntil, traceCode,
  type BatchCheckDef, type PlantDefinition, type RoleId, type Simulation,
} from '../../sim';
import { dishSoapPlant } from './index';

const SHIFT = 12 * 3600;
/** The mixer's first batch has gone through the filter and waits in quarantine at this time (seconds from the shift start). */
const HELD_AT = 11200;

/** Everyone but these roles is played by the simulation, so a test plays them. */
const everyoneBut = (...roles: RoleId[]): RoleId[] => ROLES.filter(role => !roles.includes(role));

/** The plant with machines that neither wear nor break, so a shift's counts follow the recipe alone. */
const sound: PlantDefinition = {
  ...dishSoapPlant,
  stations: dishSoapPlant.stations.map(station => ({ ...station, equipment: station.equipment.map(item => ({ ...item, failureModes: [], signals: [], tasks: [] })) })),
  disturbances: [],
};

/** Seeds found by searching the first batch's draws: of seed 1 it is in specification in every test; of seed 14 it is
 * outside the viscosity limits alone, which a correction can put right. */
const IN_SPEC = 1;
const THIN = 14;

const withBatchChecks = (plant: PlantDefinition, change: (check: BatchCheckDef) => Partial<BatchCheckDef>): PlantDefinition => ({
  ...plant,
  assurance: { ...plant.assurance!, batch: { ...plant.assurance!.batch!, checks: plant.assurance!.batch!.checks.map(check => ({ ...check, ...change(check) })) } },
});

function heldAt(plant: PlantDefinition, seed: number, simulated = everyoneBut('quality')): Simulation {
  const sim = createSimulation(plant, { seed, simulated });
  advance(sim, HELD_AT);
  expect(sim.stations.transfer.status).toBe('held');
  return sim;
}

/** Quality draws the sample, the laboratory takes its time and quality enters the results. */
function tested(sim: Simulation): void {
  expect(perform(sim, 'hana', 'sample', { station: 'transfer' }).ok).toBe(true);
  advance(sim, sim.now + 45 * 60);
  expect(perform(sim, 'hana', 'enter-results', { station: 'transfer' }).ok).toBe(true);
}

describe('the soap plant\'s definition of quality and safety', () => {
  // Intent: the plant is accepted by the layer's check with its tests, chart, stops, spills and permits in it.
  it('is a definition the layer accepts', () => {
    expect(checkDefinition(dishSoapPlant)).toEqual([]);
    expect(dishSoapPlant.assurance!.batch!.checks.map(check => check.id)).toEqual(['viscosity', 'ph', 'active', 'salt', 'colour', 'microbes']);
  });
});

describe('a batch waiting for its tests', () => {
  // Intent: "only a released batch reaches the filler": nobody may release a batch unseen, and the filler gets
  // nothing until quality has entered passing results and released it.
  it('is released only after a sample and passing results, and only by quality', () => {
    const sim = heldAt(sound, IN_SPEC);
    expect(sim.quality.batches['Batch 0001']).toMatchObject({ status: 'quarantined', rounds: 0 });
    const before = sim.stations.filler.made;
    expect(perform(sim, 'ines', 'release-hold', { station: 'transfer' })).toEqual({ ok: false, reason: 'an operator may not release held work; ask a quality inspector.' });
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' })).toEqual({ ok: false, reason: 'Batch 0001 has not been sampled; take a sample first.' });
    expect(perform(sim, 'hana', 'sample', { station: 'transfer' }).ok).toBe(true);
    expect(perform(sim, 'hana', 'sample', { station: 'transfer' })).toEqual({ ok: false, reason: 'Batch 0001 is in the laboratory already.' });
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' })).toEqual({ ok: false, reason: 'Batch 0001 waits for the laboratory\'s results; it cannot be released unseen.' });
    advance(sim, sim.now + 30 * 60);
    expect(perform(sim, 'hana', 'enter-results', { station: 'transfer' })).toEqual({ ok: false, reason: 'the laboratory needs 15 more minutes for S-001.' });
    advance(sim, sim.now + 15 * 60);
    expect(perform(sim, 'hana', 'enter-results', { station: 'transfer' }).ok).toBe(true);
    expect(sim.stations.transfer.status).toBe('held');
    expect(sim.stations.filler.made).toBe(before);

    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' }).ok).toBe(true);
    expect(sim.quality.batches['Batch 0001']).toMatchObject({ status: 'released', decided: { action: 'release', by: 'hana' } });
    expect(sim.buffers.holding.units.some(unit => unit.name === 'Batch 0001')).toBe(true);
    expect(runUntil(sim, now => now.stations.filler.made > before, SHIFT)).toBe(true);
  });

  // Intent: every batch the filler takes was released, over a whole shift in which the first batch needed a rework.
  it('never lets the filler take a batch quality has not released', () => {
    const sim = createSimulation(sound, { seed: THIN });
    advance(sim, SHIFT);
    const seen = new Set<string>();
    for (const id of ['holding', 'filler-bowl']) for (const unit of sim.buffers[id].units) seen.add(unit.name);
    for (const batch of sim.batches.filter(item => item.station === 'filler-feed')) seen.add(batch.made ?? '');
    for (const name of seen) {
      if (name) expect(sim.quality.batches[name]?.status, `${name} reached the filler`).toBe('released');
    }
    expect(sim.stations.filler.made).toBeGreaterThan(0);
  });

  // Intent: a batch outside a limit is never released; it is corrected with a measured addition that comes out of the
  // brine tank, sampled again and then released, and the balance still closes.
  it('is reworked when a result is outside its limits, the addition taken from the brine tank, and tested again', () => {
    const sim = heldAt(sound, THIN);
    const unit = sim.stations.transfer.out.find(item => !item.side)!.unit;
    const kilograms = unit.quantity;
    tested(sim);
    expect(sim.quality.batches['Batch 0001'].results!.filter(result => result.verdict === 'fail').map(result => result.check)).toEqual(['viscosity']);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' })).toEqual({ ok: false, reason: 'Batch 0001 failed viscosity; rework or reject it. A failed batch is never released.' });
    expect(perform(sim, 'hana', 'rework-batch', { station: 'transfer', reason: 'Viscosity low.' }).ok).toBe(true);
    expect(unit.quantity).toBeCloseTo(kilograms + 40, 6);
    expect(sim.quality.batches['Batch 0001']).toMatchObject({ status: 'quarantined', rounds: 1 });
    expect(sim.stations.transfer.status).toBe('held');
    tested(sim);
    expect(sim.quality.batches['Batch 0001'].results!.every(result => result.verdict === 'pass')).toBe(true);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' }).ok).toBe(true);
    expect(Math.abs(materialBalance(sim)!.unaccounted)).toBeLessThan(0.001);
  });

  // Intent: THIS STEP, results a laboratory could report. A count is whole and never below none, a panel score never
  // above its top, a viscosity whole mPa·s and a pH to one place; a batch truly at 1,200.4 mPa·s reads 1,200 and
  // passes, as ASTM E29's rounding method judges the reported figure.
  it('reports each result to its test\'s places, inside the ends of its scale, and judges the figure it reports', () => {
    const edge = withBatchChecks(sound, check => ({ viscosity: { mean: 1200.4, sd: 0 }, ph: { mean: 7.04, sd: 0 }, colour: { mean: 12, sd: 0 }, microbes: { mean: -30, sd: 0 } }[check.id] ?? {}));
    const sim = heldAt(edge, IN_SPEC);
    tested(sim);
    const results = Object.fromEntries(sim.quality.batches['Batch 0001'].results!.map(result => [result.check, [result.value, result.verdict]]));
    expect(results).toMatchObject({ viscosity: [1200, 'pass'], ph: [7, 'pass'], colour: [10, 'pass'], microbes: [0, 'pass'] });
    const places = { viscosity: 0, ph: 1, active: 1, salt: 2, colour: 1, microbes: 0 } as Record<string, number>;
    const shift = createSimulation(sound, { seed: 3 });
    advance(shift, SHIFT);
    const all = Object.values(shift.quality.batches).flatMap(batch => batch.results ?? []);
    expect(all.length).toBeGreaterThan(6);
    for (const result of all) expect([result.check, Math.round(result.value * 10 ** places[result.check]) / 10 ** places[result.check]]).toEqual([result.check, result.value]);
    expect(all.filter(result => result.check === 'microbes').every(result => result.value >= 0)).toBe(true);
  });

  // Intent: a contaminated batch cannot be corrected: rework is refused and the batch goes to disposal whole, so no
  // kilogram of it reaches the filler and the balance still closes.
  it('is rejected, not reworked, when it fails the microbial count', () => {
    const contaminated = withBatchChecks(sound, check => (check.id === 'microbes' ? { mean: 140, sd: 0 } : {}));
    const sim = heldAt(contaminated, IN_SPEC);
    const kilograms = sim.stations.transfer.out.find(item => !item.side)!.unit.quantity;
    tested(sim);
    expect(perform(sim, 'hana', 'rework-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'Microbial count read 140 CFU/g, which no correction here mends: reject the batch.' });
    expect(perform(sim, 'hana', 'reject-batch', { station: 'transfer', reason: '140 CFU/g, over the 100 limit.' }).ok).toBe(true);
    expect(level(sim, 'off-spec')).toBeCloseTo(kilograms, 6);
    expect(sim.quality.batches['Batch 0001'].decided).toMatchObject({ action: 'reject', by: 'hana' });
    expect(sim.stations.transfer.held).toBe(false);
    expect(heldBatch(sim, 'transfer')).toBeUndefined();
    expect(Math.abs(materialBalance(sim)!.unaccounted)).toBeLessThan(0.001);
  });

  // Intent: a good batch is released, not rejected, and each decision is quality's alone (least privilege).
  it('refuses a rejection of a good batch, and a decision by anyone but quality, with the reason', () => {
    const sim = heldAt(sound, IN_SPEC);
    tested(sim);
    expect(perform(sim, 'hana', 'reject-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'Batch 0001 passed every test: a good batch is released, not rejected.' });
    expect(perform(sim, 'owen', 'reject-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'a shift supervisor may not reject a batch; ask a quality inspector.' });
    expect(perform(sim, 'ines', 'sample', { station: 'transfer' })).toEqual({ ok: false, reason: 'an operator may not draw a batch sample; ask a quality inspector.' });
    expect(perform(sim, 'lucia', 'rework-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'a plant engineer may not send a batch for rework; ask a quality inspector.' });
  });

  // Intent: the simulated inspector takes every step and keeps the plant running; each step is recorded with who did it.
  it('is sampled, tested and decided by the simulated inspector, each step logged with who did it', () => {
    const sim = createSimulation(sound, { seed: THIN });
    advance(sim, 6 * 3600);
    const first = sim.quality.batches['Batch 0001'];
    expect(first.sample).toMatchObject({ by: 'hana' });
    expect(first.enteredBy).toBe('hana');
    expect(first.rounds).toBe(1);
    expect(first.status).toBe('released');
    const mine = sim.log.filter(entry => entry.person === 'hana').map(entry => entry.text);
    for (const words of ['drew sample', 'entered the results', 'sent Batch 0001 for rework', 'released Batch 0001']) expect(mine.some(text => text.includes(words)), words).toBe(true);
  });
});

describe('a batch that needs a correction', () => {
  const only = (id: string, mean: number): PlantDefinition => withBatchChecks(sound, check => (check.id === id ? { mean, sd: 0 } : { sd: 0 }));

  // Intent: each test mends only in the direction its correction works: viscosity above its limit takes water, not
  // brine, and the correction's own lot goes on the batch's record so a trace reaches it.
  it('takes water for a viscosity that is too high, and records the water\'s lot on the batch', () => {
    const sim = heldAt(only('viscosity', 1400), IN_SPEC);
    const brine = level(sim, 'tk-131');
    tested(sim);
    const record = sim.batches.find(candidate => candidate.made === 'Batch 0001')!;
    const taken = (): number => Object.values(record.lots).reduce((sum, kilograms) => sum + kilograms, 0);
    const before = taken();
    expect(perform(sim, 'hana', 'rework-batch', { station: 'transfer', reason: 'Viscosity high.' }).ok).toBe(true);
    expect(level(sim, 'tk-131')).toBe(brine);
    expect(taken() - before).toBeCloseTo(40, 6);
  });

  // Intent: a colour that is too weak is mended with dye, not brine.
  it('takes 5 kg of dye solution for a weak colour, and nothing else', () => {
    const sim = heldAt(only('colour', 6), IN_SPEC);
    const dye = level(sim, 'tk-122');
    const brine = level(sim, 'tk-131');
    tested(sim);
    const result = perform(sim, 'hana', 'rework-batch', { station: 'transfer' });
    expect(result).toEqual({ ok: true, text: expect.stringContaining('5 kg of 1% dye solution stirred in') });
    expect(dye - level(sim, 'tk-122')).toBeCloseTo(5, 6);
    expect(level(sim, 'tk-131')).toBe(brine);
  });

  // Intent: a failure no listed correction mends, here a pH below its limit when only acid is kept, is rejected, and the
  // reason says so.
  it('is rejected, not reworked, for a pH that is too low', () => {
    const sim = heldAt(only('ph', 5.5), IN_SPEC);
    tested(sim);
    expect(perform(sim, 'hana', 'rework-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'pH, neat read 5.5, which no correction here mends: reject the batch.' });
    const rejected = perform(sim, 'hana', 'reject-batch', { station: 'transfer' });
    expect(rejected).toEqual({ ok: true, text: expect.stringMatching(/ go to Rejected batches, to disposal\. It failed pH, neat\.$/) });
  });

  // Intent: a hold with no reason sent gets the failed results as its reason, not an empty colon.
  it('gives a rework that names no reason the failed results as its reason', () => {
    const sim = heldAt(only('viscosity', 700), IN_SPEC);
    tested(sim);
    const result = perform(sim, 'hana', 'rework-batch', { station: 'transfer' });
    expect(result).toEqual({ ok: true, text: 'Hana Sato sent Batch 0001 for rework: 40 kg of 25% brine stirred in; it is sampled again. It failed viscosity.' });
  });

  // Intent: work held at the batch station before a batch has come out of the mixer is held like any held work, and
  // its release is an ordinary release, not "nothing is held here".
  it('releases work held in the middle of a cycle as ordinary held work', () => {
    const sim = createSimulation(sound, { seed: IN_SPEC, simulated: everyoneBut('quality') });
    advance(sim, HELD_AT - 600);
    expect(heldBatch(sim, 'transfer')).toBeUndefined();
    expect(perform(sim, 'hana', 'hold-work', { station: 'transfer', reason: 'check the filter' }).ok).toBe(true);
    expect(sim.stations.transfer.held).toBe(true);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' })).toEqual({ ok: true, text: 'Hana Sato tested and released the held work at P-322 transfer to holding.' });
    expect(sim.stations.transfer.held).toBe(false);
  });

  // Intent: a hold can always be lifted. A released batch that still stands at the transfer, here because holding
  // tanks made too small have no room for it, is ordinary work again: held for another reason, it is released as held work, not refused
  // as a batch that "has not been sampled".
  it('releases a hold put on a batch that was already released and is still at the station', () => {
    const full: PlantDefinition = {
      ...sound,
      stations: sound.stations.map(station => (station.id === 'transfer' ? { ...station, roomFirst: false } : station)),
      buffers: sound.buffers.map(buffer => (buffer.id === 'holding' ? { ...buffer, capacity: 9000 } : buffer)),
    };
    const sim = createSimulation(full, { seed: IN_SPEC, simulated: everyoneBut('quality') });
    advance(sim, HELD_AT);
    tested(sim);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' }).ok).toBe(true);
    expect(sim.quality.batches['Batch 0001'].status).toBe('released');
    expect(sim.stations.transfer).toMatchObject({ held: false, status: 'blocked' });
    expect(perform(sim, 'ines', 'hold-work', { station: 'transfer', reason: 'the hose is leaking' }).ok).toBe(true);
    expect(perform(sim, 'hana', 'release-hold', { station: 'transfer' })).toEqual({ ok: true, text: 'Hana Sato tested and released the held work at P-322 transfer to holding.' });
    expect(sim.stations.transfer.held).toBe(false);
  });
});

describe('a definition with a broken reference', () => {
  // Intent: a plant that names a station, buffer or correction it does not have is refused with what is wrong,
  // not run until a screen shows a blank.
  it('is refused for a test that names a correction the batch does not list, a buffer, a station and a hazard that are missing', () => {
    const a = dishSoapPlant.assurance!;
    const broken: PlantDefinition = {
      ...dishSoapPlant,
      assurance: {
        ...a,
        batch: { ...a.batch!, reject: 'nowhere', checks: a.batch!.checks.map(check => (check.id === 'viscosity' ? { ...check, fix: { below: 'glue' } } : check)) },
        estops: [{ id: 'z', name: 'Zone', stations: ['no-such-station'] }],
        spills: a.spills!.map((spill, index) => (index === 0 ? { ...spill, hazard: 'no-such-hazard' } : spill)),
      },
    };
    expect(checkDefinition(broken)).toEqual([
      'Batch quality\'s reject names buffer "nowhere", which the plant does not have.',
      'Test viscosity is mended by correction "glue", which the batch does not list.',
      'Emergency stop z names station "no-such-station", which the plant does not have.',
      'The spill from tk-113 names hazard "no-such-hazard", which unload-caustic does not have.',
    ]);
  });
});

describe('the fill weight chart', () => {
  // Intent: the Western Electric rules of docs/dish-soap-plant.md, "Fill weight control chart", each break named.
  // The standard error is 1.7 g over the root of five bottles, 0.76 g.
  const se = 1.7 / Math.sqrt(5);
  it('finds each rule\'s break and none in a mean that is in control', () => {
    expect(brokenRules([520.2, 519.5, 520.4, 519.9], 520, se)).toEqual([]);
    expect(brokenRules([520, 520, 520, 520.1, 523], 520, se)).toEqual(['beyond-3']);
    expect(brokenRules([520, 520, 521.7, 520, 521.6], 520, se)).toEqual(['two-of-three']);
    expect(brokenRules([519.5, 520.9, 520.8, 521, 520.9], 520, se)).toEqual(['four-of-five']);
    expect(brokenRules([520.3, 520.2, 520.4, 520.1, 520.5, 520.2, 520.3, 520.1], 520, se)).toEqual(['eight-one-side']);
    expect(brokenRules([519.8, 519.6, 520.2, 519.7, 519.9, 519.8, 519.7, 519.9], 520, se)).toEqual([]);
  });

  // Intent: the filler's mean drifts until an operator adjusts it; the chart takes a subgroup every five minutes while
  // the filler works, raises an alarm naming the rule that broke, and the adjustment brings the mean back.
  it('raises an alarm when the fill weight drifts, and an operator\'s adjustment brings it back', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator') });
    advance(sim, 3 * 3600);
    const points = sim.quality.chart;
    expect(points.length).toBeGreaterThan(20);
    expect(points.every((point, index) => index === 0 || point.at - points[index - 1].at >= 300)).toBe(true);
    const alarm = sim.alarms.find(candidate => candidate.station === 'filler' && candidate.text.startsWith('Fill weight chart'))!;
    expect(alarm).toBeDefined();
    expect(alarm.active).toBe(true);
    expect(sim.quality.chartOffset).toBeGreaterThan(1);
    expect(perform(sim, 'owen', 'adjust-process', { station: 'filler' })).toEqual({ ok: false, reason: 'a shift supervisor may not adjust the process; ask an operator or team leader.' });
    expect(perform(sim, 'kofi', 'adjust-process', { station: 'filler' }).ok).toBe(true);
    expect(sim.quality.chartOffset).toBe(0);
    expect(alarm.active).toBe(false);
    expect(perform(sim, 'kofi', 'adjust-process', { station: 'filler' })).toEqual({ ok: false, reason: 'the mean is on target; there is nothing to adjust.' });
  });

  // Intent: the simulation replays: the same seed draws the same subgroup means.
  it('draws the same chart for the same seed', () => {
    const a = createSimulation(sound, { seed: 3 });
    const b = createSimulation(sound, { seed: 3 });
    advance(a, 3600);
    advance(b, 3600);
    expect(a.quality.chart).toEqual(b.quality.chart);
  });
});

describe('traceability from a bottle', () => {
  let day: Simulation;
  beforeAll(() => {
    day = createSimulation(sound, { seed: IN_SPEC });
    advance(day, SHIFT);
  }, 30_000);

  // Intent: a code printed on a bottle names its lot and dates, and from it quality can trace the batch, the tests it
  // passed, the deliveries that went in, and the pallets that hold its bottles.
  it('leads from the code on a bottle to its batch, the tests it passed, its raw material deliveries and its pallets', () => {
    const trace = traceCode(day, 'L0003 2027-01-04 BB 2030-01-04')!;
    expect(trace.lot).toBe('Batch 0003');
    expect(trace.qc).toMatchObject({ status: 'released', decided: { action: 'release' } });
    expect(trace.count).toBeGreaterThan(1000);
    const raw = new Map<string, number>();
    for (const item of deliveries(trace.tree)) raw.set(item.lot.replace(/ \d+$/, ''), (raw.get(item.lot.replace(/ \d+$/, '')) ?? 0) + item.quantity);
    // The design's recipe: 1,200 kg of SLES paste and 500 kg of CAPB in the mixer, 1,200 kg of LABSA in the premix
    // that batch took, found through the reactor's own batch. The first batch took the shift's opening premix, so
    // it is traced no further.
    expect(raw.get('SLES 70% paste')).toBeCloseTo(1200, 6);
    expect(raw.get('CAPB 30%')).toBeCloseTo(500, 6);
    expect(raw.get('LABSA 96%')).toBeCloseTo(1200, 6);
    expect(trace.finished.length).toBeGreaterThan(0);
    expect(trace.finished.reduce((sum, pallet) => sum + pallet.count, 0)).toBeLessThanOrEqual(trace.count);
  });

  // Intent (a bug fixed): a trace listed the hot water's heat and the chiller's cooling among a batch's raw material
  // deliveries, in kilograms; they are energy the batch used, not material it was made of.
  it('names no heat or cooling among the deliveries a batch was made of', () => {
    const sources = deliveries(traceCode(day, 'L0003 2027-01-04 BB 2030-01-04')!.tree).map(item => item.lot.replace(/ \d+$/, ''));
    expect(sources).toContain('LABSA 96%');
    expect(sources.filter(name => name === 'Heat' || name === 'Cooling')).toEqual([]);
  });

  // Intent: the stock the shift started with is lot 0000, made the day before, and a trace of it stops there; a code
  // nobody printed leads nowhere.
  it('codes the opening stock as lot 0000 from the day before, and finds nothing for a code that was never printed', () => {
    expect(Object.keys(day.quality.codes).slice(0, 2).map(code => code.split(' ')[0])).toEqual(['L0000', 'L0001']);
    const opening = traceCode(day, 'L0000 2027-01-03 BB 2030-01-03')!;
    expect(opening.tree.from).toEqual([]);
    expect(opening.qc).toBeUndefined();
    expect(traceCode(day, 'L9999 2027-01-04 BB 2030-01-04')).toBeNull();
  });
});
