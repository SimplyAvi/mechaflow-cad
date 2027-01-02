/* The chin pad at the collar, tried on the simulated body: the stop a wearer with both arms in modules presses with no
 * hand, by dipping the chin.
 *
 * The pad stands on the collar where the chin arrives when the neck bends forward by `pressDeg`. The trial asks two
 * things of it. Reach: can the wearer bend that far, standing, seated, in a car seat and lying. Presses by accident: does
 * a hand or what is worn on it come onto the pad in any of the fifteen everyday activities, does looking down in daily
 * life bend the neck as far as the pad, and does a pillow. Every row is kept, passed or failed, and what the body cannot
 * show is listed as not tried.
 *
 * Nothing here draws. Millimetres and degrees in the body's frame: x forward, y to the wearer's left, z up. Everything is
 * simulated. See docs/suit-standard.md, "The chin pad, tried". */
import { activitiesFor, activityBody, type ActivityId } from '../body/activities';
import { carried, sectionOf, type Vec3 } from '../body/lifelike/body';
import { armJoints, poseAtJoints, STANDING, type PosedBody, type Vec } from '../body/lifelike/joints';
import type { MeasuredSkeleton } from '../body/lifelike/measured';
import type { Side } from '../body/sides';
import { barsOf, CORE, DESIGNED_FOR_MM, LIMB_MM, segmentGapMm, type SuitConfig } from './core';

/* ---- What is published about the neck ---- */

export const NECK_SOURCES = {
  reach: 'Zárate-Tejero CA, Rodríguez-Rubio PR, Brandt L, Krauss J, Hernández-Secorún M, Lucha-López O, Hidalgo-García C. Association between age, sex and cervical spine sagittal plane motion: a descriptive and correlational study in healthy volunteers. Life (Basel) 13(2):461, 2023. https://doi.org/10.3390/life13020461',
  daily: 'Bible JE, Biswas D, Miller CP, Whang PG, Grauer JN. Normal functional range of motion of the cervical spine during 15 activities of daily living. Journal of Spinal Disorders and Techniques 23(1):15-21, 2010 (abstract). https://doi.org/10.1097/BSD.0b013e3181981632',
  tasks: 'Bennett SE, Schenk RJ, Simmons ED. Active range of motion utilized in the cervical spine to perform daily functional tasks. Journal of Spinal Disorders and Techniques 15(4):307-11, 2002 (abstract). https://doi.org/10.1097/00024720-200208000-00008',
  supine: 'Domenech MA, Sizer PS, Dedrick GS, McGalliard MK, Brismee JM. The deep neck flexor endurance test: normative data scores in healthy adults. PM&R 3(2):105-10, 2011 (abstract). https://doi.org/10.1016/j.pmrj.2010.10.023',
  pillow: 'Ren S, Wong DW, Yang H, Zhou Y, Lin J, Zhang M. Effect of pillow height on the biomechanics of the head-neck complex: investigation of the cranio-cervical pressure and cervical spine alignment. PeerJ 4:e2397, 2016. https://doi.org/10.7717/peerj.2397',
} as const;

/** How far the neck bends forward and how far daily life bends it, degrees.
 *  - `reach`: the forward bend of healthy people aged 66 to 75, mean and standard deviation (Zárate-Tejero 2023).
 *  - `daily`: the arc of bending forward and back that fifteen daily activities use, least, median and most (Bible 2010).
 *  - `shoes`, `hair`: the arc tying shoes and washing hair use (Bennett 2002).
 * The daily figures are whole arcs, forward and back together; the studies' abstracts give no split. */
export const NECK = {
  reach: { meanDeg: 35.2, sdDeg: 9.51 },
  daily: { leastDeg: 13, medianDeg: 20, mostDeg: 32 },
  shoesDeg: 66.7, hairDeg: 42.9,
  /** How long healthy adults aged 20 to 80 hold the head lifted lying on the back, s, women and men (Domenech 2011). */
  supineHoldS: { women: 29.4, men: 38.9 },
  /** The pillow heights a study of pillows tried, mm, before a head lies on them (Ren 2016). */
  pillowMm: [110, 130, 150, 170],
} as const;

