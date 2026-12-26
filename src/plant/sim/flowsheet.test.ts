/* A plant as a process flow drawing, shown on a lemonade plant: a syrup tank and a water tank feed a mixing vessel
 * that makes a 2,000 kg batch in phases, a pump moves the batch to a holding tank where it waits for the laboratory,
 * and a line fills 200 kg drums and labels them. The drawing is checked against the plant, and what it shows of a
 * running plant (stack lights, tank contents, moving pipes, the batch and its phase) is read from the simulation. */
import { describe, expect, it } from 'vitest';
import {
  advance, batchNow, carrying, checkDefinition, contents, createSimulation, flowing, perform, stackLight,
  type DataSheet, type FlowSymbol, type FlowsheetDef, type PlantDefinition, type SheetPlace,
} from './index';

const sheet = (tag: string, name: string, at: SheetPlace[], outside?: string): DataSheet => ({
  tag, name, area: 'process', at, ...(outside ? { outside } : {}),
  purpose: `${name} of the lemonade plant.`,
  capacity: [], materials: [{ text: '304 stainless steel.' }], drive: [], instruments: [], interlocks: [], failureModes: [], maintenance: [], hazards: [],
});

const machines: DataSheet[] = [
  sheet('TK-1', 'Water tank', [{ buffer: 'water' }]),
  sheet('TK-2', 'Syrup tank', [{ buffer: 'syrup' }]),
  sheet('V-10', 'Mixing vessel', [{ station: 'mixer' }, { buffer: 'blend' }]),
  sheet('P-11', 'Transfer pump', [{ station: 'transfer' }]),
  sheet('TK-20', 'Holding tank', [{ buffer: 'holding' }]),
  sheet('L-30', 'Drum filling line', [{ station: 'filler' }, { station: 'labeller' }]),
  sheet('CV-31', 'Drum conveyor', [{ buffer: 'filled' }]),
  sheet('EL-1', 'Electrical supply', [], 'Its energy is metered at each station; no material passes through it.'),
];

const symbol = (id: string, tag: string, shape: FlowSymbol['shape'], x: number, place: Pick<FlowSymbol, 'stations' | 'buffer'> = {}): FlowSymbol =>
  ({ id, sheet: tag, shape, x, y: 20, w: 40, h: 60, ...place });

const flowsheet: FlowsheetDef = {
  width: 480,
  height: 120,
  sections: [{ area: 'process', x: 0, y: 0, w: 480, h: 120 }],
  symbols: [
    symbol('water', 'TK-1', 'tank', 10, { buffer: 'water' }),
    symbol('syrup', 'TK-2', 'tank', 60, { buffer: 'syrup' }),
    symbol('vessel', 'V-10', 'vessel', 120, { stations: ['mixer'], buffer: 'blend' }),
    symbol('pump', 'P-11', 'pump', 180, { stations: ['transfer'] }),
    symbol('holding', 'TK-20', 'tank', 230, { buffer: 'holding' }),
    symbol('line', 'L-30', 'machine', 290, { stations: ['filler', 'labeller'] }),
    symbol('belt', 'CV-31', 'conveyor', 340, { buffer: 'filled' }),
    symbol('supply', 'EL-1', 'cabinet', 400),
  ],
  pipes: [
    { id: 'water-in', from: 'water', to: 'vessel', carries: [{ station: 'mixer', buffer: 'water' }], points: [[30, 20], [30, 10], [140, 10], [140, 20]] },
    { id: 'syrup-in', from: 'syrup', to: 'vessel', carries: [{ station: 'mixer', buffer: 'syrup' }], points: [[100, 50], [120, 50]] },
    { id: 'batch-out', from: 'vessel', to: 'pump', carries: [{ station: 'transfer', buffer: 'blend' }], points: [[160, 50], [180, 50]] },
    { id: 'to-holding', from: 'pump', to: 'holding', carries: [{ station: 'transfer', buffer: 'holding' }], points: [[220, 50], [230, 50]] },
    { id: 'to-line', from: 'holding', to: 'line', carries: [{ station: 'filler', buffer: 'holding' }], points: [[270, 50], [290, 50]] },
  ],
  outlets: [{ sink: 'drums', x: 440, y: 50 }],
  batches: ['mixer'],
};

