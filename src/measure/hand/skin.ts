/* Whether anything the design lays on the hand goes through its skin. The skin is the lifelike hand's own: each finger
 * bone's cross-section and the palm's, as fit.ts cuts them. A cable that lies on it is outside by at least the tongue
 * under it; a ring's lining and the back-of-hand lining have the skin for their inner face. */
import { cablePath, entryIndex, type DeviceLayout } from './device';
import { backOfHandSkin, boneSkinDepthMm, outsideOval, skinSpan } from './fit';
import { closedPose, FINGERS, poseHand, toRadians, type Finger } from './handShape';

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
      // The tie to where the cable enters the back-of-hand piece: the part that lies along the finger.
      for (const point of points.slice(0, entryIndex(layout, points))) for (const bone of [0, 1] as const) {
        const local = point.clone().applyMatrix4(posed.fingers[finger][bone].clone().invert());
        const depth = boneSkinDepthMm(model, finger, bone, local);
        if (depth !== null && -depth < worst.clearMm) worst = { finger, clearMm: -depth };
      }
    }
  }
  return worst;
}

/** How far each lining's inner face is outside the skin it lies on, least first, mm: negative is the skin passing into the lining. */
export interface PieceClearance { piece: string; clearMm: number }
export function pieceClearance(layout: DeviceLayout): PieceClearance[] {
  const { model, ulnar, handPiece } = layout;
  const rings = layout.rings.map(ring => ({
    piece: `${ring.digit}:${ring.role}`,
    clearMm: ring.skinMm / 2 - skinSpan(model, ring.digit, ring.segment, ring.fromMm, ring.lengthMm).radiusMm,
  }));
  const { skin } = backOfHandSkin(model, ulnar, handPiece.originX, handPiece.turnRad, handPiece.lengthMm);
  const hand = { piece: 'hand', clearMm: -Math.max(...skin.map(point => outsideOval(handPiece.oval, point.u, point.v))) };
  return [...rings, hand].sort((a, b) => a.clearMm - b.clearMm);
}
