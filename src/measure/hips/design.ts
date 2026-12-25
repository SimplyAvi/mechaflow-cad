/* The hip assist sized for one wearer: the fitting around the body, the cables' levers at the hip and the knee, the pull
 * that brings standing up within the wearer's strength, the drive and battery from the parts library, the suit's mass, and
 * every scenario the standard checks, each run through the controller on the lifelike body.
 *
 * The suit: a hip belt carries a drive on each side of the back, its reaction taken on the top of the hips. Each drive
 * winds a cord that runs round an arc behind the hip on a hinged hip frame, down the outside of the thigh, round an arc in
 * front of the knee on a hinged knee frame, and ends at a quick-release on a shank cuff. Pulling it straightens the hip and
 * the knee together, as the Myosuit's cords do (Schmidt et al. 2017). A chest band carries the chest unit, which reads the
 * lean and the chest lift that start each rise, with the Stop button, a light and a buzzer; a flexible back panel joins it
 * to the belt. Everything here is simulated. See docs/hips-assist-standard.md. */
import { fits, reachOf, sectionOf, skeletonOf, type BodySize, type BodySkeleton } from '../../body/lifelike/body';
import { items, ratingOf, type LibraryItem } from '../../library/catalog';
import { capacityOf } from '../../library/motorTorque';
import { packItem } from '../../library/packs';
import type { ControlState, Mode, Settings } from './control';
import { fallPath, rise, sideBody, sit, standardPlan, standPath, stopPath, stretchPath, work, type Move, type RisePlan, type SideBody } from './rise';
import { giveWay, peakEffort, simulate, type Buckle, type Injection, type Levers, type Run, type Strength } from './sim';

export interface Wearer extends BodySize {
  /** The wearer's leg strength as a share of a healthy older adult's: what a clinician's tests set. */
  strength: number;
}

/** The simulated wearers the standard is shown on: a small, a middling and a large adult, each with seven tenths of a
 * healthy older adult's leg strength, too little to stand up from a chair unhelped. Simulated people, not real ones. */
export const WEARERS = [
  { id: 'small', name: 'Small', heightMm: 1550, massKg: 55, strength: 0.7 },
  { id: 'middling', name: 'Middling', heightMm: 1700, massKg: 72, strength: 0.7 },
  { id: 'large', name: 'Large', heightMm: 1880, massKg: 100, strength: 0.7 },
] as const;
export type WearerId = typeof WEARERS[number]['id'];

/* ---- The limits, each with where it comes from ---- */

/** The share of the knee's and the hip's strength healthy older adults use to stand up from a chair (Samuel et al. 2013):
 * what the assisted wearer should use at most, standing up and sitting down. Sitting down is modelled as the rise run
 * backwards, which asks the hips as much as rising does, where people use less to sit (69% at the knee, 51% at the hip,
 * the same study): holding sitting to the rising figures asks no more of the model than it asks of people. */
export const RISE_TARGET = { knee: 0.73, hip: 0.88 } as const;
/** The pull people tolerated on a strap below the knee and on the thigh, the mean less one standard deviation, N
 * (Yandell et al. 2020: 702 ± 220 N and 867 ± 296 N). */
export const COMFORT_N = { shank: 702 - 220, thigh: 867 - 296 } as const;
/** The pressure on the skin at which discomfort starts, kPa: the low end of what Kermavnar et al. (2018) collect. */
export const PRESSURE_KPA = 16;
/** The pull is held to this share of the least comfort limit, and the power is cut at the limit itself. */
export const PULL_SHARE = 0.9;
/** The hip frame's arc must clear the seat by this, mm; the knee frame's arc must stand off the knee's front by this. */
export const SEAT_CLEARANCE_MM = 15, KNEE_STANDOFF_MM = 10;
/** The knee arc's radius, mm: from the Myosuit's 10 cm (Schmidt et al. 2017), longer in 5 mm steps only where the pull
 * the comfort limits allow would not otherwise bring standing up within reach, to at most 120 mm, past which the frame
 * stands so far forward it catches on a table's edge. */
export const KNEE_LEVER_MM = 100, KNEE_LEVER_MAX_MM = 120;
/** The drum's radius at most, mm: a drum 150 mm across fits on the belt's back plate beside the spine. */
export const DRUM_MAX_MM = 75;
/** The cord's strength over the most it can pull before the power is cut: twice the 5 that ASME B30.9 asks of synthetic
 * rope slings, as this cord bends over small arcs next to a person. */
