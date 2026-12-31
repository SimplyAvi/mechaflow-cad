/* The two cuffs of the arm assist standard. The forearm's is the forearm cuff tool's, made to the measured forearm. The upper arm
 * is not measured: its cuff is the same tool run on a stand-in reading that is the forearm's largest section scaled up by an
 * average adult's ratio, which the wearer's clinician replaces by measuring. See docs/arm-assist-standard.md. */
import { armShape, ovalPoint } from '../armShape';
import { personArm } from '../../library/lifting';
import { materialById } from '../../layout/hollow';
import { newReference } from '../reference';
import type { BodyReading, MeasuredReference } from '../../precision/documents';
import { drawableReadings } from '../armShape';
import { CUFF_MATERIALS, CUFF_MIN_LENGTH_MM, cuffLayout, leastCuffLengthMm, startingSettings, type CuffLayout, type CuffSettings } from '../cuff';
import { ELBOW_GUARD } from './machine';

/** How much bigger round, and across, the upper arm is than the forearm's largest section: an average adult's relaxed upper arm
 * (about 30 cm round) against the widest part of the forearm (about 27 cm). */
export const UPPER_ARM_RATIO = 1.1;
/** Where along the upper arm, as shares of its length from the elbow, the stand-in readings are: from 32% to 85% of it, which
 * keeps the cuff's end off the forearm at the elbow, but none nearer the shoulder than SHOULDER_CLEAR_MM leaves. From 30%,
 * bending fully, arm 24's forearm, as big round and as wide as it was measured, reached 1.7 mm into the shell's end. */
export const UPPER_READINGS_AT = [0.32, 0.45, 0.6, 0.75, 0.85] as const;
/** How far down the upper arm from the shoulder's middle its cuff starts at the least, mm. The shoulder's parts end 46 mm
 * down the arm whatever its length (worn.ts: the ring bearing's rail 38 mm down, the bar's carriage on it and the shoulder
 * sector's tie), and a coat sleeve is read round the arm from 2 mm inside the cuff's end (everyday.ts). At 85% of the upper
 * arm the cuff starts this far down or further from 1,720 mm tall; a shorter arm's would start under those parts, 43 mm
 * down for a person 1,550 mm tall, and the sleeve would have to go round the sector's tie too, 68 to 78 mm past its ease.
 * An upper arm under 159 mm long, a person's under about 850 mm tall, has no room for that and the cuff tool's least
 * length, CUFF_MIN_LENGTH_MM: its cuff keeps that length and starts nearer the shoulder, no nearer than 85% of the arm. */
export const SHOULDER_CLEAR_MM = 48;

/** The upper arm as the cuff tool reads an arm: readings of one section, the forearm's largest scaled up, along the middle of
 * the upper arm from the elbow, none nearer the shoulder than SHOULDER_CLEAR_MM leaves: five, or fewer on an arm so short
 * that two or more would fall at that limit. */
export function upperReference(forearm: MeasuredReference, upperMm: number): MeasuredReference {
  const widest = drawableReadings(forearm.readings).reduce((best, item) => item.circumferenceMm > best.circumferenceMm ? item : best);
  const endMm = Math.max(Math.floor(upperMm - SHOULDER_CLEAR_MM), Math.round(UPPER_READINGS_AT[0] * upperMm) + CUFF_MIN_LENGTH_MM);
  const places = [...new Set(UPPER_READINGS_AT.map(share => Math.min(Math.round(share * upperMm), endMm)))];
  const readings: BodyReading[] = places.map((distanceMm, i) => ({
    id: `upper-${i}`, distanceMm, method: 'estimate',
    circumferenceMm: Math.round(widest.circumferenceMm * UPPER_ARM_RATIO), widthMm: Math.round(widest.widthMm * UPPER_ARM_RATIO),
  }));
  return { ...newReference(forearm.takenOn), id: `upper-${forearm.id}`, arm: forearm.arm, readings, posture: forearm.posture, takenOn: forearm.takenOn, notes: 'The upper arm, stood in for by the forearm’s widest section scaled by an average adult’s ratio.' };
}

/** How much of the turn round the arm each cuff's hard shell covers, degrees: a plate on the outer side, the side away from
 * the body, held on by soft straps. The inner side of an arm folds and rests against the body, so a hard shell there
 * presses into the other arm segment or the chest. Narrower than this, the shell is not much more than the bar's bracket;
 * from about 100° a part of the other cuff, bending the elbow fully, meets the shell again. */
export const SIDE_SHELL_DEG = 80;
/** The forearm's shell covers more, turned 45° from the back toward the outer side: its back edge reaches the hand
 * assist's spring housing, which stands on the back of the forearm, and the rest is on the outer side where the bar's rings
 * are. Wider, or turned further toward the back, and at a bent elbow it meets the upper arm's cuff. */
export const FOREARM_SHELL_DEG = 110, FOREARM_TURN_DEG = 45;
/** A soft strap's webbing, mm thick and as dense as nylon, kg per cubic metre. */
const STRAP_MM = 1.5, STRAP_KG_M3 = 1150;

