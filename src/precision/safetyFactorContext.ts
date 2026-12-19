import { createContext } from 'react';
import { requiredSafetyFactor } from '../checks/needs';

/** The project's required safety factor, so a panel judges a load as the Checks panel will. */
export const SafetyFactorContext = createContext(requiredSafetyFactor(null).value);
