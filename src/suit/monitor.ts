/* The suit in use: one monitor on the chest band for every module, one alert list on one scale, one list of roles, one
 * log and one battery, and the stops for what is worn.
 *
 * The arm assist's in-use model (measure/arm: faults, stopping, oversight) and the hip assist's monitor (measure/hips:
 * suit.ts, standard.ts) each had their own. Here they are one: every fault an arm module can have, once for each arm, and
 * every alert the leg cords' monitor raises, on the arm's scale of stop, warning and service; the hip assist's overseer is
 * the helper. What the two standards share is listed once: the harness, the battery and the link to the helper's app.
 *
 * Stops are by what is worn (standard.ts, stopsFor). Nothing powered: the pull-tabs let the cords go and nothing needs a
 * stop button. One arm: the belt button by the free hand. Two arms or the whole body: the chin pad at the collar, beside
 * the belt button, the Stop in the helper's app and pushing against an arm. Every stop holds for 2 s, then lowers every
 * arm at 10° a second or slower; restart takes two steps.
 *
 * These are roles in the simulation, not a sign-in. Nothing here draws or is saved. docs/suit-standard.md, "The suit in
 * use". */
import { capital, type Side } from '../body/sides';
import { LIMIT_RANGE, LIMITS, SENSING, SEVERITY, faultsOf, type Fault, type JointLimits, type Severity } from '../measure/arm/faults';
import { HISTORY, type Role } from '../measure/arm/oversight';
import { armAt, AT_THE_SIDE, HELD_OUT, lifting, lowering, STOP, type Motion, type Phase } from '../measure/arm/stopping';
import { HOOKED_ON_CLOSES, type AlertId } from '../measure/hips/suit';
import { REPAIRS } from '../measure/hips/standard';
import { isPowered, type SuitConfig } from './core';
import { freeHand, noFreeHand, stopsFor, type StopId, type SuitDesign } from './standard';

export type { Role, Severity };

/* ---- One list of roles ---- */

/** The suit's four roles. The hip assist's overseer is the helper: the person who stays near the wearer. */
export const SUIT_ROLES: readonly { id: Role; name: string; duty: string }[] = [
  { id: 'wearer', name: 'Wearer', duty: 'Wears the suit and can stop it at any time.' },
  { id: 'helper', name: 'Helper', duty: 'Stays near, stops it from the app or the belt, takes it off.' },
  { id: 'clinician', name: 'Clinician', duty: 'Sets the limits and looks over each use.' },
  { id: 'technician', name: 'Technician', duty: 'Repairs a fault and records the repair.' },
];
export const roleName = (role: Role): string => SUIT_ROLES.find(item => item.id === role)!.name;
/** The hip standard's words with its overseer read as the suit's helper. */
export const asHelper = (words: string): string => words.replace(/\bOverseer\b/g, 'Helper').replace(/\boverseer\b/g, 'helper').replace(/\btablet\b/g, 'app').replace(/\bTablet\b/g, 'App');

/* ---- One battery ---- */

export interface SuitBattery { kind: 'pack' | 'coin-cell'; name: string; feeds: string; lowAlert: string }
/** The suit's one battery. With an arm module it is the pack low on the back panel, which feeds the motors, the controller
 * and the monitor; with none, nothing is powered but the monitor, on its own coin cell. */
export function batteryOf(config: SuitConfig): SuitBattery {
  return isPowered(config)
    ? { kind: 'pack', name: 'Battery pack, low on the back panel', feeds: 'The motors, the controller and the monitor.', lowAlert: 'battery-low' }
    : { kind: 'coin-cell', name: 'The monitor’s coin cell', feeds: 'The monitor only: nothing else in this suit is powered.', lowAlert: 'monitor-battery' };
}

/* ---- One alert list ---- */

export interface SuitAlert {
  /** The suit's id for it: an arm's faults carry their side, "left:cable-slack:elbow"; what is shared and the legs' do not. */
  id: string;
  name: string;
  severity: Severity;
  /** Whether the helper is called to the wearer, not only told. */
  call: boolean;
  /** The part of the suit it is of. */
  module: string;
  /** The alert as its own standard raises it. */
  from: { standard: 'AS-1' | 'HU-2'; id: string };
  sensedBy: string;
  meaning: string;
  toDo: string;
  /** Who puts it right, and how. */
  who: string;
  repair: string;
  /** Whether it is the power going, so the arms lower on the hold-up bank. */
  powerLoss: boolean;
  /** Closed by hooking the cords back on, not by a recorded repair. */
  hookedOnCloses: boolean;
}

