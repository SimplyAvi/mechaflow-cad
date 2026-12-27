/* The plant's state in the words the screen uses: the shift clock, what is going on, each work order's progress, and
 * which waiting steps are the person's own. Plain functions of the simulation, so anything that describes the plant can
 * use them, not only the screen. */
import {
  arrivalOf, DOWN, equipmentDef, measureUnits, modeDef, partMissing, pendingSteps, personOf, sees, spareDef, statusNames, waitsForPerson, workOf,
  type BufferDef, type PendingStep, type PersonDef, type PlantDefinition, type Simulation, type SpareDef, type StationStatus, type WorkOrder, type WorkOrderState,
} from '../sim';

const pad = (value: number): string => String(value).padStart(2, '0');

/** What a plant calls the parts it is divided into: a process plant drawn as a flow has areas, a factory has shops. */
export const areaWords = (def: PlantDefinition): { one: string; many: string } => (def.flowsheet ? { one: 'area', many: 'areas' } : { one: 'shop', many: 'shops' });

/** The time of day on the shift's clock, 06:12. */
export function clockAt(sim: Simulation, at: number = sim.now): string {
  const minutes = sim.def.shiftStart.hour * 60 + sim.def.shiftStart.minute + Math.floor(at / 60);
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

/** A span of time as a person says it: 40 s, 25 min, 1 h 5 min. */
export function span(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`;
}

export const percent = (value: number): string => `${Math.round(value * 100)}%`;

/** A name as it reads inside a sentence: its first letter lowered and the rest left as written, so a tag or an
 * abbreviation keeps its capitals ("the P-361 filler feed pump", "UV lamp", "pH electrode ageing"). */
export const inSentence = (name: string): string => {
  const first = name.split(/\s/, 1)[0];
  return /\d/.test(first) || /[A-Z].*[A-Z]/.test(first) || /^[a-z]/.test(first) ? name : name[0].toLowerCase() + name.slice(1);
};

/** What a buffer holds of what it can: 3 of 6 for a queue, 9,960 of 20,700 kg for a tank. */
export const heldOf = (buffer: BufferDef, value: number): string =>
  `${Math.round(value).toLocaleString('en')} of ${buffer.capacity.toLocaleString('en')}${buffer.measure === 'count' ? '' : ` ${measureUnits[buffer.measure]}`}`;

/** Which stops matter most to a person reading the floor: a fault before a repair under way before a wait. */
const SEVERITY: readonly StationStatus[] = ['faulted', 'tripped', 'safety-stop', 'locked-out', 'in-repair', 'awaiting-restart', 'held', 'planned-stop', 'paused'];

export interface Situation {
  tone: 'running' | 'stopped' | 'over';
  headline: string;
  lines: string[];
}

/** The spare part a work order waits for, when the store has none. */
const missingPart = (sim: Simulation, order: WorkOrder): SpareDef | null => (partMissing(sim, order) ? spareDef(sim, workOf(sim, order).part!) : null);

/** Where a work order has got to and who has it, in one sentence. */
export function orderProgress(sim: Simulation, order: WorkOrder): string {
  const who = order.assignee ? personOf(sim, order.assignee).name : null;
  const run = sim.stations[order.station];
  const equipment = equipmentDef(sim, order.station, order.equipment).name;
  if (order.kind === 'jam') {
    if (order.state === 'closed') return 'Cleared and restarted.';
    if (order.state === 'requested') return run.guardOpen ? 'Guard open; waiting for someone to clear the jam.' : 'Waiting for an operator to open the guard and clear it.';
    if (order.state === 'in-repair') return `${run.repair ? personOf(sim, run.repair.person).name : 'An operator'} is clearing it behind the open guard.`;
    if (run.guardOpen) return 'Cleared; the guard is still open.';
    if (run.safetyLatched) return 'Cleared and the guard is shut; the safety stop waits for a reset at the cell.';
    return 'Reset; it waits for a restart.';
  }
  switch (order.state) {
    case 'requested': return order.kind === 'planned' ? 'Due by its counter; waiting for a technician to be sent.'
      : order.kind === 'predictive' ? 'Asked for before a failure; waiting for a technician to be sent.' : 'Waiting for a technician to be sent.';
    case 'assigned': return `${who} is on the way, there at ${clockAt(sim, order.arrivesAt ?? sim.now)}.`;
    case 'on-site': return `${who} is at the station and locks it out next.`;
    case 'locked-out': {
      if (sim.def.repairChecks?.zeroEnergy) return `${who} has locked it out and tries the start button next, to prove nothing moves.`;
      const missing = missingPart(sim, order);
      return missing ? `Locked out; waiting for ${inSentence(missing.name)}, due at ${clockAt(sim, arrivalOf(sim, missing.id) ?? sim.now)}.` : `${who} has locked it out and starts the repair.`;
    }
    case 'zero-energy': return `Zero energy proved; ${who} finds the cause next.`;
    case 'diagnosed': {
      const missing = missingPart(sim, order);
      return missing ? `Cause found; waiting for ${inSentence(missing.name)}, due at ${clockAt(sim, arrivalOf(sim, missing.id) ?? sim.now)}.` : `Cause found; ${who} starts the repair.`;
    }
    case 'in-repair': return `${who} is repairing the ${inSentence(equipment)}, done at ${clockAt(sim, run.repair?.endsAt ?? sim.now)}.`;
    case 'repaired': return run.locks.length ? `Repaired; ${who} takes their lock off next.` : `Repaired and unlocked; ${who} tests it next.`;
    case 'verified': return sim.def.repairChecks?.signOff ? 'Tested; waiting for the operator to sign it back into their care.' : 'Tested; waiting for a team leader or supervisor to approve the restart.';
    case 'signed-off': return 'Signed off by the operator; waiting for a team leader or supervisor to approve the restart.';
    case 'closed': return `Closed at ${clockAt(sim, order.closedAt ?? sim.now)}.`;
  }
}

const openOrders = (sim: Simulation, station: string): WorkOrder[] =>
  sim.workOrders.filter(order => order.station === station && order.state !== 'closed');

/** The open work order a station's stop is about: the one for the fault that stopped it, else its oldest open one. */
export function openOrderAt(sim: Simulation, station: string): WorkOrder | undefined {
  const open = openOrders(sim, station);
  return open.find(order => order.id === sim.stations[station].fault?.workOrder) ?? open[0];
}

/** The finished units so far, with the product's word for one or many. */
const madeCount = (sim: Simulation): string => `${sim.finished.length} ${sim.finished.length === 1 ? sim.def.product.unit : sim.def.product.units}`;

/** What is going on in the plant now, the worst first. */
export function situation(sim: Simulation): Situation {
  const def = sim.def;
  if (sim.now >= def.shiftSeconds) {
    return { tone: 'over', headline: `The shift is over: ${madeCount(sim)} made of ${Math.floor(def.shiftSeconds / def.taktSeconds)} planned.`, lines: [] };
  }
  const stopped = def.stations
    .map(station => ({ station, run: sim.stations[station.id] }))
    .filter(({ run }) => DOWN.has(run.status))
    .sort((a, b) => SEVERITY.indexOf(a.run.status) - SEVERITY.indexOf(b.run.status));
  const planned = Math.floor(sim.now / def.taktSeconds);
  const working = def.stations.some(station => ['working', 'routine'].includes(sim.stations[station.id].status));
  if (!stopped.length && !working) {
    return {
      tone: 'stopped',
      headline: 'No station is working: each one is blocked or waiting for parts.',
      lines: [`${madeCount(sim)} made, ${planned} planned by now.`],
    };
  }
  if (!stopped.length) {
    return {
      tone: 'running',
      headline: `The plant is running: ${madeCount(sim)} made, ${planned} planned by now.`,
      lines: sim.workOrders.filter(order => order.state !== 'closed').map(order => `${def.stations.find(station => station.id === order.station)!.name}: ${orderProgress(sim, order)}`),
    };
  }
  const cause = (station: string, run: typeof stopped[number]['run']): string =>
    run.fault ? `: ${inSentence(modeDef(sim, station, run.fault.equipment, run.fault.mode).name)}` : '';
  // A stopped station's sentence is its fault's work order's, so it goes with the fault named before it. Once no fault
  // is named and more than one work order is open there, the sentence says which one it is about.
  const progress = (station: string): string => {
    const order = openOrderAt(sim, station);
    if (!order) return '';
    const named = !sim.stations[station].fault && openOrders(sim, station).length > 1;
    const about = named ? `${order.id}: ` : '';
    return ` ${about}${orderProgress(sim, order)}`;
  };
  const [first, ...rest] = stopped;
  const age = (run: typeof first.run): string => lasting(sim.now - run.since);
  return {
    tone: 'stopped',
    headline: `${first.station.name} is ${statusNames[first.run.status]}${cause(first.station.id, first.run)}.`,
    lines: [
      `${capital(age(first.run))}.${progress(first.station.id)}`,
      ...rest.map(({ station, run }) => `${station.name} is ${statusNames[run.status]}${cause(station.id, run)}, ${age(run)}.${progress(station.id)}`),
    ],
  };
}

export interface StepsForPerson {
  /** Steps waiting for this person: theirs by name, or their role's. */
  mine: PendingStep[];
  /** Steps waiting for someone else at the screen, with who may take each. */
  others: Array<{ step: PendingStep; people: PersonDef[] }>;
}

export function stepsFor(sim: Simulation, personId: string): StepsForPerson {
  const me = personOf(sim, personId);
  // A role that may not see alarms is not shown the steps that answer them either.
  const waiting = pendingSteps(sim).filter(step => waitsForPerson(sim, step) && (step.action !== 'acknowledge' || sees(me.role, 'alarms')));
  const isMine = (step: PendingStep): boolean => (step.person ? step.person === me.id : step.roles.includes(me.role));
  return {
    mine: waiting.filter(isMine),
    others: waiting.filter(step => !isMine(step)).map(step => ({
      step,
      people: step.person ? [personOf(sim, step.person)] : sim.def.people.filter(person => step.roles.includes(person.role)),
    })),
  };
}

export interface Stage { label: string; state: 'done' | 'current' | 'next' }

/** The same loop for a plant that asks for the lockout to be proved, the cause found and the operator's sign-off. */
const CHECKED_STAGES = ['Reported', 'Technician sent', 'On site', 'Locked out', 'Zero energy proved', 'Cause found', 'Repaired', 'Lock off', 'Tested', 'Operator signed off', 'Restart approved'] as const;
const JAM_STAGES = ['Stopped', 'Guard open', 'Cleared', 'Guard shut', 'Reset', 'Restarted'] as const;
/** The stage each state has finished, by its label; the stage after it is the one under way. */
const REPAIR_DONE: Readonly<Record<WorkOrderState, string>> = {
  requested: 'Reported', assigned: 'Technician sent', 'on-site': 'On site', 'locked-out': 'Locked out', 'zero-energy': 'Zero energy proved',
  diagnosed: 'Cause found', 'in-repair': 'Cause found', repaired: 'Lock off', verified: 'Tested', 'signed-off': 'Operator signed off', closed: 'Restart approved',
};

const staged = (labels: readonly string[], reached: number): Stage[] =>
  labels.map((label, index) => ({ label, state: index < reached ? 'done' : index === reached ? 'current' : 'next' }));

/** A work order's steps from report to restart, each done, under way or still to come. */
export function stagesOf(sim: Simulation, order: WorkOrder): Stage[] {
  const run = sim.stations[order.station];
  if (order.kind !== 'jam') {
    const checks = sim.def.repairChecks;
    const labels = CHECKED_STAGES.filter(label => (label !== 'Zero energy proved' || checks?.zeroEnergy) && (label !== 'Cause found' || checks?.findCause)
      && (label !== 'Operator signed off' || checks?.signOff));
    const done = order.state === 'repaired' && run.locks.length ? 'Repaired' : REPAIR_DONE[order.state];
    // A state whose own stage this plant leaves out has done every stage before it.
    const at = CHECKED_STAGES.indexOf(done as typeof CHECKED_STAGES[number]);
    return staged(labels, labels.filter(label => CHECKED_STAGES.indexOf(label) <= at).length);
  }
  if (order.state === 'closed') return staged(JAM_STAGES, JAM_STAGES.length);
  if (order.state === 'requested') return staged(JAM_STAGES, run.guardOpen ? 2 : 1);
  if (order.state === 'in-repair') return staged(JAM_STAGES, 2);
  return staged(JAM_STAGES, run.guardOpen ? 3 : run.safetyLatched ? 4 : 5);
}
