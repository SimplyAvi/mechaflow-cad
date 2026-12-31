/* The hip assist sized for one wearer, with no motor and no battery for power: the technique the wearer is trained to
 * stand up with, chosen from how the body's joints load in standing up; the fitting around the body and where each part
 * sits so it is out of the way; each cord's levers, slack and band; what standing up and sitting down then ask of the
 * wearer's own strength, today and after training; how the cords steady a knee that gives way; and every scenario the
 * standard checks, each worked on the lifelike body; then the stairs, up and down, and the same wearer with one knee weaker
 * than the other, each leg worked on its own.
 *
 * The suit: a chest harness with shoulder straps carries the top of each leg's cord. The cord runs down a flexible back
 * panel, round an arc beside and behind the hip on a hinged hip frame, down the outside of the thigh, round an arc beside
 * and in front of the knee on a hinged knee frame, to a breakaway link on the shank cuff. A latex band in each cord on the
 * back panel stretches as the wearer leans forward and bends, and gives the stretch back as they lift the chest and
 * straighten: the low back, the hips and the knees together, as the Rakunie suit's bands do (Lindemann et al. 2023).
 * Where that band alone would pull so much seated upright that the straps press past what is worn all day, it is softer,
 * and a second band beside it, on a tether as long as the path seated upright, takes up only as the wearer leans to stand.
 * Everything here is simulated. See docs/hips-assist-standard.md. */
import { measuredSkeleton, proportionalArm } from '../../body/lifelike/measured';
import { fits, reachOf, sectionOf, skeletonOf, type BodySize, type BodySkeleton } from '../../body/lifelike/body';
import { items, type LibraryItem } from '../../library/catalog';
import { ropeKgPerMetre } from '../arm/machine';
import { LEGS, blendPath, fallPath, rise, risePath, riseTilts, sideBody, sit, standardPlan, stopPath, stretchPath, work, type Leg, type Move, type MoveSample, type Path, type RisePlan, type SideBody } from './rise';
import { fittedPull, giveWay, lengthsOf, peakEffort, peakPull, simulate, type Buckle, type Run, type Strength } from './sim';
import { STAIR, stairs, type Pattern, type StairPath, type Way } from './stairs';
import { ALL_DAY_KPA as CORE_ALL_DAY_KPA, CORD_FACTOR, ropeFor, coreBodyOf, coreDesign, coreParts, SHOULDERS_N, STRAP_KPA, type CoreDesign, type CorePartId, type Loads, type SuitConfig } from '../../suit/core';
import { cordCount, lengthening, watchAtStart, watchStep, type Alert, type AlertId, type Cords, type Event, type Levers } from './suit';

const DEG = Math.PI / 180;

/** Which legs the suit has a cord on: one leg's, or both. */
export type SuitLegs = 'left' | 'right' | 'both';

export interface Wearer extends BodySize {
  /** The wearer's leg strength as a share of a healthy older adult's: what a clinician's tests set. */
  strength: number;
  /** Which legs wear a cord; both where it is left out. */
  legs?: SuitLegs;
  /** Each leg's own strength, the left first, as a share of a healthy older adult's, where the legs differ; `strength` for
   * each where it is left out. A leg with no cord carries its own share with this strength alone. */
  legStrength?: readonly [number, number];
  /** What the wearer carries beside this suit, where it is worn: the suit standard's other modules and the core parts they
   * bring (src/suit/standard.ts). It is on the body through every movement, and is no part of this suit's own mass. */
  carried?: readonly Carried[];
}

/** A mass the wearer carries that is not this suit's, g, and where: on the belt, on the back of the trunk, or on the arms. */
export interface Carried { grams: number; on: 'pelvis' | 'trunk' | 'arms' }

/** The legs that wear a cord, the left first. */
export const fittedLegs = (wearer: Pick<Wearer, 'legs'>): [boolean, boolean] => [wearer.legs !== 'right', wearer.legs !== 'left'];
/** Each leg's strength as a share of a healthy older adult's. */
export const legShares = (wearer: Pick<Wearer, 'strength' | 'legStrength'>): [number, number] => wearer.legStrength ? [wearer.legStrength[0], wearer.legStrength[1]] : [wearer.strength, wearer.strength];
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'] as const;

/** The simulated wearers the standard is shown on: a small, a middling and a large adult, each with seven tenths of a
 * healthy older adult's leg strength, too little to stand up from a chair the usual way unhelped. Simulated people, not
 * real ones. */
export const WEARERS = [
  { id: 'small', name: 'Small', heightMm: 1550, massKg: 55, strength: 0.7 },
  { id: 'middling', name: 'Middling', heightMm: 1700, massKg: 72, strength: 0.7 },
  { id: 'large', name: 'Large', heightMm: 1880, massKg: 100, strength: 0.7 },
] as const;
export type WearerId = typeof WEARERS[number]['id'];

/* ---- The limits, each with where it comes from ---- */

/** The share of the knee's and the hip's strength healthy older adults use to stand up from a chair (Samuel et al. 2013):
 * what the wearer should use at most once trained. Sitting down is held to the same shares, though people use less to
 * sit (69% at the knee, 51% at the hip, the same study). */
export const RISE_TARGET = { knee: 0.73, hip: 0.88 } as const;
/** The pull people tolerated pressed down on the shoulders, and along the shank and the thigh, the mean less one standard
 * deviation, N (Yandell et al. 2020: 621 ± 245 N, 702 ± 220 N and 867 ± 296 N). */
export const COMFORT_N = { shoulders: SHOULDERS_N, shank: 702 - 220, thigh: 867 - 296 } as const;
/** The most one cord may ever pull, where its breakaway link opens, N: both cords hang from the harness on the shoulders,
 * so half the shoulders' limit, the shank's and the thigh's being higher; in 10 N steps down. */
export const BREAK_N = Math.floor(Math.min(COMFORT_N.shoulders / 2, COMFORT_N.shank, COMFORT_N.thigh) / 10) * 10;
/** The most a cord pulls standing up or sitting down, N: nine tenths of the breakaway's, so a lean a little deeper than
 * fitted does not open the link. */
export const PULL_CAP_N = Math.floor(0.9 * BREAK_N / 10) * 10;
/** The pressure on the skin at which discomfort starts, kPa: the low end of what Kermavnar et al. (2018) collect. */
export const PRESSURE_KPA = STRAP_KPA;
/** A band round the waist worn all day is tolerated at only this, kPa (Lee et al. 2020). The cords are fitted so that seated
 * upright with them hooked on no waist or leg strap presses more, so the wearer can sit upright hooked on as long as they like.
 * Leaning to a table is worked, not fitted to. */
export const ALL_DAY_KPA = CORE_ALL_DAY_KPA;
/** The hip arc must clear the seat by this, mm. */
export const SEAT_CLEARANCE_MM = 15;
/** The knee arc's radius, mm: the Myosuit's 10 cm (Schmidt et al. 2017). */
export const KNEE_LEVER_MM = 100;
/** The back panel holds each cord this far off the skin of the low back, mm. */
export const PANEL_STANDOFF_MM = 10;
/** The knee arc's top, seated, must be no higher than a table's knee clearance, mm: the ADA 2010 Standards (306.3.3) ask
 * for at least 27 in (685 mm) under a table. */
export const TABLE_KNEE_MM = 685;
/** The width across the hip frames must fit between a chair's arms, mm: the draft BSR/HFES 100-2026 (5.19.7) asks at least
 * 530 mm between fixed armrests' inside edges. */
export const ARMREST_GAP_MM = 530;
/** How far each hip frame stands out from the skin beside the hip, arc and hinge included, mm: an estimate of a slim frame. */
export const FRAME_MM = 20;
/** Walking: older adults' peak hip flexion and peak knee flexion in swing at about 1.25 m/s, from Fukuchi et al.'s 2018
 * public dataset (32.5°, and 63.2 ± 4.0°); the knee taken two standard deviations over, both as if at the same moment, so
 * the cord's lengthening is more than any step makes. */
