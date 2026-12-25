/* What the hip assist's controller does, step by step: which mode it is in, what pull it asks of each cable, and what it
 * does when something goes wrong. The same code runs every simulation of the suit, so a drill shows what the controller
 * would do, not a picture of it.
 *
 * It reads what the suit's own sensors would read: the chest unit's tilt and turn rate (the trunk), each knee's bend
 * from the shank and thigh units, whether the hips are on the seat (from the thigh units), each cable's load cell, the
 * drives' temperature, the battery and the overseer's link. The wearer stands up by leaning forward and then lifting
 * the chest; that lift, the trunk turning back after a lean, is what starts the full pull. See docs/hips-assist-standard.md. */

const DEG = Math.PI / 180;

export type Mode = 'seated' | 'armed' | 'rising' | 'standing' | 'catching' | 'sitting' | 'lowering' | 'stopped' | 'fault' | 'fall';
export type FaultId = 'over-tension' | 'cable-slack' | 'sensor-disagree' | 'motor-hot' | 'battery-low' | 'strap-slip' | 'link-lost' | 'fall';
export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];
export type Pair = [left: number, right: number];

/** The pulls the controller works with, set for one wearer by the design and the clinician. */
export interface Settings {
  /** The most it pulls while standing up, N a cable: the clinician's setting, no more than the design's. */
  maxN: number;
  /** While standing, to keep the cables taut so a catch starts at once; and while seated, so the cables never go slack. */
  holdN: number; transparentN: number;
  /** The most it pulls to catch a knee that gives way. */
  catchN: number;
  /** How fast the pull may rise, N/s, for standing up and for a catch. */
  slewNps: number; catchSlewNps: number;
  /** Over this, or this far over what it asked for, it cuts the power at once. */
  cutN: number;
}

/** What the sensors read at a moment. */
export interface Reading {
  t: number;
  /** The trunk's forward tilt from upright and its turn rate, rad and rad/s, from the chest unit. */
  trunk: number; trunkRate: number;
  /** Each knee's bend from straight and its rate, from the shank and thigh units. */
  knee: Pair; kneeRate: Pair;
  /** Each knee's bend as the cable's length says, from the drive's encoder: it should agree with the units. */
  kneeByCable: Pair;
  hipsOnSeat: boolean;
  /** Each cable's load cell, N. */
  tension: Pair;
  motorC: number;
  /** The share of the battery left, 0 to 1. */
  battery: number;
  /** Whether the overseer's tablet is in touch. */
  link: boolean;
  /** How far the cables' length standing has moved from where it was fitted, mm: a strap slipping. */
  driftMm: number;
  /** The wearer's or the overseer's Stop, and the overseer's power-off, pressed at this step. */
  stop: boolean; powerOff: boolean;
  /** Resume held after a stop, by the wearer or the overseer; and a technician's sign-off that a fault is repaired and the
   * self-test passed. */
  resume?: boolean; repaired?: boolean;
}

export interface ControlEvent { t: number; kind: 'mode' | 'fault' | 'warning' | 'stop' | 'power-off'; text: string; mode: Mode; fault?: FaultId }

export interface ControlState {
  mode: Mode;
  /** When it entered the mode, s. */
  since: number;
  /** The pull it is asking each drive for, after the rate limit, N; and the most it asked lately, falling no faster than
   * the drive's pull can, which is what a cord's pull is judged too high against. */
  command: Pair;
  recent: Pair;
  /** Whether the drives have power; off after a stop, a power-off, a fall or a fault that cuts it. */
  powered: boolean;
  /** The deepest lean since leaning forward to stand. */
  lean: number;
  /** Seated with the trunk back near upright since the last movement: only then does a lean ready it again. */
  settled: boolean;
  fault: FaultId | null;
  warnings: FaultId[];
  /** How long each watched condition has held, s. */
  held: Partial<Record<string, number>>;
  log: ControlEvent[];
}

/* ---- The rules, each with the number it turns on ---- */

/** Leaning forward this far while seated readies it; back under ARM_OFF it stands down. */
export const ARM_LEAN = 15 * DEG, ARM_OFF = 10 * DEG;
/** A chest lift: after a lean of at least this, the trunk turning back at least this fast. */
export const LIFT_LEAN = 20 * DEG, LIFT_RATE = 10 * DEG;
/** While readied, the pull grows with the lean and is whole by this lean: the hips work hardest braking and lifting the
 * leaning trunk, before the hips leave the seat. */
