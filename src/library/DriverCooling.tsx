/* What cools a placed stepper driver, and whether it can run the motor it is wired to from the supply it is
 * wired to. The cooling is the user's word: a heat sink or a fan raises what the maker says the board gives
 * per phase. The result is the same one the Checks panel shows. See docs/checks.md. */
import { useId } from 'react';
import type { AssemblyDocument } from '../precision/documents';
import { useUnits } from '../units/UnitsContext';
import { coolingNames, judgeDriver, setDriverCooling, type Cooling } from './driverCheck';
import type { Placed } from './part';
import type { LibraryView } from './view';

const stateNames = { pass: 'Pass', fail: 'Fail', 'not-checked': 'Not checked', 'out-of-date': 'Out of date' } as const;
/** The parts panel's own marks: filled for holds, square for fails, diamond for what is not settled. */
const stateClass = { pass: 'within', fail: 'over', 'not-checked': 'not-checked', 'out-of-date': 'incomplete' } as const;

export function DriverCoolingSection({ assembly, placed, locked, library, onChange }: {
  assembly: AssemblyDocument;
  placed: Placed;
  locked: boolean;
  library: LibraryView;
  onChange: (cooling: Cooling | null, announcement: string) => void;
}) {
  const { instance } = placed;
  const id = useId();
  const units = useUnits();
  const judged = judgeDriver(assembly, instance, { library, units });
  if (!judged) return null;
  const change = (value: string) => {
    const cooling = value === '' ? null : value as Cooling;
    // The same words the Checks panel will show, from the design as it will be saved.
    const next = setDriverCooling(assembly, instance.id, cooling);
    const after = judgeDriver(next, next.instances.find(entry => entry.id === instance.id)!, { library, units });
    onChange(cooling, `${instance.name}: ${after ? stateNames[after.state].toLowerCase() : 'not checked'}.`);
  };
  return <section className="parts-drive" aria-label={`What cools ${instance.name}`}>
    <h4>Cooling and supply</h4>
    <p className="parts-basis">
      The maker gives a driver less current per phase on the bare board than with a heat sink or a fan. Say what this one has; MechaFlow takes your word for it
      and does not check that the cooling is big enough. The motor and the supply are read from the wiring.
    </p>
    <div className="parts-demand">
      <label className="is-wide">
        <span>Cooling</span>
        <select name="driver-cooling" value={judged.stated ? judged.cooling : ''} disabled={locked} aria-describedby={`${id}-help`} onChange={event => change(event.target.value)}>
          <option value="">Not stated: taken as bare board</option>
          {(Object.keys(coolingNames) as Cooling[]).map(key => <option key={key} value={key}>{coolingNames[key]}</option>)}
        </select>
      </label>
    </div>
    <p id={`${id}-help`} className="parts-basis">Changing it re-checks the driver at once.</p>
    <div className="parts-result" role="status" aria-label={`Driver check for ${instance.name}`}>
      <span className={`parts-verdict is-${stateClass[judged.state]}`}><span aria-hidden="true" />{stateNames[judged.state]}</span>
      <p className="parts-drive-line">{judged.why}</p>
      {judged.fix && <p className="parts-drive-fix"><strong>Suggested fix</strong> {judged.fix}</p>}
    </div>
  </section>;
}
