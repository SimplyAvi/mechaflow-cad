/* The voltage and pin rules in the Wiring panel: check them, and read what was found. The same row is in the Checks panel. It is a rule
 * check from the library's published ratings and the wiring, not an electrical simulation. */
import { useId } from 'react';
import { StateTag } from '../checks/ChecksPanel';
import { pinRulesEntry } from '../checks/pinRules';
import { judgePinRules, pinRulesCurrency, recordPinRulesCheck } from '../library/pinRules';
import type { LibraryView } from '../library/view';
import { useUnits } from '../units/UnitsContext';
import type { AssemblyDocument } from './documents';
import { FigureWorking } from './FigureWorking';

type Apply = (next: () => AssemblyDocument, label: string, message: string) => boolean;

export function PinRules({ assembly, library, apply }: { assembly: AssemblyDocument; library: LibraryView; apply: Apply }) {
  const id = useId();
  const units = useUnits();
  const entry = pinRulesEntry(assembly, library, units);
  if (!entry) return null;
  const judged = judgePinRules(assembly, library, units)!;
  const currency = pinRulesCurrency(assembly, judged);
  // Findings are only shown while the check still stands: after the wiring changes they say nothing about it.
  const findings = currency === 'current' ? judged.findings : [];
  const check = () => apply(() => recordPinRulesCheck(assembly, library), 'Check the voltage and pin rules', 'Checked the voltage and pin rules against the wiring as it is.');
  return <section aria-labelledby={`${id}-rules`} className="pin-rules">
    <h3 id={`${id}-rules`}>Voltage and pin rules <StateTag state={entry.state} /></h3>
    <p className="wiring-note">Each supply pin&rsquo;s rail against the range its part takes, every pin a part needs connected or left alone with a reason, and one ground among the parts that have one. A rule check from the library&rsquo;s ratings, not an electrical simulation.</p>
    <div className="wiring-actions">
      <button type="button" className="is-primary" onClick={check} disabled={currency === 'current'}>
        {currency === 'stale' ? 'Check the rules again' : currency === 'current' ? 'The rules are checked' : 'Check the rules'}
      </button>
    </div>
    <p className="wiring-note" role="status">{findings.length > 0 ? `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}, each with what to do about it.` : entry.why}</p>
    {findings.length > 0 && <ul className="pin-findings" aria-label="Voltage and pin findings">{findings.map((finding, at) => <li key={at}>
      <span>{finding.text}</span>
      <span className="wiring-note">{finding.fix}</span>
    </li>)}</ul>}
    {entry.working && <FigureWorking source={entry.working.source} steps={entry.working.steps} units={units} />}
  </section>;
}
