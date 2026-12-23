/* Whether anything the design lays on the hand goes through its skin. The skin is the lifelike hand's own: each finger
 * bone's cross-section and the palm's, as fit.ts cuts them. A cable that lies on it is outside by at least the tongue
 * under it; a ring's lining and the back-of-hand lining have the skin for their inner face. */
import type { Vector3 } from 'three';
import { cablePath, WRIST_DOWN_DEG, type DeviceLayout } from './device';
import { boneSkinDepthMm } from './fit';
import { closedPose, FINGERS, poseHand, toRadians, type Finger } from './handShape';

export interface SkinClearance { finger: Finger; clearMm: number }

/**
 * The least distance, mm, any finger's cable keeps outside that finger's skin over the poses the wrist and the fingers
 * reach: the wrist bent down as far as it goes in use, level and raised, the finger from straight to closed. Negative is through the skin.
 */
export function skinClearance(layout: DeviceLayout, raiseRad: number): SkinClearance {
  const { model } = layout;
  let worst: SkinClearance = { finger: FINGERS[0]!, clearMm: Infinity };
  for (const wristRad of [toRadians(WRIST_DOWN_DEG), 0, raiseRad]) for (const closure of [0, 0.25, 0.5, 0.75, 1]) {
    const posed = poseHand(model, closedPose(wristRad, closure));
    for (const finger of FINGERS) {
      const { points, entryAt } = cablePath(layout, finger, posed);
      // The tie to where the cable enters the back-of-hand piece: the part over the finger. Its runs are long and
      // straight, from the tine's tip down to the tie and back over the knuckle, so every millimetre along them is
      // measured, not only their ends.
      for (const point of along(points.slice(0, entryAt + 1), SAMPLE_MM)) for (const bone of [0, 1] as const) {
        const local = point.clone().applyMatrix4(posed.fingers[finger][bone].clone().invert());
        const depth = boneSkinDepthMm(model, finger, bone, local);
        if (depth !== null && -depth < worst.clearMm) worst = { finger, clearMm: -depth };
      }
    }
  }
  return worst;
}

const SAMPLE_MM = 1;

/** Points along a polyline no further apart than `stepMm`, its own points among them. */
function along(points: readonly Vector3[], stepMm: number): Vector3[] {
  const out = [points[0]!.clone()];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!, to = points[i]!, steps = Math.max(1, Math.ceil(from.distanceTo(to) / stepMm));
    for (let k = 1; k <= steps; k++) out.push(from.clone().lerp(to, k / steps));
  }
  return out;
}
