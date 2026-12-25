/* The hip assist worn and working: a movement of the lifelike body (rise.ts) with the controller (control.ts) reading the
 * suit's sensors at 100 steps a second, the drives pulling as it asks, and what that leaves the wearer's own muscles to do.
 * A knee giving way is the one movement worked forward from the forces, since what happens then depends on the pull.
 *
 * Every scenario here is simulated. Nothing is random and nothing reads the clock. See docs/hips-assist-standard.md. */
import { lawN, startState, step, type ControlEvent, type ControlState, type Mode, type Pair, type Reading, type Settings } from './control';
import { G, riseTilts, type Move, type MoveSample, type RisePlan, type SideBody } from './rise';

const DEG = Math.PI / 180;
export const STEP_S = 0.01;

/** How far behind the hip and in front of the knee each cable runs, m: its lever about each joint. */
export interface Levers { hip: number; knee: number }

/** The wearer's own strength: what each joint can give, N·m a leg. */
export interface Strength { knee: number; hip: number }

/** The drive's response: the pull follows what is asked with this lag, s, the bandwidth the Myosuit's drive has
 * (3.5 Hz; Schmidt et al. 2017). With the power off, the clutch lets the cable run free within a step. */
export const DRIVE_LAG_S = 1 / (2 * Math.PI * 3.5);

/** A fault or a press put into a scenario at a time. */
export type Injection =
  | { at: number; kind: 'stop' | 'power-off' | 'resume' | 'repaired' }
  | { at: number; kind: 'cable-slack'; side: 0 | 1 }
  | { at: number; kind: 'over-tension'; side: 0 | 1 }
  | { at: number; kind: 'sensor-disagree'; side: 0 | 1 }
  | { at: number; kind: 'motor-hot' | 'battery-low' | 'link-lost' | 'strap-slip' };

export interface Frame {
  t: number;
  sample: MoveSample;
  mode: Mode;
  command: Pair; tension: Pair;
  powered: boolean;
  /** The moment the cables give each joint, N·m a leg, and the share of each joint's own strength the wearer still uses. */
  assist: { knee: number; hip: number };
  effort: { knee: number; hip: number };
  fault: string | null;
  warnings: string[];
}

export interface Run { frames: Frame[]; log: ControlEvent[]; state: ControlState }

/** Whether a fault put into a scenario is there at a moment: from when it was put in until a technician's repair after it. */
const present = (f: Injection, t: number, all: readonly Injection[]): boolean => f.at <= t && !all.some(r => r.kind === 'repaired' && r.at > f.at && r.at <= t);

/** The sensors' readings of a moment of the body, with whatever a scenario has put wrong. */
function readingOf(sample: MoveSample, tension: Pair, t: number, faults: Injection[], press: Pick<Reading, 'stop' | 'powerOff' | 'resume' | 'repaired'>): Reading {
  const knee: Pair = [sample.knee, sample.knee], cable: Pair = [sample.knee, sample.knee];
  const reading: Reading = {
    t, trunk: sample.trunk, trunkRate: sample.trunkRate, knee, kneeRate: [sample.kneeRate, sample.kneeRate], kneeByCable: cable,
    hipsOnSeat: sample.seated, tension, motorC: 35, battery: 0.8, link: true, driftMm: 0, ...press,
  };
  for (const f of faults) {
    if (!present(f, t, faults)) continue;
    if (f.kind === 'sensor-disagree') reading.kneeByCable[f.side] = sample.knee + 25 * DEG;
    if (f.kind === 'motor-hot') reading.motorC = 85;
    if (f.kind === 'battery-low') reading.battery = 0.04;
    if (f.kind === 'link-lost') reading.link = false;
    if (f.kind === 'strap-slip') reading.driftMm = 35;
  }
  return reading;
}