/** The cuff tool's settings with the hard shell on the outer side only and the soft straps round the rest of the arm. It has
 * no vents: they would be across the whole of what the shell leaves bare. */
export const sideShelled = (settings: CuffSettings, span = SIDE_SHELL_DEG, turnDeg = 0): CuffSettings => ({ ...settings, shellSpanDeg: span, shellTurnDeg: turnDeg, ventMm: 0 });

/** The forearm's cuff: open along the palm side, where the hand assist's springs ride on its back, with its shell turned
 * toward the outer side, which for a left arm is toward the first side of the opening, and for a right arm the other. */
export const forearmShelled = (settings: CuffSettings, side: 'left' | 'right'): CuffSettings =>
  sideShelled({ ...settings, openOn: 'palm' }, FOREARM_SHELL_DEG, side === 'left' ? FOREARM_TURN_DEG : -FOREARM_TURN_DEG);

/** How far short of the elbow, along the forearm from the wrist crease, the forearm cuff ends at the least, mm. Nearer,
 * the end of its shell over the top of the forearm, which with the palm down is the side the elbow folds toward, meets the
 * upper arm as the elbow bends to 90°, as in sitting back with the forearms on a chair's armrests. On the simulated body
 * with its forearm fitted only to the widest reading, read all over, 35 mm short of the elbow it reached 4.7 mm into arm
 * 03's upper arm, and 40 mm short it was clear on every arm. With the forearm fitted at each reading, 30 mm short it reaches
 * 0.7 mm into arm 03's and 35 mm short it is clear. The distance is read off the simulated body, not a clinical source; a
 * clinician fitting the cuff sets it. */
export const ELBOW_CLEAR_MM = 40;

/** The forearm cuff ending at the forearm's last reading, or, where the forearm is too short for that, ELBOW_CLEAR_MM or a
 * little more short of the elbow, at a whole millimetre, but never shorter than the cuff tool's least, CUFF_MIN_LENGTH_MM.
 * The elbow is where the body draws it: at the forearm's own length, or, for a forearm measured without one, as from
 * photos, at its share of `heightMm`. */
export function clearOfElbow(settings: CuffSettings, reference: MeasuredReference, heightMm: number): CuffSettings {
  const shape = armShape(reference.readings);
  if (!shape) return settings;
  const lengthMm = personArm(reference, heightMm / 1000).segments.find(segment => segment.name === 'forearm')!.lengthM * 1000;
  // A share of height lands a hair off a whole millimetre (0.146 × 1,500 is 218.99999…), which floor would take a whole
  // millimetre further.
  const endMm = Math.floor(lengthMm - ELBOW_CLEAR_MM + 1e-6);
  return endMm < shape.toMm ? { ...settings, toMm: Math.max(shape.fromMm + CUFF_MIN_LENGTH_MM, endMm) } : settings;
}

/** The upper arm's cuff beginning, from the elbow, where the elbow guard's plate on the upper bar ends, ELBOW_GUARD.reachMm
 * along the arm, when its readings begin nearer the elbow than that. The plate stands out beyond everything the upper arm
 * carries within its reach, so a coat sleeve over a cuff that begins under it has to go round both. Where the upper arm
 * is too short for a cuff that can be made beyond the plate, the cuff stays where its readings put it: begun further from
 * the elbow it would be shorter and still under the plate (docs/arm-assist-standard.md, decision 21). */
function clearOfElbowGuard(settings: CuffSettings, reference: MeasuredReference): CuffSettings {
  const shape = armShape(reference.readings);
  if (!shape || shape.fromMm >= ELBOW_GUARD.reachMm) return settings;
  return shape.toMm - ELBOW_GUARD.reachMm >= leastCuffLengthMm(settings) ? { ...settings, fromMm: ELBOW_GUARD.reachMm } : settings;
}

/** What the upper arm's cuff is made with: the tool's starting settings for it, with the shell on the outer side, begun
 * clear of the elbow guard where a cuff fits beyond it. */
export const upperSettings = (reference: MeasuredReference): CuffSettings => clearOfElbowGuard(sideShelled(startingSettings(reference), SIDE_SHELL_DEG), reference);

/** The distance round a cuff's oval at `outMm` off the arm, mm. */
function perimeterMm(oval: CuffLayout['stations'][number]['oval'], outMm: number): number {
  const around = 72;
  const points = Array.from({ length: around }, (_, i) => ovalPoint(oval, i * 2 * Math.PI / around, outMm));
  return points.reduce((sum, point, i) => { const next = points[(i + 1) % around]!; return sum + Math.hypot(next[0] - point[0], next[1] - point[1]); }, 0);
}

/** What a cuff weighs, kg: its shell and liner each as a solid band, the length of the cuff, with the opening taken out (or, for
 * a side shell, only the shell's span left) and the vents left in, and its soft straps. A ceiling, kept as an allowance in the
 * machine's mass until the part itself is weighed. */
