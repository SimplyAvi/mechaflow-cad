/* A first guess at the arm's edges in each photo, for the user to correct. From the middle of the
 * arm, walk out along each line until the colour is the paper's, or the ink of a printed square
 * where the sheet says one is, rather than skin's. Where skin is nearly as close in colour to what
 * lies beside it as paper is, the edge counts as not found rather than guessed. It is still a guess:
 * plain light and a bare arm give a good one, shadows and sleeves do not. */

import { cameraPlace, project, rayThrough, subtract, type Camera, type Pixel, type V3 } from './camera';
import type { Dots } from './fit';
import { MARKER_MM, SHEET_MARKERS } from './layout';
import type { FoundMarker, Photo } from './vision';

/** Brightness counts for less than colour, since shading changes it most. */
type Colour = [number, number, number];
const colour = (r: number, g: number, b: number): Colour => [r - g, (r + g) / 2 - b, 0.6 * (r + g + b) / 3];
const apart = (p: Colour, q: Colour): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

function sample(photo: Photo, [u, v]: Pixel): Colour | null {
  const x = Math.round(u), y = Math.round(v);
  if (x < 0 || y < 0 || x >= photo.width || y >= photo.height) return null;
  const at = (y * photo.width + x) * 4;
  return colour(photo.data[at]!, photo.data[at + 1]!, photo.data[at + 2]!);
}

function typical(colours: readonly (Colour | null)[]): Colour | null {
  const found = colours.filter((item): item is Colour => item !== null);
  if (!found.length) return null;
  return [0, 1, 2].map(k => found.map(item => item[k]!).sort((a, b) => a - b)[found.length >> 1]!) as Colour;
}

/** The arm's thickness at a distance, taken as straight between the two dots. */
const height = (dots: Dots, atMm: number): number =>
  Math.max(20, Math.min(130, dots.wristHeightMm + (dots.elbowHeightMm - dots.wristHeightMm) * atMm / dots.elbowAtMm));

const inSquare = (x: number, y: number): boolean => SHEET_MARKERS.some(marker => {
  const [x0, y0] = marker.corners[0]!;
  return x >= x0 && x <= x0 + MARKER_MM && y >= y0 && y <= y0 + MARKER_MM;
});

/** Whether the sheet under a line of sight is printed black there, the bar aside. */
function overInk(camera: Camera, pixel: Pixel, printed: number): boolean {
  const { from, toward } = rayThrough(camera, pixel);
  if (toward[2] >= 0) return false;
  const t = -from[2] / toward[2];
  return inSquare((from[0] + t * toward[0]) / printed, (from[1] + t * toward[1]) / printed);
}

/** How far from the middle an edge is looked for at least, and where the walk starts, past a pen
 * dot there. */
export const REACH_MM = 110;
/** The widest half of an arm a low side view is walked for, and the furthest it is walked. */
const WIDEST_MM = 70, FARTHEST_MM = 250;
const FROM_MM = 12, STEP_MM = 0.5, CLEAR_STEPS = 6, DEFAULT_HALF_MM = 35;
/** How much nearer one colour than the other a pixel must be to count as it. */
const CLEARLY = 0.85;
/** The most that may lie between arm and background with neither certain: a blurred edge. */
const BLUR_MM = 1.5;
/** Out to here from its middle, a mark on the arm may be the pen dot or sticker. */
const DOT_MM = 6;

export interface OutlineInput {
  photo: Photo; camera: Camera; markers: readonly FoundMarker[]; dots: Dots;
  /** The dots as marked in this photo. */
  wrist: Pixel; elbow: Pixel;
  /** What the printed bar measures, over 100. */
  printed: number;
}

export interface EdgeMark {
  at: Pixel;
  /** False where no edge was seen: the mark is only somewhere to start dragging from. */
  found: boolean;
}

