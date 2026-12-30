/* Receiving and storage, and purified water: tankers unloaded into the four bulk tanks, drums and IBCs into the day
 * tanks, salt dissolved to brine, and mains water treated into the purified water tank and its loop
 * (docs/dish-soap-plant.md#receiving-and-storage). */
import type { BufferDef, SourceDef, StationDef } from '../../sim';
import { drives, m3, part } from './parts';
import { DENSITY } from './recipe';
import { estimate } from './sources';

/** One road tanker's load, in kilograms. */
const TANKER_KG = 24000;
/** Purified water the loop pump P-206 passes in a minute: 12 m³/h. */
const LOOP_KG_PER_MINUTE = 200;
/** What the water train treats in a minute and what the reverse osmosis unit passes of it: F-201 and SF-202 take
 * 6 m³/h, and RO-203 turns three quarters of its feed into permeate and sends the rest to drain. */
const MAINS_KG_PER_MINUTE = 100;
const PERMEATE_KG_PER_MINUTE = 75;
const BRINE_BATCH_KG = 4000;
const brineBasis = estimate('Estimate: 1,000 kg of salt in 3,000 kg of water, a 25% brine in a batch the 5 m³ tank has room for.');

interface Bulk {
  id: string;
  tag: string;
  material: string;
  /** The material without its strength, for a station's name on the floor map. */
  short: string;
  /** The tank's size in cubic metres and what it holds when the shift starts, in kilograms. */
  cubicMetres: number;
  density: number;
  initial: number;
}

const bulk: Bulk[] = [
  { id: 'sles', tag: 'TK-111', material: 'SLES 70% paste', short: 'SLES', cubicMetres: 50, density: DENSITY.sles, initial: 32000 },
  { id: 'labsa', tag: 'TK-112', material: 'LABSA 96%', short: 'LABSA', cubicMetres: 50, density: DENSITY.labsa, initial: 40000 },
  { id: 'caustic', tag: 'TK-113', material: 'Caustic soda 50%', short: 'caustic soda', cubicMetres: 30, density: DENSITY.caustic, initial: 30000 },
  { id: 'capb', tag: 'TK-114', material: 'CAPB 30%', short: 'CAPB', cubicMetres: 30, density: DENSITY.capb, initial: 20000 },
];

interface Minor {
  id: string;
  tag: string;
  material: string;
  cubicMetres: number;
  density: number;
  initial: number;
  /** What one drum or IBC holds, in kilograms, and what the container is. */
  container: number;
  in: string;
}

const minors: Minor[] = [
  { id: 'fragrance', tag: 'TK-121', material: 'Fragrance', cubicMetres: 1, density: DENSITY.fragrance, initial: 700, container: 180, in: 'drum' },
  { id: 'dye', tag: 'TK-122', material: 'Dye solution 1%', cubicMetres: 0.5, density: DENSITY.water, initial: 320, container: 200, in: 'drum' },
  { id: 'preservative', tag: 'TK-123', material: 'Preservative', cubicMetres: 0.5, density: DENSITY.water, initial: 400, container: 200, in: 'drum' },
  { id: 'citric', tag: 'TK-124', material: 'Citric acid 50%', cubicMetres: 1, density: DENSITY.citric, initial: 1000, container: 250, in: 'drum' },
];

const tankOf: Record<string, string> = {
  sles: 'tk-111', labsa: 'tk-112', caustic: 'tk-113', capb: 'tk-114', fragrance: 'tk-121', dye: 'tk-122', preservative: 'tk-123', citric: 'tk-124',
};

export const buffers: BufferDef[] = [
  ...bulk.flatMap((item): BufferDef[] => [
    { id: `tanker-${item.id}`, name: `${item.material} tanker at the bay`, capacity: TANKER_KG, measure: 'kilogram', kind: 'vehicle-loop', area: 'receiving', density: item.density },
    {
      id: tankOf[item.id], name: `${item.tag} ${item.material} bulk tank`, capacity: m3(item.cubicMetres, item.density), measure: 'kilogram', kind: 'tank',
      area: 'receiving', initial: item.initial, density: item.density,
    },
  ]),
  ...minors.flatMap((item): BufferDef[] => [
    { id: `drums-${item.id}`, name: `${item.material} ${item.in} at the station`, capacity: item.container, measure: 'kilogram', kind: 'storage', area: 'receiving', density: item.density },
    {
      id: tankOf[item.id], name: `${item.tag} ${item.material.toLowerCase()} day tank`, capacity: m3(item.cubicMetres, item.density), measure: 'kilogram', kind: 'tank',
      area: 'receiving', initial: item.initial, density: item.density,
    },
  ]),
  { id: 'salt', name: 'Bagged salt store', capacity: 2000, measure: 'kilogram', kind: 'storage', area: 'receiving' },
  { id: 'tk-131', name: 'TK-131 brine 25%', capacity: m3(5, DENSITY.brine), measure: 'kilogram', kind: 'tank', area: 'receiving', initial: 3000, density: DENSITY.brine },
  { id: 'mains', name: 'Mains water connection', capacity: 2 * MAINS_KG_PER_MINUTE, measure: 'kilogram', kind: 'storage', area: 'water', density: DENSITY.water },
  { id: 'tk-205', name: 'TK-205 purified water tank', capacity: m3(20, DENSITY.water), measure: 'kilogram', kind: 'tank', area: 'water', initial: 15000, density: DENSITY.water },
  { id: 'pw-loop', name: 'Purified water loop', capacity: 3 * LOOP_KG_PER_MINUTE, measure: 'kilogram', kind: 'tank', area: 'water', initial: 3 * LOOP_KG_PER_MINUTE, density: DENSITY.water },
];