export const LEAN_FULL = 35 * DEG;
/** If the hips are still on the seat this long after a chest lift, it was a stretch, not a rise: it stands down. */
export const CONFIRM_S = 0.6;
/** The standing-up pull follows the knee: none past straight, the whole of it from this bend on (Schmidt et al. 2017). */
export const LAW_FROM = 5 * DEG, LAW_FULL = 75 * DEG;
/** Standing: the knees within this of straight and this still. */
export const STRAIGHT = 8 * DEG, STILL = 20 * DEG;
/** A knee giving way: bending past this, this fast, while the trunk is upright. */
export const GIVE_BEND = 6 * DEG, GIVE_RATE = 35 * DEG, UPRIGHT = 20 * DEG;
/** The catch reaches its whole pull at this bend. */
export const CATCH_FULL = 25 * DEG;
/** A catch that cannot bring the knee back by this bend, or in this time, lowers the wearer instead. */
export const CATCH_LOST = 50 * DEG, CATCH_S = 3;
/** Sitting down starts with a cue: leaning the chest forward this far, knees straight, for this long. Bending the knees
 * without it is a knee giving way. If the knees have not bent this long after the cue, it goes back to standing. */
export const SIT_LEAN = 12 * DEG, SIT_HOLD_S = 0.3, SIT_WAIT_S = 2;
/** Lowering after a Stop or a fault takes at most this long before the power goes off. */
export const LOWER_S = 4;
/** After a Stop, the pull comes down at this rate before the drives' power goes off. */
export const STOP_NPS = 1500;
/** A fall: the trunk turning this fast, or tipped this far back or forward, when the hips are off the seat. */
export const FALL_RATE = 150 * DEG, FALL_BACK = -15 * DEG, FALL_FORWARD = 75 * DEG;
/** A cable that carries under this share of what was asked, for this long, has slipped or broken. */
export const SLACK_SHARE = 0.3, SLACK_S = 0.06, SLACK_FROM_N = 100;
/** The knee's bend by the cable and by the units disagreeing by this, this long. */
export const DISAGREE = 15 * DEG, DISAGREE_S = 0.2;
/** Too hot to start another rise; and the warning before. */
export const HOT_C = 80, WARM_C = 70;
/** Too little battery to start another rise (what is left is kept for one sit-down); and the warning before. */
export const EMPTY = 0.05, LOW = 0.2;
/** A strap that has slipped this far no longer holds the cable where it was fitted. */
export const SLIP_MM = 30;
/** Over-tension is acted on once it has held this long, s: one step of the controller. A cord pulling this much more than
 * it was lately asked, N, is over-tension too; what it was asked is taken as falling no faster than this, N/s, as the
 * drive's pull lags a falling ask. */
const CUT_S = 0.02, OVER_N = 150, RECENT_FALL_NPS = 2000;

export const MODE_NAMES: Readonly<Record<Mode, string>> = {
  seated: 'Seated', armed: 'Ready', rising: 'Standing up', standing: 'Standing', catching: 'Catching a knee', sitting: 'Sitting down',
  lowering: 'Lowering to the seat', stopped: 'Stopped', fault: 'Fault', fall: 'Fall',
};

/** The standing-up pull at a knee bend; or, lowering after a Stop or a fault, the catch's pull, the most it may give. */
export function lawN(settings: Settings, knee: number, most = settings.maxN): number {
  const share = Math.min(1, Math.max(0, (knee - LAW_FROM) / (LAW_FULL - LAW_FROM)));
  return settings.transparentN + (most - settings.transparentN) * share;
}

export function startState(t = 0): ControlState {
  return { mode: 'seated', since: t, command: [0, 0], recent: [0, 0], powered: true, lean: 0, settled: true, fault: null, warnings: [], held: {}, log: [] };
}

const MOVING: readonly Mode[] = ['rising', 'catching', 'sitting', 'armed'];

