/* A machine's data sheet as part of a plant's definition: the layer keeps each sheet tied to the place its machine
 * has in the simulation, and refuses a limit that does not say what it rests on. */
import { describe, expect, it } from 'vitest';
import { checkDefinition, type DataSheet, type PlantDefinition } from './index';
import { placements } from './placement';

const agitatorSheet: DataSheet = {
  tag: 'A-101',
  name: 'Mixing vessel agitator',
  area: 'process',
  at: [{ station: 'mixer', equipment: 'agitator' }],
  purpose: 'Stirs water and syrup into one even batch.',
  capacity: [{ text: 'Turns a 2,000 L batch over in about two minutes.', basis: { text: 'Estimate for a pitched-blade turbine in a 2.5 m³ vessel.', estimate: true } }],
  materials: [{ text: '316L stainless steel shaft and blades; single mechanical seal.' }],
  drive: [{ text: '4 kW geared motor on a variable speed drive.', basis: { text: 'Estimate.', estimate: true } }],
  instruments: [{ text: 'Motor current, shaft speed and gearbox vibration.' }],
  interlocks: [{ text: 'Stops when the manway opens.' }],
  failureModes: [{
    name: 'Gearbox bearing and gear wear',
    code: 'VIB',
    severity: 'degraded',
    reading: {
      name: 'Gearbox vibration', unit: 'mm/s RMS', trouble: 'rises',
      warning: { at: 2.8, says: '2.8, the boundary of zones B and C' },
      alarm: { at: 3.5, says: '3.5' },
      trip: { at: 5.6, says: '5.6' },
      action: 'Plan a gearbox overhaul at the warning; the drive trips at 5.6 mm/s.',
    },
    basis: { text: 'ISO 20816-3 group 2 on a rigid mounting.', url: 'https://vibromera.eu/glossary/iso-20816-3' },
  }],
  maintenance: [{ task: 'Change the gear oil', every: { hours: 10000, days: 730 }, by: ['maintenance'], basis: { text: 'Mineral gear oil lasts two years or 10,000 hours at 80 °C.', url: 'https://manualslib.com/manual/1621116/Siemens-Flender-B3-E-Series.html?page=87' } }],
  hazards: [{ text: 'A rotating shaft inside a confined space.' }],
};

function plantWith(machines: DataSheet[]): PlantDefinition {
  return {
    id: 'drinks-sample',
    name: 'Lemonade blending',
    summary: 'Blends lemonade in batches.',
    product: { name: 'Batch of lemonade', unit: 'batch', units: 'batches', measure: 'litre' },
    taktSeconds: 1500,
    idealCycleSeconds: 1200,
    shiftSeconds: 8 * 3600,
    shiftStart: { hour: 6, minute: 0 },
    areas: [{ id: 'process', name: 'Process hall', does: 'Blends.' }],
    buffers: [
      { id: 'water', name: 'Treated water tank', capacity: 10000, measure: 'litre', kind: 'tank', area: 'process' },
      { id: 'syrup', name: 'Syrup tank', capacity: 3000, measure: 'litre', kind: 'tank', area: 'process' },
      { id: 'blend', name: 'Blend holding tank', capacity: 4000, measure: 'litre', kind: 'tank', area: 'process' },
    ],
    sources: [
      { id: 'water-supply', name: 'Water treatment', into: 'water', quantity: 1000, unitName: 'Water' },
      { id: 'syrup-delivery', name: 'Syrup delivery', into: 'syrup', quantity: 1000, unitName: 'Syrup lot' },
    ],
    stations: [{
      id: 'mixer', name: 'Mixing vessel', area: 'process', kind: 'batch-vessel', cycleSeconds: 20 * 60,
      does: 'Doses water and syrup by weight and stirs them into one batch.',
      inputs: [{ buffer: 'water', take: 1600 }, { buffer: 'syrup', take: 400 }],
      output: { buffer: 'blend', make: 2000, unitName: 'Batch' },
      equipment: [{ id: 'agitator', name: 'Agitator', kind: 'machine', does: 'Stirs the batch.', failureModes: [] }],
    }],
    sinks: ['blend'],
    people: [{ id: 'ana', name: 'Ana Ruiz', role: 'operator' }],
    machines,
  };
}

