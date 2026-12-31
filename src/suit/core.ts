/* The suit's core: the one harness the arm assist and the hip assist both wear, whatever modules are clipped to it.
 *
 * One pair of shoulder straps, one chest band, one hip belt and one back panel with three zones: a spine channel for the
 * leg cords, an arm mount above each shoulder blade, and the battery and the controller low on the panel. A dock at each
 * shoulder takes an arm module and a dock at each belt side takes a leg module; a design fits only the docks its modules
 * use. One cord family serves every module: HMPE rope at ten times its working pull, one end link per dock, sheathed
 * runs, one spare and one inspection rule.
 *
 * Nothing here draws: src/body/harness.ts lays these sizes on the lifelike body. The checks take the body, the modules
 * and the loads as inputs, so a design with arm modules only, or leg modules only, is checked on its own. Everything is
 * simulated. See docs/suit-core.md. */
import { activitiesFor, activityBody, type ActivityId } from '../body/activities';
import { reachFor } from '../body/reach';
import { sectionOf, reachOf } from '../body/lifelike/body';
import { armJoints, forearmFrame, legJoints, poseAtJoints, RELAXED_ARM, STANDING, type BodySide, type JointPose, type PosedBody, type Vec } from '../body/lifelike/joints';
import type { MeasuredSkeleton } from '../body/lifelike/measured';
import { items, itemById, type LibraryItem } from '../library/catalog';
import type { Side } from '../body/sides';

/* ---- What a design wears ---- */

/** The modules a design clips to the core: the arms and the legs each left, right or both, or none. */
export interface SuitConfig { arms: readonly Side[]; legs: readonly Side[] }
/** Powered means an arm module is worn: arms carry the motors, the battery, the controller and the stop; legs and hands
 * work with no power. */
export const isPowered = (config: SuitConfig): boolean => config.arms.length > 0;
/** Where the wearer's stop must be when no hand is free (docs/suit-core.md): with an arm module and a leg module on, both
 * arms, or the suit on the whole body. */
export const needsHandsFreeStop = (config: SuitConfig): boolean => config.arms.length === 2 || (config.arms.length > 0 && config.legs.length > 0);

/* ---- Sizes and limits ---- */

/** The core's sizes on a person 1750 mm tall, mm; they grow with the height. Drops are below the shoulder joints. */
export const CORE = {
  /** Each shoulder strap's middle from the body's middle, between the neck and the shoulder joint. */
  strapOffMm: 90, strapWidthMm: 40, strapThickMm: 3,
  chestDropMm: 130, chestWidthMm: 25,
  /** The belt sits on the top of the hip bones, where a pack's hip belt does. */
  beltDropMm: 390, beltWidthMm: 50, beltThickMm: 4,
  /** The back panel: half its width, its top and bottom edges, its padding and the plate itself. */
  plateHalfWidthMm: 95, plateTopDropMm: 30, plateBottomDropMm: 350, padMm: 10, plateMm: 4,
} as const;
export const DESIGNED_FOR_MM = 1750;

/** The pressure on the skin at which discomfort starts, kPa: the low end of what Kermavnar et al. (2018) collect. */
export const STRAP_KPA = 16;
/** A band worn all day is tolerated at only this, kPa (Lee et al. 2020). */
export const ALL_DAY_KPA = 4.2;
/** The most pressed down on the shoulders, N: the mean less one standard deviation of the 621 ± 245 N people tolerated
 * (Yandell et al. 2020). */
export const SHOULDERS_N = 621 - 245;
/** The share of the belt's and the shoulder straps' width that rests on the skin over a shoulder, mm: a strap lies on the
 * skin from the back of the shoulder to the front of it. An estimate of the length over which the cords' pull is spread. */
export const STRAP_CONTACT_MM = 250;
/** A strap's width goes up in steps of this, mm, and is never under `MIN_STRAP_MM`. */
const WIDTH_STEP_MM = 10, MIN_STRAP_MM = 40;

export const BATTERY_ITEM = 'pack~cell-molicel-inr21700-p45b~8s1p';
export const CONTROLLER_ITEM = 'controller-arduino-uno-r3';
export const STOP_ITEM = 'estop-maple-pbs113';
/** The chest band's and the hip belt's side-release buckles: the parts library's one for the band's 25 mm webbing and its
 * one for the belt's 50 mm, each the only buckle of its width whose seller gives a length, a width, a thickness and a mass. */
export const CHEST_BUCKLE_ITEM = 'buckle-z-25-one-side';
export const BELT_BUCKLE_ITEM = 'buckle-cobra-pro-style-50';

