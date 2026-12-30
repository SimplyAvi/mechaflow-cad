/* The hip assist's cords and its monitor. The suit has no motor and no battery for power: each leg's cord is a latex band
 * in series with a thin rope, from the chest harness down the back panel, round an arc beside and behind the hip, down the
 * outside of the thigh, round an arc beside and in front of the knee, to the shank cuff. Bending forward at the low back and
 * the hip and bending the knee lengthen its path; past its slack the band stretches and pulls, which straightens all three
 * together, as the back's, the buttock's and the thigh's own muscles do in standing up. The slack is longer than walking
 * ever lengthens the path, so walking leaves the cord loose; sitting upright with the feet drawn back stretches it a little,
 * and leaning forward to stand stretches it most. Where one band would pull so much seated upright that the straps press
 * past what is worn all day, a second band beside it takes up only once the path is longer than seated upright, so the
 * cord pulls little sitting and as much as before at the deepest lean.
 *
 * What a person does with it is mechanical: a slide on the belt beside each hip moves its cord from Rise to Steady, where a
 * short stiff band clamped at the belt takes over for standing still; a pull-tab beside each hip lets its cord go at once;
 * breakaway links at the harness and the shank cuff open if a cord is ever pulled past its limit. A small monitor on the chest harness (motion sensors, a
 * strain gauge on each cord, a switch on each tab and link, on a coin cell) drives nothing: it tells the overseer's tablet
 * what is happening and raises alerts. Everything here is simulated. */

const DEG = Math.PI / 180;
export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];
export type Pair = [left: number, right: number];

/** Where each cord's path bends and how far from each joint it runs, m: behind the low back on the back panel, behind the
 * hip on the hip frame's arc, in front of the knee on the knee frame's arc. */
export interface Levers { lumbar: number; hip: number; knee: number }
/** How far a moment's bends lengthen a cord's path from standing, m. Bends are past standing, flexion positive. */
export const lengthening = (levers: Levers, bends: { lumbar: number; hip: number; knee: number }): number =>
  levers.lumbar * bends.lumbar + levers.hip * bends.hip + levers.knee * bends.knee;

export interface Cords {
  levers: Levers;
  /** The first band's stiffness, N/m of stretch, as fitted: the long band that pulls from the slack in Rise; and the short
   * stiff band's, which carries the cord in Steady. */
  stiffness: number; steadyStiffness: number;
  /** The path's lengthening from standing before the band starts to stretch, m: in Rise, for walking, standing up and
   * sitting down; in Steady, for standing still. */
  slack: number; steadySlack: number;
  /** The share of the stretch's energy the band gives back as it shortens (rubber's hysteresis keeps the rest). */
  returnShare: number;
  /** Each cord has two breakaway links. The one at the harness opens over this pull, N, which protects the shoulders; in
   * Steady the slide clamps the rope at the belt, past that link, and the one at the shank cuff opens over its own. */
  breakN: number; steadyBreakN: number;
  /** The light take-up band that keeps a loose cord tidy pulls this much, N. */
  tidyN: number;
  /** Which legs wear a cord, the left first: a suit for one leg has one cord, and the other leg carries none, so it never
   * pulls, never raises an alert and has nothing to let go. Left out, both do. */
  fitted?: readonly [boolean, boolean];
  /** A second band beside the first, in Rise only, on a tether as long as the path seated upright: its slack, m, and
   * its stiffness, N/m. Seated upright the cord pulls only the first band's share; leaning to stand, both pull. */
  second?: { slack: number; stiffness: number };
}

/** Which legs wear a cord. */
export const fittedOf = (cords: Pick<Cords, 'fitted'>): [boolean, boolean] => cords.fitted ? [cords.fitted[0], cords.fitted[1]] : [true, true];
/** How many cords the suit has. */
export const cordCount = (cords: Pick<Cords, 'fitted'>): number => fittedOf(cords).filter(Boolean).length;

/** What a cord's second band pulls at a path's lengthening, with its strap slipped this far, N: nothing without one. */
export const secondPull = (cords: Cords, length: number, slip = 0): number =>
  cords.second ? cords.second.stiffness * Math.max(0, length - cords.second.slack - slip) : 0;

/* ---- What the wearer, the overseer and a technician do, and what goes wrong ---- */