export const sources: SourceDef[] = [
  ...bulk.map((item): SourceDef => ({
    id: `delivery-${item.id}`, name: `${item.material} by road tanker`, into: `tanker-${item.id}`, quantity: TANKER_KG, unitName: `${item.material} delivery`,
  })),
  ...minors.map((item): SourceDef => ({
    id: `delivery-${item.id}`, name: `${item.material} in ${item.in}s`, into: `drums-${item.id}`, quantity: item.container, unitName: `${item.material} ${item.in}`,
  })),
  { id: 'delivery-salt', name: 'Salt in 25 kg bags, a pallet of 40', into: 'salt', quantity: 1000, unitName: 'Salt pallet' },
  { id: 'mains-water', name: 'Mains water', into: 'mains', quantity: MAINS_KG_PER_MINUTE, unitName: 'Mains water' },
];

/** Each material has a pump and line of its own, lettered as its coupling switch is, so acid never meets caustic in a
 * pump and no ingredient carries into another's tank. */
const LETTERS = 'ABCD';

const unloading = (item: Bulk, index: number): StationDef => ({
  id: `unload-${item.id}`, name: `U-101 unloading ${item.short}`, area: 'receiving', kind: 'tanker-unloading', cycleSeconds: 3600,
  does: `Couples a ${item.material} tanker to ${item.tag} and pumps its ${TANKER_KG.toLocaleString('en-US')} kg in, once the tank has room for the whole load.`,
  inputs: [{ buffer: `tanker-${item.id}`, take: TANKER_KG }],
  output: { buffer: tankOf[item.id], make: TANKER_KG, unitName: item.material, moves: true },
  roomFirst: true,
  power: drives(7.5, `the unloading pump P-101${LETTERS[index]}`),
  equipment: [
    part('p-101', `P-101${LETTERS[index]} unloading pump`, 'pump', `A rotary lobe pump for ${item.short} alone, which empties a tanker in about an hour.`, [['Rate', '30 m³/h'], ['Motor', '7.5 kW, variable speed']]),
    part('coupling', `Dry-break coupling for ${item.material}`, 'tool', 'A coupling keyed to this material, with a position switch, so no other hose fits its line.'),
  ],
});

const decanting = (item: Minor, index: number): StationDef => ({
  id: `decant-${item.id}`, name: `U-115 emptying ${item.material.toLowerCase()}`, area: 'receiving', kind: 'drum-station', cycleSeconds: 1200,
  does: `Pumps one ${item.container} kg ${item.in} of ${item.material.toLowerCase()} into ${item.tag}, once the day tank has room for it.`,
  inputs: [{ buffer: `drums-${item.id}`, take: item.container }],
  output: { buffer: tankOf[item.id], make: item.container, unitName: item.material, moves: true },
  roomFirst: true,
  equipment: [
    part('p-115', `P-115${LETTERS[index]} drum pump`, 'pump', `An air-operated double-diaphragm pump on compressed air, for ${item.material.toLowerCase()} alone.`, [['Diaphragms', 'PTFE']]),
    part('wt-115', 'WT-115 platform scale', 'sensor', 'Weighs the container as it empties.', [['Capacity', '1,500 kg']]),
  ],
});

