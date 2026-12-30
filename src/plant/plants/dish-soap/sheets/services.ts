/* The data sheets of the plant's services as docs/dish-soap-plant.md gives them: cleaning, wastewater, the utilities
 * and the control system. */
import { cite, citeEstimate, estimate } from '../sources';
import type { SheetText } from './types';

export const servicesSheets: SheetText[] = [
  {
    tag: 'CIP-501',
    name: 'Clean-in-place skid',
    area: 'cleaning',
    purpose: 'Cleans the vessels and lines between products and on a schedule, without taking them apart.',
    capacity: [
      { text: 'Three tanks (recovered water, 1.5% caustic, 1% acid), each 3 m³.', basis: estimate() },
      { text: 'Supply pump P-501, 20 m³/h, so the lines see at least 1.5 m/s.', basis: estimate() },
      { text: 'Return pump P-502.', basis: estimate() },
      { text: 'Pre-rinse: water at up to 40 °C for 3 to 5 minutes.', basis: cite('tractian-cip') },
      { text: 'Caustic step: 1 to 2% at 70 to 85 °C for 15 to 30 minutes at at least 1.5 m/s.', basis: cite('tractian-cip') },
      { text: 'Intermediate rinse: 3 to 5 minutes.', basis: cite('tractian-cip') },
      { text: 'Acid step: 0.5 to 1.5% at 65 to 75 °C for 10 to 20 minutes, where scale is expected.', basis: cite('tractian-cip') },
      { text: 'Final rinse: until the return conductivity matches the incoming water.', basis: cite('tractian-cip') },
    ],
    materials: [
      { text: '316L stainless steel.' },
      { text: 'Plate heat exchanger heated from HW-721.' },
      { text: 'Spray balls in each vessel.' },
    ],
    drive: [
      { text: 'P-501: 7.5 kW.', basis: estimate() },
      { text: 'P-502: 4 kW.', basis: estimate() },
    ],
    instruments: [
      {
        text: 'Supply and return conductivity AT-501 and AT-502 (1% caustic reads about 40 mS/cm at 25 °C).',
        basis: cite('abb-cip', '1% caustic reads about 40 mS/cm at 25 °C.'),
      },
      { text: 'Supply and return temperature.' },
      { text: 'Supply flow.' },
      { text: 'Tank levels.' },
      { text: 'Route valve positions.' },
    ],
    interlocks: [
      { text: 'A route is cleaned only when it is proven isolated from product by double-seat valves.' },
      { text: 'A vessel cannot be in production and in cleaning at once.' },
      { text: 'The vessel\'s manway must be closed.' },
      { text: 'Each step completes only when its temperature, flow, concentration and time were all held.' },
    ],
    failureModes: [
      {
        name: 'Weak caustic', code: 'PDE',
        reading: {
          name: 'Supply conductivity converted to concentration', unit: '%', trouble: 'falls',
          warning: { says: '0.1% below setpoint' },
          alarm: { says: '0.2% below setpoint' },
          action: 'The step fails and repeats.',
        },
        basis: citeEstimate('abb-cip', 'About 40 mS/cm for 1% caustic at 25 °C; the limits are estimates.'),
      },
      {
        name: 'Return too cold', code: 'PDE',
        reading: {
          name: 'Return temperature', unit: '°C', trouble: 'falls',
          warning: { at: 70, says: 'Below 70' },
          alarm: { at: 65, says: 'Below 65' },
          action: 'The step time restarts.',
        },
        basis: citeEstimate('tractian-cip', 'Estimate, from the 70 to 85 °C caustic step.'),
      },
      { name: 'Supply pump modes, as listed for the transfer pumps' },
      { name: 'Route valve leaking', on: ['tanks'] },
      {
        name: 'Tank overfill',
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, levels at least 75 mm apart, ' +
            'proof tested yearly.',
        ),
      },
    ],
    maintenance: [
      { task: 'Calibrate the conductivity probes', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Check the spray balls at each vessel\'s internal inspection',
        every: { days: 730, when: 'At each vessel inspection' },
        by: ['maintenance', 'supervisor'],
        basis: estimate(),
      },
    ],
    hazards: [
      { text: 'Hot caustic and acid.' },
      { text: 'The skid has its own bund.' },
    ],
  },
  {
    tag: 'WW-601',
    name: 'Wastewater pretreatment',
    area: 'wastewater',
    purpose: 'Collects rinse and cleaning water, evens out its flow and strength, corrects its pH and takes out solids before it goes to the sewer.',
    capacity: [
      { text: '50 m³ equalisation tank (more than a day\'s flow).', basis: estimate() },
      { text: '5 m³/h through pH correction and a dissolved air flotation unit.', basis: estimate() },
      {
        text: 'For a liquid detergent plant that discharges directly to a river, US rules allow per 1,000 kg of product at most 1.80 kg of COD on any ' +
          'day and 0.60 kg as a 30-day average, 0.60 and 0.20 kg of BOD5, 0.39 and 0.13 kg of surfactants, and a pH of 6 to 9.',
        basis: cite('cfr417', '40 CFR 417.162: the effluent limits for a liquid detergent plant, per 1,000 kg of product.'),
      },
      {
        text: 'The plant discharges to a sewer, where the local sewer authority sets the limits; these figures are its yardstick.',
        basis: cite('cfr417', '40 CFR 417.162: the effluent limits for a liquid detergent plant, per 1,000 kg of product.'),
      },
    ],
    materials: [
      { text: 'Coated concrete or fibreglass tank.' },
      { text: '316L stainless steel dosing.' },
      { text: 'Flotation unit in steel.' },
    ],
    drive: [{ text: 'Mixers, dosing pumps and a recycle pump, about 10 kW in all.', basis: estimate() }],
    instruments: [
      { text: 'Level.' },
      { text: 'pH in and out.' },
      { text: 'Temperature.' },
      { text: 'Discharge flow.' },
      { text: 'Composite sampler for chemical oxygen demand (COD) and surfactants.' },
    ],
    interlocks: [
      { text: 'Discharge stops when the outlet pH is outside 6 to 9.', basis: cite('cfr417', 'A pH of 6 to 9.') },
      { text: 'High level in the equalisation tank warns the cleaning programme to wait.' },
    ],
    failureModes: [
      { name: 'pH probe drift', on: ['ph'] },
      { name: 'Foaming', on: ['daf'] },
      { name: 'Dosing pump failure', on: ['ph'] },
      {
        name: 'Tank full (overfill)', on: ['ww-eq'],
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, levels at least 75 mm apart, ' +
            'proof tested yearly.',
        ),
      },
      {
        name: 'pH out of range', on: ['ph'], code: 'PDE',
        reading: {
          name: 'Outlet pH', unit: 'pH', trouble: 'band',
          warning: { at: { low: 6.5, high: 8.5 }, says: 'Below 6.5 or above 8.5' },
          alarm: { at: { low: 6, high: 9 }, says: 'Below 6 or above 9' },
          action: 'Discharge stops.',
        },
        basis: cite('cfr417', 'A pH of 6 to 9.'),
      },
    ],
    maintenance: [
      { task: 'Two-point pH calibration of the pH probes', every: { days: 7 }, by: ['maintenance'], basis: estimate() },
      { task: 'Service the flotation skimmer', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Acid and caustic dosing chemicals.' },
      { text: 'Confined space.' },
    ],
  },
  {
    tag: 'AC-701 and AD-702',
    name: 'Air compressor and dryer',
    area: 'utilities',
    purpose: 'Supply dry, clean compressed air to valves, cylinders, the air rinser and the packaging line.',
    capacity: [
      { text: 'Oil-injected rotary screw compressor, 5 m³/min at 7.5 bar.', basis: estimate() },
      {
        text: 'Refrigerated dryer to a pressure dew point of +3 °C (ISO 8573-1 class 4) with coalescing filters, and activated carbon at the air rinser ' +
          'for oil class 1.',
        basis: cite('iso8573', 'The ISO 8573-1 classes of compressed air; class 4 is a pressure dew point of +3 °C.'),
      },
    ],
    materials: [
      { text: 'Packaged units.' },
      { text: 'A 3 m³ air receiver.', basis: estimate() },
    ],
    drive: [
      { text: 'Compressor: 30 kW.', basis: estimate() },
      { text: 'Dryer: 1.5 kW.', basis: estimate() },
    ],
    instruments: [
      { text: 'Discharge pressure and temperature.' },
      { text: 'Run and load hours.' },
      { text: 'Dew point.' },
      { text: 'Filter differential pressures.' },
      { text: 'Compressor power.' },
    ],
    interlocks: [
      {
        text: 'The compressor shuts down on high discharge temperature (109 °C on Ingersoll Rand\'s oil-flooded screw).',
        basis: cite('ir-manual', 'High-temperature switch at 109 °C.'),
      },
      { text: 'The air rinser stops the line on low pressure.' },
    ],
    failureModes: [
      {
        name: 'Overheating (dirty cooler, low oil)', on: ['ac-701'], code: 'OHE',
        reading: {
          name: 'Discharge temperature', unit: '°C', trouble: 'rises',
          warning: { at: 100, says: '100' },
          alarm: { at: 105, says: '105' },
          trip: { at: 109, says: '109, compressor shuts down' },
          action: 'The compressor shuts down at 109 °C.',
        },
        basis: citeEstimate(
          'ir-manual',
          'High-temperature switch at 109 °C (Ingersoll Rand manual); causes are ambient, ventilation, oil level, dirty coolers and overdue filters ' +
            '(Atlas Copco); the warning and alarm are estimates.',
        ),
      },
      { name: 'Separator blocked', on: ['ac-701'] },
      {
        name: 'Dryer failure (wet air)', code: 'PDE',
        reading: {
          name: 'Pressure dew point', unit: '°C', trouble: 'rises',
          warning: { at: 5, says: 'Above +5' },
          alarm: { at: 7, says: 'Above +7' },
          action: 'Change to the standby dryer.',
        },
        basis: citeEstimate('iso8573', 'ISO 8573-1 class 4 is +3 °C; the limits are estimates.'),
      },
      { name: 'Air leaks', on: ['ac-701'] },
      {
        name: 'Motor overload', on: ['ac-701'], code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay (trips in 4 to 10 s at 7.2 times its setting)' },
          action: 'A class 10 overload relay trips the motor in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
    ],
    maintenance: [
      {
        task: 'Coolant filter, separator and air filter; check the 109 °C switch', on: ['ac-701'],
        every: { hours: 2000, days: 365 },
        by: ['maintenance'],
        basis: cite('ir-manual', 'Coolant filter, separator and air filter yearly or at 2,000 hours.'),
      },
      {
        task: 'Change the coolant', on: ['ac-701'],
        every: { hours: 8000, days: 730 },
        by: ['maintenance'],
        basis: cite('ir-manual', 'Coolant every two years or 8,000 hours.'),
      },
      {
        task: 'Motor bearings', on: ['ac-701'],
        every: { hours: 16000, days: 1460 },
        by: ['maintenance'],
        basis: cite('ir-manual', 'Motor bearings at four years or 16,000 hours.'),
      },
    ],
    hazards: [
      { text: 'Stored pressure.' },
      { text: 'Noise.' },
      { text: 'Hot surfaces.' },
    ],
  },
  {
    tag: 'CH-711',
    name: 'Glycol chiller',
    area: 'utilities',
    purpose: 'Cools R-311 during neutralisation and M-321 before the minors go in.',
    capacity: [
      { text: 'Air-cooled chiller, 150 kW at 5 °C glycol supply, 30% propylene glycol.', basis: estimate() },
      {
        text: 'The reactor asks about 100 kW while acid is dosed.',
        basis: estimate('Estimate, from 224 MJ of neutralisation heat with the acid dosed over 38 minutes.'),
      },
    ],
    materials: [
      { text: 'Packaged unit.' },
      { text: 'Buffer tank.' },
      { text: 'Glycol pumps.' },
    ],
    drive: [{ text: 'About 55 kW electrical.', basis: estimate() }],
    instruments: [
      { text: 'Supply and return temperature.' },
      { text: 'Flow.' },
      { text: 'Condenser pressure.' },
      { text: 'Compressor oil pressure.' },
      { text: 'Phase balance.' },
    ],
    interlocks: [
      { text: 'The chiller\'s own freeze thermostat stops it and keeps the pump running.', basis: cite('trane') },
      { text: 'The chiller\'s own low-flow inhibit.', basis: cite('trane') },
      { text: 'The chiller\'s own condenser limit unloads it at high head pressure.', basis: cite('trane') },
      { text: 'The chiller\'s own minimum oil pressure of 12 psid.', basis: cite('trane') },
      { text: 'The chiller\'s own phase unbalance trip at 30%.', basis: cite('trane') },
      { text: 'The reactor\'s acid dosing needs glycol flow.' },
    ],
    failureModes: [
      {
        name: 'Low glycol flow', code: 'LOO',
        reading: {
          name: 'Glycol flow', unit: '% of design', trouble: 'falls',
          warning: { at: 70, says: 'Below 70%' },
          alarm: { at: 50, says: 'Below 50%' },
          action: 'The chiller is inhibited (non-latching).',
        },
        basis: citeEstimate('trane', 'Loss of flow is a non-latching inhibit on the reference chiller; the limits are estimates.'),
      },
      { name: 'Dirty condenser (high head pressure)', on: ['ch-711'] },
      { name: 'Refrigerant loss', on: ['ch-711'] },
      { name: 'Compressor failure', on: ['ch-711'] },
      {
        name: 'Freezing glycol',
        reading: {
          name: 'Leaving glycol temperature', unit: '°C', trouble: 'falls',
          warning: { at: 3, says: '3' },
          alarm: { at: 2, says: '2' },
          action: 'The freeze thermostat stops the chiller and the pump keeps running.',
        },
        basis: citeEstimate('trane', 'The freeze thermostat of the Trane CVGF chiller; the temperatures are estimates.'),
      },
    ],
    maintenance: [
      { task: 'Clean the condenser coils', every: { days: 91 }, by: ['maintenance'], basis: estimate() },
      { task: 'Check the glycol strength', every: { days: 182 }, by: ['maintenance'], basis: estimate() },
      { task: 'Refrigerant leak check', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Refrigerant.' },
      { text: 'Rotating fans.' },
      {
        text: 'An air-cooled chiller is chosen over a cooling tower so the plant has no open warm water in which Legionella grows.',
        basis: cite('cdc-legionella'),
      },
    ],
  },
  {
    tag: 'HW-721 and E-722',
    name: 'Hot water generator and heat exchanger',
    area: 'utilities',
    purpose:
      'HW-721 supplies 85 °C water to E-722, which heats the CIP solutions and the purified water loop\'s sanitisation water, and, through the tempering ' +
      'valve TV-723, a tempered circuit at 55 °C to the SLES and LABSA tank coils and the mixer\'s jacket. SLES paste is warmed with water at most 60 °C, ' +
      'never steam, so no coil or jacket sees the 85 °C water.',
    capacity: [
      { text: '300 kW.', basis: estimate() },
      {
        text: 'E-722 is a gasketed plate heat exchanger that separates the hot water circuit from the CIP and sanitisation circuits.',
        basis: estimate(),
      },
    ],
    materials: [
      { text: 'Packaged hot water boiler.' },
      { text: 'Stainless steel plates with EPDM gaskets.' },
    ],
    drive: [
      { text: 'Gas fired, or electric where the site prefers.', basis: estimate() },
      { text: 'Circulating pumps: 3 kW.', basis: estimate() },
    ],
    instruments: [
      { text: 'Supply and return temperatures.' },
      { text: 'Flow.' },
      { text: 'Burner status.' },
      { text: 'E-722 pressure drop and approach temperature.' },
      { text: 'The tempered circuit\'s supply temperature TT-723.' },
      { text: 'The tempered circuit\'s independent high temperature switch TSH-723.' },
    ],
    interlocks: [
      { text: 'The boiler\'s own flame and over-temperature protection.' },
      {
        text: 'TSH-723 closes the tempered circuit\'s supply at 60 °C, independently of TV-723\'s control.',
        basis: citeEstimate('texapon-spec', 'SLES paste is warmed with water at most 60 °C; the limit is an estimate from it.'),
      },
      { text: 'A high temperature trip on each heated tank.' },
    ],
    failureModes: [
      { name: 'Burner failure', on: ['hw-721'] },
      {
        name: 'E-722 fouling', on: ['e-722'], code: 'IHT', severity: 'degraded',
        reading: {
          name: 'Pressure drop against clean; approach temperature against clean', unit: 'times clean; °C against clean', trouble: 'rises',
          warning: { says: '1.3 times, or 2 °C' },
          alarm: { says: '1.5 times, or 4 °C' },
          action: 'Clean.',
        },
        basis: citeEstimate('phe-mueller', 'Watch pressure drop, service at least every six months; the limits are estimates.'),
      },
      { name: 'Gasket leaks', on: ['e-722'] },
      {
        name: 'TV-723 sticking, so the tempered water runs too hot or too cold',
        reading: {
          name: 'TT-723 tempered circuit supply temperature', unit: '°C', trouble: 'rises',
          warning: { at: 57, says: 'Above 57' },
          alarm: { at: 58, says: 'Above 58' },
          trip: { at: 60, says: '60, TSH-723 closes the tempered supply' },
          action: 'TSH-723 closes the tempered supply at 60 °C.',
        },
        basis: citeEstimate('texapon-spec', 'SLES paste is warmed with water at most 60 °C; the 55 °C setpoint and the limits are estimates.'),
      },
    ],
    maintenance: [
      { task: 'Burner service', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Inspect E-722, and clean it on condition',
        every: { days: 182 },
        by: ['maintenance'],
        basis: cite('phe-mueller', 'Inspect at least every six months.'),
      },
      {
        task: 'Clean E-722 when its pressure drop or approach temperature crosses its warning limit',
        every: { when: 'On condition' },
        by: ['maintenance'],
        basis: cite('phe-alfa', 'Alfa Laval cleans exchangers on monitored condition, not a fixed interval.'),
      },
      {
        task: 'Proof test TSH-723 with the other safety functions',
        every: { days: 365 },
        by: ['maintenance', 'supervisor'],
        basis: cite('api2350', 'Proof tested yearly (API 2350); lockout procedures inspected under OSHA 1910.147(c)(6).'),
      },
    ],
    hazards: [{ text: 'Hot water burns.' }],
  },
  {
    tag: 'EL-731',
    name: 'Electrical supply',
    area: 'utilities',
    purpose: 'Distributes power to every machine and keeps the controls alive through dips.',
    capacity: [
      { text: '1,000 kVA transformer to 400 V.', basis: estimate() },
      { text: 'Motor control centres MCC-1 (processing and utilities) and MCC-2 (packaging).', basis: estimate() },
      { text: 'A 10 kVA uninterruptible supply for the controllers and screens for 30 minutes.', basis: estimate() },
    ],
    materials: [{ text: 'Switchgear in steel enclosures.' }],
    drive: [{ text: 'A connected load of about 600 kW, about 400 kW running.', basis: estimate() }],
    instruments: [
      { text: 'Voltage, current and energy per MCC.' },
      { text: 'Earth fault.' },
      { text: 'UPS state.' },
    ],
    interlocks: [{ text: 'After a dip or an outage every machine stays stopped until a person restarts it.' }],
    failureModes: [
      {
        name: 'Voltage dips that trip drives',
        reading: {
          name: 'Supply voltage', unit: '% of nominal', trouble: 'falls',
          warning: { at: 90, says: 'Below 90%' },
          alarm: { at: 70, says: 'Below 70%' },
          action: 'Drives trip; everything stays stopped until restarted by a person.',
        },
        basis: cite(
          'pge-vfd',
          'Many drives trip at 90% voltage or less; most dips fall to 60 to 70% for under 20 to 30 cycles (PG&E); the SEMI F47 ride-through is 50% for ' +
            '200 ms, 70% for 0.5 s and 80% for 1 s (PG&E bulletin).',
        ),
      },
      { name: 'Breaker trips' },
      { name: 'UPS battery ageing' },
    ],
    maintenance: [
      { task: 'Thermographic survey of the switchboards', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
      { task: 'Test the UPS battery', every: { days: 182 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Electric shock and arc flash.' },
      { text: 'Only authorised electricians work inside.' },
    ],
  },
  {
    tag: 'PLC-801 to CMMS-806',
    name: 'Control system',
    area: 'control',
    purpose: 'Runs the plant\'s equipment, safety functions, screens, batches and records; machines the plant depends on, with their own failures.',
    capacity: [
      { text: 'PLC-801: process and line controllers.' },
      { text: 'SIS-802: safety controller.' },
      { text: 'SCADA-803: operator screens.' },
      { text: 'BATCH-804: batch manager.' },
      { text: 'HIS-805: historian.' },
      { text: 'CMMS-806: maintenance system.' },
      { text: 'Serves every machine of the plant: each station, tank, instrument and safety function reports to it.' },
    ],
    materials: [{ text: 'Controllers and remote racks in closed steel cabinets; servers and screens in the control room.', basis: estimate() }],
    drive: [{ text: 'A 10 kVA uninterruptible supply on EL-731 feeds the controllers and screens for 30 minutes.', basis: estimate() }],
    instruments: [
      { text: 'SCADA-803: the plant view, with ISA-101 displays and ISA-18.2 alarms.' },
      { text: 'BATCH-804: ISA-88 recipes, batch control and the electronic batch record.', basis: cite('isa88') },
      { text: 'HIS-805: every reading with its time, for trends and reports.' },
      { text: 'CMMS-806: assets, work orders, counters, the maintenance plan and spare parts.' },
    ],
    interlocks: [
      { text: 'PLC-801 runs the equipment phases, interlocks and the line\'s drives.' },
      {
        text: 'SIS-802 runs the safety functions independently of PLC-801: R-311 high-high temperature, every high-high level, emergency stops, guard ' +
          'doors and light curtains.',
      },
    ],
    failureModes: [
      { name: 'Controller power supply failure' },
      { name: 'Network loss to a remote rack (the outputs go to their safe state)' },
      { name: 'Historian disk full' },
      { name: 'Screen frozen' },
    ],
    maintenance: [
      { task: 'Replace the controller batteries', every: { days: 1095 }, by: ['maintenance'], basis: estimate() },
      { task: 'Back up every program', every: { days: 7 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Proof test every safety function, and inspect the lockout procedures',
        every: { days: 365 },
        by: ['maintenance', 'supervisor'],
        basis: cite('api2350', 'Proof tested yearly (API 2350); lockout procedures inspected under OSHA 1910.147(c)(6).'),
      },
    ],
    hazards: [
      { text: 'A change to a program or a limit changes what the plant does.' },
      { text: 'Changes are made by named people, approved and logged.' },
    ],
  },
];