/** Something done to the suit or gone wrong with it, from a time on. A side of null is both. */
export type Event =
  | { at: number; kind: 'steady-on' | 'steady-off' | 'release' | 'rehook'; side: Side | null }
  | { at: number; kind: 'cord-snaps'; side: Side }
  /** A cord's bands, or both cords', have lost this share of their stiffness, as rubber does with use and age; or one
   * band has, as a torn tube takes away its share of that band. */
  | { at: number; kind: 'cord-worn'; side: Side | null; share: number; band?: 'first' | 'second' }
  /** A strap has slipped this far down the limb, so the cord is this much longer before it pulls, m. */
  | { at: number; kind: 'strap-slip'; side: Side; by: number }
  | { at: number; kind: 'monitor-battery-low' | 'link-lost' }
  /** A technician signs off a repair once the self-check passes: worn bands and a broken cord replaced, a slipped strap
   * refitted, the monitor's coin cell and link back. A cord let go, or whose link opened, is hooked back on by hand: the
   * sign-off leaves it as it is. */
  | { at: number; kind: 'repaired' };

/** Each cord's state at a moment. */
export type CordState = 'loose' | 'pulling' | 'steady' | 'released' | 'open' | 'snapped';
export const CORD_WORDS: Readonly<Record<CordState, string>> = {
  loose: 'Loose', pulling: 'Pulling', steady: 'Steady', released: 'Let go', open: 'Breakaway open', snapped: 'Snapped',
};

export interface CordsNow {
  state: [CordState, CordState];
  tension: Pair;
  /** The band's stretch, m. */
  stretch: Pair;
  steady: [boolean, boolean];
  /** What a technician must put right before the cords are as fitted again: the share of stiffness each cord's first band,
   * second band and Steady band has lost, and how far each strap has slipped, m. */
  worn: Pair; secondWorn: Pair; steadyWorn: Pair; slip: Pair;
}

export const cordsAtStart = (): CordsNow => ({ state: ['loose', 'loose'], tension: [0, 0], stretch: [0, 0], steady: [false, false], worn: [0, 0], secondWorn: [0, 0], steadyWorn: [0, 0], slip: [0, 0] });

/** How far past its slack a cord's path may be and still be hooked back on by hand, m. */
export const HOOK_ROOM_M = 0.005;
const slackOf = (cords: Cords, s: Pick<CordsNow, 'steady' | 'slip'>, i: Side) => (s.steady[i] ? cords.steadySlack : cords.slack) + s.slip[i];

/** The cords at a moment: what the body's bends and what has been done to them make of each. Pure: each step from the last. */
export function cordsStep(before: CordsNow, cords: Cords, length: Pair, t: number, events: readonly Event[]): CordsNow {
  const s: CordsNow = { state: [...before.state], tension: [0, 0], stretch: [0, 0], steady: [...before.steady], worn: [...before.worn], secondWorn: [...before.secondWorn], steadyWorn: [...before.steadyWorn], slip: [...before.slip] };
  const fitted = fittedOf(cords);
  for (const e of events) {
    if (Math.abs(e.at - t) > 0.005) continue;
    // Something done to a cord the suit does not have changes nothing.
    if ('side' in e && e.side !== null && !fitted[e.side]) continue;
    const sides = ('side' in e && e.side !== null ? [e.side] : SIDES).filter(i => fitted[i]);
    if (e.kind === 'steady-on' || e.kind === 'steady-off') for (const i of sides) s.steady[i] = e.kind === 'steady-on';
    // A broken cord has nothing left to let go.
    if (e.kind === 'release') for (const i of sides) if (s.state[i] !== 'snapped') s.state[i] = 'released';
    // A cord hooks back on only while its path is no longer than its slack: hooking it under pull takes more than hands
    // can give, which is why it is done with the legs stretched out.
    if (e.kind === 'rehook') for (const i of sides) if ((s.state[i] === 'released' || s.state[i] === 'open') && length[i] <= slackOf(cords, s, i) + HOOK_ROOM_M) s.state[i] = 'loose';
    if (e.kind === 'cord-snaps') s.state[e.side] = 'snapped';
    // Age wears every band of the cord; a torn tube weakens only the band it is in.
    if (e.kind === 'cord-worn') for (const i of sides) {
      if (e.band !== 'second') s.worn[i] = e.share;
      if (e.band !== 'first') s.secondWorn[i] = e.share;
      if (e.band === undefined) s.steadyWorn[i] = e.share;
    }
    if (e.kind === 'strap-slip') s.slip[e.side] = e.by;
    if (e.kind === 'repaired') { s.worn = [0, 0]; s.secondWorn = [0, 0]; s.steadyWorn = [0, 0]; s.slip = [0, 0]; s.state = s.state.map(x => x === 'snapped' ? 'loose' : x) as CordsNow['state']; }
  }
  for (const i of SIDES) {
    if (!fitted[i]) continue;
    if (s.state[i] === 'released' || s.state[i] === 'open' || s.state[i] === 'snapped') continue;
    const stiffness = s.steady[i] ? cords.steadyStiffness * (1 - s.steadyWorn[i]) : cords.stiffness * (1 - s.worn[i]);
    const slack = slackOf(cords, s, i);
    const stretch = Math.max(0, length[i] - slack);
    // Shortening, the band pulls by its return share of what it pulled stretching at the same stretch: the two branches
    // of rubber's hysteresis loop, the area between them lost as heat.
    const shortening = stretch < before.stretch[i] - 1e-9;
    // In Steady the slide clamps the rope at the belt, so neither band of Rise pulls.
    const second = s.steady[i] ? 0 : secondPull(cords, length[i], s.slip[i]) * (1 - s.secondWorn[i]);
    const pull = (stiffness * stretch + second) * (shortening ? cords.returnShare : 1);
    s.stretch[i] = stretch;
    if (pull > (s.steady[i] ? cords.steadyBreakN : Math.min(cords.breakN, cords.steadyBreakN))) { s.state[i] = 'open'; s.stretch[i] = 0; continue; }
    s.tension[i] = Math.max(cords.tidyN, pull);
    s.state[i] = s.steady[i] ? 'steady' : stretch > 0 ? 'pulling' : 'loose';
  }
  return s;
}

