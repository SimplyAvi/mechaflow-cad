/* The hip assist's scenarios as the overseer's tablet plays them on the simulated wearer: standing up, sitting down,
 * sitting back to hook the cords on, the stairs up and down, a knee giving way, and each fault drill, with whatever the
 * wearer or the overseer does on the way: a slide to Steady or back, a tab pulled, the cords hooked back on, a repair
 * signed off. Each is run through the same cords, monitor and body model as the standard's checks (design.ts), so what is
 * shown is what was checked. Everything here is simulated. */
import { LOUNGE, type HipsDesign } from './design';
import { LEGS, loungePath, riseTilts, risePath, sitPath, work, type Leg, type MoveSample, type Path, type Tilts } from './rise';
import { simulate, type Frame } from './sim';
import { STAIR, type Way } from './stairs';
import { cordsAtStart, type Alert, type CordState, type CordsNow, type Event, type Pair } from './suit';

export type ScenarioId = 'stand-up' | 'sit-down' | 'hook-on' | 'stairs-up' | 'stairs-down' | 'knee-gives' | 'knee-gives-rise' | 'knee-gives-bare' | `drill-${string}`;
export interface Scenario {
  id: ScenarioId; label: string; group: 'moves' | 'safety' | 'drills';
  /** What it shows, in a sentence. */
  caption: string;
  /** Whether presses are taken: a knee giving way is played as it was worked. */
  live: boolean;
  /** Whether the chair is drawn. A fall is played away from it: the body tips whole, and a backward fall in front of the chair
   * would pass through it. */
  chair: boolean;
  /** Whether the suit is worn: a knee giving way is also shown without it. */
  suit: boolean;
  /** The way the stair is drawn and walked, in the stairs' scenarios. */
  stairs?: Way;
}

/** What the wearer or the overseer does, from the tablet: both slides, both tabs, hooking both cords on, a technician's
 * sign-off. */
export type Press = { at: number; kind: 'steady-on' | 'steady-off' | 'release' | 'rehook' | 'repaired' };

/** A moment as the tablet and the 3D view show it. */
export interface Shown {
  t: number; sample: MoveSample;
  /** Each cord's pull, N, and state. */
  tension: Pair; state: [CordState, CordState];
  /** The share of each knee's and each hip's own strength the wearer uses, left then right, or null where it was not worked. */
  effort: { knee: Pair; hip: Pair } | null;
  /** On the stairs, which are not judged by the share of strength they use (standard.ts): the moment each knee's and each
   * hip's own muscles make to straighten it, N·m a kilogram of the wearer, left then right. */
  muscles?: { knee: Pair; hip: Pair };
  alerts: Alert[];
}
export interface Played { scenario: Scenario; frames: Shown[]; duration: number; presses: Press[] }

/** Seated or standing still before a scenario starts, and after it ends, s: time to see the suit worn and how it ends. */
export const LEAD_S = 0.8, TAIL_S = 1.5;
/** A press near the end of a scenario carries it on this long, to show what follows. */
export const AFTER_PRESS_S = 1.5;
/** A fall is drawn no further over than this: the body is on the floor by then. */
const FLOOR_TIP = 80 * Math.PI / 180;
/** Hooking on: sitting back with the legs out, holding there, and drawing the feet back, s; the cords hook on mid-hold. */
const LOUNGE_MOVE_S = 1.5, LOUNGE_HOLD_S = 1.5;

const held = (path: Path, before: number, after: number): Path => {
  const at = (t: number) => Math.min(path.duration, Math.max(0, t - before));
  const { ankle, share, held: on } = path;
  return {
    duration: before + path.duration + after, tilts: t => path.tilts(at(t)), seat: t => path.seat(at(t)),
    ...ankle && { ankle: (t: number) => ankle(at(t)) }, ...share && { share: (t: number) => share(at(t)) }, ...on && { held: (t: number, leg: Leg) => on(at(t), leg) },
  };
};

/** The knee's bend in a give-way laid onto the standing body: the shank and the thigh each turn by half of it. */
function buckled(standing: Tilts, frames: HipsDesign['buckle']['steady']['frames']): Path {
  const bend = (t: number) => {
    const i = frames.findIndex(f => f.t >= t);
    if (i <= 0) return i === 0 ? frames[0]!.knee : frames.at(-1)!.knee;
    const a = frames[i - 1]!, b = frames[i]!;
    return a.knee + (b.knee - a.knee) * (t - a.t) / (b.t - a.t);
  };
  const bent = (leg: Tilts['legs'][number], q: number) => ({ shank: leg.shank + q / 2, thigh: leg.thigh - q / 2 });
  return { duration: frames.at(-1)!.t, tilts: t => { const q = bend(t); return { ...standing, legs: [bent(standing.legs[0], q), bent(standing.legs[1], q)] }; }, seat: () => 0 };
}

