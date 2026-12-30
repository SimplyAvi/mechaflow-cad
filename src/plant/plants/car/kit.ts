/* What the car plant's shops are built from: the robot models its cells use, with the ratings their makers publish,
 * the safety cells around them, the ways each kind of machine wears and fails, and the racks of bought parts that
 * arrive at a station in the order the cars are built. A figure from a maker's data sheet or a published plant names
 * its source (the research behind it is in docs/plant-simulation.md#car-plant); one this model chose says it is an
 * estimate. */
import { mf1, type CarPart } from '../../../car/design';
import type { Basis, BufferDef, EquipmentDef, FailureModeDef, SafetyCellDef, SignalDef, SourceDef, StationInput } from '../../sim';

export const estimate = (text: string): Basis => ({ text, estimate: true });
export const source = (text: string, url: string): Basis => ({ text, url });

/** A line of the MF-1 car's parts list, by its id. */
export function carPart(id: string): CarPart {
  const found = mf1.parts.find(part => part.id === id);
  if (!found) throw new Error(`The MF-1 parts list has no part ${id}`);
  return found;
}

/** A robot or machine model and the ratings its maker publishes. */
export interface Model {
  name: string;
  spec: Array<[string, string]>;
  basis: Basis;
}

export const MODELS = {
  spotWelder: {
    name: 'FANUC R-2000iC/210F', spec: [['Payload', '210 kg'], ['Reach', '2,655 mm'], ['Repeatability', '±0.05 mm']],
    basis: source('FANUC R-2000iC/210F product page', 'https://www.fanucamerica.com/products/robot/r-2000ic-210f'),
  },
  heavyHandler: {
    name: 'KUKA KR 1000 titan', spec: [['Payload', '1,000 kg'], ['Reach', '3,202 mm']],
    basis: source('KUKA KR 1000 titan product page', 'https://www.kuka.com/en-de/products/robot-systems/industrial-robots/kr-1000-titan'),
  },
  largeHandler: {
    name: 'ABB IRB 6700-235/2.65', spec: [['Payload', '235 kg'], ['Reach', '2,650 mm'], ['Repeatability', '0.04 to 0.06 mm']],
    basis: source('ABB IRB 6700 data sheet', 'https://library.e.abb.com/public/a2698bc8d34a36a048257d4000330712/IRB_6700_EN.pdf'),
  },
  mediumHandler: {
    name: 'ABB IRB 4600-60/2.05', spec: [['Payload', '60 kg'], ['Reach', '2,050 mm'], ['Repeatability', '0.05 to 0.06 mm']],
    basis: source('ABB IRB 4600 data sheet', 'https://library.e.abb.com/public/e8aea76a73a738e1c1257b130057a58c/ROB0109EN_F%20LR.pdf'),
  },
  painter: {
    name: 'ABB IRB 5500-22 FlexPainter', spec: [['Wrist payload', '13 kg'], ['Reach', '2,975 mm'], ['Colour change', '8 s'], ['Colours', 'up to 32']],
    basis: source('ABB IRB 5500-22 data sheet', 'https://library.e.abb.com/public/439e4e0991f741c48d0189710ac6edd4/IRB%205500-22_Datasheet_US%20Letter.pdf'),
  },
  interiorPainter: {
    name: 'Dürr EcoRP E043i', spec: [['Axes', '7'], ['Top speed', '2 m/s'], ['Repeatability', '±0.15 mm']],
    basis: source('Dürr EcoRP E043i data sheet', 'https://www.durr.com/fileadmin/durr.com/01_Products/02_Paint_Shop_Application_Technology/07_Paint_robots/01_Paint_Robots_Automotive/duerr-datasheet-ecorp-e043i-en.pdf'),
  },
  arcWelder: {
    name: 'FANUC ARC Mate 120iD', spec: [['Payload', '25 kg'], ['Reach', '1,831 mm'], ['Repeatability', '±0.02 mm']],
    basis: source('FANUC ARC Mate 120iD product page', 'https://www.fanucamerica.com/products/robot/arc-mate-120id'),
  },
  cobot: {
    name: 'Universal Robots UR10e', spec: [['Payload', '12.5 kg'], ['Reach', '1,300 mm'], ['Repeatability', '±0.05 mm']],
    basis: source('Universal Robots UR10e data sheet', 'https://www.universal-robots.com/manuals/latest/en/datasheets/ur10e/'),
  },
  mobileRobot: {
    name: 'KUKA KMP 1500P', spec: [['Payload', '1,500 kg'], ['Speed loaded', '1.5 m/s'], ['Runtime per charge', 'up to 10 h']],
    basis: source('KUKA KMP 1500P product page', 'https://www.kuka.com/en-de/products/amr-autonomous-mobile-robotics/mobile-platforms/kmp-1500p-diffdrive'),
  },
  marriageCarrier: {
    name: 'Dürr ProFleet 6000', spec: [['Payload', '6,000 kg'], ['Lift', 'multi-stage']],
    basis: source('Dürr ProFleet automated guided vehicles', 'https://durr.com/en/products/automated-guided-vehicles/fleet'),
  },
} satisfies Record<string, Model>;