/** The three zones of the back panel and the docks. Shares are of the panel's half width (across) and height (up from its
 * bottom edge). The arm mounts stand above the shoulder blades, outside the spine channel; the battery sits low where its
 * weight is nearest the belt, the controller above it, both centred over the spine channel's side of the lumbar hollow the
 * panel bridges so a chair's back and a bed press the panel and not them. */
export const ZONES = {
  spine: { halfWidthMm: 25 },
  armMount: { acrossShare: 0.7, aboveBladeMm: 40 },
  battery: { fromBottomMm: 20 },
  controller: { gapMm: 20 },
} as const;

export type DockId = 'shoulder-left' | 'shoulder-right' | 'belt-left' | 'belt-right';
export interface Dock { id: DockId; takes: 'arm' | 'leg'; side: Side; where: string }
export const DOCKS: readonly Dock[] = [
  { id: 'shoulder-left', takes: 'arm', side: 'left', where: 'On the left shoulder strap, above the shoulder blade, where the arm mount stands.' },
  { id: 'shoulder-right', takes: 'arm', side: 'right', where: 'On the right shoulder strap, above the shoulder blade, where the arm mount stands.' },
  { id: 'belt-left', takes: 'leg', side: 'left', where: 'On the belt beside the left hip, with its Rise–Steady slide and pull-tab in front of it.' },
  { id: 'belt-right', takes: 'leg', side: 'right', where: 'On the belt beside the right hip, with its Rise–Steady slide and pull-tab in front of it.' },
];
/** The docks a design uses: an arm module's shoulder dock for each arm, a leg module's belt dock for each leg. The rest
 * stay off the suit. */
export const docksFor = (config: SuitConfig): Dock[] => DOCKS.filter(d => (d.takes === 'arm' ? config.arms : config.legs).includes(d.side));

/* ---- The cord family ---- */

/** The rope is rated this many times its working pull: twice the 5 that ASME B30.9 asks of synthetic rope slings, as the
 * rope bends over small arcs next to a person. */
export const CORD_FACTOR = 10;
export const CORD_FAMILY = {
  construction: 'hmpe', factor: CORD_FACTOR,
  endLinks: 'One end link at each dock, and no other joint in a run.',
  sheath: 'Every run lies in a sheath where it passes the body: the spine channel on the back, a sleeve along a limb.',
  spares: 'One spare rope of each kind the suit uses, cut to the longest run, kept with the suit.',
  inspection: 'Before each day’s wear the wearer, or the helper, runs a thumb along each rope and its end link: a rope with a cut strand, a flat or glazed stretch or a link that does not close is replaced from the spare before the suit goes on.',
} as const;

/** The thinnest HMPE rope in the library rated at least ten times a module's working pull, or null where none is. */
export function ropeFor(workingN: number): LibraryItem | null {
  return items.filter(i => i.category === 'cable' && i.cable?.construction === CORD_FAMILY.construction)
    .sort((a, b) => a.cable!.diameterMm - b.cable!.diameterMm).find(i => i.ratings[0]!.limit >= CORD_FACTOR * workingN) ?? null;
}

/** One module's cord: the pull it works at, and the rope it uses. */
export interface ModuleCord { module: string; workingN: number; rope: LibraryItem | null }
export interface CoreCheck { id: string; label: string; pass: boolean; text: string; basis: string }

/** Whether every module's rope is HMPE rated at ten times its working pull, and the cords have one end link per dock. */
export function cordFamilyCheck(config: SuitConfig, cords: readonly ModuleCord[]): CoreCheck {
  const short = cords.filter(c => !c.rope || c.rope.ratings[0]!.limit < CORD_FACTOR * c.workingN);
  const docks = docksFor(config).length;
  const pass = short.length === 0;
  return {
    id: 'core-cords', label: 'One cord family', pass,
    text: `${cords.length ? cords.map(c => `${c.module}: ${c.rope ? `${c.rope.designation}, rated ${c.rope.ratings[0]!.limit} N` : 'no HMPE rope strong enough'} for ${c.workingN} N`).join('; ') : 'No module has a cord.'}, each at least ${CORD_FACTOR} times its working pull. ${docks} end link${docks === 1 ? '' : 's'}, one at each dock in use. ${CORD_FAMILY.inspection}`,
    basis: `HMPE at ${CORD_FACTOR} times the working pull: twice the 5 ASME B30.9 asks of synthetic rope slings, as the rope bends over small arcs.`,
  };
}

/* ---- The parts, each weighed ---- */

export type CorePartId =
  | 'shoulder-straps' | 'chest-band' | 'chest-buckle' | 'monitor' | 'hip-belt' | 'belt-buckle' | 'back-panel' | 'frame' | 'shoulder-docks' | 'belt-docks' | 'end-links'
  | 'controller' | 'battery' | 'stop-button' | 'wiring';
