/* The car plant's press shop and body shop: steel blanks pressed into panels, welded into an underbody and two body
 * sides, framed into one body, welded out, closures hemmed and hung, and the body measured before it goes to paint.
 * Figures marked estimate are this model's own, sized so a shift shows wear and maintenance; the research the next
 * steps cite replaces them (docs/plant-simulation.md#car-plant). */
import type { AreaDef, BufferDef, EquipmentDef, SafetyCellDef, SourceDef, StationDef } from '../../sim';

export const areas: AreaDef[] = [
  { id: 'press', name: 'Press shop', does: 'Presses flat steel blanks into the panels of the body: floor, sides, roof, doors and hood.' },
  { id: 'body', name: 'Body shop', does: 'Welds the panels into one steel body, hangs the doors and hood, and measures it.' },
];

export const buffers: BufferDef[] = [
  { id: 'blanks-outer', name: 'Outer blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'blanks-floor', name: 'Floor blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'outer-store', name: 'Outer panel store', capacity: 40, measure: 'count', kind: 'rack', area: 'press', initial: 16 },
  { id: 'floor-store', name: 'Floor panel store', capacity: 40, measure: 'count', kind: 'rack', area: 'press', initial: 16 },
  { id: 'underbody-conveyor', name: 'Underbody conveyor', capacity: 4, measure: 'count', kind: 'conveyor', area: 'body', initial: 2 },
  { id: 'side-buffer', name: 'Body side buffer', capacity: 4, measure: 'count', kind: 'conveyor', area: 'body', initial: 2 },
  { id: 'framed-conveyor', name: 'Framed body conveyor', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { id: 'respot-conveyor', name: 'Welded body conveyor', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { id: 'closure-parts', name: 'Door, hood and tailgate panels', capacity: 30, measure: 'count', kind: 'rack', area: 'body' },
  { id: 'inspection-queue', name: 'Measuring queue', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body', initial: 1 },
  { id: 'rework-queue', name: 'Rework queue', capacity: 3, measure: 'count', kind: 'conveyor', area: 'body' },
  { id: 'to-paint', name: 'Bodies to the paint shop', capacity: 1000, measure: 'count', kind: 'conveyor', area: 'body' },
];

export const sources: SourceDef[] = [
  { id: 'coil-outer', name: 'Steel blanks for outer panels', into: 'blanks-outer', quantity: 1, unitName: 'Outer blank set' },
  { id: 'coil-floor', name: 'Steel blanks for floor panels', into: 'blanks-floor', quantity: 1, unitName: 'Floor blank set' },
  { id: 'closure-skins', name: 'Door, hood and tailgate panels from the closures press line', into: 'closure-parts', quantity: 1, unitName: 'Closure set' },
];

const estimate = (text: string) => ({ text, estimate: true });

/** A fenced robot cell: interlocked doors for people, a light curtain where parts are loaded, braking to a stop. */
const robotCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door', 'light-curtain'],
  stopCategory: 1,
  describe: 'A fence around the robots, interlocked doors that stop them when opened, and a light curtain at the load table.',
  basis: { text: 'ISO 10218-2 safeguarding of industrial robot cells: perimeter guarding, interlocked access and presence sensing' },
};

const pressCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door', 'light-curtain'],
  stopCategory: 0,
  describe: 'Fenced press line with interlocked gates; opening one cuts power to the presses and their transfer at once.',
  basis: { text: 'Mechanical press safeguarding: interlocked guards and presence-sensing devices' },
};

/** A group of six-axis spot welding robots with servo guns. Electrode caps mushroom as they weld, so a routine dresses
 * them every few bodies; what dressing does not take back builds up until the caps are changed. */
function spotWelders(id: string, count: number, weldsPerBody: number, capFaceAtStart = 6): EquipmentDef {
  return {
    id, name: `${count} spot welding robots`, kind: 'robot', count,
    does: `Six-axis robots with servo weld guns: about ${weldsPerBody} spot welds per body between them.`,
    spec: [['Payload', '210 kg'], ['Reach', '2.65 m'], ['Weld gun', 'Servo C-gun, 6 mm electrode caps'], ['Welds per body', String(weldsPerBody)]],
    signals: [{
      id: 'cap-face', name: 'Electrode cap face diameter', unit: 'mm', start: 6, initial: capFaceAtStart, warn: 7.4, limit: 8, risePerCycle: 0.052, noise: 0.2,
      basis: estimate('Caps start at 6 mm; welds weaken as the face spreads and current density falls. Rise per body is this model\'s.'),
    }],
    routines: [{ id: 'tip-dress', name: 'Tip dressing', everyCycles: 10, seconds: 25, lowers: { signal: 'cap-face', by: 0.5 } }],
    failureModes: [
      {
        id: 'cap-wear', name: 'Worn electrode caps', cause: 'wear', signal: 'cap-face', effect: 'defects', defectRate: 0.3, defect: 'Weak spot weld',
        priority: 'medium',
        repair: { minutes: 10, by: 'maintenance', steps: ['Change the electrode caps on every gun', 'Run a test weld and a peel check'], spare: 'Electrode caps', resets: ['cap-face'], lockout: true },
      },
      {
        id: 'gun-servo', name: 'Weld gun servo fault', cause: 'random', mtbfHours: 9000, effect: 'stop', priority: 'high',
        repair: { minutes: 35, by: 'maintenance', steps: ['Read the drive fault code', 'Change the gun servo motor or its cable', 'Re-teach the gun\'s zero'], spare: 'Weld gun servo motor', lockout: true },
        basis: estimate('Per gun; the group of guns fails that many times as often.'),
      },
    ],
  };
}

function fixture(id: string, name: string, mtbfHours: number): EquipmentDef {
  return {
    id, name, kind: 'machine',
    does: 'Holds the panels in place with clamps and locating pins while the robots weld; sensors check each part is seated.',
    failureModes: [
      {
        id: 'misload', name: 'Part not seated', cause: 'jam', mtbfHours, effect: 'stop', priority: 'medium',
        repair: { minutes: 3, by: 'operator', steps: ['Open the cell door', 'Reseat the panel on its pins', 'Close the door, reset and restart'], lockout: false },
        basis: estimate('Misloads are the most frequent short stop of a welding fixture.'),
      },
      {
        id: 'clamp-cylinder', name: 'Clamp cylinder failure', cause: 'random', mtbfHours: 2500, effect: 'stop', priority: 'high',
        repair: { minutes: 25, by: 'maintenance', steps: ['Bleed the air', 'Change the clamp cylinder', 'Check the clamp closes on its sensor'], spare: 'Clamp cylinder', lockout: true },
      },
    ],
  };
}

export const stations: StationDef[] = [
  {
    id: 'press-outer', name: 'Press line A', area: 'press', kind: 'tandem-press-line', cycleSeconds: 50,
    does: 'Five presses in a row draw, trim and flange the body sides, roof and door skins, one press stroke after another.',
    inputs: [{ buffer: 'blanks-outer', take: 1 }], output: { buffer: 'outer-store', make: 1, unitName: 'Outer panel set' },
    cell: pressCell,
    equipment: [
      {
        id: 'presses', name: 'Five-press tandem line', kind: 'machine', count: 1,
        does: 'A 2,000 t draw press and four 1,000 t presses for trimming, flanging and piercing.',
        spec: [['Draw press', '2,000 t'], ['Following presses', '4 x 1,000 t'], ['Speed', 'up to 15 strokes a minute']],
        signals: [
          {
            id: 'main-bearing', name: 'Main drive bearing vibration', unit: 'mm/s', start: 1.8, initial: 3.6, warn: 4.5, limit: 7.1, risePerCycle: 0.001, noise: 0.5,
            basis: { text: 'ISO 10816-3 (now ISO 20816-3) zone boundaries for large machines on rigid foundations: 4.5 mm/s rms ends zone B, 7.1 mm/s ends zone C. A bearing wears over months; this one has run since its last change.' },
          },
          {
            id: 'die-galling', name: 'Draw die galling', unit: 'score', start: 0, warn: 6, limit: 10, risePerCycle: 0.04, noise: 0.4,
            basis: estimate('Galling score from the line\'s panel camera, 0 clean to 10 torn.'),
          },
        ],
        routines: [{ id: 'die-change', name: 'Quick die change', everyCycles: 120, seconds: 300, lowers: { signal: 'die-galling', by: 6 } }],
        failureModes: [
          {
            id: 'bearing', name: 'Main drive bearing failure', cause: 'wear', signal: 'main-bearing', effect: 'stop', priority: 'critical',
            repair: { minutes: 90, by: 'maintenance', steps: ['Block the slide', 'Change the main drive bearing', 'Run the press empty and read the vibration again'], spare: 'Main drive bearing', resets: ['main-bearing'], lockout: true },
          },
          {
            id: 'galling', name: 'Galled draw die', cause: 'wear', signal: 'die-galling', effect: 'defects', defectRate: 0.4, defect: 'Split or scored panel',
            priority: 'medium',
            repair: { minutes: 20, by: 'maintenance', steps: ['Change to the spare die', 'Stone and polish the galled die off the line'], resets: ['die-galling'], lockout: true },
          },
          {
            id: 'overload', name: 'Hydraulic overload trip', cause: 'random', mtbfHours: 600, effect: 'stop', priority: 'high',
            repair: { minutes: 30, by: 'maintenance', steps: ['Find what jammed the slide', 'Reset the hydraulic overload'], lockout: true },
          },
        ],
      },
      {
        id: 'transfer', name: 'Crossbar transfer robots', kind: 'robot', count: 6,
        does: 'Lift each panel out of one press and into the next with suction cups on a crossbar.',
        failureModes: [{
          id: 'misfeed', name: 'Double blank or misfeed', cause: 'jam', mtbfHours: 120, effect: 'stop', priority: 'medium',
          repair: { minutes: 4, by: 'operator', steps: ['Open the gate', 'Take out the double blank', 'Close, reset and restart'], lockout: false },
        }],
      },
    ],
  },
  {
    id: 'press-floor', name: 'Press line B', area: 'press', kind: 'tandem-press-line', cycleSeconds: 45,
    does: 'Four presses form the floor pans, rails and wheel arches.',
    inputs: [{ buffer: 'blanks-floor', take: 1 }], output: { buffer: 'floor-store', make: 1, unitName: 'Floor panel set' },
    cell: pressCell,
    equipment: [{
      id: 'presses', name: 'Four-press tandem line', kind: 'machine',
      does: 'A 1,600 t draw press and three 800 t presses.',
      spec: [['Draw press', '1,600 t'], ['Following presses', '3 x 800 t']],
      failureModes: [{
        id: 'overload', name: 'Hydraulic overload trip', cause: 'random', mtbfHours: 600, effect: 'stop', priority: 'high',
        repair: { minutes: 30, by: 'maintenance', steps: ['Find what jammed the slide', 'Reset the hydraulic overload'], lockout: true },
      }],
    }],
  },
  {
    id: 'underbody', name: 'Underbody cell', area: 'body', kind: 'spot-weld-cell', cycleSeconds: 54,
    does: 'Welds the front floor, rear floor and engine bay into one underbody.',
    inputs: [{ buffer: 'floor-store', take: 1 }], output: { buffer: 'underbody-conveyor', make: 1, unitName: 'Underbody' },
    cell: robotCell,
    equipment: [spotWelders('welders', 12, 900), fixture('fixture', 'Underbody fixture', 40)],
  },
  {
    id: 'sides', name: 'Body side cell', area: 'body', kind: 'spot-weld-cell', cycleSeconds: 54,
    does: 'Welds the left and right body sides from their inner and outer panels.',
    inputs: [{ buffer: 'outer-store', take: 1 }], output: { buffer: 'side-buffer', make: 1, unitName: 'Body side pair' },
    cell: robotCell,
    equipment: [spotWelders('welders', 10, 700), fixture('fixture', 'Body side fixtures', 40)],
  },
  {
    id: 'framing', name: 'Framing station', area: 'body', kind: 'framing-station', cycleSeconds: 56,
    does: 'Clamps the underbody, both sides and the roof in one gate and welds them so the body takes its final shape.',
    inputs: [{ buffer: 'underbody-conveyor', take: 1 }, { buffer: 'side-buffer', take: 1 }],
    output: { buffer: 'framed-conveyor', make: 1, unitName: 'Body' },
    cell: robotCell,
    quality: { defectRate: 0.008, defect: 'Body out of shape at a framing point' },
    equipment: [spotWelders('welders', 8, 300), fixture('gate', 'Framing gate', 60)],
  },
  {
    id: 'respot', name: 'Respot line', area: 'body', kind: 'spot-weld-line', cycleSeconds: 55,
    does: 'Adds the rest of the welds once the body holds its shape, in three stations of robots.',
    inputs: [{ buffer: 'framed-conveyor', take: 1 }], output: { buffer: 'respot-conveyor', make: 1, unitName: 'Body' },
    cell: robotCell,
    // Its caps were last changed late in the shift before, so they ask for a change early in this one.
    equipment: [spotWelders('welders', 16, 2600, 6.75)],
  },
  {
    id: 'closures', name: 'Closures cell', area: 'body', kind: 'hemming-cell', cycleSeconds: 57,
    does: 'Roller-hems the door, hood and tailgate skins over their inner panels and hangs them on the body.',
    inputs: [{ buffer: 'respot-conveyor', take: 1 }, { buffer: 'closure-parts', take: 1 }],
    output: { buffer: 'inspection-queue', make: 1, unitName: 'Body' },
    cell: robotCell,
    quality: { defectRate: 0.012, defect: 'Door or hood gap out of tolerance' },
    equipment: [
      {
        id: 'hemmers', name: '4 roller hemming robots', kind: 'robot', count: 4,
        does: 'Roll the outer skin\'s edge over the inner panel in three passes.',
        spec: [['Payload', '165 kg'], ['Tool', 'Roller hemming head']],
        failureModes: [{
          id: 'roller', name: 'Hemming roller bearing seized', cause: 'random', mtbfHours: 3000, effect: 'stop', priority: 'high',
          repair: { minutes: 20, by: 'maintenance', steps: ['Change the hemming roller', 'Hem a test panel and check its edge'], spare: 'Hemming roller', lockout: true },
        }],
      },
      {
        id: 'hangers', name: '4 handling robots', kind: 'robot', count: 4,
        does: 'Carry each closure to the body and hold it while it is bolted to its hinges.',
        spec: [['Payload', '210 kg']],
        failureModes: [{
          id: 'gripper', name: 'Gripper vacuum lost', cause: 'jam', mtbfHours: 60, effect: 'stop', priority: 'medium',
          repair: { minutes: 3, by: 'operator', steps: ['Open the cell door', 'Seat the panel back on the gripper', 'Close, reset and restart'], lockout: false },
        }],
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
        basis: estimate('A share of weak welds look sound to a camera; an offline teardown audit finds the rest.'),
      },
    },
    equipment: [{
      id: 'gauging', name: '4 measuring robots', kind: 'sensor', count: 4,
      does: 'Carry laser line sensors over the body and compare each point with its nominal.',
      failureModes: [{
        id: 'calibration', name: 'Sensor out of calibration', cause: 'random', mtbfHours: 1500, effect: 'stop', priority: 'medium',
        repair: { minutes: 15, by: 'maintenance', steps: ['Measure the master body', 'Recalibrate the sensors'], lockout: true },
      }],
    }],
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
