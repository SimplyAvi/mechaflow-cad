/* A lemonade plant for tests of the plant layer's process flow drawing and the screen that draws it: a syrup tank and
 * a water tank feed a mixing vessel that makes a 2,000 kg batch in phases, a pump moves the batch to a holding tank
 * where it waits for the laboratory, and a line fills 200 kg drums and labels them. It has a data sheet for every
 * machine, one of them for a machine the simulation does not run, and a drawing of them all. */
import { createSimulation, type DataSheet, type FlowSymbol, type FlowsheetDef, type PlantDefinition, type SheetPlace, type Simulation } from '../plant/sim';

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

export const lemonadeSymbol = (id: string, tag: string, shape: FlowSymbol['shape'], x: number, place: Pick<FlowSymbol, 'stations' | 'buffer'> = {}): FlowSymbol =>
  ({ id, sheet: tag, shape, x, y: 20, w: 40, h: 60, ...place });

export const lemonadeFlowsheet: FlowsheetDef = {
  width: 480,
  height: 120,
  sections: [{ area: 'process', x: 0, y: 0, w: 480, h: 120 }],
  symbols: [
    lemonadeSymbol('water', 'TK-1', 'tank', 10, { buffer: 'water' }),
    lemonadeSymbol('syrup', 'TK-2', 'tank', 60, { buffer: 'syrup' }),
    lemonadeSymbol('vessel', 'V-10', 'vessel', 120, { stations: ['mixer'], buffer: 'blend' }),
    lemonadeSymbol('pump', 'P-11', 'pump', 180, { stations: ['transfer'] }),
    lemonadeSymbol('holding', 'TK-20', 'tank', 230, { buffer: 'holding' }),
    lemonadeSymbol('line', 'L-30', 'machine', 290, { stations: ['filler', 'labeller'] }),
    lemonadeSymbol('belt', 'CV-31', 'conveyor', 340, { buffer: 'filled' }),
    lemonadeSymbol('supply', 'EL-1', 'cabinet', 400),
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
export function lemonade(syrup = 3000, drawing: FlowsheetDef = lemonadeFlowsheet): PlantDefinition {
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

/** A shift in which a person plays quality, so a held batch stays held until the test releases it. */
export const lemonadeShift = (syrup?: number): Simulation => createSimulation(lemonade(syrup), { seed: 3, simulated: ['operator', 'maintenance', 'supervisor'] });
