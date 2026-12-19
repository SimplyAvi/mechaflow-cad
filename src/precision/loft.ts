/* The order a loft's profiles start in: the way their planes follow one another. No kernel here. */
import type { SketchFeature } from './documents';
import type { PlaneFrame } from './model';
import { planeKeyOf, type PlaneFrames } from './planes';

const height = (frame: PlaneFrame, along: PlaneFrame) => frame.origin.reduce((sum, value, i) => sum + value * along.n[i], 0);

/** The ids of `sketches`, one for each plane: parallel planes from one end to the other, so
 * the blend does not turn back on itself. Planes at angles keep the order they were drawn in. */
export function loftOrder(sketches: SketchFeature[], frames: PlaneFrames): string[] {
  const placed = sketches.flatMap(sketch => {
    const frame = frames.get(planeKeyOf(sketch));
    return frame ? [{ id: sketch.id, frame }] : [];
  });
  if (!placed.length) return [];
  const first = placed[0].frame;
  if (!placed.every(item => Math.abs(item.frame.n.reduce((sum, value, i) => sum + value * first.n[i], 0)) > 1 - 1e-9)) return placed.map(item => item.id);
  const sorted = [...placed].sort((a, b) => height(a.frame, first) - height(b.frame, first));
  // Of two sketches on one plane, the newer is taken.
  return sorted.filter(item => !sorted.some(other => sketches.findIndex(s => s.id === other.id) > sketches.findIndex(s => s.id === item.id)
    && Math.abs(height(other.frame, first) - height(item.frame, first)) < 1e-6)).map(item => item.id);
}
