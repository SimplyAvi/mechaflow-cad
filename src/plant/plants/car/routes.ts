/* How each line of the MF-1 parts list reaches the car: a part the plant makes runs through its processes at the
 * stations that do them, in the order the list gives, and a bought part arrives from its suppliers at the station
 * that fits it. The processes, quantities and joins are the list's own; this file says only where each happens. */
import { mf1 } from '../../../car/design';
import type { PartRoute } from '../../sim';

/** Where a made part's processes run, one station for each process the parts list names, and where it is fitted. */
export const MADE: Record<string, { at: string[]; fittedAt: string }> = {
  // The body in white: the floor line presses the underbody's panels, line A the sides and roof, the hot stamping
  // line the hardened side inners; the roof bows go into the body at framing with the roof.
  'body.front-floor': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.rear-floor': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.front-structure': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.dash-cowl': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.rear-structure': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.cross-members': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.brackets': { at: ['press-floor'], fittedAt: 'underbody' },
  'body.side-outer': { at: ['press-outer'], fittedAt: 'sides' },
  'body.side-inner': { at: ['press-hot'], fittedAt: 'sides' },
  'body.roof-panel': { at: ['press-outer'], fittedAt: 'framing' },
  'body.roof-bows': { at: ['press-floor'], fittedAt: 'framing' },
  'body.hood': { at: ['press-closures', 'closures'], fittedAt: 'closures' },
  'body.front-door-shell': { at: ['press-closures', 'closures'], fittedAt: 'closures' },
  'body.rear-door-shell': { at: ['press-closures', 'closures'], fittedAt: 'closures' },
  'body.tailgate-shell': { at: ['press-closures', 'closures'], fittedAt: 'closures' },
  'body.front-fender': { at: ['press-closures'], fittedAt: 'closures' },
  'body.sealer': { at: ['sealing'], fittedAt: 'sealing' },
  'body.paint': { at: ['topcoat'], fittedAt: 'topcoat' },
  'body.front-fascia': { at: ['fascia-molding', 'fascia-paint'], fittedAt: 'ga-final' },
  'body.rear-fascia': { at: ['fascia-molding', 'fascia-paint'], fittedAt: 'ga-final' },
  'chassis.front-subframe': { at: ['chassis-press', 'chassis-weld'], fittedAt: 'module-line' },
  'chassis.lower-arm': { at: ['chassis-press', 'chassis-weld', 'chassis-weld'], fittedAt: 'module-line' },
  'chassis.twist-beam': { at: ['chassis-press', 'chassis-weld'], fittedAt: 'module-line' },
  'chassis.knuckle': { at: ['knuckle-castings', 'knuckle-machining'], fittedAt: 'module-line' },
  'engine.cylinder-block': { at: ['engine-castings', 'block-machining'], fittedAt: 'engine-assembly' },
  'engine.bedplate': { at: ['engine-castings', 'block-machining'], fittedAt: 'engine-assembly' },
  'engine.cam-carrier': { at: ['engine-castings', 'block-machining'], fittedAt: 'engine-assembly' },
  'engine.timing-cover': { at: ['engine-castings', 'block-machining'], fittedAt: 'engine-assembly' },
  'engine.crankshaft': { at: ['crank-forge', 'crank-line', 'crank-line', 'crank-line', 'crank-line'], fittedAt: 'engine-assembly' },
  'engine.piston': { at: ['piston-castings', 'piston-castings', 'piston-castings'], fittedAt: 'engine-assembly' },
  'engine.connecting-rod': { at: ['rod-forge', 'rod-line', 'rod-line'], fittedAt: 'engine-assembly' },
  'engine.cylinder-head': { at: ['head-castings', 'head-castings', 'head-machining'], fittedAt: 'engine-assembly' },
  'drivetrain.gearbox-case': { at: ['gearbox-castings', 'case-machining'], fittedAt: 'gearbox-assembly' },
  'drivetrain.input-shaft': { at: ['gear-forge', 'gear-line', 'gear-line', 'gear-line'], fittedAt: 'gearbox-assembly' },
  'drivetrain.output-shaft': { at: ['gear-forge', 'gear-line', 'gear-line', 'gear-line'], fittedAt: 'gearbox-assembly' },
  'drivetrain.reverse-idler': { at: ['gear-forge', 'gear-line', 'gear-line'], fittedAt: 'gearbox-assembly' },
  'drivetrain.differential': { at: ['diff-castings', 'diff-line', 'diff-line', 'diff-line'], fittedAt: 'gearbox-assembly' },
  'interior.cross-car-beam': { at: ['beam-cell', 'beam-cell'], fittedAt: 'cockpit-line' },
};