export interface CorePart { id: CorePartId; name: string; grams: number; on: 'trunk' | 'pelvis'; basis: string }

/** The core's body: the person's height, and the girths of the chest and the belt, mm. */
export interface CoreBody { heightMm: number; chestGirthMm: number; beltGirthMm: number }
export function coreBodyOf(skeleton: MeasuredSkeleton | { heightMm: number; scale: number; girth: number }): CoreBody {
  const body = skeleton as Parameters<typeof sectionOf>[0] & { heightMm: number };
  return { heightMm: body.heightMm, chestGirthMm: sectionOf(body, 'chest').girthMm, beltGirthMm: sectionOf(body, 'belt').girthMm };
}

/** What padded webbing weighs over its area, g a cm²: an estimate of a pack's shoulder strap, a cover over 8 mm of foam. */
const PADDED_G_CM2 = 0.25;
/** Plain nylon webbing's, g a cm². */
const WEBBING_G_CM2 = 0.08;
/** The plate is ribbed, not solid: this share of a solid plate's mass. */
const RIBBED = 0.35;
/** A library part's mass, g, or the estimate where its maker gives none, with where the figure is from. */
const massOf = (id: string, estimateG: number, what: string): { grams: number; basis: string } => {
  const item = itemById(id), g = item?.mass?.g;
  return g ? { grams: g, basis: `The library's mass for ${item!.name}.` } : { grams: estimateG, basis: `Estimate: the maker gives no mass for ${item?.name ?? what}; ${estimateG} g for a part of its kind.` };
};

/** The width a strap needs for its force over a length of skin to stay at or under `kpa`, mm, in steps of ten. */
export const widthFor = (forceN: number, lengthMm: number, kpa: number = STRAP_KPA): number =>
  Math.max(MIN_STRAP_MM, Math.ceil(forceN / (kpa * 1e3 * lengthMm / 1e3) * 1e3 / WIDTH_STEP_MM - 1e-9) * WIDTH_STEP_MM);
/** The pressure of a force over a width and a length of skin, kPa. */
export const pressureOf = (forceN: number, widthMm: number, lengthMm: number): number => forceN / ((widthMm / 1e3) * (lengthMm / 1e3)) / 1e3;

/**
 * Every part of the core for a design, weighed: the straps, the chest band with its buckle and the monitor, the belt with
 * its buckle, the back panel's plate with its pad and channels, the frame that carries the arm mounts' load down to the
 * belt, the docks the modules use with an end link at each, and for an arm module the controller, the battery, the stop
 * button and the wiring. Estimates are of parts of their kind, to be replaced by the weighed parts; the two buckles, the
 * controller, the battery and the stop button are the library's.
 */
