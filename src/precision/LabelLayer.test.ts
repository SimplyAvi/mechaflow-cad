import { afterEach, expect, it, vi } from 'vitest';
import { LabelLayer } from './LabelLayer';

afterEach(() => document.body.replaceChildren());

function dimension() {
  const host = document.createElement('div'), canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  const events = { onActivate: vi.fn(), onMove: vi.fn() };
  const layer = new LabelLayer(canvas, events);
  layer.set([{ id: 'width', text: '40 mm', anchor: [0, 0, 0], offset: [0, 0], state: 'under', lines: [], arrows: [] }]);
  const value = host.querySelector('.sketch-label')!;
  const send = (type: string, pointerType: string, clientX: number, buttons: number) =>
    value.dispatchEvent(new PointerEvent(type, { pointerType, pointerId: pointerType === 'mouse' ? 1 : 2, clientX, clientY: 10, button: type === 'pointermove' ? -1 : 0, buttons }));
  return { events, value, send };
}

it.each(['touch', 'pen'])('lets go of a value when a %s drag ends without a click', pointerType => {
  const { events, value, send } = dimension();
  send('pointerdown', pointerType, 10, 1);
  send('pointermove', pointerType, 50, 1);
  send('pointerup', pointerType, 60, 0);
  expect(events.onMove.mock.calls).toEqual([
    ['width', { x: 50, y: 10 }, false],
    ['width', { x: 60, y: 10 }, true],
  ]);
  events.onMove.mockClear();
  send('pointermove', 'mouse', 90, 0);
  expect(events.onMove).not.toHaveBeenCalled();
  send('pointerdown', 'mouse', 90, 1);
  send('pointerup', 'mouse', 90, 0);
  value.dispatchEvent(new MouseEvent('click'));
  expect(events.onActivate.mock.calls).toEqual([['width']]);
});

it('lets go of a value pressed by touch without moving or clicking', () => {
  const { events, send } = dimension();
  send('pointerdown', 'touch', 10, 1);
  send('pointerup', 'touch', 10, 0);
  send('pointermove', 'mouse', 90, 0);
  expect(events.onMove).not.toHaveBeenCalled();
});

it('does not open a value for editing with the click that ends a mouse drag', () => {
  const { events, value, send } = dimension();
  send('pointerdown', 'mouse', 10, 1);
  send('pointermove', 'mouse', 50, 1);
  send('pointerup', 'mouse', 50, 0);
  value.dispatchEvent(new MouseEvent('click'));
  expect(events.onActivate).not.toHaveBeenCalled();
});
