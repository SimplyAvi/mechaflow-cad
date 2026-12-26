/* The car plant's press shop: steel blanks pressed into the body's panels on three servo tandem lines, and boron
 * steel blanks heated and pressed hard into the pillars and sills on a hot stamping line. Each line runs its panels
 * in batches into a store, so a die change or a stop does not stop the body shop at once. */
import type { AreaDef, BufferDef, EquipmentDef, FailureModeDef, SourceDef, StationDef } from '../../sim';
import { estimate, MODELS, pressCell, robots, signal, source } from './kit';

export const areas: AreaDef[] = [
  { id: 'press', name: 'Press shop', does: 'Presses flat steel blanks into the panels of the body: floor, sides, roof, doors and hood, and the hardened pillars.' },
];

export const buffers: BufferDef[] = [
  { id: 'blanks-outer', name: 'Outer blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'blanks-floor', name: 'Floor blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'blanks-boron', name: 'Boron steel blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'blanks-closures', name: 'Closure blanks', capacity: 60, measure: 'count', kind: 'rack', area: 'press' },
  { id: 'outer-store', name: 'Outer panel store', capacity: 40, measure: 'count', kind: 'rack', area: 'press', initial: 16 },
  { id: 'floor-store', name: 'Floor panel store', capacity: 40, measure: 'count', kind: 'rack', area: 'press', initial: 16 },
  { id: 'hot-store', name: 'Hardened pillar store', capacity: 40, measure: 'count', kind: 'rack', area: 'press', initial: 16 },
  { id: 'closure-parts', name: 'Door, hood and tailgate panels', capacity: 30, measure: 'count', kind: 'rack', area: 'press', initial: 12 },
];

export const sources: SourceDef[] = [
  { id: 'coil-outer', name: 'Steel blanks for outer panels', into: 'blanks-outer', quantity: 1, unitName: 'Outer blank set' },
  { id: 'coil-floor', name: 'Steel blanks for floor panels', into: 'blanks-floor', quantity: 1, unitName: 'Floor blank set' },
  { id: 'coil-boron', name: 'Aluminium-silicon coated boron steel blanks', into: 'blanks-boron', quantity: 1, unitName: 'Boron blank set' },
  { id: 'coil-closures', name: 'Steel blanks for doors, hood, tailgate and fenders', into: 'blanks-closures', quantity: 1, unitName: 'Closure blank set' },
];

const tandem = source('AIDA servo tandem lines', 'https://www.aida-global.com/servo-presses/servo-tandem-lines/');

const overload: FailureModeDef = {
  id: 'overload', name: 'Hydraulic overload trip', cause: 'random', mtbfHours: 600, effect: 'stop', priority: 'high',
  repair: { minutes: 30, by: 'maintenance', steps: ['Find what jammed the slide', 'Reset the hydraulic overload'], lockout: true },
};

const misfeed = (mtbfHours: number): FailureModeDef => ({
  id: 'misfeed', name: 'Double blank or misfeed', cause: 'jam', mtbfHours, effect: 'stop', priority: 'medium',
  repair: { minutes: 4, by: 'operator', steps: ['Open the gate', 'Take out the double blank', 'Close, reset and restart'], lockout: false },
});

const crossbars = (count: number, mtbfHours: number): EquipmentDef => robots('transfer', count, 'crossbar transfer feeders', {
    name: 'Schuler Crossbar Feeder', spec: [['Speed', 'up to 23 strokes a minute']],
    basis: source('Schuler press line automation brochure', 'https://www.schulergroup.com/major/download_center/broschueren_automation/download_automation/automation_broschuere_pressenlinien_e.pdf'),
  }, 'Lift each panel out of one press and into the next with suction cups on a crossbar.', [misfeed(mtbfHours)]);

export const stations: StationDef[] = [
  {
    id: 'press-outer', name: 'Press line A', area: 'press', kind: 'tandem-press-line', cycleSeconds: 50,
    does: 'Five servo presses in a row draw, trim and flange the body side outers and the roof, one press stroke after another.',
    processes: ['stamping'],
    inputs: [{ buffer: 'blanks-outer', take: 1 }], output: { buffer: 'outer-store', make: 1, unitName: 'Outer panel set' },
    cell: pressCell,
    equipment: [
      {
        id: 'presses', name: 'Five-press servo tandem line', kind: 'machine', count: 1,
        does: 'A 25,000 kN servo draw press and four following presses for trimming, flanging and piercing.',
        model: { name: 'AIDA five-press servo tandem line', basis: tandem },
        spec: [['Draw press', '25,000 kN'], ['Following presses', '18,000 and 3 x 12,000 kN'], ['Speed', 'up to 20 strokes a minute'], ['Die change', 'about 3 min']],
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
          overload,
        ],
      },
      crossbars(6, 120),
    ],
  },
  {
    id: 'press-floor', name: 'Press line B', area: 'press', kind: 'tandem-press-line', cycleSeconds: 45,
    does: 'Four servo presses form the floor pans, rails, dash, cross members, roof bows and the small brackets.',
    processes: ['stamping'],
    inputs: [{ buffer: 'blanks-floor', take: 1 }], output: { buffer: 'floor-store', make: 1, unitName: 'Floor panel set' },
    cell: pressCell,
    equipment: [
      {
        id: 'presses', name: 'Four-press servo tandem line', kind: 'machine',
        does: 'A 23,000 kN servo draw press and three following presses.',
        model: { name: 'AIDA four-press servo tandem line', basis: tandem },
        spec: [['Draw press', '23,000 kN'], ['Following presses', '12,000, 12,000 and 10,000 kN'], ['Speed', 'up to 18 strokes a minute']],
        failureModes: [overload],
      },
      crossbars(5, 160),
    ],
  },
  {
    id: 'press-hot', name: 'Hot stamping line', area: 'press', kind: 'hot-stamping-line', cycleSeconds: 96,
    does: 'Heats boron steel blanks to about 930 °C in a roller hearth furnace, then forms and quenches them in a cooled die, two pairs of pillars and sills to a stroke.',
    processes: ['hot-stamping'],
    inputs: [{ buffer: 'blanks-boron', take: 2 }], output: { buffer: 'hot-store', make: 2, unitName: 'Side inner pair' },
    cell: pressCell,
    quality: { defectRate: 0.002, defect: 'Pillar not fully hardened' },
    equipment: [
      {
        id: 'furnace', name: 'Roller hearth furnace', kind: 'machine',
        does: 'Carries the blanks on ceramic rollers through about 40 m of furnace until they are austenitic, above 900 °C.',
        spec: [['Temperature', 'about 930 °C'], ['Soak', 'about 5 min above 900 °C'], ['Length', 'up to 45 m']],
        model: { name: 'Roller hearth furnace for press hardening', basis: source('University of Waterloo: hot stamping of ultra high strength steels', 'https://uwaterloo.ca/waterloo-forming-crash-lab/research-areas/hot-stamping-ultra-high-strength-steels') },
        failureModes: [{
          id: 'burner', name: 'Furnace burner trip', cause: 'random', mtbfHours: 1500, effect: 'stop', priority: 'high',
          repair: { minutes: 30, by: 'maintenance', steps: ['Read the burner fault', 'Change the igniter or flame sensor', 'Bring the zone back to temperature'], spare: 'Igniter and flame sensor', lockout: true },
        }],
      },
      {
        id: 'press', name: 'Hydraulic hot stamping press', kind: 'machine',
        does: 'Closes on the glowing blanks and holds them in a water-cooled die until they have quenched to martensite, about 1,500 MPa.',
        model: { name: 'Schuler hydraulic press-hardening line', basis: source('Schuler press hardening brochure', 'https://www.schulergroup.com/major/download_center/broschueren_hydraulic_press/download_hydraulic_press/hydraulic_press_leichtbau_broschuere_formhaerten_pch_e.pdf') },
        spec: [['Press force', '12,000 kN'], ['Speed', 'about 5.5 strokes a minute, up to four blanks a stroke'], ['Quench', 'faster than 30 °C a second']],
        signals: [signal('die-temperature', 'Die surface temperature at removal', '°C', { start: 180, initial: 196, warn: 230, limit: 260, rise: 0.06 },
          estimate('Scale in the cooling channels slows the quench; past about 230 °C at removal a part may not harden through.'))],
        failureModes: [{
          id: 'quench', name: 'Die cooling channels scaled', cause: 'wear', signal: 'die-temperature', effect: 'defects', defectRate: 0.3, defect: 'Pillar not fully hardened',
          priority: 'medium',
          repair: { minutes: 45, by: 'maintenance', steps: ['Change to the spare die', 'Descale the cooling channels of the warm die off the line'], resets: ['die-temperature'], lockout: true },
        }],
      },
      robots('loaders', 2, 'furnace loading robots', MODELS.largeHandler, 'Carry the hot blanks from the furnace into the press in a few seconds, before they cool.', [{
        id: 'grip', name: 'Hot blank dropped', cause: 'jam', mtbfHours: 300, effect: 'stop', priority: 'medium',
        repair: { minutes: 6, by: 'operator', steps: ['Open the gate', 'Lift the dropped blank out with tongs into the scrap bin', 'Close, reset and restart'], lockout: false },
      }]),
    ],
  },
  {
    id: 'press-closures', name: 'Press line C', area: 'press', kind: 'tandem-press-line', cycleSeconds: 48,
    does: 'Four servo presses form the outer and inner panels of the doors, hood and tailgate, and the front fenders.',
    processes: ['stamping'],
    inputs: [{ buffer: 'blanks-closures', take: 1 }], output: { buffer: 'closure-parts', make: 1, unitName: 'Closure panel set' },
    cell: pressCell,
    equipment: [
      {
        id: 'presses', name: 'Four-press servo tandem line', kind: 'machine',
        does: 'A 23,000 kN servo draw press and three following presses, running each closure panel in a batch between die changes.',
        model: { name: 'AIDA four-press servo tandem line', basis: tandem },
        spec: [['Draw press', '23,000 kN'], ['Following presses', '12,000, 12,000 and 10,000 kN'], ['Speed', 'up to 18 strokes a minute']],
        failureModes: [overload],
      },
      crossbars(5, 160),
    ],
  },
];