export const WALK = { lumbar: 0, hip: 32.5 * DEG, knee: (63.2 + 2 * 4.0) * DEG } as const;
/** The slack is longer than walking's lengthening by this, m. */
export const WALK_MARGIN_M = 0.01;
/** Sitting back with the legs stretched out: the hips at 70°, the knees at 45°, the low back straight. An assumed posture. */
export const LOUNGE = { lumbar: 0, hip: 70 * DEG, knee: 45 * DEG } as const;
/** Leaning forward at a table, seated: the trunk this much further forward, the pelvis two thirds as much. */
export const TABLE_LEAN = 20 * DEG;
/** Reaching to the floor seated: the trunk this far forward. */
export const REACH_LEAN = 70 * DEG;
/** In Steady the cord is loose for the knee's first bend, so standing sway does not pull. */
export const STEADY_FREE = 5 * DEG;
/** Steady catches a knee that gives way if it dips no further than this: about what older adults' knees bend taking their
 * weight at each step of walking (18°, from Fukuchi et al.'s 2018 dataset). */
export const CATCH_BEND = 20 * DEG;
/** In Steady the pull goes to the belt and the shank, not the shoulders: the shank cuff's link opens at a quarter over the
 * most the catch pulls, at most the shank's comfort limit and at least the harness link's, in 10 N steps. */
export const STEADY_LINK_SHARE = 1.25;
export const STEADY_BREAK_MAX_N = Math.floor(Math.min(COMFORT_N.shank, COMFORT_N.thigh) / 10) * 10;
/** The bands are latex tubing (Perry and Rathod 2019): 9.7 mm across with a 3.1 mm bore, 63 g a metre, giving back 99% of
 * the stretch's energy at a strain of 1 and 97% to 98% at 2, taken as 97%. Its modulus is taken at the low end of natural
 * rubber's 1 to 6 MPa (Talukder and Jo 2025), so a band never has too few tubes; each is cut to its stiffness on a scale
 * when fitted. It stretches at most its own length, for long life. */
export const TUBE = { outerMm: 9.7, boreMm: 3.1, gPerM: 63, modulusMPa: 1, returnShare: 0.97, maxStrain: 1 } as const;
/** What one tube stretches with a metre of its length, N: its modulus over its wall's area. */
export const TUBE_EA = TUBE.modulusMPa * Math.PI * (TUBE.outerMm ** 2 - TUBE.boreMm ** 2) / 4;
/** A light take-up band keeps a loose cord on its arcs at 5 N, as the Myosuit's pretension (Schmidt et al. 2017). */
export const TIDY_N = 5;
/** The rope's strength over the breakaway's pull: twice the 5 that ASME B30.9 asks of synthetic rope slings, as this rope
 * bends over small arcs next to a person. */
export const CABLE_FACTOR = CORD_FACTOR;
/** The suit's mass, kg, at most: under half the Myosuit's 4.09 kg without its batteries (Schmidt et al. 2017). */
export const MASS_LIMIT_KG = 2;
/** What resistance training adds to older adults' strength: 33 ± 3% at knee extension and 29 ± 2% at the leg press, which
 * is taken for the hip (Peterson et al. 2010). */
export const TRAINING_GAIN = { knee: 0.33, hip: 0.29 } as const;
/** The band grades a clinician steps the wearer down through as they grow stronger: the band as fitted, two thirds of its
 * stiffness, a third. */
export const GRADES = [1, 2 / 3, 1 / 3] as const;
/** The most each joint's extension moment reaches in older adults on the stair stairs.ts walks, a foot to each step and
 * without the handrail, N·m a kilogram of body mass: the mean of Hood's (2012, Tables 4.11 and 4.21) 84 older adults. */
export const STAIR_MOMENTS: Readonly<Record<Way, { knee: number; hip: number; ankle: number }>> = { up: { knee: 1.14, hip: 0.85, ankle: 1.21 }, down: { knee: 1.18, hip: 0.44, ankle: 1.06 } };
/** One knee weaker than the other, as a month after a knee replacement (Christiansen et al. 2013): the weaker knee's
 * extensors at 0.49 of the other's strength, and standing up, the weaker leg's foot pushing 0.69 of what the other's
 * does. The study takes the left knee as the weaker. */
export const WEAK_KNEE = { strength: 0.49, push: 0.69 } as const;
/** The left foot's share of the weight standing up in that study. */
export const WEAK_SHARE = WEAK_KNEE.push / (1 + WEAK_KNEE.push);
/** On the stairs a wearer with one weak leg is taught both feet to each step, leading up with the stronger leg and down
 * with the weaker, so the stronger leg lifts and lowers the body (Merck Manual Professional Version, "Physical Therapy"). */
export const WEAK_STAIRS: Readonly<Record<Way, { pattern: Pattern; lead: Leg }>> = { up: { pattern: 'to', lead: 1 }, down: { pattern: 'to', lead: 0 } };

/** The suit comes in three sizes of frame, each with a telescoping hip-to-knee bar, by the wearer's height, mm. */
export const SUIT_SIZES = [
  { name: 'S', heightMm: [1450, 1650] },
  { name: 'M', heightMm: [1600, 1800] },
  { name: 'L', heightMm: [1750, 1950] },
] as const;

/* ---- The technique ---- */

export interface Technique {
  id: string;
  /** The shanks' forward tilt seated, which is how far back the feet are drawn; the trunk's lean by the moment the hips
   * leave the seat; and how long the rise takes, s. */
  shankTilt: number; lean: number; duration: number;
}

/** The techniques tried: the feet as the usual rise has them or drawn back until the shanks tilt 25° (Yoshioka et al. 2007
 * reach 19° to 39° of ankle bend near seat-off), leaning 35° to 50° by seat-off (people lean 32 ± 5°, Kinoshita et al.
 * 2015, and older adults lean more), taking 3 s (past 2.5 s the joints' peaks change little, Yoshioka et al. 2009). Feet
 * drawn back lower the moments the hips need (Janssen et al. 2002); leaning further moves the knees' load to the hips
 * (Yoshioka et al. 2007). */
export const STUDY = { shankTilt: [18 * DEG, 25 * DEG], lean: [35, 40, 45, 50].map(x => x * DEG), duration: 3 } as const;

const techniqueOf = (plan: RisePlan, id: string): Technique => ({ id, shankTilt: plan.shankTilt, lean: plan.lean, duration: plan.duration });
const planOf = (base: RisePlan, t: Technique): RisePlan => ({ ...base, shankTilt: t.shankTilt, lean: t.lean, pelvisLean: t.lean * base.pelvisLean / base.lean, duration: t.duration });

export interface Tried {
  technique: Technique;
  /** Whether the weight stays over the feet from the moment the hips leave the seat. */
  balanced: boolean;
  /** The most of the knee's and the hip's own strength used, without the suit and with it. */
  bare: { knee: number; hip: number };
  suit: { knee: number; hip: number };
}

/* ---- The fitting and the parts ---- */

export type PieceId = 'chest-harness' | 'back-panel' | 'hip-belt' | 'hip-frame' | 'knee-frame' | 'thigh-cuff' | 'shank-cuff';
export interface Piece {
  id: PieceId;
  name: string;
  /** What it does, and where it sits so it is out of the way. */
  role: string; where: string;
  /** Round the body where it sits, mm; and how wide it is, mm. */
  girthMm: number | null;
  widthMm: number | null;
  /** The most it carries with the cords at their breakaway pull, N, and the pressure that makes, kPa. */
  forceN: number | null;
  pressureKPa: number | null;
  /** What it carries seated upright with the cords hooked on, N, and the pressure that makes, kPa. */
  seatedN: number | null;
  seatedKPa: number | null;
  /** The same leaning to a table, TABLE_LEAN forward of upright, where the cords pull most seated. */
  tableN: number | null;
  tableKPa: number | null;
  /** The comfort limit on what it carries, where one is known, N. */
  comfortN: number | null;
  /** The longest it may be along its segment, mm. */
  roomMm: number | null;
}

/** The widest a cuff may be: a share of its segment's length, so it leaves room for the knee frame and the shoe. */
const CUFF_ROOM = 0.45;
/** A strap pressing with a force over half its girth: the width, in 10 mm steps, that keeps it under the limit, and no
 * narrower than 40 mm. */