/** The plant with this much syrup in its tank when the shift starts; nothing tops the syrup up. */
function lemonade(syrup = 3000, drawing: FlowsheetDef = flowsheet): PlantDefinition {
  return {
    id: 'drinks-flow-sample',
    name: 'Lemonade blending',
    summary: 'Blends lemonade in 2,000 kg batches and fills 200 kg drums.',
    product: { name: 'Drum of lemonade', unit: 'drum', units: 'drums', measure: 'count' },
    balance: 'kilogram',
    taktSeconds: 60,
    idealCycleSeconds: 60,
    shiftSeconds: 8 * 3600,
    shiftStart: { hour: 6, minute: 0 },
    areas: [{ id: 'process', name: 'Process hall', does: 'Blends and fills.' }],
    buffers: [
      { id: 'water', name: 'Water tank', capacity: 10000, measure: 'kilogram', kind: 'tank', area: 'process' },
      { id: 'syrup', name: 'Syrup tank', capacity: 3000, measure: 'kilogram', kind: 'tank', area: 'process', initial: syrup },
      { id: 'blend', name: 'Mixing vessel contents', capacity: 2500, measure: 'kilogram', kind: 'tank', area: 'process' },
      { id: 'holding', name: 'Holding tank', capacity: 5000, measure: 'kilogram', kind: 'tank', area: 'process' },
      { id: 'filled', name: 'Drum conveyor', capacity: 3, measure: 'count', kind: 'conveyor', area: 'process' },
      { id: 'drums', name: 'Labelled drums', capacity: 100000, measure: 'count', kind: 'storage', area: 'process' },
    ],
    sources: [{ id: 'water-supply', name: 'Water treatment', into: 'water', quantity: 1000, unitName: 'Water' }],
    stations: [
      {
        id: 'mixer', name: 'Mixing vessel', area: 'process', kind: 'batch-vessel', cycleSeconds: 1200,
        does: 'Charges water, doses syrup in four parts, stirs and samples one batch.',
        inputs: [{ buffer: 'water', take: 1600 }, { buffer: 'syrup', take: 400 }],
        output: { buffer: 'blend', make: 2000, unitName: 'Batch' },
        emptyFirst: true,
        phases: [
          { id: 'charge', name: 'Charge water', kind: 'charge', does: 'Meters the water in.', seconds: 300, takes: [{ buffer: 'water', take: 1600 }] },
          { id: 'dose', name: 'Dose syrup', kind: 'dose', does: 'Doses the syrup in four parts.', seconds: 600, steps: 4, takes: [{ buffer: 'syrup', take: 400 }] },
          { id: 'mix', name: 'Mix', kind: 'mix', does: 'Stirs until even.', seconds: 240 },
          { id: 'sample', name: 'Sample', kind: 'sample', does: 'Draws the lab sample.', seconds: 60 },
        ],
        equipment: [{ id: 'agitator', name: 'Agitator', kind: 'machine', does: 'Stirs the batch.', failureModes: [] }],
      },
      {
        id: 'transfer', name: 'Transfer pump', area: 'process', kind: 'transfer', cycleSeconds: 600,
        does: 'Pumps the batch to the holding tank, where it waits for the laboratory.',
        inputs: [{ buffer: 'blend', take: 2000 }],
        output: { buffer: 'holding', make: 2000, unitName: 'Lemonade in holding', moves: true },
        roomFirst: true,
        quality: { hold: { reason: 'the laboratory checks its sugar content' } },
        equipment: [{ id: 'pump', name: 'Lobe pump', kind: 'pump', does: 'Moves the batch.', failureModes: [] }],
      },
      {
        id: 'filler', name: 'Drum filler', area: 'process', kind: 'filler', cycleSeconds: 60,
        does: 'Fills one 200 kg drum.',
        inputs: [{ buffer: 'holding', take: 200 }],
        output: { buffer: 'filled', make: 1, unitName: 'Drum' },
        equipment: [{
          id: 'valve', name: 'Filling valve', kind: 'machine', does: 'Fills by weight.',
          failureModes: [{
            id: 'stuck', name: 'Filling valve stuck', cause: 'random', mtbfHours: 100000, effect: 'stop', priority: 'high',
            repair: { minutes: 20, by: 'maintenance', steps: ['Free the valve'], lockout: true },
          }],
        }],
      },
      {
        id: 'labeller', name: 'Drum labeller', area: 'process', kind: 'labeller', cycleSeconds: 30,
        does: 'Labels one drum.',
        inputs: [{ buffer: 'filled', take: 1 }],
        output: { buffer: 'drums', make: 1, unitName: 'Drum of lemonade' },
        equipment: [{
          id: 'head', name: 'Label head', kind: 'machine', does: 'Presses the label on.',
          signals: [{
            id: 'gap', name: 'Label gap', unit: 'mm', start: 0.5, initial: 0.95, warn: 1, limit: 3, risePerCycle: 0.1,
            basis: { text: 'Estimate for a worn peel plate.', estimate: true },
          }],
          failureModes: [{
            id: 'crooked', name: 'Peel plate worn', cause: 'wear', signal: 'gap', effect: 'defects', defectRate: 0.1, defect: 'Crooked label', priority: 'low',
            repair: { minutes: 10, by: 'maintenance', steps: ['Change the peel plate'], lockout: true },
          }],
        }],
      },
    ],
    sinks: ['drums'],
    people: [
      { id: 'ana', name: 'Ana Ruiz', role: 'operator' },
      { id: 'ben', name: 'Ben Okafor', role: 'quality' },
      { id: 'cal', name: 'Cal Reyes', role: 'maintenance' },
      { id: 'dee', name: 'Dee Ward', role: 'supervisor' },
      { id: 'eli', name: 'Eli Stone', role: 'engineer' },
    ],
    machines,
    flowsheet: drawing,
  };
}

