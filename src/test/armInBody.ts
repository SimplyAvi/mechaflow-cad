/* How far one arm's forearm and hand are inside the rest of the body in a pose, for tests of a reach: read on the posed
 * skin itself, each of their points against every triangle that is not that arm's, and so by none of what the reach's
 * own search reads the body through. */
import { bodySurface, closeHoles, insideBody, skinNearest } from '../body/bodySurface';
import { GROUP_NAMES, type BodySkin } from '../body/lifelike/body';
import type { BodySide, PosedBody, Vec } from '../body/lifelike/joints';

/** The depth of the deepest point, mm: 0 where the forearm and hand are clear of the trunk, the legs and the other arm. */
export function armInBodyMm(skin: BodySkin, posed: PosedBody, side: BodySide): number {
  const s = side === 'left' ? 'L' : 'R', [upper, fore, hand] = [`upperarm.${s}`, `forearm.${s}`, `hand.${s}`].map(name => GROUP_NAMES.indexOf(name as typeof GROUP_NAMES[number]));
  const ofArm = (vertex: number) => [upper, fore, hand].includes(skin.groups[vertex * 4]!), kept: number[] = [];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const corners = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!corners.some(ofArm)) kept.push(...corners);
  }
  // Closed at the shoulder: left open there, the inside of the chest reads as outside.
  const rest = bodySurface({ ...skin, indices: closeHoles(Uint16Array.from(kept)) }, posed), { positions } = rest;
  let deep = 0;
  for (let vertex = 0; vertex < positions.length / 3; vertex++) {
    const group = skin.groups[vertex * 4]!, point: Vec = [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!];
    if ((group === fore || group === hand) && insideBody(rest, point)) deep = Math.max(deep, -skinNearest(rest, point, 300).distanceMm);
  }
  return deep;
}
