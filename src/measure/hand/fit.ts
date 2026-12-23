/* Where the lifelike skin is, for the pieces of the hand assist that lie on it: each finger bone's cross-section and the
 * palm's, cut from the skin by scripts/hand-assets/sections.mjs into skinSections.json and fitted to a measured hand
 * the way lifelike.ts fits the skin itself (the same scales, so a ring sized here sits on the skin drawn there).
 *
 * A section is an outline round the bone's axis: its distance from the axis in evenly spaced directions. The cuts are of
 * the base mesh at its own size, so they are the same for every hand and the fit is deterministic. */
import sectionsJson from './skinSections.json';
import { manifest } from './lifelike';
import { ovalPoint, ovalSized, type Oval } from '../armShape';
import { palmTarget, type Digit, type HandModel, type Segment } from './handShape';

interface Sections { stations: number; angles: number; palmAngles: number; fingers: Record<string, number[][]>; palm: { x: number; r: number[] }[] }
const sections = sectionsJson as unknown as Sections;
/** The first and last station's share along a bone: the ends are the joint's, where the next bone's skin takes over. */
const FIRST = 0.05, LAST = 0.95;

export type Outline = { phi: number; radiusMm: number }[];

/** The skin's outline at a share of the way down a bone, in the bone's frame (y across, z toward the back), at this finger's size. */
function outlineAt(model: HandModel, digit: Digit, segment: 0 | 1 | 2, share: number): Outline {
  const name = `${digit}${segment}`, rows = sections.fingers[name]!;
  const bone = (digit === 'thumb' ? model.thumb.segments : model.fingers[digit].segments)[segment]!;
  const extent = manifest.extents[name]!;
  const sy = bone.widthMm / extent.widthMm, sz = bone.depthMm / extent.depthMm;
  const place = Math.min(sections.stations - 1, Math.max(0, (share - FIRST) / (LAST - FIRST) * (sections.stations - 1)));
  const low = Math.min(sections.stations - 2, Math.floor(place));
  const mirror = model.toThumb === 1 ? -1 : 1;
  const points = Array.from({ length: sections.angles }, (_, k) => {
    const radius = Math.max(rows[low]![k]!, rows[low + 1]![k]!), theta = 2 * Math.PI * k / sections.angles;
    const y = mirror * radius * Math.cos(theta) * sy, z = radius * Math.sin(theta) * sz;
    return { phi: Math.atan2(z, y), radiusMm: Math.hypot(y, z) };
  });
  return points.sort((a, b) => a.phi - b.phi);
}

/** How far the outline is from its axis in the direction `phi`. */
function radiusIn(outline: Outline, phi: number): number {
  const n = outline.length;
  let k = outline.findIndex(point => point.phi > phi);
  if (k === -1) k = 0;
  const a = outline[(k + n - 1) % n]!, b = outline[k]!;
  let span = b.phi - a.phi, along = phi - a.phi;
  if (span <= 0) span += 2 * Math.PI;
  if (along < 0) along += 2 * Math.PI;
  return a.radiusMm + (b.radiusMm - a.radiusMm) * Math.min(1, along / span);
}

/** How far into the skin a point lies, mm, in a bone's frame: negative outside. Only points beside the bone count; past its ends the joint's own geometry is drawn. */
export function boneSkinDepthMm(model: HandModel, digit: Digit, segment: 0 | 1 | 2, local: { x: number; y: number; z: number }): number | null {
  const { lengthMm } = (digit === 'thumb' ? model.thumb.segments : model.fingers[digit].segments)[segment]!;
  if (local.x > 0 || local.x < -lengthMm) return null;
  return radiusIn(outlineAt(model, digit, segment, -local.x / lengthMm), Math.atan2(local.z, local.y)) - Math.hypot(local.y, local.z);
}

/** The smallest circle about the bone's axis that holds the skin over a stretch of the bone, and the skin's widest and deepest there, mm. */
export interface SkinSpan { radiusMm: number; halfWidthMm: number; halfDepthMm: number }
export function skinSpan(model: HandModel, digit: Digit, segment: 0 | 1 | 2, fromMm: number, lengthMm: number): SkinSpan {
  const bone: Segment = (digit === 'thumb' ? model.thumb.segments : model.fingers[digit].segments)[segment]!;
  let radiusMm = 0, halfWidthMm = 0, halfDepthMm = 0;
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    for (const point of outlineAt(model, digit, segment, (fromMm + lengthMm * i / steps) / bone.lengthMm)) {
      radiusMm = Math.max(radiusMm, point.radiusMm);
      halfWidthMm = Math.max(halfWidthMm, Math.abs(point.radiusMm * Math.cos(point.phi)));
      halfDepthMm = Math.max(halfDepthMm, Math.abs(point.radiusMm * Math.sin(point.phi)));
    }
  }
  return { radiusMm, halfWidthMm, halfDepthMm };
}

/** The hand's skin in a section across the hand at `xMm` (arm coordinates, negative toward the fingers): points (y toward
 * the little finger of a right hand's frame, z up from the section's middle), at this hand's size, as drawn. */