/** The station that fits each bought part, which its suppliers deliver to in build order. */
const BOUGHT: Record<string, string[]> = {
  closures: ['body.hood-hinges-latch', 'body.body-fasteners'],
  'engine-castings': ['engine.cylinder-liner'],
  'head-machining': ['engine.valve-seat', 'engine.valve-guide'],
  'head-assembly': [
    'engine.intake-camshaft', 'engine.exhaust-camshaft', 'engine.cam-phaser', 'engine.phaser-valve', 'engine.intake-valve',
    'engine.exhaust-valve', 'engine.valve-spring', 'engine.valve-retainer', 'engine.valve-stem-seal', 'engine.tappet',
  ],
  'engine-assembly': [
    'engine.main-bearing', 'engine.thrust-washer', 'engine.crank-damper', 'engine.crank-seals', 'engine.flywheel',
    'engine.piston-rings', 'engine.piston-pin', 'engine.pin-circlip', 'engine.rod-bearing', 'engine.rod-bolt',
    'engine.head-gasket', 'engine.head-bolt', 'engine.cam-cover',
    'engine.timing-chain', 'engine.chain-guides', 'engine.chain-tensioner', 'engine.crank-sprocket',
    'engine.oil-pan', 'engine.oil-pump', 'engine.oil-pickup', 'engine.oil-filter', 'engine.oil-pressure-switch', 'engine.oil-level-sensor',
    'engine.oil-drain-plug', 'engine.dipstick', 'engine.oil-filler-cap', 'engine.piston-cooling-jet',
    'engine.water-pump', 'engine.thermostat', 'engine.coolant-temp-sensor',
    'engine.throttle-body', 'engine.intake-manifold', 'engine.map-sensor', 'engine.pcv-valve',
    'engine.fuel-rail', 'engine.injector', 'engine.ignition-coil', 'engine.spark-plug', 'engine.knock-sensor', 'engine.crank-sensor',
    'engine.cam-sensor', 'engine.engine-harness',
    'engine.alternator', 'engine.starter', 'engine.accessory-belt', 'engine.belt-tensioner', 'engine.engine-fasteners',
  ],
  'gearbox-assembly': ['drivetrain.synchronizer', 'drivetrain.shift-mechanism', 'drivetrain.gearbox-bearings', 'drivetrain.reverse-switch'],
  'cockpit-line': [
    'controls.start-button', 'controls.parking-brake-switch', 'controls.hazard-switch', 'controls.climate-panel', 'controls.instrument-cluster',
    'controls.obd-connector', 'controls.column-switches', 'chassis.steering-column', 'chassis.steering-angle-sensor', 'cooling.hvac-module',
    'electrical.head-unit', 'electrical.cabin-fuse-box', 'electrical.body-control-module', 'interior.passenger-airbag', 'interior.instrument-panel',
  ],
  // The engine and gearbox are joined with the clutch between them and built onto the suspension as one module.
  'module-line': [
    'chassis.front-strut', 'chassis.front-spring', 'chassis.strut-mount', 'chassis.front-anti-roll-bar', 'chassis.rear-spring', 'chassis.rear-damper',
    'chassis.steering-rack', 'chassis.tie-rod',
    'brakes.front-disc', 'brakes.front-caliper', 'brakes.front-pads', 'brakes.rear-disc', 'brakes.rear-caliper', 'brakes.rear-pads',
    'wheels.front-hub-bearing', 'wheels.rear-hub-bearing',
    'drivetrain.pressure-plate', 'drivetrain.clutch-disc', 'drivetrain.slave-cylinder', 'drivetrain.left-drive-shaft', 'drivetrain.right-drive-shaft',
    'engine.engine-mount', 'engine.gearbox-mount', 'engine.torque-rod',
    'cooling.ac-compressor', 'exhaust.catalyst', 'exhaust.upstream-o2', 'exhaust.downstream-o2',
  ],
  'ga-trim': [
    'body.door-hardware', 'body.window-regulator', 'body.front-door-glass', 'body.rear-door-glass', 'body.tailgate-struts', 'body.tailgate-lock',
    'body.seals', 'body.fuel-filler-door', 'body.mirror', 'body.antenna', 'body.high-brake-lamp',
    'brakes.master-cylinder', 'brakes.brake-fluid-switch', 'controls.accelerator-pedal', 'controls.brake-pedal', 'controls.clutch-pedal',
    'controls.hood-release', 'drivetrain.clutch-master', 'electrical.speaker', 'electrical.interior-lights', 'electrical.body-harness',
    'electrical.engine-fuse-box', 'interior.front-belt', 'interior.rear-belt', 'interior.curtain-airbag', 'interior.airbag-controller',
    'interior.carpet', 'interior.headliner', 'interior.pillar-trim', 'interior.door-trim', 'interior.mirror-visors',
  ],
  'ga-glazing': ['body.windshield', 'body.rear-window', 'body.quarter-glass'],
  'ga-marriage': [
    'chassis.chassis-fasteners', 'exhaust.front-pipe', 'exhaust.center-muffler', 'exhaust.rear-muffler', 'exhaust.exhaust-hangers',
    'exhaust.heat-shields', 'fuel.fuel-tank', 'fuel.tank-straps', 'fuel.fuel-pump-module', 'fuel.filler-neck', 'fuel.fuel-line',
  ],
  'ga-chassis': [
    'brakes.abs-unit', 'brakes.wheel-speed-sensor', 'brakes.brake-lines', 'body.underbody-panels', 'body.wheel-arch-liner',
    'fuel.evap-canister', 'fuel.purge-valve',
  ],
  'ga-wheels': ['wheels.wheel', 'wheels.tire', 'wheels.tpms-sensor', 'wheels.wheel-bolts'],
  'ga-seats': ['interior.front-seat', 'interior.rear-seat', 'interior.side-airbag'],
  'ga-final': [
    'body.front-bumper-beam', 'body.front-crash-box', 'body.rear-bumper-beam', 'body.grille', 'body.grille-shutter', 'body.rear-spoiler',
    'body.headlamp', 'body.tail-lamp', 'body.front-wiper', 'body.rear-wiper', 'body.washer',
    'cooling.radiator', 'cooling.cooling-fan', 'cooling.expansion-tank', 'cooling.coolant-hoses', 'cooling.condenser', 'cooling.ac-lines',
    'cooling.cabin-filter', 'controls.gear-lever', 'controls.steering-wheel', 'interior.driver-airbag', 'electrical.horn',
    'electrical.reversing-camera', 'electrical.parking-sensor', 'electrical.battery', 'electrical.battery-tray', 'electrical.battery-sensor',
    'electrical.ground-straps', 'engine.air-intake-duct', 'engine.air-filter-box', 'engine.air-filter', 'engine.engine-cover', 'engine.ecu',
    'interior.center-console', 'interior.trunk-trim', 'interior.cargo-cover', 'wheels.repair-kit',
  ],
  'ga-fill': [
    'fluids.engine-oil', 'fluids.coolant', 'fluids.fuel', 'fluids.gear-oil', 'fluids.brake-fluid', 'fluids.refrigerant', 'fluids.washer-fluid',
  ],
  'eol-flash': ['controls.key-fob'],
};

const fitterOf = new Map(Object.entries(BOUGHT).flatMap(([station, ids]) => ids.map(id => [id, station] as const)));

/** The supplier delivery that brings a bought part to the station that fits it: the station's rack of parts in build
 * order, or for a fluid its tank's supply from the bulk store. */
const deliveryOf = (part: string, station: string): string => station === 'ga-fill' ? `${part.slice('fluids.'.length)}-supply` : `kit-${station}`;

/** A route for each line of the parts list this file places; a line it does not is left out, for the plant's tests to
 * find. */
export const parts: PartRoute[] = mf1.parts.flatMap((part): PartRoute[] => {
  const common = { part: part.id, name: part.name, quantity: part.quantity, source: part.source, join: part.join };
  if (part.source === 'make') {
    const made = MADE[part.id];
    if (!made) return [];
    return [{ ...common, steps: part.process.map((process, index) => ({ station: made.at[index], process })), fittedAt: made.fittedAt }];
  }
  const station = fitterOf.get(part.id);
  if (!station) return [];
  return [{ ...common, steps: [], delivery: deliveryOf(part.id, station), fittedAt: station }];
});
