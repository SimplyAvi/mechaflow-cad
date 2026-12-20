/* The window's side of a sample arm's photos: asking the worker to draw each, and saying what the
 * photo dialog needs beside them. */

import type { Pixel } from '../photo/camera';
import type { OpenFeed } from '../photo/feed';
import type { RenderedPhoto } from '../photo/scene';
import { sampleDots, trueSize, type SampleArm } from './arms';
import { simulatedPhone } from './phone';
import type { RenderRequest, RenderResponse, RenderTask } from './render.worker';

/** A sample arm's photos, as the photo dialog takes them. */
export interface SamplePhotos {
  /** The photo from above, then from each side, as a picture file. */
  file(index: number): Promise<Blob>;
  /** The simulated phone over the arm, which takes the same three photos under the live guidance. */
  camera: OpenFeed;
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
  const request = <T extends Blob | RenderedPhoto>(task: RenderTask) => new Promise<T>((resolve, reject) => {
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
      if (response.ok) resolve(response.result as T);
      else reject(Error(response.message));
    });
    worker.postMessage({ id, armId: arm.id, ...task } satisfies RenderRequest);
  });
  return {
    file: index => request<Blob>({ kind: 'file', index }),
    camera: simulatedPhone(arm, pose => request<RenderedPhoto>({ kind: 'look', pose }), index => request<RenderedPhoto>({ kind: 'photo', index })),
    dots: index => sampleDots(arm, index),
    truth: atMm => trueSize(arm, atMm),
    dispose: () => stop('Photo measuring was closed.'),
  };
}