const widthFor = (forceN: number, girthMm: number) => Math.max(40, Math.ceil(forceN / (PRESSURE_KPA * 1e3 * girthMm / 2e3) * 1e3 / 10 - 1e-9) * 10);
const pressureOf = (forceN: number, girthMm: number, widthMm: number) => forceN / ((girthMm / 2e3) * (widthMm / 1e3)) / 1e3;
/** A cord turning by an angle round an arc presses on it with twice its pull by the sine of half the angle, N. */
const wrapAt = (pull: number, angle: number) => 2 * pull * Math.sin(angle / 2);

/** The most a cord may pull seated upright with no strap pressing past the all-day figure, N, in whole newtons down: the
 * thigh cuff takes the knee arc's press, the belt both hip arcs', the shank cuff the cord's end. Each strap is taken as
 * wide as the harness link's pull at the deepest bends makes it; the fitting makes the shank cuff and the belt at least
 * that wide, for the Steady band's link, so this errs low. */
function seatedMostN(girthMm: { thigh: number; shank: number; belt: number }, seated: { hip: number; knee: number }, deepest: { hip: number; knee: number }, cordsOn: number): number {
  const most = (girth: number, atBreakN: number, perN: number) => ALL_DAY_KPA * 1e3 * (girth / 2e3) * (widthFor(atBreakN, girth) / 1e3) / perN;
  return Math.floor(Math.min(
    most(girthMm.thigh, wrapAt(BREAK_N, deepest.knee), wrapAt(1, seated.knee)),
    most(girthMm.shank, BREAK_N, 1),
    most(girthMm.belt, 2 * wrapAt(BREAK_N, deepest.hip), cordsOn * wrapAt(1, seated.hip)),
  ));
}

export type PartId = CorePartId | 'slides' | 'hip-frames' | 'knee-frames' | 'thigh-cuffs' | 'shank-cuffs' | 'ropes' | 'bands';
export interface Part { id: PartId; name: string; grams: number; basis: string; on: 'pelvis' | 'trunk' | 'thigh' | 'shank' }

function partOf(parts: readonly Part[], id: PartId): Part {
  const part = parts.find(p => p.id === id);
  if (!part) throw new Error(`The suit's parts hold no ${id}.`);
  return part;
}

/** The suit's parts other than its cords, g: estimates for passive-suit parts of their kind, to be replaced by the weighed
 * parts. Kong et al.'s (2026) passive suit of bands and plastic struts weighed 970 g. The core's harness, panel and belt are
 * worn whole for one leg or two; each leg's slide, frames and cuffs are made for the legs that wear a cord. */
function legPartsFor(legs: number): Part[] {
  const each = (id: PartId, name: string, gramsEach: number, on: Part['on'], basis: string, tail = ''): Part => ({ id, name: `${WORDS[legs]} ${name}${legs === 1 ? '' : 's'}${tail}`, grams: gramsEach * legs, on, basis });
  return [
    each('slides', 'slide', 50, 'pelvis', 'Estimate: 50 g each, a Rise–Steady slide and a pull-tab on the belt beside each hip.', ` and pull-tab${legs === 1 ? '' : 's'}`),
    each('hip-frames', 'hip frame', 120, 'thigh', 'Estimate: 120 g each, a hinged glass-filled nylon frame with its arc.'),
    each('knee-frames', 'knee frame', 150, 'thigh', 'Estimate: 150 g each, a hinged frame with its arc and a telescoping bar to the hip frame. Half rides on the thigh, half on the shank.'),
    each('thigh-cuffs', 'thigh cuff', 80, 'thigh', 'Estimate: 80 g each.'),
    each('shank-cuffs', 'shank cuff', 80, 'shank', 'Estimate: 80 g each, with a magnetic breakaway link.', ' with breakaway link' + (legs === 1 ? '' : 's')),
  ];
}
const CORE_PART_IDS: ReadonlySet<string> = new Set(coreParts({ arms: ['left', 'right'], legs: ['left', 'right'] }, { heightMm: 1750, chestGirthMm: 900, beltGirthMm: 900 }).map(p => p.id));

/* ---- The design ---- */

export interface Drill {
  id: string;
  label: string;
  /** What was put wrong or done, and what should happen. */
  injected: string;
  expected: string;
  /** The alert the monitor should raise, and when it did, s from the start. */
  alert: AlertId | null;
  raisedS: number | null;
  pass: boolean;
  /** The movement it was drilled on and what was done in it. The tablet plays the path again with the presses made on it;
   * two tries have none, and are played as they were drilled. */
  move: Move; path: Path | null; events: Event[];
  run: Run;
}

/** What one joint pair asks of one leg's own strength at most, as a share of it. */
export interface LegEffort { knee: number; hip: number }

/** How the cords' pull falls on the harness and the belt when they are not even: with one cord, one shoulder strap and one
 * hip take all of it. */
export interface Uneven {
  /** The pull the harness link lets through, N, on the shoulder with a cord, the shoulder with none, and what each
   * shoulder's strap may carry, N. */
  loadedN: number; unloadedN: number; shoulderLimitN: number;
  /** The press of the loaded hip's arc on the belt, N, over the quarter of the belt's girth round that hip, in kPa. */
  beltN: number; beltKPa: number;
}

export interface HipsDesign {
  wearer: Wearer;
  /** Which legs wear a cord, the left first, and each leg's strength as a share of a healthy older adult's. */
  fitted: [boolean, boolean];
  shares: [number, number];
  skeleton: BodySkeleton;
  /** The side view of the wearer, and of the wearer with the suit on. */
  body: SideBody;
  worn: SideBody;
  size: string | null;
  /** The usual rise, the techniques tried and the one the wearer is trained to. */
  usual: RisePlan;
  study: Tried[];
  technique: Technique;
  plan: RisePlan;
  levers: Levers;
  /** The longest the hip arc may be, m. */
  hipLeverLimit: number;
  cords: Cords;
  /** Each cord's bands: its first band, its second band if it has one, and its Steady band, each latex tubes side by side,
   * and each one's length at rest, mm. */
  band: { tubes: number; restMm: number; second: { tubes: number; restMm: number } | null; steadyTubes: number; steadyRestMm: number; grams: number };
  rope: { item: LibraryItem; factor: number; lengthMm: number; grams: number };
  strength: Strength;
  trained: Strength;
  /** Without the suit: the usual rise, and the technique's rise and sit; with it on, the technique's. */
  bare: { usual: Move; rise: Move; sit: Move };
  moves: { rise: Move; sit: Move };
  runs: { rise: Run; sit: Run; letGo: Run; keptOn: Run; reach: Run; fallBack: Run; fallForward: Run };
  /** The most of each joint's own strength used. */
  efforts: {
    usual: { knee: number; hip: number };
    technique: { knee: number; hip: number };
    today: { knee: number; hip: number; back: number };
    sit: { knee: number; hip: number };
    trained: { knee: number; hip: number };
    trainedSit: { knee: number; hip: number };
    /** Each leg on its own, the left first, standing up and sitting down today and standing up after training: a leg with no
     * cord carries its own share with its own strength alone. */
    legs: { today: LegEffort; sit: LegEffort; trained: LegEffort; kept: LegEffort; trainedSit: LegEffort }[];
    weaned: { knee: number; hip: number };
    /** Back to the seat from part way up, with the cords let go and with them kept on. */
    letGo: { knee: number; hip: number };
    keptOn: { knee: number; hip: number };
  };
  /** After training, standing up with each band grade. */
  grades: { share: number; knee: number; hip: number; within: boolean }[];
  /** Each cord's path lengthening, m, and its pull, N, in each posture. */
  lengths: { walking: number; lounge: number; seated: number; table: number; peak: number };
  pulls: { walking: number; lounge: number; seated: number; table: number; peak: number; reach: number };
  /** The low back's moment at its peak, and the cords' share of it then. */
  back: { peakNm: number; share: number };
  /** A knee giving way standing, in Steady, in Rise and without the suit, and what the monitor raised in Steady and in Rise. */
  buckle: { steady: Buckle; rise: Buckle; none: Buckle; alerts: { steady: Alert[]; rise: Alert[] } };
  /** Where the suit sits against the chair and the table: the hip arc's clearance over the seat, the knee arc's top seated,
   * and the width across the hip frames, mm. */
  room: { seatMm: number; tableMm: number; widthMm: number; panelMm: number };
  fitting: Piece[];
  uneven: Uneven;
  parts: Part[];
  massKg: number;
  /** The suit core these legs wear, weighed, with its checks (src/suit/core.ts): shared with every other module. */
  core: CoreDesign;
  /** The whole body's centre of mass standing with the suit on, against the heel and the toes, m along the floor. */
  standing: { com: number; heel: number; toe: number };
  drills: Drill[];
  /** Up and down the stair a foot to each step, the left leading: with the suit on, and without it, whose moments are set
   * beside older adults' on the same stair. */
  stairs: Record<Way, { move: Move & { path: StairPath }; run: Run; bare: Move }>;
  /** The same wearer with the left knee weaker: their strength; standing up with the weight even on both feet and with
   * the left foot's share of the weight people with such a knee use; and the stairs both feet to each step. */
  weak: { strength: Strength; share: number; even: Run; shifted: Run; stairs: Record<Way, { lead: Leg; move: Move; run: Run }> };
}