/* ---- The monitor: what it watches and tells the tablet ---- */

export type AlertId = 'fall' | 'tries' | 'gave-way' | 'cord-off' | 'cord-worn' | 'strap-slip' | 'breakaway' | 'let-go' | 'monitor-battery' | 'link-lost';
export interface Alert {
  t: number; id: AlertId; text: string;
  /** Whether the overseer is called to the wearer, not only told. */
  call: boolean;
  /** When it closed, s, or null while it is open. */
  closed: number | null;
}
/** These close once no cord is let go, or no link open: the cords hooked back on by hand. Every other alert closes when a
 * technician signs off a repair. */
export const HOOKED_ON_CLOSES: readonly AlertId[] = ['let-go', 'breakaway'];

/** What the monitor reads at a moment: its chest unit's tilt and turn rate, each knee's bend and rate from the thigh and
 * shank units, whether each foot is on the floor (the shank unit's swing: Aminian et al. 2002 find each step's heel strike
 * and toe-off from it), whether the hips are on the seat (the thigh units' angle and the jolt of sitting), each cord's
 * strain gauge, its own coin cell and the link to the tablet. Each pair is the left's, then the right's. */
export interface Reading {
  t: number; trunk: number; trunkRate: number; knee: Pair; kneeRate: Pair; feet: [boolean, boolean]; hipsOnSeat: boolean;
  tension: Pair;
  /** What each cord should pull at these bends as it was fitted, N: the monitor works it from the motion units. */
  expected: Pair;
  /** How much later than fitted each cord starts to pull, m: the strain gauge against the bends. */
  late: Pair;
  /** Each pull-tab's and breakaway link's switch: let go, or open. */
  released: [boolean, boolean]; open: [boolean, boolean];
  battery: number; link: boolean;
  /** Whether a technician signs off a repair at this moment, from the tablet. */
  repaired: boolean;
}

/** A fall: the trunk turning this fast, or tipped this far back or forward, with the hips off the seat. */
export const FALL_RATE = 150 * DEG, FALL_BACK = -15 * DEG, FALL_FORWARD = 75 * DEG;
/** A knee giving way: standing with the trunk within this of upright, a knee bending past this, this fast, and the other
 * knee bent past STRAIGHT too: with both feet down the hips can only drop if both knees bend, and one knee bending while
 * the other stays straight is a heel lifting to take a step. Sitting down the taught way leans the chest past it first
 * (rise.ts, SIT_LEAN). Standing is both feet on the floor and both knees within STRAIGHT of straight; a foot leaving the
 * floor is a step, which ends standing until both feet are down and both knees straight again, so a knee bending on the
 * stairs or in walking is not a give-way. */
export const GIVE_BEND = 10 * DEG, GIVE_RATE = 35 * DEG, UPRIGHT = 10 * DEG, STRAIGHT = 8 * DEG;
/** Hips that leave the seat and are back on it within this long, without standing, are a try that did not make it; this
 * many in a row call the overseer. */
export const TRY_S = 1.5, TRIES = 2;
/** A cord is judged only while it should pull at least this much, N, and over at least this long, s: a moment's
 * disagreement as the band settles is not a fault. */
export const JUDGE_N = 40, JUDGE_S = 0.2;
/** A cord carrying under this share of what it should is off its arc or broken; one carrying under this share is wearing. */
export const OFF_SHARE = 0.3, WORN_SHARE = 0.8;
/** A cord that starts pulling this much later than fitted has had its strap slip, m. */
export const SLIP_M = 0.02;
/** The coin cell's share left at which it is to be changed. */
export const MONITOR_LOW = 0.1;

export interface Watch {
  alerts: Alert[];
  /** When the hips last left the seat, and the tries in a row. */
  offAt: number | null; tries: number; standing: boolean;
  /** Since when each cord has carried under its share, and under the wearing share. */
  offSince: [number | null, number | null]; wornSince: [number | null, number | null];
}
export const watchAtStart = (): Watch => ({ alerts: [], offAt: null, tries: 0, standing: false, offSince: [null, null], wornSince: [null, null] });