const drawn = (id: string): FlowSymbol => flowsheet.symbols.find(candidate => candidate.id === id)!;
/** A shift in which a person plays quality, so a held batch stays held until the test releases it. */
const shift = (syrup?: number) => createSimulation(lemonade(syrup), { seed: 3, simulated: ['operator', 'maintenance', 'supervisor'] });

describe('a process flow drawing in a plant definition', () => {
  // Intent (the chosen layout, docs/dish-soap-plant.md): the drawing is checked against the plant's own stations,
  // tanks and data sheets, so it can never disagree with the simulation.
  it('accepts a drawing that draws every machine the plant has', () => {
    expect(checkDefinition(lemonade())).toEqual([]);
  });

  // Intent: the same. Every machine is on the drawing: a data sheet or a station left out is named.
  it('names a data sheet and a station the drawing leaves out', () => {
    const without = { ...flowsheet, symbols: flowsheet.symbols.filter(item => item.id !== 'pump' && item.id !== 'supply'), pipes: [] };
    expect(checkDefinition(lemonade(3000, without))).toEqual([
      'Data sheet P-11 has no symbol on the drawing.',
      'Data sheet EL-1 has no symbol on the drawing.',
      'Station transfer has no symbol on the drawing.',
    ]);
  });

  // Intent: the same. A symbol opens a data sheet and shows that sheet's own station or tank, never another's.
  it('names a symbol whose data sheet, station or tank is not its own', () => {
    const wrong: FlowsheetDef = {
      ...flowsheet,
      symbols: [
        ...flowsheet.symbols,
        symbol('spare', 'TK-99', 'tank', 440),
        { ...drawn('pump'), id: 'pump-2', stations: ['mixer'] },
        { ...drawn('water'), id: 'water-2', buffer: 'syrup' },
        { ...drawn('supply'), id: 'supply-2', x: 460 },
      ],
    };
    expect(checkDefinition(lemonade(3000, wrong))).toEqual([
      'Symbol spare opens data sheet "TK-99", which the plant does not have.',
      'Symbol pump-2 names station "mixer", which data sheet P-11 does not place its machine in.',
      'Symbol water-2 names buffer "syrup", which data sheet TK-1 does not place its machine in.',
      'Symbol supply-2 does not fit on the drawing.',
    ]);
  });

  // Intent: the same. A pipe carries a movement the plant really has, between two symbols the drawing has.
  it('names a pipe that carries nothing the plant moves', () => {
    const wrong: FlowsheetDef = {
      ...flowsheet,
      pipes: [
        { id: 'wrong-way', from: 'holding', to: 'vessel', carries: [{ station: 'mixer', buffer: 'holding' }], points: [[230, 50], [160, 50]] },
        { id: 'nowhere', from: 'vessel', to: 'drain', carries: [{ station: 'mixer', buffer: 'blend' }], points: [[160, 50], [160, 110]] },
        { id: 'empty', from: 'water', to: 'vessel', carries: [], points: [[50, 50]] },
      ],
      outlets: [{ sink: 'holding', x: 440, y: 50 }],
      batches: ['filler'],
    };
    expect(checkDefinition(lemonade(3000, wrong))).toEqual([
      'Pipe wrong-way: station mixer neither takes from buffer "holding" nor sends into it.',
      'Pipe nowhere ends at symbol "drain", which the drawing does not have.',
      'Pipe empty needs a point at each end.',
      'Pipe empty carries nothing.',
      'The drawing counts what leaves by "holding", which is not one of the plant\'s outputs.',
      'The drawing follows the batches of station filler, which has no phases.',
    ]);
  });
});