export function coreParts(config: SuitConfig, body: CoreBody, strapWidthMm: number = CORE.strapWidthMm): CorePart[] {
  const s = body.heightMm / DESIGNED_FOR_MM, docks = docksFor(config), cm2 = (wMm: number, lMm: number) => wMm * lMm / 100;
  const strapLengthMm = 600 * s, plateW = 2 * CORE.plateHalfWidthMm * s, plateH = (CORE.plateBottomDropMm - CORE.plateTopDropMm) * s;
  const parts: CorePart[] = [
    { id: 'shoulder-straps', name: 'Two shoulder straps', grams: Math.round(2 * cm2(strapWidthMm, strapLengthMm) * PADDED_G_CM2), on: 'trunk', basis: `Estimate: two padded straps ${strapWidthMm} mm wide and about ${Math.round(strapLengthMm)} mm long, from the panel's top over the shoulder to the belt, ${PADDED_G_CM2} g a cm² as a pack's.` },
    { id: 'chest-band', name: 'Chest band', grams: Math.round(cm2(CORE.chestWidthMm * s, body.chestGirthMm * 0.5) * WEBBING_G_CM2), on: 'trunk', basis: 'Estimate: plain webbing across the front between the straps.' },
    { id: 'chest-buckle', name: 'Buckle on the chest band', on: 'trunk', ...massOf(CHEST_BUCKLE_ITEM, 12, 'the chest band’s buckle') },
    { id: 'monitor', name: 'Monitor on the chest band', grams: 40, on: 'trunk', basis: 'Estimate: a 40 g monitor with a coin cell; one monitor serves every module.' },
    { id: 'hip-belt', name: 'Hip belt', grams: Math.round(cm2(CORE.beltWidthMm * s, body.beltGirthMm) * PADDED_G_CM2), on: 'pelvis', basis: `Estimate: a padded belt ${Math.round(CORE.beltWidthMm * s)} mm wide round the belt's girth, ${PADDED_G_CM2} g a cm².` },
    { id: 'belt-buckle', name: 'Buckle on the hip belt', on: 'pelvis', ...massOf(BELT_BUCKLE_ITEM, 25, 'the hip belt’s buckle') },
    {
      id: 'back-panel', name: 'Back panel, plate with pad and channels', on: 'trunk',
      grams: Math.round(cm2(plateW, plateH) * (CORE.plateMm / 10 * 1.2 * RIBBED + CORE.padMm / 10 * 0.06) + 20 * Math.max(1, config.legs.length)),
      basis: `Estimate: a ${CORE.plateMm} mm polymer plate (1.2 g a cm³, ribbed to ${RIBBED * 100}% of solid) with a ${CORE.padMm} mm pad (0.06 g a cm³), ${Math.round(plateW)} by ${Math.round(plateH)} mm, and a 20 g sheathed channel for each leg cord, or one where the suit has no leg.`,
    },
  ];
  if (config.arms.length) {
    // 16 mm aluminium tube, 1.5 mm wall: 0.184 g a mm. Two uprights from the belt to the arm mounts and a cross piece.
    const uprightMm = plateH + ZONES.armMount.aboveBladeMm * s;
    parts.push({ id: 'frame', name: 'Back frame to the belt', grams: Math.round(2 * uprightMm * 0.184 + plateW * 0.184), on: 'trunk', basis: `Estimate: two uprights ${Math.round(uprightMm)} mm long from the belt up to the arm mounts and a cross piece, 16 mm aluminium tube with a 1.5 mm wall (0.184 g a mm). The arms' weight and load go down it onto the belt, not onto the shoulders.` });
  }
  const shoulderDocks = docks.filter(d => d.takes === 'arm').length, beltDocks = docks.length - shoulderDocks;
  if (shoulderDocks) parts.push({ id: 'shoulder-docks', name: `${shoulderDocks === 1 ? 'One shoulder dock' : 'Two shoulder docks'}`, grams: 35 * shoulderDocks, on: 'trunk', basis: 'Estimate: 35 g each, a quick-release plate on the arm mount.' });
  if (beltDocks) parts.push({ id: 'belt-docks', name: `${beltDocks === 1 ? 'One belt dock' : 'Two belt docks'}`, grams: 30 * beltDocks, on: 'pelvis', basis: 'Estimate: 30 g each, a quick-release plate on the belt beside the hip.' });
  if (docks.length) parts.push({ id: 'end-links', name: `${['', 'One', 'Two', 'Three', 'Four'][docks.length]} end link${docks.length === 1 ? '' : 's'}`, grams: 8 * docks.length, on: 'trunk', basis: 'Estimate: 8 g each, one at each dock, where the rope ends.' });
  if (isPowered(config)) {
    parts.push(
      { id: 'controller', name: 'Controller', on: 'trunk', ...massOf(CONTROLLER_ITEM, 25, 'the controller') },
      { id: 'battery', name: 'Battery pack', on: 'trunk', ...massOf(BATTERY_ITEM, 560, 'the battery pack') },
      { id: 'stop-button', name: 'Stop button', on: 'pelvis', ...massOf(STOP_ITEM, 60, 'the stop button') },
      { id: 'wiring', name: 'Wiring from the controller to the docks', grams: 25 * config.arms.length, on: 'trunk', basis: 'Estimate: 25 g for each arm module, sheathed wire from the controller to the dock.' },
    );
  }
  return parts;
}
export const coreKg = (parts: readonly CorePart[]): number => parts.reduce((sum, p) => sum + p.grams, 0) / 1000;

/* ---- Where the weight and the pull go ---- */

const GRAVITY = 9.81;
export interface Loads {
  /** The mass of what the arm modules put on the suit, kg, with what each carries in its hand: all of it goes down the back
   * frame onto the belt. Each arm's weight and load is one entry. */
  armsKg: readonly number[];
  /** Each leg cord's pull at its breakaway link, and seated upright, N; the cords hang from the shoulder straps. */
  legBreakN: number;
  legSeatedN: number;
  /** What the leg cords' hip arcs press on the belt, N, at the breakaway pull and seated; 0 with no leg. */
  beltArcN: number;
  beltArcSeatedN: number;
}

/** What the shoulders carry, N: the leg cords' pull at their break links and nothing else, as the arms' weight, the load
 * and the core's own weight go down the frame onto the belt. */