export const stations: StationDef[] = [
  ...bulk.map(unloading),
  ...minors.map(decanting),
  {
    id: 'brine', name: 'TK-131 brine dissolver', area: 'receiving', kind: 'dissolver', cycleSeconds: 2700,
    does: 'Dissolves bagged salt in purified water to a 25% brine and filters it, a 4,000 kg batch whenever the tank has room for one.',
    inputs: [{ buffer: 'pw-loop', take: 3000 }, { buffer: 'salt', take: 1000 }],
    output: { buffer: 'tk-131', make: BRINE_BATCH_KG, unitName: 'Brine 25%' },
    roomFirst: true,
    phases: [
      {
        id: 'charge-water', name: 'Charge water', kind: 'charge', does: 'Meters 3,000 kg of purified water in from the loop.', seconds: 900, steps: 15,
        takes: [{ buffer: 'pw-loop', take: 3000 }], basis: brineBasis,
      },
      {
        id: 'tip-salt', name: 'Tip salt', kind: 'charge', does: 'An operator tips forty 25 kg bags through the hopper under the dust hood.', seconds: 600, steps: 10,
        takes: [{ buffer: 'salt', take: 1000 }], basis: brineBasis,
      },
      { id: 'dissolve', name: 'Dissolve', kind: 'mix', does: 'Agitates until the density meter AT-131 reads a steady 25%.', seconds: 900, basis: brineBasis },
      { id: 'filter', name: 'Filter and check', kind: 'transfer', does: 'P-131 circulates the brine through the 25 µm cartridge filter, and AT-131 confirms 24.5 to 25.5%.', seconds: 300, basis: brineBasis },
    ],
    power: drives(5.2, 'the 2.2 kW agitator and the 3 kW pump P-131'),
    equipment: [
      part('agitator', 'Brine agitator', 'machine', 'Keeps the salt moving until it has dissolved.', [['Motor', '2.2 kW']]),
      part('p-131', 'P-131 brine pump', 'pump', 'A centrifugal pump through the cartridge filter.', [['Rate', '10 m³/h'], ['Motor', '3 kW'], ['Filter', '25 µm cartridge']]),
      part('at-131', 'AT-131 density meter', 'sensor', 'Reads the brine strength: 25% is about 1.19 g/mL.'),
      part('tk-131', 'TK-131 brine dissolver vessel', 'vessel', 'The 5 m³ vessel in which bagged salt dissolves; the level transmitter LT-131 and an independent high-high switch watch its fill.', [['Volume', '5 m³']]),
      part('cf-131', 'Brine cartridge filter', 'vessel', 'A 25 µm cartridge on the outlet of P-131, with a differential pressure transmitter PDT-131.', [['Filter', '25 µm cartridge']]),
    ],
  },
  {
    id: 'water-treatment', name: 'Water treatment train', area: 'water', kind: 'water-treatment', cycleSeconds: 60,
    does: 'Filters, softens, desalts and disinfects mains water: of every 100 kg in, 75 kg reaches the purified water tank and 25 kg of reject goes to drain.',
    inputs: [{ buffer: 'mains', take: MAINS_KG_PER_MINUTE }],
    output: { buffer: 'tk-205', make: PERMEATE_KG_PER_MINUTE, unitName: 'Purified water' },
    also: [{ name: 'Reverse osmosis reject', buffer: 'sewer', quantity: MAINS_KG_PER_MINUTE - PERMEATE_KG_PER_MINUTE, unitName: 'Reverse osmosis reject' }],
    power: drives(7.7, 'the 7.5 kW high-pressure pump and the 0.2 kW UV lamp'),
    equipment: [
      part('f-201', 'F-201 multimedia filter', 'vessel', 'Sand, anthracite and garnet take the suspended solids out.', [['Rate', '6 m³/h']]),
      part('sf-202', 'SF-202 softener', 'vessel', 'Two resin columns take out calcium and magnesium; one regenerates while the other serves.', [['Rate', '6 m³/h']]),
      part('ro-203', 'RO-203 reverse osmosis unit', 'machine', 'Polyamide membranes take out dissolved salts and organics.', [['Permeate', '5 m³/h rated'], ['Recovery', '75%'], ['Pump', '7.5 kW']]),
      part('uv-204', 'UV-204 ultraviolet unit', 'machine', 'A 254 nm lamp kills microbes in the permeate before it is stored.', [['Rate', '6 m³/h'], ['Lamp', '0.2 kW']]),
    ],
  },
  {
    id: 'water-loop', name: 'P-206 purified water loop', area: 'water', kind: 'loop-pump', cycleSeconds: 60,
    does: 'Circulates purified water from TK-205 past every point of use and back; what the users draw in a minute is what the pump can pass.',
    inputs: [{ buffer: 'tk-205', take: LOOP_KG_PER_MINUTE }],
    output: { buffer: 'pw-loop', make: LOOP_KG_PER_MINUTE, unitName: 'Purified water', moves: true },
    power: drives(7.5, 'the loop pump P-206'),
    equipment: [part('p-206', 'P-206 loop pump', 'pump', 'A centrifugal pump that keeps the loop moving at 1 m/s or more.', [['Rate', '12 m³/h'], ['Motor', '7.5 kW']])],
  },
];