describe('data sheets in a plant definition', () => {
  // Intent: every machine's data sheet is typed data; a sheet is only useful if it can be
  // found from the station, tank or source it describes.
  it('accepts a sheet whose machine is a piece of equipment the plant has', () => {
    expect(checkDefinition(plantWith([agitatorSheet]))).toEqual([]);
  });

  // Intent: the same; a sheet that points at nothing in the plant is a mistake the definition's check names.
  it('says which place a sheet names that the plant does not have', () => {
    const problems = checkDefinition(plantWith([
      { ...agitatorSheet, at: [{ station: 'mixer', equipment: 'stirrer' }] },
      { ...agitatorSheet, tag: 'TK-102', name: 'Blend holding tank', at: [{ buffer: 'blend-tank' }] },
      { ...agitatorSheet, tag: 'U-100', name: 'Syrup delivery bay', at: [{ source: 'syrup-tanker' }] },
    ]));
    expect(problems).toEqual([
      'Data sheet A-101 names equipment "stirrer", which station mixer does not have.',
      'Data sheet TK-102 names buffer "blend-tank", which the plant does not have.',
      'Data sheet U-100 names source "syrup-tanker", which the plant does not have.',
    ]);
  });

  // Intent: the same. A machine the simulation does not run, such as the electrical supply, says why it has no
  // place, and a tag finds one sheet.
  it('asks a machine the simulation does not run to say why, and two sheets not to share a tag', () => {
    const supply: DataSheet = { ...agitatorSheet, tag: 'EL-001', name: 'Electrical supply', at: [] };
    expect(checkDefinition(plantWith([supply]))).toEqual(['Data sheet EL-001 has no place in the plant and does not say why.']);
    expect(checkDefinition(plantWith([{ ...supply, outside: 'Its energy is metered at each station; no material passes through it.' }]))).toEqual([]);
    expect(checkDefinition(plantWith([agitatorSheet, agitatorSheet]))).toEqual(['Two data sheets carry the tag A-101.']);
  });

  // Intent: figures are sourced or labelled estimates; a limit with nothing behind it is refused.
  it('refuses a failure reading whose limits do not say what they rest on', () => {
    const [mode] = agitatorSheet.failureModes;
    const bare: DataSheet = { ...agitatorSheet, failureModes: [{ ...mode, basis: undefined }] };
    expect(checkDefinition(plantWith([bare]))).toEqual(['Data sheet A-101: the limits of "Gearbox bearing and gear wear" do not say what they rest on.']);
  });
});

describe('where a sheet shared by two stations puts its lines', () => {
  const mixer = plantWith([]).stations[0];
  const blender: typeof mixer = {
    ...mixer, id: 'blender', name: 'Blending vessel',
    equipment: [{ id: 'paddle', name: 'Paddle', kind: 'machine', does: 'Stirs the batch.', failureModes: [] }],
  };
  const stations = [mixer, blender];
  const shared: DataSheet = { ...agitatorSheet, at: [{ station: 'mixer' }, { station: 'blender' }] };
  const withMode = (name: string, on?: string[]): DataSheet => ({ ...shared, failureModes: [{ name, on }], maintenance: [] });

  // Intent: MEC-399's review: a line of a shared sheet that names no station is unplaced, not given to every station.
  it('leaves a line that names none of the stations unplaced and says so', () => {
    const sheet = withMode('Gearbox bearing and gear wear');
    expect(placements(sheet, stations).map(line => line.equipment)).toEqual([null, null]);
    const def = { ...plantWith([sheet]), stations };
    expect(checkDefinition(def)).toEqual(['Data sheet A-101: "Gearbox bearing and gear wear" names none of the stations or equipment it could be on; give it an `on`.']);
  });

  // Intent: MEC-399's review: an `on` naming an id the sheet is not for is refused, and a station the `on` points away
  // from does not take it for its only piece of equipment.
  it('refuses an on that falls outside the sheet and puts a line on the station that owns the equipment it names', () => {
    const outside = { ...shared, at: [{ station: 'mixer' }] };
    const sheet: DataSheet = { ...outside, failureModes: [{ name: 'Gearbox bearing and gear wear', on: ['paddle'] }], maintenance: [] };
    const def = { ...plantWith([sheet]), stations };
    expect(checkDefinition(def)).toEqual(['Data sheet A-101: "Gearbox bearing and gear wear" is on "paddle", which is not one of the stations or equipment this sheet is for.']);
    const both = placements(withMode('Gearbox bearing and gear wear', ['paddle']), stations);
    expect(both.map(line => `${line.host.station.id}/${line.equipment}`)).toEqual(['blender/paddle']);
  });

  // Intent: MEC-399's review: a planned task whose `on` names equipment runs on the station that owns it.
  it('puts a planned task on the station that owns the equipment it names', () => {
    const task = { task: 'Change the gear oil', every: { hours: 1000 }, by: ['maintenance' as const], basis: { text: 'Estimate.', estimate: true }, on: ['paddle'] };
    const sheet: DataSheet = { ...shared, failureModes: [], maintenance: [task] };
    expect(placements(sheet, stations).map(line => `${line.host.station.id}/${line.equipment}`)).toEqual(['blender/paddle']);
  });
});