export const shouldersN = (config: SuitConfig, loads: Loads): number => config.legs.length * loads.legBreakN;
/** What the belt carries, N: the arms' weight and load, the core's weight, and the hip arcs' press. */
export const beltN = (parts: readonly CorePart[], loads: Loads): number => loads.armsKg.reduce((s, k) => s + k, 0) * GRAVITY + coreKg(parts) * GRAVITY + loads.beltArcN;

/** The shoulder straps' width, mm: the narrowest that keeps them at or under 16 kPa with both cords at their break links
 * and at or under 4.2 kPa seated upright with them hooked on. */
export function strapWidthFor(config: SuitConfig, loads: Loads): number {
  const eachBreak = shouldersN(config, loads) / 2, eachSeated = config.legs.length * loads.legSeatedN / 2;
  return Math.max(CORE.strapWidthMm, widthFor(eachBreak, STRAP_CONTACT_MM, STRAP_KPA), widthFor(eachSeated, STRAP_CONTACT_MM, ALL_DAY_KPA));
}

export function shouldersCheck(config: SuitConfig, loads: Loads): CoreCheck {
  const n = shouldersN(config, loads), left = SHOULDERS_N - n, armsN = loads.armsKg.reduce((s, k) => s + k, 0) * GRAVITY;
  return {
    id: 'core-shoulders', label: 'Weight on the shoulders', pass: n <= SHOULDERS_N,
    text: `${n} N on the shoulders, ${n <= SHOULDERS_N ? `under the ${SHOULDERS_N} N they bear, ${left} N to spare` : `past the ${SHOULDERS_N} N they bear`}: ${config.legs.length ? `${config.legs.length} leg cord${config.legs.length === 1 ? '' : 's'} at ${loads.legBreakN} N, where each break link opens` : 'no leg cord'}. The arms’ ${Math.round(armsN)} N of weight and load and the core’s own weight go down the back frame onto the belt.`,
    basis: `The pull people tolerated pressed down on the shoulders, the mean less one standard deviation: 621 ± 245 N (Yandell et al. 2020).`,
  };
}

export function strapsCheck(config: SuitConfig, loads: Loads, body: CoreBody, parts: readonly CorePart[]): CoreCheck {
  const width = strapWidthFor(config, loads), eachBreak = shouldersN(config, loads) / 2, eachSeated = config.legs.length * loads.legSeatedN / 2;
  const shoulder = { broke: pressureOf(eachBreak, width, STRAP_CONTACT_MM), seated: pressureOf(eachSeated, width, STRAP_CONTACT_MM) };
  const beltWidth = Math.max(Math.round(CORE.beltWidthMm * body.heightMm / DESIGNED_FOR_MM), widthFor(beltN(parts, loads), body.beltGirthMm / 2, STRAP_KPA), widthFor(loads.beltArcSeatedN, body.beltGirthMm / 2, ALL_DAY_KPA));
  const belt = { loaded: pressureOf(beltN(parts, loads), beltWidth, body.beltGirthMm / 2), seated: pressureOf(loads.beltArcSeatedN, beltWidth, body.beltGirthMm / 2) };
  const pass = shoulder.broke <= STRAP_KPA && shoulder.seated <= ALL_DAY_KPA && belt.loaded <= STRAP_KPA && belt.seated <= ALL_DAY_KPA;
  const f = (x: number) => x.toFixed(1);
  return {
    id: 'core-straps', label: 'Straps', pass,
    text: `Shoulder straps ${width} mm wide press ${f(shoulder.broke)} kPa at the cords’ break links and ${f(shoulder.seated)} kPa seated upright; the belt ${beltWidth} mm wide presses ${f(belt.loaded)} kPa under the arms’ and the core’s weight and the hip arcs, and ${f(belt.seated)} kPa seated: each at most ${STRAP_KPA} kPa loaded and ${ALL_DAY_KPA} kPa seated.`,
    basis: `${STRAP_KPA} kPa: where discomfort starts (Kermavnar et al. 2018). ${ALL_DAY_KPA} kPa: what a band worn all day tolerates (Lee et al. 2020). The cord's pull is spread over ${STRAP_CONTACT_MM} mm of skin over each shoulder (an estimate); the belt takes its force over half its girth.`,
  };
}

/* ---- The modules clear of each other, and the hands on the slides ---- */

/** The hardware of a module as lines in the world, each with a radius: what another module must stay clear of. */
export interface Bar { name: string; module: string; from: Vec; to: Vec; radiusMm: number }
/** How far the modules' bars stand from the limb's axis beyond its skin, mm, and their radii: estimates from the arm
 * assist's drawing (a 16 mm frame tube, a 24 mm bearing) and a hip frame's slim bar. */
