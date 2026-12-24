/* Whether the shell of a forearm cuff is thick enough for what it holds, and the thinnest wall that is. A screening
 * estimate for choosing a wall, not a stress analysis: it takes the shell as a thin ring closed by its straps, loaded
 * by the couple that holds the wearer's arm to the machine. See docs/measuring.md#shell-strength. */
import { carriedSegments, LIFT_LB, personArm, pounds, SEGMENTS } from '../library/lifting';
import { materialById, strengthOf, thinnestWall } from '../layout/hollow';
import type { MeasuredReference } from '../precision/documents';
import { STANDARD_GRAVITY } from '../precision/studies';
import { CUFF_LEAST_WALL_MM, CUFF_MOST_WALL_MM, cuffLayout, type CuffSettings } from './cuff';

/** What the cuff holds: the wearer's own arm, which the machine lifts, or that and the 25 lb load as well, as if the hand
 * took the load rather than a hook on the frame. */
export type CuffLoadCase = 'arm' | 'arm-and-load';
export const cuffLoadNames: Readonly<Record<CuffLoadCase, string>> = {
  arm: 'The wearer\u2019s arm, with the load on a hook', 'arm-and-load': 'The arm and the 25 lb load, held by the hand',
};

/** The share of a ring's diametral load that is its peak bending moment per radius (Roark, thin ring in compression). */
const RING_MOMENT = 0.318;

/** The moment the cuff holds, at the elbow end of the forearm, N·m, and how it is made up. */
export function cuffMoment(reference: MeasuredReference, loadCase: CuffLoadCase, statureM?: number): { momentNm: number; armNm: number; loadNm: number } {
  const person = personArm(reference, statureM);
  const forearm = person.segments.find(item => item.name === 'forearm')!, hand = person.segments.find(item => item.name === 'hand')!;
  // The load is held at the middle of the hand: the forearm and the hand's own reach from the elbow.
  const leverM = forearm.lengthM + SEGMENTS.hand.centre * hand.lengthM;
  const armNm = carriedSegments(person, leverM).reduce((sum, segment) => sum + segment.kg * segment.leverM, 0) * STANDARD_GRAVITY;
  const loadNm = loadCase === 'arm-and-load' ? pounds(LIFT_LB) * STANDARD_GRAVITY * leverM : 0;
  return { momentNm: armNm + loadNm, armNm, loadNm };
}

export interface CuffStrength {
  state: 'pass' | 'fail' | 'not-checked';
  why: string;
  steps: string[];
  figures?: { momentNm: number; forceN: number; stressMpa: number; strengthMpa: number; factor: number; margin: number };
}

/** The stress in the shell wall at these numbers. */
function shellStress(reference: MeasuredReference, settings: CuffSettings, loadCase: CuffLoadCase, statureM?: number) {
  const layout = cuffLayout(reference, settings), moment = cuffMoment(reference, loadCase, statureM);
  const lengthMm = layout.toMm - layout.fromMm;
  const middle = layout.stations.reduce((best, item) => Math.abs(item.atMm - (layout.fromMm + layout.toMm) / 2) < Math.abs(best.atMm - (layout.fromMm + layout.toMm) / 2) ? item : best);
  // The ring's radius is taken to the middle of the wall, from the average of the half width and half depth.
  const radiusMm = (middle.oval.halfWidth + middle.oval.halfDepth) / 2 + middle.flareMm + settings.gapMm + settings.wallMm / 2;
  // A row of vents across the shell takes this share of its width.
  const netShare = settings.ventMm > 0 ? Math.max(0.1, 1 - settings.ventMm / settings.ventSpacingMm) : 1;
  const effectiveMm = lengthMm * netShare;
  return { moment, lengthMm, radiusMm, netShare, ...ringStress(moment.momentNm, lengthMm, radiusMm, effectiveMm, settings.wallMm) };
}

/** A cuff of this length holding this moment, as a thin ring of this radius to the middle of its wall, this much of its
 * length left by the vents, and this wall: the force at each end, N, and the peak stress in the wall, MPa. */
export function ringStress(momentNm: number, lengthMm: number, radiusMm: number, effectiveMm: number, wallMm: number): { forceN: number; stressMpa: number } {
  // The load is spread over the length with the cuff pressing most at its two ends: each end's resultant acts a quarter
  // of the length in, so the couple's arm is half the length.
  const forceN = 2 * momentNm / (lengthMm / 1000);
  const perMm = RING_MOMENT * forceN * radiusMm / effectiveMm;
  return { forceN, stressMpa: 6 * perMm / wallMm ** 2 };
}

