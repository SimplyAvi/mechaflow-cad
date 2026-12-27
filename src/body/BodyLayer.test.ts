/* The body layer when its skin does not arrive. Intent: one failed request for the skin must not leave a whole-arm design
 * without its person until the page is reloaded; the view says the body failed while the person waits, and draws them
 * once a later request brings the skin. The person is a design for a whole left arm before an arm is measured. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { wearerOf } from '../measure/arm/wearer';
import { newAssembly } from '../precision/documents';
import { BodyLayer } from './BodyLayer';
import { personBrief, withPerson } from './person';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('says the body failed when its skin does not arrive, and draws the person once a later request brings it', async () => {
  const bytes = readFileSync(resolve(process.cwd(), 'public/body/skin-32-groups.bin'));
  let served = false;
  vi.stubGlobal('fetch', vi.fn(async () => served
    ? { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
    : { ok: false, status: 503 }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const wearer = wearerOf(withPerson(newAssembly('Arm'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), null)!;
  const view = { posed: wearer.posed, side: wearer.side, trim: null };
  const canvas = document.createElement('canvas'), ready = vi.fn();
  const layer = new BodyLayer(canvas, ready);

  layer.set(view);
  await vi.waitFor(() => expect(canvas.dataset.bodyShown).toBe('failed'));
  expect(ready).not.toHaveBeenCalled();

  // The person is drawn again, as on any change to the design, with the server answering now. Until the skin is in,
  // the view still says it failed.
  served = true;
  layer.set(view);
  expect(canvas.dataset.bodyShown).toBe('failed');
  await vi.waitFor(() => expect(canvas.dataset.bodyShown).toBe('standing'));
  expect(canvas.dataset.bodyHeight).toBe('1750');
  expect(ready).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  layer.dispose();
});
