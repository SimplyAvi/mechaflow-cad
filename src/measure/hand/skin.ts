/* Whether anything the design lays on the hand goes through its skin. A finger's skin is an ellipse about each bone, as
 * wide and as deep as the bone's measured size; a cable that lies on it is outside by at least the tongue under it. */
import { Vector3 } from 'three';
import { cablePath, type DeviceLayout } from './device';
import { closedPose, FINGERS, poseHand, toRadians, type Finger } from './handShape';
import { entryIndex } from './assist';

/** How far into the skin a point lies, mm: negative outside. Only points beside the bone count; past its ends the joint's own geometry is drawn. */
export function skinDepthMm(local: Vector3, lengthMm: number, widthMm: number, depthMm: number): number | null {
  if (local.x > 0 || local.x < -lengthMm) return null;
  const rho = Math.hypot(local.y / (widthMm / 2), local.z / (depthMm / 2));
  return (1 - rho) * Math.min(widthMm, depthMm) / 2;
}

export interface SkinClearance { finger: Finger; clearMm: number }

/**
 * The least distance, mm, any finger's cable keeps outside that finger's skin over the poses the wrist and the fingers
 * reach: the wrist at rest, level and raised, the finger from straight to closed. Negative is through the skin.
 */
export function skinClearance(layout: DeviceLayout, raiseRad: number): SkinClearance {
  const { model } = layout;
  let worst: SkinClearance = { finger: FINGERS[0]!, clearMm: Infinity };
  for (const wristRad of [toRadians(-28), 0, raiseRad]) for (const closure of [0, 0.25, 0.5, 0.75, 1]) {
    const posed = poseHand(model, closedPose(wristRad, closure));
    for (const finger of FINGERS) {
      const { points } = cablePath(layout, finger, posed);
      const bones = model.fingers[finger].segments;
      // The tie to where the cable enters the back-of-hand piece: the part that lies along the finger.
      for (const point of points.slice(0, entryIndex(layout, points))) for (const bone of [0, 1] as const) {
        const { lengthMm, widthMm, depthMm } = bones[bone];
        const depth = skinDepthMm(point.clone().applyMatrix4(posed.fingers[finger][bone].clone().invert()), lengthMm, widthMm, depthMm);
        if (depth !== null && -depth < worst.clearMm) worst = { finger, clearMm: -depth };
      }
    }
  }
  return worst;
}
