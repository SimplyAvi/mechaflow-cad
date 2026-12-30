/* Who may do what with the arm assist in use, and what happened, in the simulation: the wearer, a helper, a clinician and
 * a technician each see and do only their own part; everyone may stop it. Every action, done or refused, goes in a log
 * with when, who, what and how it ended, as the project's audit log does for the API (docs/access.md). The overview adds
 * up hours of use, lifts, faults, repairs and sign-offs. These are roles in the simulation, not a sign-in: anyone at the
 * window picks one. Nothing here is saved. docs/arm-assist-standard.md, "In use: faults, stop, repair and who may do what". */
import { LIMIT_RANGE, LIMITS, SEVERITY, worstOf, type Fault, type JointLimits } from './faults';
import { armAt, AT_THE_SIDE, HELD_OUT, lifting, lowering, type Motion, type Phase } from './stopping';

/* ---- Roles ---- */

export type Role = 'wearer' | 'helper' | 'clinician' | 'technician';
export const ROLES: readonly { id: Role; name: string; duty: string }[] = [
  { id: 'wearer', name: 'Wearer', duty: 'Wears the arm assist: lifts with it, notices its light and buzz, and can stop it with the button on the belt.' },
  { id: 'helper', name: 'Helper', duty: 'Is with the wearer: reads what a fault means and what to do, stops it in the app, and can free the cables and take the harness off.' },
  { id: 'clinician', name: 'Clinician', duty: 'Looks after the wearer’s care: signs off the fit, sets how far each joint may go and looks over its use.' },
  { id: 'technician', name: 'Technician', duty: 'Keeps the arm assist working: opens each fault’s repair, records it once done and looks over its use.' },
];
export const roleName = (role: Role) => ROLES.find(item => item.id === role)!.name;

export type ActionId = 'make-fault' | 'lift' | 'stop' | 'reset-stop' | 'restart' | 'free-cables' | 'harness-off' | 'refit' | 'record-repair' | 'sign-off' | 'set-limit';
const EVERYONE: readonly Role[] = ['wearer', 'helper', 'clinician', 'technician'];
/** Who may do each action. Making a fault happen is the simulation's own, standing for the world, so anyone may. Only the
 * people with the arm restart it; only a clinician signs off the fit and sets the limits; only a technician records a repair. */
const MAY: Readonly<Record<ActionId, readonly Role[]>> = {
  'make-fault': EVERYONE,
  lift: ['wearer'],
  stop: EVERYONE,
  'reset-stop': ['wearer', 'helper', 'technician'],
  restart: ['wearer', 'helper', 'technician'],
  'free-cables': ['helper', 'technician'],
  'harness-off': ['helper', 'technician'],
  refit: ['helper', 'technician'],
  'record-repair': ['technician'],
  'sign-off': ['clinician'],
  'set-limit': ['clinician'],
};
export const can = (role: Role, action: ActionId): boolean => MAY[action].includes(role);

export type View = 'notice' | 'faults' | 'repair' | 'overview' | 'limits';
/** What each role sees: the wearer what they notice on their body; the others the fault list; the technician and the
 * clinician the overview; the clinician the limits. */
const SEES: Readonly<Record<View, readonly Role[]>> = {
  notice: ['wearer'],
  faults: ['helper', 'clinician', 'technician'],
  repair: ['helper', 'clinician', 'technician'],
  overview: ['clinician', 'technician'],
  limits: ['clinician'],
};
export const sees = (role: Role, view: View): boolean => SEES[view].includes(role);

/** Who may do an action, in words: "Only a technician", "The wearer, a helper or a technician". */
export function whoMay(action: ActionId): string {
  const names = MAY[action].map(role => roleName(role).toLowerCase());
  if (names.length === EVERYONE.length) return 'Anyone';
  if (names.length === 1) return `Only ${names[0] === 'wearer' ? 'the' : 'a'} ${names[0]}`;
  const each = names.map((name, i) => `${name === 'wearer' ? 'the' : 'a'} ${name}`.replace(/^./, c => (i === 0 ? c.toUpperCase() : c)));
  return `${each.slice(0, -1).join(', ')} or ${each.at(-1)}`;
}

