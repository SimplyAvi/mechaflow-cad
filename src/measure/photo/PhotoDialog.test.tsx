// The four steps of measuring from photos, with rendered photos read by the real OpenCV.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeasuredReference } from '../../precision/documents';
import { unitsFor } from '../../units/units';
import { newReference } from '../reference';
import { PhotoDialog } from './PhotoDialog';
import { aroundOval, dotPlaces, edgePlaces, FOREARM, onSheet, render as photograph, seenAt, shots, sizeAt, type RenderedPhoto, type Shot, type TestObject } from './scene';
import { findMarkers, ready, solveCameras, type OpenCv } from './vision';

let cv: OpenCv;
/** Small pictures keep the run short; the accuracy is tested on full ones in measuring.test.ts. */
const plan: Record<string, Shot> = Object.fromEntries(shots(0.6).map((shot, i) => [['above', 'one', 'other'][i]!, shot]));
plan.sameSide = { ...plan.one!, azimuth: -100 };
plan.endOn = { ...plan.one!, azimuth: -55 };
plan.close = { ...plan.one!, distanceMm: 300 };
/** The forearm lying further up the sheet, so its elbow end is past the sheet's. */
const UP_THE_SHEET: TestObject = { ...FOREARM, wristOnSheet: [60, 4] };
for (const name of ['above', 'one', 'other']) plan[`${name}, up the sheet`] = plan[name]!;
const rendered = new Map<string, RenderedPhoto>();
const photoNamed = (name: string): RenderedPhoto => {
  if (name === 'blank') return { width: 200, height: 150, data: new Uint8ClampedArray(200 * 150 * 4).fill(255) };
  if (name === 'hidden edge') return hiddenEdge();
  if (!rendered.has(name)) rendered.set(name, photograph(name.endsWith('up the sheet') ? UP_THE_SHEET : FOREARM, plan[name]!, { samples: 2 }));
  return rendered.get(name)!;
};

/** The photo from above with something the colour of skin lying against the arm at the 195 mm line. */
function hiddenEdge(): RenderedPhoto {
  const { width, height, data } = photoNamed('above'), painted = data.slice();
  const at = (x: number, y: number) => seenAt(plan.above!, onSheet(FOREARM, [x, y, 37])).map(Math.round) as [number, number];
  const [left] = at(178, 0), [right] = at(212, 0), [u, middle] = at(180, 0), outward = Math.sign(at(195, 40)[1] - middle);
  const skin = data.slice((middle * width + u) * 4, (middle * width + u) * 4 + 4);
  for (let v = middle + outward * 10; v >= 0 && v < height; v += outward) {
    for (let x = Math.min(left, right); x <= Math.max(left, right); x++) painted.set(skin, (v * width + x) * 4);
  }
  return { width, height, data: painted };
}

beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function open(change: (reference: MeasuredReference) => void = () => {}) {
  const reference = newReference('2026-12-19');
  change(reference);
  reference.readings[0]!.circumferenceMm = 163;
  reference.readings[2]!.circumferenceMm = 240;
  const calls = { onFill: vi.fn(), onClose: vi.fn(), dispose: vi.fn() };
  const view = render(<PhotoDialog reference={reference} units={unitsFor('metric')} onFill={calls.onFill} onClose={calls.onClose}
    vision={() => ({ find: async photo => findMarkers(cv, photo), look: vi.fn(), solve: async (views, bar) => solveCameras(cv, views, bar), dispose: calls.dispose })}
    decode={async file => photoNamed((file as File).name)} />);
  return { reference, ...calls, view };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const next = () => button('Next');
const bar = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const add = (slot: string, name: string) => fireEvent.change(screen.getByLabelText(`Photo ${slot}`), { target: { files: [new File([''], name)] } });
const toPhotos = () => { bar('100'); fireEvent.click(next()); };
const addThree = async (above = 'above', one = 'one') => {
  add('from above', above);
  add('from one side', one);
  add('from the other side', 'other');
  await waitFor(() => expect(next()).toBeEnabled());
};

/** Clicks the photo where its own pixel (u, v) is shown. */
function clickPhoto([u, v]: [number, number]) {
  const frame = screen.getByRole('group', { name: /with its marks/ });
  const [left, top, width, height] = frame.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width, height } as DOMRect);
  fireEvent.pointerDown(frame.querySelector('canvas')!, { clientX: u - left, clientY: v - top });
}
const markDots = (object: TestObject = FOREARM, one = 'one') => {
  for (const name of ['above', one, 'other']) for (const place of dotPlaces(object)) clickPhoto(seenAt(plan[name]!, place));
};