/** The two edges at each distance, or null where the line is out of the photo. */
export function guessEdges({ photo, camera, markers, dots, wrist, elbow, printed }: OutlineInput, distances: readonly number[]): ([EdgeMark, EdgeMark] | null)[] {
  const { frame } = dots;
  // Skin along the line between the dots, and paper just outside the squares that were found.
  const skin = typical(Array.from({ length: 41 }, (_, i) => sample(photo, [
    wrist[0] + (elbow[0] - wrist[0]) * (0.08 + 0.84 * i / 40),
    wrist[1] + (elbow[1] - wrist[1]) * (0.08 + 0.84 * i / 40),
  ])));
  const paper = typical(markers.flatMap(marker => marker.corners.map((corner, k) => {
    const next = marker.corners[(k + 1) % 4]!, middle = marker.corners.reduce(([x, y], [u, v]) => [x + u / 4, y + v / 4], [0, 0]);
    const side: Pixel = [(corner[0] + next[0]) / 2, (corner[1] + next[1]) / 2];
    return sample(photo, [middle[0]! + (side[0] - middle[0]!) * 1.2, middle[1]! + (side[1] - middle[1]!) * 1.2]);
  })));
  const ink = typical(markers.map(marker => {
    const [corner, , across] = marker.corners as [Pixel, Pixel, Pixel];
    return sample(photo, [corner[0] + (across[0] - corner[0]) / 12, corner[1] + (across[1] - corner[1]) / 12]);
  }));

  // How large each dot is in this photo, with room for a sticker and a click a little off.
  const pens = ([[wrist, 0, dots.wristHeightMm], [elbow, dots.elbowAtMm, dots.elbowHeightMm]] as const).map(([middle, x, z]) => {
    const [one, two] = [x - DOT_MM, x + DOT_MM].map(along => project(camera, frame.onSheet([along, 0, z])));
    return { middle, radius: one && two ? Math.hypot(two[0] - one[0], two[1] - one[1]) / 2 : 0 };
  });

  /** What a pixel shows, or null out of the photo. A colour nearly as close to skin as to the
   * background is neither, and so is a pen dot, which can pass for ink. */
  const look = (pixel: Pixel): 'arm' | 'background' | 'unsure' | null => {
    const found = sample(photo, pixel);
    if (!found) return null;
    if (!skin || !paper || pens.some(({ middle, radius }) => Math.hypot(pixel[0] - middle[0], pixel[1] - middle[1]) < radius)) return 'unsure';
    const toSkin = apart(found, skin);
    const toBackground = Math.min(apart(found, paper), ink && overInk(camera, pixel, printed) ? apart(found, ink) : Infinity);
    return toBackground < CLEARLY * toSkin ? 'background' : toSkin < CLEARLY * toBackground ? 'arm' : 'unsure';
  };

  return distances.map(distanceMm => {
    const middleHeight = height(dots, distanceMm) / 2;
    const at = (t: number): Pixel | null => project(camera, frame.onSheet([distanceMm, t, middleHeight]));
    const middle = at(0);
    if (!middle || !sample(photo, middle)) return null;
    // The walk is level, at half the arm's height, so the lower a photo looks the further out on it
    // the arm's far edge is seen: where the sight grazing an arm that wide comes down to that level.
    const [, across, up] = frame.direction(subtract(cameraPlace(camera), frame.onSheet([distanceMm, 0, middleHeight])));
    // Across an oval that wide and that tall made round, the sights that graze it.
    const sideways = across / WIDEST_MM, above = up / middleHeight;
    const toward = Math.atan2(above, sideways), spread = Math.acos(Math.min(1, 1 / Math.hypot(sideways, above)));
    const grazes = [toward - spread, toward + spread].map(Math.cos);
    const reach = (side: 1 | -1): number => Math.max(REACH_MM, ...grazes.filter(cos => cos * side > 0).map(cos => Math.min(FARTHEST_MM, WIDEST_MM / Math.abs(cos))));
    const edge = (side: 1 | -1): EdgeMark => {
      // How far out the arm was last seen for certain, and the background first and last.
      let armAt = -Infinity, edgeAt: number | null = null, clearAt = 0, clear = 0;
      const farthest = reach(side);
      for (let t = FROM_MM; t <= farthest; t += STEP_MM) {
        const pixel = at(side * t), seen = pixel && look(pixel);
        if (!seen) break;
        if (seen === 'background') {
          edgeAt ??= t;
          clearAt = t;
          if (++clear < CLEAR_STEPS) continue;
          if (edgeAt - armAt > BLUR_MM) break;
          return { at: at(side * (edgeAt - STEP_MM / 2))!, found: true };
        }
        // The blurred border of a printed square, between it and the paper.
        if (clear && seen === 'unsure' && t - clearAt <= BLUR_MM) continue;
        // Paper, then something else: a glint on the arm, or print beside it. Which is not known.
        if (clear > 1) break;
        edgeAt = null;
        clear = 0;
        if (seen === 'arm') armAt = t;
      }
      const start = at(side * DEFAULT_HALF_MM);
      return { at: start && sample(photo, start) ? start : middle, found: false };
    };
    return [edge(-1), edge(1)];
  });
}

/** Where a line runs across a photo, for drawing it under the two edges. */
export function lineAcross(camera: Camera, dots: Dots, distanceMm: number): Pixel[] {
  const middleHeight = height(dots, distanceMm) / 2;
  return [-75, 75].map(t => project(camera, dots.frame.onSheet([distanceMm, t, middleHeight] as V3))).filter((point): point is Pixel => point !== null);
}
