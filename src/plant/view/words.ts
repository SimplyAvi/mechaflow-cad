/* The plant's state in the words the screen uses: the shift clock, what is going on, each work order's progress, and
 * which waiting steps are the person's own. Plain functions of the simulation, so anything that describes the plant can
 * use them, not only the screen. */
import {
  arrivalOf, DOWN, equipmentDef, inSentence, jobOf, measureUnits, modeDef, openPermit, partMissing, permitDefFor, permitFor, pendingSteps, personOf, sees, spareDef, statusNames, waitsForPerson, workOf,
  type BufferDef, type JamStage, type PendingStep, type PersonDef, type PlantDefinition, type RepairStage, type Simulation, type SpareDef, type StationStatus, type WorkOrder, type WorkOrderState,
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

/** How long a station has been in its state, as every sentence of the overview and the station's own panel say it,
 * so one age never reads two ways on the screen: just now under a minute, then for 25 min. */
export const lasting = (seconds: number): string => (seconds < 60 ? 'just now' : `for ${span(seconds)}`);

const capital = (words: string): string => `${words[0].toUpperCase()}${words.slice(1)}`;

export { inSentence };

/** What a buffer holds of what it can: 3 of 6 for a queue, 9,960 of 20,700 kg for a tank. */
export const heldOf = (buffer: BufferDef, value: number): string =>
  `${Math.round(value).toLocaleString('en')} of ${buffer.capacity.toLocaleString('en')}${buffer.measure === 'count' ? '' : ` ${measureUnits[buffer.measure]}`}`;

/** Names in a sentence: Underbody cell, Body side cell and Respot line. */
export function listWords(names: readonly string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Which stops matter most to a person reading the floor: a fault before a repair under way before a wait. */
const SEVERITY: readonly StationStatus[] = ['faulted', 'tripped', 'safety-stop', 'locked-out', 'in-repair', 'awaiting-restart', 'held', 'planned-stop', 'paused'];

export interface Situation {
  tone: 'running' | 'stopped' | 'over';
  headline: string;
  lines: string[];
}

/** The spare part a work order waits for, when the store has none. */
const missingPart = (sim: Simulation, order: WorkOrder): SpareDef | null => (partMissing(sim, order) ? spareDef(sim, workOf(sim, order).part!) : null);

const ownLockOn = (sim: Simulation, order: WorkOrder): boolean =>
  sim.stations[order.station].locks.some(lock => lock.person === order.assignee);

/** The locks other technicians have on a work order's station, each named with the repair its owner is on. A station
 * may hold two repairs, and the test cycle of one runs under power, so it waits for the other's lock too. */
const otherLocks = (sim: Simulation, order: WorkOrder): string[] =>
  sim.stations[order.station].locks.filter(lock => lock.person !== order.assignee).map((lock) => {
    const job = jobOf(sim, lock.person);
    return `${personOf(sim, lock.person).name}'s lock${job ? ` (${job.id})` : ''}`;
  });

/** What the restart approval of a tested work order still waits for, as pendingSteps offers it: every other repair at
 * the station tested, and signed off where the plant asks for it, every work permit there closed, and the guard shut. A
 * lock still on the station is always the lock of another repair there that is not tested yet, since a technician locks
 * out only for their own work order and the approval needs every lock off. A closed work order keeps its technician,
 * who may have locked out here again since, so it is left out. */
const approvalWaits = (sim: Simulation, order: WorkOrder): string[] => {
  const run = sim.stations[order.station];
  const open = sim.workOrders.filter(other => other.station === order.station && other.kind !== 'jam' && other.state !== 'closed');
  const others = open.filter(other => other !== order);
  const untested = others.filter(other => other.state === 'repaired' || run.locks.some(lock => lock.person === other.assignee));
  const unsigned = sim.def.repairChecks?.signOff ? others.filter(other => other.state === 'verified') : [];
  return [
    ...untested.map(other => `${other.assignee ? personOf(sim, other.assignee).name : 'a technician'} to test ${other.id}`),
    ...unsigned.map(other => `the operator to sign off ${other.id}`),
    ...open.flatMap(other => openPermit(sim, other) ?? []).map(permit => `permit ${permit.id} to be closed`),
    ...(run.guardOpen ? ['the guard to be shut'] : []),
  ];
};

/** Only one technician repairs a station at a time, so another's repair under way holds this one back: the sentence
 * that says so, after what the order has done so far, or undefined while the station is free to repair. */
const otherRepair = (sim: Simulation, order: WorkOrder, done: string): string | undefined => {
  const other = sim.stations[order.station].repair;
  const who = order.assignee ? personOf(sim, order.assignee).name : null;
  return other
    ? `${done}; waiting for ${personOf(sim, other.person).name}'s repair (${other.workOrder}), done at ${clockAt(sim, other.endsAt)}, before ${who} starts the repair.`
    : undefined;
};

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
  // pendingSteps puts the permit first from arrival until the repair is under way, so the sentence does too.
  if (['on-site', 'locked-out', 'zero-energy', 'diagnosed'].includes(order.state)) {
    const permitDef = permitDefFor(sim, order.station, order.equipment);
    if (permitDef && !permitFor(sim, order)) {
      const asked = openPermit(sim, order);
      return asked
        ? `Permit ${asked.id} (${permitDef.name.toLowerCase()}) is asked for; it waits to be signed before the work on the ${inSentence(equipment)} goes on.`
        : `${who} must ask for a ${permitDef.name.toLowerCase()} permit before the work on the ${inSentence(equipment)} goes on.`;
    }
  }
  switch (order.state) {
    case 'requested': return order.kind === 'planned' ? 'Due by its counter; waiting for a technician to be sent.'
      : order.kind === 'predictive' ? 'Asked for before a failure; waiting for a technician to be sent.' : 'Waiting for a technician to be sent.';
    case 'assigned': return `${who} is on the way, there at ${clockAt(sim, order.arrivesAt ?? sim.now)}.`;
    case 'on-site': return `${who} is at the station and locks it out next.`;
    case 'locked-out': {
      if (sim.def.repairChecks?.zeroEnergy) return `${who} has locked it out and tries the start button next, to prove nothing moves.`;
      const missing = missingPart(sim, order);
      if (missing) return `Locked out; waiting for ${inSentence(missing.name)}, due at ${clockAt(sim, arrivalOf(sim, missing.id) ?? sim.now)}.`;
      return otherRepair(sim, order, 'Locked out') ?? `${who} has locked it out and starts the repair.`;
    }
    case 'zero-energy': return `Zero energy proved; ${who} finds the cause next.`;
    case 'diagnosed': {
      const missing = missingPart(sim, order);
      if (missing) return `Cause found; waiting for ${inSentence(missing.name)}, due at ${clockAt(sim, arrivalOf(sim, missing.id) ?? sim.now)}.`;
      return otherRepair(sim, order, 'Cause found') ?? `Cause found; ${who} starts the repair.`;
    }
    case 'in-repair': return `${who} is repairing the ${inSentence(equipment)}, done at ${clockAt(sim, run.repair?.endsAt ?? sim.now)}.`;
    case 'repaired': {
      if (ownLockOn(sim, order)) return `Repaired; ${who} takes their lock off next.`;
      const held = otherLocks(sim, order);
      return held.length ? `Repaired; waiting for ${listWords(held)} to come off before ${who} tests it.` : `Repaired and unlocked; ${who} tests it next.`;
    }
    case 'verified': {
      if (sim.def.repairChecks?.signOff) return 'Tested; waiting for the operator to sign it back into their care.';
      const waits = approvalWaits(sim, order);
      return waits.length
        ? `Tested; waiting for ${listWords(waits)} before the restart is approved.`
        : 'Tested; waiting for a team leader or supervisor to approve the restart.';
    }
    case 'signed-off': {
      const waits = approvalWaits(sim, order);
      return waits.length
        ? `Signed off by the operator; waiting for ${listWords(waits)} before the restart is approved.`
        : 'Signed off by the operator; waiting for a team leader or supervisor to approve the restart.';
    }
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

export interface Stage { id: RepairStage | JamStage; label: string; state: 'done' | 'current' | 'next' }

/** A repair's steps in order. Proving zero energy, finding the cause and the operator's sign-off are only for a plant
 * whose repairs ask for them (`repairChecks`). */
const REPAIR_STAGES: ReadonlyArray<{ id: RepairStage; label: string }> = [
  { id: 'reported', label: 'Reported' }, { id: 'sent', label: 'Technician sent' }, { id: 'on-site', label: 'On site' },
  { id: 'locked-out', label: 'Locked out' }, { id: 'zero-energy', label: 'Zero energy proved' }, { id: 'diagnosed', label: 'Cause found' },
  { id: 'repaired', label: 'Repaired' }, { id: 'lock-off', label: 'Lock off' }, { id: 'tested', label: 'Tested' },
  { id: 'signed-off', label: 'Operator signed off' }, { id: 'approved', label: 'Restart approved' },
];
const JAM_STAGES: ReadonlyArray<{ id: JamStage; label: string }> = [
  { id: 'stopped', label: 'Stopped' }, { id: 'guard-open', label: 'Guard open' }, { id: 'cleared', label: 'Cleared' },
  { id: 'guard-shut', label: 'Guard shut' }, { id: 'reset', label: 'Reset' }, { id: 'restarted', label: 'Restarted' },
];
/** The stage each state has finished; the stage after it is the one under way. */
const REPAIR_DONE: Readonly<Record<WorkOrderState, RepairStage>> = {
  requested: 'reported', assigned: 'sent', 'on-site': 'on-site', 'locked-out': 'locked-out', 'zero-energy': 'zero-energy',
  diagnosed: 'diagnosed', 'in-repair': 'diagnosed', repaired: 'lock-off', verified: 'tested', 'signed-off': 'signed-off', closed: 'approved',
};

const staged = (stages: ReadonlyArray<{ id: RepairStage | JamStage; label: string }>, reached: number): Stage[] =>
  stages.map((stage, index) => ({ ...stage, state: index < reached ? 'done' : index === reached ? 'current' : 'next' }));

/** A work order's steps from report to restart, each done, under way or still to come. */
export function stagesOf(sim: Simulation, order: WorkOrder): Stage[] {
  const run = sim.stations[order.station];
  if (order.kind !== 'jam') {
    const checks = sim.def.repairChecks;
    const stages = REPAIR_STAGES.filter(({ id }) => (id !== 'zero-energy' || checks?.zeroEnergy) && (id !== 'diagnosed' || checks?.findCause)
      && (id !== 'signed-off' || checks?.signOff));
    // A repaired order stays at Lock off only while its own technician's lock is on: another repair's lock there holds
    // back its test, which is then the step it waits at.
    const done = order.state === 'repaired' && ownLockOn(sim, order) ? 'repaired' : REPAIR_DONE[order.state];
    // A state whose own stage this plant leaves out has done every stage before it.
    const at = REPAIR_STAGES.findIndex(({ id }) => id === done);
    return staged(stages, stages.filter(({ id }) => REPAIR_STAGES.findIndex(stage => stage.id === id) <= at).length);
  }
  if (order.state === 'closed') return staged(JAM_STAGES, JAM_STAGES.length);
  if (order.state === 'requested') return staged(JAM_STAGES, run.guardOpen ? 2 : 1);
  if (order.state === 'in-repair') return staged(JAM_STAGES, 2);
  return staged(JAM_STAGES, run.guardOpen ? 3 : run.safetyLatched ? 4 : 5);
}
