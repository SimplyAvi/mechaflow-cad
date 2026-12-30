/* The car plant's end of line: every car's software flashed and its keys paired, its wheels aligned and headlamps
 * aimed, its brakes and ABS run on rollers, a shower for leaks, and a final inspection before it drives to the yard.
 * A car a test or the inspection fails goes to the repair bay, then through the roller test, the water test and the
 * inspection again, so a repair is checked by every test after the one that found the fault. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { crew, estimate, gripJam, kit, MODELS, robots, sharedSpace, signal, source, testCell } from './kit';

const keysKit = kit('eol-flash', 'the car\'s two key fobs');

export const areas: AreaDef[] = [
  { id: 'eol', name: 'End of line', does: 'Programs, aligns and tests every car and inspects it before it leaves.' },
];

const queue = (id: string, name: string, initial = 1): BufferDef => ({ id, name, capacity: 3, measure: 'count', kind: 'conveyor', area: 'eol', initial });

export const buffers: BufferDef[] = [
  queue('to-eol', 'Cars to the end of line'),
  { ...keysKit.buffer, area: 'eol' },
  queue('to-align', 'Cars to alignment'),
  queue('to-rollers', 'Cars to the roller test'),
  queue('to-water', 'Cars to the water test'),
  queue('to-audit', 'Cars to the final inspection'),
  { id: 'eol-repair-queue', name: 'Cars for repair', capacity: 6, measure: 'count', kind: 'storage', area: 'eol' },
  { id: 'yard', name: 'Finished cars to the yard', capacity: 100000, measure: 'count', kind: 'storage', area: 'eol' },
];

export const sources: SourceDef[] = [keysKit.source];

const rofa = source('ROFA end-of-line test benches', 'https://www.rofa-group.com/en/end-of-line-technology/test-bay-technology-brakes-vabration-engine-test/');
const xLight = source('Dürr x-light and x-wheel', 'https://durr-group.com/en/duerrmore/2019/autonomous-driving/x-light-and-x-wheel');

export const stations: StationDef[] = [
  {
    id: 'eol-flash', name: 'Electrical test and software', area: 'eol', kind: 'electrical-test', cycleSeconds: 56,
    does: 'Plugs into the car\'s diagnostic port, flashes each control unit\'s software for this car\'s build, pairs its keys and checks every circuit.',
    inputs: [{ buffer: 'to-eol', take: 1 }, keysKit.input], output: { buffer: 'to-align', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    quality: { defectRate: 0.003, defect: 'Control unit software not matched to the build' },
    equipment: [
      {
        id: 'testers', name: '3 diagnostic testers', kind: 'tool', count: 3,
        does: 'Flash the control units in parallel, a few minutes each, while the car moves on through the next stations.',
        model: { name: 'End-of-line flashing station', basis: source('DMC: ECU flashing station', 'https://www.dmcinfo.com/our-work/8-up-ecu-flashing-station/') },
        failureModes: [{
          ...gripJam('Flashing failed and must be restarted', 150), id: 'flash',
          repair: { minutes: 3, by: 'operator', steps: ['Read which control unit failed', 'Reconnect the tester', 'Flash that unit again'], lockout: false },
        }],
      },
      crew('team', 2, 'Connect the testers and pair the keys.'),
    ],
  },
  {
    id: 'eol-align', name: 'Wheel alignment and headlamps', area: 'eol', kind: 'alignment-stand', cycleSeconds: 56,
    does: 'Measures each wheel\'s toe and camber without touching it, sets the toe and the steering wheel straight, and aims the headlamps.',
    inputs: [{ buffer: 'to-align', take: 1 }], output: { buffer: 'to-rollers', make: 1, unitName: 'Car' },
    cell: sharedSpace,
    equipment: [
      {
        id: 'stand', name: 'Alignment stand', kind: 'machine',
        does: 'Optical sensors read each wheel\'s angles while a person sets the tie rods.',
        model: { name: 'Dürr x-wheel', basis: xLight },
        signals: [signal('sensor-drift', 'Alignment sensor drift', 'angular minutes', { start: 0, warn: 2, limit: 3.5, rise: 0.004 },
          estimate('Checked against a master gauge each shift; past its limit a car can leave with its toe off.'))],
        failureModes: [{
          id: 'drift', name: 'Alignment sensors out of calibration', cause: 'wear', signal: 'sensor-drift', effect: 'defects', defectRate: 0.3, defect: 'Wheel alignment out of tolerance',
          priority: 'medium', repair: { minutes: 20, by: 'maintenance', steps: ['Set the master gauge on the stand', 'Recalibrate the sensors'], resets: ['sensor-drift'], lockout: false },
        }],
      },
      { id: 'aimer', name: 'Headlamp aimer', kind: 'machine', does: 'Aims each headlamp to better than 3.43 angular minutes.', model: { name: 'Dürr x-light', basis: xLight }, failureModes: [] },
      crew('team', 2, 'Set the toe at the tie rods and the steering wheel straight.'),
    ],
  },
  {
    id: 'eol-roll', name: 'Roller test', area: 'eol', kind: 'test-stand', cycleSeconds: 56,
    does: 'A driver runs the car on rollers up to speed through every gear, brakes it, and lets the bench check the ABS on each wheel.',
    inputs: [{ buffer: 'to-rollers', take: 1 }], output: { buffer: 'to-water', make: 1, unitName: 'Car' },
    reject: 'eol-repair-queue',
    cell: testCell,
    quality: {
      inspects: {
        detection: 0.9, checks: 'Engine, gears, brakes and ABS under load', method: 'A roller bench with brake force and ABS measurement',
        finds: ['Brake line union cross-threaded', 'Brake circuit not fully filled', 'Gearbox shift rough', 'Differential backlash out of tolerance', 'Wheel alignment out of tolerance'],
        basis: rofa,
      },
    },
    equipment: [
      {
        id: 'bench', name: 'Roller and brake bench', kind: 'machine',
        does: 'Rollers under each wheel driven and braked by motors, measuring speed and brake force.',
        model: { name: 'ROFA roller test bench', basis: rofa },
        spec: [['Top speed', 'up to 200 km/h'], ['Brake force', 'up to 6,000 N an axle'], ['Axle load', 'up to 3,000 kg']],
        failureModes: [{
          id: 'drive', name: 'Roller drive fault', cause: 'random', mtbfHours: 3000, effect: 'stop', priority: 'high',
          repair: { minutes: 30, by: 'maintenance', steps: ['Lock out the bench', 'Change the roller drive or its encoder', 'Run the bench empty'], spare: 'Roller drive', lockout: true },
        }],
      },
      crew('driver', 1, 'Drives the car through the test the bench\'s screen gives.', 'driver'),
    ],
  },
  {
    id: 'eol-water', name: 'Water test', area: 'eol', kind: 'test-booth', cycleSeconds: 56,
    does: 'Showers each car with 25 litres of water a square metre a minute, then sensors and an inspector look for water inside.',
    inputs: [{ buffer: 'to-water', take: 1 }], output: { buffer: 'to-audit', make: 1, unitName: 'Car' },
    reject: 'eol-repair-queue',
    cell: testCell,
    quality: {
      inspects: {
        detection: 0.9, checks: 'Water inside the car after the shower', method: 'Moisture sensors on the floor and an inspector with a lamp',
        finds: ['Water leak at a door seal', 'Water leak at a glass bead', 'Seam not sealed'],
        basis: source('Škoda Storyboard: watertightness tests', 'https://www.skoda-storyboard.com/en/skoda-world/dont-have-a-leak-what-the-watertightness-tests-for-skoda-cars-entail/'),
      },
    },
    equipment: [{
      id: 'booth', name: 'Shower booth', kind: 'machine', does: 'Nozzles above and around the car, with the water filtered and pumped round again.',
      failureModes: [{ ...gripJam('Shower nozzles blocked', 400), id: 'nozzles', repair: { minutes: 10, by: 'operator', steps: ['Stop the pumps', 'Clean the blocked nozzles and the strainer', 'Restart the shower'], lockout: false } }],
    }],
  },
  {
    id: 'eol-audit', name: 'Final inspection', area: 'eol', kind: 'inspection-cell', cycleSeconds: 57,
    does: 'Inspectors check the paint, gaps and interior under bright light, try every function, and check each safety joint\'s torque record.',
    inputs: [{ buffer: 'to-audit', take: 1 }], output: { buffer: 'yard', make: 1, unitName: 'Car' },
    reject: 'eol-repair-queue',
    cell: sharedSpace,
    quality: {
      inspects: {
        detection: 0.8, checks: 'Paint, gaps, interior, every function, and the torque record of each safety joint', method: 'Inspectors under a light tunnel with the car\'s build record',
        finds: [
          'Dirt or crater in the paint', 'Paint run or sag', 'Door or hood gap out of tolerance', 'Dirt in a fascia\'s paint', 'Sink mark or short shot in a fascia',
          'Electrical connector not latched', 'Cockpit connector not latched', 'Control unit software not matched to the build', 'Joint tightened off target',
        ],
        basis: estimate('People find most of what can be seen or tried, and none of what is hidden inside a part.'),
      },
    },
    equipment: [
      crew('inspectors', 3, 'Walk round and through each car with its build record.', 'inspector'),
      robots('cobot', 1, 'measuring cobot', MODELS.cobot, 'Measures the door and hood gaps with a laser gauge beside the inspectors.', [gripJam('Gauge did not find its edge', 400)]),
    ],
  },
  {
    id: 'eol-repair', name: 'Repair bay', area: 'eol', kind: 'manual-rework', cycleSeconds: 600,
    does: 'Technicians put right what a test or the inspection found, then the car goes back through the roller test, the water test and the final inspection.',
    inputs: [{ buffer: 'eol-repair-queue', take: 1 }], output: { buffer: 'to-rollers', make: 1, unitName: 'Car' },
    quality: { rework: true },
    equipment: [crew('technicians', 3, 'Repair with the fault the test or inspection recorded.', 'technician')],
  },
];