describe('measuring from photos', () => {
  it('will not go on until the printed bar is measured', () => {
    open();
    expect(next()).toBeDisabled();
    bar('50');
    expect(screen.getByText(/The bar measures close to 100 mm/)).toBeVisible();
    expect(next()).toBeDisabled();
    bar('98');
    expect(screen.getByText(/printed a little off size/)).toBeVisible();
    expect(next()).toBeEnabled();
  });

  it('asks for side photos at about 30 degrees, with white paper well out to both sides', () => {
    open();
    expect(within(screen.getByRole('group', { name: 'Large sheet, white edges built in' })).getAllByRole('button').map(item => item.textContent))
      .toEqual(['Marker sheet, A3', 'Marker sheet, Tabloid']);
    const small = screen.getByRole('group', { name: 'Small sheet, with more paper' });
    expect(small).toHaveAccessibleDescription(/white paper along each long side/);
    expect(within(small).getAllByRole('button').map(item => item.textContent)).toEqual(['Marker sheet, A4', 'Marker sheet, US Letter']);
    expect(screen.getByRole('img', { name: /about 30 degrees up from the table, with white paper/ })).toBeVisible();
    toPhotos();
    expect(screen.getByRole('region', { name: 'From one side' })).toHaveTextContent('about 30° up from the table');
  });

  it('says what is wrong with a photo, and will not go on with it', async () => {
    open();
    toPhotos();
    add('from above', 'blank');
    expect(await screen.findByText(/Only 0 of the sheet’s squares can be read/)).toBeVisible();
    add('from above', 'above');
    add('from one side', 'one');
    add('from the other side', 'sameSide');
    expect(await screen.findByText(/Both side photos are from the same side/)).toBeVisible();
    expect(next()).toBeDisabled();
    add('from the other side', 'other');
    add('from one side', 'endOn');
    expect(await within(screen.getByRole('region', { name: 'From one side' })).findByText(/too near the elbow end/)).toBeVisible();
    expect(next()).toBeDisabled();
    // A side photo where the one from above belongs.
    add('from above', 'other');
    expect(await screen.findByText(/This was not taken from above/)).toBeVisible();
  }, 60_000);

  it('takes dots and edges in each photo, moves a mark by arrow key, and fills only numbers after comparing with the tape', async () => {
    const { onFill, onClose } = open();
    toPhotos();
    await addThree();
    fireEvent.click(next());
    expect(next()).toBeDisabled();
    markDots();
    const edge = await screen.findByRole('button', { name: 'Line at 105 mm, first edge' });
    const before = Number(edge.dataset.u);
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(Number(screen.getByRole('button', { name: 'Line at 105 mm, first edge' }).dataset.u)).toBe(before + 1);
    fireEvent.click(next());

    expect(screen.getByText(/Movement check passed/)).toBeVisible();
    const row = (at: string) => screen.getByRole('row', { name: new RegExp(`^${at} mm`) });
    expect(row('15')).toHaveTextContent('Agrees with the tape');
    expect(row('105')).toHaveTextContent('Take this reading again');
    expect(row('60')).toHaveTextContent('No tape reading to check it');
    fireEvent.click(button('Fill the table'));
    const [values] = onFill.mock.calls[0]!;
    expect(values.map((value: { distanceMm: number }) => value.distanceMm)).toEqual([15, 60, 105, 150, 195]);
    expect(Object.keys(values[0]).sort()).toEqual(['circumferenceMm', 'distanceMm', 'id', 'widthMm']);
    expect(values[1].widthMm).toBeGreaterThan(64);
    expect(values[1].widthMm).toBeLessThan(68);
    expect(onClose).toHaveBeenCalled();
  }, 60_000);

  it('leaves a line out while one of its edges was not found, until that mark is put on the edge', async () => {
    const { onFill } = open();
    toPhotos();
    await addThree('hidden edge');
    fireEvent.click(next());
    markDots();
    fireEvent.click(await screen.findByRole('button', { name: /^Above/ }));
    expect(screen.getByRole('button', { name: 'Line at 195 mm, second edge, not found' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /not found$/ })).toHaveLength(1);
    expect(screen.getByText(/Edges not found at 195 mm \(Above\)/)).toBeVisible();
    fireEvent.click(next());
    expect(screen.getByRole('row', { name: /^195 mm/ })).toHaveTextContent('Not filled: not marked in all three photos');

    fireEvent.click(button('Back'));
    const truth = seenAt(plan.above!, edgePlaces(FOREARM, plan.above!, 195)[1]);
    const mark = () => button(/^Line at 195 mm, second edge/);
    for (const [axis, less, more] of [['u', 'ArrowLeft', 'ArrowRight'], ['v', 'ArrowUp', 'ArrowDown']] as const) {
      const off = Math.round(truth[axis === 'u' ? 0 : 1]) - Number(mark().dataset[axis]);
      for (let i = 0; i < Math.abs(off); i++) fireEvent.keyDown(mark(), { key: off < 0 ? less : more });
    }
    expect(mark()).toHaveAccessibleName('Line at 195 mm, second edge');
    expect(screen.queryByText(/Edges not found/)).toBeNull();
    fireEvent.click(next());
    fireEvent.click(button('Fill the table'));
    const filled = onFill.mock.calls[0]![0].find((value: { distanceMm: number }) => value.distanceMm === 195);
    expect(Math.abs(filled.widthMm - 88)).toBeLessThan(2);
  }, 60_000);

  it('stays open when the file picker is cancelled, and offers photos already taken', () => {
    const { onClose } = open();
    toPhotos();
    const input = screen.getByLabelText('Photo from above');
    expect(input).not.toHaveAttribute('capture');
    fireEvent(input, new Event('cancel', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for the side photos again when the dots show the arm lying askew to them', async () => {
    open();
    toPhotos();
    await addThree();
    fireEvent.click(next());
    markDots({ ...FOREARM, turnDegrees: -22 });
    expect(screen.getAllByText(/“From one side”: This was taken from too near the elbow end.*“From the other side”: This was taken from too near the wrist end/)[0]).toBeVisible();
    expect(next()).toBeDisabled();
    fireEvent.click(button('Back'));
    expect(within(screen.getByRole('region', { name: 'From one side' })).getByText(/Move the phone toward the wrist end/)).toBeVisible();
  }, 60_000);

  it('says which photo a line is out of', async () => {
    open(reference => { reference.readings[4]!.distanceMm = 320; });
    toPhotos();
    await addThree('above', 'close');
    fireEvent.click(next());
    markDots(FOREARM, 'close');
    expect(screen.getByText(/Out of the photo at 320 mm \(Side 1\).*Take that photo again with more of the arm in view/)).toBeVisible();
    fireEvent.click(next());
    expect(screen.getByRole('row', { name: /^320 mm/ })).toHaveTextContent('Not filled: out of the photo (Side 1)');
    expect(screen.getByRole('row', { name: /^150 mm/ })).toHaveTextContent('No tape reading to check it');
  }, 60_000);

  it('shows the whole of a line past the end of the sheet, and moves its marks from where they are', async () => {
    open(reference => { reference.readings[4]!.distanceMm = 240; });
    toPhotos();
    add('from above', 'above, up the sheet');
    add('from one side', 'one, up the sheet');
    add('from the other side', 'other, up the sheet');
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    markDots(UP_THE_SHEET);
    for (const [tab, name] of [[/^Above/, 'above'], [/^Side 1/, 'one'], [/^Side 2/, 'other']] as const) {
      fireEvent.click(button(tab));
      const [left, top, width, height] = screen.getByRole('group', { name: /with its marks/ }).querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
      for (const [side, place] of edgePlaces(UP_THE_SHEET, plan[name]!, 240).entries()) {
        const [u, v] = seenAt(plan[name]!, place);
        expect(u).toBeGreaterThan(left);
        expect(u).toBeLessThan(left + width);
        expect(v).toBeGreaterThan(top);
        expect(v).toBeLessThan(top + height);
        const mark = () => button(`Line at 240 mm, ${side ? 'second' : 'first'} edge`);
        const before = Number(mark().dataset.u);
        expect(Math.abs(Number(mark().dataset.v) - v)).toBeLessThan(5);
        fireEvent.keyDown(mark(), { key: 'ArrowRight' });
        expect(Number(mark().dataset.u)).toBe(before + 1);
      }
    }
  }, 60_000);

  it('keeps the photo still under a dot while it is dragged, and the dot in the part shown once it is let go', async () => {
    open(reference => { reference.readings[4]!.distanceMm = 240; });
    toPhotos();
    add('from above', 'above, up the sheet');
    add('from one side', 'one, up the sheet');
    add('from the other side', 'other, up the sheet');
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    markDots(UP_THE_SHEET);
    fireEvent.click(button(/^Above/));
    const frame = screen.getByRole('group', { name: /with its marks/ });
    const box = () => frame.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
    const tall = 600;
    vi.spyOn(frame, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, top: 0, width: tall * box()[2] / box()[3], height: tall }) as DOMRect);
    const dot = () => button('Elbow-end dot');
    const at = () => [Number(dot().dataset.u), Number(dot().dataset.v)] as const;
    Object.assign(dot(), { setPointerCapture: () => {}, hasPointerCapture: () => true });

    const [left, top, width, height] = box(), perPixel = height / tall, [u, v] = at();
    fireEvent.pointerDown(dot(), { pointerId: 1, clientX: (u - left) / perPixel, clientY: (v - top) / perPixel });
    for (const [toU, toV] of [[u + 5, v + 5], [u + 10, v + 10], [u + 20, v + 20], [left + 3, top + 3]] as const) {
      fireEvent.pointerMove(dot(), { pointerId: 1, clientX: (toU - left) / perPixel, clientY: (toV - top) / perPixel });
      expect(box()).toEqual([left, top, width, height]);
      expect(Math.abs(at()[0] - toU)).toBeLessThan(2);
      expect(Math.abs(at()[1] - toV)).toBeLessThan(2);
    }
    const letGo = at();
    fireEvent.lostPointerCapture(dot(), { pointerId: 1 });
    expect(at()).toEqual(letGo);
    expect(box()).not.toEqual([left, top, width, height]);
    expect(letGo[0]).toBeGreaterThanOrEqual(box()[0]);
    expect(letGo[1]).toBeGreaterThanOrEqual(box()[1]);

    // A replaced photo has no dots yet, so the arm is no longer placed; this one's dots still are.
    fireEvent.click(button('Back'));
    add('from one side', 'one, up the sheet');
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    fireEvent.click(button(/^Above/));
    expect(at()).toEqual(letGo);
    const [shownLeft, shownTop] = screen.getByRole('group', { name: /with its marks/ }).querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number];
    expect(letGo[0]).toBeGreaterThanOrEqual(shownLeft);
    expect(letGo[1]).toBeGreaterThanOrEqual(shownTop);
  }, 60_000);

  it('shows a dot past the end of the sheet to be marked, and leaves room to move it further', async () => {
    open();
    toPhotos();
    add('from above', 'above, up the sheet');
    add('from one side', 'one, up the sheet');
    add('from the other side', 'other, up the sheet');
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    const far: TestObject = { ...UP_THE_SHEET, dotsAtMm: [0, 225] };
    markDots(far);
    for (const [tab, name] of [[/^Above/, 'above'], [/^Side 1/, 'one'], [/^Side 2/, 'other']] as const) {
      fireEvent.click(button(tab));
      const dot = () => button('Elbow-end dot');
      const [u, v] = seenAt(plan[name]!, dotPlaces(far)[1]!);
      expect(Math.abs(Number(dot().dataset.u) - u)).toBeLessThan(2);
      expect(Math.abs(Number(dot().dataset.v) - v)).toBeLessThan(2);
      const before = Number(dot().dataset.u), outward = u < plan[name]!.width / 2 ? -1 : 1;
      for (let i = 0; i < 4; i++) fireEvent.keyDown(dot(), { key: outward < 0 ? 'ArrowLeft' : 'ArrowRight', shiftKey: true });
      expect(Number(dot().dataset.u)).toBe(before + outward * 40);
      for (let i = 0; i < 4; i++) fireEvent.keyDown(dot(), { key: outward < 0 ? 'ArrowRight' : 'ArrowLeft', shiftKey: true });
    }
    expect(next()).toBeEnabled();
    fireEvent.click(next());
    expect(screen.getByText(/Movement check passed/)).toBeVisible();
  }, 60_000);

  it('asks before it discards photos, and lets go of the worker when it closes', async () => {
    const { onClose, dispose, view } = open();
    toPhotos();
    await addThree();
    fireEvent.click(button('Close photo measuring'));
    const question = screen.getByRole('alertdialog', { name: 'Discard the photos?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Keep working' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button('Close photo measuring'));
    fireEvent.click(button('Discard and close'));
    expect(onClose).toHaveBeenCalled();
    view.unmount();
    expect(dispose).toHaveBeenCalled();
  }, 60_000);

  it('lets go of a photo still being read when it closes, and starts no worker for it', async () => {
    let read = (_photo: RenderedPhoto) => {};
    const made = vi.fn(() => ({ find: vi.fn(), look: vi.fn(), solve: vi.fn(), dispose: vi.fn() }));
    const view = render(<PhotoDialog reference={newReference('2026-12-19')} units={unitsFor('metric')} onFill={vi.fn()} onClose={vi.fn()}
      vision={made} decode={() => new Promise<RenderedPhoto>(resolve => { read = resolve; })} />);
    toPhotos();
    add('from above', 'above');
    view.unmount();
    await act(async () => read(photoNamed('above')));
    expect(made).not.toHaveBeenCalled();
  });

  it('closes at once when no photo has been added', () => {
    const { onClose } = open();
    fireEvent.click(button('Close photo measuring'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('trying a sample arm', () => {
  const names = ['above', 'one', 'other'];
  const sample = (file: (index: number) => Promise<Blob> = async index => new File([''], names[index]!)) => ({
    file,
    dots: (index: number) => dotPlaces(FOREARM).map(place => seenAt(plan[names[index]!]!, place)) as [[number, number], [number, number]],
    truth: (atMm: number) => {
      const { halfWidth, halfDepth } = sizeAt(FOREARM, atMm);
      return { widthMm: 2 * halfWidth, circumferenceMm: aroundOval(halfWidth, halfDepth) };
    },
    camera: vi.fn(),
    dispose: vi.fn(),
  });
  const openSample = (given = sample()) => {
    const onFill = vi.fn();
    const view = render(<PhotoDialog reference={newReference('2026-12-19')} units={unitsFor('metric')} onFill={onFill} onClose={() => {}} sample={given}
      vision={() => ({ find: async photo => findMarkers(cv, photo), look: vi.fn(), solve: async (views, bar) => solveCameras(cv, views, bar), dispose: () => {} })}
      decode={async file => photoNamed((file as File).name)} />);
    return { onFill, view, given };
  };

  it('adds the photos and marks the dots itself, and fills the table beside the true sizes', async () => {
    const { onFill, view, given } = openSample();
    expect(screen.getByText(/drawn by computer, not taken of a person/)).toBeVisible();
    await waitFor(() => expect(next()).toBeEnabled(), { timeout: 20_000 });
    // Only the simulated camera is offered, and no file: a real photo would be judged against the drawn arm's sizes.
    expect(screen.getAllByRole('button', { name: /camera/i }).map(item => item.textContent)).toEqual(['Start the simulated camera']);
    expect(screen.queryByLabelText('Photo from above')).toBeNull();
    fireEvent.click(next());
    expect(screen.getByRole('button', { name: /Above/ })).toHaveTextContent('✓');
    expect(screen.getByRole('button', { name: /Side 2/ })).toHaveTextContent('✓');
    fireEvent.click(next());
    expect(screen.getByRole('columnheader', { name: 'True: around' })).toBeVisible();
    expect(screen.getByText(/the way round read from the photos is within/)).toBeVisible();
    fireEvent.click(button('Fill the table'));
    const values = onFill.mock.calls[0]![0] as { distanceMm: number; circumferenceMm: number }[];
    expect(values.length).toBeGreaterThanOrEqual(4);
    for (const value of values) expect(Math.abs(value.circumferenceMm - given.truth(value.distanceMm).circumferenceMm)).toBeLessThan(6);
    view.unmount();
    expect(given.dispose).toHaveBeenCalled();
  }, 60_000);

  it('says so in the photo’s place when one cannot be drawn, and will not go on without it', async () => {
    openSample(sample(async index => {
      if (index === 1) throw Error('The sample photo could not be drawn.');
      return new File([''], names[index]!);
    }));
    const side = screen.getByRole('region', { name: 'From one side' });
    expect(await within(side).findByText('The sample photo could not be drawn.', {}, { timeout: 20_000 })).toBeVisible();
    expect(await within(screen.getByRole('region', { name: 'From the other side' })).findByText(/of 10 squares read/, {}, { timeout: 20_000 })).toBeVisible();
    expect(next()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /camera/i })).toBeNull();
  }, 60_000);

  it('draws no more photos once it is closed, whether one was being drawn or read', async () => {
    let refuse = (_cause: Error) => {};
    const drawing = vi.fn(() => new Promise<Blob>((_resolve, reject) => { refuse = reject; }));
    const first = openSample(sample(drawing));
    await waitFor(() => expect(drawing).toHaveBeenCalledTimes(1));
    first.view.unmount();
    await act(async () => refuse(Error('Photo measuring was closed.')));
    expect(drawing).toHaveBeenCalledTimes(1);

    let read = (_photo: RenderedPhoto) => {};
    const file = vi.fn(async () => new Blob());
    const decode = vi.fn(() => new Promise<RenderedPhoto>(resolve => { read = resolve; }));
    const second = render(<PhotoDialog reference={newReference('2026-12-19')} units={unitsFor('metric')} onFill={vi.fn()} onClose={vi.fn()} sample={sample(file)}
      vision={() => ({ find: vi.fn(), look: vi.fn(), solve: vi.fn(), dispose: vi.fn() })} decode={decode} />);
    await waitFor(() => expect(decode).toHaveBeenCalledTimes(1));
    second.unmount();
    await act(async () => read(photoNamed('blank')));
    expect(file).toHaveBeenCalledTimes(1);
  });
});
