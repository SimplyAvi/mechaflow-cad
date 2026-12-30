/* The car plant's machining shop: the castings and forgings cut to size on lines of CNC machines, the crankshaft
 * hardened, ground and balanced, the connecting rods split, the gears cut, case-hardened and ground, and the
 * differential built and its backlash set. */
import type { AreaDef, BufferDef, SourceDef, StationDef } from '../../sim';
import { crew, drillBroken, estimate, furnace, gripJam, kit, machineCell, machiningCentres, MODELS, robots, signal, source } from './kit';

const seatsKit = kit('head-machining', 'the valve seats and guides');

export const areas: AreaDef[] = [
  { id: 'machining', name: 'Machining shop', does: 'Machines the castings and forgings into finished engine, gearbox and chassis parts.' },
];

export const buffers: BufferDef[] = [
  { ...seatsKit.buffer, area: 'machining' },
  { id: 'block-store', name: 'Machined block sets', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'head-store', name: 'Machined cylinder heads', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'crank-store', name: 'Finished crankshafts', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'rod-store', name: 'Finished connecting rod sets', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'case-store', name: 'Machined gearbox cases', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'gear-store', name: 'Finished gear sets', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'diff-store', name: 'Finished differentials', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
  { id: 'knuckle-store', name: 'Machined knuckle pairs', capacity: 20, measure: 'count', kind: 'rack', area: 'machining', initial: 6 },
];

export const sources: SourceDef[] = [seatsKit.source];

const loader = (id: string, does: string) => robots(id, 1, 'loading robot', MODELS.largeHandler, does, [gripJam('Part not seated in the fixture', 150)]);

export const stations: StationDef[] = [
  {
    id: 'block-machining', name: 'Block machining line', area: 'machining', kind: 'machining-line', cycleSeconds: 48,
    does: 'Six horizontal machining centres mill the faces, bore and hone the cylinders, line-bore the crank bearings with the bedplate fitted, and drill the oil and water ways; the cam carrier and timing cover are machined beside them.',
    processes: ['machining'],
    inputs: [{ buffer: 'engine-castings-store', take: 1 }], output: { buffer: 'block-store', make: 1, unitName: 'Machined block set' },
    cell: machineCell,
    equipment: [
      { ...machiningCentres('hmc', 6, 'horizontal machining centres', 'Twin-pallet machines, one operation each, Op 10 to Op 60.', 'Cylinder bore out of tolerance', 400, 40),
        model: { name: 'Heller H 2000', basis: source('MTD CNC: MAHLE Powertrain block line', 'https://mtdcnc.com/?p=19570') } },
      { id: 'hone', name: 'Honing machine', kind: 'machine', does: 'Hones the bores to a cross-hatch the piston rings bed into.', failureModes: [gripJam('Honing stone broken', 400)] },
      { id: 'washer', name: 'Part washer and leak tester', kind: 'machine', does: 'Washes chips out of every passage and pressure-tests the water and oil jackets.', failureModes: [] },
      loader('loader', 'Loads and unloads the machines and turns the block between operations.'),
    ],
  },
  {
    id: 'head-machining', name: 'Head machining line', area: 'machining', kind: 'machining-line', cycleSeconds: 52,
    does: 'Machines the head\'s deck, ports and cam journals, presses in the valve seats and guides, and finish-cuts them in one pass so each valve seals.',
    processes: ['machining', 'assembly'],
    inputs: [{ buffer: 'head-castings-store', take: 1 }, seatsKit.input], output: { buffer: 'head-store', make: 1, unitName: 'Machined cylinder head' },
    cell: machineCell,
    equipment: [
      machiningCentres('hmc', 5, 'machining centres', 'Mill the deck and faces and drill the bolt, oil and water holes.', 'Valve seat out of tolerance', 500, 20),
      { id: 'press', name: 'Seat and guide press', kind: 'machine', does: 'Presses the cooled seats and guides into the warm head.', failureModes: [gripJam('Seat not pressed home', 300)] },
      loader('loader', 'Loads the machines and the press.'),
    ],
  },
  {
    id: 'crank-line', name: 'Crankshaft line', area: 'machining', kind: 'machining-line', cycleSeconds: 54,
    does: 'Turns and drills the crankshaft, hardens its journals and pins by induction, grinds them, rolls the fillets and balances the shaft by drilling its counterweights.',
    processes: ['machining', 'induction-hardening', 'grinding', 'balancing'],
    inputs: [{ buffer: 'crank-forgings', take: 1 }], output: { buffer: 'crank-store', make: 1, unitName: 'Crankshaft' },
    cell: machineCell,
    equipment: [
      machiningCentres('turning', 2, 'turn-broach machines', 'Rough the journals and pins and drill the oil holes.', 'Crank journal out of tolerance', 600),
      furnace('induction', 'Induction hardener', 'Hardens each journal and pin to at least 650 HV at a quarter millimetre deep.', [['Fillet hardness', 'at least 650 HV at 250 µm']], 3000,
        source('US patent 12180995: crankshaft process', 'https://patents.google.com/patent/US12180995B2'), 'induction'),
      {
        ...machiningCentres('grinders', 4, 'CBN crankshaft grinders', 'Finish-grind the journals, pins and fillets, about 60 s a grinder.', 'Crank journal out of round', 800),
        model: { name: 'CNC crankshaft grinder', basis: source('US patent 9321140: crankshaft grinding line', 'https://patents.google.com/patent/US9321140B2/en') },
      },
      {
        id: 'balancer', name: 'Balancing machine', kind: 'machine', does: 'Spins each shaft, measures its unbalance and drills the counterweights to correct it.',
        model: { name: 'Schenck RoTec SBRK-C', basis: source('Schenck RoTec SBRK-C balancing machines', 'https://schenck-rotec.com/products/product-finder/product-detail-page/en-320-sbrk-c-520-sbrk-c-720-sbrk-c.html') },
        spec: [['Workpiece', 'up to 30 kg and 650 mm']],
        failureModes: [drillBroken(500)],
      },
    ],
  },
  {
    id: 'rod-line', name: 'Connecting rod line', area: 'machining', kind: 'machining-line', cycleSeconds: 50,
    does: 'Grinds the rods\' faces, notches the big end with a laser and cracks the cap off at 1,600 kN, then bolts it back, bores and hones it.',
    processes: ['grinding', 'fracture-splitting', 'machining', 'assembly'],
    inputs: [{ buffer: 'rod-forgings', take: 1 }], output: { buffer: 'rod-store', make: 1, unitName: 'Connecting rod set' },
    cell: machineCell,
    equipment: [
      {
        id: 'splitter', name: 'Fracture splitting machine', kind: 'machine', does: 'Wedges the big end apart at its notch in one impact so the cap fits back only one way.',
        spec: [['Splitting load', '1,600 kN at 330 mm/s']],
        model: { name: 'Hydraulic fracture splitting machine', basis: source('Fracture splitting of C70S6 connecting rods', 'https://dergipark.org.tr/en/download/article-file/165568') },
        failureModes: [gripJam('Cap did not split cleanly', 300)],
      },
      machiningCentres('hmc', 3, 'machining centres', 'Bore and hone the big and small ends and drill the bolt holes.', 'Rod bore out of tolerance', 600),
      loader('loader', 'Moves the rods between the machines.'),
    ],
  },
  {
    id: 'case-machining', name: 'Gearbox case line', area: 'machining', kind: 'machining-line', cycleSeconds: 50,
    does: 'Mills the joint faces of both case halves, bores the bearing seats in line, and leak-tests each half.',
    processes: ['machining'],
    inputs: [{ buffer: 'gearbox-castings-store', take: 1 }], output: { buffer: 'case-store', make: 1, unitName: 'Machined gearbox case pair' },
    cell: machineCell,
    equipment: [
      machiningCentres('hmc', 4, 'horizontal machining centres', 'Two operations for each half.', 'Bearing seat out of tolerance', 500),
      loader('loader', 'Loads the machines and the leak tester.'),
    ],
  },
  {
    id: 'gear-line', name: 'Gear line', area: 'machining', kind: 'gear-line', cycleSeconds: 54,
    does: 'Hobs the teeth of the shafts and gears, case-hardens them in a low-pressure carburizing furnace in the line, and grinds the tooth flanks of all but the reverse idler.',
    processes: ['gear-cutting', 'carburizing', 'grinding'],
    inputs: [{ buffer: 'gear-forgings', take: 1 }], output: { buffer: 'gear-store', make: 1, unitName: 'Gear set' },
    cell: machineCell,
    equipment: [
      {
        ...machiningCentres('hobbers', 3, 'dry hobbing machines', 'Cut the teeth with a carbide hob and no coolant, about 22 s a pinion.', 'Gear tooth profile out of tolerance', 700),
        model: { name: 'Gleason Genesis 130H', basis: source('Gear Solutions: dry hobbing at Allison Transmission', 'https://gearsolutions.com/features/case-study-allison-transmission-test-drives-gleason-genesis/') },
      },
      furnace('carburizing', 'Low-pressure carburizing furnace', 'Diffuses carbon into the tooth surfaces under vacuum with acetylene, then quenches them in high-pressure gas.', [['Chambers', 'up to 10 a system'], ['Quench', 'high-pressure gas']], 2500,
        source('Gear Solutions: low-pressure carburizing for transmissions', 'https://gearsolutions.com/features/low-pressure-carburizing-for-transmissions/')),
      {
        ...machiningCentres('grinders', 2, 'generating gear grinders', 'Grind the hardened flanks with a threaded wheel at 80 m/s.', 'Gear flank ground off profile', 1500),
        model: { name: 'Reishauer RZ', basis: source('Gear Solutions: continuous generating grinding', 'https://gearsolutions.com/features/continuous-generation-grinding/') },
      },
    ],
  },
  {
    id: 'diff-line', name: 'Differential line', area: 'machining', kind: 'assembly-line', cycleSeconds: 50,
    does: 'Machines the differential case, cuts the final drive and side gears, builds the differential and sets its backlash.',
    processes: ['machining', 'gear-cutting', 'assembly'],
    inputs: [{ buffer: 'diff-castings-store', take: 1 }], output: { buffer: 'diff-store', make: 1, unitName: 'Differential' },
    cell: machineCell,
    equipment: [
      machiningCentres('lathes', 2, 'turning centres', 'Turn the case and bore its bearing and pinion seats.', 'Differential case bore out of tolerance', 600),
      {
        id: 'backlash', name: 'Backlash setting station', kind: 'machine',
        does: 'Turns the gears through a full revolution, measures their backlash and selects the shim that sets it.',
        spec: [['Cycle', '50 s'], ['Repeatability', '0.012 mm']],
        model: { name: 'ABB dynamic backlash setting', basis: source('ABB Test Technology: dynamic backlash setting', 'https://library.e.abb.com/public/56e8174afd16c59385257179005fa4cc/Test%20technology%20-Dynamic%20Backlash_setting%20nut%20adjust%20or%20shim%20select.pdf') },
        signals: [signal('probe-drift', 'Backlash probe drift', 'µm', { start: 0, warn: 8, limit: 12, rise: 0.02 }, estimate('Checked against a master differential each shift.'))],
        failureModes: [{
          id: 'probe', name: 'Backlash probe out of calibration', cause: 'wear', signal: 'probe-drift', effect: 'defects', defectRate: 0.2, defect: 'Differential backlash out of tolerance',
          priority: 'medium', repair: { minutes: 15, by: 'maintenance', steps: ['Measure the master differential', 'Recalibrate the probe'], resets: ['probe-drift'], lockout: false },
        }],
      },
      crew('builders', 2, 'Fit the side and pinion gears and the shaft in the case.', 'builder'),
    ],
  },
  {
    id: 'knuckle-machining', name: 'Knuckle machining cell', area: 'machining', kind: 'machining-cell', cycleSeconds: 50,
    does: 'Machines the bearing bore, strut clamp and ball joint taper of each pair of steering knuckles.',
    processes: ['machining'],
    inputs: [{ buffer: 'knuckle-castings-store', take: 1 }], output: { buffer: 'knuckle-store', make: 1, unitName: 'Knuckle pair' },
    cell: machineCell,
    equipment: [
      machiningCentres('hmc', 2, 'horizontal machining centres', 'One left and one right knuckle on each pallet.', 'Knuckle bearing bore out of tolerance', 600),
      loader('loader', 'Loads the pallets.'),
    ],
  },
];