export const MODULE = { armOutMm: 14, armBarMm: 12, handEndMm: 8, handBackMm: 15, legOutMm: 20, legBarMm: 10, cordMm: 8, clearMm: 5 } as const;
const LIMB_MM = { upperArm: 47, forearm: 38 };

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec): Vec => { const l = len(a); return l ? mul(a, 1 / l) : a; };
const sideOf = (side: Side): 1 | -1 => (side === 'left' ? 1 : -1);

/** The shortest distance between two line segments, mm. */
export function segmentGapMm(p1: Vec, q1: Vec, p2: Vec, q2: Vec): number {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s: number, t: number;
  if (a < 1e-9 && e < 1e-9) return len(r);
  if (a < 1e-9) { s = 0; t = clamp(f / e); }
  else {
    const c = dot(d1, r);
    if (e < 1e-9) { t = 0; s = clamp(-c / a); }
    else {
      const b = dot(d1, d2), denom = a * e - b * b;
      s = denom > 1e-9 ? clamp((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  return len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/** The side of a limb a bar runs on: the body's outward direction made square to the limb's axis. */
function outsideOf(axis: Vec, out: 1 | -1): Vec {
  const way: Vec = [0, out, 0], square = sub(way, mul(axis, dot(way, axis)));
  return len(square) > 1e-6 ? unit(square) : [0, 0, -1];
}

/** Each module's bars on the posed body. The arm module runs beside the upper arm and the forearm and its hand end along
 * the back of the hand; the leg module is the hip frame beside the hip, the bar down the thigh and the shank, and its
 * cords down the spine channel. */
export function barsOf(posed: PosedBody, config: SuitConfig): Bar[] {
  const s = posed.body.heightMm / DESIGNED_FOR_MM, bars: Bar[] = [];
  for (const side of config.arms) {
    const j = armJoints(posed, side), out = sideOf(side), name = `${side} arm module`, back = forearmFrame(posed, side).backOfHand;
    const beside = (a: Vec, b: Vec, limbMm: number): [Vec, Vec] => {
      const off = mul(outsideOf(unit(sub(b, a)), out), (limbMm * s + MODULE.armOutMm));
      return [add(a, off), add(b, off)];
    };
    const [u0, u1] = beside(j.shoulder, j.elbow, LIMB_MM.upperArm), [f0, f1] = beside(j.elbow, j.wrist, LIMB_MM.forearm);
    bars.push(
      { name: `${side} upper arm bar`, module: name, from: u0, to: u1, radiusMm: MODULE.armBarMm },
      { name: `${side} forearm bar`, module: name, from: f0, to: f1, radiusMm: MODULE.armBarMm },
      // The hand end's cables run on the back of the hand, a hand's half depth off its axis, so reaching behind the back the palm
      // is against it and the hardware faces away.
      { name: `${side} hand end`, module: name, from: add(j.wrist, mul(back, MODULE.handBackMm)), to: add(j.fingertip, mul(back, MODULE.handBackMm)), radiusMm: MODULE.handEndMm },
    );
  }
  const thighMm = sectionOf(posed.body, 'thigh').girthMm / (2 * Math.PI), shankMm = sectionOf(posed.body, 'shank').girthMm / (2 * Math.PI);
  for (const side of config.legs) {
    const l = legJoints(posed, side), out = sideOf(side), name = `${side} leg module`;
    const beside = (a: Vec, b: Vec, limbMm: number): [Vec, Vec] => {
      const off = mul(outsideOf(unit(sub(b, a)), out), limbMm + MODULE.legOutMm);
      return [add(a, off), add(b, off)];
    };
    const [t0, t1] = beside(l.hip, l.knee, thighMm), [k0, k1] = beside(l.knee, l.ankle, shankMm);
    bars.push(
      { name: `${side} thigh bar`, module: name, from: t0, to: t1, radiusMm: MODULE.legBarMm },
      { name: `${side} shank bar`, module: name, from: k0, to: k1, radiusMm: MODULE.legBarMm },
    );
    // The cord comes down the spine channel from the chest and out behind the hip to the frame.
    const chestMid = mul(add(armJoints(posed, 'left').shoulder, armJoints(posed, 'right').shoulder), 0.5);
    // The two cords lie side by side in the spine channel, each half the channel's half width from the middle.
    const lane = out * ZONES.spine.halfWidthMm / 2, behind = reachOf(posed.body, 'behindHipMm');
    const back: Vec = [chestMid[0] - sectionOf(posed.body, 'chest').depthMm / 2 - MODULE.cordMm, chestMid[1] + lane, chestMid[2]];
    const hipBack: Vec = [l.hip[0] - behind - MODULE.cordMm, l.hip[1], l.hip[2]];
    bars.push({ name: `${side} cord on the back`, module: name, from: back, to: hipBack, radiusMm: MODULE.cordMm });
  }
  return bars;
}

/** `marginMm` is the gap over the gap kept between that pair. */
export interface Clearance { activity: string; share: number; gapMm: number; marginMm: number; between: string }

/** The poses a person takes standing up and sitting down: seated, leaning to stand, rising, upright, the hands on the
 * armrests. Hip and knee angles in degrees; 90 and 90 is sitting. Assumed postures, as the leg poses of the everyday
 * activities are. */
const STAND_POSES: readonly { label: string; hipDeg: number; kneeDeg: number }[] = [
  { label: 'seated', hipDeg: 90, kneeDeg: 90 }, { label: 'leaning to stand', hipDeg: 100, kneeDeg: 85 },
  { label: 'rising', hipDeg: 60, kneeDeg: 50 }, { label: 'nearly upright', hipDeg: 25, kneeDeg: 15 }, { label: 'upright', hipDeg: 0, kneeDeg: 0 },
];
/** A hand resting on an armrest or the thigh to push: the arm a little forward, the elbow bent. */
const PUSHING_ARM = { ...RELAXED_ARM, flexionDeg: 20, abductionDeg: 12, elbowDeg: 60 };

/** The least margin between bars of different modules, mm, with the pair and its gap. */
export function leastGapOf(bars: readonly Bar[]): { gapMm: number; marginMm: number; between: string } {
  let best = { gapMm: Infinity, marginMm: Infinity, between: 'no pair' };
  for (let i = 0; i < bars.length; i++) {
    for (let k = i + 1; k < bars.length; k++) {
      const a = bars[i]!, b = bars[k]!;
      if (a.module === b.module) continue;
      const gap = segmentGapMm(a.from, a.to, b.from, b.to) - a.radiusMm - b.radiusMm;
      // A cord lies in its sheath under the panel's cover, so a hand or bar may touch what covers it; hardware keeps a gap.
      const margin = gap - (a.name.includes('cord') || b.name.includes('cord') ? 0 : MODULE.clearMm);
      if (margin < best.marginMm) best = { gapMm: gap, marginMm: margin, between: `${a.name} and ${b.name}` };
    }
  }
  return best;
}
export const leastGap = (posed: PosedBody, config: SuitConfig) => leastGapOf(barsOf(posed, config));

/** Whether two modules are worn at all: clearing each other means an arm module and a leg module. A design with arm
 * modules only or leg modules only has no pair of different modules but the two arms', and the two legs'. */
export const hasPair = (config: SuitConfig): boolean => config.arms.length + config.legs.length > 1;

/** The fifteen everyday activities (the arm at rest is the sixteenth pose, and is checked too) and standing up and sitting
 * down, each with every module worn: the least gap between the modules' bars. */
export function clearances(skeleton: MeasuredSkeleton, config: SuitConfig): Clearance[] {
  const out: Clearance[] = [];
  if (!hasPair(config)) return out;
  const standing = poseAtJoints(skeleton, STANDING);
  for (const worn of (config.arms.length ? config.arms : (['left'] as const))) {
    const shoulderAt = armJoints(standing, worn).shoulder;
    for (const activity of activitiesFor(worn)) {
      // Each arm module is worn on its own side; the activity moves the worn side's arm and the other takes its own pose.
      for (const share of activity.looks) {
        const { posed } = activityBody(skeleton, activity, share, worn, shoulderAt);
        out.push({ activity: activity.id, share, ...leastGap(posed, config) });
      }
    }
    for (const pose of STAND_POSES) {
      const joints: JointPose = { arms: { left: PUSHING_ARM, right: PUSHING_ARM }, legs: { left: { hipDeg: pose.hipDeg, kneeDeg: pose.kneeDeg }, right: { hipDeg: pose.hipDeg, kneeDeg: pose.kneeDeg } } };
      out.push({ activity: `stand-${pose.label}`, share: 0, ...leastGap(poseAtJoints(skeleton, joints, { shoulder: { side: worn, at: shoulderAt } }), config) });
    }
  }
  return out;
}

export function clearanceCheck(skeleton: MeasuredSkeleton, config: SuitConfig): CoreCheck {
  const basis = `The modules' bars are drawn on the lifelike body in each activity of docs/lifelike-body.md and in the poses of standing up and sitting down; a bar stands ${MODULE.armOutMm} mm (arm) or ${MODULE.legOutMm} mm (leg) off the skin on its outer side, ${MODULE.armBarMm} and ${MODULE.legBarMm} mm in radius: estimates. Hardware keeps ${MODULE.clearMm} mm from other hardware; a cord lies in its sheath under the panel's cover and is only kept from being pressed, so a gap of 0 passes.`;
  if (!hasPair(config)) return { id: 'core-clear', label: 'Modules clear of each other', pass: true, text: 'One module is worn, so no module meets another.', basis };
  const all = clearances(skeleton, config), worst = all.reduce((a, b) => (b.marginMm < a.marginMm ? b : a));
  const pass = worst.marginMm >= 0;
  return {
    id: 'core-clear', label: 'Modules clear of each other', pass,
    text: `Across ${all.length} poses of the everyday activities and of standing up and sitting down the least gap is ${worst.gapMm.toFixed(0)} mm, between the ${worst.between} in ${worst.activity}${pass ? '' : ', under the gap kept'}.`,
    basis,
  };
}

/** Where the slide and the pull-tab of each leg module are: beside the hip at the belt's height, the tab in front of the slide. */
export function handles(posed: PosedBody, config: SuitConfig): { name: string; at: Vec; facing: Vec; base: Vec }[] {
  const out: { name: string; at: Vec; facing: Vec; base: Vec }[] = [];
  const s = posed.body.heightMm / DESIGNED_FOR_MM;
  for (const side of config.legs) {
    const hip = legJoints(posed, side).hip, o = sideOf(side), beside = reachOf(posed.body, 'besideHipMm') + MODULE.legOutMm;
    const z = hip[2] + 40 * s;
    for (const [name, forward] of [['slide', 0], ['pull-tab', 70 * s]] as const) {
      const facing = unit([0.5, o * 0.87, 0] as Vec), at: Vec = [hip[0] + forward + 20, hip[1] + o * (beside + 5), z];
      out.push({ name: `${side} ${name}`, at, facing, base: sub(at, mul(facing, 6)) });
    }
  }
  return out;
}

export interface Handle { name: string; hand: BodySide | null; missMm: number }

/** Which hand reaches each slide and pull-tab standing, the same side's first. */
export function reaches(skeleton: MeasuredSkeleton, config: SuitConfig): Handle[] {
  const posed = poseAtJoints(skeleton, STANDING), result: Handle[] = [];
  for (const h of handles(posed, config)) {
    const own: BodySide = h.name.startsWith('left') ? 'left' : 'right', other: BodySide = own === 'left' ? 'right' : 'left';
    let found: Handle = { name: h.name, hand: null, missMm: Infinity };
    for (const hand of [own, other]) {
      const r = reachFor(posed, hand, { at: h.at, facing: h.facing, base: h.base }, {});
      if (r.reaches) { found = { name: h.name, hand, missMm: r.missMm }; break; }
      if (r.missMm < found.missMm) found = { name: h.name, hand: null, missMm: r.missMm };
    }
    result.push(found);
  }
  return result;
}

export function reachCheck(skeleton: MeasuredSkeleton, config: SuitConfig): CoreCheck {
  const basis = 'The arm is searched within the ranges daily activities take (src/body/reach.ts); a fingertip within 10 mm of the place is on it.';
  if (!config.legs.length) return { id: 'core-reach', label: 'Hands reach the slides and pull-tabs', pass: true, text: 'No leg module is worn, so there is no slide or pull-tab to reach.', basis };
  const all = reaches(skeleton, config), missed = all.filter(h => !h.hand);
  return {
    id: 'core-reach', label: 'Hands reach the slides and pull-tabs', pass: missed.length === 0,
    text: missed.length ? `Out of reach: ${missed.map(h => `${h.name}, ${h.missMm.toFixed(0)} mm short`).join('; ')}.` : `Every slide and pull-tab is reached standing: ${all.map(h => `the ${h.name} by the ${h.hand} hand`).join('; ')}.`,
    basis,
  };
}

/* ---- The whole core ---- */

export interface CoreDesign { config: SuitConfig; parts: CorePart[]; massKg: number; strapWidthMm: number; checks: CoreCheck[] }

/** The core for a design: its parts weighed and every check of it, for the modules worn. */
export function coreDesign(skeleton: MeasuredSkeleton, config: SuitConfig, loads: Loads, cords: readonly ModuleCord[]): CoreDesign {
  const body = coreBodyOf(skeleton), strapWidthMm = strapWidthFor(config, loads), parts = coreParts(config, body, strapWidthMm);
  return {
    config, parts, massKg: coreKg(parts), strapWidthMm,
    checks: [shouldersCheck(config, loads), strapsCheck(config, loads, body, parts), clearanceCheck(skeleton, config), reachCheck(skeleton, config), cordFamilyCheck(config, cords)],
  };
}

export type { ActivityId };
