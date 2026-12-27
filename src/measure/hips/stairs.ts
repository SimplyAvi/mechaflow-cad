/* Stairs up and down on the lifelike body, each leg on its own: where each foot goes from step to step, how it pitches,
 * the load passing from one foot to the other, and the body carried over the foot it stands on. rise.ts works each leg's
 * moments from that.
 *
 * The stair is the one Hood (2012) measured 84 older adults on: 185 mm rises and 280 mm goings, four rises to the landing.
 * The wearer goes from standing still at the foot of the stair to standing still on the landing, or the other way, either
 * one foot to each step (step over step) or both feet to each step (step to), as people with one weak leg are taught: up
 * with the stronger leg first, down with the weaker. A step cycle takes 1.43 s up and 1.30 s down, each foot on the stair
 * 60.9% and 60.7% of it (Hood 2012, Table 4.25, without the handrail): each foot swings for the rest, and both feet are
 * down for the stance's excess over half, twice a cycle. While both are down the load passes from the foot that stood to
 * the foot that has landed, smoothly (minimum jerk).
 *
 * The feet. Each foot stands with its toes just short of the riser ahead going up, its heel just short of the riser behind
 * going down. Before it leaves a step its heel lifts, the foot turning about the ball, which stays down; going down it
 * lands toes first and its heel comes down. A swinging foot lifts, travels and comes down so its sole stays clear of every
 * step it passes, lifting first going up and travelling first going down.
 *
 * The body. Along the stair the centre of mass swings over each standing foot as a linear inverted pendulum (Kajita et
 * al. 2003), its push planned under the ball of the foot that stands alone, from standing still to standing still. In
 * height it is still as each swinging foot lands, at standing over the step the body is on (the one stood on going up, the
 * one landed on going down), lower than that by as much as keeps both knees bent at least KNEE_MIN, and rises or drops
 * between those moments by minimum jerk. The trunk leans forward a little on the stair. The hips are found from all that
 * each moment, each leg reaching from them to its own foot.
 *
 * Nothing here is random and nothing reads the clock. See docs/hips-assist-standard.md, which compares the moments with
 * Hood's. */
import { G, LEGS, ON_BALL, STANDING, centreOf, footPoint, jerk, legsTo, pointsOf, through, work, type Leg, type LegTilts, type Move, type P2, type Path, type SideBody, type Tilts } from './rise';

const DEG = Math.PI / 180;
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];

/** A stair's rise and going, m, and how many rises it has, the last onto the landing. */
export interface Stair { rise: number; going: number; rises: number }
/** Hood's (2012) stair: 185 mm rises, 280 mm deep, four steps to a platform. */
export const STAIR: Stair = { rise: 0.185, going: 0.28, rises: 4 };

export type Way = 'up' | 'down';
/** One foot to each step, or both feet to each step. */
export type Pattern = 'over' | 'to';
/** The step cycle, s, and each foot's share of it on the stair, without the handrail (Hood 2012, Table 4.25). */
export const PACE: Readonly<Record<Way, { cycle: number; stance: number }>> = { up: { cycle: 1.43, stance: 0.609 }, down: { cycle: 1.30, stance: 0.607 } };
/** The trunk's lean forward of standing on the stair, the pelvis tipping a third of it: an assumption, more going up than
 * going down, as people lean into a climb. */
export const LEAN: Readonly<Record<Way, number>> = { up: 10 * DEG, down: 5 * DEG };
/** Going up the toes stop this short of the riser ahead, going down the heel this short of the riser behind, m. */
export const ROOM = 0.01;
/** How far a swinging foot's sole lifts at the middle of its swing over the way it would go without, m. */
export const LIFT = 0.05;
/** How far a swinging foot's sole stays above each step it passes over, m. */
export const CLEAR = 0.02;
/** How far the heel has lifted as the foot leaves a step, and how far the foot is pitched toes down as it lands going
 * down: Hood (2012) measured about 18° of plantar flexion before the toes leave a step going up and 20° to 27° as they
 * land going down. */
export const HEEL_UP = 30 * DEG, TOE_DOWN = 20 * DEG;
/** How long a heel takes to lift before the foot leaves a step, and to come down after it lands going down, s. */
export const HEEL_S = 0.3, HEEL_DOWN_S = 0.2;
/** The least either knee is bent from the first foot's landing on the stair to the last one's: near straight, a knee
 * turns fast for each millimetre of reach, which shakes the moments. */