/** The arm standard's faults that are of the whole suit, not of one arm: listed once however many arms are worn. */
export const SHARED_FAULTS: readonly string[] = ['battery-low', 'battery-empty', 'loose:harness', 'signal-lost'];

/** The hip monitor's alerts on the suit's scale. A fall stops the powered arms and calls the helper; a try that fails and
 * a knee giving way call the helper; a cord that carries nothing, an open link or a slipped strap leave a leg with less
 * help; a wearing band, a cord let go on purpose and a low coin cell are for service. */
const LEG_ALERTS: Readonly<Record<Exclude<AlertId, 'link-lost' | 'monitor-battery'>, { name: string; severity: Severity; call: boolean; sensedBy: string; meaning: string }>> = {
  fall: { name: 'A fall', severity: 'stop', call: true, sensedBy: 'The monitor’s motion sensor: the trunk turning fast or tipped far, with the hips off the seat.', meaning: 'The wearer has fallen or is falling.' },
  'gave-way': { name: 'A knee gave way', severity: 'warning', call: true, sensedBy: 'The thigh and shank units: a knee bending fast while standing upright, the other knee bent too.', meaning: 'A knee bent fast while the wearer stood.' },
  tries: { name: 'Tries to stand up without standing', severity: 'warning', call: true, sensedBy: 'The thigh units: the hips left the seat and came back, twice in a row.', meaning: 'The wearer tried to stand up twice and did not.' },
  'cord-off': { name: 'A leg cord carries nothing', severity: 'warning', call: false, sensedBy: 'The cord’s strain gauge against the bends the motion units read.', meaning: 'A cord is off its arc or broken: that leg has no help.' },
  breakaway: { name: 'A breakaway link has opened', severity: 'warning', call: false, sensedBy: 'The switch on each breakaway link.', meaning: 'A cord was pulled past its limit and its link opened: that leg has no help.' },
  'strap-slip': { name: 'A leg strap has slipped', severity: 'warning', call: false, sensedBy: 'The strain gauge: the cord starts pulling later than fitted.', meaning: 'A cuff has slipped down the leg, so its cord pulls late.' },
  'cord-worn': { name: 'A leg cord’s band is wearing', severity: 'service', call: false, sensedBy: 'The strain gauge: the cord pulls under four fifths of its fitting.', meaning: 'A band is wearing or a tube has torn: that leg has less help.' },
  'let-go': { name: 'A cord let go with its pull-tab', severity: 'service', call: false, sensedBy: 'The switch on each pull-tab.', meaning: 'A cord was let go on purpose: that leg has no help until it is hooked back on.' },
};

const legRepair = (id: AlertId) => ({ who: asHelper(REPAIRS[id].who), repair: asHelper(REPAIRS[id].repair) });
const fromFault = (fault: Fault, id: string, name: string, module: string): SuitAlert => ({
  id, name, severity: fault.severity, call: fault.severity === 'stop', module, from: { standard: 'AS-1', id: fault.id },
  sensedBy: fault.sensedBy, meaning: fault.meaning, toDo: fault.toDo, who: 'Technician', repair: fault.repair.steps.join(' '),
  powerLoss: fault.powerLoss, hookedOnCloses: false,
});

/**
 * Every alert the suit can raise, for what is worn: each arm module's faults with their side, what the arms share listed
 * once, the leg cords' alerts, and the monitor's own two. An arm not sized yet has no design to read its faults from and
 * adds none.
 */
