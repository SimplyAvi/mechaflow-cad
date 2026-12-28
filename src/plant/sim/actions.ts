/* What people do to the plant, each checked twice: is this person's role allowed to (roles.ts), and is it safe and in
 * order now. A refusal says why in words and what comes first, and is logged, because a refused restart is as much a
 * part of the record as an approved one. `pendingSteps` lists what every open situation needs next and who may do it;
 * the screen shows a person their own, and the simulated crew (crew.ts) takes the rest. */
import { clearAlarm, equipmentDef, fail, freeze, inSentence, log, modeDef, openWorkOrder, raiseAlarm, refreshAll, resume, schedule, stationDef, unload } from './engine';
import type { PersonDef, RoleId, Seconds } from './model';
import { anyOf, can, rolesFor, type ActionId } from './roles';
import type { Alarm, Simulation, StationRun, WorkOrder, WorkOrderState } from './state';
import { adjustProcess, advice, enterResults, heldBatch, rejectBatch, releaseBatch, reworkBatch, sampleBatch } from './quality';
import { bypassInterlock, cleanSpill, closePermit, emergencyStop, issuePermit, openPermit, permitDefFor, permitFor, ppeRefusal, requestPermit, resetZone, startSpill, startUpset, tripApproval, tripRefusal, wearPpe, zoneWaiting } from './safety';
import { arrivalOf, disturb, orderPartFor, partCount, partMissing, partName, spareDef, takePart, workOf } from './upkeep';
import { handOver } from './overview';

export interface Target {
  /** The station acted on; empty for the handover, which is the whole shift's. */
  station: string;
  alarm?: string;
  workOrder?: string;
  /** For dispatch: who to send. A technician who dispatches without naming one takes the job. */
  technician?: string;
  /** For a drill: what to make fail. */
  equipment?: string;
  mode?: string;
  /** For a drill of a disturbance: which one. */
  disturbance?: string;
  /** Why: for shelving an alarm, calling maintenance or holding work; the supervisor's note for a handover. */
  reason?: string;
  /** For shelving or a bypass: for how many minutes. */
  minutes?: number;
  /** For a permit: its id. */
  permit?: string;
  /** For a drill that pushes a reading up, or a spill from a tank. */
  reading?: string;
  tank?: string;
}

export type Outcome = { ok: true; text: string } | { ok: false; reason: string };

export const personOf = (sim: Simulation, id: string): PersonDef => {
  const found = sim.def.people.find(person => person.id === id);
  if (!found) throw new Error(`No person ${id}`);
  return found;
};

/** A repair done at the station but not yet tested, which holds back the approval of the station's restart. */
const untestedRepair = (sim: Simulation, station: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.station === station && order.kind !== 'jam'
    && (order.state === 'repaired' || (order.state === 'verified' && sim.def.repairChecks?.signOff === true)));

/** The state a repair must have reached before its station's restart can be approved. */
const readyState = (sim: Simulation): WorkOrderState => (sim.def.repairChecks?.signOff ? 'signed-off' : 'verified');

/** What a work order that has a technician at the station needs next before the repair is done, by the checks the
 * plant asks for: lock out, try to start it, find the cause, repair. A planned task has no cause to find. */
export function repairStage(sim: Simulation, order: WorkOrder): 'lock' | 'try-start' | 'find-cause' | 'repair' | null {
  const checks = sim.def.repairChecks ?? {};
  const finds = checks.findCause === true && order.kind !== 'planned';
  switch (order.state) {
    case 'on-site': return 'lock';
    case 'locked-out': return checks.zeroEnergy ? 'try-start' : finds ? 'find-cause' : 'repair';
    case 'zero-energy': return finds ? 'find-cause' : 'repair';
    case 'diagnosed': return 'repair';
    default: return null;
  }
}

/** The work order a person has been sent to and not yet seen closed: a technician has one job at a time. */
export const jobOf = (sim: Simulation, person: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.assignee === person && order.state !== 'closed');

const orderOf = (sim: Simulation, target: Target): WorkOrder | undefined =>
  target.workOrder ? sim.workOrders.find(order => order.id === target.workOrder)
    : sim.workOrders.find(order => order.station === target.station && order.state !== 'closed');

const repairsAt = (sim: Simulation, station: string): WorkOrder[] => sim.workOrders.filter(order => order.station === station && order.state !== 'closed');

/** The approval of a station's restart after its repairs is offered only when approve-restart would take it, so the
 * crew is never sent to be refused: every lock off, the guard shut, every repair there tested (and signed off where
 * the plant asks for it), and every work permit there closed. */
const approvable = (sim: Simulation, run: StationRun, station: string): boolean =>
  !run.locks.length && !run.guardOpen && !untestedRepair(sim, station) && !repairsAt(sim, station).some(order => openPermit(sim, order));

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