/** The side view with the suit's parts added to the segments that carry them. */
function wearing(body: SideBody, parts: readonly Part[], behindHip: number, carried: readonly Carried[] = []): SideBody {
  const segments = { ...body.segments };
  const put = (name: 'pelvis' | 'trunk' | 'thigh' | 'shank', grams: number, where: { along: number; across: number }) => {
    const s = segments[name], m = grams / 1000, at = { along: where.along * s.length, across: where.across };
    const massKg = s.massKg + m, along = (s.along * s.massKg + at.along * m) / massKg, across = (s.across * s.massKg + at.across * m) / massKg;
    const inertia = s.inertia + s.massKg * ((s.along - along) ** 2 + (s.across - across) ** 2) + m * ((at.along - along) ** 2 + (at.across - across) ** 2);
    segments[name] = { ...s, massKg, along, across, inertia };
  };
  // Where each segment's share sits: the belt's parts behind the hip at the belt's height, the trunk's at the back of the
  // chest, the frames along the thigh and the shank cuff high on the shank.
  const place = { pelvis: { along: 0.5, across: -(behindHip + 0.04) }, trunk: { along: 0.6, across: -0.1 }, thigh: { along: 0.5, across: 0 }, shank: { along: 0.85, across: 0 } };
  for (const name of ['pelvis', 'trunk', 'thigh', 'shank'] as const) {
    let grams = parts.filter(p => p.on === name).reduce((sum, p) => sum + p.grams, 0);
    // Half the knee frames ride on the shank.
    const knee = parts.find(p => p.id === 'knee-frames')?.grams ?? 0;
    if (name === 'thigh') grams -= knee / 2;
    if (name === 'shank') grams += knee / 2;
    if (grams > 0) put(name, grams, place[name]);
  }
  // What is carried beside the suit: on the belt and the back as the suit's own parts are. What rides on the arms hangs
  // beside the trunk, taken at the elbows' height, three tenths of the way up from the low back to the shoulders (an
  // estimate), on the trunk's own line: the side view lumps the arms with the trunk.
  for (const c of carried) if (c.grams > 0) put(c.on === 'arms' ? 'trunk' : c.on, c.grams, c.on === 'arms' ? { along: 0.3, across: 0 } : place[c.on]);
  return { ...body, segments };
}

/** A sample's deeper bend of the two legs at a joint. */
const deepestOf = (s: MoveSample, key: 'hip' | 'knee') => Math.max(s.legs[0][key], s.legs[1][key]);
/** The most a joint's moment reaches in a movement, N·m: the low back's, or a leg's at either side. */
const peak = (move: Move, key: 'kneeMoment' | 'hipMoment' | 'lumbarMoment') => Math.max(...move.samples.map(s => key === 'lumbarMoment' ? s.lumbarMoment : Math.max(s.legs[0][key], s.legs[1][key])));
/** The most of each leg's own strength a movement asks of its knee and its hip without the suit, at whichever leg works hardest. */
const bareShare = (move: Move, strength: Strength) => ({
  knee: Math.max(...move.samples.flatMap(s => LEGS.map(i => s.legs[i].kneeMoment / strength.knee[i]))),
  hip: Math.max(...move.samples.flatMap(s => LEGS.map(i => s.legs[i].hipMoment / strength.hip[i]))),
});
/** Whether, from the moment the hips are off the seat, each foot on the floor pushes between its heel and its toes. */
const balancedOf = (body: SideBody, move: Move) => move.samples.filter(s => !s.seated).every(s => LEGS.every(i => {
  const leg = s.legs[i], at = leg.pressure - s.points.legs[i].ankle[0] + body.ankle[0];
  return !leg.grounded || (at > body.foot.heel && at < body.foot.toe);
}));
/** The longer of the two cords' path lengthenings at a sample, m. */
const lengthOf = (levers: Levers, s: MoveSample) => Math.max(...lengthsOf(levers, s));
/** A rope's mass a metre, g, from its library entry. One without a weight would put no mass on the worn body. */
export function gramsPerMetre(item: LibraryItem): number {
  const kg = ropeKgPerMetre(item);
  if (kg === null) throw new Error(`${item.designation} gives no weight a metre, so the suit's mass cannot be worked out.`);
  return kg * 1000;
}

/** The cords for a technique: loose through walking, pulling at most the cap at the deepest bend of standing up or sitting
 * down, and seated upright, its path this long, at most what keeps every strap at the all-day figure. One band from
 * walking's slack does both if it can. Otherwise the first band is as soft as pulls just that seated, and a second band, on
 * a tether as long as the seated path, makes up the cap at the deepest lean. The Steady band is fitted after. */
function cordsFor(levers: Levers, moves: readonly Move[], seated: { length: number; mostN: number }): Cords {
  const slack = lengthening(levers, WALK) + WALK_MARGIN_M;
  const deepest = Math.max(...moves.flatMap(m => m.samples.map(s => lengthOf(levers, s))));
  const one = PULL_CAP_N / (deepest - slack);
  // One band does when it already pulls little enough seated upright, or when no second band could take up past seated
  // upright: the path never lengthens past it, or no pull at all is light enough there. The seated strap check then says so.
  const alone = seated.length <= slack || seated.length >= deepest || seated.mostN <= 0 || one * (seated.length - slack) <= seated.mostN;
  const stiffness = alone ? one : seated.mostN / (seated.length - slack);
  return {
    levers, slack, stiffness,
    ...(alone ? {} : { second: { slack: seated.length, stiffness: (PULL_CAP_N - stiffness * (deepest - slack)) / (deepest - seated.length) } }),
    steadySlack: levers.knee * STEADY_FREE + levers.hip * STEADY_FREE / 2, steadyStiffness: 0,
    returnShare: TUBE.returnShare, breakN: BREAK_N, steadyBreakN: STEADY_BREAK_MAX_N, tidyN: TIDY_N,
  };
}

/** What training adds to each knee's and each hip's strength. */
const trainedStrength = (s: Strength): Strength => ({
  knee: [s.knee[0] * (1 + TRAINING_GAIN.knee), s.knee[1] * (1 + TRAINING_GAIN.knee)], hip: [s.hip[0] * (1 + TRAINING_GAIN.hip), s.hip[1] * (1 + TRAINING_GAIN.hip)], back: s.back,
});

/** The cords with every band of Rise at a share of its stiffness: a lighter band grade. */
const graded = (cords: Cords, share: number): Cords => ({
  ...cords, stiffness: cords.stiffness * share, ...(cords.second ? { second: { ...cords.second, stiffness: cords.second.stiffness * share } } : {}),
});

/** A movement and then another, the second's time running on from the first's end. */
function joined(a: Move, b: Move): Move {
  const shift = a.samples.at(-1)!.t + 0.01;
  return { kind: `${a.kind}+${b.kind}`, duration: shift + b.duration, samples: [...a.samples, ...b.samples.map(s => ({ ...s, t: s.t + shift }))] };
}

/** Standing up the usual way with no leg module, carrying what a suit with no leg module puts on the body: the most of a
 * healthy older adult's knee and hip strength it takes, beside what it takes with nothing carried, which is `RISE_TARGET`
 * by how that strength is worked out. A wearer who needs no help with the legs is taken to have that strength. */
