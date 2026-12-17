/* What current a wire carries, read from data/wire-ratings.seed.json. Every figure there is a published
 * one with its source named on the file, the way the process rules are (`processRules.ts`): nothing here
 * is worked out or guessed, and a gauge or insulation the table does not list has no rating. Amperes,
 * degrees Celsius, millimetres. */

import data from '../../data/wire-ratings.seed.json';

export interface RatingSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  retrieved: string;
  basis: string;
}
export const ratingSource: RatingSource = data.source;

/** The insulation temperature ratings the table has a column for. */
export const insulationRatings = data.insulationC as readonly number[];
/** The one a wire is taken to have until the user says otherwise: the lowest the table lists. */
export const DEFAULT_INSULATION_C = insulationRatings[0]!;
export const insulationNote = (insulationC: number): string =>
  (data.insulationNotes as Record<string, string>)[String(insulationC)] ?? `${insulationC} °C insulation`;
/** The air temperature the table's ampacities are for. */
export const RATING_AMBIENT_C: number = data.ambientC;

/** The gauges the table lists, largest wire first. */
export const ratedGauges: readonly number[] = data.rows.map(row => row.awg);

/** The table's ampacity of one wire alone in a cable of three or fewer, or null where it has none. */
export function wireRating(awg: number, insulationC: number): number | null {
  const column = insulationRatings.indexOf(insulationC);
  const row = data.rows.find(item => item.awg === awg);
  return column < 0 || !row ? null : row.amps[column] ?? null;
}

/** What the ampacities are multiplied by when this many conductors in the cable carry current. */
export function bundleFactor(carrying: number): number {
  const found = data.bundle.factors.find(item => carrying >= item.from && (item.to === null || carrying <= item.to));
  return found ? found.factor : 1;
}
export const bundleNote: string = data.bundle.note;

export const constants = {
  /** Annealed copper at 20 °C, in ohm metres. */
  copperResistivity20C: data.constants.copperResistivity20COhmM.value,
  copperTemperatureCoefficient: data.constants.copperTemperatureCoefficientPerK.value,
  /** Still air at 300 K, in watts per metre kelvin. */
  airConductivity: data.constants.airConductivityWPerMK.value,
};
export const constantSources = {
  copper: `${data.constants.copperResistivity20COhmM.source}; ${data.constants.copperTemperatureCoefficientPerK.source}`,
  air: data.constants.airConductivityWPerMK.source,
  gauge: data.constants.conductorDiameter.source,
};
