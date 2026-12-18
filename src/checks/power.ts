/* The power budget of each rail and each fuse against the wire it protects. A rail is what a library supply or DC-DC converter makes: the loads
 * wired to it, found through any fuse, stop or relay, are counted at what they can draw (a servo at stall, a stepper driver from the power its
 * windings take, not from its phase currents) and held against the source's rating with a margin. A fuse is held against the ampacity table for the
 * thinnest wire behind it. Each reads Not checked, never Pass, while a figure is missing. The working is in `library/powerBudget.ts`; it is an
 * estimate from published ratings, not an electrical simulation. */
import { isFuse, judgeFuse, judgeRail, railHeads } from '../library/powerBudget';
import { unreadableParts } from '../library/rail';
import { UNREADABLE_FIX } from '../library/roles';
import { itemFor } from '../library/view';
import { resolvePart } from '../precision/documents';
import type { CheckEntry, CheckProvider } from './types';

const SOURCE = 'Published ratings of the supply, the loads and the wire; an estimate, not an electrical simulation';

export const power: CheckProvider = {
  id: 'power',
  run({ document, library, units }) {
    if (document.kind !== 'assembly') return [];
    const unread = unreadableParts(document, library);
    if (unread.length) {
      const powered = document.instances.filter(instance => ['supply', 'converter', 'fuse'].includes(itemFor(resolvePart(document, instance.reference), library)?.category ?? ''));
      return powered.length ? [{
        id: 'power:unread', title: 'Power budget and fuses', state: 'not-checked', why: `${unread.join('. ')}. No rail or fuse is judged while the wiring it is on cannot be read.`, fix: UNREADABLE_FIX,
        needs: [], components: powered.map(instance => instance.id), show: { kind: 'wire', runKey: null, crossingId: null }, source: SOURCE,
      }] : [];
    }
    const rails = railHeads(document, library).map((head): CheckEntry => {
      const judged = judgeRail(document, head, { library, units });
      const { state, why, fix, figures, working, rail } = judged;
      const volts = head.output ? ` ${units.text('voltage', head.output.limit, { digits: 3 })}` : '';
      return {
        id: `power:${head.instance.id}`, title: `${head.instance.name}:${volts} power budget`, state, why, ...fix ? { fix } : {}, ...figures ? { figures } : {}, working,
        needs: [], components: [head.instance.id, ...rail.loads.map(load => load.instance.id)], show: { kind: 'wire', runKey: null, crossingId: null }, source: SOURCE,
      };
    });
    const fuses = document.instances.flatMap((instance): CheckEntry[] => {
      if (!isFuse(document, instance, library)) return [];
      const judged = judgeFuse(document, instance, { library, units });
      if (!judged) return [];
      const { state, why, fix, figures, working } = judged;
      return [{
        id: `fuse:${instance.id}`, title: `${instance.name}: fuse against the wire it protects`, state, why, ...fix ? { fix } : {}, ...figures ? { figures } : {}, working,
        needs: [], components: [instance.id], show: { kind: 'wire', runKey: null, crossingId: null }, source: SOURCE,
      }];
    });
    return [...rails, ...fuses];
  },
};
