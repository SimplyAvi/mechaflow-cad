/* The car plant's general assembly: the painted body trimmed with its harness, seals, carpet and lights, fitted with
 * its cockpit and glass, married to its powertrain module from below, then given its wheels, seats, front and rear
 * ends and its fluids. Most of the work is people's, with robots for the heavy and exact jobs: the cockpit, the glass
 * and its adhesive, the wheels and the seats. */
import { mf1 } from '../../../car/design';
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { carPart, conveyor, crew, estimate, gripJam, kit, MODELS, nutrunners, robotCell, robots, servoFault, sharedSpace, source } from './kit';

const trimKit = kit('ga-trim', 'the harness, door hardware and windows, mirrors, seals, pedals, brake master cylinder, belts, curtain airbags, carpet, headliner and trim');
const glassKit = kit('ga-glazing', 'the windscreen, rear and quarter glass');
const marriageKit = kit('ga-marriage', 'the exhaust, fuel tank and chassis fasteners');
const chassisKit = kit('ga-chassis', 'the brake lines, ABS unit, underbody panels, wheel arch liners and fuel vapour canister');
const wheelKit = kit('ga-wheels', 'the wheels and tyres, mounted and balanced, and their bolts');
const seatKit = kit('ga-seats', 'the seats and side airbags');
const finalKit = kit('ga-final', 'the front and rear ends, lamps, radiator and condenser, air intake, battery, engine control unit, steering wheel, wipers, console and boot trim');

/** A fluid the fill station puts in each car, from its tank, by the part it is on the MF-1 parts list. The amounts
 * are the list's, except fuel: a plant puts in only enough to drive the car off the line and onto the trucks. */
export const fluids: Array<{ id: string; part: string; name: string; take: number; measure: 'litre' | 'kilogram'; density?: number }> = [
  { id: 'engine-oil', part: 'fluids.engine-oil', name: 'Engine oil', take: mf1.engine.oilL, measure: 'litre' },
  { id: 'coolant', part: 'fluids.coolant', name: 'Coolant', take: mf1.engine.coolantL, measure: 'litre' },
  { id: 'fuel', part: 'fluids.fuel', name: 'Fuel', take: 6, measure: 'litre' },
  { id: 'gear-oil', part: 'fluids.gear-oil', name: 'Gearbox oil', take: 1.9, measure: 'litre' },
  { id: 'brake-fluid', part: 'fluids.brake-fluid', name: 'Brake fluid', take: 0.8, measure: 'litre' },
  // Liquid R-1234yf weighs about 1.1 kg a litre.
  { id: 'refrigerant', part: 'fluids.refrigerant', name: 'Refrigerant R-1234yf', take: carPart('fluids.refrigerant').unitMassKg, measure: 'kilogram', density: 1.1 },
  { id: 'washer-fluid', part: 'fluids.washer-fluid', name: 'Washer fluid', take: 3, measure: 'litre' },
];

export const areas: AreaDef[] = [
  { id: 'assembly', name: 'General assembly', does: 'Builds the painted body into a car: trim, cockpit, glass, powertrain, wheels, seats and fluids.' },
];

const line = (id: string, name: string, initial = 1): BufferDef => ({ id, name, capacity: 3, measure: 'count', kind: 'conveyor', area: 'assembly', initial });

export const buffers: BufferDef[] = [
  ...[trimKit, glassKit, marriageKit, chassisKit, wheelKit, seatKit, finalKit].map(item => ({ ...item.buffer, area: 'assembly' })),
  ...fluids.map((fluid): BufferDef => ({
    id: `${fluid.id}-tank`, name: `${fluid.name} tank`, capacity: fluid.measure === 'kilogram' ? 200 : 2000, measure: fluid.measure, kind: 'tank', area: 'assembly',
    density: fluid.density,
  })),
  line('trim-line', 'Trim line'),
  line('cockpit-line-out', 'Bodies with their cockpit'),
  line('glazed', 'Glazed bodies'),
  line('married', 'Bodies on their powertrain'),
  line('chassis-done', 'Cars to wheel fitting'),
  line('on-wheels', 'Cars on their wheels'),
  line('seated', 'Cars with their seats'),
  line('fill-queue', 'Cars to the fluid fill'),
];

export const sources: SourceDef[] = [
  ...[trimKit, glassKit, marriageKit, chassisKit, wheelKit, seatKit, finalKit].map(item => item.source),
  ...fluids.map((fluid): SourceDef => ({
    id: `${fluid.id}-supply`, name: `${fluid.name} pumped from the bulk store`, into: `${fluid.id}-tank`,
    quantity: fluid.measure === 'kilogram' ? 50 : 500, unitName: `${fluid.name} batch`,
  })),
];

