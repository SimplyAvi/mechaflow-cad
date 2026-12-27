/* The car plant's module shop: the suspension's subframe, arms and twist beam pressed and arc welded, the cockpit
 * built on its cross-car beam, the bumper fascias moulded and painted, and the engine, gearbox and suspension built
 * into one powertrain module on a driverless carrier, ready to be married to the body. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { arcWelders, carPart, conveyor, crew, estimate, gripJam, kit, MODELS, nutrunners, pressCell, robotCell, robots, servoFault, sharedSpace, source } from './kit';

const cockpitKit = kit('cockpit-line', 'the instrument panel, heater and its controls, steering column, passenger airbag and electronics');
const moduleKit = kit('module-line', 'the struts, springs, hubs, brakes, steering rack, clutch, drive shafts, mounts, catalyst and air conditioning compressor');
const fasciaMelt = Math.round((carPart('body.front-fascia').unitMassKg + carPart('body.rear-fascia').unitMassKg) / 0.95 * 10) / 10;

export const areas: AreaDef[] = [
  { id: 'modules', name: 'Module shop', does: 'Makes the suspension frames, the cockpit and the bumpers, and builds the powertrain module.' },
];

export const buffers: BufferDef[] = [
  { id: 'chassis-blanks', name: 'Steel blanks for the subframe, arms and twist beam', capacity: 40, measure: 'count', kind: 'rack', area: 'modules' },
  { id: 'chassis-pressings', name: 'Chassis pressings', capacity: 20, measure: 'count', kind: 'rack', area: 'modules', initial: 6 },
  { id: 'chassis-store', name: 'Welded chassis sets', capacity: 20, measure: 'count', kind: 'rack', area: 'modules', initial: 6 },
  { id: 'beam-tubes', name: 'Steel tubes for the cross-car beam', capacity: 40, measure: 'count', kind: 'rack', area: 'modules' },
  { id: 'beam-store', name: 'Cross-car beams', capacity: 20, measure: 'count', kind: 'rack', area: 'modules', initial: 6 },
  { ...cockpitKit.buffer, area: 'modules' },
  { id: 'cockpit-store', name: 'Cockpit modules in build order', capacity: 12, measure: 'count', kind: 'conveyor', area: 'modules', initial: 6 },
  { id: 'pellets', name: 'Polypropylene pellets', capacity: 2000, measure: 'kilogram', kind: 'tank', area: 'modules', density: 0.9 },
  { id: 'fascia-raw', name: 'Moulded fascias', capacity: 20, measure: 'count', kind: 'rack', area: 'modules', initial: 6 },
  { id: 'fascia-store', name: 'Painted fascias in build order', capacity: 30, measure: 'count', kind: 'rack', area: 'modules', initial: 12 },
  { ...moduleKit.buffer, area: 'modules' },
  { id: 'module-store', name: 'Powertrain modules on their carriers', capacity: 8, measure: 'count', kind: 'vehicle-loop', area: 'modules', initial: 4 },
];

export const sources: SourceDef[] = [
  { id: 'chassis-coil', name: 'Steel blanks for chassis parts', into: 'chassis-blanks', quantity: 1, unitName: 'Chassis blank set' },
  { id: 'tube-delivery', name: 'Welded steel tube', into: 'beam-tubes', quantity: 1, unitName: 'Beam tube set' },
  { id: 'pellet-silo', name: 'Pellets blown from the silo', into: 'pellets', quantity: 500, unitName: 'Pellet batch' },
  cockpitKit.source,
  moduleKit.source,
];

const twoPlaten = source('KraussMaffei: A-Plas bumper production', 'https://ahead.kraussmaffei.com/en/d/a-plas-perfects-bumper-production-with-kraussmaffei');

export const stations: StationDef[] = [
  {
    id: 'chassis-press', name: 'Chassis transfer press', area: 'modules', kind: 'transfer-press', cycleSeconds: 45,
    does: 'A transfer press stamps the subframe halves, lower arm halves and the twist beam\'s pressings in one die set after another.',
    processes: ['stamping'],
    inputs: [{ buffer: 'chassis-blanks', take: 1 }], output: { buffer: 'chassis-pressings', make: 1, unitName: 'Chassis pressing set' },
    cell: pressCell,
    equipment: [
      {
        id: 'press', name: 'Transfer press', kind: 'machine', does: 'A mechanical press with a three-axis transfer that moves each part from die to die.',
        spec: [['Press force', 'about 16,000 kN']],
        failureModes: [
          gripJam('Transfer finger misfeed', 120),
          {
            id: 'overload', name: 'Hydraulic overload trip', cause: 'random', mtbfHours: 800, effect: 'stop', priority: 'high',
            repair: { minutes: 30, by: 'maintenance', steps: ['Find what jammed the slide', 'Reset the hydraulic overload'], lockout: true },
          },
        ],
      },
    ],
  },
  {
    id: 'chassis-weld', name: 'Chassis welding cell', area: 'modules', kind: 'arc-weld-cell', cycleSeconds: 54,
    does: 'Robots arc weld the subframe, the lower arms and the twist beam, and press the bushings and ball joints into the arms.',
    processes: ['welding', 'assembly'],
    inputs: [{ buffer: 'chassis-pressings', take: 1 }], output: { buffer: 'chassis-store', make: 1, unitName: 'Chassis set' },
    cell: robotCell,
    equipment: [
      arcWelders('welders', 8, 'Weld the seams of the subframe, arms and beam on two-station turntables.', 30),
      { id: 'press', name: 'Bushing press', kind: 'machine', does: 'Presses the rubber bushings and ball joints into the lower arms.', failureModes: [gripJam('Bushing not pressed home', 400)] },
    ],
  },
  {
    id: 'beam-cell', name: 'Cross-car beam cell', area: 'modules', kind: 'arc-weld-cell', cycleSeconds: 50,
    does: 'Bends the steel tube of the beam that carries the dashboard and steering column, and arc welds its brackets on.',
    processes: ['tube-forming', 'welding'],
    inputs: [{ buffer: 'beam-tubes', take: 1 }], output: { buffer: 'beam-store', make: 1, unitName: 'Cross-car beam' },
    cell: robotCell,
    equipment: [
      { id: 'bender', name: 'CNC tube bender', kind: 'machine', does: 'Bends the tube to the beam\'s shape.', failureModes: [gripJam('Tube slipped in the clamp', 300)] },
      arcWelders('welders', 4, 'Weld the column, heater and glovebox brackets onto the tube.'),
    ],
  },
  {
    id: 'cockpit-line', name: 'Cockpit line', area: 'modules', kind: 'assembly-line', cycleSeconds: 55,
    does: 'Builds the instrument panel, heater and air conditioning unit, steering column, airbag, electronics and dash controls onto the beam, and tests the circuits.',
    inputs: [{ buffer: 'beam-store', take: 1 }, cockpitKit.input], output: { buffer: 'cockpit-store', make: 1, unitName: 'Cockpit module' },
    cell: sharedSpace,
    quality: { defectRate: 0.004, defect: 'Cockpit connector not latched' },
    equipment: [
      robots('cobot', 1, 'cobot', MODELS.cobot, 'Drives the instrument panel screws beside the team, with its force limited.', [gripJam('Screw not picked', 200)]),
      crew('team', 6, 'Fit the parts to the beam in sequence.'),
      { id: 'tester', name: 'Circuit tester', kind: 'machine', does: 'Plugs into the module and checks every circuit and switch.', failureModes: [] },
    ],
  },
  {
    id: 'fascia-molding', name: 'Bumper moulding cell', area: 'modules', kind: 'injection-molding', cycleSeconds: 55,
    does: `Two large injection moulding machines mould the front and rear bumper fascias from talc-filled polypropylene: about ${fasciaMelt} kg a car.`,
    processes: ['injection-molding'],
    inputs: [{ buffer: 'pellets', take: fasciaMelt }], output: { buffer: 'fascia-raw', make: 1, unitName: 'Fascia pair' },
    cell: robotCell,
    quality: { defectRate: 0.006, defect: 'Sink mark or short shot in a fascia' },
    equipment: [
      {
        id: 'machines', name: '2 injection moulding machines', kind: 'machine', count: 2,
        does: 'Two-platen machines that inject the melt into a steel mould and hold it under pressure while it cools.',
        spec: [['Clamping force', '16,000 to 32,000 kN']],
        model: { name: 'KraussMaffei MX two-platen', basis: twoPlaten },
        failureModes: [
          gripJam('Part stuck in the mould', 250),
          {
            id: 'heater', name: 'Barrel heater band failed', cause: 'random', mtbfHours: 4000, effect: 'stop', priority: 'medium',
            repair: { minutes: 25, by: 'maintenance', steps: ['Find the cold zone', 'Change the heater band', 'Purge and mould a test part'], spare: 'Heater band', lockout: true },
            basis: estimate('Per machine.'),
          },
        ],
      },
      robots('takeout', 2, 'take-out robots', MODELS.largeHandler, 'Take each fascia out of the mould and cut off its gate.', [gripJam('Fascia dropped', 400)]),
    ],
  },
  {
    id: 'fascia-paint', name: 'Bumper paint line', area: 'modules', kind: 'paint-booth', cycleSeconds: 50,
    does: 'Flame-treats each fascia so paint sticks to it, then sprays primer, base and clear coat to the body\'s colour and bakes it.',
    processes: ['painting'],
    inputs: [{ buffer: 'fascia-raw', take: 1 }], output: { buffer: 'fascia-store', make: 1, unitName: 'Fascia pair' },
    cell: robotCell,
    quality: { defectRate: 0.02, defect: 'Dirt in a fascia\'s paint' },
    equipment: [
      robots('flame', 1, 'flame treatment robot', MODELS.mediumHandler, 'Passes a gas flame over the fascia to oxidise its surface.', [gripJam('Burner flame lost', 500)]),
      robots('painters', 4, 'painting robots', MODELS.painter, 'Spray the fascias with rotary bells.', [{ ...gripJam('Bell cup clogged', 300), id: 'nozzle' }]),
    ],
  },
  {
    id: 'module-line', name: 'Powertrain module line', area: 'modules', kind: 'assembly-line', cycleSeconds: 55,
    does: 'Joins the engine and gearbox with the clutch, and builds them, the subframe, struts, knuckles, hubs, brakes, rack, drive shafts, catalyst and twist beam onto a pallet as the car\'s whole running gear.',
    inputs: [
      { buffer: 'engine-store', take: 1 }, { buffer: 'gearbox-store', take: 1 }, { buffer: 'chassis-store', take: 1 }, { buffer: 'knuckle-store', take: 1 }, moduleKit.input,
    ],
    output: { buffer: 'module-store', make: 1, unitName: 'Powertrain module' },
    cell: sharedSpace,
    quality: { defectRate: 0.003, defect: 'Brake line union cross-threaded' },
    equipment: [
      {
        ...conveyor('carriers', 'Driverless module carriers', 'Carry each module on its pallet through the line and on to the marriage.', 3000, 'vehicle'),
        model: { name: MODELS.mobileRobot.name, basis: MODELS.mobileRobot.basis }, spec: MODELS.mobileRobot.spec,
      },
      robots('handler', 1, 'handling robot', MODELS.largeHandler, 'Lowers the engine onto the gearbox and the pair onto the subframe.', [gripJam('Engine not picked', 300), servoFault(30000)]),
      nutrunners('nutrunners', 8, 'the strut, subframe, mount and drive shaft joints'),
      crew('team', 8, 'Fit the struts, brakes, rack and drive shafts and connect the lines.'),
    ],
  },
];