describe('a machine\'s stack light', () => {
  // Intent (requirement 4): a stack light per machine: green running, amber needs attention, red stopped or
  // faulted, blue needs a person; one lamp at a time.
  it('is green while its station works and blue while its work waits for a person', () => {
    const sim = shift();
    advance(sim, 10);
    expect(stackLight(sim, drawn('vessel'))).toEqual({ lamp: 'green', state: 'working', says: 'working' });
    expect(perform(sim, 'ana', 'pause', { station: 'mixer' }).ok).toBe(true);
    expect(stackLight(sim, drawn('vessel'))).toEqual({ lamp: 'blue', state: 'paused', says: 'paused' });
    perform(sim, 'ana', 'resume', { station: 'mixer' });
    // The batch is made at 1,200 s and pumped over by 1,800 s; from then it waits for quality's release.
    advance(sim, 1801);
    expect(stackLight(sim, drawn('pump'))).toEqual({ lamp: 'blue', state: 'held for quality', says: 'held for quality' });
  });

  // Intent: the same. Amber for a machine with nothing to work on, red for one a fault has stopped, and where one
  // data sheet covers two machines the light is the worse of the two.
  it('is amber while its station waits and red once a fault stops it, the worst of a line\'s machines winning', () => {
    const sim = shift();
    advance(sim, 10);
    expect(stackLight(sim, drawn('line'))).toEqual({ lamp: 'amber', state: 'starved', says: 'Drum filler is starved' });
    advance(sim, 1801);
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    advance(sim, 1810);
    expect(stackLight(sim, drawn('line'))).toEqual({ lamp: 'green', state: 'working', says: 'Drum filler is working' });
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    expect(stackLight(sim, drawn('line'))).toEqual({ lamp: 'red', state: 'stopped by a fault', says: 'Drum filler is stopped by a fault' });
  });

  // Intent: the same. A warning is "needs attention": the machine still runs, and its light is amber.
  it('turns amber on a running machine that asks for maintenance', () => {
    const sim = shift();
    advance(sim, 1801);
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    // The first drum is filled at 1,861 s and labelled by 1,891 s, which takes the label gap from 0.95 past 1 mm.
    advance(sim, 1900);
    expect(sim.alarms.filter(alarm => alarm.kind === 'warning').map(alarm => alarm.station)).toEqual(['labeller']);
    expect(stackLight(sim, drawn('line'))).toEqual({ lamp: 'amber', state: 'working', says: 'Drum labeller is working, with a maintenance warning' });
  });

  // Intent: the same, for machines no station runs. A tank asks for attention when a station waits for more than it
  // holds, a conveyor when it is full; a conveyor standing still and a machine the simulation does not run are dark.
  it('reads a tank as low when a station waits for it, a conveyor as running, full or idle, and a machine outside the simulation as dark', () => {
    const sim = shift(300);
    advance(sim, 10);
    expect(stackLight(sim, drawn('syrup'))).toEqual({ lamp: 'green', state: 'in service', says: 'in service' });
    expect(stackLight(sim, drawn('belt'))).toEqual({ lamp: null, state: 'idle', says: 'idle' });
    expect(stackLight(sim, drawn('supply'))).toEqual({ lamp: null, state: 'not simulated', says: 'not simulated' });
    // 300 kg is three of the four 100 kg doses: the fourth, at 750 s, finds the tank empty.
    advance(sim, 760);
    expect(stackLight(sim, drawn('syrup'))).toEqual({ lamp: 'amber', state: 'low', says: 'low: Mixing vessel waits for it' });
    expect(stackLight(sim, drawn('vessel'))).toEqual({ lamp: 'amber', state: 'starved', says: 'starved' });

    const line = shift();
    advance(line, 1801);
    perform(line, 'ana', 'pause', { station: 'labeller' });
    perform(line, 'ben', 'release-hold', { station: 'transfer' });
    // The filler is at work on the first drum, which it puts on the conveyor at 1,861 s.
    advance(line, 1810);
    expect(stackLight(line, drawn('belt'))).toEqual({ lamp: 'green', state: 'running', says: 'running' });
    // Three drums fill the conveyor at 1,981 s; the fourth has nowhere to go.
    advance(line, 2100);
    expect(stackLight(line, drawn('belt'))).toEqual({ lamp: 'amber', state: 'full', says: 'full' });
  });
});

