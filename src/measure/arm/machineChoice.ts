/* Choosing and settling the machine the arm assist standard draws: the lightest library motor and reduction that carries each joint
 * at the worst pose and with the elbow bent, the lightest walls of the links, and the side each pulley is passed. Each choice is the
 * app's own check run again with another setting; nothing here works out a torque or a stress itself. See docs/arm-assist-standard.md. */
import { items } from '../../library/catalog';
import type { LibraryItem } from '../../library/catalog';
import { candidateMass, GEAR_RATIOS, judge, type TorqueNeed } from '../../library/motorTorque';
import { updateFitting, updateStandIn } from '../../layout/edit';
import { layoutOf, pointOf } from '../../layout/geometry';
import { lightestWall } from '../../layout/linkCheck';
import { jointLoads, type LoadContext } from '../../layout/loads';
import { sideAdvice } from '../../layout/windAdvice';
import type { AssemblyDocument, MeasuredReference, PersonBrief } from '../../precision/documents';
import { unitsFor } from '../../units/units';
import { drawMachine, type MachineIds, type MotorChoice, type Sizes } from './machine';

/** What the gearboxes the standard counts on lose, as the app takes them to unless told otherwise. */
export const EFFICIENCY = 0.9;
/** The thinnest tube wall the standard draws, mm: the search offers walls down to half a millimetre, which is not a stock tube. */
export const LEAST_WALL_MM = 1;
/** A starting motor the first drawing is made with, only so each joint has a need to choose from. */
const FIRST: MotorChoice = { itemId: 'motor-nema23-23hs22-2804s', ratio: 1 };

/** The motors of the library the standard may choose from: those with a continuous torque rating, which the check needs. */
const motors = (): LibraryItem[] => items.filter(item => item.category === 'motor');

/** The lightest library motor, with the smallest reduction that does it, whose output holds every one of these needs at the
 * design's safety factor; or null where none does. A motor whose weight is complete comes first: a joint module, or a bare motor
 * driven direct. A bare motor that needs a reduction weighs more than its figure, so it is chosen only where nothing else holds. */
export function lightestMotor(needs: readonly TorqueNeed[], safetyFactor: number): (MotorChoice & { massG: number | null }) | null {
  const found: (MotorChoice & { massG: number | null; complete: boolean })[] = [];
  for (const item of motors()) {
    // A joint module has its gearbox inside it, so it is driven direct.
    for (const ratio of item.internalRatio ? [1] : GEAR_RATIOS) {
      const verdicts = needs.map(need => judge(need, item, { gearRatio: ratio, efficiency: EFFICIENCY }, safetyFactor));
      if (verdicts.some(verdict => !verdict)) break;
      if (verdicts.every(verdict => verdict!.passes)) {
        const { massG, mass } = candidateMass(item, ratio);
        found.push({ itemId: item.itemId, ratio, massG, complete: mass !== 'without-reduction' && mass !== 'unknown' });
        break;
      }
    }
  }
  const best = found.sort((a, b) => Number(b.complete) - Number(a.complete) || (a.massG ?? Infinity) - (b.massG ?? Infinity) || a.ratio - b.ratio || a.itemId.localeCompare(b.itemId))[0];
  return best ? { itemId: best.itemId, ratio: best.ratio, massG: best.massG } : null;
}

/** The motor with the most output at a joint, for when none holds it: the one the checks then say is too weak. */
export function strongestMotor(needs: readonly TorqueNeed[], safetyFactor: number): MotorChoice {
  let best: MotorChoice & { spare: number } = { ...FIRST, spare: -Infinity };
  for (const item of motors()) {
    for (const ratio of item.internalRatio ? [1] : GEAR_RATIOS) {
      const verdicts = needs.map(need => judge(need, item, { gearRatio: ratio, efficiency: EFFICIENCY }, safetyFactor));
      if (verdicts.some(verdict => !verdict)) break;
      const spare = Math.min(...verdicts.map(verdict => verdict!.capacity.outputNm / verdict!.requiredNm));
      if (spare > best.spare) best = { itemId: item.itemId, ratio, spare };
    }
  }
  return { itemId: best.itemId, ratio: best.ratio };
}

