/* The car plant's body shop: the pressed panels welded into an underbody and two body sides, framed into one body,
 * welded out, its doors, hood, tailgate and fenders hemmed and hung, and the body measured before it goes to paint.
 * Figures marked estimate are this model's own, sized so a shift shows wear and maintenance. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { estimate, fixture, gripJam, kit, MODELS, robotCell, robots, source, spotWelders } from './kit';

const closuresKit = kit('closures', 'the hood hinges, latch and the body fasteners');

export const areas: AreaDef[] = [
  { id: 'body', name: 'Body shop', does: 'Welds the panels into one steel body, hangs the doors, hood and tailgate, and measures it.' },
];

export const buffers: BufferDef[] = [
  { id: 'underbody-conveyor', name: 'Underbody conveyor', capacity: 4, measure: 'count', kind: 'conveyor', area: 'body', initial: 2 },
  { id: 'side-buffer', name: 'Body side buffer', capacity: 4, measure: 'count', kind: 'conveyor', area: 'body', initial: 2 },
  { id: 'framed-conveyor', name: 'Framed body conveyor', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { id: 'respot-conveyor', name: 'Welded body conveyor', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { ...closuresKit.buffer, area: 'body' },
  { id: 'inspection-queue', name: 'Measuring queue', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { id: 'rework-queue', name: 'Rework queue', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body' },
  // Bodies wait here for the paint shop, so a stop in one shop does not stop the other at once.
  { id: 'to-paint', name: 'Bodies to the paint shop', capacity: 12, measure: 'count', kind: 'conveyor', area: 'body', initial: 4 },
];

export const sources: SourceDef[] = [closuresKit.source];

const framer = source('Comau Open RoboGate', 'https://www.comau.com/en/our-offer/systems/body-in-white-manufacturing/open-robogate/');

export const stations: StationDef[] = [
  {
    id: 'underbody', name: 'Underbody cell', area: 'body', kind: 'spot-weld-cell', cycleSeconds: 54,
    does: 'Welds the front floor, rear floor, engine bay, dash and cross members into one underbody.',
    inputs: [{ buffer: 'floor-store', take: 1 }], output: { buffer: 'underbody-conveyor', make: 1, unitName: 'Underbody' },
    cell: robotCell,
    equipment: [spotWelders('welders', 12, 900), fixture('fixture', 'Underbody fixture', 40)],
  },
  {
    id: 'sides', name: 'Body side cell', area: 'body', kind: 'spot-weld-cell', cycleSeconds: 54,
    does: 'Welds the left and right body sides from their outer panels and their hot-stamped inner pillars and sills.',
    inputs: [{ buffer: 'outer-store', take: 1 }, { buffer: 'hot-store', take: 1 }], output: { buffer: 'side-buffer', make: 1, unitName: 'Body side pair' },
    cell: robotCell,
    equipment: [spotWelders('welders', 10, 700), fixture('fixture', 'Body side fixtures', 40)],
  },
  {
    id: 'framing', name: 'Framing station', area: 'body', kind: 'framing-station', cycleSeconds: 56,
    does: 'Clamps the underbody, both sides, the roof and its bows in one gate and welds them so the body takes its final shape.',
    inputs: [{ buffer: 'underbody-conveyor', take: 1 }, { buffer: 'side-buffer', take: 1 }],
    output: { buffer: 'framed-conveyor', make: 1, unitName: 'Body' },
    cell: robotCell,
    quality: { defectRate: 0.008, defect: 'Body out of shape at a framing point' },
    equipment: [
      { ...spotWelders('welders', 8, 300), does: 'Six-axis robots with servo weld guns around the gate: about 300 spot welds per body, the ones that fix its geometry.' },
      { ...fixture('gate', 'Framing gate', 60), model: { name: 'Comau Open RoboGate', basis: framer }, spec: [['Robots', 'up to 18'], ['Rate', 'about 60 bodies an hour'], ['Clamping force', 'over 50 kN']] },
    ],
  },
  {
    id: 'respot', name: 'Respot line', area: 'body', kind: 'spot-weld-line', cycleSeconds: 55,
    does: 'Adds the rest of the welds once the body holds its shape, in three stations of robots.',
    inputs: [{ buffer: 'framed-conveyor', take: 1 }], output: { buffer: 'respot-conveyor', make: 1, unitName: 'Body' },
    cell: robotCell,
    // Its caps were last changed late in the shift before, so they ask for a change early in this one.
    equipment: [spotWelders('welders', 16, 2600, 6.85)],
  },
  {
    id: 'closures', name: 'Closures cell', area: 'body', kind: 'hemming-cell', cycleSeconds: 57,
    does: 'Roller-hems the door, hood and tailgate skins over their inner panels and hangs them and the fenders on the body.',
    processes: ['hemming', 'assembly'],
    inputs: [{ buffer: 'respot-conveyor', take: 1 }, { buffer: 'closure-parts', take: 1 }, closuresKit.input],
    output: { buffer: 'inspection-queue', make: 1, unitName: 'Body' },
    cell: robotCell,
    quality: { defectRate: 0.012, defect: 'Door or hood gap out of tolerance' },
    equipment: [
      {
        ...robots('hemmers', 4, 'roller hemming robots', MODELS.largeHandler, 'Roll the outer skin\'s edge over the inner panel in a pre-hem and a final pass, after a bead of hem adhesive.', [{
          id: 'roller', name: 'Hemming roller bearing seized', cause: 'random', mtbfHours: 3000, effect: 'stop', priority: 'high',
          repair: { minutes: 20, by: 'maintenance', steps: ['Change the hemming roller', 'Hem a test panel and check its edge'], spare: 'Hemming roller', lockout: true },
        }]),
        spec: [...MODELS.largeHandler.spec, ['Tool', 'Roller hemming head, about 1,000 mm a second']],
      },
      {
        ...robots('hangers', 4, 'handling robots', MODELS.largeHandler, 'Carry each closure to the body and hold it while its hinges are bolted.', [{
          ...gripJam('Gripper vacuum lost', 60), id: 'gripper',
          repair: { minutes: 3, by: 'operator', steps: ['Open the cell door', 'Seat the panel back on the gripper', 'Close, reset and restart'], lockout: false },
        }]),
      },
    ],
  },
  {
    id: 'inspection', name: 'Inline measuring', area: 'body', kind: 'inspection-cell', cycleSeconds: 50,
    does: 'Four robots with laser sensors measure 120 points on every body and a camera checks every weld is there.',
    inputs: [{ buffer: 'inspection-queue', take: 1 }], output: { buffer: 'to-paint', make: 1, unitName: 'Body' },
    reject: 'rework-queue',
    cell: robotCell,
    quality: {
      inspects: {
        detection: 0.9, checks: 'Body shape at 120 points, gaps and flush, and that each weld is there', method: 'Laser line sensors on four robots and a weld camera',
        // Light sees shape, gaps, welds and the surface, but not how hard the steel under it is.
        finds: ['Body out of shape at a framing point', 'Door or hood gap out of tolerance', 'Weak spot weld', 'Split or scored panel'],
        basis: estimate('A share of weak welds look sound to a camera; an offline teardown audit finds the rest.'),
      },
    },
    equipment: [robots('gauging', 4, 'measuring robots', MODELS.mediumHandler, 'Carry laser line sensors over the body and compare each point with its nominal.', [{
      id: 'calibration', name: 'Sensor out of calibration', cause: 'random', mtbfHours: 1500, effect: 'stop', priority: 'medium',
      repair: { minutes: 15, by: 'maintenance', steps: ['Measure the master body', 'Recalibrate the sensors'], lockout: true },
    }])],
  },
  {
    id: 'rework', name: 'Rework booth', area: 'body', kind: 'manual-rework', cycleSeconds: 300,
    does: 'A welder repairs what the measuring found, then the body is measured again.',
    inputs: [{ buffer: 'rework-queue', take: 1 }], output: { buffer: 'inspection-queue', make: 1, unitName: 'Body' },
    quality: { rework: true },
    equipment: [{
      id: 'welder', name: 'Rework welder', kind: 'person',
      does: 'Adds or redoes welds with a hand gun and dresses the metal.',
      failureModes: [],
    }],
  },
];