export function alertsOf(design: Pick<SuitDesign, 'config' | 'arms' | 'legs'>, limits: JointLimits = LIMITS): SuitAlert[] {
  const { config } = design, out: SuitAlert[] = [], powered = isPowered(config);
  const sized = design.arms.filter(arm => arm.design);
  sized.forEach((arm, i) => {
    const faults = faultsOf({ design: arm.design!, limits });
    for (const fault of faults) {
      if (SHARED_FAULTS.includes(fault.id)) continue;
      out.push(fromFault(fault, `${arm.side}:${fault.id}`, `${capital(arm.side)} ${fault.name[0]!.toLowerCase()}${fault.name.slice(1)}`, `${capital(arm.side)} arm module`));
    }
    // After the last arm's own, what every arm shares: one battery, one harness, one controller.
    if (i === sized.length - 1) for (const fault of faults) if (SHARED_FAULTS.includes(fault.id)) out.push(fromFault(fault, fault.id, fault.name, 'Core'));
  });
  if (config.legs.length) {
    const module = config.legs.length === 2 ? 'Leg modules' : `${capital(config.legs[0]!)} leg module`;
    for (const [id, alert] of Object.entries(LEG_ALERTS) as [keyof typeof LEG_ALERTS, typeof LEG_ALERTS[keyof typeof LEG_ALERTS]][]) {
      const stops = alert.severity === 'stop' && powered;
      out.push({
        id, ...alert, module, from: { standard: 'HU-2', id }, ...legRepair(id), powerLoss: false, hookedOnCloses: HOOKED_ON_CLOSES.includes(id),
        toDo: alert.call ? `Go to the wearer.${stops ? ' The arms stop and lower.' : ''}` : asHelper(REPAIRS[id].shows),
      });
    }
  }
  // The monitor's own. With a pack the monitor runs from it, so its low battery is the pack's, already listed.
  if (!powered) out.push({
    id: 'monitor-battery', name: 'The monitor’s coin cell is low', severity: 'service', call: false, module: 'Core', from: { standard: 'HU-2', id: 'monitor-battery' },
    sensedBy: 'The monitor reads its own cell.', meaning: 'The monitor’s cell is nearly empty. The cords work without it.', toDo: asHelper(REPAIRS['monitor-battery'].shows), ...legRepair('monitor-battery'), powerLoss: false, hookedOnCloses: false,
  });
  out.push({
    id: 'link-lost', name: 'The app has lost touch with the monitor', severity: powered ? 'warning' : 'service', call: false, module: 'Core', from: { standard: 'HU-2', id: 'link-lost' },
    sensedBy: 'The monitor hears nothing from the helper’s app.',
    meaning: powered ? 'The helper’s app cannot stop the suit or show its alerts until it is back in range. Every other stop still works.' : 'The helper’s app shows nothing until it is back in range. The cords work without it.',
    toDo: powered ? 'Bring the phone or tablet in range; until then stop with the belt button.' : 'Bring the phone or tablet in range.',
    who: 'Helper', repair: powered ? 'Bring the phone or tablet in range. The arms and cords work without it.' : asHelper(REPAIRS['link-lost'].repair), powerLoss: false, hookedOnCloses: false,
  });
  return out;
}

/** The suit's alert an arm fault or a hip alert is raised as, for what is worn; null where the suit has no such module. */
export function raisedAs(config: SuitConfig, from: { standard: 'AS-1'; id: string; side: Side } | { standard: 'HU-2'; id: AlertId }): string | null {
  if (from.standard === 'AS-1') return !config.arms.includes(from.side) ? null : SHARED_FAULTS.includes(from.id) ? from.id : `${from.side}:${from.id}`;
  if (from.id === 'link-lost') return 'link-lost';
  // One battery: with a pack the monitor runs from it, so the monitor's low battery is the pack's.
  if (from.id === 'monitor-battery') return batteryOf(config).lowAlert;
  return config.legs.length ? from.id : null;
}

export const worstAlert = (alerts: readonly SuitAlert[]): SuitAlert | null =>
  alerts.reduce<SuitAlert | null>((worst, alert) => (!worst || SEVERITY[alert.severity].rank > SEVERITY[worst.severity].rank ? alert : worst), null);

/** What each severity does in this suit. */
export function severityWords(severity: Severity, config: SuitConfig): string {
  const powered = isPowered(config);
  if (severity === 'stop') return powered ? `Every arm holds for ${STOP.holdS} s, then lowers to the side at ${STOP.degPerS}° a second or slower. The helper is called.` : 'Nothing is powered, so nothing stops. The helper is called.';
  if (severity === 'warning') return powered ? 'The suit keeps working; finish what you are doing and have it looked at.' : 'The cords keep working as far as they can; have it looked at.';
  return 'Nothing changes in how the suit works. Put it right at the next service.';
}

/* ---- Who may do what ---- */

export type ActionId =
  | 'make-fault' | 'lift' | 'stop' | 'reset-stop' | 'restart' | 'free-cables' | 'take-off' | 'put-on'
  | 'stand-up' | 'sit-down' | 'pull-tabs' | 'steady' | 'hook-on' | 'record-repair' | 'sign-off' | 'set-limit';
const EVERYONE: readonly Role[] = ['wearer', 'helper', 'clinician', 'technician'];
/** Who may do each action, before what is worn is looked at (`refusal` adds that). Making a fault happen is the
 * simulation's own, standing for the world. Only a clinician sets the limits and signs off; only a technician records a
 * repair; only the people with the suit restart it, free its cables and take it off. */