export function palmOutline(model: HandModel, xMm: number): { y: number; z: number }[] {
  const stretch = model.fingers.middle.knuckle.x / manifest.knuckles.middle![0]!;
  const asset = xMm / stretch;
  const rows = sections.palm;
  let k = rows.length - 1;
  while (k > 0 && rows[k - 1]!.x >= asset) k--;
  const a = rows[Math.max(0, k - 1)]!, b = rows[Math.min(rows.length - 1, k)]!;
  const t = b.x === a.x ? 0 : Math.min(1, Math.max(0, (asset - a.x) / (b.x - a.x)));
  const target = palmTarget(model, xMm), mirror = model.toThumb === 1 ? -1 : 1;
  return Array.from({ length: sections.palmAngles }, (_, i) => {
    const radius = a.r[i]! + (b.r[i]! - a.r[i]!) * t, theta = 2 * Math.PI * i / sections.palmAngles;
    return { y: mirror * radius * Math.cos(theta) * target.halfWidth, z: radius * Math.sin(theta) * target.halfDepth };
  });
}

/** How far the skin stands over a bone's axis toward the back of the hand, at a share of the way down the bone. */
export const backHeightMm = (model: HandModel, digit: Digit, segment: 0 | 1 | 2, share: number): number => radiusIn(outlineAt(model, digit, segment, share), Math.PI / 2);

/** How far outside an oval's edge a point is, mm: negative inside. The oval is convex, so this is the greatest of the
 * distances out along each of its own outward directions. */
const ovalRims = new WeakMap<Oval, { u: number; v: number; cos: number; sin: number }[]>();
export function outsideOval(oval: Oval, y: number, z: number): number {
  let rim = ovalRims.get(oval);
  if (!rim) {
    rim = Array.from({ length: 180 }, (_, i) => {
      const angle = 2 * i * Math.PI / 180, [u, v] = ovalPoint(oval, angle);
      return { u, v, cos: Math.cos(angle), sin: Math.sin(angle) };
    });
    ovalRims.set(oval, rim);
  }
  let worst = -Infinity;
  for (const point of rim) worst = Math.max(worst, (y - point.u) * point.cos + (z - point.v) * point.sin);
  return worst;
}

/** The skin the back-of-hand piece lies on, in the piece's turned frame, whose far end follows the knuckles while the hand's middle runs straight, so the skin's middle drifts a few millimetres across the piece along its length: the oval of its sections, and the section points under it, in the piece's own
 * canonical (u toward the little finger, v toward the back) terms. The oval is the narrowest that holds the skin over the
 * piece's length, as wide and as deep as the skin is there; where the skin's own corner stands past it, the oval grows by
 * that much, so the lining under the shell never gets thinner than it is drawn. */
export function backOfHandSkin(model: HandModel, ulnar: 1 | -1, originX: number, turnRad: number, lengthMm: number): { oval: Oval; skin: { u: number; v: number }[] } {
  // The device layout is drawn again for every bridge height the search tries, over the same hand and piece, so the fit is kept.
  const key = `${ulnar}/${originX}/${turnRad}/${lengthMm}`;
  let kept = backOfHandKept.get(model);
  if (!kept) backOfHandKept.set(model, kept = new Map());
  let fit = kept.get(key);
  if (!fit) kept.set(key, fit = fitBackOfHand(model, ulnar, originX, turnRad, lengthMm));
  return fit;
}
const backOfHandKept = new WeakMap<HandModel, Map<string, { oval: Oval; skin: { u: number; v: number }[] }>>();
function fitBackOfHand(model: HandModel, ulnar: 1 | -1, originX: number, turnRad: number, lengthMm: number): { oval: Oval; skin: { u: number; v: number }[] } {
  const skin: { u: number; v: number }[] = [];
  for (let x = originX - 20; x <= originX + lengthMm + 20; x += 2) {
    for (const point of palmOutline(model, Math.min(0, x))) {
      // The piece's own length runs along its turned frame: a point is under it between its two ends.
      const dx = x - originX, along = dx * Math.cos(turnRad) + point.y * Math.sin(turnRad);
      const u = ulnar * (point.y * Math.cos(turnRad) - dx * Math.sin(turnRad));
      if (along >= 0 && along <= lengthMm && !(u < 0 && point.z < 0)) skin.push({ u, v: point.z });
    }
  }
  let halfWidth = Math.max(...skin.map(point => Math.abs(point.u))), halfDepth = Math.max(...skin.map(point => Math.abs(point.v)));
  let oval = ovalSized(2 * halfWidth, 2 * halfDepth);
  for (let i = 0; i < 8; i++) {
    const out = Math.max(...skin.map(point => outsideOval(oval, point.u, point.v)));
    if (out <= 0.02) break;
    halfWidth += out; halfDepth += out;
    oval = ovalSized(2 * halfWidth, 2 * halfDepth);
  }
  return { oval, skin };
}
