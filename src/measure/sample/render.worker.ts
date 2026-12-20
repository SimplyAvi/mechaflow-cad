/* Draws a sample arm away from the window: a photo takes a second or more. A still photo is handed
 * back as a PNG file, so it is then read the same way as one the user adds; what the simulated phone
 * sees is handed back as pixels, the way a camera's picture is read. */

import type { RenderedPhoto } from '../photo/scene';
import { sampleArm, sampleLook, samplePhoto, type Pose } from './arms';

export type RenderTask = { kind: 'file' | 'photo'; index: number } | { kind: 'look'; pose: Pose };
export type RenderRequest = { id: number; armId: string } & RenderTask;
export type RenderResponse = { id: number; ok: true; result: Blob | RenderedPhoto } | { id: number; ok: false; message: string };

const worker = self as unknown as { onmessage: ((event: MessageEvent<RenderRequest>) => void) | null; postMessage: (response: RenderResponse) => void };

worker.onmessage = async ({ data }) => {
  const { id } = data;
  try {
    const arm = sampleArm(data.armId);
    if (!arm) throw Error('There is no such sample arm.');
    const picture = data.kind === 'look' ? sampleLook(arm, data.pose) : samplePhoto(arm, data.index);
    if (data.kind !== 'file') {
      worker.postMessage({ id, ok: true, result: picture });
      return;
    }
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height), 0, 0);
    worker.postMessage({ id, ok: true, result: await canvas.convertToBlob({ type: 'image/png' }) });
  } catch (cause) {
    worker.postMessage({ id, ok: false, message: cause instanceof Error ? cause.message : 'The sample photo could not be drawn.' });
  }
};
