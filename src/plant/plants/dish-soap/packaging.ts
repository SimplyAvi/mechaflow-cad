/* Packaging line L-401: bottles unscrambled, rinsed, filled and capped, labelled, coded, weighed and inspected, packed
 * twelve to a case, and the cases stacked, wrapped and labelled as pallets
 * (docs/dish-soap-plant.md#packaging-line-l-401). Bottles, caps, labels, cases, pallets and film are counted, never
 * weighed, so the plant's mass balance is of soap alone. */
import type { BufferDef, SafetyCellDef, SourceDef, StationDef } from '../../sim';
import { drives, m3, part } from './parts';
import { BOTTLES_PER_CASE, CASES_PER_PALLET, DEFECTS, DENSITY, FILL_KG, RATE, fillBasis, palletBasis } from './recipe';
import { cite, citeEstimate, estimate } from './sources';

/** Seconds a machine rated at this many a minute takes for one. */
const each = (perMinute: number): number => 60 / perMinute;

/** Litres of free air one bottle's rinse uses, and one case's lift by the palletiser's vacuum gripper. Both are
 * estimates: a one-second blow through a 3 mm nozzle at 6 bar, and a vacuum generator held through one lift. */
export const RINSE_AIR_L = 10;
export const GRIP_AIR_L = 20;

export const DEFECT = { underfilled: 'Underfilled', label: 'Label out of place', code: 'Code unreadable' } as const;

const LAYERS = 6;
const LEDGER = 1_000_000;

const guardDoors: SafetyCellDef = {
  guards: ['interlocked-door'],
  stopCategory: 1,
  describe: 'Guard doors with coded interlock switches: opening one brakes the machine to a stop, and it starts again only after a person closes the door, resets and starts it.',
  basis: cite('iso14119', 'ISO 14119: interlocking devices are chosen and fitted so they are hard to defeat.'),
};

const caseCell: SafetyCellDef = {
  guards: ['interlocked-door', 'light-curtain'],
  stopCategory: 1,
  describe: 'Guard doors, and a light curtain where blanks and cases go in and out; either brakes the machine to a stop until a person resets it.',
  basis: cite('stop-cats', 'IEC 60204-1 stop category 1: brake to a stop, then cut power.'),
};

const robotCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door', 'light-curtain'],
  stopCategory: 1,
  describe: 'A fence round the robot, a gate switch and a light curtain where pallets leave: the robot stops before anyone reaches it and restarts only after a reset from outside the cell.',
  basis: cite('mach-directive', 'Directive 2006/42/EC: releasing a stop never restarts a machine; a person resets, then starts as a separate action.'),
};

const wrapperZone: SafetyCellDef = {
  guards: ['interlocked-door', 'light-curtain'],
  stopCategory: 1,
  describe: 'A gate and a photoeye across the turntable\'s zone: the turntable stops when either trips, and starts again only after a reset.',
  basis: cite('stop-cats', 'IEC 60204-1 stop category 1: brake to a stop, then cut power.'),
};

const conveyor = (id: string, name: string, capacity: number): BufferDef => ({ id, name, capacity, measure: 'count', kind: 'conveyor', area: 'packaging' });
const store = (id: string, name: string, capacity: number): BufferDef => ({ id, name, capacity, measure: 'count', kind: 'storage', area: 'packaging' });

export const buffers: BufferDef[] = [
  store('bottle-hopper', 'Empty bottle hopper', 1000),
  conveyor('unscrambled', 'Conveyor to the rinser', 30),
  conveyor('acc-filler', 'Accumulation table before the filler', 360),
  { id: 'filler-bowl', name: 'FL-403 filler bowl', capacity: m3(0.2, DENSITY.product), measure: 'kilogram', kind: 'tank', area: 'packaging', density: DENSITY.product },
  store('caps', 'Cap sorter', 600),
  conveyor('acc-labeller', 'Accumulation table before the labeller', 240),
  store('labels', 'Label reels', 800),
  conveyor('labelled', 'Conveyor to the coder', 30),
  conveyor('coded', 'Conveyor to the checkweigher', 30),
  conveyor('weighed', 'Conveyor to the vision system', 30),
  conveyor('acc-packer', 'Accumulation table before the case packer', 240),
  store('rejects', 'Reject bin', 60),
  store('scrap', 'Emptied bottles for recycling', LEDGER),
  store('case-blanks', 'Case blank magazine', 200),
  conveyor('erected-cases', 'Erected case conveyor', 10),
  conveyor('packed-cases', 'Conveyor to the case sealer', 10),
  conveyor('case-conveyor', 'Case conveyor to the palletiser', 3 * CASES_PER_PALLET / LAYERS),
  store('empty-pallets', 'Empty pallet stack', 20),
  conveyor('pallets-to-wrap', 'Pallet conveyor to the wrapper', 2),
  store('film', 'Stretch film', 20),
  conveyor('wrapped', 'Pallet conveyor to the labeller', 2),
  store('pallet-labels', 'Pallet label printer', 40),
  store('warehouse', 'Finished pallets to the warehouse', LEDGER),
];

