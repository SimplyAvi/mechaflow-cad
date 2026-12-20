/* How the arm's electronics are wired: which pin goes to which, with what wire and how much current, and which
 * pins are left alone on purpose. It is a plan read from the placed parts, not an electrical design: it joins pins
 * by what the library says each one is (a motor coil, a motor supply, a logic supply, a named signal), so the
 * driver and the switch the user chose are wired by their own pins. Which part is which comes from the role tags
 * on components and plan nodes (`wiringRoles.ts`), so it wires a design made from no template too. It simulates nothing; the numbers it sets on the
 * nets are the library's published ratings, or an assumption it says so about. See docs/wiring-electronics.md. */
import { editDocument } from '../precision/documentFile';
import { armTemplateWiring as WIRING, type PinRef } from '../precision/systemTemplates';
import { resolvePart, WIRING_ROLES, type AssemblyDocument, type AssemblyInstance, type Net, type NetPin, type Port, type SignalType, type WiringRole } from '../precision/documents';
import { connectPins, netOf, pinKey, updateNet } from '../precision/wiring';
import { ratingOf, type LibraryItem } from './catalog';
import { electricalPorts, hasRoleKeys, pinRolesOf, ratingWithRole, unreadableText } from './roles';
import { itemFor, sharedView, type LibraryView } from './view';
import { isArmDesign, roleHolders, roleLabels } from './wiringRoles';

/** The places in the plan a part can have, each found by its role tag. */
export type Role = WiringRole;

/** A placed part, with its pins as the library and its connectors give them. */
export interface Wired { role: Role; instance: AssemblyInstance; item: LibraryItem | undefined; ports: Port[] }

/** The pins of a part that match: by the role the library gives them, or by their name. In the order the connector lists them. */
function pinsOf(part: Wired, test: (role: string | undefined, pin: string) => boolean, connector?: string): NetPin[] {
  return part.ports.filter(port => !connector || port.id.endsWith(`:${connector}`)).flatMap(port => {
    const roles = pinRolesOf(port);
    return port.pins.filter(pin => test(roles[pin], pin)).map(pin => ({ instanceId: part.instance.id, portId: port.id, pin }));
  });
}
const matching = (ref: PinRef) => (role: string | undefined, pin: string) => 'role' in ref ? role === ref.role : pin === ref.pin;

/** One end of a planned wire: where it goes, and what to call it when it cannot be found. */
interface End { role: Role; label: string; pick: (part: Wired) => NetPin | null }
/** The end the arm template names for a part: a pin of a library role, or the pin the template chooses. */
function end(role: Role, name: string): End {
  const ref = WIRING.pins[role]?.[name];
  if (!ref) throw Error(`The industrial arm template names no ${name} end for the ${role}.`);
  const label = 'pin' in ref ? ref.pin : `${ref.role.replace(/-/g, ' ')} pin`;
  return { role, label, pick: part => pinsOf(part, matching(ref), ref.connector)[0] ?? null };
}

const SIGNAL_A = 0.05;

/** What a wire carries, and why that figure. A figure from a library rating, or an assumption, said as one. */
interface Load { amps: number | null; basis: string }
const assumed: Load = { amps: SIGNAL_A, basis: 'Assumed: 0.05 A as an upper bound on a logic signal or logic supply, for the heat in the wire. It is above what one controller pin is rated to give, so it is a bound, not the current the pin carries. MechaFlow does not read the board\u2019s own logic current.' };
const rated = (item: LibraryItem | undefined, find: (item: LibraryItem) => ReturnType<typeof ratingOf>, what: string): Load => {
  const rating = item && find(item);
  return rating ? { amps: rating.limit, basis: `${rating.label}, from the library (${what}).` } : { amps: null, basis: `The library gives no ${what} for this part, so no current is entered.` };
};

