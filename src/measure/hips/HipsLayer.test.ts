/* The hip assist's wearer in the 3D view while their lifelike body loads, once it has, and when it cannot. The captain asked
 * that the suit be shown worn on a lifelike body: without the body the suit alone would hang in the air. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBodySkin, parseBodySkin } from '../../body/lifelike/body';
import { METRIC } from '../../units/units';
import { WEARERS, hipsDesign } from './design';
import { HipsLayer, type HipsView } from './HipsLayer';
import { wornAt } from './worn';

vi.mock(import('../../body/lifelike/body'), async original => ({ ...await original(), loadBodySkin: vi.fn() }));
const load = vi.mocked(loadBodySkin);
// The view needs a page (jsdom), whose module addresses are not files: the skin is read from the project's root.
const bytes = readFileSync(resolve('public/body/skin.bin'));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

const design = hipsDesign(WEARERS[1]);
const seated = design.moves.rise.samples[0]!;
const view: HipsView = { size: { heightMm: design.wearer.heightMm, massKg: design.wearer.massKg }, suit: wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: true, suit: true }, METRIC), opacity: 1 };

let canvas: HTMLCanvasElement;
beforeEach(() => {
  load.mockReset();
  canvas = document.createElement('canvas');
  document.body.append(canvas);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function layer() {
  const onBody = vi.fn();
  const drawn = new HipsLayer(canvas, () => {}, onBody);
  const shown = () => drawn.group.children.filter(child => child.visible).length;
  const labels = () => canvas.nextElementSibling!.children.length;
  return { drawn, onBody, shown, labels };
}

describe('the hip assist’s wearer in the view', () => {
  it('draws the body, the suit and its labels once the body has loaded', async () => {
    load.mockResolvedValue(skin);
    const { drawn, onBody, shown, labels } = layer();
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('shown'));
    expect(onBody.mock.calls.map(([state]) => state)).toEqual(['loading', 'shown']);
    expect(shown()).toBeGreaterThan(view.suit.lines.length);
    expect(labels()).toBe(view.suit.labels.length);
    expect(canvas.dataset.hipsShown).toBe('wearer');
  });

  // With no body to wear it, a drawn suit and its labels would hang in the air.
  it('draws nothing and says so when the body cannot be loaded', async () => {
    load.mockRejectedValue(new Error('/body/skin.bin: 404'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { drawn, onBody, shown, labels } = layer();
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('failed'));
    expect([shown(), labels()]).toEqual([0, 0]);
    expect(canvas.dataset.hipsShown).toBe('failed');
  });

  it('tries the body again when a wearer is next shown, not at each frame', async () => {
    load.mockRejectedValueOnce(new Error('/body/skin.bin: 404')).mockResolvedValue(skin);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { drawn, onBody } = layer();
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('failed'));
    drawn.set(view);
    expect(load).toHaveBeenCalledTimes(1);
    drawn.set(null);
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('shown'));
    expect(load).toHaveBeenCalledTimes(2);
  });

  // Asked: on the stairs the drawn foot bends at the ball, so its toes rest on the tread at push-off instead of sinking into
  // it. The view says how far the lowest skin of each foot is above its step, mm, for the test that walks the whole app.
  it('says both drawn feet rest on their steps at the end of a push-off going up the stairs, and nothing with no wearer', async () => {
    load.mockResolvedValue(skin);
    // The left foot's last worked moment on the first step, its heel up, with the right foot on the second.
    const { move } = design.stairs.up, pushOff = move.samples[Math.floor(move.path.swings[2]!.start * 100 + 1e-6)]!;
    const { drawn, onBody } = layer();
    drawn.set({ ...view, suit: wornAt(design, pushOff, [0, 0], ['loose', 'loose'], { chair: false, suit: true, stairs: 'up' }, METRIC) });
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('shown'));
    expect(canvas.dataset.hipsSoles).toBe('0.0 0.0');
    drawn.set(null);
    expect(canvas.dataset.hipsSoles).toBeUndefined();
  });
});
