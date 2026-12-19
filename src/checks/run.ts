/* Runs every registered provider over the open design and puts the answers in one list:
 * worst first, so what needs the user comes before what does not. */

import { judgeNeeds } from './needs';
import { builtInChecks } from './providers';
import { registerChecks, registeredChecks } from './registry';
import { stateOrder, type CheckEntry, type CheckInput, type CheckState, type ChecksReport } from './types';

for (const provider of builtInChecks) registerChecks(provider);

export function runChecks(input: CheckInput): ChecksReport {
  const found: CheckEntry[] = registeredChecks().flatMap(provider => {
    try {
      return provider.run(input);
    } catch (cause) {
      // One check failing to run must not blank the rest, and must not read as Pass.
      return [{
        id: `${provider.id}:error`, title: `${provider.id} could not run`, state: 'not-checked' as const, needs: [], components: [], source: provider.id,
        why: cause instanceof Error ? cause.message : String(cause), show: { kind: 'design' as const },
      }];
    }
  });
  // Array sort is stable, so within a state each provider keeps its own order.
  const checks = found.map((entry, order) => ({ entry, order }))
    .sort((a, b) => stateOrder.indexOf(a.entry.state) - stateOrder.indexOf(b.entry.state) || a.order - b.order).map(item => item.entry);
  const counts: Record<CheckState, number> = { pass: 0, fail: 0, 'not-checked': 0, 'out-of-date': 0, note: 0 };
  for (const check of checks) counts[check.state]++;
  const needs = judgeNeeds(input.stated, input.safetyFactor, checks, input.units);
  return { documentId: input.document.id, documentName: input.document.name, needs, checks, toFix: counts.fail + counts['out-of-date'], counts };
}

/** The checks that concern each component, for marking the tree: only what needs the user. */
export function markedComponents(report: ChecksReport): Map<string, { state: 'fail' | 'out-of-date'; titles: string[] }> {
  const marks = new Map<string, { state: 'fail' | 'out-of-date'; titles: string[] }>();
  for (const check of report.checks) {
    if (check.state !== 'fail' && check.state !== 'out-of-date') continue;
    for (const id of check.components) {
      const mark = marks.get(id);
      // A failure outranks a result that is merely old.
      if (!mark) marks.set(id, { state: check.state, titles: [check.title] });
      else {
        mark.titles.push(check.title);
        if (check.state === 'fail') mark.state = 'fail';
      }
    }
  }
  return marks;
}
