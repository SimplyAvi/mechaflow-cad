/* The plant's state in the words the screen uses: the shift clock, what is going on, each work order's progress, and
 * which waiting steps are the person's own. Plain functions of the simulation, so anything that describes the plant can
 * use them, not only the screen. */
import {
  DOWN, equipmentDef, jobOf, measureUnits, modeDef, pendingSteps, personOf, sees, statusNames, waitsForPerson,
  type BufferDef, type PendingStep, type PersonDef, type Simulation, type StationStatus, type WorkOrder, type WorkOrderState,
} from '../sim';

const pad = (value: number): string => String(value).padStart(2, '0');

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

/** Names in a sentence: Underbody cell, Body side cell and Respot line. */
export function listWords(names: readonly string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** What a buffer holds of what it can: 3 of 6 for a queue, 9,960 of 20,700 kg for a tank. */
export const heldOf = (buffer: BufferDef, value: number): string =>
  `${Math.round(value).toLocaleString('en')} of ${buffer.capacity.toLocaleString('en')}${buffer.measure === 'count' ? '' : ` ${measureUnits[buffer.measure]}`}`;

/** Which stops matter most to a person reading the floor: a fault before a repair under way before a wait. */
const SEVERITY: readonly StationStatus[] = ['faulted', 'safety-stop', 'locked-out', 'in-repair', 'awaiting-restart', 'held', 'planned-stop', 'paused'];

export interface Situation {
  tone: 'running' | 'stopped' | 'over';
  headline: string;
  lines: string[];
}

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
 * the station tested, and the guard shut. A lock still on the station is always the lock of another repair there that
 * is not tested yet, since a technician locks out only for their own work order and the approval needs every lock off.
 * A closed work order keeps its technician, who may have locked out here again since, so it is left out. */
const approvalWaits = (sim: Simulation, order: WorkOrder): string[] => {
  const run = sim.stations[order.station];
  const untested = sim.workOrders.filter(other => other !== order && other.station === order.station && other.kind !== 'jam'
    && other.state !== 'closed' && (other.state === 'repaired' || run.locks.some(lock => lock.person === other.assignee)));
  return [
    ...untested.map(other => `${other.assignee ? personOf(sim, other.assignee).name : 'a technician'} to test ${other.id}`),
    ...(run.guardOpen ? ['the guard to be shut'] : []),
  ];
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
  switch (order.state) {
    case 'requested': return order.kind === 'predictive' ? 'Asked for by a wear signal; waiting for a technician to be sent.' : 'Waiting for a technician to be sent.';
    case 'assigned': return `${who} is on the way, there at ${clockAt(sim, order.arrivesAt ?? sim.now)}.`;
    case 'on-site': return `${who} is at the station and locks it out next.`;
    case 'locked-out': {
      // Only one technician repairs a station at a time, so another's repair under way holds this one back.
      const other = run.repair;
      return other
        ? `Locked out; waiting for ${personOf(sim, other.person).name}'s repair (${other.workOrder}), done at ${clockAt(sim, other.endsAt)}, before ${who} starts the repair.`
        : `${who} has locked it out and starts the repair.`;
    }
    case 'in-repair': return `${who} is repairing the ${equipment.toLowerCase()}, done at ${clockAt(sim, run.repair?.endsAt ?? sim.now)}.`;
    case 'repaired': {
      if (ownLockOn(sim, order)) return `Repaired; ${who} takes their lock off next.`;
      const held = otherLocks(sim, order);
      return held.length ? `Repaired; waiting for ${listWords(held)} to come off before ${who} tests it.` : `Repaired and unlocked; ${who} tests it next.`;
    }
    case 'verified': {
      const waits = approvalWaits(sim, order);
      return waits.length
        ? `Tested; waiting for ${listWords(waits)} before the restart is approved.`
        : 'Tested; waiting for a team leader or supervisor to approve the restart.';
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

/** What is going on in the plant now, the worst first. */
export function situation(sim: Simulation): Situation {
  const def = sim.def;
  if (sim.now >= def.shiftSeconds) {
    return { tone: 'over', headline: `The shift is over: ${sim.finished.length} ${def.product.units} made of ${Math.floor(def.shiftSeconds / def.taktSeconds)} planned.`, lines: [] };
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
      lines: [`${sim.finished.length} ${sim.finished.length === 1 ? def.product.unit : def.product.units} made, ${planned} planned by now.`],
    };
  }
  if (!stopped.length) {
    return {
      tone: 'running',
      headline: `The plant is running: ${sim.finished.length} ${def.product.units} made, ${planned} planned by now.`,
      lines: sim.workOrders.filter(order => order.state !== 'closed').map(order => `${def.stations.find(station => station.id === order.station)!.name}: ${orderProgress(sim, order)}`),
    };
  }
  const cause = (station: string, run: typeof stopped[number]['run']): string =>
    run.fault ? `: ${modeDef(sim, station, run.fault.equipment, run.fault.mode).name.toLowerCase()}` : '';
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

const REPAIR_STAGES = ['Reported', 'Technician sent', 'On site', 'Locked out', 'Repaired', 'Lock off', 'Tested', 'Restart approved'] as const;
const JAM_STAGES = ['Stopped', 'Guard open', 'Cleared', 'Guard shut', 'Reset', 'Restarted'] as const;
/** How many repair stages each state has done; the stage after them is the one under way. */
const REPAIR_REACHED: Readonly<Record<WorkOrderState, number>> = {
  requested: 1, assigned: 2, 'on-site': 3, 'locked-out': 4, 'in-repair': 4, repaired: 6, verified: 7, closed: 8,
};

const staged = (labels: readonly string[], reached: number): Stage[] =>
  labels.map((label, index) => ({ label, state: index < reached ? 'done' : index === reached ? 'current' : 'next' }));

/** A work order's steps from report to restart, each done, under way or still to come. */
export function stagesOf(sim: Simulation, order: WorkOrder): Stage[] {
  const run = sim.stations[order.station];
  // A repaired order stays at Lock off only while its own technician's lock is on: another repair's lock there holds
  // back its test, which is then the step it waits at.
  if (order.kind !== 'jam') return staged(REPAIR_STAGES, order.state === 'repaired' && ownLockOn(sim, order) ? 5 : REPAIR_REACHED[order.state]);
  if (order.state === 'closed') return staged(JAM_STAGES, JAM_STAGES.length);
  if (order.state === 'requested') return staged(JAM_STAGES, run.guardOpen ? 2 : 1);
  if (order.state === 'in-repair') return staged(JAM_STAGES, 2);
  return staged(JAM_STAGES, run.guardOpen ? 3 : run.safetyLatched ? 4 : 5);
}