const durrFill = source('Dürr compact filling stations', 'https://durr.com/en/products/final-assembly/filling-technology/compact-filling-stations');

export const stations: StationDef[] = [
  {
    id: 'ga-trim', name: 'Trim line', area: 'assembly', kind: 'trim-line', cycleSeconds: 56,
    does: 'People fit the wiring harness, door hardware and windows, mirrors, seals, pedals, brake master cylinder, carpet, headliner, belts, curtain airbags and trim as the body moves on the line.',
    inputs: [{ buffer: 'painted-store', take: 1 }, trimKit.input], output: { buffer: 'trim-line', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    quality: { defectRate: 0.004, defect: 'Water leak at a door seal' },
    equipment: [
      crew('team', 14, 'Fit the trim and harness in the order the line\'s screens show for this car.'),
      robots('cobots', 2, 'cobots', MODELS.cobot, 'Press the door seals and run the headliner clips beside the team, as BMW Spartanburg does on its door line.', [gripJam('Seal roller slipped', 300)]),
      conveyor('skillet', 'Skillet conveyor', 'Carries each body at working height on a moving floor the team walks on.', 6000),
    ],
  },
  {
    id: 'ga-cockpit', name: 'Cockpit fitting', area: 'assembly', kind: 'robot-install', cycleSeconds: 56,
    does: 'A robot swings the cockpit module in through the front door opening and holds it while it is bolted to the body.',
    inputs: [{ buffer: 'trim-line', take: 1 }, { buffer: 'cockpit-store', take: 1 }], output: { buffer: 'cockpit-line-out', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    equipment: [
      robots('robot', 1, 'cockpit robot', MODELS.largeHandler, 'Carries the cockpit into the body, as HMMA\'s one cockpit robot does.', [gripJam('Cockpit not located on its pins', 200), servoFault(30000)]),
      nutrunners('nutrunners', 2, 'the cockpit\'s beam bolts'),
      crew('team', 2, 'Connect the cockpit harness and the steering column.'),
    ],
  },
  {
    id: 'ga-glazing', name: 'Glazing cell', area: 'assembly', kind: 'robot-install', cycleSeconds: 56,
    does: 'Robots prime the glass, lay a bead of urethane round its edge, and set the windscreen and rear and quarter glass into the body.',
    inputs: [{ buffer: 'cockpit-line-out', take: 1 }, glassKit.input], output: { buffer: 'glazed', make: 1, unitName: 'Car' },
    cell: robotCell,
    quality: { defectRate: 0.004, defect: 'Water leak at a glass bead' },
    equipment: [
      robots('glass', 2, 'glass setting robots', MODELS.largeHandler, 'Lift each glass with suction cups, centre it by camera and press it into place.', [gripJam('Glass not picked', 300)]),
      robots('urethane', 2, 'adhesive robots', MODELS.mediumHandler, 'Run the urethane bead round each glass with a camera checking it unbroken.', [{ ...gripJam('Urethane nozzle clogged', 150), id: 'nozzle' }]),
    ],
  },
  {
    id: 'ga-marriage', name: 'Marriage', area: 'assembly', kind: 'marriage', cycleSeconds: 56,
    does: 'A driverless carrier lifts the powertrain module up into the body from below while it moves with the line; robots and people bolt them together and fit the exhaust and fuel tank.',
    inputs: [{ buffer: 'glazed', take: 1 }, { buffer: 'module-store', take: 1 }, marriageKit.input], output: { buffer: 'married', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    equipment: [
      {
        ...conveyor('carrier', 'Marriage carrier', 'Lifts the module into the body and holds it while it is bolted.', 3000, 'vehicle'),
        model: { name: MODELS.marriageCarrier.name, basis: MODELS.marriageCarrier.basis }, spec: MODELS.marriageCarrier.spec,
      },
      nutrunners('nutrunners', 6, 'the strut tops and subframe bolts'),
      crew('team', 4, 'Guide the module up, fit the exhaust and fuel tank, and connect the lines.'),
    ],
  },
  {
    id: 'ga-chassis', name: 'Chassis line', area: 'assembly', kind: 'chassis-line', cycleSeconds: 56,
    does: 'People fit the brake lines, ABS unit, wheel speed sensors, underbody panels, wheel arch liners and fuel vapour canister from under the raised car.',
    inputs: [{ buffer: 'married', take: 1 }, chassisKit.input], output: { buffer: 'chassis-done', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    equipment: [
      crew('team', 8, 'Work under the car on its overhead hanger.'),
      nutrunners('nutrunners', 4, 'the brake line unions and ABS bolts'),
      conveyor('hangers', 'Overhead hanger conveyor', 'Carries each car at a height to work under.', 6000),
    ],
  },
  {
    id: 'ga-wheels', name: 'Wheel fitting', area: 'assembly', kind: 'robot-install', cycleSeconds: 56,
    does: 'Robots carry each wheel to its hub and run all its bolts in at once with five-spindle nutrunner heads.',
    inputs: [{ buffer: 'chassis-done', take: 1 }, wheelKit.input], output: { buffer: 'on-wheels', make: 1, unitName: 'Car' },
    cell: robotCell,
    equipment: [
      {
        ...robots('robots', 2, 'wheel robots', MODELS.largeHandler, 'Pick the wheel, find the hub\'s bolt holes by camera and fit it.', [gripJam('Wheel bolt not started', 150)]),
        spec: [...MODELS.largeHandler.spec, ['Tool', 'Five-spindle nutrunner head']],
      },
      {
        ...nutrunners('heads', 2, 'the wheel bolts'),
        name: '2 five-spindle nutrunner heads',
        model: { name: 'Robot wheel nutrunner head', basis: source('US patent 9757827: wheel mounting robot', 'https://patents.google.com/patent/US9757827B2/en') },
      },
    ],
  },
  {
    id: 'ga-seats', name: 'Seat fitting', area: 'assembly', kind: 'robot-install', cycleSeconds: 56,
    does: 'Two robots carry the front and rear seats in through the door openings; people bolt them down and plug in their airbags.',
    inputs: [{ buffer: 'on-wheels', take: 1 }, seatKit.input], output: { buffer: 'seated', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    equipment: [
      robots('robots', 2, 'seat robots', MODELS.largeHandler, 'Carry the seats into the car, as HMMA\'s two seat robots do.', [gripJam('Seat not located on its studs', 250), servoFault(30000)]),
      nutrunners('nutrunners', 2, 'the seat and belt anchor bolts'),
      crew('team', 2, 'Bolt the seats down and plug in their airbags.'),
    ],
  },
  {
    id: 'ga-final', name: 'Final line', area: 'assembly', kind: 'final-line', cycleSeconds: 56,
    does: 'People fit the bumper beams and fascias, lamps, radiator pack, battery, steering wheel and its airbag, wipers, console and the rest.',
    inputs: [{ buffer: 'seated', take: 1 }, { buffer: 'fascia-store', take: 1 }, finalKit.input], output: { buffer: 'fill-queue', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    quality: { defectRate: 0.004, defect: 'Electrical connector not latched' },
    equipment: [
      crew('team', 12, 'Fit the front and rear ends and the last parts inside.'),
      nutrunners('nutrunners', 4, 'the steering wheel, bumper beam and battery bolts'),
    ],
  },
  {
    id: 'ga-fill', name: 'Fluid fill', area: 'assembly', kind: 'fill-station', cycleSeconds: 56,
    does: 'Pulls a vacuum on each circuit to check it holds, then fills the engine oil, coolant, fuel, gearbox oil, brake fluid, refrigerant and washer fluid.',
    inputs: [{ buffer: 'fill-queue', take: 1 }, ...fluids.map(fluid => ({ buffer: `${fluid.id}-tank`, take: fluid.take }))],
    output: { buffer: 'to-eol', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    quality: { defectRate: 0.002, defect: 'Brake circuit not fully filled' },
    equipment: [{
      id: 'fillers', name: '4 filling stations', kind: 'machine', count: 4,
      does: 'Each couples an adapter to a filler neck, evacuates the circuit, checks it for leaks and fills it to its amount.',
      model: { name: 'Dürr compact filling system', basis: durrFill },
      spec: [['Adapters', 'up to 2 a station'], ['Footprint', '1,250 x 850 mm']],
      failureModes: [
        { ...gripJam('Fill adapter seal leaking', 200), id: 'adapter', repair: { minutes: 4, by: 'operator', steps: ['Park the adapter', 'Change its seal', 'Reset and restart the fill'], lockout: false } },
        {
          id: 'vacuum', name: 'Vacuum pump fault', cause: 'random', mtbfHours: 4000, effect: 'stop', priority: 'high',
          repair: { minutes: 30, by: 'maintenance', steps: ['Lock out the station', 'Change the vacuum pump', 'Run a test fill on the master circuit'], spare: 'Vacuum pump', lockout: true },
          basis: estimate('Per station.'),
        },
      ],
    }],
  },
];
