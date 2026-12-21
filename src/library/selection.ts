/* Selection checks: stated demand against a part's published rating. This replaces
 * finite-element analysis for off-the-shelf parts. It compares numbers; it does not
 * say a design is safe. */
import type { InstanceDemand } from '../precision/documents';
import { METRIC, type Units } from '../units/units';
import { loadQuantities, quantities, ratedSpeed, type LibraryItem, type LoadQuantity, type Quantity, type Rating } from './catalog';

/** `within` and `over` compare a demand with a rating; the others could not. */
export type CheckState = 'within' | 'over' | 'no-rating' | 'not-stated';
export interface Check {
  quantity: LoadQuantity;
  state: CheckState;
  rating?: Rating;
  demand?: number;
  /** The demand with the safety factor, for loads. */
  factored?: number;
  /** Share of the rating used, 1 being all of it. */
  utilization?: number;
  /** Rating over factored demand, less one: 0.4 means 40% to spare. */
  margin?: number;
}
export type Verdict = 'over' | 'incomplete' | 'within' | 'not-checked';
export interface SelectionCheck { verdict: Verdict; checks: Check[] }

export const DEFAULT_SAFETY_FACTOR = 1.5;
/** Loads are multiplied by the safety factor; a speed or temperature is a limit as it stands. */
const factoredQuantities: LoadQuantity[] = ['axialN', 'shearN', 'radialN', 'torqueNm'];

/** The speed a part keeps under load as a rating to compare with, at the design's pack where it has one (see `ratedSpeed`), and none for a speed with no load. */
function speedRating(item: LibraryItem, supplyV: number | undefined): Rating | undefined {
  const speed = ratedSpeed(item, supplyV);
  if (!speed) return undefined;
  const { min: _min, ...rating } = speed.rating;
  return { ...rating, limit: speed.rpm };
}

/** `supplyV` is the nominal voltage of the design's battery pack, where it has one: a motor's speed is judged at it. */
export function checkSelection(item: LibraryItem, demand: InstanceDemand | undefined, supplyV?: number): SelectionCheck {
  const checks = loadQuantities.flatMap((quantity): Check[] => {
    const rating = quantity === 'speedRpm' ? speedRating(item, supplyV) : item.ratings.find(entry => entry.quantity === quantity);
    const stated = demand?.[quantity];
    if (stated === undefined) return rating ? [{ quantity, rating, state: 'not-stated' }] : [];
    if (!rating) return [{ quantity, demand: stated, state: 'no-rating' }];
    if (quantity === 'temperatureC') {
      const within = stated <= rating.limit && stated >= (rating.min ?? -Infinity);
      return [{ quantity, rating, demand: stated, state: within ? 'within' : 'over' }];
    }
    const factored = factoredQuantities.includes(quantity) ? stated * demand!.safetyFactor : stated;
    return [{
      quantity, rating, demand: stated, factored,
      utilization: factored / rating.limit,
      margin: factored > 0 ? rating.limit / factored - 1 : undefined,
      // Rounding noise must not turn a demand of exactly the rating into a failure.
      state: factored <= rating.limit * (1 + 1e-9) ? 'within' : 'over',
    }];
  });
  const has = (state: CheckState) => checks.some(check => check.state === state);
  return { checks, verdict: has('over') ? 'over' : has('no-rating') ? 'incomplete' : has('within') ? 'within' : 'not-checked' };
}

export const verdictLabels: Record<Verdict, string> = {
  over: 'Over rating', incomplete: 'No rating for a stated load', within: 'Within rating', 'not-checked': 'Not checked',
};

// A share too small to round to a percent is not nothing.
const percent = (value: number) => value > 0 && value < 0.005 ? 'under 1%' : `${Math.round(value * 100).toLocaleString('en-US')}%`;
const number = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(value);
/** A stored value in the unit its rating is quoted in, in the project's unit system. */
export const amount = (quantity: Quantity, value: number, units: Units = METRIC): string => {
  const { kind, unit } = quantities[quantity];
  return kind ? units.fixed(kind, value, { digits: 4 }) : `${number(value)} ${unit}`;
};
export const limitText = (rating: Rating, units: Units = METRIC): string => rating.min === undefined
  ? amount(rating.quantity, rating.limit, units)
  : `${quantities[rating.quantity].kind ? units.figure(quantities[rating.quantity].kind!, rating.min, { digits: 4 }) : number(rating.min)} to ${amount(rating.quantity, rating.limit, units)}`;

/** One check in words, with the margin where there is one. */
export function checkText(check: Check, units: Units = METRIC): string {
  const { quantity, state, rating, demand, factored, utilization, margin } = check;
  if (state === 'not-stated') return `No ${quantities[quantity].label.toLowerCase()} stated. Rated ${limitText(rating!, units)}.`;
  if (state === 'no-rating') return `The library has no ${quantities[quantity].label.toLowerCase()} rating for this part. ${amount(quantity, demand!, units)} is not checked.`;
  if (quantity === 'temperatureC') return `${amount(quantity, demand!, units)} is ${state === 'within' ? 'inside' : 'outside'} the rated ${limitText(rating!, units)}.`;
  const load = factored === demand ? amount(quantity, demand!, units) : `${amount(quantity, demand!, units)} × safety factor = ${amount(quantity, factored!, units)}`;
  const spare = margin === undefined ? 'no load' : margin >= 0 ? `margin ${percent(margin)}` : `short by ${percent(-margin)}`;
  return `${load} against ${limitText(rating!, units)}: uses ${percent(utilization!)}, ${spare}.${rating!.caution ? ` ${rating!.caution}` : ''}`;
}