/** A wire to be run: its pins in the order they are joined (each from the first), the wire it wants and why. */
export interface PlannedWire {
  /** Stable across runs. */
  key: string;
  name: string;
  signal: SignalType;
  gaugeAwg: number;
  /** Null where the library has no rating to enter. */
  currentA: number | null;
  /** Where the current comes from, or that it is an assumption. */
  basis: string;
  /** Why this wire is there. */
  why: string;
  /** The pins that were found, first the one the others are wired from. */
  pins: NetPin[];
  /** Labels of the pins that were found, parallel to `pins`. */
  names: string[];
  /** What could not be found: the part is not placed, or has no such pin. */
  missing: string[];
  state: WireState;
  /** For a conflict: what the pins are on instead. */
  conflict?: string;
}
/** `wired`: all of it is. `to-wire`: none of it is. `to-finish`: some pins are on a net and others are free. `conflict`: its pins are on different nets. */
export type WireState = 'wired' | 'to-wire' | 'to-finish' | 'conflict';

/** A pin the plan leaves alone, and why. */
export interface PlannedUnused { pin: NetPin; name: string; reason: string }

export interface ArmWiringPlan {
  wires: PlannedWire[];
  unused: PlannedUnused[];
  /** The places in the plan no placed part has yet, so wires to them wait. */
  absent: string[];
  /** How many wires and pins `wireTheArm` has yet to do. Zero when the arm is wired as far as its placed parts go. */
  todo: number;
  /** The placed parts whose pins the library gives no role, so the plan cannot find them: why, one sentence each. */
  unreadable: string[];
}

/** What the plan calls its two motor channels and the servo: the arm's own words, or numbers in another design. */
interface Words { channels: readonly { wire: string; motor: string; travel: string }[]; servo: string }
const ARM_WORDS: Words = {
  channels: [{ wire: 'Yaw', motor: 'yaw motor', travel: 'the yaw\u2019s travel' }, { wire: 'Elbow', motor: 'elbow motor', travel: 'the elbow\u2019s travel' }],
  servo: 'gripper servo',
};
const WORDS: Words = {
  channels: [{ wire: 'Motor 1', motor: 'motor 1', travel: 'motor 1\u2019s travel' }, { wire: 'Motor 2', motor: 'motor 2', travel: 'motor 2\u2019s travel' }],
  servo: 'servo',
};

/** The placed parts that have a role in the plan. */
export function armParts(assembly: AssemblyDocument, library: LibraryView = sharedView): Map<Role, Wired> {
  const found = new Map<Role, Wired>();
  const holders = roleHolders(assembly);
  for (const role of WIRING_ROLES) {
    const instance = holders.get(role)?.[0];
    if (instance) found.set(role, { role, instance, item: itemFor(resolvePart(assembly, instance.reference), library), ports: electricalPorts(assembly, instance) });
  }
  return found;
}

interface Spec {
  key: string; name: string; signal: SignalType; gaugeAwg: number; load: Load; why: string; ends: End[];
}

/** The two motion sensors of a wrist control. A design that has neither is asked nothing about them. */
const SENSOR_ROLES = ['hand-sensor', 'forearm-sensor'] as const;
const hasSensors = (parts: Map<Role, Wired>): boolean => SENSOR_ROLES.some(role => parts.has(role));

const TRUNK_AWG = 18, MOTOR_AWG = 20, SERVO_AWG = 20, COIL_AWG = 20, SIGNAL_AWG = 24;
/** The four phases of a stepper in the order its driver's coil pins run: the name the wire is keyed by, and the end the template names. */
const PHASES = ['A+', 'A-', 'B+', 'B-'];
const ends = ['a-plus', 'a-minus', 'b-plus', 'b-minus'];