export const KNEE_MIN = 10 * DEG;
/** Standing still while the load goes over the first standing foot, before the first step, and back to both after the
 * last, s. */
export const START_S = 0.6, END_S = 0.8;

export interface StairPlan { way: Way; pattern: Pattern; /** The leg that steps first. */ lead: Leg; stair: Stair }

/** One foot's swing: from one step to another, steps counted from where the wearer starts. */
export interface Swing { leg: Leg; from: number; to: number; start: number; end: number }

/** The height of a step above the floor, m: step 0 is where the wearer starts, the floor going up and the landing going
 * down, and the last is where they end. */
export const heightOf = (stair: Stair, way: Way, step: number) => (way === 'up' ? step : stair.rises - step) * stair.rise;
/** Which step is under a point along the stair: step k runs from (k - 1) goings to k goings, the first and last on for
 * ever. Each riser is at a whole number of goings. */
export const stepUnder = (stair: Stair, x: number) => x < 0 ? 0 : Math.min(stair.rises, Math.floor(x / stair.going) + 1);

/** Where the ankle stands on a step, its foot level. */
export function ankleOn(body: SideBody, plan: StairPlan, step: number): P2 {
  const { going } = plan.stair, toe = body.foot.toe - body.ankle[0], heel = body.ankle[0] - body.foot.heel;
  const x = plan.way === 'up' ? step * going - ROOM - toe : (step - 1) * going + ROOM + heel;
  return [x, heightOf(plan.stair, plan.way, step) + body.ankle[1]];
}

/** The part of a level sole a step holds up, from behind to in front, m along the stair: going up a long heel may hang
 * over the nosing behind, going down long toes over the nosing ahead. */
export function heldOn(body: SideBody, plan: StairPlan, step: number): [number, number] {
  const ankle = ankleOn(body, plan, step)[0], { going, rises } = plan.stair;
  const back = step === 0 ? -Infinity : (step - 1) * going, front = step === rises ? Infinity : step * going;
  return [Math.max(back, ankle + body.foot.heel - body.ankle[0]), Math.min(front, ankle + body.foot.toe - body.ankle[0])];
}

/** Each foot's swings in turn, the legs taking turns, timed from the plan's pace. */
export function swingsOf(plan: StairPlan): Swing[] {
  const { cycle, stance } = PACE[plan.way], swing = (1 - stance) * cycle, both = (stance - 0.5) * cycle;
  const at = [0, 0], swings: Swing[] = [];
  let leg: Leg = plan.lead, t = START_S;
  while (at[0]! < plan.stair.rises || at[1]! < plan.stair.rises) {
    const other = (1 - leg) as Leg;
    // Step over step goes one past the other foot, to the landing at most; step to goes one on from both feet together,
    // or joins the other foot.
    const to = plan.pattern === 'over' ? Math.min(plan.stair.rises, at[other]! + 1) : at[leg] === at[other] ? at[leg]! + 1 : at[other]!;
    swings.push({ leg, from: at[leg]!, to, start: t, end: t + swing });
    at[leg] = to; t += swing + both; leg = other;
  }
  return swings;
}

/** How a pitch toes down about the ball of the foot moves the ankle. */
const pitchShift = (body: SideBody) => {
  const ball: P2 = [body.foot.ball - body.ankle[0], -body.ankle[1]];
  return (pitch: number): P2 => { const c = Math.cos(pitch), s = Math.sin(pitch); return sub(ball, [ball[0] * c + ball[1] * s, -ball[0] * s + ball[1] * c]); };
};

/** Points along a foot's sole, heel to toes, its ankle at a point and the foot pitched toes down: from the heel to the ball
 * the foot is rigid; the toes bend at the ball, so a foot pitched toes down keeps them level with it. */
export function soleOf(body: SideBody, ankle: P2, pitch: number): P2[] {
  const { heel, ball, toe } = body.foot, points: P2[] = [];
  for (let k = 0; k <= 10; k++) points.push(footPoint(body, ankle, pitch, [heel + (ball - heel) * k / 10, 0]));
  const at = points.at(-1)!;
  for (let k = 1; k <= 4; k++) points.push([at[0] + (toe - ball) * k / 4, at[1]]);
  return points;
}

