/* What to tell the person holding the phone, from one frame of the live picture, and whether the
 * picture has been still long enough to take. No drawing and no camera here, so it is tested alone. */

import { project, type Camera, type Pixel, type V3 } from './camera';
import { ABOVE_FROM, SIDE_ASKED, SIDE_FROM, SIDE_TO, stanceOf, TURNED_TO } from './viewpoint';
import { FEWEST_MARKERS, type FoundMarker, type Photo } from './vision';

/** 0 is the photo from above, 1 and 2 the two sides. */
export type Shot = 0 | 1 | 2;

/** The angles a photo is taken at by itself, in degrees. Each sits inside what `viewProblems`
 * accepts, by more than an angle read from one frame can be out, so a photo taken is not refused. */
export const TAKE = {
  aboveFrom: ABOVE_FROM + 8,
  sideFrom: SIDE_FROM + 5,
  sideTo: SIDE_TO - 6,
  turnedTo: TURNED_TO - 7,
} as const;

export type Move = 'find' | 'more' | 'over' | 'wrist' | 'elbow' | 'across' | 'lower' | 'raise'
  | 'aim-wrist' | 'aim-elbow' | 'aim' | 'closer' | 'back' | 'still';

export interface Advice { move: Move; say: string; why: string }

const WHOLE = 'The whole forearm needs to be in the picture.';
const SIDE_HEIGHT = `To about ${SIDE_ASKED}° up from the table, looking at the side of the arm.`;
const SAY: Record<Move, readonly [string, string]> = {
  find: ['Point the phone at the sheet', 'The printed squares tell the app where the phone is.'],
  more: ['Show more of the sheet', 'Move the phone back until more squares are in the picture.'],
  over: ['Move over the arm', 'Hold the phone flat, straight above it.'],
  wrist: ['Move toward the wrist', 'Until the phone looks straight across the forearm.'],
  elbow: ['Move toward the elbow', 'Until the phone looks straight across the forearm.'],
  across: ['Go to the other side', 'This photo is taken from across the table.'],
  lower: ['Lower the phone', SIDE_HEIGHT],
  raise: ['Raise the phone', SIDE_HEIGHT],
  'aim-wrist': ['Point more toward the wrist', WHOLE],
  'aim-elbow': ['Point more toward the elbow', WHOLE],
  aim: ['Point at the middle of the arm', WHOLE],
  closer: ['Move closer', 'The arm should fill more of the picture.'],
  back: ['Move back', WHOLE],
  still: ['Hold still', 'The photo takes itself.'],
};

export const advice = (move: Move, why = SAY[move][1]): Advice => ({ move, say: SAY[move][0], why });

/** The space a forearm resting along the sheet takes, as the sheet is drawn, in millimetres. */
const WRIST_X = 20, ELBOW_X = 230;
const ARM_BOX = (x: number): V3[] => [-45, 45].flatMap(y => [0, 70].map((z): V3 => [x, y, z]));
/** The least share of the frame's longer side the forearm should span. */
const FILLS = 0.3;
const EDGE = 0.01;

function framing(camera: Camera, width: number, height: number, printed: number): Move | null {
  const place = (x: number) => ARM_BOX(x).map(([a, b, c]) => project(camera, [a * printed, b * printed, c * printed]));
  const wrist = place(WRIST_X), elbow = place(ELBOW_X);
  const all = [...wrist, ...elbow];
  if (all.some(point => point === null)) return 'back';
  const points = all as Pixel[];
  const span = (axis: 0 | 1) => Math.max(...points.map(point => point[axis])) - Math.min(...points.map(point => point[axis]));
  const inside = (list: (Pixel | null)[]) => list.every(point => point![0] >= EDGE * width && point![0] <= (1 - EDGE) * width && point![1] >= EDGE * height && point![1] <= (1 - EDGE) * height);
  if (!inside(points)) {
    if (span(0) > (1 - 2 * EDGE) * width || span(1) > (1 - 2 * EDGE) * height) return 'back';
    return inside(elbow) ? 'aim-wrist' : inside(wrist) ? 'aim-elbow' : 'aim';
  }
  return Math.max(span(0), span(1)) < FILLS * Math.max(width, height) ? 'closer' : null;
}

export interface Frame { width: number; height: number; markers: readonly FoundMarker[]; camera: Camera | null }

/** The one thing to do next for a photo, or "still" when it can be taken. `otherSide` is the side of
 * the arm the other side photo was taken from, 0 when there is none, and `printed` how much larger
 * than drawn the sheet printed. */