describe('what a tank holds on the drawing', () => {
  // Intent (this step): tank levels move as the simulation runs. A vessel holds the batch it is making, before
  // the batch is finished.
  it('counts the batch a vessel is making as in the vessel', () => {
    const sim = shift();
    advance(sim, 10);
    // The 1,600 kg water charge is in; the vessel's own buffer is still empty.
    expect(contents(sim, drawn('vessel'))).toMatchObject({ amount: 1600, arriving: 0, fill: 0.64 });
    advance(sim, 460);
    // Two 100 kg syrup doses have joined it, at 300 s and 450 s.
    expect(contents(sim, drawn('vessel'))).toMatchObject({ amount: 1800, fill: 0.72 });
    expect(contents(sim, drawn('syrup'))).toMatchObject({ amount: 2800, arriving: 0 });
    expect(contents(sim, drawn('pump'))).toBeNull();
  });

  // Intent: the same. A batch pumped into a tank and not yet released is on its way in, apart from what the tank
  // has to give.
  it('shows a batch that waits for its release as arriving, and as held once released', () => {
    const sim = shift();
    advance(sim, 1801);
    expect(contents(sim, drawn('holding'))).toMatchObject({ amount: 0, arriving: 2000, fill: 0, arrivingFill: 0.4 });
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    // The filler takes its first 200 kg as soon as the batch is released.
    expect(contents(sim, drawn('holding'))).toMatchObject({ amount: 1800, arriving: 0, fill: 0.36, arrivingFill: 0 });
  });
});