const tipped = (path: Path): Path => ({ ...path, tilts: t => {
  const a = path.tilts(t), c = (x: number) => Math.max(-FLOOR_TIP, Math.min(FLOOR_TIP, x)), leg = (l: Tilts['legs'][number]) => ({ shank: c(l.shank), thigh: c(l.thigh) });
  return { legs: [leg(a.legs[0]), leg(a.legs[1])], pelvis: c(a.pelvis), trunk: c(a.trunk) };
} });

const DRILL_GROUP: Readonly<Record<string, Scenario['group']>> = { 'fall-back': 'safety', 'fall-forward': 'safety', 'let-go': 'safety', 'breakaway': 'safety' };

const peakOf = (design: HipsDesign, way: Way) => Math.max(...design.stairs[way].run.frames.flatMap(f => f.tension));

export function scenariosOf(design: HipsDesign): Scenario[] {
  return [
    { id: 'stand-up', label: 'Stand up', group: 'moves', live: true, chair: true, suit: true, caption: `Feet back, lean forward, lift the chest: the cords give back the lean’s stretch, up to ${Math.round(design.pulls.peak)} N, and the wearer stands.` },
    { id: 'sit-down', label: 'Sit down', group: 'moves', live: true, chair: true, suit: true, caption: 'Lean forward and bend: the cords stretch and take some of the weight on the way down.' },
    { id: 'hook-on', label: 'Hook the cords on', group: 'moves', live: true, chair: true, suit: true, caption: 'Sitting back with the legs stretched out, the cords are loose to hook on; drawing the feet back stretches them ready to stand.' },
    { id: 'stairs-up', label: 'Up the stairs', group: 'moves', live: true, chair: false, suit: true, stairs: 'up', caption: `A foot to each step up ${STAIR.rises} steps of ${Math.round(STAIR.rise * 1000)} mm, no handrail: the leg that stands lifts the body while the other swings, and the cords pull at most ${Math.round(peakOf(design, 'up'))} N.` },
    { id: 'stairs-down', label: 'Down the stairs', group: 'moves', live: true, chair: false, suit: true, stairs: 'down', caption: `A foot to each step down: the leg that stands bends to lower the body, and the cords pull at most ${Math.round(peakOf(design, 'down'))} N.` },
    { id: 'knee-gives', label: 'Knee gives way, Steady', group: 'safety', live: false, chair: true, suit: true, caption: 'Standing in Steady, the knees give way for 0.3 s: the short bands catch them.' },
    { id: 'knee-gives-rise', label: 'Knee gives way, Rise', group: 'safety', live: false, chair: true, suit: true, caption: 'The same give-way in Rise: the cords are loose standing and do not catch it, and the tablet calls the overseer.' },
    { id: 'knee-gives-bare', label: 'Knee gives way, no suit', group: 'safety', live: false, chair: true, suit: false, caption: 'The same give-way without the suit: the knees fold.' },
    ...design.drills.map(drill => ({ id: `drill-${drill.id}` as ScenarioId, label: drill.label, group: DRILL_GROUP[drill.id] ?? 'drills', live: true, chair: drill.move.kind !== 'fall', suit: true, caption: `${drill.injected} ${drill.expected}` })),
  ];
}

const shownOf = (f: Frame): Shown =>
  ({ t: f.t, sample: f.sample, tension: f.tension, state: f.state, effort: { knee: f.effort.knee, hip: f.effort.hip }, alerts: f.alerts });
/** A moment on the stairs: each joint's own muscles' moment a kilogram in place of its share of strength. */
const onStairs = (f: Frame, kg: number): Shown => {
  const own = (joint: 'knee' | 'hip') => LEGS.map(i => (f.sample.legs[i][`${joint}Moment`] - f.assist[joint][i]) / kg) as Pair;
  return { ...shownOf(f), effort: null, muscles: { knee: own('knee'), hip: own('hip') } };
};