export interface Sizing {
  reference: MeasuredReference;
  person: PersonBrief;
  cuffKg: { upper: number; fore: number };
  bearingsKg?: { forearm?: number };
  safetyFactor: number;
}

/** The needs of each joint's motor in this machine: at the worst pose as drawn, and with the elbow bent. */
function needsOf(assembly: AssemblyDocument, context: LoadContext, ids: MachineIds): { shoulder: TorqueNeed[]; elbow: TorqueNeed[] } {
  const poses = [jointLoads(assembly, context), jointLoads(assembly, { ...context, bent: true })];
  const of = (pointId: string) => poses.flatMap(loads => loads.filter(load => load.pointId === pointId && load.need).map(load => load.need!));
  return { shoulder: of(ids.shoulder), elbow: of(ids.elbow) };
}

const contextOf = (safetyFactor: number, library: LoadContext['library']): LoadContext => ({ needs: new Map(), rebuilt: () => null, library, safetyFactor });

/** The pulleys a wound cable passes on the side that asks less of the joint, wherever the app's side advice says another would. */
export function settleSides(assembly: AssemblyDocument, context: LoadContext): AssemblyDocument {
  let current = assembly;
  for (let round = 0; round < 3; round++) {
    const advice = sideAdvice(current, context);
    if (!advice.length) break;
    for (const item of advice) {
      const cable = layoutOf(current).cables.find(entry => entry.id === item.cableId);
      const fitting = cable?.fittings?.find(entry => entry.pointId === item.pointId);
      if (cable && fitting) current = updateFitting(current, cable.id, item.pointId, { otherSide: !fitting.otherSide });
    }
  }
  return current;
}

/** The machine's links, the sectors and the upper arm's bar past the sheath stop among them where it has them. */
export const linksOf = (ids: MachineIds): string[] => [ids.upperLink, ids.upperEndLink, ids.sectorLink, ids.foreLink, ids.elbowSectorLink, ids.handLink].filter((id): id is string => Boolean(id));

/** Each hollow link made with the thinnest wall that holds, starting from the tube it is drawn as. */
export function lightWalls(assembly: AssemblyDocument, context: LoadContext, linkIds: readonly string[]): AssemblyDocument {
  const units = unitsFor('metric');
  let current = assembly;
  for (const linkId of linkIds) {
    const found = lightestWall(current, linkId, context, units);
    if (found.ok) current = updateStandIn(current, linkId, { hollow: { outerMm: found.hollow.outerMm, wallMm: Math.max(found.wallMm, LEAST_WALL_MM) } });
  }
  return current;
}

/** The machine the standard draws for a person: motors chosen for each joint from the load the drawing puts on it, the pulleys on
 * the lighter side, and the links at their lightest walls. Worked twice over, since the walls and the motors each weigh on the
 * other. The same sizes always give the same machine. */
export function proposeMachine(sizing: Sizing, library: LoadContext['library']): { assembly: AssemblyDocument; ids: MachineIds; sizes: Sizes } {
  const context = contextOf(sizing.safetyFactor, library);
  let shoulderMotor = FIRST, elbowMotor = FIRST;
  let drawn = drawMachine({ ...sizing, shoulderMotor, elbowMotor });
  for (let round = 0; round < 2; round++) {
    const needs = needsOf(drawn.assembly, context, drawn.ids);
    const pick = (list: TorqueNeed[]): MotorChoice => {
      const found = lightestMotor(list, sizing.safetyFactor);
      return found ? { itemId: found.itemId, ratio: found.ratio } : strongestMotor(list, sizing.safetyFactor);
    };
    shoulderMotor = pick(needs.shoulder);
    elbowMotor = pick(needs.elbow);
    const again = drawMachine({ ...sizing, shoulderMotor, elbowMotor });
    const settled = settleSides(again.assembly, context);
    const lightened = lightWalls(settled, context, linksOf(again.ids));
    drawn = { ...again, assembly: lightened };
  }
  return drawn;
}

export const hasPoint = (assembly: AssemblyDocument, id: string): boolean => Boolean(pointOf(layoutOf(assembly), id));