/* ---- What happened ---- */

/** As the API's audit log has it: when, who, what, and whether it was done or refused, with why. */
export interface LogLine { atS: number; role: Role; action: ActionId; outcome: 'done' | 'refused'; text: string }
export interface RepairLine { atS: number; faultId: string; name: string; spares: string[] }
export interface SignOff { atS: number | null; text: string }
export interface FaultLine { faultId: string; name: string; severity: Fault['severity']; atS: number; clearedS: number | null }

/** Why the arm stopped. */
export interface Stopped {
  atS: number;
  cause: 'button' | 'app' | 'fault' | 'power';
  by: Role | null;
  faultId: string | null;
  /** The first of the two steps back: the button twisted out, or the app's stop reset. */
  reset: boolean;
}

/** The use before this session, simulated: a fortnight since the fit was signed off. */
export const HISTORY = { hours: 31.5, lifts: 1240, signedOff: 'Fit signed off at the first fitting, 14 days ago' } as const;

export interface Session {
  motion: Motion;
  stopped: Stopped | null;
  /** The faults happening now, as made to happen, with when. */
  open: { faultId: string; atS: number }[];
  cablesFree: boolean;
  harnessOff: boolean;
  limits: JointLimits;
  lifts: number;
  /** Seconds of use this session: while the arm assist is on and not stopped. */
  usedS: number;
  /** When `usedS` was last counted up to. */
  countedS: number;
  faults: FaultLine[];
  repairs: RepairLine[];
  signOffs: SignOff[];
  log: LogLine[];
}

/** The session at its start: the wearer holding the arm out, at the top of the standard's assisted lift. */
export function startSession(): Session {
  return {
    motion: { kind: 'still', arm: HELD_OUT }, stopped: null, open: [], cablesFree: false, harnessOff: false, limits: LIMITS,
    lifts: 0, usedS: 0, countedS: 0, faults: [], repairs: [], signOffs: [{ atS: null, text: HISTORY.signedOff }], log: [],
  };
}

export interface Act { action: ActionId; faultId?: string; limits?: Partial<JointLimits> }
export interface Outcome { session: Session; done: boolean; said: string }

/** Count the time in use up to `nowS`. */
function counted(session: Session, nowS: number): Session {
  const add = session.stopped || session.harnessOff ? 0 : Math.max(0, nowS - session.countedS);
  return { ...session, usedS: session.usedS + add, countedS: Math.max(nowS, session.countedS) };
}
function stopAt(session: Session, nowS: number, stopped: Omit<Stopped, 'atS' | 'reset'>, power: 'motors' | 'reserve'): Session {
  return { ...session, stopped: { ...stopped, atS: nowS, reset: false }, motion: lowering(armAt(session.motion, nowS).arm, nowS, power) };
}

/** Where the arm is and what it is doing at `nowS`. */
export const phaseAt = (session: Session, nowS: number): Phase => armAt(session.motion, nowS).phase;

/**
 * `role` tries `act` at `nowS`. A role that may not do it is refused, and told who may; an action the arm is not ready for
 * is refused with what to do first. Either way it goes in the log.
 */