/** A scenario played with the presses so far: worked again from the start with each, the same way every time. */
export function play(design: HipsDesign, id: ScenarioId, presses: readonly Press[] = []): Played {
  const scenario = scenariosOf(design).find(item => item.id === id);
  if (!scenario) throw Error(`No scenario ${id}.`);
  const { worn, plan, cords, strength } = design;
  const sorted = scenario.live ? [...presses].sort((a, b) => a.at - b.at) : [];

  if (id === 'knee-gives' || id === 'knee-gives-rise' || id === 'knee-gives-bare') {
    const buckle = id === 'knee-gives' ? design.buckle.steady : id === 'knee-gives-rise' ? design.buckle.rise : design.buckle.none;
    const move = work(worn, held(buckled(riseTilts(worn, plan, plan.duration), buckle.frames), LEAD_S, TAIL_S), plan.seat, 'buckle');
    const at = (t: number) => [...buckle.frames].reverse().find(f => f.t <= t - LEAD_S) ?? buckle.frames[0]!;
    const state: CordState = id === 'knee-gives' ? 'steady' : 'loose';
    // Without the suit there is no monitor to raise anything.
    const watched = id === 'knee-gives' ? design.buckle.alerts.steady : id === 'knee-gives-rise' ? design.buckle.alerts.rise : [];
    const frames = move.samples.map(sample => {
      const f = at(sample.t), tension: Pair = id === 'knee-gives-bare' ? [0, 0] : [f.tension, f.tension];
      const alerts = watched.filter(a => a.t <= sample.t - LEAD_S).map(a => ({ ...a, t: a.t + LEAD_S, closed: a.closed === null ? null : a.closed + LEAD_S }));
      return { t: sample.t, sample, tension, state: [state, state] as Shown['state'], effort: null, alerts };
    });
    return { scenario, frames, duration: move.duration, presses: [] };
  }

  // What the scenario moves through, what is done or put wrong in it, and how the cords start.
  let path: Path, events: Event[] = [], from: CordsNow | undefined;
  if (id === 'stand-up') path = risePath(worn, plan);
  else if (id === 'sit-down') path = sitPath(worn, plan);
  else if (scenario.stairs) path = design.stairs[scenario.stairs].move.path;
  else if (id === 'hook-on') {
    path = loungePath(worn, plan, LOUNGE, LOUNGE_MOVE_S, LOUNGE_HOLD_S);
    events = [{ at: LEAD_S + LOUNGE_MOVE_S + LOUNGE_HOLD_S / 2, kind: 'rehook', side: null }];
    from = { ...cordsAtStart(), state: ['released', 'released'] };
  } else {
    const drill = design.drills.find(item => `drill-${item.id}` === id)!;
    if (!drill.path) {
      // Two tries are played as they were worked, after the lead.
      const lead = drill.move.samples[0]!, count = Math.round(LEAD_S * 100);
      const move = { ...drill.move, duration: drill.move.duration + LEAD_S, samples: [...Array.from({ length: count }, (_, i) => ({ ...lead, t: i / 100 })), ...drill.move.samples.map(s => ({ ...s, t: s.t + LEAD_S }))] };
      const frames = simulate(move, cords, strength).frames.map(shownOf);
      return { scenario, frames, duration: frames.at(-1)!.t, presses: [] };
    }
    path = drill.move.kind === 'fall' ? tipped(drill.path) : drill.path;
    events = drill.events.map(e => ({ ...e, at: e.at + LEAD_S }));
  }
  // A press near the end carries the scenario on, still, to show what follows.
  const last = sorted.at(-1);
  const shown = held(path, LEAD_S, TAIL_S);
  const extra = last && last.at > shown.duration - AFTER_PRESS_S ? last.at - (shown.duration - AFTER_PRESS_S) : 0;
  const whole = held(path, LEAD_S, TAIL_S + extra);
  // Presses land on the simulation's 10 ms steps.
  const pressed = sorted.map(p => ({ at: Math.round(p.at * 100) / 100, kind: p.kind, side: null }) as Event);
  const run = simulate(work(worn, whole, scenario.stairs ? 0 : plan.seat, id), cords, strength, [...events, ...pressed], from).frames;
  const worked = scenario.stairs ? run.map(f => onStairs(f, design.wearer.massKg)) : run.map(shownOf);
  // A falling body is not holding itself up, so the moments that would hold each tipped pose are no share of its strength.
  const falling = id === 'drill-fall-back' || id === 'drill-fall-forward';
  const frames = falling ? worked.map(f => ({ ...f, effort: null })) : worked;
  return { scenario, frames, duration: frames.at(-1)!.t, presses: sorted };
}

/** The moment shown at a time of a played scenario. */
export const shownAt = (played: Played, t: number): Shown => played.frames[Math.min(played.frames.length - 1, Math.max(0, Math.round(t * 100)))]!;

const isOff = (state: CordState) => state === 'released' || state === 'open';
/** Whether the last press to hook the cords on, by this time, found a cord off and left it off, and it is off still: its
 * path was too long to hook on by hand. */
export function refusedHook(played: Played, t: number): boolean {
  const press = [...played.presses].reverse().find(p => p.kind === 'rehook' && p.at <= t);
  if (!press) return false;
  const before = shownAt(played, press.at - 0.01), after = shownAt(played, press.at), now = shownAt(played, t);
  return ([0, 1] as const).some(i => isOff(before.state[i]) && isOff(after.state[i]) && isOff(now.state[i]));
}
