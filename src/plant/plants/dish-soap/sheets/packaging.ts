/* The data sheets of packaging line L-401, from the bottle unscrambler to the pallet labeller, as
 * docs/dish-soap-plant.md words them, with the limits and planned maintenance its tables give each machine. */
import { cite, citeEstimate, estimate } from '../sources';
import type { SheetText } from './types';

export const packagingSheets: SheetText[] = [
  {
    tag: 'UN-401',
    name: 'Bottle unscrambler',
    area: 'packaging',
    purpose: 'Turns bottles from the bulk hopper upright and spaced onto the conveyor.',
    capacity: [
      { text: '180 bottles a minute.', basis: estimate() },
      {
        text:
          'It runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [{ text: 'Stainless steel frame.' }, { text: 'Food-grade plastic guides.' }],
    drive: [{ text: '3 kW.', basis: estimate() }],
    instruments: [{ text: 'Hopper level.' }, { text: 'Fallen-bottle detection.' }, { text: 'Outfeed full photoeye.' }],
    interlocks: [{ text: 'Guard doors stop it and need a person to reset.' }, { text: 'It pauses when the outfeed is full.' }],
    failureModes: [{ name: 'Bottle jams (minor stops)' }, { name: 'Orientation sensor faults' }],
    maintenance: [
      { task: 'Clean the guides and sensors', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      { task: 'Service the drive chain', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'Pinch points.' }, { text: 'Manual hopper loading.' }],
  },
  {
    tag: 'AR-402',
    name: 'Air rinser',
    area: 'packaging',
    purpose: 'Turns each bottle over and blows it out with clean, ionised compressed air.',
    capacity: [
      { text: '180 bottles a minute.', basis: estimate() },
      {
        text:
          'It runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [
      { text: 'Stainless steel.' },
      {
        text: 'Point-of-use filters bringing the air to ISO 8573-1 oil class 1 (at most 0.01 mg/m³).',
        basis: cite('iso8573', 'ISO 8573-1 oil class 1: at most 0.01 mg/m³.'),
      },
    ],
    drive: [{ text: '1.5 kW plus compressed air.', basis: estimate() }],
    instruments: [{ text: 'Air pressure PT-402.' }, { text: 'Ioniser status.' }, { text: 'Filter differential pressure.' }],
    interlocks: [
      {
        text: 'The rinser stops the line\'s infeed when the air pressure is below 4 bar, so unrinsed bottles never reach the filler.',
        basis: estimate(),
      },
    ],
    failureModes: [{ name: 'Low air pressure', on: ['nozzles'] }, { name: 'Filter blocked', on: ['nozzles'] }, { name: 'Ioniser failure', on: ['nozzles'] }],
    maintenance: [
      {
        task: 'Change the point-of-use filters, sooner on differential pressure',
        on: ['nozzles'],
        every: { days: 182 },
        by: ['maintenance'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'Noise.' }, { text: 'Compressed air.' }],
  },
  {
    tag: 'FL-403',
    name: 'Filler',
    area: 'packaging',
    purpose: 'Fills each bottle to its target weight from the bottom up, so the soap does not foam.',
    capacity: [
      { text: 'Rotary net-weight filler, 24 heads, 120 bottles a minute.', basis: estimate() },
      {
        text:
          'A commercial filler of this kind runs 33 to 667 bottles a minute with 15 to 66 heads and a standard deviation under 0.5 g at 1 L, ' +
          'and lists dishwashing liquid among its products.',
        basis: cite(
          'hema',
          'Hema QCARE weigh filler: 33 to 667 bottles a minute, 15 to 66 heads, standard deviation under 0.5 g at 1 L, dishwashing liquid among its products.',
        ),
      },
      { text: 'The plant\'s filler holds a standard deviation of 1.0 g on 520 g.', basis: estimate() },
      {
        text:
          'The line fills 500 mL bottles at 120 a minute, and the filler is its constraint: ' +
          'the rest of its machines are rated at 125 to 150% of the filler\'s speed so that each can empty its accumulation after a stop.',
        basis: estimate(),
      },
    ],
    materials: [{ text: '316L stainless steel product contact parts.' }, { text: 'EPDM seals.' }, { text: 'Cleaned in place.' }],
    drive: [
      { text: '5.5 kW main drive shared with CP-404.', basis: estimate() },
      { text: 'A load cell per head.', basis: estimate() },
    ],
    instruments: [
      { text: 'Weight per head per bottle.' },
      { text: 'Fill time per head.' },
      { text: 'Bowl level and pressure.' },
      { text: 'Nozzle drip detection.' },
      { text: 'Guard door switches.' },
    ],
    interlocks: [
      { text: 'No bottle, no fill.' },
      { text: 'Guard doors stop it (stop category 1) and need a person to reset.' },
      {
        text:
          'It stops with the capper: the two are a monoblock and share one drive and starwheels, ' +
          'so a stop of either stops both at once, and filled bottles never stand open.',
      },
    ],
    failureModes: [
      {
        name: 'Nozzle valve seal wear (drips and a wide spread of weights)', code: 'ERO', severity: 'degraded',
        reading: {
          name: 'Standard deviation of fill weight over the last 60 bottles', unit: 'g', trouble: 'rises',
          warning: { at: 2.0, says: '2.0' },
          alarm: { at: 3.0, says: '3.0' },
          action: 'Change the nozzle seals.',
        },
        basis: estimate('Estimate: the normal spread of 1.0 g and both limits.'),
      },
      {
        name: 'Nozzle drips', code: 'ELP', severity: 'degraded',
        reading: {
          name: 'Nozzle drip detection', unit: 'drips per 1,000 fills on one head', trouble: 'rises',
          warning: { at: 2, says: '2' },
          alarm: { at: 5, says: '5' },
          action: 'Change that head\'s nozzle seals.',
        },
        basis: estimate(),
      },
      {
        name: 'Nozzle clogging by dried soap or a gel lump (one head fills slower than the others)', code: 'PLU', severity: 'degraded',
        reading: {
          name: 'Fill time of each head against the median of the 24 heads', unit: '%', trouble: 'rises',
          warning: { at: 10, says: '10% longer' },
          alarm: { at: 20, says: '20% longer' },
          action: 'Clean the nozzle at the next stop.',
        },
        basis: estimate(),
      },
      {
        name: 'Weigh cell drift', code: 'AIR',
        reading: {
          name: 'Head weight against the checkweigher, per head', unit: 'g', trouble: 'rises',
          warning: { at: 1.0, says: '1.0 g apart' },
          alarm: { at: 2.0, says: '2.0 g apart' },
          action: 'Calibrate the head.',
        },
        basis: estimate(),
      },
      { name: 'Foam overfill' },
    ],
    maintenance: [
      { task: 'Change the nozzle seals', every: { hours: 2000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Check each head\'s weigh cell with test weights', every: { days: 7 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Clean in place, which also flushes the nozzles',
        every: { when: 'At each changeover' },
        by: ['operator'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'Pinch points at the starwheels.' }, { text: 'Slippery floors.' }],
  },
  {
    tag: 'CP-404',
    name: 'Capper',
    area: 'packaging',
    purpose: 'Feeds, places and tightens a 28 mm cap on each bottle to its torque.',
    capacity: [{ text: 'Rotary 8-head chuck capper, 120 bottles a minute, with a cap sorter and elevator.', basis: estimate() }],
    materials: [
      { text: 'Stainless steel.' },
      { text: 'Chucks with replaceable rubber inserts.' },
      { text: 'Magnetic torque clutches per head.' },
    ],
    drive: [
      { text: 'Shares FL-403\'s 5.5 kW main drive.', basis: estimate() },
      { text: 'Cap elevator 0.75 kW.', basis: estimate() },
    ],
    instruments: [
      { text: 'Application torque per head (servo heads read it directly; the audit tester confirms it).' },
      { text: 'Cap present and cap height sensors.' },
      { text: 'Chuck insert cycle counters.' },
    ],
    interlocks: [
      { text: 'Guard doors stop it (stop category 1) and need a person to reset, as on the filler.' },
      {
        text: 'It stops itself after five low-torque bottles in a row from one head, and the bottles go to reject.',
        basis: estimate(),
      },
      {
        text:
          'It stops with the filler: the two are a monoblock and share one drive and starwheels, ' +
          'so a stop of either stops both at once, and filled bottles never stand open.',
      },
    ],
    failureModes: [
      {
        name: 'Chuck insert wear (low torque)', code: 'PDE', severity: 'degraded',
        reading: {
          name: 'Application torque, mean of the last 60 caps', unit: 'in·lb', trouble: 'band',
          warning: { at: { low: 12.5, high: 17.5 }, says: 'Below 12.5 or above 17.5' },
          alarm: { at: { low: 12, high: 18 }, says: 'Below 12 or above 18' },
          trip: { says: 'Five low-torque bottles in a row from one head' },
          action: 'The capper stops after five low-torque bottles in a row from one head.',
        },
        basis: citeEstimate('ebottles', 'Application torque of 13 to 17 in·lb for a 28 mm cap on a plastic bottle; the limits are estimates.'),
      },
      { name: 'Clutch magnet weakening (wide torque spread)' },
      {
        name: 'Cap chute jams (minor stops)', code: 'SER',
        reading: {
          name: 'Cap-present sensor gaps', unit: 'gaps in 10 minutes', trouble: 'rises',
          warning: { at: 3, says: '3 in 10 minutes' },
          alarm: { at: 6, says: '6 in 10 minutes' },
          action: 'Minor stop.',
        },
        basis: estimate(),
      },
      { name: 'Cross-threaded or cocked caps' },
      {
        name: 'Removal torque out of range', code: 'PDE',
        reading: {
          name: 'Quality\'s removal torque test', unit: 'in·lb', trouble: 'falls',
          alarm: { at: 6, says: 'Below 6 after 24 h' },
          action: 'Hold the line\'s output since the last good test.',
        },
        basis: cite('ebottles', 'Removal torque of 6 to 8 in·lb after 24 h; Enercon puts removal torque at about half the application torque.'),
      },
    ],
    maintenance: [
      { task: 'Replace the chuck inserts', every: { cycles: 1500000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Check the clutches', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Torque audit of every head',
        every: { hours: 1, when: 'Hourly and at each changeover' },
        by: ['quality'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'Rotating heads.' }, { text: 'Pinch points.' }],
  },
  {
    tag: 'LB-405',
    name: 'Labeller',
    area: 'packaging',
    purpose: 'Applies a front and a back pressure-sensitive label.',
    capacity: [
      { text: '150 bottles a minute.', basis: estimate() },
      { text: 'Label placement within ±0.5 mm.', basis: cite('unitec-label', 'Label placement within ±0.5 mm.') },
      {
        text:
          'It runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [{ text: 'Stainless steel.' }, { text: 'Servo label heads.' }],
    drive: [{ text: '4 kW.', basis: estimate() }],
    instruments: [
      { text: 'Label gap sensors.' },
      { text: 'Web break detection.' },
      { text: 'Roll barcode scanner.' },
      { text: 'Label-present sensor.' },
    ],
    interlocks: [{ text: 'The roll\'s barcode must match the product at each changeover before it runs.' }, { text: 'Guard doors.' }],
    failureModes: [
      {
        name: 'Placement drift, misfeeds and skewed labels', code: 'ERO',
        reading: {
          name: 'Placement error and misfeeds', unit: 'mm; misfeeds per 1,000', trouble: 'band',
          warning: { says: 'Beyond ±0.5 mm, or 2 per 1,000' },
          alarm: { says: 'Beyond ±0.8 mm, or 3 per 1,000 or 3 in a row' },
          action: 'Stop and clean the sensors.',
        },
        basis: citeEstimate('unitec-label', 'Placement within ±0.5 mm; the other limits are estimates.'),
      },
      { name: 'Web breaks', on: ['heads'] },
      { name: 'Sensor dirt', on: ['heads'] },
    ],
    maintenance: [
      {
        task: 'Clean the adhesive roller',
        every: { hours: 40 },
        by: ['operator'],
        basis: cite('unitec-label', 'Adhesive roller cleaned every 40 hours of running.'),
      },
      { task: 'Clean the peel edge', every: { hours: 200 }, by: ['operator'], basis: cite('unitec-label', 'Peel edge cleaned every 200 hours.') },
      {
        task: 'Calibrate the sensors', on: ['heads'],
        every: { hours: 500 },
        by: ['maintenance'],
        basis: cite('unitec-label', 'Sensors calibrated every 500 hours.'),
      },
      { task: 'Full audit', on: ['heads'], every: { hours: 1000 }, by: ['maintenance'], basis: cite('unitec-label', 'A full audit every 1,000 hours.') },
      { task: 'Change the label rolls', every: { when: 'On the low-roll warning' }, by: ['operator'], basis: estimate() },
    ],
    hazards: [{ text: 'Pinch points at the applicator.' }],
  },
  {
    tag: 'CD-406',
    name: 'Lot and date coder',
    area: 'packaging',
    purpose: 'Prints the lot, best-before date and time on each bottle\'s shoulder.',
    capacity: [{ text: 'Continuous ink jet, two lines of text at line speed.', basis: estimate() }],
    materials: [{ text: 'Printhead in stainless steel.' }, { text: 'Ink and make-up fluid cartridges.' }],
    drive: [{ text: '0.2 kW.', basis: estimate() }],
    instruments: [
      { text: 'Ink viscosity and level.' },
      { text: 'Make-up level.' },
      { text: 'Printhead status.' },
      { text: 'Print confirmation.' },
    ],
    interlocks: [{ text: 'The line does not start unless the coder\'s message matches the batch now filling.' }],
    failureModes: [
      { name: 'Nozzle blockage', on: ['printhead'] },
      { name: 'Ink viscosity drift', on: ['printhead'] },
      { name: 'Empty cartridges', on: ['printhead'] },
      {
        name: 'Print missing or unreadable (caught by VI-408)', on: ['printhead'], code: 'NOO',
        reading: {
          name: 'Vision code read rate', unit: '%', trouble: 'falls',
          warning: { at: 99.5, says: 'Below 99.5%' },
          alarm: { at: 99, says: 'Below 99%' },
          action: 'Stop; reprint check.',
        },
        basis: estimate(),
      },
      {
        name: 'Core due', on: ['printhead'], severity: 'incipient',
        reading: {
          name: 'Core hours', unit: 'h', trouble: 'rises',
          warning: { at: 13000, says: '13,000' },
          alarm: { at: 14000, says: '14,000' },
          action: 'Service the core.',
        },
        basis: cite('videojet', 'Up to 14,000 hours of core life, with an alert when due.'),
      },
    ],
    maintenance: [
      {
        task: 'Core service', on: ['printhead'],
        every: { hours: 14000, when: 'Up to 14,000 h' },
        by: ['maintenance'],
        basis: cite('videojet', 'Up to 14,000 hours of core life.'),
      },
      { task: 'Change the cartridges', every: { when: 'As they run out' }, by: ['operator'], basis: estimate() },
      { task: 'Clean the printhead', every: { days: 7 }, by: ['operator'], basis: estimate() },
    ],
    hazards: [{ text: 'Solvent ink vapour.' }, { text: 'Flammable make-up fluid.' }],
  },
  {
    tag: 'CW-407',
    name: 'Checkweigher with reject',
    area: 'packaging',
    purpose: 'Weighs every bottle and rejects any outside its limits.',
    capacity: [
      { text: '150 bottles a minute, weighing to a standard deviation of 0.3 g.', basis: estimate() },
      {
        text: 'Automatic checkweighers are governed by OIML R51 rather than the non-automatic scale rules.',
        basis: estimate('The plant\'s own statement; no source is linked for it.'),
      },
      {
        text:
          'It runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [{ text: 'Stainless steel.' }, { text: 'Air-blast reject into a locked bin.' }],
    drive: [{ text: '1 kW plus compressed air.', basis: estimate() }],
    instruments: [
      { text: 'Each weight.' },
      { text: 'The running mean and standard deviation.' },
      { text: 'Reject confirmation.' },
      { text: 'Bin full.' },
      { text: 'Metal-free test pack results.' },
    ],
    interlocks: [
      { text: 'A failed reject confirmation or a full bin stops the line, so a bad bottle never passes because the reject failed.' },
      {
        text: 'Light bottles below 502.0 g are always rejected.',
        basis: citeEstimate(
          'eec76-211',
          'T1 of Directive 76/211/EEC: the nominal 500 mL less one tolerable negative error of 15 mL is 485 mL, or 502.0 g at 1.035 g/mL.',
        ),
      },
    ],
    failureModes: [
      {
        name: 'Zero drift and span drift', on: ['weigh-cell'], code: 'AIR',
        reading: {
          name: 'Test pack weight against its known weight', unit: 'g', trouble: 'rises',
          warning: { at: 0.3, says: '0.3 g' },
          alarm: { at: 0.5, says: '0.5 g' },
          action: 'Recalibrate; hold output since the last good check.',
        },
        basis: citeEstimate('checkweigher', 'Test pack checks at each shift start and changeover; the limits are estimates.'),
      },
      {
        name: 'Reject mechanism failure', on: ['rejector'], code: 'FTF', severity: 'critical',
        reading: {
          name: 'Reject confirmation sensor', unit: 'failed confirmations', trouble: 'rises',
          alarm: { at: 1, says: 'One failed confirmation' },
          action: 'The line stops.',
        },
        basis: estimate('Fail-safe design, an estimate.'),
      },
    ],
    maintenance: [
      {
        task: 'Reject test with a test pack, 20 passes',
        every: { when: 'At the start of every shift and at each changeover' },
        by: ['operator'],
        basis: cite('checkweigher', 'Test pack checks at each shift start and changeover.'),
      },
      {
        task: 'Calibration',
        every: { days: 1, when: 'Daily or at each product change' },
        by: ['quality'],
        basis: cite('checkweigher', 'Calibration daily or at each product change.'),
      },
      { task: 'Calibration with a certificate', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'None beyond the line\'s.' }],
  },
  {
    tag: 'VI-408',
    name: 'Vision inspection',
    area: 'packaging',
    purpose: 'Checks every bottle\'s cap height, label presence and position, and that the code is present and readable.',
    capacity: [
      { text: '150 bottles a minute.', basis: estimate() },
      {
        text:
          'It runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [{ text: 'Cameras and LED lights in stainless housings.' }],
    drive: [{ text: '0.3 kW.', basis: estimate() }],
    instruments: [{ text: 'Pass and fail per check.' }, { text: 'False reject rate.' }, { text: 'Light intensity.' }],
    interlocks: [
      {
        text:
          'It shares the checkweigher\'s reject confirmation: a failed reject confirmation or a full bin stops the line, ' +
          'so a bad bottle never passes because the reject failed.',
      },
    ],
    failureModes: [
      {
        name: 'Lighting ageing (false rejects)', code: 'ERO',
        reading: {
          name: 'Rejects later found good', unit: '%', trouble: 'rises',
          warning: { at: 0.5, says: '0.5%' },
          alarm: { at: 1, says: '1%' },
          action: 'Clean, check the lighting and reference.',
        },
        basis: estimate(),
      },
      { name: 'A lens fouled', on: ['cameras'] },
      { name: 'A wrong reference image after changeover', on: ['cameras'] },
    ],
    maintenance: [
      { task: 'Clean the lenses', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      { task: 'Check the reference images', every: { when: 'At each changeover' }, by: ['quality'], basis: estimate() },
    ],
    hazards: [{ text: 'None beyond the line\'s.' }],
  },
  {
    tag: 'CV-409',
    name: 'Conveyors and accumulation',
    area: 'packaging',
    purpose: 'Carry bottles and cases between machines and hold the accumulation that decouples them.',
    capacity: [
      { text: 'Table-top chain conveyors at up to 150 bottles a minute.', basis: estimate() },
      { text: 'Three accumulation tables.', basis: estimate() },
      {
        text:
          'The accumulation tables hold about three minutes of empty bottles before the filler, two minutes of capped bottles before the labeller ' +
          'and two minutes before the case packer, so a short stop downstream does not stop the filler and a short stop upstream does not starve the packer.',
        basis: estimate(),
      },
      {
        text:
          'Each machine runs faster than the line\'s 120 bottles a minute so that it can empty its accumulation after a stop: ' +
          'the filler is the constraint, and the rest are rated at 125 to 150% of its speed.',
        basis: estimate(),
      },
    ],
    materials: [{ text: 'Stainless steel frames.' }, { text: 'Plastic chains.' }, { text: 'Lubricated by dry lube.' }],
    drive: [{ text: 'About 15 drives of 0.75 to 1.5 kW each.', basis: estimate() }],
    instruments: [{ text: 'Photoeyes for full, low and jammed.' }, { text: 'Motor currents.' }],
    interlocks: [
      { text: 'A photoeye blocked for more than 3 seconds is a jam.', basis: estimate() },
      { text: 'Each drive stops on overload.' },
    ],
    failureModes: [
      {
        name: 'Jams', code: 'SER',
        reading: {
          name: 'Photoeye blocked', unit: 's', trouble: 'rises',
          alarm: { at: 3, says: 'Blocked over 3 s' },
          action: 'The conveyor stops; a minor stop.',
        },
        basis: estimate(),
      },
      {
        name: 'Chain wear and stretch', code: 'STD', severity: 'incipient',
        reading: {
          name: 'Chain elongation', unit: '%', trouble: 'rises',
          warning: { at: 2, says: '2%' },
          alarm: { at: 3, says: '3%' },
          action: 'Replace the chain.',
        },
        basis: estimate(),
      },
      {
        name: 'Drive overload', code: 'OHE', severity: 'degraded',
        reading: {
          name: 'Motor current', unit: '% of full-load current', trouble: 'rises',
          warning: { at: 105, says: '105% for 60 s' },
          alarm: { at: 110, says: '110%' },
          trip: { says: 'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting' },
          action: 'A class 10 overload relay stops the drive, tripping in 4 to 10 s at 7.2 times its setting.',
        },
        basis: citeEstimate(
          'tesys',
          'Class 10 overload relay, which trips in 4 to 10 s at 7.2 times its setting; the warning and alarm levels are estimates.',
        ),
      },
    ],
    maintenance: [
      { task: 'Clean the line\'s guides, sensors and lenses', every: { when: 'Each shift' }, by: ['operator'], basis: estimate() },
      { task: 'Check the chains for wear', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
      { task: 'Service the gearmotors', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
      {
        task: 'Replace a chain when its elongation crosses its warning limit',
        every: { when: 'On condition' },
        by: ['maintenance'],
        basis: estimate(),
      },
    ],
    hazards: [{ text: 'Pinch points at transfers.' }],
  },
  {
    tag: 'CE-410, PK-411 and CS-412',
    name: 'Case erector, case packer and case sealer',
    area: 'packaging',
    purpose: 'Form a case from a flat blank, put 12 bottles in it and seal it.',
    capacity: [{ text: '12 cases a minute each (the line makes 10).', basis: estimate() }],
    materials: [
      { text: 'Stainless steel frames.' },
      { text: 'Hot-melt glue units.' },
      { text: 'Vacuum suction cups.' },
      { text: 'The packer\'s pick-and-place head.' },
    ],
    drive: [
      { text: '3 to 5 kW each with servos.', basis: estimate() },
      { text: 'Hot-melt units 3 kW.', basis: estimate() },
    ],
    instruments: [
      { text: 'Glue temperature.' },
      { text: 'Vacuum level.' },
      { text: 'Blank magazine low.' },
      { text: 'Bottle count per case.' },
      { text: 'Case present.' },
    ],
    interlocks: [
      { text: 'Guard doors and light curtains stop them (stop category 1) and need a person to reset.' },
      { text: 'No case, no pack.' },
    ],
    failureModes: [
      {
        name: 'Glue too cold or nozzle blocked (open cases)', code: 'PDE',
        reading: {
          name: 'Hot-melt temperature at CE-410 and CS-412', unit: '°C', trouble: 'falls',
          warning: { says: '10 °C below setpoint' },
          alarm: { says: '20 °C below setpoint' },
          action: 'Stop; cases not glued go to reject.',
        },
        basis: estimate(),
      },
      { name: 'Suction cup wear (dropped blanks)', on: ['case-erector', 'case-packer', 'former', 'pick-head'] },
      { name: 'Miscounted cases', on: ['case-packer', 'pick-head'] },
      { name: 'Jams', on: ['case-erector', 'case-packer', 'case-sealer', 'former', 'pick-head', 'sealer'] },
    ],
    maintenance: [
      { task: 'Change the suction cups of CE-410 and PK-411', on: ['case-erector', 'case-packer', 'former', 'pick-head'], every: { hours: 500 }, by: ['maintenance'], basis: estimate() },
      { task: 'Clean the glue nozzles', every: { days: 7 }, by: ['operator'], basis: estimate() },
      { task: 'Clean the hot-melt tank', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'Hot melt burns at 160 to 180 °C.', basis: estimate() }, { text: 'Pinch points.' }],
  },
  {
    tag: 'PZ-413',
    name: 'Palletiser',
    area: 'packaging',
    purpose: 'Stacks cases on a pallet, 18 cases a layer, 6 layers.',
    capacity: [
      { text: 'A robot with a vacuum gripper, 12 cases a minute.', basis: estimate() },
      { text: 'A pallet every 11 minutes at line rate.', basis: estimate() },
      {
        text:
          'A compressed-air gripper of this kind, OnRobot\'s VGP30, works from 5 to 60% vacuum, with 30% common for cardboard boxes, ' +
          'and lifts up to 30 kg of cardboard boxes.',
        basis: cite('vgp30', 'VGP30 vacuum gripper: 5 to 60% vacuum, 30% common for cardboard boxes, up to 30 kg of cardboard boxes.'),
      },
      { text: 'A full case weighs about 7 kg.', basis: estimate() },
    ],
    materials: [{ text: 'A fenced cell with a light curtain at the pallet exit.' }, { text: 'Pallet dispenser.' }],
    drive: [
      { text: 'Robot 6 kW.', basis: estimate() },
      { text: 'Vacuum generators on compressed air.', basis: estimate() },
    ],
    instruments: [
      { text: 'Gripper vacuum level.' },
      { text: 'Case count.' },
      { text: 'Pallet present.' },
      { text: 'Robot joint torques.' },
    ],
    interlocks: [
      {
        text:
          'The robot stops when the cell gate opens or the light curtain is broken, ' +
          'and restarts only after a person resets it from outside the cell.',
      },
    ],
    failureModes: [
      {
        name: 'Vacuum loss (dropped cases)', code: 'LOO', severity: 'degraded',
        reading: {
          name: 'Gripper vacuum, against a 30% target', unit: '% of full vacuum', trouble: 'falls',
          warning: { at: 25, says: 'Below 25%' },
          alarm: { at: 20, says: 'Below 20%' },
          action: 'The robot stops before lifting.',
        },
        basis: citeEstimate(
          'vgp30',
          '30% vacuum is common for cardboard boxes and the gripper reaches at most 60%; the limits are estimates.',
        ),
      },
      { name: 'Suction cup wear', on: ['gripper'] },
      { name: 'Pallet dispenser jams', on: ['robot'] },
      { name: 'Robot gear wear' },
    ],
    maintenance: [
      { task: 'Change the gripper cups', every: { hours: 1000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Grease the robot\'s reducers', every: { hours: 10000 }, by: ['maintenance'], basis: estimate() },
      { task: 'Test the cell\'s gate switch and light curtain', every: { days: 30 }, by: ['maintenance'], basis: estimate() },
    ],
    hazards: [{ text: 'The robot\'s reach.' }, { text: 'Falling cases.' }],
  },
  {
    tag: 'SW-414 and PL-415',
    name: 'Stretch wrapper and pallet labeller',
    area: 'packaging',
    purpose:
      'Wrap each pallet in stretch film so it travels in one piece, and label it with a scannable label that names its contents and lots.',
    capacity: [
      { text: 'Turntable wrapper, 30 pallets an hour.', basis: estimate() },
      { text: 'Print-and-apply labeller putting a GS1 pallet label on two faces.', basis: estimate() },
    ],
    materials: [{ text: 'Steel frame.' }, { text: 'Powered pre-stretch carriage.' }],
    drive: [
      { text: '3 kW wrapper.', basis: estimate() },
      { text: '0.5 kW labeller.', basis: estimate() },
    ],
    instruments: [
      { text: 'Film force.' },
      { text: 'Film break detection.' },
      { text: 'Rotations.' },
      { text: 'Label printed and verified by scanner.' },
    ],
    interlocks: [
      { text: 'The turntable stops when its zone\'s photoeye or gate trips.' },
      { text: 'A pallet whose label does not scan is held at the exit.' },
    ],
    failureModes: [
      {
        name: 'Film breaks', code: 'SER',
        reading: {
          name: 'Film breaks', unit: 'breaks per roll', trouble: 'rises',
          warning: { at: 3, says: '3' },
          alarm: { at: 7, says: '7' },
          action: 'Clean the pre-stretch rollers, check film and settings.',
        },
        basis: cite('lantech', '3 to 7 film breaks a roll are typical on high-speed wrappers; Lantech lists seven causes.'),
      },
      { name: 'Label jams and failed scans', on: ['pallet-labeller', 'applicator'] },
    ],
    maintenance: [
      { task: 'Clean the pre-stretch rollers', every: { days: 7 }, by: ['operator'], basis: estimate() },
      { task: 'Turntable bearings', every: { days: 365 }, by: ['maintenance'], basis: estimate() },
      { task: 'Clean the pallet labeller\'s printhead', every: { when: 'At each ribbon change' }, by: ['operator'], basis: estimate() },
    ],
    hazards: [{ text: 'The turning pallet.' }, { text: 'Forklift traffic at the exit.' }],
  },
];