describe('what moves on the drawing', () => {
  // Intent (this step): flows move as the simulation runs. A pipe into a batch vessel moves only in the phase that
  // takes from it.
  it('moves a pipe only while its station works on what the pipe carries', () => {
    const sim = shift();
    advance(sim, 10);
    expect(flowing(sim, { station: 'mixer', buffer: 'water' })).toBe(true);
    expect(flowing(sim, { station: 'mixer', buffer: 'syrup' })).toBe(false);
    expect(flowing(sim, { station: 'transfer', buffer: 'blend' })).toBe(false);
    advance(sim, 460);
    expect(flowing(sim, { station: 'mixer', buffer: 'water' })).toBe(false);
    expect(flowing(sim, { station: 'mixer', buffer: 'syrup' })).toBe(true);
    advance(sim, 1210);
    expect(flowing(sim, { station: 'transfer', buffer: 'blend' })).toBe(true);
    expect(flowing(sim, { station: 'transfer', buffer: 'holding' })).toBe(true);
    advance(sim, 1801);
    expect(flowing(sim, { station: 'transfer', buffer: 'holding' })).toBe(false);
  });

  // Intent: the same, without blinking. The labeller needs 30 s for a drum and gets one a minute, so it waits half
  // of the time; that gap between two drums is not a stop, and a wait that outlasts a minute is.
  it('keeps a machine moving through the gap between two units, and stops it once the wait is longer', () => {
    const sim = shift();
    advance(sim, 1801);
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    // The second drum is labelled by 1,951 s and the third arrives at 1,981 s.
    advance(sim, 1960);
    expect(sim.stations.labeller.status).toBe('starved');
    expect(flowing(sim, { station: 'labeller', buffer: 'filled' })).toBe(true);
    // The batch's tenth and last drum is filled at 2,401 s and labelled by 2,431 s; the next batch is not released.
    advance(sim, 2440);
    expect(flowing(sim, { station: 'labeller', buffer: 'filled' })).toBe(true);
    advance(sim, 2500);
    expect(flowing(sim, { station: 'labeller', buffer: 'filled' })).toBe(false);
    expect(stackLight(sim, drawn('belt'))).toEqual({ lamp: null, state: 'idle', says: 'idle' });
  });

  // Intent: the same, for a conveyor: it runs while something is put onto it or taken off it.
  it('runs a conveyor while a station fills or empties it', () => {
    const sim = shift();
    advance(sim, 10);
    expect(carrying(sim, 'filled')).toBe(false);
    advance(sim, 1801);
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    advance(sim, 1810);
    expect(carrying(sim, 'filled')).toBe(true);
  });
});

describe('the batch a vessel is making', () => {
  // Intent (this step): the batch and its phase are shown as the simulation runs.
  it('names the batch, its phase, the phase\'s place and how far the batch has got', () => {
    const sim = shift();
    advance(sim, 10);
    expect(batchNow(sim, 'mixer')).toMatchObject({ batch: { id: 'mixer-0001', number: 1 }, phase: { name: 'Charge water' }, index: 1, of: 4, lacks: [], last: null });
    advance(sim, 600);
    const dosing = batchNow(sim, 'mixer')!;
    expect(dosing).toMatchObject({ phase: { name: 'Dose syrup' }, index: 2, of: 4, lacks: [] });
    // 600 s of a 1,200 s batch.
    expect(dosing.done).toBeCloseTo(0.5, 6);
    expect(batchNow(sim, 'filler')).toBeNull();
  });

  // Intent: the same. A phase that waits says what it waits for, and between batches the last one is still named.
  it('says what a waiting phase lacks, and keeps the last batch between batches', () => {
    const short = shift(300);
    advance(short, 760);
    const waiting = batchNow(short, 'mixer')!;
    expect(waiting.phase?.name).toBe('Dose syrup');
    expect(waiting.lacks.map(buffer => buffer.name)).toEqual(['Syrup tank']);
    // Three of the four doses are done: 300 s of charging and 450 s of dosing, of 1,200 s.
    expect(waiting.done).toBeCloseTo(750 / 1200, 6);

    const sim = shift();
    // The pump takes the first batch as soon as it is made, at 1,200 s, so the second batch is charging by 1,300 s.
    advance(sim, 1300);
    expect(batchNow(sim, 'mixer')).toMatchObject({ batch: { number: 2 }, phase: { name: 'Charge water' }, last: { id: 'mixer-0001', made: 'Batch 0001' } });
  });
});
