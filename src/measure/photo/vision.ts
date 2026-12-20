/* What OpenCV does here: finding the printed squares in a photo or a live frame, and working out
 * where the phone was. It runs in a worker in the app (`vision.worker.ts`). */

import { project, type Camera, type Pixel, type V3 } from './camera';
import { BAR_LIMITS_MM, CHECK_BAR_MM, SHEET_MARKERS } from './layout';

/** A photo's pixels. Nothing else of the file is kept: no name, date or place. */
export interface Photo { width: number; height: number; data: Uint8ClampedArray }
export interface FoundMarker { id: number; corners: Pixel[] }
export interface View { width: number; height: number; markers: FoundMarker[] }
export interface Solved { cameras: Camera[]; /** How far the found corners are from where the cameras put them, per photo, in pixels. */ errorPx: number[] }

/** A photo is measurable with this many squares in it. */
export const FEWEST_MARKERS = 3;

/* OpenCV's JavaScript build is typed for a fraction of what it exports, so it is used untyped here
 * and only here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OpenCv = any;

export function findMarkers(cv: OpenCv, photo: Photo): FoundMarker[] {
  const held: { delete(): void }[] = [];
  const hold = <T extends { delete(): void }>(item: T): T => (held.push(item), item);
  try {
    const colour = hold(new cv.Mat(photo.height, photo.width, cv.CV_8UC4));
    colour.data.set(photo.data);
    const grey = hold(new cv.Mat());
    cv.cvtColor(colour, grey, cv.COLOR_RGBA2GRAY);
    const settings = hold(new cv.aruco_DetectorParameters());
    settings.cornerRefinementMethod = cv.CORNER_REFINE_SUBPIX;
    const detector = hold(new cv.aruco_ArucoDetector(hold(cv.getPredefinedDictionary(cv.DICT_4X4_50)), settings, hold(new cv.aruco_RefineParameters(10, 3, true))));
    const corners = hold(new cv.MatVector()), ids = hold(new cv.Mat()), rejected = hold(new cv.MatVector());
    detector.detectMarkers(grey, corners, ids, rejected);
    const found: FoundMarker[] = [];
    for (let i = 0; i < corners.size(); i++) {
      const id: number = ids.data32S[i];
      const quad = hold(corners.get(i));
      if (!SHEET_MARKERS[id] || found.some(marker => marker.id === id)) continue;
      found.push({ id, corners: [0, 1, 2, 3].map((k): Pixel => [quad.data32F[2 * k], quad.data32F[2 * k + 1]]) });
    }
    return found.sort((a, b) => a.id - b.id);
  } finally {
    held.forEach(item => item.delete());
  }
}

/** A square whose corners sit further than this share of the photo's longer side from where the
 * solved camera puts them was read wrongly, most often half hidden by the arm, and is left out. */
const WRONG_SQUARE = 0.0008;

/** Where the phone was for each photo, and its focal length, from the squares found in all of them.
 * The photos are taken with one phone at one zoom, so they share the focal length. `barMm` is what
 * the printed 100 mm bar measures. */
export function solveCameras(cv: OpenCv, views: readonly View[], barMm: number): Solved {
  let kept = views;
  for (;;) {
    const solved = solveOnce(cv, kept, barMm);
    const worst = kept.flatMap((view, v) => view.markers.length > FEWEST_MARKERS ? view.markers.map(marker => ({
      v, id: marker.id,
      off: Math.max(...SHEET_MARKERS[marker.id]!.corners.map(([x, y], k) => {
        const seen = project(solved.cameras[v]!, [x * barMm / CHECK_BAR_MM, y * barMm / CHECK_BAR_MM, 0]);
        return seen ? Math.hypot(seen[0] - marker.corners[k]![0], seen[1] - marker.corners[k]![1]) : Infinity;
      })) / Math.max(view.width, view.height),
    })) : []).sort((a, b) => b.off - a.off)[0];
    if (!worst || worst.off <= WRONG_SQUARE) return solved;
    kept = kept.map((view, v) => v === worst.v ? { ...view, markers: view.markers.filter(marker => marker.id !== worst.id) } : view);
  }
}