const MAY: Readonly<Record<ActionId, readonly Role[]>> = {
  'make-fault': EVERYONE, lift: ['wearer'], stop: EVERYONE,
  'reset-stop': ['wearer', 'helper', 'technician'], restart: ['wearer', 'helper', 'technician'],
  'free-cables': ['helper', 'technician'], 'take-off': ['wearer', 'helper', 'technician'], 'put-on': ['wearer', 'helper', 'technician'],
  'stand-up': ['wearer'], 'sit-down': ['wearer'], 'pull-tabs': ['wearer', 'helper'], steady: ['wearer', 'helper'], 'hook-on': ['wearer', 'helper'],
  'record-repair': ['technician'], 'sign-off': ['clinician'], 'set-limit': ['clinician'],
};
const ACTION_WORDS: Readonly<Record<ActionId, string>> = {
  'make-fault': 'make a fault happen', lift: 'lift with the arms', stop: 'stop the suit', 'reset-stop': 'reset the stop', restart: 'restart the suit',
  'free-cables': 'free the cables', 'take-off': 'take the suit off', 'put-on': 'put the suit back on', 'stand-up': 'preview standing up', 'sit-down': 'preview sitting down',
  'pull-tabs': 'pull the tabs', steady: 'move the slides', 'hook-on': 'hook the cords back on', 'record-repair': 'record a repair',
  'sign-off': 'sign off the fit', 'set-limit': 'change the limits',
};
function whoMay(roles: readonly Role[]): string {
  if (roles.length === EVERYONE.length) return 'Anyone';
  const names = roles.map(role => `${role === 'wearer' ? 'the' : 'a'} ${role}`);
  const listed = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
  return names.length === 1 ? `Only ${listed}` : listed[0]!.toUpperCase() + listed.slice(1);
}

/** The actions a suit has at all: the arms' where an arm is worn, the cords' where a leg is. */
export function actionsFor(config: SuitConfig): ActionId[] {
  const powered = isPowered(config), legs = config.legs.length > 0;
  return [
    ...(powered ? ['stop', 'reset-stop', 'restart', 'lift', 'free-cables'] as const : []),
    'stand-up', 'sit-down', ...(legs ? ['pull-tabs', 'steady', 'hook-on'] as const : []),
    'take-off', 'put-on', 'make-fault', 'record-repair', 'sign-off', ...(powered ? ['set-limit'] as const : []),
  ];
}

/** Whether a role may do an action in this suit. With both arms in modules the wearer has no hand for the belt button's
 * reset or the app, so a helper or a technician resets the stop and restarts; a powered suit is taken off by a helper or
 * a technician, once it is stopped and down. */
export function can(config: SuitConfig, role: Role, action: ActionId): boolean {
  if (!actionsFor(config).includes(action) || !MAY[action].includes(role)) return false;
  if (role === 'wearer' && isPowered(config) && (action === 'take-off' || action === 'put-on')) return false;
  if (role === 'wearer' && noFreeHand(config) && (action === 'reset-stop' || action === 'restart')) return false;
  return true;
}
const whoCan = (config: SuitConfig, action: ActionId): string => whoMay(EVERYONE.filter(role => can(config, role, action)));

/** The stops a role may use in this suit. The wearer: the chin pad where no hand is free, the belt button where one is,
 * pushing against an arm, and the pull-tabs. A helper: the belt button, the app and the pull-tabs. A clinician and a
 * technician: the app. */
export function stopsOf(config: SuitConfig, role: Role): StopId[] {
  const mine: readonly StopId[] = role === 'wearer' ? ['chin-pad', ...(freeHand(config) ? ['belt-button'] as const : []), 'push-arm', 'pull-tabs']
    : role === 'helper' ? ['belt-button', 'app', 'pull-tabs'] : ['app'];
  return stopsFor(config).map(stop => stop.id).filter(id => mine.includes(id));
}
/** The stop a role's Stop button is: their first that stops the powered arms; null where nothing is powered. */
export const ownStop = (config: SuitConfig, role: Role): StopId | null => stopsOf(config, role).find(id => id !== 'pull-tabs' && id !== 'push-arm') ?? null;

const STOP_WORDS: Readonly<Record<StopId, { by: string; done: string }>> = {
  'chin-pad': { by: 'the chin pad at the collar', done: 'Chin pad pressed' },
  'belt-button': { by: 'the belt button', done: 'Belt button pressed' },
  'push-arm': { by: 'pushing against an arm', done: 'An arm was pushed against' },
  app: { by: 'Stop in the app', done: 'Stopped in the app' },
  'pull-tabs': { by: 'the pull-tabs', done: 'Tabs pulled' },
};
export const stopName = (id: StopId): string => STOP_WORDS[id].by;

/* ---- The session ---- */