export function cuffKg(reference: MeasuredReference, settings: CuffSettings): { shellKg: number; linerKg: number; strapsKg: number; kg: number; layout: CuffLayout } {
  const layout = cuffLayout(reference, settings);
  const lengthMm = layout.toMm - layout.fromMm, share = settings.openingPercent / 100;
  const stations = layout.stations;
  const mean = (outMm: number) => stations.reduce((sum, item) => sum + (settings.shellSpanDeg === undefined ? perimeterMm(item.oval, outMm) - share * item.oval.halfWidth * 2 : perimeterMm(item.oval, outMm) * settings.shellSpanDeg / 360), 0) / stations.length;
  const density = (id: string) => materialById(id)?.densityKgM3 ?? 1250;
  const shellKg = mean(settings.gapMm) * lengthMm * settings.wallMm * 1e-9 * density(settings.shellMaterialId);
  const linerKg = mean(0) * lengthMm * settings.gapMm * 1e-9 * density(CUFF_MATERIALS[settings.liner].materialId);
  const strapsKg = layout.straps.reduce((sum, strap) => sum + strap.lengthMm * settings.strapWidthMm * STRAP_MM * 1e-9 * STRAP_KG_M3, 0);
  return { shellKg, linerKg, strapsKg, kg: shellKg + linerKg + strapsKg, layout };
}

/** The forearm bar's ring bearing on the forearm cuff, so the cuff turns with the forearm as the hand turns palm up or
 * down while the bar stays beside the elbow's hinge: two printed races, at a quarter and three quarters of the cuff's length,
 * each 12 mm wide and 5 mm thick, 1 mm off the shell, running in a groove round it. On a short forearm, where the bar's
 * bracket to the race nearer the elbow would be under the elbow guard, that race stands just past the guard
 * (forearmRaces), and on one too short for both the standard is not worked out. Each
 * race is an arc 30° either side of a middle 20° from the arm's outer side toward the back, which keeps it inside the
 * forearm's shell: that shell reaches 10° past the outer side and 100° toward the back, so the race stays on it and
 * nothing of it is on the inner side, against the body. */
export const FOREARM_RING = { gapMm: 1, thickMm: 5, widthMm: 12, at: [0.25, 0.75], halfSpanDeg: 30, towardBackDeg: 20 } as const;

const mm = (value: number) => `${Number(value.toFixed(1))} mm`;

/** Where along the forearm cuff, mm from the wrist crease, the ring bearing's races stand, in FOREARM_RING.at's order: each
 * at its share of the cuff, except one whose bracket to the forearm bar would be nearer the elbow's hinge than `needMm`,
 * under the elbow guard, which stands just past that, toward the wrist. `fromElbow` is how far from the hinge, mm, the
 * bracket to a race at a place along the cuff starts. On a forearm too short for that, a problem in words instead: where
 * even the cuff's end at the wrist is not past the guard, or where the races so moved would overlap, as two races in their
 * grooves cannot. */
export function forearmRaces(layout: Pick<CuffLayout, 'fromMm' | 'toMm'>, fromElbow: (atMm: number) => number, needMm: number): { atMm: number[] } | { problem: string } {
  const { fromMm, toMm } = layout;
  const placed = FOREARM_RING.at.map(share => fromMm + (toMm - fromMm) * share);
  if (placed.every(atMm => fromElbow(atMm) >= needMm)) return { atMm: placed };
  const end = fromElbow(fromMm) > fromElbow(toMm) ? fromMm : toMm;
  if (fromElbow(end) < needMm) {
    return { problem: `The forearm is too short for the forearm bar’s ring bearing. Even at the forearm cuff’s end by the wrist, the bar’s bracket to a race would be ${mm(fromElbow(end))} from the elbow’s hinge, inside the elbow guard’s reach, where it needs ${mm(needMm)}.` };
  }
  const atMm = placed.map(atMm => {
    if (fromElbow(atMm) >= needMm) return atMm;
    let [near, far] = [atMm, end];
    for (let i = 0; i < 40; i++) { const middle = (near + far) / 2; if (fromElbow(middle) >= needMm) far = middle; else near = middle; }
    return far;
  });
  const apartMm = Math.min(...atMm.slice(1).map((place, i) => Math.abs(place - atMm[i]!)));
  if (apartMm < FOREARM_RING.widthMm) {
    return { problem: `The forearm is too short for the forearm bar’s ring bearing. Moved toward the wrist until the bar’s brackets to them are clear of the elbow guard, its two races would be ${mm(apartMm)} apart, middle to middle, and races ${mm(FOREARM_RING.widthMm)} wide need ${mm(FOREARM_RING.widthMm)} not to overlap.` };
  }
  return { atMm };
}

/** What the two races weigh, kg, in the cuff's shell material: a solid arc each, round the middle of the cuff. */
export function forearmRingKg(layout: CuffLayout, settings: CuffSettings): number {
  const middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
  const outMm = middle.flareMm + settings.gapMm + settings.wallMm + FOREARM_RING.gapMm + FOREARM_RING.thickMm / 2;
  const share = 2 * FOREARM_RING.halfSpanDeg / 360;
  const density = materialById(settings.shellMaterialId)?.densityKgM3 ?? 1250;
  return FOREARM_RING.at.length * perimeterMm(middle.oval, outMm) * share * FOREARM_RING.thickMm * FOREARM_RING.widthMm * 1e-9 * density;
}