export const CABLE_FACTOR = 10;
/** A drum at least this many times the cord's diameter across: the least sheave Samson gives for its HMPE cords. */
export const DRUM_RATIO = 8;
/** The suit's mass, kg, at most: the Myosuit weighed 4.1 to 4.6 kg (Schmidt et al. 2017). */
export const MASS_LIMIT_KG = 5;
/** Stand-ups a day, and the hours worn: older adults stand up 71 ± 25 times a day (Grant et al. 2011); two standard
 * deviations over the mean. */
export const STANDS_A_DAY = 121, HOURS_WORN = 10;
/** Assumed: the controller, the sensors, the radio and two idle drivers together; and the drives' efficiency, with
 * braking counted as costing as much as lifting. */
export const IDLE_W = 3, DRIVE_EFFICIENCY = 0.6;
/** Only this share of the battery is used, so it is never run flat and keeps a reserve for one sit-down. */
export const BATTERY_USE = 0.8;
/** The pulls the controller uses that are not sized here, N and N/s. The least pull keeps the cords on their arcs
 * (5 N, as Schmidt et al. 2017); standing it holds a little more so a catch starts at once. */
const TRANSPARENT_N = 5, HOLD_N = 20, SLEW_NPS = 2000, CATCH_SLEW_NPS = 8000;

/** The suit comes in three sizes of frame, each with a telescoping hip-to-knee bar, by the wearer's height, mm. */
export const SUIT_SIZES = [
  { name: 'S', heightMm: [1450, 1650] },
  { name: 'M', heightMm: [1600, 1800] },
  { name: 'L', heightMm: [1750, 1950] },
] as const;

/* ---- The pieces of the fitting ---- */

export type PieceId = 'chest-band' | 'back-panel' | 'hip-belt' | 'hip-frame' | 'knee-frame' | 'thigh-cuff' | 'shank-cuff';
export interface Piece {
  id: PieceId;
  name: string;
  /** What it does. */
  role: string;
  /** Round the body where it sits, mm; and how wide it is, mm. */
  girthMm: number | null;
  widthMm: number | null;
  /** The most it presses on the body with the cords at their cut-off pull, N, and the pressure that makes, kPa. */
  forceN: number | null;
  pressureKPa: number | null;
  /** The comfort limit on its pull where one is known, N. */
  comfortN: number | null;
  /** The longest it may be along its segment, mm. */
  roomMm: number | null;
}

/** The widest a cuff may be: a share of its segment's length, so it leaves room for the knee frame and the shoe. */
const CUFF_ROOM = 0.45;
/** A strap pressing with a force over half its girth: the width, in 10 mm steps, that keeps it under the limit. */
const widthFor = (forceN: number, girthMm: number) => Math.ceil(forceN / (PRESSURE_KPA * 1e3 * girthMm / 2e3) * 1e3 / 10 - 1e-9) * 10;
const pressureOf = (forceN: number, girthMm: number, widthMm: number) => forceN / ((girthMm / 2e3) * (widthMm / 1e3)) / 1e3;

/* ---- What the suit carries, where ---- */

export interface Part { name: string; grams: number; basis: string; on: 'pelvis' | 'trunk' | 'thigh' | 'shank' }

/** The suit's parts other than the drives and the battery, g: estimates for soft-exosuit parts of their kind, to be
 * replaced by the weighed parts. */
const SOFT_PARTS: readonly Part[] = [
  { name: 'Hip belt with the drives’ mounting plate', grams: 450, on: 'pelvis', basis: 'Estimate: a padded 140 mm belt with a stiff plate at the back.' },
  { name: 'Two drums, clutches and covers', grams: 300, on: 'pelvis', basis: 'Estimate: 150 g each, an aluminium drum, a spring-applied clutch and a cover.' },
  { name: 'Controller, sensors and wiring', grams: 250, on: 'pelvis', basis: 'Estimate: the controller board, five motion units, two load cells and the harness.' },
  { name: 'Back panel', grams: 200, on: 'trunk', basis: 'Estimate: a flexible polymer strip and its two fixings.' },
  { name: 'Chest band and chest unit', grams: 250, on: 'trunk', basis: 'Estimate: the band, the unit with its Stop button, light and buzzer.' },
  { name: 'Two hip frames', grams: 360, on: 'thigh', basis: 'Estimate: 180 g each, a hinged carbon frame with its arc.' },
  { name: 'Two knee frames', grams: 440, on: 'thigh', basis: 'Estimate: 220 g each, a hinged frame with its arc and a telescoping bar to the hip frame. Half rides on the thigh, half on the shank.' },
  { name: 'Two thigh cuffs', grams: 180, on: 'thigh', basis: 'Estimate: 90 g each.' },
  { name: 'Two shank cuffs with quick-releases', grams: 200, on: 'shank', basis: 'Estimate: 100 g each.' },
];

