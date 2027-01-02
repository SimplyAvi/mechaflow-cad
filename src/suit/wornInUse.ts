/* The suit in use as the 3D view draws it: the suit worn (worn.ts) with each arm in a module where the session has it,
 * the monitor's light on the chest band in its colour, and a number on each stop that has a place on the body, the same
 * number as in the card's list. A suit taken off leaves the wearer standing without it. */
import type { ArmPose } from '../body/lifelike/joints';
import type { WornSuit } from '../measure/hips/worn';
import type { Units } from '../units/units';
import type { Light } from './monitor';
import { stopsFor, type StopId, type SuitDesign } from './standard';
import { suitWorn } from './worn';

/** The light's colours as its lens is drawn on the wearer. */
export const LIGHT_COLOURS: Readonly<Record<Light['colour'], string>> = { green: '#2e9e44', yellow: '#f2b600', red: '#d62828' };
/** The monitor's lens on the chest band, mm: deep, wide, high. */
const LENS_MM: [number, number, number] = [10, 34, 22];

export interface SuitInUseView { arm: ArmPose; light: Light['colour']; off: boolean; selected: StopId | null }

/** The number each stop has in the list and on the body: its place in the suit's stops, from 1. */
export const stopNumbers = (design: Pick<SuitDesign, 'config'>): { id: StopId; number: number }[] =>
  stopsFor(design.config).map((stop, i) => ({ id: stop.id, number: i + 1 }));

export function suitInUseWorn(design: SuitDesign, units: Units, view: SuitInUseView): WornSuit & { light: Light['colour'] | null } {
  const worn = suitWorn(design, units, false, null, view.arm);
  if (view.off) return { pose: worn.pose, toes: worn.toes, lines: [], boxes: [], labels: [], marks: [], light: null };
  const marks = stopNumbers(design).flatMap(({ id, number }) => {
    const at = worn.places.stops[id];
    return at ? [{ number, state: 'stop', at, selected: view.selected === id }] : [];
  });
  return {
    pose: worn.pose, toes: worn.toes, lines: worn.lines, marks, light: view.light,
    boxes: [...worn.boxes, { id: 'monitor-light', kind: 'part', at: worn.places.monitor, sizeMm: LENS_MM, color: LIGHT_COLOURS[view.light] }],
    labels: [{ text: 'Monitor light', at: worn.places.monitor }],
  };
}