function solveOnce(cv: OpenCv, views: readonly View[], barMm: number): Solved {
  if (!(barMm >= BAR_LIMITS_MM[0] && barMm <= BAR_LIMITS_MM[1])) throw Error('The bar measurement is not one a printed sheet could have.');
  if (views.some(view => view.markers.length < FEWEST_MARKERS)) throw Error('A photo shows too little of the sheet.');
  const held: { delete(): void }[] = [];
  const hold = <T extends { delete(): void }>(item: T): T => (held.push(item), item);
  try {
    const printed = barMm / CHECK_BAR_MM;
    // One frame for photos held upright or sideways, or saved at different sizes: each is scaled
    // to the longest side and its middle put at the frame's middle.
    const long = Math.max(...views.map(view => Math.max(view.width, view.height)));
    const scales = views.map(view => long / Math.max(view.width, view.height));
    const middle = (long - 1) / 2;
    const onSheet = hold(new cv.MatVector()), inPhoto = hold(new cv.MatVector());
    views.forEach((view, v) => {
      const object: number[] = [], image: number[] = [];
      for (const marker of view.markers) {
        SHEET_MARKERS[marker.id]!.corners.forEach(([x, y], k) => {
          const [u, w] = marker.corners[k]!;
          object.push(x * printed, y * printed, 0);
          image.push((u - (view.width - 1) / 2) * scales[v]! + middle, (w - (view.height - 1) / 2) * scales[v]! + middle);
        });
      }
      onSheet.push_back(hold(cv.matFromArray(object.length / 3, 1, cv.CV_32FC3, object)));
      inPhoto.push_back(hold(cv.matFromArray(image.length / 2, 1, cv.CV_32FC2, image)));
    });
    const matrix = hold(cv.matFromArray(3, 3, cv.CV_64F, [long * 0.8, 0, middle, 0, long * 0.8, middle, 0, 0, 1]));
    const distortion = hold(cv.Mat.zeros(5, 1, cv.CV_64F));
    const rotations = hold(new cv.MatVector()), translations = hold(new cv.MatVector());
    const flags = cv.CALIB_USE_INTRINSIC_GUESS | cv.CALIB_FIX_PRINCIPAL_POINT | cv.CALIB_FIX_ASPECT_RATIO
      | cv.CALIB_ZERO_TANGENT_DIST | cv.CALIB_FIX_K2 | cv.CALIB_FIX_K3;
    const errors = hold(new cv.Mat());
    cv.calibrateCameraExtended(onSheet, inPhoto, new cv.Size(long, long), matrix, distortion, rotations, translations,
      hold(new cv.Mat()), hold(new cv.Mat()), errors, flags);
    const focal: number = matrix.data64F[0], k1: number = distortion.data64F[0];
    const cameras = views.map((view, v): Camera => {
      const turned = hold(rotations.get(v)), moved = hold(translations.get(v)), rotation = hold(new cv.Mat());
      cv.Rodrigues(turned, rotation);
      return {
        focalPx: focal / scales[v]!, centre: [(view.width - 1) / 2, (view.height - 1) / 2], k1,
        rotation: Array.from(rotation.data64F as Float64Array),
        translation: [moved.data64F[0], moved.data64F[1], moved.data64F[2]],
      };
    });
    if (!Number.isFinite(focal) || cameras.some(camera => camera.translation.some(value => !Number.isFinite(value)))) {
      throw Error('The camera could not be worked out from these photos.');
    }
    return { cameras, errorPx: views.map((_, v) => errors.data64F[v]! / scales[v]!) };
  } finally {
    held.forEach(item => item.delete());
  }
}

/** The focal lengths a live frame is tried at, as shares of its longer side: a phone's main camera is
 * about 0.7, a narrow webcam about 1. */
const LIVE_FOCALS = [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3], USUAL_FOCAL = 0.8;

/** Roughly where the phone is for one frame of a live picture: quick, and near enough to say which way
 * to move it. The photos kept are solved together, with `solveCameras`. Null with too few squares. */
export function poseOf(cv: OpenCv, view: View, barMm: number): Camera | null {
  if (view.markers.length < FEWEST_MARKERS) return null;
  const held: { delete(): void }[] = [];
  const hold = <T extends { delete(): void }>(item: T): T => (held.push(item), item);
  try {
    const printed = barMm / CHECK_BAR_MM, long = Math.max(view.width, view.height);
    const centre: Pixel = [(view.width - 1) / 2, (view.height - 1) / 2];
    const sheet = view.markers.flatMap(marker => SHEET_MARKERS[marker.id]!.corners.map(([x, y]): V3 => [x * printed, y * printed, 0]));
    const seen = view.markers.flatMap(marker => marker.corners);
    const object = hold(cv.matFromArray(sheet.length, 1, cv.CV_32FC3, sheet.flat()));
    const image = hold(cv.matFromArray(seen.length, 1, cv.CV_32FC2, seen.flat()));
    const distortion = hold(cv.Mat.zeros(5, 1, cv.CV_64F));
    let best: { camera: Camera; score: number } | null = null;
    for (const focal of LIVE_FOCALS) {
      const matrix = hold(cv.matFromArray(3, 3, cv.CV_64F, [long * focal, 0, centre[0], 0, long * focal, centre[1], 0, 0, 1]));
      const turned = hold(new cv.Mat()), moved = hold(new cv.Mat()), rotation = hold(new cv.Mat());
      if (!cv.solvePnP(object, image, matrix, distortion, turned, moved)) continue;
      cv.Rodrigues(turned, rotation);
      const camera: Camera = {
        focalPx: long * focal, centre, k1: 0,
        rotation: Array.from(rotation.data64F as Float64Array),
        translation: [moved.data64F[0], moved.data64F[1], moved.data64F[2]],
      };
      const off = sheet.reduce((sum, place, i) => {
        const at = project(camera, place);
        return sum + (at ? (at[0] - seen[i]![0]) ** 2 + (at[1] - seen[i]![1]) ** 2 : long * long);
      }, 0);
      // Seen from straight above every focal length fits, so the usual one is preferred.
      const score = Math.sqrt(off / sheet.length) * (1 + 0.1 * Math.abs(Math.log(focal / USUAL_FOCAL)));
      if (Number.isFinite(score) && (!best || score < best.score)) best = { camera, score };
    }
    return best?.camera ?? null;
  } finally {
    held.forEach(item => item.delete());
  }
}

/** The module as it loads: it is "thenable" and resolves with itself, so it must never be awaited
 * directly, and `ready` wraps it instead. */
export function ready(module: OpenCv): Promise<{ cv: OpenCv }> {
  return new Promise(resolve => {
    const done = () => {
      // Taken off so that nothing later treats it as a promise.
      delete module.then;
      resolve({ cv: module });
    };
    if (module.Mat) done(); else module.onRuntimeInitialized = done;
  });
}