/** The battery's case, protection board and wiring, as a share of the cells' own mass: an estimate. */
const PACK_CASE = 0.25;

/* ---- The design ---- */

export interface Drive {
  motor: LibraryItem;
  pack: LibraryItem;
  /** The drum's radius, mm. */
  drumMm: number;
  /** What the drum needs and what the motor gives: torque standing up and at the cut-off pull, N·m; cord speed, m/s. */
  needNm: number; haveNm: number;
  needPeakNm: number; havePeakNm: number;
  needMps: number; haveMps: number;
  massG: number;
}

export interface Drill {
  id: string;
  label: string;
  /** What was put wrong, and what the controller should do. */
  injected: string;
  expected: string;
  /** What it did: the mode it ended in, the fault it named, and how soon it acted, s. */
  mode: Mode;
  fault: string | null;
  respondedS: number | null;
  pass: boolean;
  /** The movement it was drilled on, what was put into it and the controller's state at its start. */
  move: Move; inject: Injection[]; from: ControlState | undefined;
  run: Run;
}

export interface HipsDesign {
  wearer: Wearer;
  skeleton: BodySkeleton;
  /** The side view of the wearer, and of the wearer with the suit on. */
  body: SideBody;
  worn: SideBody;
  plan: RisePlan;
  size: string | null;
  levers: Levers;
  /** The longest the hip arc may be and the shortest the knee arc, m. */
  hipLeverLimit: number; kneeLeverLeast: number;
  settings: Settings;
  strength: Strength;
  /** Standing up and sitting down without the suit, and with it on. */
  bare: { rise: Move; sit: Move };
  moves: { rise: Move; sit: Move };
  runs: { rise: Run; sit: Run; stretch: Run; stop: Run; stopUnpowered: Run; fallBack: Run; fallForward: Run };
  efforts: {
    rise: { knee: number; hip: number; kneeWithout: number; hipWithout: number };
    sit: { knee: number; hip: number; kneeWithout: number; hipWithout: number };
    lowering: { knee: number; hip: number; kneeUnpowered: number; hipUnpowered: number };
  };
  /** The low back's moment at its peak, and the back panel's share of it, N·m. */
  back: { peakNm: number; panelNm: number };
  buckle: { suit: Buckle; none: Buckle };
  cable: { item: LibraryItem; factor: number; travelMm: number; speedMps: number; payoutMps: number; lengthMm: number };
  drive: Drive | null;
  energy: { riseJ: number; sitJ: number; dayWh: number; usableWh: number; standUps: number };
  fitting: Piece[];
  parts: Part[];
  massKg: number;
  /** The whole body's centre of mass standing with the suit on, against the heel and the toes, m along the floor. */
  standing: { com: number; heel: number; toe: number };
  drills: Drill[];
}

/** The back panel's stiffness against the low back bending forward, N·m a degree. */
export const PANEL_NM_PER_DEG = 0.5;

/** The side view with the suit's parts added to the segments that carry them. */
function wearing(body: SideBody, parts: readonly Part[], behindHip: number): SideBody {
  const segments = { ...body.segments };
  // Where each segment's share sits: the belt's parts behind the hip at the belt's height, the trunk's at the back of the
  // chest, the frames along the thigh and the shank cuff high on the shank.
  const place = { pelvis: { along: 0.5, across: -(behindHip + 0.04) }, trunk: { along: 0.6, across: -0.1 }, thigh: { along: 0.5, across: 0 }, shank: { along: 0.85, across: 0 } };
  for (const name of ['pelvis', 'trunk', 'thigh', 'shank'] as const) {
    let grams = parts.filter(p => p.on === name).reduce((sum, p) => sum + p.grams, 0);
    // Half the knee frames ride on the shank.
    const knee = parts.find(p => p.name.startsWith('Two knee frames'))?.grams ?? 0;
    if (name === 'thigh') grams -= knee / 2;
    if (name === 'shank') grams += knee / 2;
    if (grams <= 0) continue;
    const s = segments[name], m = grams / 1000, at = { along: place[name].along * s.length, across: place[name].across };
    const massKg = s.massKg + m, along = (s.along * s.massKg + at.along * m) / massKg, across = (s.across * s.massKg + at.across * m) / massKg;
    const inertia = s.inertia + s.massKg * ((s.along - along) ** 2 + (s.across - across) ** 2) + m * ((at.along - along) ** 2 + (at.across - across) ** 2);
    segments[name] = { ...s, massKg, along, across, inertia };
  }
  return { ...body, segments };
}

