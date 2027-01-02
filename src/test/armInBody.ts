/* How far one arm, from the middle of its upper arm to the fingertips, is inside the rest of the body in a pose, for
 * tests of a reach: read on the posed skin, each of the arm's points against every triangle that is not that arm's. It
 * picks the arm's points and the rest's triangles for itself and uses none of the search's grid of distances; it asks
 * the skin the questions the reach's own last reading asks (bodySurface.ts), which bodySurface.test.ts holds. */
import { closeHoles, insideBody, skinNearest, surfaceAt } from '../body/bodySurface';
import { GROUP_NAMES, type BodySkin } from '../body/lifelike/body';
import { armJoints, skinOf, type BodySide, type PosedBody, type Vec } from '../body/lifelike/joints';

/** The depth of the deepest point, mm: 0 where the arm is clear of the trunk, the legs and the other arm. The upper arm's
 * skin joins the trunk's at the shoulder, so only its half by the elbow, as the pose has it, is read. */
export function armInBodyMm(skin: BodySkin, posed: PosedBody, side: BodySide): number {
  const s = side === 'left' ? 'L' : 'R', [upper, fore, hand] = [`upperarm.${s}`, `forearm.${s}`, `hand.${s}`].map(name => GROUP_NAMES.indexOf(name as typeof GROUP_NAMES[number]));
  const ofArm = (vertex: number) => [upper, fore, hand].includes(skin.groups[vertex * 4]!), kept: number[] = [];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const corners = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!corners.some(ofArm)) kept.push(...corners);
  }
  // Closed at the shoulder: left open there, the inside of the chest reads as outside. The points are the whole skin's:
  // fitted without the arm's triangles, a measured forearm is not stretched to its sections, and is not the arm drawn.
  const positions = skinOf(skin, posed), rest = surfaceAt({ ...skin, indices: closeHoles(Uint16Array.from(kept)) }, posed, positions);
  const { shoulder, elbow } = armJoints(posed, side), along = [0, 1, 2].map(axis => elbow[axis]! - shoulder[axis]!), half = along.reduce((sum, part) => sum + part * part, 0) / 2;
  const byElbow = (point: Vec) => along.reduce((sum, part, axis) => sum + part * (point[axis]! - shoulder[axis]!), 0) >= half;
  let deep = 0;
  for (let vertex = 0; vertex < positions.length / 3; vertex++) {
    const group = skin.groups[vertex * 4]!, point: Vec = [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!];
    if ((group === fore || group === hand || (group === upper && byElbow(point))) && insideBody(rest, point)) deep = Math.max(deep, -skinNearest(rest, point, 300).distanceMm);
  }
  return deep;
}
