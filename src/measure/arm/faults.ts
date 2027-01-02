/* What can go wrong with the arm assist while it is worn, how the controller senses each, how serious it is, what the
 * wearer notices and a helper reads, what the arm does, and how a technician puts it right: the part, the spare from the
 * parts library or the print file from the export, the tools and steps, the check afterwards and how often to look.
 * Every fault can be made to happen in the simulation. docs/arm-assist-standard.md, "In use: faults, stop, repair and who
 * may do what", gives each figure's reason. */
import { FULL_BEND_DEG, SOURCES } from '../../body/activities';
import { HARNESS } from '../../body/harness';
import { analyzeCable } from '../../layout/cables';
import { layoutOf } from '../../layout/geometry';
import { woundLayout } from '../../layout/loads';
import { itemById } from '../../library/catalog';
import type { AssemblyDocument } from '../../precision/documents';
import { printPaths } from '../hand/standardExport';
import { ARM_CABLE_ITEM, type MachineIds } from './machine';
import type { ArmDesign } from './standard';
import { AT_THE_SIDE, STOP } from './stopping';
import { BATTERY_ITEM, CONTROLLER_ITEM } from './worn';

/* ---- How serious ---- */

export type Severity = 'stop' | 'warning' | 'service';

/** What each severity is, and what the wearer sees, hears and feels. The light's colours and flash rates are ISO 9703-1's
 * for a high and a medium priority alarm and a low priority one; the buzz's bursts are IEC 60601-1-8's 10, 3 and 1 pulses. */
export const SEVERITY: Readonly<Record<Severity, { name: string; rank: number; light: { colour: 'red' | 'yellow'; flashHz: number | null }; pulses: number; feel: string }>> = {
  stop: {
    name: 'Stop', rank: 3, light: { colour: 'red', flashHz: 2 }, pulses: 10,
    feel: 'The arm stops where it is, is held there 2 s, then lowers to your side slowly and lets go.',
  },
  warning: {
    name: 'Warning', rank: 2, light: { colour: 'yellow', flashHz: 0.6 }, pulses: 3,
    feel: 'The arm keeps working, with its help eased to half, so you can finish what you are doing and stop.',
  },
  service: {
    name: 'Service', rank: 1, light: { colour: 'yellow', flashHz: null }, pulses: 1,
    feel: 'Nothing changes in how the arm moves.',
  },
};
export const ALERT_SOURCES = {
  light: 'ISO 9703-1:1992, Anaesthesia and respiratory care alarm signals, Part 1: Visual alarm signals, Table 1: a high priority alarm flashes red at 1.4 to 2.8 Hz, a medium priority one yellow at 0.4 to 0.8 Hz, a low priority one is yellow and steady. International Organization for Standardization, 1992. https://www.iso.org/standard/17559.html',
  buzz: 'Sahu U, Pithadia S. Demystifying medical alarm designs, Part 1: IEC 60601-1-8 standard requirements. Texas Instruments, SSZT261, 2020: a high priority alarm burst is 10 pulses, a medium one 3, a low one 1 or 2. https://www.ti.com/lit/pdf/sszt261',
  rope: 'Samson Rope Technologies. Visual rope inspection, 2024: a 12-strand rope with two or more cut strands next to each other is repaired or retired. https://samsonrope.com/docs/default-source/technical-bulletins/visual_rope_inspection_guide_web.pdf',
} as const;

/* ---- The faults ---- */

export type FaultKind = 'cable-slack' | 'cable-fraying' | 'motor-hot' | 'motor-stall' | 'battery-low' | 'battery-empty' | 'loose' | 'joint-range' | 'signal-lost';

/** A spare: a part bought from the library, a part printed from the export's file, or something no library holds yet. */
export type Spare =
  | { kind: 'bought'; itemId: string; name: string; amount: string }
  | { kind: 'printed'; file: string; name: string }
  | { kind: 'other'; name: string };

export interface Repair {
  howToTell: string;
  /** The part that is at fault. */
  part: string;
  spares: Spare[];
  tools: string[];
  steps: string[];
  checkAfter: string;
  inspectEvery: string;
}