/** How far a sole is above the stair at its lowest, m: over every step, or leaving out the steps a swing leaves and lands
 * on, over the steps it passes. A pitched sole passes over a step's nosing between two of its points, so each nosing is
 * measured against the sole there too. */
export function clearanceOf(stair: Stair, way: Way, sole: readonly P2[], skip: readonly number[] = []): number {
  let least = Infinity;
  const over = (z: number, step: number) => { if (!skip.includes(step)) least = Math.min(least, z - heightOf(stair, way, step)); };
  for (const [x, z] of sole) over(z, stepUnder(stair, x));
  for (let k = 0; k < stair.rises; k++) {
    const x = k * stair.going, higher = way === 'up' ? k + 1 : k;
    for (let i = 1; i < sole.length; i++) {
      const a = sole[i - 1]!, b = sole[i]!;
      if (a[0] < x && b[0] >= x) over(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]), higher);
    }
  }
  return least;
}

/** A swinging foot's ankle and pitch, a share u of the way through its swing, its going along the stair started a share
 * `delay` of the swing later than its rise going up and its drop going down, ended that much earlier: going up the foot
 * lifts clear of the riser ahead before it moves forward; going down it moves over the nosing ahead before it drops. Its
 * ball travels as a level foot's would, lifted LIFT more at the middle; the pitch eases from the heel's lift to level by
 * the middle going up, and to toes down for the landing going down. */
function swingFoot(body: SideBody, plan: StairPlan, s: Swing, delay: number, u: number): { ankle: P2; pitch: number } {
  const a = ankleOn(body, plan, s.from), b = ankleOn(body, plan, s.to);
  const early = jerk(u / (1 - delay)), late = jerk((u - delay) / (1 - delay));
  const [along, height] = plan.way === 'up' ? [late, early] : [early, late];
  const flat: P2 = [a[0] + (b[0] - a[0]) * along, a[1] + (b[1] - a[1]) * height + LIFT * 64 * (u * (1 - u)) ** 3];
  const pitch = plan.way === 'up' ? HEEL_UP * (1 - jerk(u / 0.5)) : HEEL_UP + (TOE_DOWN - HEEL_UP) * jerk(u);
  return { ankle: add(flat, pitchShift(body)(pitch)), pitch };
}

/** The least delay, to a hundredth of the swing, between a swinging foot's rise and its going that keeps its sole CLEAR
 * above every step it passes and off the steps it leaves and lands on (a longer delay lifts it higher before it goes,
 * going up, and takes it further before it drops, going down). It is halved for checking the sole every hundredth of
 * the swing, then raised a hundredth at a time until the sole clears every thousandth, under a millisecond apart: a toe
 * passing a nosing between hundredths can dip 2 mm into the step. */
function delayOf(body: SideBody, plan: StairPlan, s: Swing): number {
  const skip = [s.from, s.to];
  const clears = (delay: number, checks: number) => {
    for (let k = 1; k < checks; k++) {
      const { ankle, pitch } = swingFoot(body, plan, s, delay, k / checks), sole = soleOf(body, ankle, pitch);
      if (clearanceOf(plan.stair, plan.way, sole) < 0 || clearanceOf(plan.stair, plan.way, sole, skip) < CLEAR) return false;
    }
    return true;
  };
  let low = 0, high = 0.8;
  if (!clears(high, 1000)) throw Error('No swing clears this stair.');
  if (clears(low, 100)) high = low;
  else while (high - low > 0.01) { const mid = (low + high) / 2; if (clears(mid, 100)) high = mid; else low = mid; }
  while (!clears(high, 1000)) high = Math.min(0.8, high + 0.01);
  return high;
}

/** Values on a line through knots [time, value, its share of the first free value, its share of the second]. */
type Knot = [t: number, value: number, first: number, second: number];

/** How far the centre of mass goes along the stair, as a linear inverted pendulum over a planned push (Kajita et al. 2003):
 * x'' = w^2 (x - p), the push p running straight between knots, from standing still at x0 to standing still at xEnd. Two
 * knots' values are left free, where the push moves back to set the body going and forward to stop it, so both ends can
 * be still; each stretch of the curve is p with a growing and a dying exponential, matched in place and speed at every
 * knot, which makes one linear system. */