/** The shell wall of these numbers against what holds the arm, at the design's safety factor. */
export function judgeCuffShell(reference: MeasuredReference, settings: CuffSettings, loadCase: CuffLoadCase, safetyFactor: number, statureM?: number): CuffStrength {
  const material = materialById(settings.shellMaterialId), rated = material && strengthOf(material);
  if (!material || !rated) return { state: 'not-checked', why: 'The shell\u2019s material has no strength figure in the material table.', steps: [] };
  let found: ReturnType<typeof shellStress>;
  try { found = shellStress(reference, settings, loadCase, statureM); } catch (cause) { return { state: 'not-checked', why: cause instanceof Error ? cause.message : String(cause), steps: [] }; }
  const margin = rated.mpa / (found.stressMpa * safetyFactor);
  const text = `${Number(found.stressMpa.toFixed(1))} N/mm² against ${rated.mpa} N/mm² at a safety factor of ${safetyFactor}`;
  const steps = [
    `Load: ${cuffLoadNames[loadCase].toLowerCase()}. Moment at the elbow ${Number(found.moment.momentNm.toFixed(1))} N·m (${Number(found.moment.armNm.toFixed(1))} the arm${found.moment.loadNm ? `, ${Number(found.moment.loadNm.toFixed(1))} the load` : ''}), from the measured arm and the 25 lb lifting case.`,
    `Held as a pair of forces at the two ends of the ${Number(found.lengthMm.toFixed(0))} mm cuff, a half length apart: ${Number(found.forceN.toFixed(0))} N.`,
    `The shell as a thin ring ${Number((found.radiusMm * 2).toFixed(0))} mm across, closed by its straps, loaded across its diameter: peak bending ${RING_MOMENT} x force x radius, over the length, less the vents (${Math.round(found.netShare * 100)}% left).`,
    `Stress in the wall: 6 x moment / wall² = ${Number(found.stressMpa.toFixed(1))} N/mm². ${material.name} ${rated.basis === 'yield' ? 'yields' : 'breaks'} at ${rated.mpa} N/mm², as printed material, with no allowance for layers.`,
    'A screening estimate. Straps, strap slots, the opening along the top, fittings and fatigue are not worked out, and the table\u2019s figure is for the plain material.',
  ];
  const figures = { momentNm: found.moment.momentNm, forceN: found.forceN, stressMpa: found.stressMpa, strengthMpa: rated.mpa, factor: safetyFactor, margin };
  return margin >= 1
    ? { state: 'pass', why: `The shell wall holds: ${text}.`, steps, figures }
    : { state: 'fail', why: `The shell wall is too thin: ${text}.`, steps, figures };
}

export type CuffWallSearch = { ok: true; wallMm: number; wasMm: number; held: boolean; massRatio: number } | { ok: false; why: string };

/** The thinnest wall, to a tenth of a millimetre and no less than the cuff's own least, that holds. `massRatio` is the shell's
 * mass at that wall over its mass now, taken as the wall's ratio, which is close because the shell is a thin band. */
export function lightestShellWall(reference: MeasuredReference, settings: CuffSettings, loadCase: CuffLoadCase, safetyFactor: number, statureM?: number): CuffWallSearch {
  const now = judgeCuffShell(reference, settings, loadCase, safetyFactor, statureM);
  if (!now.figures && now.state === 'not-checked') return { ok: false, why: now.why };
  const wallMm = thinnestWall(CUFF_LEAST_WALL_MM, CUFF_MOST_WALL_MM, wall => judgeCuffShell(reference, { ...settings, wallMm: wall }, loadCase, safetyFactor, statureM).state === 'pass');
  return wallMm === null
    ? { ok: false, why: `No wall up to ${CUFF_MOST_WALL_MM} mm holds ${cuffLoadNames[loadCase].toLowerCase()} in ${materialById(settings.shellMaterialId)?.name}. Choose a stronger material or a longer cuff.` }
    : { ok: true, wallMm, wasMm: settings.wallMm, held: now.state === 'pass', massRatio: wallMm / settings.wallMm };
}