export function watchStep(before: Watch, r: Reading): Watch {
  const w: Watch = { ...before, alerts: [...before.alerts], offSince: [...before.offSince], wornSince: [...before.wornSince] };
  // What has been put right closes its alert before anything is raised, so a fault that comes back raises a new one. A closed
  // alert is replaced, not changed: each earlier moment keeps the alerts as they were then.
  const close = (shut: (alert: Alert) => boolean) => { w.alerts = w.alerts.map(a => a.closed === null && shut(a) ? { ...a, closed: r.t } : a); };
  if (!r.released.some(Boolean)) close(a => a.id === 'let-go');
  if (!r.open.some(Boolean)) close(a => a.id === 'breakaway');
  if (r.repaired) close(a => !HOOKED_ON_CLOSES.includes(a.id));
  const raise = (id: AlertId, text: string, call: boolean) => { if (!w.alerts.some(a => a.id === id && a.closed === null)) w.alerts.push({ t: r.t, id, text, call, closed: null }); };
  if (!r.hipsOnSeat && (Math.abs(r.trunkRate) > FALL_RATE || r.trunk < FALL_BACK || r.trunk > FALL_FORWARD)) raise('fall', 'A fall: go to the wearer.', true);
  const bothDown = r.feet[0] && r.feet[1];
  if (!bothDown) w.standing = false;
  const standingNow = !r.hipsOnSeat && bothDown && r.knee[0] < STRAIGHT && r.knee[1] < STRAIGHT;
  if (standingNow) { w.standing = true; w.tries = 0; w.offAt = null; }
  if (w.standing && SIDES.some(i => r.knee[i]! > GIVE_BEND && r.kneeRate[i]! > GIVE_RATE && r.knee[1 - i]! > STRAIGHT) && r.trunk < UPRIGHT) raise('gave-way', 'A knee gave way while standing.', true);
  if (before.offAt === null && !r.hipsOnSeat && !w.standing) w.offAt = r.t;
  if (r.hipsOnSeat) {
    if (w.offAt !== null && r.t - w.offAt < TRY_S && !w.standing) { w.tries += 1; if (w.tries >= TRIES) raise('tries', `${w.tries} tries to stand up without standing: check on the wearer.`, true); }
    w.offAt = null; w.standing = false;
  }
  // Each cord's pull against what it should pull at these bends, held over a fifth of a second.
  const judged = [0, 1].map(i => r.expected[i]! >= JUDGE_N && !r.released[i] && !r.open[i]);
  const share = [0, 1].map(i => r.tension[i]! / Math.max(r.expected[i]!, 1e-9));
  for (const i of SIDES) {
    w.offSince[i] = judged[i] && share[i]! < OFF_SHARE ? before.offSince[i] ?? r.t : null;
    if (w.offSince[i] !== null && r.t - w.offSince[i]! >= JUDGE_S) raise('cord-off', `The ${i === 0 ? 'left' : 'right'} cord is carrying nothing: it is off its arc or broken.`, false);
  }
  // Each cord is judged on its own: one band torn or worn leaves that leg with less help than the other.
  for (const i of SIDES) w.wornSince[i] = judged[i] && share[i]! >= OFF_SHARE && share[i]! < WORN_SHARE ? before.wornSince[i] ?? r.t : null;
  const worn = SIDES.filter(i => w.wornSince[i] !== null && r.t - w.wornSince[i]! >= JUDGE_S);
  if (worn.length === 2) raise('cord-worn', 'Both cords pull under four fifths of their fitting: the bands are wearing. Change them.', false);
  else if (worn.length === 1) raise('cord-worn', `The ${worn[0] === 0 ? 'left' : 'right'} cord pulls under four fifths of its fitting: its band is wearing or a tube has torn. Change it.`, false);
  if (r.released.some(Boolean)) raise('let-go', `The ${r.released[0] && r.released[1] ? 'cords have' : r.released[0] ? 'left cord has' : 'right cord has'} been let go with the pull-tab. Hook back on with the legs stretched out.`, false);
  if (r.open.some(Boolean)) raise('breakaway', 'A breakaway link has opened: the cord was pulled past its limit. Hook it back with the legs stretched out.', false);
  if (r.late.some(x => x >= SLIP_M)) raise('strap-slip', 'A strap has slipped: the cord no longer starts pulling where it was fitted. Refit it.', false);
  if (r.battery <= MONITOR_LOW) raise('monitor-battery', 'The monitor’s coin cell is low. The suit works without it; change the cell.', false);
  if (!r.link) raise('link-lost', 'The tablet has lost touch with the monitor. The suit works without it.', false);
  return w;
}