const peak = (move: Move, key: 'kneeMoment' | 'hipMoment' | 'lumbarMoment') => Math.max(...move.samples.map(s => s[key]));

/** The cord's lengthening speed at a moment, m/s, and its length change from standing, m. */
const cordSpeed = (levers: Levers, s: { hipRate: number; kneeRate: number }) => levers.hip * s.hipRate + levers.knee * s.kneeRate;
const cordLength = (levers: Levers, s: { hip: number; knee: number }) => levers.hip * s.hip + levers.knee * s.knee;

/** The electrical energy two drives take over a run, J. */
function energyOf(run: Run, levers: Levers): number {
  return run.frames.reduce((sum, f) => sum + Math.abs(f.tension[0] + f.tension[1]) * Math.abs(cordSpeed(levers, f.sample)) / DRIVE_EFFICIENCY * 0.01, 0);
}

export function settingsFor(maxN: number): Settings {
  const cutN = Math.min(COMFORT_N.shank, COMFORT_N.thigh), catchN = Math.floor(PULL_SHARE * cutN / 10) * 10;
  return { maxN: Math.min(maxN, catchN), holdN: HOLD_N, transparentN: TRANSPARENT_N, catchN, slewNps: SLEW_NPS, catchSlewNps: CATCH_SLEW_NPS, cutN };
}

/** The lightest drive and battery from the library that pull, peak and keep up with the cord. */
function chooseDrive(settings: Settings, speedMps: number, dayWh: number, cord: LibraryItem): Drive | null {
  const cell = items.find(i => i.category === 'cell' && i.battery);
  const least = DRUM_RATIO * (cord.cable?.diameterMm ?? 3) / 2;
  let best: Drive | null = null;
  // Joint modules only: their mass carries their gearbox and driver, so the suit's mass is whole.
  for (const motor of items.filter(i => i.category === 'motor' && i.kind === 'actuator' && i.mass)) {
    const volts = ratingOf(motor, 'voltageV')?.limit;
    for (let series = 2; cell && volts && series <= 14; series++) for (const parallel of [1, 2]) {
      const pack = packItem(cell, series, parallel);
      if (!pack?.battery || pack.battery.nominalV > volts || BATTERY_USE * pack.battery.nominalV * pack.battery.minCapacityAh < dayWh) continue;
      const capacity = capacityOf(motor, 1, 1, null, pack.battery.nominalV);
      if (!capacity?.speedRpm || !capacity.peakNm) continue;
      const turn = capacity.speedRpm * 2 * Math.PI / 60;
      // The drum just big enough for the cord's speed and just small enough for the pull: the middle way between, so the
      // margin on speed is the margin on pull.
      const low = Math.max(least, speedMps / turn * 1000), high = Math.min(DRUM_MAX_MM, Math.min(capacity.outputNm / settings.maxN, capacity.peakNm / settings.cutN) * 1000);
      if (low > high) continue;
      const drumMm = Math.max(Math.ceil(low), Math.min(Math.floor(high), Math.round(Math.sqrt(low * high))));
      const massG = 2 * motor.mass!.g + pack.mass!.g * (1 + PACK_CASE);
      const drive: Drive = {
        motor, pack, drumMm, massG,
        needNm: settings.maxN * drumMm / 1000, haveNm: capacity.outputNm,
        needPeakNm: settings.cutN * drumMm / 1000, havePeakNm: capacity.peakNm,
        needMps: speedMps, haveMps: turn * drumMm / 1000,
      };
      if (!best || massG < best.massG) best = drive;
    }
  }
  return best;
}

/** A scenario the controller is drilled on: what went wrong, and what it should have done. */
interface DrillPlan { id: string; label: string; injected: string; expected: string; move: Move; inject: Injection[]; ok: (run: Run, from: number) => { pass: boolean; respondedS: number | null } }

