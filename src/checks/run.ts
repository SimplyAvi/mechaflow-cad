/* Runs every registered provider over the open design and puts the answers in one list:
 * worst first, so what needs the user comes before what does not. */

import { judgeNeeds } from './needs';
import { builtInChecks } from './providers';
import { registerChecks, registeredChecks } from './registry';
import { stateOrder, type CheckEntry, type CheckInput, type CheckState, type ChecksReport } from './types';
import { checksForAll } from '../body/regions';
import type { BodyRegionId } from '../precision/documents';

for (const provider of builtInChecks) registerChecks(provider);

const providerOf = new WeakMap<CheckEntry, string>();

export function runChecks(input: CheckInput): ChecksReport {
  const found: CheckEntry[] = registeredChecks().flatMap(provider => {
    let entries: CheckEntry[];
    try {
      entries = provider.run(input);
    } catch (cause) {
      // One check failing to run must not blank the rest, and must not read as Pass.
      entries = [{
        id: `${provider.id}:error`, title: `${provider.id} could not run`, state: 'not-checked' as const, needs: [], components: [], source: provider.id,
        why: cause instanceof Error ? cause.message : String(cause), show: { kind: 'design' as const },
      }];
    }
    for (const entry of entries) providerOf.set(entry, provider.id);
    return entries;
  });
  // Array sort is stable, so within a state each provider keeps its own order.
  const checks = found.map((entry, order) => ({ entry, order }))
    .sort((a, b) => stateOrder.indexOf(a.entry.state) - stateOrder.indexOf(b.entry.state) || a.order - b.order).map(item => item.entry);
  const needs = judgeNeeds(input.stated, input.safetyFactor, checks, input.units);
  return { documentId: input.document.id, documentName: input.document.name, needs, checks, ...tally(checks) };
}

function tally(checks: CheckEntry[]): Pick<ChecksReport, 'toFix' | 'counts'> {
  const counts: Record<CheckState, number> = { pass: 0, fail: 0, 'not-checked': 0, 'out-of-date': 0, note: 0 };
  for (const check of checks) counts[check.state]++;
  return { toFix: counts.fail + counts['out-of-date'], counts };
}

/** The report as the Checks panel shows it for a design for a person: only the checks that matter on the parts of the body it is for. What bears on a
 * need the person stated is always kept, and so is anything that fails or is out of date and any check that could not run, so narrowing leaves
 * out only what passes, is not checked or is a note, and never turns a need into a Pass or hides a failure. Evidence, the report and export
 * notes read the full report. */
export function narrowChecks(report: ChecksReport, regions: readonly BodyRegionId[]): ChecksReport {
  const matters = checksForAll(regions);
  const checks = report.checks.filter(entry => {
    const provider = providerOf.get(entry);
    return !provider || matters.has(provider) || entry.id === `${provider}:error`
      || entry.needs.length > 0 || entry.state === 'fail' || entry.state === 'out-of-date';
  });
  return { ...report, checks, ...tally(checks), narrowedTo: { regions, hidden: report.checks.length - checks.length } };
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
