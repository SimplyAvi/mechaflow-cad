/* The window's side of a sample arm's photos: asking the worker to draw each, and saying what the
 * photo dialog needs beside them. */

import type { Pixel } from '../photo/camera';
import { sampleDots, trueSize, type SampleArm } from './arms';
import type { RenderRequest, RenderResponse } from './render.worker';

/** A sample arm's photos, as the photo dialog takes them. */
export interface SamplePhotos {
  /** The photo from above, then from each side, as a picture file. */
  file(index: number): Promise<Blob>;
  /** The two pen dots as a person would click them. */
  dots(index: number): [Pixel, Pixel];
  /** The arm's true sizes at a distance from the wrist crease. */
  truth(atMm: number): { widthMm: number; circumferenceMm: number };
  dispose(): void;
}

export function samplePhotos(arm: SampleArm, spawn: () => Worker = () => new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })): SamplePhotos {
  let worker: Worker | null = null;
  let nextId = 0;
  const pending = new Map<number, (response: RenderResponse) => void>();
  const stop = (message: string) => {
    worker?.terminate();
    worker = null;
    for (const [id, settle] of [...pending]) settle({ id, ok: false, message });
  };
  return {
    file: index => new Promise((resolve, reject) => {
      if (typeof Worker === 'undefined') {
        reject(Error('This browser cannot draw the sample photos.'));
        return;
      }
      if (!worker) {
        worker = spawn();
        worker.onmessage = ({ data }: MessageEvent<RenderResponse>) => pending.get(data.id)?.(data);
        worker.onerror = () => stop('The sample photos could not be drawn. Check the connection, then try again.');
      }
      const id = ++nextId;
      pending.set(id, response => {
        pending.delete(id);
        if (response.ok) resolve(response.file);
        else reject(Error(response.message));
      });
      worker.postMessage({ id, armId: arm.id, index } satisfies RenderRequest);
    }),
    dots: index => sampleDots(arm, index),
    truth: atMm => trueSize(arm, atMm),
    dispose: () => stop('Photo measuring was closed.'),
  };
}