export function hipsDesign(wearer: Wearer): HipsDesign {
  if (!fits(wearer)) throw Error('The lifelike body cannot be fitted to this height and weight.');
  const skeleton = skeletonOf(wearer), body = sideBody(skeleton, reachOf(skeleton, 'belowHipMm')), plan = standardPlan(body);
  const size = SUIT_SIZES.find(s => wearer.heightMm >= s.heightMm[0] && wearer.heightMm <= s.heightMm[1])?.name ?? null;

  // The levers: the knee arc just clear of the knee's front, the hip arc as long as clears the seat.
  const kneeLeverLeast = (reachOf(skeleton, 'frontOfKneeMm') + KNEE_STANDOFF_MM) / 1000;
  const hipLeverLimit = body.seatedHipAbove - SEAT_CLEARANCE_MM / 1000;
  const levers: Levers = { hip: Math.floor(hipLeverLimit * 200) / 200, knee: Math.max(KNEE_LEVER_MM / 1000, Math.ceil(kneeLeverLeast * 200) / 200) };
  const kneeLevers = (from: number) => Array.from({ length: Math.max(1, Math.round((KNEE_LEVER_MAX_MM / 1000 - from) * 200) + 1) }, (_, i) => from + i * 0.005);

  // The wearer's strength: what a healthy older adult has, from what standing up asks of this body and the share they use.
  const bare = { rise: rise(body, plan), sit: sit(body, plan) };
  const strength: Strength = { knee: peak(bare.rise, 'kneeMoment') / RISE_TARGET.knee * wearer.strength, hip: peak(bare.rise, 'hipMoment') / RISE_TARGET.hip * wearer.strength };

  // The suit's mass, first with a drive guessed from the heaviest joint module, then with the one chosen.
  const cord = items.filter(i => i.category === 'cable' && i.cable?.construction && /hmpe/i.test(i.cable.construction))
    .sort((a, b) => a.cable!.diameterMm - b.cable!.diameterMm).find(i => i.ratings[0]!.limit >= CABLE_FACTOR * settingsFor(0).cutN) ?? items.find(i => i.category === 'cable')!;
  const partsWith = (drive: Pick<Drive, 'motor' | 'pack'> | null): Part[] => [
    ...SOFT_PARTS,
    ...drive ? [
      { name: `Two drives, ${drive.motor.designation}`, grams: 2 * drive.motor.mass!.g, on: 'pelvis' as const, basis: 'The maker’s mass, with its gearbox and driver.' },
      { name: `Battery, ${drive.pack.designation}`, grams: Math.round(drive.pack.mass!.g * (1 + PACK_CASE)), on: 'pelvis' as const, basis: `The cells’ mass and a quarter more for the case, protection board and wiring, an estimate.` },
    ] : [],
  ];
  const fallback = items.filter(i => i.category === 'motor' && i.kind === 'actuator' && i.mass).sort((a, b) => b.mass!.g - a.mass!.g)[0]!;
  const fallbackPack = packItem(items.find(i => i.category === 'cell')!, 8, 1)!;
  let parts = partsWith({ motor: fallback, pack: fallbackPack });
  let worn = wearing(body, parts, reachOf(skeleton, 'behindHipMm') / 1000);
  let moves = { rise: rise(worn, plan), sit: sit(worn, plan) };

  // The least pull, in 10 N steps, that brings standing up within the target share of the wearer's strength.
  const riseWith = (maxN: number) => simulate(moves.rise, settingsFor(maxN), levers, strength);
  const within = (run: Run) => peakEffort(run, 'knee') <= RISE_TARGET.knee && peakEffort(run, 'hip') <= RISE_TARGET.hip;
  const pullFor = () => {
    // The knee arc starts at its usual length and grows only if the most pull allowed falls short with it.
    const shortest = levers.knee;
    for (const knee of kneeLevers(shortest)) {
      levers.knee = knee;
      for (let maxN = 50; maxN <= settingsFor(Infinity).catchN; maxN += 10) if (within(riseWith(maxN))) return maxN;
    }
    levers.knee = shortest;
    return settingsFor(Infinity).catchN;
  };
  let settings = settingsFor(pullFor());
  let runs = { rise: riseWith(settings.maxN), sit: simulate(moves.sit, settings, levers, strength, [], standingState(settings)) };
  const buckleOf = (s: Settings | null) => giveWay(worn, plan, s, levers, strength);
  let buckle = { suit: buckleOf(settings), none: buckleOf(null) };

  // The drive winds the cord in and lets it out under pull as fast as standing up and sitting down move it. In a catch it
  // lets the cord out faster still, braking: that is the payout speed, kept beside it.
  const speedOf = () => Math.max(...[...moves.rise.samples, ...moves.sit.samples].map(s => Math.abs(cordSpeed(levers, s))));
  const payoutOf = () => Math.max(...buckle.suit.frames.slice(1).map((f, i) => Math.abs((f.knee - buckle.suit.frames[i]!.knee) / 0.01) * (levers.knee + levers.hip / 2)));
  const dayOf = () => {
    const riseJ = energyOf(runs.rise, levers), sitJ = energyOf(runs.sit, levers);
    return { riseJ, sitJ, dayWh: (STANDS_A_DAY * (riseJ + sitJ)) / 3600 + IDLE_W * HOURS_WORN };
  };
  let drive = chooseDrive(settings, speedOf(), dayOf().dayWh, cord);
  if (drive) {
    // Worked again with the chosen drive's own mass.
    parts = partsWith(drive);
    worn = wearing(body, parts, reachOf(skeleton, 'behindHipMm') / 1000);
    moves = { rise: rise(worn, plan), sit: sit(worn, plan) };
    settings = settingsFor(pullFor());
    runs = { rise: riseWith(settings.maxN), sit: simulate(moves.sit, settings, levers, strength, [], standingState(settings)) };
    buckle = { suit: buckleOf(settings), none: buckleOf(null) };
    drive = chooseDrive(settings, speedOf(), dayOf().dayWh, cord) ?? drive;
  }
  const { riseJ, sitJ, dayWh } = dayOf();
  const usableWh = drive ? BATTERY_USE * drive.pack.battery!.nominalV * drive.pack.battery!.minCapacityAh : 0;

  // Stopping part way up: the controller lowers the wearer to the seat, against the same stop with the power cut.
  const stopAt = plan.seatOff * plan.duration + 0.6;
  const down = work(worn, stopPath(worn, plan, stopAt), plan.seat, 'stop');
  const stop = simulate(down, settings, levers, strength, [{ at: stopAt, kind: 'stop' }]);
  const stopUnpowered = simulate(down, settings, levers, strength, [{ at: stopAt, kind: 'power-off' }]);
  const after = (run: Run, joint: 'knee' | 'hip') => Math.max(...run.frames.filter(f => f.t > stopAt).map(f => f.effort[joint]));

  const stretch = simulate(work(worn, stretchPath(worn, plan), plan.seat, 'stretch'), settings, levers, strength);
  const fall = (direction: 1 | -1) => simulate(work(worn, fallPath(1, direction), plan.seat, 'fall'), settings, levers, strength, [], standingState(settings));
  const sitWithout = (joint: 'knee' | 'hip') => Math.max(...moves.sit.samples.map(s => s[joint === 'knee' ? 'kneeMoment' : 'hipMoment'])) / strength[joint];

  // The fitting: what each piece carries with the cords at their cut-off pull, and the width that keeps it comfortable.
  const chest = sectionOf(skeleton, 'chest'), belt = sectionOf(skeleton, 'belt'), thigh = sectionOf(skeleton, 'thigh'), shank = sectionOf(skeleton, 'shank');
  const lumbarPeak = peak(moves.rise, 'lumbarMoment');
  const lumbarBend = Math.max(...moves.rise.samples.map(s => s.lumbar)) * 180 / Math.PI;
  const panelNm = PANEL_NM_PER_DEG * lumbarBend;
  // The chest band holds the back panel's top: its moment over the spine from the belt to the chest band.
  const panelSpan = (chest.atMm[2] - belt.atMm[2]) / 1000;
  const piece = (id: PieceId, name: string, role: string, girthMm: number | null, forceN: number | null, comfortN: number | null, roomMm: number | null, fixedWidth?: number): Piece => {
    const widthMm = girthMm && forceN !== null ? Math.max(fixedWidth ?? 40, widthFor(forceN, girthMm)) : fixedWidth ?? null;
    return { id, name, role, girthMm, widthMm, forceN, pressureKPa: girthMm && forceN !== null && widthMm ? pressureOf(forceN, girthMm, widthMm) : null, comfortN, roomMm };
  };
  const s = worn.segments;
  const fitting: Piece[] = [
    piece('chest-band', 'Chest band', 'Carries the chest unit, which reads the lean and the chest lift, with the Stop button, a light and a buzzer.', chest.girthMm, panelNm / panelSpan, null, null, 50),
    piece('back-panel', 'Back panel', `A flexible strip from the chest band to the belt. It gives ${PANEL_NM_PER_DEG} N·m a degree against slumping forward and leaves lifting the chest to the wearer's own back and core.`, null, null, null, null, 60),
    piece('hip-belt', 'Hip belt', 'Carries the two drives and the battery at the back; takes both cords’ pull down onto the top of the hips.', belt.girthMm, 2 * settings.cutN, null, null),
    piece('hip-frame', 'Hip frames', `Hinged at the hip, outside the thigh; the cord runs round an arc ${Math.round(levers.hip * 1000)} mm behind the hinge.`, null, null, null, null),
    piece('knee-frame', 'Knee frames', `Hinged at the knee, outside it; the cord runs round an arc ${Math.round(levers.knee * 1000)} mm in front of the hinge. A telescoping bar joins it to the hip frame.`, null, null, null, null),
    piece('thigh-cuff', 'Thigh cuffs', 'Hold the knee frame and the cord’s guide to the thigh.', thigh.girthMm, settings.cutN, COMFORT_N.thigh, CUFF_ROOM * s.thigh.length * 1000),
    piece('shank-cuff', 'Shank cuffs', 'Hold the cord’s end below the knee, on a quick-release.', shank.girthMm, settings.cutN, COMFORT_N.shank, CUFF_ROOM * s.shank.length * 1000),
  ];

  // Standing balance with the suit on: the whole centre of mass over the feet.
  const standingSample = moves.rise.samples.at(-1)!;

  const drills = drillsFor(worn, plan, moves.rise, settings, levers, strength);
  const travel = [...moves.rise.samples, ...moves.sit.samples].map(x => cordLength(levers, x));
  const cordRun = (s.thigh.length + 0.2) * 1000 + Math.PI * (levers.hip + levers.knee) * 1000 / 2;
  return {
    wearer, skeleton, body, worn, plan, size, levers, hipLeverLimit, kneeLeverLeast, settings, strength, bare, moves,
    runs: { ...runs, stretch, stop, stopUnpowered, fallBack: fall(-1), fallForward: fall(1) },
    efforts: {
      rise: { knee: peakEffort(runs.rise, 'knee'), hip: peakEffort(runs.rise, 'hip'), kneeWithout: peak(moves.rise, 'kneeMoment') / strength.knee, hipWithout: peak(moves.rise, 'hipMoment') / strength.hip },
      sit: { knee: peakEffort(runs.sit, 'knee'), hip: peakEffort(runs.sit, 'hip'), kneeWithout: sitWithout('knee'), hipWithout: sitWithout('hip') },
      lowering: { knee: after(stop, 'knee'), hip: after(stop, 'hip'), kneeUnpowered: after(stopUnpowered, 'knee'), hipUnpowered: after(stopUnpowered, 'hip') },
    },
    back: { peakNm: lumbarPeak, panelNm },
    buckle,
    cable: { item: cord, factor: cord.ratings[0]!.limit / settings.cutN, travelMm: (Math.max(...travel) - Math.min(...travel)) * 1000, speedMps: speedOf(), payoutMps: payoutOf(), lengthMm: cordRun },
    drive,
    energy: { riseJ, sitJ, dayWh, usableWh, standUps: drive ? Math.floor((usableWh - IDLE_W * HOURS_WORN) * 3600 / (riseJ + sitJ)) : 0 },
    fitting, parts, massKg: parts.reduce((sum, p) => sum + p.grams, 0) / 1000,
    standing: { com: standingSample.com[0], heel: body.foot.heel, toe: body.foot.toe },
    drills,
  };
}