/** One step of the controller, `dt` seconds after the last. */
export function step(state: ControlState, r: Reading, settings: Settings, dt: number): ControlState {
  const s: ControlState = { ...state, command: [...state.command] as Pair, held: { ...state.held }, log: [...state.log], warnings: [...state.warnings] };
  const to = (mode: Mode, text: string, extra: Partial<ControlEvent> = {}) => {
    if (s.mode === mode) return;
    s.mode = mode; s.since = r.t;
    if (mode === 'seated') s.settled = false;
    // What each mode watches for starts afresh in it.
    delete s.held.cue; delete s.held.caught;
    s.log.push({ t: r.t, kind: 'mode', text, mode, ...extra });
  };
  const hold = (key: string, condition: boolean) => { s.held[key] = condition ? (s.held[key] ?? 0) + dt : 0; return s.held[key]!; };
  const cut = (kind: 'power-off' | 'fault', text: string, fault?: FaultId) => {
    s.powered = false; s.command = [0, 0];
    if (fault) s.fault = fault;
    s.log.push({ t: r.t, kind, text, mode: fault ? 'fault' : 'stopped', ...(fault ? { fault } : {}) });
    s.mode = fault ? 'fault' : 'stopped'; s.since = r.t;
  };
  const knee = Math.max(r.knee[0], r.knee[1]), kneeRate = Math.max(r.kneeRate[0], r.kneeRate[1]);

  // Cutting the power comes first, from any mode: the overseer's power-off, and a cable pulling harder than it may.
  if (r.powerOff && s.powered) { cut('power-off', 'Power off: the drives lose power and their clutches let the cables run free.'); return s; }
  const over = SIDES.some(i => r.tension[i] > settings.cutN || r.tension[i] > state.recent[i] + OVER_N);
  if (s.powered && hold('over', over) >= CUT_S) { cut('fault', 'Too much pull: the power is cut at once.', 'over-tension'); return s; }
  if (!s.powered || s.mode === 'stopped' || s.mode === 'fault' || s.mode === 'fall') {
    s.command = SIDES.map(i => Math.max(0, state.command[i] - STOP_NPS * dt)) as Pair;
    if ((s.mode === 'stopped' || s.mode === 'fault') && s.powered && s.command.every(n => n === 0)) s.powered = false;
    // Starting again: after a stop, Resume; after a fault or a fall, only once a technician has signed off the repair.
    const still = r.hipsOnSeat || Math.max(r.knee[0], r.knee[1]) < STRAIGHT;
    const may = s.mode === 'stopped' ? r.resume : r.repaired;
    if (may && still) {
      s.powered = true; s.fault = null; s.held = {};
      s.mode = r.hipsOnSeat ? 'seated' : 'standing'; s.since = r.t;
      s.log.push({ t: r.t, kind: 'mode', text: r.hipsOnSeat ? 'Resumed, seated.' : 'Resumed, standing.', mode: s.mode });
    }
    return s;
  }

  // A fall: let go, never hold the wearer to the suit.
  if (!r.hipsOnSeat && (Math.abs(r.trunkRate) > FALL_RATE || r.trunk < FALL_BACK || r.trunk > FALL_FORWARD)) {
    s.fault = 'fall';
    s.log.push({ t: r.t, kind: 'fault', text: 'A fall: the cables are let go and the overseer is called.', mode: 'fall', fault: 'fall' });
    s.mode = 'fall'; s.since = r.t;
    s.command = SIDES.map(i => Math.max(0, state.command[i] - STOP_NPS * 2 * dt)) as Pair;
    return s;
  }

  if (r.stop) {
    s.log.push({ t: r.t, kind: 'stop', text: 'Stop pressed.', mode: s.mode });
    if (MOVING.includes(s.mode) && s.mode !== 'armed' && !r.hipsOnSeat) to('lowering', 'Stop: it stops lifting and lowers the wearer to the seat.');
    else to('stopped', 'Stop: the pull comes down and the drives’ power goes off.');
  }

  // Faults it watches all the time. One that leaves the wearer mid-movement lowers them first.
  const fault = (id: FaultId, text: string) => {
    if (s.fault) return;
    s.fault = id;
    s.log.push({ t: r.t, kind: 'fault', text, mode: s.mode, fault: id });
    if (!r.hipsOnSeat && s.mode !== 'standing') to('lowering', 'Lowering to the seat after a fault.', { fault: id });
    else to('fault', 'Fault: no more rises until it is put right.', { fault: id });
  };
  const warn = (id: FaultId, on: boolean, text: string) => {
    const had = s.warnings.includes(id);
    if (on && !had) { s.warnings.push(id); s.log.push({ t: r.t, kind: 'warning', text, mode: s.mode, fault: id }); }
    if (!on && had) s.warnings = s.warnings.filter(w => w !== id);
  };
  if (hold('slack', SIDES.some(i => state.command[i] > SLACK_FROM_N && r.tension[i] < SLACK_SHARE * state.command[i])) >= SLACK_S) fault('cable-slack', 'A cable has gone slack under pull: slipped, cut or come off its pulley.');
  if (hold('disagree', SIDES.some(i => Math.abs(r.knee[i] - r.kneeByCable[i]) > DISAGREE)) >= DISAGREE_S) fault('sensor-disagree', 'The knee units and the cable disagree about the knee’s bend.');
  if (r.motorC >= HOT_C && !['rising', 'catching', 'sitting', 'lowering'].includes(s.mode)) fault('motor-hot', 'A drive is too hot to start another rise.');
  if (r.battery <= EMPTY && !['rising', 'catching', 'sitting', 'lowering'].includes(s.mode)) fault('battery-low', 'The battery is down to its reserve for one sit-down.');
  if (r.driftMm >= SLIP_MM && (s.mode === 'seated' || s.mode === 'standing')) fault('strap-slip', 'A strap has slipped: the cable no longer sits where it was fitted.');
  warn('motor-hot', r.motorC >= WARM_C && r.motorC < HOT_C, 'A drive is warm: rest before the next rise.');
  warn('battery-low', r.battery <= LOW && r.battery > EMPTY, 'The battery is low: charge it soon.');
  warn('link-lost', !r.link, 'The overseer’s tablet is out of touch.');

  // The movements.
  const law = (i: Side) => lawN(settings, r.knee[i]);
  const leaning = Math.min(1, Math.max(0, (r.trunk - ARM_LEAN) / (LEAN_FULL - ARM_LEAN)));
  let target: Pair = [settings.transparentN, settings.transparentN], fast = false;
  switch (s.mode) {
    case 'seated':
      // Sitting down ends leaning forward: the trunk must come back before a lean means standing up again.
      if (r.trunk < ARM_OFF) s.settled = true;
      // Just sat down and still leaning, the hips lift the chest back: the pull follows the lean until it is upright.
      if (!s.settled) target = SIDES.map(i => leaning * law(i)) as Pair;
      if (!s.fault && s.settled && r.trunk > ARM_LEAN) { s.lean = r.trunk; to('armed', 'Leaning forward: ready to help stand up.'); }
      break;
    case 'armed':
      s.lean = Math.max(s.lean, r.trunk);
      target = SIDES.map(i => leaning * law(i)) as Pair;
      if (r.trunk < ARM_OFF) to('seated', 'Sitting back: standing down.');
      else if (s.lean >= LIFT_LEAN && r.trunkRate < -LIFT_RATE) { to('rising', 'Chest lifted: helping to stand up.'); target = SIDES.map(i => law(i)) as Pair; }
      break;
    case 'rising':
      // Until the hips leave the seat the pull still follows the lean, so a stretch that sits back eases off with it.
      target = SIDES.map(i => (r.hipsOnSeat ? leaning : 1) * law(i)) as Pair;
      if (r.hipsOnSeat && r.t - s.since > CONFIRM_S) to('seated', 'The hips stayed on the seat: it was a stretch, not a rise.');
      else if (knee < STRAIGHT && Math.abs(kneeRate) < STILL) to('standing', 'Standing.');
      break;
    case 'standing':
      target = [settings.holdN, settings.holdN];
      if (knee > GIVE_BEND && kneeRate > GIVE_RATE && r.trunk < UPRIGHT) { to('catching', 'A knee is giving way: catching it.'); fast = true; }
      else if (hold('cue', r.trunk > SIT_LEAN && knee < GIVE_BEND) >= SIT_HOLD_S) to('sitting', 'Leaning to sit: helping to sit down slowly.');
      break;
    case 'catching': {
      fast = true;
      target = SIDES.map(i => settings.holdN + (settings.catchN - settings.holdN) * Math.min(1, Math.max(0, (r.knee[i] - LAW_FROM) / (CATCH_FULL - LAW_FROM)))) as Pair;
      if (hold('caught', knee < STRAIGHT && Math.abs(kneeRate) < STILL) > 0.3) to('standing', 'The knee is straight again: standing.');
      else if (knee > CATCH_LOST || r.t - s.since > CATCH_S) to('lowering', 'The knee cannot be brought back: lowering to the seat.');
      break;
    }
    case 'sitting':
      // The standing-up pull, all the way down: lowering takes the knees as much as rising does.
      target = SIDES.map(i => Math.max(settings.holdN, law(i))) as Pair;
      if (r.hipsOnSeat) to('seated', 'Seated.');
      else if (knee < GIVE_BEND && r.trunk < SIT_LEAN && r.t - s.since > SIT_WAIT_S) to('standing', 'Not sitting after all: standing.');
      break;
    case 'lowering':
      // A stop part way up leaves the wearer where they cannot hold themselves: it lowers them with all it may give, then,
      // seated, helps lift the chest back before the power goes off.
      target = SIDES.map(i => (r.hipsOnSeat ? leaning : 1) * lawN(settings, r.knee[i], settings.catchN)) as Pair;
      // Lowered for a fault, it stays in the fault, which only a technician's repair clears.
      if ((r.hipsOnSeat && r.trunk < ARM_OFF) || r.t - s.since > LOWER_S) {
        if (s.fault) to('fault', 'Seated after lowering: the drives’ power goes off until the fault is repaired.', { fault: s.fault });
        else to('stopped', 'Seated after lowering: the drives’ power goes off.');
      }
      break;
  }
  // A Stop or a fault met in this step has changed the mode behind the switch's back.
  const ended = (['stopped', 'fault'] as Mode[]).includes(s.mode);
  if (ended) target = [0, 0];
  const rate = (fast ? settings.catchSlewNps : settings.slewNps) * dt;
  s.command = SIDES.map(i => {
    const down = ended ? STOP_NPS * dt : rate;
    return Math.min(state.command[i] + rate, Math.max(state.command[i] - down, target[i]));
  }) as Pair;
  s.recent = SIDES.map(i => Math.max(s.command[i], state.recent[i] - RECENT_FALL_NPS * dt)) as Pair;
  return s;
}