/** Why work under a permit may not go on: the permit it needs is not signed, was closed or has run out. */
function permitLapsed(sim: Simulation, order: WorkOrder): string | null {
  const def = permitDefFor(sim, order.station, order.equipment);
  if (!def || permitFor(sim, order)) return null;
  return `this is ${def.name.toLowerCase()} and its permit is no longer in force: ask for a new one and have the shift supervisor sign it before going on.`;
}

/** Does what a person asks, or says why not. Nothing changes on a refusal but the log. */
export function act(sim: Simulation, personId: string, action: ActionId, target: Target): Outcome {
  const person = personOf(sim, personId);
  if (!can(person.role, action)) {
    return refuse(sim, person, target, `${anyOf([person.role])} may not ${verbs[action]}; ask ${anyOf(rolesFor(action))}.`);
  }
  if (action === 'hand-over') return { ok: true, text: handOver(sim, person, target.reason ?? '') };
  const run = sim.stations[target.station];
  if (!run) return refuse(sim, person, target, `there is no station ${target.station}.`);
  const dress = ppeRefusal(sim, person, action, target.station);
  if (dress) return refuse(sim, person, target, dress);
  const handler = handlers[action];
  return handler(sim, person, run, target);
}

const verbs: Readonly<Record<ActionId, string>> = {
  acknowledge: 'acknowledge alarms',
  shelve: 'shelve an alarm',
  unshelve: 'take an alarm off the shelf',
  'call-maintenance': 'call maintenance to a machine',
  'hold-work': 'hold work for quality',
  'try-start': 'check a locked machine for stored energy',
  'find-cause': 'find the cause of a failure',
  'sign-off': 'sign a repaired machine off',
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
  sample: 'draw a batch sample',
  'enter-results': 'enter laboratory results',
  'rework-batch': 'send a batch for rework',
  'reject-batch': 'reject a batch',
  'adjust-process': 'adjust the process',
  'emergency-stop': 'press an emergency stop',
  'wear-ppe': 'put on protective equipment',
  'clean-spill': 'clean up a spill',
  'request-permit': 'ask for a work permit',
  'issue-permit': 'sign a work permit',
  'close-permit': 'close a work permit',
  'bypass-interlock': 'bypass an interlock',
  'hand-over': 'hand the shift over',
  'inject-fault': 'start a drill',
};

type Handler = (sim: Simulation, person: PersonDef, run: StationRun, target: Target) => Outcome;

/** Safety alarms whose condition a restart does not end: a bypass in force, a guard open under it and a spill in the
 * bund. Each clears where its condition ends: when the bypass ends, the guard closes or the spill is cleaned up. */
const STANDING_SAFETY = ['The interlocks of ', 'Guard open at ', 'Spill at '];

/** What a restart finishes at one station: the stop, the trip, a cleared jam's work order and the alarms that went with them. */
function restartStation(sim: Simulation, person: PersonDef, id: string): void {
  const run = sim.stations[id];
  run.needsRestart = false;
  run.estop = null;
  run.tripped = null;
  run.tripApproved = false;
  const jam = sim.workOrders.find(order => order.station === id && order.kind === 'jam' && order.state === 'repaired');
  if (jam) {
    jam.state = 'closed';
    jam.closedAt = sim.now;
    jam.history.push({ at: sim.now, text: 'Restarted.', person: person.id, stage: 'restarted' });
  }
  const ended = (alarm: Alarm): boolean =>
    (alarm.kind === 'safety' && !STANDING_SAFETY.some(prefix => alarm.text.startsWith(prefix))) || alarm.kind === 'trip' || (jam !== undefined && alarm.workOrder === jam.id);
  for (const alarm of sim.alarms.filter(candidate => candidate.station === id && candidate.active && ended(candidate))) clearAlarm(sim, alarm);
  resume(sim, id);
}

