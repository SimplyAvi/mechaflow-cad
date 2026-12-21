/* Runs every registered provider over the open design and puts the answers in one list:
 * worst first, so what needs the user comes before what does not. */

import { judgeNeeds } from './needs';
import { builtInChecks } from './providers';
import { registerChecks, registeredChecks } from './registry';
import { stateOrder, type CheckEntry, type CheckInput, type CheckState, type ChecksReport } from './types';
import { checksFor } from '../body/regions';
import type { BodyRegionId } from '../precision/documents';

for (const provider of builtInChecks) registerChecks(provider);

/** `region` narrows the checks to those that matter on that part of the body. What bears on a need the person stated is always kept, and so is
 * anything that fails or is out of date and any check that could not run, so narrowing leaves out only what passes, is not checked or is a note,
 * and never turns a need into a Pass or hides a failure. */
export function runChecks(input: CheckInput, { region = null }: { region?: BodyRegionId | null } = {}): ChecksReport {
  const matters = region ? new Set(checksFor(region)) : null;
  let hidden = 0;
  const found: CheckEntry[] = registeredChecks().flatMap(provider => {
    try {
      const entries = provider.run(input);
      if (!matters || matters.has(provider.id)) return entries;
      const kept = entries.filter(entry => entry.needs.length > 0 || entry.state === 'fail' || entry.state === 'out-of-date');
      hidden += entries.length - kept.length;
      return kept;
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
  return {
    documentId: input.document.id, documentName: input.document.name, needs, checks, toFix: counts.fail + counts['out-of-date'], counts,
    ...region ? { narrowedTo: { region, hidden } } : {},
  };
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