/** Every wire of the plan, as long as the parts are there to take it. */
function specs(parts: Map<Role, Wired>, words: Words, labels: Record<Role, string>): Spec[] {
  const [first, second] = words.channels as [Words['channels'][number], Words['channels'][number]];
  const item = (role: Role) => parts.get(role)?.item;
  const rail = rated(item('supply'), it => ratingOf(it, 'currentA', 'continuous'), 'rated output current');
  const railWhy = 'the supply\u2019s rated output is the most this wire can be asked to carry';
  const phase = (role: Role) => rated(item(role), it => ratingOf(it, 'currentA', 'continuous'), 'rated current per phase');
  const servo = rated(item('servo'), it => ratingOf(it, 'currentA', 'stall') ?? ratingOf(it, 'currentA'), 'current at stall');
  const coilLoad = rated(item('relay'), it => ratingWithRole(it, 'coil-current'), 'coil current');
  const sensors = hasSensors(parts);
  const sensorEnds = (name: string) => sensors ? SENSOR_ROLES.map(role => end(role, name)) : [];
  const list: Spec[] = [
    { key: 'rail-in', name: '24 V supply', signal: 'power', gaugeAwg: TRUNK_AWG, load: rail, why: `The supply\u2019s output goes to the fuse; ${railWhy}.`, ends: [end('supply', 'out'), end('fuse', 'in')] },
    { key: 'rail-fused', name: '24 V fused', signal: 'power', gaugeAwg: TRUNK_AWG, load: rail, why: `The fuse\u2019s other blade feeds the relay\u2019s common contact and the emergency stop; ${railWhy}.`, ends: [end('fuse', 'out'), end('relay', 'common'), end('stop', 'in')] },
    { key: 'stop-coil', name: 'Stop to relay coil', signal: 'power', gaugeAwg: COIL_AWG, load: coilLoad, why: 'The stop\u2019s normally closed contact is in series with the relay coil: pressing it drops the coil and the relay opens the motor supply. Releasing it closes the contact again, the coil pulls in and motor power comes back with no reset; nothing here needs one. It is 20 AWG, as thin as the 10 A fuse in front of it may protect (the table allows 13 A).', ends: [end('stop', 'out'), end('relay', 'coil-feed')] },
    { key: 'rail-switched', name: '24 V switched', signal: 'power', gaugeAwg: TRUNK_AWG, load: rail, why: `The relay\u2019s normally open contact is the motor supply: both drivers and the servo converter take it from here, so the stop removes all of it; ${railWhy}.`, ends: [end('relay', 'contact'), end('yaw-driver', 'motor-supply'), end('elbow-driver', 'motor-supply'), end('converter', 'in')] },
    {
      key: 'ground', name: 'Ground (0 V)', signal: 'ground', gaugeAwg: TRUNK_AWG, load: rail,
      why: `The supply\u2019s return meets the relay coil, both drivers\u2019 motor ground, the converter, the servo and the controller; ${railWhy}.`,
      ends: [end('converter', 'ground'), end('servo', 'ground'), end('supply', 'return'), end('relay', 'coil-return'), end('yaw-driver', 'motor-ground'), end('elbow-driver', 'motor-ground'), end('controller', 'ground-digital'), end('controller', 'ground-power')],
    },
    { key: 'servo-power', name: 'Servo 6 V', signal: 'power', gaugeAwg: SERVO_AWG, load: servo, why: `The converter\u2019s 6 V output feeds the ${words.servo}, on its own rail.`, ends: [end('converter', 'out'), end('servo', 'supply')] },
    { key: 'servo-signal', name: 'Servo signal', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'A pulse-width pin of the controller sets the servo\u2019s position.', ends: [end('controller', 'servo-signal'), end('servo', 'signal')] },
  ];
  for (const [role, driver, channel] of [['yaw-motor', 'yaw-driver', first], ['elbow-motor', 'elbow-driver', second]] as const) {
    PHASES.forEach((name, at) => list.push({
      key: `${role}-${name}`, name: `${channel.wire} ${name}`, signal: 'power', gaugeAwg: MOTOR_AWG, load: phase(role),
      why: `${labels[driver]} coil pin ${at + 1} runs to the ${channel.motor}\u2019s ${name}.`, ends: [end(driver, `coil-${at + 1}`), end(role, ends[at]!)],
    }));
  }
  list.push(
    { key: 'logic-supply', name: '5 V logic', signal: 'power', gaugeAwg: SIGNAL_AWG, load: assumed, why: `The controller\u2019s 5 V feeds the logic supply of a driver that has one pin for it${sensors ? ', and the two motion sensors' : ''}.`, ends: [end('controller', 'logic-5v'), end('yaw-driver', 'logic-supply'), end('elbow-driver', 'logic-supply'), ...sensorEnds('supply')] },
    { key: 'yaw-step', name: `${first.wire} step`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: `One pulse on STEP is one step of the ${first.motor}.`, ends: [end('controller', 'yaw-step'), end('yaw-driver', 'step')] },
    { key: 'yaw-dir', name: `${first.wire} direction`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: `DIR sets which way the ${first.motor} steps.`, ends: [end('controller', 'yaw-direction'), end('yaw-driver', 'direction')] },
    { key: 'elbow-step', name: `${second.wire} step`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: `One pulse on STEP is one step of the ${second.motor}.`, ends: [end('controller', 'elbow-step'), end('elbow-driver', 'step')] },
    { key: 'elbow-dir', name: `${second.wire} direction`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: `DIR sets which way the ${second.motor} steps.`, ends: [end('controller', 'elbow-direction'), end('elbow-driver', 'direction')] },
    { key: 'driver-reset', name: 'Driver reset', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The controller releases both drivers\u2019 reset line; its program holds it high to run.', ends: [end('controller', 'driver-reset'), end('yaw-driver', 'reset'), end('elbow-driver', 'reset')] },
    { key: 'driver-sleep', name: 'Driver sleep', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The controller releases both drivers\u2019 sleep line; its program holds it high to run.', ends: [end('controller', 'driver-sleep'), end('yaw-driver', 'sleep'), end('elbow-driver', 'sleep')] },
    { key: 'driver-enable', name: 'Driver enable', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'One enable line to both drivers, so the controller can switch the motors off without the stop.', ends: [end('controller', 'driver-enable'), end('yaw-driver', 'enable'), end('elbow-driver', 'enable')] },
    { key: 'logic-ground', name: 'Logic ground', signal: 'ground', gaugeAwg: SIGNAL_AWG, load: assumed, why: `The drivers\u2019 logic ground and the end stops\u2019 common${sensors ? ', and the motion sensors\u2019 ground,' : ''} meet the controller\u2019s second ground pin.`, ends: [end('controller', 'ground-logic'), end('yaw-driver', 'logic-ground'), end('elbow-driver', 'logic-ground'), end('yaw-end-stop', 'common'), end('elbow-end-stop', 'common'), ...sensorEnds('ground')] },
    { key: 'yaw-end-stop', name: `${first.wire} end stop signal`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The end stop\u2019s normally open contact closes to ground at the end of the turn, and the controller reads it to home.', ends: [end('controller', 'yaw-end-stop'), end('yaw-end-stop', 'contact')] },
    { key: 'elbow-end-stop', name: `${second.wire} end stop signal`, signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: `The same at the end of ${second.travel}.`, ends: [end('controller', 'elbow-end-stop'), end('elbow-end-stop', 'contact')] },
  );
  if (sensors) list.push(
    { key: 'sensor-data', name: 'Sensor data', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The controller reads both motion sensors over one I2C data line.', ends: [end('controller', 'sensor-data'), ...sensorEnds('data')] },
    { key: 'sensor-clock', name: 'Sensor clock', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The I2C clock that goes with the data line.', ends: [end('controller', 'sensor-clock'), ...sensorEnds('clock')] },
    { key: 'sensor-address', name: 'Forearm sensor address', signal: 'signal', gaugeAwg: SIGNAL_AWG, load: assumed, why: 'The forearm sensor\u2019s address pin is pulled high from the hand sensor\u2019s 3.3 V output, so the forearm sensor answers at 0x6B and the hand sensor at 0x6A.', ends: [end('hand-sensor', 'logic-out'), end('forearm-sensor', 'address')] },
  );
  return list;
}

const nameOf = (parts: Map<Role, Wired>, found: NetPin) => {
  const part = [...parts.values()].find(item => item.instance.id === found.instanceId)!;
  const port = part.ports.find(item => item.id === found.portId)!;
  return `${part.instance.name} ${found.pin}${part.ports.length > 1 ? ` (${port.name})` : ''}`;
};

/** What the plan leaves alone and why, for the pins of the parts that are placed. */
function unusedOf(parts: Map<Role, Wired>): PlannedUnused[] {
  const result: PlannedUnused[] = [];
  const leave = (role: Role, roles: readonly string[], reason: string) => {
    const part = parts.get(role);
    if (part) for (const found of pinsOf(part, role => role !== undefined && roles.includes(role))) result.push({ pin: found, name: nameOf(parts, found), reason });
  };
  leave('supply', ['mains-line', 'mains-neutral', 'frame-ground'], 'Mains side: the wall cord and its inlet are not part of this harness. Wire them to your region\u2019s rules, with the frame ground to protective earth.');
  leave('controller', ['power-in'], 'The board is powered over its USB cable, which is not part of this harness.');
  for (const role of ['yaw-driver', 'elbow-driver'] as const) {
    leave(role, ['microstep'], 'No microstep lines are wired: the board\u2019s own step size applies. The library does not record it, so check the maker\u2019s page.');
    leave(role, ['fault'], 'Fault output, open drain: the controller does not read it in this plan.');
  }
  leave('converter', ['rail-in-protected'], 'The input after the reverse-voltage protection, for other circuits: nothing here takes power from it.');
  leave('converter', ['enable'], 'Enable is on by default (the library\u2019s note), so the converter runs whenever it has power.');
  leave('converter', ['power-good'], 'Power good, open drain: the controller does not read it in this plan.');
  leave('relay', ['normally-closed'], 'The normally closed contact is not used: the motor supply takes the normally open one, so it is open whenever the coil is off.');
  for (const role of ['yaw-end-stop', 'elbow-end-stop'] as const) leave(role, ['normally-closed'], 'The normally closed contact is not used: the controller reads the normally open one.');
  for (const role of SENSOR_ROLES) {
    leave(role, ['spi-select'], 'Chip select is for SPI: the sensors are read over I2C.');
    leave(role, ['interrupt'], 'Interrupt output: the controller reads the sensor when it chooses to, in this plan.');
  }
  leave('hand-sensor', ['i2c-address'], 'Left low, so the hand sensor answers at its own address, 0x6A.');
  leave('forearm-sensor', ['logic-out'], '3.3 V output of the board\u2019s regulator: nothing here takes power from it.');
  return result;
}

/** How the pins of a planned wire stand against the nets the assembly has now. */
function stateOf(assembly: AssemblyDocument, pins: NetPin[]): { state: WireState; conflict?: string } {
  const nets = pins.map(found => netOf(assembly, found));
  const distinct = [...new Set(nets.filter((net): net is Net => !!net))];
  if (distinct.length > 1) return { state: 'conflict', conflict: `${distinct.map(net => net.name).join(' and ')} already join these pins differently` };
  if (!distinct.length) return { state: 'to-wire' };
  return { state: nets.every(Boolean) ? 'wired' : 'to-finish' };
}

/** Why the plan cannot find the pins of a library part whose pins have no role, or null when it can. */
const unreadableOf = (part: Wired): string | null => part.item && part.ports.length && !hasRoleKeys(part.ports) ? unreadableText(part.instance.name, part.item) : null;

/** The wiring the arm's placed parts call for, and how much of it the assembly has. */
export function planArmWiring(assembly: AssemblyDocument, library: LibraryView = sharedView): ArmWiringPlan {
  const parts = armParts(assembly, library);
  const labels = roleLabels(assembly);
  const wires: PlannedWire[] = [];
  for (const spec of specs(parts, isArmDesign(assembly) ? ARM_WORDS : WORDS, labels)) {
    const found: { pin: NetPin; end: End }[] = [], missing: string[] = [];
    for (const end of spec.ends) {
      const part = parts.get(end.role);
      if (!part) { missing.push(`${labels[end.role]} is not placed`); continue; }
      const picked = end.pick(part);
      if (picked) found.push({ pin: picked, end }); else missing.push(unreadableOf(part) ?? `${part.instance.name} has no ${end.label}`);
    }
    // A wire needs two ends; one that is short of parts waits for them.
    if (found.length < 2 && !missing.length) continue;
    if (found.length < 2) { wires.push({ key: spec.key, name: spec.name, signal: spec.signal, gaugeAwg: spec.gaugeAwg, currentA: spec.load.amps, basis: spec.load.basis, why: spec.why, pins: [], names: [], missing: [...new Set(missing)], state: 'to-wire' }); continue; }
    const pins = found.map(item => item.pin);
    wires.push({
      key: spec.key, name: spec.name, signal: spec.signal, gaugeAwg: spec.gaugeAwg, currentA: spec.load.amps, basis: spec.load.basis, why: spec.why,
      pins, names: pins.map(item => nameOf(parts, item)), missing: [...new Set(missing)], ...stateOf(assembly, pins),
    });
  }
  const unused = unusedOf(parts);
  // The sensors are asked for once a wrist control or one of them is there.
  const wanted = (role: Role) => !(SENSOR_ROLES as readonly Role[]).includes(role) || hasSensors(parts);
  const absent = WIRING_ROLES.filter(role => wanted(role) && !parts.has(role)).map(role => labels[role]);
  const marked = new Set((assembly.unusedPins ?? []).map(pinKey));
  const todo = wires.filter(wire => wire.pins.length > 1 && (wire.state === 'to-wire' || wire.state === 'to-finish')).length
    + unused.filter(item => !marked.has(pinKey(item.pin)) && !netOf(assembly, item.pin)).length;
  const unreadable = [...parts.values()].flatMap(part => unreadableOf(part) ?? []);
  return { wires, unused, absent, todo, unreadable };
}

/** Whether a pin is on a net, marked unused, or neither. */
export type PinState = 'wired' | 'unused' | 'open';
export interface PinCoverage { pin: NetPin; name: string; state: PinState; reason?: string }

/** Every pin the arm's wiring plan names, as the assembly has it: wired, left alone with its reason, or still open. A pin the plan does
 * not name is not asked about. */
export function pinCoverage(assembly: AssemblyDocument, plan = planArmWiring(assembly)): PinCoverage[] {
  const marked = new Map((assembly.unusedPins ?? []).map(item => [pinKey(item), item.reason]));
  const seen = new Set<string>();
  const rows: PinCoverage[] = [];
  const add = (found: NetPin, name: string) => {
    if (seen.has(pinKey(found))) return;
    seen.add(pinKey(found));
    const reason = marked.get(pinKey(found));
    rows.push(netOf(assembly, found) ? { pin: found, name, state: 'wired' } : reason !== undefined ? { pin: found, name, state: 'unused', reason } : { pin: found, name, state: 'open' });
  };
  for (const wire of plan.wires) wire.pins.forEach((found, at) => add(found, wire.names[at]!));
  for (const item of plan.unused) add(item.pin, item.name);
  return rows;
}

/** Run the wires the plan calls for and leave the rest of its pins alone, each with its reason. Wires the user already made stay as they are;
 * a wire whose pins are on different nets is not touched. One edit, one Undo. */
export function wireTheArm(assembly: AssemblyDocument, library: LibraryView = sharedView): AssemblyDocument {
  const plan = planArmWiring(assembly, library);
  let next = assembly;
  let changed = false;
  for (const wire of plan.wires) {
    if (wire.pins.length < 2) continue;
    // The state is of the assembly as it is now: an earlier wire may have joined pins of this one.
    const { state } = stateOf(next, wire.pins);
    if (state === 'wired' || state === 'conflict') continue;
    const fresh = wire.pins.every(found => !netOf(next, found));
    next = connectPins(next, wire.pins.slice(1).map(other => [wire.pins[0]!, other] as [NetPin, NetPin]));
    changed = true;
    // A net the user already had keeps its own name, gauge and current.
    if (!fresh) continue;
    const net = netOf(next, wire.pins[0]!)!;
    next = updateNet(next, net.id, { name: wire.name, signal: wire.signal, gaugeAwg: wire.gaugeAwg, currentA: wire.currentA });
    next = editDocument(next, draft => { draft.nets.find(item => item.id === net.id)!.metadata = { ...net.metadata, arm: wire.key, currentBasis: wire.basis }; });
  }
  const marked = new Set((next.unusedPins ?? []).map(pinKey));
  const toMark = plan.unused.filter(item => !marked.has(pinKey(item.pin)) && !netOf(next, item.pin));
  if (toMark.length) {
    next = editDocument(next, draft => { draft.unusedPins = [...draft.unusedPins ?? [], ...toMark.map(item => ({ ...item.pin, reason: item.reason }))]; });
    changed = true;
  }
  if (!changed) throw Error(plan.wires.some(wire => wire.state === 'conflict') ? 'Nothing more to wire: what is left joins pins you wired differently.'
    : isArmDesign(assembly) ? 'The arm is wired as far as its placed parts go.' : 'These parts are wired as far as the placed ones go.');
  return next;
}
