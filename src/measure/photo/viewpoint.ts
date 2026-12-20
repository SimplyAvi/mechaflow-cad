/* Where each photo may be taken from. The steeper a side photo looks down, or the further along the
 * arm it is taken from, the less it says about how deep the arm is: one mark a little off then
 * changes the way round a lot while every line of sight still agrees with the oval. */

import { cameraPlace, subtract, type Camera, type V3 } from './camera';

/** How steeply the side photos are asked to look down, in degrees: low enough to say how deep the
 * arm is, and far enough from both limits for a phone held by hand. */
export const SIDE_ASKED = 30;
/** How steeply each photo may look down, in degrees. */
export const ABOVE_FROM = 60, SIDE_FROM = 18, SIDE_TO = 50;
/** How far from square across the arm a side photo may be taken, in degrees. */
export const TURNED_TO = 25;
/** The middle of the sheet, about halfway up a resting arm. */
const MIDDLE: V3 = [130, 0, 25];

const degrees = (rise: number, run: number): number => Math.atan2(rise, run) * 180 / Math.PI;

/** Where a phone stands, as seen from the middle of the arm. */
export interface Stance {
  /** How steeply it looks down, in degrees: 90 is straight down. */
  down: number;
  /** How far it is from square across the arm, in degrees, positive toward the elbow. */
  turned: number;
  /** Which side of the arm it is on: -1 or 1. */
  side: number;
}

export function stanceOf(camera: Camera, direction: (sheet: V3) => V3 = sheet => sheet): Stance {
  const [along, across, up] = direction(subtract(cameraPlace(camera), MIDDLE));
  return { down: degrees(up, Math.hypot(along, across)), turned: degrees(along, Math.abs(across)), side: Math.sign(across) };
}

/** What is wrong with where each photo was taken from, or nothing: from above first, then the two
 * sides. `direction` turns a sheet direction into the arm's, with x toward the elbow; without it the
 * arm is taken to lie along the sheet. */
export function viewProblems(cameras: readonly Camera[], direction: (sheet: V3) => V3 = sheet => sheet): string[] {
  const stances = cameras.map(camera => stanceOf(camera, direction));
  return stances.map(({ down, turned, side }, i) => {
    if (i === 0) return down < ABOVE_FROM ? 'This was not taken from above. Hold the phone over the arm and take it again.' : '';
    if (down > SIDE_TO) return `This looks too steeply down. Lower the phone toward the side of the arm, to about ${SIDE_ASKED}° up from the table, and take it again.`;
    if (down < SIDE_FROM) return `This is too low to the table. Raise the phone to about ${SIDE_ASKED}° up from the table and take it again.`;
    if (Math.abs(turned) > TURNED_TO) {
      const [near, far] = turned > 0 ? ['elbow', 'wrist'] : ['wrist', 'elbow'];
      return `This was taken from too near the ${near} end. Move the phone toward the ${far} end, until it looks straight across the forearm, and take it again.`;
    }
    if (i === 2 && side * stances[1]!.side > 0) return 'Both side photos are from the same side. Take this one from across the table.';
    return '';
  });
}