export interface LogLine { atS: number; role: Role | null; action: ActionId; outcome: 'done' | 'refused'; text: string }
export interface AlertLine { alertId: string; name: string; severity: Severity; atS: number; clearedS: number | null }
export interface RepairLine { atS: number; alertId: string; name: string }
export interface Stopped {
  atS: number;
  /** The stop used, or an alert that stops, or the power going. */
  by: StopId | 'alert' | 'power';
  role: Role | null;
  alertId: string | null;
  /** The first of the two steps back. */
  reset: boolean;
}
export type CordsAre = 'rise' | 'steady' | 'let-go';

export interface Session {
  config: SuitConfig;
  /** Every arm module moves as one: lifted together and lowered together. */
  motion: Motion;
  /** The wearer pushing against an arm since then; past the stall time the controller reads a stall and stops. */
  pushing: { side: Side; sinceS: number } | null;
  stopped: Stopped | null;
  open: { alertId: string; atS: number }[];
  cablesFree: boolean;
  off: boolean;
  cords: CordsAre;
  limits: JointLimits;
  lifts: number;
  stands: number;
  usedS: number;
  countedS: number;
  alerts: AlertLine[];
  repairs: RepairLine[];
  signOffs: { atS: number | null; text: string }[];
  log: LogLine[];
}

/** The session at its start: the suit on, the arms held out at the top of a lift where an arm is worn, the cords in Rise. */
export function startSession(config: SuitConfig): Session {
  return {
    config, motion: { kind: 'still', arm: isPowered(config) ? HELD_OUT : AT_THE_SIDE }, pushing: null, stopped: null, open: [], cablesFree: false, off: false,
    cords: 'rise', limits: LIMITS, lifts: 0, stands: 0, usedS: 0, countedS: 0, alerts: [], repairs: [], signOffs: [{ atS: null, text: HISTORY.signedOff }], log: [],
  };
}

function counted(session: Session, nowS: number): Session {
  const add = session.stopped || session.off ? 0 : Math.max(0, nowS - session.countedS);
  return { ...session, usedS: session.usedS + add, countedS: Math.max(nowS, session.countedS) };
}
const stopAt = (session: Session, atS: number, stopped: Omit<Stopped, 'atS' | 'reset'>, power: 'motors' | 'reserve'): Session =>
  ({ ...session, pushing: null, stopped: { ...stopped, atS, reset: false }, motion: lowering(armAt(session.motion, atS).arm, atS, power) });

/** The session brought up to `nowS`: an arm pushed against for the stall time has stopped the suit, at the moment the
 * stall was read. */
export function settled(session: Session, nowS: number): Session {
  const push = session.pushing;
  if (!push || session.stopped || nowS - push.sinceS < SENSING.stallS) return session;
  const atS = push.sinceS + SENSING.stallS, at = counted(session, atS);
  const next = stopAt(at, atS, { by: 'push-arm', role: 'wearer', alertId: null }, 'motors');
  return { ...next, log: [...next.log, { atS, role: null, action: 'stop', outcome: 'done', text: `The ${push.side} arm was pushed against for ${SENSING.stallS} s: the controller reads a stall. Every arm holds, then lowers to the side.` }] };
}

/** Where the arms are and what they are doing at `nowS`. */
export const phaseAt = (session: Session, nowS: number): Phase => armAt(session.motion, nowS).phase;

export interface Act { action: ActionId; alertId?: string; stop?: StopId; side?: Side; limits?: Partial<JointLimits> }
export interface Outcome { session: Session; done: boolean; said: string }

/**
 * `role` tries `act` at `nowS`. A role that may not do it is refused and told who may; an action the suit is not ready
 * for is refused with what to do first. Either way it goes in the one log.
 */
