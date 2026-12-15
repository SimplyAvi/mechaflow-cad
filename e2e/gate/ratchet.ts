import type { Journey } from './types';

export interface Ledger {
  /** Every step that must pass. Only ever grows, except through `retired`. */
  required: string[];
  /** Required ids removed on purpose, each mapped to the required step that replaces it. */
  retired: Record<string, string>;
}

export const requiredStepIds = (journeys: Journey[]): string[] => (
  journeys.flatMap((journey) => journey.steps.filter((step) => !step.pending).map((step) => step.id)).sort()
);

/** Returns one message per way the journeys or ledger would weaken the gate. */
export function ratchetProblems(journeys: Journey[], ledger: Ledger, base?: Ledger): string[] {
  const problems: string[] = [];
  const allIds = journeys.flatMap((journey) => journey.steps.map((step) => step.id));
  for (const id of new Set(allIds.filter((id, index) => allIds.indexOf(id) !== index))) {
    problems.push(`Step id ${id} is used twice.`);
  }

  const active = new Set(requiredStepIds(journeys));
  const listed = new Set(ledger.required);
  for (const id of listed) {
    if (!active.has(id)) problems.push(`${id} is in required-steps.json but is now pending or missing. A passing step cannot be demoted.`);
  }
  for (const id of active) {
    if (!listed.has(id)) problems.push(`${id} is not pending but is missing from required-steps.json. Run npm run gate:promote.`);
  }

  for (const id of base?.required ?? []) {
    if (listed.has(id)) continue;
    const replacement = ledger.retired[id];
    if (!replacement || !listed.has(replacement)) {
      problems.push(`${id} is required on the base branch. Keep it, or retire it in favour of a required replacement.`);
    }
  }
  return problems;
}