/** A fenced robot cell: interlocked doors for people, a light curtain where parts are loaded, braking to a stop. */
export const robotCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door', 'light-curtain'],
  stopCategory: 1,
  describe: 'A fence around the robots, interlocked doors that stop them when opened, and a light curtain at the load table.',
  basis: { text: 'ISO 10218-2 safeguarding of industrial robot cells: perimeter guarding, interlocked access and presence sensing' },
};

export const pressCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door', 'light-curtain'],
  stopCategory: 0,
  describe: 'Fenced press line with interlocked gates; opening one cuts power to the presses and their transfer at once.',
  basis: { text: 'Mechanical press safeguarding: interlocked guards and presence-sensing devices' },
};

/** A machine enclosure: the machine's own doors are interlocked, and the robot that loads it is fenced. */
export const machineCell: SafetyCellDef = {
  guards: ['fence', 'interlocked-door'],
  stopCategory: 1,
  describe: 'Each machine works behind its own interlocked doors, and the robot or gantry that loads it is fenced; a door opened stops both.',
  basis: { text: 'ISO 23125 machine tool safeguarding and ISO 10218-2 for the loading robot' },
};

/** Where people work beside the line and robots help them: cobots limited in force, mobile robots that slow near people. */
export const sharedSpace: SafetyCellDef = {
  guards: ['power-and-force-limit', 'area-scanner', 'speed-and-separation'],
  stopCategory: 2,
  describe: 'People work beside the line; the cobots limit their force, and the mobile robots slow down and stop when a scanner sees someone close.',
  basis: { text: 'ISO/TS 15066 power and force limiting and speed and separation monitoring; ISO 3691-4 for driverless trucks' },
};

/** A test stand people drive the car onto: an interlocked enclosure while the rollers or the water run. */
export const testCell: SafetyCellDef = {
  guards: ['interlocked-door', 'light-curtain'],
  stopCategory: 0,
  describe: 'An interlocked enclosure; a door opened or the light curtain broken stops the rollers, sprays or test at once.',
  basis: { text: 'Machine safeguarding for end-of-line test stands: interlocked access and presence sensing' },
};

/** A misplaced part or a dropped grip, which an operator clears through the interlocked guard. */
export function gripJam(name: string, mtbfHours: number): FailureModeDef {
  return {
    id: 'grip', name, cause: 'jam', mtbfHours, effect: 'stop', priority: 'medium',
    repair: { minutes: 3, by: 'operator', steps: ['Open the cell door', 'Seat the part back in its fixture or gripper', 'Close the door, reset and restart'], lockout: false },
    basis: estimate('A misload or a lost grip is the most frequent short stop of a robot cell.'),
  };
}

/** A tool that clogs with what it applies, such as a sealer nozzle or a paint bell: the operator stops the robot at its
 * service position and cleans or changes the part, which is not a lost grip. */
export function clog(name: string, mtbfHours: number, part = 'nozzle'): FailureModeDef {
  return {
    ...gripJam(name, mtbfHours), id: 'nozzle',
    repair: { minutes: 4, by: 'operator', steps: ['Stop the robot at its service position', `Change or clean the ${part}`, 'Reset and restart'], lockout: false },
  };
}

/** A burner that goes out: the operator relights it, which is not a part seated in a gripper. */
export function flameLost(mtbfHours: number): FailureModeDef {
  return {
    id: 'flame', name: 'Burner flame lost', cause: 'random', mtbfHours, effect: 'stop', priority: 'medium',
    repair: { minutes: 6, by: 'operator', steps: ['Stop the robot at its service position', 'Check the gas supply and the flame sensor', 'Relight the burner and watch the flame', 'Reset and restart'], lockout: false },
    basis: estimate('A flame treatment burner that blows out is a frequent short stop.'),
  };
}