export function act(before: Session, alerts: readonly SuitAlert[], role: Role, { action, alertId, stop, side, limits }: Act, nowS: number): Outcome {
  const session = counted(settled(before, nowS), nowS), { config } = session, powered = isPowered(config);
  const log = (outcome: LogLine['outcome'], text: string, next: Session = session): Outcome => ({
    session: { ...next, log: [...next.log, { atS: nowS, role, action, outcome, text }] }, done: outcome === 'done', said: text,
  });
  if (!actionsFor(config).includes(action)) {
    return log('refused', action === 'stop' || action === 'reset-stop' || action === 'restart' || action === 'lift' || action === 'free-cables' || action === 'set-limit'
      ? `Nothing in this suit is powered, so there is nothing to ${action === 'lift' ? 'lift with' : 'stop or restart'}: ${config.legs.length === 2 ? 'the pull-tabs let the cords go' : 'the pull-tab lets the cord go'}.`
      : 'This suit has no leg module, so it has no cord, slide or pull-tab.');
  }
  if (!can(config, role, action)) {
    const handless = role === 'wearer' && noFreeHand(config) && (action === 'reset-stop' || action === 'restart');
    return log('refused', `${whoCan(config, action)} may ${ACTION_WORDS[action]}${handless ? ': with both arms in modules the wearer has no hand for it' : ''}.`);
  }
  const phase = phaseAt(session, nowS), alert = alertId ? alerts.find(item => item.id === alertId) : undefined;
  const isOpen = (id: string) => session.open.some(item => item.alertId === id);
  const raise = (from: Session, raised: SuitAlert): Session => isOpen(raised.id) ? from : {
    ...from, open: [...from.open, { alertId: raised.id, atS: nowS }],
    alerts: [...from.alerts, { alertId: raised.id, name: raised.name, severity: raised.severity, atS: nowS, clearedS: null }],
  };
  const close = (from: Session, ids: readonly string[]): Session => ({
    ...from, open: from.open.filter(item => !ids.includes(item.alertId)),
    alerts: from.alerts.map(line => ids.includes(line.alertId) && line.clearedS === null ? { ...line, clearedS: nowS } : line),
  });
  switch (action) {
    case 'make-fault': {
      if (!alert) return log('refused', 'No such alert in this suit.');
      if (isOpen(alert.id)) return log('refused', `${alert.name} is already happening.`);
      let next = raise(session, alert), text = `${alert.name}: ${SEVERITY[alert.severity].name.toLowerCase()}. ${alert.meaning}`;
      if (alert.severity === 'stop' && powered && !session.stopped && !session.off) {
        next = stopAt(next, nowS, { by: alert.powerLoss ? 'power' : 'alert', role: null, alertId: alert.id }, alert.powerLoss ? 'reserve' : 'motors');
        text += alert.powerLoss ? ' Every arm stops and lowers on the hold-up bank.' : ' Every arm stops and lowers.';
      }
      return log('done', text, next);
    }
    case 'stop': {
      const used = stop ?? ownStop(config, role);
      if (!used || !stopsFor(config).some(item => item.id === used)) return log('refused', `This suit has no ${stop ? stopName(stop) : 'stop for this role'}.`);
      if (used === 'pull-tabs') return log('refused', 'The pull-tabs let the cords go; they do not stop the arms. Use Pull the tabs.');
      if (!stopsOf(config, role).includes(used)) {
        const why = used === 'chin-pad' ? 'The chin pad is the wearer’s own.'
          : used === 'belt-button' && role === 'wearer' ? 'Both arms are in modules, so no hand reaches the belt button: dip the chin onto the pad.'
          : used === 'push-arm' ? 'Only the wearer pushes against an arm.' : `The ${roleName(role).toLowerCase()} does not stop with ${stopName(used)}.`;
        return log('refused', why);
      }
      if (used === 'app' && isOpen('link-lost')) return log('refused', 'The app has lost touch with the monitor, so its Stop does nothing: use the belt button.');
      if (session.stopped) return log('done', 'Already stopped.');
      if (session.off) return log('refused', 'The suit is off.');
      if (used === 'push-arm') {
        const pushed = side && config.arms.includes(side) ? side : config.arms[0]!;
        if (session.pushing) return log('refused', 'An arm is already being pushed against.');
        return log('done', `Pushing against the ${pushed} arm. Held for ${SENSING.stallS} s, the controller reads a stall and stops every arm.`, { ...session, pushing: { side: pushed, sinceS: nowS } });
      }
      return log('done', `${STOP_WORDS[used].done}: every arm holds for ${STOP.holdS} s, then lowers to the side.`, stopAt(session, nowS, { by: used, role, alertId: null }, 'motors'));
    }
    case 'reset-stop': {
      if (!session.stopped) return log('refused', 'The suit is not stopped.');
      if (session.stopped.reset) return log('refused', 'The stop is already reset: press Restart to start again.');
      return log('done', 'Stop reset. It does not start the arms: press Restart for that.', { ...session, stopped: { ...session.stopped, reset: true } });
    }
    case 'restart': {
      if (!session.stopped) return log('refused', 'The suit is not stopped.');
      if (!session.stopped.reset) return log('refused', 'Reset the stop first: restarting takes two steps, so one press can never start the arms.');
      if (phase !== 'down') return log('refused', 'Wait until the arms are down at the sides.');
      const stopping = session.open.map(item => alerts.find(a => a.id === item.alertId)).filter(a => a?.severity === 'stop');
      if (stopping.length) return log('refused', `Put right first: ${stopping.map(a => a!.name.toLowerCase()).join(', ')}.`);
      if (session.cablesFree || session.off) return log('refused', 'The suit is not on: put it back on first.');
      return log('done', 'Restarted: the arms help again from the sides.', { ...session, stopped: null, motion: { kind: 'still', arm: AT_THE_SIDE } });
    }
    case 'lift': {
      if (session.off) return log('refused', 'The suit is off.');
      if (session.stopped) return log('refused', 'The suit is stopped: restart it first, in two steps.');
      if (session.pushing) return log('refused', 'An arm is being pushed against.');
      if (session.motion.kind !== 'still' || session.motion.arm !== AT_THE_SIDE) return log('refused', config.arms.length === 2 ? 'The arms are already up.' : 'The arm is already up.');
      return log('done', `Lifting: ${config.arms.length === 2 ? 'both arms go' : 'the arm goes'} up to held out in front.`, { ...session, motion: lifting(AT_THE_SIDE, nowS), lifts: session.lifts + 1 });
    }
    case 'free-cables': {
      if (!session.stopped || phase !== 'down') return log('refused', 'Stop the suit and wait until the arms are down at the sides: the release frees the cables, which would let a raised arm fall.');
      if (session.cablesFree) return log('refused', 'The cables are already free.');
      return log('done', `Shoulder release${config.arms.length === 2 ? 's' : ''} pulled: the drums let go and each arm comes away from the back frame.`, { ...session, cablesFree: true });
    }
    case 'take-off': {
      if (session.off) return log('refused', 'The suit is already off.');
      if (powered && (!session.stopped || phase !== 'down')) return log('refused', 'Stop the suit and wait until the arms are down at the sides first.');
      if (config.legs.length && session.cords !== 'let-go') return log('refused', `Pull the tab${config.legs.length === 2 ? 's' : ''} first: a cord under pull holds its cuff on.`);
      return log('done', 'The suit is off, in the steps listed.', { ...session, cablesFree: powered, off: true });
    }
    case 'put-on': {
      if (!session.off && !session.cablesFree) return log('refused', 'The suit is already on.');
      return log('done', powered ? 'The suit is on, each arm pinned back on its frame and the cables on their drums. Restart in two steps.' : 'The suit is on. Hook the cords back on with the legs stretched out.', { ...session, cablesFree: false, off: false });
    }
    case 'stand-up':
    case 'sit-down': {
      if (session.off) return log('refused', 'The suit is off.');
      if (action === 'sit-down') return log('done', 'Sitting preview started.');
      const why = !config.legs.length ? ' There is no leg module.' : session.cords === 'let-go' ? ' The cords are let go and give no help.'
        : session.cords === 'steady' ? ' The slides are at Steady, not Rise.' : '';
      return log('done', `Standing preview started.${why}`, { ...session, stands: session.stands + 1 });
    }
    case 'pull-tabs': {
      if (session.cords === 'let-go') return log('refused', 'The cords are already let go.');
      const letGo = alerts.find(item => item.id === 'let-go');
      return log('done', `${config.legs.length === 2 ? 'Both tabs pulled: the cords let go' : 'The tab pulled: the cord lets go'} at once.${powered ? ' The arms are not stopped by it.' : ''}`, letGo ? raise({ ...session, cords: 'let-go' }, letGo) : { ...session, cords: 'let-go' });
    }
    case 'steady': {
      if (session.cords === 'let-go') return log('refused', 'The cords are let go: hook them back on first.');
      const to: CordsAre = session.cords === 'steady' ? 'rise' : 'steady';
      return log('done', to === 'steady' ? 'Slides to Steady: the short band takes over for standing still.' : 'Slides to Rise: the cords help in standing up and sitting down.', { ...session, cords: to });
    }
    case 'hook-on': {
      if (session.off) return log('refused', 'Put the suit back on first.');
      if (session.cords !== 'let-go' && !isOpen('breakaway')) return log('refused', 'The cords are hooked on.');
      return log('done', 'Cords hooked back on, seated with the legs stretched out.', close({ ...session, cords: 'rise' }, HOOKED_ON_CLOSES));
    }
    case 'record-repair': {
      if (!alert) return log('refused', 'Pick the alert the repair is for.');
      if (!isOpen(alert.id)) return log('refused', `${alert.name} is not happening, so there is nothing to record.`);
      if (alert.hookedOnCloses) return log('refused', 'This closes when the cord is hooked back on, not by a repair.');
      return log('done', `Repair recorded: ${alert.name[0]!.toLowerCase()}${alert.name.slice(1)} is cleared.`, { ...close(session, [alert.id]), repairs: [...session.repairs, { atS: nowS, alertId: alert.id, name: alert.name }] });
    }
    case 'sign-off': {
      if (session.open.length) return log('refused', `Clear the open alerts first: ${session.open.map(item => alerts.find(a => a.id === item.alertId)?.name.toLowerCase() ?? item.alertId).join(', ')}.`);
      return log('done', 'Fit signed off.', { ...session, signOffs: [...session.signOffs, { atS: nowS, text: 'Fit signed off' }] });
    }
    case 'set-limit': {
      const next = { ...session.limits };
      for (const key of ['shoulderDeg', 'elbowDeg'] as const) {
        const value = limits?.[key];
        if (value !== undefined) next[key] = Math.round(Math.min(LIMIT_RANGE[key][1], Math.max(LIMIT_RANGE[key][0], value)));
      }
      return log('done', `Limits set for every arm: the shoulder raised to ${next.shoulderDeg}°, the elbow bent to ${next.elbowDeg}°.`, { ...session, limits: next });
    }
  }
}

