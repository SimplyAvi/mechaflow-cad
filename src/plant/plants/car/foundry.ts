/* The car plant's foundry and forge: aluminium cast into the engine's block, bedplate, covers and cylinder heads and
 * the gearbox case, alloy cast into pistons, ductile iron cast into differential cases and steering knuckles, and
 * steel billets forged into the crankshaft, connecting rods and gear blanks. Melt for each casting is the finished
 * part's mass on the MF-1 parts list over an estimated yield: the runners, overflows and machining stock that go back
 * to the furnace. */
import type { AreaDef, BufferDef, EquipmentDef, SourceDef, StationDef } from '../../sim';
import { carPart, estimate, furnace, gripJam, kit, machineCell, MODELS, robots, signal, source } from './kit';

const mass = (...ids: string[]): number => ids.reduce((sum, id) => sum + carPart(id).quantity * carPart(id).unitMassKg, 0);
/** Kilograms of melt per casting: the finished mass over the share of the pour that ends up in the part. */
const melt = (finishedKg: number, yieldShare: number): number => Math.round((finishedKg / yieldShare) * 10) / 10;

const engineSet = mass('engine.cylinder-block', 'engine.bedplate', 'engine.cam-carrier', 'engine.timing-cover');
const linersKit = kit('engine-castings', 'the cast-in cylinder liners');

export const areas: AreaDef[] = [
  { id: 'foundry', name: 'Foundry and forge', does: 'Casts the engine, gearbox and chassis castings, and forges the crankshaft, connecting rods and gear blanks.' },
];

