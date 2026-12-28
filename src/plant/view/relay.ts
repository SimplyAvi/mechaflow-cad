/* A work order as a relay between roles, for the repair level: each step from report to restart in the lane of the role
 * that takes it, who took it and when, what must be true before the restart, and what the stop has cost. A step done
 * sits in the lane of the person who took it; a step to come sits in the lane of the role that usually takes it. */
import {
  anyOf, inOneSentence, modeDef, openPermit, pendingSteps, personOf, ROLES, rolesFor, type JamStage, type PendingStep, type PersonDef, type RepairStage,
  type RoleId, type Simulation, type WorkOrder, type WorkOrderState, type ActionId,
} from '../sim';
import { openOrderAt, orderProgress, stagesOf, type Stage } from './words';

/** The plant itself is the first lane: its station reports a stop before any person acts. */
export type Lane = 'plant' | RoleId;
type StepId = RepairStage | JamStage;

/** The role that usually takes each step: a team leader sends a technician and approves the restart; the operator
 * signs the repair off where the plant asks for it; the technician does the rest; an operator clears a jam start to
 * finish. */
const OWNER: Readonly<Record<StepId, Lane>> = {
  reported: 'plant', sent: 'team-leader', 'on-site': 'maintenance', 'locked-out': 'maintenance', 'zero-energy': 'maintenance',
  diagnosed: 'maintenance', repaired: 'maintenance', 'lock-off': 'maintenance', tested: 'maintenance', 'signed-off': 'operator', approved: 'team-leader',
  stopped: 'plant', 'guard-open': 'operator', cleared: 'operator', 'guard-shut': 'operator', reset: 'operator', restarted: 'operator',
};

export interface RelayStep {
  id: StepId;
  label: string;
  state: Stage['state'];
  lane: Lane;
  /** Who took a step done, and when; a step this repair did not need is done with nobody. */
  by?: PersonDef;
  at?: number;
  /** Who takes a step not yet done: the one person it waits for, or the roles that may take it. */
  owner: string;
  /** The open step that waits for a person, for the step under way. */
  pending?: PendingStep;
  /** The step under way waits on something besides its owner: nobody is offered it and nobody is at work on it, as
   * when another technician's lock is still on the cell. */
  held: boolean;
  what: string;
}

export interface Relay {
  order: WorkOrder;
  steps: RelayStep[];
  /** The plant, then each role a step sits with, in the plant's order of roles. */
  lanes: Lane[];
  /** Where the work order has got to, in one sentence. */
  progress: string;
}

/** The work order a station's repair level shows: the open one its stop is about, as the overview's sentence is, else
 * its latest. */
export function repairOrderAt(sim: Simulation, station: string): WorkOrder | undefined {
  const here = sim.workOrders.filter(order => order.station === station);
  return openOrderAt(sim, station) ?? here[here.length - 1];
}

/** The states in which someone is at work on the step under way with no button to press: walking to the station,
 * repairing, clearing a jam. */
const AT_WORK: ReadonlySet<WorkOrderState> = new Set(['assigned', 'in-repair']);

export function relayOf(sim: Simulation, order: WorkOrder): Relay {
  const pending = pendingSteps(sim).find(step => step.target.workOrder === order.id && step.action !== 'acknowledge');
  const technician = order.assignee ? personOf(sim, order.assignee) : undefined;
  const steps = stagesOf(sim, order).map((stage): RelayStep => {
    const { id } = stage;
    const what = whatOf(sim, order, id);
    if (stage.state === 'done') {
      const entry = [...order.history].reverse().find(candidate => candidate.stage === id);
      const by = entry?.person ? personOf(sim, entry.person) : undefined;
      const lane = by?.role ?? OWNER[id];
      return { id, label: stage.label, state: 'done', lane, by, at: entry?.at, owner: by?.name ?? (lane === 'plant' ? 'The station' : 'Not needed'), held: false, what };
    }
    const usual = OWNER[id];
    if (stage.state === 'current' && pending) {
      const person = pending.person ? personOf(sim, pending.person) : undefined;
      const lane = person?.role ?? (usual !== 'plant' && pending.roles.includes(usual) ? usual : pending.roles[0]);
      return { id, label: stage.label, state: 'current', lane, owner: person?.name ?? anyOf(pending.roles), pending, held: false, what };
    }
    const named = usual === 'maintenance' && technician;
    const held = stage.state === 'current' && !AT_WORK.has(order.state);
    return { id, label: stage.label, state: stage.state, lane: usual, owner: named ? technician.name : ownerWords(id, usual), held, what };
  });
  const used = new Set(steps.map(step => step.lane));
  return { order, steps, lanes: (['plant', ...ROLES] as const).filter(lane => used.has(lane)), progress: orderProgress(sim, order) };
}

/** The action whose roles take a step, as pendingSteps offers it: a jam's guard and reset steps go to the roles that
 * clear jams. */
const STEP_ACTION: Partial<Record<StepId, ActionId>> = {
  sent: 'dispatch', 'signed-off': 'sign-off', approved: 'approve-restart', restarted: 'restart',
  'guard-open': 'clear-jam', cleared: 'clear-jam', 'guard-shut': 'clear-jam', reset: 'clear-jam',
};

