/* Seats for standard deep groove ball bearings: what a referenced bearing makes of a bore or a shaft end.
 * A feature stores only the basic designation. The boundary sizes and load ratings are the library
 * bearing's; the shoulder sizes, fit classes and load rules come from the cited tables that the screws,
 * keys and rings are in. See docs/bearing-seats.md. */
import data from '../../data/standard-components.seed.json';
import parts from '../../data/standard-parts.seed.json';
import type { BearingTurns } from '../precision/documents';

const seats = data.bearingSeats;

export interface BearingSeatSize {
  /** The basic designation, which every shield and seal variant shares: "608". */
  designation: string;
  /** The library bearing it is. */
  itemId: string;
  boreMm: number;
  outerMm: number;
  widthMm: number;
  staticLoadN: number;
  limitingSpeedRpm: number;
  /** The shaft shoulder: no smaller than holds the inner ring, no larger than clears its shield. */
  shaftShoulderMinMm: number;
  shaftShoulderMaxMm: number;
  /** The bore through the housing shoulder, the widest that still holds the outer ring. */
  housingShoulderMm: number;
  /** The largest corner radius at a shoulder. */
  filletMaxMm: number;
  chamferMinMm: number;
  /** Where the boundary sizes and ratings, and the shoulder sizes, are published. */
  sourceIds: string[];
}

/** "608ZZ" is a 608 with two shields: a seat is the same for all of them. */
export const basicDesignation = (designation: string): string => /^\d+/.exec(designation)?.[0] ?? designation;

const abutments = seats.abutments as Record<string, Omit<BearingSeatSize, 'designation' | 'itemId' | 'boreMm' | 'outerMm' | 'widthMm' | 'staticLoadN' | 'limitingSpeedRpm' | 'sourceIds'> & { sourceId: string }>;

/** Every library bearing whose shoulder sizes are published, smallest bore first. */
export const bearingSeatSizes: BearingSeatSize[] = parts.bearings.flatMap(bearing => {
  const designation = basicDesignation(bearing.designation), row = abutments[designation];
  if (!row) return [];
  const { sourceId, ...abutment } = row;
  const { itemId, boreMm, outerMm, widthMm, staticLoadN, limitingSpeedRpm } = bearing;
  return [{ designation, itemId, boreMm, outerMm, widthMm, staticLoadN, limitingSpeedRpm, ...abutment, sourceIds: [...new Set([bearing.sourceId, sourceId])] }];
}).sort((a, b) => a.boreMm - b.boreMm || a.outerMm - b.outerMm);

export const bearingSeatSize = (designation: string): BearingSeatSize | undefined => bearingSeatSizes.find(size => size.designation === designation);
export const bearingProblem = (designation: string): string => `No shoulder sizes are recorded for a ${designation} bearing. Choose ${bearingSeatSizes.map(size => size.designation).join(', ')}.`;

export const fitSourceId = seats.fits.sourceId;
export const staticLoadSourceId = seats.staticLoad.sourceId;
export const axialLimitSourceId = seats.axialLimit.sourceId;

export const turnsLabels: Record<BearingTurns, string> = { shaft: 'The shaft turns (inner ring)', housing: 'The housing turns (outer ring)' };

/** A tolerance class and how far above and below the nominal size it allows. */
export interface SeatFit { name: string; upperMm: number; lowerMm: number }

/** The fit of a bore or a shaft for a bearing, by which of its rings turns under the load. */
export function seatFit(size: Pick<BearingSeatSize, 'boreMm' | 'outerMm'>, seat: 'bore' | 'shaft', rotating: BearingTurns): SeatFit {
  const name = seats.fits[rotating === 'shaft' ? 'shaftTurns' : 'housingTurns'][seat];
  const nominal = seat === 'bore' ? size.outerMm : size.boreMm;
  const row = (seats.fits.deviationsUm as Record<string, number[][]>)[name].find(([over, upTo]) => nominal > over && nominal <= upTo);
  if (!row) throw Error(`No ${name} limits are recorded for ${nominal} mm.`);
  return { name, upperMm: row[2] / 1000, lowerMm: row[3] / 1000 };
}

/** The largest pure axial load a bearing takes, as a share of its static rating. */
export const axialShare = (size: Pick<BearingSeatSize, 'boreMm'>): number =>
  size.boreMm <= seats.axialLimit.smallBoreUpToMm ? seats.axialLimit.smallShare : seats.axialLimit.share;

/** The static load a radial and an axial load together are worth to the bearing. */
export const staticEquivalentN = (radialN: number, axialN: number): number =>
  Math.max(radialN, seats.staticLoad.radialFactor * radialN + seats.staticLoad.axialFactor * axialN);
