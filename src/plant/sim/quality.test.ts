/* Quality checks in the car plant: the inline measuring cell rejects what it finds, the rework booth puts it right and
 * the body is measured again; worn electrode caps left alone turn into weak welds; each check sees only what its method
 * can; a repair puts right what the rejecting check found; and a car repaired at the end of line is tested again. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, plantFigures, type PlantDefinition } from './index';

describe('quality checks', () => {
  // Intent: a quality check takes a bad body off the line to be put right, so it leaves the plant good, reworked.
  it('sends a rejected body to rework and measures it again before it leaves for paint', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const rejected = sim.log.filter(entry => entry.kind === 'reject');
    expect(rejected.length).toBeGreaterThan(0);
    const reworked = sim.finished.filter(item => item.unit.reworked > 0);
    expect(reworked.length).toBeGreaterThan(0);
    expect(reworked.every(item => item.good)).toBe(true);
    const figures = plantFigures(sim);
    expect(figures.good - figures.firstPass).toBe(reworked.length);
    const body = reworked[0].unit.name;
    const order = sim.log.filter(entry => entry.text.includes(body)).map(entry => entry.kind);
    expect(order).toEqual(['reject', 'rework', 'finished']);
  });

  // Intent: a maintenance warning left alone turns into bad parts, and the measuring cell catches most of them.
  it('makes weak welds when nobody changes the worn caps, and the measuring rejects them', () => {
    // Maintenance is at the screen and leaves the cap change it was asked for.
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: ['operator', 'team-leader', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, 4 * 3600);
    expect(sim.workOrders.find(order => order.station === 'respot' && order.mode === 'cap-wear')?.state).toBe('requested');
    expect(sim.stations.respot.madeBad).toBeGreaterThan(0);
    const weak = sim.log.filter(entry => entry.kind === 'reject' && entry.text.includes('Weak spot weld'));
    expect(weak.length).toBeGreaterThan(0);
  });

  // Intent: a quality check and its rework loop never stop the line for good, even when rejects fill both the rework
  // queue and the measuring queue.
  it('keeps measuring and reworking when bad bodies come faster than the rework booth puts them right', () => {
    const plant = structuredClone({ ...carPlant, scenario: [] });
    plant.stations.find(station => station.id === 'respot')!.equipment[0].signals![0].initial = 7.9;
    const sim = createSimulation(plant, { seed: 7, simulated: ['operator', 'team-leader', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, 3600);
    const madeInFirstHour = sim.finished.length;
    const reworkedInFirstHour = sim.stations.rework.reworked;
    advance(sim, 2 * 3600);
    expect(sim.finished.length).toBeGreaterThan(madeInFirstHour + 40);
    expect(sim.stations.rework.reworked).toBeGreaterThan(reworkedInFirstHour);
  });
});

// A weld cell that sometimes makes a weak weld, then a paint scan that looks only at the paint: a weak weld is inside
// the joint, so the scan cannot see it and passes the body on.
function weldThenScan(finds: string[]): PlantDefinition {
  return {
    id: 'weld-scan-sample',
    name: 'Weld and paint scan',
    summary: 'Welds a body, then scans its paint.',
    product: { name: 'Body', unit: 'body', units: 'bodies', measure: 'count' },
    taktSeconds: 60,
    idealCycleSeconds: 55,
    shiftSeconds: 8 * 3600,
    shiftStart: { hour: 6, minute: 0 },
    areas: [{ id: 'line', name: 'Line', does: 'Welds and scans bodies.' }],
    buffers: [
      { id: 'floors', name: 'Floor pressings', capacity: 40, measure: 'count', kind: 'rack', area: 'line' },
      { id: 'welded', name: 'Welded bodies', capacity: 6, measure: 'count', kind: 'conveyor', area: 'line' },
      { id: 'scanned', name: 'Scanned bodies', capacity: 100000, measure: 'count', kind: 'conveyor', area: 'line' },
      { id: 'repair', name: 'Paint repair', capacity: 100000, measure: 'count', kind: 'conveyor', area: 'line' },
    ],
    sources: [{ id: 'press', name: 'Press shop', into: 'floors', quantity: 1, unitName: 'Floor' }],
    stations: [
      {
        id: 'weld', name: 'Weld cell', area: 'line', kind: 'welding-cell', cycleSeconds: 55, does: 'Spot welds the body.',
        inputs: [{ buffer: 'floors', take: 1 }], output: { buffer: 'welded', make: 1, unitName: 'Body' },
        quality: { defectRate: 0.05, defect: 'Weak spot weld' },
        equipment: [{ id: 'robots', name: '4 spot welding robots', kind: 'robot', does: 'Weld.', failureModes: [] }],
      },
      {
        id: 'scan', name: 'Paint scan', area: 'line', kind: 'inspection-cell', cycleSeconds: 50, does: 'Scans the paint.',
        inputs: [{ buffer: 'welded', take: 1 }], output: { buffer: 'scanned', make: 1, unitName: 'Body' }, reject: 'repair',
        quality: { inspects: { detection: 1, checks: 'the paint finish', method: 'Deflectometry', finds } },
        equipment: [{ id: 'cameras', name: 'Camera tunnel', kind: 'machine', does: 'Scan.', failureModes: [] }],
      },
    ],
    sinks: ['scanned'],
    people: [{ id: 'ana', name: 'Ana Ruiz', role: 'operator' }],
  };
}

describe('what an inspection can see', () => {
  // Intent: each quality gate in the car plant finds the defects its method can see, so a weak weld gets past a paint
  // scan and is left for the checks after it.
  it('passes a weak weld through a paint scan that looks for paint defects', () => {
    const sim = createSimulation(weldThenScan(['Dirt or crater in the paint', 'Paint run or sag']), { seed: 7 });
    advance(sim, 8 * 3600);
    expect(sim.stations.weld.madeBad).toBeGreaterThan(0);
    expect(sim.stations.scan.rejected).toBe(0);
    expect(sim.finished.filter(item => !item.good).length).toBeGreaterThan(0);
  });

  // Intent: the body shop's inline measuring sees with light, so it cannot reject a pillar the hot stamping line left
  // soft, which goes on to paint inside the body.
  it('passes a soft pillar through the body measuring, which cannot see how hard the steel is', () => {
    const plant = structuredClone({ ...carPlant, scenario: [] });
    const dies = plant.stations.find(station => station.id === 'press-hot')!.equipment.find(item => item.id === 'press')!;
    dies.signals![0].initial = 250;
    // Maintenance is at the screen and leaves the die change it was asked for.
    const sim = createSimulation(plant, { seed: 7, simulated: ['operator', 'team-leader', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, 4 * 3600);
    expect(sim.stations['press-hot'].madeBad).toBeGreaterThan(0);
    expect(sim.log.filter(entry => entry.kind === 'reject' && entry.text.includes('Pillar not fully hardened'))).toEqual([]);
    const soft = (units: Array<{ defects: Array<{ name: string }> }>) => units.filter(unit => unit.defects.some(defect => defect.name === 'Pillar not fully hardened'));
    expect(soft(sim.buffers['to-paint'].units).length + soft(sim.finished.map(item => item.unit)).length).toBeGreaterThan(0);
  });

  it('rejects every weak weld when the inspection looks for it', () => {
    const sim = createSimulation(weldThenScan(['Weak spot weld']), { seed: 7 });
    advance(sim, 8 * 3600);
    expect(sim.stations.scan.rejected).toBeGreaterThan(0);
    expect(sim.finished.every(item => item.good)).toBe(true);
    expect(sim.buffers.repair.units.every(unit => unit.defects.map(defect => defect.name).join() === 'Weak spot weld')).toBe(true);
  });
});

// The weld cell and paint scan with a paint booth between them and a repair booth that sands out what the scan marks
// and sends the body back to it, run for a working week so some bodies carry both a weak weld and dirt in the paint.
function weldPaintScanRepair(): PlantDefinition {
  const plant = weldThenScan(['Dirt or crater in the paint']);
  plant.shiftSeconds = 5 * 24 * 3600;
  plant.buffers.push(
    { id: 'painted', name: 'Painted bodies', capacity: 6, measure: 'count', kind: 'conveyor', area: 'line' },
  );
  plant.stations.splice(1, 0, {
    id: 'paint', name: 'Paint booth', area: 'line', kind: 'paint-booth', cycleSeconds: 55, does: 'Paints the body.',
    inputs: [{ buffer: 'welded', take: 1 }], output: { buffer: 'painted', make: 1, unitName: 'Body' },
    quality: { defectRate: 0.06, defect: 'Dirt or crater in the paint' },
    equipment: [{ id: 'bells', name: '8 painting robots', kind: 'robot', does: 'Paint.', failureModes: [] }],
  });
  plant.stations.find(station => station.id === 'scan')!.inputs = [{ buffer: 'painted', take: 1 }];
  plant.stations.push({
    id: 'repair', name: 'Paint repair booth', area: 'line', kind: 'paint-repair', cycleSeconds: 240, does: 'Sands out what the scan marked.',
    inputs: [{ buffer: 'repair', take: 1 }], output: { buffer: 'painted', make: 1, unitName: 'Body' }, quality: { rework: true },
    equipment: [{ id: 'polishers', name: '4 polishing robots', kind: 'robot', does: 'Sand and polish.', failureModes: [] }],
  });
  plant.buffers.find(buffer => buffer.id === 'repair')!.capacity = 4;
  return plant;
}

describe('what a rework puts right', () => {
  // Intent: a repair booth puts right what the check that sent the body marked, so a paint repair sands out dirt
  // but leaves a weak weld no paint scan can see, for a later check to find or for the figures to count as escaped;
  // and the scan's reject names only what it found.
  it('sands out the dirt a paint scan found and leaves a weak weld in the body', () => {
    const sim = createSimulation(weldPaintScanRepair(), { seed: 7 });
    advance(sim, 5 * 24 * 3600);
    const repaired = sim.finished.filter(item => item.unit.reworked > 0);
    expect(repaired.length).toBeGreaterThan(0);
    expect(repaired.some(item => item.unit.defects.some(defect => defect.name === 'Weak spot weld'))).toBe(true);
    expect(sim.finished.every(item => item.unit.defects.every(defect => defect.name !== 'Dirt or crater in the paint'))).toBe(true);
    const rejects = sim.log.filter(entry => entry.kind === 'reject');
    expect(rejects.every(entry => entry.text.endsWith(': Dirt or crater in the paint.'))).toBe(true);
    const rework = sim.log.filter(entry => entry.kind === 'rework');
    expect(rework.every(entry => entry.text.endsWith(': Dirt or crater in the paint put right.'))).toBe(true);
  });

  // Intent: a repair bay that two checks send work to, like the end of line's, puts right what the check that
  // rejected this car found, and leaves a defect only the other check looks for to that check.
  it('puts right only what the rejecting check found when two checks send work to one repair booth', () => {
    const sim = createSimulation(paintScanThenWeldAudit(), { seed: 7 });
    advance(sim, 5 * 24 * 3600);
    const rework = sim.log.filter(entry => entry.kind === 'rework');
    expect(rework.some(entry => entry.text.endsWith(': Weak spot weld put right.'))).toBe(true);
    expect(rework.some(entry => entry.text.endsWith(': Dirt or crater in the paint put right.'))).toBe(true);
    for (const entry of rework) {
      const body = entry.text.match(/reworked (Body \d+):/)![1];
      const reject = sim.log.filter(other => other.kind === 'reject' && other.at <= entry.at && other.text.includes(`${body}:`)).at(-1)!;
      expect(entry.text.slice(entry.text.indexOf(': ') + 2, -' put right.'.length)).toBe(reject.text.slice(reject.text.indexOf(': ') + 2, -1));
    }
  });

  // Intent: a car the end of line repairs goes through every test after the one that failed it, so a car repaired for
  // its brakes is still showered for leaks.
  it('showers a car for leaks after the repair bay has put right what the roller test found', () => {
    const plant = structuredClone({ ...carPlant, scenario: [] });
    // Most cars leave the fluid fill with a brake circuit not full, and half leave the trim line with a leaking seal.
    plant.stations.find(station => station.id === 'ga-fill')!.quality!.defectRate = 0.8;
    plant.stations.find(station => station.id === 'ga-trim')!.quality!.defectRate = 0.5;
    const sim = createSimulation(plant, { seed: 7 });
    advance(sim, 8 * 3600);
    const rejects = (station: string) => sim.log.filter(entry => entry.kind === 'reject' && entry.text.startsWith(`${station} rejected`));
    const rolled = rejects('Roller test').map(entry => ({ car: entry.text.match(/rejected (Car \d+):/)![1], at: entry.at }));
    expect(rolled.length).toBeGreaterThan(0);
    const showered = rolled.filter(({ car, at }) => rejects('Water test').some(entry => entry.at > at && entry.text.includes(`${car}:`)));
    expect(showered.length).toBeGreaterThan(0);
  });
});

// The paint scan and repair line with a weld audit after the scan that finds half the weak welds, rejecting to the
// same repair booth, so some bodies the scan rejects for dirt carry a weak weld no check has marked yet.
function paintScanThenWeldAudit(): PlantDefinition {
  const plant = weldPaintScanRepair();
  plant.buffers.push({ id: 'audited', name: 'Audited bodies', capacity: 100000, measure: 'count', kind: 'conveyor', area: 'line' });
  plant.stations.push({
    id: 'audit', name: 'Weld audit', area: 'line', kind: 'inspection-cell', cycleSeconds: 50, does: 'Tests the welds by ultrasound.',
    inputs: [{ buffer: 'scanned', take: 1 }], output: { buffer: 'audited', make: 1, unitName: 'Body' }, reject: 'repair',
    quality: { inspects: { detection: 0.5, checks: 'the spot welds', method: 'Ultrasound', finds: ['Weak spot weld'] } },
    equipment: [{ id: 'probe', name: 'Ultrasound robot', kind: 'robot', does: 'Probe the welds.', failureModes: [] }],
  });
  plant.buffers.find(buffer => buffer.id === 'scanned')!.capacity = 6;
  plant.sinks = ['audited'];
  return plant;
}

describe('a unit\'s name', () => {
  // Intent: a reject, its repair and the car it becomes are traced by name, so no two units in the plant share one,
  // even when bodies are already on the line at the start of the shift.
  it('gives each body its own name when bodies made before the shift are still on the line', () => {
    const plant = weldThenScan(['Weak spot weld']);
    plant.buffers.find(buffer => buffer.id === 'welded')!.initial = 3;
    const sim = createSimulation(plant, { seed: 7 });
    advance(sim, 8 * 3600);
    const names = sim.finished.map(item => item.unit.name);
    expect(names.length).toBeGreaterThan(400);
    expect(new Set(names).size).toBe(names.length);
  });

  // Intent: a unit keeps its number through a rename (docs/plant-simulation.md, Units), also after the bodies standing
  // on the line at the start, so each floor is welded into the body of its own number.
  it('welds each floor into the body of its number after the bodies already on the line', () => {
    const plant = weldThenScan(['Dirt or crater in the paint']);
    plant.buffers.find(buffer => buffer.id === 'welded')!.initial = 3;
    const sim = createSimulation(plant, { seed: 7 });
    const first = Number(sim.stations.weld.current![0].name.slice('Floor '.length));
    advance(sim, 8 * 3600);
    const made = sim.finished.slice(3).map(item => Number(item.unit.name.slice('Body '.length)));
    expect(made.length).toBeGreaterThan(400);
    expect(made).toEqual(made.map((_, index) => first + index));
  });

  // Intent: a person follows a paint scan reject by its number to the car it becomes, so the car of that number is
  // the one whose body was repaired.
  it('follows a body the paint scan rejected to the car of its number', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const rejected = sim.log.filter(entry => entry.kind === 'reject' && entry.station === 'paint-inspection' && entry.at < 5 * 3600)
      .map(entry => entry.text.match(/rejected Body (\d{4}):/)![1]);
    expect(rejected.length).toBeGreaterThan(10);
    const cars = new Map(sim.finished.map(item => [item.unit.name, item.unit]));
    expect(rejected.filter(number => !((cars.get(`Car ${number}`)?.reworked ?? 0) > 0))).toEqual([]);
  });
});
