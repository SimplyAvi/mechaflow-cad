/* What an export panel says about the design before it is saved: which checks fail, which are out of
 * date and which have not been made. It warns; it never stops anything. */

import type { CheckState, ChecksReport, Verdict } from './types';

export interface ExportNote { state: CheckState; text: string }

const wording: Record<Exclude<CheckState, 'pass' | 'note'>, (count: number) => string> = {
  fail: count => count === 1 ? 'fails' : 'fail',
  'out-of-date': count => count === 1 ? 'is out of date' : 'are out of date',
  'not-checked': count => count === 1 ? 'has not been made' : 'have not been made',
};
const listed = (titles: string[]) => titles.length > 4 ? `${titles.slice(0, 4).join('; ')}; and ${titles.length - 4} more` : titles.join('; ');

/** One line for each state that is not Pass, worst first, naming what is in it. Empty when there is nothing to say. */
export function exportNotes(report: ChecksReport | null): ExportNote[] {
  if (!report) return [];
  const items = [
    ...report.checks.map(check => ({ state: check.state, title: check.title })),
    ...report.needs.map(need => ({ state: need.state, title: `Need: ${need.label}` })),
  ];
  if (!items.length) return [{ state: 'not-checked', text: 'Nothing has been checked about this design yet.' }];
  return (['fail', 'out-of-date', 'not-checked'] as const).flatMap(state => {
    const titles = items.filter(item => item.state === state).map(item => item.title);
    if (!titles.length) return [];
    const noun = titles.length === 1 ? 'check' : 'checks';
    return [{ state, text: `${titles.length} ${noun} ${wording[state](titles.length)}: ${listed(titles)}.` }];
  });
}

/** What a part's export should say about the assemblies that use it: it is made before anyone knows it fits. */
export function assemblyNotes(used: { name: string; standing: Verdict }[]): ExportNote[] {
  return used.flatMap(({ name, standing }): ExportNote[] => {
    if (standing === 'pass') return [];
    const said: Record<Exclude<Verdict, 'pass'>, string> = {
      fail: `${name} uses this part, and its parts do not fit together.`,
      'out-of-date': `${name} uses this part, and changed after its fit was last checked.`,
      'not-checked': `${name} uses this part, and its fit has not been checked.`,
    };
    return [{ state: standing, text: said[standing] }];
  });
}
