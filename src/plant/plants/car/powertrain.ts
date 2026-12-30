/* The car plant's powertrain assembly: the cylinder head built up with its valve train, the engine assembled from the
 * machined block, crank, rods, pistons and head and the bought parts that dress it, every engine turned over on a
 * cold test bed, and the gearbox built from its cases, gears and differential. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { crew, estimate, gripJam, kit, MODELS, nutrunners, robotCell, robots, servoFault, sharedSpace, source, testCell } from './kit';

const valvetrainKit = kit('head-assembly', 'the camshafts, valves, springs and tappets');
const engineKit = kit('engine-assembly', 'the engine\'s bearings, rings, seals, timing drive, oil, cooling, intake, fuel and ignition systems and accessories');
const gearboxKit = kit('gearbox-assembly', 'the synchronizers, shift mechanism and bearings');

export const areas: AreaDef[] = [
  { id: 'powertrain', name: 'Engine and gearbox assembly', does: 'Builds and tests the engine and builds the gearbox.' },
];

export const buffers: BufferDef[] = [
  { ...valvetrainKit.buffer, area: 'powertrain' },
  { ...engineKit.buffer, area: 'powertrain' },
  { ...gearboxKit.buffer, area: 'powertrain' },
  { id: 'head-assembly-store', name: 'Built cylinder heads', capacity: 10, measure: 'count', kind: 'conveyor', area: 'powertrain', initial: 3 },
  { id: 'test-queue', name: 'Engines to the cold test', capacity: 4, measure: 'count', kind: 'conveyor', area: 'powertrain', initial: 1 },
  { id: 'engine-repair-queue', name: 'Engines for repair', capacity: 4, measure: 'count', kind: 'conveyor', area: 'powertrain' },
  { id: 'engine-store', name: 'Tested engines', capacity: 30, measure: 'count', kind: 'storage', area: 'powertrain', initial: 10 },
  { id: 'gearbox-store', name: 'Built gearboxes', capacity: 30, measure: 'count', kind: 'storage', area: 'powertrain', initial: 10 },
];

export const sources: SourceDef[] = [valvetrainKit.source, engineKit.source, gearboxKit.source];

const avl = source('AVL: engine cold test', 'https://staticfiles.avl.com/staticwww/emag/Focus_2013_1_E/pubData/SEO/Page_34.html');

export const stations: StationDef[] = [
  {
    id: 'head-assembly', name: 'Head assembly line', area: 'powertrain', kind: 'assembly-line', cycleSeconds: 48,
    does: 'Robots fit the valves, stem seals, springs and retainers, set the tappets and lay in both camshafts and their phasers.',
    inputs: [{ buffer: 'head-store', take: 1 }, valvetrainKit.input], output: { buffer: 'head-assembly-store', make: 1, unitName: 'Cylinder head assembly' },
    cell: robotCell,
    quality: { defectRate: 0.003, defect: 'Valve collet not seated' },
    equipment: [
      robots('robots', 8, 'assembly robots', MODELS.mediumHandler, 'Pick and fit the valve train parts; a vision check confirms each collet.', [gripJam('Valve collet dropped', 120), servoFault(30000)]),
      crew('team', 2, 'Load the heads and the parts kits, and watch the line.'),
    ],
  },
  {
    id: 'engine-assembly', name: 'Engine assembly line', area: 'powertrain', kind: 'assembly-line', cycleSeconds: 48,
    does: 'Fits the crankshaft into the block with its bearings and bedplate, the pistons on their rods, the head and timing chain, the oil, cooling, intake and fuel systems and the accessories.',
    inputs: [
      { buffer: 'block-store', take: 1 }, { buffer: 'crank-store', take: 1 }, { buffer: 'rod-store', take: 1 }, { buffer: 'piston-store', take: 1 },
      { buffer: 'head-assembly-store', take: 1 }, engineKit.input,
    ],
    output: { buffer: 'test-queue', make: 1, unitName: 'Engine' },
    cell: sharedSpace,
    quality: { defectRate: 0.004, defect: 'Bearing or piston ring misassembled' },
    equipment: [
      robots('robots', 12, 'assembly robots', MODELS.largeHandler, 'Lift the crankshaft, head and flywheel into place to 0.05 mm, and insert the pistons.', [servoFault(30000), gripJam('Part not picked', 150)]),
      nutrunners('nutrunners', 10, 'the main bearing, rod, head and flywheel bolts'),
      crew('team', 8, 'Dress the engine with its harness, hoses and covers in team loops beside the robots.'),
    ],
  },
  {
    id: 'engine-test', name: 'Engine cold test', area: 'powertrain', kind: 'test-stand', cycleSeconds: 40,
    does: 'Three test beds each turn an unfired engine with an electric motor for about two minutes and read its compression, oil pressure, valve timing, torque to turn and noise.',
    inputs: [{ buffer: 'test-queue', take: 1 }], output: { buffer: 'engine-store', make: 1, unitName: 'Engine' },
    reject: 'engine-repair-queue',
    cell: testCell,
    quality: {
      inspects: {
        detection: 0.95, checks: 'Compression, oil pressure, valve timing, torque to turn and noise', method: 'A motored cold test on one of three beds',
        finds: ['Cylinder bore out of tolerance', 'Valve seat out of tolerance', 'Valve collet not seated', 'Crank journal out of round', 'Crank journal out of tolerance',
          'Rod bore out of tolerance', 'Bearing or piston ring misassembled', 'Joint tightened off target', 'Porosity in a block casting', 'Porosity in a piston crown'],
        basis: avl,
      },
    },
    equipment: [{
      id: 'beds', name: '3 cold test beds', kind: 'machine', count: 3,
      does: 'Couple to the crankshaft, motor the engine and compare every reading with its limits.',
      spec: [['Test', '90 to 140 s with loading'], ['Throughput', 'up to 1,000 engines a day a bed']],
      model: { name: 'AVL cold test bed', basis: avl },
      failureModes: [
        { ...gripJam('Test coupling did not engage', 200), id: 'coupling' },
        {
          id: 'sensor', name: 'Test bed sensor failure', cause: 'random', mtbfHours: 3000, effect: 'stop', priority: 'medium',
          repair: { minutes: 20, by: 'maintenance', steps: ['Find the failed sensor in the test log', 'Change it', 'Run the master engine'], spare: 'Pressure transducer', lockout: true },
          basis: estimate('Per bed.'),
        },
      ],
    }],
  },
  {
    id: 'engine-repair', name: 'Engine repair bay', area: 'powertrain', kind: 'manual-rework', cycleSeconds: 900,
    does: 'A technician reads the test result, takes the engine down as far as the fault, puts it right and sends it back to the test.',
    inputs: [{ buffer: 'engine-repair-queue', take: 1 }], output: { buffer: 'test-queue', make: 1, unitName: 'Engine' },
    quality: { rework: true },
    equipment: [crew('technician', 1, 'Repairs the engine by hand with the test result to guide them.', 'technician')],
  },
  {
    id: 'gearbox-assembly', name: 'Gearbox assembly line', area: 'powertrain', kind: 'assembly-line', cycleSeconds: 50,
    does: 'Presses the bearings and synchronizers onto the shafts, sets the shafts, differential and shift mechanism in the case, closes it and tests the shift.',
    inputs: [{ buffer: 'case-store', take: 1 }, { buffer: 'gear-store', take: 1 }, { buffer: 'diff-store', take: 1 }, gearboxKit.input],
    output: { buffer: 'gearbox-store', make: 1, unitName: 'Gearbox' },
    cell: sharedSpace,
    quality: { defectRate: 0.003, defect: 'Gearbox shift rough' },
    equipment: [
      robots('robots', 4, 'assembly robots', MODELS.mediumHandler, 'Set the shaft cluster into the case and apply the case sealant.', [gripJam('Shaft cluster not seated', 200), servoFault(30000)]),
      nutrunners('nutrunners', 4, 'the case and differential bolts'),
      crew('team', 4, 'Fit the synchronizers and shift mechanism and run the end-of-line shift test.'),
    ],
  },
];