/** A drill that breaks off in the part: it has to be dug out before the machine runs again. */
export function drillBroken(mtbfHours: number): FailureModeDef {
  return {
    id: 'drill', name: 'Drill broken in a counterweight', cause: 'random', mtbfHours, effect: 'stop', priority: 'medium',
    repair: { minutes: 20, by: 'maintenance', steps: ['Lock out the machine', 'Remove the broken drill and its stub from the counterweight', 'Fit a new drill and balance a test shaft'], spare: 'Preset cutting tools', lockout: true },
    basis: estimate('A small drill breaking in a counterweight is an occasional stop.'),
  };
}

/** A robot's axis drive or motor failing: random, without warning, per robot. */
export function servoFault(mtbfHours: number): FailureModeDef {
  return {
    id: 'servo', name: 'Axis servo fault', cause: 'random', mtbfHours, effect: 'stop', priority: 'high',
    repair: { minutes: 35, by: 'maintenance', steps: ['Read the drive fault code', 'Change the axis motor or its cable', 'Re-master the axis and run the program slowly once'], spare: 'Axis servo motor', lockout: true },
    basis: estimate('Per robot; a group fails that many times as often.'),
  };
}

/** A group of robots of one model doing one job. */
export function robots(id: string, count: number, job: string, model: Model, does: string, failureModes: FailureModeDef[]): EquipmentDef {
  return { id, name: `${count} ${job}`, kind: 'robot', count, does, model: { name: model.name, basis: model.basis }, spec: model.spec, failureModes };
}

/** Spot welding robots with servo guns. Electrode caps mushroom as they weld, so a routine dresses them every few
 * bodies; what dressing does not take back builds up until the caps are changed. */
export function spotWelders(id: string, count: number, weldsPerBody: number, capFaceAtStart = 6): EquipmentDef {
  return {
    ...robots(id, count, 'spot welding robots', MODELS.spotWelder, `Six-axis robots with servo weld guns: about ${weldsPerBody} spot welds per body between them.`, []),
    spec: [...MODELS.spotWelder.spec, ['Weld gun', 'Servo C-gun, 6 mm electrode caps'], ['Welds per body', String(weldsPerBody)]],
    signals: [{
      id: 'cap-face', name: 'Electrode cap face diameter', unit: 'mm', start: 6, initial: capFaceAtStart, warn: 7.4, limit: 8, risePerCycle: 0.052, noise: 0.2,
      basis: estimate('Caps start at 6 mm; welds weaken as the face spreads and current density falls. Rise per body is this model\'s.'),
    }],
    routines: [{ id: 'tip-dress', name: 'Tip dressing', everyCycles: 10, seconds: 25, lowers: { signal: 'cap-face', by: 0.5 } }],
    failureModes: [
      {
        id: 'cap-wear', name: 'Worn electrode caps', cause: 'wear', signal: 'cap-face', effect: 'defects', defectRate: 0.3, defect: 'Weak spot weld',
        priority: 'medium',
        repair: { minutes: 10, by: 'maintenance', steps: ['Change the electrode caps on every gun', 'Run a test weld and a peel check'], spare: 'Electrode caps', resets: ['cap-face'], lockout: true },
      },
      {
        id: 'gun-servo', name: 'Weld gun servo fault', cause: 'random', mtbfHours: 9000, effect: 'stop', priority: 'high',
        repair: { minutes: 35, by: 'maintenance', steps: ['Read the drive fault code', 'Change the gun servo motor or its cable', 'Re-teach the gun\'s zero'], spare: 'Weld gun servo motor', lockout: true },
        basis: estimate('Per gun; the group of guns fails that many times as often.'),
      },
    ],
  };
}

/** A welding or assembly fixture: clamps and locating pins that hold the parts, with sensors that check each is seated. */
export function fixture(id: string, name: string, mtbfHours: number): EquipmentDef {
  return {
    id, name, kind: 'machine',
    does: 'Holds the panels in place with clamps and locating pins while the robots weld; sensors check each part is seated.',
    failureModes: [
      {
        id: 'misload', name: 'Part not seated', cause: 'jam', mtbfHours, effect: 'stop', priority: 'medium',
        repair: { minutes: 3, by: 'operator', steps: ['Open the cell door', 'Reseat the panel on its pins', 'Close the door, reset and restart'], lockout: false },
        basis: estimate('Misloads are the most frequent short stop of a welding fixture.'),
      },
      {
        id: 'clamp-cylinder', name: 'Clamp cylinder failure', cause: 'random', mtbfHours: 2500, effect: 'stop', priority: 'high',
        repair: { minutes: 25, by: 'maintenance', steps: ['Bleed the air', 'Change the clamp cylinder', 'Check the clamp closes on its sensor'], spare: 'Clamp cylinder', lockout: true },
      },
    ],
  };
}