export function act(before: Session, faults: readonly Fault[], role: Role, { action, faultId, limits }: Act, nowS: number): Outcome {
  const session = counted(before, nowS);
  const log = (outcome: LogLine['outcome'], text: string, next: Session = session): Outcome => ({
    session: { ...next, log: [...next.log, { atS: nowS, role, action, outcome, text }] }, done: outcome === 'done', said: text,
  });
  if (!can(role, action)) return log('refused', `${whoMay(action)} may ${ACTION_WORDS[action]}.`);
  const phase = phaseAt(session, nowS), fault = faultId ? faults.find(item => item.id === faultId) : undefined;
  switch (action) {
    case 'make-fault': {
      if (!fault) return log('refused', 'No such fault.');
      if (session.open.some(item => item.faultId === fault.id)) return log('refused', `${fault.name} is already happening.`);
      let next: Session = { ...session, open: [...session.open, { faultId: fault.id, atS: nowS }], faults: [...session.faults, { faultId: fault.id, name: fault.name, severity: fault.severity, atS: nowS, clearedS: null }] };
      let text = `${fault.name} made to happen: ${fault.reading.what.toLowerCase()} ${fault.reading.happened}, past ${fault.reading.limit}.`;
      if (fault.severity === 'stop' && !session.stopped) {
        next = stopAt(next, nowS, { cause: fault.powerLoss ? 'power' : 'fault', by: null, faultId: fault.id }, fault.powerLoss ? 'reserve' : 'motors');
        text += fault.powerLoss ? ' The arm stops and lowers on the hold-up bank.' : ' The arm stops and lowers.';
      }
      return log('done', text, next);
    }
    case 'lift': {
      if (session.stopped) return log('refused', 'The arm is stopped: restart it first, in two steps.');
      if (session.cablesFree || session.harnessOff) return log('refused', 'The arm assist is not on: put the harness back on and the cables back first.');
      if (session.motion.kind !== 'still' || session.motion.arm !== AT_THE_SIDE) return log('refused', 'The arm is already up.');
      return log('done', 'Lifting: the arm goes up to held out in front.', { ...session, motion: lifting(armAt(session.motion, nowS).arm, nowS), lifts: session.lifts + 1 });
    }
    case 'stop': {
      if (session.stopped) return log('done', 'Already stopped.');
      const how = role === 'wearer' ? 'button' : 'app';
      return log('done', how === 'button' ? 'Stop button pressed: the arm holds, then lowers to the side.' : 'Stopped in the app: the arm holds, then lowers to the side.',
        stopAt(session, nowS, { cause: how, by: role, faultId: null }, 'motors'));
    }
    case 'reset-stop': {
      if (!session.stopped) return log('refused', 'The arm is not stopped.');
      if (session.stopped.reset) return log('refused', 'The stop is already reset: press Restart to start again.');
      return log('done', session.stopped.cause === 'button' ? 'Stop button twisted out. It does not start the arm: press Restart for that.' : 'Stop reset. It does not start the arm: press Restart for that.',
        { ...session, stopped: { ...session.stopped, reset: true } });
    }
    case 'restart': {
      if (!session.stopped) return log('refused', 'The arm is not stopped.');
      if (!session.stopped.reset) return log('refused', 'Reset the stop first: restarting takes two steps, so one press can never start the arm.');
      if (phase !== 'down') return log('refused', 'Wait until the arm is down at the side.');
      const stopping = session.open.map(item => faults.find(f => f.id === item.faultId)).filter(f => f?.severity === 'stop');
      if (stopping.length) return log('refused', `Repair first: ${stopping.map(f => f!.name.toLowerCase()).join(', ')}.`);
      if (session.cablesFree || session.harnessOff) return log('refused', 'The arm assist is not on: put the harness back on and the cables back first.');
      return log('done', 'Restarted: the arm assist helps again from the side.', { ...session, stopped: null, motion: { kind: 'still', arm: AT_THE_SIDE }, countedS: nowS });
    }
    case 'free-cables': {
      if (!session.stopped || phase !== 'down') return log('refused', 'Stop the arm and wait until it is down at the side: freed cables would let a raised arm fall.');
      if (session.cablesFree) return log('refused', 'The cables are already free.');
      return log('done', 'Cable release pulled: both drums let go and the arm hangs free of the motors.', { ...session, cablesFree: true });
    }
    case 'harness-off': {
      if (!session.stopped || phase !== 'down') return log('refused', 'Stop the arm and wait until it is down at the side first.');
      if (session.harnessOff) return log('refused', 'The harness is already off.');
      return log('done', 'The harness is off, in the steps listed.', { ...session, cablesFree: true, harnessOff: true });
    }
    case 'refit': {
      if (!session.cablesFree && !session.harnessOff) return log('refused', 'The arm assist is already on.');
      return log('done', 'The harness is on and the cables back on their drums. Restart in two steps.', { ...session, cablesFree: false, harnessOff: false });
    }
    case 'record-repair': {
      if (!fault) return log('refused', 'Pick the fault the repair is for.');
      if (!session.open.some(item => item.faultId === fault.id)) return log('refused', `${fault.name} is not happening, so there is nothing to record.`);
      return log('done', `Repair recorded: ${fault.name.toLowerCase()} is cleared.`, {
        ...session, open: session.open.filter(item => item.faultId !== fault.id),
        faults: session.faults.map(line => line.faultId === fault.id && line.clearedS === null ? { ...line, clearedS: nowS } : line),
        repairs: [...session.repairs, { atS: nowS, faultId: fault.id, name: fault.name, spares: fault.repair.spares.map(spare => spare.name) }],
      });
    }
    case 'sign-off': {
      if (session.open.length) return log('refused', `Clear the open faults first: ${session.open.map(item => faults.find(f => f.id === item.faultId)?.name.toLowerCase() ?? item.faultId).join(', ')}.`);
      return log('done', 'Fit signed off.', { ...session, signOffs: [...session.signOffs, { atS: nowS, text: 'Fit signed off' }] });
    }
    case 'set-limit': {
      const next = { ...session.limits };
      for (const key of ['shoulderDeg', 'elbowDeg'] as const) {
        const value = limits?.[key];
        if (value !== undefined) next[key] = Math.round(Math.min(LIMIT_RANGE[key][1], Math.max(LIMIT_RANGE[key][0], value)));
      }
      return log('done', `Limits set: the shoulder raised to ${next.shoulderDeg}°, the elbow bent to ${next.elbowDeg}°.`, { ...session, limits: next });
    }
  }
}