/** A movement with the suit on, the controller deciding the pull at every step. */
export function simulate(move: Move, settings: Settings, levers: Levers, strength: Strength, injections: Injection[] = [], from?: ControlState): Run {
  let state = from ?? startState(0);
  let tension: Pair = [settings.transparentN, settings.transparentN];
  const frames: Frame[] = [];
  for (const sample of move.samples) {
    const t = sample.t;
    const pressed = (kind: Injection['kind']) => injections.some(i => i.kind === kind && Math.abs(i.at - t) < STEP_S / 2);
    const press = { stop: pressed('stop'), powerOff: pressed('power-off'), resume: pressed('resume'), repaired: pressed('repaired') };
    // A slipped cable carries nothing; a jammed drum pulls far past what is asked.
    const sensed: Pair = [...tension];
    for (const f of injections) {
      if (!present(f, t, injections)) continue;
      if (f.kind === 'cable-slack') sensed[f.side] = 0;
      if (f.kind === 'over-tension' && t - f.at < 0.1) sensed[f.side] = settings.cutN + 50;
    }
    state = step(state, readingOf(sample, sensed, t, injections, press), settings, STEP_S);
    // The drive follows the command with its lag; unpowered, the clutch is open and the cable runs free.
    tension = state.powered ? tension.map((n, i) => n + (state.command[i]! - n) * Math.min(1, STEP_S / DRIVE_LAG_S)) as Pair : [0, 0];
    const pull = Math.min(sensed[0], sensed[1]);
    const assist = { knee: pull * levers.knee, hip: pull * levers.hip };
    frames.push({
      t, sample, mode: state.mode, command: state.command, tension: sensed, powered: state.powered, assist,
      effort: { knee: (sample.kneeMoment - assist.knee) / strength.knee, hip: (sample.hipMoment - assist.hip) / strength.hip },
      fault: state.fault, warnings: state.warnings,
    });
  }
  return { frames, log: state.log, state };
}

/** The most of a joint's own strength the wearer uses at any moment of a run. */
export const peakEffort = (run: Run, joint: 'knee' | 'hip'): number => Math.max(...run.frames.map(f => f.effort[joint]));

/* ---- A knee giving way ---- */

/** How the knee giving way is simulated: the wearer standing, then the knee extensors' moment falling to nothing for this
 * long before coming back over this long, as when a weak or painful knee gives way (a buckle). */
export const GIVE_WAY_S = 0.3, RECOVER_S = 0.25, GIVE_FROM_S = 0.2;
/** The wearer's reflexes hold the hips and ankles near standing with this stiffness and damping, N·m/rad and N·m·s/rad a leg. */
const HOLD_K = 120, HOLD_B = 12;
/** The bend at which the knees are taken as gone: the wearer drops. */
export const DROP_BEND = 60 * DEG;

export interface Buckle {
  /** Knee bend at each step, rad, with the pull and the mode. */
  frames: { t: number; knee: number; tension: number; mode: Mode }[];
  deepest: number;
  dropped: boolean;
  recovered: boolean;
}

/** A knee giving way while standing, with the suit worn or not. The body squats straight down, the shank and the thigh
 * turning by half the knee's bend each, the trunk upright; its motion is worked forward from the forces on it (Lagrange's
 * equation for the one bend, by fourth-order Runge-Kutta at 1 kHz). */