export function standingBare(size: BodySize, carried: readonly Carried[]): { knee: number; hip: number } {
  if (!fits(size)) throw Error('The lifelike body cannot be fitted to this height and weight.');
  const skeleton = skeletonOf(size), body = sideBody(skeleton, reachOf(skeleton, 'belowHipMm'));
  const bare = rise(body, standardPlan(body));
  const healthy = { knee: peak(bare, 'kneeMoment') / RISE_TARGET.knee, hip: peak(bare, 'hipMoment') / RISE_TARGET.hip };
  const worn = wearing(body, [], reachOf(skeleton, 'behindHipMm') / 1000, carried);
  const loaded = rise(worn, standardPlan(worn));
  return { knee: peak(loaded, 'kneeMoment') / healthy.knee, hip: peak(loaded, 'hipMoment') / healthy.hip };
}

export function hipsDesign(wearer: Wearer): HipsDesign {
  if (!fits(wearer)) throw Error('The lifelike body cannot be fitted to this height and weight.');
  if (legShares(wearer).some(share => !(share > 0))) throw Error('Each leg needs a strength above nothing.');
  const skeleton = skeletonOf(wearer), body = sideBody(skeleton, reachOf(skeleton, 'belowHipMm')), usual = standardPlan(body);
  const size = SUIT_SIZES.find(s => wearer.heightMm >= s.heightMm[0] && wearer.heightMm <= s.heightMm[1])?.name ?? null;

  // The levers: behind the low back on the back panel, behind the hip as far as clears the seat, and in front of the knee.
  const belt = sectionOf(skeleton, 'belt'), chest = sectionOf(skeleton, 'chest'), thigh = sectionOf(skeleton, 'thigh'), shank = sectionOf(skeleton, 'shank');
  const hipLeverLimit = body.seatedHipAbove - SEAT_CLEARANCE_MM / 1000;
  const levers: Levers = {
    lumbar: (belt.depthMm / 2 + skeleton.pivots.spine04[0] + PANEL_STANDOFF_MM) / 1000,
    hip: Math.floor(hipLeverLimit * 200) / 200,
    knee: KNEE_LEVER_MM / 1000,
  };

  // The wearer's strength: what a healthy older adult has, from what the usual rise asks of this body and the share they
  // use, scaled to the wearer's.
  const bareUsual = rise(body, usual);
  const healthy = { knee: peak(bareUsual, 'kneeMoment') / RISE_TARGET.knee, hip: peak(bareUsual, 'hipMoment') / RISE_TARGET.hip };
  const shares = legShares(wearer), fitted = fittedLegs(wearer), cordsOn = fitted.filter(Boolean).length;
  const strength: Strength = {
    knee: [healthy.knee * shares[0], healthy.knee * shares[1]],
    hip: [healthy.hip * shares[0], healthy.hip * shares[1]],
    back: peak(bareUsual, 'lumbarMoment'),
  };
  const legParts = legPartsFor(cordsOn);
  const config: SuitConfig = { arms: [], legs: fitted[0] && fitted[1] ? ['left', 'right'] : fitted[0] ? ['left'] : ['right'] };
  const trained = trainedStrength(strength);

  // The rope: the thinnest HMPE cord strong enough. Its mass and the bands' join the frame parts on the worn body.
  const rope = ropeFor(BREAK_N) ?? items.find(i => i.category === 'cable')!;
  const ropeMm = (chest.atMm[2] - skeleton.pivots['thigh.L'][2]) + body.segments.thigh.length * 1000 + 0.2 * body.segments.shank.length * 1000 + Math.PI * (levers.hip + levers.knee) * 1000 / 2;
  // A band that stretches its own length at its link's pull needs this many tubes, whatever its stiffness: the stiffness
  // sets only its length.
  const tubesFor = (limitN: number) => Math.ceil(limitN / TUBE.maxStrain / TUBE_EA - 1e-9);
  const tubes = tubesFor(BREAK_N);
  // n tubes of length L stretch with n·E·A/L, so the band's stiffness is k only at L = n·E·A/k; that is never under the
  // length at which the limit's stretch stays within the tube's strain.
  const restOf = (k: number, limit: number, n: number) => Math.max(n * TUBE_EA / k, limit / k / TUBE.maxStrain) * 1000;
  type Bands = Pick<HipsDesign['band'], 'tubes' | 'restMm' | 'second'>;
  // Each band of Rise stretches its own length at what it carries when the harness link opens. With two, the link's pull
  // splits between them by their stiffness and stretch then.
  const bandsOf = (c: Cords): Bands => {
    const lead = c.second ? c.second.slack - c.slack : 0, k2 = c.second?.stiffness ?? 0;
    const firstN = c.stiffness * (c.breakN + k2 * lead) / (c.stiffness + k2), secondN = c.breakN - firstN;
    return { tubes: tubesFor(firstN), restMm: restOf(c.stiffness, firstN, tubesFor(firstN)), second: c.second ? { tubes: tubesFor(secondN), restMm: restOf(c.second.stiffness, secondN, tubesFor(secondN)) } : null };
  };
  const cordParts = (b: Bands, steadyRestMm: number, steadyTubes = tubes): Part[] => [
    { id: 'ropes', name: `${WORDS[cordsOn]} rope${cordsOn === 1 ? '' : 's'}, ${rope.designation}`, grams: Math.round(cordsOn * ropeMm / 1000 * gramsPerMetre(rope)), on: 'trunk', basis: 'The maker’s mass a metre, over each rope’s run from the harness to the shank cuff.' },
    { id: 'bands', name: `${WORDS[cordsOn * (b.second ? 3 : 2)]} latex bands`, grams: Math.round(cordsOn * (b.tubes * b.restMm + (b.second ? b.second.tubes * b.second.restMm : 0) + steadyTubes * steadyRestMm) / 1000 * TUBE.gPerM), on: 'trunk', basis: 'The tubing’s mass a metre (Perry and Rathod 2019) over each band’s tubes and length.' },
  ];
  // A first guess of the bands' lengths for the worn body's mass; they are worked out below and the body worn again.
  let parts = [...coreParts(config, coreBodyOf(skeleton)), ...legParts, ...cordParts({ tubes, restMm: 200, second: null }, 40)];
  let worn = wearing(body, parts, reachOf(skeleton, 'behindHipMm') / 1000, wearer.carried);

  // The study: each technique on the worn body, the cords fitted to it, and what it asks of the wearer with and without.
  // Seated upright is how the technique's rise starts.
  const girthMm = { thigh: thigh.girthMm, shank: shank.girthMm, belt: belt.girthMm };
  const seatedOf = (up: Move, down: Move) => {
    const start = up.samples[0]!, both = [...up.samples, ...down.samples];
    const deepest = { hip: Math.max(...both.map(x => deepestOf(x, 'hip'))), knee: Math.max(...both.map(x => deepestOf(x, 'knee'))) };
    return { length: lengthOf(levers, start), mostN: seatedMostN(girthMm, start.legs[0], deepest, cordsOn) };
  };
  const tryTechnique = (t: Technique, on: SideBody) => {
    const plan = planOf(usual, t), up = rise(on, plan), down = sit(on, plan), cords = { ...cordsFor(levers, [up, down], seatedOf(up, down)), fitted };
    const run = simulate(up, cords, strength), bareUp = rise(body, plan);
    return {
      plan, up, down, cords, run,
      tried: {
        technique: t, balanced: balancedOf(on, up) && balancedOf(body, bareUp),
        bare: bareShare(bareUp, strength),
        suit: { knee: peakEffort(run, 'knee'), hip: peakEffort(run, 'hip') },
      } satisfies Tried,
    };
  };
  const candidates = [techniqueOf(usual, 'usual'), ...STUDY.shankTilt.flatMap(shankTilt => STUDY.lean.map(lean => ({
    id: `feet-${Math.round(shankTilt / DEG)}-lean-${Math.round(lean / DEG)}`, shankTilt, lean, duration: STUDY.duration,
  })))];
  const choose = (on: SideBody) => {
    const tried = candidates.map(t => tryTechnique(t, on));
    // The technique that leaves the most strength in hand at the joint that works hardest, the weight over the feet.
    const best = tried.filter(x => x.tried.balanced).sort((a, b) => Math.max(a.tried.suit.knee, a.tried.suit.hip) - Math.max(b.tried.suit.knee, b.tried.suit.hip))[0] ?? tried[0]!;
    return { tried, best };
  };
  // The study runs once, on the worn body with the bands' first guess; the bands' own mass changes its efforts by under a
  // hundredth.
  const { tried, best: chosen } = choose(worn);

  // The Steady band: the least stiffness, to 500 N/m, that catches a knee giving way within the catch's dip without opening
  // the shank's link at its most (a stiffer band dips less, so halving the range finds it); then the link set a quarter
  // over what that catch pulls.
  const steadyFor = (cords: Cords, on: SideBody, plan: RisePlan): Cords => {
    const catches = (k: number) => { const b = giveWay(on, plan, { ...cords, steadyStiffness: k }, true, strength); return !b.dropped && !b.opened && b.deepest <= CATCH_BEND; };
    let low = 1000, high = 40000;
    if (catches(low)) high = low;
    while (high - low > 500) { const mid = Math.round((low + high) / 1000) * 500; if (catches(mid)) high = mid; else low = mid; }
    const catchN = Math.max(...giveWay(on, plan, { ...cords, steadyStiffness: high }, true, strength).frames.map(f => f.tension));
    return { ...cords, steadyStiffness: high, steadyBreakN: Math.max(BREAK_N, Math.min(STEADY_BREAK_MAX_N, Math.ceil(STEADY_LINK_SHARE * catchN / 10) * 10)) };
  };
  const first = steadyFor(chosen.cords, worn, chosen.plan);
  // Worked again with the bands' and the rope's own mass.
  parts = [...coreParts(config, coreBodyOf(skeleton)), ...legParts, ...cordParts(bandsOf(first), restOf(first.steadyStiffness, first.steadyBreakN, tubesFor(first.steadyBreakN)), tubesFor(first.steadyBreakN))];
  worn = wearing(body, parts, reachOf(skeleton, 'behindHipMm') / 1000, wearer.carried);
  const best = tryTechnique(chosen.tried.technique, worn);
  const cords = steadyFor(best.cords, worn, best.plan);
  const { plan } = best, technique = best.tried.technique;
  const moves = { rise: best.up, sit: best.down };
  const bare = { usual: bareUsual, rise: rise(body, plan), sit: sit(body, plan) };

  const runs = { rise: simulate(moves.rise, cords, strength), sit: simulate(moves.sit, cords, strength) };
  const effortOf = (run: Run) => ({ knee: peakEffort(run, 'knee'), hip: peakEffort(run, 'hip') });
  const trainedOf = (e: { knee: number; hip: number }) => ({ knee: e.knee / (1 + TRAINING_GAIN.knee), hip: e.hip / (1 + TRAINING_GAIN.hip) });
  const bareEffort = (move: Move) => bareShare(move, strength);

  // Part way up, the wearer goes back to the seat: with the cords let go by the pull-tabs, and with them kept on.
  const stopAt = plan.seatOff * plan.duration + 0.3;
  const back = work(worn, stopPath(worn, plan, stopAt), plan.seat, 'back');
  const letGo = simulate(back, cords, strength, [{ at: stopAt, kind: 'release', side: null }]);
  const keptOn = simulate(back, cords, strength);
  const after = (run: Run) => ({ knee: Math.max(...run.frames.filter(f => f.t > stopAt).flatMap(f => f.effort.knee)), hip: Math.max(...run.frames.filter(f => f.t > stopAt).flatMap(f => f.effort.hip)) });

  // Reaching to the floor seated pulls past the link, which opens; a fall tips the whole body at the ankles, bending no joint.
  const moving = (path: Path, kind: string) => ({ path, move: work(worn, path, plan.seat, kind) });
  const drilled: DrilledMoves = { rise: { path: risePath(worn, plan), move: moves.rise }, reach: moving(stretchPath(worn, plan, REACH_LEAN), 'reach'), fallBack: moving(fallPath(1, -1), 'fall'), fallForward: moving(fallPath(1, 1), 'fall') };
  const reach = simulate(drilled.reach.move, cords, strength);

  // The postures each cord's path is measured in.
  const seatedSample = moves.rise.samples[0]!;
  const seatedTilts = riseTilts(worn, plan, 0);
  const tableMove = work(worn, blendPath(worn, seatedTilts, { ...seatedTilts, pelvis: seatedTilts.pelvis + TABLE_LEAN * 2 / 3, trunk: seatedTilts.trunk + TABLE_LEAN }, 1, true), plan.seat, 'table');
  const lengths = {
    walking: lengthening(levers, WALK), lounge: lengthening(levers, LOUNGE), seated: lengthOf(levers, seatedSample),
    table: lengthOf(levers, tableMove.samples.at(-1)!), peak: Math.max(...[...moves.rise.samples, ...moves.sit.samples].map(s => lengthOf(levers, s))),
  };
  const pullAt = (length: number) => fittedPull(cords, length, false);
  const pulls = {
    walking: pullAt(lengths.walking), lounge: pullAt(lengths.lounge), seated: pullAt(lengths.seated), table: pullAt(lengths.table),
    peak: Math.max(peakPull(runs.rise), peakPull(runs.sit)), reach: peakPull(reach),
  };

  // The band grades, after training.
  const grades = GRADES.map(share => {
    const e = trainedOf(effortOf(simulate(moves.rise, graded(cords, share), strength)));
    return { share, ...e, within: e.knee <= RISE_TARGET.knee && e.hip <= RISE_TARGET.hip };
  });

  // A knee giving way standing: in Steady, in Rise, and without the suit. The monitor watches it with the suit on.
  const buckleOf = (c: Cords | null, steady: boolean) => giveWay(worn, plan, c, steady, strength);
  const buckle = { steady: buckleOf(cords, true), rise: buckleOf(cords, false), none: buckleOf(null, false) };

  // The low back's moment at its peak and the share the cords carry then.
  const backPeak = runs.rise.frames.reduce((a, f) => f.sample.lumbarMoment > a.sample.lumbarMoment ? f : a);

  // The fitting: what each piece carries with the cords at their breakaway pull, and the width that keeps it comfortable.
  const bendMax = (key: 'hip' | 'knee') => Math.max(...[...moves.rise.samples, ...moves.sit.samples].map(s => deepestOf(s, key)));
  const wrap = (angle: number) => wrapAt(BREAK_N, angle);
  const piece = (p: Omit<Piece, 'widthMm' | 'pressureKPa' | 'seatedKPa' | 'tableKPa'>, fixedWidth?: number): Piece => {
    const widthMm = p.girthMm && p.forceN !== null && !fixedWidth ? widthFor(p.forceN, p.girthMm) : fixedWidth ?? null;
    const sized = Boolean(p.girthMm && widthMm && !fixedWidth);
    return {
      ...p, widthMm,
      pressureKPa: sized && p.forceN !== null ? pressureOf(p.forceN, p.girthMm!, widthMm!) : null,
      seatedKPa: sized && p.seatedN !== null ? pressureOf(p.seatedN, p.girthMm!, widthMm!) : null,
      tableKPa: sized && p.tableN !== null ? pressureOf(p.tableN, p.girthMm!, widthMm!) : null,
    };
  };
  // Seated upright, each cord pulls as it does at the start of standing up.
  const seatedPull = pulls.seated, tablePull = pulls.table, tableSample = tableMove.samples.at(-1)!;
  const s = worn.segments, plural = cordsOn === 1 ? '' : 's';
  const fitting: Piece[] = [
    piece({ id: 'chest-harness', name: 'Chest harness', role: `Holds the top of ${cordsOn === 1 ? 'the cord' : 'both cords'}; its shoulder straps carry ${cordsOn === 1 ? 'its' : 'their'} pull down onto the shoulders, as a backpack’s do. Carries the monitor.`, where: 'Round the chest below the armpits, straps over the shoulders: the arms move freely.', girthMm: chest.girthMm, forceN: cordsOn * BREAK_N, comfortN: COMFORT_N.shoulders, roomMm: null, seatedN: cordsOn * seatedPull, tableN: cordsOn * tablePull }, 50),
    piece({ id: 'back-panel', name: 'Back panel', role: `A flexible strip from the harness to the belt. ${cordsOn === 1 ? 'The cord’s' : 'Each cord’s'} band lies in its channel, ${PANEL_STANDOFF_MM} mm off the skin.`, where: 'Down the middle of the back: a chair’s backrest presses it flat.', girthMm: null, forceN: null, comfortN: null, roomMm: (chest.atMm[2] - belt.atMm[2]), seatedN: null, tableN: null }, 60),
    piece({ id: 'hip-belt', name: 'Hip belt', role: 'Carries the hip frames, the Rise–Steady slides and the pull-tabs; takes the hip arcs’ press, and in Steady the clamped ropes’ pull.', where: 'Above the hips, buckled in front: nothing under the seat.', girthMm: belt.girthMm, forceN: Math.max(2 * wrap(bendMax('hip')), 2 * cords.steadyBreakN), comfortN: null, roomMm: null, seatedN: cordsOn * wrapAt(seatedPull, seatedSample.legs[0].hip), tableN: cordsOn * wrapAt(tablePull, tableSample.legs[0].hip) }),
    piece({ id: 'hip-frame', name: `Hip frame${plural}`, role: `Hinged at the hip; the cord runs round an arc ${Math.round(levers.hip * 1000)} mm behind the hinge.`, where: 'Beside each hip, outside the thigh, clear of the seat and between a chair’s arms.', girthMm: null, forceN: null, comfortN: null, roomMm: null, seatedN: null, tableN: null }),
    piece({ id: 'knee-frame', name: `Knee frame${plural}`, role: `Hinged at the knee; the cord runs round an arc ${Math.round(levers.knee * 1000)} mm in front of the hinge. A telescoping bar joins it to the hip frame.`, where: 'Beside each knee: nothing on the front of the thigh or the knee, where hands push to stand.', girthMm: null, forceN: null, comfortN: null, roomMm: null, seatedN: null, tableN: null }),
    piece({ id: 'thigh-cuff', name: `Thigh cuff${plural}`, role: 'Hold the knee frame to the thigh and take its arc’s press.', where: 'Low on the thigh, above the knee frame.', girthMm: thigh.girthMm, forceN: wrap(bendMax('knee')), comfortN: COMFORT_N.thigh, roomMm: CUFF_ROOM * s.thigh.length * 1000, seatedN: wrapAt(seatedPull, seatedSample.legs[0].knee), tableN: wrapAt(tablePull, tableSample.legs[0].knee) }),
    piece({ id: 'shank-cuff', name: `Shank cuff${plural}`, role: 'Hold the cord’s end below the knee on a breakaway link.', where: 'High on the shank, above the shoe.', girthMm: shank.girthMm, forceN: cords.steadyBreakN, comfortN: COMFORT_N.shank, roomMm: CUFF_ROOM * s.shank.length * 1000, seatedN: seatedPull, tableN: tablePull }),
  ];

  const bands = bandsOf(cords);
  const drills = drillsFor(worn, plan, drilled, cords, bands, strength, runs.rise, fitted[0] ? 0 : 1);

  // The stairs, with the suit and without it.
  const stairWay = (way: Way) => {
    const move = stairs(worn, { way, pattern: 'over', lead: 0, stair: STAIR });
    return { move, run: simulate(move, cords, strength), bare: stairs(body, { way, pattern: 'over', lead: 0, stair: STAIR }) };
  };
  // The left knee weaker: standing up with the weight even and with less on the left foot, and the stairs as taught.
  const weakStrength: Strength = { ...strength, knee: [strength.knee[0] * WEAK_KNEE.strength, strength.knee[1]] };
  const riseWith = (share: number) => simulate(work(worn, { ...risePath(worn, plan), share: () => share }, plan.seat, 'rise'), cords, weakStrength);
  const weakWay = (way: Way) => {
    const move = stairs(worn, { way, ...WEAK_STAIRS[way], stair: STAIR });
    return { lead: WEAK_STAIRS[way].lead, move, run: simulate(move, cords, weakStrength) };
  };
  const perLeg = (run: Run, i: Leg): LegEffort => ({ knee: peakEffort(run, 'knee', i), hip: peakEffort(run, 'hip', i) });
  const trainedLeg = (e: LegEffort): LegEffort => ({ knee: e.knee / (1 + TRAINING_GAIN.knee), hip: e.hip / (1 + TRAINING_GAIN.hip) });
  const legEfforts = LEGS.map(i => ({ today: perLeg(runs.rise, i), sit: perLeg(runs.sit, i), trained: trainedLeg(perLeg(runs.rise, i)), kept: perLeg(keptOn, i), trainedSit: trainedLeg(perLeg(runs.sit, i)) }));
  const beltPiece = fitting.find(p => p.id === 'hip-belt')!;
  // The loaded hip's arc presses the belt at its sized width over the quarter of the girth round that hip: the belt is sized
  // for the one hip's press, not for half of two, as it takes the whole of one cord's pull on its side.
  const oneHipN = Math.max(wrap(bendMax('hip')), cords.steadyBreakN);
  const uneven: Uneven = {
    loadedN: BREAK_N, unloadedN: cordsOn === 2 ? BREAK_N : 0, shoulderLimitN: COMFORT_N.shoulders / 2,
    beltN: oneHipN, beltKPa: pressureOf(oneHipN, belt.girthMm / 2, beltPiece.widthMm!),
  };
  // The core's checks, with its straps as wide as the cords' pull needs; the straps' mass then goes with that width.
  const loads: Loads = { armsKg: [], legBreakN: BREAK_N, legSeatedN: pulls.seated, beltArcN: beltPiece.forceN ?? 0, beltArcSeatedN: beltPiece.seatedN ?? 0 };
  const core = coreDesign(measuredSkeleton({ heightMm: wearer.heightMm, arm: proportionalArm(wearer.heightMm) }), config, loads, [{ module: 'Leg cords', workingN: BREAK_N, rope }]);
  const coreIds = new Set<string>(core.parts.map(p => p.id));
  const finalParts: Part[] = [...core.parts, ...parts.filter(p => !coreIds.has(p.id) && !CORE_PART_IDS.has(p.id))];
  const ropeGrams = cordsOn * ropeMm / 1000 * gramsPerMetre(rope);
  const bandGrams = partOf(parts, 'bands').grams;
  return {
    wearer, fitted, shares, skeleton, body, worn, size, usual, study: tried.map(x => x.tried), technique, plan, levers, hipLeverLimit, cords,
    band: { ...bands, steadyTubes: tubesFor(cords.steadyBreakN), steadyRestMm: restOf(cords.steadyStiffness, cords.steadyBreakN, tubesFor(cords.steadyBreakN)), grams: bandGrams },
    rope: { item: rope, factor: rope.ratings[0]!.limit / BREAK_N, lengthMm: ropeMm, grams: ropeGrams },
    strength, trained, bare, moves,
    runs: { ...runs, letGo, keptOn, reach, fallBack: simulate(drilled.fallBack.move, cords, strength), fallForward: simulate(drilled.fallForward.move, cords, strength) },
    efforts: {
      usual: bareEffort(bareUsual), technique: bareEffort(bare.rise),
      today: { ...effortOf(runs.rise), back: peakEffort(runs.rise, 'back') }, sit: effortOf(runs.sit),
      trained: trainedOf(effortOf(runs.rise)), trainedSit: trainedOf(effortOf(runs.sit)), weaned: trainedOf(bareEffort(bare.rise)),
      letGo: after(letGo), keptOn: after(keptOn), legs: legEfforts,
    },
    grades, lengths, pulls,
    back: { peakNm: backPeak.sample.lumbarMoment, share: backPeak.assist.back / backPeak.sample.lumbarMoment },
    buckle: { ...buckle, alerts: { steady: watchBuckle(buckle.steady), rise: watchBuckle(buckle.rise) } },
    room: {
      seatMm: (body.seatedHipAbove - levers.hip) * 1000,
      tableMm: (seatedSample.points.legs[0].knee[1] + levers.knee) * 1000,
      widthMm: 2 * (skeleton.pivots['thigh.L'][1] + reachOf(skeleton, 'besideHipMm')) + cordsOn * FRAME_MM,
      panelMm: chest.atMm[2] - belt.atMm[2],
    },
    fitting, uneven, parts: finalParts, massKg: finalParts.reduce((sum, p) => sum + p.grams, 0) / 1000, core,
    standing: { com: moves.rise.samples.at(-1)!.com[0], heel: body.foot.heel, toe: body.foot.toe },
    drills,
    stairs: { up: stairWay('up'), down: stairWay('down') },
    weak: { strength: weakStrength, share: WEAK_SHARE, even: riseWith(0.5), shifted: riseWith(WEAK_SHARE), stairs: { up: weakWay('up'), down: weakWay('down') } },
  };
}