const ACTION_WORDS: Readonly<Record<ActionId, string>> = {
  'make-fault': 'make a fault happen', lift: 'lift with the arm', stop: 'stop the arm', 'reset-stop': 'reset the stop', restart: 'restart the arm',
  'free-cables': 'pull the cable release', 'harness-off': 'take the harness off', refit: 'put the harness back on', 'record-repair': 'record a repair',
  'sign-off': 'sign off the fit', 'set-limit': 'change the limits',
};

/** The faults happening now, in the order they were made to happen. */
export const openFaults = (session: Pick<Session, 'open'>, faults: readonly Fault[]): Fault[] =>
  session.open.map(item => faults.find(fault => fault.id === item.faultId)).filter((fault): fault is Fault => Boolean(fault));

/** The light and buzz on the shoulder strap now: the worst fault's, or red and steady while stopped and green and steady
 * while working. A stopped arm shows its stop over a lesser fault, whose yellow would tell the wearer it still helps. */
export function alertOf(session: Session, faults: readonly Fault[]): { colour: 'red' | 'yellow' | 'green'; flashHz: number | null; pulses: number; severity: Fault['severity'] | null } {
  const worst = worstOf(openFaults(session, faults));
  if (worst && (worst.severity === 'stop' || !session.stopped)) return { ...SEVERITY[worst.severity].light, pulses: SEVERITY[worst.severity].pulses, severity: worst.severity };
  return session.stopped ? { colour: 'red', flashHz: null, pulses: 1, severity: null } : { colour: 'green', flashHz: null, pulses: 0, severity: null };
}

/** The overview's figures. */
export function overviewOf(session: Session, nowS: number) {
  const now = counted(session, nowS);
  return {
    hours: HISTORY.hours + now.usedS / 3600, lifts: HISTORY.lifts + now.lifts,
    faults: now.faults, open: now.open.length, repairs: now.repairs, signOffs: now.signOffs,
  };
}
