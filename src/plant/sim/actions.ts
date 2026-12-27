/* What people do to the plant, each checked twice: is this person's role allowed to (roles.ts), and is it safe and in
 * order now. A refusal says why in words and what comes first, and is logged, because a refused restart is as much a
 * part of the record as an approved one. `pendingSteps` lists what every open situation needs next and who may do it;
 * the screen shows a person their own, and the simulated crew (crew.ts) takes the rest. */
import { clearAlarm, equipmentDef, fail, freeze, log, modeDef, raiseAlarm, refreshAll, resume, schedule, stationDef, unload } from './engine';
import type { PersonDef, RoleId, Seconds } from './model';
import { anyOf, can, rolesFor, type ActionId } from './roles';
import type { Simulation, StationRun, WorkOrder } from './state';

export interface Target {
  station: string;
  alarm?: string;
  workOrder?: string;
  /** For dispatch: who to send. A technician who dispatches without naming one takes the job. */
  technician?: string;
  /** For a drill: what to make fail. */
  equipment?: string;
  mode?: string;
}

export type Outcome = { ok: true; text: string } | { ok: false; reason: string };

export const personOf = (sim: Simulation, id: string): PersonDef => {
  const found = sim.def.people.find(person => person.id === id);
  if (!found) throw new Error(`No person ${id}`);
  return found;
};

/** A repair done at the station but not yet tested, which holds back the approval of the station's restart. */
const untestedRepair = (sim: Simulation, station: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.station === station && order.kind !== 'jam' && order.state === 'repaired');

/** The work order a person has been sent to and not yet seen closed: a technician has one job at a time. */
export const jobOf = (sim: Simulation, person: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.assignee === person && order.state !== 'closed');

const orderOf = (sim: Simulation, target: Target): WorkOrder | undefined =>
  target.workOrder ? sim.workOrders.find(order => order.id === target.workOrder)
    : sim.workOrders.find(order => order.station === target.station && order.state !== 'closed');

/** A repair's steps as one sentence: each after the first starts in lower case after its semicolon, unless it starts
 * with an abbreviation such as PLC. */
export const inOneSentence = (steps: readonly string[]): string =>
  steps.map((step, index) => (index && /^[A-Z][a-z]/.test(step) ? step[0].toLowerCase() + step.slice(1) : step)).join('; ');

/** The jam at a station that is not restarted yet: its guard, reset and restart steps go in its history. */
const openJam = (sim: Simulation, station: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.station === station && order.kind === 'jam' && order.state !== 'closed');

const hasGuard = (sim: Simulation, station: string): boolean =>
  (stationDef(sim, station).cell?.guards ?? []).some(guard => guard === 'interlocked-door' || guard === 'light-curtain' || guard === 'area-scanner');

function refuse(sim: Simulation, person: PersonDef, target: Target, reason: string): Outcome {
  log(sim, { kind: 'refused', station: target.station, person: person.id, text: `${person.name}: ${reason}` });
  return { ok: false, reason };
}

function done(sim: Simulation, person: PersonDef, target: Target, text: string): Outcome {
  log(sim, { kind: 'action', station: target.station, person: person.id, text: `${person.name} ${text}` });
  refreshAll(sim);
  return { ok: true, text: `${person.name} ${text}` };
}

const name = (sim: Simulation, station: string): string => stationDef(sim, station).name;

/** Does what a person asks, or says why not. Nothing changes on a refusal but the log. */
export function act(sim: Simulation, personId: string, action: ActionId, target: Target): Outcome {
  const person = personOf(sim, personId);
  if (!can(person.role, action)) {
    return refuse(sim, person, target, `${anyOf([person.role])} may not ${verbs[action]}; ask ${anyOf(rolesFor(action))}.`);
  }
  const run = sim.stations[target.station];
  if (!run) return refuse(sim, person, target, `there is no station ${target.station}.`);
  const handler = handlers[action];
  return handler(sim, person, run, target);
}

const verbs: Readonly<Record<ActionId, string>> = {
  acknowledge: 'acknowledge alarms',
  dispatch: 'send a technician',
  lock: 'put a lock on a machine',
  unlock: 'take a lock off',
  repair: 'repair a machine',
  'clear-jam': 'clear a jam',
  verify: 'test a repaired machine',
  'approve-restart': 'approve a restart after a repair',
  'open-guard': 'open a guard',
  'close-guard': 'close a guard',
  reset: 'reset a safety stop',
  restart: 'restart a station',
  pause: 'pause a station',
  resume: 'resume a station',
  'release-hold': 'release held work',
  'inject-fault': 'start a drill',
};