/** A wear signal, starting healthy unless `initial` says the machine has run since it was last serviced. */
export function signal(id: string, name: string, unit: string, levels: { start: number; warn: number; limit: number; rise: number; initial?: number; noise?: number }, basis: Basis): SignalDef {
  return { id, name, unit, start: levels.start, initial: levels.initial, warn: levels.warn, limit: levels.limit, risePerCycle: levels.rise, noise: levels.noise ?? 0.3, basis };
}

/** A line of CNC machining centres. Cutting tools wear with every part, and past most of their life the bores and
 * faces they cut drift out of tolerance, so the line asks for a tool change; a spindle bearing can also fail. */
export function machiningCentres(id: string, count: number, name: string, does: string, defect: string, toolLifeParts: number, worn = 0): EquipmentDef {
  return {
    id, name: `${count} ${name}`, kind: 'machine', count, does,
    signals: [signal('tool-wear', 'Cutting tool wear', '% of life', { start: 0, initial: worn, warn: 85, limit: 100, rise: 100 / toolLifeParts },
      estimate(`Tool life of about ${toolLifeParts} parts, counted by the machine; worn tools cut out of tolerance.`))],
    failureModes: [
      {
        id: 'tool-wear', name: 'Worn cutting tools', cause: 'wear', signal: 'tool-wear', effect: 'defects', defectRate: 0.25, defect,
        priority: 'medium',
        repair: { minutes: 12, by: 'maintenance', steps: ['Change the worn tools from the preset tool crib', 'Machine one part and measure it'], spare: 'Preset cutting tools', resets: ['tool-wear'], lockout: true },
      },
      {
        id: 'spindle', name: 'Spindle bearing failure', cause: 'random', mtbfHours: 20000, effect: 'stop', priority: 'high',
        repair: { minutes: 90, by: 'maintenance', steps: ['Lock out the machine', 'Change the spindle cartridge', 'Run it in and check runout'], spare: 'Spindle cartridge', lockout: true },
        basis: estimate('Per machine.'),
      },
    ],
  };
}

/** A furnace or oven held at temperature by burners or heaters, which can trip. */
export function furnace(
  id: string, name: string, does: string, spec: Array<[string, string]>, mtbfHours: number, ratingsFrom?: Basis, heating: 'burner' | 'induction' = 'burner',
): EquipmentDef {
  const trip: FailureModeDef = heating === 'induction'
    ? {
      id: 'inverter', name: 'Induction power supply trip', cause: 'random', mtbfHours, effect: 'stop', priority: 'high',
      repair: { minutes: 30, by: 'maintenance', steps: ['Read the inverter fault', 'Change the inductor, the coolant hose or the power module', 'Bring it back to power and check a test shaft'], spare: 'Inverter module', lockout: true },
      basis: estimate('Per furnace.'),
    }
    : {
      id: 'burner', name: 'Burner or heater trip', cause: 'random', mtbfHours, effect: 'stop', priority: 'high',
      repair: { minutes: 30, by: 'maintenance', steps: ['Read the flame or heater fault', 'Change the igniter, sensor or heater element', 'Bring it back to temperature'], spare: 'Igniter and flame sensor', lockout: true },
      basis: estimate('Per furnace.'),
    };
  // The source a caller gives is where the furnace's ratings come from, not what its trips rest on.
  return { id, name, kind: 'machine', does, spec, ...(ratingsFrom ? { model: { name, basis: ratingsFrom } } : {}), failureModes: [trip] };
}

/** A conveyor, carrier or transfer that carries the work through a station, with its drive. */
export function conveyor(id: string, name: string, does: string, mtbfHours: number, kind: 'conveyor' | 'vehicle' = 'conveyor'): EquipmentDef {
  return {
    id, name, kind, does,
    failureModes: [{
      id: 'drive', name: 'Drive fault', cause: 'random', mtbfHours, effect: 'stop', priority: 'high',
      repair: { minutes: 20, by: 'maintenance', steps: ['Read the drive fault', 'Change the drive, sensor or chain link', 'Run it empty once'], spare: 'Drive module', lockout: true },
      basis: estimate('Per conveyor.'),
    }],
  };
}