/* ---- What the suit shows ---- */

export const openAlerts = (session: Pick<Session, 'open'>, alerts: readonly SuitAlert[]): SuitAlert[] =>
  session.open.map(item => alerts.find(alert => alert.id === item.alertId)).filter((alert): alert is SuitAlert => Boolean(alert));

export interface Light { colour: 'red' | 'yellow' | 'green'; flashHz: number | null; pulses: number; severity: Severity | null; words: string }
/** The monitor's one light and buzzer: the worst open alert's, or red and steady while stopped, else green and steady. A
 * stopped suit shows its stop over a lesser alert, whose yellow would say it still helps. */
export function lightOf(session: Session, alerts: readonly SuitAlert[]): Light {
  const worst = worstAlert(openAlerts(session, alerts));
  if (worst && (worst.severity === 'stop' || !session.stopped)) {
    const { light, pulses } = SEVERITY[worst.severity];
    return { ...light, pulses, severity: worst.severity, words: `${light.colour === 'red' ? 'Red' : 'Yellow'}, ${light.flashHz ? 'flashing' : 'steady'}; ${pulses} buzz${pulses === 1 ? '' : 'es'}` };
  }
  return session.stopped ? { colour: 'red', flashHz: null, pulses: 1, severity: null, words: 'Red, steady; one buzz' } : { colour: 'green', flashHz: null, pulses: 0, severity: null, words: 'Green, steady; no buzz' };
}

