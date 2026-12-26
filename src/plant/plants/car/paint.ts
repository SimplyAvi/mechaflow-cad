/* The car plant's paint shop: each welded body cleaned, phosphated and dipped in electrocoat, its seams sealed, its
 * paint sprayed by robots and baked, and every painted body scanned for defects. A body the scan finds a defect on is
 * sanded and goes through the booth again; painted bodies wait in a store for final assembly. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { carPart, conveyor, estimate, furnace, gripJam, MODELS, robotCell, robots, signal, source } from './kit';

const paintPerBody = carPart('body.paint').unitMassKg;
const sealerPerBody = carPart('body.sealer').unitMassKg;

export const areas: AreaDef[] = [
  { id: 'paint', name: 'Paint shop', does: 'Cleans and electrocoats each body against rust, seals its seams, paints it with robots, bakes it and scans it for defects.' },
];

export const buffers: BufferDef[] = [
  { id: 'sealing-queue', name: 'Electrocoated bodies', capacity: 4, measure: 'count', kind: 'conveyor', area: 'paint', initial: 2 },
  { id: 'sealer-supply', name: 'Seam sealer and underbody coating', capacity: 1200, measure: 'kilogram', kind: 'tank', area: 'paint' },
  { id: 'booth-queue', name: 'Bodies to the paint booth', capacity: 4, measure: 'count', kind: 'conveyor', area: 'paint', initial: 2 },
  { id: 'paint-supply', name: 'Primer, base coat and clear coat from the paint kitchen', capacity: 800, measure: 'kilogram', kind: 'tank', area: 'paint' },
  { id: 'oven-queue', name: 'Wet-painted bodies', capacity: 3, measure: 'count', kind: 'conveyor', area: 'paint', initial: 1 },
  { id: 'paint-check-queue', name: 'Bodies to the paint scan', capacity: 3, measure: 'count', kind: 'conveyor', area: 'paint', initial: 1 },
  { id: 'paint-repair-queue', name: 'Bodies for paint repair', capacity: 4, measure: 'count', kind: 'conveyor', area: 'paint' },
  // Painted bodies wait here, in the order final assembly will build them, so that a stop in one shop does not stop the other.
  { id: 'painted-store', name: 'Painted body store', capacity: 60, measure: 'count', kind: 'storage', area: 'paint', initial: 30 },
];

export const sources: SourceDef[] = [
  { id: 'sealer-delivery', name: 'Sealer pumped from bulk drums', into: 'sealer-supply', quantity: 200, unitName: 'Sealer batch' },
  { id: 'paint-kitchen', name: 'The paint kitchen, which mixes and circulates each colour', into: 'paint-supply', quantity: 150, unitName: 'Paint batch' },
];

const ecoat = source('BASF CathoGuard 580 technical data sheet', 'https://promo.basf.com/campaign/tasa/fichas-tecnicas/Ficha%20T%c3%a9cnica%20-%20CathoGuard%c2%ae%20580%20e%20800%20RE%20.pdf');

const nozzle = (name: string, mtbfHours: number) => ({
  ...gripJam(name, mtbfHours), id: 'nozzle',
  repair: { minutes: 4, by: 'operator' as const, steps: ['Stop the robot at its service position', 'Change or clean the nozzle', 'Reset and restart'], lockout: false },
});

export const stations: StationDef[] = [
  {
    id: 'pretreat', name: 'Pretreatment and electrocoat', area: 'paint', kind: 'dip-line', cycleSeconds: 55,
    does: 'Rolls each body through degreasing, rinsing and zinc phosphate baths, dips it in electrocoat at up to 400 V and bakes it at 175 °C for 15 minutes.',
    inputs: [{ buffer: 'to-paint', take: 1 }], output: { buffer: 'sealing-queue', make: 1, unitName: 'Body' },
    cell: robotCell,
    equipment: [
      {
        ...conveyor('rodip', 'Rotational dip conveyor', 'Turns each body over and through every bath so air leaves its cavities and the coat reaches inside them.', 4000),
        model: { name: 'Dürr RoDip', basis: source('Dürr RoDip rotational dip conveyor', 'https://durr.com/en/products/paint-shop-application-technology/pretreatment-and-electrocoating/rodip') },
      },
      {
        id: 'baths', name: 'Phosphate and electrocoat baths', kind: 'vessel',
        does: 'Hold the cleaning and phosphate chemistry and the electrocoat paint, at 28 to 36 °C, that the current deposits on the steel.',
        spec: [['Electrocoat film', '15 to 22 µm'], ['Voltage', '120 to 400 V'], ['Bath solids', '18.5%'], ['Dip time', 'at least 2 min']],
        model: { name: 'BASF CathoGuard 580 electrocoat', basis: ecoat },
        signals: [signal('bath-drift', 'Phosphate bath contamination', '% of limit', { start: 0, initial: 40, warn: 80, limit: 100, rise: 0.06 },
          estimate('Oil and metal fines carried in on the bodies build up in the bath until it is dumped and remade.'))],
        failureModes: [{
          id: 'bath', name: 'Phosphate bath out of chemistry', cause: 'wear', signal: 'bath-drift', effect: 'defects', defectRate: 0.15, defect: 'Thin or uneven electrocoat',
          priority: 'medium',
          repair: { minutes: 40, by: 'maintenance', steps: ['Titrate the bath', 'Dump part of it and dose fresh chemistry', 'Run a test panel'], resets: ['bath-drift'], lockout: true },
        }],
      },
      furnace('ecoat-oven', 'Electrocoat oven', 'Bakes the electrocoat hard at 175 °C body temperature for 15 minutes.', [['Bake', '175 °C for 15 min']], 3000, ecoat),
    ],
  },
  {
    id: 'sealing', name: 'Sealing line', area: 'paint', kind: 'sealing-line', cycleSeconds: 55,
    does: `Robots run PVC sealer along every welded seam and spray sound deadening and stone-chip coating under the floor: about ${sealerPerBody} kg a body.`,
    processes: ['coating'],
    inputs: [{ buffer: 'sealing-queue', take: 1 }, { buffer: 'sealer-supply', take: sealerPerBody }],
    output: { buffer: 'booth-queue', make: 1, unitName: 'Body' },
    cell: robotCell,
    quality: { defectRate: 0.005, defect: 'Seam not sealed' },
    equipment: [robots('sealers', 8, 'sealing robots', MODELS.mediumHandler, 'Carry sealing nozzles along the seams inside and under the body, with a camera checking each bead.', [nozzle('Sealer nozzle clogged', 150)])],
  },
  {
    id: 'topcoat', name: 'Paint booth', area: 'paint', kind: 'paint-booth', cycleSeconds: 55,
    does: `Robots with rotary bells spray primer, a water-borne base coat and a clear coat outside and inside the body, with flash-off between coats: about ${paintPerBody} kg a body.`,
    processes: ['painting'],
    inputs: [{ buffer: 'booth-queue', take: 1 }, { buffer: 'paint-supply', take: paintPerBody }],
    output: { buffer: 'oven-queue', make: 1, unitName: 'Body' },
    cell: robotCell,
    // Dust, fibres and craters make most of the 5 to 10% of bodies a paint shop repaints.
    quality: { defectRate: 0.06, defect: 'Dirt or crater in the paint' },
    equipment: [
      {
        ...robots('exterior', 8, 'exterior painting robots', MODELS.painter, 'Spray the outside of the body with high-speed rotary bells that charge the paint so it wraps onto the steel.', []),
        signals: [signal('bell-fouling', 'Bell cup fouling', '% of limit', { start: 0, warn: 70, limit: 100, rise: 0.12 },
          estimate('Dried paint builds up on the bell cup edge between cleanings and throws drops that sag.'))],
        routines: [{ id: 'bell-clean', name: 'Bell cup cleaning', everyCycles: 25, seconds: 20, lowers: { signal: 'bell-fouling', by: 2.5 } }],
        failureModes: [
          {
            id: 'bell', name: 'Fouled bell cups', cause: 'wear', signal: 'bell-fouling', effect: 'defects', defectRate: 0.25, defect: 'Paint run or sag',
            priority: 'medium',
            repair: { minutes: 15, by: 'maintenance', steps: ['Change the bell cups on every atomizer', 'Spray a test panel and measure its film'], spare: 'Bell cups', resets: ['bell-fouling'], lockout: true },
          },
          {
            id: 'colour-valve', name: 'Colour changer valve stuck', cause: 'random', mtbfHours: 1200, effect: 'stop', priority: 'high',
            repair: { minutes: 25, by: 'maintenance', steps: ['Lock out the robot', 'Change the stuck valve in the colour changer', 'Flush and spray a test panel'], spare: 'Colour valve', lockout: true },
            basis: estimate('Per robot.'),
          },
        ],
      },
      robots('interior', 4, 'interior painting robots', MODELS.interiorPainter, 'Paint inside the door openings, hood and tailgate while opener robots hold them open.', [nozzle('Door opener lost its grip', 300)]),
    ],
  },
  {
    id: 'paint-oven', name: 'Paint oven', area: 'paint', kind: 'curing-oven', cycleSeconds: 55,
    does: 'Bakes the primer, base coat and clear coat together at about 140 °C for 30 minutes as the bodies move through it.',
    inputs: [{ buffer: 'oven-queue', take: 1 }], output: { buffer: 'paint-check-queue', make: 1, unitName: 'Body' },
    equipment: [
      furnace('oven', 'Paint oven', 'Hot air zones bring each body up to temperature, hold it and cool it.', [['Bake', 'about 140 °C for 30 min'], ['Length', 'about 30 bodies inside at once']], 2500,
        source('Coatings: automotive paint processes', 'https://www.mdpi.com/2079-6412/6/2/24/htm')),
      conveyor('oven-conveyor', 'Oven conveyor', 'Carries the bodies on skids through the oven at the line\'s pace.', 5000),
    ],
  },
  {
    id: 'paint-inspection', name: 'Paint scan', area: 'paint', kind: 'inspection-tunnel', cycleSeconds: 50,
    does: 'Robots carry deflectometry sensors over every painted surface and mark each defect they find on the body for repair.',
    inputs: [{ buffer: 'paint-check-queue', take: 1 }], output: { buffer: 'painted-store', make: 1, unitName: 'Body' },
    reject: 'paint-repair-queue',
    cell: robotCell,
    quality: {
      inspects: {
        detection: 0.985, checks: 'Dirt, craters, runs and sags on every painted surface', method: 'Deflectometry: a striped light pattern reflected off the paint',
        // It sees the paint's surface and nothing under it: a weak weld or a thin electrocoat passes.
        finds: ['Dirt or crater in the paint', 'Paint run or sag'],
        basis: source('Micro-Epsilon reflectCONTROL paint inspection', 'https://www.micro-epsilon.com/newsroom/news/precisely-inspect-and-analyze-painted-car-bodies/?sLang=en'),
      },
    },
    equipment: [{
      ...robots('scanners', 4, 'scanning robots', MODELS.mediumHandler, 'Carry the deflectometry sensors and compare each image with the body\'s surface model.', [{
        id: 'calibration', name: 'Scanner out of calibration', cause: 'random', mtbfHours: 2000, effect: 'stop', priority: 'medium',
        repair: { minutes: 15, by: 'maintenance', steps: ['Scan the reference panel', 'Recalibrate the sensors'], lockout: true },
      }]),
      model: { name: 'Micro-Epsilon reflectCONTROL on four robots', basis: source('Micro-Epsilon reflectCONTROL paint inspection', 'https://www.micro-epsilon.com/newsroom/news/precisely-inspect-and-analyze-painted-car-bodies/?sLang=en') },
    }],
  },
  {
    id: 'paint-repair', name: 'Paint repair booth', area: 'paint', kind: 'paint-repair', cycleSeconds: 240,
    does: 'Robots sand each marked defect out and polish around it, and the body goes through the paint booth again.',
    inputs: [{ buffer: 'paint-repair-queue', take: 1 }], output: { buffer: 'booth-queue', make: 1, unitName: 'Body' },
    quality: { rework: true },
    cell: robotCell,
    equipment: [
      robots('polishers', 4, 'sanding and polishing robots', MODELS.mediumHandler, 'Sand and polish each defect the scan marked, as BMW does in four-robot booths.', [{
        ...gripJam('Sanding pad worn through', 100), id: 'pad',
        repair: { minutes: 3, by: 'operator', steps: ['Stop the robot at its service position', 'Change the sanding pad', 'Reset and restart'], lockout: false },
        basis: source('BMW Group Regensburg: automated surface processing', 'https://newsroom.bmwgroup.com/global/automated-surface-processing-at-bmw-group-plant-regensburg---trio-of-digital-paint-shop-processes'),
      }]),
      { id: 'finisher', name: 'Paint finisher', kind: 'person', does: 'Checks each repair under the lights and signs it off before the body is repainted.', failureModes: [] },
    ],
  },
];
