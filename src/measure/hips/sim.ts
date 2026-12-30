/* The hip assist worn: a movement of the lifelike body (rise.ts) with the suit's elastic cords (suit.ts) stretching and
 * pulling as the body's bends lengthen their path, what that leaves the wearer's own muscles to do, and what the monitor
 * tells the overseer. A knee giving way is the one movement worked forward from the forces, since what happens then
 * depends on the cords' pull.
 *
 * Every scenario here is simulated. Nothing is random and nothing reads the clock. See docs/hips-assist-standard.md. */
import { G, LEGS, riseTilts, type Leg, type Move, type MoveSample, type RisePlan, type SideBody } from './rise';
import { SIDES, cordCount, cordsAtStart, fittedOf, cordsStep, lengthening, secondPull, watchAtStart, watchStep, type Alert, type Cords, type CordsNow, type CordState, type Event, type Pair } from './suit';

const DEG = Math.PI / 180;
export const STEP_S = 0.01;

/** The wearer's own strength: what each knee and each hip can give, N·m, the left first. The low back's is what standing up
 * the usual way asks of it without the suit, so its effort reads as the share of that load left to the back's own muscles. */
export interface Strength { knee: Pair; hip: Pair; back: number }
/** Each knee's and each hip's, the left first, and the low back's. */
export interface Joints { knee: Pair; hip: Pair; back: number }

export interface Frame {
  t: number;
  sample: MoveSample;
  tension: Pair; state: [CordState, CordState];
  /** The moment each cord gives its own leg's knee and hip, N·m, and both give the low back; and the share of each joint's
   * own strength the wearer still uses. */
  assist: Joints;
  effort: Joints;
  alerts: Alert[];
}

export interface Run { frames: Frame[]; alerts: Alert[]; cords: CordsNow }

/** The bends one leg's cord runs over at a sample, from standing: the low back's, and that leg's hip and knee. The knee and
 * the low back bending backward past straight leave the path as it is standing: the cord lies straight over them. */
export const bendsOf = (sample: MoveSample, leg: Leg) => ({ lumbar: Math.max(0, sample.lumbar), hip: sample.legs[leg].hip, knee: Math.max(0, sample.legs[leg].knee) });
/** Each cord's path lengthening at a sample, m: the left's over the left leg, the right's over the right. */
export const lengthsOf = (levers: Cords['levers'], sample: MoveSample): Pair => [lengthening(levers, bendsOf(sample, 0)), lengthening(levers, bendsOf(sample, 1))];

/** What a cord should pull at a path's lengthening as it was fitted, with its slide where it is, N: in Rise its long band
 * and any second band, in Steady its short band. */
export const fittedPull = (cords: Cords, length: number, steady: boolean): number => Math.max(cords.tidyN, steady
  ? cords.steadyStiffness * Math.max(0, length - cords.steadySlack)
  : cords.stiffness * Math.max(0, length - cords.slack) + secondPull(cords, length));

/** A movement with the suit on: the cords at each step, the moments they give and what is left to the wearer. */
export function simulate(move: Move, cords: Cords, strength: Strength, events: readonly Event[] = [], from?: CordsNow): Run {
  let now = from ?? cordsAtStart(), watch = watchAtStart();
  const frames: Frame[] = [];
  let battery = 0.8, link = true;
  for (const sample of move.samples) {
    const t = sample.t, length = lengthsOf(cords.levers, sample);
    now = cordsStep(now, cords, length, t, events);
    for (const e of events) if (Math.abs(e.at - t) <= 0.005) {
      if (e.kind === 'monitor-battery-low') battery = 0.05;
      if (e.kind === 'link-lost') link = false;
      if (e.kind === 'repaired') { battery = 0.8; link = true; }
    }
    // Each cord pulls on its own leg's hip and knee, and both on the low back.
    const pair = (f: (i: Leg) => number): Pair => [f(0), f(1)];
    const assist: Joints = { knee: pair(i => now.tension[i] * cords.levers.knee), hip: pair(i => now.tension[i] * cords.levers.hip), back: (now.tension[0] + now.tension[1]) * cords.levers.lumbar };
    const released: [boolean, boolean] = [now.state[0] === 'released', now.state[1] === 'released'];
    const open: [boolean, boolean] = [now.state[0] === 'open', now.state[1] === 'open'];
    const fitted = fittedOf(cords);
    const expected = SIDES.map(i => !fitted[i] || released[i] || open[i] ? 0 : fittedPull(cords, length[i], now.steady[i])) as Pair;
    const legs = sample.legs;
    watch = watchStep(watch, { t, trunk: sample.trunk, trunkRate: sample.trunkRate, knee: pair(i => legs[i].knee), kneeRate: pair(i => legs[i].kneeRate), feet: [legs[0].grounded, legs[1].grounded], hipsOnSeat: sample.seated,
      tension: now.tension, expected, late: now.slip, released, open, battery, link, repaired: events.some(e => e.kind === 'repaired' && Math.abs(e.at - t) <= 0.005) });
    frames.push({
      t, sample, tension: now.tension, state: now.state, assist,
      effort: {
        knee: pair(i => (legs[i].kneeMoment - assist.knee[i]) / strength.knee[i]), hip: pair(i => (legs[i].hipMoment - assist.hip[i]) / strength.hip[i]),
        back: (sample.lumbarMoment - assist.back) / strength.back,
      },
      alerts: watch.alerts,
    });
  }
  return { frames, alerts: watch.alerts, cords: now };
}

