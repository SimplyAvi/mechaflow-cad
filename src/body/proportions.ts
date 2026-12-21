/* The proportions of a standing adult body, as shares of standing height: where the joints sit and how long each
 * segment is. These are the classical figure's proportions (Vitruvius's canon, drawn by Leonardo inside a circle and
 * a square) in the numbers biomechanics uses, from Drillis and Contini (1966) as tabulated in D. A. Winter,
 * Biomechanics and Motor Control of Human Movement. They are averages for an outline to be drawn and sized from:
 * nobody's body is these numbers, and nothing here is a medical figure. See docs/body-outline.md. */

/** Heights of the landmarks above the floor, as shares of standing height. */
export const HEIGHT_OF = {
  crown: 1, eye: 0.936, chin: 0.87, shoulder: 0.818, chest: 0.72, hip: 0.53, elbow: 0.63, wrist: 0.485, fingertip: 0.377, knee: 0.285, ankle: 0.039,
} as const;

/** Lengths and widths, as shares of standing height. */
export const LENGTH_OF = {
  shoulderWidth: 0.259, hipWidth: 0.191, upperArm: 0.186, forearm: 0.146, hand: 0.108, thigh: 0.245, lowerLeg: 0.246, footLength: 0.152, footWidth: 0.055,
} as const;

/** The classical figure's frame: a square as wide as the figure is tall, and a circle about the navel that touches the soles. */
export const NAVEL_HEIGHT = 0.6;

/** Standing height, in millimetres, a person starts with: an adult of about average height. */
export const DEFAULT_HEIGHT_MM = 1750;
/** The standing heights the outline accepts, in millimetres: the document schema's own range. */
export const HEIGHT_RANGE_MM = [500, 2500] as const;

/** A point of the standing figure seen from the front, in shares of standing height: x to the person's left, y up from the floor. */
export type Point = readonly [x: number, y: number];

/** How far the arms hang away from the body, from straight down, in degrees: a little, so the hands clear the hips. */
export const ARM_HANG_DEG = 22;

export interface Side {
  shoulder: Point; elbow: Point; wrist: Point; fingertip: Point; hip: Point; knee: Point; ankle: Point;
}

/** The joints of one side of the figure, `sign` +1 for the person's left (the right of the picture) and -1 for their right. */
export function joints(sign: 1 | -1): Side {
  const turn = ARM_HANG_DEG * Math.PI / 180;
  const along = (from: Point, length: number): Point => [from[0] + sign * Math.sin(turn) * length, from[1] - Math.cos(turn) * length];
  const shoulder: Point = [sign * LENGTH_OF.shoulderWidth / 2, HEIGHT_OF.shoulder];
  const elbow = along(shoulder, LENGTH_OF.upperArm);
  const wrist = along(elbow, LENGTH_OF.forearm);
  const hipX = sign * LENGTH_OF.hipWidth / 2;
  return {
    shoulder, elbow, wrist, fingertip: along(wrist, LENGTH_OF.hand),
    hip: [hipX, HEIGHT_OF.hip], knee: [hipX, HEIGHT_OF.knee], ankle: [hipX, HEIGHT_OF.ankle],
  };
}

/** A length in millimetres from its share of standing height, to the nearest millimetre. */
export const millimetres = (share: number, heightMm: number): number => Math.round(share * heightMm);