/** The controller as it is once the wearer stands. */
/** The controller holding a wearer who is standing. */
export function standingState(settings: Settings): ControlState {
  return { mode: 'standing', since: 0, command: [settings.holdN, settings.holdN], recent: [settings.holdN, settings.holdN], powered: true, lean: 0, settled: true, fault: null, warnings: [], held: {}, log: [] };
}

/** What the controller does when each thing goes wrong, drilled on the wearer's own rise. */
function drillsFor(worn: SideBody, plan: RisePlan, riseMove: Move, settings: Settings, levers: Levers, strength: Strength): Drill[] {
  const midway = plan.seatOff * plan.duration + 0.4;
  const standing = work(worn, standPath(3), plan.seat, 'stand');
  const lean = work(worn, stretchPath(worn, plan), plan.seat, 'lean');
  const firstAfter = (run: Run, from: number, test: (f: Run['frames'][number]) => boolean) => run.frames.find(f => f.t >= from && test(f));
  const respond = (run: Run, from: number, test: (f: Run['frames'][number]) => boolean, within: number) => {
    const f = firstAfter(run, from, test);
    return { pass: Boolean(f) && f!.t - from <= within, respondedS: f ? f.t - from : null };
  };
  const plans: DrillPlan[] = [
    { id: 'cable-slack', label: 'A cord slips off its arc part way up', injected: 'The left cord goes slack while standing up.', expected: 'It names the slack cord and lowers the wearer to the seat on the other.', move: riseMove, inject: [{ at: midway, kind: 'cable-slack', side: 0 }],
      ok: (run, from) => respond(run, from, f => f.fault === 'cable-slack' && f.mode === 'lowering', 0.2) },
    { id: 'over-tension', label: 'A drum jams and pulls too hard', injected: 'The left cord’s pull jumps over the cut-off.', expected: 'It cuts the drives’ power within two steps; the clutches let the cords run free.', move: riseMove, inject: [{ at: midway, kind: 'over-tension', side: 0 }],
      ok: (run, from) => respond(run, from, f => f.fault === 'over-tension' && !f.powered, 0.03) },
    { id: 'sensor-disagree', label: 'A knee unit reads wrong', injected: 'The left knee’s unit and its cord disagree by 25°.', expected: 'It names the disagreement and lowers the wearer to the seat.', move: riseMove, inject: [{ at: midway, kind: 'sensor-disagree', side: 0 }],
      ok: (run, from) => respond(run, from, f => f.fault === 'sensor-disagree' && f.mode === 'lowering', 0.3) },
    { id: 'motor-hot', label: 'A drive is too hot', injected: 'A drive reads 85 °C while seated, then the wearer leans to stand.', expected: 'It refuses the rise until the drive cools: no pull.', move: lean, inject: [{ at: 0, kind: 'motor-hot' }],
      ok: run => ({ pass: run.frames.every(f => f.mode === 'fault' || f.mode === 'seated') && Math.max(...run.frames.map(f => f.command[0])) < settings.maxN * 0.1, respondedS: run.frames.find(f => f.fault)?.t ?? null }) },
    { id: 'battery-low', label: 'The battery is down to its reserve', injected: 'The battery reads 4% while seated, then the wearer leans to stand.', expected: 'It refuses the rise and keeps the reserve for one sit-down.', move: lean, inject: [{ at: 0, kind: 'battery-low' }],
      ok: run => ({ pass: run.frames.every(f => f.mode === 'fault' || f.mode === 'seated') && Math.max(...run.frames.map(f => f.command[0])) < settings.maxN * 0.1, respondedS: run.frames.find(f => f.fault)?.t ?? null }) },
    { id: 'strap-slip', label: 'A strap slips', injected: 'The cords’ standing length drifts 35 mm from where it was fitted.', expected: 'It names the slipped strap and stops helping until it is refitted.', move: standing, inject: [{ at: 1, kind: 'strap-slip' }],
      ok: (run, from) => respond(run, from, f => f.fault === 'strap-slip', 0.05) },
    { id: 'link-lost', label: 'The overseer’s tablet loses touch', injected: 'The link drops part way up.', expected: 'It warns, and the rise carries on: the chest unit’s Stop still works.', move: riseMove, inject: [{ at: midway, kind: 'link-lost' }],
      ok: run => ({ pass: run.frames.at(-1)!.mode === 'standing' && run.frames.some(f => f.warnings.includes('link-lost')), respondedS: null }) },
    { id: 'stop-rising', label: 'Stop part way up', injected: 'The wearer presses Stop part way up.', expected: 'It stops lifting and lowers the wearer to the seat.', move: riseMove, inject: [{ at: midway, kind: 'stop' }],
      ok: (run, from) => respond(run, from, f => f.mode === 'lowering', 0.02) },
    { id: 'power-off', label: 'The overseer cuts the power', injected: 'The overseer presses Power off part way up.', expected: 'The drives lose power at once; the clutches let the cords run free.', move: riseMove, inject: [{ at: midway, kind: 'power-off' }],
      ok: (run, from) => respond(run, from, f => !f.powered && f.tension[0] === 0, 0.02) },
  ];
  return plans.map(p => {
    const start = p.move === standing ? standingState(settings) : undefined;
    const run = simulate(p.move, settings, levers, strength, p.inject, start);
    const from = p.inject[0]!.at, { pass, respondedS } = p.ok(run, from), last = run.frames.at(-1)!;
    return { id: p.id, label: p.label, injected: p.injected, expected: p.expected, mode: last.mode, fault: last.fault, respondedS, pass, move: p.move, inject: p.inject, from: start, run };
  });
}