export interface Fault {
  /** The kind and the place, as "cable-slack:elbow". */
  id: string;
  kind: FaultKind;
  name: string;
  severity: Severity;
  /** What senses it, and the reading it is told by. */
  sensedBy: string;
  reading: { what: string; normal: string; limit: string; happened: string };
  /** For a helper: what it means and what to do now. */
  meaning: string;
  toDo: string;
  /** Whether it is the power going, so the arm is lowered on the hold-up bank (HOLD_UP). */
  powerLoss: boolean;
  repair: Repair;
  /** Where the limit comes from. */
  basis: string;
}

/** The highest each joint may go, which only a clinician changes: the shoulder raised and the elbow bent, degrees. */
export interface JointLimits { shoulderDeg: number; elbowDeg: number }
/** Before a clinician sets them: as high as daily activities take the shoulder (reaching up to a shelf, Oosterwijk 2018)
 * and as far as an elbow bends (Soucie 2011). */
export const LIMITS: JointLimits = { shoulderDeg: 142, elbowDeg: FULL_BEND_DEG };
export const LIMIT_RANGE: Readonly<Record<keyof JointLimits, readonly [number, number]>> = { shoulderDeg: [30, 142], elbowDeg: [30, FULL_BEND_DEG] };
export const LIMITS_SOURCE = `Reaching up to a shelf takes the upper arm to 142°: ${SOURCES.oosterwijk}; an elbow bends to ${FULL_BEND_DEG}°: ${SOURCES.soucie}`;

/** The figures the faults are told by. The standard's own where no published figure applies, as their bases say. */
export const SENSING = {
  /** The drum's angle against the joint's own angle sensor, worked back through the cable: more apart than this and the
   * cable is slack or broken, degrees. */
  slackDeg: 5,
  /** How many lifts a cable is changed after. No published fatigue life is known for this cord over pulleys this small,
   * so the standard sets one to be checked on the bench, and warns at 80% of it. */
  cableLifts: 50000,
  wornShare: 0.8,
  /** The motor winding's temperature the controller eases the help at, °C: the standard's own, as the library gives no
   * temperature rating for the actuators. */
  hotC: 70,
  /** Drawing more than the rated current for this long is a stall, s. */
  stallS: 2,
  /** The pack, a cell's voltage: low with about a fifth left, and empty well above the 2.5 V the cell's maker ends
   * discharge at, so what is left lowers the arm. */
  lowCellV: 3.4,
  emptyCellV: 3.0,
  fullCellV: 3.9,
  /** A cuff's motion sensor against the joint's angle: further apart than this and the cuff has slipped on the arm, degrees. */
  looseDeg: 8,
  /** The motor drivers stop and lower the arm when they have heard nothing from the controller for this long, ms. */
  signalMs: 100,
} as const;
const CELLS = 8;

const round = (value: number, digits = 1) => Number(value.toFixed(digits));
const amps = (value: number) => `${round(value)} A`;
const volts = (value: number) => `${round(value)} V`;

/** The library item an instance of the machine is. */
export function itemOfInstance(machine: AssemblyDocument, instanceId: string): string | null {
  const instance = machine.instances.find(item => item.id === instanceId);
  const part = instance && machine.parts.find(item => item.id === instance.reference.documentId);
  return part?.source.kind === 'library' ? part.source.itemId : null;
}
/** A motor's rated and peak current, from its library facts, where they are there. */
function currentsOf(itemId: string | null): { rated: number; peak: number | null } | null {
  const facts = itemId ? itemById(itemId)?.facts ?? [] : [];
  const actuator = facts.find(([label]) => label === 'Rated current')?.[1].match(/([\d.]+) A, and ([\d.]+) A at peak/);
  if (actuator) return { rated: Number(actuator[1]), peak: Number(actuator[2]) };
  const stepper = facts.find(([label]) => label === 'Current')?.[1].match(/([\d.]+) A per phase/);
  return stepper ? { rated: Number(stepper[1]), peak: null } : null;
}

/* ---- The hold-up bank ---- */

/** What lowers the arm when its supply is lost: the fuse open, the pack's lead out or the pack gone. Nothing behind the fuse
 * holds charge, so a bank of supercapacitor cells on the motor drivers' side of it keeps the drivers and the controller
 * going through the hold and the slowest lowering, behind a diode so that a short before the fuse cannot drain it. Neither
 * the cells, their balancing board nor the diode is in the parts library. */