export const sources: SourceDef[] = [
  { id: 'bottles', name: 'Empty 500 mL bottles, by the box', into: 'bottle-hopper', quantity: 500, unitName: 'Empty bottle' },
  { id: 'cap-supply', name: '28 mm screw caps', into: 'caps', quantity: 300, unitName: 'Cap' },
  { id: 'label-supply', name: 'Front and back labels on reels', into: 'labels', quantity: 400, unitName: 'Label' },
  { id: 'blank-supply', name: 'Flat case blanks', into: 'case-blanks', quantity: 100, unitName: 'Case blank' },
  { id: 'pallet-supply', name: 'Empty 1,200 by 1,000 mm pallets', into: 'empty-pallets', quantity: 10, unitName: 'Empty pallet' },
  { id: 'film-supply', name: 'Stretch film, a pallet\'s wrap at a time', into: 'film', quantity: 10, unitName: 'Film wrap' },
  { id: 'pallet-label-supply', name: 'Blank pallet labels', into: 'pallet-labels', quantity: 20, unitName: 'Pallet label' },
];

export const stations: StationDef[] = [
  {
    id: 'unscrambler', name: 'UN-401 bottle unscrambler', area: 'packaging', kind: 'unscrambler', cycleSeconds: each(RATE.upstream),
    does: 'Turns bottles from the bulk hopper upright and spaced onto the conveyor, 180 a minute.',
    inputs: [{ buffer: 'bottle-hopper', take: 1 }],
    output: { buffer: 'unscrambled', make: 1, unitName: 'Empty bottle' },
    power: drives(3, 'the unscrambler\'s 3 kW drive'),
    cell: guardDoors,
    equipment: [part('sorter', 'Rotary sorting bowl', 'machine', 'Orients each bottle neck up and hands it to the conveyor.', [['Rate', '180 bottles a minute'], ['Drive', '3 kW']])],
  },
  {
    id: 'rinser', name: 'AR-402 air rinser', area: 'packaging', kind: 'air-rinser', cycleSeconds: each(RATE.upstream),
    does: 'Turns each bottle over and blows it out with clean, ionised compressed air.',
    inputs: [{ buffer: 'unscrambled', take: 1 }, { buffer: 'air', take: RINSE_AIR_L }],
    output: { buffer: 'acc-filler', make: 1, unitName: 'Rinsed bottle' },
    power: drives(1.5, 'the rinser\'s 1.5 kW drive'),
    equipment: [
      part('grippers', 'Inverting grippers', 'machine', 'Carry each bottle neck down over a nozzle.', [['Rate', '180 bottles a minute']]),
      part('nozzles', 'Ionised air nozzles', 'tool', 'Blow dust out with dry, oil-free air.', [['Air a bottle', `${RINSE_AIR_L} L of free air (estimate)`]]),
    ],
  },
  {
    id: 'filler', name: 'FL-403 filler and CP-404 capper', area: 'packaging', kind: 'filler-capper', cycleSeconds: each(RATE.filler),
    does: 'Fills each bottle to 520.0 g from the bottom up and screws its cap on; one monoblock, so a stop of either stops both and no filled bottle stands open.',
    inputs: [{ buffer: 'filler-bowl', take: FILL_KG }, { buffer: 'acc-filler', take: 1 }, { buffer: 'caps', take: 1 }],
    output: { buffer: 'acc-labeller', make: 1, unitName: 'Bottle' },
    power: drives(6.25, 'the 5.5 kW drive the filler and capper share and the 0.75 kW cap elevator'),
    quality: { defectRate: DEFECTS.underfilled, defect: DEFECT.underfilled },
    cell: guardDoors,
    equipment: [
      part('filling-heads', 'FL-403 filling heads', 'machine', 'Net-weight filling valves, each on its own load cell.', [
        ['Heads', '24'], ['Rate', '120 bottles a minute'], ['Target', `520.0 g (${fillBasis.text})`], ['Spread', '1.0 g standard deviation (estimate)'],
      ]),
      part('capping-heads', 'CP-404 capping heads', 'machine', 'Chucks that place and tighten a 28 mm cap to its torque.', [['Heads', '8'], ['Cap', '28 mm screw cap']]),
    ],
  },
  {
    id: 'labeller', name: 'LB-405 labeller', area: 'packaging', kind: 'labeller', cycleSeconds: each(RATE.downstream),
    does: 'Applies a front and a back pressure-sensitive label to each bottle.',
    inputs: [{ buffer: 'acc-labeller', take: 1 }, { buffer: 'labels', take: 2 }],
    output: { buffer: 'labelled', make: 1, unitName: 'Bottle' },
    power: drives(4, 'the labeller\'s 4 kW drive'),
    quality: { defectRate: DEFECTS.label, defect: DEFECT.label },
    cell: guardDoors,
    equipment: [part('heads', 'Front and back label heads', 'machine', 'Peel each label off its liner onto the passing bottle.', [['Rate', '150 bottles a minute'], ['Placement', 'within ±0.5 mm']])],
  },
  {
    id: 'coder', name: 'CD-406 lot and date coder', area: 'packaging', kind: 'coder', cycleSeconds: each(RATE.downstream),
    does: 'Prints the lot, the best-before date and the time on each bottle\'s shoulder.',
    inputs: [{ buffer: 'labelled', take: 1 }],
    output: { buffer: 'coded', make: 1, unitName: 'Bottle' },
    power: drives(0.2, 'the coder\'s 0.2 kW'),
    quality: { defectRate: DEFECTS.code, defect: DEFECT.code },
    equipment: [part('printhead', 'Continuous ink jet printhead', 'machine', 'Prints two lines of text at line speed.')],
  },
  {
    id: 'checkweigher', name: 'CW-407 checkweigher', area: 'packaging', kind: 'checkweigher', cycleSeconds: each(RATE.downstream),
    does: 'Weighs every bottle in motion and pushes any outside its limits into the reject bin.',
    inputs: [{ buffer: 'coded', take: 1 }],
    output: { buffer: 'weighed', make: 1, unitName: 'Bottle' },
    reject: 'rejects',
    power: drives(1, 'the checkweigher\'s 1 kW'),
    quality: {
      inspects: {
        detection: 1, checks: 'The weight of every bottle against 502.0 g, the lowest the average-quantity rules allow one bottle', method: 'Weighing in motion',
        finds: [DEFECT.underfilled],
        basis: citeEstimate('eec76-211', 'T1 is 485 mL, 502.0 g at 1.035 g/mL; the checkweigher rejects every bottle below it.'),
      },
    },
    equipment: [
      part('weigh-cell', 'Weigh cell and belt', 'sensor', 'Weighs each bottle as it crosses.', [['Rate', '150 bottles a minute'], ['Spread', '0.3 g standard deviation (estimate)']]),
      part('rejector', 'Air-blast rejector', 'tool', 'Pushes a bottle off the line and confirms it went.'),
    ],
  },
  {
    id: 'vision', name: 'VI-408 vision inspection', area: 'packaging', kind: 'vision', cycleSeconds: each(RATE.downstream),
    does: 'Checks every bottle\'s cap height, label presence and position, and that its code can be read, and rejects those that fail.',
    inputs: [{ buffer: 'weighed', take: 1 }],
    output: { buffer: 'acc-packer', make: 1, unitName: 'Bottle' },
    reject: 'rejects',
    power: drives(0.3, 'the cameras and lights, 0.3 kW'),
    quality: {
      inspects: {
        detection: 0.99, checks: 'Cap height, label presence and position, and a readable code', method: 'Cameras with a reference image',
        finds: [DEFECT.label, DEFECT.code],
        basis: estimate('Estimate: the cameras find 99 of 100 faulty labels and codes.'),
      },
    },
    equipment: [part('cameras', 'Cameras and lighting', 'sensor', 'Compare each bottle with the product\'s reference image.', [['Rate', '150 bottles a minute']])],
  },
  {
    id: 'rework', name: 'Rework bench', area: 'packaging', kind: 'rework', cycleSeconds: 30,
    does: 'An operator empties each rejected bottle into the rework tank TK-363 and sends the bottle to recycling.',
    inputs: [{ buffer: 'rejects', take: 1 }],
    output: { buffer: 'tk-363', make: FILL_KG, unitName: 'Rework soap', contents: true },
    also: [{ name: 'Emptied bottle', buffer: 'scrap', quantity: 1, unitName: 'Emptied bottle' }],
    equipment: [part('rack', 'Draining rack', 'tool', 'Holds opened bottles upside down over a funnel to the rework tank.')],
  },
  {
    id: 'case-erector', name: 'CE-410 case erector', area: 'packaging', kind: 'case-erector', cycleSeconds: each(RATE.cases),
    does: 'Forms a case from a flat blank and glues its bottom flaps.',
    inputs: [{ buffer: 'case-blanks', take: 1 }],
    output: { buffer: 'erected-cases', make: 1, unitName: 'Erected case' },
    power: drives(7, 'a 4 kW servo drive and the 3 kW hot-melt unit'),
    cell: caseCell,
    equipment: [part('former', 'Case former', 'machine', 'Opens the blank, folds its flaps and glues them.', [['Rate', '12 cases a minute']])],
  },
  {
    id: 'case-packer', name: 'PK-411 case packer', area: 'packaging', kind: 'case-packer', cycleSeconds: each(RATE.cases),
    does: 'Collates twelve bottles and lowers them into an erected case.',
    inputs: [{ buffer: 'acc-packer', take: BOTTLES_PER_CASE }, { buffer: 'erected-cases', take: 1 }],
    output: { buffer: 'packed-cases', make: 1, unitName: 'Case' },
    power: drives(5, 'the packer\'s 5 kW servo drives'),
    cell: caseCell,
    equipment: [part('pick-head', 'Collating table and pick head', 'machine', 'Groups three rows of four bottles and places them.', [['Rate', '12 cases a minute'], ['Bottles a case', String(BOTTLES_PER_CASE)]])],
  },
  {
    id: 'case-sealer', name: 'CS-412 case sealer', area: 'packaging', kind: 'case-sealer', cycleSeconds: each(RATE.cases),
    does: 'Folds and glues the top flaps of each packed case.',
    inputs: [{ buffer: 'packed-cases', take: 1 }],
    output: { buffer: 'case-conveyor', make: 1, unitName: 'Case' },
    power: drives(6, 'a 3 kW drive and the 3 kW hot-melt unit'),
    cell: caseCell,
    equipment: [part('sealer', 'Flap folder and glue nozzles', 'machine', 'Closes the case with hot-melt glue.', [['Rate', '12 cases a minute']])],
  },
  {
    id: 'palletiser', name: 'PZ-413 palletiser', area: 'packaging', kind: 'palletiser', cycleSeconds: 570,
    does: 'A robot stacks 108 cases on a pallet, 18 to a layer and 6 layers high.',
    inputs: [
      { buffer: 'empty-pallets', take: 1 }, { buffer: 'case-conveyor', take: CASES_PER_PALLET }, { buffer: 'air', take: CASES_PER_PALLET * GRIP_AIR_L },
    ],
    output: { buffer: 'pallets-to-wrap', make: 1, unitName: 'Pallet' },
    phases: [
      {
        id: 'place-pallet', name: 'Place a pallet', kind: 'charge', seconds: 30, takes: [{ buffer: 'empty-pallets', take: 1 }],
        does: 'The dispenser sets an empty pallet in the cell.', basis: estimate('Estimate: half a minute to set a pallet down and square it.'),
      },
      {
        id: 'stack', name: 'Stack six layers', kind: 'charge', seconds: 540, steps: LAYERS,
        takes: [{ buffer: 'case-conveyor', take: CASES_PER_PALLET }, { buffer: 'air', take: CASES_PER_PALLET * GRIP_AIR_L }],
        does: 'The vacuum gripper lifts cases at 12 a minute, a layer of 18 in a minute and a half; a layer waits until its cases have arrived.',
        basis: palletBasis,
      },
    ],
    power: drives(6, 'the robot\'s 6 kW'),
    cell: robotCell,
    equipment: [
      part('robot', 'Palletising robot', 'robot', 'A four-axis robot that places each case in its layer pattern.', [['Rate', '12 cases a minute'], ['Case', 'about 7 kg (estimate)']]),
      part('gripper', 'Vacuum gripper', 'tool', 'Holds a case by vacuum made from compressed air.', [
        ['Vacuum', `5 to 60%, 30% usual for cardboard (${cite('vgp30').text})`], ['Air a case', `${GRIP_AIR_L} L of free air (estimate)`],
      ]),
    ],
  },
  {
    id: 'wrapper', name: 'SW-414 stretch wrapper', area: 'packaging', kind: 'stretch-wrapper', cycleSeconds: 120,
    does: 'Turns each pallet while a carriage wraps it in stretch film, so it travels in one piece.',
    inputs: [{ buffer: 'pallets-to-wrap', take: 1 }, { buffer: 'film', take: 1 }],
    output: { buffer: 'wrapped', make: 1, unitName: 'Wrapped pallet' },
    power: drives(3, 'the wrapper\'s 3 kW'),
    cell: wrapperZone,
    equipment: [part('turntable', 'Turntable and film carriage', 'machine', 'Wraps 30 pallets an hour.', [['Rate', '30 pallets an hour']])],
  },
  {
    id: 'pallet-labeller', name: 'PL-415 pallet labeller', area: 'packaging', kind: 'pallet-labeller', cycleSeconds: 20,
    does: 'Prints a scannable label that names the pallet\'s contents and lots, and puts one on two faces.',
    inputs: [{ buffer: 'wrapped', take: 1 }, { buffer: 'pallet-labels', take: 2 }],
    output: { buffer: 'warehouse', make: 1, unitName: 'Pallet of dish soap' },
    power: drives(0.5, 'the labeller\'s 0.5 kW'),
    equipment: [part('applicator', 'Print-and-apply head', 'machine', 'Prints a GS1 pallet label and applies it to two faces.')],
  },
];