/** What stopped the suit, in a sentence, or null while it runs. */
export function stoppedBy(session: Session, alerts: readonly SuitAlert[]): string | null {
  const s = session.stopped;
  if (!s) return null;
  if (s.by === 'alert' || s.by === 'power') return `Stopped by an alert: ${alerts.find(alert => alert.id === s.alertId)?.name.toLowerCase() ?? 'a fault'}.`;
  return `Stopped by ${stopName(s.by)}.`;
}

/** What to do next, in a sentence. */
export function nextStep(session: Session, alerts: readonly SuitAlert[], nowS: number): string {
  const { config } = session, both = config.arms.length === 2;
  if (session.off) return 'Put it back on to use it again.';
  if (!isPowered(config)) return session.cords === 'let-go' ? 'Hook the cords back on, seated with the legs stretched out.' : `Stand up, or pull a tab to let ${config.legs.length === 2 ? 'a cord' : 'the cord'} go.`;
  if (session.pushing) return `Keep pushing: after ${SENSING.stallS} s every arm stops.`;
  if (!session.stopped) return session.motion.kind === 'still' && session.motion.arm === AT_THE_SIDE ? 'Lift, or press the stop at any time.' : 'Press the stop at any time.';
  const phase = phaseAt(session, nowS);
  if (phase !== 'down') return `Hold the arm${both ? 's' : ''} under the elbow${both ? 's' : ''} until ${both ? 'they are' : 'it is'} down, then reset the stop. Restart takes two steps.`;
  if (openAlerts(session, alerts).some(alert => alert.severity === 'stop')) return 'A technician puts the fault right and records the repair; then reset the stop and restart.';
  if (session.cablesFree) return 'Put it back on, then reset the stop and restart.';
  return session.stopped.reset ? 'Press Restart.' : 'Reset the stop, then Restart.';
}

export interface Overview { hours: number; lifts: number; stands: number; alerts: AlertLine[]; open: number; repairs: RepairLine[]; signOffs: Session['signOffs'] }
export function overviewOf(session: Session, nowS: number): Overview {
  const now = counted(settled(session, nowS), nowS);
  return { hours: HISTORY.hours + now.usedS / 3600, lifts: HISTORY.lifts + now.lifts, stands: now.stands, alerts: now.alerts, open: now.open.length, repairs: now.repairs, signOffs: now.signOffs };
}
