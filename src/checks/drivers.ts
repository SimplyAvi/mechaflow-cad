/* Each stepper driver against the motor it runs and the supply it runs from: the motor's rated current per
 * phase against what the driver gives with the cooling it has, and the supply's voltage against the driver's
 * motor supply range. A driver wired to nothing is Not checked, never Pass. The working is in
 * `library/driverCheck.ts`; it is a comparison of published figures, not a thermal simulation. */

import { isDriver, judgeDriver } from '../library/driverCheck';
import type { CheckEntry, CheckProvider } from './types';

export const drivers: CheckProvider = {
  id: 'drivers',
  run(input) {
    const { document, library, units } = input;
    if (document.kind !== 'assembly') return [];
    return document.instances.flatMap((instance): CheckEntry[] => {
      if (!isDriver(document, instance, library)) return [];
      const judged = judgeDriver(document, instance, { library, units });
      if (!judged) return [];
      const { state, why, fix, figures, working } = judged;
      return [{
        id: `driver:${instance.id}`, title: `${instance.name}: motor current and supply voltage`, state, why,
        ...fix ? { fix } : {}, ...figures ? { figures } : {}, working,
        needs: [], components: [instance.id], show: { kind: 'driver', instanceId: instance.id },
        source: 'Published ratings of the driver, the motor and the supply; a datasheet comparison, not a thermal simulation',
      }];
    });
  },
};
