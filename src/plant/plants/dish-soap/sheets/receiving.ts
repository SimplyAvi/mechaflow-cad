/* The data sheets of receiving and storage and of purified water, as docs/dish-soap-plant.md words them, each with
 * the rows of the document's failure mode and planned maintenance tables that apply to it. */
import type { SheetFailureMode, SheetTask } from '../../../sim';
import { cite, citeEstimate, estimate } from '../sources';
import type { SheetText } from './types';

const overfill = (): SheetFailureMode => ({
  name: 'Overfill',
  reading: {
    name: 'Level',
    unit: '% of span',
    trouble: 'rises',
    warning: { at: 90, says: 'High, 90%' },
    alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
    action: 'The safety controller closes the inlet and stops the pump.',
  },
  basis: cite(
    'api2350',
    'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, levels at least 75 mm apart, ' +
      'proof tested yearly.',
  ),
});

const levelDrift = (): SheetFailureMode => ({
  name: 'Level transmitter drift',
  code: 'AIR',
  severity: 'incipient',
  reading: {
    name: 'Radar level against the mass balance of what went in and out',
    unit: '% of span',
    trouble: 'rises',
    warning: { at: 2, says: '2% of span apart' },
    alarm: { at: 5, says: '5% apart' },
    action: 'Calibrate.',
  },
  basis: estimate(),
});

const sealLeak = (name: string): SheetFailureMode => ({
  name,
  code: 'ELP',
  severity: 'incipient',
  reading: {
    name: 'Seal pot level on double seals; leak detector or round on single seals',
    unit: '',
    trouble: 'rises',
    warning: { says: 'Pot level up 10% of span in 24 h' },
    alarm: { says: 'Pot high level, or a leak seen' },
    action: 'Renew the seal.',
  },
  basis: citeEstimate(
    'pump-mtbf',
    'Seals take part in 60.4% of pump failures (Reliamag); API 682 aims at three years of uninterrupted service, and the 25,000-hour figure is ' +
      'being dropped from it (TAMU tutorial, Reliamag). The warning level is an estimate.',
  ),
});

const motorOverload = (name: string): SheetFailureMode => ({
  name,
  code: 'OHE',
  severity: 'degraded',
  reading: {
    name: 'Motor current',
    unit: '% of full-load current',
    trouble: 'rises',
    warning: { at: 105, says: '105% for 60 s' },
    alarm: { at: 110, says: '110%' },
    trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
    action: 'The class 10 overload relay trips the motor.',
  },
  basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm levels are estimates.'),
});

const levelCheck = (): SheetTask => ({
  task: 'Check the level against the delivery\'s mass',
  every: { when: 'Each delivery' },
  by: ['automatic'],
  basis: estimate(),
});

const coilTest = (): SheetTask => ({ task: 'Pressure test the heating coil', every: { days: 365 }, by: ['maintenance'], basis: estimate() });

const vesselInspection = (): SheetTask => ({
  task: 'Internal inspection under a confined-space permit, with CIP-501\'s spray balls checked',
  every: { days: 730 },
  by: ['maintenance', 'supervisor'],
  basis: estimate(),
});

