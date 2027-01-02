/* The suit in use as the 3D view draws it: the suit worn (worn.ts) with each arm in a module where the session has it,
 * the monitor's light on the chest band in its colour, and a number on each stop that has a place on the body, the same
 * number as in the card's list. */
import type { ArmPose } from '../body/lifelike/joints';
import type { HipsDesign } from '../measure/hips/design';
import { STEP_S, type Frame } from '../measure/hips/sim';
import type { WornSuit } from '../measure/hips/worn';
import type { Units } from '../units/units';
import type { CordsAre, Light } from './monitor';
import { stopsFor, type StopId, type SuitDesign } from './standard';
import { suitWorn } from './worn';

/** The light's colours as its lens is drawn on the wearer. */
export const LIGHT_COLOURS: Readonly<Record<Light['colour'], string>> = { green: '#2e9e44', yellow: '#f2b600', red: '#d62828' };
/** The monitor's lens on the chest band, mm: deep, wide, high. */
const LENS_MM: [number, number, number] = [10, 34, 22];

export interface ChairMotion { move: 'rise' | 'sit'; atS: number }
export type Posture = 'seated' | 'rising' | 'standing' | 'sitting';

/** Take the hip model's sampled path, not a strength or safety verdict. */
export function chairAt(hips: HipsDesign, motion: ChairMotion | null, nowS: number) {
  const frames = hips.runs[motion?.move ?? 'rise'].frames;
  if (!motion) return { posture: 'seated' as const, frame: frames[0]! };
  const index = Math.min(frames.length - 1, Math.max(0, Math.round((nowS - motion.atS) / STEP_S)));
  const done = index === frames.length - 1;
  const posture: Posture = motion.move === 'rise' ? (done ? 'standing' : 'rising') : (done ? 'seated' : 'sitting');
  return { posture, frame: frames[index]! };
}

export interface SuitInUseView {
  arm: ArmPose;
  body: Frame;
  cords: CordsAre;
  light: Light['colour'];
  off: boolean;
  selected: StopId | null;
  changingPosture: boolean;
}

/** The number each stop has in the list and on the body: its place in the suit's stops, from 1. */
export const stopNumbers = (design: Pick<SuitDesign, 'config'>): { id: StopId; number: number }[] =>
  stopsFor(design.config).map((stop, i) => ({ id: stop.id, number: i + 1 }));

export function suitInUseWorn(design: SuitDesign, units: Units, view: SuitInUseView): WornSuit & { light: Light['colour'] | null } {
  const { arm, body, cords } = view;
  const frame: Pick<Frame, 'sample' | 'tension' | 'state'> = cords === 'rise' ? body : {
    sample: body.sample, tension: [0, 0], state: cords === 'steady' ? ['steady', 'steady'] : ['released', 'released'],
  };
  const worn = suitWorn(design, units, false, null, { arm, body: frame });
  const { pose, toes, seat } = worn;
  if (view.off) return { pose, toes, seat, lines: [], boxes: worn.boxes.filter(box => box.kind === 'chair'), labels: [], marks: [], light: null };
  // During a rise the arm and leg markers cross in the viewport and can hide each other's numbers.
  const marks = view.changingPosture ? [] : stopNumbers(design).flatMap(({ id, number }) => {
    const at = worn.places.stops[id];
    return at ? [{ number, state: 'stop', at, selected: view.selected === id }] : [];
  });
  return {
    pose, toes, seat, lines: worn.lines, marks, light: view.light,
    boxes: [...worn.boxes, { id: 'monitor-light', kind: 'part', at: worn.places.monitor, sizeMm: LENS_MM, color: LIGHT_COLOURS[view.light] }],
    labels: [{ text: 'Monitor light', at: worn.places.monitor }],
  };
}
