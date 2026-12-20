/* The steps from three solved photos to values for the table, in the order the dialog takes them:
 * the arm's place from the two dots, the first guess at its edges, the ovals fitted to the marks and
 * which of them may be filled in. */

import type { Line, PhotoValue } from '../photoValues';
import type { Camera, Pixel } from './camera';
import { DISAGREE_MM, fitLines, placeDots, type ArmFrame, type Dots, type LineFit } from './fit';
import { guessEdges, type EdgeMark } from './outline';
import { viewProblems } from './viewpoint';
import type { FoundMarker, Photo } from './vision';

/** A camera whose squares land this far off, as a share of the photo, has not been worked out. */
const UNFLAT = 0.002;

/** What is wrong with each photo once the cameras are known, or nothing. */
export function photoProblems(cameras: readonly Camera[], errorPx: readonly number[], photos: readonly { width: number; height: number }[]): string[] {
  return viewProblems(cameras).map((problem, i) => errorPx[i]! > UNFLAT * Math.max(photos[i]!.width, photos[i]!.height)
    ? 'The squares do not line up. Lay the sheet flat and take it again at the same zoom.' : problem);
}

export interface Placing {
  dots: Dots | { problem: string };
  /** What is wrong with where each photo was taken from, now that the dots say which way the arm lies. */
  angles: string[];
}

/** The arm's place from the two dots marked in every photo. */
export function placeArm(cameras: readonly Camera[], marked: readonly (readonly (Pixel | null)[])[]): Placing {
  const dots = placeDots(cameras, marked.map(pair => pair[0]!), marked.map(pair => pair[1]!));
  return { dots, angles: 'problem' in dots ? [] : viewProblems(cameras, (dots.frame satisfies ArmFrame).direction) };
}

export interface MarkedPhoto { photo: Photo; markers: readonly FoundMarker[] }

/** The first guess at the edges, for each photo and line. */
export const guessAll = (photos: readonly MarkedPhoto[], cameras: readonly Camera[], dots: Dots, marked: readonly (readonly (Pixel | null)[])[], lines: readonly Line[], printed: number) =>
  photos.map(({ photo, markers }, i) => guessEdges(
    { photo, camera: cameras[i]!, markers, dots, wrist: marked[i]![0]!, elbow: marked[i]![1]!, printed }, lines.map(line => line.distanceMm)));

/** The edge at one side of one line in one photo, as guessed or as the user moved it. */
export type EdgeAt = (photo: number, line: number, side: number) => EdgeMark | null;

/** An oval for every line whose edges are marked in all the photos. */
export const fitMarked = (cameras: readonly Camera[], dots: Dots, lines: readonly Line[], edge: EdgeAt): LineFit[] =>
  fitLines(cameras, dots.frame, lines.map((line, k) => ({
    ...line, edges: cameras.map((_, i) => [edge(i, k, 0), edge(i, k, 1)].flatMap(mark => mark?.found ? [mark.at] : [])),
  })));

/** The fits the photos agree on, the only ones that may be filled in. */
export const agreedFits = (fits: readonly LineFit[]): LineFit[] => fits.filter(fit => fit.missMm <= DISAGREE_MM);

/** What goes in the table: nothing at all if the arm moved between photos. */
export const filledValues = (dots: Dots, fits: readonly LineFit[]): PhotoValue[] => dots.moved ? []
  : agreedFits(fits).map(({ id, distanceMm, widthMm, circumferenceMm }) => ({ id, distanceMm, widthMm, circumferenceMm }));
