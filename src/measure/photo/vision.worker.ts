/* The marker finding and camera solving, off the main thread. OpenCV loads here, on first use. */

import opencv from '@techstark/opencv-js';
import { findMarkers, poseOf, ready, solveCameras, type Photo, type View } from './vision';

export type VisionRequest = { id: number } & ({ kind: 'find'; photo: Photo } | { kind: 'look'; photo: Photo; barMm: number } | { kind: 'solve'; views: View[]; barMm: number });
export type VisionResponse = { id: number } & ({ ok: true; result: unknown } | { ok: false; message: string });

const loading = ready(opencv);
const send = (response: VisionResponse) => (self as unknown as Worker).postMessage(response);

self.onmessage = async ({ data }: MessageEvent<VisionRequest>) => {
  try {
    const { cv } = await loading;
    let result: unknown;
    if (data.kind === 'find') result = findMarkers(cv, data.photo);
    else if (data.kind === 'solve') result = solveCameras(cv, data.views, data.barMm);
    else {
      const { width, height } = data.photo, markers = findMarkers(cv, data.photo);
      result = { markers, camera: poseOf(cv, { width, height, markers }, data.barMm) };
    }
    send({ id: data.id, ok: true, result });
  } catch (cause) {
    // OpenCV throws bare numbers, which say nothing to a person.
    send({ id: data.id, ok: false, message: cause instanceof Error ? cause.message : 'The photo could not be worked through.' });
  }
};
