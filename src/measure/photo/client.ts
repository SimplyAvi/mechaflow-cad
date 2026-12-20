/* The window's side of photo measuring: reading a chosen file into pixels, and asking the worker
 * about them. Everything stays on this computer. */

import type { Camera } from './camera';
import type { Photo, Solved, View, FoundMarker } from './vision';
import type { VisionRequest, VisionResponse } from './vision.worker';

/** What one frame of a live picture shows: the squares, and roughly where the phone is. */
export interface Seen { markers: FoundMarker[]; camera: Camera | null }

export interface Vision {
  find(photo: Photo): Promise<FoundMarker[]>;
  look(photo: Photo, barMm: number): Promise<Seen>;
  solve(views: View[], barMm: number): Promise<Solved>;
  dispose(): void;
}

/** Includes loading OpenCV the first time. */
const TIMEOUT_MS = 120_000;

export function createWorkerVision(spawn: () => Worker = () => new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })): Vision {
  let worker: Worker | null = null;
  let nextId = 0;
  const pending = new Map<number, (response: VisionResponse) => void>();
  const stop = (message: string) => {
    worker?.terminate();
    worker = null;
    for (const [id, settle] of [...pending]) settle({ id, ok: false, message });
  };
  const request = <T>(body: { kind: 'find'; photo: Photo } | { kind: 'look'; photo: Photo; barMm: number } | { kind: 'solve'; views: View[]; barMm: number }) => new Promise<T>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(Error('This browser cannot measure from photos.'));
      return;
    }
    if (!worker) {
      worker = spawn();
      worker.onmessage = ({ data }: MessageEvent<VisionResponse>) => pending.get(data.id)?.(data);
      worker.onerror = () => stop('Measuring from photos could not start. Check the connection, then try again.');
    }
    const id = ++nextId;
    const timer = setTimeout(() => stop('The photo took too long to work through.'), TIMEOUT_MS);
    pending.set(id, response => {
      clearTimeout(timer);
      pending.delete(id);
      if (response.ok) resolve(response.result as T);
      else reject(Error(response.message));
    });
    worker.postMessage({ id, ...body } as VisionRequest);
  });
  return {
    find: photo => request({ kind: 'find', photo }),
    look: (photo, barMm) => request({ kind: 'look', photo, barMm }),
    solve: (views, barMm) => request({ kind: 'solve', views, barMm }),
    dispose: () => stop('Photo measuring was closed.'),
  };
}

/** Longer sides than this are scaled down: it is already a finer picture than the sizes need. */
export const LONGEST_PX = 4096;

/** The pixels of a chosen image file, turned the way it was held. Only pixels come out: the file's
 * name, date, camera and place are never read. */
export async function decodePhoto(file: Blob): Promise<Photo> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw Error('This file could not be opened as a picture. Save it as JPEG or PNG and add it again.');
  }
  try {
    const shrink = Math.min(1, LONGEST_PX / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * shrink), height = Math.round(bitmap.height * shrink);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error('This browser cannot read the picture.');
    context.drawImage(bitmap, 0, 0, width, height);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}