export function giveWay(body: SideBody, plan: RisePlan, settings: Settings | null, levers: Levers, strength: Strength): Buckle {
  const s = body.segments, standing = riseTilts(body, plan, plan.duration);
  const up = (a: number): [number, number] => [Math.sin(a), Math.cos(a)];
  // Heights and their slopes along the bend, for the potential energy and the mass the bend moves.
  const shape = (q: number) => {
    const sa = s.shank.restAngle + standing.shank + q / 2, ta = s.thigh.restAngle + standing.thigh - q / 2;
    const knee = [body.ankle[0] + s.shank.length * up(sa)[0], body.ankle[1] + s.shank.length * up(sa)[1]];
    const hip = [knee[0]! + s.thigh.length * up(ta)[0], knee[1]! + s.thigh.length * up(ta)[1]];
    const shankC = s.shank.along * up(sa)[1], thighC = knee[1]! + s.thigh.along * up(ta)[1];
    return { heights: [body.ankle[1] + shankC, thighC, hip[1]!, hip[1]!], hipX: hip[0]! };
  };
  const masses = [s.shank.massKg, s.thigh.massKg, s.pelvis.massKg, s.trunk.massKg];
  const potential = (q: number) => shape(q).heights.reduce((sum, z, i) => sum + masses[i]! * G * z, 0);
  const inertia = (q: number) => {
    const h = 1e-4, a = shape(q - h), b = shape(q + h);
    const vertical = a.heights.reduce((sum, z, i) => sum + masses[i]! * ((b.heights[i]! - z) / (2 * h)) ** 2, 0);
    // The pelvis and the trunk also move forward and back with the hip; the shank and the thigh turn by half the bend.
    const across = (masses[2]! + masses[3]!) * ((b.hipX - a.hipX) / (2 * h)) ** 2;
    return vertical + across + (s.shank.inertia + s.thigh.inertia) / 4;
  };
  // Gravity's push to bend further, N·m on the bend; what the knee extensors hold standing keeps the bend still at none.
  const gravity = (q: number) => -(potential(q + 1e-5) - potential(q - 1e-5)) / 2e-5;
  const holding = Math.max(0, gravity(0) / 2);
  // Standing, the knee holds what it must; then it gives nothing for the give-way; then the wearer pushes with all the
  // strength they have, coming back over the recovery time.
  const kneeMuscle = (t: number, q: number, rate: number) => {
    if (t < GIVE_FROM_S) return Math.min(strength.knee, Math.max(0, holding + HOLD_K * q + HOLD_B * rate));
    return t < GIVE_FROM_S + GIVE_WAY_S ? 0 : strength.knee * Math.min(1, (t - GIVE_FROM_S - GIVE_WAY_S) / RECOVER_S);
  };
  let state = settings ? startState(0) : null;
  if (state) state = { ...state, mode: 'standing', command: [settings!.holdN, settings!.holdN], recent: [settings!.holdN, settings!.holdN] };
  let tension = settings ? settings.holdN : 0;
  let q = 0, v = 0, deepest = 0, dropped = false;
  const frames: Buckle['frames'] = [];
  const accel = (t: number, qq: number, vv: number, pull: number) => {
    const torque = gravity(qq) - 2 * kneeMuscle(t, qq, vv) - 2 * pull * levers.knee - pull * levers.hip
      // The hips and the ankles are held near standing by the wearer; each turns by half the bend.
      - (HOLD_K * qq / 2 + HOLD_B * vv / 2);
    const h = 1e-4;
    return (torque - 0.5 * (inertia(qq + h) - inertia(qq - h)) / (2 * h) * vv * vv) / inertia(qq);
  };
  for (let k = 0; k <= 2000; k++) {
    const t = k / 1000;
    if (settings && state && k % 10 === 0) {
      const reading: Reading = { t, trunk: s.trunk.restAngle, trunkRate: 0, knee: [q, q], kneeRate: [v, v], kneeByCable: [q, q], hipsOnSeat: false, tension: [tension, tension], motorC: 35, battery: 0.8, link: true, driftMm: 0, stop: false, powerOff: false };
      state = step(state, reading, settings, STEP_S);
    }
    if (settings && state) tension = state.powered ? tension + (state.command[0] - tension) * Math.min(1, 1e-3 / DRIVE_LAG_S) : 0;
    if (k % 10 === 0) frames.push({ t, knee: q, tension, mode: state?.mode ?? 'standing' });
    const dt = 1e-3, pull = tension;
    const k1v = accel(t, q, v, pull), k1q = v;
    const k2v = accel(t + dt / 2, q + k1q * dt / 2, v + k1v * dt / 2, pull), k2q = v + k1v * dt / 2;
    const k3v = accel(t + dt / 2, q + k2q * dt / 2, v + k2v * dt / 2, pull), k3q = v + k2v * dt / 2;
    const k4v = accel(t + dt, q + k3q * dt, v + k3v * dt, pull), k4q = v + k3v * dt;
    q += (k1q + 2 * k2q + 2 * k3q + k4q) * dt / 6;
    v += (k1v + 2 * k2v + 2 * k3v + k4v) * dt / 6;
    // The knee cannot straighten past standing.
    if (q < 0) { q = 0; v = Math.max(0, v); }
    deepest = Math.max(deepest, q);
    if (q > DROP_BEND) { dropped = true; frames.push({ t, knee: q, tension, mode: state?.mode ?? 'standing' }); break; }
  }
  return { frames, deepest, dropped, recovered: !dropped && q < 10 * DEG };
}

/** The pull the standing-up law asks at the seated knee bend: what the drive must give at the start of the rise. */
export const seatedPullN = (settings: Settings, move: Move): number => lawN(settings, move.samples[0]!.knee);
