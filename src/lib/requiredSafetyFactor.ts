/* The safety factor a project asks of its parts: one value for the whole project,
 * kept in the project's charter (`requiredSafetyFactor`, see docs/workspace.md).
 * A result is judged against it, and any check that divides strength by load
 * can read it from the same place. */

export const DEFAULT_REQUIRED_SAFETY_FACTOR = 2;
export const MIN_REQUIRED_SAFETY_FACTOR = 1;
export const MAX_REQUIRED_SAFETY_FACTOR = 100;

/** Why this is not a usable required safety factor, or null. */
export function requiredSafetyFactorProblem(value: number): string | null {
  return Number.isFinite(value) && value >= MIN_REQUIRED_SAFETY_FACTOR && value <= MAX_REQUIRED_SAFETY_FACTOR ? null
    : `Enter a safety factor from ${MIN_REQUIRED_SAFETY_FACTOR} to ${MAX_REQUIRED_SAFETY_FACTOR}. 1 asks only that the part does not fail.`;
}
