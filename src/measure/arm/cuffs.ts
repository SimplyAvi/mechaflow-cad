/* The two cuffs of the arm assist standard. The forearm's is the forearm cuff tool's, made to the measured forearm. The upper arm
 * is not measured: its cuff is the same tool run on a stand-in reading that is the forearm's largest section scaled up by an
 * average adult's ratio, which the wearer's clinician replaces by measuring. See docs/arm-assist-standard.md. */
import { ovalPoint } from '../armShape';
import { materialById } from '../../layout/hollow';
import { newReference } from '../reference';
import type { BodyReading, MeasuredReference } from '../../precision/documents';
import { drawableReadings } from '../armShape';
import { CUFF_MATERIALS, cuffLayout, startingSettings, type CuffLayout, type CuffSettings } from '../cuff';

/** How much bigger round, and across, the upper arm is than the forearm's largest section: an average adult's relaxed upper arm
 * (about 30 cm round) against the widest part of the forearm (about 27 cm). */
export const UPPER_ARM_RATIO = 1.1;
/** Where along the upper arm, as shares of its length from the elbow, the stand-in readings are: its middle three fifths. */
const UPPER_READINGS_AT = [0.2, 0.35, 0.5, 0.65, 0.8] as const;

/** The upper arm as the cuff tool reads an arm: five readings of one section, the forearm's largest scaled up, along the middle of
 * the upper arm from the elbow. */
export function upperReference(forearm: MeasuredReference, upperMm: number): MeasuredReference {
  const widest = drawableReadings(forearm.readings).reduce((best, item) => item.circumferenceMm > best.circumferenceMm ? item : best);
  const readings: BodyReading[] = UPPER_READINGS_AT.map((share, i) => ({
    id: `upper-${i}`, distanceMm: Math.round(share * upperMm), method: 'estimate',
    circumferenceMm: Math.round(widest.circumferenceMm * UPPER_ARM_RATIO), widthMm: Math.round(widest.widthMm * UPPER_ARM_RATIO),
  }));
  return { ...newReference(forearm.takenOn), id: `upper-${forearm.id}`, arm: forearm.arm, readings, posture: forearm.posture, takenOn: forearm.takenOn, notes: 'The upper arm, stood in for by the forearm’s widest section scaled by an average adult’s ratio.' };
}

/** What the upper arm's cuff is made with: the tool's starting settings for it. */
export const upperSettings = (reference: MeasuredReference): CuffSettings => startingSettings(reference);

/** The distance round a cuff's oval at `outMm` off the arm, mm. */
function perimeterMm(oval: CuffLayout['stations'][number]['oval'], outMm: number): number {
  const around = 72;
  const points = Array.from({ length: around }, (_, i) => ovalPoint(oval, i * 2 * Math.PI / around, outMm));
  return points.reduce((sum, point, i) => { const next = points[(i + 1) % around]!; return sum + Math.hypot(next[0] - point[0], next[1] - point[1]); }, 0);
}

/** What a cuff weighs, kg: its shell and liner each as a solid band, the length of the cuff, with the opening along the top taken
 * out and the vents and straps left in. A ceiling, kept as an allowance in the machine's mass until the part itself is weighed. */
export function cuffKg(reference: MeasuredReference, settings: CuffSettings): { shellKg: number; linerKg: number; kg: number; layout: CuffLayout } {
  const layout = cuffLayout(reference, settings);
  const lengthMm = layout.toMm - layout.fromMm, share = settings.openingPercent / 100;
  const stations = layout.stations;
  const mean = (outMm: number) => stations.reduce((sum, item) => sum + perimeterMm(item.oval, outMm) - share * item.oval.halfWidth * 2, 0) / stations.length;
  const density = (id: string) => materialById(id)?.densityKgM3 ?? 1250;
  const shellKg = mean(settings.gapMm) * lengthMm * settings.wallMm * 1e-9 * density(settings.shellMaterialId);
  const linerKg = mean(0) * lengthMm * settings.gapMm * 1e-9 * density(CUFF_MATERIALS[settings.liner].materialId);
  return { shellKg, linerKg, kg: shellKg + linerKg, layout };
}

/** The forearm bar's ring bearing on the forearm cuff, so the cuff turns with the forearm as the hand turns palm up or
 * down while the bar stays beside the elbow's hinge: two printed races, at a quarter and three quarters of the cuff's length,
 * each 12 mm wide and 5 mm thick, 1 mm off the shell, running in a groove round it. Each race is an arc on the outer side,
 * from 30° toward the cuff's opening to 80° toward the middle of its band, so it stays on the band, which reaches 36° past
 * the outer side toward the opening, and nothing of it is on the inner side, against the body. With the palm-side opening
 * the hand assist's cuff has, that is from 30° toward the palm to 80° toward the back of the forearm; with the powered
 * grip's cuff, open along the back, from 30° toward the back to 80° toward the palm. */
export const FOREARM_RING = { gapMm: 1, thickMm: 5, widthMm: 12, at: [0.25, 0.75], towardOpeningDeg: 30, towardBandDeg: 80 } as const;

/** What the two races weigh, kg, in the cuff's shell material: a solid arc each, round the middle of the cuff. */
export function forearmRingKg(layout: CuffLayout, settings: CuffSettings): number {
  const middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
  const outMm = middle.flareMm + settings.gapMm + settings.wallMm + FOREARM_RING.gapMm + FOREARM_RING.thickMm / 2;
  const share = (FOREARM_RING.towardOpeningDeg + FOREARM_RING.towardBandDeg) / 360;
  const density = materialById(settings.shellMaterialId)?.densityKgM3 ?? 1250;
  return FOREARM_RING.at.length * perimeterMm(middle.oval, outMm) * share * FOREARM_RING.thickMm * FOREARM_RING.widthMm * 1e-9 * density;
}
