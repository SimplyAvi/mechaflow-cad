// The live guidance on a sample arm: the simulated phone moves as it is asked, through the dialog, the
// real OpenCV and the real guidance, until the three photos have taken themselves.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { unitsFor } from '../../units/units';
import { PhotoDialog } from '../photo/PhotoDialog';
import type { RenderedPhoto } from '../photo/scene';
import { findMarkers, poseOf, ready, solveCameras, type OpenCv } from '../photo/vision';
import { sampleArm, sampleLook, samplePhoto } from './arms';
import { samplePhotos } from './camera';
import { sampleReference } from './reference';
import type { RenderRequest } from './render.worker';

const ARM = sampleArm('arm-12')!;
let cv: OpenCv;
const photos = new Map<number, RenderedPhoto>();
const files = new Map<Blob, RenderedPhoto>();

/** The drawing worker, in this thread: this test browser has none. */
class Drawing {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  #open = true;
  postMessage(request: RenderRequest) {
    setTimeout(() => {
      if (!this.#open) return;
      let result: RenderedPhoto | Blob;
      if (request.kind === 'look') result = sampleLook(ARM, request.pose);
      else {
        result = photos.get(request.index) ?? samplePhoto(ARM, request.index);
        photos.set(request.index, result);
        if (request.kind === 'file') {
          const file = new Blob();
          files.set(file, result);
          result = file;
        }
      }
      this.onmessage?.({ data: { id: request.id, ok: true, result } });
    });
  }
  terminate() { this.#open = false; }
}

beforeAll(async () => {
  ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js')));
});
beforeEach(() => {
  vi.stubGlobal('Worker', Drawing);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('moves the simulated phone as the guidance asks, and fills the table from the photos it takes', async () => {
  const onFill = vi.fn();
  const sample = samplePhotos(ARM, () => new Drawing() as unknown as Worker);
  const camera = vi.fn();
  render(<PhotoDialog reference={sampleReference(ARM, '2026-12-20')} units={unitsFor('metric')} onFill={onFill} onClose={() => {}} sample={sample} camera={camera}
    decode={async file => files.get(file)!}
    vision={() => ({
      find: async photo => findMarkers(cv, photo),
      look: async (photo, barMm) => {
        const markers = findMarkers(cv, photo);
        return { markers, camera: poseOf(cv, { ...photo, markers }, barMm) };
      },
      solve: async (views, barMm) => solveCameras(cv, views, barMm),
      dispose: () => {},
    })} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start the simulated camera' }, { timeout: 20_000 }));
  const says = (photo: string, text: string) => waitFor(() =>
    expect(within(screen.getByRole('region', { name: photo })).getByText(text)).toBeVisible(), { timeout: 15_000 });
  const [above, one, other] = ['Photo 1 of 3: From above', 'Photo 2 of 3: From one side', 'Photo 3 of 3: From the other side'] as const;
  await says(above, 'Move over the arm');
  await says(above, 'Hold still');
  await says(one, 'Lower the phone');
  await says(one, 'Move toward the wrist');
  await says(one, 'Hold still');
  await says(other, 'Go to the other side');
  await says(other, 'Move toward the elbow');
  await says(other, 'Hold still');

  const next = () => screen.getByRole('button', { name: 'Next' });
  await waitFor(() => expect(next()).toBeEnabled(), { timeout: 15_000 });
  expect(camera).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(next());
  fireEvent.click(next());
  expect(screen.getByText(/Movement check passed/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Fill the table' }));
  const values = onFill.mock.calls[0]![0] as { distanceMm: number; circumferenceMm: number }[];
  expect(values).toHaveLength(5);
  for (const value of values) expect(Math.abs(value.circumferenceMm - sample.truth(value.distanceMm).circumferenceMm)).toBeLessThan(6);
}, 60_000);
