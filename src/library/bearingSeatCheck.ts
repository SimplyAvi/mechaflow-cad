/* Whether a bearing and its seat take the loads stated on it, at the project's required safety factor. The
 * bearing is judged against its maker's static and axial limits, the part by the pressure on the seat and
 * the shoulder and the shear that would push a shoulder out. Fatigue, life, speed, misalignment and the
 * shaft's own strength are not counted. See docs/bearing-seats.md. */
import type { KernelSeat } from '../kernel/types';
import type { BearingSeatCheck } from '../precision/documents';
import type { Units } from '../units/units';
import { axialShare, staticEquivalentN, type BearingSeatSize } from './bearingSeats';
import { judge, type Judgement, type Limit, type Strength } from './shaftCheck';
import { shearYield } from './shaftStandards';

export const BEARING_SEAT_SOURCE = 'The bearing maker\'s static and axial limits; seat and shoulder pressure and shear against yield, shear yield 0.577 of tensile (von Mises)';

export interface SeatInput {
  units: Units;
  factor: number;
  size: BearingSeatSize;
  /** The seat as the kernel cut it. */
  seat: KernelSeat;
  check: BearingSeatCheck | undefined;
  /** The part the seat is cut in. */
  own: Strength | undefined;
}

const ringArea = (outerMm: number, innerMm: number) => Math.PI / 4 * Math.max(0, outerMm ** 2 - innerMm ** 2);

/** Whether a seat and its shoulder go all the way round the bearing in the finished part. */
export const seatWhole = (seat: KernelSeat): boolean => Boolean(seat.shoulder?.whole) && (seat.bearsMm ?? 0) > 0;
/** Whether a shaft's shoulder is too small to hold the bearing's inner ring. */
export const shoulderLow = (seat: KernelSeat, size: BearingSeatSize): boolean => !seat.internal && (seat.shoulder?.diameterMm ?? 0) < size.shaftShoulderMinMm - 0.005;

/** A bearing seat: a shaft shoulder too small to hold the inner ring always, the loads where they are stated. */
export function judgeBearingSeat({ units, factor, size, seat, check, own }: SeatInput): Judgement | undefined {
  const shoulderMm = seat.shoulder?.diameterMm ?? 0;
  const low = shoulderLow(seat, size)
    ? `The shaft leaves a ${units.text('length', shoulderMm)} shoulder: a ${size.designation} needs at least ${units.text('length', size.shaftShoulderMinMm)} to bear on its inner ring.` : null;
  const lowFix = `Use a shaft of at least ${units.text('length', size.shaftShoulderMinMm)}, or a bearing with a smaller bore.`;
  const radialN = check?.radialN ?? 0, axialN = check?.axialN ?? 0;
  if (!radialN && !axialN) return low ? { state: 'fail', why: low, fix: lowFix } : undefined;

  const strength: Strength | undefined = check?.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'as stated' } : own;
  const force = (value: number) => units.text('force', value);
  const length = (value: number) => units.text('length', value);
  const limits: Limit[] = [{
    name: 'Bearing static load', load: staticEquivalentN(radialN, axialN), limit: size.staticLoadN,
    note: axialN ? `Radial and axial together, against its static rating` : 'Its static rating',
  }];
  if (axialN) limits.push({ name: 'Bearing axial load', load: axialN, limit: axialShare(size) * size.staticLoadN, note: `${axialShare(size) * 100}% of its static rating of ${force(size.staticLoadN)}` });
  const bearsMm = seat.bearsMm ?? 0, whole = seatWhole(seat);
  if (strength && whole) {
    const yields = `${strength.from}, ${units.text('stress', strength.mpa)} yield`;
    const across = seat.internal ? size.outerMm : size.boreMm;
    if (radialN) limits.push({ name: 'Seat pressure', load: radialN, limit: across * bearsMm * strength.mpa, note: bearsMm < size.widthMm ? `${length(bearsMm)} of the bearing's ${length(size.widthMm)} width, ${yields}` : yields });
    if (axialN) {
      const bearingOn = seat.internal ? ringArea(size.outerMm - 2 * size.chamferMinMm, shoulderMm) : ringArea(shoulderMm, size.boreMm + 2 * size.chamferMinMm);
      limits.push({ name: 'Shoulder pressure', load: axialN, limit: bearingOn * strength.mpa, note: yields });
      const behind = seat.shoulder?.behindMm;
      if (seat.internal && behind) {
        limits.push({ name: 'Shoulder shear', load: axialN, limit: Math.PI * size.outerMm * behind * shearYield.share * strength.mpa, note: `${length(behind)} of material behind it` });
      }
    }
  }
  const missing = !whole ? `The seat or its shoulder does not go all the way round: ${seat.internal ? 'the bore breaks out of the part, or ' : ''}another feature cuts into it. Neither is judged. Move the seat, or what cuts it.`
    : strength ? null : 'This part has no yield strength, so its seat and shoulder are not judged. Give the part a material, or state its strength.';
  const result = judge(units, 'force', 0, factor, limits, missing, { holds: 'The bearing and its seat hold', fails: 'The bearing or its seat fails' });
  return {
    ...result,
    ...low && { state: 'fail' as const, why: [low, result.state === 'fail' ? result.why : ''].filter(Boolean).join(' ') },
    ...(low || result.state === 'fail') && { fix: low ? lowFix : 'Choose a bearing with a higher rating, use a stronger material, or lower the load.' },
    ...!low && result.state === 'pass' && axialN > 0 && { caution: 'The shoulder holds it one way only. Hold it the other way with a retaining ring or a cap.' },
  };
}