const handlers: Readonly<Record<Exclude<ActionId, 'hand-over'>, Handler>> = {
  acknowledge(sim, person, _run, target) {
    const alarm = sim.alarms.find(candidate => candidate.id === target.alarm);
    if (!alarm) return refuse(sim, person, target, 'that alarm is not there.');
    if (alarm.acknowledged) return refuse(sim, person, target, `${alarm.id} was already acknowledged.`);
    alarm.acknowledged = { person: person.id, at: sim.now };
    return done(sim, person, target, `acknowledged ${alarm.id}: ${alarm.text}`);
  },

  shelve(sim, person, _run, target) {
    const rules = sim.def.alarmRules;
    const alarm = sim.alarms.find(candidate => candidate.id === target.alarm);
    if (!alarm) return refuse(sim, person, target, 'that alarm is not there.');
    if (!rules) return refuse(sim, person, target, 'this plant does not shelve alarms.');
    if (alarm.shelved) return refuse(sim, person, target, `${alarm.id} is already shelved.`);
    if (!alarm.active) return refuse(sim, person, target, `${alarm.id} has returned to normal; acknowledge it instead.`);
    if (rules.neverShelve.includes(alarm.priority)) return refuse(sim, person, target, `a ${alarm.priority} alarm is never shelved: answer it.`);
    const reason = target.reason?.trim();
    if (!reason) return refuse(sim, person, target, 'say why: a shelved alarm carries its reason.');
    const minutes = target.minutes ?? 0;
    if (!(minutes > 0)) return refuse(sim, person, target, 'say for how long: a shelved alarm comes back by itself.');
    if (minutes > rules.shelveMaxMinutes) return refuse(sim, person, target, `an alarm is shelved for ${rules.shelveMaxMinutes} minutes at most.`);
    alarm.shelved = { person: person.id, at: sim.now, until: sim.now + minutes * 60, reason };
    schedule(sim, { at: alarm.shelved.until, kind: 'unshelve', alarm: alarm.id, station: alarm.station });
    return done(sim, person, target, `shelved ${alarm.id} for ${minutes} min: ${reason}`);
  },

  unshelve(sim, person, _run, target) {
    const alarm = sim.alarms.find(candidate => candidate.id === target.alarm);
    if (!alarm?.shelved) return refuse(sim, person, target, 'that alarm is not shelved.');
    alarm.shelved = null;
    return done(sim, person, target, `took ${alarm.id} off the shelf.`);
  },

  'call-maintenance'(sim, person, _run, target) {
    if (!target.equipment || !target.mode) return refuse(sim, person, target, 'say which machine and what you see.');
    const equipment = stationDef(sim, target.station).equipment.find(candidate => candidate.id === target.equipment);
    const mode = equipment?.failureModes.find(candidate => candidate.id === target.mode);
    if (!equipment || !mode) return refuse(sim, person, target, 'that machine has no such failure.');
    if (mode.cause === 'jam') return refuse(sim, person, target, 'a jam is cleared at the cell, not by maintenance.');
    const reason = target.reason?.trim();
    if (!reason) return refuse(sim, person, target, 'say what you saw, so the technician knows what to look for.');
    const open = sim.workOrders.find(order => order.station === target.station && order.equipment === equipment.id && order.mode === mode.id && order.state !== 'closed');
    if (open) return refuse(sim, person, target, `${open.id} is already open for that.`);
    const order = openWorkOrder(sim, { kind: 'predictive', station: target.station, equipment: equipment.id, mode: mode.id, text: `Called by ${person.name}: ${reason}` });
    order.history[0].person = person.id;
    return done(sim, person, target, `called maintenance to ${inSentence(equipment.name)} at ${name(sim, target.station)} (${order.id}): ${reason}`);
  },

  'hold-work'(sim, person, run, target) {
    if (run.held) return refuse(sim, person, target, 'its work is already held.');
    if (!run.current && !run.out.length) return refuse(sim, person, target, 'there is nothing in the station to hold.');
    const reason = target.reason?.trim();
    if (!reason) return refuse(sim, person, target, 'say why it is held.');
    run.held = true;
    raiseAlarm(sim, {
      station: target.station, priority: 'medium', kind: 'hold',
      text: `${name(sim, target.station)}: work held by ${person.name}: ${reason}`, next: 'A quality inspector tests it and releases it.',
    });
    return done(sim, person, target, `held the work at ${name(sim, target.station)}: ${reason}`);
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
    const permit = permitDefFor(sim, order.station, order.equipment);
    if (permit && !permitFor(sim, order)) {
      return refuse(sim, person, target, `this is ${permit.name.toLowerCase()}: ask for a permit and have the shift supervisor sign it before the lockout.`);
    }
    run.locks.push({ person: person.id, at: sim.now });
    freeze(sim, run);
    order.state = 'locked-out';
    order.stoppedAt ??= sim.now;
    order.history.push({
      at: sim.now, person: person.id, stage: 'locked-out',
      text: sim.def.repairChecks?.zeroEnergy ? 'Locked out and tagged with their own lock.' : 'Locked out and tagged; no energy left in the cell, checked by trying to start it.',
    });
    orderPartFor(sim, order);
    return done(sim, person, target, `locked out ${name(sim, target.station)} with their own lock and tag.`);
  },

  'try-start'(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair here.');
    if (order.assignee !== person.id) return refuse(sim, person, target, `${order.id} is not yours.`);
    if (!run.locks.some(lock => lock.person === person.id)) return refuse(sim, person, target, 'put your own lock on first, then try to start it.');
    if (repairStage(sim, order) !== 'try-start') return refuse(sim, person, target, `${order.id} does not wait for that check.`);
    const lapsedTry = permitLapsed(sim, order);
    if (lapsedTry) return refuse(sim, person, target, lapsedTry);
    order.state = 'zero-energy';
    order.history.push({ at: sim.now, text: 'Zero energy verified: tried to start it and nothing moved; pressure, heat and stored motion released.', person: person.id, stage: 'zero-energy' });
    return done(sim, person, target, `verified zero energy at ${name(sim, target.station)}: it does not start, and nothing stored is left.`);
  },

  'find-cause'(sim, person, _run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair here.');
    if (order.assignee !== person.id) return refuse(sim, person, target, `${order.id} is not yours.`);
    if (order.state === 'locked-out' && sim.def.repairChecks?.zeroEnergy) return refuse(sim, person, target, 'verify zero energy first: nobody reaches into a machine that was only locked.');
    if (repairStage(sim, order) !== 'find-cause') return refuse(sim, person, target, `${order.id} does not wait for its cause.`);
    const lapsedFind = permitLapsed(sim, order);
    if (lapsedFind) return refuse(sim, person, target, lapsedFind);
    const work = workOf(sim, order);
    order.state = 'diagnosed';
    const part = work.part ? spareDef(sim, work.part) : undefined;
    order.history.push({
      at: sim.now, person: person.id, stage: 'diagnosed',
      text: `Cause found: ${work.finding ?? inSentence(work.name)}${part ? ` It needs ${partCount(1, part)}; ${sim.stock[part.id] ?? 0} in the store.` : ''}`,
    });
    return done(sim, person, target, `found the cause at ${name(sim, target.station)}: ${work.finding ?? inSentence(work.name)}`);
  },

  repair(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is nothing here for a technician to repair.');
    const mode = modeDef(sim, order.station, order.equipment, order.mode);
    if (order.assignee !== person.id) return refuse(sim, person, target, `${order.id} is not yours.`);
    if (mode.repair.lockout && !run.locks.some(lock => lock.person === person.id)) {
      return refuse(sim, person, target, 'put your own lock on first: nobody works inside a cell that can move.');
    }
    const stage = repairStage(sim, order);
    if (stage === 'try-start') return refuse(sim, person, target, 'verify zero energy first: try to start it with your lock on.');
    if (stage === 'find-cause') return refuse(sim, person, target, 'find the cause first, so the repair puts the right thing right.');
    if (stage !== 'repair' && order.state !== 'on-site') return refuse(sim, person, target, `${order.id} is not ready to repair.`);
    if (run.repair) return refuse(sim, person, target, `${personOf(sim, run.repair.person).name} is repairing ${name(sim, order.station)} now; start once that repair is done.`);
    const lapsedRepair = permitLapsed(sim, order);
    if (lapsedRepair) return refuse(sim, person, target, lapsedRepair);
    if (!takePart(sim, order, person.id)) {
      const part = spareDef(sim, mode.repair.part!);
      const arrives = arrivalOf(sim, part.id);
      return refuse(sim, person, target, `there is no ${partName(part)} in the store; ${arrives === null ? 'none is on order' : `more arrive in ${Math.ceil((arrives - sim.now) / 60)} min`}.`);
    }
    const minutes = mode.repair.minutes;
    run.repair = { endsAt: sim.now + minutes * 60, person: person.id, workOrder: order.id };
    order.state = 'in-repair';
    order.history.push({ at: sim.now, text: `Repair started: ${inOneSentence(mode.repair.steps)}.`, person: person.id });
    schedule(sim, { at: run.repair.endsAt, kind: 'repair-end', station: order.station, workOrder: order.id });
    return done(sim, person, target, `started repairing ${inSentence(equipmentDef(sim, order.station, order.equipment).name)} (${minutes} min).`);
  },

  'clear-jam'(sim, person, run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind !== 'jam' || run.fault?.workOrder !== order.id) return refuse(sim, person, target, 'there is no jam here.');
    if (run.repair) return refuse(sim, person, target, 'the jam is already being cleared.');
    if (hasGuard(sim, target.station) && !run.guardOpen) return refuse(sim, person, target, 'open the guard first: the guard stops the robots before a hand goes in.');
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
    const checked = sim.def.repairChecks !== undefined;
    if (checked && run.guardOpen) return refuse(sim, person, target, 'close the guard first: every guard is back on before the test run.');
    order.state = 'verified';
    order.history.push({ at: sim.now, text: checked ? 'Return to service: locks off, guards on, test run at slow speed passed.' : 'Test cycle run at slow speed; it works.', person: person.id, stage: 'tested' });
    return done(sim, person, target, `tested ${name(sim, target.station)} after the repair; it works.`);
  },

  'sign-off'(sim, person, _run, target) {
    const order = orderOf(sim, target);
    if (!order || order.kind === 'jam') return refuse(sim, person, target, 'there is no repair here to sign off.');
    if (!sim.def.repairChecks?.signOff) return refuse(sim, person, target, 'this plant asks for no sign-off.');
    if (order.state === 'signed-off') return refuse(sim, person, target, `${order.id} is already signed off.`);
    if (order.state !== 'verified') return refuse(sim, person, target, `${order.id} has not passed its test run yet.`);
    order.state = 'signed-off';
    order.history.push({ at: sim.now, text: 'Signed off by the operator: the machine is clean, clear and ready to run.', person: person.id, stage: 'signed-off' });
    return done(sim, person, target, `signed off ${name(sim, target.station)} after ${order.id}.`);
  },

  'approve-restart'(sim, person, run, target) {
    const approver = tripApproval(sim, target.station);
    if (approver) {
      if (person.role !== approver) return refuse(sim, person, target, `${name(sim, target.station)} tripped: ${anyOf([approver])} approves its restart.`);
      const hot = tripRefusal(sim, target.station);
      if (hot) return refuse(sim, person, target, hot);
      run.tripApproved = true;
      return done(sim, person, target, `approved the restart of ${name(sim, target.station)} after its trip; an operator restarts it.`);
    }
    const order = orderOf(sim, target);
    if (!order || !run.awaitingApproval) return refuse(sim, person, target, 'nothing here waits for a restart approval.');
    if (run.locks.length) return refuse(sim, person, target, `a lock is still on ${name(sim, target.station)}: nobody restarts a machine someone has locked out.`);
    const ready = readyState(sim);
    if (order.state === 'repaired') return refuse(sim, person, target, 'the repair has not been tested yet.');
    if (order.state === 'verified' && ready === 'signed-off') return refuse(sim, person, target, 'an operator has not signed the machine off yet.');
    if (order.state !== ready) return refuse(sim, person, target, `${order.id} is not finished.`);
    if (run.guardOpen) return refuse(sim, person, target, 'the guard is open.');
    const openOne = repairsAt(sim, target.station).map(item => openPermit(sim, item)).find(Boolean);
    if (openOne) return refuse(sim, person, target, `permit ${openOne.id} is still open: close it once the work is done and everyone is out.`);
    const untested = untestedRepair(sim, target.station);
    if (untested) return refuse(sim, person, target, `${untested.id} is repaired here but not ${untested.state === 'verified' ? 'signed off' : 'tested'} yet.`);
    const repairs = sim.workOrders.filter(candidate => candidate.station === target.station && candidate.kind !== 'jam');
    // The approval restarts the station, so it closes every tested repair there at once: one left open would keep
    // its alarms and its technician with nothing left to approve. A technician who has arrived for a planned repair
    // there still holds the station stopped.
    run.awaitingApproval = false;
    for (const approved of repairs.filter(candidate => candidate.state === ready)) {
      approved.state = 'closed';
      approved.closedAt = sim.now;
      approved.history.push({ at: sim.now, text: 'Restart approved.', person: person.id, stage: 'approved' });
      for (const alarm of sim.alarms.filter(candidate => candidate.workOrder === approved.id)) clearAlarm(sim, alarm);
    }
    run.planned = repairs.some(candidate => (candidate.kind === 'predictive' || candidate.kind === 'planned') && candidate.state === 'on-site');
    const outcome = done(sim, person, target, `approved the restart of ${name(sim, target.station)}.`);
    resume(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  'open-guard'(sim, person, run, target) {
    if (!hasGuard(sim, target.station)) return refuse(sim, person, target, `${name(sim, target.station)} has no guard door to open.`);
    if (run.guardOpen) return refuse(sim, person, target, 'the guard is already open.');
    const wasRunning = !run.fault && !run.locks.length && !run.repair && !run.awaitingApproval && !run.safetyLatched;
    if (run.bypass) {
      run.guardOpen = true;
      raiseAlarm(sim, {
        station: target.station, priority: 'medium', kind: 'safety', text: `Guard open at ${name(sim, target.station)} under bypass ${run.bypass.permit}: its interlock does not stop the machines.`,
        next: 'Close the guard as soon as the work is done; the bypass ends by itself.',
      });
      return done(sim, person, target, `opened the guard at ${name(sim, target.station)} under bypass ${run.bypass.permit}; the machines keep running.`);
    }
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
    for (const alarm of sim.alarms.filter(candidate => candidate.station === target.station && candidate.active && candidate.text.startsWith('Guard open at'))) clearAlarm(sim, alarm);
    openJam(sim, target.station)?.history.push({ at: sim.now, text: 'Guard shut.', person: person.id, stage: 'guard-shut' });
    return done(sim, person, target, `closed the guard at ${name(sim, target.station)}.`);
  },

  reset(sim, person, run, target) {
    if (run.guardOpen) return refuse(sim, person, target, 'close the guard first: a reset with the guard open would not hold.');
    if (!run.safetyLatched) return refuse(sim, person, target, 'there is no safety stop to reset.');
    if (run.estop) {
      const count = resetZone(sim, run);
      return done(sim, person, target, `reset the emergency stop at ${name(sim, target.station)}; ${count} ${count === 1 ? 'station waits' : 'stations wait'} for a restart and none starts by itself.`);
    }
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
    const hot = tripRefusal(sim, target.station);
    if (hot) return refuse(sim, person, target, hot);
    const approver = tripApproval(sim, target.station);
    if (approver) return refuse(sim, person, target, `${name(sim, target.station)} tripped: ${anyOf([approver])} approves the restart first.`);
    // A station that tripped keeps its own trip: the restart of a stopped zone brings back only the stations that wait for nothing else.
    const others = zoneWaiting(sim, run).filter(other => !other.fault && !other.locks.length && !other.awaitingApproval && !other.guardOpen && !other.tripped);
    for (const id of [target.station, ...others.map(other => other.id)]) restartStation(sim, person, id);
    const outcome = done(sim, person, target, `restarted ${name(sim, target.station)}.`);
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
    if (heldBatch(sim, target.station)) {
      const released = releaseBatch(sim, person, target.station, target.reason?.trim() || 'every test is inside its limits.');
      return released.ok ? done(sim, person, target, released.text) : refuse(sim, person, target, released.reason);
    }
    run.held = false;
    for (const alarm of sim.alarms.filter(candidate => candidate.station === target.station && candidate.kind === 'hold' && candidate.active)) clearAlarm(sim, alarm);
    const outcome = done(sim, person, target, `tested and released the held work at ${name(sim, target.station)}.`);
    unload(sim, target.station);
    refreshAll(sim);
    return outcome;
  },

  sample(sim, person, _run, target) {
    const outcome = sampleBatch(sim, person, target.station);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'enter-results'(sim, person, _run, target) {
    const outcome = enterResults(sim, person, target.station);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'rework-batch'(sim, person, _run, target) {
    const outcome = reworkBatch(sim, person, target.station, target.reason?.trim() ?? '');
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'reject-batch'(sim, person, _run, target) {
    const outcome = rejectBatch(sim, person, target.station, target.reason?.trim() ?? '');
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'adjust-process'(sim, person, _run, target) {
    const outcome = adjustProcess(sim);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'emergency-stop'(sim, person, _run, target) {
    const outcome = emergencyStop(sim, person, target.station);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'wear-ppe'(sim, person, _run, target) {
    const outcome = wearPpe(sim, person, target.station);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'clean-spill'(sim, person, _run, target) {
    const outcome = cleanSpill(sim, person, target.station);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'request-permit'(sim, person, _run, target) {
    const outcome = requestPermit(sim, person, orderOf(sim, target));
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'issue-permit'(sim, person, _run, target) {
    const permit = target.permit ?? sim.safety.permits.find(candidate => candidate.station === target.station && candidate.issuedBy === null && candidate.closedAt === null)?.id;
    const outcome = issuePermit(sim, person, permit);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'close-permit'(sim, person, _run, target) {
    const permit = target.permit ?? sim.safety.permits.find(candidate => candidate.station === target.station && candidate.issuedBy !== null && candidate.closedAt === null)?.id;
    const outcome = closePermit(sim, person, permit);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'bypass-interlock'(sim, person, _run, target) {
    if (!hasGuard(sim, target.station)) return refuse(sim, person, target, `${name(sim, target.station)} has no interlock to bypass.`);
    const outcome = bypassInterlock(sim, person, target.station, target.reason, target.minutes);
    return outcome.ok ? done(sim, person, target, outcome.text) : refuse(sim, person, target, outcome.reason);
  },

  'inject-fault'(sim, person, run, target) {
    if (target.tank) {
      const spilled = startSpill(sim, person, target.tank);
      return spilled.ok ? done(sim, person, target, spilled.text) : refuse(sim, person, target, spilled.reason);
    }
    if (target.reading) {
      const upset = startUpset(sim, person, target.station, target.reading);
      return upset.ok ? done(sim, person, target, upset.text) : refuse(sim, person, target, upset.reason);
    }
    if (target.disturbance) {
      const found = sim.def.disturbances?.find(candidate => candidate.id === target.disturbance);
      if (!found) return refuse(sim, person, target, 'the plant has no such disturbance.');
      const stopped = disturb(sim, found.id, true);
      return done(sim, person, target, `started a drill: ${inSentence(found.name)}, which stopped ${stopped} ${stopped === 1 ? 'station' : 'stations'}.`);
    }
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
    if (alarm.acknowledged || alarm.shelved || alarm.heldBack) continue;
    steps.push({ action: 'acknowledge', target: { station: alarm.station, alarm: alarm.id }, roles: rolesFor('acknowledge'), text: `Acknowledge ${alarm.id} at ${name(sim, alarm.station)}`, after: times.acknowledge });
  }
  for (const order of sim.workOrders) {
    if (order.state === 'closed') continue;
    const run = sim.stations[order.station];
    const target = { station: order.station, workOrder: order.id };
    const station = name(sim, order.station);
    if (order.kind === 'jam') {
      if (order.state === 'requested' && !run.guardOpen && hasGuard(sim, order.station)) steps.push({ action: 'open-guard', target, roles: rolesFor('clear-jam'), text: `Open the guard at ${station}`, after: times.acknowledge });
      else if (order.state === 'requested') steps.push({ action: 'clear-jam', target, roles: rolesFor('clear-jam'), text: `Clear the jam at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.guardOpen) steps.push({ action: 'close-guard', target, roles: rolesFor('clear-jam'), text: `Close the guard at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.safetyLatched) steps.push({ action: 'reset', target, roles: rolesFor('clear-jam'), text: `Reset the safety stop at ${station}`, after: times.reset });
      else if (order.state === 'repaired' && run.needsRestart) steps.push({ action: 'restart', target, roles: rolesFor('restart'), text: `Restart ${station}`, after: times.reset });
      continue;
    }
    const technician = order.assignee ?? undefined;
    /** A permit the work needs and has not in force, run out included: asking for it and signing it come first. */
    const permitWaits = (): boolean => {
      const permitDef = permitDefFor(sim, order.station, order.equipment);
      if (!permitDef || permitFor(sim, order)) return false;
      const asked = openPermit(sim, order);
      if (!asked) steps.push({ action: 'request-permit', target, roles: ['maintenance'], person: technician, text: `Ask for a ${permitDef.name.toLowerCase()} permit for ${station}`, after: 60 });
      else if (!asked.issuedBy) steps.push({ action: 'issue-permit', target: { ...target, permit: asked.id }, roles: rolesFor('issue-permit'), text: `Sign permit ${asked.id} for ${station}`, after: times.approve });
      return true;
    };
    switch (order.state) {
      case 'requested':
        steps.push({
          action: 'dispatch', target, roles: rolesFor('dispatch'), text: `Send a technician to ${station} (${order.id})`,
          // Work that can wait is left for its planned time, counted from when it was asked for.
          after: order.kind !== 'corrective' && !order.urgent ? Math.max(times.dispatch, order.createdAt + (times.planned ?? 0) - sim.now) : times.dispatch,
        });
        break;
      case 'on-site':
        if (permitWaits()) break;
        if (run.cycleEndsAt === null) steps.push({ action: 'lock', target, roles: ['maintenance'], person: technician, text: `Lock out ${station}`, after: times.lockout });
        break;
      case 'locked-out':
      case 'zero-energy':
      case 'diagnosed': {
        if (permitWaits()) break;
        const stage = repairStage(sim, order);
        if (stage === 'try-start') steps.push({ action: 'try-start', target, roles: ['maintenance'], person: technician, text: `Verify zero energy at ${station}`, after: 60 });
        else if (stage === 'find-cause') steps.push({ action: 'find-cause', target, roles: ['maintenance'], person: technician, text: `Find the cause at ${station}`, after: 300 });
        // A repair that waits for a spare part has no step until the part is on the shelf.
        else if (!run.repair && !partMissing(sim, order)) steps.push({ action: 'repair', target, roles: ['maintenance'], person: technician, text: `${order.kind === 'planned' ? 'Do the planned work on' : 'Repair'} ${inSentence(equipmentDef(sim, order.station, order.equipment).name)}`, after: 10 });
        break;
      }
      case 'repaired':
        if (openPermit(sim, order)) steps.push({ action: 'close-permit', target: { ...target, permit: openPermit(sim, order)!.id }, roles: ['maintenance'], person: technician, text: `Close the permit for ${station}`, after: 30 });
        else if (run.locks.some(lock => lock.person === technician)) steps.push({ action: 'unlock', target, roles: ['maintenance'], person: technician, text: `Take the lock off ${station}`, after: 30 });
        else if (!run.locks.length) steps.push({ action: 'verify', target, roles: ['maintenance'], person: technician, text: `Test ${station} after the repair`, after: times.verify });
        break;
      case 'verified':
        if (sim.def.repairChecks?.signOff) {
          steps.push({ action: 'sign-off', target, roles: rolesFor('sign-off'), text: `Sign off ${station} after ${order.id}`, after: times.approve });
          break;
        }
        if (approvable(sim, run, order.station)) steps.push({ action: 'approve-restart', target, roles: rolesFor('approve-restart'), text: `Approve the restart of ${station}`, after: times.approve });
        break;
      case 'signed-off':
        if (approvable(sim, run, order.station)) steps.push({ action: 'approve-restart', target, roles: rolesFor('approve-restart'), text: `Approve the restart of ${station}`, after: times.approve });
        break;
      default:
        break;
    }
  }
  for (const def of sim.def.stations) {
    const run = sim.stations[def.id];
    const target = { station: def.id };
    if (sim.workOrders.some(order => order.station === def.id && order.kind === 'jam' && order.state !== 'closed')) continue;
    const qc = heldBatch(sim, def.id);
    if (qc) {
      const now = advice(sim, qc);
      if (qc.status === 'quarantined') steps.push({ action: 'sample', target, roles: rolesFor('sample'), text: `Draw a sample of ${qc.batch} at ${def.name}`, after: 120 });
      else if (qc.status === 'in-lab') {
        // Offered once the laboratory has finished, so a run that waits for a person stops when the results are in.
        if (qc.sample!.readyAt <= sim.now) steps.push({ action: 'enter-results', target, roles: rolesFor('enter-results'), text: `Enter the laboratory's results for ${qc.batch}`, after: 60 });
      }
      else if (now === 'release') steps.push({ action: 'release-hold', target, roles: rolesFor('release-hold'), text: `Release ${qc.batch} to ${sim.def.assurance!.words.released}`, after: times.approve });
      else if (now === 'rework') steps.push({ action: 'rework-batch', target, roles: rolesFor('rework-batch'), text: `Send ${qc.batch} for rework`, after: times.approve });
      else if (now === 'reject') steps.push({ action: 'reject-batch', target, roles: rolesFor('reject-batch'), text: `Reject ${qc.batch}`, after: times.approve });
    } else if (run.held) steps.push({ action: 'release-hold', target, roles: rolesFor('release-hold'), text: `Test and release the held work at ${def.name}`, after: times.release });
    if (run.fault || run.locks.length || run.repair) continue;
    if (run.estop) {
      const leader = sim.def.stations.find(item => {
        const other = sim.stations[item.id];
        return other.estop === run.estop && other.safetyLatched === run.safetyLatched && other.needsRestart === run.needsRestart && !other.fault && !other.locks.length;
      });
      if (leader?.id !== def.id) continue;
    }
    if (run.guardOpen) steps.push({ action: 'close-guard', target, roles: rolesFor('reset'), text: `Close the guard at ${def.name}`, after: times.reset });
    else if (run.safetyLatched) steps.push({ action: 'reset', target, roles: rolesFor('reset'), text: `Reset the safety stop at ${def.name}`, after: times.reset });
    else if (run.needsRestart && !run.awaitingApproval && !tripRefusal(sim, def.id)) {
      const approver = tripApproval(sim, def.id);
      if (approver) steps.push({ action: 'approve-restart', target, roles: [approver], text: `Approve the restart of ${def.name} after its trip`, after: times.approve });
      else steps.push({ action: 'restart', target, roles: rolesFor('restart'), text: `Restart ${def.name}`, after: times.reset });
    }
  }
  for (const permit of sim.safety.permits.filter(item => item.def === 'interlock-bypass' && item.issuedBy === null && item.closedAt === null)) {
    steps.push({ action: 'issue-permit', target: { station: permit.station, permit: permit.id }, roles: rolesFor('issue-permit'), text: `Sign bypass ${permit.id} at ${name(sim, permit.station)}`, after: times.approve });
  }
  for (const spill of sim.safety.spills.filter(item => item.cleanedAt === null)) {
    steps.push({ action: 'clean-spill', target: { station: spill.station }, roles: rolesFor('clean-spill'), text: `Clean up spill ${spill.id} at ${name(sim, spill.station)}`, after: 300 });
  }
  const chart = sim.def.assurance?.chart;
  if (chart && sim.alarms.some(alarm => alarm.station === chart.station && alarm.kind === 'warning' && alarm.active && alarm.text.startsWith(chart.name))) {
    steps.push({ action: 'adjust-process', target: { station: chart.station }, roles: rolesFor('adjust-process'), text: `Adjust ${sim.def.assurance!.words.adjusted} at ${name(sim, chart.station)}`, after: 300 });
  }
  return steps;
}

/** Whether a step waits for the person at the screen: theirs by name, or one their role may take. */
export function waitsForPerson(sim: Simulation, step: PendingStep): boolean {
  if (step.person) return !sim.simulated.has(personOf(sim, step.person).role);
  return step.roles.some(role => !sim.simulated.has(role));
}
