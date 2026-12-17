/* Whether the electronics of the design are wired within what each part takes: the rail on each supply pin against the range the
 * part takes there, every pin a part needs connected or left alone on purpose, and one ground among the parts that have one. It is
 * worked out from the library's published ratings and the wiring when the user checks the rules, and is Out of date when a net, a
 * pin mark or a part changes afterwards. Never Pass while a figure or a wire is missing. It is a rule check, not an electrical
 * simulation. The working is in `library/pinRules.ts`. */
import { judgePinRules, pinRulesCurrency, PIN_RULES_SOURCE } from '../library/pinRules';
import type { AssemblyDocument } from '../precision/documents';
import type { LibraryView } from '../library/view';
import type { Units } from '../units/units';
import type { CheckEntry, CheckProvider } from './types';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const pinRules: CheckProvider = {
  id: 'pin-rules',
  run({ document, library, units }) {
    if (document.kind !== 'assembly') return [];
    const entry = pinRulesEntry(document, library, units);
    return entry ? [entry] : [];
  },
};

/** The row as the Checks panel and the Wiring panel both show it, or null for a design with no library electronics or no wiring yet. */
export function pinRulesEntry(document: AssemblyDocument, library: LibraryView, units: Units): CheckEntry | null {
  // Nothing is asked of a design with no wiring yet, or with no library electronics in it.
  if (!document.nets.length) return null;
  const judged = judgePinRules(document, library, units);
  if (!judged) return null;
  const currency = pinRulesCurrency(document, judged);
  const base: Pick<CheckEntry, 'id' | 'title' | 'needs' | 'source' | 'show'> = {
    id: 'pin-rules', title: 'Voltage and pin rules', needs: [], source: PIN_RULES_SOURCE, show: { kind: 'wire', runKey: null, crossingId: null },
  };
  const parts = plural(judged.parts, 'part');
  if (currency === 'never') {
    return { ...base, state: 'not-checked', components: [], working: judged.working,
      why: `The voltage on each pin\u2019s rail, the pins each part needs and the common ground of ${parts} have not been checked yet.`,
      fix: 'Open Wiring and choose Check the rules.' };
  }
  if (currency === 'stale') {
    return { ...base, state: 'out-of-date', components: [...new Set(judged.findings.flatMap(finding => finding.instanceIds))], working: judged.working,
      why: 'A net, a pin left alone or a part changed after the rules were checked, so what was found says nothing about the wiring now.',
      fix: 'Open Wiring and check the rules again.' };
  }
  const figures = judged.figures.length ? { figures: { caption: 'The rail on each pin against the range it takes', rows: judged.figures } } : {};
  const components = [...new Set(judged.findings.flatMap(finding => finding.instanceIds))];
  if (judged.state === 'pass') {
    return { ...base, state: 'pass', components: [], ...figures, working: judged.working,
      why: `${plural(judged.inside, 'pin')} on a rail ${judged.inside === 1 ? 'is' : 'are'} inside the range the part takes, every pin the ${parts} need ${judged.parts === 1 ? 'is' : 'are'} connected or left alone with a reason, and the parts that have a ground share one. A rule check, not a simulation: voltage drop, load and switching order are not looked at.` };
  }
  return {
    ...base, state: judged.state, components, ...figures, working: judged.working,
    why: judged.findings.map(finding => finding.text).join(' '),
    fix: [...new Set(judged.findings.map(finding => finding.fix))].join(' '),
  };
}
