import type { AuthoringUnit } from '../types';
import { lengthUnitsOf, UNIT_SYSTEMS, unitSystemNames, type UnitSystem } from '../units/units';
import type { Modeling } from './useModeling';

const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

/** The project's unit system and the open document's display unit, in the status bar as CAD tools keep them. */
export function UnitSelects({ modeling, system, onSystem }: { modeling: Modeling; system: UnitSystem; onSystem: (system: UnitSystem) => void }) {
  return <span className="status-units">
    <select name="unit-system" aria-label="Unit system" value={system} onChange={event => onSystem(event.target.value as UnitSystem)}>
      {UNIT_SYSTEMS.map(option => <option key={option} value={option}>{unitSystemNames[option]}</option>)}
    </select>
    {modeling.document && <select name="display-units" aria-label="Display units" value={modeling.units} disabled={modeling.sketching}
      onChange={event => modeling.setUnits(event.target.value as AuthoringUnit)}>
      {lengthUnitsOf(system).map(unit => <option key={unit} value={unit}>{unitNames[unit]}</option>)}
    </select>}
    Z up
  </span>;
}