/** Arc welding robots. The contact tip wears as wire feeds through it, and a worn tip lets the arc wander and leaves
 * porous welds; a torch cleaning routine every few parts reams spatter out of the nozzle, which slows the wear. */
export function arcWelders(id: string, count: number, does: string, tipAtStart = 0): EquipmentDef {
  return {
    ...robots(id, count, 'arc welding robots', MODELS.arcWelder, does, []),
    signals: [signal('contact-tip', 'Contact tip wear', '% of life', { start: 0, initial: tipAtStart, warn: 80, limit: 100, rise: 0.25, noise: 0.3 },
      estimate('A contact tip lasts a few hundred parts; the welding controller counts arc time against its life.'))],
    routines: [{ id: 'torch-clean', name: 'Torch cleaning', everyCycles: 20, seconds: 15, lowers: { signal: 'contact-tip', by: 1 } }],
    failureModes: [
      {
        id: 'tip-wear', name: 'Worn contact tips', cause: 'wear', signal: 'contact-tip', effect: 'defects', defectRate: 0.2, defect: 'Porous arc weld',
        priority: 'medium',
        repair: { minutes: 8, by: 'maintenance', steps: ['Change the contact tips and nozzles on every torch', 'Weld a test coupon and check it'], spare: 'Contact tips', resets: ['contact-tip'], lockout: true },
      },
      { ...gripJam('Wire feed jammed', 200), id: 'wire-feed', repair: { minutes: 5, by: 'operator', steps: ['Open the cell door', 'Cut the wire and refeed it through the liner', 'Close the door, reset and restart'], lockout: false } },
    ],
  };
}

/** People at a station, with the hand tools they use; their stops are the line's, not their own. */
export function crew(id: string, count: number, does: string, noun = 'assembler'): EquipmentDef {
  return { id, name: `${count} ${count === 1 ? noun : `${noun}s`}`, kind: 'person', count, does, failureModes: [] };
}

/** Battery nutrunners that tighten and record every safety-relevant joint. Their torque calibration drifts, and joints
 * tightened off target are found at the end-of-line audit. */
export function nutrunners(id: string, count: number, joints: string): EquipmentDef {
  return {
    id, name: `${count} nutrunners`, kind: 'tool', count,
    does: `Battery nutrunners that tighten ${joints} to torque and angle and record each joint against the car's number.`,
    model: { name: 'Atlas Copco Tensor STB', basis: source('Atlas Copco Tensor STB data sheet', 'https://atlascopco.com/content/dam/atlas-copco/local-countries/south-korea/documents/itba/%EB%B0%B0%ED%84%B0%EB%A6%AC-%EC%A1%B0%EB%A6%BD%EA%B3%B5%EA%B5%AC/%EB%AC%B4%EC%84%A0%20%EB%84%88%ED%8A%B8%EB%9F%AC%EB%84%88%20Tensor%20STB.pdf') },
    spec: [['Torque range', '20 to 100 Nm'], ['Top speed', '170 rpm']],
    signals: [signal('torque-drift', 'Torque calibration drift', '%', { start: 0, warn: 3, limit: 5, rise: 0.004 }, estimate('Drift from the last calibration on the torque analyser; a joint is out of tolerance past 5%.'))],
    failureModes: [{
      id: 'calibration', name: 'Nutrunner out of calibration', cause: 'wear', signal: 'torque-drift', effect: 'defects', defectRate: 0.05, defect: 'Joint tightened off target',
      priority: 'medium',
      repair: { minutes: 15, by: 'maintenance', steps: ['Check each tool on the torque analyser', 'Recalibrate or swap the drifting tools'], resets: ['torque-drift'], lockout: false },
    }],
  };
}

/** The rack beside a station that bought parts arrive in, in the order the cars are built: what it holds, the supplier
 * delivery that keeps it filled, and the station's input from it. */
export function kit(station: string, holds: string): { buffer: BufferDef; source: SourceDef; input: StationInput } {
  const buffer = `${station}-kit`;
  return {
    buffer: { id: buffer, name: `Bought parts for ${holds}, in build order`, capacity: 12, measure: 'count', kind: 'rack' },
    source: { id: `kit-${station}`, name: `Suppliers' deliveries of the parts for ${holds}, just in sequence`, into: buffer, quantity: 1, unitName: `Parts set for ${holds}` },
    input: { buffer, take: 1 },
  };
}