/** What the monitor raises as a knee gives way: the knee's bend and rate from the thigh and shank units, the trunk upright. */
function watchBuckle(buckle: Buckle): Alert[] {
  let watch = watchAtStart();
  buckle.frames.forEach((f, i, all) => {
    const rate = i ? (f.knee - all[i - 1]!.knee) / (f.t - all[i - 1]!.t) : 0;
    watch = watchStep(watch, { t: f.t, trunk: 0, trunkRate: 0, knee: [f.knee, f.knee], kneeRate: [rate, rate], feet: [true, true], hipsOnSeat: false, tension: [f.tension, f.tension], expected: [f.tension, f.tension], late: [0, 0], released: [false, false], open: [false, false], battery: 0.8, link: true, repaired: false });
  });
  return watch.alerts;
}

/** The wearer's own movements the drills are made on, each with the path it was worked from. */
interface DrilledMoves { rise: { path: Path; move: Move }; reach: { path: Path; move: Move }; fallBack: { path: Path; move: Move }; fallForward: { path: Path; move: Move } }

/** What the monitor and the suit do when each thing goes wrong or is done, drilled on the wearer's own movements. */
function drillsFor(worn: SideBody, plan: RisePlan, drilled: DrilledMoves, cords: Cords, bands: Pick<HipsDesign['band'], 'tubes' | 'second'>, strength: Strength, normal: Run, side: Leg): Drill[] {
  const named = side === 0 ? 'left' : 'right', one = cordCount(cords) === 1;
  const off = plan.seatOff * plan.duration;
  const tryOnce = work(worn, stopPath(worn, plan, off + 0.15), plan.seat, 'try');
  const tries = { path: null, move: joined(tryOnce, tryOnce) };
  const { rise, reach, fallBack, fallForward } = drilled;
  interface Plan { id: string; label: string; injected: string; expected: string; alert: AlertId | null; on: { path: Path | null; move: Move }; events: Event[]; within: number; also?: (run: Run) => boolean }
  const plans: Plan[] = [
    { id: 'cord-off', label: 'A cord breaks', injected: `The ${named} cord breaks before the wearer stands up.`, expected: 'The monitor names the cord while the wearer is still seated.', alert: 'cord-off', on: rise, events: [{ at: 0, kind: 'cord-snaps', side }], within: off,
      also: run => run.frames.find(f => f.alerts.some(a => a.id === 'cord-off'))!.sample.seated },
    { id: 'cord-worn', label: 'The bands wear', injected: `${one ? 'The cord’s bands have' : 'Both cords’ bands have'} lost three tenths of their stiffness.`, expected: 'The monitor asks for new bands.', alert: 'cord-worn', on: rise, events: [{ at: 0, kind: 'cord-worn', side: null, share: 0.3 }], within: plan.duration },
    // A tube of the first band, which pulls from the slack, so in every rise and seated.
    { id: 'tube-tears', label: 'A band’s tube tears', injected: `One of the ${bands.tubes} tubes of the ${named} cord’s ${bands.second ? 'first band' : 'band'} tears before the wearer stands up.`, expected: `The monitor names the ${named} cord and asks for a new band.`, alert: 'cord-worn', on: rise, events: [{ at: 0, kind: 'cord-worn', side, share: 1 / bands.tubes, band: 'first' }], within: plan.duration,
      also: run => run.alerts.some(a => a.id === 'cord-worn' && a.text.startsWith(`The ${named} cord`)) },
    // A tube of the second band, which pulls only past seated upright, so only as the wearer leans to stand.
    ...(bands.second ? [{ id: 'second-tube-tears', label: 'A second band’s tube tears', injected: `One of the ${bands.second.tubes} tubes of the ${named} cord’s second band tears before the wearer stands up.`, expected: `The monitor names the ${named} cord and asks for a new band.`, alert: 'cord-worn' as const, on: rise, events: [{ at: 0, kind: 'cord-worn' as const, side, share: 1 / bands.second.tubes, band: 'second' as const }], within: plan.duration,
      also: (run: Run) => run.alerts.some(a => a.id === 'cord-worn' && a.text.startsWith(`The ${named} cord`)) }] : []),
    { id: 'strap-slip', label: 'A strap slips', injected: `The ${named} shank cuff has slipped 30 mm down the shank.`, expected: 'The monitor asks for the strap to be refitted.', alert: 'strap-slip', on: rise, events: [{ at: 0, kind: 'strap-slip', side, by: 0.03 }], within: 0.05 },
    { id: 'breakaway', label: 'Reaching to the floor', injected: 'Seated, the wearer leans 70° forward to reach the floor.', expected: 'The links open before either cord pulls past their limit; the monitor says so.', alert: 'breakaway', on: reach, events: [], within: reach.move.duration,
      also: run => Math.max(...run.frames.map(f => Math.max(...f.tension))) <= cords.breakN },
    { id: 'tries', label: 'Two tries that do not make it', injected: 'The wearer’s hips leave the seat and come back down, twice.', expected: 'The monitor calls the overseer.', alert: 'tries', on: tries, events: [], within: tries.move.duration },
    { id: 'fall-back', label: 'A fall backward', injected: 'Standing, the wearer tips backward.', expected: 'The monitor calls the overseer within half a second; the cords neither hold nor push.', alert: 'fall', on: fallBack, events: [], within: 1.5,
      also: run => Math.max(...run.frames.map(f => Math.max(...f.tension))) <= cords.tidyN },
    { id: 'fall-forward', label: 'A fall forward', injected: 'Standing, the wearer tips forward.', expected: 'The monitor calls the overseer within half a second; the cords neither hold nor push.', alert: 'fall', on: fallForward, events: [], within: 1.5,
      also: run => Math.max(...run.frames.map(f => Math.max(...f.tension))) <= cords.tidyN },
    { id: 'let-go', label: 'Letting go part way up', injected: `Part way up, the wearer pulls ${one ? 'the tab' : 'both tabs'}.`, expected: `${one ? 'The cord goes' : 'The cords go'} loose at once and the monitor says so.`, alert: 'let-go', on: rise, events: [{ at: off + 0.3, kind: 'release', side: null }], within: off + 0.32,
      also: run => run.frames.filter(f => f.t > off + 0.31).every(f => f.tension[0] === 0 && f.tension[1] === 0) },
    { id: 'monitor-battery', label: 'The monitor’s coin cell runs low', injected: 'The coin cell reads 5%.', expected: 'The monitor asks for a new cell; the cords pull as before.', alert: 'monitor-battery', on: rise, events: [{ at: 0, kind: 'monitor-battery-low' }], within: 0.05,
      also: run => Math.abs(peakPull(run) - peakPull(normal)) < 1e-9 },
    { id: 'link-lost', label: 'The tablet loses touch', injected: 'The link to the tablet drops part way up.', expected: 'The tablet says so; the cords pull as before.', alert: 'link-lost', on: rise, events: [{ at: off, kind: 'link-lost' }], within: off + 0.05,
      also: run => Math.abs(peakPull(run) - peakPull(normal)) < 1e-9 },
  ];
  return plans.map(p => {
    const run = simulate(p.on.move, cords, strength, p.events);
    const raised = p.alert ? run.alerts.find(a => a.id === p.alert) ?? null : null;
    const pass = (!p.alert || (raised !== null && raised.t <= p.within)) && (p.also?.(run) ?? true);
    return { id: p.id, label: p.label, injected: p.injected, expected: p.expected, alert: p.alert, raisedS: raised?.t ?? null, pass, move: p.on.move, path: p.on.path, events: p.events, run };
  });
}