export const buffers: BufferDef[] = [
  { id: 'hpdc-melt', name: 'Aluminium holding furnace for die casting', capacity: 3000, measure: 'kilogram', kind: 'tank', area: 'foundry', density: 2.4 },
  { id: 'head-melt', name: 'Aluminium holding furnace for low-pressure casting', capacity: 2800, measure: 'kilogram', kind: 'tank', area: 'foundry', density: 2.4 },
  { id: 'piston-melt', name: 'Piston alloy holding furnace', capacity: 500, measure: 'kilogram', kind: 'tank', area: 'foundry', density: 2.4 },
  { id: 'iron-melt', name: 'Ductile iron pouring furnace', capacity: 4000, measure: 'kilogram', kind: 'tank', area: 'foundry', density: 6.9 },
  { id: 'crank-billets', name: 'Steel bar for crankshafts', capacity: 40, measure: 'count', kind: 'rack', area: 'foundry' },
  { id: 'rod-billets', name: 'Steel bar for connecting rods', capacity: 40, measure: 'count', kind: 'rack', area: 'foundry' },
  { id: 'gear-billets', name: 'Steel bar for gears and shafts', capacity: 40, measure: 'count', kind: 'rack', area: 'foundry' },
  { ...linersKit.buffer, area: 'foundry' },
  { id: 'engine-castings-store', name: 'Engine castings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'gearbox-castings-store', name: 'Gearbox case castings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'head-castings-store', name: 'Cylinder head castings', capacity: 40, measure: 'count', kind: 'rack', area: 'foundry', initial: 12 },
  { id: 'piston-store', name: 'Finished pistons', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'diff-castings-store', name: 'Differential case castings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'knuckle-castings-store', name: 'Steering knuckle castings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'crank-forgings', name: 'Crankshaft forgings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'rod-forgings', name: 'Connecting rod forgings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
  { id: 'gear-forgings', name: 'Gear blank forgings', capacity: 30, measure: 'count', kind: 'rack', area: 'foundry', initial: 10 },
];

export const sources: SourceDef[] = [
  { id: 'aluminium-melting', name: 'Aluminium ingot and returns melted in the shaft furnace', into: 'hpdc-melt', quantity: 500, unitName: 'Aluminium melt' },
  { id: 'head-melting', name: 'Aluminium melted and degassed for the head castings', into: 'head-melt', quantity: 500, unitName: 'Head alloy melt' },
  { id: 'piston-melting', name: 'Piston alloy melted in a crucible furnace', into: 'piston-melt', quantity: 100, unitName: 'Piston alloy melt' },
  { id: 'iron-melting', name: 'Scrap steel and pig iron melted in the induction furnaces, treated with magnesium', into: 'iron-melt', quantity: 1000, unitName: 'Ductile iron melt' },
  { id: 'crank-bar', name: 'Steel bar for crankshafts', into: 'crank-billets', quantity: 1, unitName: 'Crankshaft billet' },
  { id: 'rod-bar', name: 'Crackable C70S6 steel bar for connecting rods', into: 'rod-billets', quantity: 1, unitName: 'Connecting rod billet set' },
  { id: 'gear-bar', name: 'Case-hardening steel bar for gears and shafts', into: 'gear-billets', quantity: 1, unitName: 'Gear billet set' },
  linersKit.source,
];

/** A die casting or moulding machine: the die's temperature drifts as its cooling scales, and past its limit the
 * castings shrink and crack; a casting can stick in the die. */
function castingMachines(id: string, count: number, name: string, does: string, defect: string, model?: { name: string; basis: { text: string; url?: string } }): EquipmentDef {
  return {
    id, name: `${count} ${name}`, kind: 'machine', count, does, model,
    signals: [signal('die-heat', 'Die hot spot temperature', '°C', { start: 230, initial: 245, warn: 290, limit: 320, rise: 0.12, noise: 0.4 },
      estimate('Scale in the die\'s cooling lines lets a hot spot grow; past about 290 °C castings shrink and porosity grows there.'))],
    failureModes: [
      {
        id: 'die-cooling', name: 'Die cooling scaled', cause: 'wear', signal: 'die-heat', effect: 'defects', defectRate: 0.3, defect,
        priority: 'medium',
        repair: { minutes: 45, by: 'maintenance', steps: ['Change to the spare die', 'Descale the cooling lines of the warm one'], resets: ['die-heat'], lockout: true },
      },
      { ...gripJam('Casting stuck in the die', 250), id: 'stuck', repair: { minutes: 8, by: 'operator', steps: ['Open the guard', 'Knock the casting out of the die with the ejector', 'Spray the die, close and restart'], lockout: false } },
      {
        id: 'hydraulics', name: 'Shot hydraulics leak', cause: 'random', mtbfHours: 3000, effect: 'stop', priority: 'high',
        repair: { minutes: 40, by: 'maintenance', steps: ['Lock out the machine and relieve the accumulator', 'Change the leaking seal or hose', 'Cast and scrap three warm-up shots'], spare: 'Shot cylinder seal kit', lockout: true },
        basis: estimate('Per machine.'),
      },
    ],
  };
}

/** A hot forging line: a billet heated by induction, rolled, forged in three dies and trimmed. The finishing die wears. */
function forgingLine(does: string, defect: string): EquipmentDef[] {
  return [
    {
      id: 'press', name: 'Forging press line', kind: 'machine',
      does,
      spec: [['Billet temperature', 'about 1,100 °C'], ['Dies', 'roll, blocker, finisher and trim']],
      signals: [signal('die-wear', 'Finishing die wear', '% of life', { start: 0, initial: 30, warn: 85, limit: 100, rise: 0.08 }, estimate('A forging die lasts some thousands of parts before its impressions wash out.'))],
      failureModes: [
        {
          id: 'die-wear', name: 'Worn finishing die', cause: 'wear', signal: 'die-wear', effect: 'defects', defectRate: 0.2, defect,
          priority: 'medium',
          repair: { minutes: 30, by: 'maintenance', steps: ['Change the finishing die', 'Forge one part and check it on the gauge'], spare: 'Finishing die', resets: ['die-wear'], lockout: true },
        },
        {
          id: 'heater', name: 'Induction heater coil fault', cause: 'random', mtbfHours: 1500, effect: 'stop', priority: 'high',
          repair: { minutes: 35, by: 'maintenance', steps: ['Lock out the heater', 'Change the coil or its cooling hose', 'Heat a billet and check its temperature'], spare: 'Induction coil', lockout: true },
        },
      ],
    },
    robots('handlers', 3, 'forging robots', MODELS.largeHandler, 'Move the glowing part from die to die and onto the cooling conveyor.', [gripJam('Hot part dropped between dies', 300)]),
  ];
}

const kurtz = source('Kurtz Ersa: cylinder head in low-pressure casting', 'https://kurtzersa.com/services/success-stories/cylinder-head-in-low-pressure');
const t6 = source('Heat treatment of AlSi7Cu3Mg cylinder heads (Materials, 2020)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7560336/');
const pistonCasting = source('Archives of Foundry Engineering: piston casting', 'https://journals.pan.pl//Content/127176/PDF/AFE%202_2023_09_final%20version.pdf');

export const stations: StationDef[] = [
  {
    id: 'engine-castings', name: 'Engine die casting cell', area: 'foundry', kind: 'die-casting-cell', cycleSeconds: 110,
    does: `Two die casting machines shoot aluminium around iron liners into the block, and cast the bedplate, cam carrier and timing cover: ${Math.round(engineSet * 10) / 10} kg of castings an engine.`,
    processes: ['high-pressure-die-casting'],
    inputs: [{ buffer: 'hpdc-melt', take: 2 * melt(engineSet, 0.55) }, { ...linersKit.input, take: 2 }],
    output: { buffer: 'engine-castings-store', make: 2, unitName: 'Engine casting set' },
    cell: machineCell,
    equipment: [
      castingMachines('machines', 2, 'die casting machines', 'Hold up to 2,000 t of locking force and shoot the melt into a steel die in a fraction of a second.', 'Porosity in a block casting'),
      robots('extractors', 2, 'extraction robots', MODELS.largeHandler, 'Take each casting out of the die, quench it and set it in the trim press.', [gripJam('Casting dropped on extraction', 400)]),
    ],
  },
  {
    id: 'gearbox-castings', name: 'Gearbox die casting cell', area: 'foundry', kind: 'die-casting-cell', cycleSeconds: 100,
    does: 'Die casting machines cast the clutch housing and gearbox case halves of the transaxle.',
    processes: ['high-pressure-die-casting'],
    inputs: [{ buffer: 'hpdc-melt', take: 2 * melt(mass('drivetrain.gearbox-case'), 0.55) }],
    output: { buffer: 'gearbox-castings-store', make: 2, unitName: 'Gearbox case casting pair' },
    cell: machineCell,
    equipment: [
      castingMachines('machines', 2, 'die casting machines', 'One die for each case half.', 'Porosity in a case casting'),
      robots('extractors', 2, 'extraction robots', MODELS.largeHandler, 'Take each casting out of the die and set it in the trim press.', [gripJam('Casting dropped on extraction', 400)]),
    ],
  },
  {
    id: 'head-castings', name: 'Cylinder head foundry', area: 'foundry', kind: 'low-pressure-casting-cell', cycleSeconds: 300,
    does: 'Four low-pressure machines fill sand-cored dies from below, two heads a die, and a furnace solution-treats and ages the heads.',
    processes: ['low-pressure-casting', 'heat-treatment'],
    inputs: [{ buffer: 'head-melt', take: 8 * melt(mass('engine.cylinder-head'), 0.7) }],
    output: { buffer: 'head-castings-store', make: 8, unitName: 'Cylinder head casting' },
    cell: machineCell,
    equipment: [
      {
        ...castingMachines('machines', 4, 'low-pressure casting machines', 'Push the melt up a riser tube into the die with air pressure on the furnace, so it fills calmly and without oxide.', 'Shrinkage in a head casting',
          { name: 'Kurtz AL 18-16 FSC', basis: kurtz }),
        spec: [['Holding furnace', '2,800 kg'], ['Cavities', '2 heads a die'], ['Die cooling', '48 regulated water circuits']],
      },
      furnace('t6', 'Solution and ageing furnace', 'Holds the heads at 500 °C for an hour, quenches them, then ages them at 175 °C for two hours (T6).', [['Solution', '500 °C for 1 h'], ['Ageing', '175 °C for 2 h']], 2500, t6),
      robots('core-setters', 2, 'core setting robots', MODELS.largeHandler, 'Set the sand cores for the ports and water jacket in each die.', [gripJam('Sand core broken while setting', 200)]),
    ],
  },
  {
    id: 'piston-castings', name: 'Piston cell', area: 'foundry', kind: 'piston-cell', cycleSeconds: 50,
    does: 'Casts four pistons in water-cooled permanent moulds around their ring carriers, machines them and anodises the top ring groove.',
    processes: ['gravity-die-casting', 'machining', 'coating'],
    inputs: [{ buffer: 'piston-melt', take: melt(mass('engine.piston'), 0.5) }],
    output: { buffer: 'piston-store', make: 1, unitName: 'Piston set' },
    cell: machineCell,
    equipment: [
      {
        ...castingMachines('moulds', 4, 'gravity casting machines', 'Each pours a piston in a water-cooled mould that solidifies it in about 13 seconds.', 'Porosity in a piston crown',
          { name: 'Automated gravity piston casting machine', basis: pistonCasting }),
      },
      robots('casting-robot', 1, 'casting robot', MODELS.mediumHandler, 'Ladles the melt, places the ring carriers and unloads the castings.', [gripJam('Ring carrier misplaced', 400)]),
      {
        id: 'lathes', name: '4 piston turning centres', kind: 'machine', count: 4,
        does: 'Turn the oval skirt, cut the ring grooves and bore the pin hole.',
        failureModes: [{
          id: 'spindle', name: 'Spindle bearing failure', cause: 'random', mtbfHours: 20000, effect: 'stop', priority: 'high',
          repair: { minutes: 90, by: 'maintenance', steps: ['Lock out the machine', 'Change the spindle cartridge', 'Run it in and check runout'], spare: 'Spindle cartridge', lockout: true },
          basis: estimate('Per machine.'),
        }],
      },
    ],
  },
  {
    id: 'diff-castings', name: 'Iron moulding line: differential cases', area: 'foundry', kind: 'sand-moulding-line', cycleSeconds: 50,
    does: 'A vertical green-sand moulding line makes a mould a pitch and pours ductile iron into the differential case pattern.',
    processes: ['sand-casting'],
    inputs: [{ buffer: 'iron-melt', take: melt(mass('drivetrain.differential'), 0.6) }],
    output: { buffer: 'diff-castings-store', make: 1, unitName: 'Differential case casting' },
    cell: machineCell,
    equipment: [
      {
        id: 'moulder', name: 'Vertical moulding machine', kind: 'machine',
        does: 'Squeezes green sand between two pattern plates into a mould, and pushes it onto the string of moulds being poured.',
        signals: [signal('sand-moisture', 'Moulding sand compactability drift', '% of limit', { start: 0, initial: 20, warn: 75, limit: 100, rise: 0.1 }, estimate('Sand dries and loses clay as it circulates; the sand plant tops it up.'))],
        failureModes: [
          {
            id: 'sand', name: 'Moulding sand out of spec', cause: 'wear', signal: 'sand-moisture', effect: 'defects', defectRate: 0.2, defect: 'Sand inclusion in an iron casting',
            priority: 'medium', repair: { minutes: 20, by: 'maintenance', steps: ['Test the sand', 'Dose water and clay at the mixer'], resets: ['sand-moisture'], lockout: false },
          },
          gripJam('Mould string jammed', 300),
        ],
      },
      robots('pourer', 1, 'pouring robot', MODELS.largeHandler, 'Tilts the pouring ladle into each mould at the line\'s pitch.', [gripJam('Ladle stopper stuck', 500)]),
    ],
  },
  {
    id: 'knuckle-castings', name: 'Iron moulding line: knuckles', area: 'foundry', kind: 'sand-moulding-line', cycleSeconds: 50,
    does: 'A second moulding line pours ductile iron into moulds of the left and right steering knuckles.',
    processes: ['sand-casting'],
    inputs: [{ buffer: 'iron-melt', take: melt(mass('chassis.knuckle'), 0.6) }],
    output: { buffer: 'knuckle-castings-store', make: 1, unitName: 'Knuckle casting pair' },
    cell: machineCell,
    equipment: [
      {
        id: 'moulder', name: 'Vertical moulding machine', kind: 'machine',
        does: 'Squeezes green sand into a mould holding a left and a right knuckle.',
        failureModes: [gripJam('Mould string jammed', 300)],
      },
      robots('pourer', 1, 'pouring robot', MODELS.largeHandler, 'Pours each mould.', [gripJam('Ladle stopper stuck', 500)]),
    ],
  },
  {
    id: 'crank-forge', name: 'Crankshaft forge', area: 'foundry', kind: 'forging-line', cycleSeconds: 50,
    does: 'Heats a steel billet to about 1,100 °C, forges it into a crankshaft in three dies, trims and twists it.',
    processes: ['hot-forging'],
    inputs: [{ buffer: 'crank-billets', take: 1 }], output: { buffer: 'crank-forgings', make: 1, unitName: 'Crankshaft forging' },
    cell: machineCell,
    equipment: forgingLine('A screw press and trim press forge the crankshaft from a heated billet.', 'Lap or underfill in a crank forging'),
  },
  {
    id: 'rod-forge', name: 'Connecting rod forge', area: 'foundry', kind: 'forging-line', cycleSeconds: 50,
    does: 'Forges four connecting rods from crackable C70S6 steel and cools them in air so they can be split later.',
    processes: ['hot-forging'],
    inputs: [{ buffer: 'rod-billets', take: 1 }], output: { buffer: 'rod-forgings', make: 1, unitName: 'Connecting rod forging set' },
    cell: machineCell,
    equipment: forgingLine('A forging press makes four rods a cycle.', 'Lap in a rod forging'),
  },
  {
    id: 'gear-forge', name: 'Gear blank forge', area: 'foundry', kind: 'forging-line', cycleSeconds: 50,
    does: 'Upsets and forges the blanks of the input shaft, both output shafts and the reverse idler, and anneals them for cutting.',
    processes: ['upset-forging', 'hot-forging', 'heat-treatment'],
    inputs: [{ buffer: 'gear-billets', take: 1 }], output: { buffer: 'gear-forgings', make: 1, unitName: 'Gear blank set' },
    cell: machineCell,
    equipment: forgingLine('A horizontal upsetter and a forging press make the shaft blanks.', 'Lap in a gear blank'),
  },
];