type Handler = (sim: Simulation, person: PersonDef, run: StationRun, target: Target) => Outcome;

const handlers: Readonly<Record<ActionId, Handler>> = {
  acknowledge(sim, person, _run, target) {
    const alarm = sim.alarms.find(candidate => candidate.id === target.alarm);
    if (!alarm) return refuse(sim, person, target, 'that alarm is not there.');
    if (alarm.acknowledged) return refuse(sim, person, target, `${alarm.id} was already acknowledged.`);
    alarm.acknowledged = { person: person.id, at: sim.now };
    return done(sim, person, target, `acknowledged ${alarm.id}: ${alarm.text}`);
  },

  dispatch(sim, person, _run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair to send anyone to.');
    if (order.state !== 'requested') return refuse(sim, person, target, `${order.id} already has a technician.`);
    const technicianId = target.technician ?? (person.role === 'maintenance' ? person.id : undefined);
    if (!technicianId) return refuse(sim, person, target, 'say which technician to send.');
    const technician = sim.def.people.find(candidate => candidate.id === technicianId);
    if (!technician || technician.role !== 'maintenance') return refuse(sim, person, target, 'only a maintenance technician can be sent to a repair.');
    if (jobOf(sim, technician.id)) return refuse(sim, person, target, `${technician.name} is on another job.`);
    order.state = 'assigned';
    order.assignee = technician.id;
    order.arrivesAt = sim.now + sim.crewTimes.travel;
    order.history.push({ at: sim.now, text: `${technician.name} sent.`, person: person.id, stage: 'sent' });
    schedule(sim, { at: order.arrivesAt, kind: 'arrive', workOrder: order.id, station: order.station });
    return done(sim, person, target, technician.id === person.id ? `took ${order.id} at ${name(sim, order.station)}.` : `sent ${technician.name} to ${order.id} at ${name(sim, order.station)}.`);
  },

  lock(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair here to lock out for.');
    if (order.assignee !== person.id) return refuse(sim, person, target, `${order.id} is not yours; the technician sent to it locks it out.`);
    if (order.state === 'assigned') return refuse(sim, person, target, 'you have not reached the station yet.');
    if (order.state !== 'on-site') return refuse(sim, person, target, `${order.id} is past the lockout step.`);
    if (run.cycleEndsAt !== null) return refuse(sim, person, target, 'the station is finishing the cycle under way; lock out once it stops.');
    run.locks.push({ person: person.id, at: sim.now });
    freeze(sim, run);
    order.state = 'locked-out';
    order.stoppedAt ??= sim.now;
    order.history.push({ at: sim.now, text: 'Locked out and tagged; no energy left in the cell, checked by trying to start it.', person: person.id, stage: 'locked-out' });
    return done(sim, person, target, `locked out ${name(sim, target.station)} with their own lock and tag.`);
  },

  repair(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is nothing here for a technician to repair.');
    const mode = modeDef(sim, order.station, order.equipment, order.mode);
    if (order.assignee !== person.id) return refuse(sim, person, target, `${order.id} is not yours.`);
    if (mode.repair.lockout && !run.locks.some(lock => lock.person === person.id)) {
      return refuse(sim, person, target, 'put your own lock on first: nobody works inside a cell that can move.');
    }
    if (order.state !== 'locked-out' && order.state !== 'on-site') return refuse(sim, person, target, `${order.id} is not ready to repair.`);
    if (run.repair) return refuse(sim, person, target, `${personOf(sim, run.repair.person).name} is repairing ${name(sim, order.station)} now; start once that repair is done.`);
    const minutes = mode.repair.minutes;
    run.repair = { endsAt: sim.now + minutes * 60, person: person.id, workOrder: order.id };
    order.state = 'in-repair';
    order.history.push({ at: sim.now, text: `Repair started: ${inOneSentence(mode.repair.steps)}.`, person: person.id });
    schedule(sim, { at: run.repair.endsAt, kind: 'repair-end', station: order.station, workOrder: order.id });
    return done(sim, person, target, `started repairing ${equipmentDef(sim, order.station, order.equipment).name} (${minutes} min).`);
  },

  'clear-jam'(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind !== 'jam' || run.fault?.workOrder !== order.id) return refuse(sim, person, target, 'there is no jam here.');
    if (run.repair) return refuse(sim, person, target, 'the jam is already being cleared.');
    if (!run.guardOpen) return refuse(sim, person, target, 'open the guard first: the guard stops the robots before a hand goes in.');
    const mode = modeDef(sim, order.station, order.equipment, order.mode);
    run.repair = { endsAt: sim.now + mode.repair.minutes * 60, person: person.id, workOrder: order.id };
    order.state = 'in-repair';
    order.history.push({ at: sim.now, text: `Clearing: ${inOneSentence(mode.repair.steps)}.`, person: person.id });
    schedule(sim, { at: run.repair.endsAt, kind: 'repair-end', station: order.station, workOrder: order.id });
    return done(sim, person, target, `started clearing the jam at ${name(sim, order.station)}.`);
  },

  unlock(sim, person, run, target) {
    if (!run.locks.length) return refuse(sim, person, target, 'there is no lock on this station.');
    const own = run.locks.find(lock => lock.person === person.id);
    if (!own) {
      const owners = run.locks.map(lock => personOf(sim, lock.person).name).join(' and ');
      return refuse(sim, person, target, `only ${owners}, who put the lock on, may take it off.`);
    }
    if (run.repair?.person === person.id) return refuse(sim, person, target, 'finish the repair before taking your lock off.');
    run.locks = run.locks.filter(lock => lock !== own);
    const order = orderOf(sim, target);
    order?.history.push({ at: sim.now, text: 'Lock and tag taken off; tools out and everyone clear of the cell.', person: person.id, stage: 'lock-off' });
    return done(sim, person, target, `took their lock off ${name(sim, target.station)}.`);
  },

  verify(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair here to test.');
    if (order.state !== 'repaired') return refuse(sim, person, target, `${order.id} is not repaired yet.`);
    if (run.locks.length) return refuse(sim, person, target, 'take every lock off first: the test cycle runs under power.');
    order.state = 'verified';
    order.history.push({ at: sim.now, text: 'Test cycle run at slow speed; it works.', person: person.id, stage: 'tested' });
    return done(sim, person, target, `tested ${name(sim, target.station)} after the repair; it works.`);
  },

  'approve-restart'(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || !run.awaitingApproval) return refuse(sim, person, target, 'nothing here waits for a restart approval.');
    if (run.locks.length) return refuse(sim, person, target, `a lock is still on ${name(sim, target.station)}: nobody restarts a machine someone has locked out.`);
    if (order.state === 'repaired') return refuse(sim, person, target, 'the repair has not been tested yet.');
    if (order.state !== 'verified') return refuse(sim, person, target, `${order.id} is not finished.`);
    if (run.guardOpen) return refuse(sim, person, target, 'the guard is open.');
    const untested = untestedRepair(sim, target.station);
    if (untested) return refuse(sim, person, target, `${untested.id} is repaired here but not tested yet.`);
    const repairs = sim.workOrders.filter(candidate => candidate.station === target.station && candidate.kind !== 'jam');
    // The approval restarts the station, so it closes every tested repair there at once: one left open would keep
    // its alarms and its technician with nothing left to approve. A technician who has arrived for a planned repair
    // there still holds the station stopped.
    run.awaitingApproval = false;
    for (const approved of repairs.filter(candidate => candidate.state === 'verified')) {
      approved.state = 'closed';
      approved.closedAt = sim.now;
      approved.history.push({ at: sim.now, text: 'Restart approved.', person: person.id, stage: 'approved' });
      for (const alarm of sim.alarms.filter(candidate => candidate.workOrder === approved.id)) clearAlarm(sim, alarm);
    }
    run.planned = repairs.some(candidate => candidate.kind === 'predictive' && candidate.state === 'on-site');
    const outcome = done(sim, person, target, `approved the restart of ${name(sim, target.station)}.`);
    resume(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  'open-guard'(sim, person, run, target) {
    if (!hasGuard(sim, target.station)) return refuse(sim, person, target, `${name(sim, target.station)} has no guard door to open.`);
    if (run.guardOpen) return refuse(sim, person, target, 'the guard is already open.');
    const wasRunning = !run.fault && !run.locks.length && !run.repair && !run.awaitingApproval && !run.safetyLatched;
    run.guardOpen = true;
    run.safetyLatched = true;
    freeze(sim, run);
    openJam(sim, target.station)?.history.push({ at: sim.now, text: 'Guard opened; the cell\'s machines stopped.', person: person.id, stage: 'guard-open' });
    if (wasRunning) {
      const cell = stationDef(sim, target.station).cell!;
      raiseAlarm(sim, {
        station: target.station, priority: 'high', kind: 'safety',
        text: `Guard opened at ${name(sim, target.station)}: its machines stopped (stop category ${cell.stopCategory}).`,
        next: 'Close the guard, reset at the cell, then restart.',
      });
    }
    return done(sim, person, target, `opened the guard at ${name(sim, target.station)}; its machines stopped.`);
  },

  'close-guard'(sim, person, run, target) {
    if (!run.guardOpen) return refuse(sim, person, target, 'the guard is already closed.');
    if (run.repair && orderOf(sim, target)?.kind === 'jam') return refuse(sim, person, target, 'someone is still clearing the jam inside.');
    run.guardOpen = false;
    openJam(sim, target.station)?.history.push({ at: sim.now, text: 'Guard shut.', person: person.id, stage: 'guard-shut' });
    return done(sim, person, target, `closed the guard at ${name(sim, target.station)}.`);
  },

  reset(sim, person, run, target) {
    if (run.guardOpen) return refuse(sim, person, target, 'close the guard first: a reset with the guard open would not hold.');
    if (!run.safetyLatched) return refuse(sim, person, target, 'there is no safety stop to reset.');
    run.safetyLatched = false;
    run.needsRestart = true;
    openJam(sim, target.station)?.history.push({ at: sim.now, text: 'Safety stop reset at the cell.', person: person.id, stage: 'reset' });
    return done(sim, person, target, `reset the safety stop at ${name(sim, target.station)}; it waits for a restart and does not start by itself.`);
  },

  restart(sim, person, run, target) {
    if (run.guardOpen) return refuse(sim, person, target, 'the guard is open: close it, reset at the cell, then restart.');
    if (run.safetyLatched) return refuse(sim, person, target, 'reset the safety stop at the cell first.');
    if (run.fault) return refuse(sim, person, target, 'the fault has not been put right yet.');
    if (run.locks.length) return refuse(sim, person, target, 'a lock is still on this station.');
    if (run.awaitingApproval) return refuse(sim, person, target, 'after a repair, a team leader or supervisor approves the restart.');
    if (!run.needsRestart) return refuse(sim, person, target, 'it is not waiting for a restart.');
    run.needsRestart = false;
    const jam = sim.workOrders.find(order => order.station === target.station && order.kind === 'jam' && order.state === 'repaired');
    if (jam) {
      jam.state = 'closed';
      jam.closedAt = sim.now;
      jam.history.push({ at: sim.now, text: 'Restarted.', person: person.id, stage: 'restarted' });
    }
    for (const alarm of sim.alarms.filter(candidate => candidate.station === target.station && candidate.active && (candidate.kind === 'safety' || candidate.workOrder === jam?.id))) clearAlarm(sim, alarm);
    const outcome = done(sim, person, target, `restarted ${name(sim, target.station)}.`);
    resume(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  pause(sim, person, run, target) {
    if (run.paused) return refuse(sim, person, target, 'it is already paused.');
    run.paused = true;
    freeze(sim, run);
    return done(sim, person, target, `paused ${name(sim, target.station)}.`);
  },

  resume(sim, person, run, target) {
    if (!run.paused) return refuse(sim, person, target, 'it is not paused.');
    run.paused = false;
    const outcome = done(sim, person, target, `resumed ${name(sim, target.station)}.`);
    resume(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  'release-hold'(sim, person, run, target) {
    if (!run.held) return refuse(sim, person, target, 'nothing is held here.');
    run.held = false;
    for (const alarm of sim.alarms.filter(candidate => candidate.station === target.station && candidate.kind === 'hold' && candidate.active)) clearAlarm(sim, alarm);
    const outcome = done(sim, person, target, `tested and released the held work at ${name(sim, target.station)}.`);
    unload(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  'inject-fault'(sim, person, run, target) {
    if (!target.equipment || !target.mode) return refuse(sim, person, target, 'say which machine and which failure.');
    if (run.fault) return refuse(sim, person, target, 'this station is already stopped by a fault.');
    if (run.repair || run.locks.length || run.awaitingApproval) {
      return refuse(sim, person, target, `${name(sim, target.station)} is stopped for a repair; drill once its restart is approved.`);
    }
    const fault = fail(sim, target.station, target.equipment, target.mode, true);
    if (!fault) return refuse(sim, person, target, 'the drill could not start.');
    return done(sim, person, target, `started a drill: ${modeDef(sim, target.station, target.equipment, target.mode).name} at ${name(sim, target.station)}.`);
  },
};

export interface PendingStep {
  action: ActionId;
  target: Target;
  /** The roles that may take it, or the one person who must (a lock's owner, the technician sent). */
  roles: readonly RoleId[];
  person?: string;
  /** What it is, in a few words, for a button or a line in a list. */
  text: string;
  /** How long the simulated crew takes before it does this step. */
  after: Seconds;
}

/** One name per step for as long as it is open: what it does to which alarm, work order or station. */
export const stepKey = (step: PendingStep): string => `${step.action}:${step.target.workOrder ?? step.target.alarm ?? step.target.station}`;

/** Everything open in the plant and the step each needs next, oldest first. */
export function pendingSteps(sim: Simulation): PendingStep[] {
  const steps: PendingStep[] = [];
  const times = sim.crewTimes;
  for (const alarm of sim.alarms) {
    if (alarm.acknowledged) continue;
    steps.push({ action: 'acknowledge', target: { station: alarm.station, alarm: alarm.id }, roles: rolesFor('acknowledge'), text: `Acknowledge ${alarm.id} at ${name(sim, alarm.station)}`, after: times.acknowledge });
  }
  for (const order of sim.workOrders) {
    if (order.state === 'closed') continue;
    const run = sim.stations[order.station];
    const target = { station: order.station, workOrder: order.id };
    const station = name(sim, order.station);
    if (order.kind === 'jam') {
      if (order.state === 'requested' && !run.guardOpen) steps.push({ action: 'open-guard', target, roles: rolesFor('clear-jam'), text: `Open the guard at ${station}`, after: times.acknowledge });
      else if (order.state === 'requested') steps.push({ action: 'clear-jam', target, roles: rolesFor('clear-jam'), text: `Clear the jam at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.guardOpen) steps.push({ action: 'close-guard', target, roles: rolesFor('clear-jam'), text: `Close the guard at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.safetyLatched) steps.push({ action: 'reset', target, roles: rolesFor('clear-jam'), text: `Reset the safety stop at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.needsRestart) steps.push({ action: 'restart', target, roles: rolesFor('restart'), text: `Restart ${station}`, after: times.reset });
      continue;
    }
    const technician = order.assignee ?? undefined;
    switch (order.state) {
      case 'requested':
        steps.push({ action: 'dispatch', target, roles: rolesFor('dispatch'), text: `Send a technician to ${station} (${order.id})`, after: times.dispatch });
        break;
      case 'on-site':
        if (run.cycleEndsAt === null) steps.push({ action: 'lock', target, roles: ['maintenance'], person: technician, text: `Lock out ${station}`, after: times.lockout });
        break;
      case 'locked-out':
        if (!run.repair) steps.push({ action: 'repair', target, roles: ['maintenance'], person: technician, text: `Repair ${equipmentDef(sim, order.station, order.equipment).name}`, after: 10 });
        break;
      case 'repaired':
        if (run.locks.some(lock => lock.person === technician)) steps.push({ action: 'unlock', target, roles: ['maintenance'], person: technician, text: `Take the lock off ${station}`, after: 30 });
        else if (!run.locks.length) steps.push({ action: 'verify', target, roles: ['maintenance'], person: technician, text: `Test ${station} after the repair`, after: times.verify });
        break;
      case 'verified':
        if (!run.locks.length && !run.guardOpen && !untestedRepair(sim, order.station)) steps.push({ action: 'approve-restart', target, roles: rolesFor('approve-restart'), text: `Approve the restart of ${station}`, after: times.approve });
        break;
      default:
        break;
    }
  }
  for (const def of sim.def.stations) {
    const run = sim.stations[def.id];
    const target = { station: def.id };
    if (sim.workOrders.some(order => order.station === def.id && order.kind === 'jam' && order.state !== 'closed')) continue;
    if (run.held) steps.push({ action: 'release-hold', target, roles: rolesFor('release-hold'), text: `Test and release the held work at ${def.name}`, after: times.release });
    if (run.fault || run.locks.length || run.repair) continue;
    if (run.guardOpen) steps.push({ action: 'close-guard', target, roles: rolesFor('reset'), text: `Close the guard at ${def.name}`, after: times.reset });
    else if (run.safetyLatched) steps.push({ action: 'reset', target, roles: rolesFor('reset'), text: `Reset the safety stop at ${def.name}`, after: times.reset });
    else if (run.needsRestart && !run.awaitingApproval) steps.push({ action: 'restart', target, roles: rolesFor('restart'), text: `Restart ${def.name}`, after: times.reset });
  }
  return steps;
}

/** Whether a step waits for the person at the screen: theirs by name, or one their role may take. */
export function waitsForPerson(sim: Simulation, step: PendingStep): boolean {
  if (step.person) return !sim.simulated.has(personOf(sim, step.person).role);
  return step.roles.some(role => !sim.simulated.has(role));
}
