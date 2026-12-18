import { OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SketchFeature } from './documents';
import { revolveAxis, revolveSweep, sweepGuide } from './revolve';
import { RevolveLayer, type RevolveShown } from './RevolveLayer';
import { datumFrame } from './sketchFrame';

/** A 10 x 4 profile on XY, 10 mm from a centerline along the U axis. */
const sketch: SketchFeature = {
  id: 's', kind: 'sketch', name: 'Sketch', planeId: 'xy', dimensions: [], constraints: [], metadata: {},
  points: [{ id: 'a', uv: [0, 6] }, { id: 'b', uv: [10, 6] }, { id: 'c', uv: [10, 10] }, { id: 'd', uv: [0, 10] }, { id: 'e', uv: [-5, 0] }, { id: 'f', uv: [15, 0] }],
  entities: [
    { id: 'ab', kind: 'line', start: 'a', end: 'b' }, { id: 'bc', kind: 'line', start: 'b', end: 'c' },
    { id: 'cd', kind: 'line', start: 'c', end: 'd' }, { id: 'da', kind: 'line', start: 'd', end: 'a' },
    { id: 'axis', kind: 'line', start: 'e', end: 'f', construction: true },
  ],
};
const frame = datumFrame('XY');
const axis = revolveAxis(sketch, 'axis', frame);
const shown = (angleDeg: number): RevolveShown => ({ sketch, frame, axis, angleDeg, sweep: revolveSweep(sketch, frame, axis, angleDeg), guide: sweepGuide(sketch, frame, axis) });

/** Looking down the axis, so the handle's circle is seen face on; 4 pixels to the millimetre. */
function camera(): OrthographicCamera {
  const view = new OrthographicCamera(-50, 50, 50, -50, 0.1, 1000);
  view.position.set(200, 0, 0);
  view.up.set(0, 0, 1);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld(true);
  return view;
}

let layer: RevolveLayer;
function setup() {
  const host = document.createElement('div'), canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 400));
  const onAngle = vi.fn((angle: number) => { layer.set(shown(angle)); layer.update(view, 400, 400); });
  const view = camera();
  layer = new RevolveLayer(canvas, onAngle);
  const handle = host.querySelector<HTMLButtonElement>('[role="slider"]')!;
  return { handle, onAngle, view };
}
const pointer = (target: Element, type: string, x: number, y: number) =>
  target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
const key = (target: Element, name: string, shiftKey = false) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }));

afterEach(() => { layer.dispose(); document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('the revolve handle', () => {
  it('is a slider that says the angle, and is gone with the preview', () => {
    const { handle } = setup();
    expect(handle.hidden).toBe(true);
    layer.set(shown(360));
    expect(handle.hidden).toBe(false);
    expect(handle).toHaveAttribute('aria-valuenow', '360');
    expect(handle).toHaveAttribute('aria-valuetext', '360 degrees');
    expect(handle).toHaveTextContent('360°');
    layer.set(null);
    expect(handle.hidden).toBe(true);
    expect(layer.bounds.isEmpty()).toBe(true);
  });

  it('follows a drag round the circle in steps, and stops at a full turn', () => {
    const { handle, onAngle, view } = setup();
    layer.set(shown(90));
    layer.update(view, 400, 400);
    pointer(handle, 'pointerdown', 0, 0);
    // The profile's far side, 10 mm from the axis, turns from +Y toward +Z: straight up the screen at 90°.
    const at = (degrees: number) => [200 + 40 * Math.cos(degrees * Math.PI / 180), 200 - 40 * Math.sin(degrees * Math.PI / 180)] as const;
    for (const degrees of [112, 130, 160, 180]) pointer(handle, 'pointermove', ...at(degrees));
    expect(onAngle.mock.calls.map(([angle]) => angle)).toEqual([110, 130, 160, 180]);
    for (const degrees of [215, 250, 290, 330, 360, 20]) pointer(handle, 'pointermove', ...at(degrees));
    // Past the start it holds at 360 rather than wrapping to a sliver.
    expect(onAngle).toHaveBeenLastCalledWith(360);
    pointer(handle, 'pointerup', 0, 0);
    onAngle.mockClear();
    pointer(handle, 'pointermove', ...at(90));
    expect(onAngle).not.toHaveBeenCalled();
  });

  it('sets the angle from the keyboard, within 1 to 360 degrees', () => {
    const { handle, onAngle, view } = setup();
    layer.set(shown(360));
    layer.update(view, 400, 400);
    for (const [name, shift, angle] of [['ArrowLeft', false, 359], ['PageDown', false, 344], ['ArrowDown', true, 329], ['Home', false, 1], ['ArrowLeft', false, 1], ['ArrowUp', false, 2], ['End', false, 360]] as const) {
      key(handle, name, shift);
      expect(onAngle, `${name}${shift ? ' with Shift' : ''}`).toHaveBeenLastCalledWith(angle);
    }
  });

  it('takes a click on a sketch line as the axis to turn about', () => {
    setup();
    layer.set(shown(360));
    const ray = new Raycaster();
    const down = new OrthographicCamera(-50, 50, 50, -50, 0.1, 1000);
    down.position.set(0, 0, 100);
    down.updateMatrixWorld(true);
    const aim = (x: number, y: number) => {
      const ndc = new Vector3(x, y, 0).project(down);
      ray.setFromCamera(new Vector2(ndc.x, ndc.y), down);
      return ray;
    };
    expect(layer.pickLine(aim(5, 6.4), 1)).toBe('ab');
    expect(layer.pickLine(aim(13, 0.3), 1)).toBe('axis');
    expect(layer.pickLine(aim(5, 30), 1)).toBeNull();
  });
});