export const HOLD_UP = {
  cell: 'Eaton HV1840-2R7606-R supercapacitor cell',
  /** In series: 13 × 2.7 V is 35.1 V, over a full pack's 33.6 V (8 cells charged to 4.2 V, the cell's library entry). */
  cells: 13,
  cellF: 60,
  /** The share of its capacitance a cell keeps at the end of its life, which the bank is sized on. */
  endOfLife: 0.7,
  /** The standard's own allowance for the diode's drop, V. */
  diodeV: 1,
  /** The standard's own allowance for the controller, its sensors and the drivers' logic, W. */
  controllerW: 2,
  /** Each phase's resistance at 25 °C, ohms, for the motors whose maker gives it. */
  phaseOhm: { 'motor-nema17-17hs19-2004s1': 1.6, 'motor-nema23-23hs22-2804s': 0.92 } as Readonly<Record<string, number>>,
  /** The supplies the bus must stay above: the library's stepper drivers' motor supply and the converter the controller is
   * fed through. */
  lowestOf: ['driver-pololu-a4988', 'driver-pololu-drv8825', 'converter-pololu-d36v50f6'],
} as const;
export const HOLD_UP_SOURCE = 'Eaton. HV1840-2R7606-R, HV cylindrical cell supercapacitor: 2.7 V, 60 F, 0.018 Ω, 13.63 g, 18.5 mm across and 42 mm high, keeping 70% of its capacitance at the end of its life. https://www.eaton.com/us/en-us/skuPage.HV1840-2R7606-R.html. StepperOnline. 17HS19-2004S1 datasheet, drawing A0842: 2.00 A and 1.60 Ω a phase at 25 °C. https://static.maritex.eu/file/display/5sXxpHH1SP-JwnhJEZ0lhfX-xdYKZRi3/17HS19-2004S1_Full_Datasheet.pdf. StepperOnline. 23HS22-2804S NEMA 23 stepper motor listing: 2.8 A and 0.92 Ω, give or take 10%, a phase. https://www.omc-stepperonline.com/nema-23-bipolar-1-8deg-1-26nm-178-4oz-in-2-8a-2-5v-57x57x56mm-4-wires-23hs22-2804s';

/** What the hold-up bank must give and what it holds, for the design's motors, or null where a motor's maker gives no
 * phase resistance. It must last the hold and the lowering from the highest either joint may be set to, with both phases
 * of each motor at their full rated current, more than a driver gives them as it shares the current between the phases.
 * It holds what its cells keep at the end of their life between an empty pack's voltage, less the diode, and the lowest
 * supply the drivers and the controller's converter run on. Energies in J. */
export function holdUpOf(design: Pick<ArmDesign, 'machine' | 'ids'>): { watts: number; seconds: number; needJ: number; heldJ: number; fromV: number; toV: number } | null {
  const motors = [design.ids.shoulderMotor, design.ids.elbowMotor].map(instanceId => itemOfInstance(design.machine, instanceId));
  let motorW = 0;
  for (const itemId of motors) {
    const rated = currentsOf(itemId)?.rated, ohm = itemId ? HOLD_UP.phaseOhm[itemId] : undefined;
    if (!rated || !ohm) return null;
    motorW += 2 * rated ** 2 * ohm;
  }
  const watts = motorW + HOLD_UP.controllerW;
  const furthest = Math.max(LIMIT_RANGE.shoulderDeg[1] - AT_THE_SIDE.flexionDeg, LIMIT_RANGE.elbowDeg[1] - AT_THE_SIDE.elbowDeg);
  const seconds = STOP.holdS + furthest / STOP.degPerS;
  const fromV = CELLS * SENSING.emptyCellV - HOLD_UP.diodeV;
  const toV = Math.max(...HOLD_UP.lowestOf.map(id => itemById(id)?.ratings.find(rating => rating.quantity === 'voltageV' && (rating.role === 'motor-supply-range' || rating.role === 'input-range'))?.min ?? Infinity));
  const farads = (HOLD_UP.cellF / HOLD_UP.cells) * HOLD_UP.endOfLife;
  return { watts, seconds, needJ: watts * seconds, heldJ: 0.5 * farads * (fromV ** 2 - toV ** 2), fromV, toV };
}

