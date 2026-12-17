import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { unitsFor, type UnitSystem, type Units } from './units';

const UnitsContext = createContext<Units>(unitsFor('metric'));

/** Every figure under it is shown and typed in this unit system. */
export function UnitsProvider({ system, children }: { system: UnitSystem; children: ReactNode }) {
  const units = useMemo(() => unitsFor(system), [system]);
  return <UnitsContext.Provider value={units}>{children}</UnitsContext.Provider>;
}

/** The project's unit system, to show or read a figure with. Metric outside a project. */
export const useUnits = (): Units => useContext(UnitsContext);
