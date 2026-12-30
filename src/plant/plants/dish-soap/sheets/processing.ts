/* The data sheets of the processing machines, from the weigh and dosing skid WD-301 to the quality lab QC-371, as
 * docs/dish-soap-plant.md words them. */
import { cite, citeEstimate, estimate } from '../sources';
import type { SheetText } from './types';

export const processingSheets: SheetText[] = [
  {
    tag: 'WD-301',
    name: 'Weigh and dosing skid',
    area: 'processing',
    purpose: 'Measures every bulk material into R-311 and M-321 by mass.',
    capacity: [
      {
        text: 'Coriolis mass flow meters FT-301 water, FT-302 caustic, FT-303 LABSA, FT-304 SLES, FT-305 CAPB and FT-306 brine, '
          + 'each at 0.1 to 0.2% of reading.',
        basis: estimate(),
      },
      { text: 'The minors are measured by loss in weight from their day tanks.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel.' },
      { text: 'Double block valves in series on the acid and caustic lines.' },
    ],
    drive: [
      { text: 'The raw material pumps.', basis: estimate() },
      { text: 'Valves on compressed air.', basis: estimate() },
    ],
    instruments: [
      { text: 'Each meter\'s mass, flow, density and drive gain.' },
      { text: 'Each valve\'s position.' },
      { text: 'The dosing controllers\' outputs.' },
    ],
    interlocks: [
      { text: 'One route per material at a time.' },
      { text: 'Acid and caustic are never routed to the same vessel at the same moment.' },
      { text: 'The acid dose is slowed and stopped by R-311\'s temperature.' },
    ],
    failureModes: [
      {
        name: 'Coriolis meter zero drift', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Metered mass against the receiving vessel\'s load cells, per charge', unit: '% apart', trouble: 'rises',
          warning: { at: 0.5, says: '0.5% apart' },
          alarm: { at: 1, says: '1.0% apart' },
          action: 'Verify the meter and re-zero it.',
        },
        basis: estimate(),
      },
      {
        name: 'Control valve stiction', code: 'ERO', severity: 'incipient',
        reading: {
          name: 'Dead band from the controller output and valve position', unit: '%', trouble: 'rises',
          warning: { at: 1, says: 'Above 1%' },
          alarm: { at: 2, says: 'Above 2%' },
          action: 'Overhaul the valve.',
        },
        basis: citeEstimate('stiction', 'ISA-75.25.01 dead band and the 0.2% step test; the limits are estimates.'),
      },
      {
        name: 'Block valve passing', code: 'INL', severity: 'degraded',
        reading: {
          name: 'Flow the meter counts with the route closed', unit: 'kg per hour', trouble: 'rises',
          warning: { at: 2, says: 'Any flow over 2 kg per hour' },
          alarm: { at: 10, says: 'Over 10 kg per hour' },
          action: 'Lock out and repair the valve.',
        },
        basis: estimate(),
      },
      {
        name: 'Load cell drift', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Check against a test weight or a metered water charge', unit: 'times the allowed error', trouble: 'rises',
          warning: { at: 0.5, says: 'Half the allowed error' },
          alarm: { at: 1, says: 'The allowed error' },
          action: 'Recalibrate.',
        },
        basis: cite('oiml-r76', 'OIML R76 class III allowed errors of ±0.5e to ±1.5e at verification, twice that in service.'),
      },
    ],
    maintenance: [
      {
        task: 'Check the metered mass against the receiving vessel\'s load cells, which also shows zero drift',
        every: { when: 'Each batch' }, by: ['automatic'], basis: estimate(),
      },
      {
        task: 'Verify each meter by its own check',
        every: { days: 30 }, by: ['maintenance'],
        basis: citeEstimate(
          'micromotion-smv',
          'The meter\'s own check compares the tube stiffness with the baseline set at calibration without stopping the process; '
            + 'the interval is an estimate.',
        ),
      },
      { task: 'Stroke test and signature of the valves', every: { days: 365 }, by: ['maintenance'], basis: cite('stiction') },
    ],
    hazards: [{ text: 'Corrosive lines under pressure.' }],
  },
  {
    tag: 'R-311',
    name: 'Neutralisation reactor',
    area: 'processing',
    purpose: 'Neutralises LABSA with caustic into the sodium LAS premix, under cooling.',
    capacity: [
      { text: '4.5 m³; a 3,518 kg charge fills it to about 75%.', basis: estimate() },
      { text: 'About 1.5 hours a premix.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel, dished ends, glycol cooling jacket.' },
      { text: 'Agitator A-311 with a pitched-blade turbine and a double mechanical seal.' },
    ],
    drive: [{ text: 'A-311: 11 kW with gearbox and variable speed drive.', basis: estimate() }],
    instruments: [
      { text: 'Two product temperature sensors, TT-311A to the controller and TT-311B to the safety controller.' },
      { text: 'Radar level LT-311.' },
      { text: 'Load cells WT-311.' },
      { text: 'Recirculation pH AT-311.' },
      { text: 'Jacket glycol flow FT-312.' },
      { text: 'Jacket glycol inlet and outlet temperatures TT-312 and TT-313.' },
      { text: 'Agitator current and speed.' },
      { text: 'Manway switch ZS-311.' },
    ],
    interlocks: [
      {
        text: 'Acid dosing needs the agitator proven running, glycol flowing, the water and caustic charged and the temperature under 30 °C.',
        basis: estimate(),
      },
      { text: 'The acid slows above 35 °C and stops at 38 °C.', basis: estimate() },
      { text: 'The safety controller closes both acid block valves and stops P-112 at 40 °C or at high-high level.', basis: estimate() },
      { text: 'The agitator stops when the manway opens.' },
    ],
    failureModes: [
      {
        name: 'Jacket fouling (less heat removed)', code: 'IHT', severity: 'degraded',
        reading: {
          name: 'Heat transfer coefficient UA from glycol flow and the four temperatures, against clean', unit: '% of clean', trouble: 'falls',
          warning: { at: 85, says: '85% of clean' },
          alarm: { at: 75, says: '75% of clean' },
          action: 'Clean the jacket.',
        },
        basis: citeEstimate('phe-alfa', 'Estimate; Alfa Laval cleans exchangers on monitored condition, not a fixed interval.'),
      },
      {
        name: 'Agitator gearbox bearing and gear wear', code: 'VIB', severity: 'degraded',
        reading: {
          name: 'Gearbox vibration', unit: 'mm/s RMS', trouble: 'rises',
          warning: { at: 2.8, says: '2.8, the boundary of zones B and C' },
          alarm: { at: 3.5, says: '3.5' },
          trip: { at: 5.6, says: '5.6' },
          action: 'The agitator trips at 5.6 mm/s.',
        },
        basis: cite('vibromera', 'ISO 20816-3 group 2 on a rigid mounting.'),
      },
      {
        name: 'Agitator bearing overheating', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Bearing temperature', unit: '°C', trouble: 'rises',
          warning: { at: 90, says: '90' },
          alarm: { at: 100, says: '100' },
          trip: { at: 110, says: '110' },
          action: 'The agitator trips at 110 °C.',
        },
        basis: cite('teco', 'Inside TECO\'s alarm band of 90 to 110 °C and trip band of 95 to 120 °C for grease-lubricated bearings.'),
      },
      {
        name: 'Gear oil ageing', on: ['a-311'], code: 'OHE', severity: 'incipient',
        reading: {
          name: 'Oil temperature, and hours since the oil change', unit: '°C', trouble: 'rises',
          warning: { at: 85, says: '85 °C' },
          alarm: { at: 95, says: '95 °C' },
          action: 'Change the oil.',
        },
        basis: citeEstimate(
          'flender',
          'Mineral oil lasts 2 years or 10,000 hours at 80 °C, and each 10 K hotter roughly halves it; the temperatures are estimates.',
        ),
      },
      {
        name: 'Agitator motor overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
      { name: 'Agitator seal leak' },
      {
        name: 'Temperature sensor drift', code: 'AIR',
        reading: {
          name: 'TT-311A against TT-311B', unit: '°C apart', trouble: 'rises',
          warning: { at: 1, says: '1.0 °C apart' },
          alarm: { at: 2, says: '2.0 °C apart' },
          action: 'Calibrate both.',
        },
        basis: estimate(),
      },
      {
        name: 'pH probe drift from electrode ageing', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Slope and offset at calibration', unit: '% slope, mV offset', trouble: 'falls',
          warning: { says: 'Slope below 92% or offset beyond ±20 mV' },
          alarm: { says: 'Slope below 85% or offset beyond ±30 mV' },
          action: 'Replace the electrode.',
        },
        basis: cite('ph-yokogawa', 'A new probe reads in the upper 90s; replace in the mid-to-low 80s or beyond ±30 mV.'),
      },
      {
        name: 'pH probe reference junction fouling', code: 'AIR',
        reading: {
          name: 'Reference impedance', unit: 'kΩ', trouble: 'rises',
          warning: { at: 30, says: 'Above 30 kΩ' },
          alarm: { at: 100, says: 'Above 100 kΩ' },
          action: 'Clean or replace.',
        },
        basis: cite('ph-yokogawa', 'Clean under 10 to 15 kΩ, drifting at 30 to 35 kΩ, in error above 100 kΩ.'),
      },
      {
        name: 'Temperature excursion while dosing acid',
        reading: {
          name: 'Product temperature on TT-311A and TT-311B', unit: '°C', trouble: 'rises',
          warning: { at: 35, says: '35 °C, acid slows' },
          alarm: { at: 38, says: '38 °C, acid stops' },
          trip: { at: 40, says: '40 °C, the safety controller closes both acid valves' },
          action: 'The safety controller closes both acid valves at 40 °C.',
        },
        basis: citeEstimate(
          'hse-reaction',
          'Estimate, see step 8 of the process steps; an independent trip catches a cooling loss the control did not stop.',
        ),
      },
      {
        name: 'Overfill', on: ['r-311'],
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, '
            + 'levels at least 75 mm apart, proof tested yearly.',
        ),
      },
      {
        name: 'Level transmitter drift', on: ['r-311'], code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Radar level against the mass balance of what went in and out', unit: '% of span apart', trouble: 'rises',
          warning: { at: 2, says: '2% of span apart' },
          alarm: { at: 5, says: '5% apart' },
          action: 'Calibrate.',
        },
        basis: estimate(),
      },
    ],
    maintenance: [
      { task: 'Vibration route on the agitator', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      { task: 'Seal and leak round', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      {
        task: 'Renew the agitator seal when its reading crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'], basis: estimate(),
      },
      {
        task: 'Change the gear oil (mineral)', on: ['a-311'],
        every: { hours: 10000, days: 730 }, by: ['maintenance'],
        basis: cite('flender', 'Mineral oil lasts 2 years or 10,000 hours at 80 °C.'),
      },
      {
        task: 'Two-point pH calibration of AT-311',
        every: { days: 7 }, by: ['maintenance'],
        basis: citeEstimate('ph-yokogawa', 'Estimate; Yokogawa calibrates at most monthly in clean service.'),
      },
      {
        task: 'Replace the pH electrode when its slope or offset crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'],
        basis: cite('ph-yokogawa', 'A new probe reads in the upper 90s; replace in the mid-to-low 80s or beyond ±30 mV.'),
      },
      { task: 'Check the load cells WT-311 against a metered water charge', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Internal inspection under a confined-space permit, with CIP-501\'s spray balls checked',
        every: { days: 730 }, by: ['maintenance', 'supervisor'], basis: estimate(),
      },
    ],
    hazards: [
      { text: 'Corrosive contents.' },
      { text: 'Heat.' },
      { text: 'Rotating agitator.' },
      { text: 'Confined space.' },
    ],
  },
  {
    tag: 'M-321',
    name: 'Main mixer',
    area: 'processing',
    purpose: 'Blends the premix with water, SLES, betaine, minors and brine into finished soap.',
    capacity: [
      { text: '12 m³; a 10 t batch at 1.035 kg/L is 9.7 m³, 80% full.', basis: estimate() },
      { text: 'About 2.5 hours a batch.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel, jacketed for tempered water at most 60 °C or glycol.', basis: estimate() },
      { text: 'Agitator A-321, an anchor with scrapers and a pitched-blade turbine on one shaft.' },
      {
        text: 'High-shear rotor-stator mixer HS-321 in a recirculation loop that returns below the liquid surface.',
        basis: cite('silverson-sles'),
      },
      { text: 'Three load cells WT-321.' },
    ],
    drive: [
      { text: 'A-321 15 kW and HS-321 22 kW, both on variable speed drives.', basis: estimate() },
      {
        text: 'Silverson\'s batch high-shear mixers run from 1 to 200 hp.',
        basis: cite('silverson-batch', 'Batch high-shear mixers from 1 to 200 hp.'),
      },
    ],
    instruments: [
      { text: 'Batch weight WT-321.' },
      { text: 'Level transmitter LT-321.' },
      { text: 'Temperature TT-321.' },
      { text: 'Jacket temperatures.' },
      { text: 'Inline viscometer AT-323 and pH probe AT-324 in the HS-321 loop.' },
      { text: 'Motor currents and speeds of A-321 and HS-321.' },
      { text: 'Gearbox vibration VT-321 and oil temperature.' },
      { text: 'Manway switch ZS-321.' },
    ],
    interlocks: [
      { text: 'The agitators stop when the manway opens.' },
      { text: 'HS-321 runs only with its loop valves open and the level above its minimum, so it does not run dry.' },
      { text: 'High-high level trip.' },
      { text: 'The batch may leave only to a holding tank that is empty and clean.' },
    ],
    failureModes: [
      {
        name: 'Agitator gearbox bearing and gear wear', code: 'VIB', severity: 'degraded',
        reading: {
          name: 'Gearbox vibration', unit: 'mm/s RMS', trouble: 'rises',
          warning: { at: 2.8, says: '2.8, the boundary of zones B and C' },
          alarm: { at: 3.5, says: '3.5' },
          trip: { at: 5.6, says: '5.6' },
          action: 'The agitator trips at 5.6 mm/s.',
        },
        basis: cite('vibromera', 'ISO 20816-3 group 2 on a rigid mounting.'),
      },
      {
        name: 'Agitator bearing overheating', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Bearing temperature', unit: '°C', trouble: 'rises',
          warning: { at: 90, says: '90' },
          alarm: { at: 100, says: '100' },
          trip: { at: 110, says: '110' },
          action: 'The agitator trips at 110 °C.',
        },
        basis: cite('teco', 'Inside TECO\'s alarm band of 90 to 110 °C and trip band of 95 to 120 °C for grease-lubricated bearings.'),
      },
      {
        name: 'Gear oil ageing', on: ['a-321'], code: 'OHE', severity: 'incipient',
        reading: {
          name: 'Oil temperature, and hours since the oil change', unit: '°C', trouble: 'rises',
          warning: { at: 85, says: '85 °C' },
          alarm: { at: 95, says: '95 °C' },
          action: 'Change the oil.',
        },
        basis: citeEstimate(
          'flender',
          'Mineral oil lasts 2 years or 10,000 hours at 80 °C, and each 10 K hotter roughly halves it; the temperatures are estimates.',
        ),
      },
      {
        name: 'Motor overload in the SLES gel range (gel stall of A-321 during the SLES step)', code: 'OHE',
        reading: {
          name: 'Agitator current against its recipe profile', unit: '% above profile', trouble: 'rises',
          warning: { at: 15, says: '15% above profile' },
          alarm: { at: 25, says: '25% above profile' },
          action: 'Stop SLES dosing until the current falls.',
        },
        basis: citeEstimate('silverson-sles', 'Estimate; the gel range is from Silverson.'),
      },
      {
        name: 'Motor overload', on: ['a-321'], code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
      { name: 'Agitator seal leak' },
      {
        name: 'High-shear rotor and stator wear', code: 'LOO', severity: 'degraded',
        reading: {
          name: 'Time to reach the target viscosity, against new', unit: '% longer', trouble: 'rises',
          warning: { at: 20, says: '20% longer' },
          alarm: { at: 40, says: '40% longer' },
          action: 'Inspect and renew rotor and stator.',
        },
        basis: estimate(),
      },
      {
        name: 'Load cell drift', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Check against a test weight or a metered water charge', unit: 'times the allowed error', trouble: 'rises',
          warning: { at: 0.5, says: 'Half the allowed error' },
          alarm: { at: 1, says: 'The allowed error' },
          action: 'Recalibrate.',
        },
        basis: cite('oiml-r76', 'OIML R76 class III allowed errors of ±0.5e to ±1.5e at verification, twice that in service.'),
      },
      {
        name: 'Overfill', on: ['m-321'],
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, '
            + 'levels at least 75 mm apart, proof tested yearly.',
        ),
      },
    ],
    maintenance: [
      { task: 'Vibration route on the agitator', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Change the gear oil (mineral)', on: ['a-321'],
        every: { hours: 10000, days: 730 }, by: ['maintenance'],
        basis: cite('flender', 'Mineral oil lasts 2 years or 10,000 hours at 80 °C.'),
      },
      { task: 'Seal and leak round', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      {
        task: 'Renew the agitator seal when its reading crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'], basis: estimate(),
      },
      {
        task: 'Inspect and renew the high-shear rotor and stator when the time to reach the target viscosity crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'], basis: estimate(),
      },
      { task: 'Check the load cells WT-321 against a metered water charge', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Internal inspection under a confined-space permit, with CIP-501\'s spray balls checked',
        every: { days: 730 }, by: ['maintenance', 'supervisor'], basis: estimate(),
      },
    ],
    hazards: [
      { text: 'Rotating agitators.' },
      { text: 'Hot water in the jacket.' },
      { text: 'Confined space.' },
    ],
  },
  {
    tag: 'P-101 to P-502',
    name: 'Transfer pumps',
    area: 'processing',
    purpose: 'Move each material along its route at the rate the step asks.',
    capacity: [
      {
        text: 'Rotary lobe pumps move the thick streams: P-101A to D tanker unloading, P-111 SLES, P-112 LABSA, P-312 premix to M-321, '
          + 'P-322 M-321 through F-331 and DA-341 to holding, and P-361 holding tanks to the filler.',
        basis: estimate(),
      },
      {
        text: 'Centrifugal pumps move the thin ones: P-113 caustic, P-114 CAPB, P-131 brine, P-206 purified water, '
          + 'and the CIP pumps P-501 and P-502.',
        basis: estimate(),
      },
      { text: 'Lobe pumps 5 to 30 m³/h.', basis: estimate() },
      { text: 'Centrifugal pumps 10 to 20 m³/h.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel wetted parts.' },
      { text: 'Lobe pumps with double flushed mechanical seals on product and SLES, single seals elsewhere.' },
      { text: 'EPDM or FKM elastomers to suit each material.' },
    ],
    drive: [
      { text: '3 to 7.5 kW motors.', basis: estimate() },
      { text: 'The lobe pumps are on variable speed drives.', basis: estimate() },
    ],
    instruments: [
      { text: 'Suction and discharge pressure.' },
      { text: 'Motor current.' },
      { text: 'Speed.' },
      { text: 'Bearing housing vibration and temperature on pumps above 5 kW.', basis: estimate() },
      { text: 'Seal pot level on double seals.' },
    ],
    interlocks: [
      { text: 'A lobe pump trips on high discharge pressure, since a positive displacement pump against a closed valve bursts something.' },
      { text: 'A centrifugal pump stops on low suction level or no flow, so it does not run dry.' },
      { text: 'Every pump stops when its route is not proven.' },
    ],
    failureModes: [
      {
        name: 'Mechanical seal leak', code: 'ELP', severity: 'incipient',
        reading: {
          name: 'Seal pot level on double seals; leak detector or round on single seals', unit: '% of span', trouble: 'rises',
          warning: { says: 'Pot level up 10% of span in 24 h' },
          alarm: { says: 'Pot high level, or a leak seen' },
          action: 'Renew the seal.',
        },
        basis: citeEstimate(
          'pump-mtbf',
          'Seals take part in 60.4% of pump failures; API 682 aims at three years of uninterrupted service, and the 25,000-hour figure '
            + 'is being dropped from it; the warning level is an estimate.',
        ),
      },
      {
        name: 'Bearing wear on the centrifugal pumps P-113, P-114, P-131, P-206, P-501 and P-502', code: 'VIB', severity: 'degraded',
        reading: {
          name: 'Bearing housing vibration', unit: 'mm/s RMS', trouble: 'rises',
          warning: { at: 5.1, says: '5.1, the top of zone B' },
          alarm: { at: 6.4, says: '6.4' },
          trip: { at: 10.6, says: '10.6, held 10 s' },
          action: 'The pump trips at 10.6 mm/s held for 10 s; bearings are renewed on condition.',
        },
        basis: cite('europump', 'ISO 10816-7 category II, up to 200 kW.'),
      },
      {
        name: 'Bearing and timing gear wear on the lobe pumps P-101A to D, P-111, P-112, P-312, P-322 and P-361', code: 'VIB', severity: 'degraded',
        reading: {
          name: 'Bearing housing vibration', unit: 'mm/s RMS', trouble: 'rises',
          warning: { at: 4.5, says: '4.5, the boundary of zones B and C' },
          alarm: { at: 5.6, says: '5.6, 1.25 times the B/C boundary' },
          trip: { at: 8.9, says: '8.9, 1.25 times the C/D boundary' },
          action: 'The pump trips at 8.9 mm/s; bearings and timing gears are renewed on condition.',
        },
        basis: citeEstimate(
          'vibromera',
          'ISO 20816-3 group 2 on a flexible mounting, with its alarm and trip practice; the pumps are below the group\'s 15 kW floor, '
            + 'so it is a yardstick.',
        ),
      },
      {
        name: 'Bearing overheating on pumps above 5 kW', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Bearing temperature', unit: '°C', trouble: 'rises',
          warning: { at: 90, says: '90' },
          alarm: { at: 100, says: '100' },
          trip: { at: 110, says: '110' },
          action: 'The pump trips at 110 °C.',
        },
        basis: cite('teco', 'Inside TECO\'s alarm band of 90 to 110 °C and trip band of 95 to 120 °C for grease-lubricated bearings.'),
      },
      {
        name: 'Cavitation on the centrifugal pumps', code: 'NOI', severity: 'degraded',
        reading: {
          name: 'NPSH margin ratio from suction pressure and vapour pressure', unit: 'ratio', trouble: 'falls',
          warning: { at: 1.2, says: 'Below 1.2' },
          alarm: { at: 1.1, says: 'Below 1.1, or head down 3%' },
          action: 'Stop and find the suction restriction.',
        },
        basis: cite('hi961', 'Minimum margin ratios of 1.1 to 1.2 for chemical service.'),
      },
      {
        name: 'Motor overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
      {
        name: 'Worn lobes and clearances on the lobe pumps (low output)', code: 'LOO', severity: 'degraded',
        reading: {
          name: 'Flow at set speed and viscosity, against new', unit: '% down', trouble: 'rises',
          warning: { at: 5, says: 'Down 5%' },
          alarm: { at: 10, says: 'Down 10%' },
          action: 'Overhaul.',
        },
        basis: estimate(),
      },
    ],
    maintenance: [
      { task: 'Seal and leak round', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      { task: 'Vibration route on the pumps above 5 kW', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Renew the seals when their reading crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'], basis: estimate(),
      },
      {
        task: 'Renew the bearings when their reading crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'], basis: estimate(),
      },
    ],
    hazards: [
      { text: 'Rotating shafts.' },
      { text: 'The contents\' own hazards at a leaking seal.' },
    ],
  },
  {
    tag: 'AT-323 and AT-324',
    name: 'Inline viscometer and pH probe',
    area: 'processing',
    purpose: 'Read the batch\'s viscosity and pH while it is made, so brine and citric acid are dosed against readings, not guesses.',
    capacity: [
      { text: 'Viscometer 0 to 5,000 mPa·s, temperature compensated to 20 °C.', basis: estimate() },
      { text: 'pH 2 to 12.', basis: estimate() },
    ],
    materials: [
      { text: '316L stainless steel sensor bodies.' },
      { text: 'Glass pH electrode with a gel reference.' },
    ],
    drive: [{ text: '24 V instrument power.', basis: estimate() }],
    instruments: [
      { text: 'Viscosity.' },
      { text: 'pH.' },
      { text: 'Sensor temperature.' },
      { text: 'For the pH probe also slope, offset and reference impedance.' },
    ],
    interlocks: [
      { text: 'A reading outside its plausible range or a failed calibration takes the dosing loop to manual and asks quality.' },
    ],
    failureModes: [
      {
        name: 'Viscometer drift against the lab', code: 'AIR',
        reading: {
          name: 'Inline reading against the lab\'s Brookfield reading of the same sample', unit: '% apart', trouble: 'rises',
          warning: { at: 5, says: '5% apart' },
          alarm: { at: 10, says: '10% apart' },
          action: 'Recalibrate.',
        },
        basis: estimate(),
      },
      {
        name: 'pH electrode ageing (slope and offset)', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Slope and offset at calibration', unit: '% slope, mV offset', trouble: 'falls',
          warning: { says: 'Slope below 92% or offset beyond ±20 mV' },
          alarm: { says: 'Slope below 85% or offset beyond ±30 mV' },
          action: 'Replace the electrode.',
        },
        basis: cite('ph-yokogawa', 'A new probe reads in the upper 90s; replace in the mid-to-low 80s or beyond ±30 mV.'),
      },
      {
        name: 'pH reference junction fouling', code: 'AIR',
        reading: {
          name: 'Reference impedance', unit: 'kΩ', trouble: 'rises',
          warning: { at: 30, says: 'Above 30 kΩ' },
          alarm: { at: 100, says: 'Above 100 kΩ' },
          action: 'Clean or replace.',
        },
        basis: cite('ph-yokogawa', 'Clean under 10 to 15 kΩ, drifting at 30 to 35 kΩ, in error above 100 kΩ.'),
      },
    ],
    maintenance: [
      { task: 'Compare the viscometer with the lab\'s Brookfield reading', every: { when: 'Each batch' }, by: ['quality'], basis: estimate() },
      {
        task: 'Two-point pH calibration',
        every: { days: 7 }, by: ['maintenance'],
        basis: citeEstimate('ph-yokogawa', 'Estimate; Yokogawa calibrates at most monthly in clean service.'),
      },
      {
        task: 'Replace the pH electrode when its slope or offset crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'],
        basis: cite('ph-yokogawa', 'A new probe reads in the upper 90s; replace in the mid-to-low 80s or beyond ±30 mV.'),
      },
      { task: 'Calibration with a certificate', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'None beyond the line\'s.' }],
  },
  {
    tag: 'F-331',
    name: 'Bag filter',
    area: 'processing',
    purpose: 'Catches gel lumps, undissolved salt and foreign matter before the holding tanks.',
    capacity: [
      { text: 'Single size-2 bag housing, 20 m³/h.', basis: estimate() },
      { text: '100 µm polypropylene bag.', basis: estimate('Estimate; 100 to 200 µm is usual.') },
    ],
    materials: [{ text: '316L stainless steel housing with a hinged lid on a swing bolt and a vent.' }],
    drive: [{ text: 'None; P-322 pushes through it.', basis: estimate() }],
    instruments: [
      { text: 'Differential pressure PDT-331.' },
      { text: 'Lid closed switch ZS-331.' },
    ],
    interlocks: [
      { text: 'P-322 runs only with the lid proven closed.' },
      { text: 'The housing must be drained and vented before the lid opens.' },
    ],
    failureModes: [
      {
        name: 'Bag loading (rising differential pressure)', code: 'PLU', severity: 'incipient',
        reading: {
          name: 'Differential pressure above clean', unit: 'bar', trouble: 'rises',
          warning: { at: 0.7, says: '0.7' },
          alarm: { at: 1, says: '1.0' },
          action: 'Change the bag.',
        },
        basis: cite(
          'rosedale',
          'Bags are spent at about 1 bar (15 psid, Rosedale) and never above 25 psi (Schroeder); a thick liquid raises the pressure drop '
            + 'by its viscosity (Pall), so the clean value is taken at the start of each batch.',
        ),
      },
      {
        name: 'Bag burst (a sudden fall)', code: 'BRD', severity: 'critical',
        reading: {
          name: 'Differential pressure, falling suddenly to near zero', unit: 'bar', trouble: 'falls',
          alarm: { says: 'Fall of 0.3 bar in a minute' },
          action: 'Stop P-322; quality holds the batch.',
        },
        basis: estimate(),
      },
    ],
    maintenance: [
      { task: 'Change the bag', every: { when: 'At each product changeover' }, by: ['operator'], basis: estimate() },
      {
        task: 'Change the bag when its differential pressure crosses its warning limit',
        every: { when: 'On condition' }, by: ['maintenance'],
        basis: cite('rosedale', 'Bags are spent at about 1 bar (15 psid).'),
      },
      { task: 'Renew the lid seal', every: { days: 182 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Product under pressure when the lid is opened.' },
      { text: 'Spills.' },
    ],
  },
  {
    tag: 'DA-341',
    name: 'Vacuum deaerator',
    area: 'processing',
    purpose: 'Takes the air out of the batch so bottles fill without foam and to the right weight.',
    capacity: [{ text: 'Thin-film vacuum deaerator, 20 m³/h, at about -0.8 bar gauge.', basis: estimate() }],
    materials: [
      { text: '316L stainless steel.' },
      { text: 'A liquid-ring vacuum pump.' },
    ],
    drive: [
      { text: 'Vacuum pump 4 kW.', basis: estimate() },
      { text: 'Discharge through P-322\'s second stage or its own lobe pump.', basis: estimate() },
    ],
    instruments: [
      { text: 'Vacuum PT-341.' },
      { text: 'Level LT-341.' },
      { text: 'Foam probe.' },
      { text: 'Outlet density.' },
    ],
    interlocks: [{ text: 'The inlet closes on high level or foam reaching the vacuum line.' }],
    failureModes: [
      {
        name: 'Vacuum pump wear (poor vacuum)', code: 'LOO', severity: 'degraded',
        reading: {
          name: 'Vacuum', unit: 'bar gauge', trouble: 'rises',
          warning: { at: -0.7, says: 'Above -0.7' },
          alarm: { at: -0.5, says: 'Above -0.5' },
          action: 'Overhaul the pump.',
        },
        basis: estimate(),
      },
      { name: 'Foam carry-over' },
      {
        name: 'Vacuum pump motor overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
    ],
    maintenance: [
      { task: 'Vacuum pump bearings and seal water', every: { hours: 8000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Clean the vessel', every: { when: 'In each CIP' }, by: ['operator'], basis: estimate() },
    ],
    hazards: [
      { text: 'Vacuum vessel.' },
      { text: 'Rotating pump.' },
    ],
  },
  {
    tag: 'TK-361 and TK-362',
    name: 'Holding tanks',
    area: 'processing',
    purpose: 'Hold finished batches while quality checks them, then feed the filler.',
    capacity: [
      { text: '15 m³ each, one and a half batches.', basis: estimate() },
      { text: 'P-361 to the filler at up to 6 m³/h.', basis: estimate() },
    ],
    materials: [{ text: '316L stainless steel, cone bottom, slow agitator, sample valve.' }],
    drive: [{ text: 'Agitator 2.2 kW.', basis: estimate() }],
    instruments: [
      { text: 'Level transmitters LT-361 and 362.' },
      { text: 'Temperatures TT-361 and 362.' },
      { text: 'The batch\'s quality status.' },
    ],
    interlocks: [
      { text: 'A tank feeds the filler only when its batch is released.' },
      { text: 'A tank receives a batch only when empty and cleaned.' },
      { text: 'One tank fills while the other feeds.' },
    ],
    failureModes: [
      {
        name: 'Level drift', code: 'AIR', severity: 'incipient',
        reading: {
          name: 'Radar level against the mass balance of what went in and out', unit: '% of span apart', trouble: 'rises',
          warning: { at: 2, says: '2% of span apart' },
          alarm: { at: 5, says: '5% apart' },
          action: 'Calibrate.',
        },
        basis: estimate(),
      },
      {
        name: 'Agitator motor overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
      {
        name: 'Microbial growth in a tank left with a heel',
        code: 'PDE',
        reading: {
          name: 'Microbe count of the batch, sampled at the tank\'s sample valve',
          unit: 'CFU/g',
          trouble: 'rises',
          warning: { at: 50, says: '50, half the release limit' },
          alarm: { at: 100, says: '100, the release limit' },
          action: 'Quality holds the batch and rejects it over the limit, since a contaminated batch is not reworked; the tank is '
            + 'drained, cleaned in place and sampled clean before it takes another batch.',
        },
        basis: citeEstimate(
          'iso17516',
          'The alarm is the plant\'s release limit, the tighter of ISO 17516\'s two cosmetics limits; the warning at half of it is an estimate.',
        ),
      },
      {
        name: 'Overfill',
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, '
            + 'levels at least 75 mm apart, proof tested yearly.',
        ),
      },
    ],
    maintenance: [
      { task: 'Clean between products', every: { when: 'Between products' }, by: ['operator'], basis: estimate() },
      {
        task: 'Clean in place, unless a product change cleaned them that week',
        every: { days: 7 }, by: ['operator'], basis: estimate(),
      },
      {
        task: 'Internal inspection under a confined-space permit, with CIP-501\'s spray balls checked',
        every: { days: 730 }, by: ['maintenance', 'supervisor'], basis: estimate(),
      },
    ],
    hazards: [{ text: 'Confined space.' }],
  },
  {
    tag: 'TK-363',
    name: 'Rework tank',
    area: 'processing',
    purpose: 'Collects line purges and the contents of rejected bottles for return to a later batch.',
    capacity: [{ text: '2 m³ on load cells.', basis: estimate() }],
    materials: [{ text: '316L stainless steel.' }],
    drive: [
      { text: 'Agitator 1.1 kW.', basis: estimate() },
      {
        text: 'An air-operated diaphragm pump returns the rework to M-321, measured by loss in weight on WT-363.',
        basis: estimate(),
      },
    ],
    instruments: [
      { text: 'Weight WT-363.' },
      { text: 'The lots whose product it holds.' },
    ],
    interlocks: [
      {
        text: 'Rework returns only to a batch of the same product, at most 2% of it, and only once quality has released the rework.',
        basis: estimate(),
      },
    ],
    failureModes: [
      { name: 'Load cell drift' },
      { name: 'Microbial growth if left too long (the rework is used within 72 hours or discarded)' },
      {
        name: 'Agitator motor overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'The class 10 overload relay trips the motor, in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate('tesys', 'Schneider TeSys class 10 overload relays; the warning and alarm are estimates.'),
      },
      {
        name: 'Overfill',
        reading: {
          name: 'Level', unit: '% of span', trouble: 'rises',
          warning: { at: 90, says: 'High, 90%' },
          alarm: { at: 95, says: 'High-high, 95%, from an independent switch' },
          action: 'The safety controller closes the inlet and stops the pump.',
        },
        basis: cite(
          'api2350',
          'API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, '
            + 'levels at least 75 mm apart, proof tested yearly.',
        ),
      },
    ],
    maintenance: [
      {
        task: 'Clean in place, unless a product change cleaned it that week',
        every: { days: 7 }, by: ['operator'], basis: estimate(),
      },
    ],
    hazards: [{ text: 'Confined space.' }],
  },
  {
    tag: 'QC-371',
    name: 'Quality lab',
    area: 'processing',
    purpose: 'Checks raw materials, batches, packaging and water, and keeps retained samples.',
    capacity: [
      { text: 'A batch\'s full check in 30 to 60 minutes.', basis: estimate() },
      { text: 'Microbe results in 48 hours.', basis: estimate() },
    ],
    materials: [
      { text: 'pH meter.' },
      { text: 'Brookfield viscometer.' },
      { text: 'Density meter.' },
      { text: 'Titrators for anionic active matter (ISO 2271) and salt.' },
      { text: 'Colour and odour panel.' },
      { text: 'Incubator.' },
      { text: 'Cap torque tester.' },
      { text: 'Test weights for the checkweigher.' },
      { text: 'A retained-sample store.' },
    ],
    drive: [{ text: 'Bench instruments.', basis: estimate() }],
    instruments: [{ text: 'Each result with its sample, method, analyst and time.' }],
    interlocks: [
      {
        text: 'A batch, delivery or rework is released only with every result in and inside its specification, '
          + 'by someone other than the person who made it.',
      },
    ],
    failureModes: [
      { name: 'An instrument out of calibration' },
      { name: 'A sample mixed up' },
      { name: 'A queue of samples that holds batches' },
    ],
    maintenance: [
      { task: 'Check the balance', every: { days: 1 }, by: ['quality'], basis: estimate() },
      { task: 'Calibration with a certificate', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [
      { text: 'Chemicals in small amounts.' },
      { text: 'The incubator\'s cultures.' },
    ],
  },
];
