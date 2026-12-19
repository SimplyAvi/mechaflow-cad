/* What the 3D view shows of a measured reference. */

import type { MeasuredReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { Units } from '../units/units';
import { armShape, armSurface, ovalPoint, pointPlace, sectionLine, AXIS_HEIGHT_MM, type ArmShape, type Surface } from './armShape';

export interface MeasureView {
  shape: ArmShape | null;
  surface: Surface | null;
  /** The outline at each reading that can be drawn. */
  sections: { id: string; line: Vec3[]; focused: boolean }[];
  marks: { id: string; at: Vec3; sore: boolean }[];
  labels: { id: string; at: Vec3; text: string; tone: 'reading' | 'focused' | 'point' | 'sore' }[];
  bounds: [Vec3, Vec3] | null;
}

export function measureView(reference: MeasuredReference, focused: string | null, units: Units): MeasureView {
  const shape = armShape(reference.readings);
  const view: MeasureView = { shape, surface: shape && armSurface(shape), sections: [], marks: [], labels: [], bounds: null };
  if (!shape) return view;
  const low: [number, number, number] = [shape.fromMm, 0, AXIS_HEIGHT_MM], high: [number, number, number] = [shape.toMm, 0, AXIS_HEIGHT_MM];
  for (const reading of shape.readings) {
    const oval = shape.sectionAt(reading.distanceMm)!, chosen = reading.id === focused;
    const line = sectionLine(oval, reading.distanceMm);
    for (const point of line) for (const axis of [1, 2] as const) {
      low[axis] = Math.min(low[axis], point[axis]);
      high[axis] = Math.max(high[axis], point[axis]);
    }
    view.sections.push({ id: reading.id, line, focused: chosen });
    const [, top] = ovalPoint(oval, Math.PI / 2);
    view.labels.push({ id: reading.id, at: [reading.distanceMm, 0, top + AXIS_HEIGHT_MM], text: units.text('length', reading.distanceMm), tone: chosen ? 'focused' : 'reading' });
  }
  for (const point of reference.points) {
    const place = pointPlace(point, shape, reference.arm);
    if (!('at' in place)) continue;
    const sore = point.kind === 'sore';
    view.marks.push({ id: point.id, at: place.at, sore });
    if (point.name.trim()) view.labels.push({ id: point.id, at: place.at, text: point.name.trim(), tone: sore ? 'sore' : 'point' });
  }
  view.bounds = [low, high];
  return view;
}
