/* Whether every pin that matters in the wiring plan is wired or left alone on purpose. The pins are the ones the wiring plan names
 * for the placed parts that have a role (`library/armWiring.ts`): a supply's output, a driver's coils, a motor's phases, a switch's contact. A pin marked
 * unused carries the reason. It says nothing about whether a wire is right: voltage and pin rules are judged apart. It is Not checked,
 * never Pass, while a pin that matters is open. */
import { pinCoverage, planArmWiring } from '../library/armWiring';
import { UNREADABLE_FIX } from '../library/roles';
import { isArmDesign } from '../library/wiringRoles';
import type { CheckEntry, CheckProvider } from './types';

const list = (names: string[]): string => names.length <= 4 ? names.join(', ') : `${names.slice(0, 4).join(', ')} and ${names.length - 4} more`;

export const wiringCoverage: CheckProvider = {
  id: 'wiring-coverage',
  run({ document, library }) {
    if (document.kind !== 'assembly') return [];
    const plan = planArmWiring(document, library);
    const base: Pick<CheckEntry, 'id' | 'title' | 'needs' | 'source' | 'show'> = { id: 'wiring-coverage', title: 'Pins that matter are wired or left alone on purpose', needs: [], source: isArmDesign(document) ? 'The arm\u2019s wiring plan' : 'The wiring plan, by role', show: { kind: 'wire', runKey: null, crossingId: null } };
    if (plan.unreadable.length) {
      return [{ ...base, state: 'not-checked', components: [], why: `${plan.unreadable.join('. ')}, so the pins that matter on it are not known.`, fix: UNREADABLE_FIX }];
    }
    const rows = pinCoverage(document, plan);
    // Nothing is asked of an assembly with no part that has a place in the plan.
    if (!rows.length) return [];
    const open = rows.filter(row => row.state === 'open');
    const left = rows.filter(row => row.state === 'unused');
    const instances = (found: typeof rows) => [...new Set(found.map(row => row.pin.instanceId))];
    if (open.length) {
      return [{
        ...base, state: 'not-checked', components: instances(open),
        why: `${open.length} of ${rows.length} pins that matter are neither wired nor marked unused: ${list(open.map(row => row.name))}.`,
        fix: `${isArmDesign(document) ? 'Wire the arm' : 'Wire these parts'} in the Wiring panel, or say why a pin is left alone.`,
      }];
    }
    return [{
      ...base, state: 'pass', components: [],
      why: `All ${rows.length} pins that matter are accounted for: ${rows.length - left.length} wired and ${left.length} left alone on purpose, each with its reason. Whether the wiring is right is not judged here.`,
    }];
  },
};