const ownerWords = (id: StepId, lane: Lane): string => {
  if (lane === 'plant') return 'The station';
  const action = STEP_ACTION[id];
  return anyOf(action ? rolesFor(action) : [lane]);
};

function whatOf(sim: Simulation, order: WorkOrder, id: StepId): string {
  const mode = modeDef(sim, order.station, order.equipment, order.mode);
  switch (id) {
    case 'reported': return order.kind === 'planned' ? 'A planned task came due by its counter and asked for this work.'
      : order.kind === 'predictive' ? 'A wear reading or a person at the station asked for this repair while the station still runs.'
        : 'The station stopped and raised its alarm, and the work order went out.';
    case 'sent': return 'A team leader or supervisor sends a free technician, or a technician takes the job.';
    case 'on-site': return 'The technician walks to the station.';
    case 'locked-out': return mode.repair.lockout === false
      ? 'This repair needs no lockout; the technician may lock out anyway.'
      : sim.def.repairChecks?.zeroEnergy ? 'The technician puts their own lock and tag on the cell\'s energy.'
        : 'The technician puts their own lock and tag on the cell\'s energy and tries to start it, to prove nothing can move.';
    case 'zero-energy': return 'The technician tries to start it and lets out stored pressure, heat and motion, to prove nothing can move.';
    case 'diagnosed': return 'The technician finds the cause, and the spare part it needs, before the repair.';
    case 'repaired': return `${inOneSentence(mode.repair.steps)} (${mode.repair.minutes} min).`;
    case 'lock-off': return 'Each person takes their own lock off, once tools are out and everyone is clear.';
    case 'tested': return 'A test cycle at slow speed, under power, shows it works.';
    case 'signed-off': return 'An operator checks the machine is clean, clear and ready to run, and signs it off.';
    case 'approved': return 'A team leader or supervisor checks every sign-off and approves the restart.';
    case 'stopped': return 'The cell stopped on the jam and raised its alarm.';
    case 'guard-open': return 'An operator opens the guard, which stops the cell\'s machines before a hand goes in.';
    case 'cleared': return `The jam is cleared with the machines stopped (${mode.repair.minutes} min).`;
    case 'guard-shut': return 'The guard is shut once hands and tools are out.';
    case 'reset': return 'The safety stop is reset at the cell; the cell does not start by itself.';
    case 'restarted': return 'The cell is restarted from its panel.';
  }
}

export interface SignOff { label: string; met: boolean }

/** What must be true before the station runs again, as the restart checks it (actions.ts). A closed work order met
 * them all when it closed. */
export function signOffsOf(sim: Simulation, order: WorkOrder): SignOff[] {
  const run = sim.stations[order.station];
  const closed = order.state === 'closed';
  const met = (value: boolean): boolean => closed || value;
  if (order.kind === 'jam') {
    return [
      { label: 'Jam cleared', met: met(order.state === 'repaired') },
      { label: 'Guard shut', met: met(!run.guardOpen) },
      { label: 'Safety stop reset', met: met(!run.safetyLatched) },
    ];
  }
  // A plant that asks for the operator's sign-off approves the restart only once each repair here is signed off too.
  const signs = sim.def.repairChecks?.signOff === true;
  const tested = order.state === 'verified' || order.state === 'signed-off';
  const untested = sim.workOrders.some(other => other !== order && other.station === order.station && other.kind !== 'jam'
    && (other.state === 'repaired' || (signs && other.state === 'verified')));
  const permits = sim.workOrders.some(other => other.station === order.station && other.state !== 'closed' && openPermit(sim, other));
  return [
    { label: 'Repair done', met: met(order.state === 'repaired' || tested) },
    { label: 'Every lock off the cell', met: met(!run.locks.length) },
    { label: 'Test cycle run at slow speed', met: met(tested) },
    ...(signs ? [{ label: 'Operator signed off', met: met(order.state === 'signed-off') }] : []),
    { label: 'Guard closed', met: met(!run.guardOpen) },
    ...(sim.def.assurance?.permits?.length ? [{ label: 'Every work permit here closed', met: met(!permits) }] : []),
    { label: signs ? 'No other repair here waiting for its test or sign-off' : 'No other repair here waiting for its test', met: met(!untested) },
  ];
}

/** How long the station has been stopped for this work, and how many of its cycles that time would have run; none
 * while it still runs. A planned repair's stop is set when its technician arrives, at the end of the cycle under way,
 * so it can lie up to a cycle ahead. */
export function stopOf(sim: Simulation, order: WorkOrder): { seconds: number; cycles: number } | null {
  const end = order.closedAt ?? sim.now;
  if (order.stoppedAt === null || end < order.stoppedAt) return null;
  const seconds = end - order.stoppedAt;
  const cycle = sim.def.stations.find(station => station.id === order.station)!.cycleSeconds;
  return { seconds, cycles: Math.floor(seconds / cycle) };
}
