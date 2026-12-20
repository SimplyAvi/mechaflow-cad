/* Draws a sample arm's photos away from the window: each takes a second or more. A photo is handed
 * back as a PNG file, so it is then read the same way as one the user adds. */

import { sampleArm, samplePhoto } from './arms';

export interface RenderRequest { id: number; armId: string; index: number }
export type RenderResponse = { id: number; ok: true; file: Blob } | { id: number; ok: false; message: string };

const worker = self as unknown as { onmessage: ((event: MessageEvent<RenderRequest>) => void) | null; postMessage: (response: RenderResponse) => void };

worker.onmessage = async ({ data: { id, armId, index } }) => {
  try {
    const arm = sampleArm(armId);
    if (!arm) throw Error('There is no such sample arm.');
    const { width, height, data } = samplePhoto(arm, index);
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
    worker.postMessage({ id, ok: true, file: await canvas.convertToBlob({ type: 'image/png' }) });
  } catch (cause) {
    worker.postMessage({ id, ok: false, message: cause instanceof Error ? cause.message : 'The sample photo could not be drawn.' });
  }
};