export function pendulum(knots: readonly Knot[], omega: number, x0: number, xEnd: number): (t: number) => number {
  const n = knots.length - 1, size = 2 * n + 2, U1 = 2 * n, U2 = 2 * n + 1;
  const span = (j: number) => knots[j + 1]![0] - knots[j]![0], decay = (j: number) => Math.exp(-omega * span(j));
  const value = (j: number) => knots[j]!.slice(1) as [number, number, number];
  const slope = (j: number) => value(j + 1).map((v, k) => (v - value(j)[k]!) / span(j)) as [number, number, number];
  const rows: number[][] = [], rhs: number[] = [];
  const equation = (terms: [number, number][], free: [number, number, number], right: number) => {
    const row = new Array<number>(size).fill(0);
    for (const [at, c] of terms) row[at] = row[at]! + c;
    row[U1] = row[U1]! + free[1]; row[U2] = row[U2]! + free[2];
    rows.push(row); rhs.push(right - free[0]);
  };
  // On stretch j, x = p + A e^(-w (end - t)) + B e^(-w (t - start)).
  equation([[0, decay(0)], [1, 1]], value(0), x0);
  equation([[0, omega * decay(0)], [1, -omega]], slope(0), 0);
  for (let j = 0; j < n - 1; j++) {
    equation([[2 * j, 1], [2 * j + 1, decay(j)], [2 * j + 2, -decay(j + 1)], [2 * j + 3, -1]], [0, 0, 0], 0);
    const dq = slope(j).map((v, k) => v - slope(j + 1)[k]!) as [number, number, number];
    equation([[2 * j, omega], [2 * j + 1, -omega * decay(j)], [2 * j + 2, -omega * decay(j + 1)], [2 * j + 3, omega]], dq, 0);
  }
  equation([[2 * n - 2, 1], [2 * n - 1, decay(n - 1)]], value(n), xEnd);
  equation([[2 * n - 2, omega], [2 * n - 1, -omega * decay(n - 1)]], slope(n - 1), 0);
  // Gaussian elimination with the largest pivot in each column.
  for (let c = 0; c < size; c++) {
    let best = c;
    for (let r = c + 1; r < size; r++) if (Math.abs(rows[r]![c]!) > Math.abs(rows[best]![c]!)) best = r;
    [rows[c], rows[best]] = [rows[best]!, rows[c]!]; [rhs[c], rhs[best]] = [rhs[best]!, rhs[c]!];
    for (let r = c + 1; r < size; r++) {
      const m = rows[r]![c]! / rows[c]![c]!;
      if (m === 0) continue;
      for (let k = c; k < size; k++) rows[r]![k] = rows[r]![k]! - m * rows[c]![k]!;
      rhs[r] = rhs[r]! - m * rhs[c]!;
    }
  }
  const x = new Array<number>(size).fill(0);
  for (let r = size - 1; r >= 0; r--) { let sum = rhs[r]!; for (let k = r + 1; k < size; k++) sum -= rows[r]![k]! * x[k]!; x[r] = sum / rows[r]![r]!; }
  const at = (v: [number, number, number]) => v[0] + v[1] * x[U1]! + v[2] * x[U2]!;
  return t => {
    if (t <= knots[0]![0]) return x0;
    if (t >= knots[n]![0]) return xEnd;
    let j = 0;
    while (t > knots[j + 1]![0]) j++;
    const s = t - knots[j]![0];
    return at(value(j)) + at(slope(j)) * s + x[2 * j]! * Math.exp(-omega * (span(j) - s)) + x[2 * j + 1]! * Math.exp(-omega * s);
  };
}

/** A way up or down the stair as a path the moments are worked on: where the hips are and where each foot is, with its
 * pitch, at each moment; how far the centre of mass dips below standing as the first foot lifts and as each foot lands,
 * m; each foot's swings, and how long each swinging foot waits to go along the stair, a share of its swing. */
export interface StairPath extends Path {
  hip: (t: number) => P2; feet: (t: number) => { ankle: P2; pitch: number }[];
  dip: { start: number; stair: number }; swings: Swing[]; delays: readonly number[]; plan: StairPlan;
}

/** Which swing a leg is in at a moment, or -1 while its foot is down. */
const swingingAt = (swings: readonly Swing[], leg: Leg, t: number) => swings.findIndex(s => s.leg === leg && t > s.start && t < s.end);

