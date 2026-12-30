/* The hip assist's wearer in the 3D view while their lifelike body loads, once it has, and when it cannot. The captain asked
 * that the suit be shown worn on a lifelike body: without the body the suit alone would hang in the air. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Mesh } from 'three';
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

  // Asked: the wearer's buttocks and thighs press onto the seat, where the skin was drawn some 20 mm into it.
  it('draws the wearer’s flesh lying on the chair’s seat, and says how deep the seat pressed and that no skin is left in it', async () => {
    load.mockResolvedValue(skin);
    const { drawn, onBody } = layer();
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('shown'));
    const seat = view.suit.seat!;
    const body = drawn.group.children.find((child): child is Mesh => child instanceof Mesh && child.geometry.getAttribute('position').count > 10_000)!;
    const points = body.geometry.getAttribute('position');
    let lowest = Infinity;
    for (let i = 0; i < points.count; i++) {
      if (points.getX(i) > seat.low[0] && points.getX(i) < seat.high[0] && points.getY(i) > seat.low[1] && points.getY(i) < seat.high[1]) lowest = Math.min(lowest, points.getZ(i));
    }
    // On the seat's top: not under it, and not over it by more than the rounding of the skin's 32-bit numbers.
    expect(lowest).toBeGreaterThanOrEqual(seat.topMm);
    expect(lowest - seat.topMm).toBeLessThan(0.001);
    expect(canvas.dataset.hipsInSeat).toBe('0.0');
    expect(Number(canvas.dataset.hipsSeatPress)).toBeGreaterThan(20);
  });

  // On the stairs there is no chair: a reading left from the chair would say the wearer is on a seat.
  it('says nothing of a seat once the wearer is shown without a chair, or is not shown', async () => {
    load.mockResolvedValue(skin);
    const { drawn, onBody } = layer();
    drawn.set(view);
    await vi.waitFor(() => expect(onBody).toHaveBeenLastCalledWith('shown'));
    expect(canvas.dataset.hipsInSeat).toBe('0.0');
    drawn.set({ ...view, suit: wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, METRIC) });
    expect([canvas.dataset.hipsInSeat, canvas.dataset.hipsSeatPress]).toEqual([undefined, undefined]);
    drawn.set(view);
    expect(canvas.dataset.hipsInSeat).toBe('0.0');
    drawn.set(null);
    expect([canvas.dataset.hipsInSeat, canvas.dataset.hipsSeatPress]).toEqual([undefined, undefined]);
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