export function advise(shot: Shot, { width, height, markers, camera }: Frame, otherSide = 0, printed = 1): Advice {
  if (markers.length === 0) return advice('find');
  if (markers.length < FEWEST_MARKERS || !camera) return advice('more');
  const { down, turned, side } = stanceOf(camera);
  const along = turned > 0 ? 'wrist' : 'elbow';
  if (shot === 0) {
    if (down < TAKE.aboveFrom) {
      // Off toward an end of the arm, or off to a side of it.
      return Math.abs(turned) > 45 ? advice(along, 'Hold the phone straight above the arm.') : advice('over');
    }
  } else {
    // Straight above, the phone is on neither side yet.
    if (side === otherSide && down < 70) return advice('across');
    if (down > TAKE.sideTo) return advice('lower', otherSide ? `${SIDE_HEIGHT} Use the other side of the arm from before.` : SIDE_HEIGHT);
    if (down < TAKE.sideFrom) return advice('raise');
    if (Math.abs(turned) > TAKE.turnedTo) return advice(along);
  }
  return advice(framing(camera, width, height, printed) ?? 'still');
}

/** How long the picture is to be still before it is taken, in milliseconds. */
export const HOLD_MS = 500;

/** The same picture at a smaller size, each pixel the average of those it covers. */
export function shrink({ width, height, data }: Photo, toWidth: number, toHeight: number): Photo {
  const small = new Uint8ClampedArray(toWidth * toHeight * 4);
  for (let y = 0; y < toHeight; y++) {
    const top = Math.floor(y * height / toHeight), bottom = Math.max(top + 1, Math.floor((y + 1) * height / toHeight));
    for (let x = 0; x < toWidth; x++) {
      const left = Math.floor(x * width / toWidth), right = Math.max(left + 1, Math.floor((x + 1) * width / toWidth));
      let red = 0, green = 0, blue = 0;
      for (let v = top; v < bottom; v++) {
        for (let u = left; u < right; u++) {
          const i = (v * width + u) * 4;
          red += data[i]!;
          green += data[i + 1]!;
          blue += data[i + 2]!;
        }
      }
      const count = (bottom - top) * (right - left);
      small.set([red / count, green / count, blue / count, 255], (y * toWidth + x) * 4);
    }
  }
  return { width: toWidth, height: toHeight, data: small };
}

/** Enough of a frame to tell whether anything in it moved. */
export interface Glance { width: number; height: number; grey: Float32Array; markers: readonly FoundMarker[] }

const ACROSS = 128;

export function glance(photo: Photo, markers: readonly FoundMarker[]): Glance {
  const block = Math.max(1, Math.floor(photo.width / ACROSS));
  const columns = Math.floor(photo.width / block), rows = Math.floor(photo.height / block);
  const grey = new Float32Array(columns * rows);
  for (let y = 0; y < rows * block; y++) {
    for (let x = 0; x < columns * block; x++) {
      const i = (y * photo.width + x) * 4;
      grey[Math.floor(y / block) * columns + Math.floor(x / block)]! += (photo.data[i]! + photo.data[i + 1]! + photo.data[i + 2]!) / (3 * block * block);
    }
  }
  return { width: photo.width, height: photo.height, grey, markers };
}

/** A patch of the small grey picture that changed by more than this did not change by grain alone,
 * and this share of such patches is something moving. */
const CHANGED_LEVELS = 18, CHANGED_SHARE = 0.006;
/** How far a square may seem to drift, as a share of the frame's longer side. */
const DRIFT = 0.005;

/** Whether the phone or anything in front of it moved between two frames. */
export function moved(from: Glance, to: Glance): boolean {
  if (from.width !== to.width || from.height !== to.height || from.grey.length !== to.grey.length) return true;
  let changed = 0;
  for (let i = 0; i < from.grey.length; i++) if (Math.abs(from.grey[i]! - to.grey[i]!) > CHANGED_LEVELS) changed++;
  if (changed > CHANGED_SHARE * from.grey.length) return true;
  const shifts = to.markers.flatMap(marker => {
    const before = from.markers.find(other => other.id === marker.id);
    return before ? [marker.corners.reduce((sum, [u, v], k) => sum + Math.hypot(u - before.corners[k]![0], v - before.corners[k]![1]), 0) / 4] : [];
  });
  return !shifts.length || shifts.reduce((a, b) => a + b, 0) / shifts.length > DRIFT * Math.max(to.width, to.height);
}

/** Since when the picture has been as it was in `first`. Each frame is held against that one, not
 * against the one before it, so a slow drift counts as moving too. */
export interface Stillness { first: Glance; since: number }

export const stillness = (held: Stillness | null, now: Glance, at: number): Stillness =>
  held && !moved(held.first, now) ? held : { first: now, since: at };