function pathWith(body: SideBody, plan: StairPlan, swings: Swing[], delays: readonly number[], dip: StairPath['dip']): StairPath {
  const first = swings[0]!, last = swings.at(-1)!, duration = last.end + END_S;
  // Standing still, the centre of mass sits this far ahead of and above the ankle.
  const standing = sub(centreOf(body, pointsOf(body, STANDING)), body.ankle);
  const placeAt = (leg: Leg, t: number) => swings.filter(s => s.leg === leg && s.end <= t).at(-1)?.to ?? 0;
  const shift = pitchShift(body);
  const on = (step: number, pitch: number) => ({ ankle: add(ankleOn(body, plan, step), shift(pitch)), pitch, step });

  // A foot that is down: level on its step, or pitched about the ball of the foot as its heel lifts before it leaves the
  // step and, going down, as its heel comes down after it lands toes first.
  const footAt = (leg: Leg, t: number): { ankle: P2; pitch: number; step: number } => {
    for (const s of swings) {
      if (s.leg !== leg) continue;
      if (t > s.start - HEEL_S && t <= s.start) return on(s.from, HEEL_UP * jerk((t - s.start + HEEL_S) / HEEL_S));
      if (plan.way === 'down' && t >= s.end && t < s.end + HEEL_DOWN_S) return on(s.to, TOE_DOWN * (1 - jerk((t - s.end) / HEEL_DOWN_S)));
    }
    return on(placeAt(leg, t), 0);
  };

  // The planned push sits under the ball of the foot that stands alone; the free knots set the body going and stop it.
  const ballOn = (step: number) => ankleOn(body, plan, step)[0] + body.foot.ball - body.ankle[0];
  const knots: Knot[] = [[0, ankleOn(body, plan, 0)[0] + standing[0], 0, 0], [START_S / 2, 0, 1, 0]];
  for (const s of swings) { const ball = ballOn(placeAt((1 - s.leg) as Leg, s.start)); knots.push([s.start, ball, 0, 0], [s.end, ball, 0, 0]); }
  const endX = ankleOn(body, plan, plan.stair.rises)[0] + standing[0];
  knots.push([duration - END_S / 2, 0, 0, 1], [duration, endX, 0, 0]);
  const comX = pendulum(knots, Math.sqrt(G / (standing[1] + body.ankle[1])), knots[0]![1], endX);
  // Still in height as the first foot lifts, as low as the leg it stands on needs to carry the body forward over its
  // foot, and as each swinging foot lands: going up over the step the other foot stood on, going down over the one the
  // foot lands on.
  const height = (step: number, below: number) => ankleOn(body, plan, step)[1] + standing[1] - below;
  const heights: [number, number][] = [[0, height(0, 0)], [first.start, height(0, dip.start)], ...swings.map(s => [s.end, height(plan.way === 'up' ? placeAt((1 - s.leg) as Leg, s.start) : s.to, dip.stair)] as [number, number]), [duration, height(plan.stair.rises, 0)]];
  const comZ = (t: number) => through(heights, t);
  const lean = (t: number) => through([[0, 0], [first.start, LEAN[plan.way]], [last.end, LEAN[plan.way]], [duration, 0]], t);
  // The hips follow that path less where the centre of mass sits from them standing, leaning as the trunk does: the legs
  // themselves, as they step, move the body's own centre a little about it, as a swinging leg does.
  const hipAt = (t: number): P2 => {
    const trunk = lean(t), posed = pointsOf(body, { ...STANDING, pelvis: trunk / 3, trunk });
    return sub([comX(t), comZ(t)], sub(centreOf(body, posed), posed.hip));
  };
  const stand = (hip: P2, foot: { ankle: P2; pitch: number }): LegTilts => ({ ...legsTo(body, hip, foot.ankle), foot: foot.pitch });
  const feetAt = (t: number) => LEGS.map(leg => { const k = swingingAt(swings, leg, t), s = swings[k]; return s ? swingFoot(body, plan, s, delays[k]!, (t - s.start) / (s.end - s.start)) : footAt(leg, t); });
  const tilts = (t: number): Tilts => {
    const hip = hipAt(t), trunk = lean(t), feet = feetAt(t);
    return { legs: [stand(hip, feet[0]!), stand(hip, feet[1]!)], pelvis: trunk / 3, trunk };
  };
  // The left foot's share of the load: all on the foot that stands while the other swings, passing to the one that has
  // landed while both are down, from half each standing still.
  const left = (leg: Leg) => leg === 0 ? 1 : 0;
  const share = (t: number) => {
    if (t <= first.start) return 0.5 + (left((1 - first.leg) as Leg) - 0.5) * jerk(t / first.start);
    for (let k = 0; k < swings.length; k++) {
      const s = swings[k]!, standingOn = left((1 - s.leg) as Leg), next = swings[k + 1];
      if (t <= s.end) return t >= s.start ? standingOn : left(s.leg);
      if (next && t < next.start) return standingOn + (left(s.leg) - standingOn) * jerk((t - s.end) / (next.start - s.end));
    }
    const standingOn = left((1 - last.leg) as Leg);
    return standingOn + (0.5 - standingOn) * jerk((t - last.end) / END_S);
  };
  // A foot's push sits on the step it stands on, from its heel, or from the ball of the foot as the heel lifts, to its
  // toes, which stay level on the step as the foot pitches.
  const held = (t: number, leg: Leg): readonly [number, number] => {
    if (swingingAt(swings, leg, t) >= 0) return [-Infinity, Infinity];
    const { ankle, pitch, step } = footAt(leg, t), { going, rises } = plan.stair, { heel, ball, toe } = body.foot;
    const heelX = footPoint(body, ankle, pitch, [heel, 0])[0], ballX = footPoint(body, ankle, pitch, [ball, 0])[0];
    const back = Math.max(step === 0 ? -Infinity : (step - 1) * going, heelX + (ballX - heelX) * jerk(pitch / ON_BALL));
    return [back, Math.min(step === rises ? Infinity : step * going, ballX + toe - ball)];
  };
  return { duration, tilts, seat: () => 0, ankle: t => feetAt(t)[0]!.ankle, share, held, hip: hipAt, feet: feetAt, dip, swings, delays, plan };
}