export const receivingSheets: SheetText[] = [
  {
    tag: 'U-101',
    name: 'Tanker unloading station',
    area: 'receiving',
    purpose: 'Couples a road tanker to the bulk tank of its own material and pumps the load in.',
    capacity: [
      { text: 'One 20 to 25 t tanker in about an hour.', basis: estimate() },
      { text: 'P-101A to D rotary lobe pumps, one for each material, 30 m³/h each.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel pipework.' },
      { text: 'Reinforced PTFE-lined hoses.' },
      { text: 'A dry-break coupling per material, each a different size or key, so a caustic hose cannot meet the acid line.' },
    ],
    drive: [{ text: 'P-101A to D: a 7.5 kW motor each on a variable speed drive; one runs at a time.', basis: estimate() }],
    instruments: [
      { text: 'Coupling position switches ZS-101A to D, which say which material is coupled.' },
      { text: 'Tanker earth monitor.' },
      { text: 'Flow meter and totaliser FT-101A to D on each material\'s line.' },
      { text: 'Discharge pressure PT-101A to D.' },
      { text: 'Pump motor current.' },
    ],
    interlocks: [
      {
        text:
          'The transfer starts only when the coupled material matches the selected tank, quality has released the delivery, the tank\'s free ' +
          'volume exceeds the delivery, and the earth monitor is healthy.',
      },
      { text: 'It stops at the tank\'s high level and is tripped at its high-high level by the safety controller.' },
    ],
    failureModes: [
      { name: 'Hose or coupling leak' },
      sealLeak('Pump mechanical seal leak'),
      {
        name: 'Pump bearing and timing gear wear',
        code: 'VIB',
        severity: 'degraded',
        reading: {
          name: 'Bearing housing vibration',
          unit: 'mm/s RMS',
          trouble: 'rises',
          warning: { at: 4.5, says: '4.5, the boundary of zones B and C' },
          alarm: { at: 5.6, says: '5.6, 1.25 times the B/C boundary' },
          trip: { at: 8.9, says: '8.9, 1.25 times the C/D boundary' },
          action: 'The pump trips at 8.9 mm/s; bearings and timing gears are renewed on condition.',
        },
        basis: citeEstimate(
          'vibromera',
          'ISO 20816-3 group 2 on a flexible mounting, with its alarm and trip practice; the pumps are below the group\'s 15 kW floor, so it is ' +
            'a yardstick.',
        ),
      },
    ],
    maintenance: [
      { task: 'Inspect the hoses', every: { when: 'Before each use' }, by: ['operator'], basis: estimate() },
      { task: 'Pressure test the hoses', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
      { task: 'Replace the hoses', every: { days: 730 }, by: ['maintenance'], basis: estimate() },
      { task: 'Coupling seals', every: { days: 182 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Corrosive splash from LABSA and caustic.' },
      { text: 'A moving tanker, a whipping hose, spills.' },
      {
        text: 'The bay is bunded with a closed drain valve, and a safety shower and eyewash stand within 10 seconds\' walk.',
        basis: cite('eyewash', 'Eyewash and safety showers within 10 seconds\' walk of every place caustic, LABSA or SLES is handled.'),
      },
    ],
  },
  {
    tag: 'TK-111',
    name: 'SLES bulk tank',
    area: 'receiving',
    purpose: 'Holds SLES 70% paste warm enough to pump.',
    capacity: [
      { text: '50 m³ (about 55 t, a week and a half at 30 batches a week).', basis: estimate() },
      { text: 'P-111 rotary lobe pump, 10 m³/h.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel, insulated.' },
      { text: 'Warm-water heating coil.' },
      { text: 'Stepan advises 316 stainless steel and rotary positive displacement pumps for this paste.', basis: cite('steol') },
    ],
    drive: [{ text: 'P-111: 5.5 kW on a variable speed drive.', basis: estimate() }],
    instruments: [
      { text: 'Radar level LT-111.' },
      { text: 'Independent high-high level switch LSHH-111.' },
      { text: 'Product temperature TT-111.' },
      { text: 'Heating water valve.' },
      { text: 'P-111 discharge pressure.' },
      { text: 'P-111 current.' },
    ],
    interlocks: [
      {
        text: 'P-111 runs only above low-low level and above 20 °C.',
        basis: cite('texapon-spec', 'Texapon N 70 specification: poor flow below 20 °C, none below 10 °C.'),
      },
      {
        text: 'The heating water closes at 45 °C product and is never above 60 °C.',
        basis: cite('texapon-spec', 'Texapon N 70 specification: the paste is warmed with water at most 60 °C.'),
      },
      { text: 'Unloading only from the SLES coupling.' },
    ],
    failureModes: [
      {
        name: 'Cold paste that will not pump',
        code: 'PDE',
        reading: {
          name: 'Product temperature',
          unit: '°C',
          trouble: 'falls',
          warning: { at: 25, says: 'Below 25 °C' },
          alarm: { at: 20, says: 'Below 20 °C' },
          trip: { at: 20, says: 'P-111 blocked below 20 °C' },
          action: 'P-111 is blocked below 20 °C.',
        },
        basis: cite('texapon-spec', 'Texapon N 70 specification: poor flow below 20 °C, none below 10 °C.'),
      },
      { name: 'Heating coil leak, where water dilutes the paste into its gel range' },
      levelDrift(),
      overfill(),
    ],
    maintenance: [levelCheck(), coilTest(), vesselInspection()],
    hazards: [{ text: 'The paste damages eyes.' }, { text: 'Spills are very slippery.' }, { text: 'The tank is a confined space.' }],
  },
  {
    tag: 'TK-112',
    name: 'LABSA bulk tank',
    area: 'receiving',
    purpose: 'Holds LABSA at 30 to 40 °C, where it pumps.',
    capacity: [
      { text: '50 m³.', basis: estimate() },
      { text: 'P-112 rotary lobe pump, 5 m³/h into the dosing skid.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel.', basis: cite('labsa') },
      { text: 'Insulated, with a warm-water coil.' },
      { text: 'A desiccant breather, since sulfur trioxide gathers in the headspace.' },
    ],
    drive: [{ text: 'P-112: 4 kW on a variable speed drive.', basis: estimate() }],
    instruments: [
      { text: 'Radar level LT-112.' },
      { text: 'High-high level switch LSHH-112.' },
      { text: 'Temperature TT-112.' },
      { text: 'P-112 discharge pressure.' },
      { text: 'P-112 current.' },
    ],
    interlocks: [
      { text: 'Unloading only from the LABSA coupling.' },
      { text: 'P-112 runs only when R-311 has asked for acid and both acid block valves are proven open.' },
      { text: 'High-high level trip.' },
    ],
    failureModes: [
      {
        name: 'Heating loss, where the acid thickens, or overheating',
        code: 'PDE',
        reading: {
          name: 'Product temperature',
          unit: '°C',
          trouble: 'band',
          warning: { at: { low: 30, high: 45 }, says: 'Below 30 or above 45 °C' },
          alarm: { at: { low: 25, high: 50 }, says: 'Below 25 or above 50 °C' },
          trip: { at: 50, says: 'Heating valve closes above 50 °C' },
          action: 'The heating valve closes above 50 °C.',
        },
        basis: citeEstimate('labsa', 'Storage at 30 to 40 °C, from the LABSA data sheet; the limits are estimates.'),
      },
      levelDrift(),
      sealLeak('Pump mechanical seal leak'),
      overfill(),
    ],
    maintenance: [
      levelCheck(),
      coilTest(),
      vesselInspection(),
      { task: 'Change the breather\'s desiccant', every: { days: 30 }, by: ['operator'], basis: estimate() },
    ],
    hazards: [
      { text: 'LABSA is corrosive and can permanently damage eyes and skin (UN2584, class 8).', basis: cite('cameo-labsa') },
      { text: 'It reacts violently with caustic, so the two never share a line, a bund drain or a hose.' },
    ],
  },
  {
    tag: 'TK-113',
    name: 'Caustic soda bulk tank',
    area: 'receiving',
    purpose: 'Holds 50% sodium hydroxide.',
    capacity: [
      { text: '30 m³ (about 45 t).', basis: estimate() },
      { text: 'P-113 centrifugal pump, 10 m³/h.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel, insulated and heat traced.' },
      {
        text: 'No aluminium, zinc or galvanised parts anywhere it reaches, since caustic attacks them and gives off hydrogen.',
        basis: cite('cameo-naoh'),
      },
    ],
    drive: [{ text: 'P-113: 5.5 kW.', basis: estimate() }],
    instruments: [
      { text: 'Level transmitter LT-113.' },
      { text: 'High-high level switch LSHH-113.' },
      { text: 'Product and line temperatures TT-113.' },
      { text: 'Heat tracing current.' },
      { text: 'P-113 pressure.' },
      { text: 'P-113 current.' },
    ],
    interlocks: [
      {
        text: 'P-113 runs only above low-low level and above 15 °C.',
        basis: citeEstimate(
          'naoh-wiki',
          'A 51% solution starts to crystallise at 12.3 °C and a 52.6% one at about 22 °C; the limit is an estimate.',
        ),
      },
      { text: 'Unloading only from the caustic coupling.' },
      { text: 'High-high level trip.' },
    ],
    failureModes: [
      {
        name: 'Heat tracing failure, where the caustic crystallises in lines and pumps',
        code: 'FTF',
        reading: {
          name: 'Product and line temperature, tracing current',
          unit: '°C',
          trouble: 'falls',
          warning: { at: 20, says: 'Below 20 °C' },
          alarm: { at: 15, says: 'Below 15 °C' },
          trip: { at: 15, says: 'P-113 blocked below 15 °C' },
          action: 'P-113 is blocked below 15 °C.',
        },
        basis: citeEstimate(
          'naoh-wiki',
          'A 51% solution starts to crystallise at 12.3 °C and a 52.6% one at about 22 °C; the limits are estimates.',
        ),
      },
      levelDrift(),
      sealLeak('Pump mechanical seal leak'),
      overfill(),
    ],
    maintenance: [
      { task: 'Check the heat tracing and its current', every: { days: 365, when: 'Each autumn' }, by: ['maintenance'], basis: estimate() },
      levelCheck(),
      vesselInspection(),
    ],
    hazards: [{ text: 'Severe burns to eyes and skin.' }, { text: 'Heat and spattering when diluted.' }],
  },
  {
    tag: 'TK-114',
    name: 'CAPB bulk tank',
    area: 'receiving',
    purpose: 'Holds the cocamidopropyl betaine 30% solution, the one bulk raw material that needs no heating.',
    capacity: [
      { text: '30 m³ (about 31 t at 1.04 kg/L, two weeks at 30 batches a week).', basis: estimate() },
      { text: 'P-114 centrifugal pump, 10 m³/h into the dosing skid.', basis: estimate() },
    ],
    materials: [
      {
        text: '316L stainless steel, since the solution carries about 5% salt.',
        basis: estimate('Estimate of the salt the solution carries.'),
      },
      { text: 'A filtered vent.' },
    ],
    drive: [{ text: 'P-114: 4 kW.', basis: estimate() }],
    instruments: [
      { text: 'Radar level LT-114.' },
      { text: 'Independent high-high level switch LSHH-114.' },
      { text: 'Product temperature TT-114.' },
      { text: 'P-114 discharge pressure.' },
      { text: 'P-114 current.' },
    ],
    interlocks: [
      { text: 'P-114 runs only above low-low level.' },
      { text: 'Unloading only from the CAPB coupling.' },
      { text: 'High-high level trip.' },
    ],
    failureModes: [
      levelDrift(),
      { name: 'Microbial growth in a tank left with a diluted heel' },
      sealLeak('Pump mechanical seal leak'),
      overfill(),
    ],
    maintenance: [
      levelCheck(),
      vesselInspection(),
      { task: 'Microbe count at the tank\'s sample point', every: { days: 30 }, by: ['quality'], basis: estimate() },
    ],
    hazards: [
      {
        text: 'The solution irritates eyes and skin.',
        basis: estimate('Estimate from the usual supplier classification; the delivered grade\'s safety data sheet decides.'),
      },
      { text: 'Spills are slippery.' },
      { text: 'The tank is a confined space.' },
    ],
  },
  {
    tag: 'U-115',
    name: 'Drum and IBC station',
    area: 'receiving',
    purpose: 'Empties drums and intermediate bulk containers of the minor ingredients into their day tanks.',
    capacity: [
      { text: 'One IBC (1 m³) in about 20 minutes.', basis: estimate() },
      { text: 'A 1,500 kg platform scale.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel lines.' },
      { text: 'Air-operated double-diaphragm pumps P-115A to D with PTFE diaphragms, one for each material.' },
    ],
    drive: [{ text: 'Compressed air from AC-701.', basis: estimate() }],
    instruments: [
      { text: 'Container barcode scanner.' },
      { text: 'Scale weight WT-115.' },
      { text: 'Earth monitor for the fragrance.' },
    ],
    interlocks: [
      { text: 'The transfer runs only when the scanned container\'s material matches the day tank and its lot is released.' },
      { text: 'The fragrance transfer runs only with the earth clamp proven.' },
    ],
    failureModes: [{ name: 'Diaphragm rupture', on: ['p-115'] }, { name: 'Scale drift' }],
    maintenance: [
      { task: 'Diaphragm pump diaphragms', every: { hours: 2000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Check the scale with a test weight', every: { days: 7 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Manual handling.' },
      { text: 'Flammable fragrance, bonded and grounded and kept in a small bund.' },
      { text: 'The preservative sensitises skin.' },
    ],
  },
  {
    tag: 'TK-121 to TK-124',
    name: 'Day tanks',
    area: 'receiving',
    purpose:
      'Hold the minor ingredients next to the mixer: TK-121 fragrance (1 m³), TK-122 dye solution (0.5 m³), TK-123 preservative (0.5 m³), ' +
      'TK-124 citric acid 50% (1 m³).',
    capacity: [{ text: 'Dosing by loss in weight at up to 5 kg/min each.', basis: estimate() }],
    materials: [{ text: '316L stainless steel.' }, { text: 'Each on three load cells.' }],
    drive: [{ text: 'A small gear or diaphragm dosing pump each, 0.37 kW.', basis: estimate() }],
    instruments: [{ text: 'Load cells WT-121 to 124.' }, { text: 'Low level.' }, { text: 'Dosing valve positions.' }],
    interlocks: [
      { text: 'A dose runs only when the batch phase asks for that material.' },
      { text: 'The fragrance tank is bonded and grounded.' },
    ],
    failureModes: [
      {
        name: 'Load cell drift',
        code: 'AIR',
        severity: 'incipient',
        reading: {
          name: 'Check against a test weight or a metered water charge',
          unit: '',
          trouble: 'rises',
          warning: { says: 'Half the allowed error' },
          alarm: { says: 'The allowed error' },
          action: 'Recalibrate.',
        },
        basis: cite('oiml-r76', 'OIML R76 class III allowed errors of ±0.5e to ±1.5e at verification, twice that in service.'),
      },
      { name: 'Dosing pump wear, shown by a slow dose' },
      overfill(),
    ],
    maintenance: [
      { task: 'Check the load cells with a test weight', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      { task: 'Service the dosing pumps', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Manual handling.' },
      { text: 'Flammable fragrance, bonded and grounded and kept in a small bund.' },
      { text: 'The preservative sensitises skin.' },
    ],
  },
  {
    tag: 'TK-131',
    name: 'Brine dissolver',
    area: 'receiving',
    purpose: 'Dissolves bagged salt in purified water to a 25% brine.',
    capacity: [
      { text: '5 m³.', basis: estimate() },
      { text: 'A batch of brine in 45 minutes.', basis: estimate() },
      { text: 'P-131 centrifugal pump, 10 m³/h through a 25 µm cartridge filter.', basis: estimate() },
    ],
    materials: [{ text: '316L stainless steel.' }, { text: 'A bag-tip hopper with a dust extraction hood.' }],
    drive: [
      { text: 'Agitator: 2.2 kW.', basis: estimate() },
      { text: 'P-131: 3 kW.', basis: estimate() },
    ],
    instruments: [
      { text: 'Level transmitter LT-131.' },
      { text: 'Density AT-131; 25% brine reads about 1.19 g/mL.', basis: estimate() },
      { text: 'Filter differential pressure PDT-131.' },
    ],
    interlocks: [{ text: 'Brine is released to the skid only when AT-131 reads 24.5 to 25.5%.', basis: estimate() }],
    failureModes: [
      { name: 'Undissolved salt', on: ['agitator'] },
      { name: 'Cartridge filter plugging', on: ['cf-131'] },
      motorOverload('Agitator motor overload'),
      { ...overfill(), on: ['tk-131'] },
    ],
    maintenance: [
      {
        task: 'Change the cartridge when its differential pressure crosses its warning limit',
        on: ['cf-131'],
        every: { when: 'On condition' },
        by: ['maintenance'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'Manual handling of 25 kg bags.', basis: estimate() }, { text: 'Slippery floors.' }],
  },
];

export const waterSheets: SheetText[] = [
  {
    tag: 'F-201',
    name: 'Multimedia filter',
    area: 'water',
    purpose: 'Takes suspended solids out of the mains water.',
    capacity: [{ text: '6 m³/h.', basis: estimate() }],
    materials: [{ text: 'Lined steel vessel.' }, { text: 'Sand, anthracite and garnet.' }, { text: 'Automatic backwash valves.' }],
    drive: [
      { text: 'None of its own; it runs on mains pressure.', basis: estimate() },
      { text: 'The backwash uses the mains.', basis: estimate() },
    ],
    instruments: [{ text: 'Differential pressure PDT-201.' }, { text: 'Inlet turbidity.' }],
    interlocks: [{ text: 'One backwash at a time across the water train, so the purified water tank is never starved by two.' }],
    failureModes: [
      {
        name: 'Bed plugging, shown by high differential pressure',
        code: 'PLU',
        reading: {
          name: 'Differential pressure',
          unit: 'bar',
          trouble: 'rises',
          warning: { at: 1, says: '1.0, backwash due' },
          alarm: { at: 1.2, says: '1.2 after a backwash' },
          action: 'Inspect the media.',
        },
        basis: cite('mmf-backwash', 'Backwash at 1.0 to 1.2 bar or every 24 h.'),
      },
      { name: 'Breakthrough, shown by turbidity' },
    ],
    maintenance: [
      {
        task: 'Backwash',
        every: { days: 1, when: 'Every 24 h or at 1.0 to 1.2 bar' },
        by: ['automatic'],
        basis: cite('mmf-backwash', 'Backwash at 1.0 to 1.2 bar differential pressure or every 24 hours.'),
      },
      { task: 'Top up the media', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'Pressure vessel.' }],
  },
  {
    tag: 'SF-202',
    name: 'Softener',
    area: 'water',
    purpose: 'Takes calcium and magnesium out so they do not scale the reverse osmosis membranes.',
    capacity: [
      { text: 'Duplex, one column in service while the other regenerates.', basis: estimate() },
      { text: '6 m³/h.', basis: estimate() },
    ],
    materials: [{ text: 'Fibreglass vessels.' }, { text: 'Cation resin.' }, { text: 'A salt brine tank.' }],
    drive: [{ text: 'None; it runs on mains pressure.', basis: estimate() }],
    instruments: [
      { text: 'Treated volume per column.' },
      { text: 'Outlet hardness AT-202, an online calcium monitor.', basis: cite('softening') },
    ],
    interlocks: [{ text: 'A column regenerates at about 90% of its rated capacity.', basis: cite('softener') }],
    failureModes: [
      {
        name: 'Hardness breakthrough',
        code: 'PDE',
        reading: {
          name: 'Outlet hardness',
          unit: 'mg/L as CaCO3',
          trouble: 'rises',
          warning: { at: 1, says: '1' },
          alarm: { at: 2, says: '2' },
          action: 'Regenerate early; check the brine.',
        },
        basis: citeEstimate('softener', 'Regenerate at about 90% of rated capacity; the limits are estimates.'),
      },
      { name: 'Resin fouling' },
      { name: 'Empty brine tank' },
    ],
    maintenance: [
      { task: 'Top up the salt', every: { days: 7 }, by: ['operator'], basis: estimate() },
      { task: 'Replace the resin', every: { days: 1825, when: 'Every five to seven years' }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'Salt handling.' }],
  },
  {
    tag: 'RO-203',
    name: 'Reverse osmosis unit',
    area: 'water',
    purpose: 'Takes out dissolved salts and organics; the heart of the purified water.',
    capacity: [
      { text: '5 m³/h permeate at 75% recovery.', basis: estimate() },
      { text: 'The reject goes to drain.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel high-pressure side.' },
      { text: 'Fibreglass pressure vessels.' },
      { text: 'Polyamide membranes.' },
      { text: 'Sodium metabisulfite dosing to remove chlorine before the membranes, with an ORP probe.', basis: cite('usp-water') },
      { text: 'A 5 µm cartridge pre-filter.', basis: estimate() },
    ],
    drive: [{ text: 'High-pressure pump: 7.5 kW.', basis: estimate() }],
    instruments: [
      { text: 'Feed and permeate conductivity.' },
      { text: 'Permeate and reject flow.' },
      { text: 'Feed, concentrate and permeate pressures, so flow, salt passage and pressure drop can be normalised.' },
      { text: 'ORP.' },
      { text: 'Pre-filter differential pressure.' },
    ],
    interlocks: [
      { text: 'The high-pressure pump stops on low feed pressure and on high ORP (chlorine reaching the membranes).' },
      { text: 'Permeate is sent to drain while its conductivity is above the limit.' },
    ],
    failureModes: [
      {
        name: 'Membrane fouling and scaling',
        code: 'LOO',
        severity: 'degraded',
        reading: {
          name: 'Normalised permeate flow, against the start-up value',
          unit: '% of the start-up value',
          trouble: 'falls',
          warning: { at: 90, says: 'Down 10%' },
          alarm: { at: 80, says: 'Down 20%' },
          action: 'Clean in place.',
        },
        basis: cite('ro-cleaning', 'Clean at a 10% fall; waiting for 30% makes cleaning very difficult.'),
      },
      {
        name: 'Membrane damage, shown by rising salt passage',
        code: 'PDE',
        reading: {
          name: 'Permeate conductivity, against the start-up value',
          unit: 'times the start-up value',
          trouble: 'rises',
          warning: { at: 1.5, says: '1.5 times' },
          alarm: { at: 2, says: '2 times, or above 20 µS/cm' },
          action: 'Permeate goes to drain; clean or replace the membranes.',
        },
        basis: citeEstimate('ro-cleaning', 'Salt passage up 5 to 10% is a cleaning trigger; the limits are estimates.'),
      },
      sealLeak('High-pressure pump mechanical seal leak'),
      {
        name: 'High-pressure pump bearing overheating',
        code: 'OHE',
        severity: 'degraded',
        reading: {
          name: 'Bearing temperature',
          unit: '°C',
          trouble: 'rises',
          warning: { at: 90, says: '90' },
          alarm: { at: 100, says: '100' },
          trip: { at: 110, says: '110' },
          action: 'The pump trips at 110 °C.',
        },
        basis: cite('teco', 'Inside TECO\'s alarm band of 90 to 110 °C and trip band of 95 to 120 °C for grease-lubricated bearings.'),
      },
      motorOverload('High-pressure pump motor overload'),
    ],
    maintenance: [
      {
        task: 'Clean the membranes in place',
        every: { when: 'When normalised permeate flow falls 10%, salt passage rises 5 to 10% or pressure drop rises 10 to 15%' },
        by: ['maintenance'],
        basis: cite('ro-cleaning'),
      },
      { task: 'Replace the membranes', every: { days: 1095, when: 'Every three to five years' }, by: ['maintenance'], basis: estimate() },
      { task: 'Seal and leak round on the high-pressure pump', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      { task: 'Vibration route on the high-pressure pump', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Renew the high-pressure pump\'s seal and bearings when their readings cross their warning limits',
        every: { when: 'On condition' },
        by: ['maintenance'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'High pressure.' }, { text: 'Cleaning chemicals.' }],
  },
  {
    tag: 'UV-204',
    name: 'Ultraviolet unit',
    area: 'water',
    purpose: 'Kills microbes in the permeate before it is stored.',
    capacity: [{ text: '6 m³/h.', basis: estimate() }],
    materials: [
      { text: '316L stainless steel chamber.' },
      { text: 'Quartz sleeve.' },
      { text: 'Low-pressure 254 nm lamp.', basis: estimate() },
    ],
    drive: [{ text: '0.2 kW.', basis: estimate() }],
    instruments: [{ text: 'UV intensity sensor.' }, { text: 'Lamp hours.' }, { text: 'Lamp status.' }],
    interlocks: [{ text: 'Water bypasses to drain, never to the tank, when intensity is below its alarm limit.' }],
    failureModes: [
      {
        name: 'Lamp ageing or sleeve fouling',
        code: 'LOO',
        reading: {
          name: 'UV intensity',
          unit: '% of a new lamp',
          trouble: 'falls',
          warning: { at: 80, says: '80%' },
          alarm: { at: 70, says: '70%' },
          action: 'Water goes to drain; clean the sleeve or change the lamp.',
        },
        basis: cite('uv-wyckomar', 'Alarm below 70% of a new lamp\'s output.'),
      },
      { name: 'Lamp failure' },
    ],
    maintenance: [
      {
        task: 'Change the lamp',
        every: { hours: 8000, days: 365, when: 'Every 8,000 to 10,000 h or yearly' },
        by: ['maintenance'],
        basis: cite('uv-guide', 'Lamp every 8,000 to 10,000 hours or yearly, from the University of New Hampshire and the Sanitron manual.'),
      },
      { task: 'Clean the quartz sleeve', every: { days: 30 }, by: ['maintenance'], basis: cite('uv-guide') },
    ],
    hazards: [{ text: 'UV light on the eyes during maintenance.' }],
  },
  {
    tag: 'TK-205 and P-206',
    name: 'Purified water tank and loop',
    area: 'water',
    purpose: 'Stores purified water and keeps it moving round a loop to the points of use.',
    capacity: [
      { text: '20 m³ tank.', basis: estimate() },
      { text: 'P-206 centrifugal pump, 12 m³/h round the loop at at least 1 m/s.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel.' },
      { text: 'Orbital-welded loop.' },
      { text: 'A 0.2 µm vent filter.', basis: estimate() },
    ],
    drive: [{ text: 'P-206: 7.5 kW.', basis: estimate() }],
    instruments: [
      { text: 'Level transmitter LT-205.' },
      { text: 'Loop return conductivity AT-205.' },
      { text: 'Loop return temperature.' },
      { text: 'Sample valves for the weekly microbe test.' },
    ],
    interlocks: [
      { text: 'P-206 stops on low-low level.' },
      {
        text: 'The loop is sanitised with 80 °C water on a schedule, with points of use locked out while it is hot.',
        basis: estimate(),
      },
    ],
    failureModes: [
      {
        name: 'Biofilm, shown by a rising microbe count',
        code: 'PDE',
        reading: {
          name: 'Weekly microbe count',
          unit: 'CFU/mL',
          trouble: 'rises',
          warning: { at: 50, says: '50' },
          alarm: { at: 100, says: '100' },
          action: 'Sanitise the loop; quality reviews batches made since the last good count.',
        },
        basis: cite('usp-water', 'Action level 100 CFU/mL.'),
      },
      { name: 'Vent filter blocked' },
      overfill(),
    ],
    maintenance: [
      { task: 'Hot-water sanitisation at 80 °C', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      { task: 'Change the vent filter', every: { days: 182 }, by: ['maintenance'], basis: estimate() },
      { task: 'Microbe samples at each point of use', every: { days: 7 }, by: ['quality'], basis: cite('usp-water') },
    ],
    hazards: [{ text: 'Hot water during sanitisation.' }, { text: 'Confined space.' }],
  },
];