/** The forward bend an older wearer can be counted on to make, degrees: the mean less one standard deviation, as the
 * suit's other limits from people are taken (core.ts, SHOULDERS_N). */
export const REACH_DEG = NECK.reach.meanDeg - NECK.reach.sdDeg;

/** The pad. It closes where the chin arrives at `pressDeg`: the largest whole number of degrees an older wearer can be
 * counted on to bend. Its size and the gap that counts as a press by the hand are estimates. */
export const CHIN_PAD = {
  pressDeg: Math.floor(REACH_DEG),
  /** Across the chin, front to back, and its thickness, mm. */
  widthMm: 60, depthMm: 30, thickMm: 14,
  /** A hand or its hardware nearer the pad than this counts as a press, mm: a hand does not repeat a motion exactly. */
  clearMm: 10,
  /** The share of the neck's bend taken where the neck meets the trunk; the rest is where the head meets the neck. The
   * body has these two joints for a neck's seven, so the bend is shared evenly between them: an estimate. */
  neckShare: 0.5,
} as const;

/** Half a hand's depth, mm at 1750 mm tall: an estimate, for how near the hand's own skin comes to the pad. */
const HAND_HALF_DEPTH_MM = 14;

/* ---- The head on its neck ---- */

const sub = (a: Vec, b: Vec): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: Vec, b: Vec): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** A point turned forward about the body's y axis: what is in front goes down. */
const nod = (v: Vec, deg: number): Vec3 => {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/** The joints of the neck and where the chin is standing: all the pad's place needs of a body. */
export type Necked = Pick<MeasuredSkeleton, 'pivots' | 'chin'>;

/** Where a point of the head is, on the standing body, with the neck bent forward by `deg`: part of the bend about the
 * joint where the neck meets the trunk and the rest about the joint where the head meets the neck. */
export function headPointAt(body: Pick<Necked, 'pivots'>, point: Vec, deg: number): Vec3 {
  const neck = body.pivots.neck, head = body.pivots.head, upper = deg * (1 - CHIN_PAD.neckShare), lower = deg * CHIN_PAD.neckShare;
  return plus(neck, nod(plus(sub(head, neck), nod(sub(point, head), upper)), lower));
}
export const chinAt = (body: Necked, deg: number): Vec3 => headPointAt(body, body.chin, deg);

/** Where the pad's pressed face is on the standing body: where this wearer's chin arrives at the press angle. The pad is
 * carried by the trunk, so it is fitted to each wearer there. */
export const padAt = (body: Necked): Vec3 => chinAt(body, CHIN_PAD.pressDeg);
/** The pad's middle, for drawing: half its thickness under its face. */
export const padCentre = (body: Necked): Vec3 => plus(padAt(body), [0, 0, -CHIN_PAD.thickMm / 2]);

/** How far the chin is above the pad's face with the neck bent by `deg`, mm: 0 or less is a press. */
export function chinGapMm(body: MeasuredSkeleton, deg: number): number {
  const chin = chinAt(body, deg), pad = padAt(body);
  return chin[2] - pad[2];
}

/** The pad across the collar in a pose, as a line with a radius: its width along y, carried by the trunk. */
function padIn(posed: PosedBody): { from: Vec3; to: Vec3; radiusMm: number } {
  const c = padCentre(posed.body), half = CHIN_PAD.widthMm / 2 - CHIN_PAD.depthMm / 2;
  return { from: carried(posed.frames, 'neck', [c[0], c[1] - half, c[2]]), to: carried(posed.frames, 'neck', [c[0], c[1] + half, c[2]]), radiusMm: CHIN_PAD.depthMm / 2 };
}

/** The nearest a hand, a forearm or what an arm module puts on them comes to the pad in a pose, mm, and what it is. */
export function nearestToPad(posed: PosedBody, config: SuitConfig): { gapMm: number; what: string } {
  const pad = padIn(posed), s = posed.body.heightMm / DESIGNED_FOR_MM;
  const lines: { name: string; from: Vec; to: Vec; radiusMm: number }[] = barsOf(posed, { arms: config.arms, legs: [] });
  for (const side of ['left', 'right'] as const) {
    const j = armJoints(posed, side);
    lines.push({ name: `${side} hand`, from: j.wrist, to: j.fingertip, radiusMm: HAND_HALF_DEPTH_MM * s });
    lines.push({ name: `${side} forearm`, from: j.elbow, to: j.wrist, radiusMm: LIMB_MM.forearm * s });
  }
  let best = { gapMm: Infinity, what: '' };
  for (const line of lines) {
    const gap = segmentGapMm(line.from, line.to, pad.from, pad.to) - line.radiusMm - pad.radiusMm;
    if (gap < best.gapMm) best = { gapMm: gap, what: line.name };
  }
  return best;
}

/* ---- The trial ---- */

export type TrialKind = 'reach' | 'hand' | 'looking-down' | 'lying';
export interface TrialRow {
  id: string;
  kind: TrialKind;
  /** What was tried, in a few words. */
  label: string;
  pass: boolean;
  /** The figure in one line. */
  value: string;
  text: string;
}

export interface ChinPadTrial {
  pressDeg: number;
  /** The pad's pressed face on the standing body. */
  at: Vec3;
  /** How far the chin drops to it, and how far above the chest band the pad stands, mm. */
  dropMm: number;
  aboveBandMm: number;
  rows: TrialRow[];
  reachFails: TrialRow[];
  accidentFails: TrialRow[];
  passes: boolean;
  /** Whether any press angle would pass both the reach and looking down: the pad moved along the chin's path. */
  anyAngle: { passes: boolean; reachMostDeg: number; clearLeastDeg: number };
  /** What the simulated body cannot show, so it was not tried. */
  notTried: string[];
  basis: string;
  /** What would make the failures pass, or null. */
  fix: string | null;
}

const d1 = (value: number) => value.toFixed(1);
const ACTIVITY_LABEL: Partial<Record<ActivityId, string>> = { rest: 'Arms at rest' };

/**
 * The chin pad tried on a wearer with both arms in modules: the reach in four postures, a hand or its hardware on the
 * pad in each everyday activity with either arm doing it, the neck's bend looking down in daily life against the bend
 * that presses the pad, and a pillow under the head.
 */
export function chinPadTrial(body: MeasuredSkeleton, config: SuitConfig): ChinPadTrial {
  const press = CHIN_PAD.pressDeg, at = padAt(body), rows: TrialRow[] = [];
  const standing = poseAtJoints(body, STANDING);
  const dropMm = body.chin[2] - at[2], chest = sectionOf(body, 'chest');

  /* Reach. The neck bends against the trunk, so the bend that presses is the same standing, seated and lying; what
   * differs is what is behind the head and what the head weighs against. */
  const inRange = press <= REACH_DEG, spare = REACH_DEG - press;
  const reachText = `The chin drops ${d1(dropMm)} mm onto the pad with the neck bent ${press}° forward. Healthy people aged 66 to 75 bend ${NECK.reach.meanDeg}° forward (standard deviation ${NECK.reach.sdDeg}°), so a wearer at the mean less one standard deviation bends ${d1(REACH_DEG)}°: ${inRange ? `${d1(spare)}° to spare` : `${d1(-spare)}° short`}. About one such person in six bends less than that and would not reach the pad.`;
  const reach = (id: string, label: string, extra: string, pass = inRange) => rows.push({ id: `reach-${id}`, kind: 'reach', label, pass, value: pass ? `Reached with a ${press}° dip of the chin` : `Not reached: ${press}° is past the ${d1(REACH_DEG)}° counted on`, text: `${reachText} ${extra}` });
  reach('standing', 'Reach, standing', 'Standing, nothing is behind the head or under the chin.');
  reach('seated', 'Reach, seated', 'Seated against a chair’s back the trunk is held and the head is free, so the bend is the same.');
  reach('car', 'Reach, in a car seat', 'A car’s head restraint is behind the head and the dip is forward, away from it.');
  reach('lying', 'Reach, lying on the back', `Lying on the back the dip lifts the head against its weight. Healthy adults aged 20 to 80 hold the head lifted lying on the back for ${NECK.supineHoldS.women} s (women) and ${NECK.supineHoldS.men} s (men), so a press is within them; a wearer with a weak or painful neck is not covered by that figure.`);

  /* A hand, a forearm or an arm module on the pad, in each everyday activity, with either arm doing it. */
  const shoulderAt = (side: Side) => armJoints(standing, side).shoulder;
  const byActivity = new Map<ActivityId, { label: string; gapMm: number; what: string; side: Side; share: number }>();
  for (const side of ['left', 'right'] as const) {
    for (const activity of activitiesFor(side)) {
      for (const share of activity.looks) {
        const { posed } = activityBody(body, activity, share, side, shoulderAt(side));
        const found = nearestToPad(posed, config), had = byActivity.get(activity.id);
        if (!had || found.gapMm < had.gapMm) byActivity.set(activity.id, { label: ACTIVITY_LABEL[activity.id] ?? activity.label, ...found, side, share });
      }
    }
  }
  for (const [id, found] of byActivity) {
    const pass = found.gapMm >= CHIN_PAD.clearMm;
    rows.push({
      id: `hand-${id}`, kind: 'hand', label: found.label, pass,
      value: found.gapMm <= 0 ? `The ${found.what} is on the pad` : `${found.gapMm.toFixed(0)} mm from the ${found.what}`,
      text: `${found.label}, the ${found.side} arm doing it: the ${found.what} comes ${found.gapMm <= 0 ? `${(-found.gapMm).toFixed(0)} mm into where the pad is` : `within ${found.gapMm.toFixed(0)} mm of the pad`}${pass ? '' : `, nearer than the ${CHIN_PAD.clearMm} mm kept`}.`,
    });
  }

  /* Looking down. The arcs are taken as all forward: these tasks are done looking down at the hands, and the abstracts
   * give no split, so the pad counts as clear only if it is clear even then. */
  const dips: [string, string, number, string][] = [
    ['daily-least', 'Looking down: the daily activity that bends the neck least', NECK.daily.leastDeg, NECK_SOURCES.daily],
    ['daily-median', 'Looking down: the median daily activity', NECK.daily.medianDeg, NECK_SOURCES.daily],
    ['daily-most', 'Looking down: the daily activity that bends the neck most', NECK.daily.mostDeg, NECK_SOURCES.daily],
    ['hair', 'Looking down: washing the hair', NECK.hairDeg, NECK_SOURCES.tasks],
    ['shoes', 'Looking down: tying shoes', NECK.shoesDeg, NECK_SOURCES.tasks],
  ];
  for (const [id, label, deg] of dips) {
    const pass = deg < press, gap = chinGapMm(body, Math.min(deg, press));
    rows.push({
      id: `down-${id}`, kind: 'looking-down', label, pass,
      value: pass ? `${deg}° of bend: the chin stays ${gap.toFixed(0)} mm above the pad` : `${deg}° of bend: past the ${press}° that presses the pad`,
      text: `This uses ${deg}° of bending forward and back. Taken as all forward, ${pass ? `the chin stops ${gap.toFixed(0)} mm above the pad` : `the chin passes the ${press}° at which the pad closes, so the pad is pressed without the wearer meaning to`}.`,
    });
  }

  /* A pillow. Lying on the back the trunk lies on the back panel and the pillow holds the back of the head up: how high it
   * must hold it for the chin to be on the pad. */
  const s = body.heightMm / DESIGNED_FOR_MM;
  const bedMm = chest.atMm[0] - chest.depthMm / 2 - (CORE.padMm + CORE.plateMm) * s;
  const needMm = headPointAt(body, body.occiput, press)[0] - bedMm, flatMm = body.occiput[0] - bedMm;
  const least = Math.min(...NECK.pillowMm), pillowClear = needMm > Math.max(...NECK.pillowMm);
  rows.push({
    id: 'lying-pillow', kind: 'lying', label: 'Lying on the back on a pillow', pass: pillowClear,
    value: `A pillow holding the head ${needMm.toFixed(0)} mm up presses the pad`,
    text: `Lying on the back on the back panel, the back of the head is ${flatMm.toFixed(0)} mm above the mattress with the neck straight. A pillow that holds it ${needMm.toFixed(0)} mm up bends the neck ${press}° and puts the chin on the pad. Pillows are ${least} to ${Math.max(...NECK.pillowMm)} mm high before a head lies on them; how far a head sinks in is not known here, so ${pillowClear ? 'none reaches it' : 'a pillow of ordinary height cannot be shown to stay under it'}. The motors behind the shoulders raise the trunk further, which only helps.`,
  });

  const reachFails = rows.filter(row => row.kind === 'reach' && !row.pass), accidentFails = rows.filter(row => row.kind !== 'reach' && !row.pass);
  // Moved along the chin's path, the pad passes the reach up to REACH_DEG and looking down only past the most daily
  // life bends the neck, the fifteen activities' most at the least.
  const anyAngle = { passes: NECK.daily.mostDeg < REACH_DEG, reachMostDeg: REACH_DEG, clearLeastDeg: NECK.daily.mostDeg };
  const passes = reachFails.length === 0 && accidentFails.length === 0;
  const basis = `The pad stands on the collar where the chin arrives with the neck bent ${press}° forward, the bend shared evenly between the body’s two neck joints (an estimate). Forward bend of people aged 66 to 75: ${NECK_SOURCES.reach} The bend daily activities use: ${NECK_SOURCES.daily} ${NECK_SOURCES.tasks} Holding the head lifted lying down: ${NECK_SOURCES.supine} Pillow heights: ${NECK_SOURCES.pillow} A hand, a forearm or an arm module nearer the pad than ${CHIN_PAD.clearMm} mm counts as a press (an estimate).`;
  const fix = passes ? null : [
    accidentFails.some(row => row.kind === 'looking-down')
      ? `No place on the chin’s forward path passes both: an older wearer can be counted on to bend ${d1(REACH_DEG)}° at most, and daily life bends the neck up to ${NECK.daily.mostDeg}°, and ${NECK.shoesDeg}° tying shoes. A pad near enough to reach is pressed by looking down. What would pass is a hands-free stop worked by a movement daily life does not make, or a chin pad that stops only on a deliberate second signal; that is a choice for the person the suit is for, and is not made here.`
      : '',
    accidentFails.some(row => row.kind === 'hand') ? 'A guard over the pad on the side the hand comes from, or the pad moved off the hand’s path.' : '',
    accidentFails.some(row => row.kind === 'lying') ? 'The powered arms switched off before lying down, so a press by a pillow stops nothing.' : '',
    reachFails.length ? 'The pad raised toward the chin.' : '',
  ].filter(Boolean).join(' ');
  return {
    pressDeg: press, at, dropMm, aboveBandMm: at[2] - chest.atMm[2], rows, reachFails, accidentFails, passes, anyAngle,
    notTried: [
      'A car’s seat belt across the collar: the body has no belt.',
      'A coat’s collar or a scarf over the pad: nothing worn over the suit is drawn.',
      'The jaw opening to yawn, chew or speak: the head has no jaw joint.',
      'Lying on the side or the front, and being helped up by someone’s arms round the shoulders.',
      'A wearer with a weak or painful neck: the figures are of healthy people.',
    ],
    basis, fix,
  };
}