/** The most of a joint's own strength the wearer uses at any moment of a run: at either leg's knee or hip, or at one leg's. */
export const peakEffort = (run: Run, joint: 'knee' | 'hip' | 'back', leg?: Leg): number => Math.max(...run.frames.map(f => {
  const e = f.effort[joint];
  return typeof e === 'number' ? e : leg === undefined ? Math.max(...e) : e[leg];
}));
/** The most a cord pulls in a run, N. */
export const peakPull = (run: Run): number => Math.max(...run.frames.map(f => Math.max(f.tension[0], f.tension[1])));

/* ---- A knee giving way ---- */

/** How the knee giving way is simulated: the wearer standing, then the knee extensors' moment falling to nothing for this
 * long before coming back over this long, as when a weak or painful knee gives way (a buckle). */
export const GIVE_WAY_S = 0.3, RECOVER_S = 0.25, GIVE_FROM_S = 0.2;
/** The wearer's reflexes hold the hips and ankles near standing with this stiffness and damping, N·m/rad and N·m·s/rad a leg. */
const HOLD_K = 120, HOLD_B = 12;
/** The bend at which the knees are taken as gone: the wearer drops. */
export const DROP_BEND = 60 * DEG;

export interface Buckle {
  /** Knee bend at each step, rad, with each cord's pull. */
  frames: { t: number; knee: number; tension: number }[];
  deepest: number;
  dropped: boolean;
  recovered: boolean;
  /** Whether a breakaway link opened in the catch. */
  opened: boolean;
}

/** A knee giving way while standing, with the cords at a setting or without the suit. The body squats straight down, the
 * shank and the thigh turning by half the knee's bend each, the trunk upright; its motion is worked forward from the forces
 * on it (Lagrange's equation for the one bend, by fourth-order Runge-Kutta at 1 kHz). */
export function giveWay(body: SideBody, plan: RisePlan, cords: Cords | null, steady: boolean, strength: Strength): Buckle {
  const s = body.segments, standing = riseTilts(body, plan, plan.duration).legs[0];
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
  // Standing, each knee holds half of what they must; then both give nothing for the give-way; then the wearer pushes with
  // all the strength each knee has, coming back over the recovery time.
  const kneeMuscle = (t: number, q: number, rate: number) => LEGS.reduce((sum: number, i) => {
    if (t < GIVE_FROM_S) return sum + Math.min(strength.knee[i], Math.max(0, holding + HOLD_K * q + HOLD_B * rate));
    return sum + (t < GIVE_FROM_S + GIVE_WAY_S ? 0 : strength.knee[i] * Math.min(1, (t - GIVE_FROM_S - GIVE_WAY_S) / RECOVER_S));
  }, 0);
  const levers = cords?.levers ?? { lumbar: 0, hip: 0, knee: 0 };
  // Each cord pulls on the bend by its knee lever and half its hip lever; a suit for one leg has one cord to do it.
  const cordsOn = cords ? cordCount(cords) : 0;
  // The bend lengthens each cord by its knee lever and half its hip lever: the hip bends by half the knee's. Shortening,
  // the band pulls by its return share (suit.ts); past its limit the breakaway link opens and it pulls no more.
  const stiffness = cords ? steady ? cords.steadyStiffness : cords.stiffness : 0;
  const stretchAt = (q: number) => cords ? Math.max(0, levers.knee * q + levers.hip * q / 2 - (steady ? cords.steadySlack : cords.slack)) : 0;
  // In Rise a second band, if the cord has one, adds its pull once the path is longer than its tether.
  const bandsAt = (q: number) => !cords ? 0 : stiffness * stretchAt(q) + (steady ? 0 : secondPull(cords, levers.knee * q + levers.hip * q / 2));
  const pullAt = (q: number, rate: number) => !cords || opened ? 0 : stretchAt(q) > 0 ? bandsAt(q) * (rate < 0 ? cords.returnShare : 1) : cords.tidyN;
  let q = 0, v = 0, deepest = 0, dropped = false, opened = false;
  const frames: Buckle['frames'] = [];
  const accel = (t: number, qq: number, vv: number) => {
    const pull = pullAt(qq, vv);
    const torque = gravity(qq) - kneeMuscle(t, qq, vv) - cordsOn * pull * (levers.knee + levers.hip / 2)
      // The hips and the ankles are held near standing by the wearer; each turns by half the bend.
      - (HOLD_K * qq / 2 + HOLD_B * vv / 2);
    const h = 1e-4;
    return (torque - 0.5 * (inertia(qq + h) - inertia(qq - h)) / (2 * h) * vv * vv) / inertia(qq);
  };
  for (let k = 0; k <= 2000; k++) {
    const t = k / 1000;
    if (cords && bandsAt(q) > (steady ? cords.steadyBreakN : Math.min(cords.breakN, cords.steadyBreakN))) opened = true;
    if (k % 10 === 0) frames.push({ t, knee: q, tension: pullAt(q, v) });
    const dt = 1e-3;
    const k1v = accel(t, q, v), k1q = v;
    const k2v = accel(t + dt / 2, q + k1q * dt / 2, v + k1v * dt / 2), k2q = v + k1v * dt / 2;
    const k3v = accel(t + dt / 2, q + k2q * dt / 2, v + k2v * dt / 2), k3q = v + k2v * dt / 2;
    const k4v = accel(t + dt, q + k3q * dt, v + k3v * dt), k4q = v + k3v * dt;
    q += (k1q + 2 * k2q + 2 * k3q + k4q) * dt / 6;
    v += (k1v + 2 * k2v + 2 * k3v + k4v) * dt / 6;
    // The knee cannot straighten past standing.
    if (q < 0) { q = 0; v = Math.max(0, v); }
    deepest = Math.max(deepest, q);
    if (q > DROP_BEND) { dropped = true; frames.push({ t, knee: q, tension: pullAt(q, v) }); break; }
  }
  return { frames, deepest, dropped, recovered: !dropped && q < 10 * DEG, opened };
}

