/* Which side of a pulley a wound cable should pass. The side decides whether the cable lifts a joint it crosses or loads it,
 * and nothing in the drawing says so, so each pulley of a wound cable that sits on a turning joint is tried the other way round
 * and what that would change is reported. See docs/layout.md. */
import { torqueText } from '../library/motorTorque';
import type { AssemblyDocument } from '../precision/documents';
import type { Units } from '../units/units';
import { passesOf } from './cables';
import { updateFitting } from './edit';
import { layoutOf, pointOf } from './geometry';
import { jointLoads, type JointLoad, type LoadContext } from './loads';

export interface SideAdvice {
  cableId: string;
  cableName: string;
  /** The pulley the cable passes, which sits on the joint. */
  pointId: string;
  pulleyName: string;
  /** The joint it is wrong at. */
  jointId: string;
  jointName: string;
  /** The side it passes now, where it can be said, and the other. */
  now: 'over' | 'under' | null;
  /** The cable is the one this joint's motor winds, and it cannot hold the joint from where it is. */
  winds: boolean;
  /** What the joint needs now and with the cable on its other side, N·m; for the joint the cable is wound for, what the motor pulls at the drum, N. */
  nowFigure: number;
  flippedFigure: number;
}

/** Less than this much less is not worth moving a cable for. */
const WORTH = 0.01;

export function sideAdvice(current: AssemblyDocument, context: LoadContext, loads: readonly JointLoad[] = jointLoads(current, context)): SideAdvice[] {
  const layout = layoutOf(current), found: SideAdvice[] = [];
  for (const cable of layout.cables.filter(item => item.drive)) {
    for (const pointId of cable.via.slice(1, -1)) {
      const point = pointOf(layout, pointId), fitting = cable.fittings?.find(item => item.pointId === pointId);
      const load = loads.find(item => item.pointId === pointId);
      // Only a pulley that turns with a joint the cable crosses, and has a size to pass round, has a side that matters.
      if (!fitting?.diameterMm || point?.joint?.kind !== 'turns' || !load?.need || !load.cableIds.includes(cable.id)) continue;
      const flipped = updateFitting(current, cable.id, pointId, { otherSide: !fitting.otherSide });
      const after = jointLoads(flipped, context).find(item => item.pointId === pointId);
      if (!after?.need) continue;
      const base = { cableId: cable.id, cableName: cable.name, pointId, pulleyName: point.name, jointId: pointId, jointName: load.name, now: passesOf(layout, cable, pointId) };
      if (load.winding?.cableId === cable.id) {
        if (load.winding.wrongWay && after.winding && !after.winding.wrongWay) found.push({ ...base, winds: true, nowFigure: 0, flippedFigure: after.winding.peakN });
      } else if (load.need.totalNm - after.need.totalNm > WORTH) {
        found.push({ ...base, winds: false, nowFigure: load.need.totalNm, flippedFigure: after.need.totalNm });
      }
    }
  }
  return found;
}

/** The side the cable would pass if it were flipped, where it can be said. */
export const otherSideOf = (advice: Pick<SideAdvice, 'now'>): 'over' | 'under' | null => advice.now === 'over' ? 'under' : advice.now === 'under' ? 'over' : null;

/** What is wrong, and what the other side would change, in a sentence. */
export function adviceText(advice: SideAdvice, units: Units): string {
  const passes = `${advice.cableName} passes ${advice.now ? `${advice.now} ${advice.pulleyName}` : `one side of ${advice.pulleyName}`}`;
  const other = otherSideOf(advice);
  const side = other ? `Passing ${other} it` : 'On its other side it';
  return advice.winds
    ? `${passes} and pulls the way gravity does at ${advice.jointName}, so it cannot hold the joint. ${side} would hold it, with the motor pulling ${units.text('force', Math.round(advice.flippedFigure * 10) / 10)} at the drum.`
    : `${passes} and adds to what ${advice.jointName} needs: ${torqueText(units, advice.nowFigure)}. ${side} would need ${torqueText(units, advice.flippedFigure)}.`;
}