/** The export's file for a printed part of the design, as standardExport.ts names it. */
function printFileOf(design: Pick<ArmDesign, 'code' | 'parts'>, name: string): string | null {
  const at = design.parts.findIndex(item => item.name === name);
  return at < 0 ? null : `arm-assist-${design.code}/${printPaths(design.parts.map(item => item.name))[at]}`;
}

const bought = (itemId: string, amount = '1'): Spare => ({ kind: 'bought', itemId, name: itemById(itemId)?.name ?? itemId, amount });
/** A side-release buckle is sold by the width of the webbing it takes, so the chest strap's does not fit the belt. */
const buckle = (webbingMm: number, strap: string): Spare => ({ kind: 'other', name: `${webbingMm} mm side-release buckle for the ${strap} (not in the parts library)` });

interface FaultInput { design: Pick<ArmDesign, 'code' | 'parts' | 'machine' | 'ids' | 'loads'>; limits: JointLimits }

/** Every fault of the design, in the order they are listed. */
export function faultsOf({ design, limits }: FaultInput): Fault[] {
  const machine = design.machine, ids: MachineIds = design.ids;
  // A cable a motor winds is drawn with a tension that stands for nothing. What it carries is the most its motor pulls in
  // the design's lift, which the layout's own cable check judges it at, friction counted the way that adds to the pull.
  const layout = woundLayout(layoutOf(machine), design.loads);
  const cableOf = (joint: 'elbow' | 'shoulder') => {
    const cable = layout.cables.find(item => item.id === (joint === 'elbow' ? ids.elbowCable : ids.shoulderCable));
    return cable ? analyzeCable(layout, cable) : null;
  };
  const rope = itemById(ARM_CABLE_ITEM);
  const out: Fault[] = [];
  for (const joint of ['elbow', 'shoulder'] as const) {
    const title = joint === 'elbow' ? 'Elbow' : 'Shoulder', cable = cableOf(joint);
    const lengthMm = cable ? Math.round(cable.lengthMm) : null;
    const cut = lengthMm ? `${lengthMm + 300} mm: the ${lengthMm} mm route and 150 mm at each end for its eye splice` : 'the route’s length and 150 mm at each end for its eye splice';
    const breakingN = rope?.ratings.find(rating => rating.role === 'breaking-strength')?.limit;
    // A wound cable whose pull comes to nothing, because it pulls the way gravity does or its motor's pull is not worked
    // out, is not said to carry nothing: the sentence is left out.
    const pull = cable && breakingN && cable.highestN > 0 ? ` It carries at most ${Math.round(cable.highestN)} N against the ${breakingN} N it breaks at.` : '';
    const cableRepair = (howToTell: string): Repair => ({
      howToTell, part: `The ${joint} cable`, spares: [bought(ARM_CABLE_ITEM, cut)],
      tools: ['Splicing fid', 'Sharp scissors', 'Tape measure', 'Hex keys for the drum’s clamp'],
      steps: [
        'Stop the arm, take the arm assist off and lay it flat.',
        `Loosen the ${joint} drum’s clamp and take the old cable off its anchor and every pulley.`,
        'Cut the new cord to length and splice an eye in one end.',
        `Run it the way the old one went: from the anchor over each pulley to the ${joint} drum, in its groove.`,
        'Splice the other eye, fix it on the drum and wind on two turns before tightening the clamp.',
      ],
      checkAfter: `With the arm assist worn and the help low, raise and lower the ${joint} three times: the drum and the joint stay within ${SENSING.slackDeg}° of each other the whole way and the controller’s fault list is empty.`,
      inspectEvery: 'Look along each cable before each day’s use; count its lifts on the overview each week.',
    });
    out.push({
      id: `cable-slack:${joint}`, kind: 'cable-slack', name: `${title} cable slack or broken`, severity: 'stop',
      sensedBy: `The ${joint} drum’s angle against the ${joint}’s own angle sensor, worked back through the cable, and the motor’s current falling to what it draws with no load.`,
      reading: { what: 'Drum against joint', normal: '0.5°', limit: `${SENSING.slackDeg}°`, happened: '25°' },
      meaning: `The ${joint} cable is slack or broken, so its motor no longer holds the ${joint}: the arm assist stops and lowers what it still holds.`,
      toDo: `Hold the wearer’s arm under the elbow while it lowers. Do not restart: a technician fits a new ${joint} cable.`,
      powerLoss: false,
      repair: cableRepair(`The ${joint} sags while its drum still turns; along the cable there is a break, a pulled-out splice or a loop off a pulley.${pull}`),
      basis: `The standard’s own: further apart than ${SENSING.slackDeg}° the cable cannot be carrying the arm, while the two sensors read within about a degree of each other with it taut.`,
    });
    out.push({
      id: `cable-fraying:${joint}`, kind: 'cable-fraying', name: `${title} cable due for changing`, severity: 'service',
      sensedBy: 'The controller counts each lift the cable bends over its pulleys through.',
      reading: { what: 'Lifts on this cable', normal: '1,240', limit: `${(SENSING.wornShare * SENSING.cableLifts).toLocaleString('en-US')}`, happened: `${(SENSING.wornShare * SENSING.cableLifts + 1).toLocaleString('en-US')}` },
      meaning: `The ${joint} cable has done ${Math.round(SENSING.wornShare * 100)}% of the lifts it is changed after, so it may be fraying where it bends over its pulleys.`,
      toDo: 'Use the arm as usual and book a technician to change the cable this week.',
      powerLoss: false,
      repair: cableRepair(`The count on the overview is past ${(SENSING.wornShare * SENSING.cableLifts).toLocaleString('en-US')} lifts; where the cord runs over a pulley it is fuzzy, flattened or has cut strands. Two or more cut strands next to each other means change it now (Samson 2024).`),
      basis: `No published fatigue life is known for this cord over pulleys this small, so the standard changes it after ${SENSING.cableLifts.toLocaleString('en-US')} lifts, a figure to be checked on the bench, and warns at ${Math.round(SENSING.wornShare * 100)}% of it. How to tell a worn rope: ${ALERT_SOURCES.rope}`,
    });
  }
  for (const joint of ['shoulder', 'elbow'] as const) {
    const title = joint === 'elbow' ? 'Elbow' : 'Shoulder', itemId = itemOfInstance(machine, joint === 'elbow' ? ids.elbowMotor : ids.shoulderMotor);
    const currents = currentsOf(itemId), motorName = itemId ? itemById(itemId)?.name ?? itemId : `the ${joint} motor`;
    const motorSpare = itemId ? [bought(itemId)] : [];
    const motorSteps = [
      'Stop the arm, take the arm assist off and lay it flat.',
      `Unplug the ${joint} motor’s power and signal leads at the back plate.`,
      `Loosen the ${joint} drum’s clamp and slip the cable’s turns off the drum.`,
      'Undo the motor’s screws on the back frame and fit the new one the same way round.',
      'Put the drum back, wind the cable on two turns, tighten the clamp and plug the leads in.',
    ];
    out.push({
      id: `motor-hot:${joint}`, kind: 'motor-hot', name: `${title} motor too hot`, severity: 'warning',
      sensedBy: `The temperature sensor in the ${joint} motor’s winding.`,
      reading: { what: 'Winding temperature', normal: '38 °C', limit: `${SENSING.hotC} °C`, happened: `${SENSING.hotC + 4} °C` },
      meaning: `The ${joint} motor has worked hard for a long time and is hot, so the arm assist eases its help to half until it cools.`,
      toDo: 'Finish what the wearer is doing, lower the arm and rest it for 15 minutes. If it comes back the same day, book a technician.',
      powerLoss: false,
      repair: {
        howToTell: `The ${joint} motor’s case is too hot to keep a hand on; the overview shows the warning more than once a day.`,
        part: `The ${joint} motor, ${motorName}, or a cable rubbing that makes it work harder`,
        spares: motorSpare, tools: ['Hex keys', 'Contact thermometer'],
        steps: [
          'Let the motor cool for 15 minutes.',
          `Turn the ${joint} drum by hand with the cable on: it should run smoothly; a rough spot is a pulley or the cable rubbing, so free it.`,
          'If it still heats up, change the motor:',
          ...motorSteps.slice(1),
        ],
        checkAfter: `Ten minutes of lifts at the usual help: the winding stays under ${SENSING.hotC} °C.`,
        inspectEvery: 'Read the motors’ temperatures on the overview each month.',
      },
      basis: `The standard’s own: the library gives no temperature rating for ${motorName}, so ${SENSING.hotC} °C is set to be checked against the maker’s figure.`,
    });
    out.push({
      id: `motor-stall:${joint}`, kind: 'motor-stall', name: `${title} motor stalled or over current`, severity: 'stop',
      sensedBy: `The ${joint} motor driver’s current, and its angle not changing while the controller asks it to move.`,
      reading: currents
        ? { what: 'Motor current', normal: amps(currents.rated * 0.4), limit: `${amps(currents.rated)} for ${SENSING.stallS} s${currents.peak ? `, or ${amps(currents.peak)} at once` : ''}`, happened: amps(currents.peak ?? currents.rated * 1.5) }
        : { what: 'Motor current', normal: '40% of rated', limit: `rated for ${SENSING.stallS} s`, happened: '150% of rated' },
      meaning: `The ${joint} motor is pulling hard and not turning: the cable is caught, something holds the arm, or the motor is failing. The arm assist stops and lowers the arm.`,
      toDo: 'Look for what holds the arm or the cable and free it. Do not restart until a technician has looked.',
      powerLoss: false,
      repair: {
        howToTell: `The ${joint} drum will not turn by hand with the cable off, or the cable is caught off a pulley.`,
        part: `The ${joint} motor, ${motorName}, or its cable caught on a pulley`,
        spares: motorSpare, tools: ['Hex keys'],
        steps: [
          `Take the arm assist off and follow the ${joint} cable from the drum to the anchor: put back any turn off its pulley.`,
          'Slip the cable off the drum and turn the drum by hand: if it binds, change the motor:',
          ...motorSteps.slice(1),
        ],
        checkAfter: currents ? `Three lifts at the usual help: the current stays under ${amps(currents.rated)} and the joint follows the drum.` : 'Three lifts at the usual help: the motor turns smoothly and the joint follows the drum.',
        inspectEvery: 'Turn each drum by hand when the cables are changed.',
      },
      basis: currents
        ? `${motorName}’s rated current of ${amps(currents.rated)}${currents.peak ? ` and ${amps(currents.peak)} at peak` : ''}, from its library entry; more than the rated current for ${SENSING.stallS} s is the standard’s own.`
        : `The library has no rated current for ${motorName}, so the stall is told by the motor not turning for ${SENSING.stallS} s while asked to.`,
    });
  }
  const pack = itemById(BATTERY_ITEM)?.name ?? 'Battery pack', holdUp = holdUpOf(design);
  const held = holdUp
    ? ` With the supply lost, the hold-up bank of ${HOLD_UP.cells} ${HOLD_UP.cell}s in series holds ${Math.round(holdUp.heldJ)} J at the end of their life, from ${volts(holdUp.fromV)} down to ${volts(holdUp.toV)}, against the ${Math.round(holdUp.needJ)} J of ${round(holdUp.seconds)} s holding the arm and lowering it from the highest either joint may be set to.`
    : ' With the supply lost, the hold-up bank is to be sized for this design’s motors: their maker gives no phase resistance.';
  const battery = (empty: boolean): Fault => ({
    id: empty ? 'battery-empty' : 'battery-low', kind: empty ? 'battery-empty' : 'battery-low',
    name: empty ? 'Battery empty or power lost' : 'Battery low', severity: empty ? 'stop' : 'warning',
    sensedBy: 'The controller measures the pack’s voltage.',
    reading: {
      what: 'Pack voltage', normal: volts(CELLS * SENSING.fullCellV),
      limit: `${volts(CELLS * (empty ? SENSING.emptyCellV : SENSING.lowCellV))} (${empty ? SENSING.emptyCellV : SENSING.lowCellV} V a cell)`,
      happened: volts(CELLS * (empty ? SENSING.emptyCellV : SENSING.lowCellV) - 0.2),
    },
    meaning: empty
      ? 'The battery is empty or its power is lost. The arm assist stops and lowers the arm to the side, kept going by the hold-up bank beside the motor drivers, before everything turns off.'
      : 'The battery is low: about a fifth of its charge is left. The arm assist eases its help to half to make it last.',
    toDo: empty ? 'Hold the wearer’s arm under the elbow while it lowers. Put in a charged pack before restarting.' : 'Finish what the wearer is doing and put in a charged pack within the hour.',
    powerLoss: empty,
    repair: {
      howToTell: empty
        ? `The pack reads under ${volts(CELLS * SENSING.emptyCellV)}, or its fuse is open or its lead loose.`
        : `The pack reads under ${volts(CELLS * SENSING.lowCellV)}.`,
      part: 'The battery pack on the back plate',
      spares: [bought(BATTERY_ITEM, '1, charged'), ...(empty ? [bought('fuse-eaton-atc-10')] : [])],
      tools: empty ? ['Charger for the pack', 'Fuse puller'] : ['Charger for the pack'],
      steps: [
        'Lower the arm and stop it.',
        'Unplug the pack at the back plate and lift it out of its holder.',
        ...(empty ? ['Look at the fuse beside the pack: change it if it has opened. Push the pack’s lead home.'] : []),
        'Put in a charged pack and plug it in; charge the old one.',
      ],
      checkAfter: `The pack reads over ${volts(CELLS * SENSING.fullCellV)}${empty ? `, the hold-up bank within ${volts(HOLD_UP.diodeV)} of it,` : ''} and the light on the shoulder strap is green.`,
      inspectEvery: empty
        ? 'Charge the pack every night; look at its case and lead each week. Each month, with the arm held out at a low help, unplug the pack: the arm holds, then comes down slowly on the hold-up bank.'
        : 'Charge the pack every night; look at its case and lead each week.',
    },
    basis: `The standard’s own, from the ${pack}: the cell’s maker ends discharge at 2.5 V (its library entry), so ${empty ? SENSING.emptyCellV : SENSING.lowCellV} V a cell leaves ${empty ? `enough to lower the arm.${held}` : 'about a fifth of the charge.'}`,
  });
  out.push(battery(false), battery(true));
  for (const cuff of ['upper-cuff', 'forearm-cuff'] as const) {
    const name = cuff === 'upper-cuff' ? 'Upper arm cuff' : 'Forearm cuff', liner = `${name} liner`, file = printFileOf(design, liner);
    out.push({
      id: `loose:${cuff}`, kind: 'loose', name: `${name} loose`, severity: 'warning',
      sensedBy: `The motion sensor on the ${name.toLowerCase()} against the angle of the joint it is strapped beside.`,
      reading: { what: 'Cuff against joint', normal: '1°', limit: `${SENSING.looseDeg}°`, happened: `${SENSING.looseDeg + 4}°` },
      meaning: `The ${name.toLowerCase()} has slipped round or along the arm, so the arm assist pushes on the arm in the wrong place. It eases its help to half.`,
      toDo: `Lower the arm, open the ${name.toLowerCase()}’s two straps, set the cuff back on its marks and close the straps so one finger fits under each.`,
      powerLoss: false,
      repair: {
        howToTell: `The cuff turns on the arm with its straps closed, or its liner is squashed flat or cracked.`,
        part: `The ${name.toLowerCase()}’s liner and straps`,
        spares: [...(file ? [{ kind: 'printed', file, name: liner } satisfies Spare] : []), { kind: 'other', name: '25 mm hook-and-loop strap, two to a cuff, through its slots (not in the parts library)' }, bought('sensor-adafruit-lsm6dsox')],
        tools: ['3D printer for the liner', 'Scissors'],
        steps: [
          'Take the cuff off the arm assist’s bar.',
          `Print a new liner from ${file ?? 'the export’s liner file'} and press it into the cuff’s shell.`,
          'Change a strap if its hooks no longer hold.',
          'Check the motion sensor is fast on the cuff; change it if it reads nothing.',
        ],
        checkAfter: `With the cuff closed, a slow lift: the cuff’s sensor and the joint stay within ${SENSING.looseDeg}° of each other.`,
        inspectEvery: 'Each time the arm assist is put on.',
      },
      basis: `The standard’s own: within ${SENSING.looseDeg}° the cuff moves with the arm as its liner gives; further apart, it has slipped.`,
    });
  }
  out.push({
    id: 'loose:harness', kind: 'loose', name: 'Harness strap open', severity: 'warning',
    sensedBy: 'A switch in each buckle of the chest strap and the waist belt.',
    reading: { what: 'Buckles closed', normal: '2 of 2', limit: '2 of 2', happened: '1 of 2' },
    meaning: 'A harness buckle is open, so the back plate can slide and the arm assist pulls on the shoulder instead. It eases its help to half.',
    toDo: 'Lower the arm and close the buckle; tighten the strap until the back plate does not slide.',
    powerLoss: false,
    repair: {
      howToTell: 'The buckle opens by itself, or its switch reads open with the buckle closed.',
      part: 'The buckle and its switch',
      spares: [bought('limit-switch-omron-ss-5gl-f'), buckle(HARNESS.chestWidthMm, 'chest strap'), buckle(HARNESS.beltWidthMm, 'waist belt')],
      tools: ['Small screwdriver', 'Needle and strong thread'],
      steps: ['Take the harness off.', 'Change a buckle that will not latch, sewing the new one on the strap’s loop.', 'Change the switch if it reads open with the buckle closed.'],
      checkAfter: 'Both buckles closed: the switches read 2 of 2 and the light on the shoulder strap is green.',
      inspectEvery: 'Each time the arm assist is put on.',
    },
    basis: 'A switch only reads open or closed, so any open buckle is a fault.',
  });
  for (const joint of ['shoulder', 'elbow'] as const) {
    const limit = joint === 'elbow' ? limits.elbowDeg : limits.shoulderDeg, title = joint === 'elbow' ? 'Elbow' : 'Shoulder';
    out.push({
      id: `joint-range:${joint}`, kind: 'joint-range', name: `${title} past its limit`, severity: 'warning',
      sensedBy: `The ${joint}’s angle sensor against the limit the clinician set.`,
      reading: { what: joint === 'elbow' ? 'Elbow bent' : 'Shoulder raised', normal: `${Math.round(limit * 0.6)}°`, limit: `${limit}°`, happened: `${limit + 5}°` },
      meaning: `The ${joint} has gone past the ${limit}° the clinician set for this wearer. The arm assist gives no help further that way.`,
      toDo: `Bring the arm back. If the wearer needs to go further, ask the clinician to look at the ${joint}’s limit.`,
      powerLoss: false,
      repair: {
        howToTell: `The ${joint}’s angle on the overview past ${limit}° with the arm where it should be means the sensor has moved; otherwise the wearer went past it.`,
        part: `The ${joint}’s angle sensor, or the limit`,
        spares: [{ kind: 'other', name: 'None: the sensor is set, not changed' }],
        tools: ['Protractor'],
        steps: [
          `Hold the ${joint} at a right angle measured with the protractor and read its sensor.`,
          'If it reads more than 2° away, set the sensor’s zero again.',
          'If it reads right, the wearer went past the limit: tell the clinician, who may change it.',
        ],
        checkAfter: `The ${joint}’s sensor reads within 2° of the protractor at a right angle.`,
        inspectEvery: 'At each visit to the clinician.',
      },
      basis: LIMITS_SOURCE,
    });
  }
  out.push({
    id: 'signal-lost', kind: 'signal-lost', name: 'Controller signal lost', severity: 'stop',
    sensedBy: 'Each motor driver times the messages from the controller.',
    reading: { what: 'Since the last message', normal: '2 ms', limit: `${SENSING.signalMs} ms`, happened: '250 ms' },
    meaning: 'The motor drivers stopped hearing the controller: a lead is loose or the controller has stopped. The drivers stop and lower the arm by themselves.',
    toDo: 'Hold the wearer’s arm under the elbow while it lowers. Do not restart until a technician has looked.',
    powerLoss: false,
    repair: {
      howToTell: 'The controller’s own light is off or still, or a signal lead between it and a motor is loose.',
      part: 'The signal leads and the controller',
      spares: [bought(CONTROLLER_ITEM)],
      tools: ['Small screwdriver', 'Computer with the controller’s program'],
      steps: ['Take the arm assist off.', 'Push each signal lead home at the controller and at each motor.', 'If the controller’s light stays off, change the controller and load its program.'],
      checkAfter: 'Ten minutes worn: no message gap over 10 ms on the overview.',
      inspectEvery: 'Push the leads home each month.',
    },
    basis: `The standard’s own: ${SENSING.signalMs} ms is ten of the controller’s usual message gaps, short enough that the arm has not moved far.`,
  });
  return out;
}

/** The worst of the faults, or null for none. */
export const worstOf = (faults: readonly Fault[]): Fault | null =>
  faults.reduce<Fault | null>((worst, fault) => !worst || SEVERITY[fault.severity].rank > SEVERITY[worst.severity].rank ? fault : worst, null);