/** The least bend of either knee at each hundredth of a second over a stretch of time. */
const leastKnee = (path: StairPath, from: number, to: number) => {
  let least = Infinity;
  for (let t = from; t <= to + 1e-9; t += 0.01) for (const leg of path.tilts(t).legs) least = Math.min(least, leg.shank - leg.thigh);
  return least;
};

/** The least of a stretch of halving a range [low, high] to within `to` for which `holds` does, it holding at `high`
 * and holding at every value past one where it does. */
function least(holds: (x: number) => boolean, low: number, high: number, to: number, fails: string): number {
  if (!holds(high)) throw Error(fails);
  if (holds(low)) return low;
  while (high - low > to) { const mid = (low + high) / 2; if (holds(mid)) high = mid; else low = mid; }
  return high;
}

/** A way up or down the stair: each swing's least delay that clears the stair; then the least dip below standing as the
 * first foot lifts, to half a millimetre, that keeps each leg 1 mm short of straight as the body moves over the foot it
 * will stand on; then the least dip as each foot lands, to the millimetre, that keeps both knees bent at least KNEE_MIN
 * from the first foot's landing on the stair to the last one's. A lower centre brings the hips nearer the feet and bends
 * the knees more, so halving each range finds it. */
export function stairPath(body: SideBody, plan: StairPlan): StairPath {
  const swings = swingsOf(plan), delays = swings.map(s => delayOf(body, plan, s)), first = swings[0]!;
  const longest = body.segments.shank.length + body.segments.thigh.length - 0.001;
  const reaches = (start: number) => {
    const path = pathWith(body, plan, swings, delays, { start, stair: start });
    for (let t = 0; t <= first.start + 1e-9; t += 0.01) { const hip = path.hip(t); if (path.feet(t).some(f => Math.hypot(...sub(hip, f.ankle)) > longest)) return false; }
    return true;
  };
  const start = least(reaches, 0, 0.05, 0.0005, 'No dip lets each leg reach its foot as the first foot lifts.');
  const bent = (stair: number) => leastKnee(pathWith(body, plan, swings, delays, { start, stair }), first.end, swings.at(-1)!.end) >= KNEE_MIN;
  return pathWith(body, plan, swings, delays, { start, stair: least(bent, 0, 0.4, 0.001, 'No dip lets each leg reach its foot on this stair.') });
}

/** Going up or down the stair, worked. */
export const stairs = (body: SideBody, plan: StairPlan): Move & { path: StairPath } => {
  const path = stairPath(body, plan);
  return { ...work(body, path, 0, `stairs-${plan.way}`), path };
};
